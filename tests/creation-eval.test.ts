import {randomUUID} from 'node:crypto'
import {EventEmitter} from 'node:events'
import type {BrowserWindow} from 'electron'
import {it,expect,vi} from 'vitest'
import {createAgent} from '../apps/desktop/main/agent'
import {Worlds} from '../packages/application/src/worlds'
import {Store} from '../packages/storage/src/database'
import {Journal} from '../packages/storage/src/journal'
import * as agy from '../packages/agent/src/agy'
import type {AgentAPI} from '../packages/contracts/src'

vi.mock('electron',()=>({app:{once:vi.fn()},safeStorage:{},shell:{}}))
const live=process.env.SINGULARITY_EVAL_AGY==='1'
const country={kind:'creation',text:'刻轮公国以钟楼为标志。',groups:[{
  group:'国家',definitions:[{kind:'entity',key:'country',label:'国家'}],edits:[{
    command:{op:'create',ref:'@c',type:'country',name:'刻轮公国'},basis:'stated',
    evidence:[{messageId:'manuscript',quote:'刻轮公国'}]
  }]
}]}
const rename={kind:'amend',text:'新国名为潮汐国。',changes:[{op:'replace',item:'i0',edit:{
  command:{op:'create',ref:'@c',type:'country',name:'潮汐国'},basis:'stated',
  evidence:[{messageId:'source',quote:'潮汐国'}]
}}]}
const join={kind:'draft',assumptions:[],edits:[
  {op:'create',ref:'@s',type:'person',name:'赛琳'},
  {op:'assert',subject:'@s',predicate:'memberOf',target:'guild',holder:null}
].map(command=>({command,basis:'stated',evidence:[{messageId:'source',quote:'赛琳加入钟表行会'}]}))}
const time='最近一年大钟失准'
const rule='渡河者须出示王印方可登船'
const samples=[
  {name:'single-country',text:'创建一个国家，国名为刻轮公国。',reply:country},
  {name:'amend',text:'只把原有国家改名为潮汐国，其他不变。',reply:rename},
  {name:'existing-guild',text:'请建档：赛琳加入钟表行会。',reply:join},
  {name:'unknown-date',text:'记录纪事：'+time+'。',reply:{kind:'chronicle',title:time,tick:null}},
  {name:'semantic-rule',text:'请仅以文字整理这条制度，附上规则建议：'+rule+'。',reply:{
    kind:'answer',text:rule,recordIds:[],ideas:[{kind:'rule',messageId:'source',quote:rule}]
  }}
]

// Live mode delegates exactly once per synthetic case, never reads an existing world or saves an account.
for(const sample of samples)it((live?'agy':'replay')+' / '+sample.name,async()=>{
  const worlds=new Worlds(new Store(':memory:'))
  const v=worlds.create({name:'评测',template:'time-market'})
  const journal=new Journal(':memory:','eval')
  const win=Object.assign(new EventEmitter(),{webContents:new EventEmitter()})
  const api=createAgent(win as unknown as BrowserWindow,worlds,journal)
  const start=Date.now()
  let outcome='failed'
  const original=agy.delegate
  if(!live)vi.spyOn(agy,'probe').mockResolvedValue({path:'/fixture/agy',version:'1.5.32',identity:'test'})
  const delegate=vi.spyOn(agy,'delegate')
  let seed=sample.name==='amend',sent=false
  delegate.mockImplementation(async(...args)=>{
    if(seed){seed=false;return JSON.stringify(country)}
    if(sent)throw Error('E_LIMIT')
    sent=true
    return live?original(...args):JSON.stringify(sample.reply)
  })
  try{
    const cx=await api.connect({kind:'agy',personalPlanConfirmed:true,transport:'headless'})
    if(cx.kind!=='agy')throw Error('E_CONNECTION')
    const req={world:v.world,branch:v.branch,rev:v.rev,connection:cx.id,model:'',thread:randomUUID(),
      intent:'auto' as const,includeEntities:sample.name==='existing-guild'}
    let initial:Awaited<ReturnType<AgentAPI['compose']>>['review']
    if(sample.name==='amend'){
      initial=(await api.compose({...req,text:samples[0]!.text,reviewTarget:'trial'})).review!
      delegate.mockClear()
    }
    const r=await api.compose({...req,text:sample.text,...(initial?
      {amend:{draftId:initial.draftId,version:initial.version}}:{reviewTarget:'trial' as const})})
    expect(delegate).toHaveBeenCalledTimes(1)
    expect(worlds.read({world:v.world,branch:'canon'}).history.length).toBe(1)
    const nodes=r.review?.proposal?.next.nodes??[]
    const name=sample.name
    if(name==='single-country'||name==='amend'){
      expect(nodes.length).toBe(v.nodes.length+1)
      expect(nodes.some(n=>n.name===(initial?'潮汐国':'刻轮公国'))).toBe(true)
      expect(r.review?.action?.draft.edits.length).toBe(1)
      if(initial)expect(r.review?.items[0]?.id===initial.items[0]?.id).toBe(true)
    }else if(name==='existing-guild'){
      expect(nodes.filter(n=>n.type==='guild').length).toBe(1)
      expect(r.review?.proposal?.next.links.some(e=>e.from===nodes.find(n=>n.name==='赛琳')?.id &&
        e.to==='guild' && e.key==='memberOf')).toBe(true)
    }else if(name==='unknown-date')expect(r.kind==='chronicle' && r.tick===null && r.text.includes(time)).toBe(true)
    else expect(!r.review && r.ideas?.some(i=>i.kind==='rule' && i.quote===rule)).toBe(true)
    outcome='passed'
  }catch(e){
    outcome=String(e).match(/\bE_[A-Z_]+\b/)?.[0]??'failed'
    throw Error(sample.name+' '+outcome)
  }finally{
    if(live)console.log(JSON.stringify({sample:sample.name,outcome,delegations:delegate.mock.calls.length,elapsedMs:Date.now()-start}))
    vi.restoreAllMocks()
    worlds.store.close()
    journal.close()
  }
},130000)

import {afterEach,beforeEach,expect,it,vi} from 'vitest'
import {createHash} from 'node:crypto'
import {mkdtempSync,readdirSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import type {Action,Projection,RunRequest,Step,WorldView} from '../../contracts/src'
import {Store} from '../../storage/src/database'
import {viewTemplate} from '../../templates/src'
import {plannerPrompt} from '../../agent/src/planner'
import {standard} from '../../world-engine/src/propagate'
import {remember,simulate} from '../../world-engine/src/simulation'
import {calculate,initial} from './operations'
import {runSimulation} from './run'
import {Worlds} from './worlds'

let db:Worlds,dir:string
const open=()=>new Worlds(new Store(join(dir,'world.db')))
beforeEach(()=>{dir=mkdtempSync(join(tmpdir(),'worldstep-'));db=open()})
afterEach(()=>{db.store.close();rmSync(dir,{recursive:true,force:true})})
const start=(template:string)=>db.create({template,name:template})
const point=({world,branch,rev}:WorldView)=>({world,branch,rev})
const at=(v:WorldView,at:number,perspective?:string)=>db.readAt({...point(v),at,...(perspective?{perspective}:{})})
const trial=(v:WorldView)=>({...point(v),branch:'trial' as const})
const values=(v:Projection,id:string)=>v.nodes.find(n=>n.id===id)!.values
const save=(v:WorldView,action:Action)=>db.accept(db.preview({...trial(v),action}).id)
const policy=(v:WorldView)=>viewTemplate(v).model.simulation!
const step=(picks:Record<string,string>):Step=>({kind:'step',strategy:standard,
  intents:Object.entries(picks).map(([actor,choice])=>({actor,choice}))})
const run=(v:WorldView,steps:number,extra:Partial<RunRequest>={})=>runSimulation(db,{...trial(v),steps,mode:'script',
  strategy:standard,actors:Object.keys(policy(v).minds),authorized:true,budget:0,model:'',connection:'',...extra},new AbortController().signal)
const readTrial=(v:WorldView)=>db.read({world:v.world,branch:'trial'})
const log=(v:WorldView)=>v.events.at(-1)!.step!
it('改票权保留关系身份、旧时刻、正史及原始态度，重启导入一致',()=>{
  const v=start('northern-alliance')
  expect(db.store.version).toBe(5)
  expect(values(v,'union').support).toBe(65)
  const action:Action={kind:'reweight',changes:[{id:'seed-0',power:20},{id:'seed-1',power:60}]}
  const p=db.preview({...trial(v),action})
  expect(values(p.next,'union').support).toBe(44)
  expect(p.next.explanations!.union!.support!.lines).toHaveLength(3)
  db.reject(p.id)
  expect(db.read(point(v)).heads.trial).toBeUndefined()
  const next=save(v,action)
  expect(next.relations?.map(r=>r.id).sort()).toEqual(v.relations?.map(r=>r.id).sort())
  expect(next.relationHistory?.filter(r=>r.key==='member')).toHaveLength(5)
  expect(values(at(next,0),'union').support).toBe(65)
  expect(values(next,'north').opinion).toBe(90)
  expect(values(db.read(point(v)),'union').support).toBe(65)
  expect(JSON.stringify(at(next,1,'union'))).not.toMatch(/霜国|谷国|opinion|44|90|seed-/)
  expect(()=>save(v,action)).toThrow('E_STALE')
  db.store.close();db=open()
  const reopened=readTrial(v)
  expect(values(reopened,'union').support).toBe(44)
  const copy=db.importArchive(db.exportArchive(v.world))
  expect(readTrial(copy).relations).toEqual(reopened.relations)
  expect(values(at(readTrial(copy),0),'union').support).toBe(65)
  const fork=db.accept(db.preview({...point(next),action:{kind:'fork',name:'回看',source:next.rev,tick:0}}).id)
  expect(values(fork,'union').support).toBe(65)
})
it('生效攻击力可作为裁决条件，转交不改原始攻击力',()=>{
  const v=start('equipment')
  expect(values(v,'knight').attack).toBe(270)
  const next=save(v,step({knight:'give'}))
  expect(values(next,'knight').attack).toBe(216)
  expect(values(next,'page').attack).toBe(110)
  expect(next.explanations!.knight!.attack!.raw).toBe(100)
  expect(next.explanations!.knight!.attack!.lines.join()).not.toContain('武器')
  expect(values(at(next,0),'knight').attack).toBe(270)
  expect(db.importArchive(db.exportArchive(v.world)).rev).toBe(v.rev)
})
it('T1–T5 逐字段送达，不读取未来航次，拒绝不生成补给传播源',async()=>{
  const v=start('fog-harbor')
  const result=await run(v,5)
  const x=db.read(result.cursor)
  expect(x.tick).toBe(5)
  expect(at(x,2,'east').mind?.beliefs.船况?.value).toBe('空闲')
  expect(at(x,3,'west').mind?.beliefs.库存?.value).toBe('备件充足')
  expect(x.events[2]?.step?.graphs[0]?.edges).toHaveLength(0)
  expect(x.events[3]?.step?.graphs).toHaveLength(0)
  expect(at(x,4,'east').mind?.beliefs.申请?.value).toBe('本次补给延期')
  expect(JSON.stringify(at(x,4,'east'))).not.toMatch(/西塔|west|secret|depart|office|boat|busy/)
  expect(at(x,5,'east').mind?.beliefs.历史航次?.value).toContain('西塔')
  expect(at(x,5,'east').mind?.beliefs.船况?.value).toBe('未知')
  const fork=db.accept(db.preview({...point(x),action:{kind:'fork',name:'另一条航路',tick:4,source:x.rev}}).id)
  expect(log(fork).pending).toHaveLength(0)
  expect(JSON.stringify(at(fork,4,'east'))).not.toContain('西塔')
  expect(readTrial(db.importArchive(db.exportArchive(v.world))).events).toEqual(x.events)
})
it('同一证据只记一次，保护项不变，过期记忆不能反查经历',async()=>{
  const v=start('knight-oath')
  const x=db.read((await run(v,4)).cursor)
  expect(at(x,1,'knight').mind?.pressure).toBe(0)
  const spec=policy(v).minds.knight!
  const m=log(x).minds.knight!
  expect(m.goal).toBe('质疑誓言')
  expect(log(x).minds.guard?.goal).toBe('坚守誓言')
  remember(m,spec,x.events[1]!.step!.observations[0]!,4)
  expect(m.pressure).toBe(2)
  expect(m.memories).toHaveLength(0)
  m.experiences[0]!.reflection='已遗忘细节'
  expect(plannerPrompt(policy(x),'knight',m,4).input).not.toContain('已遗忘细节')
})
it('表决、委托、换届与密令按当时资格独立保存',async()=>{
  const v=start('council')
  const x=db.read((await run(v,3)).cursor)
  expect(values(at(x,1),'court').passed).toBe(true)
  expect(values(at(x,1),'house').passed).toBe(false)
  expect(values(x,'house').passed).toBe(true)
  expect(log(x).graphs.map(g=>g.root)).toEqual(['3/house/order'])
  expect(at(x,3,'old').mind?.beliefs.密令?.value).toBe('封存密卷')
  expect(JSON.stringify(at(x,3,'new'))).not.toMatch(/密令|封存密卷/)
  expect(readTrial(db.importArchive(db.exportArchive(v.world))).events).toEqual(x.events)
  const cycle=structuredClone(policy(v))
  cycle.governments![0]!.delegate='court'
  expect(()=>simulate(cycle,v,undefined,step({old:'yes'}),1)).toThrow('E_CYCLE')
})
it('册立、袭击与保护联合裁决一次，交换响应顺序不变',()=>{
  const v=start('succession')
  const x=save(v,step({king:'gift'}))
  const action=step({king:'crown',elder:'strike',queen:'protect'})
  const p=db.preview({...point(x),action})
  db.reject(p.id)
  const y=save(x,{...action,intents:action.intents.toReversed()})
  expect(log(y)).toEqual(p.events[0]!.step)
  expect(log(y).consequences).toEqual(['次子遇袭幸存'])
  expect(log(y).graphs).toHaveLength(3)
  expect(values(y,'son')).toMatchObject({heir:true,alive:true})
  expect(JSON.stringify(at(y,2,'son'))).not.toMatch(/长子|elder|strike/)
  const rules=structuredClone(policy(x))
  rules.actions.forEach(a=>a.resource='one')
  expect(simulate(rules,x,log(x),action,2).log.graphs).toHaveLength(1)
})
it('失败整步回滚，审批幂等，篡改封存值或伪造审批输入被拒绝',()=>{
  const v=start('golden-kingdom')
  const action=step({king:'tax'})
  action.strategy={...standard,volatility:0.3}
  const p=db.preview({...trial(v),action})
  db.store.db.exec("CREATE TRIGGER fail BEFORE INSERT ON record_version WHEN NEW.kind='fact' BEGIN SELECT RAISE(ABORT,'interrupt'); END")
  expect(()=>db.accept(p.id)).toThrow()
  expect(db.read(point(v)).heads.trial).toBeUndefined()
  db.store.db.exec('DROP TRIGGER fail')
  const next=db.accept(p.id)
  expect(db.accept(p.id).rev).toBe(next.rev)
  const json=db.exportArchive(v.world)
  const {data}=JSON.parse(json)
  expect(data.format).toBe(9)
  const sealed=data.history.at(-1).action
  expect(()=>db.preview({...point(next),action:sealed})).toThrow('E_INPUT')
  sealed.seal.draws[0][0][0]=1
  const sha256=createHash('sha256').update(JSON.stringify(data)).digest('hex')
  expect(()=>db.importArchive(JSON.stringify({data,sha256}))).toThrow('E_ARCHIVE')
  expect(db.list()).toHaveLength(1)
  expect(readTrial(db.importArchive(json)).events).toEqual(next.events)
})
it('请求预算不足、未经授权、未定义意图、取消、过期响应均不写入',async()=>{
  const v=start('golden-kingdom')
  const req:RunRequest={...trial(v),steps:1,budget:1,authorized:true,mode:'model',model:'test',connection:'test',
    actors:['king'],strategy:standard}
  const ask=vi.fn(async()=>'{"choice":"tax"}')
  const controller=new AbortController(),signal=controller.signal
  for(const extra of [{authorized:false},{branch:'canon' as const}])
    await expect(runSimulation(db,{...req,...extra},signal,ask)).rejects.toThrow('E_ACCESS')
  expect((await runSimulation(db,{...req,actors:['king','worker']},signal,ask)).reason).toBe('budget')
  expect(ask).not.toHaveBeenCalled()
  expect((await runSimulation(db,req,signal,async()=>'{"choice":"propose","proposal":"召集大会"}')).reason).toBe('review')
  await expect(runSimulation(db,req,signal,async()=>{controller.abort();return ask()})).rejects.toThrow()
  expect(db.read(point(v)).heads.trial).toBeUndefined()
  await expect(runSimulation(db,req,new AbortController().signal,async()=>{
    save(v,{kind:'advance',tick:1});return ask()
  })).rejects.toThrow('E_STALE')
  expect(readTrial(v).events).toHaveLength(0)
})
it('只从完整步恢复，不重复调用已提交步骤，采纳按正史现值复算',async()=>{
  const v=start('golden-kingdom')
  const req:RunRequest={...trial(v),steps:2,budget:2,authorized:true,mode:'model',model:'test',connection:'test',
    actors:['king'],strategy:standard}
  const response=vi.fn().mockResolvedValueOnce('{"choice":"tax"}').mockRejectedValueOnce(Error('E_TIMEOUT'))
  await expect(runSimulation(db,req,new AbortController().signal,response)).rejects.toThrow('E_TIMEOUT')
  expect(response).toHaveBeenCalledTimes(2)
  expect(readTrial(v).tick).toBe(1)
  db.store.close();db=open()
  const next=db.read((await runSimulation(db,{...req,rev:readTrial(v).rev,steps:1},new AbortController().signal,
    async()=>'{"choice":"tax"}')).cursor)
  expect(values(next,'realm').tax).toBe(12)
  const action=step({king:'tax'})
  const canon=db.accept(db.preview({...point(v),action}).id)
  expect(()=>db.preview({...point(v),action})).toThrow('E_STALE')
  const pending=db.preview({...point(canon),action})
  expect(values(pending.next,'realm').tax).toBe(12)
  expect(values(db.read(point(canon)),'realm').tax).toBe(11)
})
it('升级前的备份能独立恢复，拒绝降版和过大归档',()=>{
  const market=start('time-market')
  const v=start('equipment')
  const file=readdirSync(dir).find(f=>f.endsWith('.bak'))!
  const restored=new Worlds(new Store(join(dir,file)))
  try{
    expect(restored.store.version).toBe(1)
    expect(values(restored.read(point(market)),'lin').timeCredit).toBe(40)
  }finally{restored.store.close()}
  const {data}=JSON.parse(db.exportArchive(v.world))
  data.format=8
  data.replayVersion='wdl-0.2/timeline-1/relations-1'
  const sha256=createHash('sha256').update(JSON.stringify(data)).digest('hex')
  expect(()=>db.importArchive(JSON.stringify({data,sha256}))).toThrow('E_ARCHIVE')
  expect(()=>db.importArchive(' '.repeat(2097153))).toThrow('E_SIZE')
})
it('守恒增减基于原始余额，拒绝临时值写回与重复扣减',()=>{
  const v=start('equipment')
  const t=structuredClone(viewTemplate(v))
  const action=t.model.simulation!.actions[0]!
  delete action.move
  const seed=initial(t,{template:t.key,name:t.name,fields:{}})
  const execute=()=>calculate(t,seed,step({knight:'give'}),'event',0)
  action.effects=[{subject:'knight',key:'attack',value:269}]
  expect(()=>execute()).toThrow('E_PROTECTED')
  action.effects=[{subject:'knight',key:'attack',value:-1,operation:'add'}]
  expect(execute().next.explanations!.knight!.attack!.raw).toBe(99)
  action.effects.push(action.effects[0]!)
  expect(()=>execute()).toThrow('E_CONFLICT')
  action.requires=[{subject:'knight',key:'missing',is:true}]
  expect(()=>execute()).toThrow('E_UNKNOWN')
})
it('授权剧本无模型委托，未送达消息在等待时交付，旧分支不接收新事件',async()=>{
  const x=start('knight-oath')
  const first=await run(x,1)
  const v=db.read(first.cursor)
  expect(first.requests).toBe(0)
  expect(log(v).pending.length).toBe(2)
  const next=db.read((await run(v,1)).cursor)
  expect(log(next).graphs).toHaveLength(0)
  expect(log(next).observations).toHaveLength(2)
  expect(db.read(point(x)).events).toHaveLength(0)
})
it('联盟成员持有票权，只有现任代表能代投，失去委任不会降低通过门槛',()=>{
  const v=start('northern-alliance')
  const action=step(policy(v).script[0]!)
  const orig=simulate(policy(v),v,undefined,action,1)
  expect(orig.effects).toEqual([{subject:'union',key:'passed',value:true}])
  expect(orig.log.minds.north).toBeUndefined()
  const revoked=save(v,{kind:'relation',edge:{from:'north',key:'appoint',to:'northDelegate'},replacement:null})
  const result=save(revoked,action)
  expect(values(result,'union').passed).toBe(false)
  expect(values(result,'union').support).toBe(65)
})

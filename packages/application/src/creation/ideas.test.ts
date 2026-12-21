import {it,expect} from 'vitest'
import {parseReply,parseCreation} from '../../../agent/src/compose'
import {Store} from '../../../storage/src/database'
import {Worlds} from '../worlds'
import {ideasFor,ruleDraft,suggestIdeas} from './ideas'

it('keeps the two source excerpts separate without inferring a calendar date or a fee',()=>{
  const source='最近一年大钟失准。每次划转收取摆差费。'
  const list=suggestIdeas(source,'最近一年大钟失准，始于第7日。每次划转收取摆差费，费率为2%。')
  expect(list).toEqual([{kind:'note',quote:'最近一年大钟失准',origin:'作者原文'},
    {kind:'rule',quote:'每次划转收取摆差费',origin:'作者原文'}])
  expect(ruleDraft(list[1]!)).not.toMatch(/[%\d]/)
  expect(suggestIdeas('设计一个国家',source).map(i=>i.kind)).toEqual(['note','rule'])
  expect(suggestIdeas('设计一个国家','每笔交易收取摆差费3%。')).toEqual([])
  expect(ideasFor('钟表行会在潮汐国开展业务。','已存手稿')).toEqual([])
})

it('downgrades an invented date and prevents ambiguous assertions from entering the graph',()=>{
  const db=new Worlds(new Store(':memory:'))
  try{
    const v=db.create({name:'集市',template:'time-market'})
    const text='最近一年大钟失准'
    const raw=JSON.stringify({kind:'chronicle',title:'第15日发生故障',tick:15})
    expect(parseReply(raw,v,text,false)).toMatchObject({kind:'chronicle',tick:null,title:text})
    expect(parseReply(raw,v,'第15日发生故障',false)).toMatchObject({tick:15})
    expect(parseReply(raw,v,'大钟失准',false)).toMatchObject({tick:null})
    expect(parseReply(raw,v,'第8日大钟失准',false)).toMatchObject({tick:null})
    expect(()=>parseReply('{"kind":"repair","from":"lin","to":"guild","winners":[]}',v,text,true)).toThrow('E_RESPONSE')
    const prose='每次划转收取摆差费'
    const result=parseCreation(JSON.stringify({kind:'creation',text:prose,groups:[{group:'规则',
      edits:[{command:{op:'assert',subject:'guild',predicate:'timeCredit',holder:null,value:5},basis:'stated',
        evidence:[{messageId:'manuscript',quote:prose}]}]}]}),v,new Set(['guild']))
    expect(result?.text).toBe(prose)
    expect(result?.candidates).toBeUndefined()
    expect(result?.warning).toBeTruthy()
  }finally{db.store.close()}
})

it('stores rule text and an undated note independently without changing payment settlement or replay',()=>{
  const db=new Worlds(new Store(':memory:'))
  try{
    const v=db.create({name:'集市',template:'time-market'})
    const [note,rule]=ideasFor('最近一年大钟失准。每次划转收取摆差费。','已存手稿')
    const {world,branch}=v
    const a=db.accept(db.preview({world,branch,rev:v.rev,action:{kind:'note',title:note!.quote,text:note!.quote,
      when:{kind:'unknown'},end:null}}).id)
    const b=db.accept(db.preview({world,branch,rev:a.rev,action:{kind:'manuscript',text:ruleDraft(rule!)}}).id)
    expect(b).toMatchObject({tick:0,events:[],nodes:v.nodes,links:v.links,beliefs:v.beliefs})
    expect(b.timeline!.entries).toMatchObject([{tick:null,when:{kind:'unknown'},text:note!.quote}])
    const paid=db.accept(db.preview({world,branch,rev:b.rev,action:{kind:'act',action:'payTime',args:{amount:7,from:'lin',to:'guild'}}}).id)
    expect(paid.nodes.find(n=>n.id==='guild')!.values.timeCredit).toBe(17)
    expect(paid.nodes.find(n=>n.id==='lin')!.values.timeCredit).toBe(33)
    expect(db.importArchive(db.exportArchive(world)).events).toEqual(paid.events)
  }finally{db.store.close()}
})

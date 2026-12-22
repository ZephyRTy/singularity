import { createHash } from 'node:crypto'
import { afterEach, beforeEach, expect, it } from 'vitest'
import type { AuthorAction, AuthorCommand, WorldView } from '../../contracts/src'
import { Store } from '../../storage/src/database'
import { Worlds } from './worlds'

let db:Worlds
beforeEach(()=>{db = new Worlds(new Store(':memory:'))})
afterEach(()=>db.store.close())

const text = '苏有 30 日寿命。钟表行会以为苏有 80 日，苏向行会报到。'
function batch(...commands:AuthorCommand[]):AuthorAction {
  return {kind:'author',text,draft:{kind:'draft',assumptions:[],edits:commands.map(command=>({
    command,basis:'stated',evidence:[{messageId:'source',quote:text}]
  }))}}
}
const person:AuthorCommand = {op:'create',ref:'@su',type:'person',name:'苏'}
const credit = {op:'assert',subject:'@su',predicate:'timeCredit',holder:null,value:30} as const
const link = {op:'assert',subject:'@su',predicate:'memberOf',holder:null,target:'guild'} as const
const market = ()=>db.create({template:'time-market',name:'集市'})
const preview = (v:WorldView,action:AuthorAction)=>db.preview({world:v.world,branch:'trial',rev:v.rev,action})

it('reviews, rejects and replays prose without mutating the graph, facts, events or clock',()=>{
  const v=market()
  const action={kind:'manuscript' as const,text:'潮汐国\n人们每年交出一个月的寿命。'}
  const request={world:v.world,branch:'trial' as const,rev:v.rev,action}
  for(const bad of [{...action,text:' '},{...action,text:'文'.repeat(8193)},{...action,command:person}]) {
    expect(()=>db.preview({...request,action:bad})).toThrow('E_INPUT')
  }
  const p=db.preview(request)
  expect(p.next).toEqual({nodes:v.nodes,links:v.links,relations:v.relations,beliefs:v.beliefs})
  db.reject(p.id)
  expect(db.read({world:v.world,branch:'canon'})).toEqual(v)
  const approval=db.preview(request)
  action.text='另一段文字'
  const saved=db.accept(approval.id)
  expect(saved.history.at(-1)?.action).toEqual({kind:'manuscript',text:'潮汐国\n人们每年交出一个月的寿命。'})
  expect(saved).toMatchObject({...p.next,events:v.events,tick:v.tick,heads:{canon:v.rev}})
  const next=db.accept(preview(saved,batch(person)).id)
  const archive=db.exportArchive(v.world)
  const {data}=JSON.parse(archive)
  expect(data.format).toBe(5)
  const {world}=db.importArchive(archive)
  expect(db.read({world,branch:'trial'})).toEqual({...next,world})
  expect(db.exportArchive(world)).toBe(archive)
  data.format=4
  const sha256=createHash('sha256').update(JSON.stringify(data)).digest('hex')
  expect(()=>db.importArchive(JSON.stringify({data,sha256}))).toThrow('E_ARCHIVE')
})

it('resolves local refs, isolates belief, requires explicit inference approval and replays evidence',()=>{
  const v = market()
  const action = batch(credit, person, {...credit,holder:'guild',value:80},link)
  action.draft.edits[3]!.basis = 'inferred'
  const p = preview(v,action)
  action.draft.edits[0]!.command = {...credit,value:999}
  const su = p.next.nodes.find(n=>n.name==='苏')!
  expect(su.values.timeCredit).toBe(30)
  expect(p.next.beliefs.find(b=>b.subject===su.id)?.value).toBe(80)
  expect(p.next.links).toContainEqual({from:su.id,key:'memberOf',to:'guild'})
  expect(p.tick).toBe(0)
  expect(p.events).toEqual([])
  expect(()=>db.accept(p.id)).toThrow('E_CONFIRM')
  expect(()=>db.accept({id:p.id,confirmed:[0]})).toThrow('E_CONFIRM')
  expect(db.read({world:v.world,branch:'canon'})).toEqual(v)
  const next = db.accept({id:p.id,confirmed:[3]})
  expect(next.nodes).toContainEqual(su)
  expect(next.history[1]?.action).toMatchObject({text,kind:'author'})
  const paid = db.accept(db.preview({world:v.world,rev:next.rev,branch:'trial',action:{
    kind:'act',action:'payTime',args:{from:su.id,to:'guild',amount:12}
  }}).id)
  expect(paid.nodes.find(n=>n.id===su.id)!.values.timeCredit).toBe(18)
  expect(db.read({world:v.world,branch:'canon'}).nodes).toEqual(v.nodes)
  const archive = db.exportArchive(v.world)
  expect(JSON.parse(archive).data.format).toBe(3)
  const {world} = db.importArchive(archive)
  expect(db.read({world,branch:'trial'})).toEqual({...paid,world})
  expect(db.exportArchive(world)).toBe(archive)
})

it('rejects nonexistent evidence, unsafe refs, type errors and duplicate slots without forking',()=>{
  const v = market()
  const bad = batch(person)
  bad.draft.edits[0]!.evidence[0]!.quote = '编造的原文'
  expect(()=>preview(v,bad)).toThrow('E_EVIDENCE')
  bad.draft.edits[0]!.evidence[0] = {messageId:'other',quote:text}
  expect(()=>preview(v,bad)).toThrow('E_EVIDENCE')
  for (const edits of [
    [person, person], [person,credit,credit], [person,link,link], [link],
    [person,{...link,target:'lin'}], [person,{...link,holder:'lin'}],
    [person,{...credit,holder:'missing'}], [person,{...credit,value:false}],
    [person,{...credit,value:-1}], [{...person,type:'constructor'}],
    [person,{...credit,predicate:'__proto__'}], [person,{...credit,target:'lin'}],
    [person,{...credit,approvedBy:'engine'}]
  ]) expect(()=>preview(v,batch(...edits as AuthorCommand[]))).toThrow()
  const p = preview(v,batch(person))
  db.reject(p.id)
  expect(db.read({world:v.world,branch:'canon'})).toEqual(v)
})

it('preserves older intervals and versions when correcting the same slot twice',()=>{
  const v = market()
  const start = db.accept(db.preview({world:v.world,rev:v.rev,branch:'trial',action:{
    kind:'act',action:'payTime',args:{from:'lin',to:'guild',amount:12}
  }}).id)
  const set = (view:WorldView,value:number)=>db.accept(preview(view,batch({...credit,subject:'lin',value})).id)
  const first = set(start,25)
  const next = set(first,23)
  const balance = (rev:string,tick:number)=>db.store.active(v.world,rev,tick)
    .filter(r=>r.subject_id==='lin' && r.type_key==='timeCredit' && !r.holder_id).map(r=>r.payload)
  expect(balance(next.rev,0)).toEqual(['40'])
  expect(balance(start.rev,1)).toEqual(['28'])
  expect(balance(first.rev,1)).toEqual(['25'])
  expect(balance(next.rev,1)).toEqual(['23'])
  expect(next.events).toEqual(start.events)
  expect(()=>preview(next,batch({...credit,subject:'lin',value:23}))).toThrow('E_NO_CHANGE')
})

it('recomputes derived power from new entities and never asserts protected attributes',()=>{
  const v = db.create({template:'last-memory',name:'记忆'})
  const alive = {...credit,predicate:'alive',value:true}
  const p = preview(v,batch(person,alive,{...link,predicate:'remembers',target:'moon'}))
  expect(p.next.nodes.find(n=>n.id==='moon')!.values.power).toBe(3)
  expect(()=>preview(v,batch({...credit,subject:'moon',predicate:'power'}))).toThrow('E_PROTECTED')
  const sword = db.create({template:'divine-sword',name:'剑'})
  for (const predicate of ['alive','divine','regeneration']) {
    expect(()=>preview(sword,batch({...alive,subject:'moon',predicate,value:false}))).toThrow('E_PROTECTED')
  }
})

it('does not merge namesakes, and rolls back the entire draft if a fact fails',()=>{
  const v = market()
  const p = preview(v,batch({...person,name:'林'},credit))
  expect(p.next.nodes.filter(n=>n.name==='林')).toHaveLength(2)
  db.store.db.exec("CREATE TRIGGER fail BEFORE INSERT ON record_version WHEN NEW.kind='fact' BEGIN SELECT raise(ABORT,'stop'); END;")
  expect(()=>db.accept(p.id)).toThrow('stop')
  expect(db.read({world:v.world,branch:'canon'})).toEqual(v)
})

it('preserves unknowns and never turns a new belief into an objective value',()=>{
  const v = db.create({template:'last-memory',name:'记忆'})
  const belief = {...credit,predicate:'alive',holder:'lin',value:true}
  const first = db.accept(preview(v,batch(person,belief)).id)
  const su = first.nodes.find(n=>n.name==='苏')!
  expect(su.values.alive).toBeNull()
  expect(first.beliefs).toMatchObject([{subject:su.id,holder:'lin',value:true}])
  const second = db.accept(preview(first,batch({...belief,subject:su.id,holder:null,value:false})).id)
  expect(second.nodes.find(n=>n.id===su.id)!.values.alive).toBe(false)
  expect(second.beliefs).toEqual(first.beliefs)
  expect(second.events).toEqual([])
})

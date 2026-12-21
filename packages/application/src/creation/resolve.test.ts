import {afterEach,expect,it} from 'vitest'
import type { AuthorAction,AuthorCommand } from '../../../contracts/src'
import { Store } from '../../../storage/src/database'
import { Worlds } from '../worlds'
import { collisions, resolve } from './resolve'
import { CreationSession } from './session'

let db:Worlds
function start(){
  db=new Worlds(new Store(':memory:'))
  return db.create({template:'time-market',name:'集市'})
}
afterEach(()=>db.store.close())
function batch(...commands:AuthorCommand[]):AuthorAction{
  const text='钟表行会'
  return {kind:'author',text,draft:{kind:'draft',assumptions:[],edits:commands.map(command=>({
    command,basis:'stated',evidence:[{messageId:'source',quote:text}]
  }))}}
}
const guild={op:'create',type:'guild',name:'钟表行会',ref:'@g'} as const

it('requires a named choice among visible namesakes and rechecks the edited name',()=>{
  const view=start()
  const session=new CreationSession(db)
  const next=db.accept(db.preview({world:view.world,branch:'trial',rev:view.rev,action:batch(guild)}).id)
  const {draftId,...action}=session.bind(next,batch({...guild,name:'不同名称'}))
  action.draft.edits[0]!.command=guild
  const change={world:view.world,branch:next.branch,rev:next.rev,action}
  const match=collisions(next,action.draft).get('@g')!
  expect(match.options).toHaveLength(2)
  expect(collisions(view,action.draft).get('@g')!.options).toHaveLength(1)
  expect(()=>session.preview({draftId:draftId!,change,choices:{}})).toThrow('E_IDENTITY')
  expect(()=>session.preview({draftId:draftId!,change,choices:{[match.key]:'guild'}})).toThrow('E_NO_CHANGE')
})

it('resolves aliases throughout a batch, including forward references and belief holders',()=>{
  const v=start()
  const {draft}=batch({op:'assert',subject:'@b',predicate:'timeCredit',holder:'@g',value:5},
    guild,{...guild,ref:'@b'},{op:'assert',subject:'lin',predicate:'memberOf',target:'@b',holder:null})
  const m=collisions(v,draft)
  const result=resolve(v,draft,{[m.get('@g')!.key]:'guild',[m.get('@b')!.key]:'@g'})
  expect(result.draft.edits.map(e=>e.command)).toEqual([{op:'assert',subject:'guild',predicate:'timeCredit',holder:'guild',value:5}])
  expect(result.impact.at(-1)).toContain('已存在')
})

it('avoids a duplicate type key and checks the active time slice only',()=>{
  const v=start()
  const action=batch({...guild,type:'guild2'})
  action.draft.definitions=[{kind:'entity',key:'guild2',label:'行会'}]
  const bound=new CreationSession(db).bind(v,action)
  expect(bound.draft.definitions).toBeUndefined()
  expect(collisions(v,bound.draft).size).toBe(1)
  const point={world:v.world,branch:v.branch,rev:v.rev}
  const later=db.accept(db.preview({...point,action:{kind:'advance',tick:5}}).id)
  const next=db.accept(db.preview({...point,rev:later.rev,action:batch(guild)}).id)
  const past={...next,...db.readAt({...point,rev:next.rev,at:0})}
  expect(collisions(past,bound.draft).get('@g')!.options.map(n=>n.id)).toEqual(['guild'])
  expect(collisions(next,bound.draft).get('@g')!.options).toHaveLength(2)
})

it('offers aliases, short names and near spellings for explicit choice without rebinding other types',async()=>{
  const v=start()
  const {matchName,suggestedEntities}=await import('./matching')
  const action=batch({op:'assert',subject:'guild',predicate:'knownAs',holder:null,value:'时计会、表匠会'})
  action.draft.definitions=[{kind:'string',key:'knownAs',label:'别名',subject:'guild'}]
  const view=db.accept(db.preview({world:v.world,branch:v.branch,rev:v.rev,action}).id)
  const original=view.nodes.find(n=>n.id==='guild')!
  expect(matchName(view,original,'钟表')).toBe('简称')
  expect(matchName(view,original,'钟表公会')).toBe('近似名')
  expect(matchName(view,original,'表匠会')).toBe('别名')
  expect(suggestedEntities(view,'它呢？').map(m=>m.node.id)).toContain('guild')
  expect(suggestedEntities(view,'继续完善时计会').map(m=>m.node.id)).toEqual(['guild'])
  const draft=batch({...guild,name:'表匠会'}, {op:'assert',subject:'@g',predicate:'timeCredit',holder:null,value:1}).draft
  const candidate=collisions(view,draft).get('@g')!
  expect(()=>resolve(view,draft,{})).toThrow('E_IDENTITY')
  expect(resolve(view,draft,{[candidate.key]:'guild'}).draft.edits[0]!.command).toMatchObject({subject:'guild'})
  expect(collisions(view,batch({...guild,name:'表匠会',type:'person'}).draft).size).toBe(0)
})

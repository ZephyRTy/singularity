import {afterEach,beforeEach,expect,it} from 'vitest'
import type {AuthorDraft,WorldView} from '../../../contracts/src'
import {Store} from '../../../storage/src/database'
import {Worlds} from '../worlds'
import {appendGoalLink,goalLinks} from './goal-links'

let db:Worlds,view:WorldView
beforeEach(()=>{
  db=new Worlds(new Store(':memory:'))
  view=db.create({template:'council',name:'王室与议会'})
})
afterEach(()=>db.store.close())

function draft(value='推翻王室',holder:string|null=null,quote=value):AuthorDraft{
  const evidence=[{messageId:'source',quote}]
  return {kind:'draft',assumptions:[],definitions:[{kind:'string',key:'objective',label:'目标',subject:'body'}],
    edits:[
      {basis:'stated',evidence,command:{op:'create',ref:'@r',name:'断冠会',type:'body'}},
      {basis:'stated',evidence,command:{op:'assert',subject:'@r',predicate:'objective',value,holder}}
    ]}
}

it('only links exact, unambiguous, objective goals with evidence',()=>{
  for(const value of ['不再推翻王室','推翻王室的计划','推翻王室或议会','推翻帝国','推翻断冠会','暗中活动的叛军组织']){
    expect(goalLinks(view,draft(value))).toEqual([])
  }
  expect(goalLinks(view,draft('推翻王室','clerk'))).toEqual([])
  expect(goalLinks(view,draft('推翻王室',null,'断冠会'))).toEqual([])
  expect(goalLinks(view,draft('推翻王室',null,'断冠会无意推翻王室'))).toEqual([])
  const description=draft()
  description.definitions![0]!.label='传言'
  expect(goalLinks(view,description)).toEqual([])
  view.nodes.push({id:'other',name:'王室',type:'body',values:{}})
  expect(goalLinks(view,draft())).toEqual([])
})

it('reuses the compatible predicate and respects an explicit link to a new entity',()=>{
  const d=draft('推翻旧朝')
  d.edits.push({...d.edits[0]!,command:{op:'create',ref:'@old',type:'body',name:'旧朝'}})
  d.definitions!.push({kind:'relation',key:'overthrow',subject:'body',target:'body',label:'意图推翻',many:true})
  const [link]=goalLinks(view,d)
  expect(link?.definition).toBeUndefined()
  expect(link?.edit.command).toMatchObject({subject:'@r',target:'@old',predicate:'overthrow'})
  expect(goalLinks(view,d,[link!.edit])).toEqual([])
  appendGoalLink(d,link!)
  expect(goalLinks(view,d)).toEqual([])
})

it('repairs a published goal in a trial without changing the source, overwriting a key or creating a second edge',()=>{
  const d=draft()
  d.definitions!.push({kind:'string',key:'aimsToOverthrow',label:'性质',subject:'body'})
  d.edits.push({...d.edits[1]!,command:{op:'assert',subject:'@r',predicate:'aimsToOverthrow',holder:null,value:'叛军组织'}})
  const {world,rev}=view
  const saved=db.accept(db.preview({world,rev,branch:'canon',action:{kind:'author',text:'叛军组织要推翻王室',draft:d}}).id)
  const [link]=goalLinks(saved)
  expect(link?.label).toBe('断冠会 → 意图推翻 → 王室')
  expect(link?.definition?.key).toBe('aimsToOverthrow2')
  const repair:AuthorDraft={kind:'draft',edits:[],assumptions:[]}
  appendGoalLink(repair,link!)
  const proposal=db.preview({world,rev:saved.rev,branch:'trial',action:{kind:'author',text:'推翻王室',draft:repair}})
  const next=db.accept({id:proposal.id,confirmed:[0]})
  expect(next.links).toHaveLength(saved.links.length+1)
  expect(next.nodes).toEqual(saved.nodes)
  expect(goalLinks(next)).toEqual([])
  expect(goalLinks(db.read({world,branch:'canon'}))).toHaveLength(1)
})

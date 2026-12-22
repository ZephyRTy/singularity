import {afterEach,beforeEach,expect,it} from 'vitest'
import {mkdtempSync,readdirSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import type {Action,AuthorAction,AuthorCommand,Definition,RelationVersion,WorldView} from '../../contracts/src'
import {Store} from '../../storage/src/database'
import {Worlds} from './worlds'
import {resolve} from './creation/resolve'

let db:Worlds,dir:string
beforeEach(()=>{dir=mkdtempSync(join(tmpdir(),'relation-'));db=new Worlds(new Store(join(dir,'world.db')))})
afterEach(()=>{db.store.close();rmSync(dir,{recursive:true,force:true})})
const start=()=>db.create({name:'北方联盟',template:'empty-world'})
const point=({world,branch,rev}:WorldView)=>({world,branch,rev})
const preview=(v:WorldView,action:Action)=>db.preview({...point(v),action})
const save=(v:WorldView,a:Action)=>db.accept(preview(v,a).id)
const read=(v:WorldView,at:number)=>db.readAt({...point(v),at})
const define=(parallel=false):Definition=>({kind:'relation',key:'signs',subject:'entity',target:'entity',
  label:'签署方',many:true,relation:{parallel,attributes:[
    {key:'power',label:'票权',type:'integer',minimum:0,maximum:100},
    {key:'veto',label:'否决权',type:'boolean'},{key:'office',label:'职位',type:'string'}
  ]}})
const node=(ref:string,name:string):AuthorCommand=>({op:'create',ref,type:'entity',name})
const signs=(subject:string,target:string,power:number):AuthorCommand=>({
  op:'assert',subject,target,predicate:'signs',holder:null,attributes:{power,veto:false,office:'代表'}
})
function draft(commands:AuthorCommand[],definitions?:Definition[]):AuthorAction{
  const text='两国签署两项协定'
  return {kind:'author',text,draft:{kind:'draft',...(definitions?{definitions}:{}),assumptions:[],
    edits:commands.map(command=>({command,basis:'stated',evidence:[{messageId:'source',quote:text}]}))}}
}
function treaties(){
  return draft([node('@a','甲国'),node('@b','乙国'),node('@t','贸易协定'),node('@p','和平协定'),
    signs('@a','@t',50),signs('@b','@t',30),signs('@a','@p',10),signs('@b','@p',20)],[define()])
}
function change({id,from,key,to,attributes}:RelationVersion,power:number|null):Extract<Action,{kind:'relationEdit'}>{
  return {kind:'relationEdit',id,edge:{from,key,to},attributes:power===null?null:{...attributes,power}}
}
it('keeps two agreements independent across corrections, cuts, deletion, restart and v8 import',()=>{
  const initial=start()
  const review=preview(initial,treaties())
  expect(db.store.version).toBe(1)
  db.reject(review.id)
  const a=save(initial,treaties())
  expect(db.store.version).toBe(4)
  expect(readdirSync(dir).filter(f=>f.endsWith('.bak'))).toHaveLength(1)
  const [first,second,other]=a.relations!
  expect(first!.id).not.toBe(first!.versionId)
  const b=save(a,{kind:'advance',tick:5})
  const c=save(b,change(first!,20))
  expect(c.relations!.find(r=>r.id===first!.id)).toMatchObject({validFrom:5,sourceRev:c.rev,attributes:{power:20}})
  const d=save(c,change(first!,25))
  expect(d.relationHistory!.filter(r=>r.id===first!.id)).toMatchObject([
    {validFrom:0,validTo:5,sourceRev:a.rev,attributes:{power:50}},
    {validFrom:5,validTo:null,sourceRev:d.rev,attributes:{power:25}}
  ])
  expect(read(c,5).relations!.find(r=>r.id===first!.id)?.attributes.power).toBe(20)
  expect(read(d,4).relations![0]?.attributes.power).toBe(50)
  const cut=save(d,{kind:'fork',name:'提前退盟',source:d.rev,tick:3})
  expect(cut.relations![0]).toEqual(first)
  const alt=save(cut,change(first!,null))
  expect(alt.relations).toHaveLength(3)
  const e=save(d,{kind:'remove',entity:first!.to})
  expect(e.relations).toHaveLength(2)
  expect(e.relations).toContainEqual(other)
  expect(e.relations).not.toContainEqual(second)
  expect(read(e,4).relations).toHaveLength(4)
  const archive=db.exportArchive(e.world)
  expect(JSON.parse(archive).data.format).toBe(8)
  db.store.close()
  db=new Worlds(new Store(join(dir,'world.db')))
  expect(db.read(point(e))).toEqual(e)
  const clean=new Worlds(new Store(':memory:'))
  try{
    const fresh=clean.importArchive(archive)
    expect(fresh).toEqual({...e,world:fresh.world})
    expect(clean.store.version).toBe(4)
  }finally{clean.store.close()}
  const copy=db.importArchive(archive)
  expect(copy).toEqual({...e,world:copy.world})
  expect(db.read({...point(alt),world:copy.world}).relations).toEqual(alt.relations)
  expect(db.exportArchive(copy.world)).toBe(archive)
  expect(db.exportArchive(start().world)).toContain('"format":2')
})
it('replays backdated versions, rejects impossible dependencies and hides details from a character',()=>{
  const a=save(start(),treaties()),first=a.relations![0]!
  const b=save(a,{kind:'advance',tick:8})
  const c=save(b,change(first,10))
  const d=save(c,{kind:'date',tick:3,edit:change(first,30)})
  expect([2,3,7,8].map(at=>read(d,at).relations!.find(r=>r.id===first.id)?.attributes.power)).toEqual([50,30,30,10])
  expect(()=>preview(d,{kind:'date',tick:5,edit:change(first,null)})).toThrow('E_HISTORY_IMPACT')
  expect(db.readAt({...point(d),at:8,perspective:first.from})).toMatchObject({links:[],relations:[],relationHistory:[]})
})
it('rejects out-of-range, unknown or forged attributes, ambiguous edits and duplicate slots',()=>{
  const a=save(start(),treaties()),r=a.relations![0]!
  const {from,key,to}=r
  for(const attrs of [{power:101},{power:1.5},{power:'5'},{foo:2},{veto:1},{office:false}]){
    expect(()=>preview(a,{...change(r,1),attributes:attrs} as unknown as Action)).toThrow('E_TYPE')
  }
  expect(()=>preview(a,change({...r,to:from},3))).toThrow('E_REF')
  expect(()=>preview(a,change(r,50))).toThrow('E_NO_CHANGE')
  expect(()=>preview(a,{kind:'relation',edge:{from,key,to},replacement:null})).toThrow('E_ACCESS')
  expect(()=>preview(a,draft([signs(from,to,3)]))).toThrow('E_CONFLICT')
  const mixed=treaties()
  Object.assign(mixed.draft.edits[4]!.command,{value:4})
  expect(()=>preview(a,mixed)).toThrow('E_DRAFT')
  const invalid=treaties()
  Object.assign(invalid.draft.edits[4]!.command,{id:'forged'})
  expect(()=>preview(a,invalid)).toThrow('E_DRAFT')
  expect(()=>preview(a,draft([signs(from,from,10)]))).toThrow('E_REF')
  expect(()=>preview(a,{kind:'define',definitions:[{...define(true),many:false} as Definition]})).toThrow('E_TYPE')
})
it('preserves independent parallel contracts on repair, blocks ambiguous coalescing and retains storage version',()=>{
  for(const parallel of [true,false]){
    const a=save(start(),draft([node('@a','甲国'),node('@b','甲国'),node('@p','协定'),
      signs('@a','@p',50),signs('@b','@p',30)],[define(parallel)]))
    const [from,to]=a.nodes.map(n=>n.id)
    const repair:Action={kind:'repair',from:from!,to:to!,winners:[]}
    if(!parallel){expect(()=>preview(a,repair)).toThrow('E_REPAIR_BLOCKED');continue}
    const b=save(a,repair)
    expect(b.relations!.map(r=>r.id).sort()).toEqual(a.relations!.map(r=>r.id).sort())
    expect(b.relations!.map(r=>r.attributes.power).sort()).toEqual([30,50])
    expect(db.store.version).toBe(4)
    const r=b.relations![0]!
    const extra=draft([signs(r.from,r.to,40)])
    expect(resolve(b,extra.draft,{}).draft.edits).toHaveLength(1)
    expect(save(b,extra).relations).toHaveLength(3)
  }
})
it('rolls back the first upgrade and rejects downgraded or corrupt archives without creating a world',()=>{
  const a=start()
  const p=preview(a,treaties())
  db.store.db.exec("CREATE TRIGGER fail BEFORE INSERT ON record_version BEGIN SELECT RAISE(ABORT,'interrupt'); END")
  expect(()=>db.accept(p.id)).toThrow('interrupt')
  expect(db.store.version).toBe(1)
  expect(db.read(point(a))).toEqual(a)
  db.store.db.exec('DROP TRIGGER fail')
  const b=db.accept(p.id)
  expect(db.accept(p.id).rev).toEqual(b.rev)
  const original=db.exportArchive(a.world)
  for(const downgrade of [true,false]){
    const {data}=JSON.parse(original)
    if(downgrade)Object.assign(data,{format:7,replayVersion:'wdl-0.2/timeline-1'})
    else data.history[1].action.draft.edits[4].command.attributes.power=-5
    const sha256=createHash('sha256').update(JSON.stringify(data)).digest('hex')
    expect(()=>db.importArchive(JSON.stringify({data,sha256}))).toThrow('E_ARCHIVE')
    expect(db.list()).toHaveLength(1)
  }
})

it('keeps the original legacy source when an older fragment closes after an upgrade',()=>{
  const old=db.create({template:'resonance',name:'旧世界'})
  const edge=old.links[0]!
  expect(old.relations![0]?.sourceRev).toBe(old.rev)
  save(start(),treaties())
  const later=save(old,{kind:'advance',tick:4})
  const closed=save(later,{kind:'relation',edge,replacement:null})
  expect(read(closed,2).relations).toMatchObject([{sourceRev:old.rev,validTo:4}])
  expect(closed.relations).toEqual([])
  expect(JSON.parse(db.exportArchive(closed.world)).data.format).toBe(6)
})

it('edits only the selected parallel link, checks cardinality, and rejects stale approval',()=>{
  const a=save(start(),draft([node('@a','甲国'),node('@p','联盟'),signs('@a','@p',50),signs('@a','@p',20)],[define(true)]))
  const [first,second]=a.relations!
  const expired=preview(a,change(first!,null))
  const b=save(a,change(first!,40))
  expect(()=>db.accept(expired.id)).toThrow('E_STALE')
  expect(b.relations).toContainEqual(second)
  expect(save(b,change(first!,null)).relations).toEqual([second])
  const single=define()
  if(single.kind!=='relation')throw Error()
  single.many=false
  expect(()=>preview(start(),draft([node('@a','甲国'),node('@b','乙国'),node('@p','联盟'),
    signs('@a','@p',10),signs('@a','@b',20)],[single]))).toThrow('E_CONFLICT')
})

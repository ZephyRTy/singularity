import {createHash} from 'node:crypto'
import {mkdtempSync,readdirSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {afterEach,beforeEach,expect,it} from 'vitest'
import {Store} from '../../storage/src/database'
import {Worlds} from './worlds'
import {calendarWindow,formatTick,viewTemplate} from '../../templates/src'
import {buildPrompt,parseReply} from '../../agent/src/compose'
import type {Action,AuthorCommand,AuthorAction,Chronicle,WorldView} from '../../contracts/src'

let db:Worlds
beforeEach(()=>{db=new Worlds(new Store(':memory:'))})
afterEach(()=>db.store.close())
const start=(template='empty-world')=>db.create({name:'编年史',template})
const point=({world,branch,rev}:WorldView)=>({world,branch,rev})
const save=(v:WorldView,action:Action)=>db.accept(db.preview({...point(v),action}).id)
const read=(v:WorldView,at:number)=>db.readAt({...point(v),at})
const note=(title:string,when:Chronicle['when']):Chronicle=>({kind:'note',when,title,text:title,end:null})
const pay=(amount:number)=>({kind:'act' as const,action:'payTime',args:{from:'lin',to:'guild',amount}})
const author=(...commands:AuthorCommand[]):AuthorAction=>({kind:'author',text:'原文',draft:{kind:'draft',assumptions:[],
  edits:commands.map(command=>({command,basis:'stated',evidence:[{messageId:'source',quote:'原文'}]}))}})
const country=():AuthorAction=>{
  const a=author({op:'create',type:'country',ref:'@c',name:'帝国'},
    {op:'create',type:'city',ref:'@n',name:'北境城'},{op:'create',type:'city',ref:'@g',name:'黄金城'},
    {op:'assert',predicate:'capital',subject:'@c',target:'@n',holder:null},
    {op:'assert',predicate:'motto',subject:'@c',value:'向海',holder:null})
  a.draft.definitions=[{kind:'entity',key:'country',label:'国家'},{kind:'entity',key:'city',label:'城市'},
    {kind:'relation',key:'capital',label:'首都',subject:'country',target:'city',many:false},
    {kind:'string',key:'motto',label:'格言',subject:'country'}]
  return a
}
it('separates cursor, clock and revision, including character knowledge',()=>{
  const a=start('time-market')
  const b=save(a,pay(12))
  expect(read(b,0)).toMatchObject({clock:1,tick:0,events:[]})
  expect(read(b,0)).not.toHaveProperty('history')
  expect(read(b,0).nodes.find(n=>n.id==='lin')!.values.timeCredit).toBe(40)
  expect(read(b,1).nodes.find(n=>n.id==='lin')!.values.timeCredit).toBe(28)
  const known=db.readAt({...point(b),at:1,perspective:'guild'})
  expect(known.events).toEqual([])
  expect(known.nodes.find(n=>n.id==='lin')!.values.timeCredit).toBe(100)
  expect(()=>read(a,1)).toThrow('E_TIME_RANGE')
  expect(()=>read(a,0.5)).toThrow('E_TIME_RANGE')
  expect(()=>db.readAt({...point(a),at:0,perspective:'other'})).toThrow('E_SCOPE')
  expect(db.read(point(b))).toEqual(b)
})
it('resolves relative dates, moves their dependants and rejects cycles',()=>{
  const a=save(start(),note('终战',{kind:'unknown'}))
  const b=save(a,note('迁都',{kind:'offset',ref:a.rev,delta:3}))
  expect(b.timeline!.entries[1]!.tick).toBeNull()
  const c=save(b,{kind:'move',ref:a.rev,when:{kind:'exact',tick:-12}})
  expect(c.timeline!.entries.map(e=>e.tick)).toEqual([-12,-9])
  expect(()=>save(c,{kind:'move',ref:a.rev,when:{kind:'before',ref:b.rev,delta:0}})).toThrow('E_TIME_ORDER')
  const d=save(c,note('战争',{kind:'window',from:-20,to:-12}))
  expect(db.timeline({...point(d),from:-12,to:-9}).map(e=>e.title)).toEqual(['终战'])
  expect(d.events).toEqual([])
  expect(d.tick).toBe(0)
  expect(db.exportArchive(db.importArchive(db.exportArchive(d.world)).world)).toBe(db.exportArchive(d.world))
})
it('converts negative dates without inventing a year zero and advances without events',()=>{
  const calendar={name:'新历',unit:'年',anchor:1,span:360,zero:false}
  const a=save(start(),{kind:'calendar',calendar})
  expect([-1,0,359,360].map(n=>formatTick(calendar,n))).toEqual(['新历 -1 年 +359','新历 1 年','新历 1 年 +359','新历 2 年'])
  expect(calendarWindow(calendar,2)).toEqual({kind:'window',from:360,to:720})
  expect(calendarWindow(calendar,-1).from).toBe(-360)
  expect(()=>calendarWindow(calendar,0)).toThrow('E_TIME_RANGE')
  expect(save(a,note('政变',calendarWindow(calendar,2))).timeline!.entries[0]!.tick).toBeNull()
  const second=save(db.read({world:a.world,branch:'canon'}),{kind:'calendar',calendar:{...calendar,anchor:1000,zero:true}})
  expect(second.timeline!.entries[0]!.when).toEqual(calendarWindow(calendar,2))
  expect(save(second,{kind:'advance',tick:360})).toMatchObject({tick:360,events:[]})
})
it('edits a past capital, moves the boundary, ends a lifetime and forks before the change',()=>{
  const a=save(start(),note('灭亡',{kind:'exact',tick:0}))
  const b=save(a,{kind:'date',tick:-463,edit:country()})
  expect(b.nodes.find(n=>n.type==='country')!.values.motto).toBe('向海')
  expect(viewTemplate(b).model.entityTypes.country?.label).toBe('国家')
  expect(viewTemplate(db.read(point(a))).model.entityTypes.country).toBeUndefined()
  const edge=b.links[0]!
  const gold=b.nodes.find(n=>n.name==='黄金城')!.id
  const c=save(b,{kind:'date',tick:-231,edit:{kind:'relation',edge,replacement:{...edge,to:gold}}})
  expect(read(b,-230).links).toEqual([edge])
  expect(read(c,-232).links).toEqual([edge])
  expect(read(c,-231).links[0]!.to).toBe(gold)
  const d=save(c,{kind:'remove',entity:edge.from})
  expect(read(d,0).links).toHaveLength(0)
  expect(read(d,-1).links[0]!.to).toBe(gold)
  const e=save(d,{kind:'move',ref:c.rev,when:{kind:'exact',tick:-200}})
  expect(read(e,-231).links).toEqual([edge])
  const f=save(e,{kind:'fork',name:'留都',source:e.rev,tick:-232})
  expect(f.branch).toMatch(/^trial-/)
  expect(f.timeline!.entries).toHaveLength(1)
  const g=save(f,{kind:'advance',tick:1})
  expect(g.links).toEqual([edge])
  const alt=save(e,{kind:'fork',name:'另一个结局',source:e.rev,tick:-1})
  expect(alt.links[0]!.to).toBe(gold)
  const archive=db.exportArchive(e.world)
  expect(JSON.parse(archive).data.format).toBe(6)
  const imported=db.importArchive(archive)
  expect(db.exportArchive(imported.world)).toBe(archive)
  expect(db.read({world:imported.world,branch:g.branch})).toEqual({...db.read(point(g)),world:imported.world})
})
it('blocks retrospective invalidation and clips later payments at the fork',()=>{
  const a=save(start('time-market'),pay(12))
  const b=save(a,pay(25))
  const edit=author({op:'assert',subject:'lin',predicate:'timeCredit',holder:null,value:10})
  expect(()=>save(b,{kind:'date',tick:0,edit})).toThrow('E_HISTORY_IMPACT')
  const f=save(b,{kind:'fork',source:b.rev,tick:1,name:'另一条线'})
  expect(f.events).toHaveLength(1)
  expect(save(f,{kind:'advance',tick:2}).nodes.find(n=>n.id==='lin')!.values.timeCredit).toBe(28)
  expect(db.read(point(b)).nodes.find(n=>n.id==='lin')!.values.timeCredit).toBe(3)
})
it('validates structured extensions and passes only approved types to later prompts',()=>{
  const a=start()
  const result=parseReply(JSON.stringify(country().draft),a,'原文',false)
  if(result.kind!=='author') throw Error('expected draft')
  const b=save(a,result)
  expect(JSON.parse(buildPrompt(b,'设计国家',false).input).predicates.capital.label).toBe('首都')
  for(const key of ['constructor','entity','prototype','a-b','__proto__']){
    expect(()=>save(b,{kind:'define',definitions:[{kind:'entity',key,label:'错误'}]})).toThrow()
  }
  expect(()=>save(b,{kind:'define',definitions:[{kind:'integer',key:'size',label:'大小',subject:'missing'}]})).toThrow('E_TYPE')
  expect(parseReply('{"kind":"chronicle","title":"迁都","tick":null}',b,'终战之后迁都',false)).toMatchObject({kind:'chronicle',tick:null,text:'终战之后迁都'})
})

it('keeps event order and before-values for two payments at one instant',()=>{
  const a=save(start('time-market'),pay(12))
  const b=save(a,{kind:'date',tick:1,edit:pay(2)})
  expect(b.events.map(e=>e.writes?.find(w=>w.subject==='lin')?.before)).toEqual([40,28])
  expect(read(b,0).nodes.find(n=>n.id==='lin')!.values.timeCredit).toBe(40)
  expect(read(b,1).nodes.find(n=>n.id==='lin')!.values.timeCredit).toBe(26)
  expect(db.store.records(b.world,b.rev).every(r=>r.valid_to==null||r.valid_to>r.valid_from)).toBe(true)
  expect(db.importArchive(db.exportArchive(b.world)).events).toEqual(b.events)
})

it('restores a file-backed v1 snapshot after an interrupted first time write',()=>{
  const root=mkdtempSync(join(tmpdir(),'chronicle-'))
  const file=join(root,'old.db')
  const legacy=new Worlds(new Store(file))
  try {
    const v=legacy.create({name:'原稿',template:'time-market'})
    const request=legacy.preview({...point(v),action:{kind:'advance',tick:9}})
    legacy.store.db.exec("CREATE TEMP TRIGGER fail BEFORE INSERT ON revision BEGIN SELECT RAISE(ABORT,'interrupted'); END")
    expect(()=>legacy.accept(request.id)).toThrow('interrupted')
    expect(legacy.store.db.prepare('PRAGMA user_version').get()?.user_version).toBe(1)
    expect(legacy.read(point(v))).toEqual(v)
    const backup=new Worlds(new Store(join(root,readdirSync(root).find(f=>f.endsWith('.bak'))!)))
    try {expect(backup.read(point(v))).toEqual(v)} finally {backup.store.close()}
    legacy.store.db.exec('DROP TRIGGER fail')
    expect(legacy.accept(request.id).tick).toBe(9)
    expect(legacy.store.db.prepare('PRAGMA user_version').get()?.user_version).toBe(2)
  } finally {legacy.store.close();rmSync(root,{recursive:true,force:true})}
})

it('revalidates recovered proposals and allows custom booleans to change over time',()=>{
  const a=start()
  const setup=country()
  setup.draft.definitions!.push({kind:'boolean',key:'independent',label:'独立',subject:'country'})
  setup.draft.edits.push(author({op:'assert',subject:'@c',predicate:'independent',value:true,holder:null}).draft.edits[0]!)
  const pending=db.preview({...point(a),action:setup})
  const recovered=db.recover(a.world)!
  const replacement=db.preview(recovered)
  expect(()=>db.accept(pending.id)).toThrow('E_STALE')
  const b=db.accept(replacement.id)
  expect(db.recover(a.world)).toBeNull()
  const c=save(b,{kind:'advance',tick:10})
  const subject=c.nodes.find(n=>n.type==='country')!.id
  const d=save(c,author({op:'assert',subject,predicate:'independent',value:false,holder:null}))
  expect(read(d,9).nodes.find(n=>n.id===subject)!.values.independent).toBe(true)
  expect(read(d,10).nodes.find(n=>n.id===subject)!.values.independent).toBe(false)
})

it('rejects incompatible replay versions and broken fork references without partial copies',()=>{
  const a=save(start(),note('元年',{kind:'exact',tick:0}))
  save(a,{kind:'fork',name:'假设',tick:0,source:a.rev})
  const raw=db.exportArchive(a.world)
  for(const invalid of ['version','source']){
    const {data}=JSON.parse(raw)
    if(invalid==='version')data.replayVersion='future'
    else data.history.at(-1).action.source=data.history.at(-1).rev
    const sha256=createHash('sha256').update(JSON.stringify(data)).digest('hex')
    expect(()=>db.importArchive(JSON.stringify({data,sha256}))).toThrow('E_ARCHIVE')
    expect(db.list()).toHaveLength(1)
  }
})

it('links a founding to a previously written ending, then moves it and forks without foreknowledge',()=>{
  const first=save(start(),note('帝国灭亡',{kind:'exact',tick:0}))
  const origin=save(first,{kind:'date',tick:-463,edit:country(),until:{ref:first.rev,index:0}})
  const edge=read(origin,-232).links[0]!
  const gold=origin.nodes.find(n=>n.name==='黄金城')!.id
  const move=save(origin,{kind:'date',tick:-231,edit:{kind:'relation',edge,replacement:{...edge,to:gold}}})
  expect(read(origin,-187).links).toEqual([edge])
  expect(read(move,-187).links[0]?.to).toBe(gold)
  expect(read(move,0).links).toEqual([])
  expect(read(move,0).nodes.map(n=>n.id)).not.toContain(edge.from)
  expect(()=>save(move,{kind:'move',ref:first.rev,when:{kind:'exact',tick:-305}})).toThrow('E_HISTORY_IMPACT')
  const earlier=save(move,{kind:'move',ref:first.rev,when:{kind:'exact',tick:-30}})
  expect(read(earlier,-30).links).toEqual([])
  expect(read(move,-30).links).toHaveLength(1)
  const alt=save(earlier,{kind:'fork',source:earlier.rev,tick:-232,name:'未迁都'})
  expect(save(alt,{kind:'advance',tick:1}).links).toEqual([edge])
  const imported=db.importArchive(db.exportArchive(first.world))
  expect(read(imported,-30).links).toEqual([])
  expect(read(imported,-31).links[0]?.to).toBe(gold)
})

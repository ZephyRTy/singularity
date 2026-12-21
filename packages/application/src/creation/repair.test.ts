import {afterEach,beforeEach,expect,it} from 'vitest'
import {createHash} from 'node:crypto'
import {mkdtempSync,readdirSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import type {Action,AuthorAction,AuthorCommand,WorldView} from '../../../contracts/src'
import {draftEntityId} from '../../../contracts/src'
import {Store} from '../../../storage/src/database'
import {Worlds} from '../worlds'

let db:Worlds
beforeEach(()=>{db=new Worlds(new Store(':memory:'))})
afterEach(()=>db.store.close())
const point=({world,branch,rev}:WorldView)=>({world,branch,rev})
const save=(view:WorldView,action:Action)=>db.accept(db.preview({...point(view),action}).id)
const start=()=>db.create({template:'time-market',name:'集市'})
function duplicate(...extra:AuthorCommand[]):AuthorAction{
  const text='赛琳加入钟表行会。林也是其成员。'
  const commands:AuthorCommand[]=[
    {op:'create',type:'guild',name:'钟表行会',ref:'@g'},
    {op:'create',type:'person',name:'赛琳',ref:'@s'},
    {op:'assert',subject:'@s',predicate:'memberOf',target:'@g',holder:null},
    {op:'assert',subject:'lin',predicate:'memberOf',target:'@g',holder:null},...extra]
  return {kind:'author',text,draft:{kind:'draft',assumptions:[],edits:commands.map(command=>({
    command,basis:'stated',evidence:[{messageId:'source',quote:text}]
  }))}}
}
const pair=(view:WorldView)=>({from:draftEntityId(view.rev,0),to:'guild'})
const repair=(view:WorldView,winners:string[]=[]):Action=>({kind:'repair',...pair(view),winners})

it('previews the actual records, migrates both edge endpoints, deduplicates and preserves earlier slices',()=>{
  const action=duplicate({op:'assert',subject:'@g',predicate:'head',target:'@s',holder:null},
    {op:'assert',subject:'@s',predicate:'timeCredit',holder:'@g',value:20})
  action.draft.definitions=[{kind:'relation',key:'head',label:'会长',subject:'guild',target:'person',many:false}]
  const a=save(start(),action)
  const b=save(a,{kind:'advance',tick:4})
  const report=db.inspectRepair({...point(b),...pair(a)})
  expect(report.blocked).toEqual([])
  expect(report.conflicts).toHaveLength(0)
  expect(report.sides[0]!.references.map(r=>r.rev)).toContain(a.rev)
  expect(report.sides[0]!.facts).toContain('可交易寿命 · 未知')
  expect(report.sides[1]!.facts.join()).toMatch(/10日/)
  expect(report.sides[1]!.facts.join()).toMatch(/100日/)
  const p=db.preview({...point(b),action:repair(a)})
  expect(p.impact?.join()).toContain('去重')
  expect(db.read(point(b))).toEqual(b)
  const c=db.accept(p.id)
  expect(c.nodes.filter(n=>n.type==='guild')).toHaveLength(1)
  expect(c.nodes.find(n=>n.id==='guild')!.values.timeCredit).toBe(10)
  expect(c.links.filter(l=>l.to==='guild').map(l=>l.from).sort()).toEqual(['lin',draftEntityId(a.rev,1)])
  expect(c.links).toContainEqual({from:'guild',to:draftEntityId(a.rev,1),key:'head'})
  expect(c.beliefs.map(b=>[b.holder,b.value])).toEqual(expect.arrayContaining([['guild',100],['guild',20]]))
  expect(db.readAt({...point(c),at:3}).nodes).toEqual(b.nodes)
  expect(db.read(point(b)).links).toEqual(b.links)
  expect(()=>db.preview({...point(c),action:{kind:'move',ref:c.rev,when:{kind:'exact',tick:1}}})).toThrow('E_HISTORY_IMPACT')
  const fork=save(c,{kind:'fork',tick:4,source:c.rev,name:'回放'})
  expect(fork.links).toEqual(c.links)
  const archive=db.exportArchive(c.world)
  expect(JSON.parse(archive).data.format).toBe(7)
  const restored=db.importArchive(archive)
  expect(restored.links).toEqual(c.links)
  expect(db.exportArchive(restored.world)).toBe(archive)
  const {data}=JSON.parse(archive)
  data.format=6
  const sha256=createHash('sha256').update(JSON.stringify(data)).digest('hex')
  expect(()=>db.importArchive(JSON.stringify({data,sha256}))).toThrow('E_ARCHIVE')
  expect(db.list()).toHaveLength(2)
  expect(()=>db.accept(p.id)).not.toThrow()
})

it('requires a winner in every conflicting slot, including holder beliefs, and isolates the trial',()=>{
  const action=duplicate({op:'assert',subject:'lin',holder:'@g',predicate:'timeCredit',value:30},
    {op:'assert',subject:'guild',holder:null,predicate:'status',value:'旧'},
    {op:'assert',subject:'@g',holder:null,predicate:'status',value:'新'})
  action.draft.definitions=[{kind:'string',key:'status',label:'身份',subject:'guild'}]
  const a=save(start(),action)
  const report=db.inspectRepair({...point(a),...pair(a)})
  expect(report.conflicts).toHaveLength(2)
  const choices=report.conflicts.map(opts=>opts.find(o=>o.label.includes('100日')||o.label.endsWith('新'))!.id)
  for(const winners of [[],[choices[0]!],['bad','rumor'],[...choices,'bad'],[choices[0]!,choices[0]!]]){
    expect(()=>db.preview({...point(a),action:repair(a,winners)})).toThrow()
  }
  const p=db.preview({...point(a),branch:'trial',action:repair(a,choices)})
  const b=db.accept(p.id)
  expect(b.nodes.find(n=>n.id==='guild')!.values.status).toBe('新')
  expect(b.beliefs.map(b=>b.value)).toEqual([100])
  expect(db.read({world:a.world,branch:'canon'})).toMatchObject({rev:a.rev,nodes:a.nodes,links:a.links,beliefs:a.beliefs})
  expect(db.inspectRepair({...point(a),...pair(a)})).toEqual(report)
  expect(()=>db.inspectRepair({...point(b),...pair(a)})).toThrow('E_IDENTITY')
  expect(()=>db.inspectRepair({...point(a),...pair(a),to:'lin'})).toThrow('E_IDENTITY')
  const extra={...point(a),...pair(a),perspective:'lin'}
  expect(()=>db.inspectRepair(extra)).toThrow('E_INPUT')
  expect(()=>db.preview({...point(a),action:{kind:'date',tick:0,edit:repair(a)} as Action})).toThrow()
})

it('reports template, balance, event and self-loop blockers without altering any history',()=>{
  const action=duplicate({op:'assert',subject:'@g',holder:null,predicate:'timeCredit',value:5},
    {op:'assert',subject:'@g',holder:null,predicate:'peer',target:'guild'})
  action.draft.definitions=[{kind:'relation',key:'peer',label:'同盟',subject:'guild',target:'guild',many:true}]
  const a=save(start(),action)
  const b=save(a,{kind:'act',action:'payTime',args:{from:pair(a).from,to:'lin',amount:1}})
  const report=db.inspectRepair({...point(b),...pair(a)})
  expect(report.blocked.join()).toMatch(/自环/)
  expect(report.blocked.join()).toMatch(/余额/)
  expect(report.blocked.join()).toMatch(/参与过事件/)
  expect(report.sides[0]!.references.map(r=>r.rev)).toContain(b.rev)
  expect(db.inspectRepair({...point(b),from:'guild',to:pair(a).from}).blocked.join()).toMatch(/初始对象/)
  expect(()=>db.preview({...point(b),action:repair(a)})).toThrow('E_REPAIR_BLOCKED')
  expect(()=>db.inspectRepair({...point(a),...pair(a)})).toThrow('E_STALE')
  expect(db.read(point(b))).toEqual(b)
})

it('backs up v2 before a repair, rolls back on failure and never downgrades on a later time command',()=>{
  const dir=mkdtempSync(join(tmpdir(),'repair-'))
  db.store.close()
  db=new Worlds(new Store(join(dir,'worlds.sqlite')))
  try{
    const a=save(start(),duplicate())
    const b=save(a,{kind:'advance',tick:1})
    expect(db.store.version).toBe(2)
    const p=db.preview({...point(b),action:repair(a)})
    db.store.db.exec("CREATE TEMP TRIGGER failed BEFORE INSERT ON revision BEGIN SELECT RAISE(ABORT,'stop'); END")
    expect(()=>db.accept(p.id)).toThrow('stop')
    expect(db.store.version).toBe(2)
    expect(db.read(point(b))).toEqual(b)
    const backup=new Worlds(new Store(join(dir,readdirSync(dir).find(f=>f.includes('.v2-'))!)))
    try{expect(backup.read(point(b))).toEqual(b)}finally{backup.store.close()}
    db.store.db.exec('DROP TRIGGER failed')
    save(db.accept(p.id),{kind:'advance',tick:2})
    expect(db.store.version).toBe(3)
  }finally{
    db.store.close()
    db=new Worlds(new Store(':memory:'))
    rmSync(dir,{recursive:true,force:true})
  }
})

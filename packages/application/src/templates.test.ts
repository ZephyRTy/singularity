import { it, expect, afterEach, beforeEach } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createHash } from 'node:crypto'
import Ajv from 'ajv'
import schema from '../../../docs/wdl/model.schema.json'
import legacy from '../../../fixtures/engine/time-market-v1.json'
import { Store } from '../../storage/src/database'
import { templates } from '../../templates/src'
import { Worlds } from './worlds'
import type { Action, Projection, WorldView } from '../../contracts/src'

let db: Worlds, dir:string, file:string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(),'singularity-'))
  file = join(dir,'db.sqlite')
  db = new Worlds(new Store(file))
})
afterEach(() => {
  db.store.close()
  rmSync(dir,{recursive:true,force:true})
})
const create = (template:string) => db.create({template, name:'世界'})
const values = (p:Projection, id:string) => p.nodes.find(n=>n.id===id)!.values
function preview(v:WorldView, action:Action) {
  return db.preview({world:v.world,branch:'trial',rev:v.rev,action})
}
function apply(v:WorldView, action:Action) {
  return db.accept(preview(v,action).id)
}
function roundTrip(v:WorldView) {
  const archive = db.exportArchive(v.world)
  db.store.close()
  db = new Worlds(new Store(file))
  const view = (world:string) => db.read({world,branch:v.branch})
  expect(view(v.world)).toEqual(v)
  const {world} = db.importArchive(archive)
  expect(world).not.toBe(v.world)
  expect(view(world)).toEqual({...v,world})
  expect(db.exportArchive(world)).toBe(archive)
}

it('validates all built-in WDL models and rejects invented templates and overrides', () => {
  const valid = new Ajv({strictTypes:false}).compile(schema)
  for (const t of templates) expect(valid(t.model),JSON.stringify(valid.errors)).toBe(true)
  expect(()=>create('__proto__')).toThrow('E_TEMPLATE')
  expect(()=>db.create({template:'divine-sword',name:'X',fields:{'moon.divine':0}})).toThrow('E_INPUT')
  expect(db.list()).toEqual([])
})

it('persists a whole causal chain and recomputes power without writing derived facts', () => {
  const v = create('last-memory')
  const die = (person:string):Action => ({kind:'act',action:'die',args:{person}})
  const p = preview(v,die('lin'))
  expect(p.events.map(e=>e.type)).toEqual(['died','faded'])
  expect(p.events[1]).toMatchObject({cause:p.events[0]!.id,rule:'lastWitness',args:{god:'river'}})
  expect(values(p.next,'moon')).toEqual({power:1,present:true})
  const first = db.accept(p.id)
  expect(first.events).toEqual(p.events)
  expect(values(first,'river')).toEqual({power:0,present:false})
  expect(values(first,'sun')).toEqual({power:0,present:true})
  expect(()=>preview(first,die('lin'))).toThrow('E_GUARD')
  const second = apply(first,die('yu'))
  expect(values(second,'moon')).toEqual({power:0,present:false})
  expect(values(db.read({world:v.world,branch:'canon'}),'moon').power).toBe(2)
  expect(db.store.active(v.world,second.rev,2).some(r=>r.type_key==='power')).toBe(false)
  roundTrip(second)
})

it('keeps persistent properties separate, enforces guards and blocks injected context and rule-only actions', () => {
  const v = create('divine-sword')
  const death = {kind:'act',action:'death',args:{god:'moon'}} as const
  expect(values(v,'moon')).toMatchObject({divine:true,regeneration:true})
  for (const option of [0,3]) expect(()=>preview(v,{...death,option})).toThrow('E_PREVENTED')
  expect(()=>preview(v,{...death,option:2})).toThrow('E_UNKNOWN')
  expect(()=>preview(v,{...death,option:100})).toThrow('E_INPUT')
  expect(()=>preview(v,{...death,action:'mourn'})).toThrow('E_ACCESS')
  expect(()=>preview(v,{...death,option:1,context:{weapon:'godSlayerSword'}} as Action)).toThrow('E_INPUT')
  expect(db.read({world:v.world,branch:'canon'})).toEqual(v)
  const next = apply(v,{...death,option:1})
  expect(next.events.map(e=>e.type)).toEqual(['died','mourned'])
  expect(values(next,'moon')).toEqual({alive:false,regeneration:false,divine:true,mourned:true})
  expect(db.store.active(v.world,next.rev,1).find(r=>r.subject_id==='moon'&&r.type_key==='divine')?.payload).toBe('false')
  roundTrip(next)
})

it('reuses transfer in both directions, preserving the directed relationship', () => {
  const v = create('resonance')
  const speak = (from:string,to:string,amount:number):Action => ({kind:'act',action:'resonate',args:{from,to,amount}})
  expect(()=>preview(v,speak('a','a',1))).toThrow('E_TRANSFER')
  expect(()=>preview(v,speak('b','a',3))).toThrow('E_VALUE')
  const next = apply(v,speak('a','b',3))
  expect(next.events[0]?.type).toBe('echo')
  expect(next.nodes.map(n=>n.values.resonance)).toEqual([5,5])
  const reverse = apply(next,speak('b','a',2))
  expect(reverse.nodes.map(n=>n.values.resonance)).toEqual([7,3])
  expect(reverse.links).toEqual([{from:'a',key:'attunesTo',to:'b'}])
  roundTrip(reverse)
})

it('authors an empty graph at the same tick with stable IDs, without exposing arbitrary writes', () => {
  const v = create('empty-world')
  const a = apply(v,{kind:'add',name:'城'})
  const b = apply(a,{kind:'add',name:'港'})
  const link = {kind:'link',from:a.nodes[0]!.id,to:b.nodes.find(n=>n.name==='港')!.id} as const
  const c = apply(b,link)
  expect(c.tick).toBe(0)
  expect(c.links).toHaveLength(1)
  expect(()=>preview(c,link)).toThrow('E_CONFLICT')
  expect(()=>preview(create('divine-sword'),link)).toThrow('E_ACCESS')
  roundTrip(c)
})

it('replays a real v0.0.2 archive without issuing local approval receipts', () => {
  const copy = db.importArchive(JSON.stringify(legacy))
  const trial = db.read({world:copy.world,branch:'trial'})
  expect(values(trial,'lin').timeCredit).toBe(28)
  expect(()=>db.accept(trial.rev)).toThrow('E_STALE')
  expect(JSON.parse(db.exportArchive(copy.world)).data.format).toBe(2)
  roundTrip(apply(trial,{kind:'act',action:'payTime',args:{from:'lin',to:'guild',amount:12}}))
})

it('rolls back the full chain if a triggered event cannot be written', () => {
  const v = create('last-memory')
  const p = preview(v,{kind:'act',action:'die',args:{person:'lin'}})
  db.store.db.exec("CREATE TRIGGER fail BEFORE INSERT ON record_version WHEN NEW.type_key='faded' BEGIN SELECT raise(ABORT,'stop'); END;")
  expect(()=>db.accept(p.id)).toThrow('stop')
  expect(db.read({world:v.world,branch:'canon'})).toEqual(v)
  expect(db.store.db.prepare("SELECT count(*) n FROM record_version WHERE kind='event'").get()?.n).toBe(0)
})

it('rejects cross-template commands, invalid participants and re-signed incompatible archives', () => {
  const v = create('resonance')
  expect(()=>preview(v,{kind:'act',action:'die',args:{person:'a'}})).toThrow('E_ACCESS')
  expect(()=>preview(v,{kind:'act',action:'resonate',args:{from:'a',to:'lin',amount:1}})).toThrow()
  expect(()=>preview(v,{kind:'act',action:'resonate',args:{from:'a',to:'b',amount:1,weapon:'iron'}})).toThrow('E_INPUT')
  const {data} = JSON.parse(db.exportArchive(v.world))
  for (const tampered of [{...data,version:'2.0.0'}, {...data,model:legacy.data.model}]) {
    const sha256 = createHash('sha256').update(JSON.stringify(tampered)).digest('hex')
    expect(()=>db.importArchive(JSON.stringify({data:tampered,sha256}))).toThrow('E_ARCHIVE')
  }
  expect(db.list()).toHaveLength(1)
})

it('replaces or retracts a relationship without changing the original branch or firing rules',()=>{
  const v=create('last-memory')
  const edge={from:'lin',key:'remembers',to:'river'}
  const change={kind:'relation',edge,replacement:{...edge,to:'sun'}} as const
  expect(()=>preview(v,{...change,replacement:edge})).toThrow('E_NO_CHANGE')
  expect(()=>preview(v,{...change,replacement:{...edge,to:'moon'}})).toThrow('E_CONFLICT')
  expect(()=>preview(v,{...change,replacement:{...edge,to:'yu'}})).toThrow('E_TYPE')
  const next=apply(v,change)
  expect(next.tick).toBe(0)
  expect(next.events).toEqual([])
  expect(values(next,'sun').power).toBe(1)
  expect(values(next,'river')).toMatchObject({present:true,power:0})
  expect(()=>preview(next,change)).toThrow('E_REF')
  const off=apply(next,{kind:'relation',edge:change.replacement,replacement:null})
  expect(values(off,'sun').power).toBe(0)
  expect(db.read({world:v.world,branch:'trial',rev:next.rev}).links).toContainEqual(change.replacement)
  expect(db.read({world:v.world,branch:'canon'}).links).toEqual(v.links)
  roundTrip(off)
})

it.each(['guild','lin'])('removes %s with its beliefs and linked facts, preserving previous events',entity=>{
  const v=create('time-market')
  const before=apply(v,{kind:'act',action:'payTime',args:{from:'lin',to:'guild',amount:5}})
  const proposal=preview(before,{kind:'remove',entity})
  expect(proposal.next).toMatchObject({links:[],beliefs:[]})
  expect(proposal.next.nodes).toHaveLength(1)
  db.reject(proposal.id)
  expect(db.read({world:v.world,branch:'trial'})).toEqual(before)
  const after=apply(before,{kind:'remove',entity})
  expect(after.events).toEqual(before.events)
  expect(after.tick).toBe(1)
  expect(after.nodes.map(n=>n.id)).not.toContain(entity)
  expect(db.read({world:v.world,branch:'trial',rev:before.rev}).beliefs).toEqual(v.beliefs)
  expect(()=>preview(after,{kind:'remove',entity})).toThrow('E_REF')
  expect(JSON.parse(db.exportArchive(v.world)).data.format).toBe(4)
  roundTrip(after)
})

it('tombstones same-tick creations without removing the historical creation',()=>{
  const v=create('empty-world')
  const created=apply(v,{kind:'add',name:'港'})
  const next=apply(created,{kind:'remove',entity:created.nodes[0]!.id})
  expect(next.nodes).toEqual([])
  expect(db.read({world:v.world,branch:'trial',rev:created.rev}).nodes).toEqual(created.nodes)
  roundTrip(next)
})

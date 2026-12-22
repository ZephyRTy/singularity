import { createHash, randomUUID } from 'node:crypto'
import { templateFor } from '../../templates/src'
import {usesRelations} from './relations'
import {relationVersion} from '../../world-engine/src/snapshot.mjs'
import { project } from '../../world-engine/src/settle.mjs'
import { calculate, eventsOf, initial } from './operations'
import { planRepair,withReferences } from './creation/repair'
import { Store, type Row } from '../../storage/src/database'
import type { Approval, Seed, Change, Revision, WorldView, Proposal, WorldAPI, Timeline } from '../../contracts/src'
import * as parse from './input'
import { check } from './input'
import { active, impacts, modelFor, program, replay } from './timeline'
import type { At, Slice, Branch } from '../../contracts/src'
import type { Template } from '../../templates/src'

function forkBranch(id:string):Branch{return `trial-${id}`}
function baseEdit(action:Change['action']){return action.kind==='date'?action.edit:action}


const simulationReplayVersion='wdl-0.3/simulation-1'
const replayVersion='wdl-0.2/timeline-1'
const relationReplayVersion='wdl-0.2/timeline-1/relations-1'
function formatFor(action:Revision['action']){
  if(action.kind==='step'||action.kind==='reweight')return 9
  if(action.kind!=='create' && usesRelations(action))return 8
  if(action.kind==='author' && action.draft.definitions)return 6
  return archiveVersion(action.kind)
}
function storageVersion(format:number){return format===9?5:format===8?4:format===7?3:2}
const json = JSON.stringify
const hash = (value: unknown) => createHash('sha256').update(json(value)).digest('hex')
const uuid = (): string => randomUUID()
function archiveVersion(kind:Revision['action']['kind']) {
  if(kind==='repair')return 7
  if (['note','advance','date','fork','move','define','calendar'].includes(kind)) return 6
  if (kind==='manuscript') return 5
  if (kind==='remove' || kind==='relation') return 4
  return kind==='author' ? 3 : 2
}
type Point = Parameters<WorldAPI['read']>[0]
type Entry = Revision & { at: string }

export class Worlds {
  private pending = new Map<string, { change: Change, digest: string, owner?:symbol }>()
  constructor(readonly store: Store) {}
  private get db() { return this.store.db }

  list() {
    return this.db.prepare(`SELECT w.id,w.name,m.template_key template FROM world w JOIN world_model m
      ON w.id=m.world_id AND m.id='m1' ORDER BY w.rowid DESC`).all() as Awaited<ReturnType<WorldAPI['list']>>
  }

  create(input: Seed) {
    const seed = parse.seed(input)
    if(templateFor(seed.template).model.calculus)this.store.prepareUpgrade(5)
    else if (seed.origin) this.store.prepareUpgrade()
    return this.store.transaction(() => {
      const world = uuid()
      this.initialize(world, world, seed, uuid(), new Date().toISOString())
      return this.read({ world, branch: 'canon' })
    })
  }

  private initialize(world: string, source: string, seed: Seed, rev: string, at: string) {
    const template = templateFor(seed.template)
    const model = template.model
    if(model.calculus && this.store.version<5){
      this.store.enableRelations()
      this.db.exec('PRAGMA user_version=5')
    }
    this.db.prepare('INSERT INTO world VALUES (?,?,?)').run(world, seed.name, seed.origin?.unit??template.defaultTickUnit)
    this.db.prepare('INSERT INTO lineage VALUES (?,?)').run(world, source)
    this.db.prepare('INSERT OR IGNORE INTO template_release VALUES (?,?,?)')
      .run(template.key, template.version, json(template))
    this.db.prepare("INSERT INTO world_model VALUES (?,'m1',NULL,?,?,?)")
      .run(world, template.key, template.version, json(model))
    this.db.prepare("INSERT INTO branch VALUES (?,'canon','正史','canon',NULL,NULL)").run(world)
    this.persist(world, { rev, parent: null, branch: 'canon', action: { kind: 'create' }, tick: 0, at },
      initial(template,seed,rev), seed)
  }

  private persist(world: string, entry: Entry, rows: Row[], seed?: Seed, imported = false, model?:Template['model']) {
    const { rev, parent, branch, tick, action, at } = entry
    if(formatFor(action)===8)this.store.enableRelations()
    else if(action.kind==='repair' && this.store.version<3)this.db.exec('PRAGMA user_version=3')
    else if((seed?.origin||archiveVersion(action.kind)===6||model) && this.store.version<2)this.db.exec('PRAGMA user_version=2')
    const source = seed ? { seed } : { type: imported ? 'import' : 'manual' }
    const evidence = action.kind === 'author' ? {
      ...source, text:action.text, definitions:action.draft.definitions, assumptions:action.draft.assumptions,
      edits:action.draft.edits.map(({basis,evidence})=>({basis,evidence}))
    } : source
    const commands = action.kind === 'author' ? action.draft.edits.map(e=>e.command) : [action]
    this.db.prepare("INSERT INTO proposal VALUES (?,?,?,?,'author',?,?,NULL)")
      .run(world, rev, branch, parent, json(evidence), json(commands))
    const sourceRev=action.kind==='fork'?action.source:parent
    let modelId=sourceRev?String(this.db.prepare('SELECT model_id FROM revision WHERE world_id=? AND id=?').get(world,sourceRev)!.model_id):'m1'
    if(model){
      this.db.prepare(`INSERT INTO world_model SELECT world_id,?,id,template_key,template_version,?
        FROM world_model WHERE world_id=? AND id=?`).run(rev,json(model),world,modelId)
      modelId=rev
    }
    this.db.prepare("INSERT INTO revision VALUES (?,?,?,?,?,?,'author',?)")
      .run(world, rev, rev, parent, modelId, tick, at)
    this.store.append(world, rev, rows)
  }

  private history(world: string): Entry[] {
    const rows = this.db.prepare(`SELECT r.id rev,r.tick,r.parent_rev parent,p.branch_id branch,
      p.commands,p.source,r.committed_at at FROM revision r JOIN proposal p ON p.world_id=r.world_id AND p.id=r.proposal_id
      WHERE r.world_id=? ORDER BY r.rowid`).all(world)
    return rows.map(r => {
      const commands = JSON.parse(String(r.commands))
      const source = JSON.parse(String(r.source))
      const input = source.edits ? {kind:'author',text:source.text,draft:{
        kind:'draft',assumptions:source.assumptions,...(source.definitions?{definitions:source.definitions}:{}),
        edits:commands.map((command:unknown,i:number)=>({command,...source.edits[i]}))
      }} : commands[0]
      return {rev:String(r.rev),parent:r.parent as string|null,branch:parse.branch(r.branch),
        tick:Number(r.tick),action:r.parent===null && input.kind==='create' ? {kind:'create' as const} : parse.storedAction(input),at:String(r.at)}
    })
  }

  private heads(world: string) {
    const rows = this.db.prepare('SELECT id,head_rev FROM branch WHERE world_id=?').all(world)
    check(rows.length, 'E_WORLD')
    return Object.fromEntries(rows.map(r => [r.id, r.head_rev])) as WorldView['heads']
  }

  private slice(world:string,rev:string,at:number,t:Template,timeline:Timeline){
    const records=this.store.records(world,rev)
    const rows=active(records,at)
    const relationHistory=records.filter(r=>r.kind==='fact' && r.target_id && r.valid_from<=at)
      .map(relationVersion).sort((a,b)=>a.validFrom-b.validFrom)
    return {...project(t.model,rows),relationHistory,events:eventsOf(rows,timeline.entries)}
  }

  read(input: Point): WorldView {
    const point = parse.fields(input, input && Object.hasOwn(input, 'rev') ? ['world','branch','rev'] : ['world','branch'])
    const world = parse.id(point.world)
    const branch = parse.branch(point.branch)
    const heads = this.heads(world)
    const head = heads[branch]
    const rev = point.rev === undefined ? head : parse.id(point.rev)
    const history = this.history(world)
    const entries = new Map(history.map(e => [e.rev, e]))
    let selected = head && entries.get(head)
    while (selected && selected.rev !== rev) selected = selected.parent ? entries.get(selected.parent) : undefined
    check(selected && rev, 'E_REVISION')
    const { tick } = selected
    const t = this.definition(world,rev)
    const name = String(this.db.prepare('SELECT name FROM world WHERE id=?').get(world)!.name)
    const {entries:items,clock,definitions,calendar}=program(t,history,rev)
    const origin=this.seed(world).origin
    if(origin && !calendar.name)Object.assign(calendar,{name:'起点历',anchor:origin.year,unit:origin.unit})
    const timeline={clock,entries:items,definitions,calendar}
    return {world,branch,heads,rev,history,tick,name,template:t.key,timeline,...this.slice(world,rev,tick,t,timeline)}
  }

  inspectRepair(input:Parameters<WorldAPI['inspectRepair']>[0]){
    parse.fields(input,['world','branch','rev','from','to'])
    const {world,branch,rev}=input
    const view=this.read({world,branch,rev})
    check(view.heads[branch]===rev,'E_STALE')
    const t=this.definition(world,rev)
    return withReferences(planRepair(t,this.store.active(world,rev,view.tick),input).report,view,t)
  }

  readAt(input:At):Slice {
    parse.fields(input,['world','branch','rev','at',...(input?.perspective===undefined?[]:['perspective'])])
    const {world,branch,rev,perspective}=input
    const v=this.read({world,branch,rev})
    const at=parse.tick(input.at)
    check(at<=v.tick,'E_TIME_RANGE')
    const {nodes,links,beliefs:all,relations,relationHistory,events,explanations}=at===v.tick?v:
      this.slice(world,rev,at,this.definition(world,rev),v.timeline!)
    const snapshot:Slice={nodes,links,beliefs:all,relations,relationHistory,events,explanations,tick:at,clock:v.tick}
    if(perspective===undefined||perspective==='author')return snapshot
    const self=snapshot.nodes.find(n=>n.id===perspective)
    check(self,'E_SCOPE')
    const profile=this.definition(world,rev).model
    const observations=events.flatMap(e=>e.step?.observations.filter(o=>o.to===perspective)
      .map(o=>({to:o.to,fields:o.fields,at:o.at,delivered:o.delivered,id:o.id,delay:o.delay}))??[])
    const goal=profile.simulation?.minds[perspective]?.goal
    const mind=structuredClone(events.filter(e=>e.step).at(-1)?.step?.minds[perspective]??
      (goal?{goal,pressure:0,beliefs:{},emotion:'平静',experiences:[],memories:[]}:undefined))
    if(mind){
      // Origin IDs may embed undisclosed actors or actions.
      const aliases=new Map(mind.experiences.map((e,i)=>[e.id,'personal-'+i]))
      for(const o of observations)o.id=aliases.get(o.id)??''
      for(const b of Object.values(mind.beliefs))b.source=aliases.get(b.source)??''
      for(const e of mind.experiences)e.id=aliases.get(e.id)!
      mind.memories=mind.memories.filter(m=>m.until>=at).map(m=>({...m,id:aliases.get(m.id)!}))
    }
    const beliefs=snapshot.beliefs.filter(b=>b.holder===perspective)
    const ids=new Set([self.id,...beliefs.map(b=>b.subject)])
    const visible=snapshot.nodes.filter(n=>ids.has(n.id)).map(({id,name,type})=>{
      const held=beliefs.filter(b=>b.subject===id).map(b=>[b.key,b.value])
      const unknown=Object.keys(profile.calculus?.derived??{}).filter(k=>profile.predicates[k]?.subject.includes(type))
      return {id,name,type,values:Object.fromEntries([...unknown.map(key=>[key,null]),...held])}
    })
    return {tick:at,clock:at,events:[],observations:mind?observations:[],mind,beliefs,links:[],relations:[],relationHistory:[],nodes:visible}
  }

  timeline(input:Parameters<WorldAPI['timeline']>[0]){
    parse.fields(input,['world','branch','rev','from','to',...(['offset','entity'].filter(k=>Object.hasOwn(input,k)))])
    const {world,branch,rev,entity,offset=0}=input
    const from=parse.tick(input.from),to=parse.tick(input.to)
    check(from<to && Number.isSafeInteger(offset) && offset>=0,'E_TIME_RANGE')
    check(entity===undefined || typeof entity==='string')
    return this.read({world,branch,rev}).timeline!.entries.filter(e=>e.tick!==null &&
      e.tick<to && (e.end===null?e.tick>=from:e.end>from) && (!entity||e.subjects.includes(entity))).slice(offset,offset+100)
  }

  private seed(world:string) {
    return parse.storedSeed(JSON.parse(String(this.db.prepare(`SELECT source FROM proposal
      WHERE world_id=? AND branch_id='canon' AND base_rev IS NULL`).get(world)!.source)).seed)
  }

  private definition(world:string, rev:string) {
    const row = this.db.prepare(`SELECT m.template_key,m.template_version,m.spec,r.tick FROM revision r
      JOIN world_model m ON m.world_id=r.world_id AND m.id=r.model_id WHERE r.world_id=? AND r.id=?`).get(world,rev)
    check(row,'E_REVISION')
    const t = templateFor(row.template_key)
    check(row.template_version === t.version,'E_TEMPLATE')
    return { ...t, model:JSON.parse(String(row.spec)) as typeof t.model, tick:Number(row.tick) }
  }

  private calculate(change: Change, proposal: string):{
    changes:Row[],next:Proposal['next'],events:Proposal['events'],tick:number,impact?:string[],
    seal?:import('../../contracts/src').Step['seal'],before?:Proposal['before'],model?:Template['model']
  } {
    const {world,rev,branch,action:a}=change
    const heads=this.heads(world)
    const fork=a.kind==='fork'
    if(fork){
      check(a.source===rev && heads[branch],'E_REVISION')
      this.read({world,branch,rev})
    }else check((branch==='trial'?heads.trial??heads.canon:heads[branch])===rev,'E_STALE')
    if(a.kind==='step' && a.receipt)check(branch!=='canon','E_ACCESS')
    const t=this.definition(world,rev)
    const edit=baseEdit(a)
    const defs=edit.kind==='define'?edit.definitions:edit.kind==='author'?edit.draft.definitions:undefined
    if(defs){
      const base=templateFor(t.key).model
      const count=(m:typeof base)=>Object.keys(m.entityTypes).length+Object.keys(m.predicates).length
      check(count(t.model)-count(base)+defs.length<=256,'E_LIMIT')
    }
    const nextT=defs?modelFor(t,defs):t
    const model=defs?nextT.model:undefined
    const rows=this.store.active(world,rev,t.tick)
    if(a.kind!=='move' && a.kind!=='date' && !fork && a.kind!=='advance' && a.kind!=='calendar' && a.kind!=='define' && a.kind!=='note'){
      const result=calculate(nextT,rows,a,proposal,t.tick)
      parse.tick(result.tick)
      return {...result,model}
    }
    if(fork || a.kind==='date')check(a.tick<=t.tick,'E_TIME_RANGE')
    if(a.kind==='advance')check(a.tick>t.tick,'E_TIME_RANGE')
    const tick=fork||a.kind==='advance'?a.tick:t.tick
    const history=this.history(world)
    const prev=program(t,history,rev)
    const next=program(nextT,[...history,{rev:proposal,parent:fork?null:rev,branch,tick,action:a}],proposal)
    const impact=impacts(prev,next)
    if(a.kind==='date' && a.until){
      const end=next.entries.find(e=>e.id===a.until!.ref)!
      const item=a.edit.kind==='author'?a.edit.draft.edits[a.until.index]?.command:a.edit
      check(item && 'name' in item,'E_REF')
      impact.push(item.name+' 的存续期截至「'+end.title+'」开始时，届时结束相关属性与关系。')
    }
    if(a.kind==='note'){
      const e=next.entries.find(e=>e.id===proposal)!
      impact.push(e.tick===null?'时间待定，不改变图谱':e.tick>tick?'未来计划，不自动执行':'只记录纪事，不改变图谱')
    }
    if(a.kind==='define'||a.kind==='calendar'||a.kind==='note'||a.kind==='advance'){
      return {model,impact,tick,changes:[],events:[],next:project(nextT.model,rows)}
    }
    const seed=this.seed(world)
    const prior=this.store.records(world,rev)
    let rebuilt:Row[]
    try { rebuilt=replay(nextT,seed,next) }
    catch(e) {
      if(a.kind==='move'||fork||a.tick<t.tick)throw Error('E_HISTORY_IMPACT')
      throw e
    }
    const original=new Map(prior.map(r=>[r.record_id,r]))
    const after=new Map(rebuilt.map(r=>[r.record_id,r]))
    const changes:Row[]=[]
    const tuple=(r:Row)=>json([r.kind,r.type_key,r.valid_from,r.valid_to,r.subject_id,r.target_id,r.holder_id,r.event_id,r.payload,r.relation])
    for(const row of rebuilt){
      const old=original.get(row.record_id)
      if(!fork && old && tuple(old)===tuple(row))continue
      if(!fork && old?.kind==='event' && old.payload!==row.payload){
        // Legacy events have no before-values.
        const comparable=(payload:string)=>JSON.stringify(JSON.parse(payload),(k,v)=>k==='before'?undefined:v)
        if(comparable(old.payload!)===comparable(row.payload!)){changes.push(row);continue}
        check(branch!=='canon','E_HISTORY_IMPACT')
        impact.push('重新结算 · '+t.model.eventTypes[row.type_key]!.label+' · '+row.valid_from)
      }
      changes.push(row)
    }
    if(!fork)for(const r of prior)if(!after.has(r.record_id)){
      check(r.kind!=='event'||branch!=='canon','E_HISTORY_IMPACT')
      changes.push({kind:'tombstone',type_key:r.type_key,record_id:r.record_id,valid_from:r.valid_from})
    }
    const focus=a.kind==='move'?next.entries.find(e=>e.id===a.ref)?.tick??tick:a.tick
    const at=Math.min(focus,tick)
    if(!fork && (a.kind==='move'||at<t.tick)){
      const start=a.kind==='move'?Math.min(at,prev.entries.find(e=>e.id===a.ref)?.tick??at):at
      for(const e of next.entries)if(e.tick!==null && e.tick>=start && e.id!==proposal)
        impact.push('复核 · '+e.tick+' · '+e.title)
    }
    const order=(x:Row,y:Row)=>x.record_id<y.record_id?-1:x.record_id>y.record_id?1:0
    return {changes,model,tick,impact,events:fork?[]:eventsOf(changes.filter(r=>r.kind==='event'),next.entries),
      before:project(t.model,active(prior,at)),next:project(nextT.model,active(rebuilt,at).sort(order))}
  }

  // Validate AI output against the bound revision without creating an approval handle.
  validateDraft(input:Change) {
    const change=parse.change(input)
    check(baseEdit(change.action).kind==='author','E_DRAFT')
    this.calculate(change,uuid())
  }

  preview(input: Change,owner?:symbol,receipt?:import('../../contracts/src').RunReceipt): Proposal {
    // Ownership never crosses IPC. A late generated draft cannot evict manual work.
    for(const review of this.pending.values())check(review.owner===owner,'E_REVIEW_BUSY')
    const change = parse.change(input)
    if(receipt){
      check(owner && change.branch!=='canon' && change.action.kind==='step','E_ACCESS')
      change.action.receipt=receipt
    }
    const id = uuid()
    const result = this.calculate(change, id)
    if(change.action.kind==='step' && 'seal' in result)change.action.seal=result.seal
    // One workbench window has one active review. Never trust a renderer-supplied diff.
    this.pending.clear()
    this.pending.set(id, { change, digest: hash(result),owner })
    return { id, impact:result.impact,before:result.before, next: result.next, tick: result.tick, events:result.events }
  }

  recover(input:string):Change|null {
    const world=parse.id(input)
    const pending=this.pending.values().next().value
    const change=pending?.owner===undefined && pending?.change.world===world ? structuredClone(pending.change) : null
    if(change?.action.kind==='step')delete change.action.seal
    return change
  }

  reject(id: string,owner?:symbol) {
    check(this.pending.get(id)?.owner===owner,'E_CONFIRM')
    check(this.pending.delete(parse.id(id)), 'E_STALE')
  }

  private apply(change: Change, rev: string, at: string, digest?: string) {
    const result = this.calculate(change, rev)
    if (digest) check(digest === hash(result), 'E_STALE')
    const { branch, world, action } = change
    if(action.kind==='fork'){
      const target=forkBranch(rev)
      this.db.prepare("INSERT INTO branch VALUES (?,?,?,'sandbox',?,NULL)").run(world,target,action.name,action.source)
      this.persist(world,{rev,branch:target,parent:null,tick:result.tick,action,at},result.changes,undefined,!digest)
      return result.tick
    }
    if (branch === 'trial' && !this.heads(world).trial) {
      this.db.prepare("INSERT INTO branch VALUES (?,'trial','试演','sandbox',?,?)").run(world, change.rev, change.rev)
    }
    this.persist(world, { rev, branch, parent: change.rev, tick: result.tick, action, at }, result.changes, undefined, !digest,result.model)
    return result.tick
  }

  accept(input: Approval,owner?:symbol) {
    const request = typeof input==='string' ? {id:input,confirmed:[]} : parse.fields(input,['id','confirmed'])
    const id = parse.id(request.id)
    const review = this.pending.get(id)
    if (!review) {
      // Imports preserve revision IDs, but cannot become local approval receipts.
      const receipt = this.db.prepare(`SELECT world_id,branch_id FROM proposal
        WHERE id=? AND json_extract(source,'$.type')='manual'`).get(id)
      check(receipt, 'E_STALE')
      return this.read({ world: String(receipt.world_id), branch: parse.branch(receipt.branch_id), rev: id })
    }
    check(review.owner===owner,'E_CONFIRM')
    const { world, branch, action } = review.change
    const edit=baseEdit(action)
    const required = edit.kind==='author' ? edit.draft.edits.flatMap((e,i)=>e.basis==='inferred'?[i]:[]) : []
    const confirmed = request.confirmed
    check(Array.isArray(confirmed) && confirmed.length===required.length &&
      required.every(i=>confirmed.includes(i)),'E_CONFIRM')
    const format=formatFor(action)
    if(format>=6)this.store.prepareUpgrade(storageVersion(format))
    const view = this.store.transaction(() => {
      this.apply(review.change, id, new Date().toISOString(), review.digest)
      return this.read({ world, branch:action.kind==='fork'?forkBranch(id):branch })
    })
    this.pending.delete(id)
    return view
  }

  exportArchive(input: string) {
    const world = parse.id(input)
    return this.store.transaction(() => {
      const history = this.history(world)
      const first = history[0]
      check(first, 'E_WORLD')
      const seed = parse.storedSeed(JSON.parse(String(this.db.prepare('SELECT source FROM proposal WHERE world_id=? AND id=?')
        .get(world, first.rev)!.source)).seed)
      const source = this.db.prepare('SELECT source_id FROM lineage WHERE world_id=?').get(world)!.source_id
      const stored = this.db.prepare("SELECT spec FROM world_model WHERE world_id=? AND id='m1'").get(world)!
      const format = history.reduce((version,r)=>Math.max(version,formatFor(r.action)),templateFor(seed.template).model.calculus?9:seed.origin?6:2)
      const data = { format, ...(format>=6?{replayVersion:format===9?simulationReplayVersion:format===8?relationReplayVersion:replayVersion}:{}), version:templateFor(seed.template).version, source, model: JSON.parse(String(stored.spec)), seed, heads: this.heads(world), history }
      const archive = json({ data, sha256: hash(data) })
      check(history.length <= 1000 && Buffer.byteLength(archive) <= archiveLimit, 'E_SIZE')
      return archive
    })
  }

  // Reconstruct an independent copy using only verified local template operations.
  // No paths, SQL, credentials or executable rules are taken from the archive.
  importArchive(text: string) {
    check(Buffer.byteLength(text) <= archiveLimit, 'E_SIZE')
    try {
      const { data, sha256 } = parse.fields(JSON.parse(text), ['data','sha256'])
      check(data && typeof data === 'object' && hash(data) === sha256)
      const legacy = 'format' in data && data.format === 1
      const keys = ['format','source','model','seed','heads','history']
      if('format' in data && (data.format===6 || data.format===7 || data.format===8 || data.format===9)){
        keys.push('replayVersion')
        check('replayVersion' in data && data.replayVersion===(data.format===9?simulationReplayVersion:data.format===8?relationReplayVersion:replayVersion))
      }
      const d = parse.fields(data, legacy ? keys : [...keys,'version'])
      const seed = legacy ? parse.storedSeed(d.seed) : parse.seed(d.seed)
      const template = templateFor(seed.template)
      const format=d.format
      check(typeof format==='number' && Number.isInteger(format) && format>=1 && format<=9)
      check(!!template.model.calculus===(format===9))
      check(!seed.origin || format>=6)
      check(legacy ? seed.template === 'time-market' : d.version === template.version)
      check(hash(d.model) === hash(template.model))
      const history = d.history
      check(Array.isArray(history) && history.length && history.length <= 1000)
      if (format>=6) this.store.prepareUpgrade(storageVersion(format))
      return this.store.transaction(() => {
        const world = uuid()
        for (const [i, raw] of history.entries()) {
          const r = parse.fields(raw, ['rev','parent','branch','tick','action','at'])
          const rev = parse.id(r.rev)
          check(typeof r.at === 'string' && new Date(r.at).toISOString() === r.at)
          if (i === 0) {
            check(r.branch === 'canon' && r.parent === null && r.tick === 0 &&
              parse.fields(r.action, ['kind']).kind === 'create')
            this.initialize(world, parse.id(d.source), seed, rev, r.at)
          } else {
            if(format>=6 && r.parent===null){
              const a=parse.storedAction(r.action)
              check(a.kind==='fork' && r.branch===forkBranch(rev))
              const source=this.db.prepare('SELECT branch_id FROM proposal WHERE world_id=? AND id=?').get(world,a.source)
              check(source && this.apply({world,branch:parse.branch(source.branch_id),rev:a.source,action:a},rev,r.at)===r.tick)
              continue
            }
            const change = parse.change({ world, branch: r.branch, rev: r.parent, action: legacy ? parse.storedAction(r.action) : r.action },true)
            check(change.action.kind!=='fork' && (format>=6 || change.action.kind!=='author'||!change.action.draft.definitions))
            check(formatFor(change.action)<=Math.max(2,format))
            check(this.apply(change, rev, r.at) === r.tick)
          }
        }
        check(hash(this.heads(world)) === hash(d.heads))
        return this.read({ world, branch: 'canon' })
      })
    } catch {
      throw Error('E_ARCHIVE')
    }
  }
}

export const archiveLimit = 2 * 1024 * 1024

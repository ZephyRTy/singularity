import { createHash, randomUUID } from 'node:crypto'
import { templateFor } from '../../templates/src'
import { project } from '../../world-engine/src/settle.mjs'
import { calculate, eventsOf, initial } from './operations'
import { Store, type Row } from '../../storage/src/database'
import type { Approval, Seed, Change, Revision, WorldView, Proposal, WorldAPI } from '../../contracts/src'
import * as parse from './input'
import { check } from './input'

const json = JSON.stringify
const hash = (value: unknown) => createHash('sha256').update(json(value)).digest('hex')
const uuid = (): string => randomUUID()
function archiveVersion(kind:Revision['action']['kind']) {
  if (kind==='manuscript') return 5
  if (kind==='remove' || kind==='relation') return 4
  return kind==='author' ? 3 : 2
}
type Point = Parameters<WorldAPI['read']>[0]
type Entry = Revision & { at: string }

export class Worlds {
  private pending = new Map<string, { change: Change, digest: string }>()
  constructor(readonly store: Store) {}
  private get db() { return this.store.db }

  list() {
    return this.db.prepare(`SELECT w.id,w.name,m.template_key template FROM world w JOIN world_model m
      ON w.id=m.world_id AND m.id='m1' ORDER BY w.rowid DESC`).all() as Awaited<ReturnType<WorldAPI['list']>>
  }

  create(input: Seed) {
    const seed = parse.seed(input)
    return this.store.transaction(() => {
      const world = uuid()
      this.initialize(world, world, seed, uuid(), new Date().toISOString())
      return this.read({ world, branch: 'canon' })
    })
  }

  private initialize(world: string, source: string, seed: Seed, rev: string, at: string) {
    const template = templateFor(seed.template)
    const model = template.model
    this.db.prepare('INSERT INTO world VALUES (?,?,?)').run(world, seed.name, template.defaultTickUnit)
    this.db.prepare('INSERT INTO lineage VALUES (?,?)').run(world, source)
    this.db.prepare('INSERT OR IGNORE INTO template_release VALUES (?,?,?)')
      .run(template.key, template.version, json(template))
    this.db.prepare("INSERT INTO world_model VALUES (?,'m1',NULL,?,?,?)")
      .run(world, template.key, template.version, json(model))
    this.db.prepare("INSERT INTO branch VALUES (?,'canon','正史','canon',NULL,NULL)").run(world)
    this.persist(world, { rev, parent: null, branch: 'canon', action: { kind: 'create' }, tick: 0, at },
      initial(template,seed), seed)
  }

  private persist(world: string, entry: Entry, rows: Row[], seed?: Seed, imported = false) {
    const { rev, parent, branch, tick, action, at } = entry
    const source = seed ? { seed } : { type: imported ? 'import' : 'manual' }
    const evidence = action.kind === 'author' ? {
      ...source, text:action.text, assumptions:action.draft.assumptions,
      edits:action.draft.edits.map(({basis,evidence})=>({basis,evidence}))
    } : source
    const commands = action.kind === 'author' ? action.draft.edits.map(e=>e.command) : [action]
    this.db.prepare("INSERT INTO proposal VALUES (?,?,?,?,'author',?,?,NULL)")
      .run(world, rev, branch, parent, json(evidence), json(commands))
    this.db.prepare("INSERT INTO revision VALUES (?,?,?,?,'m1',?,'author',?)")
      .run(world, rev, rev, parent, tick, at)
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
        kind:'draft',assumptions:source.assumptions,
        edits:commands.map((command:unknown,i:number)=>({command,...source.edits[i]}))
      }} : commands[0]
      return {rev:String(r.rev),parent:r.parent as string|null,branch:parse.branch(r.branch),
        tick:Number(r.tick),action:r.parent===null ? {kind:'create' as const} : parse.storedAction(input),at:String(r.at)}
    })
  }

  private heads(world: string) {
    const rows = this.db.prepare('SELECT id,head_rev FROM branch WHERE world_id=?').all(world)
    check(rows.length, 'E_WORLD')
    return Object.fromEntries(rows.map(r => [r.id, r.head_rev])) as WorldView['heads']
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
    const rows = this.store.active(world, rev, tick)
    const t = this.definition(world,rev)
    const name = String(this.db.prepare('SELECT name FROM world WHERE id=?').get(world)!.name)
    return { world, branch, heads, rev, history, tick, name, template:t.key,
      events:eventsOf(rows), ...project(t.model,rows) }
  }

  private definition(world:string, rev:string) {
    const row = this.db.prepare(`SELECT m.template_key,m.template_version,m.spec,r.tick FROM revision r
      JOIN world_model m ON m.world_id=r.world_id AND m.id=r.model_id WHERE r.world_id=? AND r.id=?`).get(world,rev)
    check(row,'E_REVISION')
    const t = templateFor(row.template_key)
    check(row.template_version === t.version,'E_TEMPLATE')
    return { ...t, model:JSON.parse(String(row.spec)) as typeof t.model, tick:Number(row.tick) }
  }

  private calculate(change: Change, proposal: string) {
    const { world, rev, branch, action } = change
    const heads = this.heads(world)
    check((heads[branch] ?? heads.canon) === rev, 'E_STALE')
    const t = this.definition(world,rev)
    return calculate(t,this.store.active(world,rev,t.tick),action,proposal,t.tick)
  }

  // Validate AI output against the bound revision without creating an approval handle.
  validateDraft(input:Change) {
    const change=parse.change(input)
    check(change.action.kind==='author','E_DRAFT')
    this.calculate(change,uuid())
  }

  preview(input: Change): Proposal {
    const change = parse.change(input)
    const id = uuid()
    const result = this.calculate(change, id)
    // One workbench window has one active review. Never trust a renderer-supplied diff.
    this.pending.clear()
    this.pending.set(id, { change, digest: hash(result) })
    return { id, next: result.next, tick: result.tick, events:result.events }
  }

  reject(id: string) {
    check(this.pending.delete(parse.id(id)), 'E_STALE')
  }

  private apply(change: Change, rev: string, at: string, digest?: string) {
    const result = this.calculate(change, rev)
    if (digest) check(digest === hash(result), 'E_STALE')
    const { branch, world, action } = change
    if (branch === 'trial' && !this.heads(world).trial) {
      this.db.prepare("INSERT INTO branch VALUES (?,'trial','试演','sandbox',?,?)").run(world, change.rev, change.rev)
    }
    this.persist(world, { rev, branch, parent: change.rev, tick: result.tick, action, at }, result.changes, undefined, !digest)
    return result.tick
  }

  accept(input: Approval) {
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
    const { world, branch, action } = review.change
    const required = action.kind==='author' ? action.draft.edits.flatMap((e,i)=>e.basis==='inferred'?[i]:[]) : []
    const confirmed = request.confirmed
    check(Array.isArray(confirmed) && confirmed.length===required.length &&
      required.every(i=>confirmed.includes(i)),'E_CONFIRM')
    const view = this.store.transaction(() => {
      this.apply(review.change, id, new Date().toISOString(), review.digest)
      return this.read({ world, branch })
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
      const format = history.reduce((version,r)=>Math.max(version,archiveVersion(r.action.kind)),2)
      const data = { format, version:templateFor(seed.template).version, source, model: JSON.parse(String(stored.spec)), seed, heads: this.heads(world), history }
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
      const d = parse.fields(data, legacy ? keys : [...keys,'version'])
      const seed = legacy ? parse.storedSeed(d.seed) : parse.seed(d.seed)
      const template = templateFor(seed.template)
      const format=d.format
      check(typeof format==='number' && Number.isInteger(format) && format>=1 && format<=5)
      check(legacy ? seed.template === 'time-market' : d.version === template.version)
      check(hash(d.model) === hash(template.model))
      const history = d.history
      check(Array.isArray(history) && history.length && history.length <= 1000)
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
            const change = parse.change({ world, branch: r.branch, rev: r.parent, action: legacy ? parse.storedAction(r.action) : r.action })
            check(archiveVersion(change.action.kind)<=Math.max(2,format))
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

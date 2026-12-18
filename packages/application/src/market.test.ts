import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { afterEach, beforeEach, expect, it } from 'vitest'
import fixture from '../../../fixtures/engine/time-market.json'
import type { WorldView, Change } from '../../contracts/src'
import { Store } from '../../storage/src/database'
import { Worlds } from './worlds'
import { storedSeed, storedAction } from './input'

let dir: string, file: string, app: Worlds, first: WorldView, payment: Change
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'singularity-世界 '))
  file = join(dir, 'worlds.sqlite')
  app = new Worlds(new Store(file))
  first = app.create(storedSeed(fixture.seed))
  payment = { world: first.world, rev: first.rev, branch: 'trial', action: storedAction(fixture.payment) }
})
afterEach(() => {
  app.store.close()
  rmSync(dir, { recursive: true, force: true })
})

it('previews without writing, then reopens both heads and the original version', () => {
  const p = app.preview(payment)
  expect(p.next.nodes.find(n=>n.id==='lin')!.values.timeCredit).toBe(28)
  expect(app.read(firstCursor())).toEqual(first)
  const result = app.accept(p.id)
  expect(app.accept(p.id)).toEqual(result)
  app.store.close()
  app = new Worlds(new Store(file))
  expect(app.accept(p.id)).toEqual(result)
  const { event, ...state } = fixture.expected
  const trial = app.read({ ...firstCursor(), branch: 'trial' })
  expect(profile(trial)).toMatchObject(state)
  expect(trial.events).toMatchObject([{ id:'e-'+p.id, args:{amount:12}, tick:1 }])
  expect(app.store.active(first.world, p.id, 1).find(r => r.kind === 'event')?.type_key).toBe(event)
  expect(app.store.active(first.world, p.id, 0).find(r => r.subject_id === 'lin' && r.type_key === 'timeCredit' && !r.holder_id)?.payload).toBe('40')
  expect(profile(app.read(firstCursor()))).toMatchObject({ rev: first.rev, credit: 40, events: [] })
  expect(profile(app.read({ ...firstCursor(), branch: 'trial', rev: first.rev }))).toMatchObject(fixture.seed)
  expect(() => app.read({ ...firstCursor(), rev: p.id })).toThrow('E_REVISION')
})

function profile(view: WorldView) {
  const lin = view.nodes.find(n => n.id === 'lin')!
  const guild = view.nodes.find(n => n.id === 'guild')!
  return { ...view, person: lin.name, guild:guild.name, credit:lin.values.timeCredit,
    treasury:guild.values.timeCredit, belief:view.beliefs[0]!.value }
}

function firstCursor() { return { world: first.world, branch: 'canon' as const } }

it('rejects a draft and invalid transfers without forking or touching belief', () => {
  const p = app.preview(payment)
  app.reject(p.id)
  expect(() => app.accept(p.id)).toThrow('E_STALE')
  for (const amount of [50, 0, -5, 1.5, NaN, 2 ** 53]) {
    expect(() => app.preview({ ...payment, action: {kind:'act',action:'payTime',args:{from:'lin',to:'guild',amount}} })).toThrow()
  }
  expect(() => app.preview({ ...payment, approvedBy:'engine' } as Change)).toThrow('E_INPUT')
  expect(app.read(firstCursor())).toEqual(first)
})

it('rolls back a failure after advancing the branch', () => {
  const p = app.preview(payment)
  app.store.db.exec("CREATE TRIGGER fail BEFORE INSERT ON record_version WHEN NEW.kind='fact' BEGIN SELECT raise(ABORT,'stop'); END;")
  expect(() => app.accept(p.id)).toThrow('stop')
  expect(app.read(firstCursor())).toEqual(first)
  expect(app.store.db.prepare('SELECT count(*) n FROM proposal').get()?.n).toBe(1)
})

it('detects a changed base at confirmation even from another connection', () => {
  const p = app.preview(payment)
  const other = new Worlds(new Store(file))
  try {
    other.accept(other.preview({ ...payment, branch: 'canon' }).id)
    expect(() => app.accept(p.id)).toThrow('E_STALE')
    expect(app.read(firstCursor()).heads.trial).toBeUndefined()
  } finally { other.store.close() }
})

it('round-trips edits, independent branches and multiple transfers without overwriting', () => {
  const trial = app.accept(app.preview(payment).id)
  const next = app.accept(app.preview({ ...payment, rev: trial.rev }).id)
  const edit = { kind:'edit', person:'余', guild:'远岸', belief: 8 } as const
  const canon = app.accept(app.preview({ ...payment, branch:'canon', action:storedAction(edit) }).id)
  expect(profile(canon)).toMatchObject({ credit:40, tick:0, person:'余', belief:8 })
  expect(profile(app.read({ ...firstCursor(), rev: first.rev }))).toMatchObject(fixture.seed)
  const encoded = app.exportArchive(first.world)
  const copy = app.importArchive(encoded)
  expect(copy.world).not.toBe(first.world)
  expect(copy).toEqual({ ...canon, world:copy.world })
  expect(profile(app.read({ world:copy.world, branch:'trial' }))).toMatchObject({ credit:16, treasury:34, belief:100, rev:next.rev })
  expect(app.exportArchive(copy.world)).toBe(encoded)
  expect(app.accept(trial.rev).world).toBe(first.world)
  expect(app.list()).toHaveLength(2)
})

it('rejects corrupt files, forged histories and cross-world reads', () => {
  app.accept(app.preview(payment).id)
  const archive = app.exportArchive(first.world)
  expect(() => app.importArchive(archive.replace('钟表', '错误'))).toThrow('E_ARCHIVE')
  const parsed = JSON.parse(archive)
  parsed.data.history[1].action.args.amount = 90
  parsed.sha256 = createHash('sha256').update(JSON.stringify(parsed.data)).digest('hex')
  expect(() => app.importArchive(JSON.stringify(parsed))).toThrow('E_ARCHIVE')
  expect(app.list()).toHaveLength(1)
  const other = app.create(storedSeed(fixture.seed))
  expect(() => app.read({ ...firstCursor(), rev: other.rev })).toThrow('E_REVISION')
})

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import fixture from '../../../fixtures/engine/time-market.json'
import { Store } from '../../storage/src/database'
import { Worlds } from './worlds'
import { storedSeed, storedAction } from './input'

// Record only a local baseline. Timings are intentionally not CI thresholds.
it('records a fresh-file market baseline with both branches after restart', () => {
  const dir = mkdtempSync(join(tmpdir(), 'market-baseline-'))
  const totals: number[] = []
  try {
    for (let i = 0; i < 33; i++) {
      const file = join(dir, i + '.sqlite')
      const started = performance.now()
      const market = new Worlds(new Store(file))
      let world: string
      try {
        const initial = market.create(storedSeed(fixture.seed))
        world = initial.world
        const p = market.preview({ world, branch:'trial', rev:initial.rev,
          action:storedAction(fixture.payment) })
        market.accept(p.id)
      } finally { market.store.close() }
      const reopened = new Worlds(new Store(file))
      try {
        const canon = reopened.read({ world, branch:'canon' })
        const trial = reopened.read({ world, branch:'trial' })
        if (i >= 3) totals.push(performance.now() - started)
        expect([canon.nodes.find(n=>n.id==='lin')!.values.timeCredit, trial.nodes.find(n=>n.id==='lin')!.values.timeCredit]).toEqual([fixture.seed.credit, fixture.expected.credit])
      } finally { reopened.store.close() }
    }
    totals.sort((a,b) => a-b)
    console.log('Market create → preview → commit → reopen → read both (30 samples), median ms:',
      ((totals[14]! + totals[15]!) / 2).toFixed(2))
  } finally { rmSync(dir, { recursive:true, force:true }) }
}, 15000)

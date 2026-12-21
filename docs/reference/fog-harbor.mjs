// Standalone v0.3 design experiment. Run with node docs/reference/fog-harbor.mjs.
// P = port, E = east lighthouse, W = west lighthouse. No model, clock or database.
import assert from 'node:assert/strict'

const scale = 1_000_000
const unit = n => Math.round(n * scale)
const mul = (a, b) => Math.floor((a * b + scale / 2) / scale)
const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0)
const lights = ['E', 'W']
const influence = { P: 0.8, E: 0.5, W: 0.5 }
const intensity = { open: 0.8, book: 0.6, deliver: 1, check: 0.4 }

// A reproducible per-route draw for the sensitivity check only.
function draw(key) {
  let h = 2166136261
  for (const c of key) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  h ^= h >>> 16
  h = Math.imul(h, 0x7feb352d)
  h ^= h >>> 15
  return (h >>> 0) % scale
}

function propagate(action, options) {
  const { mode, swap, reverse, volatility, seed, threshold, epsilon } = options
  const id = name => swap ? ({ E: 'W', W: 'E' }[name] ?? name) : name
  const routes = lights.flatMap(tower => [
    { key: mode === 'split' ? 'supply-' + tower : 'supply', from: 'P', to: tower, strength: unit(0.8) },
    { key: 'report-' + tower, from: tower, to: 'P', strength: unit(0.75) }
  ])
  if (reverse) routes.reverse()
  // Counterfactual: issue a separate channel to each actual addressee.
  // Reports travel to P only. There is no assumed broadcast of private reports.
  const eligible = mode === 'addressed' ? routes.filter(r =>
    r.from === action.actor && action.targets.includes(r.to)
  ).map(r => ({ ...r, key: r.key + '-' + r.to })) : routes
  const sent = new Map(), edges = new Map(), locked = new Map()
  let active = new Map([[action.actor, unit(intensity[action.kind])]])
  let round = 0
  while (active.size) {
    assert(++round < 10000, 'incomplete snapshot')
    const candidates = new Map(), next = new Map()
    for (const [source, x] of active) {
      sent.set(source, x)
      for (const r of eligible) {
        if (r.from !== source || (locked.has(r.key) && locked.get(r.key) !== r)) continue
        const base = mul(x, r.strength)
        const tie = id(r.from) + '/' + id(r.to)
        const prior = candidates.get(r.key)
        if (!prior || base > prior.base || (base === prior.base && tie < prior.tie)) {
          candidates.set(r.key, { r, base, tie })
        }
      }
    }
    for (const [key, { r, base, tie }] of [...candidates].sort(([a], [b]) => compare(a, b))) {
      locked.set(key, r)
      const salt = [seed, action.id, key, tie].join('/')
      const sign = draw(salt + '/direction') < unit(influence[r.from]) ? 1 : -1
      const factor = scale + sign * mul(unit(volatility), draw(salt + '/amplitude'))
      const output = Math.min(scale, mul(base, factor))
      if ((edges.get(key)?.output ?? -1) >= output) continue
      edges.set(key, { key, round, from: r.from, to: r.to, output })
      if (output >= unit(threshold)) next.set(r.to, Math.max(next.get(r.to) ?? 0, output))
    }
    active = new Map([...next].filter(([v, value]) =>
      !sent.has(v) || value - sent.get(v) > unit(epsilon)))
  }
  return { action, edges: [...edges.values()].sort((a, b) => compare(a.key, b.key)) }
}

function decide(s, actor) {
  if (actor === 'P') {
    if (!s.open) return { kind: 'open', targets: lights }
    if (s.booking) return { kind: 'deliver', targets: [s.booking] }
    return null
  }
  if (!s.open) return null
  if (!s.booking && s.stock[actor] < 2) return { kind: 'book', targets: ['P'] }
  if (s.stock[actor] >= 2 && s.worried[actor] && !s.checked[actor]) {
    return { kind: 'check', targets: ['P'] }
  }
  return null
}

function simulate(config = {}) {
  const opt = { mode: 'shared', swap: false, reverse: false, volatility: 0, seed: 1,
    threshold: 0.1, epsilon: 0.001, ...config }
  let s = { open: false, stock: { P: 4, E: 1, W: 0 }, booking: null,
    worried: { E: true, W: true }, checked: { E: false, W: false } }
  const log = []
  for (let tick = 1; tick <= 6; tick++) {
    const actors = opt.reverse ? ['W','E','P'] : ['P','E','W']
    const intents = actors.flatMap(actor => {
      const a = decide(s, actor)
      return a ? [{ ...a, actor, id: [tick, actor, a.kind].join('-') }] : []
    })
    if (!intents.length) break
    const requests = intents.filter(a => a.kind === 'book')
      .sort((a,b) => s.stock[a.actor] - s.stock[b.actor])
    assert(requests.length < 2 || s.stock[requests[0].actor] !== s.stock[requests[1].actor])
    const roots = intents.filter(a => a.kind !== 'book' || a === requests[0])
      .sort((a,b) => compare(a.id, b.id))
    const direct = structuredClone(s)
    for (const a of roots) {
      if (a.kind === 'open') direct.open = true
      if (a.kind === 'check') direct.checked[a.actor] = true
      if (a.kind === 'book') direct.booking = a.actor
      if (a.kind === 'deliver') {
        assert(s.stock.P >= 2 && s.booking === a.targets[0])
        direct.stock.P -= 2
        direct.stock[s.booking] += 2
        direct.booking = null
      }
    }
    assert.equal(Object.values(direct.stock).reduce((a,b) => a + b), 5)
    const snapshots = roots.map(a => propagate(a, opt))
    const sets = { P: [], E: [], W: [] }
    for (const { action, edges } of snapshots) {
      for (const edge of edges) sets[edge.to].push({ action: action.id, ...edge })
    }
    // Frozen internal-event response. Own inventory is observable even without an edge.
    // 'observe' tests a separate direct observation as an eligible source.
    const state = structuredClone(direct)
    for (const tower of lights) {
      const receipt = direct.stock[tower] > s.stock[tower]
      if ((sets[tower].length || (opt.mode === 'observe' && receipt)) && direct.stock[tower] >= 2) {
        state.worried[tower] = false
      }
    }
    log.push({tick, rejected: requests.slice(1).map(a=>a.id), snapshots, sets, state})
    s = state
  }
  return log
}

function summarize(log) {
  const all = log.flatMap(t => t.snapshots)
  const deliveries = all.filter(x => x.action.kind === 'deliver')
  return {
    roots: all.length, edges: all.reduce((n,x) => n + x.edges.length, 0),
    missingDeliveryEdges: deliveries.filter(({action,edges}) =>
      !edges.some(e => e.to === action.targets[0])).length,
    checks: all.filter(x => x.action.kind === 'check').map(x => x.action.id),
    stillWorried: lights.filter(t => log.at(-1).state.worried[t])
  }
}

const baseline = simulate()
assert.deepEqual(baseline, simulate({ reverse: true }))
assert.deepEqual(baseline[1].rejected, ['2-E-book'])
assert.equal(baseline[2].sets.W.length, 0)
assert.equal(baseline[3].snapshots.length, 2)
assert.deepEqual(baseline[4].state.stock, { P: 0, E: 3, W: 2 })
assert.deepEqual(summarize(baseline).checks, ['4-W-check'])
assert.deepEqual(summarize(simulate({swap:true})).checks, ['6-E-check'])
assert.deepEqual(summarize(simulate({ mode: 'observe' })).checks, [])
for (const t of baseline) {
  console.log('T'+t.tick, t.snapshots.map(({ action:a, edges }) =>
    a.id+' '+edges.map(e => e.from+'→'+e.to+' '+e.output/scale).join(', ')).join(' | '),
    JSON.stringify(t.state))
}
for (const config of [{},{swap:true},{mode:'split'},{mode:'observe'},{mode:'addressed'}]) {
  const log = simulate(config)
  assert.deepEqual(log,simulate({...config,reverse:true}))
  console.log(JSON.stringify(config),JSON.stringify(summarize(log)))
}
for (const threshold of [0.1, 0.5]) {
  const runs = Array.from({ length:100 }, (_,i) => {
    const opt = { seed: i + 1, volatility: 0.3, threshold }
    const run = simulate(opt)
    assert.deepEqual(run,simulate({...opt,reverse:true}))
    return summarize(run)
  })
  console.log({threshold, runs:runs.length, withCheck:runs.filter(x => x.checks.length).length,
    missing:runs.reduce((n,x)=>n+x.missingDeliveryEdges,0),
    edges:[Math.min(...runs.map(x=>x.edges)),Math.max(...runs.map(x=>x.edges))]})
}

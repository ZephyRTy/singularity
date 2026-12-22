import { inspect, preview, unknown } from '../../../docs/wdl/reference.mjs'
import { evaluate } from './attributes.ts'
import { snapshot } from './snapshot.mjs'

// Relation declarations belong to the host model. Keep the 0.2 evaluator input unchanged.
function languageModel({relationTypes,simulation,calculus,...wdl}) {
  if(wdl.wdlVersion==='0.3' && calculus)return {...wdl,wdlVersion:'0.2'}
  if(calculus || simulation)throw Error('E_VERSION')
  return wdl
}

// Project derived fields and persistent overlays without writing them to SQLite.
/** @returns {import('../../contracts/src/index').Projection} */
export function project(model, rows) {
  const {wdl,relations} = snapshot(rows)
  const view = inspect(languageModel(model), wdl)
  const nodes = [], beliefs = []
  const links = relations.map(({from,key,to})=>({from,key,to}))
  for (const r of rows) {
    if (r.kind === 'entity') {
      const values = {}
      for (const [key,p] of Object.entries(model.predicates)) {
        if (!p.value || !p.subject.includes(r.type_key)) continue
        const value = view.get(r.record_id,key)
        values[key] = value === unknown ? null : value
      }
      nodes.push({ id:r.record_id, type:r.type_key, name:JSON.parse(r.payload).name, values })
    }
    if (r.kind !== 'fact') continue
    if (r.holder_id != null) {
      beliefs.push({ id:r.record_id, subject:r.subject_id, holder:r.holder_id, key:r.type_key, value:JSON.parse(r.payload) })
    }
  }
  const base={ nodes, links, relations, beliefs }
  return model.calculus?evaluate(model,base):base
}

export function settle(model, rows, command, tick, rootId) {
  const {wdl} = snapshot(rows)
  const {events,writes} = preview(languageModel(model),wdl,command)
  const eventId = id => id === 1 ? rootId : rootId + ':' + id
  const prior=wdl.values
  const trace=writes.map(write=>{
    const subject=prior[write.subject]??={}
    const before=subject[write.predicate]??null
    subject[write.predicate]=write.value
    return {...write,before}
  })
  const changes = events.map(e => ({
    record_id:eventId(e.id), kind:'event', type_key:e.type, valid_from:tick,
    payload:JSON.stringify({ seq:e.id, args:e.args, cause:e.cause && eventId(e.cause), rule:e.rule ?? null,
      writes:trace.filter(w => w.event === e.id) })
  }))
  // A chain may touch the same property more than once in one tick. Keep the
  // complete ordered event log and persist just the final interval per slot.
  const final = new Map()
  for (const write of writes) final.set(write.subject + ':' + write.predicate,write)
  let index = 0
  for (const {subject,predicate,value,event} of final.values()) {
    const old = rows.find(r => r.kind === 'fact' && r.subject_id === subject &&
      r.type_key === predicate && r.holder_id == null)
    if (old) {
      if (old.valid_from > tick) throw Error('E_SNAPSHOT')
      changes.push(old.valid_from===tick
        ? {kind:'tombstone',record_id:old.record_id,valid_from:tick,type_key:old.type_key}
        : {...old,valid_to:tick})
    }
    changes.push({
      kind:'fact', record_id:rootId + '-v' + ++index, valid_from:tick, valid_to:null,
      type_key:predicate, subject_id:subject, event_id:eventId(event), payload:JSON.stringify(value)
    })
  }
  return {changes}
}

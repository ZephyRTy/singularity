import type { Action, Projection, Seed, WorldEvent } from '../../contracts/src'
import type { Row } from '../../storage/src/database'
import { intents, type Template } from '../../templates/src'
import { project, settle } from '../../world-engine/src/settle.mjs'
import { check, fields } from './input'

const json = JSON.stringify

function entity(id:string, type:string, name:string, tick:number): Row {
  return {record_id:id, type_key:type, kind:'entity', valid_from:tick, payload:json({name})}
}

export function initial(t: Template, seed: Seed) {
  const values = seed.fields!
  const rows: Row[] = []
  for (const a of t.actors) {
    rows.push(entity(a.id,a.type,String(values[a.id]),0))
    for (const [key,base] of Object.entries(a.values)) {
      rows.push({kind:'fact', record_id:'base-'+a.id+'-'+key, type_key:key,
        subject_id:a.id, valid_from:0, payload:json(values[a.id+'.'+key] ?? base)})
    }
  }
  for (const [from,key,to] of t.links) {
    rows.push({kind:'fact',record_id:'link-'+rows.length,subject_id:from,target_id:to,type_key:key,valid_from:0})
  }
  for (const b of t.beliefs ?? []) {
    rows.push({kind:'fact',record_id:b.id,subject_id:b.subject,holder_id:b.holder,type_key:b.key,
      valid_from:0,payload:json(values[b.id])})
  }
  return rows
}

export function eventsOf(rows: Row[]): WorldEvent[] {
  return rows.filter(r => r.kind === 'event').map(r => {
    const p = JSON.parse(r.payload!)
    // Old transfer event payloads used inline arguments.
    return {id:r.record_id,tick:r.valid_from,type:r.type_key,seq:p.seq ?? 1,
      args:p.args ?? {from:p.from,to:p.to,amount:p.amount},cause:p.cause ?? null,rule:p.rule ?? null}
  }).sort((a,b) => a.tick - b.tick || a.seq - b.seq)
}

function author(t:Template, rows:Row[], action:Exclude<Action,{kind:'act'}>, id:string, tick:number): Row[] {
  const actors = rows.filter(r => r.kind === 'entity')
  if (action.kind === 'revise') {
    const beliefs = rows.filter(r => r.holder_id != null)
    fields(action.names,actors.map(r => r.record_id))
    fields(action.beliefs,beliefs.map(r => r.record_id))
    const records = [...actors,...beliefs]
    const edits = records.map(r => ({
      ...r, payload:json(r.kind === 'entity' ? {name:action.names[r.record_id]} : action.beliefs[r.record_id])
    })).filter((r,i) => r.payload !== records[i]!.payload)
    check(edits.length,'E_NO_CHANGE')
    return edits
  }
  check(t.authoring,'E_ACCESS')
  if (action.kind === 'add') return [entity('n-'+id,t.authoring.type,action.name,tick)]
  const {from,to} = action
  check(from !== to && [from,to].every(k => actors.some(a => a.record_id === k)), 'E_REF')
  check(!rows.some(r => r.subject_id === from && r.target_id === to && r.type_key === t.authoring!.edge),'E_CONFLICT')
  return [{kind:'fact',record_id:'rel-'+id,subject_id:from,target_id:to,type_key:t.authoring.edge,valid_from:tick}]
}

export function calculate(t:Template, rows:Row[], action:Action, id:string, base:number) {
  let changes:Row[]
  const tick = action.kind === 'act' ? base + 1 : base
  if (action.kind === 'act') {
    check(intents(t).some(([key]) => key === action.action),'E_ACCESS')
    const event = t.model.eventTypes[t.model.actions[action.action]!.emit]!
    fields(action.args,[...Object.keys(event.roles), ...Object.keys(event.fields)])
    for (const key of Object.keys(event.roles)) check(typeof action.args[key] === 'string')
    const choices = t.choices?.[action.action]
    const chosen = action.option === undefined ? undefined : choices?.options[action.option]
    check(choices ? chosen : action.option === undefined)
    const command = {action:action.action,args:action.args,context:chosen?.context}
    changes = settle(t.model,rows,command,tick,'e-'+id).changes as Row[]
  } else {
    changes = author(t,rows,action,id,tick)
  }
  const merged = new Map(rows.map(r => [r.record_id,r]))
  for (const r of changes) {
    if (r.valid_to === tick) merged.delete(r.record_id)
    else merged.set(r.record_id,r)
  }
  const next:Projection = project(t.model,[...merged.values()])
  return {changes,next,tick,events:eventsOf(changes)}
}

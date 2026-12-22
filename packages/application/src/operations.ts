import {resolveStep} from './step'
import {close,editRelation} from './relations'
import { authorChanges } from './author'
import { planRepair } from './creation/repair'
import type { BaseAction as Action, Projection, Seed, WorldEvent } from '../../contracts/src'
import type { Row } from '../../storage/src/database'
import { intents, type Template } from '../../templates/src'
import { project, settle } from '../../world-engine/src/settle.mjs'
import { check, fields } from './input'

const json = JSON.stringify

function entity(id:string, type:string, name:string, tick:number): Row {
  return {record_id:id, type_key:type, kind:'entity', valid_from:tick, payload:json({name})}
}

export function initial(t: Template, seed: Seed,origin?:string) {
  const values = seed.fields!
  const rows: Row[] = []
  for (const a of t.actors) {
    rows.push(entity(a.id,a.type,String(values[a.id]??a.name),0))
    for (const [key,base] of Object.entries(a.values)) {
      rows.push({kind:'fact', record_id:'base-'+a.id+'-'+key, type_key:key,
        subject_id:a.id, valid_from:0, payload:json(values[a.id+'.'+key] ?? base)})
    }
  }
  for (const [i,[from,key,to]] of t.links.entries()) {
    const schema=t.model.relationTypes?.[key]
    check(!schema||origin,'E_REVISION')
    const relation=schema?{id:'seed-'+i,attributes:t.linkValues?.[i]??{},sourceRev:origin!}:undefined
    rows.push({kind:'fact',record_id:'link-'+rows.length,subject_id:from,target_id:to,type_key:key,valid_from:0,...(relation?{relation}:{})})
  }
  for (const b of t.beliefs ?? []) {
    rows.push({kind:'fact',record_id:b.id,subject_id:b.subject,holder_id:b.holder,type_key:b.key,
      valid_from:0,payload:json(values[b.id])})
  }
  return rows
}

export function eventsOf(rows: Row[],order:{id:string}[]=[]): WorldEvent[] {
  const rank=new Map(order.map((r,i)=>['e-'+r.id,i]))
  const at=(id:string)=>rank.get(id.split(':')[0]!)??0
  return rows.filter(r => r.kind === 'event').map(r => {
    const p = JSON.parse(r.payload!)
    // Old transfer event payloads used inline arguments.
    return {id:r.record_id,tick:r.valid_from,type:r.type_key,seq:p.seq ?? 1,
      ...(p.step?{step:p.step}:{}),writes:p.writes??[],args:p.args ?? {from:p.from,to:p.to,amount:p.amount},cause:p.cause ?? null,rule:p.rule ?? null}
  }).sort((a,b) => a.tick - b.tick || at(a.id)-at(b.id) || a.seq - b.seq)
}

function author(t:Template, rows:Row[], action:Exclude<Action,{kind:'act'|'repair'|'step'}>, id:string, tick:number): Row[] {
  // The revision retains the prose. It introduces no facts or events.
  if (action.kind === 'manuscript') return []
  if (action.kind === 'author') return authorChanges(t,rows,action,id,tick)
  const actors = rows.filter(r => r.kind === 'entity')
  if (action.kind==='remove') {
    const key = action.entity
    check(actors.some(r=>r.record_id===key),'E_REF')
    return rows.filter(r=>r.record_id===key || (r.kind==='fact' &&
      [r.subject_id,r.target_id,r.holder_id].includes(key))).map(r=>close(r,tick))
  }
  if(action.kind==='reweight'){
    check(t.key==='northern-alliance' && new Set(action.changes.map(c=>c.id)).size===action.changes.length,'E_CONFLICT')
    const edits=action.changes.flatMap(({id:rid,power},i)=>{
      const row=rows.find(r=>r.relation?.id===rid)
      check(row?.relation && row.subject_id && row.target_id,'E_REF')
      if(row.relation.attributes.votingPower===power)return []
      const pair=editRelation(rows,t.model.relationTypes?.[row.type_key],{kind:'relationEdit',id:rid,
        edge:{from:row.subject_id,key:row.type_key,to:row.target_id},
        attributes:{...row.relation.attributes,votingPower:power}},id,tick)
      pair[1]!.record_id+='-'+i
      return pair
    })
    check(edits.length,'E_NO_CHANGE')
    return edits
  }
  if(action.kind==='relationEdit')return editRelation(rows,t.model.relationTypes?.[action.edge.key],action,id,tick)
  if (action.kind==='relation') {
    check(!t.model.relationTypes?.[action.edge.key],'E_ACCESS')
    const old = rows.find(r=>r.kind==='fact' && r.holder_id==null && r.type_key===action.edge.key &&
      r.subject_id===action.edge.from && r.target_id===action.edge.to)
    check(old,'E_REF')
    const changes = [close(old,tick)]
    if (action.replacement) {
      const {from,to,key} = action.replacement
      check(!t.model.relationTypes?.[key],'E_ACCESS')
      check(from!==to,'E_REF')
      check(Object.hasOwn(t.model.predicates,key),'E_TYPE')
      const spec = t.model.predicates[key]!
      check(actors.some(a=>a.record_id===from && spec.subject.includes(a.type_key)) &&
        actors.some(a=>a.record_id===to && spec.target?.includes(a.type_key)),'E_TYPE')
      check(from!==old.subject_id || to!==old.target_id || key!==old.type_key,'E_NO_CHANGE')
      check(!rows.some(r=>r!==old && r.kind==='fact' && r.subject_id===from && r.type_key===key &&
        (spec.cardinality==='one'||r.target_id===to)),'E_CONFLICT')
      changes.push({kind:'fact',record_id:'rel-'+id,type_key:key,subject_id:from,target_id:to,valid_from:tick})
    }
    return changes
  }
  if (action.kind === 'revise') {
    const beliefs = rows.filter(r => r.holder_id != null && typeof JSON.parse(r.payload!) === 'number')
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
  let impact:string[]|undefined
  let seal:import('../../contracts/src').Step['seal']
  const tick = action.kind === 'act'||action.kind==='step'||action.kind==='reweight' ? base + 1 : base
  if(action.kind==='step'){
    const result=resolveStep(t,rows,project(t.model,rows),action,id,tick)
    changes=result.changes
    seal=result.seal
  }else if(action.kind==='repair'){
    const result=planRepair(t,rows,action).resolve(action.winners,id,tick)
    changes=[...result.end.map(r=>close(r,tick)),...result.insert]
    impact=result.impact
  }else if (action.kind === 'act') {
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
  for(const r of changes)if(r.target_id && r.valid_to==null)r.last_changed_rev=id
  const merged = new Map(rows.map(r => [r.record_id,r]))
  for (const r of changes) {
    if (r.kind==='tombstone' || r.valid_to === tick) merged.delete(r.record_id)
    else merged.set(r.record_id,r)
  }
  const next:Projection = project(t.model,[...merged.values()])
  return {changes,next,tick,events:eventsOf(changes),impact,...(seal?{seal}:{})}
}

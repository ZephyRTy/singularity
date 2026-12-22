import {createHash} from 'node:crypto'
import type {Projection,Step,StepLog,WorldEvent} from '../../contracts/src'
import type {Row} from '../../storage/src/database'
import {managed,type Template} from '../../templates/src'
import {decimal} from '../../world-engine/src/numbers'
import {simulate} from '../../world-engine/src/simulation'
import {close} from './relations'
import {check} from './input'

export function resolveStep(t:Template,rows:Row[],base:Projection,step:Step,id:string,tick:number){
  const policy=t.model.simulation
  check(policy,'E_ACCESS')
  const latest=rows.filter(r=>r.kind==='event' && r.type_key==='step').sort((a,b)=>b.valid_from-a.valid_from)[0]
  const prior:StepLog|undefined=latest && JSON.parse(latest.payload!).step
  const {log,effects,moves,draws}=simulate(policy,base,prior,step,tick)
  const writes:NonNullable<WorldEvent['writes']>=[]
  const event='e-'+id,changes:Row[]=[]
  for(const {subject,key,value,operation} of effects){
    const node=base.nodes.find(n=>n.id===subject)
    check(node && t.model.predicates[key]?.subject.includes(node.type) && t.model.predicates[key]?.value && !managed(t,key),'E_ACCESS')
    check(!writes.some(w=>w.subject===subject && w.predicate===key),'E_CONFLICT')
    const old=rows.find(r=>r.kind==='fact' && r.subject_id===subject && r.type_key===key && !r.holder_id)
    const before=old?JSON.parse(old.payload!):null
    let next=value
    // A modified balance may be debited by a delta, never replaced with its effective value.
    if(base.explanations?.[subject]?.[key]?.effective!==before)check(operation==='add','E_PROTECTED')
    if(operation==='add'){
      check(typeof before==='number' && typeof value==='number','E_UNKNOWN')
      next=decimal(before,'add',value)
      check(next>=0,'E_RANGE')
    }
    writes.push({subject,predicate:key,value:next,before})
    if(old)changes.push(close(old,tick))
    changes.push({kind:'fact',type_key:key,record_id:event+'-w'+writes.length,valid_from:tick,
      subject_id:subject,payload:JSON.stringify(next),event_id:event})
  }
  for(const {from,key,to,holder} of moves){
    const old=rows.filter(r=>r.kind==='fact' && r.subject_id===from && r.type_key===key && r.target_id)
    const target=base.nodes.find(n=>n.id===to)
    check(old.length===1 && old[0]!.target_id!==to && target && t.model.predicates[key]?.target?.includes(target.type),'E_REF')
    if(holder)check(old[0]!.target_id===holder,'E_ACCESS')
    check(!changes.some(c=>c.record_id===old[0]!.record_id),'E_CONFLICT')
    changes.push(close(old[0]!,tick),{kind:'fact',record_id:event+'-r'+changes.length,subject_id:from,
      target_id:to,type_key:key,valid_from:tick,event_id:event,
      ...(old[0]!.relation?{relation:{...old[0]!.relation,sourceRev:id}}:{})})
  }
  const payload=JSON.stringify({seq:1,args:{},writes,step:log})
  const digest=createHash('sha256').update(JSON.stringify([t.version,payload,moves])).digest('hex')
  if(step.seal)check(step.seal.digest===digest && JSON.stringify(draws)===JSON.stringify(step.seal.draws),'E_REPLAY')
  changes.unshift({kind:'event',record_id:event,valid_from:tick,type_key:'step',payload})
  return {changes,seal:{digest,draws}}
}

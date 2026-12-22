import type { AuthorAction } from '../../contracts/src'
import { draftEntityId, draftRelationId } from '../../contracts/src'
import type { Row } from '../../storage/src/database'
import { managed, templateFor, type Template } from '../../templates/src'
import {attributes} from './relations'
import { check } from './input'

// A draft is a same-tick correction. Resolve references within this revision
// only. No event or command supplied by a model is executed here.
export function authorChanges(t:Template, rows:Row[], action:AuthorAction, rev:string, tick:number):Row[] {
  const changes:Row[] = []
  const entities = new Map(rows.filter(r=>r.kind==='entity').map(r=>[r.record_id,r.type_key]))
  const refs = new Map<string,string>()
  const {entityTypes,predicates} = t.model
  for (const [index,{command:c}] of action.draft.edits.entries()) {
    if (c.op !== 'create') continue
    check(Object.hasOwn(entityTypes,c.type),'E_TYPE')
    check(!refs.has(c.ref),'E_DUPLICATE')
    const id = draftEntityId(rev,index)
    refs.set(c.ref,id)
    changes.push({kind:'entity',type_key:c.type,record_id:id,valid_from:tick,payload:JSON.stringify({name:c.name.trim()})})
  }
  // Never resolve a name as an ID, or accept guessed persistent IDs for new nodes.
  const types = new Map(entities)
  for (const r of changes) types.set(r.record_id,r.type_key)
  function resolve(ref:string, allowed?:string[]) {
    const id = ref.startsWith('@') ? refs.get(ref) : entities.has(ref) ? ref : undefined
    check(id,'E_REF')
    if (allowed) check(allowed.includes(types.get(id)!),'E_TYPE')
    return id
  }

  const touched = new Set<string>()
  for (const [index,{command:c}] of action.draft.edits.entries()) {
    if (c.op !== 'assert') continue
    const key = c.predicate
    check(Object.hasOwn(predicates,key),'E_TYPE')
    const spec = predicates[key]!
    const subject = resolve(c.subject,spec.subject)
    const holder = c.holder===null ? null : resolve(c.holder)
    const fact:Row = {kind:'fact',type_key:key,record_id:'f'+index+'-'+rev,valid_from:tick,
      subject_id:subject,holder_id:holder}
    if ('target' in c) {
      check(spec.target && holder===null,'E_TYPE')
      const target = resolve(c.target,spec.target)
      check(target!==subject,'E_REF')
      const schema=t.model.relationTypes?.[key]
      check(schema || !c.attributes,'E_TYPE')
      if(schema)fact.relation={id:draftRelationId(rev,index),sourceRev:rev,attributes:attributes(schema,c.attributes??{})}
      check(![...rows,...changes].some(r=>r.kind==='fact' && r.subject_id===subject && r.type_key===key &&
        (spec.cardinality==='one' || (!schema?.parallel && r.target_id===target))),'E_CONFLICT')
      changes.push({...fact,target_id:target})
      continue
    }
    check(spec.value && spec.cardinality==='one','E_TYPE')
    check(!managed(t,key),'E_PROTECTED')
    const value = c.value
    if (spec.value.type==='integer'||spec.value.type==='number') {
      check(typeof value==='number' && Number.isSafeInteger(value) &&
        value >= (spec.value.minimum ?? Number.MIN_SAFE_INTEGER) && value <= (spec.value.maximum??Number.MAX_SAFE_INTEGER),'E_TYPE')
    } else if (spec.value.type==='string') check(typeof value==='string' && value.trim() && value.length<=8192,'E_TYPE')
    else check(spec.value.type==='boolean' && typeof value==='boolean','E_TYPE')
    const slot = JSON.stringify([subject,key,holder])
    check(!touched.has(slot),'E_DUPLICATE')
    touched.add(slot)
    const old = rows.find(r=>r.kind==='fact' && r.type_key===key && r.subject_id===subject &&
      (r.holder_id ?? null)===holder)
    const payload = JSON.stringify(value)
    if (old?.payload===payload) continue
    // Existing lifecycle flags must still pass the action guards (e.g. death).
    check(!old || holder!==null || typeof value!=='boolean'||!Object.hasOwn(templateFor(t.key).model.predicates,key),'E_PROTECTED')
    if (old && old.valid_from===tick) {
      changes.push({...old,payload,event_id:null})
    } else {
      if (old) changes.push({...old,valid_to:tick})
      changes.push({...fact,payload})
    }
  }
  check(changes.length,'E_NO_CHANGE')
  return changes
}

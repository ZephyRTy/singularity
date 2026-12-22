import type {Action,Definition,RelationSchema,Scalar} from '../../contracts/src'
import type {Row} from '../../storage/src/database'
import {check} from './input'

export function usesRelations(a:Action){
  const edit=a.kind==='date'?a.edit:a
  const declared=(d:Definition)=>d.kind==='relation' && !!d.relation
  if(edit.kind==='define')return edit.definitions.some(declared)
  if(edit.kind==='author')return !!edit.draft.definitions?.some(declared) ||
    edit.draft.edits.some(({command:c})=>'attributes' in c)
  return edit.kind==='relationEdit'
}

// An omitted field stays unknown. Validate the complete new set, including removed keys.
export function attributes(schema:RelationSchema,values:Record<string,Scalar>){
  const fields=new Map(schema.attributes.map(f=>[f.key,f]))
  for(const [key,value] of Object.entries(values)){
    const field=fields.get(key)
    check(field,'E_TYPE')
    if(field.type==='integer'){
      check(typeof value==='number' && Number.isSafeInteger(value) &&
        value>=(field.minimum??Number.MIN_SAFE_INTEGER) && value<=(field.maximum??Number.MAX_SAFE_INTEGER),'E_TYPE')
    }else if(field.type==='string')check(typeof value==='string' && value.trim() && value.length<=8192,'E_TYPE')
    else check(typeof value==='boolean','E_TYPE')
  }
  return Object.fromEntries(schema.attributes.filter(f=>Object.hasOwn(values,f.key)).map(f=>[f.key,values[f.key]!]))
}

export function close(row:Row,tick:number):Row {
  return row.valid_from<tick ? {...row,valid_to:tick} :
    {kind:'tombstone',record_id:row.record_id,type_key:row.type_key,valid_from:tick}
}

export function editRelation(rows:Row[],schema:RelationSchema|undefined,
  action:Extract<Action,{kind:'relationEdit'}>,rev:string,tick:number):Row[]{
  const {id,edge}=action
  const old=rows.find(r=>r.relation?.id===id)
  check(schema && old?.relation && old.subject_id===edge.from && old.target_id===edge.to && old.type_key===edge.key,'E_REF')
  const end=close(old,tick)
  if(action.attributes===null)return [end]
  const values=attributes(schema,action.attributes)
  check(JSON.stringify(values)!==JSON.stringify(old.relation.attributes),'E_NO_CHANGE')
  return [end,{kind:'fact',record_id:'rv-'+rev,type_key:edge.key,subject_id:edge.from,target_id:edge.to,
    valid_from:tick,relation:{id,sourceRev:rev,attributes:values}}]
}

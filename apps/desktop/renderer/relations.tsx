import {useState} from 'react'
import type {RelationField,RelationSchema,RelationVersion,Scalar,WorldView} from '@singularity/contracts'
import {formatTick,viewTemplate} from '../../../packages/templates/src'

type Values=Record<string,Scalar>
const identifier='[a-zA-Z][a-zA-Z0-9_]{0,63}'
export function RelationDefinition(){
  const [fields,set]=useState<RelationField['type'][]>([])
  const [many,multiple]=useState(false)
  return <>
    <label className="relation-flag"><input type="checkbox" name="many" checked={many} onChange={e=>multiple(e.target.checked)}/>允许多值</label>
    {many && <label className="relation-flag wide"><input type="checkbox" name="parallel"/>同一对实体可有多份独立关系</label>}
    {fields.map((type,i)=><fieldset key={i} className="relation-field">
      <legend>关系属性 {i+1}</legend>
      <label>属性名称<input required maxLength={48} name={'fieldLabel'+i} placeholder="票权"/></label>
      <label>属性标识<input required pattern={identifier} name={'fieldKey'+i} placeholder="votingPower"/></label>
      <label className="wide">属性类型<select name={'fieldType'+i} value={type}
        onChange={e=>set(fields.map((f,j)=>i===j?e.target.value as typeof type:f))}>
        <option value="integer">整数</option><option value="string">文字</option><option value="boolean">是非</option>
      </select></label>
      {type==='integer' && <><label>最小值<input type="number" name={'min'+i} placeholder="不限"/></label>
        <label>最大值<input type="number" name={'max'+i} placeholder="不限"/></label></>}
    </fieldset>)}
    <div className="flex-row wide">
      <button type="button" className="btn-ms btn-ms-ghost" disabled={fields.length>=16}
        onClick={()=>set([...fields,'integer'])}>+ 关系属性</button>
      {!!fields.length && <button type="button" className="usage-link" onClick={()=>set(fields.slice(0,-1))}>移除末项</button>}
    </div>
  </>
}
export function relationSchema(data:FormData){
  const attributes:RelationField[]=[]
  const get=(key:string)=>String(data.get(key))
  for(let i=0;data.has('fieldKey'+i);i++){
    const type=get('fieldType'+i) as RelationField['type']
    const base={key:get('fieldKey'+i),label:get('fieldLabel'+i)}
    attributes.push(type==='integer'?{...base,type,
      ...(data.get('min'+i)?{minimum:Number(get('min'+i))}:{}),
      ...(data.get('max'+i)?{maximum:Number(get('max'+i))}:{})}:{...base,type})
  }
  const parallel=data.has('parallel')
  return parallel||attributes.length?{relation:{attributes,parallel}}:{}
}
function parse(field:RelationField,value:string):Scalar{
  return field.type==='integer'?Number(value):field.type==='boolean'?value==='true':value
}
export function readAttributes(data:FormData,schema:RelationSchema):Values{
  return Object.fromEntries(schema.attributes.flatMap(f=>{
    const value=data.get('attribute-'+f.key)
    return value?[[f.key,parse(f,String(value))]]:[]
  }))
}
export function RelationFields({schema,values={},change}:{
  schema:RelationSchema,values?:Values,change?:(attrs:Values)=>void
}){
  return <>{schema.attributes.map(f=>{
    const value=String(values[f.key]??'')
    const props=change?{value,onChange:(e:{target:{value:string}})=>{
      const next={...values}
      if(e.target.value==='')delete next[f.key]
      else next[f.key]=parse(f,e.target.value)
      change(next)
    }}:{defaultValue:value,name:'attribute-'+f.key}
    return <label key={f.key}>{f.label}{f.type==='boolean'?
      <select {...props}><option value="">未知</option><option value="true">是</option><option value="false">否</option></select>:
      f.type==='integer'?<input type="number" placeholder="未知" min={f.minimum} max={f.maximum} {...props}/>:
        <input maxLength={8192} placeholder="未知" {...props}/>}</label>
  })}</>
}

export function RelationDetails({view,relation:r}:{view:WorldView,relation:RelationVersion}){
  const schema=viewTemplate(view).model.relationTypes?.[r.key]
  const date=(n:number)=>formatTick(view.timeline!.calendar,n)
  const history=view.relationHistory?.filter(h=>h.id===r.id)??[]
  const revision=(version:RelationVersion)=>{
    const index=view.history.findIndex(item=>item.rev===version.sourceRev)
    return index<0?'待审':'r'+index
  }
  return <section className="drawer-section relation-detail">
    <span className="text-muted-ob mono" title={r.id}>关系 ID · {r.id.length>16?r.id.slice(0,12)+'…':r.id}</span>
    {schema?.attributes.map(f=><div className="kv-row" key={f.key}>
      <span className="kv-key">{f.label}</span>
      <b className="kv-val">{displayAttribute(r.attributes[f.key])}</b>
    </div>)}
    <p>{date(r.validFrom)} 起 · {revision(r)}{r.validTo!==null?' · 截至 '+date(r.validTo)+' 前':''}</p>
    {!!history.length && <details>
      <summary>关系记录 · {history.length} 段</summary>
      <p className="text-muted-ob mono">{r.id}</p>
      {history.map(h=><p key={h.versionId} title={h.versionId}>
        {revision(h)} · {date(h.validFrom)} — {h.validTo===null?'持续':date(h.validTo)+' 前'}
        {schema?.attributes.map(f=><span key={f.key}> · {f.label} {displayAttribute(h.attributes[f.key])}</span>)}
      </p>)}
    </details>}
  </section>
}
export function displayAttribute(value:Scalar|undefined){
  return value===undefined?'未知':value===true?'是':value===false?'否':String(value)
}

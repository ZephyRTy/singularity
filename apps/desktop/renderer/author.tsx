import {RelationFields} from './relations'
import { useRef } from 'react'
import { draftEntityId, draftRelationId, type AuthorAction, type AuthorCommand, type AuthorEdit, type Edge, type WorldView } from '@singularity/contracts'
import { dateLabel, DefinitionList } from './timeline'
import { attributeLabel, extend, managed, viewTemplate } from '../../../packages/templates/src'
import type { BoundDraft, IdentityChoices } from '@singularity/contracts'
import { collisions } from '../../../packages/application/src/creation/resolve'
import './author.css'

export function newDraft():AuthorAction {
  return {kind:'author',text:'',draft:{kind:'draft',edits:[],assumptions:[]}}
}

export function withEvidence(input:AuthorAction):AuthorAction {
  return {kind:'author',text:input.text,draft:{...input.draft,edits:input.draft.edits.map(edit=>({
    ...edit,evidence:edit.evidence.map(e=>({...e,quote:e.quote || input.text}))
  }))}}
}

type Props = {view:WorldView,input:BoundDraft,change:(next:BoundDraft)=>void,choices:IdentityChoices,chooseIdentity:(next:IdentityChoices)=>void}

export function DraftEditor({view,input,change,choices,chooseIdentity}:Props) {
  const matches=input.draftId?collisions(view,input.draft):undefined
  const t = extend(viewTemplate(view),input.draft.definitions??[])
  const {edits} = input.draft
  const next = useRef(0)
  const types = Object.entries(t.model.entityTypes)
  const predicates = Object.entries(t.model.predicates).filter(([key])=>!managed(t,key))
  const pending = edits.flatMap(({command:c})=>c.op==='create' ? [{id:c.ref,type:c.type,name:c.name}] : [])
  const people = [...pending,...view.nodes]
  const options = (allowed?:string[],except?:string)=>people
    .filter(n=>n.id!==except && (!allowed || allowed.includes(n.type)))
    .map(n=><option key={n.id} value={n.id}>{n.name || '未命名'}{people.some(p=>p.name===n.name && p.id!==n.id) && ' · '+n.id.slice(0,9)}</option>)

  function update(list:AuthorEdit[]) {
    change({...input,draft:{...input.draft,edits:list,assumptions:list.length ? input.draft.assumptions : []}})
  }
  function add(command:AuthorCommand) {
    update([...edits,{command,basis:'stated',evidence:[{messageId:'source',quote:''}]}])
  }
  function addEntity() {
    let ref:string
    do { ref = '@new'+(++next.current) } while (pending.some(p=>p.id===ref))
    add({op:'create',ref,type:types[0]![0],name:''})
  }
  function assertion(key:string):AuthorCommand {
    const spec = t.model.predicates[key]!
    const subject = people.find(n=>spec.subject.includes(n.type))?.id ?? ''
    const base = {op:'assert' as const,predicate:key,subject,holder:null}
    if (spec.target) return {...base,target:people.find(n=>n.id!==subject && spec.target!.includes(n.type))?.id ?? ''}
    return {...base,value:''}
  }

  return <section className="author-editor" aria-label="批量建档">
    <label>设定原文
      <textarea required rows={3} maxLength={8192} value={input.text} readOnly={!!input.draftId && /^【(模型创作|混合来源)】/.test(input.text)} placeholder="粘贴设定，再逐条添加实体、属性或关系。"
        onChange={e=>change({...input,text:e.target.value})}/>
    </label>
    <p className="text-muted-ms">请核对条目和原文。建档不推进时间，也不触发行动事件。</p>
    <DefinitionList items={input.draft.definitions}/>
    {input.draft.assumptions.map((note,i)=><div className="source-quote" key={i}>假设 · {note}</div>)}
    {edits.map((edit,i)=>{
      const c = edit.command
      const match=c.op==='create'?matches?.get(c.ref):undefined
      const patch = (change:Partial<AuthorEdit>)=>update(edits.map((e,j)=>i===j ? {...e,...change} : e))
      const set = (command:AuthorCommand)=>patch({command})
      const spec = c.op==='assert' ? t.model.predicates[c.predicate] : undefined
      const referenced = c.op==='create' && edits.some(({command:a})=>a.op==='assert' &&
        (a.subject===c.ref || a.holder===c.ref || ('target' in a && a.target===c.ref)))
      return <div className="author-line" key={i} data-edit={i}>
        <div className="flex-between">
          <strong>{i+1} · {c.op==='create'?'新增实体':spec?.target?'建立关系':'记录属性'}</strong>
          <button type="button" className="btn-ms btn-ms-ghost" disabled={referenced}
            title={referenced?'请先移除引用该实体的条目':'移除本条'} onClick={()=>update(edits.filter((_,j)=>j!==i))}>移除</button>
        </div>
        <div className="local-fields">
          {c.op==='create' ? <>
            <label>实体类型<select value={c.type} disabled={referenced} onChange={e=>set({...c,type:e.target.value})}>
              {types.map(([key,v])=><option key={key} value={key}>{v.label}</option>)}
            </select></label>
            <label>名称<input required maxLength={48} value={c.name} onChange={e=>set({...c,name:e.target.value})}/></label>
          </> : <>
            <label>属性或关系<select value={c.predicate} onChange={e=>set(assertion(e.target.value))}>
              {predicates.map(([key,v])=><option key={key} value={key}>{v.label}</option>)}
            </select></label>
            <label>主体<select required value={c.subject} onChange={e=>set('target' in c
              ? {...c,subject:e.target.value,target:''} : {...c,subject:e.target.value})}>
              <option value="">选择主体</option>{options(spec?.subject)}
            </select></label>
            {'target' in c ? <><label>关系目标<select required value={c.target} onChange={e=>set({...c,target:e.target.value})}>
              <option value="">选择目标</option>{options(spec?.target,c.subject)}
            </select></label>
              {t.model.relationTypes?.[c.predicate] && <RelationFields schema={t.model.relationTypes[c.predicate]!}
                values={c.attributes} change={attributes=>set({...c,attributes})}/>}
            </> : <>
              <label>认知归属<select value={c.holder ?? ''} onChange={e=>set({...c,holder:e.target.value || null})}>
                <option value="">客观事实</option>{options()}
              </select></label>
              <label>取值 {spec?.value?.unit}{spec?.value?.type==='boolean'
                ? <select required value={String(c.value)} onChange={e=>set({...c,value:e.target.value===''?'':e.target.value==='true'})}>
                  <option value="">请选择</option><option value="true">是</option><option value="false">否</option>
                </select>
                : spec?.value?.type==='string'?<input required maxLength={8192} value={String(c.value)} onChange={e=>set({...c,value:e.target.value})}/>:
                  <input type="number" min={spec?.value?.minimum} required value={String(c.value)}
                  onChange={e=>set({...c,value:e.target.value===''?'':e.target.valueAsNumber})}/>}</label>
            </>}
          </>}
          <label>依据<select value={edit.basis} onChange={e=>patch({basis:e.target.value==='stated'?'stated':'inferred'})}>
            <option value="stated">明示</option><option value="inferred">推断</option>
          </select></label>
          {edit.evidence.map((item,index)=><label key={index} className="author-quote">原文摘录<input value={item.quote} maxLength={8192} placeholder="留空引用整段原文"
            onChange={e=>patch({evidence:edit.evidence.map((ref,j)=>j===index?{...ref,quote:e.target.value}:ref)})}/></label>)}
        </div>
        {match && c.op==='create' && <div className="local-fields">
          <label>核对「{c.name}」身份<select required value={choices[match.key]??''}
            onChange={e=>chooseIdentity({...choices,[match.key]:e.target.value})}>
            <option value="">请选择同名对象</option>
            {match.options.map(n=><option key={n.id} value={n.id}>复用 {n.name} · {n.id}</option>)}
            <option value="new">同名另建</option>
          </select></label>
          {match.options.map(n=>{
            const adjacent=view.links.filter(l=>l.from===n.id||l.to===n.id)
              .map(l=>view.nodes.find(other=>other.id===(l.from===n.id?l.to:l.from))?.name)
            return <span key={n.id} className="model-note">{n.id} · {n.id.startsWith('@')?'本批新建':
              adjacent.length?'关联 '+adjacent.slice(0,4).join('、'):'无可见关系'}</span>
          })}
          <span className="author-note">复用时将一并改写所有引用，预览后再确认。</span>
        </div>}
        {!matches && c.op==='create' && people.some(n=>n.id!==c.ref && c.name.trim() && n.name.trim()===c.name.trim()) &&
          <p className="author-note">已有同名实体，将独立建档。请按编号核对引用。</p>}
      </div>
    })}
    <div className="flex-row">
      <button type="button" className="btn-ms btn-ms-ghost" disabled={edits.length>=64} onClick={addEntity}>+ 实体</button>
      <button type="button" className="btn-ms btn-ms-ghost" disabled={edits.length>=64 || !people.length}
        onClick={()=>add(assertion(predicates[0]![0]))}>+ 属性或关系</button>
    </div>
  </section>
}

export function DraftReview({view,input,confirmed,inferred,pendingOnly,onConfirm}:{
  view:WorldView
  input:AuthorAction,confirmed:number[],inferred:number[],pendingOnly:boolean,onConfirm:(list:number[])=>void
}) {
  const t = extend(viewTemplate(view),input.draft.definitions??[])
  const names = new Map(view.nodes.map(n=>[n.id,n.name]))
  for (const {command:c} of input.draft.edits) if (c.op==='create') names.set(c.ref,c.name)
  function label(id:string) {
    const name = names.get(id)
    return [...names.values()].filter(n=>n===name).length>1 ? name+' · '+id.slice(0,9) : name
  }
  function describe(c:AuthorCommand) {
    if (c.op==='create') return '新增'+t.model.entityTypes[c.type]!.label+' · '+label(c.ref)
    const spec = t.model.predicates[c.predicate]!
    const value = 'target' in c ? label(c.target)+attributeLabel(t.model,c.predicate,c.attributes) : typeof c.value==='boolean' ? (c.value?'是':'否') :
      String(c.value)+(spec.value?.unit ?? '')
    return (c.holder ? label(c.holder)+'认为 ' : '')+label(c.subject)+' · '+spec.label+' → '+value
  }
  const {edits,definitions,assumptions}=input.draft
  const stated=edits.flatMap((edit,i)=>edit.basis==='stated'?[i]:[])
  function row(i:number){
    const {command,basis,evidence}=edits[i]!
    const needsReview=basis==='inferred'
    const checked=confirmed.includes(i)
    return <label className={'proposal-row'+(needsReview?' inference-row':'')} key={i}>
      {needsReview ? <input type="checkbox" data-inference={i} aria-label={'确认推断 '+(i+1)} checked={checked}
        onChange={e=>onConfirm(e.target.checked?[...confirmed,i]:confirmed.filter(n=>n!==i))}/> :
        <span className="stated-mark" aria-label={'原文明示 '+(i+1)}>✓</span>}
      <span className="proposal-row-main">
        <span className="proposal-row-label">
          <span>{i+1} · {describe(command)}</span>
          {needsReview && <span className={'badge '+(checked?'badge-ms-canon':'badge-ms-trial')}>{checked?'已确认':'待确认'}</span>}
        </span>
        {evidence.map((e,j)=>e.quote!==input.text && <span key={j} className="proposal-row-evidence">{e.quote}</span>)}
      </span>
    </label>
  }
  return <div className="proposal-rows">
    <details className="evidence-fold"><summary>查看原文依据 <span>设定原文 ▾</span></summary>
      <p className="evidence-fold-body author-source">{input.text}</p>
    </details>
    {inferred.length>0 && <>
      <h3 className="review-section">{pendingOnly?'待确认推断':'推断'} · {inferred.length} 项<span>请逐项核对</span></h3>
      {inferred.map(row)}
    </>}
    {!pendingOnly && <>
      {assumptions.map((note,i)=><div className="source-quote" key={i}>假设 · {note}</div>)}
      {!!definitions?.length && <details className="evidence-fold review-definitions" open>
        <summary>新增定义 · {definitions.length} 项 <span aria-hidden="true">▾</span></summary>
        <DefinitionList items={definitions}/>
      </details>}
      {stated.length>0 && <>
        <h3 className="review-section">原文明示 · {stated.length} 项<span>无需勾选</span></h3>
        {stated.map(row)}
      </>}
    </>}
  </div>
}

// Walk the selected cursor, never including a future edit or a sibling branch.
export function Evidence({view,entity,edge,relationId}:{view:WorldView,entity:string,edge?:Edge,relationId?:string}) {
  const history = new Map(view.history.map((r,i)=>[r.rev,{...r,index:i}]))
  const entries = []
  // Use the cut and retimed program, including inherited evidence at a fork root.
  for(const e of (view.timeline?.entries??[]).slice().reverse()) {
    if(e.tick===null || e.tick>view.tick || !e.subjects.includes(entity))continue
    const r=history.get(e.id)
    if(!r)continue
    const {rev,index}=r
    const action=r.action.kind==='date'?r.action.edit:r.action
    if(action.kind==='relationEdit' && (!edge || relationId===action.id)){
      entries.push(<div className="drawer-section" key={rev}>
        <strong>{action.attributes?'修改关系属性':'结束关系'} · r{index} · {dateLabel(view,e.tick)}</strong>
        <p>{viewTemplate(view).model.predicates[action.edge.key]?.label}
          {attributeLabel(viewTemplate(view).model,action.edge.key,action.attributes??undefined)}</p>
      </div>)
    }
    if(action.kind==='relation' || action.kind==='link'){
      const matches=(l:Edge|null)=>!!l && l.from===edge?.from && l.to===edge.to && l.key===edge.key
      if(edge && (action.kind==='relation' ? !matches(action.edge) && !matches(action.replacement):
        !matches({...action,key:viewTemplate(view).authoring!.edge})))continue
      const edgeLabel=(l:Edge)=>{
        const name=(id:string)=>view.nodes.find(n=>n.id===id)?.name??id
        return name(l.from)+' → '+viewTemplate(view).model.predicates[l.key]?.label+' → '+name(l.to)
      }
      entries.push(<div className="drawer-section" key={rev}>
        <strong>关系变更 · r{index} · {dateLabel(view,e.tick)}</strong>
        {action.kind==='relation'?<>
          <p>撤销 · {edgeLabel(action.edge)}</p>
          {action.replacement && <p>建立 · {edgeLabel(action.replacement)}</p>}
        </>:<p>建立 · {edgeLabel({...action,key:viewTemplate(view).authoring!.edge})}</p>}
      </div>)
    }
    if (action.kind==='author') {
      const refs = new Map(action.draft.edits.flatMap(({command:c},i)=>c.op==='create' ? [[c.ref,draftEntityId(rev,i)] as const] : []))
      const edits = action.draft.edits.filter(({command:c},i)=>{
        if(edge && relationId)return relationId===draftRelationId(rev,i)
        if(edge)return c.op==='assert' && 'target' in c && c.predicate===edge.key &&
          (refs.get(c.subject)??c.subject)===edge.from && (refs.get(c.target)??c.target)===edge.to
        const ids = c.op==='create' ? [c.ref] : [c.subject,c.holder,'target' in c ? c.target : null]
        return ids.some(id=>id && (refs.get(id) ?? id)===entity)
      })
      if (edits.length) entries.push(<div className="drawer-section" key={rev}>
        <strong>建档依据 · r{index}</strong>
        {edits.map(({command:c,basis,evidence},i)=><div key={i}>
          <div className={basis==='inferred'?'local-delta':'text-muted-ob'}>
            {basis==='inferred'?'已确认推断':'明示'} · {c.op==='create'?'新增'+c.name:viewTemplate(view).model.predicates[c.predicate]!.label}
            {c.op==='assert' && c.holder && ' · 角色信念'}
          </div>
          {evidence.map((e,j)=><div key={j} className="author-source">{e.quote}</div>)}
        </div>)}
      </div>)
    }
  }
  return <>{entries}</>
}

import { useEffect, useRef, useState } from 'react'
import { draftEntityId } from '@singularity/contracts'
import {RelationDetails,displayAttribute} from './relations'
import {StepDetails} from './simulation'
import { Evidence } from './author'
import type { Projection, Proposal, Revision, Scalar, WorldView } from '@singularity/contracts'
import { formatTick, viewTemplate, type Template } from '../../../packages/templates/src'

type Panel = { view:WorldView, preview?:Proposal, selected?:string }
const nodeName = (p:Projection,id:string) => p.nodes.find(n=>n.id===id)?.name ?? id
export function displayValue(t:Template,key:string,value:Scalar|null) {
  if (value === null) return '未知'
  if (typeof value === 'boolean') return value ? '是' : '否'
  return [value,t.model.predicates[key]?.value?.unit].filter(v=>v!==undefined).join(' ')
}

export function describe(t:Template,a:Revision['action']):string {
  if(a.kind==='date')return '补史 · '+describe(t,a.edit)
  if(a.kind==='fork')return '分叉 · '+a.name
  if(a.kind==='calendar')return '纪年 · '+a.calendar.name
  if(a.kind==='note')return '纪事 · '+a.title
  if(a.kind==='advance')return '推进时间'
  if(a.kind==='move')return '调整时间'
  if(a.kind==='define')return '扩展世界模型'
  if (a.kind==='manuscript') return '文字手稿'
  if (a.kind==='relationEdit') return a.attributes?'修改关系属性':'结束关系'
  if (a.kind==='relation') return a.replacement ? '修改关系' : '撤销关系'
  if (a.kind==='remove') return '删除实体'
  if (a.kind==='repair') return '修复重复实体'
  if (a.kind !== 'act') return {step:'整步推演',reweight:'调整票权',author:'批量建档',create:'建档',revise:'修订',add:'新增实体',link:'建立关联'}[a.kind]
  const action = t.model.actions[a.action]!
  const unit = t.model.eventTypes[action.emit]!.fields.amount?.unit
  const option = a.option === undefined ? '' : t.choices?.[a.action]?.options[a.option]?.label
  return [action.label, a.args.amount, unit, option].filter(Boolean).join(' ')
}

export function Changes({view,review}:{view:WorldView,review:Proposal}) {
  const t = viewTemplate(view)
  const diff:string[] = []
  for (const n of view.nodes) if (!review.next.nodes.some(next=>next.id===n.id)) {
    diff.push('删除实体 · '+n.name+(view.nodes.some(o=>o.id!==n.id && o.name===n.name)?' · '+n.id.slice(0,9):'')+'（含当前属性）')
  }
  for (const l of view.links) if (!t.model.relationTypes?.[l.key] && !review.next.links.some(o=>o.from===l.from && o.to===l.to && l.key===o.key)) {
    diff.push('撤销关系 · '+nodeName(view,l.from)+' → '+t.model.predicates[l.key]!.label+' → '+nodeName(view,l.to))
  }
  for (const b of view.beliefs) if (!review.next.beliefs.some(o=>o.id===b.id) &&
    !review.next.beliefs.some(o=>o.subject===b.subject && o.holder===b.holder && o.key===b.key)) {
    diff.push('移除信念 · '+nodeName(view,b.holder)+' 对 '+nodeName(view,b.subject)+' 的'+t.model.predicates[b.key]!.label)
  }
  for (const n of review.next.nodes) {
    const old = view.nodes.find(item=>item.id===n.id)
    if (!old) diff.push('新增实体 · '+n.name+' · '+t.model.entityTypes[n.type]!.label)
    if (old && old.name !== n.name) diff.push('名称 · '+old.name+' → '+n.name)
    for (const [k,v] of Object.entries(n.values)) {
      const prev = old?.values[k]
      if (v===prev || (!old && v===null)) continue
      const spec = t.model.predicates[k]!
      diff.push(n.name+' · '+spec.label+(spec.derive||t.model.calculus?.derived[k]!==undefined?'（派生）':'')+'　'+displayValue(t,k,prev??null)+' → '+displayValue(t,k,v))
      const explanation=review.next.explanations?.[n.id]?.[k]
      const previous=view.explanations?.[n.id]?.[k]
      if(previous?.lines.length)diff.push('原修正与依据 · '+previous.lines.join('，'))
      if(explanation && (previous?.lines.length||explanation.lines.length))
        diff.push('原始值 '+displayValue(t,k,explanation.raw)+(explanation.lines.length?' · '+explanation.lines.join('，'):' · 无修正'))
    }
  }
  for (const b of review.next.beliefs) {
    const prev = view.beliefs.find(item=>item.subject===b.subject && item.key===b.key && item.holder===b.holder)
    if (prev?.value!==b.value) diff.push(nodeName(review.next,b.holder)+' 对 '+nodeName(review.next,b.subject)+' 的信念 · '+
      t.model.predicates[b.key]!.label+'　'+displayValue(t,b.key,prev?.value??null)+' → '+displayValue(t,b.key,b.value))
  }
  for (const l of review.next.links) {
    if (!t.model.relationTypes?.[l.key] && !view.links.some(o=>l.from===o.from && l.to===o.to && l.key===o.key)) {
      diff.push(nodeName(review.next,l.from)+' → '+t.model.predicates[l.key]!.label+' → '+nodeName(review.next,l.to))
    }
  }
  const before=new Map(view.relations?.map(r=>[r.id,r]))
  const after=new Map(review.next.relations?.map(r=>[r.id,r]))
  for(const id of new Set([...before.keys(),...after.keys()])){
    const old=before.get(id),next=after.get(id),r=(next??old)!
    const schema=t.model.relationTypes?.[r.key]
    if(!schema || old?.versionId===next?.versionId)continue
    const label=(p:Projection,edge:typeof r)=>nodeName(p,edge.from)+' → '+t.model.predicates[edge.key]!.label+' → '+nodeName(p,edge.to)
    const lines=schema.attributes.filter(f=>old?.attributes[f.key]!==next?.attributes[f.key])
      .map(f=>f.label+' '+displayAttribute(old?.attributes[f.key])+' → '+displayAttribute(next?.attributes[f.key]))
    const prior=old?label(view,old):''
    const current=next?label(review.next,next):''
    const title=!old?'建立关系 · '+current:!next?'结束关系 · '+prior:
      prior===current?current:prior+' 改为 '+current
    diff.push([title,id.slice(0,10),...lines].join(' · '))
  }
  return <div className="local-diff">
    {diff.map((line,i)=><span key={i}>{line}</span>)}
    {review.events.map(e=>e.step && <StepDetails key={e.id} log={e.step} p={review.next}/>)}
    {review.events.length>0 && <strong>事件　{review.events.map(e=>t.model.eventTypes[e.type]!.label).join(' → ')}</strong>}
  </div>
}

const edgeKey=(from:string,k:string,to:string)=>JSON.stringify([from,k,to])

export function EventLog({view,preview,selected,close}:Panel & {close:()=>void}) {
  const p = preview?.next ?? view
  const relation=p.relations?.find(r=>r.id===selected)
  const edge=relation??p.links.find(l=>edgeKey(l.from,l.key,l.to)===selected)
  const node = p.nodes.find(n => n.id === selected)
  const t = viewTemplate(view)
  const events = [...(preview?.events ?? []),...view.events.slice().sort((a,b)=>b.tick-a.tick)]
  const focusedEvent = events.find(e=>e.id===selected)
  return <aside className="provenance-drawer" id="provenance-drawer" aria-label="事实溯源与属性检查">
    <div className="drawer-header">
      <strong className="drawer-title">{edge?t.model.predicates[edge.key]!.label+' · 关系溯源':node?.name ?? (focusedEvent ? t.model.eventTypes[focusedEvent.type]!.label : '事件与因果 · '+events.length)}</strong>
      <button className="icon-btn-dark" onClick={close} aria-label="收起抽屉">✕</button>
    </div>
    <div className="drawer-body" key={node?.id}>
      {edge && <>
        <section className="drawer-section">
          <strong>{nodeName(p,edge.from)} → {t.model.predicates[edge.key]!.label} → {nodeName(p,edge.to)}</strong>
          {preview && <p>正在预览。下方仅列出已提交的依据。</p>}
          {t.links.some(([from,key,to])=>edge.from===from && key===edge.key && to===edge.to) && view.tick>=0 &&
            <p>起点档案 · {t.name}</p>}
        </section>
        {relation && <RelationDetails view={view} relation={relation}/>}
        <Evidence view={view} entity={edge.from} edge={edge} relationId={t.model.relationTypes?.[edge.key]?relation?.id:undefined}/>
      </>}
      {node && <>
        <section className="drawer-section">
          <span className="text-muted-ob mono" title={node.id}>
            {t.model.entityTypes[node.type]!.label} · {node.id.length > 14 ? node.id.slice(0, 10) + '…' : node.id}
          </span>
          <strong>{preview ? '待审预览' : '客观事实'}</strong>
          {Object.entries(node.values).map(([key,value]) => <div className="kv-row" key={key}>
            <span className="kv-key">{t.model.predicates[key]!.label}{t.model.predicates[key]!.derive||t.model.calculus?.derived[key]!==undefined ? '（派生）' : ''}</span>
            <span className="kv-val">{displayValue(t,key,value)}</span>
          </div>)}
          {Object.entries(p.explanations?.[node.id]??{}).map(([key,e])=>e.lines.length>0 &&
            <details key={key}><summary>{t.model.predicates[key]?.label} · 原始值 {displayValue(t,key,e.raw)} · 生效值 {displayValue(t,key,e.effective)}</summary>
              {e.lines.map((line,i)=><div key={i}>{line}</div>)}</details>)}
          {p.links.filter(l=>l.from===node.id || l.to===node.id).map((l,i)=>
            <div key={i}>{nodeName(p,l.from)} → {t.model.predicates[l.key]!.label} → {nodeName(p,l.to)}</div>)}
          {p.beliefs.filter(b=>b.subject===node.id).map(b=>
            <div key={b.id} className="local-belief">{nodeName(p,b.holder)}认为其{t.model.predicates[b.key]!.label}为 {displayValue(t,b.key,b.value)}</div>)}
        </section>
        {view.relationHistory?.some(r=>(r.from===node.id||r.to===node.id) && r.validTo!==null) &&
          <details className="drawer-section"><summary>过往关系</summary>
            {view.relationHistory.filter(r=>(r.from===node.id||r.to===node.id) && r.validTo!==null)
              .map(r=><div key={r.versionId}><strong>{nodeName(view,r.from)} → {t.model.predicates[r.key]?.label} → {nodeName(view,r.to)}</strong>
                <RelationDetails view={view} relation={r}/></div>)}
          </details>}
        <Evidence view={view} entity={node.id}/>
        <strong>事件与因果 · {events.length}</strong>
      </>}
      {!edge && !events.length && <p className="text-muted-ob">当前版本尚无行动事件。</p>}
      {!edge && (focusedEvent?[focusedEvent]:events).map(e=>{
        const spec=t.model.eventTypes[e.type]!
        const pending = preview?.events.includes(e)
        const cause = events.find(parent=>parent.id===e.cause)
        const participants = Object.keys(spec.roles).map(k=>nodeName(view,String(e.args[k])))
        return <div className="local-log" key={e.id} data-event={e.type}>
          <strong>{pending && <span className="local-delta">待审 · </span>}{formatTick(view.timeline!.calendar,e.tick)} · {spec.label}</strong>
          <span>{participants.join(' → ')}　{e.args.amount} {spec.fields.amount?.unit}</span>
          {e.writes?.map((w,i)=><span key={i}>{nodeName(p,w.subject)} · {t.model.predicates[w.predicate]?.label}{' '}
            <span className="mono">{w.before===undefined?'':displayValue(t,w.predicate,w.before)+' → '}{displayValue(t,w.predicate,w.value)}</span></span>)}
          {e.step && <StepDetails log={e.step} p={p}/>}
          {cause && <span className="local-delta">↳ {t.model.eventTypes[cause.type]!.label} · {cause.id.slice(0,10)}</span>}
          {e.rule && <span>{t.model.rules?.[e.rule]?.label}</span>}
          <span className="mono text-muted-ob" title={e.id}>{e.type} · {e.id.slice(0,10)}{e.id.includes(':') ? e.id.slice(e.id.indexOf(':')) : ''}</span>
        </div>
      })}
      {t.model.rules && <section className="local-rules">
        <strong>模板规则</strong>
        {Object.entries(t.model.rules).map(([k,r])=><div key={k}>{r.label}
          <div className="mono text-muted-ob">{k}{r.condition==='forever' && ' · forever'}</div>
        </div>)}
      </section>}
    </div>
  </aside>
}

// Fixed two-column layout for the small M1 graphs. Keep sources on the left
// and targets on the right, including unreferenced entities of the same type.
export function orderedNodes(view:WorldView, p:Projection = view) {
  const t = viewTemplate(view)
  const ids = t.actors.map(a=>a.id)
  for (const r of view.history) {
    const action=r.action.kind==='date'?r.action.edit:r.action
    if (action.kind==='add') ids.push('n-'+r.rev)
    if (action.kind==='author') action.draft.edits.forEach(({command},i)=>{
      if (command.op==='create') ids.push(draftEntityId(r.rev,i))
    })
  }
  const rank = new Map(ids.map((id,i)=>[id,i]))
  return [...p.nodes].sort((a,b)=>(rank.get(a.id) ?? ids.length)-(rank.get(b.id) ?? ids.length))
}

function positions(p:Projection,view:WorldView) {
  const nodes = orderedNodes(view,p)
  const byType = new Set(nodes.filter(n=>p.links.some(l=>l.from===n.id)).map(n=>n.type))
  const split = byType.size>0 && nodes.some(n=>!byType.has(n.type))
  const columns = [0,1].map(side=>nodes.filter((n,i)=> (split ? Number(!byType.has(n.type)) : i%2) === side))
  const height = Math.max(338,...columns.map(col=>col.length * 188))
  const placed = columns.flatMap((col,side)=>col.map((node,i)=>({
    node, side, y: height*(i+0.5)/col.length
  })))
  return {height,placed}
}

type GraphProps=Panel & {
  drawer:boolean
  inspect:(id:string)=>void
  edit?:(from?:string,to?:string,key?:string)=>void
}
type Point={x:number,y:number}

export function Graph({view,preview,selected,drawer,inspect,edit}:GraphProps) {
  const t=viewTemplate(view)
  const p=preview?.next ?? view
  const [zoom,setZoom]=useState(100)
  const [source,setSource]=useState<string>()
  const [hint,setHint]=useState('')
  const scroll=useRef<HTMLDivElement>(null)
  const canvas=useRef<HTMLDivElement>(null)
  const [offsets,place]=useState<Record<string,Point>>({})
  const drag=useRef<{start:Point,origin:Point,moved:boolean}|null>(null)
  const layout=positions(p,view)
  // A transfer is a separate event, never a persistent relationship.
  const transfer=(preview?.events ?? view.events).find(e=>e.tick===(preview?.tick ?? view.tick) &&
    typeof e.args.amount==='number' && typeof e.args.from==='string' && typeof e.args.to==='string' &&
    p.nodes.some(n=>n.id===e.args.from) && p.nodes.some(n=>n.id===e.args.to))
  const height=layout.height+(transfer?80:0)
  const placed=layout.placed.map(n=>({...n,...(offsets[n.node.id] ?? {x:layout.placed.length===1?192:n.side?384:0,y:n.y})}))
  const relations=Object.entries(t.model.predicates).filter(([,v])=>v.target)
  useEffect(()=>{if(!edit) {setSource(undefined);setHint('')}},[edit===undefined])
  function pick(id:string) {
    if (source===undefined || !edit) return inspect(id)
    const type=placed.find(n=>n.node.id===id)!.node.type
    if (!source) {
      if (!relations.some(([,r])=>r.subject.includes(type))) return setHint('该类型不能作为关系起点，请重新选择。')
      setSource(id)
      setHint('')
      return
    }
    const from=placed.find(n=>n.node.id===source)!.node.type
    const match=relations.find(([k,r])=>r.subject.includes(from) && r.target!.includes(type) &&
      (t.model.relationTypes?.[k]?.parallel || !p.links.some(l=>l.from===source && l.key===k && (l.to===id || r.cardinality==='one'))))
    if (!match || source===id) return setHint('关系已存在或两端类型不匹配，请更换终点。')
    edit(source,id,match[0])
    setSource(undefined)
    setHint('')
  }
  function center() {
    place({})
    setZoom(100)
    requestAnimationFrame(()=>{
      const el=scroll.current
      if(el) el.scrollTo((el.scrollWidth-el.clientWidth)/2,(el.scrollHeight-el.clientHeight)/2)
    })
  }
  const byId = new Map(placed.map(n=>[n.node.id,n]))
  const transferFrom=transfer && byId.get(String(transfer.args.from))
  const transferTo=transfer && byId.get(String(transfer.args.to))
  const pencil=!!preview || view.branch!=='canon'
  const slots=new Map<string,number>()
  const existing = new Set(view.links.map(l=>edgeKey(l.from,l.key,l.to)))
  const links = new Set(p.links.map(l=>edgeKey(l.from,l.key,l.to)))
  return <div className="graph-viewport local-graph" onKeyDown={e=>{
    if(e.key==='Escape'){setSource(undefined);setHint('')}
  }}>
    <div className="graph-toolbar" role="group" aria-label="画布工具">
      <button className="btn-ob btn-ob-ghost" disabled={zoom<=60} aria-label="缩小图谱" onClick={()=>setZoom(zoom-10)}>−</button>
      <span className="mono">{zoom}%</span>
      <button className="btn-ob btn-ob-ghost" disabled={zoom>=160} aria-label="放大图谱" onClick={()=>setZoom(zoom+10)}>+</button>
      <button className="btn-ob btn-ob-ghost" onClick={center}>居中</button>
      {edit && <>
        <span className="toolbar-sep"/>
        <button className="btn-ob btn-ob-ghost" aria-label="从图谱新增实体" onClick={()=>{setSource(undefined);setHint('');edit()}}>+ 实体</button>
        {relations.length>0 && <button className={'btn-ob '+(source===undefined?'btn-ob-ghost':'btn-ob-amber')}
          aria-label="图谱连线" aria-pressed={source!==undefined} disabled={placed.length<2}
          onClick={()=>{setSource(source===undefined?'':undefined);setHint('')}}>
          {source===undefined?'+ 连线':source?'点选终点…':'点选起点…'}</button>}
      </>}
      <span className="toolbar-sep"/>
      <div className="legend-wrap">
        <button className="btn-ob btn-ob-ghost" aria-label="查看图谱图例" aria-describedby="graph-key">?</button>
        <div role="tooltip" id="graph-key" className="legend-popover">
          <span className="legend-item"><span className="status-dot muted"/>实线 · 已确认</span>
          <span className="legend-item"><span className="status-dot trial"/>虚线 · 待定稿</span>
          <span className="legend-item"><span className="status-dot belief"/>便签 · 角色信念</span>
        </div>
      </div>
    </div>
    {hint ? <div role="status" className="canvas-warning">{hint}</div> :
      !drawer && placed.length>0 && <div className="canvas-hint">{source===undefined?'点击节点或关系查看依据':'再次点击连线可取消'}</div>}
    <svg className="astrolabe-bg" viewBox="0 0 600 600" aria-hidden="true">
      <g fill="none" stroke="var(--ob-astrolabe-stroke)" strokeWidth=".9">
        <circle cx="300" cy="300" r="125"/><circle cx="300" cy="300" r="210" strokeDasharray="4 6"/>
        <circle cx="300" cy="300" r="290"/><path d="M10 300H590 M300 10V590"/>
      </g>
    </svg>
    <div className="local-scroll" ref={scroll}>
      {!placed.length ? <div className="empty-observatory">{preview?'确认后此修订将没有实体。':edit?'在左侧输入名称，创建世界的第一个实体。':'当前修订没有实体。'}</div> :
      <div className="local-network" ref={canvas} style={{height,zoom:zoom/100}}>
        <svg viewBox={'0 0 600 '+height} width="100%" height={height} preserveAspectRatio="none">
          <defs><marker id="arrow" viewBox="0 0 10 10" markerWidth="7" markerHeight="7" refX="9" refY="5" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10Z" fill="var(--ob-text-secondary)"/>
          </marker>
          <marker id="pencil" viewBox="0 0 10 10" markerWidth="7" markerHeight="7" refX="9" refY="5" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10Z" fill="var(--trial-dark)"/>
          </marker></defs>
          {transferFrom && transferTo && [transferFrom,transferTo].map(({node,x,y},index)=>{
            const end=height-80
            const color=pencil?'var(--trial-dark)':'var(--ob-edge-canon)'
            const label=t.model.eventTypes[transfer!.type]!.fields.amount?.unit ?? ''
            return <g key={node.id}>
              <path d={`M${x+108},${y+(index?44:0)} L300,${end-(index?0:43)}`} stroke={color}
                strokeWidth="1.4" strokeDasharray={pencil?'4 4':undefined}
                markerStart={index?pencil?'url(#pencil)':'url(#arrow)':undefined} markerEnd={!index?pencil?'url(#pencil)':'url(#arrow)':undefined}/>
              <text x={(x+408)/2} y={(y+end)/2} textAnchor="middle" fontSize="13" fill={color}
                stroke="var(--ob-bg)" strokeWidth="6" paintOrder="stroke">{index?'+':'−'}{transfer!.args.amount} {label}</text>
            </g>
          })}

          {p.links.map((l,i)=>{
            const a=byId.get(l.from)!
            const b=byId.get(l.to)!
            const relation=p.relations?.[i]
            const reverse=!t.model.relationTypes?.[l.key] && links.has(edgeKey(l.to,l.key,l.from))
            if (reverse && l.from>l.to) return null
            const stacked=Math.abs(a.x-b.x)<216
            const left=stacked ? (a.x+b.x)/2<192 : a.x<b.x
            const x1=a.x+(left?216:0), x2=b.x+((stacked?left:!left)?216:0)
            const control=stacked ? left?Math.max(x1,x2)+64:Math.min(x1,x2)-64 : (x1+x2)/2
            const pair=JSON.stringify([l.from,l.to].sort())
            const slot=slots.get(pair)??0
            slots.set(pair,slot+1)
            const offset=slot%2===1?-32*Math.ceil(slot/2):32*Math.ceil(slot/2)
            const y=(a.y+b.y)/2 + offset*0.75
            const pending = (relation && !view.relations?.some(r=>r.versionId===relation.versionId)) || !existing.has(edgeKey(l.from,l.key,l.to)) || (reverse && !existing.has(edgeKey(l.to,l.key,l.from)))
            const open=()=>inspect(relation?.id??edgeKey(l.from,l.key,l.to))
            return <g key={i} role="button" tabIndex={0} style={{pointerEvents:'visiblePainted',cursor:'pointer'}} onClick={open}
              onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();open()}}}
              aria-label={a.node.name+(reverse?' ↔ ':' → ')+b.node.name}>
              <path d={`M${x1},${a.y} C${control},${a.y+offset} ${control},${b.y+offset} ${x2},${b.y}`} fill="none"
                stroke={pending?'var(--trial-dark)':'var(--ob-edge-canon)'} strokeDasharray={pending?'5 4':undefined}
                strokeWidth="1.4" markerStart={reverse?"url(#arrow)":undefined} markerEnd={pending?'url(#pencil)':'url(#arrow)'}/>
              <text x={(x1+x2+6*control)/8} y={y-6} textAnchor="middle" fontSize="13"
                fill="var(--ob-text-secondary)" stroke="var(--ob-bg)" strokeWidth="5" paintOrder="stroke">
                {t.model.predicates[l.key]!.label}
              </text>
            </g>
          })}
        </svg>
        {transfer && <button type="button" className={'graph-node transfer-node'+(pencil?' is-event':'')}
          style={{top:height-80,left:'32%'}} onClick={()=>inspect(transfer.id)}>
          <span className="node-top"><strong className="node-name">{t.model.eventTypes[transfer.type]!.label}</strong>
            <span className="node-type">{preview?'待定稿':view.branch!=='canon'?'试演事件':'事件'}</span></span>
          <span className="node-metrics"><span className="node-metric-row"><span className="node-metric-key">转移数额</span>
            <b className="node-metric-val">{transfer.args.amount} {t.model.eventTypes[transfer.type]!.fields.amount?.unit}</b>
          </span></span>
        </button>}
        {placed.map(({node:n,x,y})=>{
          const old=view.nodes.find(item=>item.id===n.id)
          const beliefs=p.beliefs.filter(b=>b.subject===n.id)
          const belief=beliefs[0]
          const changed=!old || old.name!==n.name || Object.keys(n.values).some(k=>old.values[k]!==n.values[k]) ||
            beliefs.some(b=>!view.beliefs.some(prev=>prev.id===b.id && prev.value===b.value))
          return <div key={n.id} data-entity={n.id} role="button" tabIndex={0}
            aria-pressed={selected===n.id || source===n.id}
            onPointerDown={e=>{
              if (e.button!==0 || source!==undefined) return
              drag.current={start:{x:e.clientX,y:e.clientY},origin:{x,y},moved:false}
              e.currentTarget.setPointerCapture(e.pointerId)
            }}
            onPointerMove={e=>{
              const d=drag.current
              if (!d || !canvas.current || !e.currentTarget.hasPointerCapture(e.pointerId)) return
              const dx=e.clientX-d.start.x,dy=e.clientY-d.start.y
              if (!d.moved && Math.hypot(dx,dy)<4) return
              d.moved=true
              const box=canvas.current.getBoundingClientRect()
              const margin=(e.currentTarget.offsetHeight/2)+32
              place({...offsets,[n.id]:{x:Math.max(0,Math.min(384,d.origin.x+dx*600/box.width)),
                y:Math.max(margin,Math.min(layout.height-margin,d.origin.y+dy*height/box.height))}})
            }}
            onPointerCancel={()=>{drag.current=null}}
            onClick={()=>{const moved=drag.current?.moved;drag.current=null;if(!moved) pick(n.id)}}
            onKeyDown={event=>{
              if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); pick(n.id) }
            }}
            className={'graph-node'+(changed?' is-draft':'')+(selected===n.id || source===n.id?' selected':'')}
            style={{top:y, left:(x/6)+'%'}}>
            {belief && <span className="node-belief-chip"><span className="status-dot belief"/>
              {beliefs.length>1 ? <span>{beliefs.length} 条角色信念</span> : <>
                <span>{nodeName(p,belief.holder)}以为{Object.keys(n.values).length>1 && t.model.predicates[belief.key]!.label}</span>
                <b>{displayValue(t,belief.key,belief.value)}</b>
              </>}
            </span>}
            <div className="node-top"><strong title={n.name} className="node-name">{n.name}</strong>
              <span className="node-type">{changed?'待定稿':t.model.entityTypes[n.type]!.label}
                {p.nodes.some(other=>other.name===n.name && other.id!==n.id) && ' · '+n.id.slice(0,9)}</span>
            </div>
            {Object.keys(n.values).length>0 && <div className="node-metrics">
              {Object.entries(n.values).map(([key,value])=><div className="node-metric-row" key={key}>
                <span className="node-metric-key">{t.model.predicates[key]!.label}</span>
                <b className={'node-metric-val '+(old?.values[key]!==value?'changed':'')}>
                  {old && old.values[key]!==value && <>{displayValue(t,key,old.values[key]??null)} → </>}
                  {displayValue(t,key,value)}
                </b>
              </div>)}
            </div>}
          </div>
        })}
      </div>}
    </div>
  </div>
}

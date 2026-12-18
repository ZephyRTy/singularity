import type { Projection, Proposal, Revision, Scalar, WorldView } from '@singularity/contracts'
import { templateFor, type Template } from '../../../packages/templates/src'

type Panel = { view:WorldView, preview?:Proposal, selected?:string }
const nodeName = (p:Projection,id:string) => p.nodes.find(n=>n.id===id)?.name ?? id
export function displayValue(t:Template,key:string,value:Scalar|null) {
  if (value === null) return '未知'
  if (typeof value === 'boolean') return value ? '是' : '否'
  return [value,t.model.predicates[key]?.value?.unit].filter(v=>v!==undefined).join(' ')
}

export function describe(t:Template,a:Revision['action']) {
  if (a.kind !== 'act') return {create:'建档',revise:'修订',add:'新增实体',link:'建立关联'}[a.kind]
  const action = t.model.actions[a.action]!
  const unit = t.model.eventTypes[action.emit]!.fields.amount?.unit
  const option = a.option === undefined ? '' : t.choices?.[a.action]?.options[a.option]?.label
  return [action.label, a.args.amount, unit, option].filter(Boolean).join(' ')
}

export function Changes({view,review}:{view:WorldView,review:Proposal}) {
  const t = templateFor(view.template)
  const diff:string[] = []
  for (const n of review.next.nodes) {
    const old = view.nodes.find(item=>item.id===n.id)
    if (!old) { diff.push('新增实体 · '+n.name); continue }
    if (old.name !== n.name) diff.push('名称 · '+old.name+' → '+n.name)
    for (const [k,v] of Object.entries(n.values)) {
      const prev = old.values[k]
      if (v===prev) continue
      const spec = t.model.predicates[k]!
      diff.push(n.name+' · '+spec.label+(spec.derive?'（派生）':'')+'　'+displayValue(t,k,prev??null)+' → '+displayValue(t,k,v))
    }
  }
  for (const b of review.next.beliefs) {
    const prev = view.beliefs.find(item=>item.id===b.id)!
    if (prev.value!==b.value) diff.push('信念 · '+displayValue(t,b.key,prev.value)+' → '+displayValue(t,b.key,b.value))
  }
  for (const l of review.next.links) {
    if (!view.links.some(o=>l.from===o.from && l.to===o.to && l.key===o.key)) {
      diff.push(nodeName(view,l.from)+' → '+t.model.predicates[l.key]!.label+' → '+nodeName(view,l.to))
    }
  }
  return <div className="local-diff">
    {diff.map((line,i)=><span key={i}>{line}</span>)}
    {review.events.length>0 && <strong>事件　{review.events.map(e=>t.model.eventTypes[e.type]!.label).join(' → ')}</strong>}
  </div>
}

export function EventLog({view,preview,selected,close}:Panel & {close:()=>void}) {
  const p = preview?.next ?? view
  const node = p.nodes.find(n => n.id === selected)
  const t = templateFor(view.template)
  const events = [...(preview?.events ?? []),...view.events.slice().sort((a,b)=>b.tick-a.tick)]
  return <aside className="provenance-drawer" id="provenance-drawer" aria-label="事实溯源与属性检查">
    <div className="drawer-header">
      <strong className="drawer-title">{node?.name ?? '事件与因果 · '+events.length}</strong>
      <button className="icon-btn-dark" onClick={close} aria-label="收起抽屉">✕</button>
    </div>
    <div className="drawer-body" key={node?.id}>
      {node && <>
        <section className="drawer-section">
          <span className="text-muted-ob">{t.model.entityTypes[node.type]!.label} · {node.id}</span>
          <strong>{preview ? '待审预览' : '客观事实'}</strong>
          {Object.entries(node.values).map(([key,value]) => <div className="kv-row" key={key}>
            <span className="kv-key">{t.model.predicates[key]!.label}{t.model.predicates[key]!.derive ? '（派生）' : ''}</span>
            <span className="kv-val">{displayValue(t,key,value)}</span>
          </div>)}
          {p.links.filter(l=>l.from===node.id || l.to===node.id).map(l=>
            <div key={[l.from,l.key,l.to].join('/')}>{nodeName(p,l.from)} → {t.model.predicates[l.key]!.label} → {nodeName(p,l.to)}</div>)}
          {p.beliefs.filter(b=>b.subject===node.id).map(b=>
            <div key={b.id} className="local-belief">{nodeName(p,b.holder)}认为其{t.model.predicates[b.key]!.label}为 {displayValue(t,b.key,b.value)}</div>)}
        </section>
        <strong>事件与因果 · {events.length}</strong>
      </>}
      {!events.length && <p className="text-muted-ob">当前版本尚无行动事件。</p>}
      {events.map(e=>{
        const spec=t.model.eventTypes[e.type]!
        const pending = preview?.events.includes(e)
        const cause = events.find(parent=>parent.id===e.cause)
        const participants = Object.keys(spec.roles).map(k=>nodeName(view,String(e.args[k])))
        return <div className="local-log" key={e.id} data-event={e.type}>
          <strong>{pending && <span className="local-delta">待审 · </span>}第 {e.tick} {t.defaultTickUnit} · {spec.label}</strong>
          <span>{participants.join(' → ')}　{e.args.amount} {spec.fields.amount?.unit}</span>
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
  const t = templateFor(view.template)
  const ids = t.actors.map(a=>a.id)
  for (const r of view.history) if (r.action.kind==='add') ids.push('n-'+r.rev)
  const rank = new Map(ids.map((id,i)=>[id,i]))
  return [...p.nodes].sort((a,b)=>(rank.get(a.id) ?? ids.length)-(rank.get(b.id) ?? ids.length))
}

function positions(p:Projection,view:WorldView) {
  const nodes = orderedNodes(view,p)
  const byType = new Set(nodes.filter(n=>p.links.some(l=>l.from===n.id)).map(n=>n.type))
  const split = byType.size>0 && nodes.some(n=>!byType.has(n.type))
  const columns = [0,1].map(side=>nodes.filter((n,i)=> (split ? Number(!byType.has(n.type)) : i%2) === side))
  const height = Math.max(340,...columns.map(col=>col.length * 152))
  const placed = columns.flatMap((col,side)=>col.map((node,i)=>({
    node, side, y: height*(i+0.5)/col.length
  })))
  return {height,placed}
}

export function Graph({view,preview,selected,inspect}:Panel & {inspect:(id:string)=>void}) {
  const t=templateFor(view.template)
  const p=preview?.next ?? view
  const {height,placed}=positions(p,view)
  const byId = new Map(placed.map(n=>[n.node.id,n]))
  const edgeKey = (from:string,k:string,to:string) => JSON.stringify([from,k,to])
  const existing = new Set(view.links.map(l=>edgeKey(l.from,l.key,l.to)))
  const links = new Set(p.links.map(l=>edgeKey(l.from,l.key,l.to)))
  return <div className="graph-viewport local-graph">
    <div className="graph-legend">
      <span className="legend-item"><span className="status-dot canon"/>客观事实</span>
      {view.beliefs.length>0 && <span className="legend-item"><span className="status-dot belief"/>角色信念</span>}
      {preview && <span className="legend-item"><span className="status-dot trial"/>待审变更</span>}
    </div>
    <svg className="astrolabe-bg" viewBox="0 0 600 600" aria-hidden="true">
      <g fill="none" stroke="var(--ob-astrolabe-stroke)" strokeWidth=".9">
        <circle cx="300" cy="300" r="125"/><circle cx="300" cy="300" r="210" strokeDasharray="4 6"/>
        <circle cx="300" cy="300" r="290"/><path d="M10 300H590 M300 10V590"/>
      </g>
    </svg>
    <div className="local-scroll">
      {!placed.length ? <div className="empty-observatory">在左侧输入名称，创建世界的第一个实体。</div> :
      <div className="local-network" style={{height}}>
        <svg viewBox={'0 0 600 '+height} width="100%" height={height} preserveAspectRatio="none">
          <defs><marker id="arrow" viewBox="0 0 10 10" markerWidth="7" markerHeight="7" refX="9" refY="5" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10Z" fill="var(--ob-text-secondary)"/>
          </marker></defs>
          {p.links.map((l,i)=>{
            const a=byId.get(l.from)!
            const b=byId.get(l.to)!
            const reverse=links.has(edgeKey(l.to,l.key,l.from))
            if (reverse && l.from>l.to) return null
            const x1=a.side?384:216, x2=b.side?384:216
            const control=a.side===b.side ? a.side?322:278 : 300
            const y=(a.y+b.y)/2
            const pending = !existing.has(edgeKey(l.from,l.key,l.to)) || (reverse && !existing.has(edgeKey(l.to,l.key,l.from)))
            return <g key={i} aria-label={a.node.name+(reverse?' ↔ ':' → ')+b.node.name}>
              <path d={`M${x1},${a.y} C${control},${a.y} ${control},${b.y} ${x2},${b.y}`} fill="none"
                stroke={pending?'var(--trial-dark)':'var(--ob-edge-canon)'} strokeDasharray={pending?'5 4':undefined}
                strokeWidth="1.4" markerStart={reverse?"url(#arrow)":undefined} markerEnd="url(#arrow)"/>
              <text x={a.side===b.side?(control*3+x1)/4:300} y={y-6} textAnchor="middle" fontSize="13"
                fill="var(--ob-text-secondary)" stroke="var(--ob-bg)" strokeWidth="5" paintOrder="stroke">
                {t.model.predicates[l.key]!.label}
              </text>
            </g>
          })}
        </svg>
        {placed.map(({node:n,side,y})=>{
          const old=view.nodes.find(item=>item.id===n.id)
          const belief=p.beliefs.find(b=>b.subject===n.id)
          const changed=!old || old.name!==n.name || Object.keys(n.values).some(k=>old.values[k]!==n.values[k]) ||
            (belief && !view.beliefs.some(b=>b.id===belief.id && b.value===belief.value))
          return <div key={n.id} data-entity={n.id} role="button" tabIndex={0}
            aria-pressed={selected===n.id} onClick={()=>inspect(n.id)}
            onKeyDown={event=>{
              if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); inspect(n.id) }
            }}
            className={'graph-node'+(changed?' is-draft':'')+(selected===n.id?' selected':'')}
            style={{top:y, left:placed.length===1?'32%':side?'64%':0}}>
            {belief && <span className="node-belief-chip"><span>{nodeName(p,belief.holder)}以为</span><b>{displayValue(t,belief.key,belief.value)}</b></span>}
            <div className="node-top"><strong title={n.name} className="node-name">{n.name}</strong>
              <span className={'status-dot '+(changed?'trial':'canon')}/></div>
            <div className="node-type">{t.model.entityTypes[n.type]!.label} · {n.type}</div>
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

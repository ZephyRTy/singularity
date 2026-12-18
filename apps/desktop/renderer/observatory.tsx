import { useEffect, useState } from 'react'
import type { WorldView, Projection, Branch, Proposal } from '@singularity/contracts'
import { templateFor } from '../../../packages/templates/src'
import { describe, displayValue, orderedNodes } from './projection'

const tabs = [
  ['graph','图谱','关系图谱'], ['rules','规则','规则依赖'], ['timeline','时间轴','因果时间轴'],
  ['wiki','百科','百科与视角'], ['compare','对照','分支对照']
] as const
export type ViewKey=typeof tabs[number][0]
export function ViewTabs({active,choose}:{active:ViewKey,choose:(key:ViewKey)=>void}) {
  useEffect(()=>{
    function shortcut(e:KeyboardEvent) {
      if (e.altKey || e.metaKey || e.ctrlKey || e.shiftKey || e.isComposing || document.querySelector('dialog[open]') ||
        (e.target instanceof HTMLElement && e.target.closest('input,textarea,select,[contenteditable]'))) return
      const tab=tabs[Number(e.key)-1]
      if (tab) choose(tab[0])
    }
    window.addEventListener('keydown',shortcut)
    return ()=>window.removeEventListener('keydown',shortcut)
  },[choose])
  return <nav className="view-tabs" role="tablist" aria-label="观测台视图">
    {tabs.map(([id,label,title],i)=><button key={id} role="tab" className="view-tab" aria-selected={id===active}
      tabIndex={id===active?0:-1} data-view={id} onClick={()=>choose(id)} title={title+'（快捷键 '+(i+1)+'）'}
      onKeyDown={e=>{
        const next={Home:0,End:4,ArrowRight:(i+1)%5,ArrowLeft:(i+4)%5}[e.key]
        if (next===undefined) return
        e.preventDefault()
        choose(tabs[next]![0])
        e.currentTarget.parentElement!.querySelectorAll('button')[next]!.focus()
      }}>{label}</button>)}
  </nav>
}

const branchLabel={canon:'正史',trial:'试演'}
export function Ruler({view,locked,go}:{view:WorldView,locked:boolean,go:(branch:Branch,rev?:string)=>void}) {
  const [expanded,expand]=useState(false)
  const t=templateFor(view.template)
  const time=(tick:number)=>'第 '+tick+' '+t.defaultTickUnit
  const branches=['canon','trial'] as const
  const head=(branch:Branch)=>view.history.findIndex(r=>r.rev===view.heads[branch])
  return <div className={'bottom-timeline'+(expanded?'':' collapsed')} aria-label="双轨因果时间轴">
    <div className="timeline-ruler">
      <div className="ruler-track" role="tablist" aria-label="切换分支" onKeyDown={event=>{
        if (locked || !view.heads.trial || !['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return
        event.preventDefault()
        const trial=event.key==='End' || (event.key!=='Home' && view.branch==='canon')
        event.currentTarget.querySelectorAll('button')[trial?1:0]!.focus()
        go(trial?'trial':'canon')
      }}>
        {branches.map(b=>{
          const i=head(b)
          const r=view.history[i]
          if (!r) return null
          return <button key={b} role="tab" className={'ruler-node-btn'+(view.rev===r.rev?' active':'')}
            aria-label={branchLabel[b]+' r'+i} aria-selected={view.branch===b} tabIndex={view.branch===b?0:-1}
            disabled={locked} onClick={()=>go(b)}><span className={'status-dot '+(b==='canon'?'muted':'trial')}/>
            {branchLabel[b]} r{i} · {time(r.tick)}</button>
        })}
      </div>
      <button className="btn-ob btn-ob-ghost ruler-toggle" aria-expanded={expanded} aria-label={expanded?'收起时间轴':'展开时间轴'}
        onClick={()=>expand(!expanded)}>{expanded?'收起轨道 ▾':'展开轨道 ▴'}</button>
    </div>
    {expanded && branches.map(b=><div key={b} className={'local-track '+b}>
      <span>{branchLabel[b]}</span>
      <div className="local-revisions">
        {!view.heads[b] && <span className="text-muted-ob">首次确认试演后创建</span>}
        {view.history.map((r,i)=>r.branch===b && <button key={r.rev}
          className={'track-node-btn'+(view.rev===r.rev?' active-'+b:'')}
          ref={el=>{if(el && view.rev===r.rev) el.scrollIntoView({block:'nearest',inline:'nearest'})}}
          aria-pressed={view.rev===r.rev} disabled={locked} onClick={()=>go(b,r.rev)}>
          <span className="track-node-dot"/>r{i} · {time(r.tick)} · {describe(t,r.action)}
        </button>)}
      </div>
    </div>)}
  </div>
}

// Follow the selected revision only. A world also contains other branches and future revisions.
export function lineage(view:WorldView) {
  const all=new Map(view.history.map((r,index)=>[r.rev,{...r,index}]))
  const list=[]
  let r=all.get(view.rev)
  while(r) {
    list.push(r)
    r=r.parent ? all.get(r.parent) : undefined
  }
  return list
}

function facts(view:WorldView,p:Projection,id:string,baseline?:Projection) {
  const t=templateFor(view.template)
  const n=p.nodes.find(n=>n.id===id)
  if (!n) return null
  const previous=baseline?.nodes.find(o=>o.id===id)
  const name=(id:string)=>p.nodes.find(n=>n.id===id)?.name
  return <>
    {Object.entries(n.values).map(([k,v])=><div className={baseline && previous?.values[k]!==v?'local-delta':''} key={k}>{t.model.predicates[k]!.label}　{displayValue(t,k,v)}</div>)}
    {p.links.filter(l=>l.from===id).map(l=><div key={l.key+l.to}>{t.model.predicates[l.key]!.label} → {name(l.to)}</div>)}
    {p.beliefs.filter(b=>b.subject===id).map(b=><div className="local-belief" key={b.id}>
      {name(b.holder)}认为{t.model.predicates[b.key]!.label}为 {displayValue(t,b.key,b.value)}</div>)}
  </>
}

function Compare({view}:{view:WorldView}) {
  const [pair,setPair]=useState<[WorldView,WorldView]>()
  const [failed,fail]=useState(false)
  const {world,heads}=view
  useEffect(()=>{
    if (!heads.trial) return
    let live=true
    Promise.all([
      window.singularity.worlds.read({world,branch:'canon',rev:heads.canon}),
      window.singularity.worlds.read({world,branch:'trial',rev:heads.trial})
    ])
      .then(data=>{if(live) setPair(data)},()=>{if(live) fail(true)})
    return ()=>{live=false}
  },[world,heads])
  if (!heads.trial) return <p>在左侧选择「新建试演分支」，确认一次变更后即可对照。</p>
  if (!pair) return <p role="status">{failed?'读取分支失败，请重新打开世界。':'正在读取分支…'}</p>
  const [canon,trial]=pair
  const ancestor=lineage(trial).find(r=>r.branch==='canon')
  const ids=new Set(pair.flatMap(p=>p.nodes.map(n=>n.id)))
  const t=templateFor(view.template)
  return <>
    <p className="subview-desc">共同祖先 r{ancestor?.index} · 对照两条分支的最新提交，不含待定稿。</p>
    <table className="ob-table"><thead><tr>{pair.map(p=><th key={p.branch}>{branchLabel[p.branch]} r{lineage(p)[0]!.index} · 第 {p.tick} {t.defaultTickUnit}</th>)}</tr></thead>
      <tbody>{[...ids].map(id=><tr key={id}>{[canon,trial].map(p=>{
        const n=p.nodes.find(n=>n.id===id)
        return <td key={p.branch}>{n ? <><strong>{n.name}</strong>{facts(view,p,id,p===trial?canon:undefined)}</> : '无此实体'}</td>
      })}</tr>)}</tbody>
    </table>
  </>
}

type Props={active:Exclude<ViewKey,'graph'>,view:WorldView,preview?:Proposal,inspect:(id:string)=>void}
export function Subview({active,view,preview,inspect}:Props) {
  const t=templateFor(view.template)
  const p=preview?.next ?? view
  const model=t.model
  return <div className="subview-scroll local-subview" key={active}>
    <div className="subview-head"><h2 className="subview-title">{tabs.find(tab=>tab[0]===active)![2]}</h2>
      {active!=='compare' && <span className="text-muted-ob">{active==='rules'?t.name:active==='wiki' && preview?'待定稿':'当前修订'}</span>}
    </div>
    {active==='rules' && <>
      <p className="turn-narrative">{t.summary}</p>
      {Object.entries(model.rules ?? {}).map(([k,r])=><details key={k} className="ob-panel">
        <summary>{model.entityTypes[r.subject]?.label} · {r.label}{r.condition==='forever'?' · 永久有效':''}</summary>
        <pre>{JSON.stringify({[k]:r},null,2)}</pre>
      </details>)}
      {Object.keys(model.actions).length>0 && <table className="ob-table"><thead><tr><th>行动</th><th>触发事件</th><th>发起方式</th></tr></thead>
        <tbody>{Object.entries(model.actions).map(([key,a])=><tr key={key}><td>{a.label}</td>
          <td>{model.eventTypes[a.emit]!.label}</td><td>{a.access==='rule'?'规则触发':'作者指定'}</td></tr>)}</tbody></table>}
      <details className="ob-panel"><summary>查看世界定义 · WDL {model.wdlVersion}</summary><pre>{JSON.stringify(model,null,2)}</pre></details>
    </>}
    {active==='timeline' && <ol className="revision-list">
      {lineage(view).map(r=><li key={r.rev}><span className="mono text-muted-ob">r{r.index} · 第 {r.tick} {t.defaultTickUnit}</span>
        <strong>{describe(t,r.action)}</strong>
        {r.action.kind==='act' ? view.events.filter(e=>e.tick===r.tick).map(e=><div key={e.id}>
          {e.cause?'↳ ':''}{model.eventTypes[e.type]!.label}　{e.rule && model.rules?.[e.rule]?.label}
        </div>) : <span className="text-muted-ob">档案修订，不推进时间</span>}
      </li>)}
    </ol>}
    {active==='wiki' && (p.nodes.length ? <table className="ob-table"><thead><tr><th>实体</th><th>属性、关系与角色信念</th></tr></thead>
      <tbody>{orderedNodes(view,p).map(n=><tr key={n.id}><td>
        <button className="wiki-entity-btn" onClick={()=>inspect(n.id)}>{n.name}</button>
        <div className="text-muted-ob">{model.entityTypes[n.type]!.label}</div></td>
        <td>{facts(view,p,n.id)}</td></tr>)}</tbody></table> : <p>创建实体后，这里会显示实体档案。</p>)}
    {active==='compare' && <Compare key={view.rev} view={view}/>}
  </div>
}

import { useEffect, useState } from 'react'
import type { WorldView, Projection, Branch, Proposal, Action } from '@singularity/contracts'
import { viewTemplate } from '../../../packages/templates/src'
import { describe, displayValue, orderedNodes } from './projection'
import {ruleHeading} from '../../../packages/application/src/creation/ideas'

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

import {branchTitle,dateLabel,Entries,TimeBar} from './timeline'
export function Ruler({view,locked,go,timeSource,seek,canEdit,open}:{
  view:WorldView,locked:boolean,go:(branch:Branch,rev?:string)=>void,
  timeSource:WorldView,seek:(n:number)=>void,canEdit:boolean,open:(k:string)=>void
}) {
  const [expanded,expand]=useState(false)
  const t=viewTemplate(view)
  const time=(tick:number)=>dateLabel(view,tick)
  const branches:Branch[]=['canon','trial',...Object.keys(view.heads).filter(b=>b.startsWith('trial-')) as Branch[]]
  const head=(branch:Branch)=>view.history.findIndex(r=>r.rev===view.heads[branch])
  return <div className={'observatory-dock bottom-timeline'+(expanded?'':' collapsed')} aria-label="双轨因果时间轴">
    <div className="dock-main timeline-ruler">
      <div className="dock-branches ruler-track" role="tablist" aria-label="切换分支" onKeyDown={event=>{
        if (locked || !['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return
        event.preventDefault()
        const options=branches.filter(b=>view.heads[b])
        const n=options.length
        const index=event.key==='Home'?0:event.key==='End'?n-1:(options.indexOf(view.branch)+(event.key==='ArrowLeft'?n-1:1))%n
        event.currentTarget.querySelectorAll('button')[index]!.focus()
        go(options[index]!)
      }}>
        {branches.map(b=>{
          const i=head(b)
          const r=view.history[i]
          if (!r) return null
          return <button key={b} role="tab" className={'ruler-node-btn'+(view.rev===r.rev?' active':'')}
            aria-label={branchTitle(view,b)+' r'+i} aria-selected={view.branch===b} tabIndex={view.branch===b?0:-1}
            disabled={locked} title={branchTitle(view,b)+' r'+i+' · '+time(r.tick)}
            onClick={()=>go(b)}><span className={'status-dot '+(b==='canon'?'muted':'trial')}/>
            {branchTitle(view,b)} r{i}</button>
        })}
      </div>
      <span className="dock-sep" aria-hidden="true"/>
      <TimeBar view={timeSource} seek={seek} locked={locked} canEdit={canEdit} open={open}/>
      <button type="button" className="btn-ob btn-ob-ghost ruler-toggle" aria-expanded={expanded} aria-label={expanded?'收起时间轴':'展开时间轴'}
        onClick={()=>expand(!expanded)}>{expanded?'收起轨道 ▾':'展开轨道 ▴'}</button>
    </div>
    {expanded && <div className="dock-tracks">{branches.map(b=><div key={b} className={'local-track '+(b==='canon'?'canon':'trial')}>
      <span title={branchTitle(view,b)}>{branchTitle(view,b)}</span>
      <div className="local-revisions">
        {!view.heads[b] && <span className="text-muted-ob">首次确认试演后创建</span>}
        {view.history.map((r,i)=>r.branch===b && <button key={r.rev}
          className={'track-node-btn'+(view.rev===r.rev?' active-'+b:'')}
          ref={el=>{if(el && view.rev===r.rev) el.scrollIntoView({block:'nearest',inline:'nearest'})}}
          aria-pressed={view.rev===r.rev} disabled={locked} onClick={()=>go(b,r.rev)}>
          <span className="track-node-dot"/>r{i} · {time(r.tick)} · {describe(t,r.action)}
        </button>)}
      </div>
    </div>)}</div>}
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
  const t=viewTemplate(view)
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

type Adopt=(action:Action,source:string)=>void
function Compare({view,adopt}:{view:WorldView,adopt?:Adopt}) {
  const [pair,setPair]=useState<[WorldView,WorldView]>()
  const [failed,fail]=useState(false)
  const {world,heads}=view
  const lines=Object.keys(heads).filter(b=>b!=='canon') as Branch[]
  const [line,select]=useState(view.branch==='canon'?lines[0]:view.branch)
  const [aligned,align]=useState(false)
  useEffect(()=>{
    if (!line) return
    let live=true
    Promise.all([
      window.singularity.worlds.read({world,branch:'canon',rev:heads.canon}),
      window.singularity.worlds.read({world,branch:line,rev:heads[line]})
    ])
      .then(async data=>{
        if(aligned) {
          const at=Math.min(view.tick,data[0].tick,data[1].tick)
          const [canon,trial]=await Promise.all(data.map(async p=>({...p,...await window.singularity.worlds.readAt({world,branch:p.branch,rev:p.rev,at})})))
          if(live)setPair([canon!,trial!])
          return
        }
        if(live)setPair(data)
      }).catch(()=>{if(live)fail(true)})
    return ()=>{live=false}
  },[world,heads,line,aligned,view.tick])
  if (!line) return <p>在左侧选择「新建试演分支」，确认一次变更后即可对照。</p>
  if (!pair) return <p role="status">{failed?'读取分支失败，请重新打开世界。':'正在读取分支…'}</p>
  const [canon,trial]=pair
  const candidates=lineage(trial).filter(r=>r.branch===line && r.action.kind!=='fork' && r.action.kind!=='create' &&
    r.action.kind!=='move' && r.action.kind!=='advance' && r.action.kind!=='calendar' && r.action.kind!=='revise' && r.action.kind!=='repair')
  const ancestor=lineage(trial).find(r=>r.branch==='canon')
  const ids=new Set(pair.flatMap(p=>p.nodes.map(n=>n.id)))
  const root=lineage(trial).at(-1)
  return <>
    <div className="subview-toolbar">
      <select aria-label="对照试演" value={line} onChange={e=>{setPair(undefined);select(e.target.value as Branch)}}>
        {lines.map(b=><option value={b} key={b}>{branchTitle(view,b)}</option>)}
      </select>
      <label><input type="checkbox" checked={aligned} onChange={e=>align(e.target.checked)}/>对齐世界时刻</label>
      <span className="badge badge-ob-neutral mono" style={{marginLeft:'auto'}}>
        {root?.action.kind==='fork'?'分叉于 '+dateLabel(trial,root.tick):'共同祖先 r'+ancestor?.index} · 不含待定稿
      </span>
    </div>
    {!!candidates.length && (adopt && !aligned ? <details className="ob-panel adopt-panel">
      <summary style={{fontWeight:600}}>选一项在正史重新预览（{candidates.length} 项可采纳）</summary>
      <p className="text-muted-ob" style={{margin:'8px 0 0'}}>推演和改权按正史当前进度重新计算，其余有日期的行动按原时刻重算。需要先在正史补齐依赖，确认前不会写入。</p>
      <div className="adopt-list" style={{marginTop:10}}>
      {candidates.map(r=>{
        const entry=trial.timeline!.entries.find(e=>e.id===r.rev)
        const when=entry?.tick??r.tick
        const action=r.action
        if(action.kind==='create')return null
        const source=branchTitle(view,line)+' r'+r.index+' · '+dateLabel(trial,when)+' · '+describe(viewTemplate(trial),action)
        return <button key={r.rev} className="btn-ob btn-ob-ghost adopt-item-btn"
          disabled={when>canon.tick && !['note','step','reweight'].includes(action.kind)} onClick={()=>{
            if(action.kind==='step')adopt({kind:'step',intents:action.intents,strategy:action.strategy},source)
            else if(action.kind==='note')adopt({...action,when:entry?.when??action.when},source)
            else if(action.kind==='date')adopt({...action,tick:when},source)
            else if(action.kind==='act'||action.kind==='author'||action.kind==='remove'||action.kind==='relation'||action.kind==='add'||action.kind==='link')
              adopt({kind:'date',tick:when,edit:action},source)
            else adopt(action,source)
          }}>预览采纳 · {source}</button>
      })}
      </div>
    </details> : <div className="ob-panel text-muted-ob" style={{padding:'10px 14px'}}>回到正史末端并关闭对齐后，可逐条预览采纳。</div>)}
    <div className="ob-panel" style={{padding:0,overflow:'hidden'}}>
      <table className="ob-table"><thead><tr>{pair.map(p=><th key={p.branch}>{branchTitle(p,p.branch)} r{lineage(p)[0]!.index} · {dateLabel(p,p.tick)}</th>)}</tr></thead>
        <tbody>{[...ids].map(id=><tr key={id}>{[canon,trial].map(p=>{
          const n=p.nodes.find(n=>n.id===id)
          return <td key={p.branch}>{n ? <><strong>{n.name}</strong>{facts(p,p,id,p===trial?canon:undefined)}</> : <span className="text-muted-ob">无此实体</span>}</td>
        })}</tr>)}</tbody>
      </table>
    </div>
  </>
}

type Props={adopt?:Adopt,active:Exclude<ViewKey,'graph'>,view:WorldView,preview?:Proposal,inspect:(id:string)=>void,seek:(at:number)=>void}
export function Subview({adopt,active,view,preview,inspect,seek}:Props) {
  const t=viewTemplate(view)
  const p=preview?.next ?? view
  const model=t.model
  return <div className="subview-scroll local-subview" key={active}>
    <div className="subview-head"><h2 className="subview-title">{tabs.find(tab=>tab[0]===active)![2]}</h2>
      {active!=='compare' && <span className="text-muted-ob">{active==='rules'?t.name:active==='wiki' && preview?'待定稿':'当前修订'}</span>}
    </div>
    {active==='rules' && <>
      <p className="subview-desc">{t.summary}</p>
      {lineage(view).map(r=>r.tick<=view.tick && r.action.kind==='manuscript' && r.action.text.startsWith(ruleHeading) &&
        <details key={r.rev} className="ob-panel">
          <summary style={{fontWeight:600}}>规则草案 · 未启用 · r{r.index}</summary>
          <p className="turn-narrative" style={{marginTop:10}}>{r.action.text}</p>
        </details>)}
      {Object.entries(model.rules ?? {}).map(([k,r])=>{
        const rule=r as {label:string,subject:string,condition:unknown,on?:string,effect:Record<string,unknown>}
        const eff=rule.effect
        const onEvent=typeof rule.on==='string'?rule.on:undefined
        const effectText=typeof eff.prevent==='string' ? '阻止行动 '+(model.actions[eff.prevent]?.label ?? eff.prevent)
          : typeof eff.action==='string' ? '触发行动 '+(model.actions[eff.action]?.label ?? eff.action)
          : typeof eff.grant==='string' ? '赋予能力 '+(model.predicates[eff.grant]?.label ?? eff.grant)
          : typeof eff.property==='string' ? '有效属性 '+(model.predicates[eff.property]?.label ?? eff.property)+' = '+String(eff.value)
          : typeof eff.constraint==='string' ? '唯一性约束 '+eff.constraint : '规则效果'
        return <article key={k} className="ob-panel rule-card">
          <div className="rule-card-head">
            <strong>{rule.label}</strong>
            <div className="rule-meta-pills">
              <span className="badge badge-ob-neutral">对象 · {model.entityTypes[rule.subject]?.label ?? rule.subject}</span>
              <span className={'badge '+(onEvent?'badge-ob-trial':'badge-ob-canon')}>
                {onEvent ? '监听 · '+(model.eventTypes[onEvent]?.label ?? onEvent) : rule.condition==='forever' ? '持续 · 永久生效' : '持续求值'}
              </span>
              <span className={'badge '+(typeof eff.prevent==='string' ? 'badge-ob-danger' : 'badge-ob-neutral')}>{effectText}</span>
            </div>
          </div>
          <details className="rule-json-fold">
            <summary>查看 WDL 原始表达式（{k}）</summary>
            <pre>{JSON.stringify({[k]:r},null,2)}</pre>
          </details>
        </article>
      })}
      {Object.keys(model.actions).length>0 && <div className="ob-panel" style={{padding:0,overflow:'hidden'}}>
        <table className="ob-table"><thead><tr><th>行动</th><th>触发事件</th><th>发起方式</th></tr></thead>
          <tbody>{Object.entries(model.actions).map(([key,a])=><tr key={key}><td><strong>{a.label}</strong></td>
            <td>{model.eventTypes[a.emit]!.label}</td>
            <td><span className={'badge '+(a.access==='rule'?'badge-ob-trial':'badge-ob-neutral')}>{a.access==='rule'?'规则触发':'作者指定'}</span></td></tr>)}</tbody>
        </table>
      </div>}
      <details className="ob-panel rule-json-fold"><summary>查看世界定义 · WDL {model.wdlVersion}</summary><pre>{JSON.stringify(model,null,2)}</pre></details>
    </>}
    {active==='timeline' && <Entries view={view} seek={seek}/>}
    {active==='wiki' && (p.nodes.length ? <div className="ob-panel" style={{padding:0,overflow:'hidden'}}>
      <table className="ob-table"><thead><tr><th>实体（{p.nodes.length}）</th><th>属性、关系与角色信念</th></tr></thead>
        <tbody>{orderedNodes(view,p).map(n=><tr key={n.id}><td>
          <button className="wiki-entity-btn" onClick={()=>inspect(n.id)}>{n.name}</button>
          <div className="text-muted-ob">{model.entityTypes[n.type]!.label}</div></td>
          <td>{facts(view,p,n.id)}</td></tr>)}</tbody>
      </table>
    </div> : <div className="ob-panel text-muted-ob">创建实体后，这里会显示实体档案。</div>)}
    {active==='compare' && <Compare adopt={adopt} key={view.rev} view={view}/>}
  </div>
}

import {appendGoalLink,goalLinks} from '../../../packages/application/src/creation/goal-links'
import {useEffect,useMemo,useState} from 'react'
import type {AuthorAction,Branch,RepairAction,RepairReport,WorldView} from '@singularity/contracts'
import {viewTemplate} from '../../../packages/templates/src'
import {branchTitle,dateLabel} from './timeline'

type Props={view:WorldView,disabled:boolean,propose:(action:RepairAction,target:Branch)=>void}
export function GoalReview({view,disabled,propose}:Omit<Props,'propose'> & {propose:(action:AuthorAction,target:Branch)=>void}){
  const links=useMemo(()=>goalLinks(view),[view])
  if(!links.length)return null
  function preview(link:typeof links[number]){
    const action:AuthorAction={kind:'author',text:'【已有目标】'+link.edit.evidence[0]!.quote,
      draft:{kind:'draft',edits:[],assumptions:[]}}
    appendGoalLink(action.draft,link)
    propose(action,view.branch)
  }
  return <details className="conversation-review" open>
    <summary>建议补充关系 · {links.length}</summary>
    {links.map((link,i)=><div key={i} className="candidate-group">
      <span>{link.label}</span>
      <div className="flex-between">
        <span className="model-note">依据已有目标「{link.edit.evidence[0]!.quote}」</span>
        <button className="btn-ms btn-ms-ghost" disabled={disabled} onClick={()=>preview(link)}>预览补连</button>
      </div>
    </div>)}
  </details>
}
export function DuplicateReview(props:Props){
  const {view}=props
  const names=new Map<string,WorldView['nodes']>()
  for(const n of view.nodes){
    const key=JSON.stringify([n.type,n.name.trim()])
    const group=names.get(key)??[]
    group.push(n)
    names.set(key,group)
  }
  const duplicates=[...names.values()].filter(group=>group.length>1)
  if(!duplicates.length)return null
  const types=viewTemplate(view).model.entityTypes
  return <details className="conversation-review">
    <summary>核对重复实体 · {duplicates.length} 组同名同类型</summary>
    <div className="model-note">同名对象可能有不同身份。先指定要合并和保留的对象，再逐项核对。旧修订保持原样。</div>
    {duplicates.map(group=><PairPicker {...props} key={group[0]!.id} group={group}
      title={types[group[0]!.type]!.label+' · '+group[0]!.name}/>)}
  </details>
}
function shortId(id:string){
  return id.length>12 ? '#'+id.slice(0,9)+'…' : id
}
function PairPicker({group,title,...props}:Props & {group:WorldView['nodes'],title:string}){
  const [from,setFrom]=useState('')
  const [to,setTo]=useState('')
  const summary=(n:WorldView['nodes'][number])=>{
    const vals=Object.values(n.values).filter(v=>v!==null)
    const links=props.view.links.filter(l=>l.from===n.id||l.to===n.id).length
    const hint=[vals.length?vals.length+' 项属性':'属性未知',links?links+' 条关系':''].filter(Boolean).join(' · ')
    return `${n.name} (${shortId(n.id)}) · ${hint}`
  }
  function picker(label:string,value:string,other:string,set:(id:string)=>void){
    return <label>{label}<select aria-label={label} value={value} disabled={props.disabled} onChange={e=>set(e.target.value)}>
      <option value="">请选择对象</option>
      {group.map(n=><option key={n.id} value={n.id} disabled={n.id===other}>{summary(n)}</option>)}
    </select></label>
  }
  return <section className="candidate-group repair-pair">
    <div className="flex-between">
      <strong>{title}</strong>
      {from && to && <button className="usage-link" type="button" disabled={props.disabled}
        onClick={()=>{setFrom(to);setTo(from)}}>交换方向 ⇄</button>}
    </div>
    <div className="repair-pickers">
      {picker('待合并对象',from,to,setFrom)}
      {picker('保留对象',to,from,setTo)}
    </div>
    {from && to && <Inspect {...props} key={from+'/'+to} from={from} to={to}/>}
  </section>
}

function Inspect({view,disabled,propose,from,to}:Props & {from:string,to:string}){
  const [report,setReport]=useState<RepairReport>()
  const [failed,setFailed]=useState(false)
  const [choices,setChoices]=useState<Record<number,string>>({})
  const {world,branch,rev}=view
  const trial=branch==='canon' && !view.heads.trial
  const [target,setTarget]=useState<Branch>(trial?'trial':branch)
  useEffect(()=>{
    let live=true
    void window.singularity.worlds.inspectRepair({world,branch,rev,from,to})
      .then(value=>{if(live)setReport(value)}).catch(()=>{if(live)setFailed(true)})
    return ()=>{live=false}
  },[world,branch,rev,from,to])
  if(failed)return <p role="alert">无法核对当前版本，请回到分支末端重新检查。</p>
  if(!report)return <p className="model-note">正在核对本地记录…</p>
  const winners=report.conflicts.map((_,i)=>choices[i]??'')
  return <>
    <div className="repair-compare-grid">
      {report.sides.map(side=>{
        const isFrom=side.id===from
        return <section key={side.id} className={'repair-side '+(isFrom?'is-merge':'is-keep')}>
          <div className="flex-between">
            <span className={'badge '+(isFrom?'badge-ms-trial':'badge-ms-canon')}>{isFrom?'待合并':'保留主体'}</span>
            <span className="mono text-muted-ms" title={side.id}>{shortId(side.id)}</span>
          </div>
          <div className="repair-facts">
            {side.facts.map((line,i)=><div key={i}>{line}</div>)}
            {!side.facts.length && <div className="text-muted-ms">没有有效的基础记录</div>}
          </div>
          <details className="repair-refs"><summary>历史引用 · {side.references.length}</summary>
            {side.references.map(r=><div key={r.rev}>r{view.history.findIndex(h=>h.rev===r.rev)} · {dateLabel(view,r.tick)} · {r.title}</div>)}
          </details>
        </section>
      })}
    </div>
    {report.moves.map((line,i)=><div className="source-quote" key={i}>{line}</div>)}
    {report.conflicts.map((options,i)=><label key={i} className="cr-field">
      <span>冲突 {i+1} · 选择保留的记录</span>
      <select disabled={disabled || !!report.blocked.length} value={choices[i]??''}
        onChange={e=>setChoices({...choices,[i]:e.target.value})}>
        <option value="">请逐项裁决</option>
        {options.map(o=><option key={o.id} value={o.id}>{o.label}</option>)}
      </select>
    </label>)}
    {report.blocked.length?<div className="proposal-diagnostic" role="alert">
      <strong>仅报告，无法安全迁移</strong>
      {report.blocked.map(line=><div key={line}>{line}</div>)}
    </div>:<div className="repair-submit-row">
      {trial && <label className="cr-inline-field"><span>修复目标</span><select disabled={disabled} value={target} onChange={e=>setTarget(e.target.value as Branch)}>
        <option value="trial">新建试演分支</option><option value="canon">正史</option>
      </select></label>}
      <button type="button" className="btn-ms btn-ms-primary" disabled={disabled || winners.includes('')}
        onClick={()=>propose({kind:'repair',from,to,winners},target)}>预览修复至{branchTitle(view,target)}</button>
    </div>}
  </>
}

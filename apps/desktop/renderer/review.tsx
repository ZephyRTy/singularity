import {useEffect,useRef,useState} from 'react'
import type {ReviewCard,ReviewKey,ReviewUpdate,WorldView,Branch} from '@singularity/contracts'
import {DefinitionList,branchTitle,dateLabel} from './timeline'
import {Changes} from './projection'

const api=window.singularity.agent
const issues:Record<string,string>={
  E_SELECTION:'选择要预览的条目。',
  E_PAUSED:'草稿已保留。重新预览后才能确认。',
  E_REVIEW_BUSY:'已有手工预览。完成或退出后再恢复这份草稿。',
  E_DEPENDENCY:'缺少关联实体。请同时选中主体、目标或信念持有人。',
  E_NO_CHANGE:'所选内容已存在，没有可提交的变更。',
  E_IDENTITY:'请核对同名或相似对象。复用会同步改写相关引用。',
  E_CONFIRM:'请核对当前版本及全部必需确认项。',
  E_STALE:'预览已失效，请回到最新修订。'
}
const key=(card:ReviewCard)=>({draftId:card.draftId,version:card.version})
const displayKey=(card:ReviewCard)=>({...key(card),target:card.target,proposalId:card.proposal!.id})
type UpdateBody<T>=T extends ReviewKey?Omit<T,keyof ReviewKey>:never

export function useReview(view:WorldView,onCommit:(next:WorldView,at:number)=>void,enabled:boolean){
  const [card,setCard]=useState<ReviewCard|null>(null)
  const [shown,setShown]=useState('')
  const [confirmed,setConfirmed]=useState<string[]>([])
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const lock=useRef(false)
  const {world,branch,rev,tick:at}=view
  const point={world,branch,rev,at}
  const target:Branch=branch==='canon' && !view.heads.trial && at===view.timeline?.clock?'trial':branch
  function replace(next:ReviewCard|null){
    setCard(next)
    setConfirmed([])
    setShown('')
    setError('')
  }
  function fail(error:unknown){
    const code=String(error).match(/\bE_[A-Z_]+\b/)?.[0]??'E_STORAGE'
    setError(issues[code]??(code+' · 操作未完成，请重新检查草稿。'))
  }
  useEffect(()=>{
    let live=true
    if(enabled)void api.currentReview({world,branch,rev,at}).then(value=>{
      if(live && value)replace(value)
    }).catch(e=>{if(live)fail(e)})
    return ()=>{live=false}
  },[world,branch,rev,at,enabled])
  function park(){
    if(!card)return
    replace(null)
    void api.updateReview({...key(card),op:'park'}).catch(fail)
  }
  async function restore(){
    try{replace(await api.currentReview(point))}catch(e){replace(null);fail(e)}
  }
  async function perform(work:()=>Promise<void>){
    if(lock.current)return
    lock.current=true
    setBusy(true)
    try{await work()}
    catch(e){await restore();fail(e)}
    finally{lock.current=false;setBusy(false)}
  }
  function update(change:UpdateBody<ReviewUpdate>){
    if(card)void perform(async()=>replace(await api.updateReview({...key(card),...change})))
  }
  const ready=!!card?.proposal && shown===card.proposal.id && card.required.every(r=>confirmed.includes(r.id))
  function approve(text?:string){
    if(!card || !ready || (text!==undefined && text!==card.phrase)){
      setError(issues.E_CONFIRM!)
      return
    }
    void perform(async()=>{
      const next=await api.approveReview({...displayKey(card),confirmed,via:text===undefined?'button':'text',text:text??''})
      replace(null)
      onCommit(next,card.at)
    })
  }
  return {card,replace,restore,park,approve,update,confirmed,setConfirmed,busy,error,fail,
    reopen:(id:string)=>perform(async()=>replace(await api.reopenReview({...point,id}))),
    setShown,ready,enabled,target,amend:card?key(card):undefined}
}

export type ReviewController=ReturnType<typeof useReview>

function Versions({card,busy,restore}:{card:ReviewCard,busy:boolean,restore:(v:number)=>void}){
  const [version,choose]=useState(card.versions[1])
  const [result,set]=useState<Awaited<ReturnType<typeof api.compareReview>>>()
  const [failed,fail]=useState(false)
  const [open,toggle]=useState(false)
  useEffect(()=>{
    if(!version || !open)return
    let live=true
    set(undefined)
    fail(false)
    void api.compareReview({...key(card),snapshot:version}).then(value=>{if(live)set(value)}).catch(()=>{if(live)fail(true)})
    return ()=>{live=false}
  },[card,version,open])
  if(!version)return null
  return <details onToggle={e=>toggle(e.currentTarget.open)}>
    <summary>版本记录 · {card.versions.length} 版</summary>
    <label>与当前内容比较 <select value={version} disabled={busy} onChange={e=>{set(undefined);choose(Number(e.target.value))}}>
      {card.versions.slice(1).map(v=><option key={v} value={v}>v{v}</option>)}
    </select></label>
    {failed && <p role="alert">无法读取该版本。</p>}
    {result && <>
      {result.changes.map((line,i)=><p className="source-quote" key={i}>{line}</p>)}
      {!result.changes.length && <p>条目与选择相同</p>}
      <details><summary>查看 v{version} 原文</summary><p className="author-source">{result.prose}</p></details>
      <button type="button" className="btn-ms btn-ms-ghost" disabled={busy}
        onClick={()=>restore(version)}>恢复 v{version} 为新版本</button>
    </>}
  </details>
}

export function ConversationReview({controller:c,view,disabled,onPark}:{
  controller:ReviewController,view:WorldView,disabled:boolean,onPark:()=>void
}){
  const {card,confirmed,setConfirmed,setShown}=c
  const root=useRef<HTMLElement>(null)
  useEffect(()=>{
    if(!card)return
    let live=true
    root.current?.scrollIntoView({block:'nearest'})
    if(card.proposal)void api.displayed(displayKey(card)).then(()=>{
      if(live)setShown(card.proposal!.id)
    }).catch(e=>{if(live)c.fail(e)})
    return ()=>{live=false}
  },[card])
  if(!card)return c.error?<div role="alert">{c.error}</div>:null
  const selected=card.items.filter(i=>i.selected)
  const edits=card.action?.draft.edits??[]
  const created=edits.filter(e=>e.command.op==='create').length
  const defs=card.action?.draft.definitions
  const busy=c.busy||disabled
  const groups=Array.from(new Set(card.items.map(i=>i.group)))
  const graph=defs?{...view,timeline:{...view.timeline!,definitions:[...view.timeline!.definitions,...defs]}}:view
  function toggle(ids:string[],on:boolean){
    c.update({op:'select',items:[...selected.filter(i=>!ids.includes(i.id)).map(i=>i.id),...(on?ids:[])]})
  }
  return <section ref={root} className="conversation-review proposal-sheet status-pending" aria-label="对话提案">
    <header className="cr-header">
      <div className="cr-header-main">
        <span className="status-dot trial" aria-hidden="true"/>
        <strong>{branchTitle(view,card.target)} · {dateLabel(view,card.at)}</strong>
        <span className="badge badge-ms-neutral mono">v{card.versions[0]??card.version}</span>
      </div>
      <span className="badge badge-ms-trial">{card.proposal?'待审':'待处理'}</span>
    </header>

    <div className="cr-body">
      <div className="cr-meta-bar">
        {c.target==='trial' && view.branch==='canon' && <label className="cr-inline-field">
          <span>落墨到</span>
          <select aria-label="对话提案目标" value={card.target}
            disabled={busy} onChange={e=>c.update({op:'target',target:e.target.value as Branch})}>
            <option value="trial">新建试演分支</option><option value="canon">正史</option>
          </select>
        </label>}
        {card.proposal && <div className="cr-summary-pills" aria-label="变更概要">
          <span className="badge badge-ms-neutral">新增实体 {created}</span>
          <span className="badge badge-ms-neutral">属性与关系 {edits.length-created}</span>
          {!!defs?.length && <span className="badge badge-ms-canon">定义 {defs.length}</span>}
        </div>}
      </div>

      <Versions key={card.draftId+card.version} card={card} busy={busy} restore={snapshot=>c.update({op:'checkout',snapshot})}/>

      {card.issue && <div className="cr-callout is-warn">{issues[card.issue]??card.issue}</div>}
      {card.changes.map((text,i)=><div key={i} className="model-note">{text}</div>)}

      {!!card.questions.length && <div className="cr-questions">
        {card.questions.map(q=><label key={q.key} className="cr-field">
          <span>核对 {q.label}</span>
          <select aria-label={'选择身份 '+q.label} value="" disabled={busy}
            onChange={e=>c.update({op:'identify',key:q.key,choice:e.target.value})}>
            <option value="" disabled>请选择</option>
            {q.options.map(o=><option key={o.id} value={o.id}>{o.label}</option>)}
          </select>
        </label>)}
      </div>}

      {card.proposal?.impact?.map((text,i)=><div key={i} className="source-quote cr-impact">{text}</div>)}
      {card.hasIdentityChoices &&
        <button type="button" className="usage-link" disabled={busy} onClick={()=>c.update({op:'resetIdentity'})}>重新核对身份</button>}

      <div className="cr-groups">
        {groups.map(group=>{
          const items=card.items.filter(i=>i.group===group)
          const count=items.filter(i=>i.selected).length
          return <details key={group} className="review-group" open={count>0}>
            <summary>
              <span>{group}</span>
              <span className="mono cr-group-count">已选 {count}/{items.length}</span>
            </summary>
            <div className="candidate-group">
              {items.length>1 && <label className="cr-select-all"><input type="checkbox" disabled={busy} checked={count===items.length}
                onChange={e=>toggle(items.map(i=>i.id),e.target.checked)}/>选取整组</label>}
              {items.map(i=><label key={i.id} className="cr-item-row">
                <input type="checkbox" disabled={busy} checked={i.selected} onChange={e=>toggle([i.id],e.target.checked)}/>
                <span>{i.label}</span>
              </label>)}
            </div>
          </details>
        })}
      </div>

      {!!defs?.length && <DefinitionList items={defs}/>}

      <div className="cr-disclosures">
        {card.proposal && <details className="evidence-fold"><summary>查看图谱差异 <span>展开 ▾</span></summary>
          <Changes view={{...graph,...card.proposal.before}} review={card.proposal}/>
        </details>}
        <details className="evidence-fold"><summary>查看手稿与依据 <span>展开 ▾</span></summary>
          <div className="evidence-fold-body">
            <p className="author-source">{card.prose}</p>
            {card.action?.text!==card.prose && <p className="author-source">{card.action?.text}</p>}
            {card.action?.draft.assumptions.map((n,i)=><p key={i} className="model-note">假设 · {n}</p>)}
          </div>
        </details>
      </div>
    </div>

    <footer className="cr-footer">
      {card.required.map(r=><label key={r.id} className="cr-required-check">
        <input type="checkbox" checked={confirmed.includes(r.id)} disabled={busy}
          onChange={e=>setConfirmed(e.target.checked?[...confirmed,r.id]:confirmed.filter(k=>k!==r.id))}/>
        <span>{r.label}</span>
      </label>)}
      {c.error && <div className="proposal-diagnostic" role="alert">{c.error}</div>}
      {card.proposal && <div className="model-note">可继续对话修改，或手动输入「{card.phrase}」</div>}
      <div className="model-actions">
        {card.proposal?<button type="button" className="btn-ms btn-ms-primary" disabled={busy||!c.ready}
          onClick={()=>c.approve()}>确认落墨至{branchTitle(view,card.target)}</button>:
          ['E_PAUSED','E_REVIEW_BUSY'].includes(card.issue??'') &&
            <button type="button" className="btn-ms btn-ms-primary" disabled={busy} onClick={()=>c.update({op:'resume'})}>重新预览草稿</button>}
        <button type="button" className="btn-ms btn-ms-ghost" disabled={busy} onClick={onPark}>暂存并收起</button>
        <button type="button" className="btn-ms btn-ms-ghost cr-discard-btn" disabled={busy} onClick={()=>c.update({op:'discard'})}>舍弃对话提案</button>
      </div>
    </footer>
  </section>
}

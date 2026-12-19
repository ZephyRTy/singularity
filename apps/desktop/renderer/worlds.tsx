import { ViewTabs, Ruler, Subview, lineage, type ViewKey } from './observatory'
import { Composer, Conversation, useConversation } from './agent'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { Action, Branch, FormSuggestion, Proposal, RuntimeInfo, WorldView } from '@singularity/contracts'
import { inputs, templates, intents, localForms, templateFor } from '../../../packages/templates/src'
import { Graph, Changes, EventLog, describe, displayValue, orderedNodes } from './projection'
import { WorldSwitcher, SplitHandle, ToolbarControls } from './chrome'
import { DraftEditor, DraftReview, newDraft, withEvidence } from './author'
import './worlds.css'

const api = window.singularity.worlds
const branchName = { canon: '正史', trial: '试演' }
const lastWorld = 'market.last-world'
const lastBranch = 'market.last-branch'

function remember(view: WorldView) {
  localStorage.setItem(lastWorld, view.world)
  localStorage.setItem(lastBranch, view.branch)
}

export async function resume(worlds: Awaited<ReturnType<typeof api.list>>) {
  const world = localStorage.getItem(lastWorld)
  if (!world || !worlds.some(w => w.id === world)) return
  return api.read({ world, branch: localStorage.getItem(lastBranch) === 'trial' ? 'trial' : 'canon' })
}

function diagnostic(error: unknown) {
  const code = String(error).match(/\bE_[A-Z_]+\b/)?.[0] ?? 'E_STORAGE'
  const messages: Record<string, string> = {
    E_DRAFT: '请检查建档内容。每批需要 1 至 64 条记录。',
    E_EVIDENCE: '请填写设定原文。各条摘录必须能在原文中逐字找到。',
    E_DUPLICATE: '本批重复声明了实体编号或同一属性，请合并后再预览。',
    E_TYPE: '主体、关系目标或字段值不符合当前模板，请检查类型和数值范围。',
    E_PROTECTED: '派生值和持续效果由规则计算。请通过行动改变已有的生死等状态。',
    E_CONFIRM: '请逐项确认推断，或返回修改并移除不采纳的条目。',
    E_INPUT: '请检查名称和数值，数量必须是非负安全整数。',
    E_ACCESS: '当前模板不允许直接执行该操作。',
    E_UNKNOWN: '行动所需信息不足。请检查武器选项或通过批量建档补齐未知属性。',
    E_PREVENTED: '神明的永生保护生效。只有弑神之剑能解除保护。',
    E_GUARD: '行动前提不成立，请检查所选对象是否仍然在世。',
    E_TRANSFER: '转出方与接收方不能相同，请重新选择。',
    E_CONFLICT: '该关系已存在，请选择其他实体。',
    E_REF: '请选择两个不同的有效实体。',
    E_TEMPLATE: '当前版本无法读取该模板。',
    E_VALUE: '转移未成立。请检查数量、可用余额与接收上限。',
    E_STALE: '基线已变化，请刷新到最新版本后重新预览。',
    E_NO_CHANGE: '档案未改变，请修改后再预览。',
    E_ARCHIVE: '归档损坏或版本不兼容，未导入任何记录。',
    E_SIZE: '单世界归档暂限 2 MiB、1000 次修订。',
    E_EXTENSION: '请使用 .singularity 扩展名。'
  }
  return code + ' · ' + (messages[code] ?? '本机读写失败，请检查文件和可用空间。')
}

export function LocalLibrary({ worlds, current, onOpen }: {
  worlds: Awaited<ReturnType<typeof api.list>>, current?: WorldView, onOpen?:(view:WorldView)=>void
}) {
  const [key, setKey] = useState('time-market')
  const t = templateFor(key)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  async function open(operation: () => Promise<WorldView | null>) {
    if (busy) return
    setBusy(true)
    setMessage('')
    try {
      const result = await operation()
      if (result) {
        remember(result)
        if (onOpen) onOpen(result)
        else location.reload()
      }
    } catch (error) { setMessage(diagnostic(error)) }
    finally { setBusy(false) }
  }
  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    void open(() => api.create({
      template:key, name:String(data.get('name')),
      fields:Object.fromEntries(inputs(t).map(f => [f.key, typeof f.value === 'number'
        ? Number(data.get(f.key)) : String(data.get(f.key))]))
    }))
  }
  return <section className="local-library">
    <div className="flex-between">
      <strong>本地世界</strong>
      <button className="btn-ob btn-ob-ghost" disabled={busy} onClick={() => open(api.importArchive)}>导入为副本…</button>
    </div>
    {worlds.length>0 && <div className="stored-worlds">{worlds.map(w => <button className="world-item" key={w.id} disabled={busy}
      onClick={() => open(() => api.read({ world:w.id, branch:'canon' }))}>
      <strong>{w.name} · {templateFor(w.template).name}</strong><span className="mono">{worlds.some(v=>v.name===w.name && v.id!==w.id) && w.id.slice(0,8)+'　'}打开正史 →</span>
    </button>)}</div>}
    <form onSubmit={create}>
      <strong>新建本地世界</strong>
      <div className="local-templates" role="group" aria-label="选择世界模板">
        {templates.map(item => <button type="button" key={item.key} data-template={item.key}
          className="template-item" aria-pressed={key===item.key} onClick={() => setKey(item.key)}>
          <strong>{item.name}</strong><span>{item.defaultTickUnit} · {Object.values(item.model.entityTypes).map(e=>e.label).join(' / ')}</span>
          <span className="mono">WDL {item.model.wdlVersion} · {intents(item).map(([,a])=>a.label).join(' / ') || '手动建档'}</span>
        </button>)}
      </div>
      <div className="text-muted-ob">{t.summary}</div>
      <div key={key} className="local-fields">
        <label>世界名称<input name="name" required maxLength={48} defaultValue={t.name}/></label>
        {inputs(t).map(f => <label key={f.key}>{f.label}
          <input name={f.key} type={typeof f.value==='number'?'number':'text'} min={0} required maxLength={48} defaultValue={f.value}/>
        </label>)}
      </div>
      <div className="flex-between">
        <span className="text-muted-ob">创建后会在本机保存正史 r0。</span>
        <button className="btn-ob btn-ob-canon" disabled={busy}>创建本地世界</button>
      </div>
    </form>
    {current && <>
      <div className="flex-between">
        <strong>导出「{current.name}」</strong>
        <button className="btn-ob btn-ob-ghost" disabled={busy} onClick={() => open(async () => {
          if (await api.exportArchive(current.world)) setMessage('归档已导出。')
          return null
        })}>导出 .singularity…</button>
      </div>
      <span className="text-muted-ob">明文包含模板、初始档案、信念、设定原文和已提交历史。未确认的提案不导出。</span>
      <button className="btn-ob btn-ob-ghost" onClick={() => {
        localStorage.removeItem(lastWorld)
        location.reload()
      }}>返回演示工作台</button>
    </>}
    {message && <div role="status">{message}</div>}
  </section>
}

function command(view:WorldView, mode:string, data:FormData):Action {
  const get = (name:string) => String(data.get(name))
  if (mode==='remove') return {kind:'remove',entity:get('entity')}
  if (mode==='relation') {
    const edge = view.links[Number(get('edge'))]!
    return {kind:'relation',edge,replacement:get('operation')==='unlink' ? null :
      {from:get('from'),key:edge.key,to:get('to')}}
  }
  if (mode === 'revise') return {
    kind:mode, names:Object.fromEntries(view.nodes.map(n=>[n.id,get(n.id)])),
    beliefs:Object.fromEntries(view.beliefs.filter(b=>typeof b.value==='number').map(b=>[b.id,Number(get(b.id))]))
  }
  if (mode === 'add') return {kind:mode,name:get('newName')}
  if (mode === 'link') return {kind:mode,from:get('from'),to:get('to')}
  const model = templateFor(view.template).model
  const spec = model.eventTypes[model.actions[mode]!.emit]!
  const args = Object.fromEntries([
    ...Object.keys(spec.roles).map(k=>[k,get(k)]),
    ...Object.keys(spec.fields).map(k=>[k,Number(get(k))])
  ])
  return {kind:'act',action:mode,args,...(data.has('option') ? {option:Number(get('option'))} : {})}
}

function ActionFields({view,mode,suggestion}:{view:WorldView,mode:string,suggestion?:FormSuggestion}) {
  const t = templateFor(view.template)
  const [edgeIndex,setEdgeIndex] = useState(suggestion?-1:0)
  const [unlink,setUnlink] = useState(false)
  const name = (id:string)=>{
    const text=view.nodes.find(n=>n.id===id)?.name
    return view.nodes.filter(n=>n.name===text).length>1 ? text+' · '+id.slice(0,9) : text
  }
  const options = (types?:string[])=>view.nodes.filter(n=>!types || types.includes(n.type))
    .map(n=><option key={n.id} value={n.id}>{name(n.id)}</option>)
  if (mode==='remove') return <>
    <label>删除对象<select name="entity" required defaultValue={suggestion?'':undefined}>
      {suggestion && <option value="">请选择</option>}{options()}</select></label>
    <p className="author-note">同时移除当前属性、关联和相关信念。旧稿和行动事件保留。</p>
  </>
  if (mode==='relation') {
    const edge = view.links[edgeIndex]
    const spec = edge && t.model.predicates[edge.key]
    return <>
      <label style={{gridColumn:'1 / -1'}}>原关系<select name="edge" required value={edgeIndex<0?'':edgeIndex} onChange={e=>setEdgeIndex(e.target.value===''?-1:Number(e.target.value))}>
        {suggestion && <option value="">请选择</option>}
        {view.links.map((l,i)=><option key={i} value={i}>{name(l.from)} → {t.model.predicates[l.key]!.label} → {name(l.to)}</option>)}
      </select></label>
      <label>操作<select name="operation" onChange={e=>setUnlink(e.target.value==='unlink')}>
        <option value="change">修改两端</option><option value="unlink">撤销关系</option>
      </select></label>
      {edge && spec && !unlink && <>
        <label>新起点<select key={'from'+edgeIndex} name="from" defaultValue={edge.from}>{options(spec.subject)}</select></label>
        <label>新终点<select key={'to'+edgeIndex} name="to" defaultValue={edge.to}>{options(spec.target)}</select></label>
      </>}
    </>
  }
  if (mode === 'revise') return <>
    {view.nodes.map(n => <label key={n.id}>{t.model.entityTypes[n.type]!.label} · {n.name}
      <input name={n.id} required maxLength={48} defaultValue={n.name}/>
    </label>)}
    {view.beliefs.map(b => typeof b.value==='number' && <label key={b.id}>
      {view.nodes.find(n=>n.id===b.holder)?.name} 对 {view.nodes.find(n=>n.id===b.subject)?.name} 的信念 · {t.model.predicates[b.key]!.label}
      <input name={b.id} type="number" required min={0} defaultValue={b.value}/>
    </label>)}
  </>
  if (mode === 'add') return <label>实体名称<input name="newName" required maxLength={48}/></label>
  const authorType = t.authoring?.type
  const event = mode==='link' && authorType ? {roles:{from:[authorType],to:[authorType]},fields:{}} :
    t.model.eventTypes[t.model.actions[mode]!.emit]!
  const choice = t.choices?.[mode]
  const labels:Record<string,string> = mode==='link' ? {from:'起点',to:'终点'} :
    {from:'转出方',to:'接收方',person:'凡人',god:'神明'}
  return <>
    {Object.entries(event.roles).map(([key,types])=>{
      const options = orderedNodes(view).filter(n=>types.includes(n.type))
      return <label key={key}>{labels[key] ?? key}
        <select name={key} required defaultValue={suggestion ? suggestion.args[key] ?? '' : options[key==='to'?1:0]?.id}>
          {suggestion && <option value="">请选择</option>}
          {options.map(n=><option value={n.id} key={n.id}>{name(n.id)}</option>)}
        </select>
      </label>
    })}
    {Object.entries(event.fields).map(([key,spec])=><label key={key}>数量（{spec.unit}）
      <input name={key} type="number" min={spec.minimum} required defaultValue={suggestion ? suggestion.args[key] ?? '' : t.amounts?.[mode] ?? 1}/>
    </label>)}
    {choice && <label>{choice.label}<select name="option" required defaultValue={suggestion?'':undefined}>
      {suggestion && <option value="">请选择</option>}{choice.options.map((o,i)=>
      <option key={i} value={i}>{o.label}</option>)}</select></label>}
  </>
}

export function LocalWorkbench({ initial, info, worlds, composeText }: {
  initial: WorldView, info: RuntimeInfo, worlds: Awaited<ReturnType<typeof api.list>>, composeText?:string
}) {
  const [view, setView] = useState(initial)
  const [review, setReview] = useState<{ proposal: Proposal, target: Branch, action: Action }>()
  const t = templateFor(view.template)
  const [input, setInput] = useState(newDraft)
  const [confirmed, setConfirmed] = useState<number[]>([])
  const [draftBranch, setDraftBranch] = useState<Branch>(initial.heads.trial ? initial.branch : 'trial')
  const [mode, setMode] = useState('compose')
  const [suggestion,setSuggestion]=useState<FormSuggestion>()
  const chat=useConversation(view,composeText)
  const [manuscript,setManuscript]=useState<string>()
  const writing=mode==='compose' && manuscript!==undefined
  const time = (tick:number) => '第 ' + tick + ' ' + t.defaultTickUnit
  const [working, setBusy] = useState(false)
  const busy=working || chat.pending
  const [error, setError] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const [drawer, setDrawer] = useState(false)
  const [selected, setSelected] = useState<string>()
  const [active, choose] = useState<ViewKey>('graph')
  const [archive, showArchive] = useState(false)
  const [lastMode, setLastMode] = useState<string>()
  const history = lineage(view)
  const latest = history[0]!
  const savedManuscript=latest.action.kind==='manuscript'?latest.action.text:undefined
  const editor = useRef<HTMLFormElement>(null)
  const inspect = (id:string) => {setSelected(id);setDrawer(true)}
  useEffect(()=>{
    function close(e:KeyboardEvent) {
      if (e.key==='Escape' && !document.querySelector('dialog[open]')) setDrawer(false)
    }
    window.addEventListener('keydown',close)
    return ()=>window.removeEventListener('keydown',close)
  },[])
  function openForm(key:string,form?:FormSuggestion) {
    if (busy || review || !atHead) return
    setError('')
    setLastMode(undefined)
    setSuggestion(form)
    setMode(key)
    editor.current?.scrollTo(0,0)
  }
  function editOnCanvas(from?:string,to?:string,key?:string) {
    if (busy || review || !atHead) return
    setLastMode(undefined)
    setError('')
    if (!from && t.authoring) {
      setMode('add')
      requestAnimationFrame(()=>editor.current?.querySelector<HTMLInputElement>('[name=newName]')?.focus())
      return
    }
    if (input.draft.edits.length>=64) {setError('本批已达 64 条，请先处理已有草稿。'); return}
    let ref='@canvas1'
    for (let i=2;input.draft.edits.some(({command:c})=>c.op==='create' && c.ref===ref);i++) ref='@canvas'+i
    setInput({...input,draft:{...input.draft,edits:[...input.draft.edits,{
      basis:'stated',evidence:[{messageId:'source',quote:''}],
      command:from && to && key ? {op:'assert',subject:from,predicate:key,target:to,holder:null}
        : {op:'create',name:'',ref,type:Object.keys(t.model.entityTypes)[0]!}
    }]}})
    setMode('author')
    setError('')
    requestAnimationFrame(()=>editor.current?.querySelector<HTMLElement>(input.text ? '[data-edit="'+input.draft.edits.length+'"] input' : 'textarea')?.focus())
  }
  const atHead = view.heads[view.branch] === view.rev
  const version = (rev: string) => 'r' + view.history.findIndex(r => r.rev === rev)
  const next = review?.proposal.next

  const needsConfirmation = review?.action.kind==='author' &&
    review.action.draft.edits.some((edit,i)=>edit.basis==='inferred' && !confirmed.includes(i))
  const locked = busy || !!review
  const editableReview=review?.action.kind==='author' || review?.action.kind==='manuscript'
  // Step along the selected branch's own ancestry, including its fork point.
  const revisions = new Map(view.history.map(r => [r.rev, r]))
  const previous = revisions.get(view.rev)?.parent
  let following = revisions.get(view.heads[view.branch]!)
  while (following && following.parent !== view.rev) {
    following = following.parent ? revisions.get(following.parent) : undefined
  }

  async function run(work: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError('')
    try { await work() }
    catch (e) { setError(diagnostic(e)) }
    finally { setBusy(false) }
  }
  function display(result: WorldView) {
    remember(result)
    setView(result)
    showArchive(false)
    setSelected(undefined)
    setInput(newDraft())
    setManuscript(undefined)
    chat.reset(!!review)
    setDraftBranch(result.heads.trial ? result.branch : 'trial')
    setReview(undefined)
    setMode('compose')
    setSuggestion(undefined)
    setLastMode(undefined)
  }
  function go(branch: Branch, rev?: string) {
    if (view.branch===branch && view.rev===(rev ?? view.heads[branch]) && !error) return
    void run(async () => display(await api.read({ world:view.world, branch, rev })))
  }
  function useAsSource(text:string) {
    setManuscript(undefined)
    chat.fill(text,'extract')
    setMode('compose')
    setError('')
    editor.current?.scrollTo(0,0)
  }
  function preview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (mode==='compose' && !writing) return
    const form = new FormData(event.currentTarget)
    const action:Action = writing ? {kind:'manuscript',text:manuscript} :
      mode==='author' ? withEvidence(input) : command(view,mode,form)
    const target = form.get('target') === 'trial' ? 'trial' : view.branch
    void run(async () => {
      const proposal = await api.preview({ world:view.world, branch:target, rev:view.rev, action })
      setConfirmed([])
      showArchive(false)
      choose('graph')
      setReview({ target, proposal, action })
    })
  }

  return <div className="app-shell local-world" data-platform={info.platform}>
    <header className="topbar">
      <div className="topbar-left ms-scope">
        <WorldSwitcher disabled={locked} open={()=>dialog.current?.showModal()}>{view.name}</WorldSwitcher>
        <span className="local-perspective">作者客观</span>
      </div>
      <div className="topbar-divider"/>
      <div className="topbar-right ob-scope">
        <ViewTabs active={active} choose={choose}/>
        <div className="topbar-right-controls">
          <span className={'cursor-pill mono is-' + view.branch}>
            <span className={'status-dot ' + (view.branch==='canon'?'muted':'trial')}/>
            <span>{branchName[view.branch]} {version(view.rev)} · {time(view.tick)}{!atHead && ' · 历史只读'}</span>
            <button className="tick-step-btn" aria-label="上一修订" disabled={locked || !previous}
              onClick={() => previous && go(view.branch,previous)}>‹</button>
            <button className="tick-step-btn" aria-label="下一修订" disabled={locked || !following}
              onClick={() => following && go(view.branch,following.rev)}>›</button>
          </span>
          <ToolbarControls drawer={drawer} onToggle={() => setDrawer(!drawer)}/>
        </div>
      </div>
    </header>
    <main className="workbench">
      <section className="manuscript-pane ms-scope" aria-label="编年手稿创作区">
        <div className="manuscript-feed" key={view.rev+(review?'preview':'edit')}>
          <div className="manuscript-folio">
            <span className="mono">{time(view.tick)} · {branchName[view.branch]} {version(view.rev)}</span>
            {history.length>1 ? <button className="folio-archive-toggle" aria-expanded={archive} onClick={()=>showArchive(!archive)}>
              {archive?'收起已归档手稿 ▴':'已归档 '+(history.length-1)+' 篇 ▾'}</button> : <span>本地保存</span>}
          </div>
          {archive && <div className="folio-history">{history.slice(1).map(r=>
            <button key={r.rev} className="proposal-committed-summary" disabled={locked} onClick={()=>go(view.branch,r.rev)}>
              <span>{describe(t,r.action)}</span><span className="mono">r{r.index} · {time(r.tick)}</span>
            </button>)}</div>}
          <article className="turn-block">
            <h1 className="chronicle-title title-chronicle">{view.name}</h1>
            <p className="turn-narrative manuscript-text">{latest.action.kind==='author'?latest.action.text:savedManuscript ?? t.summary}</p>
            {savedManuscript && atHead && !locked && manuscript===undefined && !chat.text && !input.draft.edits.length &&
              <button className="btn-ms btn-ms-ghost" onClick={()=>useAsSource(savedManuscript)}>用作整理原文</button>}
            {!review && latest.action.kind!=='create' && <details className="folio-entry">
              <summary className="proposal-committed-summary">
                <span className="flex-row"><span className="badge badge-ms-canon">已落墨</span>{describe(t,latest.action)}</span>
                <span className="mono">r{latest.index} ▾</span>
              </summary>
              <div>{latest.action.kind==='author' ? latest.action.draft.edits.map(({command:c,basis},i)=>
                <p key={i}>{c.op==='create'?'新增'+t.model.entityTypes[c.type]!.label+' · '+c.name:t.model.predicates[c.predicate]!.label}
                  {basis==='inferred'?' · 已确认推断':''}</p>) :
                <p>{latest.action.kind==='act'?view.events.filter(e=>e.tick===latest.tick).map(e=>t.model.eventTypes[e.type]!.label).join(' → '):'档案修订，不推进时间'}</p>}
              </div>
            </details>}
            {!review && view.beliefs.length>0 && <details className="folio-beliefs">
              <summary>角色信念 · {view.beliefs.length} 条</summary>
              {view.beliefs.map(b=><p key={b.id}>{view.nodes.find(n=>n.id===b.holder)?.name}认为
                {view.nodes.find(n=>n.id===b.subject)?.name} 的{t.model.predicates[b.key]!.label}为 {displayValue(t,b.key,b.value)}。</p>)}
            </details>}
          </article>
          {atHead && !review && mode==='compose' && !writing &&
            <Conversation view={view} chat={chat} openForm={form=>openForm(form.key,form)} canEdit={!input.draft.edits.length && !input.text}
              write={text=>{setManuscript(text);editor.current?.scrollTo(0,0)}}
              ready={draft=>{setInput(draft);setMode('author');setLastMode('compose');editor.current?.scrollTo(0,0)}}/>}
          {!atHead ? <button className="btn-ms btn-ms-primary" onClick={() => go(view.branch)}>返回分支最新版本</button>
          : review && next ? <div className="proposal-sheet status-pending">
            <div className="proposal-header">
              <div className="flex-row"><span className="status-dot trial"/><strong className="proposal-title">{describe(t,review.action)} · {branchName[review.target]} · {time(review.proposal.tick)}</strong></div>
              <span className="badge badge-ms-trial">待定稿</span>
            </div>
            {review.action.kind==='author' &&
              <DraftReview view={view} input={review.action} confirmed={confirmed} onConfirm={setConfirmed}/>}
            {review.action.kind==='manuscript' ? <>
              <p className="turn-narrative author-source">{review.action.text}</p>
              <p className="text-muted-ms">仅保存手稿，不改变图谱和世界时间。</p>
            </> : review.action.kind==='author' ? <details className="evidence-fold">
              <summary>查看图谱差异 <span>展开 ▾</span></summary>
              <Changes view={view} review={review.proposal}/>
            </details> : <Changes view={view} review={review.proposal}/>}
            <div className="proposal-actions">
              <button disabled={busy || needsConfirmation} className="btn-ms btn-ms-primary"
                onClick={() => run(async () => display(await api.accept({id:review.proposal.id,confirmed})))}>
                确认落墨至{branchName[review.target]}</button>
              <button disabled={busy} className="btn-ms btn-ms-ghost" onClick={() => run(async () => {
                await api.reject(review.proposal.id)
                setReview(undefined)
              })}>{editableReview?'返回修改':'舍弃'}</button>
              {editableReview && <button disabled={busy} className="btn-ms btn-ms-ghost" onClick={() => run(async () => {
                await api.reject(review.proposal.id)
                if (review.action.kind==='manuscript') setManuscript(undefined)
                else setInput(newDraft())
                setLastMode(undefined)
                setReview(undefined)
              })}>舍弃</button>}
            </div>
          </div> : null}
          {review && error && <div className="proposal-diagnostic" role="alert">{error}</div>}
        </div>
        {atHead && !review && <form ref={editor} className="manuscript-composer local-action" key={view.rev + view.branch}
          onKeyDown={e=>{
            if(e.key==='Enter' && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing && !busy) {
              e.preventDefault()
              if (mode==='compose' && !writing) editor.current?.querySelector<HTMLButtonElement>('[data-compose]')?.click()
              else editor.current?.querySelector<HTMLButtonElement>('[type=submit]')?.click()
            }
          }} onSubmit={preview}>
            {mode==='compose' && !writing ? <Composer view={view} chat={chat} openForm={openForm}/> : <>
            {mode!=='compose' && <div className="manual-heading">
              <button type="button" className="usage-link" disabled={busy} onClick={()=>openForm('compose')}>返回对话</button>
              <strong>{localForms(view).find(f=>f.key===mode)?.label}</strong>
            </div>}
            {writing && <div className="author-editor">
              <label>AI 创作手稿<textarea rows={6} required maxLength={8192} value={manuscript}
                onChange={e=>setManuscript(e.target.value)}/></label>
              <div className="model-note">保存手稿不改图谱。提取实体需另行发送。</div>
              <div className="model-actions">
                <button type="button" className="btn-ms btn-ms-ghost" disabled={!manuscript.trim() || !!input.draft.edits.length || !!chat.text}
                  title={chat.text?'输入框中有未发送的内容':''}
                  onClick={()=>useAsSource(manuscript)}>用作整理原文</button>
                <button type="button" className="btn-ms btn-ms-ghost" onClick={()=>setManuscript(undefined)}>舍弃并返回</button>
              </div>
            </div>}
            {mode==='author' && lastMode==='compose' && <span className="text-muted-ms" role="status">已整理 {input.draft.edits.length} 条设定，请核对原文和推断。</span>}
            {mode==='author' && <DraftEditor view={view} input={input} change={setInput}/>}
            <div className="local-fields">
              {mode!=='author' && !writing && <ActionFields key={mode} view={view} mode={mode} suggestion={suggestion?.key===mode?suggestion:undefined}/>}
              <label>目标分支<select name="target" value={draftBranch}
                onChange={event=>setDraftBranch(event.target.value==='trial'?'trial':'canon')}>
                {view.branch === 'canon' && <option value="canon">正史</option>}
                {(!view.heads.trial || view.branch === 'trial') && <option value="trial">{view.heads.trial ? '试演' : '新建试演分支'}</option>}
              </select></label>
              {writing && <button type="submit" className="btn-ms btn-ms-primary" style={{alignSelf:'end',justifySelf:'end'}}
                disabled={busy || !manuscript.trim()}>预览手稿</button>}
            </div>
            {!writing && <div className="composer-footer"><span className="composer-billing">本地预览 · 不消耗额度</span>
              <button type="submit" className="btn-ms btn-ms-primary" disabled={busy || (mode==='author' && !input.draft.edits.length)}>预览变更</button>
            </div>}
            </>}
          {error && <div className="proposal-diagnostic" role="alert">{error}
            {error.startsWith('E_STALE') && <button className="btn-ms btn-ms-ghost" onClick={() => go(view.branch)}>刷新</button>}</div>}
        </form>}
      </section>
      <SplitHandle/>
      <section className="observatory-pane ob-scope">
        <div className="observatory-body">
          {active==='graph' ? <Graph key={view.rev} view={view} preview={review?.proposal} selected={drawer ? selected : undefined}
            drawer={drawer} inspect={inspect} edit={locked || !atHead ? undefined : editOnCanvas}/>
            : <Subview active={active} view={view} preview={review?.proposal} inspect={inspect}/>}
          {drawer && <EventLog view={view} preview={review?.proposal} selected={selected} close={() => setDrawer(false)}/>}
        </div>
        <Ruler view={view} locked={locked} go={go}/>
      </section>
    </main>
    <dialog className="sg-dialog ob-scope" ref={dialog} aria-label="世界库与归档">
      <div className="dialog-head"><strong>世界库与归档</strong>
        <button className="icon-btn-dark" onClick={() => dialog.current?.close()} aria-label="关闭世界库">✕</button>
      </div>
      <div className="dialog-body"><LocalLibrary worlds={worlds} current={view}/></div>
    </dialog>
  </div>
}

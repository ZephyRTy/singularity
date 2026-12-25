import {RelationFields,readAttributes} from './relations'
import { ConversationReview,useReview } from './review'
import { DuplicateReview, GoalReview } from './repair'
import { ideasFor,ruleDraft,ruleHeading,type Idea } from '../../../packages/application/src/creation/ideas'
import { HistoryPanel } from './history'
import { ViewTabs, Ruler, Subview, lineage, type ViewKey } from './observatory'
import { Composer, Conversation, useConversation } from './agent'
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import type { Action, BoundDraft, Change, Slice, Branch, FormSuggestion, IdentityChoices, Proposal, RuntimeInfo, SourceRef, WorldView } from '@singularity/contracts'
import {SimulationPanel,PrivateView} from './simulation'
import { inputs, worldTemplates as templates, intents, localForms, templateFor } from '../../../packages/templates/src'
import { Graph, Changes, EventLog, describe, displayValue, orderedNodes } from './projection'
import { WorldSwitcher, SplitHandle, ToolbarControls } from './chrome'
import { DraftEditor, DraftReview, newDraft, withEvidence } from './author'
import './worlds.css'
import {viewTemplate} from '../../../packages/templates/src'
import {Lifetime, TimeFields, timeTools, timelineAction, DefinitionList, branchTitle, dateLabel} from './timeline'

const api = window.singularity.worlds

const lastWorld = 'market.last-world'
const lastBranch = 'market.last-branch'

function remember(view: WorldView) {
  localStorage.setItem(lastWorld, view.world)
  localStorage.setItem(lastBranch, view.branch)
}

export async function resume(worlds: Awaited<ReturnType<typeof api.list>>) {
  const world = localStorage.getItem(lastWorld)
  if (!world || !worlds.some(w => w.id === world)) return
  return api.read({ world, branch: (localStorage.getItem(lastBranch) || 'canon') as Branch })
}

function diagnostic(error: unknown) {
  const code = String(error).match(/\bE_[A-Z_]+\b/)?.[0] ?? 'E_STORAGE'
  const messages: Record<string, string> = {
    E_IDENTITY:'请选择复用已有对象或同名另建。',
    E_REPAIR_BLOCKED:'存在无法安全迁移的记录，仅可查看报告。',
    E_SOURCE:'手稿引用已失效，请重新选择原回复。',
    E_REF:'找不到引用的条目，请检查所选分支是否包含相关实体和纪事。',
    E_TIME_RANGE:'请核对时间范围。推进需晚于末端，修改已有事件不能越过本稿末端。',
    E_TIME_ORDER:'时间参照形成循环，请另选参照。',
    E_TIME_UNRESOLVED:'建档和行动需要确定时间。可先保存为待定纪事。',
    E_HISTORY_IMPACT:'改动会影响已有历史，无法安全重算。请在变更前分叉试演。',
    E_DRAFT: '请检查建档内容。每批需要 1 至 64 条记录。',
    E_EVIDENCE: '请填写设定原文。各条摘录必须能在原文中逐字找到。',
    E_DUPLICATE: '本批重复声明了实体编号或同一属性，请合并后再预览。',
    E_TYPE: '主体、关系目标或字段值不符合当前模板，请检查类型和数值范围。',
    E_PROTECTED: '派生值和持续效果由规则计算。请通过行动改变已有的生死等状态。',
    E_CONFIRM: '请逐项确认推断，或返回修改并移除不采纳的条目。',
    E_INPUT: '请检查名称和数值，数量必须是非负安全整数。',
    E_ACCESS: '当前模板不允许直接执行该操作。',
    E_WAIT:'所有角色都在等待，当前没有在途消息。', E_PLAN:'请选择该角色可用的行动。', E_STRATEGY:'请检查传播策略与小数精度。',
    E_UNKNOWN: '行动所需信息不足。请检查武器选项或通过批量建档补齐未知属性。',
    E_PREVENTED: '神明的永生保护生效。只有弑神之剑能解除保护。',
    E_GUARD: '行动前提不成立，请检查所选对象是否仍然在世。',
    E_TRANSFER: '转出方与接收方不能相同，请重新选择。',
    E_CONFLICT: '该关系已存在，请选择其他实体。',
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
  const [key, setKey] = useState('empty-world')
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
      template:key, name:String(data.get('name')).trim()||'未命名世界',
      ...(key==='empty-world' && (data.get('unit')!=='日'||data.get('year'))?
        {origin:{year:Number(data.get('year')),unit:String(data.get('unit'))}}:{}),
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
          <span className="mono">WDL {item.model.wdlVersion} · {item.model.simulation?'角色推演':intents(item).map(([,a])=>a.label).join(' / ') || '手动建档'}</span>
        </button>)}
      </div>
      <div className="text-muted-ob">{t.summary}</div>
      <div key={key} className="local-fields">
        <label>世界名称<input name="name" maxLength={48} defaultValue={t.name}/></label>
        {key==='empty-world' && <><label>时间单位<select name="unit" defaultValue="日">
          <option>年</option><option>日</option><option>步</option></select></label>
          <label>奇点对应时间<input type="number" name="year" placeholder="可留空，从 0 开始"/></label></>}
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
    const schema=viewTemplate(view).model.relationTypes?.[edge.key]
    if(schema)return {kind:'relationEdit',id:view.relations![Number(get('edge'))]!.id,edge,
      attributes:get('operation')==='unlink'?null:readAttributes(data,schema)}
    return {kind:'relation',edge,replacement:get('operation')==='unlink' ? null :
      {from:get('from'),key:edge.key,to:get('to')}}
  }
  if (mode === 'revise') return {
    kind:mode, names:Object.fromEntries(view.nodes.map(n=>[n.id,get(n.id)])),
    beliefs:Object.fromEntries(view.beliefs.filter(b=>typeof b.value==='number').map(b=>[b.id,Number(get(b.id))]))
  }
  if (mode === 'add') return {kind:mode,name:get('newName')}
  if (mode === 'link') return {kind:mode,from:get('from'),to:get('to')}
  const model = viewTemplate(view).model
  const spec = model.eventTypes[model.actions[mode]!.emit]!
  const args = Object.fromEntries([
    ...Object.keys(spec.roles).map(k=>[k,get(k)]),
    ...Object.keys(spec.fields).map(k=>[k,Number(get(k))])
  ])
  return {kind:'act',action:mode,args,...(data.has('option') ? {option:Number(get('option'))} : {})}
}

function ActionFields({view,mode,suggestion}:{view:WorldView,mode:string,suggestion?:FormSuggestion}) {
  const t = viewTemplate(view)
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
    const schema=edge && t.model.relationTypes?.[edge.key]
    const current=view.relations?.[edgeIndex]
    return <>
      <label style={{gridColumn:'1 / -1'}}>原关系<select name="edge" required value={edgeIndex<0?'':edgeIndex} onChange={e=>{setUnlink(false);setEdgeIndex(e.target.value===''?-1:Number(e.target.value))}}>
        {suggestion && <option value="">请选择</option>}
        {view.links.map((l,i)=><option key={i} value={i}>{name(l.from)} → {t.model.predicates[l.key]!.label} → {name(l.to)}{t.model.relationTypes?.[l.key]?' · '+view.relations?.[i]?.id.slice(0,10):''}</option>)}
      </select></label>
      <label>操作<select name="operation" value={schema?.attributes.length===0?'unlink':unlink?'unlink':'change'}
        onChange={e=>setUnlink(e.target.value==='unlink')}>
        {schema?.attributes.length!==0 && <option value="change">{schema?'修改关系属性':'修改两端'}</option>}
        <option value="unlink">{schema?'结束关系':'撤销关系'}</option>
      </select></label>
      {schema && current && <p className="wide author-note">关系 <span title={current.id}>{current.id.slice(0,10)}…</span> · {dateLabel(view,current.validFrom)} 起生效</p>}
      {schema && current && !unlink && <RelationFields key={current.versionId} schema={schema} values={current.attributes}/>}
      {!schema && edge && spec && !unlink && <>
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
  const [current, setView] = useState(initial)
  const [lens,setLens]=useState<{id:string,slice:Slice}>()
  const [review, setReview] = useState<{ proposal: Proposal, target: Branch, action: Action }>()
  const action=review?.action.kind==='date'?review.action.edit:review?.action
  const additions=action?.kind==='define'?action.definitions:action?.kind==='author'?action.draft.definitions:undefined
  const view:WorldView=lens?{...current,...lens.slice,explanations:undefined,events:[],history:[{rev:current.rev,branch:current.branch,parent:null,tick:current.tick,action:{kind:'create'}}],
    timeline:{...current.timeline!,entries:[]}}:additions?{...current,timeline:{...current.timeline!,definitions:[...current.timeline!.definitions,...additions]}}:current
  const t = viewTemplate(view)
  const past=view.tick!==view.timeline!.clock
  const [input, setInput] = useState<BoundDraft>(newDraft)
  const [choices,setChoices]=useState<IdentityChoices>({})
  const [editingRef,setEditingRef]=useState<SourceRef>()
  const [recovery,setRecovery]=useState<Change|null>(null)
  useEffect(()=>{
    let live=true
    void api.recover(initial.world).then(change=>{if(live)setRecovery(change)}).catch(()=>{})
    return ()=>{live=false}
  },[initial.world])
  const [confirmed, setConfirmed] = useState<number[]>([])
  const [pendingOnly,setPendingOnly]=useState(false)
  const sheet=useRef<HTMLDivElement>(null)
  const [draftBranch, setDraftBranch] = useState<Branch>(initial.branch!=='canon'||initial.heads.trial ? initial.branch : 'trial')
  const [note,setNote]=useState<{title:string,text:string,tick:number|null}>()
  const [idea,setIdea]=useState<Idea>()
  const [mode, setMode] = useState('compose')
  const [suggestion,setSuggestion]=useState<FormSuggestion>()
  const [manuscript,setManuscript]=useState<string>()
  const writing=mode==='compose' && manuscript!==undefined
  const inline=useReview(current,(result,at)=>{
    display(result,true)
    if(at<result.tick)void run(async()=>{
      const {world,branch,rev}=result
      display({...result,...await api.readAt({world,branch,rev,at})},true)
    })
  },!lens && !review && mode==='compose' && !writing && !input.text && !input.draft.edits.length)
  const chat=useConversation(view,inline,composeText)
  const overlay=inline.card?.proposal
  const extra=inline.card?.action?.draft.definitions
  const graphView=extra?{...view,timeline:{...view.timeline!,definitions:[...view.timeline!.definitions,...extra]}}:view
  const time = (tick:number) => dateLabel(view,tick)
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
  const latest = history.find(r=>{
    const entry=view.timeline!.entries.find(e=>e.id===r.rev)
    return entry?entry.tick!==null && entry.tick<=view.tick:r.tick<=view.tick
  })??{action:{kind:'create' as const},index:0,tick:view.tick}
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
    if (busy || review || lens || (!atHead && key!=='fork')) return
    if (hasDraft && key!=='author' && key!=='compose'){
      setError('请先处理未提交的建档草稿。')
      return
    }
    if(key!=='compose')inline.park()
    setDraftBranch(key in timeTools || past || view.branch!=='canon' || view.heads.trial?view.branch:'trial')
    setError('')
    setLastMode(undefined)
    setNote(undefined)
    setIdea(undefined)
    setSuggestion(form)
    setMode(key)
    editor.current?.scrollTo(0,0)
  }
  function editOnCanvas(from?:string,to?:string,key?:string) {
    if (busy || review || !atHead) return
    inline.park()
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

  // Confirmation IDs are positions in the original draft, even when rows are grouped or filtered.
  const inferred=action?.kind==='author' ? action.draft.edits.flatMap((edit,i)=>edit.basis==='inferred'?[i]:[]) : []
  const remaining=inferred.filter(i=>!confirmed.includes(i))
  function locatePending(){
    const box=sheet.current?.querySelector<HTMLInputElement>('input[data-inference]:not(:checked)')
    box?.focus({preventScroll:true})
    box?.scrollIntoView({block:'center'})
  }
  useLayoutEffect(()=>{
    if(action?.kind==='author')sheet.current?.scrollIntoView({block:'start'})
  },[action,pendingOnly])
  // In the filtered list a checked row is removed. Keep keyboard focus in the review.
  useLayoutEffect(()=>{
    if(pendingOnly && document.activeElement===document.body)locatePending()
  },[pendingOnly,confirmed])
  const locked = busy || !!review || !!lens
  const hasDraft=!!input.draft.edits.length || !!input.text || !!input.draft.definitions?.length
  const editableReview=(action?.kind==='author' && mode==='author') || (action?.kind==='manuscript' && writing)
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
  function perspective(id:string){
    if(!id){setLens(undefined);return}
    void run(async()=>{
      const slice=await api.readAt({world:current.world,branch:current.branch,rev:current.rev,at:current.tick,perspective:id})
      setLens({id,slice})
      setDrawer(false)
      setSelected(undefined)
      choose('graph')
      chat.newTopic()
    })
  }
  function display(result: WorldView,approved=false,completed?:Idea) {
    remember(result)
    setView(result)
    showArchive(false)
    setSelected(undefined)
    setInput(newDraft())
    setManuscript(undefined)
    chat.reset(true,!approved,completed)
    setIdea(undefined)
    setDraftBranch(result.branch!=='canon'||result.heads.trial||result.tick!==result.timeline!.clock ? result.branch : 'trial')
    setReview(undefined)
    setMode('compose')
    setSuggestion(undefined)
    setLastMode(undefined)
  }
  function go(branch: Branch, rev?: string) {
    if (lens||writing||hasDraft)return
    if (view.branch===branch && view.rev===(rev ?? view.heads[branch]) && !error && !past) return
    void run(async()=>{
      const result=await api.read({world:view.world,branch,rev})
      if(past && rev && result.tick>=view.tick)
        display({...result,...await api.readAt({world:view.world,branch,rev,at:view.tick})})
      else display(result)
    })
  }
  function seek(at:number) {
    if(locked || at===view.tick || writing || hasDraft)return
    void run(async()=>{
      const slice=await api.readAt({world:view.world,branch:view.branch,rev:view.rev,at})
      display({...current,...slice})
    })
  }
  function useAsSource(text:string) {
    inline.park()
    setIdea(undefined)
    setManuscript(undefined)
    chat.fill(text,'extract')
    setMode('compose')
    setError('')
    editor.current?.scrollTo(0,0)
  }
  function preview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (mode==='compose' && !writing) return
    if(past && mode==='revise'){setError('修订档案会更正整份记录，请先回到本稿末端。');return}
    const form = new FormData(event.currentTarget)
    let raw:Action
    try { raw = mode in timeTools ? timelineAction(view,mode,form) : writing ? {kind:'manuscript',text:manuscript} :
      mode==='author' ? withEvidence(input) : command(view,mode,form)
    } catch(e){setError(diagnostic(e));return}
    const action:Action=past && (raw.kind==='add'||raw.kind==='link'||raw.kind==='remove'||raw.kind==='relation'||raw.kind==='relationEdit'||raw.kind==='author'||raw.kind==='act')
      ?{kind:'date',tick:view.tick,edit:raw}:raw
    if(action.kind==='date' && form.get('untilNote')){
      action.until={ref:String(form.get('untilNote')),index:Number(form.get('untilIndex'))}
    }
    const target = form.get('target') === 'trial' ? 'trial' : view.branch
    propose(action,target)
  }
  function propose(action:Action,target:Branch,source?:string) {
    inline.park()
    void run(async () => {
      const change={world:view.world,branch:target,rev:view.rev,action}
      const result=mode==='author' && input.draftId ?
        await window.singularity.agent.previewDraft({draftId:input.draftId,choices,change}):
        {action,proposal:await api.preview(change)}
      const {proposal}=result
      setConfirmed([])
      setPendingOnly(false)
      showArchive(false)
      choose('graph')
      setRecovery(null)
      setReview({target,action:result.action,proposal:source?{...proposal,impact:[source,...proposal.impact??[]]}:proposal})
    })
  }

  return <div className="app-shell local-world" data-platform={info.platform}>
    <header className="topbar">
      <div className="topbar-left ms-scope">
        <WorldSwitcher disabled={locked} open={()=>dialog.current?.showModal()}>{view.name}</WorldSwitcher>
        {lens?<button className="usage-link" onClick={()=>perspective('')}>返回作者视角</button>:
          <select aria-label="切换视角" className="local-perspective" disabled={locked||writing||mode!=='compose'} value="" onChange={e=>perspective(e.target.value)}>
            <option value="">作者客观</option>{current.nodes.map(n=><option value={n.id} key={n.id}>{n.name}所知</option>)}
          </select>}
      </div>
      <div className="topbar-divider"/>
      <div className="topbar-right ob-scope">
        {lens?<strong>角色所知 · 只读</strong>:<ViewTabs active={active} choose={choose}/>}
        <div className="topbar-right-controls">
          <span className={'cursor-pill mono is-' + (view.branch==='canon'?'canon':'trial')}>
            <span className={'status-dot ' + (view.branch==='canon'?'muted':'trial')}/>
            {lens?<span>{time(view.tick)}</span>:<span>{branchTitle(view,view.branch)} {version(view.rev)} · {time(view.tick)}{!atHead?' · 历史只读':past?' · 补史':''}</span>}
            <button className="tick-step-btn" aria-label="上一修订" disabled={locked || hasDraft || writing || !previous}
              onClick={() => previous && go(view.branch,previous)}>‹</button>
            <button className="tick-step-btn" aria-label="下一修订" disabled={locked || hasDraft || writing || !following}
              onClick={() => following && go(view.branch,following.rev)}>›</button>
          </span>
          <ToolbarControls drawer={drawer} onToggle={() => !lens && setDrawer(!drawer)}/>
        </div>
      </div>
    </header>
    <main className="workbench">
      <section className="manuscript-pane ms-scope" aria-label="编年手稿创作区">
        {lens?<div className="manuscript-feed">
          <h1 className="chronicle-title">{view.nodes.find(n=>n.id===lens.id)?.name}所知</h1>
          <p>仅显示此刻已记录的信念。未获知的事实保持未知。</p>
          <PrivateView view={view}/>
          {view.beliefs.map(b=><p key={b.id}>{view.nodes.find(n=>n.id===b.subject)?.name} · {t.model.predicates[b.key]?.label}　{displayValue(t,b.key,b.value)}</p>)}
        </div>:<><div className="manuscript-feed" key={(t.model.simulation?view.world:view.rev)+(review?'preview':'edit')}>
          <div className="manuscript-folio">
            <span className="mono">{time(view.tick)} · {branchTitle(view,view.branch)} {version(view.rev)}</span>
            <div className="folio-meta-actions">
              <HistoryPanel key={view.world+view.branch} scope={{world:view.world,branch:view.branch}}
                blocked={busy||chat.loading} onClear={()=>chat.reset(true)}
                onReuse={atHead && !locked && !writing && mode==='compose' && !chat.text ?
                  text=>{chat.newTopic();chat.fill(text,'auto')}:undefined}/>
              <span className="folio-dot" aria-hidden="true">·</span>
              {history.length>1 ? <button className="folio-archive-toggle" aria-expanded={archive} onClick={()=>showArchive(!archive)}>
                {archive?'收起已归档手稿 ▴':'已归档 '+(history.length-1)+' 篇 ▾'}</button> : <span>本地保存</span>}
            </div>
          </div>
          {archive && <div className="folio-history">{history.slice(1).map(r=>
            <button key={r.rev} className="proposal-committed-summary" disabled={locked} onClick={()=>go(view.branch,r.rev)}>
              <span>{describe(t,r.action)}</span><span className="mono">r{r.index} · {time(r.tick)}</span>
            </button>)}</div>}
          {recovery?.rev===view.rev && !locked && !writing && !input.draft.edits.length &&
            <button className="btn-ms btn-ms-ghost" onClick={()=>propose(recovery.action,recovery.branch)}>恢复待审提案</button>}
          <article className="turn-block">
            <h1 className="chronicle-title title-chronicle">{view.name}</h1>
            <p className="turn-narrative manuscript-text">{latest.action.kind==='author'||latest.action.kind==='note'?latest.action.text||describe(t,latest.action):savedManuscript ?? (past && !view.nodes.length?'这一刻尚无记载。':t.summary)}</p>
            {t.model.simulation && !review && atHead && !past && mode==='compose' &&
              <SimulationPanel view={view} connection={chat.connection} model={chat.model} review={proposal=>chat.fill('待审核的新行动 · '+proposal,'create')} display={result=>display(result,true)}
                disabled={busy||hasDraft||writing||!!overlay||!!chat.text} propose={propose}/>}
            {savedManuscript && atHead && !locked && manuscript===undefined && !chat.text && !input.draft.edits.length &&
              <button className="btn-ms btn-ms-ghost" onClick={()=>useAsSource(savedManuscript)}>用作整理原文</button>}
            {savedManuscript && !savedManuscript.startsWith(ruleHeading) && atHead && !locked && !writing && !past &&
              mode==='compose' && !!ideasFor(savedManuscript,'已存手稿').length &&
              <button className="btn-ms btn-ms-ghost" onClick={()=>chat.inspectManuscript(savedManuscript)}>查看纪事与规则建议</button>}
            {!review && latest.action.kind!=='create' && <details className="folio-entry">
              <summary className="proposal-committed-summary">
                <span className="flex-row"><span className="badge badge-ms-canon">已落墨</span>{describe(t,latest.action)}</span>
                <span className="mono">r{latest.index} ▾</span>
              </summary>
              <div>{latest.action.kind==='author' ? latest.action.draft.edits.map(({command:c,basis},i)=>
                <p key={i}>{c.op==='create'?'新增'+t.model.entityTypes[c.type]!.label+' · '+c.name:t.model.predicates[c.predicate]!.label}
                  {basis==='inferred'?' · 已确认推断':''}</p>) :
                <p>{latest.action.kind==='act'||latest.action.kind==='step'?view.events.filter(e=>e.tick===latest.tick).map(e=>t.model.eventTypes[e.type]!.label).join(' → '):'档案修订，不推进时间'}</p>}
              </div>
            </details>}
            {!review && view.beliefs.length>0 && <details className="folio-beliefs">
              <summary>角色信念 · {view.beliefs.length} 条</summary>
              {view.beliefs.map(b=><p key={b.id}>{view.nodes.find(n=>n.id===b.holder)?.name}认为
                {view.nodes.find(n=>n.id===b.subject)?.name} 的{t.model.predicates[b.key]!.label}为 {displayValue(t,b.key,b.value)}。</p>)}
            </details>}
          </article>
          {atHead && !review && mode==='compose' && !writing &&
            <Conversation record={n=>{openForm('note');setNote(n)}} view={view} chat={chat} openForm={form=>openForm(form.key,form)} canEdit={!input.draft.edits.length && !input.text}
              write={(text,ref)=>{inline.park();setEditingRef(ref);setManuscript(text);editor.current?.scrollTo(0,0)}}
              ready={draft=>{inline.park();setChoices({});setInput(draft);setMode('author');setLastMode('compose');editor.current?.scrollTo(0,0)}}/>}
          {atHead && !review && mode==='compose' && !writing &&
            <ConversationReview controller={inline} view={current} disabled={busy} onPark={chat.newTopic}/>}
          {atHead && history.length<=1 && !review && mode==='compose' && !writing && !hasDraft && !chat.turns.length && !inline.card && !archive && <div className="folio-starter" aria-label="创作灵感提示">
            <span className="folio-starter-label">可以这样开始</span>
            <div className="folio-starter-chips">
              {(view.template==='time-market'
                ? ['苏有 30 日寿命，是钟表行会的成员。', '设计一个国家', '让林向钟表行会支付 7 日']
                : view.template==='empty-world'
                  ? ['海国定都雾港，雾港靠潮汐贸易维生。', '记下帝国灭亡的纪事']
                  : ['补充一条新的角色设定或关系', '为当前世界撰写一段背景手稿']).map(sample =>
                <button type="button" key={sample} className="quick-prompt-chip" onClick={()=>chat.fill(sample,'auto')}>{sample}</button>
              )}
            </div>
          </div>}
          {atHead && !review && mode==='compose' && !writing && !hasDraft && <>
            {!!chat.ideas.length && <section className="conversation-review" aria-label="纪事与规则建议">
              <header className="cr-header">
                <div className="cr-header-main"><strong>可另行整理</strong><span className="badge badge-ms-neutral mono">{chat.ideas.length} 项</span></div>
                <span className="text-muted-ms" style={{fontSize:11.5}}>独立纪事与规则建议</span>
              </header>
              <div className="cr-body">
                {inline.card && <div className="cr-callout is-warn">请先确认或舍弃对话提案，再单独处理以下建议。</div>}
                {chat.ideas.map((item,i)=><section key={i} style={{display:'grid',gap:8}}>
                  <div className="source-quote">{item.origin} · {item.quote}</div>
                  <div className="model-note">{item.kind==='note'?'日期待定，不推算具体时刻。':'仅保存文字草案，不参与结算。'}</div>
                  <div className="model-actions">
                    <button type="button" className="btn-ms btn-ms-ghost" disabled={busy || !!inline.card} onClick={()=>{
                      if(item.kind==='note'){
                        openForm('note')
                        setNote({title:item.quote.slice(0,48),text:item.quote,tick:null})
                      }else{
                        setEditingRef(undefined)
                        setDraftBranch(view.branch)
                        setManuscript(ruleDraft(item))
                      }
                      setIdea(item)
                    }}>{item.kind==='note'?'拟定待定纪事':'起草规则'}</button>
                    <button type="button" className="usage-link" disabled={busy} onClick={()=>chat.dismissIdea(item)}>忽略</button>
                  </div>
                </section>)}
              </div>
            </section>}
            {!past && !inline.card && <GoalReview view={current} disabled={busy} propose={propose}/>}
            {!past && !inline.card && <DuplicateReview key={view.branch+view.rev} view={current} disabled={busy} propose={propose}/>}
          </>}
          {!atHead && mode!=='fork' && !review ? <button className="btn-ms btn-ms-primary" onClick={() => go(view.branch)}>返回分支最新版本</button>
          : review && next ? <div ref={sheet} className="proposal-sheet status-pending">
            <div className="proposal-header">
              <div className="flex-row"><span className="status-dot trial"/><strong className="proposal-title">{describe(t,review.action)} · {review.action.kind==='fork'?review.action.name:branchTitle(view,review.target)} · {time(review.action.kind==='date'?review.action.tick:review.action.kind==='note' && review.action.when.kind==='exact'?review.action.when.tick:review.proposal.tick)}</strong></div>
              <span className="badge badge-ms-trial">待定稿</span>
            </div>
            {review.action.kind==='note' && <div className="author-source">
              {review.action.when.kind==='exact'?time(review.action.when.tick):review.action.when.kind==='window'?
                time(review.action.when.from)+' 至 '+time(review.action.when.to)+' 前':
                review.action.when.kind==='unknown'?'时间待定':'参照已有条目'}
              {review.action.end!==null && ' — '+time(review.action.end)}
              <p>{review.action.text}</p></div>}
            {review.action.kind==='calendar' && <p>起点显示为 {review.action.calendar.name} {review.action.calendar.anchor} {review.action.calendar.unit}，每单位 {review.action.calendar.span} 刻。</p>}
            {review.action.kind==='define' && <DefinitionList items={review.action.definitions}/>}
            {action?.kind==='author' &&
              <DraftReview view={current} input={action} confirmed={confirmed} inferred={pendingOnly?remaining:inferred} pendingOnly={pendingOnly}
                onConfirm={list=>{
                  setConfirmed(list)
                  if(pendingOnly && list.length===inferred.length)setPendingOnly(false)
                }}/>}
            {!pendingOnly && review.proposal.impact?.map((line,i)=><div className="source-quote" key={i}>{line}</div>)}
            {pendingOnly ? null : review.action.kind==='manuscript' ? <>
              <p className="turn-narrative author-source">{review.action.text}</p>
              <p className="text-muted-ms">仅保存手稿，不改变图谱和世界时间。</p>
            </> : action?.kind==='author' ? <details className="evidence-fold">
              <summary>查看图谱差异 <span>展开 ▾</span></summary>
              <Changes view={{...view,...review.proposal.before}} review={review.proposal}/>
            </details> : <Changes view={{...view,...review.proposal.before}} review={review.proposal}/>}
          </div> : null}
        </div>
        {review && next && <footer className="review-footer" aria-label="定稿操作">
          {error && <div className="proposal-diagnostic" role="alert">{error}</div>}
          {inferred.length>0 && <div className="review-progress">
            <span role="status">{remaining.length
              ?'待确认 '+remaining.length+' / '+inferred.length
              :'已确认全部 '+inferred.length+' 项推断'}</span>
            {remaining.length>0 && <>
              <button className="review-filter" aria-pressed={pendingOnly}
                onClick={()=>setPendingOnly(!pendingOnly)}>只看待确认</button>
              <button className="review-locate" onClick={locatePending}>定位待确认</button>
            </>}
          </div>}
          <div className="proposal-actions">
            <button disabled={busy || remaining.length>0} className="btn-ms btn-ms-primary"
              onClick={() => run(async () => {
                const result=await api.accept({id:review.proposal.id,confirmed})
                display(result,false,review.action.kind==='note' || review.action.kind==='manuscript'?idea:undefined)
                if(review.action.kind==='date' && review.action.tick<result.tick){
                  const {world,branch,rev}=result
                  const slice=await api.readAt({world,branch,rev,at:review.action.tick})
                  display({...result,...slice})
                }
              })}>
              确认落墨至{review.action.kind==='fork'?review.action.name:branchTitle(view,review.target)}</button>
            <button disabled={busy} className="btn-ms btn-ms-ghost" onClick={() => run(async () => {
              await api.reject(review.proposal.id)
              setReview(undefined)
            })}>{editableReview?'返回修改':'舍弃'}</button>
            {editableReview && <button disabled={busy} className="btn-ms btn-ms-ghost" onClick={() => run(async () => {
              await api.reject(review.proposal.id)
              if (review.action.kind==='manuscript') {setManuscript(undefined);setIdea(undefined)}
              else setInput(newDraft())
              setLastMode(undefined)
              setReview(undefined)
            })}>舍弃</button>}
          </div>
        </footer>}
        {(atHead||mode==='fork') && !review && <form ref={editor} className={'manuscript-composer local-action'+(mode==='author'?' draft-form':'')} key={view.rev + view.branch}
          onKeyDown={e=>{
            if(e.key==='Enter' && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing && !busy) {
              e.preventDefault()
              if (mode==='compose' && !writing) editor.current?.querySelector<HTMLButtonElement>('[data-compose]')?.click()
              else editor.current?.querySelector<HTMLButtonElement>('[type=submit]')?.click()
            }
          }} onSubmit={preview}>
            {past && <div className="model-note">正在查看 {time(view.tick)} · 本稿已写至 {time(view.timeline!.clock)} <button type="button" className="usage-link" onClick={()=>go(view.branch)}>回到末端</button></div>}
            {mode==='compose' && hasDraft && !writing && <div className="model-note">
              有未提交的建档草稿，处理后可切换时间或分支。
              <button type="button" className="usage-link" onClick={()=>openForm('author')}>继续编辑</button>
              <button type="button" className="usage-link" onClick={()=>{setInput(newDraft());setError('')}}>舍弃草稿</button>
            </div>}
            {mode==='compose' && !writing ? <Composer view={view} chat={chat} openForm={openForm}/> : <>
            {mode!=='compose' && <div className="manual-heading">
              <button type="button" className="usage-link" disabled={busy} onClick={()=>openForm('compose')}>返回对话</button>
              <strong>{localForms(view).find(f=>f.key===mode)?.label}</strong>
            </div>}
            {writing && <div className="author-editor">
              <label>{idea?.kind==='rule'?'规则草案（仅文字）':'AI 创作手稿'}<textarea rows={6} required maxLength={8192} value={manuscript}
                onChange={e=>setManuscript(e.target.value)}/></label>
              <div className="model-note">保存手稿不改图谱。修改后将按新版本拆解。</div>
              <div className="model-actions">
                <button type="button" className="btn-ms btn-ms-ghost" disabled={!manuscript.trim() || !!input.draft.edits.length || !!chat.text}
                  title={chat.text?'输入框中有未发送的内容':''}
                  onClick={()=>editingRef?void run(async()=>{
                    const ref=await window.singularity.agent.editSource({...chat.queryFor(editingRef),text:manuscript})
                    setManuscript(undefined)
                    await chat.send(ref)
                  }):useAsSource(manuscript)}>{editingRef?'拆解此版实体':'用作整理原文'}</button>
                <button type="button" className="btn-ms btn-ms-ghost" onClick={()=>{setIdea(undefined);setManuscript(undefined)}}>舍弃并返回</button>
              </div>
            </div>}
            {mode==='author' && lastMode==='compose' && input.draft.edits.length>0 && <span className="text-muted-ms" role="status">已整理 {input.draft.edits.length} 条设定，请核对原文和推断。</span>}
            {mode==='author' && <DraftEditor view={view} input={input} change={setInput} choices={choices} chooseIdentity={setChoices}/>}
            <div className="local-fields">
              {mode in timeTools?<TimeFields seed={note} key={mode} view={view} mode={mode}/>:
              mode!=='author' && !writing && <ActionFields key={mode} view={view} mode={mode} suggestion={suggestion?.key===mode?suggestion:undefined}/>}
              {past && (mode==='author'||mode==='add') && <Lifetime key={mode} view={view}
                created={mode==='add'?[{index:0,name:'新实体'}]:input.draft.edits.flatMap(({command:c},index)=>
                  c.op==='create'?[{index,name:c.name||c.ref}]:[])}/>}
              {!(mode in timeTools) && <label>目标分支<select name="target" value={draftBranch}
                onChange={event=>setDraftBranch(event.target.value as Branch)}>
                {view.branch === 'canon' && <option value="canon">正史</option>}
                {view.branch.startsWith('trial-') && <option value={view.branch}>{branchTitle(view,view.branch)}</option>}
                {((view.branch==='canon' && !view.heads.trial) || view.branch === 'trial') && <option value="trial">{view.heads.trial ? '试演' : '新建试演分支'}</option>}
              </select></label>}
              {writing && <button type="submit" className="btn-ms btn-ms-primary" style={{alignSelf:'end',justifySelf:'end'}}
                disabled={busy || !manuscript.trim()}>预览手稿</button>}
            </div>
            {!writing && <div className="composer-footer"><span className="composer-billing">本地预览 · 不消耗额度</span>
              <button type="submit" className="btn-ms btn-ms-primary" disabled={busy || (mode==='author' && !input.draft.edits.length)}>预览变更</button>
            </div>}
            </>}
          {error && <div className="proposal-diagnostic" role="alert">{error}
            {error.startsWith('E_STALE') && <button className="btn-ms btn-ms-ghost" onClick={() => go(view.branch)}>刷新</button>}</div>}
        </form>}</> }
      </section>
      <SplitHandle/>
      <section className="observatory-pane ob-scope">
        <div className="observatory-body">
          {active==='graph' ? <Graph key={view.rev} view={graphView} preview={review?.proposal??overlay} selected={drawer ? selected : undefined}
            drawer={drawer} inspect={lens?()=>{}:inspect} edit={locked || !!overlay || !atHead ? undefined : editOnCanvas}/>
            : <Subview adopt={atHead && view.branch==='canon' && !past && !locked && !writing && !hasDraft?
                (a,source)=>propose(a,'canon',source):undefined} seek={seek} active={active} view={graphView} preview={review?.proposal??overlay} inspect={inspect}/>}
          {drawer && !lens && <EventLog view={graphView} preview={review?.proposal??overlay} selected={selected} close={() => setDrawer(false)}/>}
        </div>
        {!lens && <Ruler view={view} timeSource={current} seek={seek} canEdit={atHead} open={openForm} locked={locked || writing || hasDraft} go={go}/>}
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

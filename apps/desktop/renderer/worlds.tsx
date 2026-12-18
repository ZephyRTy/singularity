import { useRef, useState, type FormEvent } from 'react'
import type { Action, Branch, Proposal, RuntimeInfo, WorldView } from '@singularity/contracts'
import { inputs, templates, intents, templateFor } from '../../../packages/templates/src'
import { Graph, Changes, EventLog, describe, displayValue, orderedNodes } from './projection'
import { Brand, SplitHandle, ToolbarControls } from './chrome'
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
    E_INPUT: '请检查名称和数值，数量必须是非负安全整数。',
    E_ACCESS: '当前模板不允许直接执行该操作。',
    E_UNKNOWN: '武器信息缺失，无法判定保护条件。请核实本次行动的武器。',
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

export function LocalLibrary({ worlds, current }: {
  worlds: Awaited<ReturnType<typeof api.list>>, current?: WorldView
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
        location.reload()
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
      <strong>本地世界 · SQLite</strong>
      <button className="btn-ob btn-ob-ghost" disabled={busy} onClick={() => open(api.importArchive)}>导入为副本…</button>
    </div>
    {worlds.length>0 && <div className="stored-worlds">{worlds.map(w => <button className="world-item" key={w.id} disabled={busy}
      onClick={() => open(() => api.read({ world:w.id, branch:'canon' }))}>
      <strong>{w.name} · {templateFor(w.template).name}</strong><span className="mono">{w.id.slice(0,8)}　打开正史 →</span>
    </button>)}</div>}
    <form onSubmit={create}>
      <strong>新建本地世界</strong>
      <div className="local-templates" role="group" aria-label="选择世界模板">
        {templates.map(item => <button type="button" key={item.key} data-template={item.key}
          className="template-item" aria-pressed={key===item.key} onClick={() => setKey(item.key)}>
          <strong>{item.name}</strong><span>{item.defaultTickUnit} · {Object.values(item.model.entityTypes).map(e=>e.label).join(' / ')}</span>
          <span className="mono">WDL {item.model.wdlVersion} · {intents(item).map(([,a])=>a.operator).join(' / ') || '手动建档'}</span>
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
      <span className="text-muted-ob">明文包含模板、初始档案、信念和已提交历史。未确认的提案不导出。</span>
      <button className="btn-ob btn-ob-ghost" onClick={() => {
        localStorage.removeItem(lastWorld)
        location.reload()
      }}>返回演示工作台</button>
    </>}
    {message && <div role="status">{message}</div>}
  </section>
}

function modes(view:WorldView) {
  const t = templateFor(view.template)
  const list = intents(t).map(([key,spec]) => ({key,label:spec.label}))
  if (t.authoring) {
    list.push({key:'add',label:'新增实体'})
    if (view.nodes.length > 1) list.push({key:'link',label:'建立关联'})
  }
  if (view.nodes.length) list.push({key:'revise',label:'修订档案'})
  return list
}

function command(view:WorldView, mode:string, data:FormData):Action {
  const get = (name:string) => String(data.get(name))
  if (mode === 'revise') return {
    kind:mode, names:Object.fromEntries(view.nodes.map(n=>[n.id,get(n.id)])),
    beliefs:Object.fromEntries(view.beliefs.map(b=>[b.id,Number(get(b.id))]))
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

function ActionFields({view,mode}:{view:WorldView,mode:string}) {
  const t = templateFor(view.template)
  if (mode === 'revise') return <>
    {view.nodes.map(n => <label key={n.id}>{t.model.entityTypes[n.type]!.label} · {n.name}
      <input name={n.id} required maxLength={48} defaultValue={n.name}/>
    </label>)}
    {view.beliefs.map(b => <label key={b.id}>信念 · {t.model.predicates[b.key]!.label}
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
        <select name={key} required defaultValue={options[key==='to'?1:0]?.id}>
          {options.map(n=><option value={n.id} key={n.id}>{n.name} · {n.id.slice(0,8)}</option>)}
        </select>
      </label>
    })}
    {Object.entries(event.fields).map(([key,spec])=><label key={key}>数量（{spec.unit}）
      <input name={key} type="number" min={spec.minimum} required defaultValue={t.amounts?.[mode] ?? 1}/>
    </label>)}
    {choice && <label>{choice.label}<select name="option">{choice.options.map((o,i)=>
      <option key={i} value={i}>{o.label}</option>)}</select></label>}
  </>
}

export function LocalWorkbench({ initial, info, worlds }: {
  initial: WorldView, info: RuntimeInfo, worlds: Awaited<ReturnType<typeof api.list>>
}) {
  const [view, setView] = useState(initial)
  const [review, setReview] = useState<{ proposal: Proposal, target: Branch, action: Action }>()
  const t = templateFor(view.template)
  const [mode, setMode] = useState(modes(initial)[0]!.key)
  const time = (tick:number) => '第 ' + tick + ' ' + t.defaultTickUnit
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const [drawer, setDrawer] = useState(true)
  const [selected, setSelected] = useState<string>()
  const [tracks, setTracks] = useState(true)
  const atHead = view.heads[view.branch] === view.rev
  const version = (rev: string) => 'r' + view.history.findIndex(r => r.rev === rev)
  const next = review?.proposal.next

  const locked = busy || !!review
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
    setReview(undefined)
    setMode(modes(result)[0]!.key)
  }
  function go(branch: Branch, rev?: string) {
    void run(async () => display(await api.read({ world:view.world, branch, rev })))
  }
  function preview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const action = command(view,mode,form)
    const target = form.get('target') === 'trial' ? 'trial' : view.branch
    void run(async () => {
      const proposal = await api.preview({ world:view.world, branch:target, rev:view.rev, action })
      setReview({ target, proposal, action })
    })
  }

  return <div className="app-shell local-world" data-platform={info.platform}>
    <header className="topbar">
      <div className="topbar-left ms-scope">
        <Brand/>
        <button className="world-switcher-btn" aria-haspopup="dialog" aria-label="世界库与归档" disabled={busy || !!review} onClick={() => dialog.current?.showModal()}>
          <span id="active-world-name">{view.name}</span>⌄
        </button>
      </div>
      <div className="topbar-divider"/>
      <div className="topbar-right ob-scope">
        <nav className="view-tabs" role="tablist" aria-label="切换分支" onKeyDown={event => {
          if (locked || !view.heads.trial || !['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return
          event.preventDefault()
          const trial = event.key === 'End' || (event.key !== 'Home' && view.branch === 'canon')
          event.currentTarget.querySelectorAll('button')[trial ? 1 : 0]?.focus()
          go(trial ? 'trial' : 'canon')
        }}>
          {(['canon','trial'] as const).map(b => <button className="view-tab" role="tab" key={b} tabIndex={view.branch === b ? 0 : -1}
            disabled={!!review || !view.heads[b]} aria-disabled={locked || !view.heads[b]} aria-selected={b === view.branch}
            onClick={() => go(b)}>{branchName[b]} {view.heads[b] && version(view.heads[b]!)}</button>)}
        </nav>
        <div className="topbar-right-controls">
          <span className={'cursor-pill mono is-' + view.branch}>
            <span className={'status-dot ' + view.branch}/>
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
      <section className="manuscript-pane ms-scope">
        <div className="manuscript-header">
          <strong>{t.name} · WDL {t.model.wdlVersion}</strong>
          <span className="text-muted-ms">作者客观视角</span>
        </div>
        <div className="manuscript-feed">
          <article className="turn-block">
            <span className="turn-meta mono">{version(view.rev)}　/　{branchName[view.branch]}</span>
            <h1 className="title-chronicle">{view.name} · {time(view.tick)}</h1>
            <p className="turn-narrative">{t.summary}</p>
            {view.beliefs.map(b=><div className="source-quote" key={b.id}>
              <div className="source-quote-ref is-belief">角色信念 · {view.nodes.find(n=>n.id===b.holder)?.name}</div>
              {view.nodes.find(n=>n.id===b.subject)?.name} 的{t.model.predicates[b.key]!.label}为 {displayValue(t,b.key,b.value)}。
            </div>)}
          </article>
          {!atHead ? <button className="btn-ms btn-ms-primary" onClick={() => go(view.branch)}>返回分支最新版本</button>
          : review && next ? <div className="proposal-sheet status-pending">
            <div className="proposal-header"><strong>待审 · {describe(t,review.action)} · {branchName[review.target]} · {time(review.proposal.tick)}</strong></div>
            <Changes view={view} review={review.proposal}/>
            <div className="proposal-actions">
              <button disabled={busy} className={`btn-ms ${review.target === 'trial' ? 'btn-ms-amber' : 'btn-ms-primary'}`}
                onClick={() => run(async () => display(await api.accept(review.proposal.id)))}>
                确认提交至{branchName[review.target]}</button>
              <button disabled={busy} className="btn-ms btn-ms-ghost" onClick={() => run(async () => {
                await api.reject(review.proposal.id)
                setReview(undefined)
              })}>拒绝</button>
            </div>
          </div> : <form className="local-action" key={view.rev + view.branch} onSubmit={preview}>
            <div className="composer-modes">
              {modes(view).map(item=><button key={item.key} type="button"
                className={'composer-mode-btn ' + (mode===item.key?'active':'')}
                onClick={()=>{setError('');setMode(item.key)}}>{item.label}</button>)}
            </div>
            <div className="local-fields">
              <ActionFields key={mode} view={view} mode={mode}/>
              <label>目标分支<select name="target" defaultValue={view.heads.trial ? view.branch : 'trial'}>
                {view.branch === 'canon' && <option value="canon">正史</option>}
                {(!view.heads.trial || view.branch === 'trial') && <option value="trial">{view.heads.trial ? '试演' : '新建试演分支'}</option>}
              </select></label>
            </div>
            <button className="btn-ms btn-ms-primary" disabled={busy}>预览变更</button>
          </form>}
          {error && <div className="proposal-diagnostic" role="alert">{error}
            <button className="btn-ms btn-ms-ghost" onClick={() => go(view.branch)}>刷新</button></div>}
        </div>
      </section>
      <SplitHandle/>
      <section className="observatory-pane ob-scope">
        <div className="observatory-body">
          <Graph view={view} preview={review?.proposal} selected={drawer ? selected : undefined}
            inspect={id => { setSelected(id); setDrawer(true) }}/>
          {drawer && <EventLog view={view} preview={review?.proposal} selected={selected} close={() => setDrawer(false)}/>}
        </div>
        <div className={'bottom-timeline' + (tracks ? '' : ' collapsed')}>
          <div className="timeline-ribbon-top">
            <strong className="timeline-ribbon-title">双轨因果时间轴
              <span className="text-muted-ob">{tracks ? '选择修订回看历史' : branchName[view.branch]+' '+version(view.rev)}</span>
            </strong>
            <button className="icon-btn-dark" aria-expanded={tracks} aria-label={tracks ? '收起时间轴' : '展开时间轴'}
              onClick={() => setTracks(!tracks)}>{tracks ? '▾' : '▴'}</button>
          </div>
          {tracks && (['canon','trial'] as const).map(b => <div key={b} className={'local-track '+b}>
            <span className="mono">{branchName[b]} {view.heads[b] && version(view.heads[b]!)}</span>
            <div className="local-revisions">
              {!view.heads[b] && <span className="text-muted-ob">首次确认试演后创建</span>}
              {view.history.map((r,i) => r.branch === b && <button key={r.rev}
                className={'track-node-btn' + (view.rev === r.rev ? ' active-'+b : '')}
                aria-pressed={view.rev === r.rev} disabled={locked} onClick={() => go(b, r.rev)}>
                <span className="track-node-dot"/>r{i} · {time(r.tick)} · {describe(t,r.action)}
              </button>)}
            </div>
          </div>)}
        </div>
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

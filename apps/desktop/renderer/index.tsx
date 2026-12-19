import { Connections, useConnection } from './agent'
import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import type { DesktopAPI, RuntimeInfo, WorldView } from '@singularity/contracts'
import { TEMPLATES } from '../../../prototype/data.js'
import '../../../prototype/styles.css'
import './desktop.css'
import { LocalLibrary, LocalWorkbench, resume } from './worlds'
import { THEME_ORDER, readStoredTheme, setAppTheme, useTheme } from './theme'

import { WorldSwitcher, ToolbarControls, SplitHandle } from './chrome'

declare global {
  interface Window { singularity: DesktopAPI }
}

function Toolbar() {
  return <header className="topbar">
    <div className="topbar-left ms-scope">
      <WorldSwitcher/>
      <div className="perspective-group" id="perspective-switcher" role="group" aria-label="认知视角"/>
    </div>
    <div className="topbar-divider" />
    <div className="topbar-right ob-scope">
      <nav className="view-tabs" id="view-tabs" role="tablist" aria-label="观测台视图"/>
      <div className="topbar-right-controls">
        <div className="cursor-pill" id="cursor-pill" />
        <ToolbarControls/>
      </div>
    </div>
  </header>
}

function Manuscript({ mac, compose, toggle }: { mac:boolean, compose:boolean, toggle?:()=>void }) {
  return <section className="manuscript-pane ms-scope" aria-label="编年手稿创作区">
    <div className="manuscript-feed" id="manuscript-feed" role="log" aria-live="polite"/>
    <div className="manuscript-composer">
      {toggle && <div className="demo-mode">
        <span>{compose?'演示世界 · 仅带入原文，暂不发送':'演示预览不会调用 AI。'}</span>
        <button type="button" className="usage-link" onClick={toggle}>{compose?'切回演示':'进入创作'}</button>
      </div>}
      <div hidden={compose}><div className="quick-prompts hidden" id="quick-prompts"/></div>
      <form className="composer-open" id="composer-form" data-compose-local={compose || undefined}>
        <textarea id="composer-input" className="composer-textarea" rows={2} aria-label="输入世界设定" maxLength={8192}
          placeholder={compose?'写下世界设定，下一步选择或创建本地世界…':`继续书写世界设定，或假设试演（${mac ? '⌘' : 'Ctrl'}+Enter）`}/>
        <div className="composer-footer">
          {compose && <span className="composer-billing">下一步选择本地世界</span>}
          <div hidden={compose} className={compose?undefined:'composer-modes-wrap'}>
            <span className="composer-billing">演示预览</span>
            <button type="button" className="composer-prompt-toggle" id="btn-toggle-prompts" aria-expanded="false">· 示例 ▾</button>
          </div>
          <button type="submit" id="btn-send" className={compose?'btn-ms btn-ms-primary':'composer-send-btn'}
            aria-label={compose?'进入创作':'生成提案'} title={compose?'选择本地世界':'生成提案'}>
            {compose?'进入创作 →':<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M8 12.5V3.5M8 3.5L4.25 7.25M8 3.5L11.75 7.25" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>}
          </button>
        </div>
      </form>
    </div>
  </section>
}

function Observatory() {
  return <section className="observatory-pane ob-scope" aria-label="世界引擎观测台">
    <div id="perspective-banner-slot"/>
    <div className="observatory-body">
      <div className="observatory-stage" id="observatory-stage"/>
      <aside className="provenance-drawer collapsed" id="provenance-drawer" aria-label="事实溯源与属性检查"/>
    </div>
    <div className="bottom-timeline collapsed" id="bottom-timeline" aria-label="双轨因果时间轴"/>
  </section>
}

type LibraryProps = { worlds: Awaited<ReturnType<DesktopAPI['worlds']['list']>>, onOpen?:(view:WorldView)=>void }
function Library({ worlds, onOpen }: LibraryProps) {
  return <dialog className="sg-dialog ob-scope" id="dialog-worlds" aria-labelledby="library-title">
    <div className="dialog-head">
      <div>
        <h2 className="dialog-title" id="library-title">{onOpen?'选择本地世界':'世界库与模板'}</h2>
        {onOpen && <div className="text-muted-ob">打开或创建世界后可继续编辑原文，点击「发送」才会调用 AI。</div>}
        <div className="text-muted-ob">选择本地世界后将离开演示，未保存的演示内容会重置。</div>
      </div>
      <button className="icon-btn-dark" data-close-dialog aria-label="关闭世界库">✕</button>
    </div>
    <div className="dialog-body" id="dialog-worlds-body">
      {!worlds.length && <div className="flex-between"><strong>创造新世界</strong>
        <button className="btn-ob btn-ob-ghost" data-close-dialog>探索示例</button></div>}
      <LocalLibrary worlds={worlds} onOpen={onOpen}/>
      <strong>演示模板 · 修改不保存</strong>
      <div className="dialog-grid">
        {TEMPLATES.map(template => <button key={template.key} className="template-item" data-switch-world={template.key}>
          <div className="flex-between">
            <strong>{template.name}</strong>
            <span className="badge badge-ob-neutral mono">WDL {template.wdlVersion}</span>
          </div>
          <div className="text-muted-ob">{template.summary}</div>
          <div className="mono">单位 · {template.tickUnit}　{template.actions.join(' / ')}</div>
        </button>)}
      </div>
    </div>
  </dialog>
}

function Settings({ info }: { info: RuntimeInfo }) {
  const theme = useTheme()
  const [actors, setActors] = useState(4)
  const [steps, setSteps] = useState(10)
  const [attempts, setAttempts] = useState(2)
  const fields = [
    { label: '角色数', value: actors, update: setActors },
    { label: '步数', value: steps, update: setSteps },
    { label: '每次规划最多请求', value: attempts, update: setAttempts }
  ]
  return <dialog className="sg-dialog ob-scope" id="dialog-settings" aria-labelledby="settings-title"
    onClose={event=>{const key=event.currentTarget.querySelector<HTMLInputElement>('input[name=key]');if (key) key.value=''}}
    onClick={event => { if (event.target === event.currentTarget) event.currentTarget.close() }}>
    <div className="dialog-head">
      <div>
        <h2 className="dialog-title" id="settings-title">外观、AI 连接与推演预算</h2>
        <div className="text-muted-ob">Singularity {info.version} · {info.packaged ? '桌面版' : '开发版'} · 本地工作台</div>
      </div>
      <button className="icon-btn-dark" onClick={event => event.currentTarget.closest('dialog')?.close()} aria-label="关闭设置">✕</button>
    </div>
    <div className="dialog-body" id="dialog-settings-body">
      <div className="flex-between">
        <strong>界面主题</strong>
        <div className="theme-switcher" role="group" aria-label="界面主题切换">
          {THEME_ORDER.map(choice => <button type="button" key={choice}
            className={`theme-opt-btn ${theme === choice ? 'active' : ''}`}
            data-theme-choice={choice} aria-pressed={theme === choice}
            onClick={() => setAppTheme(choice)}>
            {choice === 'light' ? '浅色 · 稿纸制图' : choice === 'dark' ? '深色 · 午夜星图' : '双面 · 经典对比'}
          </button>)}
        </div>
      </div>
      <Connections/>
      <div className="flex-between">
        <strong>角色规划请求上界估算</strong>
        <output className="mono" aria-live="polite">{actors * steps * attempts} 次</output>
      </div>
      <div className="budget-fields">{fields.map(field =>
        <label key={field.label}>{field.label}
          <input className="ob-select mono" type="number" min={1} max={1000} value={field.value || ''}
            onChange={event => field.update(Math.min(1000, Math.max(0, Math.floor(Number(event.target.value)))))}
            onBlur={() => field.update(field.value || 1)} />
        </label>)}</div>
    </div>
  </dialog>
}

function Workbench({ info, worlds, onOpen }: { info: RuntimeInfo } & LibraryProps) {
  const connection=useConnection()
  const [preview,setPreview]=useState('')
  const compose=connection.kind!=='offline' && connection.id!==preview
  return <>
    <div className="app-shell" id="app" data-platform={info.platform}>
      <Toolbar/>
      <main className="workbench">
        <Manuscript mac={info.platform === 'darwin'} compose={compose}
          toggle={connection.kind==='offline'?undefined:()=>setPreview(compose?connection.id:'')}/>
        <SplitHandle/>
        <Observatory/>
      </main>
    </div>
    <Library worlds={worlds} onOpen={compose?onOpen:undefined}/>
    <Settings info={info}/>
    <div className="toast-stack" id="toast-stack" role="status" aria-live="polite"/>
  </>
}

const root = createRoot(document.getElementById('root')!)
async function bootstrap() {
  setAppTheme(readStoredTheme())
  const info = await window.singularity.describe()
  const worlds = await window.singularity.worlds.list()
  const initial = await resume(worlds)
  if (initial) {
    root.render(<><LocalWorkbench initial={initial} info={info} worlds={worlds}/><Settings info={info}/></>)
    return
  }
  function openForCompose(view:WorldView) {
    // Keep the unsubmitted manuscript in memory across the demo → local transition.
    const text=document.querySelector<HTMLTextAreaElement>('#composer-input')!.value
    const library=worlds.some(w=>w.id===view.world) ? worlds :
      [{id:view.world,name:view.name,template:view.template},...worlds]
    demo.disposePreview()
    root.render(<><LocalWorkbench initial={view} info={info} worlds={library} composeText={text}/><Settings info={info}/></>)
  }
  flushSync(() => root.render(<Workbench info={info} worlds={worlds} onOpen={openForCompose}/>))
  // The prototype controller binds to the mounted view slots once per window.
  const demo=await import('../../../prototype/app.js')
  if(!worlds.length && !localStorage.getItem('singularity.intro')){
    document.querySelector<HTMLDialogElement>('#dialog-worlds')?.showModal()
    localStorage.setItem('singularity.intro','1')
  }
}

bootstrap().catch(error => {
  console.error(error)
  root.render(<main className="startup-error" role="alert">
    工作台启动失败，请重新打开应用。<button onClick={() => location.reload()}>重试</button>
  </main>)
})

import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import type { DesktopAPI, RuntimeInfo } from '@singularity/contracts'
import { TEMPLATES } from '../../../prototype/data.js'
import '../../../prototype/styles.css'
import './desktop.css'
import { LocalLibrary, LocalWorkbench, resume } from './worlds'
import { THEME_ORDER, readStoredTheme, setAppTheme, useTheme } from './theme'

import { Brand, ToolbarControls, SplitHandle } from './chrome'

declare global {
  interface Window { singularity: DesktopAPI }
}

function Toolbar() {
  return <header className="topbar">
    <div className="topbar-left ms-scope">
      <div className="topbar-brand-group">
        <Brand/>
        <button className="world-switcher-btn" id="btn-worlds" aria-haspopup="dialog">
          <span id="active-world-name" />⌄
        </button>
      </div>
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

function Manuscript({ mac }: { mac: boolean }) {
  return <section className="manuscript-pane ms-scope" aria-label="编年手稿创作区">
    <div className="manuscript-header">
      <div>
        <strong id="ms-world-subtitle" />
        <div className="text-muted-ms mono" id="ms-cursor-meta"/>
      </div>
      <button className="btn-ms btn-ms-ghost" onClick={() => document.getElementById('btn-worlds')?.click()}>本地世界</button>
      <button className="btn-ms btn-ms-ghost" id="btn-new-entity-quick">+ 手动建档</button>
    </div>
    <div className="manuscript-feed" id="manuscript-feed" role="log" aria-live="polite"/>
    <div className="manuscript-composer">
      <div className="quick-prompts" id="quick-prompts"/>
      <form className="composer-box" id="composer-form">
        <textarea id="composer-input" className="composer-textarea" rows={2} aria-label="输入世界设定"
          placeholder={`输入世界设定、角色行动或假设试演（${mac ? '⌘' : 'Ctrl'}+Enter 发送）…`}/>
        <div className="composer-footer">
          <div className="composer-modes" id="composer-modes" role="group" aria-label="创作模式">
            <button type="button" className="composer-mode-btn active" data-mode="author">创作建档</button>
            <button type="button" className="composer-mode-btn" data-mode="simulate">分叉试演</button>
            <button type="button" className="composer-mode-btn" data-mode="rule">规则草案</button>
          </div>
          <div className="flex-row">
            <span className="composer-billing" id="composer-billing">演示数据 · 不保存</span>
            <button type="submit" className="btn-ms btn-ms-primary" id="btn-send">生成提案</button>
          </div>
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
      <aside className="provenance-drawer" id="provenance-drawer" aria-label="事实溯源与属性检查"/>
    </div>
    <div className="bottom-timeline" id="bottom-timeline" aria-label="双轨因果时间轴"/>
  </section>
}

type LibraryProps = { worlds: Awaited<ReturnType<DesktopAPI['worlds']['list']>> }
function Library({ worlds }: LibraryProps) {
  return <dialog className="sg-dialog ob-scope" id="dialog-worlds" aria-labelledby="library-title">
    <div className="dialog-head">
      <div>
        <h2 className="dialog-title" id="library-title">世界库与模板</h2>
        <div className="text-muted-ob">选择本地世界后将离开演示，未保存的演示内容会重置。</div>
      </div>
      <button className="icon-btn-dark" data-close-dialog aria-label="关闭世界库">✕</button>
    </div>
    <div className="dialog-body" id="dialog-worlds-body">
      <LocalLibrary worlds={worlds}/>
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
    onClick={event => { if (event.target === event.currentTarget) event.currentTarget.close() }}>
    <div className="dialog-head">
      <div>
        <h2 className="dialog-title" id="settings-title">外观、AI 连接与推演预算</h2>
        <div className="text-muted-ob">Singularity {info.version} · {info.packaged ? '桌面版' : '开发版'} · 离线预览</div>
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
            {choice === 'light' ? '浅色 · 冷灰制图' : choice === 'dark' ? '深色 · 午夜星图' : '双面 · 经典对比'}
          </button>)}
        </div>
      </div>
      <p>当前为离线模式。建档、图谱查询、行动结算和归档均在本机完成，不消耗订阅额度。</p>
      <div>{['Google Antigravity · agy', 'ChatGPT 官方订阅', 'OpenAI API / 兼容网关'].map(label =>
        <div className="kv-row" key={label}><span>{label}</span><span className="text-muted-ob">尚未接入</span></div>)}</div>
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

function Workbench({ info, worlds }: { info: RuntimeInfo } & LibraryProps) {
  return <>
    <div className="app-shell" id="app" data-platform={info.platform}>
      <Toolbar/>
      <main className="workbench">
        <Manuscript mac={info.platform === 'darwin'}/>
        <SplitHandle/>
        <Observatory/>
      </main>
    </div>
    <Library worlds={worlds}/>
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
  flushSync(() => root.render(<Workbench info={info} worlds={worlds}/>))
  // The prototype controller binds to the mounted view slots once per window.
  await import('../../../prototype/app.js')
}

bootstrap().catch(error => {
  console.error(error)
  root.render(<main className="startup-error" role="alert">
    工作台启动失败，请重新打开应用。<button onClick={() => location.reload()}>重试</button>
  </main>)
})

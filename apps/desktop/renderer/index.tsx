import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import type { DesktopAPI, RuntimeInfo } from '@singularity/contracts'
import { TEMPLATES } from '../../../prototype/data.js'
import '../../../prototype/styles.css'
import './desktop.css'
import { LocalLibrary, LocalWorkbench, resume } from './worlds'

declare global {
  interface Window { singularity: DesktopAPI }
}

function Toolbar() {
  return <header className="topbar">
    <div className="topbar-left ms-scope">
      <div className="topbar-brand-group">
        <span className="brand-mark" title="Singularity">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.6" opacity=".45"/>
            <circle cx="12" cy="12" r="3.4" fill="currentColor"/>
            <path d="M12 2.5V6M12 18V21.5M2.5 12H6M18 12H21.5" stroke="currentColor" strokeWidth="1.5"/>
          </svg>
          <span>Singularity</span>
        </span>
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
        <button className="provider-pill" id="btn-settings" aria-haspopup="dialog">
          <span id="provider-dot" className="status-dot muted" />
          <span id="provider-label">离线预览</span>
        </button>
        <button className="icon-btn-dark" id="btn-toggle-drawer" aria-label="切换溯源抽屉" title="切换溯源抽屉">
          <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.35">
            <rect x="1.75" y="2.25" width="12.5" height="11.5" rx="2"/>
            <path d="M10.25 2.5V13.5"/>
          </svg>
        </button>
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
      <button className="btn-ms btn-ms-primary" onClick={() => document.getElementById('btn-worlds')?.click()}>本地世界</button>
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
  const [actors, setActors] = useState(4)
  const [steps, setSteps] = useState(10)
  const [attempts, setAttempts] = useState(2)
  const fields = [
    { label: '角色数', value: actors, update: setActors },
    { label: '步数', value: steps, update: setSteps },
    { label: '每次规划最多请求', value: attempts, update: setAttempts }
  ]
  return <dialog className="sg-dialog ob-scope" id="dialog-settings" aria-labelledby="settings-title">
    <div className="dialog-head">
      <div>
        <h2 className="dialog-title" id="settings-title">AI 连接与推演预算</h2>
        <div className="text-muted-ob">Singularity {info.version} · {info.packaged ? '桌面版' : '开发版'} · 离线预览</div>
      </div>
      <button className="icon-btn-dark" data-close-dialog aria-label="关闭设置">✕</button>
    </div>
    <div className="dialog-body" id="dialog-settings-body">
      <p>当前使用内置示例生成提案，不发送网络请求，也不消耗订阅额度。</p>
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
        <div className="split-resizer" id="split-resizer" role="separator" tabIndex={0}
          aria-orientation="vertical" aria-label="调整左右工作区宽度" aria-valuemin={340} aria-valuemax={540}/>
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
  const info = await window.singularity.describe()
  const worlds = await window.singularity.worlds.list()
  const initial = await resume(worlds)
  if (initial) {
    root.render(<LocalWorkbench initial={initial} info={info} worlds={worlds}/>)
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

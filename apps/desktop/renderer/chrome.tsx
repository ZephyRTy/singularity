import { useConnection } from './agent'
import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { bindSplit } from '../../../prototype/workbench.js'
import { ThemeCycleButton } from './theme'

export function SplitHandle() {
  const handle = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => bindSplit(handle.current!), [])
  return <div className="split-resizer" ref={handle} id="split-resizer" role="separator" tabIndex={0}
    aria-orientation="vertical" aria-label="调整左右工作区宽度"/>
}

export function WorldSwitcher({children,disabled,open}:{children?:ReactNode,disabled?:boolean,open?:()=>void}) {
  return <div className="topbar-brand-group">
    <button type="button" className="world-switcher-btn" id="btn-worlds" aria-haspopup="dialog"
      title="切换世界、模板与本地归档" aria-label="世界库与归档" disabled={disabled} onClick={open}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true" className="brand-glyph">
        <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.6" strokeOpacity=".42"/>
        <circle cx="12" cy="12" r="3.2" fill="currentColor"/>
        <path d="M12 2.5V5.5M12 18.5V21.5M2.5 12H5.5M18.5 12H21.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
      </svg>
      <span id="active-world-name">{children}</span>
      <svg width="11" height="11" viewBox="0 0 16 16" fill="none" aria-hidden="true" className="chevron-muted">
        <path d="M4.5 6.5L8 10L11.5 6.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
      </svg>
    </button>
  </div>
}

export function ToolbarControls({drawer, onToggle}: {drawer?:boolean, onToggle?:()=>void}) {
  const provider=useConnection().kind
  return <>
    <button className="provider-pill" id="btn-settings" aria-haspopup="dialog" title="外观、AI 连接与推演预算"
      onClick={() => document.querySelector<HTMLDialogElement>('#dialog-settings')?.showModal()}>
      <span id="provider-dot" className={provider!=='offline' && onToggle ? 'status-dot canon' : 'status-dot muted'} />
      <span id="provider-label">{onToggle ? {offline:'本地保存',api:'API',chatgpt:'ChatGPT',agy:'agy'}[provider] : '离线预览'}</span>
    </button>
    <ThemeCycleButton/>
    <button className={'icon-btn-dark' + (drawer ? ' active' : '')} id="btn-toggle-drawer"
      onClick={onToggle} aria-pressed={drawer} aria-controls="provenance-drawer" aria-label="切换溯源抽屉" title="切换溯源抽屉">
      <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.35">
        <rect x="1.75" y="2.25" width="12.5" height="11.5" rx="2"/>
        <path d="M10.25 2.5V13.5"/>
      </svg>
    </button>
  </>
}

import { useLayoutEffect, useRef } from 'react'
import { bindSplit } from '../../../prototype/workbench.js'
import { ThemeCycleButton } from './theme'

export function SplitHandle() {
  const handle = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => bindSplit(handle.current!), [])
  return <div className="split-resizer" ref={handle} id="split-resizer" role="separator" tabIndex={0}
    aria-orientation="vertical" aria-label="调整左右工作区宽度"/>
}

export function Brand() {
  return <span className="brand-mark" title="Singularity">
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.6" opacity=".45"/>
      <circle cx="12" cy="12" r="3.4" fill="currentColor"/>
      <path d="M12 2.5V6M12 18V21.5M2.5 12H6M18 12H21.5" stroke="currentColor" strokeWidth="1.5"/>
    </svg>
    <span>Singularity</span>
  </span>
}

export function ToolbarControls({drawer, onToggle}: {drawer?:boolean, onToggle?:()=>void}) {
  return <>
    <button className="provider-pill" id="btn-settings" aria-haspopup="dialog" title="外观、AI 连接与推演预算"
      onClick={() => document.querySelector<HTMLDialogElement>('#dialog-settings')?.showModal()}>
      <span id="provider-dot" className={onToggle ? 'status-dot canon' : 'status-dot muted'} />
      <span id="provider-label">{onToggle ? '本地保存' : '离线预览'}</span>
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

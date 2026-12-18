import { useSyncExternalStore } from 'react'

import { applyPalette, THEME_LABELS, THEME_ORDER } from '../../../prototype/workbench.js'
export { readStoredTheme, THEME_ORDER } from '../../../prototype/workbench.js'

type ThemeMode = typeof THEME_ORDER[number]
const listeners = new Set<() => void>()
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
export function useTheme() {
  return useSyncExternalStore(subscribe, () => document.documentElement.dataset.theme as ThemeMode)
}

export function setAppTheme(theme: ThemeMode) {
  applyPalette(theme)
  listeners.forEach(listener => listener())
}

export function ThemeIcon({ theme }: { theme: ThemeMode }) {
  if (theme === 'dark') {
    return <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M13.2 9.6A5.6 5.6 0 0 1 6.4 2.8a5.6 5.6 0 1 0 6.8 6.8Z" stroke="currentColor" strokeWidth="1.35" strokeLinejoin="round"/>
    </svg>
  }
  if (theme === 'split') {
    return <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="8" cy="8" r="5.6" stroke="currentColor" strokeWidth="1.35"/>
      <path d="M8 2.4A5.6 5.6 0 0 1 8 13.6Z" fill="currentColor"/>
    </svg>
  }
  return <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <circle cx="8" cy="8" r="3.1" stroke="currentColor" strokeWidth="1.35"/>
    <path d="M8 1.5V3M8 13V14.5M1.5 8H3M13 8H14.5M3.4 3.4L4.45 4.45M11.55 11.55L12.6 12.6M12.6 3.4L11.55 4.45M4.45 11.55L3.4 12.6" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/>
  </svg>
}

export function ThemeCycleButton() {
  const theme = useTheme()
  const next = THEME_ORDER[(THEME_ORDER.indexOf(theme) + 1) % THEME_ORDER.length]!
  const label = '切换界面主题，当前' + THEME_LABELS[theme]
  return <button type="button" className="icon-btn-dark" id="btn-theme-cycle" title={label} aria-label={label}
    onClick={() => setAppTheme(next)}>
    <ThemeIcon theme={theme}/>
  </button>
}

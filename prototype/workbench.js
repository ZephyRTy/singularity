const THEME_KEY = 'singularity-theme'
export const THEME_ORDER = /** @type {const} */ (['light', 'dark', 'split'])
export const THEME_LABELS = {
  light: '统一浅色 · 冷灰制图',
  dark: '统一深色 · 午夜星图',
  split: '日夜双面 · 经典对比'
}

export function readStoredTheme() {
  try {
    const stored = localStorage.getItem(THEME_KEY)
    if (stored === 'light' || stored === 'dark' || stored === 'split') return stored
  } catch { /* Theme selection still works in memory. */ }
  return 'light'
}

// Switch foregrounds and backgrounds together. Otherwise hover transitions
// briefly render light text on light surfaces during a palette change.
let frame
export function applyPalette(theme) {
  const root = document.documentElement
  const next = THEME_ORDER.includes(theme) ? theme : 'light'
  if (root.dataset.theme !== next) {
    root.classList.add('changing-theme')
    root.dataset.theme = next
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => root.classList.remove('changing-theme'))
    })
  }
  try { localStorage.setItem(THEME_KEY, next) } catch { /* Storage unavailable. */ }
  return next
}

// Shared by the standalone prototype and both desktop workbenches.
export function bindSplit(handle) {
  const min = 340, max = 540
  handle.setAttribute('aria-valuemin', String(min))
  handle.setAttribute('aria-valuemax', String(max))
  const sync = () => handle.setAttribute('aria-valuenow', String(handle.offsetLeft))
  const observer = new ResizeObserver(sync)
  observer.observe(handle.previousElementSibling)
  sync()

  function resize(width) {
    const px = Math.min(max, Math.max(min, Math.round(width)))
    document.documentElement.style.setProperty('--left-pane-width', px + 'px')
    handle.setAttribute('aria-valuenow', String(px))
  }
  const controller = new AbortController()
  const options = {signal: controller.signal}
  handle.addEventListener('keydown', event => {
    const widths = { ArrowLeft:handle.offsetLeft - 12, ArrowRight:handle.offsetLeft + 12, Home:min, End:max }
    if (!Object.hasOwn(widths, event.key)) return
    event.preventDefault()
    resize(widths[event.key])
  }, options)

  let offset = 0
  handle.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return
    event.preventDefault()
    offset = event.clientX - handle.offsetLeft
    handle.setPointerCapture(event.pointerId)
    handle.classList.add('dragging')
  }, options)
  handle.addEventListener('pointermove', event => {
    if (handle.hasPointerCapture(event.pointerId)) resize(event.clientX - offset)
  }, options)
  handle.addEventListener('lostpointercapture', () => handle.classList.remove('dragging'), options)
  return () => {
    controller.abort()
    observer.disconnect()
  }
}

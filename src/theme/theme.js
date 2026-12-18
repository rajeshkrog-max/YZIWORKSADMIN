// Theme state lives on <html data-theme>. The inline script in index.html sets
// it before first paint; this module reads and changes it after that.
const STORAGE_KEY = 'yzi-theme'
const listeners = new Set()

export function getTheme() {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'
}

// Swap every colour in one frame instead of letting each element run its own
// transition. The toggle thumb keeps its slide animation.
function suppressTransitions() {
  const style = document.createElement('style')
  style.textContent = '*:not([data-theme-thumb]),*::before,*::after{transition:none!important}'
  document.head.appendChild(style)
  requestAnimationFrame(() => requestAnimationFrame(() => style.remove()))
}

function applyTheme(next) {
  if (next === getTheme()) return
  suppressTransitions()
  const root = document.documentElement
  root.dataset.theme = next
  root.style.colorScheme = next
  listeners.forEach((fn) => fn())
}

export function setTheme(theme) {
  const next = theme === 'dark' ? 'dark' : 'light'
  if (next === getTheme()) return
  try {
    localStorage.setItem(STORAGE_KEY, next)
  } catch {
    // Storage blocked (private mode etc.): the theme still applies for this page view.
  }
  applyTheme(next)
}

function hasSavedTheme() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    return saved === 'light' || saved === 'dark'
  } catch {
    return false
  }
}

// Until the visitor picks a theme themselves, follow the device as it changes.
window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', (event) => {
  if (!hasSavedTheme()) applyTheme(event.matches ? 'dark' : 'light')
})

export function subscribe(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

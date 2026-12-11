import { useSyncExternalStore } from 'react'

type Theme = 'light' | 'dark'

const key = 'joblab-theme'
const system = window.matchMedia('(prefers-color-scheme: dark)')
const root = document.documentElement
let preference: Theme | null = readPreference()
let activeTheme: Theme
const listeners = new Set<() => void>()

function readPreference(): Theme | null {
  try {
    const value = localStorage.getItem(key)
    return value === 'light' || value === 'dark' ? value : null
  } catch { return null }
}

function syncTheme() {
  activeTheme = preference ?? (system.matches ? 'dark' : 'light')
  root.dataset.theme = activeTheme
  syncThemeColor()
  listeners.forEach((notify) => notify())
}

function syncThemeColor() {
  const background = getComputedStyle(root).getPropertyValue('--background').trim()
  if (background) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', background)
}

function subscribe(notify: () => void) {
  listeners.add(notify)
  return () => { listeners.delete(notify) }
}

function onStorage(event: StorageEvent) {
  if (event.key !== key && event.key !== null) return
  preference = readPreference()
  syncTheme()
}

syncTheme()
const firstPaint = requestAnimationFrame(syncThemeColor)
system.addEventListener('change', syncTheme)
window.addEventListener('storage', onStorage)

import.meta.hot?.dispose(() => {
  cancelAnimationFrame(firstPaint)
  system.removeEventListener('change', syncTheme)
  window.removeEventListener('storage', onStorage)
})

export function useTheme() {
  return useSyncExternalStore(subscribe, () => activeTheme)
}

export function toggleTheme() {
  preference = activeTheme === 'dark' ? 'light' : 'dark'
  try { localStorage.setItem(key, preference) } catch { /* The theme still applies to the current page. */ }
  syncTheme()
}

/* The kit's files on the app: linked in the head by server/seo.mjs on app.gullylabs.xyz; in development (and wherever the
   app runs on another host) this adds the same three links once. The kit's own names and rules: gully-ops
   sites/_shared/gully-v2 README, "One app shell". */
import { syncChartTheme } from '../../components/charts/chartTheme'

const BASE = '/gully-v2/'

export function ensureHubKit() {
  if (typeof document === 'undefined') return
  document.documentElement.classList.add('gl-hub')
  for (const f of ['tokens.css', 'shell.css']) {
    if (document.querySelector(`link[href="${BASE}${f}"]`)) continue
    const l = document.createElement('link')
    l.rel = 'stylesheet'
    l.href = BASE + f
    document.head.appendChild(l)
  }
  applyTheme(themeMode(), false)
}

export type ThemeMode = 'dark' | 'light' | 'system'
const LIGHT = '(prefers-color-scheme: light)'

export function themeMode(): ThemeMode {
  try {
    const m = localStorage.getItem('gl-theme')
    return m === 'light' || m === 'system' ? m : 'dark'
  } catch {
    return 'dark'
  }
}

/** As the kit's theme-boot.js: data-theme is what is drawn, data-mode what was picked. Dark is the default. */
export function applyTheme(m: ThemeMode, save = true) {
  const d = document.documentElement
  const was = d.dataset.theme
  const now = m === 'system' ? (matchMedia(LIGHT).matches ? 'light' : 'dark') : m
  d.dataset.theme = now
  d.dataset.mode = m
  if (was !== now) syncChartTheme()
  if (!save) return
  try {
    localStorage.setItem('gl-theme', m)
  } catch {
    /* private mode: for this page only */
  }
}

/** Follows the device while "System" is picked, and a choice made in another tab. */
export function watchTheme(onChange: () => void) {
  const q = matchMedia(LIGHT)
  const dev = () => {
    if (themeMode() === 'system') applyTheme('system', false)
    onChange()
  }
  const tab = (e: StorageEvent) => {
    if (e.key !== 'gl-theme') return
    applyTheme(themeMode(), false)
    onChange()
  }
  q.addEventListener('change', dev)
  window.addEventListener('storage', tab)
  return () => {
    q.removeEventListener('change', dev)
    window.removeEventListener('storage', tab)
  }
}

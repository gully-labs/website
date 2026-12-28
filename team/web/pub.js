// What the two public pages (/apply and /signin) share: Lucide icons, the theme control in the header (Dark, Light,
// System; remembered; boot.js sets it before the first paint) and the phone menu.
import { ICONS, createElement } from '/vendor/lucide.js'

export const $ = (s, r = document) => r.querySelector(s)
export const $$ = (s, r = document) => [...r.querySelectorAll(s)]
export const icon = (name) => {
  const el = createElement(ICONS[name] ?? ICONS['circle-help'])
  el.setAttribute('class', 'i')
  el.setAttribute('aria-hidden', 'true')
  return el
}
export const icons = (root = document) => $$('i[data-i]', root).forEach((e) => e.replaceChildren(icon(e.dataset.i)))
export const fmtTime = (t) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', minute: '2-digit' }).format(t) + ' PT'

const NEXT = { dark: 'light', light: 'system', system: 'dark' }
const T_ICON = { dark: 'moon', light: 'sun', system: 'monitor' }
const themeNow = () => { try { return localStorage.getItem('team-theme') || 'dark' } catch { return 'dark' } }

/** Draws the icons, then wires the header: the theme button and the phone menu. Call once. */
export function header() {
  icons()
  const btn = $('[data-theme-next]')
  const paint = () => {
    const t = themeNow(), name = t[0].toUpperCase() + t.slice(1)
    document.documentElement.dataset.theme = t === 'system' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : t
    btn.replaceChildren(icon(T_ICON[t]))
    btn.title = `Theme: ${name}`
    btn.setAttribute('aria-label', `Theme: ${name}. Change theme`)
  }
  btn.addEventListener('click', () => { try { localStorage.setItem('team-theme', NEXT[themeNow()]) } catch { /* private window */ } paint() })
  matchMedia('(prefers-color-scheme: light)').addEventListener('change', paint)
  paint()
  // the phone menu shuts on Escape, on a press outside it, and when one of its links is followed
  const menu = $('.j-menu')
  if (!menu) return
  const shut = (focus) => { if (menu.open) { menu.open = false; if (focus) $('summary', menu).focus() } }
  document.addEventListener('keydown', (e) => e.key === 'Escape' && shut(true))
  document.addEventListener('click', (e) => { if (!menu.contains(e.target) || e.target.closest('.j-ml')) shut(false) })
}

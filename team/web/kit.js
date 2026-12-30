// Parts of the Gully Labs v2 app shell that need a little script: toasts, the owl celebration, the lit value and the
// turning mark. Markup and classes are the kit's (/gully-shell/shell.css); no colour or size is set here.
import { ICONS, createElement } from '/vendor/lucide.js'

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
export const gi = (name, cls = '') => {
  const el = createElement(ICONS[name] ?? ICONS['circle-help'])
  el.setAttribute('class', `gls-i ${cls}`.trim())
  el.setAttribute('aria-hidden', 'true')
  return el.outerHTML
}
const KIT = '/gully-shell/assets/kit'
const TOAST = { good: ['check', 'gls-good'], warning: ['circle-alert', 'gls-warn'], critical: ['circle-alert', 'bad'], info: ['info', ''] }

/** A kit toast, bottom right (above the tabs on a phone). `kind`: good, warning, critical, info. */
export function toast(msg, { kind = 'info', ms = 6000, title = '' } = {}) {
  let box = document.querySelector('.gls-toasts')
  if (!box) {
    box = document.createElement('div')
    box.className = 'gls-toasts'
    box.setAttribute('role', 'status')
    box.setAttribute('aria-live', 'polite')
    document.body.append(box)
  }
  // a modal dialog is drawn above the page: while one is open the toasts sit inside it, and move back when it shuts
  const dlg = document.querySelector('dialog[open]')
  const host = dlg ?? document.body
  if (box.parentElement !== host) host.append(box)
  if (dlg) dlg.addEventListener('close', () => box.isConnected && document.body.append(box), { once: true })
  const [icon, cls] = TOAST[kind] ?? TOAST.info
  const t = document.createElement('div')
  t.className = title ? 'gls-toast' : 'gls-toast gls-pill'
  if (kind === 'critical') t.setAttribute('role', 'alert')
  t.innerHTML = `<span class="gls-ti ${cls}">${gi(icon)}</span><div>${title ? `<b>${esc(title)}</b><p>${esc(msg)}</p>` : `<p class="only">${esc(msg)}</p>`}</div><button type="button" class="gls-x" aria-label="Close">${gi('x', 'gls-s16')}</button><i class="gls-life"></i>`
  t.querySelector('.gls-life').style.animationDuration = `${ms}ms`
  const close = () => {
    if (!t.isConnected || t.classList.contains('gls-out')) return
    t.classList.add('gls-out')
    setTimeout(() => t.remove(), 280)
  }
  t.querySelector('.gls-x').addEventListener('click', close)
  box.append(t)
  while (box.children.length > 4) box.firstElementChild.remove()
  setTimeout(close, ms)
  return t
}

/** The owl celebration, for a real event only (a proof approved, a payout claimed on chain). */
export function cheer(title, text = '') {
  document.querySelector('.gls-scrim[data-cheer]')?.remove()
  const back = document.activeElement
  const s = document.createElement('div')
  s.className = 'gls-scrim'
  s.dataset.cheer = ''
  s.innerHTML = `<div class="gls-modal" role="dialog" aria-modal="true" aria-labelledby="cheer-h"><div class="gls-cheer"><div class="gls-stage"><img src="${KIT}/owl-thumbs-up.png" alt="" width="116" height="116"><svg viewBox="0 0 148 148" aria-hidden="true"><circle cx="74" cy="74" r="70"/></svg><i style="rotate:-28deg"></i><i></i><i style="rotate:28deg"></i></div><h2 id="cheer-h">${esc(title)}</h2>${text ? `<p>${esc(text)}</p>` : ''}</div><div class="gls-mf"><button type="button" class="gls-btn gls-primary" data-cheer-ok>${gi('check', 'gls-s16')}Done</button></div></div>`
  const close = () => {
    s.remove()
    document.removeEventListener('keydown', key)
    back?.focus?.()
  }
  const key = (e) => e.key === 'Escape' && close()
  s.addEventListener('click', (e) => (e.target === s || e.target.closest('[data-cheer-ok]')) && close())
  document.addEventListener('keydown', key)
  document.body.append(s)
  s.querySelector('[data-cheer-ok]').focus()
  return s
}

/** Lights an element whose value just changed. */
export function lit(el) {
  if (!el) return
  el.classList.remove('gls-lit')
  void el.offsetWidth
  el.classList.add('gls-lit')
  el.addEventListener('animationend', () => el.classList.remove('gls-lit'), { once: true })
}

/** The Gully Labs mark, turning in space: the official mark files in layers. Follows the pointer while it is over it. */
export const mark3d = () => {
  const layer = (z, dp) => `<img class="gls-logo-d ${dp}" src="${KIT}/mark-reversed.svg" alt="" style="transform:translateZ(${z}px)"><img class="gls-logo-l ${dp}" src="${KIT}/mark-color.svg" alt="" style="transform:translateZ(${z}px)">`
  return `<div class="gls-mark3d gls-desk-only" aria-hidden="true"><div class="gls-turn">${layer(-12, 'gls-dp')}${layer(-6, 'gls-dp')}${layer(0, '')}</div></div>`
}
document.addEventListener('pointermove', (e) => {
  const m = e.target.closest?.('.gls-mark3d')
  for (const o of document.querySelectorAll('.gls-mark3d.gls-held')) if (o !== m) o.classList.remove('gls-held')
  if (!m) return
  const b = m.getBoundingClientRect()
  m.classList.add('gls-held')
  m.style.setProperty('--ry', `${(((e.clientX - b.left) / b.width) * 2 - 1) * 30}deg`)
  m.style.setProperty('--rx', `${-(((e.clientY - b.top) / b.height) * 2 - 1) * 18}deg`)
})

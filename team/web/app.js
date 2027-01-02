// Gully Labs team portal, browser side. No framework and no build: ES modules, the Gully Live UI kit for stats, charts
// and toasts, Lucide for icons. Every page has its own URL; the server answers the same index.html for each.
import { ICONS, createElement } from '/vendor/lucide.js'
import uPlot from '/vendor/uplot/uPlot.esm.js'
import { toast, cheer, lit, mark3d, gi } from '/kit.js'
import * as chat from '/chat.js'
import * as payui from '/pay.js'
import * as referui from '/refer.js'
import * as artui from '/articles.js'
import { ICONS as BRANDS } from '/vendor/signin-icons/signin-icons.js'
import { inTelegram, openOut } from '/tgbridge.js'

/* ------------------------------------------------------------------ basics */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const ic = (name, cls = '') => {
  const el = createElement(ICONS[name] ?? ICONS['circle-help'])
  el.setAttribute('class', `i ${cls}`.trim())
  el.setAttribute('aria-hidden', 'true')
  return el.outerHTML
}
const $ = (sel, root = document) => root.querySelector(sel)
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)]
const usd = (cents) => `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const LA = 'America/Los_Angeles'
const laDay = (ts) => new Intl.DateTimeFormat('en-CA', { timeZone: LA }).format(ts)
const fmtDay = (ts) => (ts ? new Intl.DateTimeFormat('en-US', { timeZone: LA, month: 'short', day: 'numeric' }).format(ts) : '')
const fmtTime = (ts) => (ts ? new Intl.DateTimeFormat('en-US', { timeZone: LA, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(ts) + ' PT' : '')
const ago = (ts) => {
  const s = Math.max(0, (Date.now() - ts) / 1000)
  return s < 60 ? 'just now' : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 86400 ? `${Math.floor(s / 3600)} h ago` : `${Math.floor(s / 86400)} d ago`
}
const short = (a) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : '')

const state = { me: null, csrf: '', areas: {}, products: [], seen: new Set(), firstFeed: true, badges: {} }
const product = (id) => state.products.find((p) => p.id === id) ?? { id, name: id, mark: null }
const pmark = (id) => {
  const p = product(id)
  const d = esc(p.mark || '/brand/marks/labs-mark-reversed.svg')
  const l = esc(p.markLight || p.mark || '/brand/marks/labs-mark-color.svg')
  return d === l ? `<img class="pmark" src="${d}" alt="" width="20" height="20">` : `<img class="pmark on-dark" src="${d}" alt="" width="20" height="20"><img class="pmark on-light" src="${l}" alt="" width="20" height="20">`
}
const pchip = (id) => `<span class="row" style="gap:6px;flex-wrap:nowrap">${pmark(id)}<span>${esc(product(id).name)}</span></span>`

// Signed in by Telegram opens the daily work (server/tgsession.mjs). For the rest the page says so, with one way on: the
// same page in the phone's own browser, where the passkey works.
const HERE = () => (/^\/[a-z]/.test(location.pathname) ? location.pathname : '/me')
const oridenBtn = () => `<button type="button" class="btn pri" data-oriden>${ic('external-link')}Open in my browser</button>`
const oridenElse = () => `<p class="hint">No passkey on this phone? <a href="/auth/start?next=${encodeURIComponent(HERE())}">Sign in here</a> with your email.</p>`
function oridenFirst(message) {
  dialog(`${ic('shield-check')}Sign in with Oriden`, `<p>${esc(message)}</p>${oridenElse()}`, oridenBtn())
}
document.addEventListener('click', (e) => e.target.closest('[data-oriden]') && openOut(HERE()))
async function api(path, body) {
  const r = await fetch(path, body === undefined ? { headers: { accept: 'application/json' } } : { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf': state.csrf }, body: JSON.stringify(body) })
  if (r.status === 401) {
    location.href = inTelegram() ? `/tg?to=${encodeURIComponent(location.pathname)}` : '/signin'
    throw new Error('signed out')
  }
  let j = null
  try {
    j = await r.json()
  } catch {
    /* not JSON */
  }
  if (j?.code === 'oriden_first' && body !== undefined) oridenFirst(j.message)
  if (!r.ok) throw Object.assign(new Error(j?.message || 'That did not work. Try again.'), { code: j?.code, status: r.status })
  return j
}
/** What a button needs before its form can open. Asks for Oriden when this sign-in is not enough. -> the answer, or null */
const firstRead = (path) => api(path).catch((e) => {
  if (e.code !== 'oriden_first') throw e
  oridenFirst(e.message)
  return null
})
/** Runs an action from a button: toast on success, the server's own sentence on failure. */
async function act(fn, okMsg, after) {
  try {
    const out = await fn()
    if (okMsg) toast(typeof okMsg === 'function' ? okMsg(out) : okMsg, { kind: 'good' })
    await after?.(out)
    return out
  } catch (e) {
    if (e.message !== 'signed out' && e.code !== 'oriden_first') toast(e.message, { kind: 'critical', ms: 7000 })
    return null
  }
}

/* ------------------------------------------------------------------- theme */
const THEMES = [
  ['dark', 'Dark', 'moon'],
  ['light', 'Light', 'sun'],
  ['system', 'System', 'monitor'],
]
const themeNow = () => localStorage.getItem('team-theme') || 'dark'
function applyTheme(t) {
  localStorage.setItem('team-theme', t)
  const sys = matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
  document.documentElement.dataset.theme = t === 'system' ? sys : t
  $$('[data-t]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.t === t)))
  if (typeof redrawCharts === 'function') redrawCharts()
}
// Dark, Light, System. Icons only in the side menu (three words do not fit its width); words in the More sheet.
const themeSeg = (words) => `<div class="gls-seg" role="group" aria-label="Theme">${THEMES.map(([t, l, i]) => `<button type="button" data-t="${t}" aria-pressed="${themeNow() === t}" ${words ? '' : `aria-label="${l}" title="${l}"`}>${gi(i)}${words ? l : ''}</button>`).join('')}</div>`
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-t]')
  if (b) applyTheme(b.dataset.t)
})

/* --------------------------------------------------------------------- nav */
// The app frame is the Gully V3 (Blocks) shell (/gully-shell/shell.css). The menu is an icon rail that opens over the
// page on hover and on keyboard focus: Work, Team and Pay as plain rows, Admin (owner and leads only, by role) as the
// kit's fold-out group. Each row names itself (aria-label, title): its word is hidden while the rail is shut.
// Help, terms and sign-out sit in the top bar.
const NAV = [
  ['Work', [['home', '/', 'Today', 'house'], ['tasks', '/tasks', 'Tasks', 'circle-check'], ['listings', '/listings', 'Listings', 'globe'], ['articles', '/articles', 'Articles', 'book-open'], ['posts', '/posts', 'Forum posts', 'message-circle'], ['share', '/share', 'Share kit', 'share-2'], ['seo', '/seo', 'SEO', 'search']]],
  ['Team', [['messages', '/messages', 'Messages', 'messages-square'], ['announcements', '/announcements', 'Announcements', 'megaphone'], ['group', '/group', 'Team group', 'send'], ['ask', '/ask', 'Questions', 'circle-help'], ['learn', '/learn', 'Learn', 'graduation-cap'], ['week', '/week', 'Weekly', 'chart-bar'], ['brand', '/brand', 'Brand library', 'package']]],
  ['Pay', [['points', '/points', 'Points and pay', 'coins'], ['refer', '/refer', 'Referrals', 'users'], ['claims', '/claims', 'Claim payouts', 'gift'], ['pay', '/pay', 'Pay settings', 'sliders-horizontal']]],
  ['Admin', [['people', '/people', 'People', 'users'], ['applications', '/applications', 'Applications', 'badge-check'], ['routines', '/routines', 'Routines', 'calendar'], ['payouts', '/payouts', 'Pay runs', 'wallet'], ['accounting', '/accounting', 'Accounting', 'receipt'], ['settings', '/settings', 'Settings', 'settings'], ['audit', '/audit', 'Audit log', 'shield-check']]],
  ['Help', [['terms', '/terms', 'Ambassador terms', 'book-open'], ['help', 'mailto:team@gullylabs.xyz', 'Help', 'mail']]],
]
const KIT = '/gully-shell/assets/kit'
const GROUP_ICON = { Work: 'layout-dashboard', Team: 'users', Pay: 'coins', Admin: 'shield-check', Help: 'circle-help' }
const ROLE = { owner: 'Owner', lead: 'Admin', staff: 'Employee', seo: 'SEO', ambassador: 'Ambassador' }
const canSee = (n) => n[0] === 'help' || n[0] === 'terms' || state.areas[n[0]]
const groups = () => NAV.map(([g, items]) => [g, items.filter(canSee)]).filter(([, items]) => items.length)
const sideGroups = () => groups().filter(([g]) => g !== 'Help')
const allowed = () => groups().flatMap(([, items]) => items)
const isCurrent = (href) => (href === '/' ? location.pathname === '/' : location.pathname === href || location.pathname.startsWith(href + '/'))
const isOn = (n) => !n[1].startsWith('mailto:') && isCurrent(n[1])
const curItem = () => allowed().find(isOn)
const curGroup = () => sideGroups().find(([, items]) => items.some(isOn))?.[0] ?? null
// Phone tabs: Today, Tasks, Weekly, Pay, More. Everything else is in the More sheet.
const TABS = () => [['/', 'Today', 'house'], ['/tasks', 'Tasks', 'circle-check'], state.areas.week ? ['/week', 'Weekly', 'chart-bar'] : ['/share', 'Share', 'share-2'], state.areas.points ? ['/points', 'Pay', 'coins'] : ['/me#wallet', 'Pay', 'wallet']]
const navBadges = () => ({ messages: chat.counts().messages, announcements: chat.counts().announcements, tasks: state.badges.toReview, payouts: state.badges.payoutsWaiting, applications: state.badges.applications })
const navLink = (n, badge, cls = '') => {
  const [, href, label, icon] = n
  const on = isOn(n)
  return `<a href="${href}" ${href.startsWith('mailto:') ? '' : 'data-link'} class="${`${cls} ${on ? 'gls-on' : ''}`.trim()}" ${on ? 'aria-current="page"' : ''} aria-label="${label}${badge ? `, ${badge}` : ''}" title="${label}">${gi(icon)}<span class="l">${label}</span>${badge ? `<span class="gls-cnt">${badge}</span>` : ''}</a>`
}
// Who is signed in: the Oriden display name, else the email, else a short id; never the role twice.
const whoName = () => {
  const m = state.me
  const n = String(m.name ?? '').trim()
  return n && n !== ROLE[m.role] ? n : m.email && m.email !== 'owner@gullylabs.xyz' ? m.email : `Member ${String(m.id ?? '').padStart(3, '0')}`
}
// The side menu never gets its own scrollbar. When the window is too short for it, fitSide() first drops the status
// box, then folds Pay, Team and Work into the same kit group as Admin (the group of the open page last), and in a
// very short window shuts the open group too and marks its button. `st`: which groups are folded, which one is open.
let sideSt = null
const sideStart = () => ({ folded: new Set(['Admin']), open: curGroup() })
function sideNav(st) {
  const badges = navBadges()
  return sideGroups()
    .map(([g, items], i) => {
      const gap = i ? 'gls-gap' : ''
      if (!st.folded.has(g)) return items.map((it, k) => navLink(it, badges[it[0]], k ? '' : gap)).join('')
      const open = st.open === g
      const n = items.reduce((a, it) => a + (Number(badges[it[0]]) || 0), 0)
      return `<button type="button" class="gls-g ${gap} ${!open && items.some(isOn) ? 'cur' : ''}" data-g="${g}" aria-expanded="${open}" aria-controls="sub-${g}" aria-label="${g}${n ? `, ${n}` : ''}" title="${g}">${gi(GROUP_ICON[g] ?? 'layers')}<span class="l">${g}</span>${n ? `<span class="gls-cnt">${n}</span>` : ''}${gi('chevron-right', 'gls-chev')}</button><div class="gls-sub" id="sub-${g}" ${open ? '' : 'inert'}><div>${items.map((it) => navLink(it, badges[it[0]])).join('')}</div></div>`
    })
    .join('')
}
function fitSide() {
  const side = $('.gls-side')
  if (!side || getComputedStyle(side).display === 'none') return
  const nav = $('.gls-nav', side)
  const cur = curGroup()
  const st = (sideSt = sideStart())
  const draw = () => (nav.innerHTML = sideNav(st))
  const over = () => side.scrollHeight > side.clientHeight + 1
  draw()
  if (!over()) return
  const have = new Set(sideGroups().map(([g]) => g))
  for (const g of ['Pay', 'Team', 'Work']) {
    if (g === cur || !have.has(g)) continue
    st.folded.add(g)
    draw()
    if (!over()) return
  }
  if (cur && !st.folded.has(cur)) {
    st.folded.add(cur)
    draw()
    if (!over()) return
  }
  st.open = null
  draw()
}
// A folded group opens in place, one at a time. Escape shuts it and gives the focus back to its button.
function openGroup(g) {
  if (!sideSt) return
  sideSt.open = g
  for (const b of $$('.gls-side button.gls-g')) {
    const on = b.dataset.g === g
    b.setAttribute('aria-expanded', String(on))
    b.nextElementSibling.toggleAttribute('inert', !on)
    b.classList.toggle('cur', !on && !!$('.gls-on', b.nextElementSibling))
  }
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('.gls-side button.gls-g')
  if (b) openGroup(b.getAttribute('aria-expanded') === 'true' ? null : b.dataset.g)
})
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return
  const more = $('#more')
  if (more && !more.hidden) return closeMore(true)
  const sub = document.activeElement?.closest?.('.gls-side .gls-sub, .gls-side button.gls-g[aria-expanded="true"]')
  if (!sub) return
  const b = sub.matches('button') ? sub : sub.previousElementSibling
  openGroup(null)
  b.focus()
})
let fitT = 0
addEventListener('resize', () => {
  clearTimeout(fitT)
  fitT = setTimeout(fitSide, 60)
})
addEventListener('scroll', () => $('.gls-top')?.classList.toggle('gls-stuck', scrollY > 8), { passive: true })
function frame(inner) {
  const badges = navBadges()
  const cur = curItem()
  const name = esc(whoName())
  const role = ROLE[state.me.role]
  const onMe = isCurrent('/me')
  const crumb = onMe ? ['user', 'Me'] : cur ? [cur[3], cur[2]] : ['circle-help', 'Not here']
  return `<div class="gls-app">
  <aside class="gls-side"><a class="gls-brand" href="/" data-link aria-label="Gully Labs team, Today"><img class="gls-logo-d" src="${KIT}/mark-reversed.svg" alt="Gully Labs" width="29" height="28"><img class="gls-logo-l" src="${KIT}/mark-color.svg" alt="Gully Labs" width="29" height="28"></a>
    <button type="button" class="gls-search" data-palette aria-label="Search pages" title="Search pages">${gi('search')}<span>Search</span><kbd class="gls-kbd">Ctrl K</kbd></button>
    <nav class="gls-nav" aria-label="Main">${sideNav(sideStart())}</nav>
    <div class="gls-side-foot"><div class="gls-tgl">${themeSeg(false)}</div></div>
  </aside>
  <div class="gls-main"><header class="gls-top${scrollY > 8 ? ' gls-stuck' : ''}"><a class="gls-brand-sm gls-phone-only" href="/" data-link aria-label="Gully Labs team, Today"><img class="gls-logo-d" src="${KIT}/mark-reversed.svg" alt="Gully Labs"><img class="gls-logo-l" src="${KIT}/mark-color.svg" alt="Gully Labs"><b>Team</b></a>
    <span class="gls-crumb gls-desk-only"><b class="gls-tool">Team</b>${gi('chevron-right', 'gls-s16')}<span>${crumb[1]}</span></span><span class="gls-sp"></span>
    ${chat.topLink()}
    <button type="button" class="gls-btn gls-ghost gls-icon gls-phone-only" data-palette aria-label="Search pages">${gi('search')}</button>
    <a class="gls-btn gls-ghost gls-icon gls-desk-only" href="/terms" data-link aria-label="Ambassador terms" title="Ambassador terms">${gi('book-open')}</a>
    <a class="gls-btn gls-ghost gls-icon gls-desk-only" href="mailto:team@gullylabs.xyz" aria-label="Help" title="Help">${gi('mail')}</a>
    <button type="button" class="gls-btn gls-ghost gls-icon gls-desk-only" data-signout aria-label="Sign out" title="Sign out">${gi('log-out')}</button>
    <a class="gls-who" href="/me" data-link aria-label="Me: ${name}, ${role}" title="Me" ${onMe ? 'aria-current="page"' : ''}><span class="gls-av in" aria-hidden="true">${esc(initials(whoName()))}</span><span class="nm gls-desk-only">${name}, ${role}</span></a></header>
  <main id="main" class="gls-page">${inner}</main></div>
  <nav class="gls-ptabs" aria-label="Main">${TABS().map(([href, label, icon]) => { const on = isCurrent(href.split('#')[0]); return `<a href="${href}" data-link ${on ? 'class="gls-on" aria-current="page"' : ''}>${gi(icon)}<span>${label}</span></a>` }).join('')}<button type="button" data-more aria-haspopup="dialog">${gi('menu')}<span>More</span>${chat.tabDot()}</button></nav>
  <div class="gls-sheet" id="more" role="dialog" aria-modal="true" aria-label="All pages" hidden><div class="gls-sh"><b>All pages</b><span class="gls-sp"></span><button type="button" class="gls-btn gls-ghost gls-icon" data-close aria-label="Close">${gi('x')}</button></div>
    <div class="gls-sb"><nav class="gls-nav" aria-label="All pages">${groups().map(([g, items]) => `<div class="gls-lbl">${g}</div>${items.map((it) => navLink(it, badges[it[0]])).join('')}`).join('')}</nav>
    <div class="sheet-foot">${themeSeg(true)}<div class="row"><button type="button" class="btn" data-tour>${ic('play')}Take the tour</button><button type="button" class="btn" data-signout>${ic('log-out')}Sign out</button></div></div></div></div>
</div>`
}
function closeMore(focusBack) {
  const m = $('#more')
  if (!m || m.hidden) return
  m.hidden = true
  if (focusBack) $('[data-more]')?.focus()
}
document.addEventListener('click', async (e) => {
  if (e.target.closest('[data-more]')) {
    const m = $('#more')
    if (m) (m.hidden = false), $('[data-close]', m)?.focus()
    return
  }
  if (e.target.closest('[data-close]')) return closeMore(true)
  if (e.target.closest('[data-palette]')) return palette()
  if (e.target.closest('[data-signout]')) {
    await fetch('/auth/signout', { method: 'POST', headers: { 'x-csrf': state.csrf } })
    location.href = '/signin'
    return
  }
  const a = e.target.closest('a[data-link]')
  if (a && !e.metaKey && !e.ctrlKey) {
    e.preventDefault()
    go(a.getAttribute('href'))
  }
})
window.addEventListener('popstate', () => render().then(() => location.hash && toHash()))
function go(path) {
  history.pushState(null, '', path)
  closeMore()
  render().then(() => (location.hash ? toHash() : chat.placed() || window.scrollTo(0, 0)))
}
// Ctrl K (or the Search button): find a page by name. Lists only the pages this role can open.
function palette() {
  if (!state.me) return
  closeMore()
  const items = allowed().filter((n) => !n[1].startsWith('mailto:'))
  const d = dialog(`${ic('search')}Search pages`, `<div class="pal"><input class="pal-in" type="search" name="q" aria-label="Page name" placeholder="Page name" autocomplete="off"><div class="list">${items.map(([, href, label, icon]) => `<a class="item" href="${href}" data-link data-pal="${label.toLowerCase()}"><span class="ic">${ic(icon)}</span><span class="t">${label}</span>${ic('arrow-right')}</a>`).join('')}</div><p class="hint" hidden>No page has that name.</p></div>`)
  const q = $('.pal-in', d)
  const rows = $$('[data-pal]', d)
  q.addEventListener('input', () => {
    const v = q.value.trim().toLowerCase()
    let n = 0
    for (const r of rows) n += (r.hidden = !r.dataset.pal.includes(v)) ? 0 : 1
    $('.pal .hint', d).hidden = n > 0
  })
  q.addEventListener('keydown', (e) => e.key === 'Enter' && rows.find((r) => !r.hidden)?.click())
  d.onclick = (e) => e.target.closest('[data-pal]') && d.close()
  q.focus()
}
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') {
    e.preventDefault()
    palette()
  }
})

/* -------------------------------------------------------------- components */
// Page head: the kit's page title (30 px, with the page's own icon), the actions on its right, one short line under it.
const head = (title, intro, actions = '') => {
  const icon = /<img|<svg/.test(title) ? '' : gi(isCurrent('/me') ? 'user' : (curItem()?.[3] ?? 'circle-help'))
  return `<div class="gls-page-h"><h1>${icon}${title}</h1>${actions ? `<span class="gls-sp"></span><div class="row">${actions}</div>` : ''}${intro ? `<p>${intro}</p>` : ''}</div>`
}
const tabs = (list) => `<nav class="gls-vtabs" aria-label="Sections">${list.map(([href, label, icon]) => `<a href="${href}" data-link ${location.pathname === href ? 'class="gls-on" aria-current="page"' : ''}>${gi(icon)}${label}</a>`).join('')}</nav>`
// Table row height: Blocks (56 px) or Tight (44 px). One switch above the first long table of a page; the choice is
// remembered for every table (team-density).
const DENS_MIN = 6
const densNow = () => { try { return localStorage.getItem('team-density') === 'tight' ? 'tight' : 'blocks' } catch { return 'blocks' } }
const densSet = (d) => {
  document.documentElement.dataset.density = d
  for (const b of $$('[data-dens]')) b.setAttribute('aria-pressed', String(b.dataset.dens === d))
}
function densMount() {
  const d = densNow()
  document.documentElement.dataset.density = d
  const t = $$('main .scroll > table').find((x) => x.tBodies[0]?.rows.length >= DENS_MIN)
  if (!t || $('main .dens-row')) return
  t.parentElement.insertAdjacentHTML('beforebegin', `<div class="dens-row"><div class="gls-seg gls-dens" role="group" aria-label="Row height"><button type="button" data-dens="blocks" aria-pressed="${d === 'blocks'}">${gi('layout-dashboard')}Blocks</button><button type="button" data-dens="tight" aria-pressed="${d === 'tight'}">${gi('menu')}Tight</button></div></div>`)
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-dens]')
  if (!b) return
  try { localStorage.setItem('team-density', b.dataset.dens) } catch { /* private mode */ }
  densSet(b.dataset.dens)
})
// A main screen fits one phone view (owner 2026-12-27): its parts sit in panels behind one pill bar, between the fixed top
// and the fixed tabs; only a list moves, inside its own panel. From 768 px every panel shows at once (the bar is gone).
// `list`: [key, label, icon, html]. The open panel is remembered per screen for the visit.
const panelNow = (id, list) => { let k = null; try { k = sessionStorage.getItem(`team-pv:${id}`) } catch { /* private mode */ } return list.some((p) => p[0] === k) ? k : list[0][0] }
const pvBar = (id, list, on) => `<nav class="gls-vtabs pv-tabs" role="tablist" aria-label="Sections" data-pv-id="${id}">${list.map(([k, label, icon]) => `<a href="#pv-${k}" role="tab" id="pvt-${k}" data-pv-tab="${k}" aria-selected="${k === on}" aria-controls="pv-${k}" class="${k === on ? 'gls-on' : ''}">${gi(icon)}${label}</a>`).join('')}</nav>`
const pv = (id, k, on, html, cls = '') => `<div class="pv pv-${id} ${cls} ${k === on ? 'on' : ''}" id="pv-${k}" data-pv="${k}" role="tabpanel" aria-labelledby="pvt-${k}">${html}</div>`
const panels = (id, list, cls = '') => {
  const on = panelNow(id, list)
  return pvBar(id, list, on) + list.map(([k, , , html]) => pv(id, k, on, html, cls)).join('')
}
// A link or a tour step can point at a part that sits in a closed panel: open that panel first.
const pvReveal = (el) => {
  const p = el?.closest('.pv[id]')
  if (p && !p.classList.contains('on')) $(`[data-pv-tab="${p.dataset.pv}"]`)?.click()
  return el
}
const toHash = () => pvReveal(document.getElementById(location.hash.slice(1)))?.scrollIntoView()
// A screen that is one real list (Tasks): the list is the one part that moves.
const pvList = (html) => `<div class="pv pv-one on" data-pv="list">${html}</div>`
document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-pv-tab]')
  if (!t) return
  e.preventDefault()
  const bar = t.closest('.pv-tabs')
  for (const a of $$('[data-pv-tab]', bar)) { const on = a === t; a.classList.toggle('gls-on', on); a.setAttribute('aria-selected', String(on)) }
  for (const p of $$('.pv', bar.parentElement)) p.classList.toggle('on', p.dataset.pv === t.dataset.pvTab)
  try { sessionStorage.setItem(`team-pv:${bar.dataset.pvId}`, t.dataset.pvTab) } catch { /* private mode */ }
  redrawCharts()
})
document.addEventListener('keydown', (e) => {
  const t = e.target.closest?.('[data-pv-tab]')
  if (!t) return
  const all = $$('[data-pv-tab]', t.closest('.pv-tabs'))
  const i = all.indexOf(t)
  const to = e.key === 'ArrowRight' ? all[(i + 1) % all.length] : e.key === 'ArrowLeft' ? all[(i - 1 + all.length) % all.length] : e.key === 'Home' ? all[0] : e.key === 'End' ? all.at(-1) : e.key === ' ' ? t : null
  if (!to) return
  e.preventDefault()
  to.focus()
  to.click()
})
// A titled part of a page (kit): a small heading row with its icon, then the panel.
const part = (id, icon, title, right, body) => `<section class="gls-part" aria-labelledby="${id}"><div class="gls-part-h"><h2 id="${id}">${gi(icon)}${title}</h2><span class="gls-sp"></span>${right}</div>${body}</section>`
const STATUS = {
  open: ['To do', '', 'clock'],
  submitted: ['In review', 'warn', 'eye'],
  approved: ['Approved', 'good', 'check'],
  rejected: ['Sent back', 'bad', 'circle-alert'],
  todo: ['Open', '', 'clock'],
  assigned: ['Taken', 'acc', 'user'],
  live: ['Listed', 'good', 'check'],
  requested: ['Waiting', 'warn', 'clock'],
  sent: ['Sent to sign', 'acc', 'send'],
  paid: ['Paid', 'good', 'check'],
  failed: ['Failed', 'bad', 'circle-alert'],
  pending: ['Waiting for first action', 'warn', 'clock'],
  verified: ['Verified', 'good', 'badge-check'],
  found: ['Found', '', 'search'],
  lost: ['Lost', 'bad', 'circle-alert'],
  done: ['Done', 'good', 'check'],
  draft: ['Draft', '', 'pencil'],
  ready: ['Ready', 'acc', 'check'],
  writing: ['Writing', 'warn', 'pencil'],
  published: ['Published', 'good', 'globe'],
  missed: ['Missed', 'warn', 'clock'],
  invited: ['Invited', 'warn', 'mail'],
  active: ['Active', 'good', 'check'],
  removed: ['Removed', 'bad', 'x'],
}
const chip = (s, label) => {
  const [l, k, i] = STATUS[s] ?? [s, '', 'info']
  return `<span class="chip ${k}">${ic(i)}${esc(label ?? l)}</span>`
}
const TEMPLATE = { article: ['Article', 'book-open'], article_accounts: ['Accounts', 'users'], submission: ['Submission', 'upload'], listing: ['Listing', 'globe'], forum_post: ['Forum post', 'message-circle'], sign_up: ['Sign-up', 'log-in'], data_entry: ['Data entry', 'table'], social_share: ['Social share', 'share-2'], seo_fix: ['SEO fix', 'search'], core_launch: ['Token launch', 'rocket'], rh_swap: ['Swap', 'arrow-left-right'], core_liquidity: ['Pool or liquidity', 'droplet'], kre8_launch: ['kre8 launch', 'rocket'], team_work: ['Team work', 'users'] }
// On-chain task types: proof is a transaction hash that the portal reads on chain (never a screenshot).
const CHAIN_T = new Set(['core_launch', 'rh_swap', 'core_liquidity', 'kre8_launch'])
// Empty states: one line and a small moving drawing (a dotted path with a marker riding it), never a blank box.
// One line, never a tall empty box: a small moving drawing (a dotted path with a marker riding it), the sentence, the action.
const art = () => `<svg class="art" viewBox="0 0 56 28" fill="none" aria-hidden="true"><path class="d" d="M2 22c8-14 14 4 22-6s12-12 30-10" stroke="var(--line-2)" stroke-width="2" stroke-linecap="round"/><g class="b"><circle cx="26" cy="15" r="6" fill="var(--surface-2)" stroke="var(--accent)" stroke-width="2"/><path d="m23.4 15 1.8 1.8 3.4-3.6" stroke="var(--accent)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></g></svg>`
// Nothing to show yet: the kit owl (the official file), the sentence, the action. A page that broke shows the alert mark.
const owl = () => `<span class="owl" aria-hidden="true"><img src="/brand/owl/owl-thumbs-up-800.webp" alt="" width="312" height="800" loading="lazy" decoding="async"></span>`
const alertPic = () => `<span class="ic warn">${ic('circle-alert')}</span>`
const empty = (line, action = '', pic = owl()) => `<div class="empty">${pic}<span class="el">${line}</span>${action}</div>`
// Tables show 12 rows, then "Show more".
const body12 = (rows, n = 12) => `<tbody>${rows.slice(0, n).join('')}</tbody>${rows.length > n ? `<tbody hidden data-rest>${rows.slice(n).join('')}</tbody>` : ''}`
const moreBtn = (count, n = 12) => (count > n ? `<div class="row" style="justify-content:center;padding-top:8px"><button class="btn sm" data-showmore>${ic('chevron-down')}Show ${count - n} more</button></div>` : '')
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-showmore]')
  if (!b) return
  $$('[data-rest]', b.closest('.card') ?? document).forEach((x) => (x.hidden = false))
  b.parentElement.remove()
})
/* ------------------------------------------------------------------ charts */
// uPlot (MIT, vendored 1.6.32): one axis, bars or a 2 px line with a light wash, colours from the kit tokens, a table
// for screen readers, redrawn on resize and theme change. Real rows only: an all-zero range shows one plain line.
const charts = new Map()
const cssVar = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim()
const withAlpha = (c, a) => (/^#[0-9a-f]{6}$/i.test(c) ? c + Math.round(a * 255).toString(16).padStart(2, '0') : c)
const fmtUnit = (v, unit) => (unit === 'usd' ? usd(Math.round(v * 100)) : Number(v).toLocaleString('en-US'))
const xOf = (k) => Date.parse(k.length === 7 ? `${k}-15T12:00:00Z` : `${k}T12:00:00Z`) / 1000
function chart(id, title, series, { kind = 'bars', unit = '', height = 160, x = 'day', emptyLine = 'Nothing counted yet. It fills in as work is approved.' } = {}) {
  const sum = series.reduce((a, [, v]) => a + v, 0)
  const args = { series, kind, unit, height, x }
  queueMicrotask(() => requestAnimationFrame(() => drawChart(id, args)))
  const fx = (k) => (x === 'month' ? new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(xOf(k) * 1000) : fmtDay(xOf(k) * 1000))
  // An all-zero range draws no axes: one flat line and one sentence, so a chart is never an empty 0 to 1 grid.
  if (!sum) {
    charts.delete(id)
    return `<figure class="uc uc-none" data-live><figcaption><span class="t">${esc(title)}</span><span class="n">${fmtUnit(0, unit)}</span></figcaption><svg class="flat" viewBox="0 0 200 8" preserveAspectRatio="none" aria-hidden="true"><line x1="0" y1="4" x2="200" y2="4"/></svg><p class="uc-empty">${ic('chart-bar')}${esc(emptyLine)}</p></figure>`
  }
  return `<figure class="uc" data-live><figcaption><span class="t">${esc(title)}</span><span class="n">${fmtUnit(sum, unit)}</span></figcaption>
  <div class="uc-plot" id="${id}" style="height:${height}px" aria-hidden="true"><div class="sk" style="height:100%"></div></div>
  <div class="sr-only"><table><caption>${esc(title)}</caption><tbody>${series.map(([k, v]) => `<tr><th>${fx(k)}</th><td>${fmtUnit(v, unit)}</td></tr>`).join('')}</tbody></table></div></figure>`
}
function drawChart(id, args) {
  const el = document.getElementById(id)
  if (!el || !el.isConnected) return
  charts.get(id)?.u.destroy()
  el.innerHTML = ''
  const { series, kind, unit, height, x } = args
  const acc = cssVar('--accent') || '#3d7cff'
  const line = cssVar('--line') || '#223'
  const muted = cssVar('--muted') || '#889'
  const font = '500 11px "JetBrains Mono", ui-monospace, monospace'
  const tip = document.createElement('div')
  tip.className = 'uc-tip'
  const fx = (s) => (x === 'month' ? new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' }).format(s * 1000) : fmtDay(s * 1000))
  const u = new uPlot(
    {
      width: Math.max(120, el.clientWidth),
      height,
      legend: { show: false },
      padding: [8, 12, 0, 0],
      cursor: { y: false, drag: { x: false, y: false }, points: { size: 8, fill: acc, stroke: acc } },
      scales: { x: { time: true, range: (_u, min, max) => (kind === 'bars' && series.length > 1 ? [min - (max - min) / (series.length - 1) / 2, max + (max - min) / (series.length - 1) / 2] : [min, max]) }, y: { range: (_u, _min, max) => [0, Math.max(1, Math.ceil(max * 1.15))] } },
      axes: [
        // one label under every bar (or every second, third... when they would touch), on the day it belongs to
        // a label that would run past either edge of the plot is left out (the gate checks none is cut)
        { stroke: muted, font, size: 28, grid: { show: false }, ticks: { show: false }, splits: (uu) => { const xs = uu.data[0]; const n = Math.max(1, Math.ceil(xs.length / Math.max(1, (uu.bbox.width / devicePixelRatio) / 64))); return xs.filter((_, i) => (xs.length - 1 - i) % n === 0) }, values: (uu, vals) => vals.map((v) => {
          const lab = fx(v)
          const px = uu.valToPos(v, 'x')
          const half = (lab.length * 6.6) / 2
          return px - half < -40 || px + half > uu.bbox.width / devicePixelRatio ? '' : lab
        }) },
        { stroke: muted, font, size: 48, space: height < 130 ? 20 : 32, grid: { stroke: line, width: 1 }, ticks: { show: false }, values: (_u, vals) => vals.map((v) => (Number.isInteger(v) ? fmtUnit(v, unit) : '')) },
      ],
      series: [
        {},
        kind === 'bars'
          ? { stroke: acc, fill: acc, width: 0, points: { show: false }, paths: uPlot.paths.bars({ size: [0.62, 24], radius: 0.2 }) }
          : { stroke: acc, width: 2, fill: withAlpha(acc, 0.1), points: { show: false } },
      ],
      hooks: {
        setCursor: [
          (uu) => {
            const i = uu.cursor.idx
            if (i == null) return tip.classList.remove('on')
            tip.textContent = `${fx(uu.data[0][i])}: ${fmtUnit(uu.data[1][i], unit)}`
            tip.style.left = `${uu.valToPos(uu.data[0][i], 'x')}px`
            tip.classList.add('on')
          },
        ],
      },
    },
    [series.map(([k]) => xOf(k)), series.map(([, v]) => v)],
    el,
  )
  el.append(tip)
  charts.set(id, { u, args })
}
new ResizeObserver(() => {
  for (const [id, c] of charts) {
    const el = document.getElementById(id)
    if (!el?.isConnected) {
      c.u.destroy()
      charts.delete(id)
    } else if (Math.abs(el.clientWidth - c.u.width) > 2) c.u.setSize({ width: Math.max(120, el.clientWidth), height: c.args.height })
  }
}).observe(document.documentElement)
const redrawCharts = () => [...charts.keys()].forEach((id) => drawChart(id, charts.get(id).args))
// The last 30 Pacific days as [day, value], from a { day: value } map: a sparse set still draws a full chart.
const days30 = (map) => Array.from({ length: 30 }, (_, i) => laDay(Date.now() - (29 - i) * 86_400_000)).map((d) => [d, map[d] ?? 0])
const total = (s) => s.reduce((a, [, v]) => a + v, 0)

function dialog(title, body, footer) {
  let d = $('#dlg')
  if (!d) {
    d = document.createElement('dialog')
    d.id = 'dlg'
    document.body.append(d)
    d.addEventListener('click', (e) => {
      if (e.target === d || e.target.closest('[data-x]')) d.close()
    })
  }
  d.onclick = d.onchange = d.oninput = d.onkeydown = null
  const toasts = $('.gls-toasts', d) // the answer to the last press stays on screen when the window is drawn again
  toasts?.remove()
  d.innerHTML = `<div class="dh"><h2>${title}</h2><button class="icon-btn" data-x aria-label="Close">${ic('x')}</button></div><div class="db">${body}</div>${footer ? `<div class="df">${footer}</div>` : ''}`
  if (toasts) d.append(toasts)
  if (!d.open) d.showModal()
  return d
}
const closeDialog = () => $('#dlg')?.close()
const doneReload = () => {
  closeDialog()
  render()
}
const formData = (root) => Object.fromEntries($$('[name]', root).map((el) => [el.name, el.type === 'checkbox' ? el.checked : el.value]))
const productSelect = (name = 'product', sel = '') => `<select name="${name}">${state.products.map((p) => `<option value="${p.id}" ${p.id === sel ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>`
const dueInput = () => `<input type="date" name="due">`
const dueTs = (v) => (v ? Date.parse(`${v}T23:59:00-08:00`) : null)
// "?" next to a hard word or field: a small popover in plain words. Click or Enter opens it, Escape or a click outside closes.
const tip = (text, label = 'What is this?') => `<span class="tipw"><button type="button" class="tip" data-tip aria-expanded="false" aria-label="${esc(label)}">?</button><span class="tip-pop" role="tooltip" hidden>${text}</span></span>`
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-tip]')
  for (const o of $$('[data-tip][aria-expanded="true"]')) if (o !== b) (o.setAttribute('aria-expanded', 'false'), (o.nextElementSibling.hidden = true))
  if (!b) return
  e.preventDefault()
  const open = b.getAttribute('aria-expanded') !== 'true'
  b.setAttribute('aria-expanded', String(open))
  b.nextElementSibling.hidden = !open
})
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') for (const o of $$('[data-tip][aria-expanded="true"]')) (o.setAttribute('aria-expanded', 'false'), (o.nextElementSibling.hidden = true))
})
// A short "How this works" on each page that needs one: closed by default, three or four steps.
const HOWTO = {
  tasks: ['New tasks come every day at midnight Pacific, and every Monday for the week. Press "Take it" on one you can finish: its window opens with the steps.', 'Do the steps, then send what it asks for: a link, a screenshot or a short note.', 'A reviewer approves it or sends it back with a reason. Approved work counts to your week.', 'A daily task nobody takes by its time closes and shows as missed. So does one that is not finished.'],
  listings: ['Pick a site and press Start. It is yours and locked for everyone else.', 'Copy each field from the kit into the site. The logo files are the official ones.', 'Paste the link of your listing. The portal reads it, marks it live and pays the points. It looks again every week.'],
  posts: ['Pick an approved text and press "Post this".', 'Post it on the site you named, word for word.', 'Send the link in the task. One text goes on one site once.'],
  share: ['Copy your own link for a product. Every click and sign-up through it counts to you.', 'Use the approved banners and videos as they are.', 'Sign-ups count once the new account does its first real action.'],
  seo: ['Each product has keywords with the position you last saw.', 'Open a page fix and tick the checklist as you go.', 'Add backlinks when you find them; they are checked by hand for now.'],
  points: ['Points come from verified sign-ups, approved posts and listings.', 'They wait out the hold, then count towards the monthly run.', 'You are paid in USDC on Base to the wallet you proved on Me.'],
}
const howto = (k) => `<details class="howto"><summary>${ic('info')}How this works</summary><ol>${HOWTO[k].map((x) => `<li>${x}</li>`).join('')}</ol></details>`
const copyBtn = (text, label = 'Copy') => `<button class="btn sm" data-copy="${esc(text)}">${ic('copy')}${label}</button>`
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-copy]')
  if (!b) return
  try {
    await navigator.clipboard.writeText(b.dataset.copy)
    toast('Copied', { kind: 'good', ms: 1800 })
  } catch {
    toast('Copy did not work here. Select the text and copy it by hand.', { kind: 'warning' })
  }
})
const productFilter = (base, prods, sel) => (prods.length > 1 ? `<div class="row chips"><a class="chip ${sel ? '' : 'acc'}" href="${base}" data-link style="text-decoration:none">${ic('layers')}All</a>${prods.map((p) => `<a class="chip ${sel === p ? 'acc' : ''}" href="${base}?product=${p}" data-link style="text-decoration:none">${esc(product(p).name)}</a>`).join('')}</div>` : '')

/* -------------------------------------------------------------------- home */
const laHour = (ts) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: LA, hour: 'numeric', minute: 'numeric', hour12: false }).formatToParts(new Date(ts)).map((x) => [x.type, x.value]))
  return (Number(p.hour) % 24) + Number(p.minute) / 60
}
function dayline(tasks) {
  // 8 AM to 8 PM Pacific. A task sits at its due time today; older open work piles at the left edge in red.
  const pos = (h) => Math.max(0, Math.min(100, ((h - 8) / 12) * 100))
  const today = laDay(Date.now())
  const ticks = tasks
    .filter((t) => t.dueAt && (t.overdue || laDay(t.dueAt) === today))
    .map((t) => {
      const h = laDay(t.dueAt) !== today ? 8 : laHour(t.dueAt)
      const cls = t.status === 'approved' ? 'ok' : t.status === 'submitted' ? 'sent' : t.overdue ? 'late' : ''
      return `<button class="tick ${cls}" style="left:${pos(h)}%" data-task="${t.id}" aria-label="${esc(t.title)}, ${t.overdue ? 'overdue' : 'due today'}" title="${esc(t.title)}"></button>`
    })
  const now = pos(laHour(Date.now()))
  return `<div class="dayline" role="group" aria-label="Tasks due today"><div class="axis"></div><div class="done" style="width:${now}%"></div>${ticks.join('')}<div class="now" style="left:${now}%"></div><div class="hours"><span>8 AM</span><span>11</span><span>2 PM</span><span>5</span><span>8 PM</span></div></div>`
}
// "by 5 PM" today, "by Thu" later this week: a day of work reads in clock times, not dates
const fmtClock = (ts) => new Intl.DateTimeFormat('en-US', { timeZone: LA, hour: 'numeric', minute: '2-digit' }).format(ts).replace(':00', '')
const fmtBy = (ts) => (laDay(ts) === laDay(Date.now()) ? `By ${fmtClock(ts)}` : `By ${new Intl.DateTimeFormat('en-US', { timeZone: LA, weekday: 'short' }).format(ts)}, ${fmtClock(ts)}`)
const minutesOf = (t) => (t.routine?.minutes ? `<span class="row" style="gap:4px;flex-wrap:nowrap">${ic('clock')}${t.routine.minutes} min</span>` : '')
// A task nobody has yet: what, for which product, how long, by when, and one button.
const takeRow = (t) => `<div class="item take"><span class="ic">${pmark(t.product)}</span><button type="button" class="tk" data-task="${t.id}"><span class="t">${esc(t.title)}</span><span class="s">${esc(product(t.product).name)}${minutesOf(t)}${t.dueAt ? (t.overdue ? `<span class="late">${fmtBy(t.dueAt).replace('By', 'Was due')}</span>` : `<span>${fmtBy(t.dueAt)}</span>`) : ''}</span></button><button type="button" class="btn sm pri" data-take="${t.id}" aria-label="Take it: ${esc(t.title)}">${ic('plus')}Take it</button></div>`
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-take]')
  if (!b || b.disabled) return
  b.disabled = true
  const id = Number(b.dataset.take)
  await act(() => api(`/api/tasks/${id}/assign`, { assigneeId: state.me.id }), 'It is yours', () => {
    render()
    return openTask(id, 'steps')
  })
  if (b.isConnected) b.disabled = false
})
const taskRow = (t) => {
  const [tl, ti] = TEMPLATE[t.template] ?? [t.template, 'circle-check']
  const due = t.dueAt && t.routine && !t.overdue && (t.status === 'open' || t.status === 'rejected') ? `<span>${fmtBy(t.dueAt)}</span>` : t.dueAt ? (t.overdue ? `<span class="chip bad">${ic('circle-alert')}Overdue, ${fmtDay(t.dueAt)}</span>` : `<span>Due ${fmtDay(t.dueAt)}</span>`) : ''
  return `<button class="item" data-task="${t.id}"><span class="ic">${ic(ti)}</span><span><span class="t">${esc(t.title)}</span><span class="s">${pmark(t.product)}${esc(product(t.product).name)}<span>${tl}</span>${minutesOf(t)}${due}${t.assignee && state.areas.manage ? `<span class="row" style="gap:4px">${ic('user')}${esc(t.assignee)}</span>` : ''}</span></span>${t.onchain && t.status === 'submitted' ? chainChip(t) : chip(t.status)}</button>`
}
// Where a task stands: the state that is true now is marked, the ones behind it are filled. Sent back is yours again.
const STEPS = ['Open', 'Yours', 'In review', 'Done']
const stepOf = (t) => (t.status === 'approved' ? 3 : t.status === 'submitted' ? 2 : t.assigneeId ? 1 : 0)
// What the automatic check found: held for the 7-day re-read, checked, waiting for a reviewer, or reviewed by hand.
const VSTATE = { checking: ['Being checked', '', 'refresh-cw'], holding: ['Held for the 7-day check', 'acc', 'clock'], verified: ['Checked by the portal', 'good', 'badge-check'], needs_review: ['Needs a reviewer', 'warn', 'eye'], error: ['Check will run again', 'warn', 'refresh-cw'], gone: ['Post deleted', 'bad', 'circle-alert'], failed: ['Check failed', 'bad', 'circle-alert'] }
// What the chain check said, in the owner's three words, with the explorer link to see it yourself.
const CRESULT = { verified: ['Verified', 'good', 'badge-check'], not_found: ['Not found', 'bad', 'circle-alert'], wrong_wallet: ['Wrong wallet', 'bad', 'wallet'], wrong_action: ['Not this action', 'bad', 'circle-alert'], failed_tx: ['Transaction failed', 'bad', 'circle-alert'], too_early: ['Before the task', 'bad', 'clock'], no_wallet: ['No wallet proven', 'warn', 'wallet'], bad_proof: ['Not a hash', 'bad', 'hash'], used: ['Already used', 'bad', 'circle-alert'], pending: ['Not in a block yet', 'warn', 'clock'], rpc: ['Chain not read yet', 'warn', 'refresh-cw'], not_open: ['Not open yet', 'warn', 'clock'] }
const chainChip = (t) => {
  const r = t.onchain?.result
  if (!r && t.verifyState === 'checking') return `<span class="chip">${ic('refresh-cw')}Reading the chain</span>`
  const [l, k, i] = CRESULT[r] ?? []
  return l ? `<span class="chip ${k}" data-chain-result="${r}">${ic(i)}${l}</span>` : ''
}
const chainNote = (t) => {
  const o = t.onchain
  if (!o || !(o.result || t.verifyNote)) return ''
  const [, k] = CRESULT[o.result] ?? ['', '']
  const link = o.explorer ? `<a class="btn sm" href="${esc(o.explorer)}" target="_blank" rel="noopener noreferrer">${ic('external-link')}See it on ${esc(o.chainName ?? 'the explorer')}</a>` : ''
  return `<div class="note ${k === 'good' ? 'good' : k === 'bad' ? 'bad' : ''}" data-chain-note>${ic((CRESULT[o.result] ?? [])[2] ?? 'refresh-cw')}<div class="stack" style="gap:6px"><span><b>${(CRESULT[o.result] ?? ['Being checked'])[0]}.</b> ${esc(t.verifyNote ?? '')}</span>${o.txHash ? `<span class="s"><span class="mono">${esc(o.txHash.slice(0, 10))}…${esc(o.txHash.slice(-8))}</span>${o.chainName ? ` on ${esc(o.chainName)}` : ''}</span>` : ''}${link}</div></div>`
}
const verifyNote = (t) => {
  if (t.onchain) return chainNote(t)
  if (t.byHand) return `<p class="note">${ic('user')}<span>Reviewed by hand. No automatic check could read this one.</span></p>`
  const v = VSTATE[t.verifyState]
  if (!v || t.verifyState === 'failed') return ''
  return `<p class="note ${v[1] === 'good' ? 'good' : v[1] === 'bad' ? 'bad' : ''}">${ic(v[2])}<span><b>${v[0]}.</b> ${esc(t.verifyNote ?? '')}${t.recheckAt && t.verifyState === 'holding' ? ` Read again ${fmtDay(t.recheckAt)}.` : ''}</span></p>`
}
const stepper = (t) => {
  const at = stepOf(t)
  const name = (s, i) => (i !== 1 ? s : t.status === 'rejected' ? 'Sent back' : t.assigneeId && t.assigneeId !== state.me.id ? 'Taken' : s)
  return `<ol class="steps" aria-label="Progress">${STEPS.map((s, i) => `<li class="${i < at || at === 3 ? 'done' : i === at ? 'on' : ''}${i === 1 && t.status === 'rejected' ? ' back' : ''}" ${i === at ? 'aria-current="step"' : ''}><i></i><span>${name(s, i)}</span></li>`).join('')}</ol>`
}
const byDue = (a, b) => (b.overdue - a.overdue) || (a.dueAt ?? Infinity) - (b.dueAt ?? Infinity) || a.id - b.id
const initials = (n) => String(n || '?').split(/[\s._-]+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('')
const avatar = (n, me) => `<span class="av ${me ? 'me' : ''}" aria-hidden="true">${esc(initials(n))}</span>`
// Work that never runs out: a free listing, or an approved forum text for roles without Listings.
const alwaysOn = (cls = '') => (state.areas.listings ? `<a class="btn ${cls}" href="/listings" data-link>${ic('globe')}Take a listing</a>` : `<a class="btn ${cls}" href="/posts" data-link>${ic('message-circle')}Pick a forum post</a>`)
// Your day: the ring fills as each task is sent in; the streak counts days finished in a row.
function dayCard(home) {
  const d = home.day
  const rows = d.list.map((t) => (t.status === 'open' || t.status === 'rejected' ? taskRow(t) : `<button class="item isdone" data-task="${t.id}"><span class="ic ok">${ic('check')}</span><span><span class="t">${esc(t.title)}</span><span class="s">${pmark(t.product)}${esc(product(t.product).name)}</span></span>${chip(t.status)}</button>`))
  const left = d.total - d.done
  return part('day-p', 'calendar', 'Your day', `<span class="chip ${home.streak ? 'warn' : ''}">${ic('flame')}${home.streak ? `${home.streak} ${home.streak === 1 ? 'day' : 'days'} in a row` : 'No streak yet'}</span>`, `<div class="card day" data-live><div class="sw-head">${d.total ? ring(d.done, d.total) : owl()}<div class="grow"><h2>${!d.total ? 'Nothing taken yet' : left ? `${left} left` : 'All sent in'}</h2><p class="hint">${!d.total ? 'Tasks you take show here.' : left ? (d.minutesLeft ? `About ${d.minutesLeft} minutes.` : 'Due today.') : `${d.done} of ${d.total} done today.`}</p></div>${mark3d()}</div>
  ${rows.length ? `${left ? dayline(d.list) : ''}<div class="list">${rows.slice(0, 12).join('')}</div>` : ''}${d.week.length ? `<h3>${ic('calendar')}Coming up</h3><div class="list">${d.week.slice(0, 6).map(taskRow).join('')}</div>` : ''}
  ${d.openToday + d.openWeek && !d.suggest.length ? `<a class="btn sm" href="/tasks/open" data-link>${ic('search')}${d.openToday} open today, ${d.openWeek} this week</a>` : ''}</div>`)
}
function nextUp(next, home) {
  const d = home.day
  // Today's own work is done, or nothing taken yet: what to take next, right here, never an empty page.
  if (!next && d.suggest.length)
    return part('nx-p', 'circle-check', 'Next up', '', `<section class="card next" aria-labelledby="nx-h"><div class="row"><h2 id="nx-h">${d.total ? 'Done for today. Want one more' : 'Pick your first task for today'}</h2><a class="btn sm sp" href="/tasks/open" data-link>${ic('arrow-right')}All ${d.openToday + d.openWeek + d.openLaunch} open</a></div><div class="list">${d.suggest.map(takeRow).join('')}</div></section>`)
  // Nothing due: one slim strip with the way to find work, never a tall empty card.
  if (!next)
    return part('nx-p', 'circle-check', 'Next up', '', `<section class="card next slim" aria-labelledby="nx-h">${art()}<div class="grow"><h2 id="nx-h">${d.total ? 'Done for today' : 'Nothing waiting on you'}</h2><p class="hint">New tasks come at midnight Pacific. ${state.areas.listings ? 'A listing is always there to do.' : 'A forum answer is always there to do.'}</p></div>${alwaysOn('pri')}</section>`)
  const [tl, ti] = TEMPLATE[next.template] ?? [next.template, 'circle-check']
  const label = next.status === 'rejected' ? 'Fix and send again' : 'Open the task'
  return part('nx-p', 'circle-check', 'Next up', next.dueAt ? `<span class="chip ${next.overdue ? 'bad' : 'acc'}">${ic('clock')}${next.overdue ? 'Overdue, ' : 'Due '}${fmtTime(next.dueAt)}</span>` : '', `<section class="card next" aria-labelledby="nx-h">
  <h2 id="nx-h">${esc(next.title)}</h2><div class="s row">${pmark(next.product)}<span>${esc(product(next.product).name)}</span><span class="chip">${ic(ti)}${tl}</span></div>${stepper(next)}
  <div class="row"><button class="btn pri grow" data-task="${next.id}">${ic('arrow-right')}${label}</button>${home.tasks.open + home.tasks.rejected > 1 ? `<a class="btn" href="/tasks" data-link>${ic('arrow-right')}${home.tasks.open + home.tasks.rejected - 1} more</a>` : ''}</div></section>`)
}
// The stat tile, same anatomy as the Command Center KPI tile: icon and label, the figure with a sparkline, one foot line.
// The figure counts up once on first draw. A series with no data draws a slim dashed line, never an empty chart.
const tile = (icon, label, value, sub, series, cls = '', fmt = 'int') => {
  const n = typeof value === 'number' ? value : null
  const shown = n == null ? value : fmt === 'usd' ? usd(Math.round(n * 100)) : n.toLocaleString('en-US')
  const spk = series ? (total(series) ? sparkSvg(series.map(([, v]) => v), label) : '<span class="flat-s" aria-hidden="true"></span>') : ''
  return `<div class="card tile kpi ${cls}" ${series ? 'data-live' : ''}><span class="k">${ic(icon)}<span class="kl">${label}</span></span><span class="kpi-m"><b class="big" ${n != null ? `data-count="${n}" data-fmt="${fmt}"` : ''}>${shown}</b>${spk}</span><small>${sub}</small></div>`
}
// gl-stat callers now draw the same tile (one family across the portal)
const stat = (label, value, spark, attrs = '') => tile(STAT_ICON[label] ?? 'activity', esc(label), value, spark ? (total(spark) ? 'Last 30 days' : 'None in the last 30 days') : '', spark ? spark.slice(-14) : null, '', /unit="usd"/.test(attrs) ? 'usd' : 'int')
const STAT_ICON = { 'Tasks approved': 'circle-check', 'Link clicks': 'link', 'Verified sign-ups': 'log-in', 'Paid out': 'wallet', Points: 'coins', Keywords: 'search', 'In the top 10': 'trending-up', 'Page fixes open': 'circle-check', 'Backlinks live': 'link', Employees: 'users', Ambassadors: 'megaphone', 'Unmatched transfers': 'circle-alert' }
// A tile whose figure is not what it was at the last draw of this page lights up once (kit: gls-lit).
const lastFig = new Map()
function countUp() {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches
  for (const el of $$('[data-count]')) {
    const to = Number(el.dataset.count)
    const key = `${location.pathname}|${el.closest('.kpi')?.querySelector('.kl')?.textContent ?? ''}`
    const was = lastFig.get(key)
    lastFig.set(key, to)
    if (was !== undefined && was !== to) lit(el.closest('.card') ?? el)
    if (still || !to) continue
    const f = el.dataset.fmt === 'usd' ? (v) => usd(Math.round(v * 100)) : (v) => Math.round(v).toLocaleString('en-US')
    const t0 = performance.now()
    const step = (t) => {
      const k = Math.min(1, (t - t0) / 600)
      el.textContent = f(k === 1 ? to : to * (1 - Math.pow(1 - k, 3)))
      if (k < 1 && el.isConnected) requestAnimationFrame(step)
    }
    requestAnimationFrame(step)
  }
}
function sparkSvg(vals, label) {
  const hi = Math.max(...vals, 1)
  const w = 96
  const pts = vals.map((v, i) => `${((i / Math.max(1, vals.length - 1)) * (w - 4) + 2).toFixed(1)},${(22 - (v / hi) * 18).toFixed(1)}`).join(' ')
  return `<svg class="spk" viewBox="0 0 ${w} 24" width="${w}" height="24" role="img" aria-label="${esc(label)}, last ${vals.length} days: ${vals.join(', ')}"><polyline points="${pts}" fill="none" stroke="var(--gl-series-1)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="${pts.split(' ').pop().split(',')[0]}" cy="${pts.split(' ').pop().split(',')[1]}" r="2.5" fill="var(--gl-series-1)"/></svg>`
}
// Your first day: a different start for each role (core.mjs FIRST_DAY), each step ticked from what the person really did,
// and a practice task at the end. Hidden once done or dismissed.
const FIRST = {
  tour: ['Take the two-minute tour', '', 'play'],
  share: ['Open your own link once', '/share', 'share-2'],
  task: ['Send in your first task', '/tasks/open', 'circle-check'],
  wallet: ['Prove your payout wallet', '/me#wallet', 'wallet'],
  listing: ['Take your first listing', '/listings', 'globe'],
  seofix: ['Take your first SEO fix', '/tasks/open', 'search'],
  routines: ["Press Make today's tasks now", '/routines', 'refresh-cw'],
  invite: ['Invite your first person', '/people', 'users'],
  review: ['Review the first work sent in', '/tasks/review', 'eye'],
  practice: ['Finish with a practice task', '', 'pencil'],
}
function started(st) {
  if (!st) return ''
  const keys = Object.keys(st)
  const done = keys.filter((k) => st[k]).length
  const item = (k) => {
    const [label, href, icon] = FIRST[k]
    const inner = `<span class="ic">${ic(st[k] ? 'check' : icon)}</span><span>${label}</span>`
    return href ? `<a class="gsi ${st[k] ? 'ok' : ''}" href="${href}" data-link>${inner}</a>` : `<button type="button" class="gsi ${st[k] ? 'ok' : ''}" data-${k}>${inner}</button>`
  }
  return `<section class="card started" aria-labelledby="gs-h"><div class="sw-head">${ring(done, keys.length)}<div class="grow"><h2 id="gs-h">Your first day</h2><p class="hint">${keys.length - done} left. Each one ticks itself when you do it.</p></div><button class="icon-btn" data-hidestarted aria-label="Hide your first day" title="Hide">${ic('x')}</button></div>
  <div class="gs">${keys.map(item).join('')}</div></section>`
}
// The tour: five steps, each on the real screen it talks about, with that part outlined. It opens by itself on the first
// sign-in, can be skipped at any step (Escape too), and starts again from Help on Me or from Learn.
const TOUR = () => [
  ['house', 'Today', 'Your next task and your day are here. The ring fills as you send work in.', '/', '.t-lead'],
  ['circle-check', 'Take a task', 'Each row shows the time it takes and when it is due. Press Take it and it is yours.', '/tasks/open', '.tg, .list'],
  ['graduation-cap', 'Learn how', 'Short guides with pictures of these screens. Every task links to its own.', '/learn', '.lsg'],
  ['upload', 'Send proof', 'Open your task under Mine and send the link, screenshot or note. A lead reads it and answers.', '/tasks', '.gls-vtabs'],
  state.areas.points ? ['coins', 'Points', 'Approved work can earn points. They wait out a hold, then count towards the monthly run.', '/points', '.card'] : ['wallet', 'Your pay', 'You have a monthly amount in place of points. Prove your payout wallet here.', '/me', '#wallet'],
]
let tourFrom = null
// the panels a phone had open before the tour: its steps open others, and ending it puts these back
let tourPv = null
const pvKeys = () => Object.keys(sessionStorage).filter((k) => k.startsWith('team-pv:'))
const pvSaved = () => { try { return pvKeys().map((k) => [k, sessionStorage.getItem(k)]) } catch { return [] } }
const pvRestore = (l) => { try { pvKeys().forEach((k) => sessionStorage.removeItem(k)); l.forEach(([k, v]) => sessionStorage.setItem(k, v)) } catch { /* private mode */ } }
const tourMark = (sel) => {
  $$('.tour-hi').forEach((x) => x.classList.remove('tour-hi'))
  const el = sel && $(`main ${sel.replaceAll(', ', ', main ')}`)
  $$('.gls-side .gls-nav a, .gls-ptabs a').filter((a) => sel && a.classList.contains('gls-on')).forEach((a) => a.classList.add('tour-hi'))
  if (!el) return
  pvReveal(el)
  el.classList.add('tour-hi')
  el.scrollIntoView({ block: 'start', behavior: 'instant' })
  window.scrollBy({ top: -84, behavior: 'instant' })
}
function tour(i = 0) {
  const steps = TOUR()
  const [icon, title, text, path, sel] = steps[i]
  if (i === 0 && tourFrom == null) {
    tourFrom = location.pathname + location.search + location.hash
    tourPv = pvSaved()
  }
  const d = dialog(`${ic(icon)}${title}`, `<p class="tour-t">${text}</p><div class="tour-dots" role="img" aria-label="Step ${i + 1} of ${steps.length}">${steps.map((_, j) => `<i class="${j === i ? 'on' : ''}"></i>`).join('')}</div>`, `<button class="btn" data-tskip>Skip the tour</button><span class="sp"></span>${i ? `<button class="btn" data-tprev>${ic('arrow-left')}Back</button>` : ''}<button class="btn pri" data-tnext>${i === steps.length - 1 ? `${ic('check')}Done` : `${ic('arrow-right')}Next`}</button>`)
  d.classList.add('tour')
  d.dataset.step = i
  $('[data-tnext]', d).focus()
  const here = () => d.open && d.dataset.step === String(i)
  if (location.pathname === path && $('main h1')) tourMark(sel)
  else {
    history.replaceState(null, '', path)
    render().then(() => here() && tourMark(sel))
  }
  const finish = () => {
    tourMark('')
    d.classList.remove('tour')
    delete d.dataset.step
    state.me.tourDone = true
    history.replaceState(null, '', tourFrom ?? '/')
    if (tourPv) pvRestore(tourPv)
    tourFrom = tourPv = null
    // the first-day list ticks it at once
    api('/api/me/onboarding', { tour: true }).catch(() => {}).then(() => render()).then(() => window.scrollTo(0, 0))
  }
  d.addEventListener('close', finish, { once: true })
  d.onclick = (ev) => {
    if (ev.target.closest('[data-tskip]')) return d.close()
    const to = ev.target.closest('[data-tprev]') ? i - 1 : ev.target.closest('[data-tnext]') ? i + 1 : null
    if (to == null) return
    if (to === steps.length) return d.close()
    d.removeEventListener('close', finish)
    tour(to)
  }
}
document.addEventListener('click', async (e) => {
  if (e.target.closest('[data-tour]')) return (closeMore(), tour(0))
  if (e.target.closest('[data-hidestarted]')) return act(() => api('/api/me/onboarding', { hideStarted: true }), 'Hidden. The tour stays in Help.', render)
  if (e.target.closest('[data-practice]')) {
    const o = await act(() => api('/api/practice', {}))
    if (o) openTask(o.id)
  }
  const h = e.target.closest('[data-how]')
  if (h) {
    e.preventDefault()
    closeDialog()
    go(h.getAttribute('href'))
  }
})
/* ------------------------------------------------------------------- learn */
// Eight guides with pictures of these screens, and one card per kind of work. What a person has seen is kept on their
// account, so a guide goes on where they left it, on any device.
const LEARN_OF = { listing: '/learn/listing', share: '/learn/share' }
let learnAt = null // { id, i }: the step on screen
const learnPic = (l, i, n) => {
  const x = l.steps[i].shot
  if (!x) return ''
  const src = (t) => `/learn/${l.id}-${i + 1}-${t}.webp`
  const [left, top, w, h] = x.box
  const img = (t) => `<img class="on-${t}" src="${src(t)}" alt="" width="${x.w}" height="${x.h}" ${n ? 'loading="lazy"' : ''} decoding="async">`
  return `<div class="ls-pic" style="--x:${left}%;--y:${top}%;--w:${w}%;--h:${h}%">${img('dark')}${img('light')}<i class="ls-ring"></i>${w < 45 && h < 30 ? '<i class="ls-tap"></i>' : ''}</div>`
}
async function pageLearn(sub) {
  const d = await api('/api/learn')
  const l = d.lessons.find((x) => x.id === sub)
  if (l) return lessonPage(d, l)
  if (sub) return workPage(d)
  const next = d.lessons.find((x) => x.id === d.next)
  const state_ = (x) => (x.finished ? `<span class="chip good">${ic('check')}Done</span>` : x.done.length ? `<span class="chip acc">${x.done.length} of ${x.steps.length}</span>` : `<span class="chip">${ic('clock')}${x.minutes} min</span>`)
  const card = (x) => `<a class="card lsc ${x.finished ? 'ok' : ''}" href="/learn/${x.id}" data-link>${learnPic(x, 0, 1)}<span class="lsc-t">${ic(x.icon)}<b>${esc(x.title)}</b></span><span class="lsc-s"><span class="lsc-d" aria-hidden="true">${x.steps.map((_, i) => `<i class="${x.done.includes(i) ? 'on' : ''}"></i>`).join('')}</span>${state_(x)}</span></a>`
  return `${head('Learn', 'Short guides with pictures of these screens.', `<button class="btn" data-practice>${ic('pencil')}Practice task</button><button class="btn" data-tour>${ic('play')}Take the tour</button>`)}
  <div class="stack">
  <section class="card" data-live aria-labelledby="ln-h"><div class="sw-head">${ring(d.done, d.lessons.length)}<div class="grow"><h2 id="ln-h">${next ? `Next: ${esc(next.title)}` : 'You have done every guide'}</h2><p class="hint">${next ? `${next.steps.length} short steps, about ${next.minutes} minutes.` : 'Open one again any time.'}</p></div>${next ? `<a class="btn pri" href="/learn/${next.id}" data-link>${ic('play')}${next.done.length ? 'Go on' : 'Start'}</a>` : ''}</div></section>
  <div class="lsg">${d.lessons.map(card).join('')}</div>
  <section class="card" aria-labelledby="lw-h"><h2 id="lw-h">${ic('book-open')}What good work looks like</h2><div class="gs gsw">${d.cards.map((g) => `<a class="gsi" href="/learn/work#${g.id}" data-how><span class="ic">${ic(g.icon)}</span><span>${esc(g.title)}</span></a>`).join('')}</div></section></div>`
}
function lessonPage(d, l) {
  // a guide opens where it was left; done ones start again
  const first = l.finished ? 0 : Math.max(0, l.steps.findIndex((_, i) => !l.done.includes(i)))
  const i = learnAt?.id === l.id ? learnAt.i : first
  learnAt = { id: l.id, i }
  const x = l.steps[i]
  const last = i === l.steps.length - 1
  const after = d.lessons.find((y) => !y.finished && y.id !== l.id)
  return `<a href="/learn" data-link class="row muted back">${ic('arrow-left')}Learn</a>${head(esc(l.title), `Step ${i + 1} of ${l.steps.length}`)}
  <section class="card ls" data-lesson="${l.id}" data-i="${i}">
    <figure class="ls-f">${learnPic(l, i)}<figcaption class="hint">The real screen, with sample people and numbers.</figcaption></figure>
    <div class="ls-b"><ol class="ls-d" aria-label="Steps">${l.steps.map((y, k) => `<li><button type="button" data-lgo="${k}" class="${k === i ? 'on' : l.done.includes(k) ? 'ok' : ''}" ${k === i ? 'aria-current="step"' : ''} aria-label="Step ${k + 1}: ${esc(y.title)}"><i></i></button></li>`).join('')}</ol>
      <div class="ls-w" aria-live="polite"><h2>${esc(x.title)}</h2><p>${esc(x.text)}</p></div>
      <div class="row ls-a">${i ? `<button type="button" class="btn" data-lgo="${i - 1}">${ic('arrow-left')}Back</button>` : ''}<button type="button" class="btn pri" data-lnext>${last ? `${ic('check')}Done` : `${ic('arrow-right')}Next`}</button></div>
      <div class="ls-m">${l.go ? `<a class="btn sm" href="${esc(l.go.href)}" data-link>${ic('external-link')}${esc(l.go.label)}</a>` : ''}${l.more ? `<a class="btn sm" href="/learn/work#${l.more}" data-how>${ic('book-open')}A good example</a>` : ''}${last && after ? `<a class="btn sm" href="/learn/${after.id}" data-lafter>${ic('arrow-right')}Next guide: ${esc(after.title)}</a>` : ''}</div></div>
  </section>`
}
document.addEventListener('click', async (e) => {
  const box = $('[data-lesson]')
  if (!box) return
  const id = box.dataset.lesson
  const i = Number(box.dataset.i)
  const g = e.target.closest('[data-lgo]')
  const nx = e.target.closest('[data-lnext]')
  const af = e.target.closest('[data-lafter]')
  if (!g && !nx && !af) return
  if (af) e.preventDefault()
  if (nx || af) {
    nx && (nx.disabled = true)
    const o = await act(() => api('/api/learn', { lesson: id, step: i }))
    if (!o) return nx && (nx.disabled = false)
    const l = o.lessons.find((x) => x.id === id)
    if (af) return ((learnAt = null), go(af.getAttribute('href')))
    if (i === l.steps.length - 1) {
      learnAt = null
      toast(l.finished ? `Guide done: ${l.title}` : 'Some steps of this guide are still open.', { kind: l.finished ? 'good' : 'info' })
      return go('/learn')
    }
  }
  learnAt = { id, i: g ? Number(g.dataset.lgo) : i + 1 }
  await render()
  $('[data-lnext]')?.focus({ preventScroll: true })
})
document.addEventListener('keydown', (e) => {
  if (!$('[data-lesson]') || $('#dlg')?.open || e.target.matches?.('input, textarea, select')) return
  if (e.key === 'ArrowRight') $('[data-lnext]')?.click()
  if (e.key === 'ArrowLeft') $('.ls-a [data-lgo]')?.click()
})
function workPage(d) {
  const card = (g) => `<section class="card hc" id="${g.id}" aria-labelledby="h-${g.id}"><h2 id="h-${g.id}">${ic(g.icon)}${esc(g.title)}<span class="chip sp">${ic('clock')}${esc(g.minutes)}</span></h2><ol class="todo">${g.steps.map((x) => `<li>${esc(x)}</li>`).join('')}</ol><h3>${ic('check')}A good one</h3><blockquote>${esc(g.good)}</blockquote><h3>${ic('x')}What comes back</h3><ul class="nos">${g.bad.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></section>`
  return `<a href="/learn" data-link class="row muted back">${ic('arrow-left')}Learn</a>${head('What good work looks like', 'One card for each kind of work.')}
  <div class="stack"><section class="card" aria-labelledby="hr-h"><h2 id="hr-h">${ic('shield-check')}The rules</h2><div class="hrules">${d.rules.map((x) => `<div><span class="ic">${ic(x.icon)}</span><span><b>${esc(x.title)}</b><small>${esc(x.text)}</small></span></div>`).join('')}</div></section>
  <nav class="hjump" aria-label="Kinds of work">${d.cards.map((g) => `<a class="btn sm" href="/learn/work#${g.id}" data-how>${ic(g.icon)}${esc(g.title)}</a>`).join('')}</nav>
  <div class="grid g2 hgrid">${d.cards.map(card).join('')}</div></div>`
}
async function pageHome() {
  const [home, tasks, tgg] = await Promise.all([api('/api/home'), api('/api/tasks'), api('/api/tg/group?quick=1').catch(() => null)])
  state.badges = { toReview: home.toReview, payoutsWaiting: home.payoutsWaiting, applications: home.applicationsWaiting }
  home.events.forEach((e) => state.seen.add(e.id))
  const todo = tasks.filter((t) => t.assigneeId === state.me.id && (t.status === 'open' || t.status === 'rejected')).sort(byDue)
  // Your day already lists today and this week: here is only what neither has
  const shown = new Set([...home.day.list, ...home.day.week].map((t) => t.id))
  const rest = tasks.filter((t) => t.status !== 'approved' && t.id !== todo[0]?.id && !shown.has(t.id)).sort(byDue)
  const amb = state.me.role === 'ambassador'
  const weekTotal = total(home.week)
  const board = home.board.length
    ? `<ol class="board">${home.board.map((r, i) => `<li class="${r.me ? 'me' : ''}"><span class="rank mono">${i + 1}</span>${avatar(r.name, r.me)}<span class="nm">${esc(r.name)}${r.me ? ' <span class="muted">(you)</span>' : ''}<small>${ROLE[r.role]}</small></span><b class="mono">${r.n}</b></li>`).join('')}</ol>`
    : empty('No approved work this week yet.')
  // Blocks: one big figure and one action first (the lead block), the things to do as tiles to press, then the week.
  // Every figure is this member's own, from /api/home.
  const d = home.day
  const left = d.total - d.done
  const open = d.openToday + d.openWeek + d.openLaunch + (d.openAny ?? 0)
  const next = todo[0]
  const lead = d.total ? (left ? [left, left === 1 ? 'task left today' : 'tasks left today'] : [d.done, d.done === 1 ? 'task sent in today' : 'tasks sent in today']) : [open, open === 1 ? 'task open to take' : 'tasks open to take']
  const leadAct = next ? `<button type="button" class="gls-btn" data-task="${next.id}">${gi('arrow-right')}${next.status === 'rejected' ? 'Fix and send again' : 'Open my next task'}</button>` : `<a class="gls-btn" href="/tasks/open" data-link>${gi('circle-check')}${open ? 'Pick a task' : 'See open tasks'}</a>`
  const dayName = new Intl.DateTimeFormat('en-US', { timeZone: LA, weekday: 'long', month: 'short', day: 'numeric' }).format(Date.now())
  const leadBlock = `<section class="gls-head-block t-lead" aria-labelledby="lead-h" data-live><h2 id="lead-h">${gi('calendar', 'gls-s16')}${dayName}</h2><p>${home.tasks.overdue ? `${home.tasks.overdue} overdue. ` : ''}Times are Pacific.</p><div class="gls-lv" data-count="${lead[0]}" data-fmt="int">${lead[0].toLocaleString('en-US')}</div><div class="gls-ll">${lead[1]}${home.tasks.overdue ? `<span class="t-late">, ${home.tasks.overdue} overdue</span>` : ''}</div>${leadAct}</section>`
  const PRESS = [
    state.areas.manage ? ['!new', 'plus', 'New task', 'Make one for the team'] : null,
    state.areas.manage && home.toReview ? ['/tasks/review', 'eye', 'Review work', `${home.toReview} waiting`] : null,
    ['/tasks/open', 'circle-check', 'Do a task', `${open} open`],
    state.areas.share ? ['/share', 'share-2', 'Share a post', 'Ready posts and pictures'] : null,
    state.areas.claims ? ['/claims', 'gift', 'Claim pay', 'Paid to your own wallet'] : null,
    state.areas.messages ? ['/messages', 'message-circle', 'Ask the team', chat.counts().messages ? `${chat.counts().messages} unread` : 'Messages'] : null,
    state.areas.listings ? ['/listings', 'globe', 'Take a listing', 'Always open'] : null,
    state.areas.learn ? ['/learn', 'book-open', 'Learn', 'Short guides'] : null,
  ].filter(Boolean).slice(0, state.areas.manage ? 5 : 4)
  const press = `<nav class="gls-press-grid t-press" aria-label="Do">${PRESS.map(([href, icon, label, sub]) => (href === '!new' ? `<button type="button" class="gls-press t-new" data-newtask>${gi(icon)}<span>${label}<small>${sub}</small></span>${gi('arrow-up-right', 'gls-go')}</button>` : `<a class="gls-press" href="${href}" data-link>${gi(icon)}<span>${label}<small>${sub}</small></span>${gi('arrow-up-right', 'gls-go')}</a>`)).join('')}</nav>`
  const week = `<div class="card t-chart">${chart('c-week', amb ? 'Your points this week' : 'Your tasks approved this week', home.week, { height: 132, emptyLine: amb ? 'No points this week yet. They count as work is approved.' : 'Nothing approved this week yet. It fills in as work is approved.' })}</div>`
  const tiles = `<div class="grid g4 tiles t-figs">
    ${tile('search', 'Open to take', open, `${d.openToday} today, ${d.openWeek} this week${d.openLaunch ? `, ${d.openLaunch} for launch` : ''}${d.openAny ? `, ${d.openAny} any time` : ''}`)}
    ${tile('eye', 'In review', home.tasks.submitted, home.tasks.submitted ? 'Waiting for a reviewer' : 'Nothing sent for review')}
    ${tile('circle-alert', 'Overdue', home.tasks.overdue, home.tasks.overdue ? 'Finish or send these first' : 'Nothing is late')}
    ${tile(amb ? 'coins' : 'circle-check', amb ? 'Points this week' : 'Approved this week', weekTotal, amb ? `${home.balance?.total ?? 0} points in total` : weekTotal ? 'Last 7 days' : 'None in the last 7 days', home.week)}
  </div>`
  const news = chat.homeStrip(home.news)
  return `${head('Today', '', state.areas.manage ? `<button class="btn" data-newtask>${ic('plus')}New task</button>` : '')}
  ${panels('today', [
    ['now', 'Now', 'house', `${news}${leadBlock}${press}`],
    ['day', 'My day', 'calendar', `${nextUp(next, home)}${home.fixed ? payui.mineCard(home.fixed) : ''}${dayCard(home)}${started(home.started)}`],
    ['week', 'Week', 'chart-bar', `${tiles}${week}<div class="card t-board"><h2>${ic('users')}Team this week</h2>${board}</div>`],
    ['latest', 'Latest', 'activity', `${groupStrip(tgg)}${rest.length ? `<div class="card t-rest"><h2>${ic('circle-check')}Also on your list <a class="sp btn sm" href="/tasks" data-link>${ic('arrow-right')}All tasks</a></h2><div class="list">${rest.slice(0, 6).map(taskRow).join('')}</div></div>` : ''}<div class="card feed t-feed"><h2>${ic('activity')}Latest</h2><div class="list" id="feed">${feedRows(home.events, true)}</div></div>`],
  ], home.news?.length ? 'has-news' : '')}`
}
/* ------------------------------------------------- the team's Telegram group --- */
// Server: tggroup.mjs. A person links Telegram, asks for their own link (15 minutes, a join request), and the bot lets
// them in. The owner registers the group with a one-time code and sees what the bot may do there.
// Gully Labs' own places, from the registry (the bot's Links screen shows the same list)
const LINK_NAMES = { website: ['Website', '<img src="/brand/marks/labs-mark-color.svg" alt="" width="20" height="20">'], discord: ['Discord', '<img src="/vendor/signin-icons/discord.svg" alt="" width="20" height="20">'], x: ['X', '<img src="/vendor/signin-icons/x-white.png" alt="" width="20" height="20" class="on-dark"><img src="/vendor/signin-icons/x-black.png" alt="" width="20" height="20" class="on-light">'], telegram: ['Telegram news', '<img src="/vendor/signin-icons/telegram.svg" alt="" width="20" height="20">'], github: ['GitHub', '<img src="/vendor/signin-icons/github-white.svg" alt="" width="20" height="20" class="on-dark"><img src="/vendor/signin-icons/github-black.svg" alt="" width="20" height="20" class="on-light">'] }
const linksCard = () => {
  const L = Object.entries(LINK_NAMES).filter(([k]) => state.links?.[k])
  return L.length ? `<div class="card" id="links"><h2>${ic('link')}Links</h2><div class="list navgrid">${L.map(([k, [t, img]]) => `<a class="item" href="${esc(state.links[k])}" target="_blank" rel="noopener"><span class="ic">${img}</span><span><span class="t">${t}</span><span class="s">${esc(state.links[k].replace(/^https:\/\//, ''))}</span></span>${ic('external-link')}</a>`).join('')}</div></div>` : ''
}
const TG_MARK = '<img class="tgmark" src="/vendor/signin-icons/telegram.svg" alt="" width="20" height="20">'
const GROUP_STATE = {
  not_connected: ['Not connected', 'warn', 'circle-alert'],
  no_group: ['Not set up yet', 'warn', 'clock'],
  bot_rights: ['Bot needs a right', 'warn', 'circle-alert'],
  not_linked: ['Link Telegram first', 'warn', 'link'],
  ready: ['Ready to join', '', 'arrow-right'],
  joined: ['You are in', 'good', 'check'],
}
const groupChip = (d) => { const [l, k, i] = GROUP_STATE[d.state]; return `<span class="chip ${k} sp">${ic(i)}${l}</span>` }
const groupSteps = (d) => {
  const at = d.state === 'joined' ? 2 : d.linked ? 1 : 0
  return `<ol class="steps two" aria-label="Steps">${['Link Telegram', 'Join the group'].map((l, i) => `<li class="${i < at ? 'done' : i === at && (d.state === 'not_linked' || d.state === 'ready') ? 'on' : ''}"><i></i>${i + 1}. ${l}</li>`).join('')}</ol>`
}
let groupCode = null
function groupBody(d) {
  const owner = state.me.role === 'owner'
  if (d.state === 'not_connected') return `<p>The team bot is not connected, so nobody can join from here yet. ${owner ? '<a href="/settings#telegram" data-link>Connect it in Settings</a>.' : 'The owner connects it.'}</p>`
  if (d.state === 'no_group') return `<p>${owner ? 'The group is not registered yet. The steps are below.' : 'The owner has not set the group up yet. Your button shows here when it is ready.'}</p>`
  if (d.state === 'bot_rights') return `<p>The bot cannot let people in yet. ${owner ? 'Give it the rights listed below.' : 'The owner has to give it one more right in the group.'}</p>`
  if (d.state === 'not_linked') return `<p>The bot lets in only Telegram accounts it knows belong to the team. Link yours first.</p><div class="row"><a class="btn pri" href="${esc(d.appLink)}" target="_blank" rel="noopener noreferrer">${TG_MARK}Link Telegram</a><button type="button" class="btn" data-tggre>${ic('refresh-cw')}I did it</button></div>`
  if (d.state === 'joined') return `<p>You are in <b>${esc(d.title)}</b>. It is in your Telegram chats under that name.</p><p class="hint">Keep pay, wallets and personal details out of the group. They belong in the portal.</p>`
  return d.invite
    ? `<p>Your link is ready. It works until ${fmtTime(d.invite.expiresAt)} and only for your Telegram account${d.username ? ` (@${esc(d.username)})` : ''}.</p><div class="row"><a class="btn pri" href="${esc(d.invite.link)}" target="_blank" rel="noopener noreferrer">${TG_MARK}Open Telegram to join</a><button type="button" class="btn" data-tggre>${ic('refresh-cw')}I joined</button></div><p class="hint">Press Request to join in Telegram. The bot lets you in within a few seconds.</p>`
    : `<p>Get a link made for you. It lasts 15 minutes and works only for your Telegram account${d.username ? ` (@${esc(d.username)})` : ''}.</p><div class="row"><button type="button" class="btn pri" data-tggjoin>${TG_MARK}Get my link</button></div>`
}
// Today: one row, only while there is something to do
function groupStrip(d) {
  if (!d) return ''
  const owner = state.me.role === 'owner'
  if (d.state === 'joined' || (!owner && (d.state === 'not_connected' || d.state === 'no_group'))) return ''
  const line = { not_connected: 'Connect the bot to open the team group.', no_group: 'Register the team group. It takes two minutes.', bot_rights: owner ? 'The bot needs one more right in the group.' : 'Opens once the owner finishes the set-up.', not_linked: 'Link Telegram, then join the team group.', ready: 'You can join the team group now.' }[d.state]
  return `<a class="card tgstrip" href="/group" data-link>${TG_MARK}<span class="grow"><b>Team group on Telegram</b><small>${line}</small></span>${groupChip(d)}${ic('arrow-right')}</a>`
}
// Who is ready: linked, in the group, wallet. Remind sends one private message, on a press, once a day at most.
function groupRoster(list) {
  if (!list.length) return ''
  const mark = (ok, yes, no) => `<span class="chip ${ok ? 'good' : 'warn'}">${ic(ok ? 'check' : 'clock')}${ok ? yes : no}</span>`
  const ready = list.filter((p) => p.linked && p.inGroup && p.wallet).length
  const row = (p) => `<div class="item"><span class="ic">${ic('user')}</span><span class="grow"><span class="t">${esc(p.name)}</span><span class="row chips">${mark(p.linked, 'Telegram', 'Not connected')}${p.linked ? mark(p.inGroup, 'In the group', 'Not in the group') : ''}${mark(p.wallet, 'Wallet', 'No wallet')}</span></span>${p.linked && p.inGroup && p.wallet ? '' : !p.linked ? copyBtn('https://t.me/GullyLabsBot?start=portal', 'Copy link') : `<button type="button" class="btn sm" data-remind="${p.id}" ${p.canRemind ? '' : 'disabled'}>${ic('bell')}${p.muted ? 'Messages off' : p.canRemind ? 'Remind' : 'Reminded'}</button>`}</div>`
  return `<section class="card stack" aria-labelledby="tgro-h"><h2 id="tgro-h">${ic('badge-check')}Who is ready<span class="chip ${ready === list.length ? 'good' : 'warn'} sp">${ready} of ${list.length}</span></h2>
    <div class="list">${list.slice(0, 12).map(row).join('')}${list.length > 12 ? `<div data-rest hidden class="list">${list.slice(12).map(row).join('')}</div>` : ''}</div>${moreBtn(list.length)}
    <p class="hint">Not connected: the bot cannot write to them. Copy the link and send it yourself.</p></section>`
}
function groupOwner(d) {
  const o = d.owner
  const yes = (ok) => `<span class="ic ${ok ? 'ok' : ''}">${ic(ok ? 'check' : 'x')}</span>`
  const rights = `<div class="list">${[['can_invite_users', 'Invite users via link', 'Makes each person a link and answers join requests'], ['can_restrict_members', 'Ban users', 'Takes out a person who has left the team'], ['can_change_info', 'Change group info', 'Sets the name, description and picture'], ['can_pin_messages', 'Pin messages', 'Pins the Start here card']].map(([k, l, s]) => `<div class="item">${o.groupState === 'on' ? yes(!!o.rights?.[k]) : `<span class="ic">${ic('shield-check')}</span>`}<span><span class="t">${l}</span><span class="s">${s}</span></span></div>`).join('')}</div>`
  if (o.groupState !== 'on') {
    const code = groupCode && groupCode.expiresAt > Date.now() ? groupCode : null
    return `<section class="card stack" aria-labelledby="tgo-h"><h2 id="tgo-h">${ic('settings')}Register the group<span class="chip warn sp">${ic('clock')}${o.pending ? 'Waiting for you' : 'Not registered'}</span></h2>
      <ol class="todo">
        <li>${o.ownerLinked ? 'Your Telegram is linked.' : 'Link your own Telegram with the button under this list, then come back.'}</li>
        <li>In the group tap its name, then <b>Edit</b>, <b>Administrators</b>, <b>Add admin</b>, pick <b>@GullyLabsBot</b> and switch on the four rights below.</li>
        <li>Press Get code and send the line it shows in the group, within 10 minutes. The bot answers you in private.</li>
        <li>Confirm the group here by its name.</li>
      </ol>
      ${rights}
      ${o.pending ? `<p class="note good">${ic('check')}<span>Found <b>${esc(o.pending.title)}</b>. Is that the team group?</span></p><div class="row"><button type="button" class="btn pri" data-tggconfirm>${ic('check')}Yes, use this group</button><button type="button" class="btn" data-tggcode>${ic('refresh-cw')}No, new code</button></div>`
        : code ? `<div class="copy tgcode"><code>${esc(code.command)}</code>${copyBtn(code.command)}</div><p class="hint">Send it in the group before ${fmtTime(code.expiresAt)}. It works once. Then press Check.</p><div class="row"><button type="button" class="btn pri" data-tggre>${ic('refresh-cw')}Check</button></div>`
        : o.ownerLinked ? `<div class="row"><button type="button" class="btn pri" data-tggcode>${ic('key')}Get code</button></div>` : `<div class="row"><a class="btn pri" href="${esc(d.appLink)}" target="_blank" rel="noopener noreferrer">${TG_MARK}Link Telegram</a><button type="button" class="btn" data-tggre>${ic('refresh-cw')}I did it</button></div>`}
    </section>`
  }
  const ppl = o.unlinked.length
    ? `<div class="list">${o.unlinked.map((p) => `<div class="item"><span class="ic">${ic('user')}</span><span><span class="t">${esc(p.name || 'No name')}${p.username ? ` <span class="muted">@${esc(p.username)}</span>` : ''}</span><span class="s">${p.kept ? `Left the team${p.was ? ` (${esc(p.was)})` : ''} but is a group admin. Take them out by hand.` : p.was ? `Was linked to ${esc(p.was)}` : p.role === 'creator' ? 'Made the group' : p.role === 'administrator' ? 'Group admin' : 'Not linked to anyone on the team'}</span></span></div>`).join('')}</div>`
    : '<p class="hint">Nobody the bot knows of is in the group without a team account.</p>'
  return `<section class="card stack" aria-labelledby="tgo-h"><h2 id="tgo-h">${ic('shield-check')}What the bot may do<span class="chip ${o.needs.length ? 'warn' : 'good'} sp">${ic(o.needs.length ? 'circle-alert' : 'check')}${!o.botIn ? 'Bot is not in the group' : o.needs.length ? `${o.needs.length} missing` : 'All four rights'}</span></h2>
      ${rights}
      ${o.needs.length ? '<p class="hint">To change: in the group tap its name, then <b>Edit</b>, <b>Administrators</b>, <b>Gully Labs</b>, and switch these on.</p>' : ''}
      <div class="row"><button type="button" class="btn pri" data-tggsetup>${ic('settings')}${o.welcomed ? 'Set up again' : 'Set up the group'}</button><button type="button" class="btn" data-tggre>${ic('refresh-cw')}Check again</button></div>
      <p class="hint">Sets the name, text, picture and rules, and pins the Start here card. Then checks: private, old messages hidden, topics off.</p>
      <div id="tgg-steps"></div>
    </section>
    <section class="card stack" aria-labelledby="tgp-h"><h2 id="tgp-h">${ic('users')}People<span class="chip sp">${o.count == null ? 'Count not read' : `${o.count} in the group`}</span></h2>
      <p>${o.linkedIn} of ${o.team} on the team are in. ${o.teamLinked} have linked Telegram.</p>
      <h3 class="sub">${ic('user')}In the group, not on the team</h3>${ppl}
      <p class="hint">The bot knows admins, and people who join or leave from now on. It takes nobody on this list out.</p>
    </section>
    ${groupRoster(o.roster)}
    <section class="card stack" aria-labelledby="tga-h"><h2 id="tga-h">${ic('megaphone')}Posts in the group</h2>
      <label class="switch"><input type="checkbox" data-tggnews ${o.announce ? 'checked' : ''}><span>Let the bot post in the group</span></label>
      <p class="hint">New tasks, announcements, "pay run sent" and one weekly reminder. No names or amounts. Quiet 9 PM to 8 AM Pacific.</p>
      ${o.posts.length ? `<div class="list">${o.posts.map((p) => `<div class="item"><span class="ic ${p.sent ? 'ok' : ''}">${ic(p.sent ? 'check' : p.error ? 'circle-alert' : 'clock')}</span><span><span class="t">${esc(p.text)}</span><span class="s">${p.sent ? `Sent ${ago(p.at)}` : p.error ? esc(p.error) : 'Waits until 8 AM Pacific, or the next minute'}</span></span></div>`).join('')}</div>` : ''}
      <div class="row"><button type="button" class="btn danger" data-tggforget>${ic('x')}Use another group</button></div>
    </section>`
}
// Questions (owner 2026-12-28): a private form for the team, the owner's list with answers. The bot's Help opens it.
async function pageAsk() {
  const d = await api('/api/questions')
  const owner = state.me.role === 'owner'
  const open = d.items.filter((q) => !q.answer)
  const row = (q) => `<div class="item qa"><span class="ic ${q.answer ? 'ok' : ''}">${ic(q.answer ? 'check' : 'clock')}</span><span class="grow"><span class="t">${esc(q.text)}</span><span class="s">${q.who ? `${esc(q.who)}, ` : ''}${ago(q.at)}${q.answer ? '' : ', waiting'}</span>${q.answer ? `<p class="qa-a">${esc(q.answer)}</p>` : owner ? `<form class="form" data-answer="${q.id}"><label class="f">Your answer<textarea name="text" rows="2" maxlength="${d.max}" required minlength="3"></textarea></label><div class="row"><button class="btn pri">${ic('send')}Send answer</button></div></form>` : ''}</span></div>`
  const form = `<form class="card stack form" id="askf"><h2>${ic('circle-help')}Your question</h2><label class="f">Question<textarea name="text" rows="4" maxlength="${d.max}" required minlength="3" placeholder="What do you need to know?"></textarea></label><p class="hint">Only you and the owner see it. Never paste a seed phrase or a key.</p><div class="row"><button class="btn pri">${ic('send')}Send</button></div></form>`
  const listCard = `<section class="card stack" aria-labelledby="qa-h"><h2 id="qa-h">${ic('messages-square')}${owner ? 'From the team' : 'Asked before'}${d.items.length ? `<span class="chip ${open.length ? 'warn' : 'good'} sp">${ic(open.length ? 'clock' : 'check')}${open.length ? `${open.length} waiting` : 'All answered'}</span>` : ''}</h2>${d.items.length ? `<div class="list">${d.items.slice(0, 12).map(row).join('')}${d.items.length > 12 ? `<div data-rest hidden class="list">${d.items.slice(12).map(row).join('')}</div>` : ''}</div>${moreBtn(d.items.length)}` : empty(owner ? 'No questions yet.' : 'You have not asked anything yet.', `<a class="btn sm" href="/learn" data-link>${ic('graduation-cap')}Open Learn</a>`)}</section>`
  return `${head('Questions', owner ? 'Your answer reaches the person in private.' : 'Ask in private. The answer comes here and to Telegram.')}<div class="stack">${owner ? '' : form}${listCard}</div>`
}
document.addEventListener('submit', (e) => {
  const f = e.target
  if (f.id !== 'askf' && !f.matches?.('[data-answer]')) return
  e.preventDefault()
  const b = f.querySelector('button')
  if (b.disabled) return
  b.disabled = true
  const text = f.elements.text.value
  const go = f.id === 'askf' ? act(() => api('/api/questions/ask', { text }), 'Sent. The answer comes here.', render) : act(() => api('/api/questions/answer', { id: Number(f.dataset.answer), text }), 'Answer sent', render)
  go.finally(() => (b.disabled = false))
})
async function pageGroup() {
  const d = await api('/api/tg/group')
  return `${head('Team group', 'The team chat on Telegram. Only people on the team get in.')}
  <div class="stack">
    <section class="card stack tgg" aria-labelledby="tgg-h"><h2 id="tgg-h">${TG_MARK}${d.title ? esc(d.title) : 'Team group'}${groupChip(d)}</h2>${groupSteps(d)}${groupBody(d)}</section>
    ${d.owner ? groupOwner(d) : ''}
    <section class="card stack" aria-labelledby="tgr-h"><h2 id="tgr-h">${ic('book-open')}How it works</h2><div class="list tghow">
      <div class="item"><span class="ic">${ic('link')}</span><span><span class="t">Your own link</span><span class="s">15 minutes, for your Telegram account only</span></span></div>
      <div class="item"><span class="ic">${ic('shield-check')}</span><span><span class="t">The bot checks</span><span class="s">Anyone not on the team is turned away</span></span></div>
      <div class="item"><span class="ic">${ic('users')}</span><span><span class="t">Leaving the team</span><span class="s">Also leaves the group</span></span></div>
      <div class="item"><span class="ic">${ic('coins')}</span><span><span class="t">No pay talk</span><span class="s">Pay, wallets and personal details stay in the portal</span></span></div>
    </div></section>
  </div>`
}
document.addEventListener('click', async (e) => {
  const at = (s) => e.target.closest(s)
  if (at('[data-tggre]')) return render()
  if (at('[data-remind]')) return act(() => api('/api/tg/group/remind', { id: Number(at('[data-remind]').dataset.remind) }), 'Reminder sent', render)
  if (at('[data-tggjoin]')) return act(() => api('/api/tg/group/join', {}), 'Your link is ready', render)
  if (at('[data-tggcode]')) return act(() => api('/api/tg/group/code', {}), 'Code made. Send it in the group.', (o) => ((groupCode = o), render()))
  if (at('[data-tggconfirm]')) return act(() => api('/api/tg/group/confirm', {}), 'Group registered', () => ((groupCode = null), render()))
  if (at('[data-tggforget]')) return confirm('Stop using this group? Nobody is taken out. Links stop working.') && act(() => api('/api/tg/group/forget', {}), 'Group forgotten', render)
  if (at('[data-tggsetup]')) {
    const b = at('[data-tggsetup]')
    b.disabled = true
    const out = await act(() => api('/api/tg/group/setup', {}), (o) => (o.steps.every((s) => s.ok) ? 'Group set up' : 'Some steps were skipped'))
    b.disabled = false
    const box = $('#tgg-steps')
    if (out && box) box.innerHTML = `<div class="list">${out.steps.map((s) => `<div class="item"><span class="ic ${s.ok ? 'ok' : ''}">${ic(s.ok ? 'check' : 'circle-alert')}</span><span><span class="t">${esc(s.label)}</span><span class="s">${s.ok ? 'Done' : esc(s.why)}</span></span></div>`).join('')}</div>`
  }
})
document.addEventListener('change', (e) => {
  if (!e.target.matches('[data-tggnews]')) return
  const on = e.target.checked
  act(() => api('/api/tg/group/announce', { on }), on ? 'The bot posts in the group' : 'The bot posts nothing in the group').then((o) => o || (e.target.checked = !on))
})
const FEED_ICON = { 'task.approve': 'check', 'task.reject': 'circle-alert', 'task.submit': 'upload', 'task.assign': 'user', 'payout.paid': 'coins', 'member.join': 'users' }
function feedRows(events, quiet, fresh = []) {
  if (!events.length) return empty('No activity yet. It shows here as it happens.')
  return events.slice(0, 7).map((e) => `<div class="item ${!quiet && fresh.includes(e.id) ? 'new' : ''}"><span class="ic">${ic(FEED_ICON[e.kind] ?? 'activity')}</span><span><span class="t">${esc(e.label)}</span><span class="s">${esc(e.title ?? '')}</span></span><span class="muted" style="font-size:12px">${ago(e.ts)}</span></div>`).join('')
}
// Your own proof was approved or your payout was paid since the last look: the owl, once per event, on this device.
function cheerNew(events) {
  const key = `team-cheered-${state.me.id}`
  const top = Math.max(0, ...events.map((e) => e.id))
  const last = localStorage.getItem(key)
  if (last !== null && document.querySelector('dialog[open]')) return // the next look shows it, once the dialog is shut
  if (last === null || top > Number(last)) localStorage.setItem(key, String(top))
  if (last === null) return
  const mine = events.filter((e) => e.yours && !e.byYou && e.id > Number(last))
  const paid = mine.find((e) => e.kind === 'payout.paid')
  const ok = mine.filter((e) => e.kind === 'task.approve')
  if (paid) cheer(`Paid: ${paid.title}`, 'The payout is in your wallet, read on Base.')
  else if (ok.length) cheer(ok.length === 1 ? 'Your proof is approved' : `${ok.length} proofs approved`, ok.length === 1 ? ok[0].title : 'Every one counts to your week.')
}
// Live events: poll every 20 s; anything new becomes a toast and lands at the top of the feed.
async function pollFeed() {
  if (!state.me || document.hidden) return
  try {
    const home = await api('/api/home')
    const fresh = home.events.filter((e) => !state.seen.has(e.id))
    if (!state.firstFeed) for (const e of fresh.slice(0, 3).reverse()) toast(`${e.label}${e.title ? `: ${e.title}` : ''}`, { kind: e.kind === 'task.reject' ? 'warning' : e.kind === 'task.approve' || e.kind === 'payout.paid' ? 'good' : 'info' })
    const feed = $('#feed')
    if (feed && fresh.length && !state.firstFeed) feed.innerHTML = feedRows(home.events, false, fresh.map((e) => e.id))
    cheerNew(home.events)
    home.events.forEach((e) => state.seen.add(e.id))
    state.firstFeed = false
  } catch {
    /* next round */
  }
}
setInterval(pollFeed, 20_000)

/* ------------------------------------------------------------------- tasks */
async function pageTasks(sub) {
  const scope = { '': 'mine', open: 'open', review: 'review', all: 'all', missed: state.areas.manage ? 'missed' : 'mine' }[sub ?? ''] ?? 'mine'
  const tasks = await api(`/api/tasks?scope=${scope}`)
  const t = [
    ['/tasks', 'Mine', 'user'],
    ['/tasks/open', 'Open to take', 'search'],
  ]
  if (state.areas.manage) t.push(['/tasks/review', 'To review', 'eye'], ['/tasks/all', 'Everyone', 'users'], ['/tasks/missed', 'Missed', 'clock'])
  const none = { mine: 'You have no tasks yet. Take one that is open.', open: 'No open tasks right now.', review: 'Nothing to review.', all: 'No tasks yet. Make the first one.', missed: 'Nothing was missed.' }[scope]
  const overdue = tasks.filter((x) => x.overdue).length
  const type = new URLSearchParams(location.search).get('type') ?? ''
  const types = [...new Set(tasks.map((x) => x.template))]
  const base = location.pathname
  const chips = types.length > 1 ? `<div class="row chips" role="group" aria-label="Task type"><a class="chip ${type ? '' : 'acc'}" href="${base}" data-link>${ic('layers')}All</a>${types.map((k) => `<a class="chip ${type === k ? 'acc' : ''}" href="${base}?type=${k}" data-link>${ic((TEMPLATE[k] ?? [])[1] ?? 'circle-check')}${(TEMPLATE[k] ?? [k])[0]}</a>`).join('')}</div>` : ''
  const list = tasks.filter((x) => !type || x.template === type)
  const rows = list.map(taskRow)
  if (scope === 'open' && list.length) {
    const G = [['Today', 'sun', (x) => x.routine?.period === 'day'], ['This week', 'calendar', (x) => x.routine?.period === 'week'], ['Launch work', 'rocket', (x) => x.routine?.period === 'launch'], ['Any time', 'layers', (x) => !x.routine]]
    const cards = G.map(([label, icon, f]) => {
      const g = list.filter(f)
      if (!g.length) return ''
      const min = g.reduce((a, x) => a + (x.routine?.minutes ?? 0), 0)
      return `<section class="card tg"><h2>${ic(icon)}${label}<span class="chip sp">${g.length} open${min ? `, ${min} min` : ''}</span></h2><div class="list">${g.slice(0, 12).map(takeRow).join('')}${g.length > 12 ? `<div data-rest hidden class="list" style="border-top:1px solid var(--line)">${g.slice(12).map(takeRow).join('')}</div>` : ''}</div>${moreBtn(g.length)}</section>`
    })
    return `${head('Tasks', 'Times are Pacific.', state.areas.manage ? `<button class="btn" data-newtask>${ic('plus')}New task</button>` : '')}${howto('tasks')}${tabs(t)}${chips}${pvList(`<div class="stack">${cards.join('')}</div>`)}`
  }
  return `${head('Tasks', overdue ? `${overdue} overdue.` : '', state.areas.manage ? `<button class="btn pri" data-newtask>${ic('plus')}New task</button>` : '')}${howto('tasks')}${tabs(t)}${chips}${scope === 'review' && rows.length ? `<p class="hint keys">${ic('info')}Keys: J and K move, Enter opens, A approves, R sends back.</p>` : ''}
  ${pvList(`<div class="card"><div class="list">${rows.length ? rows.slice(0, 12).join('') + (rows.length > 12 ? `<div data-rest hidden class="list" style="border-top:1px solid var(--line)">${rows.slice(12).join('')}</div>` : '') : scope === 'open' ? empty('Everything is taken. New tasks come at midnight Pacific, and the next week starts on Monday.', alwaysOn()) : scope === 'mine' ? empty(none, `<a class="btn sm" href="/tasks/open" data-link>${ic('search')}See what is open</a>`) : empty(none)}</div>${moreBtn(rows.length)}</div>`)}`
}
document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-task]')
  if (t) return openTask(Number(t.dataset.task))
  if (e.target.closest('[data-newtask]')) return newTask()
})
// The task window (owner 2026-12-25): one main button that never leaves the window and says the next thing to do
// (Take this task, Send for review, Waiting for review, Done), the steps to tick with a button to each page they talk
// about, and from the start what has to be sent. What was typed is kept while the portal is open.
const typed = new Map()
const brandMark = (id) => {
  const k = BRANDS[id]
  const img = (f, cls) => `<img class="pmark ${cls}" src="/vendor/signin-icons/${f}" alt="" width="20" height="20">`
  return !k ? '' : k.light === k.dark ? img(k.light, '') : img(k.dark, 'on-dark') + img(k.light, 'on-light')
}
const stepLink = (l) => {
  if (l.kit) return `<button type="button" class="btn sm" data-do="kit">${ic(l.icon)}${esc(l.label)}</button>`
  const mark = l.icon ? ic(l.icon) : l.product ? pmark(l.product) : ic('globe')
  return `<a class="btn sm" href="${esc(l.href)}" target="_blank" rel="noopener noreferrer" aria-label="Open ${esc(l.label)} in a new tab">${mark}${l.brand ? brandMark(l.brand) : ''}${esc(l.label)}${ic('external-link')}</a>`
}
const stepLinks = (ls) => {
  if (!ls.length) return ''
  const row = ls.map(stepLink).join('')
  return ls.length > 3 ? `<details class="slinks"><summary class="btn sm">${ic('link')}Show ${ls.length} links</summary><div class="row">${row}</div></details>` : `<div class="row slinks">${row}</div>`
}
const LINK_ASK = { listing: 'Link to the listing', submission: 'Link to the page', forum_post: 'Link to your post', social_share: 'Link to your post', seo_fix: 'Link to the page or the draft' }
const listOf = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`)
async function openTask(id, focus = '') {
  let t
  try {
    t = await api(`/api/tasks/${id}`)
  } catch (err) {
    return toast(err.message, { kind: 'critical' })
  }
  // articles have a page of their own, one row a site; only the review of a sent one is done in this window
  if (t.template === 'article_accounts') return closeDialog(), go('/articles?show=accounts')
  if (t.articleId && !(state.areas.manage && t.status === 'submitted' && location.pathname.startsWith('/articles/'))) return closeDialog(), go(`/articles/${t.articleId}`)
  const [tl, ti] = TEMPLATE[t.template] ?? [t.template, 'circle-check']
  const owner = state.me.role === 'owner'
  const mine = t.assigneeId === state.me.id
  const todo = t.status === 'open' || t.status === 'rejected'
  const missed = t.status === 'missed'
  const canProof = mine && todo
  // nobody but the owner reviews their own work; the server says the same
  const canReview = state.areas.manage && t.status === 'submitted' && t.verifyState !== 'holding' && (!mine || owner)
  const isChain = CHAIN_T.has(t.template)
  // an on-chain task is approved only once the chain check proved it; it can still be sent back
  const canApprove = canReview && (!isChain || t.verifyState === 'verified')
  const need = t.routine?.proof ?? 'link'
  // nobody is above the owner: the owner's own note or screenshot is done when it is sent
  const atOnce = owner && !isChain && need !== 'link'

  // "Note here how many you approved" says what to send, so it stands at the box and not among the steps
  const noteAt = need === 'link' ? -1 : t.steps.findLastIndex((x) => /^Note here\b/.test(x.text))
  const steps = t.steps.map((x, i) => ({ ...x, i })).filter((x) => x.i !== noteAt)
  const ask = noteAt >= 0 ? t.steps[noteAt].text.replace(/^Note here,?\s*/, '').replace(/^./, (c) => c.toUpperCase()) : need === 'shot' ? 'What you found' : 'What you did, in a sentence or two'
  const ticked = new Set(t.ticks)
  const count = () => `${steps.filter((x) => ticked.has(x.i)).length} of ${steps.length}`
  const stepRow = (x) => `<li><label class="tickbox"><input type="checkbox" data-step="${x.i}" ${ticked.has(x.i) ? 'checked' : ''} ${canProof ? '' : 'disabled'}><span>${esc(x.text)}</span></label>${stepLinks(x.links)}</li>`
  const stepsHtml = t.routine
    ? `<section aria-labelledby="ts-h"><h3 class="sub" id="ts-h">${ic('circle-check')}Steps${t.assigneeId ? `<span class="chip sp" data-ticked>${count()}</span>` : ''}</h3><ol class="ticks">${steps.map(stepRow).join('')}</ol></section>`
    : t.details ? `<p style="white-space:pre-wrap">${esc(t.details)}</p>` : ''
  const kit = t.listingId && canProof && state.areas.listings && !t.steps.some((x) => x.links.some((l) => l.kit)) ? `<div class="row"><button type="button" class="btn sm" data-do="kit">${ic('globe')}Listing kit</button></div>` : ''
  const xNote = t.routine && t.template === 'social_share' ? `<p class="hint">Posts on X earn no points here. X does not let an app reward people for posting.</p>` : ''
  let text = ''
  if (t.textId && state.areas.posts) {
    const tx = (await api('/api/texts')).find((x) => x.id === t.textId)
    if (tx) text = `<div class="card" style="background:var(--bg-2)"><div class="row"><b>The approved text</b><span class="sp">${copyBtn(tx.body, 'Copy text')}</span></div><p class="post" style="max-height:none;margin-top:8px">${esc(tx.body)}</p></div>`
  }

  // what was typed here before, else what was sent last time (a task sent back is corrected, not written again)
  const was = typed.get(id) ?? (t.status === 'rejected' ? { url: isChain ? '' : t.proofUrl ?? '', note: t.proofNote ?? '' } : { url: '', note: '' })
  const tick = t.routine?.posts ? `<label class="tickbox"><input type="checkbox" name="connection" required><span>${t.routine.posts === 2 ? 'I wrote only from the product account.' : 'What I wrote says plainly "I work with Gully Labs", in the text itself.'}</span></label>` : ''
  const shot = (label, req) => `<label class="f">${label}<input name="file" type="file" accept="image/png,image/jpeg,image/webp" data-preview ${req ? 'required' : ''}><span class="hint">PNG, JPEG or WebP, 2 MB at most.</span></label><img class="preview" alt="Screenshot preview" hidden>`
  const note = `<label class="f">Note, if it helps<input name="note" maxlength="1000" value="${esc(was.note)}"></label>`
  const link = (label, req) => `<label class="f">${label}<input name="url" type="url" inputmode="url" placeholder="https://" value="${esc(was.url)}" ${req ? 'required' : ''}></label>`
  const fields = isChain
    ? `<label class="f">${esc(t.onchain?.proofHint ?? 'Transaction hash')}<input name="url" inputmode="text" autocomplete="off" spellcheck="false" placeholder="0x…" value="${esc(was.url)}" required><span class="hint">Paste the hash or the explorer link. The portal reads the chain; screenshots do not count.</span></label>${note}`
    : need === 'link'
      ? `${link(LINK_ASK[t.template] ?? 'Link to your work', true)}${shot('Screenshot, if it helps')}${note}${tick}`
      : `${need === 'shot' ? shot('Screenshot', true) : ''}<label class="f">${esc(ask)}<textarea name="note" maxlength="1000" rows="3" ${need === 'note' ? 'required minlength="10"' : ''}>${esc(was.note)}</textarea></label>${link('Link, if there is one')}${tick}`
  const sent = [
    t.proofUrl ? `<div class="copy"><a href="${esc(t.proofUrl)}" target="_blank" rel="noopener noreferrer">${esc(t.proofUrl)}</a></div>` : '',
    t.proofNote ? `<p class="muted" style="white-space:pre-wrap">${esc(t.proofNote)}</p>` : '',
    t.proofFile ? `<a href="${t.proofFile}" target="_blank" rel="noopener"><img src="${t.proofFile}" alt="Proof screenshot" style="max-width:100%;border-radius:var(--r-m);border:1px solid var(--line);margin-top:8px"></a>` : '',
  ].join('')
  const proof = todo && (mine || !t.assigneeId)
    ? `<section class="tosend" aria-labelledby="tp-h"><h3 class="sub" id="tp-h">${ic('send')}What to send${mine ? '' : `<span class="chip sp">${ic('lock')}Opens when taken</span>`}</h3><fieldset class="form" id="proof" ${canProof ? '' : 'disabled'}>${fields}</fieldset></section>`
    : sent && !isChain ? `<section aria-labelledby="tp-h"><h3 class="sub" id="tp-h">${ic('send')}What was sent</h3>${sent}</section>` : ''
  const chips = [pchip(t.product), `<span class="chip">${ic(ti)}${tl}</span>`, t.routine?.minutes ? `<span class="chip">${ic('clock')}${t.routine.minutes} min</span>` : '', t.site ? `<span class="chip">${ic('globe')}${esc(t.site)}</span>` : '', t.dueAt && t.status !== 'approved' ? `<span class="chip ${t.overdue ? 'bad' : ''}">${ic('calendar')}Due ${fmtTime(t.dueAt)}</span>` : ''].join('')
  const body = `<div class="stack">${missed ? `<p class="note warn">${ic('clock')}<span><b>Missed.</b> Its time passed and it was not finished.</span></p>` : stepper(t)}
    ${t.rejectReason ? `<div class="note warn">${ic('circle-alert')}<div><b>Sent back.</b> ${esc(t.rejectReason)}</div></div>` : ''}
    <div class="row">${chips}</div>
    ${stepsHtml}${kit}${text}${xNote}${t.practice ? '<p class="hint">This one is for practice. It earns no points and nobody has to review it.</p>' : ''}
    ${t.guide ? `<a class="btn sm howl" href="${LEARN_OF[t.guide] ?? `/learn/work#${t.guide}`}" data-how>${ic('graduation-cap')}How to do this, step by step</a>` : ''}
    ${verifyNote(t)}
    ${isChain && t.onchain?.chains?.length ? `<p class="hint row" style="gap:6px;align-items:flex-start;flex-wrap:nowrap">${ic('link')}<span>Runs on ${t.onchain.chains.map((c) => esc(c.name)).join(', ')}. Use the wallet you proved on Me.</span></p>` : ''}
    ${proof}
    ${canReview ? `<label class="f" id="why">Reason, if you send it back<input name="reason" maxlength="500"></label>` : ''}
    <section data-thread aria-label="Comments"></section>
  </div>`

  // one line beside the button: where it stands and who does the next thing
  const reviewer = isChain || t.template === 'listing' ? 'The portal checks it, then a lead.' : state.me.role === 'lead' ? 'Another lead or the owner reviews it.' : 'A lead or the owner reviews it.'
  const next = atOnce ? 'Done as soon as you send it.' : reviewer
  const say = missed ? 'New tasks come at midnight Pacific.'
    : t.status === 'approved' ? (t.reviewedBy ? `Approved by ${t.reviewedBy}.` : 'Checked and approved.')
    : canReview ? `${mine ? 'You' : t.assignee ?? 'Someone'} sent it ${ago(t.submittedAt)}.`
    : t.status === 'submitted' ? (mine ? `Sent. ${reviewer}` : reviewer)
    : canProof ? `It is yours. ${next}`
    : t.canTake ? `Nobody has it yet. ${next}`
    : t.assigneeId ? `${t.assignee} has it.`
    : `For ${t.forRoles ? listOf(t.forRoles.map((r) => ROLE[r])) : 'another role'}.`
  const main = t.canTake ? `<button class="btn pri" data-do="take">${ic('plus')}Take this task</button>`
    : canProof ? `<button class="btn pri" data-do="proof">${ic('send')}${atOnce ? 'Send and finish' : 'Send for review'}</button>`
    : canReview ? `<button class="btn danger" data-do="reject">${ic('x')}Send back</button>${canApprove ? `<button class="btn pri" data-do="approve">${ic('check')}Approve</button>` : ''}`
    : t.status === 'submitted' ? `<button class="btn" data-wait disabled>${ic('clock')}Waiting for review</button>`
    : t.status === 'approved' ? `<button class="btn pri" data-x>${ic('check')}Done</button>`
    : `<button class="btn" data-x>${ic('x')}Close</button>`
  const d = dialog(esc(t.title), body, `<p class="say" role="status" tabindex="-1">${esc(say)}</p>${main}`)
  d.classList.add('task')
  d.addEventListener('close', () => d.classList.remove('task'), { once: true })
  chat.taskThread(id, $('[data-thread]', d))
  // after a press the window stays, and what comes next has the focus
  if (focus === 'steps') ($('.ticks input, #proof input, #proof textarea', d) ?? $('.say', d)).focus()
  else if (focus) $('.say', d).focus()
  const stay = (to) => () => {
    render()
    return openTask(id, to)
  }

  d.onkeydown = (e) => {
    if (!canReview || e.target.matches('input, textarea, select')) return
    if (e.key === 'a' || e.key === 'A') $('[data-do=approve]', d)?.click()
    if (e.key === 'r' || e.key === 'R') {
      e.preventDefault()
      $('#why input', d)?.focus()
    }
  }
  d.oninput = (e) => {
    if (e.target.matches('#proof [name=url], #proof [name=note]')) typed.set(id, { url: $('#proof [name=url]', d).value, note: $('#proof [name=note]', d).value })
  }
  d.onchange = async (e) => {
    const box = e.target.closest('[data-step]')
    if (box) {
      const step = Number(box.dataset.step)
      const put = (on) => {
        ticked[on ? 'add' : 'delete'](step)
        box.checked = on
        const c = $('[data-ticked]', d)
        if (c) c.textContent = count()
      }
      const on = box.checked
      put(on)
      if (!(await act(() => api(`/api/tasks/${id}/tick`, { step, on })))) put(!on)
      return
    }
    if (!e.target.matches('[data-preview]')) return
    const f = e.target.files?.[0]
    const img = $('img.preview', d)
    if (img.src) URL.revokeObjectURL(img.src)
    img.hidden = !f
    if (f) img.src = URL.createObjectURL(f)
  }
  d.onclick = async (e) => {
    const b = e.target.closest('[data-do]')
    if (!b) return
    if (b.dataset.do === 'kit') return (closeDialog(), openListing(t.listingId))
    // a missing field is said at the field itself
    if (b.dataset.do === 'proof') for (const f of $$('#proof [name]', d)) if (!f.reportValidity()) return
    b.disabled = true
    if (b.dataset.do === 'take') await act(() => api(`/api/tasks/${id}/assign`, { assigneeId: state.me.id }), 'It is yours', stay('steps'))
    if (b.dataset.do === 'approve') {
      const ok = await act(() => api(`/api/tasks/${id}/decide`, { approve: true }), 'Approved', doneReload)
      if (ok) cheer('Proof approved', t.title)
    }
    if (b.dataset.do === 'reject') {
      const reason = $('#why input', d).value.trim()
      if (!reason) toast('Write the reason first, so the person knows what to fix.', { kind: 'warning' })
      else await act(() => api(`/api/tasks/${id}/decide`, { approve: false, reason }), 'Sent back', doneReload)
    }
    if (b.dataset.do === 'proof') {
      const f = formData($('#proof', d))
      const file = $('#proof input[type=file]', d)?.files?.[0]
      let b64 = null
      if (file && file.size > 2 * 1024 * 1024) {
        toast('The screenshot is over 2 MB. Crop it or save it smaller.', { kind: 'warning' })
        b.disabled = false
        return
      }
      if (file)
        b64 = await new Promise((res) => {
          const r = new FileReader()
          r.onload = () => res(String(r.result).split(',')[1])
          r.readAsDataURL(file)
        })
      await act(() => api(`/api/tasks/${id}/proof`, { url: f.url, note: f.note, file: b64, connection: f.connection === true }), (o) => (o.status === 'approved' && !o.check ? 'Done.' : null) ?? (o.onchain ? ({ verified: 'Verified on chain. A lead approves it next.', error: `Sent. ${o.check?.note ?? 'The chain is read again soon.'}`, failed: `Not accepted: ${o.check?.note ?? ''}` })[o.check?.state] : null) ?? ({ holding: 'Checked. Held 7 days, then the points are paid.', verified: 'Checked and approved.', needs_review: 'Sent. A reviewer checks this one.', failed: `Not accepted: ${o.check?.note ?? ''}` })[o.check?.state] ?? (t.routine?.launch ? 'Sent. The owner reads it next.' : 'Sent. A lead reads it next.'), () => {
        typed.delete(id)
        return stay('say')()
      })
    }
    b.disabled = false
  }
}
async function newTask() {
  const people = await firstRead('/api/assignable')
  if (!people) return
  const d = dialog(
    'New task',
    `<div class="form" id="nt"><label class="f">Type<select name="template">${Object.entries(TEMPLATE).map(([k, [l]]) => {
      const c = (state.chainTasks ?? []).find((x) => x.template === k)
      return c ? `<option value="${k}" ${c.open ? '' : 'disabled'}>${l} (${esc(c.productName)}, ${c.open ? 'checked on chain' : 'soon'})</option>` : `<option value="${k}">${l}</option>`
    }).join('')}</select></label>
    <label class="f" id="nt-chain" hidden>Chain${tip('Empty means any chain the product runs on. The proof is read on that chain.')}<select name="chainId"><option value="">Any chain it runs on</option></select></label>
    <label class="f">Title<input name="title" maxlength="140" required></label>
    <div class="grid g2"><label class="f">Product${productSelect()}</label><label class="f">Site, if it is for one<input name="site" placeholder="example.com"></label></div>
    <div class="grid g2"><label class="f">Who<select name="assigneeId"><option value="">Open to take</option>${people.map((p) => `<option value="${p.id}">${esc(p.name || p.email)} (${ROLE[p.role]})</option>`).join('')}</select></label><label class="f">Due${dueInput()}</label></div>
    <label class="f">What the post must carry, for posts ${tip('A link or handle the post must contain, like routerhouse.xyz or @RouterHouse. Empty means the product site.')}<input name="requireText" maxlength="200" placeholder="routerhouse.xyz"></label>
    <label class="f">Details<textarea name="details" maxlength="4000"></textarea></label></div>`,
    `<button class="btn pri" data-do="make">${ic('plus')}Make task</button>`,
  )
  // an on-chain type picks its own product; the chain list is the product's live chains from the registry
  const sync = () => {
    const c = (state.chainTasks ?? []).find((x) => x.template === $('#nt [name=template]', d).value)
    $('#nt-chain', d).hidden = !c
    if (c) $('#nt-chain select', d).innerHTML = `<option value="">Any chain it runs on</option>${c.chains.map((x) => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}`
  }
  $('#nt [name=template]', d).onchange = sync
  d.onclick = async (e) => {
    if (!e.target.closest('[data-do=make]')) return
    const f = formData($('#nt', d))
    await act(() => api('/api/tasks', { ...f, dueAt: dueTs(f.due) }), 'Task made', doneReload)
  }
}

/* ---------------------------------------------------------------- listings */
const sitemark = (site) => `<img class="smark" src="/sitemark/${esc(String(site).split('/')[0])}" alt="" width="28" height="28" loading="lazy">`
const LSTATUS = { todo: ['Not listed', '', 'circle-help'], assigned: ['Being listed', 'acc', 'user'], submitted: ['Link sent, checking', 'warn', 'clock'], live: ['Live', 'good', 'check'], rejected: ['Sent back', 'bad', 'circle-alert'] }
const lchip = (l) => {
  if (l.status === 'live' && l.check?.state === 'gone') return `<span class="chip bad">${ic('circle-alert')}Gone from the site</span>`
  const [t, k, i] = LSTATUS[l.status] ?? [l.status, '', 'info']
  return `<span class="chip ${k}">${ic(i)}${t}</span>`
}
const LKIND = { launch: 'Launch site', saas: 'Software reviews', company: 'Company profile', crypto: 'Crypto directory', chain: 'Chain ecosystem', dev: 'Developer directory', ai: 'AI directory', directory: 'Directory', token: 'Token site', forum: 'Forum', wallet: 'Wallet list', payments: 'Payments directory', identity: 'Sign-in directory', consumer: 'App directory', ads: 'Ad network directory', community: 'Community', store: 'App store' }
const gateShut = (l) => l.gate && !l.gate.open
const gateChip = (l) => (!l.gate ? '' : `<span class="chip">${ic('layers')}${esc(l.gate.group)}</span>${l.gate.open ? '' : `<span class="chip warn">${ic('lock')}Not open yet</span>`}`)
const costChip = (l) => (l.needsOwnerOk ? `<span class="chip warn">${ic('lock')}${esc(l.cost.label)}</span>` : l.cost?.type === 'paid' ? `<span class="chip good">${ic('check')}Cost approved</span>` : '')
const followChip = (l) => (l.check?.dofollow == null ? '' : l.check.dofollow ? `<span class="chip good">${ic('link')}Follow link</span>` : `<span class="chip">${ic('link')}Nofollow</span>`)
async function pageListings() {
  const q = new URLSearchParams(location.search)
  const sel = q.get('product') ?? ''
  const show = q.get('show') ?? 'open'
  const all = await api('/api/listings')
  const prods = [...new Set(all.map((l) => l.product))].sort((a, b) => product(a).name.localeCompare(product(b).name))
  const inProd = sel ? all.filter((l) => l.product === sel) : all
  const SHOW = { open: ['Open to take', (l) => l.status === 'todo' || l.status === 'rejected'], mine: ['Mine', (l) => l.mine], live: ['Live', (l) => l.status === 'live' && l.stage !== 'dead'], gone: ['Gone', (l) => l.stage === 'dead'], noads: ['No self-promotion', (l) => l.promo?.rule === 'no-ads'], all: ['All', () => true] }
  const rank = (l) => (l.mine && l.status !== 'live' ? 0 : l.status === 'rejected' ? 1 : l.status === 'todo' ? 2 : l.status === 'submitted' ? 3 : l.status === 'assigned' ? 4 : 5)
  const list = inProd.filter(SHOW[show]?.[1] ?? (() => true)).sort((a, b) => rank(a) - rank(b) || (sel ? 0 : product(a.product).name.localeCompare(product(b.product).name)) || (a.rank ?? 999) - (b.rank ?? 999) || a.siteName.localeCompare(b.siteName))
  const prog = prods.map((p) => {
    const mine = all.filter((l) => l.product === p)
    const live = mine.filter((l) => l.status === 'live').length
    return `<a class="pg ${sel === p ? 'on' : ''}" href="/listings?product=${p}&show=${show}" data-link aria-label="${esc(product(p).name)}: ${live} of ${mine.length} live">${pmark(p)}<span class="pgn">${esc(product(p).name)}</span><span class="mono">${live}/${mine.length}</span><span class="meter"><i style="width:${mine.length ? (live / mine.length) * 100 : 0}%"></i></span></a>`
  })
  const lact = (l) =>
    l.status === 'live' && l.liveUrl
      ? `<a class="btn sm" href="${esc(l.liveUrl)}" target="_blank" rel="noopener noreferrer">${ic('external-link')}Open</a>`
      : l.needsOwnerOk || gateShut(l)
        ? `<button class="btn sm" data-lstart="${l.id}">${ic('eye')}View</button>`
      : l.mine || l.status === 'todo' || l.status === 'rejected'
        ? `<button class="btn sm ${l.mine ? '' : 'pri'}" data-lstart="${l.id}">${ic(l.mine ? 'arrow-right' : 'play')}${l.mine ? 'Continue' : 'Start'}</button>`
        : state.areas.manage
          ? `<button class="btn sm" data-lstart="${l.id}">${ic('eye')}View</button>`
          : ''
  const rows = list.map((l) => `<div class="lrow">${sitemark(l.site)}<span class="ln"><b>${esc(l.siteName)}</b><small>${esc(l.site)}</small></span><span class="lm">${sel ? '' : pchip(l.product)}<span class="chip">${esc(LKIND[l.kind] ?? l.kind)}</span>${promoChip(l)}${followChip(l)}${costChip(l)}${gateChip(l)}</span><span class="ls">${lchip(l)}${l.claimedBy && !l.mine && l.status !== 'live' ? `<small>${esc(l.claimedBy)} has it</small>` : ''}</span><span class="la">${lact(l)}</span></div>`)
  const f50 = inProd.filter((l) => l.first50)
  const sites50 = [...new Map(f50.map((l) => [l.rank, l])).values()].sort((a, b) => a.rank - b.rank).map((s) => ({ s, on: f50.filter((l) => l.rank === s.rank).sort((a, b) => product(a.product).name.localeCompare(product(b.product).name)) }))
  const tabsL = [[`/listings?${new URLSearchParams({ ...(sel ? { product: sel } : {}), show: 'first' })}`, 'First 50', 'star', show === 'first'], ...Object.entries(SHOW).filter(([k]) => k !== 'noads').map(([k, [label]]) => [`/listings?${new URLSearchParams({ ...(sel ? { product: sel } : {}), show: k })}`, `${label} ${inProd.filter(SHOW[k][1]).length}`, { open: 'search', mine: 'user', live: 'check', gone: 'circle-alert', all: 'layers' }[k], k === show])]
  return `${head('Listings', 'Pick a site, copy the kit, paste your listing link. The portal checks it and pays the points.', state.areas.manage ? `<button class="btn" data-addlistings>${ic('plus')}Add sites</button>` : '')}${howto('listings')}
  <div class="pgs">${prog.join('')}</div>
  <label class="f pgsel">Product<select data-lprod>${[['', `All products (${all.filter((l) => l.status === 'live').length}/${all.length} live)`], ...prods.map((p) => [p, `${product(p).name} (${all.filter((l) => l.product === p && l.status === 'live').length}/${all.filter((l) => l.product === p).length} live)`])].map(([v, t]) => `<option value="${v}" ${v === sel ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
  <nav class="gls-vtabs" aria-label="Show">${tabsL.map(([href, label, icon, on]) => `<a href="${esc(href)}" data-link ${on ? 'class="gls-on" aria-current="page"' : ''}>${gi(icon)}${label}</a>`).join('')}</nav>
  ${show === 'first' ? first50(sites50, f50) : `<div class="card">${sel ? `<div class="row" style="margin-bottom:8px"><h2>${pmark(sel)}${esc(product(sel).name)}</h2><a class="btn sm sp" href="/listings?show=${show}" data-link>${ic('x')}All products</a></div>` : ''}${rows.length ? `<div class="lrows">${rows.slice(0, 12).join('')}${rows.length > 12 ? `<div data-rest hidden class="lrows">${rows.slice(12).join('')}</div>` : ''}</div>${moreBtn(rows.length)}` : empty(show === 'mine' ? 'You have no listings yet. Start one from Open to take.' : show === 'live' ? 'Nothing live here yet.' : 'Every site here is taken. Check Mine, or ask for more sites.', show === 'open' ? '' : `<a class="btn sm" href="/listings?show=open" data-link>${ic('search')}Open to take</a>`)}</div>`}`
}
// The 50 places to start with, best first. One row a site, one button for each product that fits it, with where it stands.
const F50 = { todo: ['Not listed', 'plus'], assigned: ['Being listed', 'user'], submitted: ['Link sent', 'clock'], live: ['Live', 'check'], rejected: ['Sent back', 'circle-alert'] }
const promoChip = (l) => (l.promo?.rule === 'no-ads' ? `<span class="chip warn promo">${ic('circle-alert')}No self-promotion</span>` : '')
function first50(list, rows) {
  const n = (k) => rows.filter((l) => l.status === k).length
  const li = ({ s, on }) => `<li><span class="mono f-n">${s.rank}</span>${sitemark(s.site)}<span class="ln"><b>${esc(s.siteName)}</b><small>${esc(LKIND[s.kind] ?? s.kind)}${s.cost?.type === 'free+paid' ? ', free with paid extras' : ', free'}</small></span><span class="f-p">${on.map((l) => { const [t, i] = F50[l.status] ?? F50.todo; return `<button type="button" class="f-b ${l.status}" data-lstart="${l.id}" aria-label="${esc(product(l.product).name)}: ${t}" title="${esc(product(l.product).name)}: ${t}">${pmark(l.product)}<i>${ic(i)}</i></button>` }).join('')}</span></li>`
  return `<section class="card f50" aria-labelledby="f5-h"><h2 id="f5-h">${ic('star')}The first ${list.length} sites<span class="chip sp">${n('live')} of ${rows.length} live</span></h2><p class="hint f-k">${Object.entries(F50).map(([k, [t, i]]) => `<span class="${k}"><i>${ic(i)}</i>${t} ${n(k)}</span>`).join('')}</p>
  <ol class="f-l">${list.slice(0, 12).map(li).join('')}</ol>${list.length > 12 ? `<ol data-rest hidden class="f-l">${list.slice(12).map(li).join('')}</ol>` : ''}${moreBtn(list.length)}</section>`
}
// What the site asks for and where we read it (its own pages, with the date).
const siteNeeds = (s) => {
  const r = s.requirements
  if (!r) return ''
  const lim = r.limits ?? {}
  const limits = [lim.name && `name ${lim.name}`, lim.tagline && `tagline ${lim.tagline}`, lim.description && `description ${lim.description}`].filter(Boolean).join(', ')
  const row = (k, v) => (v && !/^not stated$/i.test(v) ? `<dt>${k}</dt><dd>${esc(v)}</dd>` : '')
  const src = s.sourceUrl ? `<dt>Read from</dt><dd><a href="${esc(s.sourceUrl)}" target="_blank" rel="noopener noreferrer">${esc(new URL(s.sourceUrl).host)}</a> on ${esc(s.readAt ?? '')}${s.verified && s.verified !== 'read' ? ` (${esc(s.verified)})` : ''}</dd>` : ''
  return `${row('Account', r.account)}${row('Logo', r.logo)}${row('Screenshots', r.screenshots)}${limits ? `<dt>Character limits</dt><dd>${limits}</dd>` : ''}${row('Categories', r.categories)}${row('Review time', r.reviewTime)}${row('Also', r.other)}${src}`
}
// The exact words for one site. Copying waits with the site: the chains are filled in when it opens.
const siteTextsHtml = (texts, s, l) => (texts?.length ? `<h3 class="sub">${ic('target')}Text for ${esc(s.name)}</h3>${gateShut(l) ? `<p class="note">${ic('lock')}<span>Do not send this yet. ${esc(l.gate.label)}.</span></p>` : ''}<div class="kpack">${texts.map((t) => `<div class="kpb"><div class="row"><b>${esc(t.label)}</b><span class="sp">${gateShut(l) ? '' : copyBtn(t.text)}</span></div><p class="post" style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(t.text)}</p></div>`).join('')}</div>` : '')
// The text cut to this site's limits. Same sources as the kit; the count shows it fits.
const sitePackHtml = (sp, s) => {
  if (!sp) return ''
  const blk = (label, text, max) => (text ? `<div class="kpb"><div class="row"><b>${label}</b><span class="hint mono">${text.length}${max ? ` / ${max}` : ''} characters</span><span class="sp">${copyBtn(text)}</span></div><p class="post">${esc(text)}</p></div>` : '')
  return `<h3 class="sub">${ic('target')}Cut for ${esc(s.name)}</h3><div class="kpack">${blk('One-line pitch', sp.pitch, sp.limits.tagline)}${blk('Short description', sp.short, null)}${blk('Long description', sp.long, sp.limits.description)}${blk('Category', [sp.category, sp.siteCategories && `This site offers: ${sp.siteCategories}`].filter(Boolean).join('. '), null)}${blk('Team and contact', `${sp.team.company}, ${sp.team.contact}`, null)}${blk('If the site asks about an audit', sp.audit, null)}</div>`
}
// The listing kit: four steps in one window. Numbers are the real order of the work.
const LSTEPS = ['About the site', 'Your kit', 'Submit it', 'Paste the link']
async function openListing(id, at = null) {
  const k = await act(() => api(`/api/listings/${id}/kit`))
  if (!k) return
  const l = k.listing
  const s = k.site ?? { name: l.siteName, domain: l.site, steps: ['Open the site and find its submit page.', 'Fill in the fields from the kit.', 'Submit, then paste the listing link here.'], audience: '', effortMin: null, eligibility: '', logo: '' }
  const mineNow = l.mine
  let step = at ?? (l.status === 'submitted' || l.status === 'live' ? 3 : mineNow ? 1 : 0)
  const fieldRow = (f) => `<div class="kf"><span class="kl">${esc(f.label)}${f.value ? '' : tip(esc(f.source))}</span>${f.value ? `<span class="kv">${esc(f.value)}</span>${copyBtn(f.value)}` : `<span class="kv muted">Not read. ${esc(f.source)}</span><span></span>`}</div>`
  const all = k.fields.filter((f) => f.value).map((f) => `${f.label}: ${f.value}`).join('\n')
  const body = () => {
    const panes = [
      `<div class="kpane"><div class="row">${sitemark(l.site)}<div><b>${esc(s.name)}</b><div class="muted">${esc(s.domain)}</div></div></div>
        <dl class="kmeta">${s.audience ? `<dt>Who reads it</dt><dd>${esc(s.audience)}</dd>` : ''}${s.effortMin ? `<dt>Time</dt><dd>About ${s.effortMin} minutes</dd>` : ''}${s.eligibility ? `<dt>Who can list</dt><dd>${esc(s.eligibility)}</dd>` : ''}${l.cost ? `<dt>Cost</dt><dd>${esc(l.cost.label)}${l.cost.priceText && l.cost.type !== 'free' ? `<br><small class="muted">The site says: ${esc(l.cost.priceText)}</small>` : ''}</dd>` : ''}${siteNeeds(s)}<dt>Link type ${tip('A follow link passes search ranking to our site; a nofollow link still brings visitors. The portal reads which one it is once the listing is live.')}</dt><dd>${l.check?.dofollow == null ? 'Read when it is live' : l.check.dofollow ? 'Follow' : 'Nofollow'}</dd></dl>
        ${l.promo ? `<p class="note warn">${ic('circle-alert')}<span>${esc(l.promo.note)}</span></p>` : ''}${l.recheck ? `<p class="hint">${l.recheck.note ? esc(l.recheck.note) : 'The submit page answered and takes entries.'} Looked at ${esc(l.recheck.at)}.</p>` : ''}
        ${l.needsOwnerOk ? `<p class="note">${ic('lock')}<span>${esc(l.cost.label)}. Nobody can take it until the owner approves the cost.</span></p>` : ''}
        ${gateShut(l) ? `<p class="note">${ic('lock')}<span>${esc(l.gate.label)}. It opens by itself: ${esc(l.gate.why)}.</span></p>` : ''}
        ${mineNow ? `<p class="note good">${ic('check')}It is yours. Nobody else can take it.</p>` : gateShut(l) ? '' : l.status === 'todo' || l.status === 'rejected' ? `<p class="hint">Taking it locks this site for ${esc(k.name)} so two people never list the same thing.</p>` : `<p class="note">${ic('user')}${esc(l.claimedBy ?? 'Someone')} has this one.</p>`}</div>`,
      `<div class="kpane"><div class="row"><span class="hint grow">Copy each field into the site. Read from the Gully registry and ${esc(new URL(product(k.product).url ?? 'https://gullylabs.xyz').host)}.</span>${copyBtn(all, 'Copy all')}</div><div class="kfs">${k.fields.map(fieldRow).join('')}</div>${siteTextsHtml(k.texts, s, l)}${sitePackHtml(k.sitePack, s)}${(k.pack ?? []).length ? `<h3 class="sub">${ic('book-open')}Ready-to-paste text</h3><div class="kpack">${k.pack.map((b) => `<div class="kpb"><div class="row"><b>${esc(b.label)}</b><span class="hint">From ${esc(b.source)}</span><span class="sp">${copyBtn(b.text)}</span></div><p class="post">${esc(b.text)}</p></div>`).join('')}</div>` : ''}
        <div class="kf"><span class="kl">Logo ${tip(esc(s.logo || 'Use the official file as it is. Do not redraw or recolour it.'))}</span><span class="kv row">${k.logos.map((g) => `<a class="btn sm" href="${esc(g.href)}" download="${esc(g.file)}">${ic('download')}${esc(g.label)}</a>`).join('')}</span><span></span></div></div>`,
      `<div class="kpane"><ol class="ksteps">${s.steps.map((x) => `<li>${esc(x)}</li>`).join('')}</ol><div class="row"><a class="btn pri" href="${esc(l.submitUrl ?? `https://${s.domain}`)}" target="_blank" rel="noopener noreferrer">${ic('external-link')}Open ${esc(s.name)}</a>${s.urlChecked === false ? `<span class="hint">If the page has moved, use the site's own Submit link.</span>` : ''}</div><p class="hint">The portal never submits for you: sites ask a person to sign up and confirm.</p></div>`,
      `<div class="kpane"><div class="form" id="lurl"><label class="f">Link to your listing ${tip('The page on the site that shows the product. The portal opens it and looks for the product name and a link to our site.')}<input name="url" type="url" inputmode="url" placeholder="https://" value="${esc(l.liveUrl ?? '')}" ${mineNow && !gateShut(l) ? '' : 'disabled'}></label><div class="row"><button class="btn pri" data-lurl ${mineNow && !gateShut(l) ? '' : 'disabled'}>${ic('check')}Check it</button>${l.liveUrl ? `<button class="btn" data-lrecheck>${ic('refresh-cw')}Check again</button>` : ''}</div></div>
        <div id="lres">${l.check ? checkNote(l.check) : mineNow ? '' : '<p class="hint">Only the person who has this listing sends its link.</p>'}</div></div>`,
    ]
    return `<ol class="kstepper">${LSTEPS.map((t, i) => `<li class="${i < step ? 'done' : i === step ? 'on' : ''}"><button type="button" data-kgo="${i}" ${i === step ? 'aria-current="step"' : ''}><i>${i + 1}</i><span>${t}</span></button></li>`).join('')}</ol>${panes[step]}`
  }
  const foot = () => `${step > 0 ? `<button class="btn" data-kback>${ic('arrow-left')}Back</button>` : ''}<span class="sp"></span>${step === 0 && l.needsOwnerOk ? (state.me.role === 'owner' ? `<button class="btn pri" data-kcost>${ic('check')}Approve the cost</button>` : `<button class="btn" data-knext>${ic('arrow-right')}See the kit</button>`) : step === 0 && gateShut(l) ? `<button class="btn" data-knext>${ic('arrow-right')}See the kit</button>` : step === 0 && !mineNow && (l.status === 'todo' || l.status === 'rejected') ? `<button class="btn pri" data-ktake>${ic('check')}Take it</button>` : step < 3 ? `<button class="btn pri" data-knext>${ic('arrow-right')}Next</button>` : `<button class="btn" data-x>${ic('check')}Done</button>`}`
  const d = dialog(`List ${esc(k.name)} on ${esc(s.name)}`, body(), foot())
  d.classList.add('kit')
  $('.df [data-knext], .df [data-ktake], .df [data-x]', d)?.focus()
  const draw = (focus = '.df [data-knext], .df [data-ktake], .df [data-x]') => {
    $('.db', d).innerHTML = body()
    $('.df', d).innerHTML = foot()
    $(focus, d)?.focus()
  }
  d.onclick = async (ev) => {
    const g = ev.target.closest('[data-kgo]')
    if (g) return ((step = Number(g.dataset.kgo)), draw(`[data-kgo="${step}"]`))
    if (ev.target.closest('[data-kback]')) return ((step = Math.max(0, step - 1)), draw())
    if (ev.target.closest('[data-knext]')) return ((step = Math.min(3, step + 1)), draw())
    if (ev.target.closest('[data-kcost]')) {
      const ok = await act(() => api(`/api/listings/${id}/cost`, { ok: true }), `Cost approved. ${s.name} can be taken now.`)
      if (ok) {
        render()
        return openListing(id, 0)
      }
    }
    if (ev.target.closest('[data-ktake]')) {
      const ok = await act(() => api(`/api/listings/${id}/claim`, {}), `${s.name} is yours. Copy the kit next.`)
      if (ok) {
        render()
        return openListing(id, 1)
      }
    }
    if (ev.target.closest('[data-lurl]')) {
      const url = $('#lurl input[name=url]', d).value.trim()
      const r = await act(() => api(`/api/listings/${id}/url`, { url }))
      if (r) showCheck(r)
    }
    if (ev.target.closest('[data-lrecheck]')) {
      const r = await act(() => api(`/api/listings/${id}/check`, {}))
      if (r) showCheck(r)
    }
  }
  const showCheck = (r) => {
    $('#lres', d).innerHTML = r.check ? checkNote({ ...r.check, at: Date.now() }) : ''
    toast(r.check?.state === 'live' ? 'Live. The site shows it.' : r.check?.state === 'missing' ? 'Not there yet. It is checked again in a few hours.' : 'The site would not let us read it. A reviewer looks at it.', { kind: r.check?.state === 'live' ? 'good' : 'warning' })
    render()
  }
  d.addEventListener('close', () => d.classList.remove('kit'), { once: true })
}
const checkNote = (c) => `<p class="note ${c.state === 'live' ? 'good' : c.state === 'error' ? '' : 'bad'}">${ic(c.state === 'live' ? 'check' : c.state === 'error' ? 'info' : 'circle-alert')}<span>${esc(c.note ?? '')}${c.at ? ` <span class="muted">Checked ${ago(c.at)}.</span>` : ''}</span></p>`
document.addEventListener('change', (e) => {
  const s = e.target.closest('[data-lprod]')
  if (!s) return
  const q = new URLSearchParams(location.search)
  s.value ? q.set('product', s.value) : q.delete('product')
  history.pushState(null, '', `/listings?${q}`)
  render()
})
document.addEventListener('click', (e) => {
  const st = e.target.closest('[data-lstart]')
  if (st) return openListing(Number(st.dataset.lstart))
  if (e.target.closest('[data-addlistings]')) {
    const d = dialog('Add sites', `<div class="form" id="al"><label class="f">Product${productSelect()}</label><label class="f">Sites, one per line<textarea name="sites" placeholder="producthunt.com&#10;https://alternativeto.net/submit"></textarea></label><p class="hint">The catalog already holds the common sites for every live product. Add only ones it does not have.</p></div>`, `<button class="btn pri" data-do="add">${ic('plus')}Add</button>`)
    d.onclick = async (ev) => {
      if (!ev.target.closest('[data-do=add]')) return
      const f = formData($('#al', d))
      const rows = f.sites.split('\n').map((x) => x.trim()).filter(Boolean).map((x) => ({ product: f.product, site: x, submitUrl: x.includes('/') ? x : null, source: 'added by hand' }))
      await act(() => api('/api/listings', { rows }), (o) => `${o.added} added${o.skipped.length ? `, ${o.skipped.length} already tracked` : ''}`, doneReload)
    }
  }
})

/* ------------------------------------------------------------- forum posts */
async function pagePosts() {
  const sel = new URLSearchParams(location.search).get('product') ?? ''
  const all = await api('/api/texts')
  const list = sel ? all.filter((t) => t.product === sel) : all
  const cards = list.map((t) => `<div class="card stack"><div class="row">${pchip(t.product)}<b>${esc(t.title)}</b></div><p class="post">${esc(t.body)}</p><div class="row">${t.usedOn.length ? t.usedOn.map((u) => `<span class="chip good" title="Already posted here">${ic('check')}${esc(u.site)}</span>`).join('') : `<span class="chip">${ic('clock')}Not posted yet</span>`}<span class="sp row">${copyBtn(t.body)}<button class="btn sm pri" data-post="${t.id}">${ic('send')}Post this</button></span></div></div>`)
  return `${head('Forum posts', 'Approved texts only. One text goes on one site once.')}${howto('posts')}<div class="stack">${productFilter('/posts', [...new Set(all.map((t) => t.product))], sel)}<div class="grid g2">${cards.length ? cards.join('') : `<div class="card" style="grid-column:1/-1">${empty('No approved texts yet. The owner adds them from the marketing folder.')}</div>`}</div></div>`
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-post]')
  if (!b) return
  const d = dialog('Where will you post it?', `<div class="form" id="sp"><label class="f">Site<input name="site" placeholder="reddit.com" required></label><p class="hint">After you post, send the link in the task ("Posted at").</p></div>`, `<button class="btn pri" data-do="go">${ic('check')}Start</button>`)
  d.onclick = async (ev) => {
    if (!ev.target.closest('[data-do=go]')) return
    await act(() => api('/api/texts/start', { textId: Number(b.dataset.post), site: formData($('#sp', d)).site }), 'Task made. Post it, then send the link.', (t) => {
      render()
      openTask(t.id)
    })
  }
})

/* --------------------------------------------------------------- share kit */
// Links as rows that fit any width (a container query stacks them on narrow cards): product, the link (wraps, never cut),
// clicks, sign-ups, Copy and QR. Media comes from the brand library; drafts say so and are never to be posted.
const TAB_ORDER = ['logo', 'kit', 'social', 'banner', 'video']
const LIBKIND = { banner: ['Banners', 'image'], video: ['Videos', 'film'], social: ['Social images', 'share-2'], logo: ['Logos', 'award'], kit: ['Kit files', 'droplet'] }
const libStatus = (i) => (i.status === 'approved' ? `<span class="chip good">${ic('check')}Approved</span>` : i.status === 'official' ? `<span class="chip acc">${ic('badge-check')}Official kit</span>` : `<span class="chip warn" title="${esc(i.note || 'No approval recorded. Do not post it.')}">${ic('pencil')}Draft, do not post</span>`)
// How old the library is, on every page that hands out its files. Two weeks without a check of the words: say so in amber.
const LIB_OLD = 14 * 86_400_000
const libAge = (d) => {
  if (!d?.builtAt) return ''
  const built = Date.parse(d.builtAt)
  const read = Date.parse(d.checkedAt ?? '')
  const old = !(Date.now() - read < LIB_OLD)
  return `<p class="note ${old ? 'warn' : 'good'}">${ic(old ? 'circle-alert' : 'check')}<span>Files from ${fmtDay(built)}, ${ago(built)}. ${read ? `Words checked ${fmtDay(read)}, ${ago(read)}.` : 'No check of the words is on record.'}${old ? ' Ask a lead before you post one.' : ''}</span></p>`
}
const fsize = (b) => (b >= 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`)
const libSrc = (i) => `/files/library/${i.file.split('/').map(encodeURIComponent).join('/')}`
function libTile(i, { prod = false } = {}) {
  const src = libSrc(i)
  // videos load only when played: a page of tiles never pulls tens of MB
  const media = i.ext === 'mp4' ? `<button type="button" class="lt-play" data-play="${src}" aria-label="Play ${esc(i.title)}">${ic('play')}<span>Play</span></button>` : `<img src="${src}" alt="${esc(i.title)}" loading="lazy" decoding="async">`
  const dims = i.w && i.h ? `${i.w} × ${i.h}` : i.ext.toUpperCase()
  return `<figure class="lt ${i.bg === 'light' ? 'on-l' : i.bg === 'dark' ? 'on-d' : ''}"><div class="lt-m">${media}</div><figcaption><span class="lt-t">${prod ? `${pmark(i.product)}` : ''}${esc(i.title)}</span><span class="lt-s"><span class="mono">${dims}</span><span class="mono">${fsize(i.bytes)}</span></span><span class="lt-a">${libStatus(i)}<a class="btn sm" href="${src}?dl=1" download aria-label="Download ${esc(i.title)}">${ic('download')}</a></span></figcaption></figure>`
}
async function pageShare() {
  const { links, assets, clicks30, library = [], libraryDates } = await api('/api/share')
  const sel = new URLSearchParams(location.search).get('product') ?? ''
  const linkRows = links.map((l) => `<div class="srow"><span class="sp-p">${pchip(l.product)}</span><code class="sp-l">${esc(l.link)}</code><span class="sp-n"><b class="mono">${l.clicks}</b><small>clicks</small></span><span class="sp-n">${l.signupsConnected ? `<b class="mono">${l.verified}/${l.signups}</b><small>sign-ups</small>` : `<b class="muted nc">not connected</b><small>sign-ups</small>`}</span><span class="sp-a">${copyBtn(l.link, 'Copy')}<button class="btn sm" data-qr="${esc(l.link)}" data-qrn="${esc(l.product)}" aria-label="QR code for ${esc(l.name)}">${ic('qr-code')}QR</button></span></div>`)
  const posts = (sel ? assets.filter((a) => a.product === sel) : assets).filter((a) => a.kind === 'post')
  const lib = sel ? library.filter((i) => i.product === sel) : library
  const prods = [...new Set([...library.map((i) => i.product), ...assets.map((a) => a.product)])]
  const blocks = [
    posts.length ? `<div class="card"><h2>${ic('message-circle')}Posts</h2><div class="list">${posts.slice(0, 6).map((a) => `<div class="item"><span class="ic">${ic('message-circle')}</span><span><span class="t">${esc(a.title)}</span><span class="s">${pmark(a.product)}${esc(product(a.product).name)}</span><p class="post" style="margin-top:6px">${esc(a.body ?? '')}</p></span>${copyBtn(a.body ?? '', 'Copy')}</div>`).join('')}</div></div>` : '',
    ...['banner', 'video', 'social'].map((k) => {
      const items = lib.filter((i) => i.kind === k)
      if (!items.length) return ''
      return `<div class="card"><h2>${ic(LIBKIND[k][1])}${LIBKIND[k][0]}<a class="btn sm sp" href="/brand${sel ? `/${sel}?kind=${k}` : ''}" data-link>${ic('arrow-right')}All in the brand library</a></h2><div class="lgrid">${items.slice(0, sel ? 8 : 6).map((i) => libTile(i, { prod: !sel })).join('')}</div></div>`
    }),
  ].filter(Boolean)
  const clicks = total(clicks30)
  const sig = links.filter((l) => l.signupsConnected)
  return `${head('Share kit', 'Your own link for each product, and what to post with it.', `<a class="btn" href="/brand" data-link>${ic('package')}Brand library</a>`)}${howto('share')}
  <div class="grid kpis">${tile('link', 'Clicks', clicks, clicks ? '30 days, chart below' : 'None in 30 days', clicks30.slice(-14))}${tile('log-in', 'Sign-ups', sig.length ? sig.reduce((a, l) => a + l.signups, 0) : 'Not connected', sig.length ? `${sig.reduce((a, l) => a + l.verified, 0)} verified` : 'No product reports sign-ups yet')}${tile('share-2', 'Links', links.length, `${links.filter((l) => l.clicks).length} with clicks`)}</div>
  <div class="stack"><div class="card slinks"><h2>${ic('link')}Your links</h2><div class="srows">${linkRows.slice(0, 12).join('')}${linkRows.length > 12 ? `<div data-rest hidden class="srows">${linkRows.slice(12).join('')}</div>` : ''}</div>${moreBtn(linkRows.length)}</div>
  <div class="card">${chart('c-clicks', 'Clicks on your links, 30 days', clicks30, { kind: 'area', height: 120 })}</div>
  ${prods.length > 1 ? productFilter('/share', prods, sel) : ''}
  ${library.length ? libAge(libraryDates) : ''}
  ${blocks.length ? blocks.join('') : `<div class="card">${empty(`No banners, videos or posts for ${sel ? esc(product(sel).name) : 'any product'} yet.`, `<a class="btn sm" href="/brand" data-link>${ic('package')}Brand library</a>`)}</div>`}</div>`
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-qr]')
  if (!b) return
  const d = encodeURIComponent(b.dataset.qr)
  dialog(`${ic('qr-code')}QR code`, `<div class="qrbox"><img src="/api/qr?d=${d}&s=512" alt="QR code for ${esc(b.dataset.qr)}" width="256" height="256"></div><code class="sp-l">${esc(b.dataset.qr)}</code><p class="hint">Black on white with a clear border, so phones read it from print and screens.</p>`, `${copyBtn(b.dataset.qr, 'Copy link')}<a class="btn pri" href="/api/qr?d=${d}&s=512&dl=1&n=${encodeURIComponent(b.dataset.qrn)}" download>${ic('download')}Download SVG</a>`)
})

/* ------------------------------------------------------------ brand library */
async function pageBrand(id) {
  if (id) return pageBrandProduct(id)
  const lib = await api('/api/library')
  if (!lib.ready) return `${head('Brand library', 'Official kits, banners and videos for every product.')}<div class="card">${empty('The library is being loaded onto the server. Check back soon.')}</div>`
  const cards = lib.products.map((p) => {
    const c = p.counts
    return `<a class="card bcard" href="/brand/${esc(p.id)}" data-link><span class="bc-m">${pmark(p.id)}</span><span class="bc-n"><b>${esc(p.name)}</b><small class="mono">${fsize(p.bytes)}</small></span><span class="bc-c">${Object.entries(LIBKIND).filter(([k]) => c[k]).map(([k, [l, i]]) => `<span class="chip">${ic(i)}${c[k]} ${l.toLowerCase()}</span>`).join('')}</span></a>`
  })
  const sum = (k) => lib.products.reduce((a, p) => a + (p.counts[k] || 0), 0)
  return `${head('Brand library', 'Official kits, banners and videos for every product. Use the files as they are.')}
  <div class="grid kpis">${tile('layers', 'Products', lib.products.length, `Updated ${ago(Date.parse(lib.builtAt))}`)}${tile('award', 'Logos and marks', sum('logo'), 'Dark and light versions')}${tile('image', 'Banners', sum('banner'), 'Every ad size')}${tile('film', 'Videos', sum('video'), 'Promos and teasers')}</div>
  ${libAge(lib)}
  <div class="bgrid">${cards.join('')}</div>`
}
async function pageBrandProduct(id) {
  const p = await api(`/api/library/${encodeURIComponent(id)}`)
  if (p.missing) return `<a href="/brand" data-link class="row muted back">${ic('arrow-left')}Brand library</a>${head('Not in the library')}<div class="card">${empty('No kit for this product yet.')}</div>`
  const counts = Object.fromEntries(Object.keys(LIBKIND).map((k) => [k, p.items.filter((i) => i.kind === k).length]))
  const want = new URLSearchParams(location.search).get('kind')
  // a kind this product has none of falls back to the first it has, never an empty box
  const kind = counts[want] ? want : TAB_ORDER.find((k) => counts[k])
  const items = p.items.filter((i) => i.kind === kind)
  const tiles = items.map((i) => libTile(i))
  const sw = p.colours.map((c) => `<button class="swc" data-copy="${esc(c.hex)}" aria-label="Copy ${esc(c.name)} ${esc(c.hex)}"><i style="background:${esc(c.hex)}"></i><span><b>${esc(c.name)}</b><small class="mono">${esc(c.hex)}</small></span>${ic('copy')}</button>`)
  const r = p.rules ?? { do: [], dont: [] }
  const drafts = p.items.filter((i) => i.status === 'draft').length
  const kindTabs = TAB_ORDER.filter((k) => counts[k]).map((k) => [k, LIBKIND[k]]).map(([k, [l, i]]) => `<a href="/brand/${esc(p.id)}?kind=${k}" data-link ${k === kind ? 'class="gls-on" aria-current="page"' : ''}>${gi(i)}${l} <span class="mono">${counts[k]}</span></a>`)
  return `<a href="/brand" data-link class="row muted back">${ic('arrow-left')}Brand library</a>${head(`<span class="hmark">${pmark(p.id)}${esc(p.name)}</span>`, drafts ? `${drafts} files are drafts: no approval is recorded, so they are not posted.` : 'Official files. Use them as they are.', p.zip?.bytes ? `<a class="btn pri" href="/files/library/zips/${esc(p.id)}.zip" download>${ic('download')}Download all, ${fsize(p.zip.bytes)}</a>` : '')}
  <div class="grid bk">
    <div class="card"><h2>${ic('droplet')}Colours and type</h2>${sw.length ? `<div class="sws">${sw.join('')}</div><p class="hint">From the kit. Click a colour to copy it.</p>` : '<p class="hint">The kit names no colours.</p>'}<div class="fonts"><h3>${ic('hash')}Type</h3>${p.fonts.length ? p.fonts.map((f) => `<span class="chip">${esc(f.name)}, ${esc(f.use.toLowerCase())}</span>`).join('') : '<span class="hint">The kit names no typeface. Use the logo files; never type the name in another font.</span>'}</div></div>
    <div class="card"><h2>${ic('book-open')}Use it right</h2><div class="dd"><ul class="do">${[...r.do, ...(p.usage ?? [])].map((x) => `<li>${ic('check')}<span>${esc(x)}</span></li>`).join('')}</ul><ul class="dont">${r.dont.map((x) => `<li>${ic('x')}<span>${esc(x)}</span></li>`).join('')}</ul></div>${(p.notes ?? []).map((n) => `<p class="note warn">${ic('info')}<span>${esc(n)}</span></p>`).join('')}</div>
  </div>
  ${libAge(p)}
  <nav class="gls-vtabs" aria-label="Files">${kindTabs.join('')}</nav>
  <div class="card"><div class="lgrid">${tiles.slice(0, 12).join('')}${tiles.length > 12 ? `<div data-rest hidden class="lgrid lrest">${tiles.slice(12).join('')}</div>` : ''}</div>${moreBtn(tiles.length)}</div>`
}

/* ------------------------------------------------------------------ weekly */
async function pageWeek() {
  const q = new URLSearchParams(location.search)
  const w = await api(`/api/week${q.get('week') ? `?week=${encodeURIComponent(q.get('week'))}` : ''}`)
  const mgr = !!w.products
  const sum = (k) => w.people.reduce((a, p) => a + (p[k] || 0), 0)
  const range = `${fmtDay(w.week.start)} to ${fmtDay(w.week.end - 3_600_000)}`
  const nav = `<a class="btn" href="/week?week=${w.week.prev}" data-link aria-label="Week before">${ic('chevron-left')}</a>${w.week.next ? `<a class="btn" href="/week?week=${w.week.next}" data-link aria-label="Week after">${ic('chevron-right')}</a>` : ''}${w.week.current ? '' : `<a class="btn" href="/week" data-link>${ic('calendar')}This week</a>`}`
  const sign = w.connected.length ? sum('signups') : 'Not connected'
  const rows = w.people.map((p) => `<tr><td><span class="cell">${avatar(p.name, p.id === state.me.id)}<span class="who-c">${esc(p.name)}<small>${ROLE[p.role]}${p.open ? `, ${p.open} open` : ''}</small></span></span></td><td class="num" title="${p.verified} checked by the portal, ${p.byHand} by hand">${p.tasksDone}<small class="muted"> (${p.verified} checked)</small></td><td class="num">${p.listingsLive}</td><td class="num" title="${p.postsHolding} held for the 7-day check">${p.postsLive}</td><td class="num">${p.clicks}</td><td class="num">${w.connected.length ? p.signups : '–'}</td><td class="num">${p.points}</td></tr>`)
  const prodCards = (w.products ?? []).map((p) => `<div class="pw"><span class="pw-h">${pmark(p.product)}<b>${esc(product(p.product).name)}</b></span><span class="pw-n"><span><b class="mono">${p.tasks}</b><small>tasks</small></span><span><b class="mono">${p.verified}</b><small>checked</small></span><span><b class="mono">${p.listingsLive}</b><small>listings</small></span><span><b class="mono">${p.clicks}</b><small>clicks</small></span><span><b class="mono">${p.signups ?? '–'}</b><small>${p.signups == null ? 'not connected' : 'sign-ups'}</small></span></span>${p.people.length ? `<span class="pw-p">${p.people.slice(0, 5).map((x) => `<span class="chip">${avatar(x.name)}${esc(x.name)} ${x.n}</span>`).join('')}</span>` : ''}</div>`)
  const al = (w.alerts ?? []).map((g) => `<details class="al" ${g.items.length ? 'open' : ''}><summary>${ic('circle-alert')}${esc(g.label)}<span class="chip warn sp">${g.items.length}</span></summary><div class="list">${g.items.slice(0, 6).map((t) => `<button class="item" data-task="${t.id}"><span class="ic">${pmark(t.product)}</span><span><span class="t">${esc(t.title)}</span><span class="s">${t.who ? `${esc(t.who)}, ` : ''}since ${fmtDay(t.since)}</span></span>${ic('arrow-right')}</button>`).join('')}</div></details>`)
  const rt = w.routines
  const bars = (list, label) => {
    const top = Math.max(1, ...list.map((x) => x.done + x.missed))
    return `<ul class="dm" data-live>${list.map((x) => `<li><span class="dl">${label(x)}</span><span class="db2" role="img" aria-label="${x.done} done, ${x.missed} missed"><i class="d" style="width:${(x.done / top) * 100}%"></i><i class="m" style="width:${(x.missed / top) * 100}%"></i></span><span class="mono">${x.done}<small> done</small></span><span class="mono ${x.missed ? 'late' : 'muted'}">${x.missed}<small> missed</small></span></li>`).join('')}</ul>`
  }
  const dayTop = Math.max(1, ...rt.daily.map((x) => x.done + x.missed))
  const wd = (d) => new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'UTC' }).format(new Date(`${d}T12:00:00Z`))
  const closed = (l) => l.filter((x) => x.done || x.missed)
  const more = (l, label) => { const c = closed(l); return `${bars(c.slice(0, 12), label)}${c.length > 12 ? `<div data-rest hidden>${bars(c.slice(12), label)}</div>` : ''}${moreBtn(c.length)}` }
  const routineCard = `<div class="card"><h2>${ic('calendar')}Daily and weekly tasks<span class="chip sp">${rt.open} still open</span></h2>${rt.done + rt.missed ? `<div class="dmcols" role="img" aria-label="${rt.daily.map((x) => `${wd(x.day)}: ${x.done} done, ${x.missed} missed`).join('; ')}">${rt.daily.map((x) => `<span class="dc" title="${wd(x.day)}: ${x.done} done, ${x.missed} missed"><span class="dcb"><i class="m" style="height:${(x.missed / dayTop) * 100}%"></i><i class="d" style="height:${(x.done / dayTop) * 100}%"></i></span><small>${wd(x.day)}</small></span>`).join('')}</div><p class="dmkey"><span><i class="d"></i>${rt.done} done</span><span><i class="m"></i>${rt.missed} missed</span></p>${mgr ? `<h3>${ic('layers')}By product</h3>${more(rt.products, (x) => pchip(x.product))}<h3>${ic('users')}By person</h3>${more(rt.people, (x) => (x.id ? `<span class="row" style="gap:6px;flex-wrap:nowrap">${avatar(x.name, x.id === state.me.id)}<span>${esc(x.name)}</span></span>` : `<span class="row muted" style="gap:6px;flex-wrap:nowrap">${ic('circle-help')}<span>Nobody took it</span></span>`))}` : ''}` : empty(rt.open ? 'Nothing sent in yet this week. The first one shows here as soon as it is.' : mgr ? 'No daily or weekly tasks were made in this week.' : 'You had no daily or weekly tasks in this week.', w.week.current ? `<a class="btn sm" href="/tasks/open" data-link>${ic('search')}See what is open</a>` : '')}</div>`
  const byProduct = mgr ? `<div class="card"><h2>${ic('layers')}By product</h2>${prodCards.length ? `<div class="pws">${prodCards.join('')}</div>` : empty('No work for any product this week yet.')}</div>` : ''
  const WPV = [['sum', 'Week', 'chart-bar'], ['work', 'Products', 'layers'], ['run', 'Routines', 'calendar'], ['who', mgr ? 'People' : 'You', 'users']]
  const won = panelNow('week', WPV)
  return `${head(`Week ${esc(w.week.key.split('-W')[1])}`, `${range}, Pacific.${mgr ? '' : ' Your own week.'}`, nav)}
  ${pvBar('week', WPV, won)}${pv('week', 'sum', won, `<div class="grid kpis">${tile('circle-check', 'Tasks done', sum('tasksDone'), `${sum('verified')} checked by the portal`, w.daily)}${tile('globe', 'Listings live', sum('listingsLive'), 'Went live this week')}${tile('message-circle', 'Posts live', sum('postsLive'), sum('postsHolding') ? `${sum('postsHolding')} held for the 7-day check` : 'Checked and still up')}${tile('link', 'Clicks', sum('clicks'), typeof sign === 'number' ? `${sign} verified sign-ups` : 'Sign-ups not connected')}</div>
  <div class="card">${chart('c-wk', 'Tasks approved each day', w.daily, { height: 120, emptyLine: 'Nothing approved this week yet.' })}</div>`)}
  ${pv('week', 'work', won, `${w.work ? workCard(w.work) : ''}${byProduct}`)}
  ${pv('week', 'run', won, `<div class="grid split"><div class="stack">
    ${routineCard}
  </div><div class="stack">
    ${mgr ? `<div class="card"><h2>${ic('bell')}Waiting too long</h2>${al.length ? al.join('') : empty('Nothing is waiting too long.')}</div>` : ''}
    <div class="card"><h2>${ic('info')}How it is counted</h2><ul class="plain"><li>Checked: the portal read the post or listing itself. By hand: a reviewer approved it.</li><li>X posts are read again after 7 days before their points are paid.</li><li>Sign-ups come from each product's own report${w.connected.length ? `: ${w.connected.map((x) => esc(product(x).name)).join(', ')}` : '; none is connected yet'}.</li></ul></div>
  </div></div>`)}
  ${pv('week', 'who', won, `<div class="card"><h2>${ic('users')}${mgr ? 'Who did what' : 'Your week'}</h2>${rows.length ? `<div class="scroll"><table class="wk"><thead><tr><th>Person</th><th class="num">Tasks</th><th class="num">Listings</th><th class="num">Posts</th><th class="num">Clicks</th><th class="num">Sign-ups</th><th class="num">Points</th></tr></thead>${body12(rows)}</table></div>${moreBtn(rows.length)}` : empty('Nobody on the team yet.')}</div>`)}`
}

// Work per product, the last 7 days for every product in the registry. One with nothing in 7 days is a warning.
function workCard(list) {
  const top = Math.max(1, ...list.flatMap((x) => x.days))
  const none = list.filter((x) => x.state === 'none').length
  const row = (x) => `<li class="${x.state}"><span class="dl">${pchip(x.product)}</span><span class="wdays" role="img" aria-label="Tasks made each day: ${x.days.join(', ')}">${x.days.map((n) => `<i style="height:${n ? 20 + (n / top) * 80 : 8}%" class="${n ? 'd' : ''}"></i>`).join('')}</span>${x.state === 'ok' ? `<span class="wn"><b class="mono">${x.made}</b> made, <b class="mono">${x.done}</b> done${x.missed ? `, <b class="mono late">${x.missed}</b> missed` : ''}</span>` : x.state === 'soon' ? '<span class="wn muted">First task comes this week</span>' : `<span class="wn"><span class="chip warn">${ic('circle-alert')}${x.last ? `Nothing since ${fmtDay(Date.parse(`${x.last}T12:00:00Z`))}` : 'No work yet'}</span></span>`}</li>`
  return `<div class="card" id="work" data-live><h2>${ic('layers')}Work per product<span class="chip sp ${none ? 'warn' : 'good'}">${none ? `${none} with nothing in 7 days` : 'All have work'}</span></h2><ul class="wp">${list.slice(0, 12).map(row).join('')}</ul>${list.length > 12 ? `<div data-rest hidden><ul class="wp">${list.slice(12).map(row).join('')}</ul></div>` : ''}${moreBtn(list.length)}${none ? `<a class="btn sm" href="/routines" data-link>${ic('calendar')}Open Routines</a>` : ''}</div>`
}

/* -------------------------------------------------------------- routines */
// The owner's plan: what is made every day and every week, for whom, and what it costs the team in minutes.
const WDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const PROOF_WORD = { link: ['A link', 'link'], shot: ['A screenshot', 'image'], note: ['A short note', 'pencil'] }
const whoWord = (r) => r.person ?? (r.who.split(',').length === 5 ? 'Anyone' : r.who.split(',').map((x) => ROLE[x]).join(', '))
const clockWord = (hm) => { const [h, m] = hm.split(':').map(Number); return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'AM' : 'PM'}` }
const whenWord = (r) => `${r.days === 'daily' ? 'Every day' : r.days === 'weekdays' ? 'Monday to Friday' : `Every ${WDAYS[r.weekday - 1]}`}, by ${clockWord(r.dueTime)}`
const routines = { list: [] }
const plainTitle = (t) => t.replaceAll('{product}', 'each product').replaceAll('{site}', 'its site')
// The launch backlog: off, it says what it would make; on, how far each product is.
function backlogCard(b) {
  const line = b.total ? `${b.done} done, ${b.review} waiting for your review, ${b.taken} taken, ${b.late} late.` : `${b.plan.tasks} tasks, about ${Math.round(b.plan.minutes / 60)} hours, deadlines over ${b.plan.weeks} weeks. Made once.`
  const top = Math.max(1, ...b.products.map((x) => x.total))
  return `<div class="card cov"><div class="sw-head">${ring(b.done, b.total || b.plan.tasks)}<div class="grow"><h2>Launch backlog</h2><p class="hint">${line}</p></div>${b.review ? `<a class="btn sm" href="/tasks/review" data-link>${ic('eye')}Review ${b.review}</a>` : ''}<label class="switch"><input type="checkbox" data-rbacklog ${b.on ? 'checked' : ''} aria-label="Launch backlog"><span>${b.on ? 'On' : 'Off'}</span></label></div>${b.products.length ? `<ul class="dm lb">${b.products.map((x) => `<li><span class="dl">${pchip(x.product)}</span><span class="db2" role="img" aria-label="${x.done} of ${x.total} done"><i class="d" style="width:${(x.done / top) * 100}%"></i><i class="o" style="width:${((x.total - x.done) / top) * 100}%"></i></span><span class="mono">${x.done}/${x.total}</span></li>`).join('')}</ul>` : ''}</div>`
}
async function pageRoutines() {
  const d = await api('/api/routines')
  routines.list = d.routines
  const row = (r) => `<div class="item rt ${r.active && !r.pausedUntil ? '' : 'off'}"><span class="ic">${r.product === '*' ? ic('refresh-cw') : pmark(r.product)}</span><button type="button" class="tk" data-redit="${r.id}"><span class="t">${esc(plainTitle(r.title))}</span><span class="s"><span>${whenWord(r)}</span><span>${r.copies > 1 ? `${r.copies} x ` : ''}${r.minutes} min</span><span>${esc(whoWord(r))}</span>${r.last7.done + r.last7.missed ? `<span>${r.last7.done} done, ${r.last7.missed} missed in 7 days</span>` : ''}${r.why ? `<span class="late">${esc(r.why)}</span>` : ''}</span></button><span class="ra">${r.active ? `<button type="button" class="btn sm" data-rpause="${r.id}" data-days="${r.pausedUntil ? 0 : 7}">${ic(r.pausedUntil ? 'play' : 'pause')}${r.pausedUntil ? `Paused to ${fmtDay(Date.parse(`${r.pausedUntil}T12:00:00Z`))}` : 'Pause a week'}</button>` : ''}<label class="switch"><input type="checkbox" data-ron="${r.id}" ${r.active ? 'checked' : ''} aria-label="${esc(plainTitle(r.title))}"><span>${r.active ? 'On' : 'Off'}</span></label></span></div>`
  const group = (label, icon, list, sum) => `<section class="card"><h2>${ic(icon)}${label}<span class="chip sp">${sum.tasks} ${sum.tasks === 1 ? 'task' : 'tasks'}, ${sum.minutes} min</span></h2>${list.length ? `<div class="list">${list.slice(0, 12).map(row).join('')}${list.length > 12 ? `<div data-rest hidden class="list" style="border-top:1px solid var(--line)">${list.slice(12).map(row).join('')}</div>` : ''}</div>${moreBtn(list.length)}` : empty('None yet. Add one and its tasks start today.', `<button class="btn sm" data-redit="new">${ic('plus')}New routine</button>`)}</section>`
  const miss = d.coverage.missing
  return `${head('Routines', 'Each routine makes its tasks by itself, every day or every week.', `<button class="btn" data-rrun>${ic('refresh-cw')}Make today's tasks now</button><button class="btn pri" data-redit="new">${ic('plus')}New routine</button>`)}
  <div class="card cov" data-live><div class="sw-head">${ring(d.coverage.covered.length, d.products)}<div class="grow"><h2>Products in the next 7 days</h2><p class="hint">${miss.length ? `Nothing planned for ${miss.map((x) => esc(product(x).name)).join(', ')}. Switch on a routine that goes round all products.` : 'Every product gets at least one task.'}</p></div><label class="switch"><input type="checkbox" data-rremind ${d.reminders ? 'checked' : ''}><span>Morning list on Telegram, 8 AM${d.telegram ? '' : ' (bot not connected)'}</span></label></div></div>
  ${backlogCard(d.backlog)}
  <div class="stack">${group('Every day', 'sun', d.routines.filter((r) => r.days !== 'weekly'), d.daily)}${group('Every week', 'calendar', d.routines.filter((r) => r.days === 'weekly'), d.weekly)}</div>`
}
async function editRoutine(id) {
  const n = { title: '', steps: '', template: 'team_work', product: '*', who: 'owner,lead,staff', days: 'daily', weekday: 5, dueTime: '17:00', copies: 1, minutes: 15, proof: 'note', posts: 0, strict: false }
  const r = id === 'new' ? n : routines.list.find((x) => x.id === Number(id)) ?? n
  const people = await firstRead('/api/assignable')
  if (!people) return
  const opt = (v, l, on) => `<option value="${esc(v)}" ${on ? 'selected' : ''}>${esc(l)}</option>`
  const roles = r.who.startsWith('m:') ? [] : r.who.split(',')
  const d = dialog(id === 'new' ? 'New routine' : 'Edit routine', `<div class="form" id="rt">
    <label class="f">Title<input name="title" maxlength="100" value="${esc(r.title)}" required><span class="hint">{product} becomes the product's name, {site} its address.</span></label>
    <label class="f">Steps, one on each line<textarea name="steps" maxlength="1500" rows="6">${esc(r.steps)}</textarea></label>
    <div class="grid g2"><label class="f">Product<select name="product">${opt('*', 'Go round all products', r.product === '*')}${state.products.map((p) => opt(p.id, p.name, p.id === r.product)).join('')}</select></label>
    <label class="f">Type<select name="template">${Object.entries(TEMPLATE).filter(([k]) => !CHAIN_T.has(k) || state.chainTasks.find((x) => x.template === k)?.open).map(([k, [l]]) => opt(k, l, k === r.template)).join('')}</select></label></div>
    <div class="grid g2"><label class="f">Days<select name="days">${[['daily', 'Every day'], ['weekdays', 'Monday to Friday'], ['weekday', 'One day a week'], ['weekly', 'All week, due on a day']].map(([v, l]) => opt(v, l, v === r.days)).join('')}</select></label>
    <label class="f" id="rt-wd">Which day<select name="weekday">${WDAYS.map((l, i) => opt(i + 1, l, i + 1 === r.weekday)).join('')}</select></label></div>
    <div class="grid g2"><label class="f">Due, Pacific time<input name="dueTime" type="time" value="${r.dueTime}" required></label><label class="f">Proof<select name="proof">${Object.entries(PROOF_WORD).map(([k, [l]]) => opt(k, l, k === r.proof)).join('')}</select></label></div>
    <div class="grid g2"><label class="f">How many each time<input name="copies" type="number" inputmode="numeric" min="1" max="10" value="${r.copies}"></label><label class="f">Minutes each<input name="minutes" type="number" inputmode="numeric" min="5" max="240" value="${r.minutes}"></label></div>
    <label class="f">One person, or leave it to the roles below<select name="person">${opt('', 'Anyone with the role', !r.who.startsWith('m:'))}${people.map((p) => opt(`m:${p.id}`, `${p.name || p.email} (${ROLE[p.role]})`, r.who === `m:${p.id}`)).join('')}</select></label>
    <fieldset class="roles" id="rt-roles"><legend>Who can take it</legend>${Object.entries(ROLE).map(([k, l]) => `<label class="tickbox"><input type="checkbox" value="${k}" ${roles.includes(k) ? 'checked' : ''}><span>${l}</span></label>`).join('')}</fieldset>
    <label class="f">Does the person write in public for us<select name="posts">${[[0, 'No'], [1, 'Yes, as themselves: they say who they work with'], [2, 'Yes, from a product account']].map(([v, l]) => opt(v, l, v === r.posts)).join('')}</select></label>
    <label class="tickbox"><input type="checkbox" name="strict" ${r.strict ? 'checked' : ''}><span>No use after the due time (do not make it late)</span></label>
    <p class="hint">Changes count from the next task it makes.</p></div>`, `<button class="btn pri" data-rsave>${ic('check')}Save</button>`)
  const sync = () => {
    const f = formData($('#rt', d))
    $('#rt-wd', d).hidden = f.days !== 'weekday' && f.days !== 'weekly'
    $('#rt-roles', d).hidden = !!f.person
  }
  d.onchange = sync
  sync()
  d.onclick = async (e) => {
    const b = e.target.closest('[data-rsave]')
    if (!b) return
    const f = formData($('#rt', d))
    const who = f.person || $$('#rt-roles input:checked', d).map((x) => x.value).join(',')
    b.disabled = true
    await act(() => api(id === 'new' ? '/api/routines' : `/api/routines/${id}/save`, { ...f, who, weekday: Number(f.weekday), copies: Number(f.copies), minutes: Number(f.minutes), posts: Number(f.posts) }), 'Saved', doneReload)
    b.disabled = false
  }
}
document.addEventListener('click', async (e) => {
  const ed = e.target.closest('[data-redit]')
  if (ed) return editRoutine(ed.dataset.redit)
  const p = e.target.closest('[data-rpause]')
  if (p) return act(() => api(`/api/routines/${p.dataset.rpause}/pause`, { days: Number(p.dataset.days) }), Number(p.dataset.days) ? 'Paused. It starts again by itself.' : 'Running again', render)
  const run = e.target.closest('[data-rrun]')
  if (run) {
    run.disabled = true
    await act(() => api('/api/routines/run', {}), (o) => (o.made ? `${o.made} ${o.made === 1 ? 'task' : 'tasks'} made` : "Today's tasks are already on the list"), render)
    if (run.isConnected) run.disabled = false
  }
})
document.addEventListener('change', (e) => {
  const on = e.target.closest('[data-ron]')
  if (on) return act(() => api(`/api/routines/${on.dataset.ron}/on`, { on: on.checked }), on.checked ? 'On. Its next tasks come by themselves.' : 'Off. Tasks already on the list stay for today.', render)
  const bl = e.target.closest('[data-rbacklog]')
  if (bl) return act(() => api('/api/routines/backlog', { on: bl.checked }), (o) => (o.on ? `On. ${o.changed} tasks are open to take.` : `Off. ${o.changed} tasks nobody had taken are put away.`), render)
  const rm = e.target.closest('[data-rremind]')
  if (rm) act(() => api('/api/settings', { routine_reminders: rm.checked ? 1 : 0 }), rm.checked ? 'On. The list goes out at 8 AM Pacific.' : 'Off', render)
})

/* ---------------------------------------------------------- pay settings */
const SCHED = { daily: ['Daily', 'sun'], weekly: ['Weekly', 'calendar'], monthly: ['Monthly', 'calendar'], per_task: ['Per task', 'circle-check'] }
const ATYPE = { salary: ['Fixed salary', 'wallet'], per_task: ['Per-task rate', 'circle-check'], points: ['Points rate', 'coins'] }
const CUR = { USDC: ['USDC on Base', 'coins'], native: ['ETH on Base', 'gem'], token: ['A token on Base', 'coins'] }
const planLine = (pl) => `${SCHED[pl.schedule][0]}, ${pl.amountType === 'points' ? `points${pl.usdPerPoint ? ` at $${pl.usdPerPoint}` : ''}` : `${usd(pl.amountCents)}${pl.amountType === 'per_task' ? ' a task' : ''}`}${pl.currency === 'USDC' ? '' : `, ${pl.currency === 'token' ? esc(pl.tokenSymbol ?? 'token') : 'ETH'}`}${pl.custom ? '' : ' (default)'}`
const PSTEPS = ['People', 'When', 'Amount', 'Currency', 'Review']
const pay = { step: 0, ids: new Set(), role: '', plan: { schedule: 'monthly', amountType: 'salary', amountUsd: '', usdPerPoint: '', capUsd: '', minUsd: '', holdDays: '0', currency: 'USDC', tokenSymbol: '', tokenAddress: '' } }
async function pagePay() {
  const [d, assets] = await Promise.all([api('/api/payplans'), api('/api/pay/assets').catch(() => null)])
  d.assets = assets?.assets ?? []
  pay.data = d
  const people = d.people
  const T = d.totals
  const rows = people.map((p) => `<div class="item"><span class="ic">${avatar(p.name)}</span><span><span class="t">${esc(p.name)} <span class="muted">${ROLE[p.role]}</span></span><span class="s">${planLine(p.plan)}${p.plan.holdDays ? `, ${p.plan.holdDays} hold days` : ''}</span></span>${p.wallet ? chip('verified', 'Wallet') : `<span class="chip warn">${ic('wallet')}No wallet</span>`}</div>`)
  const series = ['daily', 'weekly', 'monthly'].map((k) => [k, T[k] / 100])
  return `${head('Pay settings', 'Other pay plans, paid through the Marketing Safe. Weekly pay is on each person\'s page.')}
  <div class="grid kpis">${tile('calendar', 'Monthly salaries', T.monthly / 100, 'Each month', null, 'money', 'usd')}${tile('calendar', 'Weekly salaries', T.weekly / 100, 'Each week', null, 'money', 'usd')}${tile('circle-check', 'Per task', T.perTaskPeople, `${T.perTaskPeople === 1 ? 'person' : 'people'} paid per approved task`)}${tile('coins', 'On points', T.pointsPeople, `At $${d.settings.rate} a point unless set`)}</div>
  <div class="grid split"><div class="card pstep" id="pstep" data-live>${payStepBody()}</div>
  <div class="stack"><div class="card"><h2>${ic('users')}Plans now</h2>${rows.length ? `<div class="list">${rows.slice(0, 12).join('')}${rows.length > 12 ? `<div data-rest hidden class="list">${rows.slice(12).join('')}</div>` : ''}</div>${moreBtn(rows.length)}` : empty('Nobody on the team yet. Invite people on People.')}</div>
  <div class="card"><h2>${ic('shield-check')}How pay goes out</h2><ul class="plain"><li>Each run is a Safe file from the Marketing Safe. You sign it; the portal never sends funds.</li><li>Every change here is in the audit log with the old and new plan.</li><li>ETH and listed tokens are priced on Base (Chainlink) when the run is built; no fresh price, the line waits.</li></ul></div></div></div>`
}
function payStepBody() {
  const d = pay.data
  const P = pay.plan
  const sel = d.people.filter((p) => pay.ids.has(p.id))
  const allAmb = sel.length && sel.every((p) => p.role === 'ambassador')
  const list = d.people.filter((p) => !pay.role || p.role === pay.role)
  const radio = (name, map, cur, extra = () => '', dis = () => false) => `<div class="rgrid">${Object.entries(map).map(([k, [l, i]]) => `<label class="rc ${cur === k ? 'on' : ''} ${dis(k) ? 'off' : ''}"><input type="radio" name="${name}" value="${k}" ${cur === k ? 'checked' : ''} ${dis(k) ? 'disabled' : ''}>${ic(i)}<span><b>${l}</b>${extra(k)}</span></label>`).join('')}</div>`
  const panes = [
    `<div class="row" role="group" aria-label="Role">${[['', 'Everyone'], ['lead', 'Admins'], ['staff', 'Employees'], ['seo', 'SEO'], ['ambassador', 'Ambassadors']].map(([r, l]) => `<button type="button" class="btn sm ${pay.role === r ? 'pri' : ''}" aria-pressed="${pay.role === r}" data-prole="${r}">${l}</button>`).join('')}</div>
     <label class="pall"><input type="checkbox" data-pall ${list.length && list.every((p) => pay.ids.has(p.id)) ? 'checked' : ''}>Pick all ${list.length} shown</label>
     <div class="plist">${list.map((p) => `<label class="ppk"><input type="checkbox" data-pid="${p.id}" ${pay.ids.has(p.id) ? 'checked' : ''}>${avatar(p.name)}<span><b>${esc(p.name)}</b><small>${ROLE[p.role]}, ${planLine(p.plan)}</small></span></label>`).join('') || '<p class="hint">Nobody with this role.</p>'}</div>`,
    radio('schedule', SCHED, P.schedule, (k) => `<small>Next: ${d.dates[k].map((x) => fmtDay(Date.parse(`${x}T20:00:00Z`))).join(', ')}</small>`, (k) => k === 'per_task' && P.amountType === 'salary' ? false : false),
    `${radio('amountType', ATYPE, P.amountType, (k) => `<small>${{ salary: 'The same amount each period', per_task: 'For each approved task', points: 'Ambassadors only' }[k]}</small>`, (k) => (k === 'points' && !allAmb) || (k === 'salary' && P.schedule === 'per_task'))}
     <div class="grid g2">${P.amountType === 'points' ? `<label class="f">Dollars a point<input name="usdPerPoint" inputmode="decimal" placeholder="${d.settings.rate} (from Settings)" value="${esc(P.usdPerPoint)}"></label>` : `<label class="f">${P.amountType === 'per_task' ? 'Dollars a task' : `Dollars each ${P.schedule === 'daily' ? 'day' : P.schedule === 'weekly' ? 'week' : 'month'}`}<input name="amountUsd" inputmode="decimal" placeholder="0.00" value="${esc(P.amountUsd)}"></label>`}<label class="f">Hold days ${tip('Work is paid only after this many days, so a removed post or a refund can be caught first.')}<input name="holdDays" inputmode="numeric" value="${esc(P.holdDays)}"></label><label class="f">Cap a period, optional<input name="capUsd" inputmode="decimal" placeholder="No cap" value="${esc(P.capUsd)}"></label><label class="f">Minimum a payout, optional<input name="minUsd" inputmode="decimal" placeholder="No minimum" value="${esc(P.minUsd)}"></label></div>`,
    (() => {
      const A = Object.fromEntries((d.assets ?? []).map((a) => [a.key, a]))
      const priceLine = (a) => (!a ? 'Price not read' : !a.price?.ok ? `No price now: ${a.price?.why ?? 'not read'}` : a.key === 'USDC' ? '1 USDC per $1 owed' : `${priceUsd(a.price.usdE8)}, ${a.price.source}, ${fmtTime(a.price.updatedAt)}`)
      const toks = (d.assets ?? []).filter((a) => a.address && a.key !== 'USDC')
      const tokSel = P.tokenAddress || toks[0]?.address || ''
      return `${radio('currency', CUR, P.currency, (k) => `<small>${k === 'USDC' ? 'Default. 1 USDC per $1 owed.' : k === 'native' ? esc(priceLine(A.ETH)) : 'WETH, cbBTC or EURC on Base'}</small>`)}
     ${P.currency === 'token' ? `<label class="f">Token on Base<select name="tokenAddress">${toks.map((a) => `<option value="${esc(a.address)}" ${a.address.toLowerCase() === tokSel.toLowerCase() ? 'selected' : ''}>${esc(a.symbol)}, ${esc(a.name)}: ${esc(priceLine(a))}</option>`).join('') || '<option value="">Prices not read</option>'}</select></label>` : ''}
     <p class="hint">${ic('info')}Each line owes dollars. ETH and token lines send the dollars at the price read on Base when the run is built, with its source and time. A line without a fresh price waits; it is never guessed.</p>`
    })(),
    (() => {
      const n = sel.length
      const amt = Number(P.amountType === 'points' ? 0 : P.amountUsd) || 0
      const per = P.amountType === 'salary' ? `${usd(Math.round(amt * 100 * n))} each ${P.schedule === 'daily' ? 'day' : P.schedule === 'weekly' ? 'week' : 'month'}` : P.amountType === 'per_task' ? `${usd(Math.round(amt * 100))} for each approved task` : `$${P.usdPerPoint || d.settings.rate} a point`
      return `<dl class="rev"><dt>People</dt><dd>${n ? sel.map((p) => esc(p.name)).join(', ') : '<span class="bad-t">Nobody picked</span>'}</dd><dt>When</dt><dd>${SCHED[P.schedule][0]}. Next: ${d.dates[P.schedule].map((x) => fmtDay(Date.parse(`${x}T20:00:00Z`))).join(', ')}</dd><dt>Amount</dt><dd>${ATYPE[P.amountType][0]}, ${per}${P.capUsd ? `, cap $${esc(P.capUsd)}` : ''}${P.minUsd ? `, minimum $${esc(P.minUsd)}` : ''}</dd><dt>Hold</dt><dd>${Number(P.holdDays) || 0} days</dd><dt>Currency</dt><dd>${CUR[P.currency][0]}${P.currency === 'token' ? ` (${esc((d.assets ?? []).find((a) => a.address && a.address.toLowerCase() === String(P.tokenAddress || (d.assets ?? []).find((x) => x.address && x.key !== 'USDC')?.address || '').toLowerCase())?.symbol ?? '?')})` : ''}</dd></dl>
      <div class="rev-t"><span>Total a period</span><b class="mono">${P.amountType === 'salary' ? usd(Math.round(amt * 100 * n)) : P.amountType === 'per_task' ? 'By tasks done' : 'By points earned'}</b></div>`
    })(),
  ]
  const s = pay.step
  return `<ol class="kstepper">${PSTEPS.map((t, i) => `<li class="${i < s ? 'done' : i === s ? 'on' : ''}"><button type="button" data-pgo="${i}" ${i === s ? 'aria-current="step"' : ''}><i>${i + 1}</i><span>${t}</span></button></li>`).join('')}</ol>
  <div class="kpane" id="ppane">${panes[s]}</div>
  <div class="row pnav">${s ? `<button class="btn" data-pback>${ic('arrow-left')}Back</button>` : ''}<span class="sp hint">${sel.length} picked</span>${s < 4 ? `<button class="btn pri" data-pnext ${s === 0 && !sel.length ? 'disabled' : ''}>${ic('arrow-right')}Next</button>` : `<button class="btn pri" data-psave ${sel.length ? '' : 'disabled'}>${ic('check')}Save for ${sel.length}</button>`}</div>`
}
const payRedraw = (focus) => {
  const el = $('#pstep')
  if (!el) return
  el.innerHTML = payStepBody()
  $(focus ?? '[data-pnext], [data-psave]', el)?.focus()
}
const payRead = () => {
  for (const el of $$('#ppane [name]')) {
    if (el.type === 'radio') {
      if (el.checked) pay.plan[el.name] = el.value
    } else if (el.type !== 'checkbox') pay.plan[el.name] = el.value
  }
  if (pay.plan.schedule === 'per_task' && pay.plan.amountType === 'salary') pay.plan.amountType = 'per_task'
}
document.addEventListener('change', (e) => {
  if (!e.target.closest('#pstep')) return
  const id = e.target.dataset.pid
  if (id) {
    e.target.checked ? pay.ids.add(Number(id)) : pay.ids.delete(Number(id))
    return payRedraw(`[data-pid="${id}"]`)
  }
  if (e.target.matches('[data-pall]')) {
    for (const p of pay.data.people.filter((x) => !pay.role || x.role === pay.role)) e.target.checked ? pay.ids.add(p.id) : pay.ids.delete(p.id)
    return payRedraw('[data-pall]')
  }
  if (e.target.type === 'radio') {
    payRead()
    payRedraw(`[name="${e.target.name}"][value="${e.target.value}"]`)
  }
})
document.addEventListener('click', async (e) => {
  if (!e.target.closest('#pstep')) return
  const r = e.target.closest('[data-prole]')
  if (r) return ((pay.role = r.dataset.prole), payRedraw(`[data-prole="${pay.role}"]`))
  const g = e.target.closest('[data-pgo]')
  if (g) return (payRead(), (pay.step = Number(g.dataset.pgo)), payRedraw(`[data-pgo="${pay.step}"]`))
  if (e.target.closest('[data-pback]')) return (payRead(), (pay.step = Math.max(0, pay.step - 1)), payRedraw())
  if (e.target.closest('[data-pnext]')) return (payRead(), (pay.step = Math.min(4, pay.step + 1)), payRedraw())
  if (e.target.closest('[data-psave]')) {
    const P = pay.plan
    const num = (v) => (v === '' || v == null ? undefined : Number(v))
    const tok = P.currency === 'token' ? (pay.data.assets ?? []).find((a) => a.address && a.address.toLowerCase() === String(P.tokenAddress || (pay.data.assets ?? []).find((x) => x.address && x.key !== 'USDC')?.address || '').toLowerCase()) : null
    const plan = { schedule: P.schedule, amountType: P.amountType, amountUsd: num(P.amountUsd), usdPerPoint: num(P.usdPerPoint), capUsd: num(P.capUsd), minUsd: num(P.minUsd), holdDays: num(P.holdDays), currency: P.currency, tokenSymbol: tok?.symbol, tokenAddress: tok?.address }
    await act(() => api('/api/payplans', { memberIds: [...pay.ids], plan }), `Saved for ${pay.ids.size}. The change is in the audit log.`, () => {
      pay.step = 0
      pay.ids.clear()
      return render()
    })
  }
})

/* ------------------------------------------------------------------ points */
const SOON_WHY = 'Payouts open once the marketing Safe is live on Base and counsel signs the terms.'
// What a line sends: "0.0664 ETH" with the price, its source and time (USDC lines are 1:1 and say nothing more)
const priceUsd = (e8) => `$${(Number(e8) / 1e8).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const sendAmount = (l) => (!l.symbol || l.symbol === 'USDC' ? `<span class="mono">${usd(l.cents)}</span> <span class="muted">USDC</span>` : `<span class="mono">${esc(l.amount)}</span> ${esc(l.symbol)}<small class="muted" style="display:block;white-space:nowrap">${priceUsd(l.priceE8)} a coin, ${esc(l.priceSource)}, ${fmtTime(l.priceAt)}</small>`)
const txLink = (h) => (h ? `<a class="mono" href="https://basescan.org/tx/${esc(h)}" target="_blank" rel="noopener noreferrer">${short(h)}${ic('external-link')}</a>` : '')
const payRows = (list) => list.map((r) => `<tr><td>${r.basis === 'weekly_fixed' ? `${fmtDay(xOf(r.fromDay) * 1000)} to ${fmtDay(xOf(r.toDay) * 1000)}` : esc(r.month ?? '')}</td><td>${r.basis === 'weekly_fixed' ? `Weekly pay, ${r.days} ${r.days === 1 ? 'day' : 'days'}` : r.basis === 'referral' ? 'Referral rewards' : r.kind === 'fixed' ? 'Monthly pay' : `${r.points} points`}</td><td class="num">${usd(r.cents)}${r.symbol && r.symbol !== 'USDC' ? `<small class="muted" style="display:block">${esc(r.amount)} ${esc(r.symbol)}</small>` : ''}</td><td>${chip(r.status === 'ready' ? 'sent' : r.status, r.status === 'ready' ? (r.basis === 'weekly_fixed' ? 'In the Monday run' : 'In this month’s run') : undefined)}</td><td>${txLink(r.txHash)}</td></tr>`)
const payTable = (rows) => (rows.length ? `<div class="scroll"><table><thead><tr><th>When</th><th>For</th><th class="num">Amount</th><th>Status</th><th>Transaction</th></tr></thead>${body12(rows)}</table></div>${moreBtn(rows.length)}` : empty('No payouts yet. Paid lines show here with their Base transaction.'))
const walletChip = (w) => (!w.wallet ? `<span class="chip warn">${ic('wallet')}No payout wallet</span>` : `<span class="chip good">${ic('badge-check')}Signed, ${short(w.wallet)}</span>`)
// Payout wallet card (Command Center wallet-card anatomy): Base mark and name, the address, its proof state, one action.
function walletCard(w, { id = '' } = {}) {
  const state = !w.wallet ? ['No wallet yet', 'warn', 'wallet'] : ['Signed by you', 'good', 'badge-check']
  return `<section class="card wcard" ${id ? `id="${id}"` : ''} aria-labelledby="wc-h"><div class="wc-h"><img src="/brand/marks/chain-base.svg" alt="" width="20" height="20" class="pmark"><h2 id="wc-h">Payout wallet</h2>${tip('Signing a message is free and moves nothing. A new wallet is used from the next payday, and you and the owner are told at once. Nobody from Gully Labs will ever ask for your recovery phrase.', 'About the wallet proof')}<span class="chip ${state[1]} sp">${ic(state[2])}${state[0]}</span></div>
  ${w.wallet ? `<div class="copy addr"><code title="${esc(w.wallet)}">${esc(w.wallet)}</code>${copyBtn(w.wallet)}</div>` : `<p class="wc-none">USDC on Base goes to a wallet you prove is yours. One free signature, no transaction.</p>`}
  <div class="row wc-a"><button class="btn ${w.wallet ? '' : 'pri'}" data-wconnect>${ic('wallet')}${w.wallet ? 'Change wallet' : 'Add wallet'}</button><button class="btn ghost" data-wmanual>${ic('pencil')}Sign by hand</button></div></section>`
}
// The release line: today on the left, the end of the hold on the right. Each dot is a day when points on hold become
// ready to pay, sized by how many. The same drawing idea as the day line on Today.
function releaseLine(b) {
  const span = b.holdDays * 86_400_000
  const now = Date.now()
  const max = Math.max(1, ...b.releases.map((r) => r.points))
  const dots = b.releases.map((r) => {
    const x = Math.max(2, Math.min(98, ((r.at - now) / span) * 100))
    const sz = 8 + Math.round((r.points / max) * 8)
    return `<span class="rl-d" style="left:${x.toFixed(1)}%;width:${sz}px;height:${sz}px" title="${r.points} points ready ${fmtDay(r.at)}"></span>`
  })
  const end = fmtDay(now + span)
  return `<div class="rl" role="img" aria-label="${b.releases.length ? b.releases.map((r) => `${r.points} points ready ${fmtDay(r.at)}`).join(', ') : 'Nothing on hold'}"><span class="rl-a"></span>${dots.join('')}<span class="rl-t"><span>Today</span><span>${end}</span></span></div>`
}
async function pagePoints() {
  const [p, mine] = await Promise.all([api('/api/points'), api('/api/me/pay')])
  const b = p.balance
  const KIND = { signup: 'Verified sign-up', post: 'Approved post', listing: 'Approved listing', adjust: 'Adjustment', payout: 'Moved to a payout run', payout_return: 'Returned, run cancelled' }
  const KIC = { signup: 'log-in', post: 'message-circle', listing: 'globe', adjust: 'pencil', payout: 'wallet', payout_return: 'refresh-cw' }
  const ledger = p.ledger.map((r) => `<tr><td class="mono">${fmtDay(r.ts)}</td><td><span class="cell">${ic(KIC[r.kind] ?? 'activity')}${KIND[r.kind] ?? esc(r.kind)}${r.note ? ` <span class="muted">${esc(r.note)}</span>` : ''}</span></td><td class="num ${r.points < 0 ? 'neg' : 'pos'}">${r.points > 0 ? '+' : ''}${r.points}</td></tr>`)
  const perDay = {}
  for (const r of p.ledger.filter((x) => x.points > 0)) perDay[laDay(r.ts)] = (perDay[laDay(r.ts)] ?? 0) + r.points
  const d30 = days30(perDay)
  const d14 = d30.slice(-14)
  const week = total(d30.slice(-7))
  const next = b.releases[0]
  const sw = p.switch ?? { open: p.payoutsOpen, steps: [] }
  const done = sw.steps.filter((x) => x.ok).length
  const rateSet = b.rate > 0
  const both = b.available + b.onHold
  const readyPct = both > 0 ? Math.round((b.available / both) * 100) : 0
  const monthName = new Intl.DateTimeFormat('en-US', { timeZone: LA, month: 'long' }).format(Date.now())
    const expSub = !rateSet ? 'Points keep counting until the owner sets a rate' : !b.available ? 'No ready points yet' : b.expectedCents < b.minPayoutCents ? `Under the ${usd(b.minPayoutCents)} minimum, so it waits` : `${b.available.toLocaleString('en-US')} ready points at $${b.rate} each${b.capMonthCents && b.availableCents > b.capMonthCents ? ', at the monthly cap' : ''}`
  const status = b.fixedPlan ? ['You are on weekly pay', 'Points are a record of your work. They do not change your pay.', chip('active', 'Weekly')] : !rateSet ? ['Points have no cash value today', 'They keep counting as a record of your work.', ''] : sw.open ? ['Payouts are open', `Ready points go into the ${monthName} run.`, chip('active', 'Open')] : [`${sw.steps.length - done} ${sw.steps.length - done === 1 ? 'step' : 'steps'} before payouts open`, 'Your points keep counting meanwhile.', '']
  const steps = sw.steps.map((x) => `<li class="${x.ok ? 'ok' : ''}">${ic(x.ok ? 'check' : 'clock')}<span>${esc(x.label)}${x.key === 'base' && !x.read ? ' <span class="muted">(not read yet)</span>' : ''}</span></li>`).join('')
  const pays = payRows(mine.payouts)
  // on weekly pay the first panel is the pay itself; the points follow in their own
  const PPV = [...(mine.fixed?.plan ? [['mine', 'Pay', 'wallet'], ['bal', 'Points', 'coins']] : [['bal', 'Balance', 'coins']]), ['pay', mine.fixed?.plan ? 'Wallet' : 'Payouts', 'shield-check'], ['hold', 'On hold', 'clock'], ['hist', 'History', 'receipt']]
  const pon = panelNow('points', PPV)
  return `${head('Points and pay', b.fixedPlan ? 'Your weekly pay, and the points your work earned.' : `Points can turn into USDC on Base once the owner sets a rate. ${b.holdDays} days on hold first.`)}${pvBar('points', PPV, pon)}
  ${mine.fixed?.plan ? pv('points', 'mine', pon, `<div class="p-mine">${payui.mineCard(mine.fixed, { full: true })}</div>`) : ''}${pv('points', 'bal', pon, `${b.fixedPlan ? '' : howto('points')}
  <div class="grid ${b.fixedPlan ? 'g2 ' : ''}kpis">
    ${tile('coins', 'Points', b.total, week ? `+${week} in the last 7 days` : 'None in the last 7 days', d14)}
    <div class="card tile kpi split-t" data-live><span class="k">${ic('clock')}<span class="kl">Ready and on hold</span></span>
      <div class="sbar" role="img" aria-label="${b.available} ready, ${b.onHold} on hold">${both ? `<i class="r" style="--w:${readyPct}%"></i><i class="h" style="--w:${100 - readyPct}%"></i>` : ''}</div>
      <span class="sbar-l"><span><i class="dot r"></i>Ready <b class="mono">${b.available.toLocaleString('en-US')}</b></span><span><i class="dot h"></i>On hold <b class="mono">${b.onHold.toLocaleString('en-US')}</b></span></span>
      <small>${next ? `Next ${next.points} ready ${fmtDay(next.at)}` : 'Nothing on hold'}</small></div>
    ${b.fixedPlan ? '' : `<div class="card tile kpi money" data-live><span class="k">${ic('wallet')}<span class="kl">Paid for points</span></span><span class="kpi-m"><b class="big" ${rateSet ? `data-count="${b.expectedCents / 100}" data-fmt="usd"` : ''}>${rateSet ? usd(b.expectedCents) : 'Rate not set'}</b></span>
      ${rateSet && b.minPayoutCents ? `<div class="sbar" role="img" aria-label="${usd(b.expectedCents)} of the ${usd(b.minPayoutCents)} minimum"><i class="${b.expectedCents >= b.minPayoutCents ? 'r' : 'h'}" style="--w:${Math.min(100, Math.round((b.expectedCents / b.minPayoutCents) * 100))}%"></i></div>` : ''}<small>${expSub}</small></div>`}
  </div>`)}
  <div class="pp">
    ${pv('points', 'pay', pon, `<div class="side">
      <section class="card pstat" aria-labelledby="ps-h"><div class="sw-head">${ring(done, sw.steps.length || 1)}<div class="grow"><h2 id="ps-h">${status[0]}</h2><p class="hint">${status[1]}</p></div>${status[2]}</div><ul class="ckl">${steps}</ul></section>
      ${walletCard(mine)}
    </div>`)}
    ${pv('points', 'hold', pon, `<section class="card pc" aria-labelledby="hl-h"><div class="ch"><h2 id="hl-h">${ic('clock')}When points free up</h2><span class="hint sp">${b.holdDays}-day hold</span></div>${releaseLine(b)}${b.releases.length ? `<ol class="rels">${b.releases.slice(0, 5).map((r) => `<li><span class="mono">${fmtDay(r.at)}</span><span class="rl-bar"><i style="--w:${Math.round((r.points / Math.max(...b.releases.map((x) => x.points))) * 100)}%"></i></span><b class="mono">+${r.points}</b><span class="muted mono">${rateSet ? usd(Math.floor(r.points * b.rate * 100)) : ''}</span></li>`).join('')}</ol>${b.releases.length > 5 ? `<p class="hint">${b.releases.length - 5} more ${b.releases.length - 5 === 1 ? 'day' : 'days'} after that.</p>` : ''}` : empty('Nothing on hold. New points wait here for the hold, then count as ready.')}</section>
    <section class="card pe" aria-label="Points earned">${chart('c-pts', 'Points earned, last 30 days', d30, { height: 132, emptyLine: 'No points in the last 30 days.' })}</section>`)}
    ${pv('points', 'hist', pon, `<section class="card ph" aria-labelledby="hi-h"><div class="ch"><h2 id="hi-h">${ic('receipt')}History</h2><div class="seg sm sp" role="tablist" aria-label="History"><button type="button" role="tab" data-hist="pts" aria-selected="true" aria-pressed="true">Points ${ledger.length}</button><button type="button" role="tab" data-hist="pay" aria-selected="false" aria-pressed="false">Payouts ${pays.length}</button></div></div>
      <div data-histp="pts">${ledger.length ? `<div class="scroll"><table><thead><tr><th>Day</th><th>For</th><th class="num">Points</th></tr></thead>${body12(ledger)}</table></div>${moreBtn(ledger.length)}` : empty('No points yet. Share your link or take a post task.', `<a class="btn sm" href="/share" data-link>${ic('share-2')}Share kit</a>`)}</div>
      <div data-histp="pay" hidden>${payTable(pays)}</div></section>`)}
  </div>`
}
document.addEventListener('click', (e) => {
  const h = e.target.closest('[data-hist]')
  if (!h) return
  const card = h.closest('.card')
  $$('[data-hist]', card).forEach((x) => (x.setAttribute('aria-selected', String(x === h)), x.setAttribute('aria-pressed', String(x === h))))
  $$('[data-histp]', card).forEach((x) => (x.hidden = x.dataset.histp !== h.dataset.hist))
  redrawCharts()
})

/* ---------------------------------------------------------------------- me */
// paid USDC per month, last 6 months (paid lines only, on the month they were paid)
const months6 = (pays) => Array.from({ length: 6 }, (_, i) => { const d = new Date(); d.setUTCDate(15); d.setUTCMonth(d.getUTCMonth() - (5 - i)); return d.toISOString().slice(0, 7) }).map((m) => [m, pays.filter((x) => x.status === 'paid' && x.paidAt && laDay(x.paidAt).slice(0, 7) === m).reduce((a, x) => a + x.cents, 0) / 100])
async function pageMe() {
  const [w, talk] = await Promise.all([api('/api/me/pay'), chat.choicesCard()])
  const m = state.me
  const emp = ['staff', 'seo', 'lead'].includes(m.role)
  const hist = w.history.map((h) => `<tr><td>${fmtTime(h.at)}</td><td><div class="copy"><code>${esc(h.address)}</code></div></td><td>${h.replaced ? `<span class="muted">replaced ${short(h.replaced)}</span>` : ''}</td><td>${chip('verified', 'Signed')}</td></tr>`)
  const links = allowed().filter((n) => n[0] !== 'me' && n[0] !== 'help' && n[0] !== 'terms').map((n) => `<a class="item" href="${n[1]}" data-link><span class="ic">${ic(n[3])}</span><span class="t">${n[2]}</span>${ic('arrow-right')}</a>`).join('')
  const MPV = [['wallet', 'Wallet', 'wallet'], ['paid', 'Paid', 'receipt'], ['you', 'You', 'user'], ['all', 'Pages', 'layers']]
  const mon = panelNow('me', MPV)
  return `${head(esc(whoName()), `${ROLE[m.role]}${m.email && whoName() !== m.email ? `. ${esc(m.email)}` : ''}`)}${pvBar('me', MPV, mon)}
  <div class="grid split"><div class="stack">
    ${pv('me', 'wallet', mon, `
    ${walletCard(w, { id: 'wallet' })}
    ${emp && !w.fixed && m.payCentsMonth ? `<div class="grid g2 kpis">${tile('coins', 'Monthly pay', m.payCentsMonth ? m.payCentsMonth / 100 : 'Not set', m.payCentsMonth ? 'USDC on Base, in the monthly run' : 'The owner sets your monthly amount', null, 'money', 'usd')}${tile('wallet', 'Paid to you', w.payouts.filter((x) => x.status === 'paid').reduce((a, x) => a + x.cents, 0) / 100, w.payoutsOpen ? 'All time, read from Base' : 'Payouts open soon', null, 'money', 'usd')}</div>` : ''}
    `)}${pv('me', 'paid', mon, `${payui.mineCard(w.fixed, { full: true })}<div class="card"><h2>${ic('receipt')}Paid to you</h2>${chart('c-mepaid', 'USDC paid, last 6 months', months6(w.payouts), { unit: 'usd', x: 'month', height: 96, emptyLine: 'Nothing paid yet. Each payout shows here with its Base transaction.' })}${w.payouts.length ? payTable(payRows(w.payouts)) : ''}</div>
    <div class="card"><h2>${ic('shield-check')}Wallet history</h2>${hist.length ? `<div class="scroll"><table><thead><tr><th>When</th><th>Wallet</th><th></th><th>Proof</th></tr></thead>${body12(hist)}</table></div>${moreBtn(hist.length)}` : empty('No wallet signed yet.')}</div>`)}
  </div><div class="stack">
    ${pv('me', 'you', mon, `
<section class="card" id="xhandle"><div class="wc-h"><img src="/brand/marks/x-white.png" alt="" width="20" height="20" class="pmark on-dark"><img src="/brand/marks/x-black.png" alt="" width="20" height="20" class="pmark on-light"><h2>Your X handle</h2>${tip('Only posts from this handle count for your X tasks. One handle per person; it cannot change while a post is held.', 'About the X handle')}${m.xHandle ? `<span class="chip good sp">${ic('check')}@${esc(m.xHandle)}</span>` : `<span class="chip warn sp">${ic('circle-alert')}Not linked</span>`}</div><div class="row xh"><label class="f grow">Handle<input name="xhandle" value="${esc(m.xHandle ?? '')}" placeholder="@yourname" autocomplete="off" spellcheck="false"></label><button class="btn" data-xsave>${ic('check')}Save</button></div></section>
    ${talk}
    <div class="card"><h2>${ic('mail')}Help</h2><div class="list"><a class="item" href="mailto:team@gullylabs.xyz"><span class="ic">${ic('mail')}</span><span><span class="t">Ask the team</span><span class="s">team@gullylabs.xyz</span></span>${ic('arrow-right')}</a><a class="item" href="/learn" data-link><span class="ic">${ic('graduation-cap')}</span><span><span class="t">Learn</span><span class="s">Short guides, step by step</span></span>${ic('arrow-right')}</a><button class="item" data-tour><span class="ic">${ic('play')}</span><span><span class="t">Take the tour</span><span class="s">Five steps on the real screens</span></span>${ic('arrow-right')}</button><a class="item" href="mailto:team@gullylabs.xyz?subject=Team%20portal%3A%20problem"><span class="ic">${ic('circle-alert')}</span><span><span class="t">Report a problem</span><span class="s">Say what you did and what you saw</span></span>${ic('arrow-right')}</a></div></div>
    <div class="card stack"><h2>${ic('settings')}Look</h2>${themeSeg(true)}<button class="btn" data-signout>${ic('log-out')}Sign out</button></div>`)}
  </div></div>
  ${pv('me', 'all', mon, `${linksCard()}
  <div class="card"><h2>${ic('layers')}Everything here</h2><nav class="list navgrid" aria-label="All pages">${links}<a class="item" href="/terms" data-link><span class="ic">${ic('book-open')}</span><span class="t">Ambassador terms</span>${ic('arrow-right')}</a></nav></div>`)}`
}
async function signWallet(address, signer) {
  const ch = await api('/api/wallet/challenge', { address })
  const signature = await signer(ch.message)
  if (!signature) return null
  return api('/api/wallet', { nonce: ch.nonce, signature })
}
const walletDone = (o) => `Wallet saved. The next payday pays ${short(o.wallet)}.${o.mailed ? ' We emailed you about the change.' : ''}`
document.addEventListener('click', async (e) => {
  if (e.target.closest('[data-wconnect]')) {
    const eth = window.ethereum
    if (!eth) return toast('No wallet found in this browser. Use "Sign by hand" or open this page in your wallet app.', { kind: 'warning', ms: 7000 })
    await act(
      async () => {
        const [addr] = await eth.request({ method: 'eth_requestAccounts' })
        if (!addr) throw new Error('The wallet did not share an address.')
        return signWallet(addr, (msg) => eth.request({ method: 'personal_sign', params: [msg, addr] }))
      },
      walletDone,
      render,
    )
  }
  if (e.target.closest('[data-wmanual]')) {
    const d = dialog('Sign by hand', `<div class="form" id="wm"><label class="f">Wallet address on Base<input name="address" class="mono" placeholder="0x…" autocomplete="off" spellcheck="false"></label><button class="btn" data-do="msg">${ic('arrow-right')}Get the message</button><div id="wmsg"></div></div>`, '')
    let nonce = null
    d.onclick = async (ev) => {
      if (ev.target.closest('[data-do=msg]')) {
        const ch = await act(() => api('/api/wallet/challenge', { address: formData($('#wm', d)).address.trim() }))
        if (!ch) return
        nonce = ch.nonce
        $('#wmsg', d).innerHTML = `<p class="hint">Sign this exact message in your wallet (Sign message), then paste the signature. It works for 10 minutes.</p><pre class="post" style="max-height:none">${esc(ch.message)}</pre>${copyBtn(ch.message, 'Copy message')}<label class="f">Signature<input name="sig" class="mono" placeholder="0x…" autocomplete="off" spellcheck="false"></label><button class="btn pri" data-do="save">${ic('check')}Check and save</button>`
      }
      if (ev.target.closest('[data-do=save]') && nonce) await act(() => api('/api/wallet', { nonce, signature: $('input[name=sig]', d).value.trim() }), walletDone, doneReload)
    }
  }
})

/* ------------------------------------------------------- owner: pay runs */
const laMonthNow = () => laDay(Date.now()).slice(0, 7)
// ISO week of today in Pacific, as the week input writes it (YYYY-Www)
const weekKeyNow = () => {
  const d = new Date(`${laDay(Date.now())}T12:00:00Z`)
  const day = (d.getUTCDay() + 6) % 7
  d.setUTCDate(d.getUTCDate() - day + 3)
  const y = d.getUTCFullYear()
  const w = 1 + Math.round((d - new Date(Date.UTC(y, 0, 4))) / 604_800_000 - ((new Date(Date.UTC(y, 0, 4)).getUTCDay() + 6) % 7 - 3) / 7)
  return `${y}-W${String(w).padStart(2, '0')}`
}
const RUN = { ready: ['Ready to sign', 'acc', 'pencil'], partial: ['Part paid', 'warn', 'clock'], paid: ['Paid', 'good', 'check'], cancelled: ['Cancelled', '', 'x'] }
const runChip = (s) => `<span class="chip ${RUN[s]?.[1] ?? ''}">${ic(RUN[s]?.[2] ?? 'info')}${RUN[s]?.[0] ?? esc(s)}</span>`
const checkRow = (ok, label, sub) => `<div class="item"><span class="ic ${ok ? 'ok' : ''}">${ic(ok ? 'check' : 'clock')}</span><span><span class="t">${label}</span>${sub ? `<span class="s">${sub}</span>` : ''}</span>${ok ? chip('done', 'Done') : chip('requested', 'Waiting')}</div>`
// The switch's four conditions, as a ring that fills as each one is met (animated from empty on first draw).
const ring = (done, of) => {
  const c = 2 * Math.PI * 22
  return `<svg class="ring${`${done}/${of}`.length > 4 ? ' long' : ''}" viewBox="0 0 56 56" width="56" height="56" role="img" aria-label="${done} of ${of} done"><circle cx="28" cy="28" r="22" class="rt"/><circle cx="28" cy="28" r="22" class="rv" stroke-dasharray="${c.toFixed(2)}" stroke-dashoffset="${c.toFixed(2)}" data-off="${(c * (1 - (of ? done / of : 0))).toFixed(2)}" transform="rotate(-90 28 28)"/><text x="28" y="33" text-anchor="middle">${done}/${of}</text></svg>`
}
// draw rings from empty to their value once they are on the page
const fillRings = () => requestAnimationFrame(() => requestAnimationFrame(() => $$('.ring .rv[data-off]').forEach((c) => c.setAttribute('stroke-dashoffset', c.dataset.off))))
new MutationObserver(() => $('.ring .rv[data-off]') && fillRings()).observe(document.documentElement, { childList: true, subtree: true })
// paid USDC per month for the last 6 months, from the runs (a run's paid amount sits on its month)
const runsSeries = (runs) => Array.from({ length: 6 }, (_, i) => { const d = new Date(); d.setUTCDate(15); d.setUTCMonth(d.getUTCMonth() - (5 - i)); return d.toISOString().slice(0, 7) }).map((m) => [m, runs.filter((r) => r.month === m).reduce((a, r) => a + r.paidCents, 0) / 100])
const payTabs = () => tabs([['/payouts', 'Monday run', 'wallet'], ['/payouts/safe', 'Marketing Safe', 'layers']])
// /payouts is the Monday run from the owner's own wallet (pay.js). The runs signed in the Marketing Safe keep their page.
async function pagePayouts(sub) {
  if (!sub) return payui.pageRun()
  if (sub !== 'safe') return payui.pageRun(sub).catch((e) => (e.status === 404 ? pageRun(Number(sub)) : Promise.reject(e)))
  const month = new URLSearchParams(location.search).get('month') || laMonthNow()
  const [{ runs }, st] = await Promise.all([api('/api/runs'), api('/api/payouts/state')])
  let pv = null
  try {
    pv = await api(`/api/runs/preview?month=${month}`)
  } catch (e) {
    pv = { error: e.message }
  }
  const lineRows = (pv.lines ?? []).map((l) => `<tr><td>${esc(l.member)}</td><td>${ROLE[l.role]}</td><td>${l.kind === 'points' ? `${l.points} points` : l.basis === 'per_task' ? `${l.taskIds.length} ${l.taskIds.length === 1 ? 'task' : 'tasks'}` : 'Salary'}</td><td class="mono">${short(l.wallet)}</td><td class="num">${usd(l.cents)}</td><td>${sendAmount(l)}</td></tr>`)
  const heldRows = (pv.held ?? []).map((h) => `<div class="item"><span class="ic">${ic('clock')}</span><span><span class="t">${esc(h.member)}</span><span class="s">${esc(h.reason)}</span></span>${h.cents ? `<span class="mono">${usd(h.cents)}</span>` : ''}</div>`)
  const runRows = runs.map((r) => `<tr class="click" data-href="/payouts/${r.id}" tabindex="0"><td class="mono">${esc(r.month)}</td><td>${runChip(r.status)}</td><td class="num">${usd(r.totalCents)}</td><td class="num">${usd(r.paidCents)}</td><td class="num">${r.lines.length}</td><td>${fmtDay(r.createdAt)}</td></tr>`)
  const total = (pv.lines ?? []).reduce((a, l) => a + l.cents, 0)
  return `${head('Safe runs', 'For anyone paid through the Marketing Safe: check the list, download the file, sign it there.', `<button class="btn" data-lsync>${ic('refresh-cw')}Read Base now</button>`)}${payTabs()}
  <div class="grid kpis">${tile('layers', 'This run', total / 100, `${lineRows.length} ${lineRows.length === 1 ? 'person' : 'people'}, ${esc(month)}`, null, 'money', 'usd')}${tile('clock', 'Held', (pv.held ?? []).length, (pv.held ?? []).length ? 'Under the minimum or no wallet' : 'Nobody held this month')}${tile('wallet', 'Safe balance', st.safe && st.usdcUnits != null ? Number(BigInt(st.usdcUnits) / 10_000n) / 100 : 'Not read', st.safe ? 'USDC on Base, read now' : 'Marketing Safe not confirmed', null, 'money', 'usd')}${tile('check', 'Runs paid', runs.filter((r) => r.status === 'paid').length, runs.length ? `${runs.length} built in all` : 'None built yet', runs.length ? runsSeries(runs) : null)}</div>
  <div class="grid split"><div class="stack">
    <div class="card"><div class="row" style="margin-bottom:8px"><h2>${ic('layers')}Run for</h2><select data-runkind aria-label="Period type"><option value="month" ${/^\d{4}-\d{2}$/.test(month) ? 'selected' : ''}>Month</option><option value="week" ${/W/.test(month) ? 'selected' : ''}>Week</option><option value="date" ${month.length === 10 ? 'selected' : ''}>Day</option></select><input type="${/W/.test(month) ? 'week' : month.length === 10 ? 'date' : 'month'}" value="${esc(month)}" data-runmonth aria-label="Period" style="width:auto"><span class="sp mono">${usd(total)}</span></div>
    ${pv.error ? `<div class="note warn">${ic('circle-alert')}<div>${esc(pv.error)}</div></div>` : lineRows.length ? `<div class="scroll"><table><thead><tr><th>Person</th><th>Role</th><th>For</th><th>Wallet</th><th class="num">Owed</th><th>Sends</th></tr></thead>${body12(lineRows)}</table></div>${moreBtn(lineRows.length)}` : empty('Nobody is paid through the Safe in this period.')}
    ${heldRows.length ? `<h3 class="sub">${ic('clock')}Held this month</h3><div class="list">${heldRows.join('')}</div>` : ''}
    <div class="row" style="margin-top:12px"><button class="btn pri" data-buildrun="${esc(month)}" ${st.open && lineRows.length ? '' : 'disabled'}>${ic('check')}Build the run</button>${st.open ? '' : `<span class="hint">Payouts are switched off.</span>`}</div></div>
    <div class="card"><h2>${ic('layers')}Runs</h2>${runRows.length ? `<div class="scroll"><table><thead><tr><th>Month</th><th>Status</th><th class="num">Total</th><th class="num">Paid</th><th class="num">Lines</th><th>Built</th></tr></thead>${body12(runRows)}</table></div>${moreBtn(runRows.length)}` : empty('No runs yet. The first one shows here.')}</div>
  </div><div class="stack">
    <div class="card"><h2>${ic('wallet')}Marketing Safe</h2>${st.safe ? `<code class="wal">${esc(st.safe)}</code><div class="row"><p class="hint">USDC on Base: <b class="mono">${st.usdcUnits == null ? 'not read' : usd(Number(BigInt(st.usdcUnits) / 10_000n))}</b></p><a class="btn sm sp" href="https://app.safe.global/home?safe=base:${esc(st.safe)}" target="_blank" rel="noopener noreferrer">${ic('external-link')}Open in Safe</a></div>` : '<p class="hint">Not set. Add it in Settings once it exists on Base.</p>'}</div>
  </div></div>`
}
async function pageRun(id) {
  const r = await api(`/api/runs/${id}`)
  const rows = r.lines.map((l) => `<tr><td>${esc(l.member)}</td><td>${ROLE[l.role] ?? ''}</td><td>${l.kind === 'fixed' ? 'Monthly pay' : `${l.points} points`}</td><td><code class="wal">${esc(l.wallet)}</code></td><td class="num">${usd(l.cents)}</td><td>${sendAmount(l)}</td><td>${chip(l.status === 'ready' ? 'sent' : l.status, l.status === 'ready' ? 'To sign' : undefined)}</td><td>${txLink(l.txHash)}</td></tr>`)
  const S = r.summary
  // FUND FIRST: what the Safe still needs per asset, read on Base now; the file can still be downloaded
  const fund = S?.funding?.length
    ? `<div class="card ${S.fundFirst ? 'fundfirst' : ''}"><h2>${ic(S.fundFirst ? 'circle-alert' : 'wallet')}${S.fundFirst ? 'FUND FIRST' : 'Safe balance'}</h2>
      <div class="list">${S.funding.map((f) => `<div class="item"><span class="ic ${f.read && f.short === '0' ? 'ok' : ''}">${ic(!f.read ? 'refresh-cw' : f.short === '0' ? 'check' : 'arrow-down-to-line')}</span><span><span class="t">${!f.read ? `${esc(f.symbol)}: balance not read` : f.short === '0' ? `${esc(f.symbol)}: enough` : `Send ${esc(f.short)} ${esc(f.symbol)} to the Safe`}</span><span class="s">Needs <b class="mono">${esc(f.need)}</b> ${esc(f.symbol)}${f.read ? `, holds <span class="mono">${esc(units(f.haveUnits, f.decimals))}</span>` : ''}</span></span>${!f.read ? chip('requested', 'Not read') : f.short === '0' ? chip('done', 'Enough') : `<span class="chip bad">${ic('circle-alert')}Short</span>`}</div>`).join('')}</div>
      <p class="hint">Read on Base ${fmtTime(S.readAt)}. ${S.fundFirst ? 'Fund the Marketing Safe on Base, then sign. Signing a short batch fails and pays nobody.' : 'Sign the Safe file in the Marketing Safe.'}</p></div>`
    : ''
  const record = r.status === 'ready' || r.status === 'partial'
    ? `<div class="card"><h2>${ic('link')}After the Safe executes</h2><div class="form"><label class="f">Transaction hash on Base<input name="exectx" class="mono" placeholder="0x…" autocomplete="off" spellcheck="false"></label><button class="btn" data-runexec="${r.id}" style="justify-self:start">${ic('scan')}Read it on Base</button>
      <p class="hint">The portal reads the transaction on Base and marks only the lines the Safe really paid in it. The ledger also finds it by itself within 10 minutes.</p></div></div>`
    : ''
  return `<a href="/payouts" data-link class="row muted back">${ic('arrow-left')}Pay runs</a>${head(`Run ${esc(r.month)}`, `${r.lines.length} lines, ${usd(r.totalCents)}. Built ${fmtTime(r.createdAt)}.`, `${r.status === 'cancelled' ? '' : `<a class="btn pri" href="/api/runs/${r.id}/safe.json" download="gully-labs-payout-${esc(r.month)}.json">${ic('download')}Safe file</a>`}${r.status === 'ready' ? `<button class="btn danger" data-runcancel="${r.id}">${ic('x')}Cancel run</button>` : ''}`)}
  <div class="stack"><div class="row">${runChip(r.status)}${r.safeTxHash ? `<span class="chip good">${ic('check')}${txLink(r.safeTxHash)}</span>` : ''}${S?.fundFirst ? `<span class="chip bad">${ic('circle-alert')}Fund first</span>` : ''}</div>
  ${fund}
  ${S ? `<details class="card"><summary><h2 style="display:inline-flex">${ic('book-open')}Before you sign, in words</h2></summary><pre class="post plain">${esc(S.text)}</pre></details>` : ''}
  ${record}
  <div class="card"><div class="scroll"><table><thead><tr><th>Person</th><th>Role</th><th>For</th><th>Wallet</th><th class="num">Owed</th><th>Sends</th><th>Status</th><th>Transaction</th></tr></thead>${body12(rows)}</table></div>${moreBtn(rows.length)}</div></div>`
}
document.addEventListener('change', (e) => {
  const m = e.target.closest('[data-runmonth]')
  if (m?.value) go(`/payouts/safe?month=${m.value}`)
  const k = e.target.closest('[data-runkind]')
  if (k) {
    const now = laDay(Date.now())
    go(`/payouts/safe?month=${k.value === 'month' ? now.slice(0, 7) : k.value === 'date' ? now : weekKeyNow()}`)
  }
})
document.addEventListener('click', (e) => {
  const tr = e.target.closest('tr[data-href]')
  if (tr && !e.target.closest('a,button')) return go(tr.dataset.href)
  const b = e.target.closest('[data-buildrun]')
  if (b) return act(() => api('/api/runs', { month: b.dataset.buildrun }), (r) => `Run built: ${usd(r.totalCents)}. Download the Safe file next.`, (r) => go(`/payouts/${r.id}`))
  const rx = e.target.closest('[data-runexec]')
  if (rx) {
    const h = $('input[name=exectx]')?.value.trim()
    if (!/^0x[0-9a-fA-F]{64}$/.test(h ?? '')) return toast('Paste the transaction hash (0x and 64 characters).', { kind: 'warning' })
    return act(() => api(`/api/runs/${rx.dataset.runexec}/executed`, { txHash: h }), (o) => (o.matched ? `${o.matched} ${o.matched === 1 ? 'line' : 'lines'} paid, read on Base` : 'Already recorded.'), render)
  }
  const c = e.target.closest('[data-runcancel]')
  if (c) return act(() => api(`/api/runs/${c.dataset.runcancel}/cancel`, {}), 'Run cancelled. Points are back with the ambassadors.', render)
  if (e.target.closest('[data-lsync]')) return act(() => api('/api/ledger/sync', {}), (o) => (o.matched ? `${o.matched} ${o.matched === 1 ? 'payment' : 'payments'} found on Base` : 'Base read. Nothing new.'), render)
  const po = e.target.closest('[data-popen]')
  if (po) return act(() => api('/api/payouts/open', { open: po.dataset.popen === '1' }), po.dataset.popen === '1' ? 'Payouts are open' : 'Payouts are closed', render)
})
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.matches?.('tr[data-href]')) go(e.target.dataset.href)
})

/* ----------------------------------------------------- owner: accounting */
async function pageAccounting(sub) {
  if (sub === 'register') return pageRegister()
  const year = new URLSearchParams(location.search).get('year') || laDay(Date.now()).slice(0, 4)
  const a = await api(`/api/accounting?year=${year}`)
  const months = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`)
  const bad = a.reconcile.months.filter((m) => !m.ok)
  const rows = a.lines.slice().reverse().map((l) => `<tr><td>${fmtDay(l.paidAt)}</td><td>${esc(l.member)}</td><td>${ROLE[l.role] ?? ''}</td><td>${l.kind === 'fixed' ? 'Monthly pay' : 'Points'}</td><td class="num">${usd(l.cents)}</td><td>${txLink(l.txHash)}</td><td class="num muted">${usd(l.runningCents)}</td></tr>`)
  const un = a.unmatched.map((t) => `<tr><td>${fmtDay(t.ts)}</td><td class="mono">${short(t.to)}</td><td class="num">${usd(Number(BigInt(t.units) / 10_000n))}</td><td>${txLink(t.txHash)}</td></tr>`)
  const people = Object.entries(a.byPerson).sort((x, y) => y[1] - x[1]).map(([n, c]) => `<tr><td>${esc(n)}</td><td class="num">${usd(c)}</td></tr>`)
  const monthRows = months.filter((m) => a.byMonth[m] || a.reconcile.months.some((r) => r.month === m)).map((m) => {
    const r = a.reconcile.months.find((x) => x.month === m)
    return `<tr><td class="mono">${m}</td><td class="num">${usd(a.byMonth[m] ?? 0)}</td><td class="num">${r ? usd(r.chainCents) : ''}</td><td>${r ? (r.ok ? chip('done', 'Matches Base') : chip('failed', r.unmatched ? `${r.unmatched} unmatched` : 'Does not match')) : ''}</td><td style="text-align:right"><a class="btn sm" href="/api/accounting.csv?month=${m}" download>${ic('download')}CSV</a></td></tr>`
  })
  return `${head('Accounting', 'Every payout read from Base and matched to a person, run and month.', `<a class="btn" href="/api/accounting.csv?year=${esc(year)}" download>${ic('download')}${esc(year)} CSV</a>`)}${tabs([['/accounting', 'Ledger', 'receipt'], ['/accounting/register', 'People register', 'users']])}
  <div class="stack">${a.reconcile.ok ? `<div class="note good">${ic('check')}<div><b>The ledger matches Base</b> for every month with payouts.</div></div>` : `<div class="note bad">${ic('circle-alert')}<div><b>Does not match Base: ${bad.map((m) => m.month).join(', ')}.</b> New runs are blocked until each transfer is explained.</div></div>`}
  <div class="grid g4 kpis">${tile('wallet', `Paid in ${esc(year)}`, a.totalCents / 100, `${a.lines.length} ${a.lines.length === 1 ? 'payment' : 'payments'} read from Base`, months.map((m) => [m, (a.byMonth[m] ?? 0) / 100]), 'money', 'usd')}${tile('users', 'Employees', ((a.byRole.staff ?? 0) + (a.byRole.seo ?? 0) + (a.byRole.lead ?? 0)) / 100, 'Monthly pay', null, 'money', 'usd')}${tile('megaphone', 'Ambassadors', (a.byRole.ambassador ?? 0) / 100, 'Points paid out', null, 'money', 'usd')}${tile('circle-alert', 'Unmatched', a.unmatched.length, a.unmatched.length ? 'Explain each before the next run' : 'Every transfer matched', null, a.unmatched.length ? 'bad' : '')}</div>
  <div class="grid split"><div class="card">${chart('c-acc', `Paid per month, ${year}`, months.map((m) => [m, (a.byMonth[m] ?? 0) / 100]), { unit: 'usd', x: 'month' })}</div>
  <div class="card"><h2>${ic('users')}By person</h2>${people.length ? `<div class="scroll"><table>${body12(people)}</table></div>${moreBtn(people.length)}` : empty('No one paid yet.')}</div></div>
  ${un.length ? `<div class="card flag"><h2>${ic('circle-alert')}Not matched to anyone</h2><p class="hint">USDC left the marketing Safe and matches no run line. Find out why before the next run.</p><div class="scroll"><table><thead><tr><th>Day</th><th>To</th><th class="num">USDC</th><th>Transaction</th></tr></thead>${body12(un)}</table></div></div>` : ''}
  <div class="card"><h2>${ic('calendar')}Months</h2>${monthRows.length ? `<div class="scroll"><table><thead><tr><th>Month</th><th class="num">Ledger</th><th class="num">Base</th><th>Check</th><th></th></tr></thead>${body12(monthRows)}</table></div>` : empty('No payouts in this year yet. Months show here after the first run.')}</div>
  <div class="card"><h2>${ic('receipt')}Ledger</h2>${rows.length ? `<div class="scroll"><table><thead><tr><th>Paid</th><th>Person</th><th>Role</th><th>For</th><th class="num">USDC</th><th>Transaction</th><th class="num">Running total</th></tr></thead>${body12(rows)}</table></div>${moreBtn(rows.length)}` : empty('Nothing paid yet. Each payout shows here with its Base transaction.')}</div></div>`
}
async function pageRegister() {
  const reg = await api('/api/register')
  const rows = reg.map((p) => `<tr class="click" data-reg="${p.id}" tabindex="0"><td><b style="font-weight:500">${esc(p.name)}</b><div class="muted" style="font-size:12px">${esc(p.email)}</div></td><td>${ROLE[p.role]}</td><td>${chip(p.status)}</td><td>${p.startedAt ? fmtDay(p.startedAt) : ''}</td><td class="num">${p.payCentsMonth ? usd(p.payCentsMonth) : ''}</td><td>${walletChip(p)}</td><td class="num">${p.walletHistory.length}</td><td class="num">${usd(p.paidCents)}</td></tr>`)
  return `${head('Accounting', 'Who is on the team, since when, their wallet and every signed change.')}${tabs([['/accounting', 'Ledger', 'receipt'], ['/accounting/register', 'People register', 'users']])}
  <div class="card">${rows.length ? `<div class="scroll"><table><thead><tr><th>Person</th><th>Role</th><th>Status</th><th>Started</th><th class="num">Monthly pay</th><th>Wallet</th><th class="num">Changes</th><th class="num">Paid</th></tr></thead>${body12(rows)}</table></div>${moreBtn(rows.length)}` : empty('Nobody on the team yet. Add people on People.')}</div>`
}
async function openRegister(id) {
  const p = (await api('/api/register')).find((x) => x.id === id)
  if (!p) return
  const h = p.walletHistory.map((w) => `<div class="item"><span class="ic">${ic('badge-check')}</span><span><span class="t mono">${esc(w.address)}</span><span class="s">${fmtTime(w.at)}${w.replaced ? `, replaced ${short(w.replaced)}` : ''}</span></span>${copyBtn(`${w.message}\n\nSignature: ${w.signature}`, 'Copy proof')}</div>`)
  dialog(esc(p.name), `<div class="stack"><div class="row">${chip(p.status)}<span class="chip">${ROLE[p.role]}</span>${walletChip(p)}</div><p class="hint">Each proof is the signed message and its signature. Anyone can check it with a wallet signature checker.</p><div class="list">${h.length ? h.join('') : '<p class="muted">No wallet signed yet.</p>'}</div></div>`, '')
}
document.addEventListener('click', (e) => {
  const r = e.target.closest('[data-reg]')
  if (r) openRegister(Number(r.dataset.reg))
})

/* --------------------------------------------------------------------- seo */
async function pageSeo(sub) {
  const t = tabs([
    ['/seo', 'Keywords', 'search'],
    ['/seo/fixes', 'Page fixes', 'circle-check'],
    ['/seo/backlinks', 'Backlinks', 'link'],
    ['/seo/briefs', 'Briefs', 'book-open'],
    ['/seo/report', 'Monthly report', 'chart-bar'],
  ])
  if (sub === 'report') {
    const r = await api('/api/seo/report')
    const rows = r.byProduct.map((p) => `<tr><td>${pchip(p.product)}</td><td class="num">${p.keywords}</td><td class="num">${p.top10}</td><td class="num">${p.fixesDone}</td><td class="num">${p.fixesOpen}</td><td class="num">${p.backlinksNew}</td><td class="num">${p.backlinksLost}</td><td class="num">${p.listingsLive}</td><td class="num">${p.briefsPublished}</td></tr>`)
    const moves = r.moves.map((m) => `<div class="item"><span class="ic">${ic(m.to < m.from ? 'trending-up' : m.to > m.from ? 'trending-down' : 'activity')}</span><span><span class="t">${esc(m.keyword)}</span><span class="s">${pmark(m.product)}${esc(product(m.product).name)}</span></span><span class="mono">${m.from} to ${m.to}</span></div>`)
    return `${head('SEO', `Report for ${r.month}.`, `<button class="btn" data-print>${ic('download')}Save as PDF</button>`)}${t}<div class="stack"><div class="card">${rows.length ? `<div class="scroll"><table><thead><tr><th>Product</th><th class="num">Keywords</th><th class="num">In top 10</th><th class="num">Fixes done</th><th class="num">Fixes open</th><th class="num">New backlinks</th><th class="num">Lost</th><th class="num">Listings live</th><th class="num">Briefs published</th></tr></thead>${body12(rows, 40)}</table></div>` : empty('Nothing tracked yet this month.')}</div><div class="card"><h2>${ic('trending-up')}Position changes this month</h2><div class="list">${moves.length ? moves.join('') : '<p class="muted">Positions need two checks in the month to show a change.</p>'}</div></div></div>`
  }
  const d = await api('/api/seo')
  if (sub === 'fixes') {
    const pages = [...new Set(d.fixes.map((f) => `${f.product}|${f.url}`))]
    const cards = pages.map((key) => {
      const [p, url] = key.split('|')
      const items = d.fixes.filter((f) => f.product === p && f.url === url)
      const done = items.filter((f) => f.status === 'done').length
      return `<div class="card stack"><div class="row" style="flex-wrap:nowrap">${pmark(p)}<a href="${esc(url)}" target="_blank" rel="noopener noreferrer" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(url.replace(/^https?:\/\//, ''))}</a><span class="sp mono">${done} / ${items.length}</span></div><div class="meter"><i style="width:${(done / items.length) * 100}%"></i></div>${items.map((f) => `<label class="row" style="min-height:44px;flex-wrap:nowrap"><input type="checkbox" data-fix="${f.id}" ${f.status === 'done' ? 'checked' : ''}><span>${esc(f.item)}</span></label>`).join('')}</div>`
    })
    return `${head('SEO', 'One checklist per page.', `<button class="btn pri" data-seoadd="fix">${ic('plus')}Add a page</button>`)}${t}<div class="grid g2">${cards.length ? cards.join('') : `<div class="card" style="grid-column:1/-1">${empty('No pages on the checklist yet.')}</div>`}</div>`
  }
  if (sub === 'backlinks') {
    const rows = d.backlinks.map((b) => `<tr><td>${pchip(b.product)}</td><td><a href="${esc(b.sourceUrl)}" target="_blank" rel="noopener noreferrer">${esc(b.sourceUrl.replace(/^https?:\/\//, '').slice(0, 60))}</a></td><td>${esc(b.anchor ?? '')}</td><td>${chip(b.status)}</td><td class="muted">${b.lastChecked ? ago(b.lastChecked) : 'not checked yet'}</td></tr>`)
    const byDay = {}
    for (const b of d.backlinks) byDay[laDay(b.firstSeen)] = (byDay[laDay(b.firstSeen)] ?? 0) + 1
    return `${head('SEO', 'Pages that link to us. Set the status when you check a link.', `<button class="btn pri" data-seoadd="backlink">${ic('plus')}Add a backlink</button>`)}${t}<div class="stack">${rows.length ? `<div class="card">${chart('c-bl', 'Backlinks added, 30 days', days30(byDay))}</div>` : ''}<div class="card">${rows.length ? `<div class="scroll"><table><thead><tr><th>Product</th><th>Page</th><th>Link text</th><th>Status</th><th>Checked</th></tr></thead>${body12(rows)}</table></div>${moreBtn(rows.length)}` : empty('No backlinks tracked yet.')}</div></div>`
  }
  if (sub === 'briefs') {
    const cards = d.briefs.map((b) => `<div class="card stack"><div class="row">${pchip(b.product)}${chip(b.status)}${b.dueAt ? `<span class="chip">${ic('calendar')}${fmtDay(b.dueAt)}</span>` : ''}</div><b>${esc(b.title)}</b>${b.keyword ? `<span class="chip" style="justify-self:start">${ic('search')}${esc(b.keyword)}</span>` : ''}<p class="post">${esc(b.outline)}</p><div class="row">${b.url ? `<a class="btn sm" href="${esc(b.url)}" target="_blank" rel="noopener noreferrer">${ic('external-link')}Open</a>` : ''}<button class="btn sm sp" data-brief='${esc(JSON.stringify(b))}'>${ic('pencil')}Edit</button></div></div>`)
    return `${head('SEO', 'What to write next, and for which keyword.', `<button class="btn pri" data-seoadd="brief">${ic('plus')}New brief</button>`)}${t}<div class="grid g2">${cards.length ? cards.join('') : `<div class="card" style="grid-column:1/-1">${empty('No briefs yet.')}</div>`}</div>`
  }
  const rows = d.keywords.map((k) => `<tr><td>${pchip(k.product)}</td><td>${esc(k.keyword)}${k.targetUrl ? `<div class="muted" style="font-size:12px">${esc(k.targetUrl.replace(/^https?:\/\//, ''))}</div>` : ''}</td><td class="num">${k.position ?? '<span class="muted">not ranked</span>'}</td><td class="num">${k.volume ?? ''}</td><td style="width:140px">${k.history.length > 1 ? spark(k.history.map(([, p]) => -p)) : '<span class="muted" style="font-size:12px">one check so far</span>'}</td><td style="text-align:right"><button class="btn sm" data-kw='${esc(JSON.stringify(k))}'>${ic('pencil')}Update</button></td></tr>`)
  const top = d.keywords.filter((k) => k.position && k.position <= 10).length
  return `${head('SEO', 'Keywords per product, with the position you last saw.', `<button class="btn pri" data-seoadd="keyword">${ic('plus')}Add a keyword</button>`)}${howto('seo')}${t}
  <div class="stack"><div class="grid g4 kpis">${tile('search', 'Keywords', d.keywords.length, `${new Set(d.keywords.map((k) => k.product)).size} products`)}${tile('trending-up', 'In the top 10', top, d.keywords.length ? `of ${d.keywords.length} tracked` : 'Nothing tracked yet')}${tile('circle-check', 'Page fixes open', d.fixes.filter((f) => f.status === 'open').length, `${d.fixes.filter((f) => f.status === 'done').length} done`)}${tile('link', 'Backlinks live', d.backlinks.filter((b) => b.status === 'live').length, `${d.backlinks.filter((b) => b.status === 'lost').length} lost`)}</div>
  <div class="card">${rows.length ? `<div class="scroll"><table><thead><tr><th>Product</th><th>Keyword</th><th class="num">Position</th><th class="num">Searches a month</th><th>Trend, up is better</th><th></th></tr></thead>${body12(rows)}</table></div>${moreBtn(rows.length)}` : empty('No keywords yet.')}</div></div>`
}
// A small trend line for a table cell (the kit's 2 px line on the first chart slot).
function spark(vals) {
  const lo = Math.min(...vals)
  const hi = Math.max(...vals)
  const pts = vals.map((v, i) => `${(i / (vals.length - 1)) * 116 + 2},${22 - ((v - lo) / (hi - lo || 1)) * 20}`).join(' ')
  return `<svg class="spk" viewBox="0 0 120 24" width="120" height="24" role="img" aria-label="Position trend"><polyline points="${pts}" fill="none" stroke="var(--gl-series-1)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`
}
function seoForm(kind, v = {}) {
  const forms = {
    keyword: ['Keyword', `<label class="f">Product${productSelect('product', v.product)}</label><label class="f">Keyword<input name="keyword" value="${esc(v.keyword ?? '')}" required></label><label class="f">Page that should rank<input name="targetUrl" type="url" value="${esc(v.targetUrl ?? '')}" placeholder="https://"></label><div class="grid g2"><label class="f">Position today<input name="position" type="number" min="1" max="999" value="${v.position ?? ''}"></label><label class="f">Searches a month<input name="volume" type="number" min="0" value="${v.volume ?? ''}"></label></div><label class="f">Note<input name="note" value="${esc(v.note ?? '')}"></label>`, '/api/seo/keywords'],
    fix: ['Add a page', `<label class="f">Product${productSelect()}</label><label class="f">Page<input name="url" type="url" placeholder="https://" required></label><p class="hint">The page gets the 10-item checklist.</p>`, '/api/seo/fixes'],
    backlink: ['Add a backlink', `<label class="f">Product${productSelect()}</label><label class="f">The page that links to us<input name="sourceUrl" type="url" placeholder="https://" required></label><label class="f">Our page<input name="targetUrl" type="url" placeholder="https://" required></label><label class="f">Link text<input name="anchor"></label>`, '/api/seo/backlinks'],
    brief: ['Brief', `<input type="hidden" name="id" value="${v.id ?? ''}"><label class="f">Product${productSelect('product', v.product)}</label><label class="f">Title<input name="title" value="${esc(v.title ?? '')}" required></label><div class="grid g2"><label class="f">Keyword<input name="keyword" value="${esc(v.keyword ?? '')}"></label><label class="f">Status<select name="status">${['draft', 'ready', 'writing', 'published'].map((s) => `<option value="${s}" ${v.status === s ? 'selected' : ''}>${STATUS[s][0]}</option>`).join('')}</select></label></div><label class="f">Outline<textarea name="outline">${esc(v.outline ?? '')}</textarea></label><div class="grid g2"><label class="f">Due${dueInput()}</label><label class="f">Published at<input name="url" type="url" value="${esc(v.url ?? '')}" placeholder="https://"></label></div>`, '/api/seo/briefs'],
  }
  const [title, body, path] = forms[kind]
  const d = dialog(title, `<div class="form" id="sf">${body}</div>`, `<button class="btn pri" data-do="save">${ic('check')}Save</button>`)
  d.onclick = async (e) => {
    if (!e.target.closest('[data-do=save]')) return
    const f = formData($('#sf', d))
    if ('due' in f) f.dueAt = dueTs(f.due)
    await act(() => api(path, f), 'Saved', doneReload)
  }
}
document.addEventListener('click', (e) => {
  const a = e.target.closest('[data-seoadd]')
  if (a) return seoForm(a.dataset.seoadd)
  const k = e.target.closest('[data-kw]')
  if (k) return seoForm('keyword', JSON.parse(k.dataset.kw))
  const b = e.target.closest('[data-brief]')
  if (b) return seoForm('brief', JSON.parse(b.dataset.brief))
  if (e.target.closest('[data-print]')) window.print()
})
document.addEventListener('change', (e) => {
  const c = e.target.closest('[data-fix]')
  if (c) act(() => api(`/api/seo/fixes/${c.dataset.fix}`, { done: c.checked }), null, render)
})

/* ------------------------------------------------------------------ people */
async function pagePeople(sub) {
  if (sub) return pagePerson(Number(sub))
  const d = await api('/api/people')
  const rows = d.people.map((p) => `<tr class="click" data-person="${p.id}" tabindex="0"><td><b style="font-weight:500">${esc(p.name || p.email)}</b><div class="muted" style="font-size:12px">${esc(p.email)}</div></td><td>${ROLE[p.role]}</td><td>${chip(p.status)}</td><td class="num">${p.tasksOpen}${p.overdue ? ` <span class="chip bad">${ic('circle-alert')}${p.overdue} late</span>` : ''}</td><td class="num">${p.tasksDone30}</td><td class="num">${p.clicks30}</td><td class="num">${p.signups30}</td><td class="num">${p.points}</td><td class="num">${usd(p.paidCents)}</td></tr>`)
  return `${head('People', 'Everyone on the team and their last 30 days.', `<button class="btn pri" data-invite>${ic('plus')}Add a person</button>`)}
  <div class="stack"><div class="grid g4 kpis">${stat('Tasks approved', total(d.team.done30), d.team.done30, 'full live')}${stat('Link clicks', total(d.team.clicks30), d.team.clicks30, 'full live')}${stat('Verified sign-ups', total(d.team.signups30), d.team.signups30, 'full live')}${stat('Paid out', total(d.team.paid30), d.team.paid30, 'unit="usd" live')}</div>
  <div class="grid g2"><div class="card">${chart('c-tdone', 'Tasks approved, 30 days', d.team.done30)}</div><div class="card">${chart('c-tsign', 'Verified sign-ups, 30 days', d.team.signups30, { kind: 'area' })}</div></div>
  <div class="card"><h2>${ic('users')}The team</h2><div class="scroll"><table><thead><tr><th>Person</th><th>Role</th><th>Status</th><th class="num">Open tasks</th><th class="num">Done</th><th class="num">Clicks</th><th class="num">Sign-ups</th><th class="num">Points</th><th class="num">Paid</th></tr></thead>${body12(rows)}</table></div>${moreBtn(rows.length)}</div></div>`
}
/* ------------------------------------------------------------ applications */
const xmark = () => `<img src="/brand/marks/x-white.png" alt="" width="16" height="16" class="pmark on-dark"><img src="/brand/marks/x-black.png" alt="" width="16" height="16" class="pmark on-light">`
const ageDays = (ts) => Math.floor((Date.now() - ts) / 86_400_000)
const APP_STATUS = { draft: ['Started', ''], submitted: ['Waiting', 'warn'], approved: ['Approved', 'good'], rejected: ['Rejected', 'bad'] }
const appX = (a) => a.x?.handle ?? a.form?.x ?? null
const whoIs = (a) => a.form?.name || a.name || a.email || 'No name'
function appCard(a) {
  const hints = a.hints.map((h) => `<span class="chip warn">${ic('circle-alert')}${esc(h.text)}</span>`).join('')
  return `<article class="card stack appc" id="app-${a.id}" data-app="${a.id}"><div class="row"><h2>${esc(whoIs(a))}</h2><span class="hint sp">${fmtTime(a.submittedAt)}</span></div>
  <dl class="appf">${a.form ? `<div><dt>Country</dt><dd>${esc(a.form.countryName)}</dd></div><div><dt>Time zone</dt><dd>${esc(a.form.timeZone.replaceAll('_', ' '))}</dd></div><div><dt>Languages</dt><dd>${esc(a.form.languages)}</dd></div>` : ''}<div><dt>X</dt><dd>${appX(a) ? `<a href="https://x.com/${esc(appX(a))}" target="_blank" rel="noopener noreferrer">@${esc(appX(a))}</a>` : 'Not given'}</dd></div><div><dt>Telegram</dt><dd>${a.form?.telegram ? `<a href="https://t.me/${esc(a.form.telegram)}" target="_blank" rel="noopener noreferrer">@${esc(a.form.telegram)}</a>` : 'Not given'}</dd></div>${a.x ? `<div><dt>X followers</dt><dd class="mono">${a.x.followers.toLocaleString('en-US')}</dd></div>` : ''}<div><dt>Email</dt><dd>${esc(a.email || 'None')}</dd></div></dl>
  ${a.form ? `<div class="row">${a.form.help.map((h) => `<span class="chip acc">${esc(h)}</span>`).join('')}</div>` : ''}
  <div class="row">${hints || `<span class="chip good">${ic('check')}No screening hints</span>`}</div>
  <div class="row"><button class="btn pri" data-app-ok="${a.id}">${ic('check')}Approve</button><button class="btn danger" data-app-no="${a.id}" data-handle="${esc(whoIs(a))}">${ic('x')}Reject</button>${a.x?.postUrl ? `<a class="btn ghost" href="${esc(a.x.postUrl)}" target="_blank" rel="noopener noreferrer">${ic('external-link')}Verification post</a>` : ''}</div></article>`
}
async function pageApplications() {
  const d = await api('/api/applications')
  state.badges.applications = d.counts.waiting
  const waiting = d.applications.filter((a) => a.status === 'submitted')
  const rest = d.applications.filter((a) => a.status !== 'submitted')
  const rows = rest.map((a) => `<tr><td><b style="font-weight:500">${esc(whoIs(a))}</b><div class="muted" style="font-size:12px">${appX(a) ? `@${esc(appX(a))}` : esc(a.email || '')}</div></td><td><span class="chip ${APP_STATUS[a.status][1]}">${APP_STATUS[a.status][0]}</span></td><td class="muted">${a.status === 'draft' ? 'Has not sent it' : esc(a.reason ?? '')}</td><td>${esc(a.form?.countryName ?? '')}</td><td>${fmtDay(a.decidedAt ?? a.startedAt)}</td><td>${a.memberId ? `<a href="/people/${a.memberId}" data-link>Open</a>` : ''}</td></tr>`)
  const xcard = `<div class="card stack"><h2>${ic('users')}Sign-up</h2><p>Sign-up is ${d.open ? '<b>open</b>. Anyone with an Oriden account can send the form' : '<b>closed</b>. Only invited people can join'}. <a href="/settings" data-link>Change</a></p><p class="hint" data-told>${d.told.telegram || d.told.email ? `You are told of each new application ${[d.told.telegram && 'in Telegram', d.told.email && 'by email'].filter(Boolean).join(' and ')}.` : 'New applications show only on this page: no Telegram bot and no email key is set. <a href="/settings" data-link>Open Settings</a>'}</p></div>`
  return `${head('Applications', 'People who applied to be ambassadors.')}
  <div class="stack"><div class="grid g4 kpis">${tile('clock', 'Waiting', d.counts.waiting, 'For your decision')}${tile('circle-check', 'Approved', d.counts.approved, 'Now ambassadors')}${tile('x', 'Rejected', d.counts.rejected, 'Can apply again in 30 days')}${tile('users', 'Started', d.counts.started, 'Not sent yet')}</div>
  <div class="grid g2 eq"><div class="card">${chart('c-apps', 'Applications received, 14 days', d.daily, { height: 112, emptyLine: 'No applications in the last 14 days.' })}</div>${xcard}</div>
  <div class="card stack"><h2>${ic('clock')}Waiting for you</h2>${waiting.length ? `<div class="grid g2">${waiting.map(appCard).join('')}</div>` : empty('Nobody is waiting. New applications show here.')}</div>
  ${rows.length ? `<div class="card"><h2>${ic('users')}Everyone else</h2><div class="scroll"><table><thead><tr><th>Applicant</th><th>Status</th><th>Note</th><th>Country</th><th>Date</th><th></th></tr></thead>${body12(rows)}</table></div>${moreBtn(rows.length)}</div>` : ''}</div>`
}
document.addEventListener('click', (e) => {
  const ok = e.target.closest('[data-app-ok]')
  if (ok) return act(() => api(`/api/applications/${ok.dataset.appOk}/decide`, { approve: true }), (o) => `Approved. ${whoIs(o.application)} is an ambassador${o.emailed ? ' and was emailed' : ' and sees it at the next visit'}.`, render)
  const no = e.target.closest('[data-app-no]')
  if (no) {
    const d = dialog(`Reject ${esc(no.dataset.handle)}`, `<div class="form"><label class="f">Reason, shown to the applicant (optional)<input name="reason" maxlength="300" autocomplete="off"></label></div>`, `<button class="btn danger" data-do="reject">${ic('x')}Reject</button>`)
    d.addEventListener('click', (ev) => {
      if (ev.target.closest('[data-do=reject]')) act(() => api(`/api/applications/${no.dataset.appNo}/decide`, { approve: false, reason: $('input[name=reason]', d).value.trim() }), (o) => `Rejected${o.emailed ? ' and emailed' : ''}.`, doneReload)
    })
  }
})
async function pagePerson(id) {
  const [d, wp] = await Promise.all([api(`/api/people/${id}`), api(`/api/people/${id}/fixed`)])
  const p = d.person
  const tasks = d.tasks.map(taskRow)
  const signs = d.signups.map((s) => `<tr><td>${fmtDay(s.ts)}</td><td>${pchip(s.product)}</td><td>${s.status === 'rejected' ? chip('failed', 'Not counted') : chip(s.status)}</td><td class="muted">${esc(s.reason ?? '')}</td></tr>`)
  const pays = payRows(d.payouts)
  const actions = p.role === 'owner' ? '' : `<select data-role="${p.id}" aria-label="Role" style="width:auto">${['staff', 'seo', 'ambassador', 'lead'].map((r) => `<option value="${r}" ${p.role === r ? 'selected' : ''}>${ROLE[r]}</option>`).join('')}</select>${p.status === 'removed' ? `<button class="btn danger" data-forget="${p.id}">${ic('trash-2')}Delete their messages</button>` : `<button class="btn danger" data-remove="${p.id}">${ic('x')}Remove and sign out</button>`}`
  return `<a href="/people" data-link class="row muted" style="text-decoration:none;margin-bottom:8px;min-height:44px">${ic('arrow-left')}People</a>${head(esc(p.name || p.email), `${esc(p.email)}. ${ROLE[p.role]}. ${d.sessions} open ${d.sessions === 1 ? 'session' : 'sessions'}.`, actions)}
  <div class="stack"><div class="row">${chip(p.status)}${walletChip({ wallet: p.payoutWallet })}<span class="chip">${ic('calendar')}Added ${fmtDay(p.invitedAt)}</span></div>
  ${p.role === 'owner' || p.status === 'removed' ? '' : payui.planCard(wp)}
  <div class="grid g4 kpis">${stat('Tasks approved', total(d.done30), d.done30, 'full')}${stat('Link clicks', total(d.clicks30), d.clicks30, 'full')}${stat('Verified sign-ups', total(d.signups30), d.signups30, 'full')}${stat('Points', d.balance.total, d.points30, 'full')}</div>
  <div class="grid g2"><div class="card">${chart('c-pd', 'Tasks approved, 30 days', d.done30)}</div><div class="card">${chart('c-pc', 'Link clicks, 30 days', d.clicks30, { kind: 'area' })}</div></div>
  <div class="grid g2"><div class="card"><h2>${ic('circle-check')}Tasks</h2><div class="list">${tasks.length ? tasks.slice(0, 8).join('') : empty('No tasks yet.')}</div></div>
  <div class="stack"><div class="card"><h2>${ic('log-in')}Sign-ups</h2>${signs.length ? `<div class="scroll"><table>${body12(signs, 8)}</table></div>${moreBtn(signs.length, 8)}` : '<p class="muted">None yet.</p>'}</div><div class="card"><h2>${ic('wallet')}Payouts</h2>${payTable(pays)}</div></div></div></div>`
}
document.addEventListener('click', (e) => {
  const rm = e.target.closest('[data-remove]')
  if (rm) return act(() => api(`/api/people/${rm.dataset.remove}/remove`, {}), (o) => `Removed. ${o.sessionsEnded} ${o.sessionsEnded === 1 ? 'session' : 'sessions'} ended.`, render)
  const r = e.target.closest('[data-person]')
  if (r) return go(`/people/${r.dataset.person}`)
  if (e.target.closest('[data-invite]')) {
    const d = dialog('Add a person', `<div class="form" id="inv"><label class="f">Email<input name="email" type="email" required></label><label class="f">Name<input name="name"></label><label class="f">Role<select name="role">${['staff', 'seo', 'ambassador', 'lead'].map((x) => `<option value="${x}">${ROLE[x]}</option>`).join('')}</select></label><p class="hint">They sign in with Oriden using this email. No password to send.</p></div>`, `<button class="btn pri" data-do="inv">${ic('mail')}Add and send invite</button>`)
    d.onclick = async (ev) => {
      if (!ev.target.closest('[data-do=inv]')) return
      await act(() => api('/api/people', formData($('#inv', d))), (o) => (o.emailed ? 'Added. The invite email is sent.' : 'Added. Email is not connected, so tell them to sign in at team.gullylabs.xyz.'), doneReload)
    }
  }
})
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.matches?.('[data-person]')) go(`/people/${e.target.dataset.person}`)
})
document.addEventListener('change', (e) => {
  const s = e.target.closest('[data-role]')
  if (s) act(() => api(`/api/people/${s.dataset.role}/role`, { role: s.value }), 'Role changed', render)
})

/* ---------------------------------------------------------------- settings */
// Numeric fields: one height, one top line, the unit inside the box, right-aligned figures. Help text sits under the
// group, never inside a row.
const numf = (s, k, label, unit, step = '1') => `<label class="f nf"><span class="fl">${label}</span><span class="inp"><input name="${k}" type="number" inputmode="decimal" step="${step}" min="0" value="${s[k]}" data-pv><span class="u">${unit}</span></span></label>`
const MARK_DARK = (p) => p.mark || '/brand/marks/labs-mark-reversed.svg'
// What a run would pay at the settings on screen, from the real balances the server sent (no sample figures).
function previewCalc(f, ins) {
  const rate = Number(f.rate_usd_per_point) || 0
  const hold = Number(f.hold_days) || 0
  const minC = Math.round((Number(f.min_payout_usd) || 0) * 100)
  const capM = Math.round((Number(f.cap_payout_month_usd) || 0) * 100)
  const capRun = Math.round((Number(f.cap_batch_usd) || 0) * 100)
  let amb = 0
  let paidN = 0
  let heldN = 0
  for (const a of ins.ambassadors) {
    const young = a.recent.filter(([age]) => age < hold).reduce((x, [, v]) => x + v, 0)
    const c = Math.min(Math.floor(Math.max(0, a.net - young) * rate * 100 + 1e-6), Math.max(0, capM - a.paidMonthCents))
    if (c <= 0) continue
    if (c < minC) heldN++
    else (amb += c), paidN++
  }
  const all = amb + ins.employeeMonthCents
  return { amb, all, run: capRun ? Math.min(all, capRun) : all, over: capRun > 0 && all > capRun, paidN, heldN }
}
const onePerson = (f, n) => {
  const c = Math.floor(n * (Number(f.rate_usd_per_point) || 0) * 100 + 1e-6)
  const cap = Math.round((Number(f.cap_payout_month_usd) || 0) * 100)
  const out = cap ? Math.min(c, cap) : c
  return { cents: out, capped: cap > 0 && c > cap, under: out < Math.round((Number(f.min_payout_usd) || 0) * 100) }
}
function previewHtml(f, ins) {
  const n = Number($('[data-pvn]')?.value ?? 1000) || 0
  const one = onePerson(f, n)
  const r = previewCalc(f, ins)
  return `<p class="pv-line">An ambassador with <b class="mono">${n.toLocaleString('en-US')}</b> points gets <b class="mono">${usd(one.cents)}</b>${one.capped ? ' (the monthly cap)' : ''}${one.under ? ', under the minimum, so it waits' : ''}.</p>
  <div class="pv-nums"><div><span class="k">This month's run</span><b class="mono big">${usd(r.run)}</b><small>${r.over ? 'Cut to the per-run limit' : 'Before the per-run limit'}</small></div><div><span class="k">Ambassadors</span><b class="mono big">${usd(r.amb)}</b><small>${r.paidN} paid, ${r.heldN} under the minimum</small></div><div><span class="k">Monthly pay</span><b class="mono big">${usd(ins.employeeMonthCents)}</b><small>${ins.employees} ${ins.employees === 1 ? 'person' : 'people'}</small></div></div>`
}
let liveTimer = 0
async function pageSettings() {
  const [{ settings: s, connections: c, eventKeys, registry, telegram, insights: ins }, st, prun] = await Promise.all([api('/api/settings'), api('/api/payouts/state'), api('/api/payrun')])
  state.settingsIns = ins
  state.liveOk = null
  clearInterval(liveTimer)
  liveTimer = setInterval(pollLive, 60_000)
  queueMicrotask(() => setTimeout(pollLive, 50))
  const b = st.base
  const reg = registry.marketing
  const safeRows = reg
    ? `<div class="list checks">${checkRow(!!b?.code, 'Contract on Base', b?.ok === false ? 'Base did not answer. It retries every minute.' : b?.code ? 'Safe code found' : 'Nothing deployed at this address')}${checkRow(!!b?.ownedByMaster, 'Owned by the Master Safe', registry.master ? `<code class="mono">${short(registry.master)}</code>` : 'The registry does not list the Master Safe')}${checkRow(b?.threshold >= 1, 'Signatures needed', b?.threshold ? `${b.threshold} of ${b.owners}` : 'Not read')}</div>`
    : ''
  const safeCard = `<div class="card stack" id="safe"><div class="row"><h2>${ic('wallet')}Marketing Safe</h2><span class="sp">${st.safe && reg && st.safe.toLowerCase() === reg.toLowerCase() ? chip('active', 'Confirmed') : b?.verified ? chip('verified', 'Found on Base') : chip('requested', 'Waiting')}</span></div>
    ${reg ? `<div class="copy addr">${pmarkBase()}<code>${esc(reg)}</code>${copyBtn(reg)}</div>${safeRows}<p class="hint" data-checked="${b?.at ?? ''}">From the Gully registry. Read on Base ${b?.at ? ago(b.at) : 'just now'}.</p>
    <div class="row">${st.safe && st.safe.toLowerCase() === reg.toLowerCase() ? '' : `<button class="btn pri" data-confirmsafe ${b?.verified ? '' : 'disabled'}>${ic('check')}Use this Safe for payouts</button>`}<a class="btn" href="https://app.safe.global/home?safe=base:${esc(reg)}" target="_blank" rel="noopener noreferrer">${ic('external-link')}Open in Safe</a></div>
    ${st.safe && st.safe.toLowerCase() !== reg.toLowerCase() ? `<div class="note warn">${ic('circle-alert')}<div>The saved Safe <code class="mono">${short(st.safe)}</code> is not the one in the registry. Use the registry Safe.</div></div>` : ''}`
    : `<div class="note warn">${ic('circle-alert')}<div>The Gully registry does not list the Marketing Safe yet, so there is nothing to confirm. It shows here, read from Base, once the registry entry ships.</div></div>${st.safe ? `<div class="copy addr"><code>${esc(st.safe)}</code></div>` : ''}`}</div>`
  const groupsHtml = `<fieldset><legend>Points per action</legend><div class="fgrid">${numf(s, 'points_signup', 'Verified sign-up', 'pts')}${numf(s, 'points_post', 'Approved post', 'pts')}${numf(s, 'points_listing', 'Approved listing', 'pts')}</div></fieldset>
    <fieldset><legend>Applications</legend><div class="fgrid"><label class="f nf"><span class="fl">Open sign-up${tip('Open: anyone can sign in and apply. Closed: only invited people get in.')}</span><select name="apply_open"><option value="1" ${s.apply_open === 1 ? 'selected' : ''}>Open</option><option value="0" ${s.apply_open === 1 ? '' : 'selected'}>Closed</option></select></label>${numf(s, 'apply_min_x_age_days', 'X account age, at least', 'days')}${numf(s, 'apply_min_x_followers', 'X followers, at least', '')}${numf(s, 'apply_x_cap_usd_day', `X checks a day${tip('The most to spend a day on automatic X reads. At this limit, applicants paste their post link, which is free to check.')}`, 'USD', '0.01')}</div></fieldset>
    <fieldset><legend>Points limits</legend><div class="fgrid">${numf(s, 'cap_points_day', 'Per person a day', 'pts')}${numf(s, 'cap_points_month', 'Per person a month', 'pts')}</div></fieldset>
    <fieldset><legend>Money</legend><div class="fgrid">${numf(s, 'rate_usd_per_point', `One point${tip('What one point pays in USDC. At 0, points are counted but not paid.')}`, 'USD', '0.001')}${numf(s, 'min_payout_usd', `Minimum payout${tip('Below this, the money waits for the next payday so small transfers do not waste gas.')}`, 'USD', '0.01')}${numf(s, 'hold_days', `Hold${tip('Days before a point can be paid, so fake sign-ups can be caught first. 14 at least.')}`, 'days')}${numf(s, 'cap_payout_month_usd', 'Per person a month', 'USD', '0.01')}${numf(s, 'cap_batch_usd', `Per run${tip('The most one run can pay in total. A run over it cannot be paid until you raise this or leave someone out.')}`, 'USD', '0.01')}</div><p class="hint">Hold is 14 days at least. At $0 a point, points cannot be paid out.</p></fieldset>`
  const prods = state.products.filter((p) => p.url).sort((x, y) => eventKeys.includes(y.id) - eventKeys.includes(x.id) || x.name.localeCompare(y.name))
  const prodTiles = prods.map((p) => {
    const on = eventKeys.includes(p.id)
    const ser = ins.signups[p.id] ?? [0, 0, 0, 0, 0, 0, 0]
    const n = ser.reduce((a, v) => a + v, 0)
    return `<div class="pt ${on ? 'on' : ''}"><span class="pm">${pmarkLg(p)}</span><span class="pn"><b>${esc(p.name)}</b><small>${on ? `${n} in 7 days` : 'Not connected'}</small></span>${on ? (n ? sparkSvg(ser, `${p.name} sign-ups`) : '<span class="flat-s" aria-hidden="true"></span>') : ''}<button class="btn sm" data-ekey="${p.id}" aria-label="${on ? 'New' : 'Make a'} sign-up key for ${esc(p.name)}">${ic('key')}${on ? 'New key' : 'Make key'}</button></div>`
  })
  const conn = (k, label, icon) => `<div class="cx" data-cx="${k}"><span class="dot"></span>${ic(icon)}<span class="cl"><b>${label}</b><small data-cxnote>Checking</small></span><small class="ago" data-cxat></small></div>`
  return `${head('Settings', 'Team pay, limits and connections.')}
  <div class="grid g2 eq">${payui.setupCard(prun)}${safeCard}</div>
  <div class="grid g2 eq">
    <div class="card stack"><div class="row"><h2>${ic('coins')}Points and limits</h2></div><div class="form" id="set">${groupsHtml}</div><div class="row"><button class="btn pri" data-savesettings>${ic('check')}Save settings</button><span class="hint" data-dirty></span></div></div>
    <div class="card stack" id="pv"><div class="row"><h2>${ic('activity')}What this pays</h2><label class="f inline nf sp"><span class="fl">Example</span><span class="inp"><input type="number" min="0" step="100" value="1000" data-pvn aria-label="Example points"><span class="u">pts</span></span></label></div><div id="pv-out">${previewHtml(s, ins)}</div>${chart('c-pts', 'Points issued, last 14 days', ins.pointsDaily, { height: 112, emptyLine: 'No points issued in the last 14 days.' })}</div>
  </div>
  <div class="card stack"><div class="row"><h2>${ic('activity')}Connections</h2><button class="btn sm sp" data-cxnow>${ic('refresh-cw')}Check now</button></div>
    <div class="cxs">${conn('oriden', 'Oriden sign-in', 'fingerprint')}${conn('base', 'Base, reads payments', 'link')}${conn('resend', 'Email, invites and receipts', 'mail')}${conn('telegram', '@GullyLabsBot, alerts in Telegram', 'send')}${conn('x', 'X, verifies applicants', 'badge-check')}</div>
    <div class="row mk" id="mk"><label class="f grow">Resend key for the gullylabs.xyz sender<input name="key" type="password" autocomplete="off" spellcheck="false" placeholder="${c.resend ? 'Key set. Paste a new one to replace it' : 're_'}" class="mono"></label><button class="btn" data-mailkey>${ic('key')}Save key</button>${c.resend ? `<button class="btn danger" data-mailkeyclear>${ic('x')}Remove</button>` : ''}</div>
    <section class="tgs" id="telegram" aria-labelledby="tgs-h"><h3 class="sub" id="tgs-h">${ic('send')}Telegram<span class="chip ${c.telegram ? 'good' : 'warn'}">${ic(c.telegram ? 'check' : 'circle-alert')}${c.telegram ? `Connected, ${telegram.linked} of ${telegram.people} people linked` : 'Not connected'}</span></h3>${tgSteps(c, telegram)}</section>
    <div class="row mk" id="tk"><label class="f grow">@GullyLabsBot token from BotFather<input name="key" type="password" autocomplete="off" spellcheck="false" placeholder="${c.telegram ? 'Token set. Paste a new one to replace it' : '123456789:AA…'}" class="mono"></label><button class="btn" data-tgkey>${ic('key')}Save token</button>${c.telegram ? `<button class="btn danger" data-tgkeyclear>${ic('x')}Remove</button>` : ''}</div>
    <p class="hint">${TG_MARK} The team's Telegram group, who may join and what the bot may do there: <a href="/group" data-link>Team group</a>.</p>
    <div class="row mk" id="xk"><label class="f grow">X app Client ID (OAuth 2.0)<input name="clientId" type="password" autocomplete="off" spellcheck="false" placeholder="${c.x ? 'Keys set. Paste both again to replace them' : 'Client ID'}" class="mono"></label><label class="f grow">X app Client Secret<input name="clientSecret" type="password" autocomplete="off" spellcheck="false" placeholder="${c.x ? 'Set' : 'Client Secret'}" class="mono"></label><button class="btn" data-xkey>${ic('key')}Save keys</button>${c.x ? `<button class="btn danger" data-xkeyclear>${ic('x')}Remove</button>` : ''}</div>
    <p class="hint">X app callback URL: <code class="mono">${esc(location.origin)}/apply/x/callback</code>. Without the X keys people type their X handle on the form instead of connecting it.</p>
    <p class="hint">Keys are kept on the server and never shown again.</p></div>
  <div class="card"><div class="row" style="margin-bottom:12px"><h2>${ic('log-in')}Sign-up reports</h2><span class="hint sp">${eventKeys.length} of ${prods.length} products send sign-ups with their own key</span></div><div class="pts">${prodTiles.join('')}</div></div>`
}
// The bot in four steps, one line each with the place to do it (owner 2026-12-28).
const tgSteps = (c, t) => {
  const row = (ok, title, text, btn = '') => `<li class="${ok ? 'ok' : ''}">${ic(ok ? 'check' : 'clock')}<span><b>${title}</b><small>${text}</small></span>${btn}</li>`
  const father = `<a class="btn sm" href="https://t.me/BotFather" target="_blank" rel="noopener">${ic('external-link')}BotFather</a>`
  return `<ol class="pr-todo" data-tgsteps>${[
    row(c.telegram, 'Save the bot token', c.telegram ? 'Saved. Connections above shows what Telegram answers.' : 'Send /mybots, pick @GullyLabsBot, then API Token. Copy it and save it below. Do not press Revoke.', c.telegram ? '' : father),
    row(false, 'Link your own Telegram', 'Open Me and press Connect Telegram. The bot answers with a button that opens the portal.', `<a class="btn sm" href="/me" data-link>${ic('arrow-right')}Me</a>`),
    row(false, 'Open the team group', 'Make a private group, add @GullyLabsBot as an admin, then press Get code on Team group.', `<a class="btn sm" href="/group" data-link>${ic('arrow-right')}Team group</a>`),
    row(t.people > 0 && t.linked === t.people, 'Send the link to the team', `Each person opens it once and gets their alerts there. ${t.linked} of ${t.people} linked.`, `<button class="btn sm" data-copy="https://t.me/GullyLabsBot?start=portal">${ic('copy')}Copy link</button>`),
  ].join('')}</ol>`
}
// both themes of a product mark at 28 px (the official files, from the hub's list)
const pmarkLg = (p) => {
  const d = esc(MARK_DARK(p))
  const l = esc(p.markLight || p.mark || '/brand/marks/labs-mark-color.svg')
  return d === l ? `<img src="${d}" alt="" width="28" height="28">` : `<img class="on-dark" src="${d}" alt="" width="28" height="28"><img class="on-light" src="${l}" alt="" width="28" height="28">`
}
const pmarkBase = () => `<img src="/brand/marks/chain-base.svg" alt="Base" title="Base" width="20" height="20" class="pmark">`
async function pollLive(force) {
  if (location.pathname !== '/settings' || document.hidden) return clearInterval(liveTimer)
  let r
  try {
    r = await api(`/api/settings/live${force ? '?force=1' : ''}`)
  } catch {
    return
  }
  const NAMES = { oriden: 'Oriden sign-in', base: 'Base', resend: 'Email', telegram: 'Telegram bot', x: 'X' }
  for (const [k, v] of Object.entries(r.checks)) {
    const el = $(`[data-cx="${k}"]`)
    if (!el) continue
    el.classList.toggle('ok', v.ok)
    el.classList.toggle('bad', !v.ok)
    $('[data-cxnote]', el).textContent = v.ok ? (v.note ?? 'Connected') : v.why
    $('[data-cxat]', el).dataset.at = v.at
    const was = state.liveOk?.[k]
    if (was != null && was !== v.ok) toast(v.ok ? `${NAMES[k]} is connected again` : `${NAMES[k]} stopped answering: ${v.why}`, { kind: v.ok ? 'good' : 'warning' })
  }
  state.liveOk = Object.fromEntries(Object.entries(r.checks).map(([k, v]) => [k, v.ok]))
  tickAgo()
  if (force) toast('Connections checked', { kind: 'info', ms: 1800 })
}
const tickAgo = () => $$('[data-at]').forEach((e) => e.dataset.at && (e.textContent = `checked ${ago(Number(e.dataset.at))}`))
setInterval(tickAgo, 10_000)
document.addEventListener('input', (e) => {
  if (!e.target.closest('[data-pv], [data-pvn]') || !state.settingsIns) return
  const f = formData($('#set'))
  $('#pv-out').innerHTML = previewHtml(f, state.settingsIns)
  const d = $('[data-dirty]')
  if (d) d.textContent = 'Not saved yet'
})
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-savesettings]')) return act(() => api('/api/settings', formData($('#set'))), 'Settings saved', render)
  if (e.target.closest('[data-cxnow]')) return pollLive(true)
  if (e.target.closest('[data-confirmsafe]')) return act(() => api('/api/settings/confirm-safe', {}), 'Marketing Safe confirmed for payouts', render)
  if (e.target.closest('[data-mailkey]')) {
    const inp = $('#mk input[name=key]')
    const v = inp.value.trim()
    inp.value = ''
    return act(() => api('/api/settings/mail-key', { key: v }), 'Email key saved', render)
  }
  if (e.target.closest('[data-xkey]')) {
    const a = $('#xk input[name=clientId]')
    const b = $('#xk input[name=clientSecret]')
    const v = { clientId: a.value.trim(), clientSecret: b.value.trim() }
    a.value = b.value = ''
    return act(() => api('/api/settings/x-key', v), 'X keys saved. People can connect X on the form.', render)
  }
  if (e.target.closest('[data-xkeyclear]')) return act(() => api('/api/settings/x-key', { clear: true }), 'X keys removed. People type their X handle instead.', render)
  if (e.target.closest('[data-mailkeyclear]')) return act(() => api('/api/settings/mail-key', { clear: true }), 'Email key removed', render)
  if (e.target.closest('[data-tgkey]')) {
    const inp = $('#tk input[name=key]')
    const v = inp.value.trim()
    inp.value = ''
    return act(() => api('/api/settings/tg-key', { key: v }), 'Bot token saved. Alerts start within a minute.', render)
  }
  if (e.target.closest('[data-tgkeyclear]')) return act(() => api('/api/settings/tg-key', { clear: true }), 'Bot token removed. No alerts are sent.', render)
  const k = e.target.closest('[data-ekey]')
  if (k) act(() => api('/api/eventkeys', { product: k.dataset.ekey }), null, (o) => dialog('Sign-up key', `<p>This key is shown once. Give it to the ${esc(product(o.product).name)} server (header <code>x-team-event-key</code>).</p><div class="copy" style="margin-top:12px"><code>${esc(o.key)}</code></div>`, copyBtn(o.key, 'Copy key')).addEventListener('close', render, { once: true }))
})

/* ------------------------------------------------------------ audit, terms */
// The log's own codes in words: "routine.made" is "Routine made"; {"day":"2026-12-24","tasks":3} is "day 2026-12-24, tasks 3".
const actWord = (a) => { const t = String(a).replace(/[._]/g, ' '); return t[0].toUpperCase() + t.slice(1) }
const plainVal = (v) => (v === true ? 'yes' : v === false ? 'no' : v == null ? 'none' : Array.isArray(v) ? v.map(plainVal).join(' ') : typeof v === 'object' ? detailWord(v) : String(v))
const detailWord = (d) => (!d ? '' : typeof d !== 'object' ? String(d) : Object.entries(d).map(([k, v]) => `${k.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').toLowerCase()} ${plainVal(v)}`).join(', '))
async function pageAudit() {
  const list = await api('/api/audit')
  const rows = list.map((r) => `<tr><td class="mono" style="white-space:nowrap">${fmtTime(r.ts)}</td><td>${esc(r.actor)}</td><td><span class="chip" title="${esc(r.action)}">${esc(actWord(r.action))}</span></td><td class="mono">${esc(r.target ?? '')}</td><td class="muted aud">${esc(detailWord(r.detail))}</td></tr>`)
  const byDay = {}
  for (const r of list) byDay[laDay(r.ts)] = (byDay[laDay(r.ts)] ?? 0) + 1
  return `${head('Audit log', 'Every change, who made it and when.')}<div class="card" data-live>${chart('c-audit', 'Changes, last 30 days', days30(byDay), { height: 96, emptyLine: 'No changes in the last 30 days.' })}</div><div class="card">${rows.length ? `<div class="scroll"><table><thead><tr><th>When</th><th>Who</th><th>What</th><th>On</th><th>Details</th></tr></thead>${body12(rows)}</table></div>${moreBtn(rows.length)}` : empty('Nothing logged yet.')}</div>`
}
async function pageTerms() {
  const html = await (await fetch('/terms.html')).text()
  return `${head('Ambassador terms', '')}<div class="note warn" style="margin-bottom:16px">${ic('circle-alert')}<div><b>Draft: needs counsel.</b> These terms are not final and bind nobody until counsel signs off.</div></div><div class="card terms" style="max-width:76ch">${html}</div>`
}

/* ------------------------------------------------------------------ claims */
// Team claims (GullyLabsTeamClaims): each person claims their own approved line from the contract and pays their own
// gas. The server sends only this member's lines, with the state read live from the chain; the browser simulates the
// claim before the wallet opens, shows a plain review, and reads the receipt. The money only ever goes to the wallet
// in the line, whoever sends the transaction.
const units = (v, dec) => {
  const n = BigInt(v)
  const d = 10n ** BigInt(dec)
  const frac = (n % d).toString().padStart(dec, '0').slice(0, Math.min(dec, 6)).replace(/0+$/, '')
  return `${(n / d).toLocaleString('en-US')}${frac ? '.' + frac : ''}`
}
const amountText = (c) => (c.symbol === 'USDC' ? usd(Number(BigInt(c.amount) / 10n ** BigInt(Math.max(0, c.decimals - 2)))) : `${units(c.amount, c.decimals)} ${c.symbol}`)
const CLAIM = {
  open: ['Ready to claim', 'acc', 'gift'],
  claimed: ['Claimed', 'good', 'check'],
  waiting: ['Waiting for the Safe to fund it', 'warn', 'clock'],
  soon: ['Opens soon', 'warn', 'clock'],
  paused: ['Paused', 'warn', 'pause'],
  ended: ['Ended, not claimed', 'bad', 'circle-alert'],
  closed: ['Closed', '', 'lock'],
  mismatch: ['Do not claim: the round on chain differs', 'bad', 'circle-alert'],
  not_read: ['Not read', 'warn', 'refresh-cw'],
}
const claimChip = (s) => `<span class="chip ${CLAIM[s]?.[1] ?? ''}">${ic(CLAIM[s]?.[2] ?? 'info')}${CLAIM[s]?.[0] ?? esc(s)}</span>`
const claimState = { data: null }
async function pageClaims() {
  const d = await api('/api/claims')
  claimState.data = d
  const owner = state.me.role === 'owner'
  const rounds = owner ? await api('/api/claims/rounds').catch(() => null) : null
  const net = d.connected ? `${esc(d.chain)}${d.testnet ? ' (testnet, no real money)' : ''}` : ''
  const intro = 'Approved payouts you claim yourself. You pay the gas; the money goes only to the wallet in your line.'
  if (!d.connected) {
    // Soon until Gully Labs deploys the claims contract on Base and the portal is given its address
    return `${head('Claim payouts', intro, `<span class="chip warn">${ic('clock')}Soon</span>`)}
    <div class="grid split"><div class="stack"><div class="card"><h2>${ic('gift')}Your claims<span class="chip warn sp">Soon</span></h2><div class="note warn">${ic('clock')}<span><b>Claims open soon.</b> ${esc(d.why)}</span></div></div></div>
    <div class="stack"><div class="card">${chart('c-claimed', 'Claimed by you (USDC)', [], { unit: 'usd', x: 'month', emptyLine: 'Not connected: nothing is read until the claims contract is set.' }).replace(/<span class="n">[^<]*<\/span>/, '<span class="n" style="white-space:nowrap">Not read</span>')}</div></div></div>
    ${owner ? `<div class="card"><h2>${ic('upload')}Claims rounds</h2>${empty('Rounds open here once the claims contract is live.')}</div>` : ''}`
  }
  const rows = d.claims.map((c, i) => `<div class="item claimrow"><span class="ic">${ic(c.state === 'claimed' ? 'check' : 'gift')}</span><span class="grow"><span class="t">${amountText(c)} <span class="muted">· Round ${c.roundId}${c.label ? `, ${esc(c.label)}` : ''}</span></span><span class="s">To <code title="${esc(c.account)}">${short(c.account)}</code> · ${c.state === 'soon' && c.start ? 'opens ' + fmtTime(c.start * 1000) : 'ends ' + fmtTime(c.end * 1000)}</span></span><span class="row cact">${claimChip(c.state)}${c.state === 'open' ? `<button class="btn pri sm" data-claim="${i}">${ic('wallet')}Claim</button>` : c.state === 'not_read' ? `<a class="btn sm" href="/claims" data-link>${ic('refresh-cw')}Read again</a>` : ''}</span></div>`)
  const openN = d.claims.filter((c) => c.state === 'open').length
  const manyBtns = (d.many ?? []).map((m, i) => `<button class="btn pri sm" data-claimall="${i}">${ic('wallet')}Claim all ${m.rounds.length} (${amountText(m)})</button>`).join('')
  // claimed lines per month of their round's end, six months ending at the latest one (a lone bar never spans years)
  const byMonth = new Map()
  for (const c of d.claims) if (c.state === 'claimed' && c.end && c.symbol === 'USDC') byMonth.set(laDay(c.end * 1000).slice(0, 7), (byMonth.get(laDay(c.end * 1000).slice(0, 7)) ?? 0) + Number(BigInt(c.amount) / 10n ** BigInt(Math.max(0, c.decimals - 2))) / 100)
  const lastM = [...byMonth.keys()].sort().at(-1) ?? laDay(Date.now()).slice(0, 7)
  const series = Array.from({ length: 6 }, (_, i) => { const dt = new Date(`${lastM}-15T12:00:00Z`); dt.setUTCMonth(dt.getUTCMonth() - (5 - i)); const k = dt.toISOString().slice(0, 7); return [k, byMonth.get(k) ?? 0] })
  const roundRows = rounds?.rounds?.map((r) => `<tr><td>Round ${r.roundId}${r.label ? `<small class="muted" style="display:block">${esc(r.label)}</small>` : ''}</td><td>${r.lines}</td><td class="mono">${amountText({ amount: r.total, decimals: r.decimals, symbol: r.symbol })}</td><td class="mono">${r.claimed == null ? '<span class="muted">Not read</span>' : amountText({ amount: r.claimed, decimals: r.decimals, symbol: r.symbol })}</td><td>${r.state === 'open' ? `<span class="chip acc">${ic('gift')}Open</span>` : claimChip(r.state)}</td></tr>`) ?? []
  return `${head('Claim payouts', intro, `<span class="chip ${d.testnet ? 'warn' : ''}">${ic('link')}${net}</span>`)}
  <div class="grid split"><div class="stack">
    <div class="card"><h2>${ic('gift')}Your claims${openN ? `<span class="chip acc sp">${openN} ready</span>` : ''}</h2>
      ${manyBtns ? `<div class="row" style="margin-bottom:12px">${manyBtns}<span class="hint">One transaction, one gas fee.</span></div>` : ''}
      ${rows.length ? `<div class="list">${rows.join('')}</div>` : empty(owner ? 'The owner is not paid through claims; your rounds are below.' : d.wallets?.length ? 'Nothing to claim yet. A line shows here when a pay run with your wallet is funded.' : 'Sign your payout wallet on the Me page first; claims are matched to the wallets you signed.', owner || d.wallets?.length ? '' : `<a class="btn sm" href="/me#wallet" data-link>${ic('wallet')}Sign a wallet</a>`)}
      <p class="hint">Read from ${net} ${fmtTime(d.readAt)}. Contract <a href="${d.explorer ? esc(d.explorer) + '/address/' + esc(d.contract) : '#'}" ${d.explorer ? 'target="_blank" rel="noopener"' : ''} class="mono">${short(d.contract)}</a>.</p>
    </div>
    ${owner ? `<div class="card"><h2>${ic('upload')}Claims rounds</h2>
      ${roundRows.length ? `<div class="scroll"><table><thead><tr><th>Round</th><th>People</th><th>Total</th><th>Claimed</th><th>State</th></tr></thead>${body12(roundRows)}</table></div>` : empty('No round added yet.')}
      <div class="form" style="margin-top:14px"><label class="f">Round file (team-claims-round-N.json from claims-round.mjs)<input type="file" name="roundfile" accept="application/json,.json"></label><button class="btn" data-claimsadd>${ic('upload')}Check and add</button>
      <p class="hint">The portal checks every line against the round's own proof before it stores it. The Safe batch file is signed in the Marketing Safe, not here.</p></div></div>` : ''}
  </div><div class="stack">
    <div class="card">${chart('c-claimed', 'Claimed by you (USDC)', series, { unit: 'usd', x: 'month', emptyLine: 'Nothing claimed yet. Each claim shows here once it is on chain.' })}</div>
    <div class="card"><h2>${ic('shield-check')}How a claim works</h2><div class="list">
      <div class="item"><span class="ic">${ic('wallet')}</span><span><span class="t">Connect any wallet</span><span class="s">The money still goes to the wallet in your line.</span></span></div>
      <div class="item"><span class="ic">${ic('scan')}</span><span><span class="t">We test it first</span><span class="s">The claim is simulated before your wallet opens.</span></span></div>
      <div class="item"><span class="ic">${ic('clock')}</span><span><span class="t">Claim before the end</span><span class="s">After it, the rest goes back to the Gully Labs Marketing Safe.</span></span></div>
      <a class="item" href="mailto:team@gullylabs.xyz?subject=Team%20claims"><span class="ic">${ic('mail')}</span><span><span class="t">Something wrong?</span><span class="s">team@gullylabs.xyz</span></span>${ic('arrow-right')}</a>
    </div></div>
  </div></div>`
}
// The revert reason of a wallet error, in plain words (the server sends the contract's error words by selector).
const revertWords = (e) => {
  const find = (o, n = 0) => (n > 4 || !o ? null : typeof o === 'string' ? (/^0x[0-9a-f]{8}/i.test(o) ? o : null) : find(o.data, n + 1) ?? find(o.error, n + 1) ?? find(o.cause, n + 1))
  const raw = find(e)
  const w = raw && claimState.data?.errors?.[raw.slice(0, 10).toLowerCase()]
  if (w) return w
  if (e?.code === 4001) return 'You closed the wallet without sending. Nothing was sent.'
  return `The claim would fail: ${e?.message ? String(e.message).slice(0, 140) : 'no reason given'}. Nothing was sent.`
}
const hexChain = (id) => '0x' + Number(id).toString(16)
async function claimFlow(c) {
  const d = claimState.data
  const eth = window.ethereum
  if (!eth) return toast('No wallet found in this browser. Open this page in your wallet app (Coinbase Wallet, MetaMask, Rabby).', { kind: 'warning', ms: 8000 })
  let from
  try {
    ;[from] = await eth.request({ method: 'eth_requestAccounts' })
    if (!from) throw new Error('The wallet did not share an address.')
    if (Number(await eth.request({ method: 'eth_chainId' })) !== d.chainId) {
      try {
        await eth.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: hexChain(d.chainId) }] })
      } catch (e) {
        throw new Error(e?.code === 4902 ? `Add ${d.chain} to your wallet, then try again.` : `Switch your wallet to ${d.chain}, then try again.`)
      }
    }
  } catch (e) {
    return toast(e?.code === 4001 ? 'Wallet not connected. Nothing was sent.' : e.message, { kind: 'critical', ms: 7000 })
  }
  const tx = { from, to: d.contract, data: c.data }
  // Simulate before the wallet prompt: the exact call, from this wallet, on the latest block.
  let gas, price
  try {
    await eth.request({ method: 'eth_call', params: [tx, 'latest'] })
    gas = BigInt(await eth.request({ method: 'eth_estimateGas', params: [tx] }))
    price = BigInt(await eth.request({ method: 'eth_gasPrice' }))
  } catch (e) {
    return dialog('This claim would fail', `<div class="note bad">${ic('circle-alert')}<span>${esc(revertWords(e))}</span></div>`, `<button class="btn" data-x>${ic('x')}Close</button>`)
  }
  const fee = units((gas * price * 12n) / 10n, 18)
  const other = from.toLowerCase() !== c.account.toLowerCase()
  const dl = dialog(
    'Review your claim',
    `<div class="list">
      <div class="item"><span class="ic">${ic('gift')}</span><span><span class="t">You receive ${amountText(c)}</span><span class="s">Round ${c.roundId}${c.label ? `, ${esc(c.label)}` : ''}</span></span></div>
      <div class="item"><span class="ic">${ic('wallet')}</span><span><span class="t">Paid to ${short(c.account)}</span><span class="s mono">${esc(c.account)}</span></span></div>
      <div class="item"><span class="ic">${ic('zap')}</span><span><span class="t">You pay the gas, about ${fee} ETH</span><span class="s">Sent from ${short(from)} on ${esc(d.chain)}${d.testnet ? ' (testnet)' : ''}</span></span></div>
      <div class="item"><span class="ic">${ic('scan')}</span><span><span class="t">Tested: it goes through</span><span class="s">Simulated just now on the latest block</span></span></div>
    </div>${other ? `<p class="note warn">${ic('circle-alert')}<span>You are sending from another wallet. The money still goes to ${short(c.account)}, not to ${short(from)}.</span></p>` : ''}`,
    `<button class="btn" data-x>${ic('x')}Cancel</button><button class="btn pri" data-claimsend>${ic('wallet')}Claim in wallet</button>`,
  )
  dl.onclick = async (ev) => {
    if (!ev.target.closest('[data-claimsend]')) return
    const b = ev.target.closest('[data-claimsend]')
    b.disabled = true
    let hash
    try {
      hash = await eth.request({ method: 'eth_sendTransaction', params: [{ ...tx, gas: hexChain((gas * 13n) / 10n) }] })
    } catch (e) {
      b.disabled = false
      return toast(revertWords(e), { kind: 'critical', ms: 8000 })
    }
    closeDialog()
    toast(`Claim sent. Waiting for ${d.chain}…`, { kind: 'info' })
    for (let i = 0; i < 90; i++) {
      await new Promise((r) => setTimeout(r, 2000))
      const rc = await eth.request({ method: 'eth_getTransactionReceipt', params: [hash] }).catch(() => null)
      if (!rc) continue
      if (rc.status === '0x1') cheer(`Claimed ${amountText(c)}`, `Paid to your wallet on ${d.chain}. Transaction ${short(hash)}.`)
      else toast(`The claim failed on chain. Nothing was paid. Transaction ${short(hash)}.`, { kind: 'critical', ms: 9000 })
      return render()
    }
    toast(`Still waiting for ${short(hash)}. It will show here once it is on chain.`, { kind: 'warning', ms: 9000 })
  }
}
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-claim]')
  if (b) {
    const c = claimState.data?.claims?.[Number(b.dataset.claim)]
    if (c?.data) await claimFlow(c)
  }
  const all = e.target.closest('[data-claimall]')
  if (all) {
    const m = claimState.data?.many?.[Number(all.dataset.claimall)]
    if (m?.data) await claimFlow({ ...m, roundId: m.rounds.join(', '), label: 'all in one transaction' })
  }
  if (e.target.closest('[data-claimsadd]')) {
    const f = $('input[name=roundfile]')?.files?.[0]
    if (!f) return toast('Choose the round file first.', { kind: 'warning' })
    let round
    try {
      round = JSON.parse(await f.text())
    } catch {
      return toast('That file is not JSON.', { kind: 'critical' })
    }
    await act(() => api('/api/claims/rounds', { round }), (o) => (o.stored ? `Round ${o.roundId} added. Its people can see their line now.` : `Round ${o.roundId} was already added.`), render)
  }
})

/* ------------------------------------------------------------------ router */
const skeleton = () => `<div class="skel" aria-busy="true" aria-label="Loading"><div class="sk" style="height:40px;width:40%"></div><div class="grid split"><div class="stack"><div class="sk" style="height:180px"></div><div class="sk" style="height:120px"></div></div><div class="stack"><div class="sk" style="height:200px"></div><div class="sk" style="height:140px"></div></div></div></div>`
// Review queue keys: J and K move between rows, Enter opens.
document.addEventListener('keydown', (e) => {
  if (location.pathname !== '/tasks/review' || e.target.matches?.('input, textarea, select') || $('#dlg')?.open) return
  const rows = $$('main button.item, main .item .tk')
  if (!rows.length || !(e.key === 'j' || e.key === 'k')) return
  const i = rows.indexOf(document.activeElement)
  rows[Math.max(0, Math.min(rows.length - 1, i + (e.key === 'j' ? 1 : -1)))].focus()
})
const PAGES = { '': ['home', pageHome], messages: ['messages', chat.pageMessages], announcements: ['announcements', chat.pageNews], group: ['group', pageGroup], ask: ['ask', pageAsk], learn: ['learn', pageLearn], tasks: ['tasks', pageTasks], listings: ['listings', pageListings], articles: ['articles', artui.page], posts: ['posts', pagePosts], share: ['share', pageShare], brand: ['brand', pageBrand], week: ['week', pageWeek], pay: ['pay', pagePay], points: ['points', pagePoints], claims: ['claims', pageClaims], refer: ['refer', referui.pageRefer], seo: ['seo', pageSeo], people: ['people', pagePeople], applications: ['applications', pageApplications], routines: ['routines', pageRoutines], me: ['me', pageMe], payouts: ['payouts', pagePayouts], accounting: ['accounting', pageAccounting], settings: ['settings', pageSettings], audit: ['audit', pageAudit], terms: ['home', pageTerms] }
let renderSeq = 0
async function render() {
  const seq = ++renderSeq
  const [, seg = '', sub] = location.pathname.split('/')
  const page = PAGES[seg]
  const root = $('#root')
  if (!page || !state.areas[page[0]]) {
    root.innerHTML = frame(`${head('Not here', '')}<div class="card">${empty('This page does not exist, or your role does not open it.', `<a class="btn sm" href="/" data-link>${ic('house')}Home</a>`, alertPic())}</div>`)
    fitSide()
    return
  }
  if (!root.firstChild || !$('main', root)) (root.innerHTML = frame(skeleton())), fitSide()
  else $('main', root).innerHTML = skeleton()
  let inner
  try {
    inner = await page[1](sub)
  } catch (e) {
    if (e.message === 'signed out') return
    inner = e.code === 'oriden_first' ? `${head('Sign in with Oriden', '')}<div class="card">${empty(esc(e.message), oridenBtn(), `<span class="ic">${ic('shield-check')}</span>`)}${oridenElse()}</div>` : `${head('Something broke', '')}<div class="card">${empty(esc(e.message), `<a class="btn sm" href="${esc(location.pathname)}">${ic('refresh-cw')}Try again</a>`, alertPic())}</div>`
  }
  if (seq !== renderSeq) return
  root.innerHTML = frame(inner)
  fitSide()
  countUp()
  densMount()
  document.title = `${$('h1', root)?.textContent ?? 'Team'} | Gully Labs team`
  chat.mounted()
}

payui.setup({ esc, ic, api, act, toast, cheer, $, $$, usd, short, fmtDay, fmtTime, head, tile, chart, empty, body12, moreBtn, dialog, closeDialog, formData, txLink, avatar, ring, payTabs, go: (p) => go(p), render: () => render() })
artui.setup({ esc, ic, api, act, toast, cheer, $, state, ago, fmtDay, fmtTime, head, empty, moreBtn, dialog, product, pmark, sitemark, go: (p) => go(p), render: () => render() })
referui.setup({ esc, ic, api, act, $, usd, fmtDay, head, tile, chart, empty, moreBtn, copyBtn, formData, productName: (id) => product(id)?.name ?? id, render: () => render() })
chat.setup({ state, esc, ic, gi, api, act, toast, $, $$, laDay, ago, fmtTime, avatar, ROLE, head, empty, moreBtn, dialog, go: (p) => go(p), render: () => render(), openTask: (id) => openTask(id) })
async function boot() {
  if (location.pathname === '/signin') return
  try {
    const me = await api('/api/me')
    Object.assign(state, { me: me.member, csrf: me.csrf, areas: me.areas, products: me.products, links: me.links ?? {}, chainTasks: me.chainTasks ?? [] })
  } catch {
    return
  }
  await render()
  if (location.hash) toHash()
  pollFeed()
  chat.start()
  if (!state.me.tourDone && !$('#dlg')?.open) tour(0)
}
boot()

document.addEventListener('click', (e) => {
  if (!e.target.closest('[data-xsave]')) return
  const v = $('#xhandle input[name=xhandle]').value.trim()
  act(() => api('/api/me/xhandle', { handle: v }), (m) => (m.xHandle ? `Linked @${m.xHandle}` : 'Handle removed'), async (m) => {
    state.me = { ...state.me, ...m }
    await render()
  })
})

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-play]')
  if (!b) return
  const v = document.createElement('video')
  v.src = b.dataset.play
  v.controls = true
  v.playsInline = true
  v.autoplay = true
  v.muted = true
  v.setAttribute('aria-label', b.getAttribute('aria-label').replace(/^Play /, ''))
  b.replaceWith(v)
  v.focus()
})

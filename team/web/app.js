// Gully Labs team portal, browser side. No framework and no build: ES modules, the Gully Live UI kit for stats, charts
// and toasts, Lucide for icons. Every page has its own URL; the server answers the same index.html for each.
import { ICONS, createElement } from '/vendor/lucide.js'
import '/vendor/gully-live-ui/gl-stat.js'
import '/vendor/gully-live-ui/gl-chart.js'
import { toast } from '/vendor/gully-live-ui/gl-actions.js'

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

async function api(path, body) {
  const r = await fetch(path, body === undefined ? { headers: { accept: 'application/json' } } : { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf': state.csrf }, body: JSON.stringify(body) })
  if (r.status === 401) {
    location.href = '/signin'
    throw new Error('signed out')
  }
  let j = null
  try {
    j = await r.json()
  } catch {
    /* not JSON */
  }
  if (!r.ok) throw Object.assign(new Error(j?.message || 'That did not work. Try again.'), { code: j?.code, status: r.status })
  return j
}
/** Runs an action from a button: toast on success, the server's own sentence on failure. */
async function act(fn, okMsg, after) {
  try {
    const out = await fn()
    if (okMsg) toast(typeof okMsg === 'function' ? okMsg(out) : okMsg, { kind: 'good' })
    await after?.(out)
    return out
  } catch (e) {
    if (e.message !== 'signed out') toast(e.message, { kind: 'critical', ms: 7000 })
    return null
  }
}

/* ------------------------------------------------------------------- theme */
const THEMES = [
  ['dark', 'Dark', 'moon'],
  ['light', 'Light', 'sun'],
  ['system', 'System', 'monitor'],
]
function applyTheme(t) {
  localStorage.setItem('team-theme', t)
  const sys = matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
  document.documentElement.dataset.theme = t === 'system' ? sys : t
  $$('.seg button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.t === t)))
}
const themeSeg = () => `<div class="seg" role="group" aria-label="Theme">${THEMES.map(([t, l, i]) => `<button type="button" data-t="${t}" aria-pressed="${(localStorage.getItem('team-theme') || 'dark') === t}">${ic(i)}${l}</button>`).join('')}</div>`
document.addEventListener('click', (e) => {
  const b = e.target.closest('.seg button')
  if (b) applyTheme(b.dataset.t)
})

/* --------------------------------------------------------------------- nav */
const NAV = [
  ['home', '/', 'Home', 'house'],
  ['tasks', '/tasks', 'Tasks', 'circle-check'],
  ['listings', '/listings', 'Listings', 'globe'],
  ['posts', '/posts', 'Forum posts', 'message-circle'],
  ['share', '/share', 'Share kit', 'share-2'],
  ['points', '/points', 'Points and payouts', 'coins'],
  ['seo', '/seo', 'SEO', 'search'],
  null,
  ['people', '/people', 'People', 'users'],
  ['payouts', '/payouts', 'Payouts', 'wallet'],
  ['settings', '/settings', 'Settings', 'settings'],
  ['audit', '/audit', 'Audit log', 'shield-check'],
]
const ROLE = { owner: 'Owner', lead: 'Admin', staff: 'Employee', seo: 'SEO', ambassador: 'Ambassador' }
const allowed = () => NAV.filter((n) => n === null || state.areas[n[0]])
const isCurrent = (href) => (href === '/' ? location.pathname === '/' : location.pathname === href || location.pathname.startsWith(href + '/'))
const navLink = ([, href, label, icon], badge) => `<a href="${href}" data-link ${isCurrent(href) ? 'aria-current="page"' : ''}>${ic(icon)}<span>${label}</span>${badge ? `<span class="n">${badge}</span>` : ''}</a>`
function frame(inner) {
  const items = allowed()
  const badges = { tasks: state.badges.toReview, payouts: state.badges.payoutsWaiting }
  const links = items.map((n) => (n ? navLink(n, badges[n[0]]) : '<hr>')).join('').replace(/(<hr>)+$/, '')
  const extra = `<hr>${navLink(['terms', '/terms', 'Ambassador terms', 'book-open'])}<a href="mailto:team@gullylabs.xyz">${ic('mail')}<span>Help</span></a>`
  const primary = items.filter(Boolean).slice(0, 4)
  return `<div class="app">
  <aside class="rail"><a class="brand" href="/" data-link><img src="/brand/marks/labs-logotype-reversed.svg" alt="Gully Labs" class="logo on-dark"><img src="/brand/marks/labs-logotype-color.svg" alt="" class="logo on-light"><span>Team</span></a>
    <nav class="nav" aria-label="Main">${links}${extra}</nav>
    <div class="rail-foot">${themeSeg()}<div class="who">${ic('user')}<div><b>${esc(state.me.name || state.me.email)}</b><small>${ROLE[state.me.role]}</small></div><button class="icon-btn" data-signout aria-label="Sign out" title="Sign out">${ic('log-out')}</button></div></div>
  </aside>
  <div><header class="top"><a href="/" data-link><img src="/brand/marks/labs-logotype-reversed.svg" alt="Gully Labs" class="logo on-dark"><img src="/brand/marks/labs-logotype-color.svg" alt="" class="logo on-light"></a><span class="chip">${ic('user')}${ROLE[state.me.role]}</span></header>
  <main id="main">${inner}</main></div>
  <nav class="tabbar" aria-label="Main">${primary.map((n) => `<a href="${n[1]}" data-link ${isCurrent(n[1]) ? 'aria-current="page"' : ''}>${ic(n[3])}<span>${n[2].split(' ')[0]}</span></a>`).join('')}<button type="button" data-more>${ic('menu')}<span>More</span></button></nav>
  <div class="sheet" id="more"><div class="veil" data-close></div><div class="panel"><nav class="nav" aria-label="All pages">${links}${extra}</nav><div class="rail-foot">${themeSeg()}<button class="btn" data-signout>${ic('log-out')}Sign out</button></div></div></div>
</div>`
}
document.addEventListener('click', async (e) => {
  if (e.target.closest('[data-more]')) return $('#more')?.classList.add('on')
  if (e.target.closest('[data-close]')) return $('#more')?.classList.remove('on')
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
window.addEventListener('popstate', () => render())
function go(path) {
  history.pushState(null, '', path)
  render()
  window.scrollTo(0, 0)
}

/* -------------------------------------------------------------- components */
const head = (title, intro, actions = '') => `<div class="head"><div><h1>${title}</h1>${intro ? `<p>${intro}</p>` : ''}</div><div class="row">${actions}</div></div>`
const tabs = (list) => `<nav class="tabs" aria-label="Sections">${list.map(([href, label, icon]) => `<a href="${href}" data-link ${location.pathname === href ? 'aria-current="page"' : ''}>${ic(icon)}${label}</a>`).join('')}</nav>`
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
  invited: ['Invited', 'warn', 'mail'],
  active: ['Active', 'good', 'check'],
  removed: ['Removed', 'bad', 'x'],
}
const chip = (s, label) => {
  const [l, k, i] = STATUS[s] ?? [s, '', 'info']
  return `<span class="chip ${k}">${ic(i)}${esc(label ?? l)}</span>`
}
const TEMPLATE = { submission: ['Submission', 'upload'], listing: ['Listing', 'globe'], forum_post: ['Forum post', 'message-circle'], sign_up: ['Sign-up', 'log-in'], data_entry: ['Data entry', 'table'], social_share: ['Social share', 'share-2'], seo_fix: ['SEO fix', 'search'] }
// Empty states: one line and a small moving drawing (a dotted path with a marker riding it), never a blank box.
const empty = (line, action = '') => `<div class="empty"><svg class="art" viewBox="0 0 120 72" fill="none" aria-hidden="true"><path class="d" d="M6 54c18-34 34 8 52-14s28-26 56-22" stroke="var(--line-2)" stroke-width="2" stroke-linecap="round"/><g class="b"><circle cx="58" cy="40" r="7" fill="var(--surface-2)" stroke="var(--accent)" stroke-width="2"/><path d="m55 40 2.2 2.2L61.5 38" stroke="var(--accent)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></g></svg><span>${line}</span>${action}</div>`
// Tables show 12 rows, then "Show more".
const body12 = (rows, n = 12) => `<tbody>${rows.slice(0, n).join('')}</tbody>${rows.length > n ? `<tbody hidden data-rest>${rows.slice(n).join('')}</tbody>` : ''}`
const moreBtn = (count, n = 12) => (count > n ? `<div class="row" style="justify-content:center;padding-top:8px"><button class="btn sm" data-showmore>${ic('chevron-down')}Show ${count - n} more</button></div>` : '')
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-showmore]')
  if (!b) return
  $$('[data-rest]', b.closest('.card') ?? document).forEach((x) => (x.hidden = false))
  b.parentElement.remove()
})
function chart(id, title, series, { kind = 'bars', unit = '', height = 160 } = {}) {
  queueMicrotask(() =>
    requestAnimationFrame(() => {
      const el = document.getElementById(id)
      if (el) el.data = { series: series.map(([d, v]) => [Date.parse(d + 'T12:00:00Z'), v]), loading: false }
    }),
  )
  return `<gl-chart id="${id}" kind="${kind}" title="${esc(title)}" unit="${unit}" height="${height}" empty="Nothing counted yet"></gl-chart>`
}
// The last 30 Pacific days as [day, value], from a { day: value } map: a sparse set still draws a full chart.
const days30 = (map) => Array.from({ length: 30 }, (_, i) => laDay(Date.now() - (29 - i) * 86_400_000)).map((d) => [d, map[d] ?? 0])
const total = (s) => s.reduce((a, [, v]) => a + v, 0)
const stat = (label, value, spark, attrs = '') => `<gl-stat label="${esc(label)}" value="${value}" ${spark ? `spark="${spark.map(([, v]) => v).join(',')}"` : ''} ${attrs}></gl-stat>`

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
  d.onclick = null
  d.innerHTML = `<div class="dh"><h2>${title}</h2><button class="icon-btn" data-x aria-label="Close">${ic('x')}</button></div><div class="db">${body}</div>${footer ? `<div class="df">${footer}</div>` : ''}`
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
const productFilter = (base, prods, sel) => (prods.length > 1 ? `<div class="row"><a class="chip ${sel ? '' : 'acc'}" href="${base}" data-link style="text-decoration:none">${ic('layers')}All</a>${prods.map((p) => `<a class="chip ${sel === p ? 'acc' : ''}" href="${base}?product=${p}" data-link style="text-decoration:none">${esc(product(p).name)}</a>`).join('')}</div>` : '')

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
  return `<div class="dayline" role="group" aria-label="Tasks due today"><div class="axis"></div><div class="done" style="width:${now}%"></div>${ticks.join('')}<div class="now" style="left:${now}%"></div><div class="hours"><span>8 AM</span><span>11</span><span>2 PM</span><span>5</span><span>8 PM</span></div></div>${ticks.length ? '' : '<p class="hint">Nothing is due today.</p>'}`
}
const taskRow = (t) => {
  const [tl, ti] = TEMPLATE[t.template] ?? [t.template, 'circle-check']
  const due = t.dueAt ? (t.overdue ? `<span class="chip bad">${ic('circle-alert')}Overdue, ${fmtDay(t.dueAt)}</span>` : `<span>Due ${fmtDay(t.dueAt)}</span>`) : ''
  return `<button class="item" data-task="${t.id}"><span class="ic">${ic(ti)}</span><span><span class="t">${esc(t.title)}</span><span class="s">${pmark(t.product)}${esc(product(t.product).name)}<span>${tl}</span>${due}${t.assignee && state.areas.manage ? `<span class="row" style="gap:4px">${ic('user')}${esc(t.assignee)}</span>` : ''}</span></span>${chip(t.status)}</button>`
}
async function pageHome() {
  const [home, tasks] = await Promise.all([api('/api/home'), api('/api/tasks')])
  state.badges = { toReview: home.toReview, payoutsWaiting: home.payoutsWaiting }
  home.events.forEach((e) => state.seen.add(e.id))
  const open = tasks.filter((t) => t.status !== 'approved')
  const amb = state.me.role === 'ambassador'
  const stats = [
    stat('To do', home.tasks.open + home.tasks.rejected, null, 'full'),
    stat('In review', home.tasks.submitted, null, 'full'),
    stat('Done, 30 days', total(home.done30), home.done30, 'full live'),
    amb ? stat('Points', home.balance.total, null, 'full') : stat('Link clicks, 30 days', total(home.clicks30), home.clicks30, 'full live'),
  ]
  return `${head('Today', `${home.tasks.overdue ? `${home.tasks.overdue} overdue. ` : ''}Times are Pacific.`, state.areas.manage ? `<button class="btn pri" data-newtask>${ic('plus')}New task</button>` : '')}
  <div class="stack">
    <div class="card"><h2>${ic('clock')}Due today</h2>${dayline(tasks)}</div>
    <div class="grid g4">${stats.join('')}</div>
    <div class="grid split">
      <div class="card"><h2>${ic('circle-check')}Your next tasks <a class="sp btn sm" href="/tasks" data-link>${ic('arrow-right')}All tasks</a></h2><div class="list">${open.length ? open.slice(0, 6).map(taskRow).join('') : empty('Nothing waiting on you.', `<a class="btn sm" href="/tasks/open" data-link>${ic('search')}Find open tasks</a>`)}</div></div>
      <div class="stack">
        <div class="card">${chart('c-done', 'Tasks approved, 30 days', home.done30)}</div>
        <div class="card feed"><h2>${ic('activity')}Latest</h2><div class="list" id="feed">${feedRows(home.events, true)}</div></div>
      </div>
    </div>
  </div>`
}
const FEED_ICON = { 'task.approve': 'check', 'task.reject': 'circle-alert', 'task.submit': 'upload', 'task.assign': 'user', 'payout.paid': 'coins', 'payout.request': 'wallet', 'member.join': 'users' }
function feedRows(events, quiet, fresh = []) {
  if (!events.length) return empty('No activity yet. It shows here as it happens.')
  return events.slice(0, 7).map((e) => `<div class="item ${!quiet && fresh.includes(e.id) ? 'new' : ''}"><span class="ic">${ic(FEED_ICON[e.kind] ?? 'activity')}</span><span><span class="t">${esc(e.label)}</span><span class="s">${esc(e.title ?? '')}</span></span><span class="muted" style="font-size:12px">${ago(e.ts)}</span></div>`).join('')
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
    home.events.forEach((e) => state.seen.add(e.id))
    state.firstFeed = false
  } catch {
    /* next round */
  }
}
setInterval(pollFeed, 20_000)

/* ------------------------------------------------------------------- tasks */
async function pageTasks(sub) {
  const scope = { '': 'mine', open: 'open', review: 'review', all: 'all' }[sub ?? ''] ?? 'mine'
  const tasks = await api(`/api/tasks?scope=${scope}`)
  const t = [
    ['/tasks', 'Mine', 'user'],
    ['/tasks/open', 'Open to take', 'search'],
  ]
  if (state.areas.manage) t.push(['/tasks/review', 'To review', 'eye'], ['/tasks/all', 'Everyone', 'users'])
  const none = { mine: 'No tasks for you yet.', open: 'No open tasks right now.', review: 'Nothing to review.', all: 'No tasks yet. Make the first one.' }[scope]
  const overdue = tasks.filter((x) => x.overdue).length
  const rows = tasks.map(taskRow)
  return `${head('Tasks', overdue ? `${overdue} overdue.` : '', state.areas.manage ? `<button class="btn pri" data-newtask>${ic('plus')}New task</button>` : '')}${tabs(t)}
  <div class="card"><div class="list">${rows.length ? rows.slice(0, 12).join('') + (rows.length > 12 ? `<div data-rest hidden class="list" style="border-top:1px solid var(--line)">${rows.slice(12).join('')}</div>` : '') : empty(none)}</div>${moreBtn(rows.length)}</div>`
}
document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-task]')
  if (t) return openTask(Number(t.dataset.task))
  if (e.target.closest('[data-newtask]')) return newTask()
})
async function openTask(id) {
  let t
  try {
    t = await api(`/api/tasks/${id}`)
  } catch (err) {
    return toast(err.message, { kind: 'critical' })
  }
  const [tl, ti] = TEMPLATE[t.template] ?? [t.template, 'circle-check']
  const mine = t.assigneeId === state.me.id
  const canProof = mine && (t.status === 'open' || t.status === 'rejected')
  const canReview = state.areas.manage && t.status === 'submitted'
  const isPost = t.template === 'forum_post'
  let text = ''
  if (t.textId && state.areas.posts) {
    const tx = (await api('/api/texts')).find((x) => x.id === t.textId)
    if (tx) text = `<div class="card" style="background:var(--bg-2)"><div class="row"><b>The approved text</b><span class="sp">${copyBtn(tx.body, 'Copy text')}</span></div><p class="post" style="max-height:none;margin-top:8px">${esc(tx.body)}</p></div>`
  }
  const body = `<div class="stack">
    <div class="row">${chip(t.status)}<span class="chip">${ic(ti)}${tl}</span>${pchip(t.product)}${t.site ? `<span class="chip">${ic('globe')}${esc(t.site)}</span>` : ''}${t.dueAt ? `<span class="chip ${t.overdue ? 'bad' : ''}">${ic('calendar')}Due ${fmtTime(t.dueAt)}</span>` : ''}</div>
    ${t.details ? `<p style="white-space:pre-wrap">${esc(t.details)}</p>` : ''}${text}
    ${t.rejectReason ? `<div class="note warn">${ic('circle-alert')}<div><b>Sent back.</b> ${esc(t.rejectReason)}</div></div>` : ''}
    ${t.proofUrl ? `<div><b>Proof</b><div class="copy"><a href="${esc(t.proofUrl)}" target="_blank" rel="noopener noreferrer">${esc(t.proofUrl)}</a></div>${t.proofNote ? `<p class="muted">${esc(t.proofNote)}</p>` : ''}${t.proofFile ? `<a href="${t.proofFile}" target="_blank" rel="noopener"><img src="${t.proofFile}" alt="Proof screenshot" style="max-width:100%;border-radius:8px;border:1px solid var(--line);margin-top:8px"></a>` : ''}</div>` : ''}
    ${canProof ? `<div class="form" id="proof"><label class="f">${isPost ? 'Posted at' : 'Proof link'}<input name="url" type="url" inputmode="url" placeholder="https://" required></label><label class="f">Screenshot, if it helps<input name="file" type="file" accept="image/png,image/jpeg,image/webp"><span class="hint">PNG, JPEG or WebP, 2 MB at most.</span></label><label class="f">Note<input name="note" maxlength="1000"></label></div>` : ''}
    ${canReview ? `<label class="f" id="why">Reason, if you send it back<input name="reason" maxlength="500"></label>` : ''}
    ${!t.assigneeId && t.status === 'open' ? `<p class="muted">Nobody has this task yet.</p>` : ''}
  </div>`
  const foot = [!t.assigneeId && t.status === 'open' ? `<button class="btn pri" data-do="take">${ic('plus')}Take this task</button>` : '', canProof ? `<button class="btn pri" data-do="proof">${ic('send')}Send for review</button>` : '', canReview ? `<button class="btn danger" data-do="reject">${ic('x')}Send back</button><button class="btn pri" data-do="approve">${ic('check')}Approve</button>` : ''].join('')
  const d = dialog(esc(t.title), body, foot)
  d.onclick = async (e) => {
    const b = e.target.closest('[data-do]')
    if (!b) return
    b.disabled = true
    if (b.dataset.do === 'take') await act(() => api(`/api/tasks/${id}/assign`, { assigneeId: state.me.id }), 'Task is yours', doneReload)
    if (b.dataset.do === 'approve') await act(() => api(`/api/tasks/${id}/decide`, { approve: true }), 'Approved', doneReload)
    if (b.dataset.do === 'reject') {
      const reason = $('#why input', d).value.trim()
      if (!reason) toast('Write the reason first, so the person knows what to fix.', { kind: 'warning' })
      else await act(() => api(`/api/tasks/${id}/decide`, { approve: false, reason }), 'Sent back', doneReload)
    }
    if (b.dataset.do === 'proof') {
      const f = formData($('#proof', d))
      const file = $('#proof input[type=file]', d).files[0]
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
      await act(() => api(`/api/tasks/${id}/proof`, { url: f.url, note: f.note, file: b64 }), 'Sent for review', doneReload)
    }
    b.disabled = false
  }
}
async function newTask() {
  const people = await api('/api/assignable')
  const d = dialog(
    'New task',
    `<div class="form" id="nt"><label class="f">Type<select name="template">${Object.entries(TEMPLATE).map(([k, [l]]) => `<option value="${k}">${l}</option>`).join('')}</select></label>
    <label class="f">Title<input name="title" maxlength="140" required></label>
    <div class="grid g2"><label class="f">Product${productSelect()}</label><label class="f">Site, if it is for one<input name="site" placeholder="example.com"></label></div>
    <div class="grid g2"><label class="f">Who<select name="assigneeId"><option value="">Open to take</option>${people.map((p) => `<option value="${p.id}">${esc(p.name || p.email)} (${ROLE[p.role]})</option>`).join('')}</select></label><label class="f">Due${dueInput()}</label></div>
    <label class="f">Details<textarea name="details" maxlength="4000"></textarea></label></div>`,
    `<button class="btn pri" data-do="make">${ic('plus')}Make task</button>`,
  )
  d.onclick = async (e) => {
    if (!e.target.closest('[data-do=make]')) return
    const f = formData($('#nt', d))
    await act(() => api('/api/tasks', { ...f, dueAt: dueTs(f.due) }), 'Task made', doneReload)
  }
}

/* ---------------------------------------------------------------- listings */
async function pageListings() {
  const sel = new URLSearchParams(location.search).get('product') ?? ''
  const all = await api('/api/listings')
  const list = sel ? all.filter((l) => l.product === sel) : all
  const prods = [...new Set(all.map((l) => l.product))]
  const meters = prods.map((p) => {
    const mine = all.filter((l) => l.product === p)
    const live = mine.filter((l) => l.status === 'live').length
    return `<a class="card" href="/listings?product=${p}" data-link style="text-decoration:none;color:inherit"><div class="row">${pchip(p)}<span class="sp mono">${live} / ${mine.length}</span></div><div class="meter" style="margin-top:10px" role="img" aria-label="${live} of ${mine.length} listed"><i style="width:${mine.length ? (live / mine.length) * 100 : 0}%"></i></div></a>`
  })
  const rows = list.map((l) => `<tr><td>${l.submitUrl ? `<a href="${esc(l.submitUrl)}" target="_blank" rel="noopener noreferrer">${esc(l.siteName)}</a>` : esc(l.siteName)}<div class="muted" style="font-size:12px">${esc(l.site)}</div></td><td>${pchip(l.product)}</td><td>${chip(l.status)}</td><td style="text-align:right">${l.status === 'todo' || l.status === 'rejected' ? `<button class="btn sm" data-claim="${l.id}">${ic('plus')}Take it</button>` : l.liveUrl ? `<a class="btn sm" href="${esc(l.liveUrl)}" target="_blank" rel="noopener noreferrer">${ic('external-link')}Open</a>` : ''}</td></tr>`)
  return `${head('Listings', 'One listing per site and product. A site someone has is locked for everyone else.', state.areas.manage ? `<button class="btn" data-addlistings>${ic('plus')}Add sites</button>` : '')}
  <div class="stack">${meters.length ? `<div class="grid g4">${meters.join('')}</div>` : ''}
  <div class="card"><div class="row" style="margin-bottom:8px"><h2>${ic('globe')}${sel ? esc(product(sel).name) : 'All products'}</h2>${sel ? `<a class="btn sm sp" href="/listings" data-link>${ic('x')}Show all</a>` : ''}</div>
  ${rows.length ? `<div class="scroll"><table><thead><tr><th>Site</th><th>Product</th><th>Status</th><th></th></tr></thead>${body12(rows)}</table></div>${moreBtn(rows.length)}` : empty('No listing sites yet.', state.areas.manage ? `<button class="btn sm" data-addlistings>${ic('plus')}Add sites</button>` : '')}</div></div>`
}
document.addEventListener('click', (e) => {
  const c = e.target.closest('[data-claim]')
  if (c) return act(() => api(`/api/listings/${c.dataset.claim}/claim`, {}), 'It is yours. The task is in Tasks.', render)
  if (e.target.closest('[data-addlistings]')) {
    const d = dialog('Add sites', `<div class="form" id="al"><label class="f">Product${productSelect()}</label><label class="f">Sites, one per line<textarea name="sites" placeholder="producthunt.com&#10;https://alternativeto.net/submit"></textarea></label></div>`, `<button class="btn pri" data-do="add">${ic('plus')}Add</button>`)
    d.onclick = async (ev) => {
      if (!ev.target.closest('[data-do=add]')) return
      const f = formData($('#al', d))
      const rows = f.sites.split('\n').map((s) => s.trim()).filter(Boolean).map((s) => ({ product: f.product, site: s, submitUrl: s.includes('/') ? s : null, source: 'added by hand' }))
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
  return `${head('Forum posts', 'Approved texts only. One text goes on one site once.')}<div class="stack">${productFilter('/posts', [...new Set(all.map((t) => t.product))], sel)}<div class="grid g2">${cards.length ? cards.join('') : `<div class="card" style="grid-column:1/-1">${empty('No approved texts yet. The owner adds them from the marketing folder.')}</div>`}</div></div>`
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
async function pageShare() {
  const { links, assets, clicks30 } = await api('/api/share')
  const sel = new URLSearchParams(location.search).get('product') ?? ''
  const linkRows = links.map((l) => `<tr><td>${pchip(l.product)}</td><td><div class="copy"><code>${esc(l.link)}</code></div></td><td class="num">${l.clicks}</td><td class="num">${l.signupsConnected ? `${l.verified} / ${l.signups}` : '<span class="muted" title="This product does not report sign-ups to the portal yet">not connected</span>'}</td><td style="text-align:right">${copyBtn(l.link, 'Copy link')}</td></tr>`)
  const shown = sel ? assets.filter((a) => a.product === sel) : assets
  const kinds = { post: ['Posts', 'message-circle'], banner: ['Banners', 'image'], video: ['Videos', 'film'] }
  const blocks = Object.entries(kinds).map(([k, [label, icon]]) => {
    const items = shown.filter((a) => a.kind === k)
    const inner = items.length ? items.slice(0, 6).map((a) => `<div class="item"><span class="ic">${ic(icon)}</span><span><span class="t">${esc(a.title)}</span><span class="s">${pmark(a.product)}${esc(product(a.product).name)}</span>${a.body ? `<p class="post" style="margin-top:6px">${esc(a.body)}</p>` : ''}</span>${a.kind === 'post' ? copyBtn(a.body ?? '', 'Copy') : a.file ? `<a class="btn sm" href="${esc(a.file)}" download>${ic('download')}Download</a>` : ''}</div>`).join('') : `<p class="muted" style="padding:8px 4px">No ${label.toLowerCase()} yet.</p>`
    return `<div class="card"><h2>${ic(icon)}${label}</h2><div class="list">${inner}</div></div>`
  })
  return `${head('Share kit', 'Your own link for each product, and what to post with it.')}
  <div class="stack"><div class="grid split"><div class="card"><h2>${ic('link')}Your links</h2><div class="scroll"><table><thead><tr><th>Product</th><th>Link</th><th class="num">Clicks</th><th class="num">Sign-ups, verified / all</th><th></th></tr></thead>${body12(linkRows)}</table></div>${moreBtn(linkRows.length)}</div>
  <div class="card">${chart('c-clicks', 'Clicks on your links, 30 days', clicks30, { kind: 'area' })}</div></div>
  ${productFilter('/share', [...new Set(assets.map((a) => a.product))], sel)}
  <div class="grid g3">${blocks.join('')}</div></div>`
}

/* ------------------------------------------------------------------ points */
async function pagePoints() {
  const p = await api('/api/points')
  const b = p.balance
  const pct = b.minPayoutCents ? Math.min(100, (b.availableCents / b.minPayoutCents) * 100) : 0
  const KIND = { signup: 'Verified sign-up', post: 'Approved post', listing: 'Approved listing', adjust: 'Adjustment', payout: 'Payout asked for', payout_return: 'Points returned' }
  const ledger = p.ledger.map((r) => `<tr><td>${fmtDay(r.ts)}</td><td>${KIND[r.kind]}${r.note ? ` <span class="muted">(${esc(r.note)})</span>` : ''}</td><td class="num" style="color:${r.points < 0 ? 'var(--bad)' : 'inherit'}">${r.points > 0 ? '+' : ''}${r.points}</td></tr>`)
  const pays = p.payouts.map((r) => `<tr><td>${fmtDay(r.requestedAt)}</td><td class="num">${usd(r.cents)}</td><td>${chip(r.status)}${r.reason ? `<div class="muted" style="font-size:12px">${esc(r.reason)}</div>` : ''}</td><td>${r.txHash ? `<a href="https://basescan.org/tx/${r.txHash}" target="_blank" rel="noopener noreferrer" class="mono">${short(r.txHash)}</a>` : ''}</td></tr>`)
  const noRate = !(b.rate > 0)
  const soon = !p.payoutsOpen
  return `${head('Points and payouts', 'Points come from verified sign-ups and approved posts or listings. Payouts are USDC on Base.')}
  <div class="stack"><div class="grid g3">
    <div class="card stack"><h2>${ic('coins')}Your points</h2><div class="big">${b.total.toLocaleString('en-US')}</div><div class="row"><span class="chip warn">${ic('clock')}${b.onHold} on hold, ${b.holdDays} days</span><span class="chip good">${ic('check')}${b.available} ready</span></div></div>
    <div class="card stack"><h2>${ic('wallet')}Ready to pay out</h2>${soon ? `<span class="chip warn" style="justify-self:start">${ic('clock')}Payouts open soon</span><p class="hint">Your points keep counting. Payouts open once the Gully Labs marketing Safe is live and the ambassador terms are final.</p>` : ''}${noRate ? `<div class="big muted">Not set</div><p class="hint">The owner has not set a points rate yet. Your points keep counting.</p>` : `<div class="big">${usd(b.availableCents)}</div><div class="meter" role="img" aria-label="${Math.round(pct)}% of the minimum payout"><i style="width:${pct}%"></i></div><p class="hint">Minimum payout ${usd(b.minPayoutCents)}. One point is $${b.rate}.</p>`}<button class="btn pri" data-payout ${soon || noRate || b.availableCents < b.minPayoutCents || !p.walletVerified ? 'disabled' : ''}>${ic('send')}${soon ? 'Payouts open soon' : 'Ask for payout'}</button></div>
    <div class="card stack"><h2>${ic('shield-check')}Your wallet</h2>${p.walletVerified ? `<div class="copy"><code>${esc(p.wallet)}</code></div><span class="chip good" style="justify-self:start">${ic('badge-check')}Verified with Oriden</span>` : `<p class="hint">No wallet yet. Add one to your Oriden account, then sign in here again.</p><a class="btn" href="https://oriden.xyz" target="_blank" rel="noopener noreferrer">${ic('external-link')}Open Oriden</a>`}<a href="/terms" data-link class="hint row" style="gap:6px">${ic('book-open')}Ambassador terms</a></div>
  </div>
  <div class="grid g2"><div class="card"><h2>${ic('receipt')}Points history</h2>${ledger.length ? `<div class="scroll"><table><thead><tr><th>Day</th><th>What</th><th class="num">Points</th></tr></thead>${body12(ledger)}</table></div>${moreBtn(ledger.length)}` : empty('No points yet. Share a link or take a post task.', `<a class="btn sm" href="/share" data-link>${ic('share-2')}Open share kit</a>`)}</div>
  <div class="card"><h2>${ic('wallet')}Payout history</h2>${pays.length ? `<div class="scroll"><table><thead><tr><th>Asked</th><th class="num">Amount</th><th>Status</th><th>Transaction</th></tr></thead>${body12(pays)}</table></div>${moreBtn(pays.length)}` : empty('No payouts yet.')}</div></div></div>`
}
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-payout]')) act(() => api('/api/payouts/request', {}), (o) => `Payout of ${usd(o.cents)} asked for. The owner approves payouts weekly.`, render)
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
  return `${head('SEO', 'Keywords per product, with the position you last saw.', `<button class="btn pri" data-seoadd="keyword">${ic('plus')}Add a keyword</button>`)}${t}
  <div class="stack"><div class="grid g4">${stat('Keywords', d.keywords.length, null, 'full')}${stat('In the top 10', top, null, 'full')}${stat('Page fixes open', d.fixes.filter((f) => f.status === 'open').length, null, 'full')}${stat('Backlinks live', d.backlinks.filter((b) => b.status === 'live').length, null, 'full')}</div>
  <div class="card">${rows.length ? `<div class="scroll"><table><thead><tr><th>Product</th><th>Keyword</th><th class="num">Position</th><th class="num">Searches a month</th><th>Trend, up is better</th><th></th></tr></thead>${body12(rows)}</table></div>${moreBtn(rows.length)}` : empty('No keywords yet.')}</div></div>`
}
// A small trend line for a table cell (the kit's 2 px line on the first chart slot).
function spark(vals) {
  const lo = Math.min(...vals)
  const hi = Math.max(...vals)
  const pts = vals.map((v, i) => `${(i / (vals.length - 1)) * 116 + 2},${22 - ((v - lo) / (hi - lo || 1)) * 20}`).join(' ')
  return `<svg viewBox="0 0 120 24" width="120" height="24" role="img" aria-label="Position trend"><polyline points="${pts}" fill="none" stroke="var(--gl-series-1)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`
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
  <div class="stack"><div class="grid g4">${stat('Tasks approved', total(d.team.done30), d.team.done30, 'full live')}${stat('Link clicks', total(d.team.clicks30), d.team.clicks30, 'full live')}${stat('Verified sign-ups', total(d.team.signups30), d.team.signups30, 'full live')}${stat('Paid out', total(d.team.paid30), d.team.paid30, 'unit="usd" live')}</div>
  <div class="grid g2"><div class="card">${chart('c-tdone', 'Tasks approved, 30 days', d.team.done30)}</div><div class="card">${chart('c-tsign', 'Verified sign-ups, 30 days', d.team.signups30, { kind: 'area' })}</div></div>
  <div class="card"><h2>${ic('users')}The team</h2><div class="scroll"><table><thead><tr><th>Person</th><th>Role</th><th>Status</th><th class="num">Open tasks</th><th class="num">Done</th><th class="num">Clicks</th><th class="num">Sign-ups</th><th class="num">Points</th><th class="num">Paid</th></tr></thead>${body12(rows)}</table></div>${moreBtn(rows.length)}</div></div>`
}
async function pagePerson(id) {
  const d = await api(`/api/people/${id}`)
  const p = d.person
  const tasks = d.tasks.map(taskRow)
  const signs = d.signups.map((s) => `<tr><td>${fmtDay(s.ts)}</td><td>${pchip(s.product)}</td><td>${s.status === 'rejected' ? chip('failed', 'Not counted') : chip(s.status)}</td><td class="muted">${esc(s.reason ?? '')}</td></tr>`)
  const pays = d.payouts.map((r) => `<tr><td>${fmtDay(r.requestedAt)}</td><td class="num">${usd(r.cents)}</td><td>${chip(r.status)}</td><td>${r.txHash ? `<a class="mono" href="https://basescan.org/tx/${r.txHash}" target="_blank" rel="noopener noreferrer">${short(r.txHash)}</a>` : ''}</td></tr>`)
  const actions = p.role === 'owner' ? '' : `<select data-role="${p.id}" aria-label="Role" style="width:auto">${['staff', 'seo', 'ambassador', 'lead'].map((r) => `<option value="${r}" ${p.role === r ? 'selected' : ''}>${ROLE[r]}</option>`).join('')}</select>${p.status === 'removed' ? '' : `<button class="btn danger" data-remove="${p.id}">${ic('x')}Remove and sign out</button>`}`
  return `<a href="/people" data-link class="row muted" style="text-decoration:none;margin-bottom:8px;min-height:44px">${ic('arrow-left')}People</a>${head(esc(p.name || p.email), `${esc(p.email)}. ${ROLE[p.role]}. ${d.sessions} open ${d.sessions === 1 ? 'session' : 'sessions'}.`, actions)}
  <div class="stack"><div class="row">${chip(p.status)}${p.walletVerified ? `<span class="chip good">${ic('badge-check')}Wallet ${short(p.wallet)}</span>` : `<span class="chip">${ic('wallet')}No wallet</span>`}<span class="chip">${ic('calendar')}Added ${fmtDay(p.invitedAt)}</span></div>
  <div class="grid g4">${stat('Tasks approved', total(d.done30), d.done30, 'full')}${stat('Link clicks', total(d.clicks30), d.clicks30, 'full')}${stat('Verified sign-ups', total(d.signups30), d.signups30, 'full')}${stat('Points', d.balance.total, d.points30, 'full')}</div>
  <div class="grid g2"><div class="card">${chart('c-pd', 'Tasks approved, 30 days', d.done30)}</div><div class="card">${chart('c-pc', 'Link clicks, 30 days', d.clicks30, { kind: 'area' })}</div></div>
  <div class="grid g2"><div class="card"><h2>${ic('circle-check')}Tasks</h2><div class="list">${tasks.length ? tasks.slice(0, 8).join('') : empty('No tasks yet.')}</div></div>
  <div class="stack"><div class="card"><h2>${ic('log-in')}Sign-ups</h2>${signs.length ? `<div class="scroll"><table>${body12(signs, 8)}</table></div>${moreBtn(signs.length, 8)}` : '<p class="muted">None yet.</p>'}</div><div class="card"><h2>${ic('wallet')}Payouts</h2>${pays.length ? `<div class="scroll"><table>${body12(pays, 8)}</table></div>` : '<p class="muted">None yet.</p>'}</div></div></div></div>`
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

/* ----------------------------------------------------------------- payouts */
async function pagePayouts() {
  const [d, s] = await Promise.all([api('/api/payouts'), api('/api/settings')])
  const waiting = d.payouts.filter((p) => p.status === 'requested')
  const toPay = d.payouts.filter((p) => p.status === 'approved' || p.status === 'sent')
  const done = d.payouts.filter((p) => ['paid', 'rejected', 'failed'].includes(p.status))
  const safe = s.settings.marketing_safe
  const open = s.settings.payouts_open === 1
  const notes = [
    !open ? `<div class="note warn">${ic('clock')}<div><b>Payouts open soon.</b> They stay off until the marketing Safe exists on Base and counsel signs the ambassador terms. Switch them on in <a href="/settings" data-link>Settings</a>.</div></div>` : '',
    !safe ? `<div class="note warn">${ic('circle-alert')}<div><b>No marketing Safe yet.</b> Create the Gully Labs marketing Safe on Base, then paste its address in <a href="/settings" data-link>Settings</a>. Nothing can be approved before that.</div></div>` : '',
    !s.connections.tendra ? `<div class="note warn">${ic('circle-alert')}<div><b>Tendra payouts: not connected.</b> An approved batch gives you a Safe file to sign yourself.</div></div>` : '',
    !s.connections.base ? `<div class="note warn">${ic('circle-alert')}<div><b>Base: not connected.</b> A payout cannot be marked paid until the server can read Base.</div></div>` : '',
  ].join('')
  const wRows = waiting.map((p) => `<tr><td><input type="checkbox" data-pick="${p.id}" data-cents="${p.cents}" aria-label="Pick ${esc(p.member)}"></td><td>${esc(p.member)}</td><td class="num">${p.points}</td><td class="num">${usd(p.cents)}</td><td class="mono">${short(p.wallet)}</td><td>${fmtDay(p.requestedAt)}</td><td style="text-align:right"><button class="btn sm danger" data-preject="${p.id}">${ic('x')}Turn down</button></td></tr>`)
  const pRows = toPay.map((p) => `<tr><td>${esc(p.member)}</td><td class="num">${usd(p.cents)}</td><td><div class="copy"><code>${esc(p.wallet)}</code></div></td><td>${chip(p.status === 'approved' ? 'ready' : p.status, p.status === 'approved' ? 'Ready to sign' : undefined)}</td><td><div class="row" style="justify-content:flex-end;flex-wrap:nowrap"><button class="btn sm" data-ppaid="${p.id}">${ic('check')}Mark paid</button><button class="btn sm danger" data-pfail="${p.id}">${ic('x')}Failed</button></div></td></tr>`)
  const dRows = done.map((p) => `<tr><td>${esc(p.member)}</td><td class="num">${usd(p.cents)}</td><td>${chip(p.status)}</td><td>${p.txHash ? `<a class="mono" href="https://basescan.org/tx/${p.txHash}" target="_blank" rel="noopener noreferrer">${short(p.txHash)}</a>` : esc(p.reason ?? '')}</td><td>${fmtDay(p.paidAt ?? p.requestedAt)}</td></tr>`)
  const bRows = d.batches.map((b) => `<tr><td class="mono">#${b.id}</td><td>${fmtDay(b.createdAt)}</td><td class="num">${usd(b.totalCents)}</td><td>${chip(b.status === 'approved' ? 'ready' : b.status, b.status === 'approved' ? 'Ready to sign' : undefined)}</td><td style="text-align:right"><a class="btn sm" href="/api/batches/${b.id}/safe.json" download="gully-labs-payout-batch-${b.id}.json">${ic('download')}Safe file</a></td></tr>`)
  const paidSeries = {}
  for (const p of done.filter((x) => x.status === 'paid')) paidSeries[laDay(p.paidAt)] = (paidSeries[laDay(p.paidAt)] ?? 0) + p.cents / 100
  return `${head('Payouts', 'Pick the requests, approve them as one batch, sign in the marketing Safe.')}
  <div class="stack">${notes}
  <div class="grid g4">${stat('Waiting', waiting.length, null, 'full')}${stat('Waiting, total', waiting.reduce((a, p) => a + p.cents, 0) / 100, null, 'unit="usd"')}${stat('To sign', toPay.length, null, 'full')}${stat('Paid, all time', done.filter((p) => p.status === 'paid').reduce((a, p) => a + p.cents, 0) / 100, null, 'unit="usd"')}</div>
  <div class="card"><div class="row" style="margin-bottom:8px"><h2>${ic('clock')}Waiting for you</h2><span class="sp row"><span class="mono" id="picksum">$0.00</span><button class="btn pri" data-batch ${safe && open ? '' : 'disabled'}>${ic('check')}Approve batch</button></span></div>${wRows.length ? `<div class="scroll"><table><thead><tr><th></th><th>Person</th><th class="num">Points</th><th class="num">Amount</th><th>Wallet</th><th>Asked</th><th></th></tr></thead>${body12(wRows, 50)}</table></div>` : empty('No payout requests waiting.')}</div>
  ${pRows.length ? `<div class="card"><h2>${ic('send')}Approved, to pay</h2><div class="scroll"><table><thead><tr><th>Person</th><th class="num">USDC</th><th>Wallet</th><th>Status</th><th></th></tr></thead>${body12(pRows, 50)}</table></div></div>` : ''}
  <div class="card">${chart('c-paid', 'Paid out, 30 days', days30(paidSeries), { unit: 'usd' })}</div>
  <div class="grid g2"><div class="card"><h2>${ic('layers')}Batches</h2>${bRows.length ? `<div class="scroll"><table>${body12(bRows, 8)}</table></div>${moreBtn(bRows.length, 8)}` : '<p class="muted">No batches yet.</p>'}</div>
  <div class="card"><h2>${ic('receipt')}History</h2>${dRows.length ? `<div class="scroll"><table>${body12(dRows, 8)}</table></div>${moreBtn(dRows.length, 8)}` : '<p class="muted">Nothing paid yet.</p>'}</div></div></div>`
}
document.addEventListener('change', (e) => {
  if (!e.target.closest('[data-pick]')) return
  $('#picksum').textContent = usd($$('[data-pick]:checked').reduce((a, c) => a + Number(c.dataset.cents), 0))
})
function ask(title, label, okLabel, fn) {
  const d = dialog(title, `<div class="form"><label class="f">${label}<input name="v" required></label></div>`, `<button class="btn pri" data-do="ok">${ic('check')}${okLabel}</button>`)
  d.onclick = (e) => {
    if (e.target.closest('[data-do=ok]')) fn($('input[name=v]', d).value.trim())
  }
}
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-batch]')) {
    const ids = $$('[data-pick]:checked').map((c) => Number(c.dataset.pick))
    if (!ids.length) return toast('Tick the requests to pay first.', { kind: 'warning' })
    return act(() => api('/api/payouts/batch', { ids }), (b) => `Batch #${b.id} approved, ${usd(b.totalCents)}. Download the Safe file and sign it.`, render)
  }
  const rj = e.target.closest('[data-preject]')
  if (rj) return ask('Turn down this request', 'Reason (the member sees it)', 'Turn down', (v) => act(() => api(`/api/payouts/${rj.dataset.preject}/reject`, { reason: v }), 'Turned down. The points are back with the member.', doneReload))
  const pd = e.target.closest('[data-ppaid]')
  if (pd) return ask('Mark paid', 'Transaction hash on Base', 'Check on Base and mark paid', (v) => act(() => api(`/api/payouts/${pd.dataset.ppaid}/paid`, { txHash: v }), (o) => `Paid. ${o.receipt ? 'Receipt emailed.' : 'Receipt email is not connected.'}`, doneReload))
  const fl = e.target.closest('[data-pfail]')
  if (fl) return ask('Payment failed', 'What happened', 'Mark failed', (v) => act(() => api(`/api/payouts/${fl.dataset.pfail}/failed`, { reason: v }), 'Marked failed. The points are back with the member.', doneReload))
})

/* ---------------------------------------------------------------- settings */
async function pageSettings() {
  const { settings: s, connections: c, eventKeys } = await api('/api/settings')
  const num = (k, label, hint, step = '1') => `<label class="f">${label}<input name="${k}" type="number" step="${step}" min="0" value="${s[k]}">${hint ? `<span class="hint">${hint}</span>` : ''}</label>`
  const conn = (ok, label, off, icon) => `<div class="item"><span class="ic">${ic(icon)}</span><span><span class="t">${label}</span>${ok ? '' : `<span class="s">${off}</span>`}</span>${ok ? chip('active', 'Connected') : chip('failed', 'Not connected')}</div>`
  const keys = state.products.filter((p) => p.url).map((p) => `<tr><td>${pchip(p.id)}</td><td>${eventKeys.includes(p.id) ? chip('active', 'Reports sign-ups') : chip('invited', 'Not connected')}</td><td style="text-align:right"><button class="btn sm" data-ekey="${p.id}">${ic('key')}${eventKeys.includes(p.id) ? 'New key' : 'Make key'}</button></td></tr>`)
  return `${head('Settings', 'Points, limits and the Safe that pays.')}
  <div class="grid g2"><div class="card"><h2>${ic('coins')}Points and payouts</h2><div class="form" id="set">
    ${num('rate_usd_per_point', 'One point in USD', '0 means points cannot be paid out yet.', '0.001')}
    <div class="grid g2">${num('min_payout_usd', 'Minimum payout, USD', '', '0.01')}${num('hold_days', 'Hold, days', '14 at least.')}</div>
    <div class="grid g3">${num('points_signup', 'Points, verified sign-up')}${num('points_post', 'Points, approved post')}${num('points_listing', 'Points, approved listing')}</div>
    <div class="grid g2">${num('cap_points_day', 'Most points a person a day')}${num('cap_points_month', 'Most points a person a month')}</div>
    <div class="grid g2">${num('cap_payout_month_usd', 'Most USD a person a month', '', '0.01')}${num('cap_batch_usd', 'Most USD in one batch', '', '0.01')}</div>
    <label class="f">Gully Labs marketing Safe, on Base<input name="marketing_safe" value="${esc(s.marketing_safe)}" placeholder="0x…" class="mono"><span class="hint">Payouts come only from this Safe. Another product's Safe is refused.</span></label>
    <label class="f">Counsel signed the ambassador terms<select name="terms_counsel_ok"><option value="0" ${s.terms_counsel_ok === 1 ? '' : 'selected'}>Not yet</option><option value="1" ${s.terms_counsel_ok === 1 ? 'selected' : ''}>Yes, signed</option></select></label>
    <button class="btn pri" data-savesettings>${ic('check')}Save settings</button></div></div>
  <div class="stack"><div class="card stack"><h2>${ic('lock')}Payout switch</h2><div class="row">${s.payouts_open === 1 ? chip('active', 'Payouts open') : chip('invited', 'Payouts open soon')}</div><p class="hint">Opens only when the marketing Safe is set, Base shows it as created, and counsel has signed. Predicted Safe address (not created yet): <code class="mono">0xCf59D67205ccCb93ac15F9B15074b15E64a2952B</code></p><button class="btn ${s.payouts_open === 1 ? 'danger' : 'pri'}" data-popen="${s.payouts_open === 1 ? 0 : 1}">${ic(s.payouts_open === 1 ? 'x' : 'check')}${s.payouts_open === 1 ? 'Close payouts' : 'Open payouts'}</button></div>
  <div class="card stack"><h2>${ic('mail')}Email key (Resend)</h2><p class="hint">Paste the Resend key for the gullylabs.xyz sender. It is stored on the server and never shown again.</p><div class="row">${c.resend ? chip('active', 'Key set') : chip('invited', 'No key')}</div><div class="form" id="mk"><label class="f">New key<input name="key" type="password" autocomplete="off" spellcheck="false" placeholder="re_…" class="mono"></label></div><div class="row"><button class="btn pri" data-mailkey>${ic('key')}Save key</button>${c.resend ? `<button class="btn danger" data-mailkeyclear>${ic('x')}Remove key</button>` : ''}</div></div>
  <div class="card"><h2>${ic('activity')}Connections</h2><div class="list">${conn(c.oriden, 'Oriden sign-in', 'Sign-in is not set up', 'fingerprint')}${conn(c.tendra, 'Tendra payouts', 'Batches give a Safe file to sign by hand', 'wallet')}${conn(c.base, 'Base, to check payments', 'Payouts cannot be marked paid', 'link')}${conn(c.resend, 'Email, invites and receipts', 'No emails are sent', 'mail')}</div></div>
  <div class="card"><h2>${ic('log-in')}Sign-up reports</h2><p class="hint" style="margin-bottom:8px">Each product sends its sign-ups with its own key.</p><div class="scroll"><table>${body12(keys, 12)}</table></div>${moreBtn(keys.length)}</div></div></div>`
}
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-savesettings]')) return act(() => api('/api/settings', formData($('#set'))), 'Settings saved', render)
  const po = e.target.closest('[data-popen]')
  if (po) return act(() => api('/api/payouts/open', { open: po.dataset.popen === '1' }), po.dataset.popen === '1' ? 'Payouts are open' : 'Payouts are closed', render)
  if (e.target.closest('[data-mailkey]')) {
    const inp = $('#mk input[name=key]')
    const v = inp.value.trim()
    inp.value = ''
    return act(() => api('/api/settings/mail-key', { key: v }), 'Email key saved', render)
  }
  if (e.target.closest('[data-mailkeyclear]')) return act(() => api('/api/settings/mail-key', { clear: true }), 'Email key removed', render)
  const k = e.target.closest('[data-ekey]')
  if (k) act(() => api('/api/eventkeys', { product: k.dataset.ekey }), null, (o) => dialog('Sign-up key', `<p>This key is shown once. Give it to the ${esc(product(o.product).name)} server (header <code>x-team-event-key</code>).</p><div class="copy" style="margin-top:12px"><code>${esc(o.key)}</code></div>`, copyBtn(o.key, 'Copy key')).addEventListener('close', render, { once: true }))
})

/* ------------------------------------------------------------ audit, terms */
async function pageAudit() {
  const rows = (await api('/api/audit')).map((r) => `<tr><td class="mono" style="white-space:nowrap">${fmtTime(r.ts)}</td><td>${esc(r.actor)}</td><td><span class="chip">${esc(r.action)}</span></td><td class="mono">${esc(r.target ?? '')}</td><td class="muted" style="font-size:12px">${esc(r.detail ? JSON.stringify(r.detail) : '')}</td></tr>`)
  return `${head('Audit log', 'Every change, who made it and when.')}<div class="card">${rows.length ? `<div class="scroll"><table><thead><tr><th>When</th><th>Who</th><th>What</th><th>On</th><th>Details</th></tr></thead>${body12(rows)}</table></div>${moreBtn(rows.length)}` : empty('Nothing logged yet.')}</div>`
}
async function pageTerms() {
  const html = await (await fetch('/terms.html')).text()
  return `${head('Ambassador terms', '')}<div class="note warn" style="margin-bottom:16px">${ic('circle-alert')}<div><b>Draft: needs counsel.</b> These terms are not final and bind nobody until counsel signs off.</div></div><div class="card terms" style="max-width:76ch">${html}</div>`
}

/* ------------------------------------------------------------------ router */
const PAGES = { '': ['home', pageHome], tasks: ['tasks', pageTasks], listings: ['listings', pageListings], posts: ['posts', pagePosts], share: ['share', pageShare], points: ['points', pagePoints], seo: ['seo', pageSeo], people: ['people', pagePeople], payouts: ['payouts', pagePayouts], settings: ['settings', pageSettings], audit: ['audit', pageAudit], terms: ['home', pageTerms] }
let renderSeq = 0
async function render() {
  const seq = ++renderSeq
  const [, seg = '', sub] = location.pathname.split('/')
  const page = PAGES[seg]
  const root = $('#root')
  if (!page || !state.areas[page[0]]) {
    root.innerHTML = frame(`${head('Not here', '')}<div class="card">${empty('This page does not exist, or your role does not open it.', `<a class="btn sm" href="/" data-link>${ic('house')}Home</a>`)}</div>`)
    return
  }
  let inner
  try {
    inner = await page[1](sub)
  } catch (e) {
    if (e.message === 'signed out') return
    inner = `${head('Something broke', '')}<div class="card">${empty(esc(e.message), `<a class="btn sm" href="${esc(location.pathname)}">${ic('refresh-cw')}Try again</a>`)}</div>`
  }
  if (seq !== renderSeq) return
  root.innerHTML = frame(inner)
  document.title = `${$('h1', root)?.textContent ?? 'Team'} | Gully Labs team`
}

async function boot() {
  if (location.pathname === '/signin') return
  try {
    const me = await api('/api/me')
    Object.assign(state, { me: me.member, csrf: me.csrf, areas: me.areas, products: me.products })
  } catch {
    return
  }
  await render()
  pollFeed()
}
boot()

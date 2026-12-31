// Articles, browser side: our own articles on Medium, Hashnode, DEV, Substack, LinkedIn and Tumblr. One task an article,
// one row a site, steps to tick, a button for each thing to copy, and the check of the post. Rules: server/articles.mjs.
let x, esc, ic, api, act, $, state
export function setup(o) {
  x = o
  ;({ esc, ic, api, act, $, state } = o)
  document.addEventListener('click', onClick)
  document.addEventListener('change', onChange)
  document.addEventListener('submit', onSubmit)
}
const nOf = (n, one, many) => `${n} ${n === 1 ? one : many}`
const STATE = {
  open: ['Open to take', 'acc', 'play'], taken: ['Being posted', '', 'user'], sent: ['In review', 'warn', 'clock'], done: ['Done', 'good', 'check'],
  repair: ['Needs a repair', 'bad', 'circle-alert'], waits: ['Our page first', '', 'clock'], notready: ['Not ready yet', '', 'image'], noaccount: ['No accounts yet', 'warn', 'user'],
}
const ROW = { live: ['Checked', 'good', 'check'], hand: ['Confirmed by hand', 'good', 'eye'], wrong: ['Not right yet', 'bad', 'circle-alert'], unread: ['Lead checks', 'warn', 'eye'] }
const chip = ([l, k, i]) => `<span class="chip ${k}">${ic(i)}${l}</span>`
const file = (f) => `/files/library/${f.split('/').map(encodeURIComponent).join('/')}`
// the official mark for each theme (CSS shows one)
const mark = (s) => (['dark', 'light'].map((t) => `<img class="smark wm wm-${t} wm-${s.id}" src="/writingmark/${s.id}?t=${t}" alt="" width="28" height="28" loading="lazy">`).join(''))
// a blog that gives only the day (midnight UTC) means that day everywhere
const day = (t) => (t % 86_400_000 === 0 ? new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' }).format(t) : x.fmtDay(t))
// what an article that is not ready still waits for
const NEEDS = { both: 'Needs text and banner', banner: 'Needs a banner', review: 'Needs a review', text: 'Needs new text', fix: 'Needs a correction' }
const stateChip = (a) => chip(a.needs ? [NEEDS[a.needs], '', 'image'] : STATE[a.state])
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches
const good = (s) => s === 'live' || s === 'hand'

let cur = null // the article page as the server last answered it
const openRows = new Set()

/* ------------------------------------------------------------------ the list */
const TABS = { open: ['To do', 'circle-check', (a) => ['open', 'taken', 'sent', 'repair'].includes(a.state)], next: ['Later', 'clock', (a) => a.state === 'waits' || a.state === 'notready'], done: ['Done', 'check', (a) => a.state === 'done'], all: ['All', 'layers', () => true], accounts: ['Accounts', 'users', () => false] }
/** One small mark a site: filled when the post is up, ringed when there is an account, crossed out when there is none. */
const marks = (a, sites) => `<span class="ar-marks" role="img" aria-label="${esc(a.sites.map((s) => `${sites.find((y) => y.id === s.id).name}: ${good(s.state) ? 'posted' : s.has ? 'not posted' : 'no account'}`).join(', '))}">${a.sites.map((s) => `<span class="ar-m ${good(s.state) ? 'on' : s.has ? '' : 'none'}">${mark(sites.find((y) => y.id === s.id))}</span>`).join('')}</span>`
const rowOf = (a, d) => `<a class="ar-row" href="/articles/${a.id}" data-link>${a.picture ? `<img class="ar-thumb" src="${file(a.picture)}" alt="" width="96" height="54" loading="lazy">` : `<span class="ar-thumb none">${x.pmark(a.product)}</span>`}
  <span class="ar-t"><b>${esc(a.title)}</b><small>${esc(x.product(a.product).name)}, ${day(a.publishedAt)}${a.assignee ? `, ${esc(a.assignee)}` : ''}</small></span>
  ${marks(a, d.sites)}<span class="ar-s">${a.state === 'waits' ? chip([`Opens ${x.fmtDay(a.opensAt)}`, '', 'clock']) : stateChip(a)}</span></a>`

function accountsTab(d) {
  // one site at a time: only the first account that is missing shows its steps
  const owner = state.me.role === 'owner'
  const names = Object.keys(d.accounts).sort((a, b) => x.product(a).name.localeCompare(x.product(b).name))
  return `<div class="stack">${names.map((p) => {
    const acc = d.accounts[p]
    const next = acc.find((a) => !a.url)?.site
    const made = acc.filter((a) => a.url).length
    return `<section class="card"><h2>${x.pmark(p)}${esc(x.product(p).name)}<span class="chip sp">${made} of ${acc.length} made</span></h2><div class="list">${acc.map((a) => {
      const s = d.sites.find((y) => y.id === a.site)
      if (a.url) return `<div class="ar-acc">${mark(s)}<span class="ln"><b>${esc(s.name)}</b><small>${owner ? esc(a.url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')) : a.team ? 'Team invited' : 'Only the owner posts here'}</small></span><a class="btn sm" href="${esc(a.url)}" target="_blank" rel="noopener noreferrer">${ic('external-link')}Open</a>${owner ? `<label class="tickbox"><input type="checkbox" data-ar-team="${p}:${a.site}" ${a.team ? 'checked' : ''}><span>Team invited</span></label><details class="howto"><summary>${ic('users')}How to invite</summary><ol>${s.team.steps.map((t) => `<li>${esc(t)}</li>`).join('')}</ol></details>` : ''}</div>`
      return `<div class="ar-acc">${mark(s)}<span class="ln"><b>${esc(s.name)}</b><small>Account not made yet</small></span>${owner && a.site === next ? `<span class="chip acc">${ic('arrow-right')}Next</span><a class="btn sm" href="${esc(s.make.url)}" target="_blank" rel="noopener noreferrer">${ic('external-link')}Open the site</a><details class="howto" open><summary>${ic('info')}How to make it</summary><ol>${s.make.steps.map((t) => `<li>${esc(t)}</li>`).join('')}<li>Send the address of the account for the Gully registry. The row opens after the next release.</li></ol></details>` : ''}</div>`
    }).join('')}</div></section>`
  }).join('') || `<div class="card">${x.empty('No article is published yet.')}</div>`}</div>`
}
export async function page(id) {
  if (id) return one(id)
  const d = await api('/api/articles')
  const q = new URLSearchParams(location.search)
  const show = TABS[q.get('show')] ? q.get('show') : 'open'
  const sel = q.get('product') ?? ''
  const href = (o) => `/articles?${new URLSearchParams({ ...(sel ? { product: sel } : {}), show, ...o })}`
  const inP = d.articles.filter((a) => !sel || a.product === sel)
  const list = inP.filter(TABS[show][2])
  const prods = Object.keys(d.accounts)
  // where every article stands, a bar per site: posts that are up, out of the articles that can go there
  const bars = d.sites.map((s) => {
    const can = inP.filter((a) => a.sites.find((y) => y.id === s.id).has)
    const up = can.filter((a) => good(a.sites.find((y) => y.id === s.id).state)).length
    return `<div class="pg" role="img" aria-label="${esc(s.name)}: ${can.length ? `${up} of ${nOf(can.length, 'article', 'articles')} posted` : 'no account'}">${mark(s)}<span class="pgn">${esc(s.name)}</span><span class="mono">${can.length ? `${up}/${can.length}` : 'None'}</span><span class="meter"><i style="width:${can.length ? (up / can.length) * 100 : 0}%"></i></span></div>`
  })
  const bad = d.blogs.filter((b) => b.why)
  const none = { open: 'Nothing to post right now. An article opens two days after it is on our own blog, once its text and banner are ready.', next: 'Nothing is coming up.', done: 'No article is finished yet.', all: 'No article is published yet.' }[show]
  const rows = list.map((a) => rowOf(a, d))
  return `${x.head('Articles', 'Put our articles on other sites, each with a link back.', `<a class="btn" href="/articles?show=accounts" data-link${show === 'accounts' ? ' aria-current="page"' : ''}>${ic('users')}Accounts</a>`)}
  <div class="pgs ar-bars">${bars.join('')}</div>
  ${bad.length ? `<p class="note warn">${ic('circle-alert')}<span>Not read: ${bad.map((b) => `${esc(x.product(b.product).name)} (${esc(b.why)})`).join(', ')}. ${bad.some((b) => b.okAt) ? 'The list shows the last reading.' : ''}</span></p>` : ''}
  <nav class="gls-vtabs ar-tabs" aria-label="Show">${Object.entries(TABS).filter(([k]) => k !== 'accounts').map(([k, [label, icon, f]]) => `<a href="${esc(href({ show: k }))}" data-link ${k === show ? 'class="gls-on" aria-current="page"' : ''}>${ic(icon)}${label} ${inP.filter(f).length}</a>`).join('')}</nav>
  ${prods.length > 1 && show !== 'accounts' ? `<div class="row chips" role="group" aria-label="Product"><a class="chip ${sel ? '' : 'acc'}" href="/articles?show=${show}" data-link>${ic('layers')}All</a>${prods.map((p) => `<a class="chip ${p === sel ? 'acc' : ''}" href="/articles?show=${show}&product=${p}" data-link>${x.pmark(p)}${esc(x.product(p).name)}</a>`).join('')}</div>` : ''}
  ${show === 'accounts' ? accountsTab(d) : `<div class="card">${rows.length ? `<div class="ar-list">${rows.slice(0, 12).join('')}</div>${rows.length > 12 ? `<div class="ar-list" data-rest hidden>${rows.slice(12).join('')}</div>` : ''}` : x.empty(none, show === 'open' ? `<a class="btn sm" href="/articles?show=next" data-link>${ic('clock')}See what is coming</a>` : '')}${x.moreBtn(rows.length)}</div>`}`
}

/* --------------------------------------------------------------- one article */
const WHAT = { title: ['Copy title', 'copy'], text: ['Copy text', 'copy'], tags: ['Copy tags', 'copy'], url: ['Copy our address', 'link'], open: ['Open the site', 'external-link'], banner: ['Download banner', 'download'] }
const dlBtn = (p, tick = '') => `<a class="btn sm" href="${file(p.file)}?dl=1" download ${tick}>${ic('download')}${p.name.endsWith('mp4') ? 'Video (MP4)' : p.name.endsWith('gif') ? 'Moving GIF' : p.w ? `Still ${p.w} x ${p.h}` : 'Still'}</a>`
function nextBox(a) {
  if (!a.next) return ''
  const s = sitesNow.find((y) => y.id === a.next.site)
  const open = a.next.from <= Date.now()
  return `<div class="ar-next"><h2>${ic('arrow-right')}Next</h2><div class="ar-line">${mark(s)}<span><b>${esc(s.name)}</b><small>${open ? (a.state === 'notready' ? `${NEEDS[a.needs]} first` : 'May be posted now') : `From ${x.fmtTime(a.next.from)}`}</small></span></div></div>`
}
const DID = { 'task.assign': (r) => (r.off ? 'gave the task back' : r.to ? `gave the task to ${r.to}` : 'took the task'), 'task.submit': () => 'finished every site', 'task.approve': () => 'approved it', 'task.reject': () => 'sent it back', 'article.link': (r, s) => `sent the ${s} address`, 'article.confirm': (r, s) => (r.ok ? `confirmed ${s}` : `said ${s} is not right`) }
const logBox = (a) => (a.log.length ? `<div class="ar-next"><h2>${ic('activity')}Who did what</h2><ul class="ar-log">${a.log.map((r) => `<li><span><b>${esc(r.who)}</b> ${esc(DID[r.what](r, sitesNow.find((y) => y.id === r.site)?.name))}</span><small>${x.ago(r.at)}</small></li>`).join('')}</ul></div>` : '')
// a step ticks itself when all it asks for is a press of its buttons; pasting, opening and publishing are ticked by hand
const AUTO = new Set(['url', 'tags', 'banner'])
const autoStep = (r, i) => { const k = (r.steps[i].do ?? '').split(',').filter(Boolean); return k.length > 0 && k.every((y) => AUTO.has(y)) }
function stepButtons(r, s, step, i) {
  const at = r.mayWrite && autoStep(r, i) ? (k) => `data-ar-press="${r.site}:${i}:${k}"` : () => ''
  return (step.do ?? '').split(',').filter(Boolean).map((k) => {
    const [label, icon] = WHAT[k]
    if (k === 'open') return `<a class="btn sm" href="${esc(r.open)}" target="_blank" rel="noopener noreferrer">${ic(icon)}Open ${esc(s.name)}</a>`
    if (k === 'url') return `<button class="btn sm" data-ar-copy="${r.site}:url" ${at('url')}>${ic(icon)}${label}</button>`
    if (!r.copy) return ''
    if (k === 'banner') return r.pictures.map((p) => dlBtn(p, at('banner'))).join('')
    if (k === 'tags' && !r.copy.tags.length) return ''
    return `<button class="btn sm" data-ar-copy="${r.site}:${k}" ${at(k)}>${ic(icon)}${label}</button>`
  }).join('')
}
const CHECK = { title: 'Title', link: 'Link to our article', original: 'Original address', account: 'Our account' }
function postBox(r, s, a) {
  const p = r.post
  const checks = p ? Object.entries(CHECK).filter(([k]) => (k !== 'original' || s.original) && (k !== 'account' || p.checks.account != null || p.state === 'unread')).map(([k, l]) => `<span class="chip ${p.checks[k] === true || p.state === 'hand' ? 'good' : p.checks[k] === false ? 'bad' : ''}">${ic(p.checks[k] === true || p.state === 'hand' ? 'check' : p.checks[k] === false ? 'x' : 'circle-help')}${l}</span>`).join('') : ''
  const seen = p ? `<div class="stack ar-post" role="status"><div class="copy"><a href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">${esc(p.url)}</a></div><div class="row">${checks}</div>${p.note ? `<p class="note ${good(p.state) ? 'good' : p.state === 'wrong' ? 'bad' : 'warn'}">${ic(good(p.state) ? 'check' : 'circle-alert')}<span>${esc(p.note)}</span></p>` : ''}<p class="hint">Read ${x.ago(p.at)}${p.by ? `, posted by ${esc(p.by)}` : ''}.</p>${p.state === 'unread' && a.canConfirm ? `<div class="row"><button class="btn sm" data-ar-yes="${r.site}">${ic('check')}I opened it, all is right</button><button class="btn sm danger" data-ar-no="${r.site}">${ic('x')}It is not right</button></div>` : ''}</div>` : ''
  const form = r.mayWrite && (!(p && good(p.state)) || a.taskStatus === 'rejected') ? `<form class="ar-form" data-ar-form="${r.site}"><label class="f">Address of the post on ${esc(s.name)}<input name="url" type="url" inputmode="url" placeholder="https://" required value="${esc(p?.url ?? '')}"></label><button class="btn pri">${ic('search')}Check</button></form>` : ''
  return seen + form
}
function siteRow(r, a, sites) {
  const s = sites.find((y) => y.id === r.site)
  const n = r.steps.length
  const done = r.post && good(r.post.state)
  const right = !r.account ? '<span class="chip">No account yet</span>' : r.post ? chip(ROW[r.post.state]) : !r.team ? `<span class="chip">${ic('lock')}Owner posts here</span>` : `<span class="chip" data-ar-count="${r.site}">${r.ticks.length} of ${n}</span>`
  if (!r.account) return `<div class="ar-site off">${mark(s)}<b>${esc(s.name)}</b><span class="sp">${right}</span>${state.me.role === 'owner' ? `<a class="btn sm" href="/articles?show=accounts" data-link>${ic('users')}Set up</a>` : ''}</div>`
  const steps = `<ol class="ticks">${r.steps.map((t, i) => `<li><label class="tickbox"><input type="checkbox" data-ar-step="${r.site}:${i}" ${r.ticks.includes(i) ? 'checked' : ''} ${r.mayWrite ? '' : 'disabled'}><span>${esc(t.text)}</span></label>${a.state === 'waits' || a.state === 'notready' ? '' : `<div class="row ar-do">${stepButtons(r, s, t, i)}</div>`}</li>`).join('')}</ol>`
  return `<details class="ar-site" data-ar-site="${r.site}" ${openRows.has(r.site) ? 'open' : ''}><summary>${mark(s)}<b>${esc(s.name)}</b><span class="sp">${right}</span><span class="ar-chev">${ic('chevron-down')}</span></summary><div class="stack">${!done && r.copy?.figuresOf ? `<p class="note">${ic('calendar')}<span>The figures are of ${new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric' }).format(Date.parse(r.copy.figuresOf))}, and the text says so. Leave that line in.</span></p>` : ''}${done && a.taskStatus !== 'rejected' ? '' : steps}${postBox(r, s, a)}
    <p class="hint ar-help">${ic('info')}<span>${s.unsure ? `${esc(s.unsure)} ` : ''}Official help: ${s.help.map((h) => `<a href="${esc(h.url)}" target="_blank" rel="noopener noreferrer">${esc(h.label)}</a>`).join(', ')}.</span></p></div></details>`
}
let sitesNow = []
async function one(id) {
  const [a, l] = await Promise.all([api(`/api/articles/${id}`), api('/api/articles')])
  if (cur?.id !== a.id) {
    openRows.clear()
    const first = a.rows.find((r) => r.mayWrite && !(r.post && good(r.post.state)))
    if (first) openRows.add(first.site)
  }
  cur = a
  sitesNow = l.sites
  const why = a.state === 'waits' ? `<p class="note">${ic('clock')}<span><b>Our own page goes first.</b> This opens on ${x.fmtTime(a.opensAt)}.</span></p>`
    : a.state === 'notready' ? `<div class="note">${ic('image')}<div><b>${NEEDS[a.needs]}.</b> ${a.packWhy.length ? `<ul>${a.packWhy.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : 'Both are made and reviewed before this opens.'}</div></div>`
    : a.state === 'noaccount' ? `<p class="note warn">${ic('user')}<span>${esc(x.product(a.product).name)} has no account on these sites yet.</span></p>`
    : a.state === 'repair' && a.waitsLead ? `<p class="note warn">${ic('eye')}<span><b>The repaired post waits for a lead.</b> The site does not let us read it, so a lead opens it and confirms.</span></p>`
    : a.state === 'repair' ? `<p class="note warn">${ic('circle-alert')}<span><b>A post changed after it was approved.</b> Repair it, then press Check again.</span></p>`
    : a.taskStatus === 'rejected' ? `<div class="note warn">${ic('circle-alert')}<div><b>Sent back.</b> ${esc(a.rejectReason)} Correct the post, then press Check again.</div></div>` : ''
  const main = a.canTake && !(state.me.role === 'owner' && a.ownerOnly) ? `<button class="btn pri" data-ar-take="${a.taskId}">${ic('plus')}Take this task</button>` : ''
  const review = a.state === 'sent' && a.canConfirm ? `<button class="btn pri" data-task="${a.taskId}">${ic('eye')}Review</button>` : ''
  return `${x.head(esc(a.title), '', main || review)}
  <div class="grid ar-one"><section class="card ar-info">${a.video && !still() ? `<video class="ar-pic" src="${file(a.video)}" poster="${file(a.picture)}" autoplay muted loop playsinline aria-label="Banner of this article"></video>` : a.picture ? `<img class="ar-pic" src="${file(a.picture)}" alt="Banner of this article" width="1920" height="1080">` : `<span class="ar-pic none">${x.pmark(a.product)}</span>`}
    <div class="row">${stateChip(a)}<span class="chip">${ic('calendar')}${day(a.publishedAt)}</span>${a.assignee ? `<span class="chip">${ic('user')}${esc(a.assignee)}</span>` : ''}${a.unpaid ? '<span class="chip">Task without pay</span>' : ''}</div>
    ${a.of ? `<div class="ar-prog" role="img" aria-label="${a.done} of ${a.of} sites done"><span class="mono">${a.done} of ${nOf(a.of, 'site', 'sites')}</span><span class="meter"><i style="width:${(a.done / a.of) * 100}%"></i></span></div>` : ''}
    <div class="copy"><a href="${esc(a.url)}" target="_blank" rel="noopener noreferrer">${esc(a.url)}</a></div>${a.downloads.length ? `<div class="row ar-dl">${a.downloads.map((p) => dlBtn(p)).join('')}</div>` : ''}${nextBox(a)}${logBox(a)}</section>
  <section class="card ar-sites" aria-label="Sites">${why}${a.rows.filter((r) => r.account).map((r) => siteRow(r, a, sitesNow)).join('')}${a.rows.filter((r) => !r.account).map((r) => siteRow(r, a, sitesNow)).join('')}</section></div>`
}
document.addEventListener('toggle', (e) => {
  const s = e.target.dataset?.arSite
  if (s) openRows[e.target.open ? 'add' : 'delete'](s)
}, true)

async function copy(site, k) {
  const r = cur.rows.find((y) => y.site === site)
  const c = r.copy
  const plain = k === 'url' ? cur.url : k === 'title' ? c.title : k === 'tags' ? c.tags.join(', ') : c.text
  try {
    if (k === 'text' && c.html && window.ClipboardItem) await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([c.html], { type: 'text/html' }), 'text/plain': new Blob([c.text], { type: 'text/plain' }) })])
    else await navigator.clipboard.writeText(plain)
    x.toast('Copied', { kind: 'good', ms: 1800 })
    return true
  } catch {
    x.dialog('Copy it by hand', `<label class="f">Select the text and copy it<textarea rows="10" readonly>${esc(plain)}</textarea></label>`, '')
  }
}
const pressed = new Set()
/** Remembers the press; the step is ticked once each of its buttons was used. */
function press(v) {
  const [site, i, k] = v.split(':')
  pressed.add(`${cur.id}:${v}`)
  const r = cur.rows.find((y) => y.site === site)
  if (r.steps[i].do.split(',').every((y) => pressed.has(`${cur.id}:${site}:${i}:${y}`) || (y === 'tags' && !r.copy?.tags.length))) {
    const box = $(`[data-ar-step="${site}:${i}"]`)
    if (box && !box.checked) box.click()
  }
  return k
}
async function onClick(e) {
  const pr = e.target.closest('[data-ar-press]')
  if (pr && !pr.dataset.arCopy) press(pr.dataset.arPress)
  const t = e.target.closest('[data-ar-copy], [data-ar-take], [data-ar-yes], [data-ar-no]')
  if (!t) return
  if (t.dataset.arCopy) {
    if ((await copy(...t.dataset.arCopy.split(':'))) && t.dataset.arPress) press(t.dataset.arPress)
    return
  }
  t.disabled = true
  if (t.dataset.arTake) await act(() => api(`/api/tasks/${t.dataset.arTake}/assign`, { assigneeId: state.me.id }), 'It is yours', () => ((cur = null), x.render()))
  else await act(() => api(`/api/articles/${cur.id}/confirm`, { site: t.dataset.arYes ?? t.dataset.arNo, ok: !!t.dataset.arYes }), t.dataset.arYes ? 'Confirmed' : 'Marked as not right', () => x.render())
  t.disabled = false
}
async function onChange(e) {
  const st = e.target.dataset?.arStep
  const tm = e.target.dataset?.arTeam
  const box = e.target
  if (st) {
    const [site, i] = st.split(':')
    const out = await act(() => api(`/api/articles/${cur.id}/tick`, { site, step: Number(i), on: box.checked }))
    if (!out) return (box.checked = !box.checked)
    cur = out
    const n = $(`[data-ar-count="${site}"]`)
    const r = out.rows.find((y) => y.site === site)
    if (n) n.textContent = `${r.ticks.length} of ${r.steps.length}`
  } else if (tm) {
    const [product, site] = tm.split(':')
    const out = await act(() => api('/api/articles/team', { product, site, on: box.checked }), box.checked ? 'The team can post there now' : 'Only the owner posts there', () => x.render())
    if (!out) box.checked = !box.checked
  }
}
async function onSubmit(e) {
  const site = e.target.dataset?.arForm
  if (!site) return
  e.preventDefault()
  const b = $('button', e.target)
  b.disabled = true
  b.textContent = 'Reading the post'
  const was = cur.done
  const out = await act(() => api(`/api/articles/${cur.id}/link`, { site, url: e.target.elements.url.value.trim() }))
  if (out) {
    const p = out.rows.find((r) => r.site === site).post
    if (good(p.state)) {
      x.toast('Checked: title and links are right.', { kind: 'good' })
      const next = out.rows.find((r) => r.mayWrite && !(r.post && good(r.post.state)))
      openRows.clear()
      if (next) openRows.add(next.site)
      if (out.done > was && out.done === out.of) x.cheer('All sites done', out.title)
    } else x.toast(p.note, { kind: p.state === 'wrong' ? 'critical' : 'warning', ms: 7000 })
  }
  await x.render()
}

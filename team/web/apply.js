// The ambassador application (owner 2026-12-22): one short form, then a status page that says what happens next. No
// framework, no build. What a person typed stays in this browser until it is sent, so a reload loses nothing.
import { ICONS, createElement } from '/vendor/lucide.js'
import { toast } from '/vendor/gully-live-ui/gl-actions.js'
import { signInIconHTML } from '/vendor/signin-icons/signin-icons.js'

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const ic = (name, cls = '') => {
  const el = createElement(ICONS[name] ?? ICONS['circle-alert'])
  el.setAttribute('class', `i ${cls}`.trim())
  el.setAttribute('aria-hidden', 'true')
  return el.outerHTML
}
const mark = (id) => signInIconHTML(id, { base: '/vendor/signin-icons/', theme: 'auto' })
const $ = (sel, root = document) => root.querySelector(sel)
const root = $('#root')
const LA = 'America/Los_Angeles'
const fmtDay = (ts) => new Intl.DateTimeFormat('en-US', { timeZone: LA, month: 'short', day: 'numeric', year: 'numeric' }).format(ts)
const fmtTime = (ts) => new Intl.DateTimeFormat('en-US', { timeZone: LA, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(ts) + ' PT'
let S = null // the application as the server last sent it
let csrf = ''
const ui = { busy: false, err: null, field: null }
async function api(path, body) {
  const r = await fetch(path, body === undefined ? { headers: { accept: 'application/json' } } : { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf': csrf }, body: JSON.stringify(body) })
  if (r.status === 401) {
    location.href = '/signin'
    throw Object.assign(new Error('signed out'), { code: 'signed_out' })
  }
  if (r.status === 204) return null
  let j = null
  try {
    j = await r.json()
  } catch {
    /* not JSON */
  }
  if (!r.ok) throw Object.assign(new Error(j?.message || 'That did not work. Try again.'), { code: j?.code, status: r.status, field: j?.field })
  return j
}

/* ------------------------------------------------------------------- theme */
const THEME_NEXT = { dark: 'light', light: 'system', system: 'dark' }
const THEME_ICON = { dark: 'moon', light: 'sun', system: 'monitor' }
const themeNow = () => localStorage.getItem('team-theme') || 'dark'
function setTheme(t) {
  localStorage.setItem('team-theme', t)
  document.documentElement.dataset.theme = t === 'system' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : t
}
const themeBtn = () => `<button class="icon-btn" data-theme-next aria-label="Theme: ${themeNow()}. Change" title="Theme: ${themeNow()}">${ic(THEME_ICON[themeNow()])}</button>`
const top = (signedIn) => `<header class="ap-top"><img class="logo on-dark" src="/brand/marks/labs-logotype-reversed.svg" alt="Gully Labs" height="28"><img class="logo on-light" src="/brand/marks/labs-logotype-color.svg" alt="Gully Labs" height="28"><span class="sp"></span>${themeBtn()}${signedIn ? `<button class="btn ghost sm" data-signout>${ic('log-out')}Sign out</button>` : ''}</header>`
const foot = () => `<footer class="ap-foot"><a href="mailto:team@gullylabs.xyz">${ic('send')}Help: team@gullylabs.xyz</a></footer>`
// the ambassador terms (the portal's own terms.html), opened in place
const termsBox = () => `<details class="more" data-terms ${ui.termsOpen ? 'open' : ''}><summary>${ic('external-link')}Read the full terms (draft, not in force yet)</summary><div class="ap-terms-text">${ui.termsHtml ?? '<p class="hint">Loading…</p>'}</div></details>`
document.addEventListener('toggle', async (e) => {
  if (!e.target.matches?.('[data-terms]')) return
  ui.termsOpen = e.target.open
  if (!e.target.open || ui.termsHtml) return
  ui.termsHtml = await fetch('/terms.html').then((r) => (r.ok ? r.text() : Promise.reject())).catch(() => '<p class="hint">The terms did not load. Reload the page.</p>')
  const box = $('[data-terms] .ap-terms-text')
  if (box) box.innerHTML = ui.termsHtml
}, true)
const msg = (kind, text) => (text ? `<p class="msg ${kind}" ${kind === 'bad' ? 'role="alert"' : 'role="status"'}>${ic(kind === 'bad' ? 'circle-alert' : kind === 'good' ? 'circle-check' : 'clock')}<span>${esc(text)}</span></p>` : '')
const spinner = (on, icon) => (on ? ic('refresh-cw', 'spin') : ic(icon))

/* -------------------------------------------------------------------- form */
const DRAFT = 'team-apply-draft'
const saved = () => { try { return JSON.parse(localStorage.getItem(DRAFT)) } catch { return null } }
const REGION = new Intl.DisplayNames(['en'], { type: 'region' })
const COUNTRIES = (() => {
  const out = []
  for (let a = 65; a <= 90; a++) for (let b = 65; b <= 90; b++) {
    const cc = String.fromCharCode(a, b), n = REGION.of(cc)
    if (n !== cc && !/^(EU|EZ|UN|XA|XB|ZZ|QO)$/.test(cc)) out.push([cc, n])
  }
  // one entry per country: old codes share a name with the current one
  const seen = new Set()
  return out.sort((x, y) => x[1].localeCompare(y[1])).filter(([, n]) => !seen.has(n) && seen.add(n))
})()
const ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone
const ZONES = [...new Set([ZONE, ...(Intl.supportedValuesOf?.('timeZone') ?? []), 'UTC'].filter(Boolean))].sort()
const RULES = [
  'Say you are a Gully Labs ambassador when you post about our products.',
  'Promise no prices, profits or returns, and give no financial advice.',
  'No bots, fake accounts, paid sign-ups or signing up yourself.',
  'Points are not money. The owner decides on every payout.',
]
const field = (key, label, input, hint = '') => `<label class="f" for="f-${key}">${label}${input}${ui.field === key ? `<span class="ferr" id="e-${key}">${esc(ui.err)}</span>` : hint ? `<span class="hint">${hint}</span>` : ''}</label>`
const attrs = (key) => `id="f-${key}" name="${key}"${ui.field === key ? ` aria-invalid="true" aria-describedby="e-${key}"` : ''}`
const opts = (list, val) => list.map(([v, n]) => `<option value="${esc(v)}"${v === val ? ' selected' : ''}>${esc(n)}</option>`).join('')

function formHtml() {
  const v = { name: S.name ?? '', country: '', timeZone: ZONE, languages: '', x: S.x?.handle ?? '', telegram: '', help: [], ...(S.form ?? {}), ...(saved() ?? {}) }
  const x = S.x
    ? `<div class="f"><span>X</span><p class="fact">${mark('x')}<b>@${esc(S.x.handle)}</b> connected <button type="button" class="linkbtn" data-x-disconnect>Remove</button></p></div>`
    : field('x', 'X handle', `<input ${attrs('x')} value="${esc(v.x ?? '')}" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="@yourname">`)
  return `<form class="ap-form" data-form novalidate>
    <div class="ap-two">
      ${field('name', 'Name', `<input ${attrs('name')} value="${esc(v.name)}" autocomplete="name" maxlength="80">`)}
      ${field('languages', 'Languages', `<input ${attrs('languages')} value="${esc(v.languages)}" autocomplete="off" maxlength="120" placeholder="English, Spanish">`)}
      ${field('country', 'Country', `<select ${attrs('country')} autocomplete="country"><option value="">Pick your country</option>${opts(COUNTRIES, v.country)}</select>`)}
      ${field('timeZone', 'Time zone', `<select ${attrs('timeZone')}>${opts(ZONES.map((z) => [z, z.replaceAll('_', ' ')]), v.timeZone)}</select>`)}
      ${x}
      ${field('telegram', 'Telegram username', `<input ${attrs('telegram')} value="${esc(v.telegram ?? '')}" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="@yourname">`)}
    </div>
    ${S.x ? '' : `<p class="hint">One of X or Telegram is enough.${S.xOn ? ` You can also <a href="/apply/x/start" data-x-connect>connect X</a> instead of typing it.` : ''}</p>`}
    ${ui.xErr ? msg('bad', ui.xErr) : ''}
    <fieldset class="ap-help"><legend>What do you want to help with?</legend><div class="ap-picks" id="f-help">${S.helpList.map(([id, n]) => `<label class="pick"><input type="checkbox" name="help" value="${id}"${v.help.includes(id) ? ' checked' : ''}><span>${esc(n)}</span></label>`).join('')}</div>${ui.field === 'help' ? `<span class="ferr">${esc(ui.err)}</span>` : ''}</fieldset>
    <section class="pane" aria-labelledby="r-h"><h2 id="r-h">The rules</h2><ul class="ap-rules">${RULES.map((r) => `<li>${ic('check')}<span>${r}</span></li>`).join('')}</ul>
      ${termsBox()}
      <label class="ap-terms"><input type="checkbox" id="f-rules" name="rules"${v.rules ? ' checked' : ''}><span>I agree to these rules.</span></label>${ui.field === 'rules' ? `<span class="ferr">${esc(ui.err)}</span>` : ''}</section>
    ${ui.err && !ui.field ? msg('bad', ui.err) : ''}
    <div class="acts"><button class="btn pri wide" ${ui.busy || !S.open ? 'disabled' : ''}>${spinner(ui.busy, 'send')}Send application</button></div>
    <p class="hint">We never ask for ID documents, your home address, or a wallet key or seed phrase.</p>
  </form>`
}
function readForm() {
  const f = $('[data-form]')
  const v = Object.fromEntries(['name', 'country', 'timeZone', 'languages', 'x', 'telegram'].map((k) => [k, f.elements[k]?.value.trim() ?? S.x?.handle ?? '']))
  return { ...v, help: [...f.querySelectorAll('input[name=help]:checked')].map((i) => i.value), rules: f.elements.rules.checked }
}
document.addEventListener('input', (e) => {
  // the message goes as soon as the field it is about is changed
  if (ui.field && (e.target.name === ui.field)) {
    Object.assign(ui, { field: null, err: null })
    document.querySelectorAll('.ferr').forEach((x) => x.remove())
    document.querySelectorAll('[aria-invalid]').forEach((x) => { x.removeAttribute('aria-invalid'); x.removeAttribute('aria-describedby') })
  }
  if (e.target.closest('[data-form]')) try { localStorage.setItem(DRAFT, JSON.stringify(readForm())) } catch { /* private window */ }
})
document.addEventListener('submit', async (e) => {
  if (!e.target.matches('[data-form]')) return
  e.preventDefault()
  if (ui.busy) return
  const form = readForm()
  const wrong = (field, text) => {
    Object.assign(ui, { busy: false, field, err: text })
    try { localStorage.setItem(DRAFT, JSON.stringify(form)) } catch { /* private window */ }
    draw()
    const el = field === 'help' ? $('#f-help input') : field ? $(`#f-${field}`) : null
    el?.focus()
  }
  if (!form.rules) return wrong('rules', 'Tick the box to agree to the rules.')
  try { localStorage.setItem(DRAFT, JSON.stringify(form)) } catch { /* private window */ }
  Object.assign(ui, { busy: true, err: null, field: null })
  draw()
  try {
    const out = await api('/api/apply/submit', { terms: true, form })
    ui.busy = false
    localStorage.removeItem(DRAFT)
    take(out)
    scrollTo({ top: 0 })
    $('h1')?.focus()
  } catch (err) {
    wrong(err.field ?? null, err.message)
  }
})

function answers() {
  const f = S.form
  if (!f) return ''
  const help = Object.fromEntries(S.helpList)
  const rows = [['Name', f.name], ['Country', REGION.of(f.country)], ['Time zone', f.timeZone.replaceAll('_', ' ')], ['Languages', f.languages], ['X', f.x ? `@${f.x}` : ''], ['Telegram', f.telegram ? `@${f.telegram}` : ''], ['Help with', f.help.map((h) => help[h]).join(', ')]]
  return `<details class="more"><summary>${ic('eye')}What you sent</summary><dl class="ap-sent">${rows.filter(([, v]) => v).map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl></details>`
}

function draw() {
  document.title = S.status === 'submitted' ? 'We got it | Gully Labs ambassadors' : 'Apply | Gully Labs ambassadors'
  let main
  if (S.status === 'submitted' || S.status === 'approved') {
    const ok = S.status === 'approved'
    const told = S.email && S.mail ? `We email ${esc(S.email)}, and it shows on this page.` : 'It shows on this page. Sign in again any time to look.'
    main = `<div class="ap-head"><h1 tabindex="-1">${ok ? 'You are in' : 'We got it'}</h1><p>${ok ? 'Your application was approved. Open the portal to start.' : 'Your application is with the owner of Gully Labs. Here is what happens next.'}</p></div>
    <ol class="track" aria-label="Status"><li class="on">Received<small>${fmtDay(S.submittedAt)}</small></li><li class="${ok ? 'on' : 'cur'}">Being read</li><li class="${ok ? 'on' : ''}">${ok ? 'Approved' : 'Decision'}${ok && S.decidedAt ? `<small>${fmtDay(S.decidedAt)}</small>` : ''}</li></ol>
    ${ok ? `<div class="acts"><a class="btn pri wide" href="/apply">${ic('arrow-right')}Open the portal</a></div>` : `<ol class="ap-next"><li><b>The owner reads it</b><span>Every application is read by a person, and approved or declined.</span></li><li><b>You get the answer</b><span>${told}</span></li><li><b>Your first day</b><span>Approved: the portal opens with three small tasks. A payout wallet is added later, before your first payout.</span></li></ol>`}
    ${answers()}`
  } else if (S.status === 'rejected') {
    const can = Date.now() >= S.againFrom
    main = `<div class="ap-head"><h1>Not accepted this time</h1><p>${S.reason ? `Reason: ${esc(S.reason)}` : 'The owner did not give a reason.'}</p></div>
    <ol class="track" aria-label="Status"><li class="on">Received<small>${fmtDay(S.submittedAt)}</small></li><li class="on">Read</li><li class="on">Not accepted<small>${fmtDay(S.decidedAt)}</small></li></ol>
    <div class="pane"><p>${can ? 'You can apply again now. Your answers are still filled in.' : `You can apply again from ${fmtDay(S.againFrom)}.`}</p><div class="acts"><button class="btn ${can ? 'pri' : ''} wide" data-again ${can ? '' : 'disabled'}>${ic('refresh-cw')}Apply again</button></div></div>`
  } else {
    main = `<div class="ap-head"><h1>Become a Gully Labs ambassador</h1><p>${S.open ? 'A short form. The owner reads every application and approves or declines it.' : 'Applications are closed right now. You can fill this in, but not send it.'}</p></div>
    ${formHtml()}
    <p class="hint">Were you invited to the team? Sign out and choose Join with an invite.</p>`
  }
  const focus = document.activeElement?.id
  root.innerHTML = `${top(true)}<main class="ap">${main}${foot()}</main>`
  if (focus) document.getElementById(focus)?.focus()
}

/** Takes a new server answer. */
function take(next) {
  S = { ...S, ...next }
  draw()
}
async function refresh() {
  try {
    const j = await api('/api/apply')
    csrf = j.csrf
    if (S && S.status === 'submitted' && j.status === 'approved') return location.reload() // the server opens the portal
    if (j.status !== S.status) take(j) // never redraw a form somebody is typing in
  } catch {
    /* next time */
  }
}

/* ------------------------------------------------------------------ clicks */
document.addEventListener('click', async (e) => {
  const on = (sel) => e.target.closest(sel)
  if (on('[data-theme-next]')) {
    setTheme(THEME_NEXT[themeNow()])
    return draw()
  }
  if (on('[data-signout]')) {
    await api('/api/apply/signout', {}).catch(() => {})
    location.href = '/signin'
    return
  }
  if (on('[data-x-disconnect]')) {
    try {
      take(await api('/api/apply/x/disconnect', {}))
    } catch (err) {
      toast(err.message, { kind: 'critical' })
    }
    return
  }
  if (on('[data-again]')) {
    try {
      take(await api('/api/apply/again', {}))
    } catch (err) {
      toast(err.message, { kind: 'critical' })
    }
  }
})

/* ------------------------------------------------------------------- start */
const X_OK = { linked: 'X connected' }
async function start() {
  const j = await api('/api/apply')
  csrf = j.csrf
  const x = new URLSearchParams(location.search).get('x')
  if (x) history.replaceState(null, '', '/apply')
  if (j.notice) ui.xErr = j.notice.message
  else if (x === 'x_off') ui.xErr = null
  else if (x === 'x_paused') ui.xErr = 'X checks are paused for today. Try again tomorrow.'
  S = j
  draw()
  if (x && X_OK[x]) toast(X_OK[x], { kind: 'good', ms: 2400 })
  document.addEventListener('visibilitychange', () => !document.hidden && S.status !== 'draft' && refresh())
  // while the application is being read, look for the answer once a minute
  setInterval(() => !document.hidden && S.status === 'submitted' && refresh(), 60_000)
}
start().catch((e) => {
  if (e.code !== 'signed_out') root.innerHTML = `${top(false)}<main class="ap">${msg('bad', 'This page did not load. Reload it.')}</main>`
})

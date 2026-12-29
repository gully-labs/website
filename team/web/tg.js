// The team portal as a Telegram Mini App (opened from @GullyLabsBot). Telegram passes its signed start data in the URL
// hash (#tgWebAppData=...). It goes to the server, which checks it (server/tgsession.mjs):
//   linked to somebody on the team   signed in at once, straight to the page the button was about, or Today
//   not linked, nobody signed in     what the person gets, and one button: link the account in their own browser, where
//                                    the passkey works (server/golink.mjs)
//   not linked, signed in here       asks once if this Telegram account is theirs, then links it
//   old or used before               says so, and closes the page so the bot can open a fresh one
// In a plain browser the page is the alerts page of a signed-in member, or the way to sign in.
import { ICONS, createElement } from '/vendor/lucide.js'
import { signInIcon } from '/vendor/signin-icons/signin-icons.js'
import { header } from '/pub.js'
import { inTelegram, keep, kept, openOut, tgPost } from '/tgbridge.js'

ICONS.unlink ??= [['path', { d: 'm18.84 12.25 1.72-1.71h-.02a5.004 5.004 0 0 0-.12-7.07 5.006 5.006 0 0 0-6.95 0l-1.72 1.71' }], ['path', { d: 'm5.17 11.75-1.71 1.71a5.004 5.004 0 0 0 .12 7.07 5.006 5.006 0 0 0 6.95 0l1.71-1.71' }], ['line', { x1: '8', x2: '8', y1: '2', y2: '5' }], ['line', { x1: '2', x2: '5', y1: '8', y2: '8' }], ['line', { x1: '16', x2: '16', y1: '19', y2: '22' }], ['line', { x1: '19', x2: '22', y1: '16', y2: '16' }]]
ICONS['panel-top'] ??= [['rect', { width: '18', height: '18', x: '3', y: '3', rx: '2' }], ['path', { d: 'M3 9h18' }]]
ICONS.history ??= [['path', { d: 'M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8' }], ['path', { d: 'M3 3v5h5' }], ['path', { d: 'M12 7v5l4 2' }]]
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const ic = (name) => {
  const el = createElement(ICONS[name] ?? ICONS['circle-help'])
  el.setAttribute('class', 'i')
  el.setAttribute('aria-hidden', 'true')
  return el.outerHTML
}
const root = document.getElementById('tg')
const fmtTime = (ts) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(ts) + ' PT'
const APPLY = 'https://t.me/GullyLabsBot?start=apply'

// A button under an alert names the page it is about (/tg?to=/messages/3). Only pages of the portal, never another address.
const page = (x) => (/^\/(?!(?:tg|go|auth|api|apply|signin|r)(?:\/|$))[a-z]+(?:\/[a-z0-9-]+)?$/.test(x ?? '') ? x : null)
const to = page(new URLSearchParams(location.search).get('to'))
if (to) keep('tg-to', to)
const data = new URLSearchParams(location.hash.slice(1)).get('tgWebAppData')
if (data) keep('tg-init', data)
if (location.hash) history.replaceState(null, '', location.pathname)
const initData = kept('tg-init') || data || ''
/** Only to show which Telegram account this is. The server reads it from the checked data itself. */
const tgUser = (() => {
  try {
    return JSON.parse(new URLSearchParams(initData).get('user')) || {}
  } catch {
    return {}
  }
})()
const tgName = tgUser.username ? `@${tgUser.username}` : [tgUser.first_name, tgUser.last_name].filter(Boolean).join(' ') || 'this Telegram account'

header()
const frame = () => {
  const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()
  for (const t of ['web_app_set_header_color', 'web_app_set_background_color']) tgPost(t, { color: bg })
}
tgPost('web_app_ready')
tgPost('web_app_expand')
frame()
new MutationObserver(frame).observe(document.documentElement, { attributeFilter: ['data-theme'] })

let csrf = ''
async function api(path, body, more = {}) {
  let r
  try {
    r = await fetch(path, { method: body ? 'POST' : 'GET', headers: body ? { 'content-type': 'application/json', 'x-csrf': csrf, ...more } : {}, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' })
  } catch {
    throw Object.assign(new Error('No connection. Check your network and try again.'), { status: 0 })
  }
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw Object.assign(new Error(j.message || 'That did not work. Try again.'), { status: r.status, code: j.code })
  return j
}
const onward = () => {
  const next = kept('tg-to') || '/'
  keep('tg-to', '')
  location.replace(next)
}
/** One screen: heading, line, what is in between, and one main button at the thumb. The heading takes the focus. */
function show(state, { title, lead = '', middle = '', action = '', alt = '', note = '' }) {
  root.dataset.state = state
  root.innerHTML = `<div class="tg-say"><h1 tabindex="-1">${title}</h1>${lead ? `<p class="tg-lead">${lead}</p>` : ''}</div>${middle}<div class="tg-act"><p class="tg-err" data-err role="alert" hidden></p>${action}${note ? `<p class="tg-note">${note}</p>` : ''}${alt ? `<div class="tg-alt">${alt}</div>` : ''}</div>`
  for (const o of root.querySelectorAll('[data-signin-option]')) o.prepend(signInIcon(o.dataset.signinOption, { base: '/vendor/signin-icons/', theme: 'auto' }))
  root.querySelector('h1').focus({ preventScroll: true })
}
const err = (m) => {
  const n = root.querySelector('[data-err]')
  if (n) (n.textContent = m), (n.hidden = false)
}
const main = (attr, icon, label) => `<button type="button" class="btn pri" ${attr}>${ic(icon)}${label}</button>`

const GET = [
  ['circle-check', 'Your tasks', 'Take one and send the proof from your phone'],
  ['bell', 'Answers and alerts', 'Approved, sent back, new messages'],
  ['wallet', 'Your pay', 'You are told when it reaches your wallet'],
]
function welcome() {
  const inTg = inTelegram() || !!initData
  show('welcome', {
    title: inTg ? 'Your work, in this chat' : 'The team portal',
    lead: inTg ? 'Link your team account once. After that it opens by itself.' : 'Sign in to see your tasks, alerts and pay.',
    middle: `<ul class="tg-get">${GET.map(([i, t, s]) => `<li><span class="ic">${ic(i)}</span><span><b>${t}</b><span>${s}</span></span></li>`).join('')}</ul><section class="tg-jobs" data-jobs hidden></section>`,
    action: inTg ? main('data-go', 'link', 'Link my account') : '<div data-signin-options><a class="sso" href="/auth/start?next=/tg" data-signin-option="gullyid"><span>Continue with Oriden</span></a></div>',
    note: inTg ? 'Opens your own browser, where your passkey works.' : '',
    alt: inTg ? `<a href="/auth/start?next=/tg">${ic('log-in')}Sign in here</a><a href="${APPLY}">${ic('user')}Apply to join</a>` : `<a href="${APPLY}">${ic('user')}Apply to join</a>`,
  })
  jobs()
}
/** The open jobs, from the public answer the jobs page shows. Not read = nothing is drawn. */
async function jobs() {
  const j = (await fetch('/api/public/join').then((r) => (r.ok ? r.json() : null)).catch(() => null))?.jobs
  const box = root.querySelector('[data-jobs]')
  if (!box || !j?.products?.length) return
  box.innerHTML = `<h2>Open right now<small>${j.forYou} ${j.forYou === 1 ? 'job' : 'jobs'}</small></h2><ul>${j.products.slice(0, 3).map((p) => `<li><span><img class="on-dark" src="${esc(p.mark)}" alt=""><img class="on-light" src="${esc(p.markLight)}" alt=""></span><span><b>${esc(p.name)}</b>${esc(p.kinds?.[0]?.label ?? 'Team job')}</span></li>`).join('')}</ul>`
  box.hidden = false
}
/** The bot's own button, drawn as it sits under the chat, so nobody has to look for it. */
const where = () => `<div class="tg-how"><p>Then press this under the chat:</p><div class="tg-bar"><b>${ic('panel-top')}Team portal</b><span>Message</span></div></div>`
const again = (message) => show('again', { title: 'Open it once more', lead: esc(message), middle: where(), action: main('data-close', 'x', 'Close this page'), alt: `<a href="/auth/start?next=/tg">${ic('log-in')}Sign in with Oriden</a>` })
const broken = (message) => show('broken', { title: 'That did not work', lead: esc(message), action: main('data-again', 'refresh-cw', 'Try again'), alt: `<a href="mailto:team@gullylabs.xyz">${ic('mail')}Write to us</a>` })
/** Signed in with Oriden here, but this Telegram account is nobody's yet: one question, one button. */
function ask(me, t) {
  const other = t.linked ? `Now linked: ${t.username ? `@${esc(t.username)}` : 'another Telegram account'}. This one takes its place.` : 'After this, Telegram signs you in here. Alerts come to this chat.'
  show('ask', {
    title: 'Is this your Telegram?',
    lead: other,
    middle: `<ul class="tg-two"><li><img src="/vendor/signin-icons/telegram.svg" alt="Telegram"><span><b>${esc(tgName)}</b><small>Telegram</small></span></li><li><span><img class="on-dark" src="/brand/marks/labs-mark-reversed.svg" alt="Gully Labs"><img class="on-light" src="/brand/marks/labs-mark-color.svg" alt="Gully Labs"></span><span><b>${esc(me.member.name || me.member.email)}</b><small>Team account</small></span></li></ul>`,
    action: main('data-link', 'link', 'Yes, link it'),
    alt: `<a href="/" data-skip>${ic('arrow-right')}Not now</a>`,
  })
}

const KINDS = [
  ['circle-check', 'Task approved', 'With the points it earned'],
  ['coins', 'Points', 'Verified sign-ups and listings'],
  ['layers', 'Pay run ready', 'When your payout is in a run'],
  ['badge-check', 'Paid', 'Read back from Base'],
  ['gift', 'Claim open', 'When a claim round with your wallet opens'],
  ['mail', 'Messages and mentions', 'When you are not in the app'],
  ['megaphone', 'Announcements and comments', 'Switch each one on or off on Me'],
]

/** In a plain browser: is Telegram linked, are alerts on, what was sent last. */
async function alertsPage(me) {
  const t = await api('/api/tg')
  const status = !t.bot
    ? `<p class="note warn">${ic('clock')}<span><b>Not connected.</b> @${esc(t.botName)} sends nothing yet.</span></p>`
    : t.linked
      ? `<div class="item"><span class="ic ok">${ic('check')}</span><span><span class="t">Linked${t.username ? ` to @${esc(t.username)}` : ''}</span><span class="s">Since ${fmtTime(t.linkedAt)}</span></span>
         <label class="switch"><input type="checkbox" data-alerts ${t.alerts ? 'checked' : ''}><span>Alerts</span></label></div>`
      : `<p class="note warn">${ic('send')}<span>Open this page in the Telegram app to link it: <a href="${esc(t.appLink)}">${esc(t.appLink.replace('https://', ''))}</a></span></p>`
  root.dataset.state = 'alerts'
  root.innerHTML = `<div class="tg-page"><div><h1>Telegram</h1><p class="tg-lead">Signed in as ${esc(me.member.name || me.member.email)}. <a href="/">Open the portal</a></p></div>
    <section class="card"><h2>${ic('bell')}Alerts from @${esc(t.botName)}</h2>${status}
      <div class="list">${KINDS.map(([i, l, s]) => `<div class="item"><span class="ic">${ic(i)}</span><span><span class="t">${l}</span><span class="s">${s}</span></span></div>`).join('')}</div>
      ${t.linked ? `<button class="btn sm" data-unlink style="margin-top:12px">${ic('unlink')}Unlink Telegram</button>` : ''}
    </section>
    <section class="card"><h2>${ic('history')}Last alerts</h2>${t.recent?.length ? `<div class="list">${t.recent.map((r) => `<div class="item"><span class="ic">${ic(r.sent ? 'check' : r.error ? 'circle-alert' : 'clock')}</span><span><span class="t">${esc(r.text)}</span><span class="s">${fmtTime(r.at)}${r.error ? ` · ${esc(r.error)}` : r.sent ? '' : ' · waiting to send'}</span></span></div>`).join('')}</div>` : `<p class="muted">None yet. They show here as they are sent.</p>`}</section></div>`
}
const whoIsHere = async () => {
  try {
    const me = await api('/api/me')
    csrf = me.csrf
    return me
  } catch (e) {
    if (e.status === 401) return null
    throw e
  }
}

async function start() {
  try {
    if (!initData) {
      const me = await whoIsHere()
      if (!me) return welcome()
      return kept('tg-to') ? onward() : await alertsPage(me)
    }
    try {
      await api('/api/tg/signin', { initData }, { 'x-tg': '1' })
      return onward()
    } catch (e) {
      if (e.code === 'tg_old' || e.code === 'tg_used') return again(e.message)
      if (e.code === 'bad_init_data') return again('Telegram could not confirm who you are. Close this page and open it again from the bot.')
      if (e.code !== 'not_linked') throw e
    }
    const me = await whoIsHere()
    return me ? ask(me, await api('/api/tg')) : welcome()
  } catch (e) {
    broken(e.message)
  }
}

root.addEventListener('change', async (e) => {
  if (!e.target.matches('[data-alerts]')) return
  e.target.disabled = true
  try {
    await api('/api/tg/alerts', { on: e.target.checked })
  } catch {
    e.target.checked = !e.target.checked
  }
  e.target.disabled = false
})
root.addEventListener('click', async (e) => {
  const at = (s) => e.target.closest(s)
  if (at('[data-again]')) return location.reload()
  if (at('[data-close]')) return void (tgPost('web_app_close') || err('Close this page with the X at the top.'))
  if (at('[data-skip]')) return e.preventDefault(), onward()
  const b = at('[data-go], [data-link]')
  if (b) {
    b.disabled = true
    try {
      if (b.matches('[data-go]')) {
        openOut((await api('/api/go/new', { initData })).url)
        setTimeout(() => tgPost('web_app_close'), 600)
      } else {
        await api('/api/tg/link', { initData })
        // Telegram asks the person here whether the bot may write to them; without it no alert can arrive
        tgPost('web_app_request_write_access')
        return onward()
      }
    } catch (x) {
      err(x.message)
    }
    b.disabled = false
    return
  }
  if (!at('[data-unlink]')) return
  await api('/api/tg/unlink', {}).catch(() => null)
  start()
})
start()

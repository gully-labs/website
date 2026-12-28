// The team portal as a Telegram Mini App (opened from @GullyLabsBot). Telegram passes the signed initData in the URL
// hash (#tgWebAppData=...); it is kept for this tab only and sent to the server, which checks it with the bot token
// before linking the member's Telegram for alerts. A passkey does not work in Telegram's own browser (owner
// 2026-12-28: 0 of 10 people had linked), so signing in to link happens in the person's own browser (server/golink.mjs).
import { ICONS, createElement } from '/vendor/lucide.js'
import { signInIcon } from '/vendor/signin-icons/signin-icons.js'

ICONS.unlink ??= [['path', { d: 'm18.84 12.25 1.72-1.71h-.02a5.004 5.004 0 0 0-.12-7.07 5.006 5.006 0 0 0-6.95 0l-1.72 1.71' }], ['path', { d: 'm5.17 11.75-1.71 1.71a5.004 5.004 0 0 0 .12 7.07 5.006 5.006 0 0 0 6.95 0l1.71-1.71' }], ['line', { x1: '8', x2: '8', y1: '2', y2: '5' }], ['line', { x1: '2', x2: '5', y1: '8', y2: '8' }], ['line', { x1: '16', x2: '16', y1: '19', y2: '22' }], ['line', { x1: '19', x2: '22', y1: '16', y2: '16' }]]
ICONS.history ??= [['path', { d: 'M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8' }], ['path', { d: 'M3 3v5h5' }], ['path', { d: 'M12 7v5l4 2' }]]
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const ic = (name) => {
  const el = createElement(ICONS[name] ?? ICONS['circle-help'])
  el.setAttribute('class', 'i')
  el.setAttribute('aria-hidden', 'true')
  return el.outerHTML
}
const root = document.getElementById('tg')
const logos = root.innerHTML.split('<p')[0]
const fmtTime = (ts) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(ts) + ' PT'

// initData: from the hash on first open, then from this tab's storage (the sign-in round trip drops the hash)
const hash = new URLSearchParams(location.hash.slice(1))
// A button under an alert names the page it is about (/tg?to=/messages/3). Only pages of the portal, never another address.
const PAGES = /^\/(messages|announcements|learn|tasks|points|claims|payouts|applications|routines|me)?(\/(\d{1,12}|open|review))?$/
const to = new URLSearchParams(location.search).get('to')
if (to && PAGES.test(to)) sessionStorage.setItem('tg-to', to)
if (hash.get('tgWebAppData')) {
  sessionStorage.setItem('tg-init', hash.get('tgWebAppData'))
  history.replaceState(null, '', location.pathname)
}
const initData = sessionStorage.getItem('tg-init') || ''
// Telegram Mini App bridge: tell the app the page is ready and may use the full height (no third-party script)
const tgPost = (type, data = {}) => {
  try {
    if (window.TelegramWebviewProxy?.postEvent) window.TelegramWebviewProxy.postEvent(type, JSON.stringify(data))
    else if (window.external?.notify) window.external.notify(JSON.stringify({ eventType: type, eventData: data }))
    else if (window.parent !== window) window.parent.postMessage(JSON.stringify({ eventType: type, eventData: data }), 'https://web.telegram.org')
  } catch {
    /* outside Telegram */
  }
}
tgPost('web_app_ready')
tgPost('web_app_expand')

let csrf = ''
async function api(path, body) {
  const r = await fetch(path, { method: body ? 'POST' : 'GET', headers: body ? { 'content-type': 'application/json', 'x-csrf': csrf } : {}, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw Object.assign(new Error(j.message || `Error ${r.status}`), { status: r.status, code: j.code })
  return j
}

function signedOut() {
  root.innerHTML = `${logos}
    <div><h1>Team portal</h1><p class="muted" style="margin-top:6px">Sign in once in your own browser. Your tasks and alerts then come to this chat.</p></div>
    ${initData ? `<button class="btn pri" data-go style="min-height:48px;justify-content:center">${ic('external-link')}Open my browser</button><p class="note warn" data-goerr hidden></p>` : ''}
    <div data-signin-options class="stack" style="gap:10px">
      <a class="sso" href="/auth/start?next=/tg" data-signin-option="gullyid"><span>${initData ? 'Sign in here instead' : 'Sign in with Oriden'}</span></a>
      <span class="sso off" aria-disabled="true" data-signin-option="telegram"><span>Sign in with Telegram</span><span class="chip warn" style="margin-left:auto">Soon</span></span>
    </div>
    <p class="hint">Your passkey works in your own browser. New here? <a href="https://t.me/GullyLabsBot?start=apply">Apply in the bot</a>. Help: <a href="mailto:team@gullylabs.xyz">team@gullylabs.xyz</a></p>`
  for (const o of root.querySelectorAll('[data-signin-option]')) o.prepend(signInIcon(o.dataset.signinOption, { base: '/vendor/signin-icons/', theme: 'auto' }))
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

async function signedIn(me) {
  let t = await api('/api/tg')
  const next = sessionStorage.getItem('tg-to')
  let linkNote = ''
  if (t.bot && !t.linked && initData) {
    try {
      t = { ...t, ...(await api('/api/tg/link', { initData })) }
      // Telegram asks the person here whether the bot may write to them; without it no alert can arrive
      tgPost('web_app_request_write_access')
      linkNote = `<p class="note good">${ic('check')}<span>Telegram linked. Press Allow when Telegram asks if @${esc(t.botName)} may message you.</span></p>`
    } catch (e) {
      linkNote = `<p class="note warn">${ic('circle-alert')}<span>${esc(e.message)}</span></p>`
    }
  }
  if (next) {
    sessionStorage.removeItem('tg-to')
    return location.replace(next)
  }
  const status = !t.bot
    ? `<p class="note warn">${ic('clock')}<span><b>Not connected.</b> @${esc(t.botName)} sends nothing yet. The pages above work now.</span></p>`
    : t.linked
      ? `<div class="item"><span class="ic ok">${ic('check')}</span><span><span class="t">Linked${t.username ? ` to @${esc(t.username)}` : ''}</span><span class="s">Since ${fmtTime(t.linkedAt)}</span></span>
         <label class="switch"><input type="checkbox" data-alerts ${t.alerts ? 'checked' : ''}><span>Alerts</span></label></div>`
      : `<p class="note warn">${ic('send')}<span>Open this page in the Telegram app to link it: <a href="${esc(t.appLink)}">${esc(t.appLink.replace('https://', ''))}</a></span></p>`
  const links = [['/', 'Today', 'house'], ['/tasks', 'Tasks', 'circle-check'], ['/messages', 'Messages', 'mail'], ['/announcements', 'Announcements', 'megaphone'], me.areas?.points ? ['/points', 'Points', 'coins'] : null, me.areas?.claims ? ['/claims', 'Claims', 'gift'] : null, me.member?.role === 'owner' ? ['/payouts', 'Pay runs', 'layers'] : null, ['/me', 'Me', 'user']].filter(Boolean)
  root.innerHTML = `${logos}
    <div><h1>Hi${me.member?.name ? ` ${esc(me.member.name.split(' ')[0])}` : ''}</h1><p class="muted" style="margin-top:6px">The team portal, inside Telegram.</p></div>
    <nav class="tglinks" aria-label="Portal">${links.map(([h, l, i]) => `<a class="btn" href="${h}">${ic(i)}${l}</a>`).join('')}</nav>
    <section class="card"><h2>${ic('bell')}Alerts from @${esc(t.botName)}</h2>${linkNote}${status}
      <div class="list">${KINDS.map(([i, l, s]) => `<div class="item"><span class="ic">${ic(i)}</span><span><span class="t">${l}</span><span class="s">${s}</span></span></div>`).join('')}</div>
      ${t.linked ? `<button class="btn sm" data-unlink style="margin-top:12px">${ic('unlink')}Unlink Telegram</button>` : ''}
    </section>
    <section class="card"><h2>${ic('history')}Last alerts</h2>${t.recent?.length ? `<div class="list">${t.recent.map((r) => `<div class="item"><span class="ic">${ic(r.sent ? 'check' : r.error ? 'circle-alert' : 'clock')}</span><span><span class="t">${esc(r.text)}</span><span class="s">${fmtTime(r.at)}${r.error ? ` · ${esc(r.error)}` : r.sent ? '' : ' · waiting to send'}</span></span></div>`).join('')}</div>` : `<p class="muted">None yet. They show here as they are sent.</p>`}</section>
    <p class="hint">Telegram sign-in: <span class="chip warn">Soon</span> You are signed in with Oriden.</p>`
}

async function main() {
  let me
  try {
    me = await api('/api/me')
    csrf = me.csrf
  } catch (e) {
    if (e.status === 401) return signedOut()
    root.innerHTML = `${logos}<p class="note warn">${ic('circle-alert')}<span>${esc(e.message)}</span></p>`
    return
  }
  await signedIn(me)
}

root.addEventListener('change', async (e) => {
  if (!e.target.matches('[data-alerts]')) return
  e.target.disabled = true
  try {
    await api('/api/tg/alerts', { on: e.target.checked })
  } catch (err) {
    e.target.checked = !e.target.checked
  }
  e.target.disabled = false
})
root.addEventListener('click', async (e) => {
  const go = e.target.closest('[data-go]')
  if (go) {
    go.disabled = true
    try {
      const { url } = await api('/api/go/new', { initData })
      tgPost('web_app_open_link', { url })
      setTimeout(() => tgPost('web_app_close'), 600)
    } catch (err) {
      const n = root.querySelector('[data-goerr]')
      n.textContent = err.message
      n.hidden = false
    }
    go.disabled = false
    return
  }
  if (!e.target.closest('[data-unlink]')) return
  await api('/api/tg/unlink', {}).catch(() => null)
  sessionStorage.removeItem('tg-init')
  main()
})
main()

// The page between @GullyLabsBot and the phone's own browser (server/golink.mjs says why). Four faces:
//   inside Telegram       one button that opens this same page in the person's own browser, where a passkey works
//   /go/<token>           which Telegram account this is for, and Continue
//   /go                   after the sign-in: both accounts by name, "Link them?", then back to the bot
//   /apply/sign/<token>   the wallet signature of an application, in any browser that has the wallet
import { icon, $ } from '/pub.js'
import { signInIcon } from '/vendor/signin-icons/signin-icons.js'
import { SIGN } from '/gowallet.js'

const BOT = 'https://t.me/GullyLabsBot'
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const ic = (n) => icon(n).outerHTML
const root = $('#go')
const path = location.pathname.replace(/\/$/, '')
const token = /^\/go\/([A-Za-z0-9_-]{43})$/.exec(path)?.[1] ?? null
const x = new URLSearchParams(location.search)

export async function api(url, body) {
  const r = await fetch(url, { method: body ? 'POST' : 'GET', headers: body ? { 'content-type': 'application/json', 'x-go': '1' } : {}, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' }).catch(() => null)
  if (!r) throw new Error('No connection. Try again.')
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw Object.assign(new Error(j.message || 'That did not work. Try again.'), { code: j.code, status: r.status })
  return j
}
/** One screen. `actions`: html of the buttons; `on`: what each data-do does. */
function draw(title, lead, body = '', actions = '', on = {}) {
  root.innerHTML = `<h1 tabindex="-1">${title}</h1>${lead ? `<p class="lead">${lead}</p>` : ''}${body}<p class="msg bad" id="err" role="alert" hidden></p>${actions}`
  root.onclick = async (e) => {
    const b = e.target.closest('[data-do]')
    if (!b || b.disabled) return
    e.preventDefault()
    b.disabled = true
    $('#err').hidden = true
    try {
      await on[b.dataset.do](b)
    } catch (err) {
      if (err.code === 'link_dead') return dead(err.message)
      $('#err').textContent = err.message
      $('#err').hidden = false
    }
    b.disabled = false
  }
  $('h1', root).focus({ preventScroll: true })
}
const tg = (t) => (t.username ? `@${esc(t.username)}` : esc(t.name || 'your Telegram account'))
const button = (label, act, i = 'arrow-right', cls = 'pri') => `<button type="button" class="btn ${cls}" data-do="${act}">${label}${ic(i)}</button>`
const back = (label = 'Back to Telegram', cls = 'pri', start = '') => `<a class="btn ${cls}" href="${BOT}${start}">${label}${ic('arrow-right')}</a>`
function dead(why) {
  draw('This link is over', esc(why), '', back('Open the bot', 'pri', '?start=portal'))
}

/* ------------------------------------------------------ inside Telegram --- */

const mini = /tgWebApp/.test(location.hash) || !!window.TelegramWebviewProxy || /[?&#]tgWebApp/.test(location.href)
const inTelegram = mini || !!window.TelegramWebviewProxyProto || /Telegram/i.test(navigator.userAgent)
const post = (type, data = {}) => {
  if (window.TelegramWebviewProxy?.postEvent) window.TelegramWebviewProxy.postEvent(type, JSON.stringify(data))
  else if (window.external && 'notify' in window.external) window.external.notify(JSON.stringify({ eventType: type, eventData: data }))
  else if (window.parent !== window) window.parent.postMessage(JSON.stringify({ eventType: type, eventData: data }), 'https://web.telegram.org')
}
function outOfTelegram() {
  const url = `${location.origin}${location.pathname}`
  if (mini) (post('web_app_ready'), post('web_app_expand'))
  // Telegram's plain page view has no bridge: each phone has its own way to hand a link to its browser
  const away = /Android/i.test(navigator.userAgent) ? `intent://${location.host}${location.pathname}#Intent;scheme=https;action=android.intent.action.VIEW;end` : /iPhone|iPad/i.test(navigator.userAgent) ? url.replace(/^https:/, 'x-safari-https:') : url
  draw('Open your browser', 'Your passkey works there, not inside Telegram.', '', `${mini ? button('Open my browser', 'open', 'external-link') : `<a class="btn pri" href="${esc(away)}">Open my browser${ic('external-link')}</a>`}<button type="button" class="linkbtn" data-do="copy">${ic('copy')}<span>Copy the link instead</span></button>`, {
    open: () => (post('web_app_open_link', { url }), setTimeout(() => post('web_app_close'), 600)),
    copy: async (b) => {
      await navigator.clipboard.writeText(url).catch(() => { throw new Error('Copying did not work here. Use the button above.') })
      $('span', b).textContent = 'Copied. Paste it in your browser.'
    },
  })
}

/* ----------------------------------------------------------- the steps --- */

const FIRST = {
  team: ['Link your Telegram', 'Sign in with Oriden. Then you say yes, and the bot opens your tasks.'],
  apply: ['Sign in to apply', 'Sign in with Oriden, or make your free account. Then you go on in the chat.'],
  x: ['Connect X', 'X asks if we may read your profile. We cannot post for you.'],
  wallet: ['Sign with your wallet', 'One free message, no payment. It shows the wallet is yours.'],
}
async function first() {
  const d = await api(`/api/go/${token}`)
  const [title, lead] = FIRST[d.step]
  draw(title, lead, `<ul class="go-two"><li data-mark="telegram"><span><b>${tg(d.telegram)}</b><small>The Telegram account that asked for this link</small></span></li></ul>`, `${button('Continue', 'go')}<p class="hint">Not your Telegram? Close this page. Never open a link like this from somebody else.</p>`, {
    go: async () => location.assign((await api(`/api/go/${token}`, {})).next),
  })
  marks()
}
const marks = () => {
  for (const li of root.querySelectorAll('[data-mark]')) li.prepend(signInIcon(li.dataset.mark, { base: '/vendor/signin-icons/', theme: 'auto' }))
}
const again = '<a class="linkbtn" href="/auth/start?next=/go">Sign in with another account</a>'
const WHY = {
  no_invite: 'That Oriden account is not on the team. Use the email your invite was sent to, or apply to join.',
  removed: 'That Oriden account is not on the team any more.',
  closed: 'That Oriden account is not on the team, and applications are closed right now.',
}
async function second(note = '') {
  if (WHY[x.get('e')]) return draw('Nothing was linked', WHY[x.get('e')], '', `${x.get('e') === 'no_invite' ? back('Apply in the bot', 'pri', '?start=apply') : back()}<a class="linkbtn" href="/auth/start?next=/go&as=team">Sign in with another account</a>`)
  if (x.get('x') === 'linked') return done('X is connected', 'The bot has your next question.')
  const d = await api('/api/go')
  if (x.get('x') || d.notice) return draw('X was not connected', esc(d.notice ?? 'X checks are paused right now. Type your handle in the chat instead.'), '', `<a class="btn pri" href="/apply/x/start">Try again${ic('refresh-cw')}</a>${back('Back to Telegram', '')}`)
  if (!d.account) return draw('Sign in first', 'You are not signed in here.', '', `<a class="btn pri" href="/auth/start?next=/go">Continue with Oriden${ic('arrow-right')}</a>`)
  if (d.mismatch) return draw('That is another account', 'This application was started with a different Oriden account.', '', `<a class="btn pri" href="/auth/start?next=/go">Sign in with another account${ic('arrow-right')}</a>${back('Back to Telegram', '')}`)
  if (d.step === 'x') return location.replace('/apply/x/start')
  const member = d.account.kind === 'member'
  const name = esc(d.account.name || d.account.email || 'your Oriden account')
  draw(d.already ? 'Linked already' : `Link ${tg(d.telegram)} to ${name}?`, d.already ? 'This Telegram account is yours in the bot.' : member ? 'The bot then shows your tasks and pay in that chat.' : d.step === 'team' ? 'You are not on the team yet. You can apply in that chat.' : 'Your application then goes on in that chat.',
    `${note ? `<p class="msg info">${ic('info')}<span>${esc(note)}</span></p>` : ''}<ul class="go-two"><li data-mark="telegram"><span><b>${tg(d.telegram)}</b><small>Telegram</small></span></li><li data-mark="gullyid"><span><b>${name}</b><small>${esc(d.account.email && d.account.name ? d.account.email : member ? 'On the team' : 'Oriden')}</small></span></li></ul>${d.replaces ? `<p class="msg info">${ic('info')}<span>This replaces ${d.replaces.includes(' ') ? esc(d.replaces) : `@${esc(d.replaces)}`}, linked now.</span></p>` : ''}`,
    `${button(d.already ? 'Back to Telegram' : 'Yes, link them', 'yes')}<p class="hint">Only say yes if that is your own Telegram account.</p>${again}`, {
      yes: async () => {
        let url
        try {
          ;({ url } = await api('/api/go/confirm', { link: d.link }))
        } catch (e) {
          if (e.code !== 'link_changed') throw e
          return second(e.message) // the names again, for the link this browser holds now
        }
        draw('One tap left', 'Press Start in Telegram. That proves the chat is yours.', '', `<a class="btn pri" href="${esc(url)}" data-tg>Open Telegram${ic('arrow-right')}</a><p class="hint">Works for 10 minutes, once, and only in ${tg(d.telegram)}.</p>`)
        location.assign(url)
      },
    })
  marks()
}
export function done(title, lead) {
  draw(title, lead, '', back())
  root.insertAdjacentHTML('afterbegin', `<span class="go-ok">${ic('check')}</span>`)
}

/* ---------------------------------------------------------------- start --- */

const NEXT = { dark: 'light', light: 'system', system: 'dark' }
const themeBtn = $('[data-theme-next]')
const theme = () => { try { return localStorage.getItem('team-theme') || 'dark' } catch { return 'dark' } }
function paint() {
  const t = theme()
  document.documentElement.dataset.theme = t === 'system' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : t
  themeBtn.replaceChildren(icon({ dark: 'moon', light: 'sun', system: 'monitor' }[t]))
  themeBtn.setAttribute('aria-label', `Theme: ${t}. Change theme`)
}
themeBtn.addEventListener('click', () => { try { localStorage.setItem('team-theme', NEXT[theme()]) } catch { /* private window */ } paint() })
paint()

const sign = /^\/apply\/sign\/([A-Za-z0-9_-]{40,50})$/.exec(path)?.[1]
const start = async () => (inTelegram ? outOfTelegram() : sign ? SIGN({ token: sign, draw, button, back, done, api, esc, ic }) : token ? first() : second())
start().catch((e) => (e.code === 'link_dead' ? dead(e.message) : draw('This page did not load', esc(e.message), '', `<a class="btn pri" href="">Try again${ic('refresh-cw')}</a>`)))

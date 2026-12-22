// The apply page: one screen, four ticks. Every step is saved on the server as it is done, so a person who leaves and
// signs in again continues where they stopped. No framework, no build. The same file draws the small "sign in your
// wallet app" page at /apply/sign/<one-time link>.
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
const short = (a) => `${a.slice(0, 6)}…${a.slice(-4)}`
const num = (n) => Number(n).toLocaleString('en-US')

let S = null // the application as the server last sent it
let csrf = ''
const ui = { busy: null, xErr: null, postErr: null, walletErr: null, posted: false, needLink: false, wallets: [], linkBox: null, hand: null, fresh: new Set(), submitErr: null }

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
  if (!r.ok) throw Object.assign(new Error(j?.message || 'That did not work. Try again.'), { code: j?.code, status: r.status })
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
const termsBox = () => `<details class="more" data-terms ${ui.termsOpen ? 'open' : ''}><summary>${ic('external-link')}Read the ambassador terms (draft)</summary><div class="ap-terms-text">${ui.termsHtml ?? '<p class="hint">Loading…</p>'}</div></details>`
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

/* ------------------------------------------------------------------- steps */
const ORDER = ['x', 'post', 'wallet', 'review']
const at = (step) => ORDER.indexOf(S.step) // -1 once sent
const state = (i) => (S.step === 'review' || at() > i || at() === -1 ? 'done' : at() === i ? 'now' : 'next')
const stepLi = (n, key, st, title, body) => `<li class="ap-step is-${st} ${ui.fresh.has(key) ? 'is-fresh' : ''}" data-step="${key}"><span class="ap-mark" aria-hidden="true">${st === 'done' ? ic('check') : n}</span><div class="sbody"><h2>${title}${st === 'done' ? '<span class="sr"> (done)</span>' : st === 'now' ? '<span class="sr"> (current step)</span>' : ''}</h2>${body}</div></li>`

function stepOriden() {
  const who = S.name || S.email
  return stepLi(1, 'oriden', 'done', 'Sign in with Oriden', `<p class="fact">${who ? `Signed in as <b>${esc(who)}</b>` : 'Signed in'}</p>`)
}

function stepX() {
  const st = state(0)
  if (st === 'done') return stepLi(2, 'x', st, 'Connect X', `<p class="fact"><b>@${esc(S.x.handle)}</b>, ${num(S.x.followers)} followers</p>${S.status === 'draft' ? `<div class="acts"><button class="linkbtn" data-x-disconnect>Use another X account</button></div>` : ''}`)
  const need = `An account at least ${S.min.ageDays} days old with ${num(S.min.followers)} followers.`
  const body = S.xOn
    ? `<div class="pane"><p>X tells us your handle, account age and follower count. We cannot post or read your messages.</p>${msg('bad', ui.xErr)}<div class="acts"><a class="btn pri wide" href="/apply/x/start" data-x-connect>${mark('x')}Connect X</a></div><p class="hint">${need}</p></div>`
    : `<div class="pane"><div class="acts"><span class="chip warn">${ic('clock')}Opens soon</span></div><p>X verification is being set up, so applications cannot be sent yet. Your place is saved: sign in again later and continue from here.</p><div class="acts"><button class="btn wide" disabled>${mark('x')}Connect X</button></div><p class="hint">${need}</p></div>`
  return stepLi(2, 'x', st, 'Connect X', body)
}

function postHtml() {
  const [a, b] = S.post.text.split(S.post.code)
  return `<div class="xpost"><div class="xwho">${mark('x')}<span><b>@${esc(S.x.handle)}</b> will post</span></div><p class="txt">${esc(a)}<span class="code">${esc(S.post.code)}</span>${esc(b ?? '')}</p></div>`
}
function stepPost() {
  const st = state(1)
  if (st === 'next') return stepLi(3, 'post', st, 'Post to verify', '')
  if (st === 'done') return stepLi(3, 'post', st, 'Post to verify', `<p class="fact">Post found with your code <b class="mono">${esc(S.post.code)}</b>${S.post.url ? `. <a href="${esc(S.post.url)}" target="_blank" rel="noopener">View post</a>` : ''}</p>`)
  const canAuto = S.post.autoLeft > 0 && !ui.needLink
  const checking = ui.busy === 'post'
  return stepLi(
    3,
    'post',
    st,
    'Post to verify',
    `<div class="pane"><p>Post this from your account. The code proves the account is yours. You can delete the post after a decision.</p>${postHtml()}
    <div class="acts"><a class="btn ${ui.posted ? '' : 'pri'} wide" href="${esc(S.post.intentUrl)}" target="_blank" rel="noopener" data-post-open>${mark('x')}${ui.posted ? 'Open the post again' : 'Post on X'}</a>${ui.posted && canAuto ? `<button class="btn pri wide" data-post-check ${checking ? 'disabled' : ''}>${spinner(checking, 'search')}${checking ? 'Checking X' : 'Check my post'}</button>` : ''}</div>
    ${msg(ui.postErr?.kind ?? 'bad', ui.postErr?.text)}
    ${ui.posted || !canAuto ? `<label class="lr-l" for="f-posturl">${canAuto ? 'Or paste the link to your post' : 'Paste the link to your post'}</label><div class="linkrow"><input id="f-posturl" name="posturl" inputmode="url" autocomplete="off" spellcheck="false" placeholder="https://x.com/${esc(S.x.handle)}/status/…"><button class="btn ${canAuto ? '' : 'pri'}" data-post-link ${checking ? 'disabled' : ''}>${spinner(checking && !canAuto, 'link')}Check link</button></div>` : ''}</div>`,
  )
}

const COARSE = matchMedia('(pointer: coarse)').matches
const DEEP = [
  ['MetaMask', (u) => `https://metamask.app.link/dapp/${u.replace(/^https?:\/\//, '')}`],
  ['Coinbase Wallet', (u) => `https://go.cb-w.com/dapp?cb_url=${encodeURIComponent(u)}`],
  ['Trust Wallet', (u) => `https://link.trustwallet.com/open_url?coin_id=60&url=${encodeURIComponent(u)}`],
]
function stepWallet() {
  const st = state(2)
  if (st === 'next') return stepLi(4, 'wallet', st, 'Payout wallet', '')
  if (st === 'done') return stepLi(4, 'wallet', st, 'Payout wallet', `<p class="fact"><b class="mono">${short(S.wallet.address)}</b> signed ${fmtDay(S.wallet.at)}</p>${S.status === 'draft' ? `<div class="acts"><button class="linkbtn" data-wallet-remove>Use another wallet</button></div>` : ''}`)
  const signing = ui.busy === 'wallet'
  const found = ui.wallets.map((w, i) => `<button class="btn ${i === 0 ? 'pri' : ''}" data-wallet-connect="${i}" ${signing ? 'disabled' : ''}>${w.icon ? `<img class="wimg" src="${esc(w.icon)}" alt="">` : mark('wallet')}${signing && ui.busyWallet === i ? 'Waiting for your wallet' : `Sign with ${esc(w.name)}`}</button>`).join('')
  const link = ui.linkBox
    ? `<div class="wlist">${COARSE ? DEEP.map(([n, f]) => `<a class="btn" href="${esc(f(ui.linkBox.url))}" rel="noopener">${mark('wallet')}Open in ${n}</a>`).join('') : ''}<button class="btn" data-copy="${esc(ui.linkBox.url)}">${ic('copy')}${COARSE ? 'Copy the link for another wallet' : 'Copy the one-time link'}</button></div><p class="hint">The link works once, until ${fmtTime(ui.linkBox.expiresAt)}. ${COARSE ? 'Sign there' : 'Open it in the browser of your wallet, sign there'}, then come back to this page.</p>`
    : `<button class="btn ${found ? '' : 'pri'} wide" data-wallet-link ${ui.busy === 'link' ? 'disabled' : ''}>${ic('smartphone')}${COARSE ? 'Use a wallet app on this phone' : 'Sign on your phone or in another browser'}</button>`
  const hand = ui.hand
    ? `<p class="hint">Sign this exact message in your wallet (Sign message), then paste the signature. It works for 10 minutes.</p><pre class="signmsg">${esc(ui.hand.message)}</pre><div class="acts"><button class="btn" data-copy="${esc(ui.hand.message)}">${ic('copy')}Copy message</button></div><label class="lr-l" for="f-sig">Signature</label><div class="linkrow"><input id="f-sig" name="sig" class="mono" autocomplete="off" spellcheck="false" placeholder="0x…"><button class="btn pri" data-hand-save>${ic('check')}Save</button></div>`
    : `<label class="lr-l" for="f-addr">Wallet address</label><div class="linkrow"><input id="f-addr" name="addr" class="mono" autocomplete="off" spellcheck="false" placeholder="0x…"><button class="btn" data-hand-msg>${ic('arrow-right')}Get the message</button></div>`
  return stepLi(
    4,
    'wallet',
    st,
    'Payout wallet',
    `<div class="pane"><p>Sign one message to prove the wallet is yours. It is free and sends no transaction. Payouts are sent in USDC on Base.</p>${msg('bad', ui.walletErr)}
    ${found ? `<div class="wlist">${found}</div>` : ''}${link}
    <details class="more" ${ui.hand ? 'open' : ''}><summary>${ic('key')}Sign by hand</summary><div>${hand}</div></details>
    <p class="hint">Changing the wallet later needs a new signature and holds your next payout for 48 hours.</p></div>`,
  )
}

function sendPane() {
  if (S.step !== 'review') return ''
  return `<section class="pane" aria-label="Send application">${msg('bad', ui.submitErr)}<label class="ap-terms"><input type="checkbox" name="terms"><span>I read the ambassador terms. They are a draft and not in force yet.</span></label>${termsBox()}<div class="acts"><button class="btn pri wide" data-submit ${ui.busy === 'submit' ? 'disabled' : ''}>${spinner(ui.busy === 'submit', 'send')}Send application</button></div></section>`
}

const summary = () => `<div class="pane sum"><div><span class="k">X</span>${mark('x')}<b>@${esc(S.x.handle)}</b></div><div><span class="k">Wallet</span>${mark('wallet')}<b class="mono">${short(S.wallet.address)}</b></div>${S.email ? `<div><span class="k">Email</span><b>${esc(S.email)}</b></div>` : ''}</div>`

function draw() {
  document.title = S.status === 'submitted' ? 'Application received | Gully Labs ambassadors' : 'Apply | Gully Labs ambassadors'
  let main
  if (S.status === 'submitted' || S.status === 'approved') {
    const ok = S.status === 'approved'
    main = `<div class="ap-head"><h1>${ok ? 'You are in' : 'Application received'}</h1><p>${ok ? 'Your application was approved. Open the portal to start.' : `The owner reads every application. The answer shows on this page${S.email && S.mail ? ` and is emailed to ${esc(S.email)}` : ''}.`}</p></div>
    <ol class="track" aria-label="Status"><li class="on">Received<small>${fmtDay(S.submittedAt)}</small></li><li class="${ok ? 'on' : 'cur'}">Being read</li><li class="${ok ? 'on' : ''}">${ok ? 'Approved' : 'Decision'}${ok && S.decidedAt ? `<small>${fmtDay(S.decidedAt)}</small>` : ''}</li></ol>
    ${ok ? `<div class="acts"><a class="btn pri wide" href="/apply">${ic('arrow-right')}Open the portal</a></div>` : ''}${summary()}
    <p class="hint">${S.payoutsOpen ? '' : 'Payouts open soon. '}Keep the verification post up until you have an answer.</p>`
  } else if (S.status === 'rejected') {
    const can = Date.now() >= S.againFrom
    main = `<div class="ap-head"><h1>Not accepted this time</h1><p>${S.reason ? `Reason: ${esc(S.reason)}` : 'The owner did not give a reason.'}</p></div>
    <ol class="track" aria-label="Status"><li class="on">Received<small>${fmtDay(S.submittedAt)}</small></li><li class="on">Read</li><li class="on">Not accepted<small>${fmtDay(S.decidedAt)}</small></li></ol>
    <div class="pane"><p>${can ? 'You can apply again now. Every step is done again.' : `You can apply again from ${fmtDay(S.againFrom)}.`}</p><div class="acts"><button class="btn ${can ? 'pri' : ''} wide" data-again ${can ? '' : 'disabled'}>${ic('refresh-cw')}Apply again</button></div></div>`
  } else {
    const left = ORDER.length - 1 - Math.max(0, at())
    main = `<div class="ap-head"><h1>Apply to be a Gully Labs ambassador</h1><p>${S.open ? 'Prove your X account and add a payout wallet. The owner reads every application.' : 'Applications are closed right now. What you have done is saved.'}</p><div class="ap-facts"><span class="chip">${ic('circle-check')}${S.step === 'review' ? 'Ready to send' : `${left} ${left === 1 ? 'step' : 'steps'} left`}</span>${S.payoutsOpen ? '' : `<span class="chip warn">${ic('clock')}Payouts open soon</span>`}</div></div>
    <ol class="ap-steps">${stepOriden()}${stepX()}${stepPost()}${stepWallet()}</ol>${sendPane()}
    <p class="hint">Were you invited to the team? Sign out and sign in with the email your invite was sent to.</p>`
  }
  // keep what the person typed across a redraw
  const keep = Object.fromEntries([...root.querySelectorAll('input[name]')].map((i) => [i.name, i.type === 'checkbox' ? i.checked : i.value]))
  const focus = document.activeElement?.getAttribute?.('name')
  root.innerHTML = `${top(true)}<main class="ap">${main}${foot()}</main>`
  for (const [k, v] of Object.entries(keep)) {
    const i = root.querySelector(`input[name="${k}"]`)
    if (i) i.type === 'checkbox' ? (i.checked = v) : (i.value = v)
  }
  if (focus) root.querySelector(`input[name="${focus}"]`)?.focus()
  ui.fresh.clear()
}

/** Takes a new server answer; a step that just became done gets its tick drawn in. */
function take(next) {
  const before = S
  S = { ...S, ...next }
  if (before) {
    if (!before.x && S.x) ui.fresh.add('x')
    if (!before.post?.verified && S.post?.verified) ui.fresh.add('post')
    if (!before.wallet && S.wallet) ui.fresh.add('wallet')
  }
  draw()
}
async function refresh() {
  try {
    const j = await api('/api/apply')
    csrf = j.csrf
    if (S && S.status === 'submitted' && j.status === 'approved') return location.reload() // the server opens the portal
    take(j)
  } catch {
    /* next time */
  }
}

/* -------------------------------------------------------------- the wallet */
// EIP-6963: wallets in this browser announce themselves with their own name and icon.
function findWallets() {
  const seen = new Map()
  const push = () => {
    ui.wallets = [...seen.values()]
    if (!ui.wallets.length && window.ethereum) ui.wallets = [{ name: 'your browser wallet', icon: null, provider: window.ethereum }]
    if (S?.step === 'wallet' || SIGN) (SIGN ? drawSign : draw)()
  }
  window.addEventListener('eip6963:announceProvider', (e) => {
    const d = e.detail
    if (!d?.info?.uuid || !d.provider) return
    seen.set(d.info.uuid, { name: String(d.info.name || 'Wallet').slice(0, 40), icon: /^data:image\//.test(d.info.icon ?? '') ? d.info.icon : null, provider: d.provider })
    push()
  })
  window.dispatchEvent(new Event('eip6963:requestProvider'))
  setTimeout(push, 400)
}
const walletWhy = (e) => (e?.code === 4001 || /reject|denied|cancel/i.test(e?.message ?? '') ? 'You cancelled in your wallet. Nothing was saved.' : e?.code === -32002 ? 'Your wallet is already asking. Open it and answer there.' : e?.message || 'The wallet did not answer. Try again.')
async function signWith(w, challenge, save) {
  const [addr] = await w.provider.request({ method: 'eth_requestAccounts' })
  if (!addr) throw new Error('The wallet did not share an address.')
  const ch = await challenge(addr)
  const signature = await w.provider.request({ method: 'personal_sign', params: [ch.message, addr] })
  return save({ nonce: ch.nonce, signature })
}

/* ------------------------------------------------------------------ clicks */
document.addEventListener('click', async (e) => {
  const on = (sel) => e.target.closest(sel)
  if (on('[data-theme-next]')) {
    setTheme(THEME_NEXT[themeNow()])
    return SIGN ? drawSign() : draw()
  }
  const cp = on('[data-copy]')
  if (cp) {
    try {
      await navigator.clipboard.writeText(cp.dataset.copy)
      toast('Copied', { kind: 'good', ms: 1600 })
    } catch {
      toast('Copy did not work. Select the text and copy it.', { kind: 'warning' })
    }
    return
  }
  if (SIGN) return signClick(e)
  if (on('[data-signout]')) {
    await api('/api/apply/signout', {}).catch(() => {})
    location.href = '/signin'
    return
  }
  if (on('[data-x-disconnect]')) {
    try {
      ui.posted = false
      ui.postErr = null
      ui.needLink = false
      take(await api('/api/apply/x/disconnect', {}))
    } catch (err) {
      toast(err.message, { kind: 'critical' })
    }
    return
  }
  if (on('[data-post-open]')) {
    ui.posted = true
    ui.postErr = null
    setTimeout(draw, 300)
    return
  }
  if (on('[data-post-check]')) return checkPost()
  if (on('[data-post-link]')) {
    const url = $('input[name=posturl]')?.value.trim()
    if (!url) {
      ui.postErr = { kind: 'bad', text: 'Paste the link to your post first.' }
      return draw()
    }
    return checkPost(url)
  }
  const wc = on('[data-wallet-connect]')
  if (wc) {
    ui.busy = 'wallet'
    ui.busyWallet = Number(wc.dataset.walletConnect)
    ui.walletErr = null
    draw()
    try {
      const out = await signWith(ui.wallets[ui.busyWallet], (address) => api('/api/apply/wallet/challenge', { address }), (b) => api('/api/apply/wallet', b))
      ui.busy = null
      take(out)
    } catch (err) {
      ui.busy = null
      ui.walletErr = err.status ? err.message : walletWhy(err)
      draw()
    }
    return
  }
  if (on('[data-wallet-link]')) {
    ui.busy = 'link'
    draw()
    try {
      ui.linkBox = await api('/api/apply/wallet/link', {})
      ui.walletErr = null
    } catch (err) {
      ui.walletErr = err.message
    }
    ui.busy = null
    return draw()
  }
  if (on('[data-hand-msg]')) {
    try {
      ui.hand = await api('/api/apply/wallet/challenge', { address: $('input[name=addr]').value.trim() })
      ui.walletErr = null
    } catch (err) {
      ui.walletErr = err.message
    }
    return draw()
  }
  if (on('[data-hand-save]')) {
    try {
      const out = await api('/api/apply/wallet', { nonce: ui.hand.nonce, signature: $('input[name=sig]').value.trim() })
      ui.hand = null
      take(out)
    } catch (err) {
      ui.walletErr = err.message
      if (err.code === 'stale') ui.hand = null
      draw()
    }
    return
  }
  if (on('[data-wallet-remove]')) {
    ui.linkBox = null
    try {
      take(await api('/api/apply/wallet/remove', {}))
    } catch (err) {
      toast(err.message, { kind: 'critical' })
    }
    return
  }
  if (on('[data-submit]')) {
    if (!$('input[name=terms]')?.checked) {
      ui.submitErr = 'Tick the box to say you read the ambassador terms.'
      return draw()
    }
    ui.busy = 'submit'
    ui.submitErr = null
    draw()
    try {
      const out = await api('/api/apply/submit', { terms: true })
      ui.busy = null
      take(out)
      scrollTo({ top: 0 })
    } catch (err) {
      ui.busy = null
      ui.submitErr = err.message
      draw()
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
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.target.tagName !== 'INPUT') return
  const btn = { posturl: '[data-post-link]', addr: '[data-hand-msg]', sig: '[data-hand-save]', saddr: '[data-s-msg]', ssig: '[data-s-save]' }[e.target.name]
  if (btn) $(btn)?.click()
})

async function checkPost(url) {
  if (ui.busy) return
  ui.busy = 'post'
  ui.postErr = null
  draw()
  try {
    const out = await api('/api/apply/post/check', url ? { url } : {})
    ui.busy = null
    if (out.needLink) ui.needLink = true
    ui.postErr = out.found ? null : { kind: out.needLink ? 'info' : 'bad', text: out.why }
    take(out)
  } catch (err) {
    ui.busy = null
    ui.postErr = { kind: 'bad', text: err.message }
    draw()
  }
}

/* --------------------------------------------- the one-time wallet sign page */
const SIGN = /^\/apply\/sign\/([A-Za-z0-9_-]{40,50})$/.exec(location.pathname)?.[1] ?? null
const sg = { state: 'loading', handle: null, err: null, hand: null, wallet: null, busy: false }
const sapi = (tail, body) => api(`/api/apply/sign/${SIGN}${tail}`, body)
function drawSign() {
  let body
  if (sg.state === 'loading') body = `<p class="hint">Opening…</p>`
  else if (sg.state === 'dead') body = `${msg('bad', sg.err)}<p>Go back to the apply page in your browser and tap “Use a wallet app on this phone” again.</p>`
  else if (sg.state === 'done') body = `${msg('good', `Wallet ${short(sg.wallet)} added.`)}<p>Go back to the apply page in your browser to send your application. You can close this page.</p>`
  else {
    const found = ui.wallets.map((w, i) => `<button class="btn ${i === 0 ? 'pri' : ''}" data-s-connect="${i}" ${sg.busy ? 'disabled' : ''}>${w.icon ? `<img class="wimg" src="${esc(w.icon)}" alt="">` : mark('wallet')}${sg.busy ? 'Waiting for your wallet' : `Sign with ${esc(w.name)}`}</button>`).join('')
    const hand = sg.hand
      ? `<pre class="signmsg">${esc(sg.hand.message)}</pre><div class="acts"><button class="btn" data-copy="${esc(sg.hand.message)}">${ic('copy')}Copy message</button></div><label class="lr-l" for="f-ssig">Signature</label><div class="linkrow"><input id="f-ssig" name="ssig" class="mono" autocomplete="off" spellcheck="false" placeholder="0x…"><button class="btn pri" data-s-save>${ic('check')}Save</button></div>`
      : `<label class="lr-l" for="f-saddr">Wallet address</label><div class="linkrow"><input id="f-saddr" name="saddr" class="mono" autocomplete="off" spellcheck="false" placeholder="0x…"><button class="btn" data-s-msg>${ic('arrow-right')}Get the message</button></div>`
    body = `<p>Sign one message to add this wallet to the application of <b>@${esc(sg.handle)}</b>. It is free and sends no transaction.</p>${msg('bad', sg.err)}${found ? `<div class="wlist">${found}</div>` : msg('info', 'No wallet in this browser. Open this link inside your wallet app, or sign by hand below.')}<details class="more" ${sg.hand || !found ? 'open' : ''}><summary>${ic('key')}Sign by hand</summary><div>${hand}</div></details>`
  }
  const keep = Object.fromEntries([...root.querySelectorAll('input[name]')].map((i) => [i.name, i.value]))
  root.innerHTML = `${top(false)}<main class="ap"><div class="ap-head"><h1>Add your payout wallet</h1></div><div class="pane">${body}</div>${foot()}</main>`
  for (const [k, v] of Object.entries(keep)) if (root.querySelector(`input[name="${k}"]`)) root.querySelector(`input[name="${k}"]`).value = v
}
async function signClick(e) {
  const on = (sel) => e.target.closest(sel)
  const fail = (err) => {
    sg.busy = false
    if (err.code === 'link_dead') sg.state = 'dead'
    sg.err = err.status ? err.message : walletWhy(err)
    drawSign()
  }
  const sc = on('[data-s-connect]')
  if (sc) {
    sg.busy = true
    sg.err = null
    drawSign()
    try {
      const out = await signWith(ui.wallets[Number(sc.dataset.sConnect)], (address) => sapi('/challenge', { address }), (b) => sapi('/save', b))
      Object.assign(sg, { state: 'done', wallet: out.wallet, busy: false })
      drawSign()
    } catch (err) {
      fail(err)
    }
    return
  }
  if (on('[data-s-msg]')) {
    try {
      sg.hand = await sapi('/challenge', { address: $('input[name=saddr]').value.trim() })
      sg.err = null
      drawSign()
    } catch (err) {
      fail(err)
    }
    return
  }
  if (on('[data-s-save]')) {
    try {
      const out = await sapi('/save', { nonce: sg.hand.nonce, signature: $('input[name=ssig]').value.trim() })
      Object.assign(sg, { state: 'done', wallet: out.wallet })
      drawSign()
    } catch (err) {
      if (err.code === 'stale') sg.hand = null
      fail(err)
    }
  }
}

/* ------------------------------------------------------------------- start */
const X_OK = { linked: 'X connected' }
async function start() {
  if (SIGN) {
    drawSign()
    findWallets()
    try {
      const j = await sapi('')
      Object.assign(sg, { state: 'ready', handle: j.handle })
    } catch (err) {
      Object.assign(sg, { state: 'dead', err: err.message })
    }
    return drawSign()
  }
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
  findWallets()
  // back from the X app or a wallet app: read the saved state again; one automatic post check if they went to post
  document.addEventListener('visibilitychange', async () => {
    if (document.hidden) return
    await refresh()
    if (S.step === 'post' && ui.posted && S.post.autoLeft > 0 && !ui.needLink && !ui.autoTried) {
      ui.autoTried = true
      checkPost()
    }
  })
  // while the application is being read, look for the answer once a minute
  setInterval(() => !document.hidden && S.status === 'submitted' && refresh(), 60_000)
}
start().catch((e) => {
  if (e.code !== 'signed_out') root.innerHTML = `${top(false)}<main class="ap">${msg('bad', 'This page did not load. Reload it.')}</main>`
})

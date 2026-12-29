// The Telegram bot's views: text and inline keyboards for every screen, the compact callback-route
// encoding, the 24h sparkline and the small per-chat view state. Pure: no Bot API call and no I/O here;
// telegram.mjs reads the data, picks the view and sends or edits the message.
//
// Navigation: every screen is one message edited in place. Each button carries its whole route in
// callback_data (at most 64 bytes), so a press works even after the in-memory state has expired:
//
//   m  m:t                     main menu (m:t: from the team side)       noop          the "Page x/y" label
//   x                          Close: takes the message away, never what it is about
//   stkc                       pick a chain              scq           type a contract address (force_reply)
//   tm:...                     the team's screens, answered by the team portal (telegram-team.mjs); here only when it is down
//   more   st   pr:<id>        products, status, one product (telegram-products.mjs)
//   ct                         write to the team (telegram-relay.mjs, the same as /contact)
//   stk                        stock tokens               stk:rh:p2     ticker grid, page 2
//   srch:rh                    search prompt (force_reply)
//   c:rh:NVDA:g2               stock card (from: g<page> grid, t top, m24/m1 movers, s search, x elsewhere)
//   al:rh:NVDA:g2[:2[:e]]      alert stepper: threshold → direction (p ▲ premium ≥ +X%, d ▼ discount ≤ −X%, e ↕ both) → summary
//   alx:rh:NVDA:g2             custom threshold prompt (force_reply)
//   alk:rh:NVDA:g2:2:e         create the alert
//   top                        top gaps                   mv:24h|mv:1h  movers
//   dc: dl: dla: dlk:          retired 2026-11-08 (the launch list, cards and launch-alert stepper): a short note
//   ma[:p2]                    my alerts                  ac:<id>       one alert
//   ap|ar|am|at:<id>           pause, resume, mute 24h, test        ad:<id> delete? → adx:<id> delete
//   ai                         Zayden prompt (force_reply)        aiq:<n> an example question
//   set                        settings      smu mute all 24h      snt:0|1 usage notices      sul → suly unlink
//   mute:<id>                  Mute 24h on an alert delivery (kept from the first bot)
//   bco | bci                  🔕 Stop announcements (on every broadcast) | switch them back on
//   san:0|1                    Settings: announcements off | on (private chats)
//   hm                         Holder Map: what it is, where it has data      sec  Gully Security, Score, monitors
//   all                        More: every screen that is not on the start card
//   mon[:p2]                   my security monitors       mo:<id>       one monitor
//   mop|mor|mom:<id>           pause, resume, mute 24h a monitor
//   mmu:<id>                   Mute 24h on a monitor alert delivery (never gated, like mute:<id>)
//
// Size (owner 2026-12-28, "bad ux"): a private message is at most 3 short lines (about 200 characters) and 5 buttons, plus
// one last row that only moves about or closes: Back, Menu, More, Close. No emoji and no arrows on buttons. The longer ones
// (lists to pick from, an answer, the line about risk) are named, with the reason, in scripts/lib/bot-messages.mjs, and
// scripts/test-bot-messages.mjs fails on any other. In a group a command gets one line and one button (telegram-group.mjs).
// A trailing "!" opens the route as a new message instead of editing (used on Zayden answers, so an
// answer is never overwritten by the next screen).

import { TZ, dayLA, timeLA } from './time-la.mjs'
import { holderHomeUrl, holderPageUrl, securityUrl } from './hosts.mjs'

export const SITE = 'https://gullylabs.xyz'
export const PORTAL = 'https://app.gullylabs.xyz'
/** The app's Settings, Telegram section: connecting this chat and every alert live there (src/pages/developers/TelegramSection.tsx). */
export const PORTAL_TELEGRAM = `${PORTAL}/#telegram`
export const PORTAL_BILLING = `${PORTAL}/#billing`
export const CHAIN_NAMES = { robinhood: 'Robinhood Chain', bsc: 'BNB Chain', solana: 'Solana' }
/** Tracker chain key <-> two-letter route code. */
export const CHAIN_OF = { rh: 'robinhood', bn: 'bsc', sl: 'solana' }
export const CODE_OF = { robinhood: 'rh', bsc: 'bn', solana: 'sl' }
/** The two-letter code of a chain named in a prompt (read back after a restart). */
export const codeOfName = (name) => (name === 'BNB Chain' ? 'bn' : name === 'Solana' ? 'sl' : 'rh')
export const GRID_PAGE = 12
export const LIST_MAX = 8
export const ALERTS_PAGE = 8
export const STATE_TTL_MS = 30 * 60_000

/* ------------------------------------------------------------ formatting --- */

/** HTML-escapes text for Telegram's HTML parse mode. */
export const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
export const chainName = (k) => CHAIN_NAMES[k] ?? k
export const stockUrl = (chain, ticker) => `${SITE}/tracker/${encodeURIComponent(chain)}/${encodeURIComponent(ticker)}`
const num = (n) => typeof n === 'number' && Number.isFinite(n)
export const signed = (n, d = 2) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(d)}`
export const usd = (n) => (num(n) ? `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : null)
export const usd0 = (n) => (num(n) ? `$${Math.round(n).toLocaleString('en-US')}` : null)
export const shortAddr = (a) => `${String(a).slice(0, 6)}…${String(a).slice(-4)}`
const shortChain = (k) => (k === 'robinhood' ? 'RH' : k === 'bsc' ? 'BNB' : k === 'solana' ? 'SOL' : k)

/** "just now", "4m ago", "2h ago", "3d ago". */
export function ago(iso, now = Date.now()) {
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return null
  const s = Math.max(0, Math.round((now - t) / 1000))
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86_400) return `${Math.floor(s / 3600)}h ago`
  return `${Math.floor(s / 86_400)}d ago`
}

/** How long until a time, for mutes: "for 24h", "for 3h", "for 20 min". */
export function forTime(iso, now = Date.now()) {
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return 'for now'
  const m = Math.max(1, Math.round((t - now) / 60_000))
  return m < 60 ? `for ${m} min` : `for ${Math.round(m / 60)}h`
}

/** A small dollar price: 2 decimals from $1 up, 3 significant digits below ($0.00123). */
export const usdSmall = (n) => (!num(n) ? null : n >= 1 ? usd(n) : `$${Number(n.toPrecision(3)).toLocaleString('en-US', { maximumSignificantDigits: 3, maximumFractionDigits: 12 })}`)

/** The gap in words: "NVDA token is <b>1.20% above</b> the real share price." */
export function gapSentence(ticker, gapPct) {
  const t = esc(ticker)
  if (!num(gapPct)) return `${t} token: no gap to show right now.`
  if (Math.abs(gapPct) < 0.005) return `${t} token matches the real share price.`
  return `${t} token is <b>${Math.abs(gapPct).toFixed(2)}% ${gapPct > 0 ? 'above' : 'below'}</b> the real share price.`
}

/** "Token $185.58 · Real share $180.00", with only the prices that exist (never "unreadable", never 0). */
export const priceLine = (onchain, fair) => [usd(onchain) ? `Token ${usd(onchain)}` : null, usd(fair) ? `Real share ${usd(fair)}` : null].filter(Boolean).join(' · ')

export const CLOSED_NOTE = 'market closed'
export const NOT_ENOUGH = 'Not enough trading to compare right now.'
export const INFO = '<i>Information only, not advice.</i>'

/* -------------------------------------------------------------- buttons --- */

export const btn = (text, data) => ({ text, callback_data: data })
export const ubtn = (text, url) => ({ text, url })
/** The "📱 Open app" button: opens the Mini App inside Telegram (web_app buttons work in private chats only). */
export const appBtn = (url) => ({ text: 'Open app', web_app: { url } })
/** Takes the message away. In a group only the person who asked, or an admin, may press it. */
export const closeBtn = btn('Close', 'x')
/** Holder Map chain keys (server/holders.mjs) to names, for holder alerts. */
export const HOLDER_CHAIN_NAMES = { robinhood: 'Robinhood Chain', bsc: 'BNB Chain', base: 'Base', hyperevm: 'HyperEVM', solana: 'Solana' }
/** The site's Holder Map page for a token. */
export const holdersPageUrl = (chain, token) => holderPageUrl(chain, token)
/**
 * "👥 Holders": a placeholder that telegram.mjs (keyboardFor) turns into a web_app button opening the Mini
 * App's holder screen in private chats, or a link to the site's Holder Map in groups. It carries no
 * callback_data, so the 64-byte limit does not apply to it.
 */
export const holdersBtn = (chain, token, source = 'stock') => ({ text: 'Holders', holders: { chain: String(chain), token: String(token), source } })
/**
 * Resolves every holdersBtn placeholder in a keyboard for a private chat (web_app) or a group (url).
 * `available(chain, token)` says whether the Holder Map has data there (holders.mjs holdersButtonVisible): a button for a chain without data
 * is dropped (and a row left empty by that goes too), so the bot never offers an empty map.
 */
export function resolveHoldersButtons(kb, isPrivate, appUrl, available = () => true) {
  if (!Array.isArray(kb) || !kb.some((r) => Array.isArray(r) && r.some((b) => b?.holders))) return kb
  const ok = (b) => {
    try {
      return !!available(b.holders.chain, b.holders.token)
    } catch {
      return false
    }
  }
  const kept = kb.map((row) => (Array.isArray(row) ? row.filter((b) => !b?.holders || ok(b)) : row)).filter((row) => !Array.isArray(row) || row.length > 0)
  return kept.map((row) =>
    row.map((b) => {
      if (!b?.holders) return b
      const { chain, token } = b.holders
      if (!isPrivate) return ubtn(b.text, holdersPageUrl(chain, token))
      let url
      try {
        const u = new URL(appUrl)
        u.searchParams.set('holders', `${chain}:${token}`)
        url = u.toString()
      } catch {
        url = `${SITE}/tg?holders=${encodeURIComponent(`${chain}:${token}`)}`
      }
      return { text: b.text, web_app: { url } }
    }),
  )
}
/** The [Back] [Menu] [Close] row every screen ends with. */
export const nav = (back) => (back === 'm' ? [btn('Menu', 'm'), closeBtn] : [btn('Back', back), btn('Menu', 'm'), closeBtn])
const rows = (list, per) => {
  const out = []
  for (let i = 0; i < list.length; i += per) out.push(list.slice(i, i + per))
  return out
}

/** Every callback_data in a keyboard (tests check each is at most 64 bytes). */
export const callbackDataOf = (kb) => (kb ?? []).flat().map((b) => b.callback_data).filter((d) => d !== undefined)

/* ------------------------------------------------------------ main menu --- */

// The start card (owner 2026-12-28): one home for everybody. What Gully Labs makes, whether it works, Zayden, stock tokens
// and the way in to the team. The team's own screens are one button away, in the last place ("Team" once somebody is on it:
// teamMenu). More holds every other screen, so nothing is more than two taps from here.
const homeKeys = (team) => [
  [btn('Products', 'more'), btn('What works now', 'st')],
  [btn('Ask Zayden', 'ai'), btn('Stock tokens', 'stk')],
  [team ? btn('Team', 'tm:home') : btn('Join the team', 'tm:join')],
  [btn('More', 'all'), closeBtn],
]
export const MENU_KEYBOARD = homeKeys(false)
/** The same card for a chat the team portal knows as somebody on the team. */
export const TEAM_MENU_KEYBOARD = homeKeys(true)

export const moreKeyboard = (appUrl = `${SITE}/tg`) => [
  [btn('Token holders', 'hm'), btn('Contract checks', 'sec')],
  [btn('Write to us', 'ct'), appBtn(appUrl)],
  [btn('Settings', 'set')],
  nav('m'),
]

/** Plain words for an error that came back from a module: a short sentence is kept, anything technical is not. */
export function friendlyError(error, fallback = 'Something went wrong. Try again in a minute.') {
  const s = String(error ?? '').trim()
  if (!s || s.length > 200 || !/[.!?]$/.test(s) || /\b(?:error|exception|ECONN\w*|ETIMEDOUT|ENOTFOUND|fetch failed|undefined|null|status \d{3}|HTTP \d{3}|stack|TypeError|SyntaxError)\b|[{}<>]|https?:\/\//i.test(s)) return fallback
  return s
}

/** The main menu's text, and the caption of the first welcome. */
export const menuCaption = () => [
  '<b>Gully Labs</b>',
  'Our products and what works now, stock tokens against the real share price, and answers from Zayden.',
  '<i>Information only, not investment advice.</i>',
].join('\n')

/** The menu as a text screen. */
export const menuView = () => ({ text: menuCaption(), keyboard: MENU_KEYBOARD })

/** More: every screen that is not on the start card. */
export const helpView = (linked, appUrl) => ({
  text: `<b>More</b>\nTap one, or pick a command from the menu next to the text box.\nOn the web: <a href="${PORTAL}">Dashboard</a>, <a href="https://docs.gullylabs.xyz">Docs</a>, <a href="https://blog.gullylabs.xyz">Blog</a>, <a href="https://t.me/GullyLabsNews">News</a>`,
  keyboard: moreKeyboard(appUrl),
})

/* --------------------------------------- Holder Map, Security, Score, More --- */

/** Gully Security's home: gullylabs.xyz/security, or gullysecurity.xyz once it is primary (read per call). */
export const securityHomeUrl = () => securityUrl('/security')
export const SECURITY_URL = `${SITE}/security`
export const SCORE_URL = `${SITE}/score`
export const HOLDERS_URL = `${SITE}/holders`

/** Holder Map in plain words, and where it has data (`stockChains`: the stock chains with holder data now). */
export function holderMapView(stockChains = []) {
  const names = stockChains.map((k) => HOLDER_CHAIN_NAMES[k] ?? k)
  return {
    text: ['<b>Token holders</b>', 'Zayden’s Holder Map draws who holds a token. Wallets that sent it to each other are joined.', names.length ? `Stock token maps: ${esc(names.join(', '))}.` : 'Maps for stock tokens follow soon.'].join('\n'),
    keyboard: [[ubtn('Open the map', holderHomeUrl())], nav('all')],
  }
}

/** Gully Security: scans, the public Gully Score, and monitors. */
export const securityView = (linked) => ({
  text: '<b>Contract checks</b>\nWho controls a contract, its age, its holders and what changed, as a score from 0 to 100.\nMonitors tell you here when something changes.',
  keyboard: [
    [btn('Check a contract', 'scq')],
    [linked ? btn('My monitors', 'mon') : ubtn('Set up monitors', `${PORTAL}/#scans`), ubtn('Scan with AI', `${PORTAL}/#scans`)],
    [ubtn('Gully Security', securityHomeUrl())],
    nav('all'),
  ],
})

export const SCORE_PROMPT = 'Check a contract: paste its address, 0x and 40 characters. Add a chain after it, or Base is used.'
export const SCORE_PROMPT_RE = /^Check a contract:/

/** /score with an address: a link to the contract's Gully Score page (the page reads it live). */
export function scoreLookupView(chain, address) {
  if (!address) return { text: '<b>Gully Score</b>\nType the contract address after the command: <code>/score 0x1234…abcd base</code>. Without a chain, Base is used.', keyboard: [[ubtn('Every score', SCORE_URL)], nav('sec')] }
  const url = `${SCORE_URL}/${encodeURIComponent(chain.key)}/${encodeURIComponent(address)}`
  return {
    text: [`<b>Gully Score</b> · <code>${esc(shortAddr(address))}</code> on ${esc(chain.name)}`, 'The page reads the contract now.', INFO].join('\n'),
    keyboard: [[ubtn('Open the score', url)], nav('sec')],
  }
}

/* ------------------------------------------------------------- monitors --- */

/** A monitor's state for the bot: muted, paused, not in the plan, or watching. */
export function monitorState(m, now = Date.now()) {
  if (!m.coveredByPlan) return { text: 'not in your plan' }
  if (!m.enabled) return { text: 'paused' }
  if (m.mutedUntil && Date.parse(m.mutedUntil) > now) return { text: `muted ${forTime(m.mutedUntil, now)}` }
  return { text: 'watching' }
}
/** A list row: the name, and its state only when it is not simply watching. */
const stateLabel = (label, st) => `${st.text === 'watching' ? label.slice(0, 60) : `${label.slice(0, 58 - Math.min(24, st.text.length))} · ${st.text.slice(0, 24)}`}`
const monitorLabel = (m) => `${m.name || shortAddr(m.address)} · ${m.chain}`

export function monitorsView(data, page = 1, now = Date.now()) {
  const list = data?.monitors ?? []
  const head = `<b>My monitors</b>${data?.limits ? ` · ${list.length} of ${data.limits.max} on ${esc(data.limits.planName)}` : ''}`
  if (!list.length) return { text: `${head}\nNo contracts watched yet. Add one in our app: you hear here when its owner, code or funds change.`, keyboard: [[ubtn('Add a monitor', `${PORTAL}/#scans`)], nav('sec')] }
  const pages = Math.max(1, Math.ceil(list.length / ALERTS_PAGE))
  const p = Math.min(Math.max(1, page), pages)
  const shown = list.slice((p - 1) * ALERTS_PAGE, p * ALERTS_PAGE)
  const keys = shown.map((m) => [btn(stateLabel(monitorLabel(m), monitorState(m, now)), `mo:${m.id}`)])
  const pager = pages > 1 ? [[btn('Previous', `mon:p${p === 1 ? pages : p - 1}`), btn(`Page ${p}/${pages}`, 'noop'), btn('Next', `mon:p${p === pages ? 1 : p + 1}`)]] : []
  return { text: `${head}\nTap one to pause or mute it.`, keyboard: [...keys, ...pager, [ubtn('Manage in the app', `${PORTAL}/#scans`)], nav('sec')] }
}

export function monitorCardView(m, now = Date.now()) {
  const last = (m.events ?? [])[0]
  const lines = [
    `<b>${esc(monitorLabel(m).slice(0, 60))}</b>: ${esc(monitorState(m, now).text)}`,
    `<code>${esc(shortAddr(m.address))}</code> · checked ${m.lastCheckedAt ? esc(ago(m.lastCheckedAt, now) ?? 'earlier') : 'not yet'}`,
    `Last change: ${last ? `${esc(String(last.text).slice(0, 60))} · ${esc(ago(last.at, now) ?? 'earlier')}` : 'none seen yet'}`,
  ]
  const toggle = m.enabled ? btn('Pause', `mop:${m.id}`) : btn('Resume', `mor:${m.id}`)
  const score = /^\//.test(String(m.score ?? '')) ? `${SITE}${m.score}` : SCORE_URL
  return { text: lines.join('\n'), keyboard: [[toggle, btn('Mute 24h', `mom:${m.id}`)], [ubtn('Gully Score', score)], nav('mon')] }
}

/** The buttons under a monitor alert in the linked chat: open what happened, mute 24h, pause. */
export const monitorAlertKeyboard = (monitorId, openUrl) => [[...(/^https:\/\//.test(String(openUrl ?? '')) ? [ubtn('Open', openUrl)] : []), btn('Mute 24h', `mmu:${monitorId}`.slice(0, 64))], [btn('My monitors', 'mon')], [closeBtn]]

/* ------------------------------------------------------------- app, stop --- */

/** /app in a private chat: the Mini App behind an inline web_app button. */
export const appView = (url) => ({ text: '<b>Gully app</b>\nStocks, gaps and your alerts on one screen, inside Telegram.', keyboard: [[appBtn(url)], nav('all')] })

export const announceOffBtn = btn('Stop announcements', 'bco')
export const announceOnBtn = btn('Announcements back on', 'bci')

/** "/stop announcements": done, and how to undo it. */
export const announceOffView = () => ({ text: '<b>Announcements are off</b>\nNo more news from Gully Labs here. Alerts you set up still arrive.', keyboard: [[announceOnBtn], nav('m')] })
/** /stop in a private chat with nothing linked: nothing to unlink, and announcements are now off. */
export const stopUnlinkedView = () => ({ text: '<b>Done</b>\nThis chat is not linked to an account, so there was nothing to unlink. You will not get announcements either.', keyboard: [[announceOnBtn], nav('m')] })
/** /stop in a group with nothing linked. */
export const stopGroupView = () => ({ text: 'This group is not linked to an account, so there is nothing to stop.', keyboard: [] })

export const expiredView = () => ({ text: '<b>That menu was old.</b> Here is a new one.', keyboard: MENU_KEYBOARD })

/* --------------------------------------------------------------- status --- */

/** The state of a price in words and, when its gap is not counted, why. */
export function statusOf(r) {
  if (!r) return { label: 'no price', reason: 'No price for this stock right now.' }
  if (r.status === 'feed-unreadable') return { label: 'no price', reason: 'The real share price isn’t available right now.' }
  if (r.status === 'pool-unreadable') return { label: 'no price', reason: 'The token price isn’t available right now.' }
  if (r.status === 'no-pool') return { label: 'not trading', reason: 'This token isn’t trading yet.' }
  if (r.status === 'unverified') return { label: 'not enough trading', reason: NOT_ENOUGH }
  if (!num(r.gapPct)) return { label: 'no price', reason: 'The gap isn’t available right now.' }
  if (r.status === 'thin') return { label: 'not enough trading', reason: NOT_ENOUGH }
  if (r.poolStale) return { label: 'not fresh', reason: 'Prices haven’t updated lately, so this gap may be old.' }
  if (r.status === 'in-line') return { label: 'close to the real price', reason: null }
  if (r.status === 'drifting') return { label: 'drifting from the real price', reason: null }
  if (r.status === 'premium' || r.status === 'discount') return { label: r.status === 'premium' ? 'well above the real price' : 'well below the real price', reason: null }
  return { label: String(r.status ?? 'unknown'), reason: null }
}

/** Ranked like /top: a trusted status, a readable gap, a fresh read and an open market session. */
const TRUSTED = new Set(['in-line', 'drifting', 'premium', 'discount'])
export const trustedNow = (r) => TRUSTED.has(r.status) && num(r.gapPct) && !r.poolStale && r.sessionOpen !== false

/* ------------------------------------------------------------ sparkline --- */

const BLOCKS = '▁▂▃▄▅▆▇█'

/**
 * A 24-hour sparkline of the gap from tracker history points [unixSeconds, gapPct, onchain, fair].
 * One character per hour (24); an hour with no snapshot is a space. Null below two readable points.
 */
export function sparkline(points, now = Date.now(), hours = 24) {
  const from = now / 1000 - hours * 3600
  const pts = (points ?? []).filter((p) => Array.isArray(p) && p[0] >= from && num(p[1]))
  if (pts.length < 2) return null
  const buckets = Array.from({ length: hours }, () => [])
  for (const p of pts) buckets[Math.min(hours - 1, Math.max(0, Math.floor((p[0] - from) / 3600)))].push(p[1])
  const vals = buckets.map((b) => (b.length ? b[b.length - 1] : null))
  const all = pts.map((p) => p[1])
  const min = Math.min(...all)
  const max = Math.max(...all)
  const span = max - min
  const line = vals.map((v) => (v === null ? ' ' : span < 1e-9 ? BLOCKS[3] : BLOCKS[Math.round(((v - min) / span) * 7)])).join('')
  // Trim leading hours with no data, so a young series starts at its first point.
  return { line: line.replace(/^ +/, ''), min, max, points: pts.length }
}

/* --------------------------------------------------------------- stocks --- */

export const fromOk = (f) => /^(g\d{1,2}|t|m24|m1|s|x)$/.test(f)
/** Where a stock card's Back goes, from its origin code. */
export function cardBack(cc, from) {
  if (/^g\d+$/.test(from)) return `stk:${cc}:p${from.slice(1)}`
  if (from === 't') return 'top'
  if (from === 'm24') return 'mv:24h'
  if (from === 'm1') return 'mv:1h'
  if (from === 's') return `stk:${cc}:p1`
  return 'm'
}

export function stocksView(stocks) {
  return { text: `<b>Stock tokens</b>\nIs a stock token above or below the real share price? ${stocks.length} tokens on three chains.\n${INFO}`, keyboard: [[btn('Find a stock', 'stkc')], [btn('Top gaps', 'top'), btn('Movers', 'mv:24h')], [btn('My alerts', 'ma')], nav('m')] }
}
export function chainPickerView(stocks) {
  const count = (k) => stocks.filter((s) => s.chain === k).length
  return { text: '<b>Find a stock</b>\nPick a chain, or type <code>/gap NVDA</code>.', keyboard: [[btn(`Robinhood Chain, ${count('robinhood')}`, 'stk:rh:p1')], [btn(`BNB Chain, ${count('bsc')}`, 'stk:bn:p1')], [btn(`Solana, ${count('solana')}`, 'stk:sl:p1')], nav('stk')] }
}

/** The ticker grid: 3 per row, alphabetical, GRID_PAGE per page, each with its gap from the live rows. */
export function gridView(cc, page, stocks, rowsList) {
  const chain = CHAIN_OF[cc]
  const list = stocks.filter((s) => s.chain === chain).sort((a, b) => a.ticker.localeCompare(b.ticker))
  const pages = Math.max(1, Math.ceil(list.length / GRID_PAGE))
  const p = Math.min(Math.max(1, page), pages)
  const shown = list.slice((p - 1) * GRID_PAGE, p * GRID_PAGE)
  const byTicker = new Map((rowsList ?? []).filter((r) => r.chain === chain).map((r) => [r.ticker, r]))
  // the gap itself, and only where it counts: a price that is old, thin or missing shows the ticker alone
  const label = (t) => {
    const row = byTicker.get(t)
    return row && num(row.gapPct) && statusOf(row).reason === null ? `${t} ${signed(row.gapPct, 1)}%` : t
  }
  const keys = shown.map((s) => btn(label(s.ticker), `c:${cc}:${s.ticker}:g${p}`))
  const text = `<b>${esc(chainName(chain))}</b> · ${list.length} stock tokens\n${rowsList ? 'The number is how far a token is from the real share price. No number: not enough to compare.' : 'Prices are not available right now. Tap a ticker to try again.'}`
  const pager = pages > 1 ? [[btn('Previous', `stk:${cc}:p${p === 1 ? pages : p - 1}`), btn(`Page ${p}/${pages}`, 'noop'), btn('Next', `stk:${cc}:p${p === pages ? 1 : p + 1}`)]] : []
  return { text, keyboard: [...rows(keys, 3), ...pager, [btn('Search', `srch:${cc}`)], nav('stkc')] }
}

export const searchPrompt = (cc) => `Search ${chainName(CHAIN_OF[cc])}: type a ticker or a company name, e.g. NVDA.`
export const SEARCH_PROMPT_RE = /^(?:🔍 )?Search (Robinhood Chain|BNB Chain|Solana):/

/** Search: an exact ticker opens its card (caller); otherwise matches on ticker or name. */
export function searchMatches(cc, query, stocks) {
  const chain = CHAIN_OF[cc]
  const q = String(query).trim().replace(/^\$/, '').toUpperCase().slice(0, 40)
  const list = stocks.filter((s) => s.chain === chain)
  const exact = list.find((s) => s.ticker === q)
  if (exact) return { exact, list: [exact] }
  const hits = list.filter((s) => q && (s.ticker.startsWith(q) || s.ticker.includes(q) || String(s.name ?? '').toUpperCase().includes(q))).sort((a, b) => a.ticker.localeCompare(b.ticker))
  return { exact: null, list: hits.slice(0, GRID_PAGE) }
}

export function searchResultsView(cc, query, hits) {
  const chain = chainName(CHAIN_OF[cc])
  if (!hits.length) return { text: `No stock token on ${esc(chain)} matches “${esc(query)}”.`, keyboard: [[btn('Search again', `srch:${cc}`)], nav(`stk:${cc}:p1`)] }
  return { text: `<b>${esc(chain)}</b> · ${hits.length} match${hits.length === 1 ? '' : 'es'} for “${esc(query)}”`, keyboard: [...rows(hits.map((s) => btn(s.ticker, `c:${cc}:${s.ticker}:s`)), 3), [btn('Search again', `srch:${cc}`)], nav(`stk:${cc}:p1`)] }
}

/**
 * The stock card: the gap as a sentence ("NVDA token is 3.10% above the real share price."), the two prices, a 24h line and
 * when it was read. A gap that cannot be trusted shows its reason. `spark` is sparkline()'s result.
 */
export function cardView({ cc, ticker, from, row, name, spark, now = Date.now() }) {
  const chain = CHAIN_OF[cc]
  const st = statusOf(row)
  const showGap = !!row && num(row.gapPct) && row.status !== 'unverified'
  const company = name ?? row?.name
  const prices = row ? priceLine(row.onchain, row.fair) : ''
  const at = row?.asOf ?? row?.onchainAt ?? null
  const a = at ? ago(at, now) : null
  const lines = [
    `<b>${esc(ticker)}</b>${company ? ` ${esc(String(company).slice(0, 40))}` : ''} · ${esc(chainName(chain))}`,
    [showGap ? gapSentence(ticker, row.gapPct) : null, showGap && !st.reason ? null : esc(st.reason)].filter(Boolean).join(' '),
    [prices, row?.sessionOpen === false ? CLOSED_NOTE : null].filter(Boolean).join(' · '),
    spark ? `24h <code>${esc(spark.line)}</code> ${esc(signed(spark.min))}% to ${esc(signed(spark.max))}%` : null,
    `<i>${a ? `Updated ${esc(a)} · ` : ''}Information only, not advice.</i>`,
  ]
  return {
    text: lines.filter(Boolean).join('\n'),
    keyboard: [[btn('Alert me', `al:${cc}:${ticker}:${from}`), btn('Refresh', `c:${cc}:${ticker}:${from}`)], [holdersBtn(chain, ticker), ubtn('Open page', stockUrl(chain, ticker))], nav(cardBack(cc, from))],
  }
}

/** /gap TICKER on both chains: pick one. */
export function bothChainsView(ticker, found) {
  return {
    text: `<b>${esc(ticker)}</b> trades on ${found.length} chains. Pick one.`,
    keyboard: [...found.map(({ chain, row }) => [btn(`${chainName(chain)}${row && num(row.gapPct) && row.status !== 'unverified' ? ` ${signed(row.gapPct)}%` : ''}`, `c:${CODE_OF[chain]}:${ticker}:x`)]), nav('stk')],
  }
}

/* --------------------------------------------------------------- alerts --- */

export const linkNeededView = (back, what = 'Alerts') => ({
  text: `<b>${esc(what)} need a linked account</b>\nOpen our app at Settings, Telegram and press Connect Telegram. Its link brings you back here.`,
  keyboard: [[ubtn('Connect Telegram', PORTAL_TELEGRAM)], nav(back)],
})

/** The direction step's buttons: route code -> label and alerts.mjs direction. */
export const DIRS = { p: { label: 'Above', direction: 'above' }, d: { label: 'Below', direction: 'below' }, e: { label: 'Both', direction: 'both' } }
const pctText = (p) => String(Number(p))

/** The condition the stepper's choice becomes: a gap threshold of X%, one-sided or both ways (alerts.mjs). */
export function conditionFor(pct, dir) {
  const p = pctText(pct)
  if (dir === 'p') return { condition: { type: 'gap', pct: Number(pct), direction: 'above' }, text: `the token is ${p}% or more above the real share price` }
  if (dir === 'd') return { condition: { type: 'gap', pct: Number(pct), direction: 'below' }, text: `the token is ${p}% or more below the real share price` }
  return { condition: { type: 'gap', pct: Number(pct), direction: 'both' }, text: `the token is ${p}% or more above or below the real share price` }
}

export function alertStep1View(cc, ticker, from) {
  const base = `al:${cc}:${ticker}:${from}`
  return {
    text: [`<b>Alert for ${esc(ticker)}</b> · ${esc(chainName(CHAIN_OF[cc]))}`, 'Step 1 of 3 · How far from the real share price?'].join('\n'),
    keyboard: [[btn('1%', `${base}:1`), btn('2%', `${base}:2`), btn('3%', `${base}:3`)], [btn('Another number', `alx:${cc}:${ticker}:${from}`)], nav(`c:${cc}:${ticker}:${from}`)],
  }
}

export function alertStep2View(cc, ticker, from, pct) {
  const base = `al:${cc}:${ticker}:${from}:${pctText(pct)}`
  const p = esc(pctText(pct))
  return {
    text: `<b>Alert for ${esc(ticker)}</b> · ${p}%\nStep 2 of 3 · Tell you when the token is ${p}% or more above the real share price, below it, or both?`,
    keyboard: [[btn(DIRS.p.label, `${base}:p`), btn(DIRS.d.label, `${base}:d`), btn(DIRS.e.label, `${base}:e`)], nav(`al:${cc}:${ticker}:${from}`)],
  }
}

export function alertStep3View(cc, ticker, from, pct, dir) {
  const c = conditionFor(pct, dir)
  return {
    text: [`<b>Alert for ${esc(ticker)}</b> · ${esc(chainName(CHAIN_OF[cc]))}`, `Step 3 of 3 · You hear here when ${esc(c.text)}, at most once every 30 minutes.`].join('\n'),
    keyboard: [[btn('Create the alert', `alk:${cc}:${ticker}:${from}:${pctText(pct)}:${dir}`)], nav(`al:${cc}:${ticker}:${from}:${pctText(pct)}`)],
  }
}

export const customPctPrompt = (cc, ticker) => `Custom threshold for ${ticker} on ${chainName(CHAIN_OF[cc])}: type a percentage from 0.1 to 100, e.g. 1.5.`
export const CUSTOM_PROMPT_RE = /^(?:✏️ )?Custom threshold for ([A-Z.]{1,8}) on (Robinhood Chain|BNB Chain|Solana):/

/** After a create: success, the plan limit (with Upgrade) or the alerts module's error. */
export function createdView({ ok, status, error, back, what }) {
  if (ok) return { text: `<b>Alert created</b>\n${esc(what)}\nIt comes to this chat.`, keyboard: [[btn('My alerts', 'ma')], nav(back)] }
  if (status === 403) return { text: `<b>Plan limit reached</b>\n${esc(friendlyError(error, 'Your plan has no room for another alert.'))}`, keyboard: [[ubtn('Upgrade', PORTAL_BILLING), btn('My alerts', 'ma')], nav(back)] }
  return { text: `<b>The alert was not created</b>\n${esc(status >= 500 || !status ? 'Something went wrong on our side. Try again in a minute.' : friendlyError(error))}`, keyboard: [nav(back)] }
}

/* ------------------------------------------------------------ top gaps --- */

export function topView(rowsList) {
  if (!rowsList) return { text: '<b>Top gaps</b>\nPrices are not available right now. Try again in a minute.', keyboard: [[btn('Refresh', 'top')], nav('stk')] }
  const ok = rowsList.filter(trustedNow).sort((a, b) => Math.abs(b.gapPct) - Math.abs(a.gapPct)).slice(0, LIST_MAX)
  const closed = rowsList.filter((r) => r.sessionOpen === false).length
  const closedText = closed ? `\nMarket closed for ${closed === 1 ? '1 stock' : `${closed} stocks`}: not ranked.` : ''
  if (!ok.length) return { text: `<b>Top gaps</b>\nNothing to rank right now: not enough trading to compare.${closedText}`, keyboard: [[btn('Refresh', 'top')], nav('stk')] }
  const keys = ok.map((r, i) => [btn(`${i + 1}. ${r.ticker} · ${shortChain(r.chain)}  ${signed(r.gapPct)}%`, `c:${CODE_OF[r.chain]}:${r.ticker}:t`)])
  return { text: `<b>Top gaps now</b>\nFurthest from the real share price. Tap one.${closedText}`, keyboard: [...keys, [btn('Refresh', 'top')], nav('stk')] }
}

/* -------------------------------------------------------------- movers --- */

export function moversView(m, win) {
  const toggles = [win === '24h' ? btn('Last hour', 'mv:1h') : btn('Last 24 hours', 'mv:24h'), btn('Refresh', `mv:${win}`)]
  const list = Array.isArray(m?.byGap) ? m.byGap.slice(0, LIST_MAX) : null
  const head = `<b>Movers · ${win}</b>`
  if (!list) return { text: `${head}\nMovers aren’t available right now. Try again in a minute.`, keyboard: [toggles, nav('stk')] }
  if (!list.length) return { text: `${head}\nNot enough history yet to compare with ${win} ago. Check back later.`, keyboard: [toggles, nav('stk')] }
  const from = win === '1h' ? 'm1' : 'm24'
  // The move is in percentage points of the gap ("+1.50, now +2.25%"); a chain the bot has no card for links to the site.
  const keys = list.map((e, i) => {
    const label = `${i + 1}. ${e.ticker} · ${shortChain(e.chain)} ${signed(e.gapChangePp)}, now ${signed(e.gapNow)}%`
    return [CODE_OF[e.chain] ? btn(label, `c:${CODE_OF[e.chain]}:${e.ticker}:${from}`) : ubtn(label, stockUrl(e.chain, e.ticker))]
  })
  return { text: `${head}\nThe biggest moves of the gap over ${win}, and where it is now. Tap one.`, keyboard: [...keys, toggles, nav('stk')] }
}

/* ------------------------------------------------------------ my alerts --- */

const isHolderAlert = (a) => a?.kind === 'holders' || a?.condition?.type === 'holders'
const holderTarget = (c) => `${c.symbol ?? shortAddr(c.token)} · ${HOLDER_CHAIN_NAMES[c.chain] ?? c.chain}`
const alertLabel = (a, chains) => a.name || (isHolderAlert(a) ? `${a.condition.symbol ?? shortAddr(a.condition.token)} holders · ${HOLDER_CHAIN_NAMES[a.condition.chain] ?? a.condition.chain}` : a.kind === 'deepcore-launch' ? `Launch alert (retired)${a.condition?.chainId ? ` · ${chains?.[a.condition.chainId]?.name ?? a.condition.chainId}` : ''}` : a.ticker ? `${a.ticker} · ${chainName(a.chain)}` : 'Any stock')
export function alertState(a, now = Date.now()) {
  if (!a.coveredByPlan) return { text: 'not in your plan' }
  if (!a.enabled) return { text: 'paused' }
  if (a.mutedUntil && Date.parse(a.mutedUntil) > now) return { text: `muted ${forTime(a.mutedUntil, now)}` }
  if (isHolderAlert(a) && !a.armed) return { text: 'fired, watching again once it falls back' }
  if (a.kind !== 'deepcore-launch' && !a.armed) return { text: 'fired, watching again once the gap closes' }
  return { text: 'watching' }
}
/** A gap condition in plain words (an alert stored before directions existed is 'both'). */
export const gapWords = (c) => (c.direction === 'above' ? `${c.pct}% or more above the real share price` : c.direction === 'below' ? `${c.pct}% or more below the real share price` : `${c.pct}% or more above or below the real share price`)
const statusWords = (s) => (s === 'either' ? 'well above or below the real share price' : s === 'premium' ? 'well above the real share price' : s === 'discount' ? 'well below the real share price' : String(s ?? ''))
/** A holder condition in plain words: "the largest connected cluster of wallets of DTC · Robinhood Chain hold 20% or more". */
export function holderWords(c) {
  const who = c.metric === 'top10' ? 'the top 10 wallets' : c.metric === 'deployer' ? 'the deployer' : 'the largest connected cluster of wallets'
  const parts = []
  if (typeof c.above === 'number') parts.push(`${who} of ${holderTarget(c)} hold ${c.above}% or more`)
  if (typeof c.dropPts === 'number') parts.push(`${parts.length ? 'or they' : `${who} of ${holderTarget(c)}`} sell ${c.dropPts} points or more of their share`)
  if (typeof c.sellPct === 'number') parts.push(`${parts.length ? 'or they' : `${who} of ${holderTarget(c)}`} sell ${c.sellPct}% or more of what they hold`)
  return parts.join(', ') || `${who} of ${holderTarget(c)} change`
}
export const conditionWords = (c, chains) => (c.type === 'holders' ? holderWords(c) : c.type === 'deepcore-launch' ? `a new token launches on the former partner launchpad (${c.chainId ? (chains?.[c.chainId]?.name ?? `chain ${c.chainId}`) : 'any chain'}); retired 2026-11-08, it no longer fires` : c.type === 'gap' ? gapWords(c) : statusWords(c.status))

const alertRow = (label, st) => stateLabel(label, { text: st.text.split(',')[0] })
export function myAlertsView(data, page, chains, now = Date.now()) {
  const list = data.alerts
  const lim = data.limits
  const head = `<b>My alerts</b> · ${list.length} of ${lim.max} on ${esc(lim.planName)}`
  if (!list.length) return { text: `${head}\nNo alerts yet. Open a stock and press Alert me.`, keyboard: [[btn('Find a stock', 'stkc')], nav('stk')] }
  const pages = Math.max(1, Math.ceil(list.length / ALERTS_PAGE))
  const p = Math.min(Math.max(1, page), pages)
  const shown = list.slice((p - 1) * ALERTS_PAGE, p * ALERTS_PAGE)
  const keys = shown.map((a) => [btn(alertRow(alertLabel(a, chains), alertState(a, now)), `ac:${a.id}`)])
  const pager = pages > 1 ? [[btn('Previous', `ma:p${p === 1 ? pages : p - 1}`), btn(`Page ${p}/${pages}`, 'noop'), btn('Next', `ma:p${p === pages ? 1 : p + 1}`)]] : []
  const over = list.length > lim.max ? ` Only the oldest ${lim.max} run on your plan.` : ''
  return { text: `${head}\nTap one to pause, mute, test or delete it.${over}`, keyboard: [...keys, ...pager, [ubtn('Manage in the app', PORTAL_TELEGRAM)], nav('stk')] }
}

export function alertCardView(a, chains, now = Date.now()) {
  const last = a.deliveries?.[0]
  const to = [a.telegram ? 'Telegram' : null, a.webhook ? 'your own server' : null].filter(Boolean).join(' and ') || 'nowhere yet'
  const lines = [
    `<b>${esc(alertLabel(a, chains))}</b>: ${esc(alertState(a, now).text)}`,
    `When: ${esc(conditionWords(a.condition, chains))}`,
    `Last fired: ${a.lastFiredAt ? esc(ago(a.lastFiredAt, now) ?? 'earlier') : 'never'} · sent to ${to}${last && !last.ok ? `, last one${last.test ? ' (test)' : ''} not delivered` : last?.test ? `, test arrived ${esc(ago(last.at, now) ?? 'earlier')}` : ''}`,
  ]
  const toggle = a.enabled ? btn('Pause', `ap:${a.id}`) : btn('Resume', `ar:${a.id}`)
  return { text: lines.join('\n'), keyboard: [[toggle, btn('Mute 24h', `am:${a.id}`)], [btn('Test', `at:${a.id}`), btn('Delete', `ad:${a.id}`)], nav('ma')] }
}

export const deleteConfirmView = (a, chains) => ({
  text: `<b>Delete “${esc(alertLabel(a, chains))}”?</b>\nThis cannot be undone.`,
  keyboard: [[btn('Yes, delete', `adx:${a.id}`)], nav(`ac:${a.id}`)],
})

/* ------------------------------------------------------------ Zayden --- */

export const AI_PROMPT = 'Ask Zayden: type your question about Gully Labs, stock tokens, alerts or plans.'
export const AI_PROMPT_RE = /^(?:🤖 )?Ask Zayden:/
export const AI_EXAMPLES = ['How do gap alerts work?', 'What does the gap measure?', 'What do the plans include?']

export function aiIntroView() {
  return {
    text: '<b>Ask Zayden</b>\nType your question below, or tap an example. Answers come from our docs, with sources.\n<i>Information only, not investment advice.</i>',
    keyboard: [...AI_EXAMPLES.map((q, i) => [btn(q, `aiq:${i}`)]), nav('m')],
  }
}

/** Zayden's answer: text plus up to 3 source buttons. */
/** "2026-10-17T10:01:00Z" -> "03:01 PT" (today) or "17 Oct 03:01 PT". */
function asOfText(iso) {
  const t = Date.parse(iso ?? '')
  if (!Number.isFinite(t)) return null
  const d = new Date(t)
  const hm = timeLA(d)
  return dayLA(d) === dayLA() ? hm : `${d.toLocaleDateString('en-GB', { timeZone: TZ, day: 'numeric', month: 'short' })} ${hm}`
}
/** A Zayden card's chart as one line of block characters: the chat's mini chart. */
function cardChart(ch) {
  const vals = ch?.type === 'spark' ? ch.points : ch?.type === 'bars' ? ch.bars.map((b) => b.value) : null
  const ok = (vals ?? []).filter((v) => typeof v === 'number' && Number.isFinite(v))
  if (ok.length < 2) return null
  const min = Math.min(...ok, ch.type === 'bars' ? 0 : Infinity)
  const span = Math.max(...ok) - min
  return vals.map((v) => (typeof v !== 'number' ? ' ' : span < 1e-12 ? BLOCKS[3] : BLOCKS[Math.round(((v - min) / span) * 7)])).join('')
}

/** Zayden's answer: the text with its [n] / [Ln] labels, the live cards as short lines, then its sources as links and the one-tap actions as buttons. */
const AGAIN = [[btn('Ask again', 'ai!')], [btn('Menu', 'm!'), closeBtn]]
export function aiAnswerView(r) {
  if (!r.ok) return { text: `<b>Zayden</b>\n${esc(friendlyError(r.error, 'Zayden could not answer just now. Try again in a minute.'))}`, keyboard: AGAIN }
  const note = r.degraded ? '<i>This is not a written answer: the closest passages from our docs.</i>' + String.fromCharCode(10) : ''
  const body = note + esc(String(r.answer).replace(/\*\*([^*]+)\*\*/g, '$1'))
  const sources = (r.citations ?? []).filter((c) => /^https:\/\//.test(String(c.url))).slice(0, 3)
  const live = (r.live ?? []).filter((l) => /^https:\/\//.test(String(l.url))).slice(0, 3)
  const cards = (r.cards ?? []).slice(0, 2).map((c) => {
    const chart = cardChart(c.chart)
    const at = asOfText(c.asOf)
    return [`<b>${esc(c.title)}</b>${at ? ` · as of ${esc(at)}` : ''}`, ...(c.stats ?? []).slice(0, 4).map((s) => `${esc(s.label)}: <b>${esc(s.value)}</b>`), ...(chart ? [`<code>${esc(chart)}</code> ${esc(c.chart.label ?? '')}`] : [])].join('\n')
  })
  const actions = (r.actions ?? []).filter((a) => /^https:\/\//.test(String(a.url))).slice(0, 3)
  const refs = [...sources.map((c) => `[${c.n}] <a href="${esc(c.url)}">${esc(c.title)}</a>`), ...live.map((l) => `[${esc(l.n)}] ${esc(l.label)}${asOfText(l.asOf) ? `, as of ${esc(asOfText(l.asOf))}` : ''}`)]
  return {
    text: `<b>Zayden</b>\n${body}${cards.length ? `\n\n${cards.join('\n\n')}` : ''}${refs.length ? `\n\n<b>Sources</b>\n${refs.join('\n')}` : ''}\n\n<i>Information only, not investment advice.</i>`,
    keyboard: [...actions.map((a) => [ubtn(String(a.label).slice(0, 56), a.url)]), ...AGAIN],
  }
}

/* ------------------------------------------------------------ settings --- */

/** The announcements switch for a private chat (`announce` true = on), or no row for groups (null). */
const announceRow = (announce) => (announce === null || announce === undefined ? [] : [[btn(announce ? 'Stop announcements' : 'Announcements back on', `san:${announce ? 0 : 1}`)]])

export function settingsView({ link, workspace, notify, alertsCount, announce = null }) {
  const news = announce === null || announce === undefined ? null : `Announcements: ${announce ? 'on' : 'off'}`
  if (!link) return { text: ['<b>Settings</b>', 'This chat is not linked to an account. Link it to get alerts here.', news].filter(Boolean).join('\n'), keyboard: [[ubtn('Connect Telegram', PORTAL_TELEGRAM)], ...announceRow(announce), nav('all')] }
  return {
    text: ['<b>Settings</b>', `Wallet: <code>${esc(shortAddr(link.address))}</code>${workspace ? ` · ${esc(String(workspace).slice(0, 40))}` : ''}`, [`Alerts: ${alertsCount === null ? 'not available right now' : alertsCount}`, news, notify ? `Usage notices: ${notify.telegramUsage ? 'on' : 'off'}` : null].filter(Boolean).join(' · ')].join('\n'),
    keyboard: [
      [btn('Mute all 24h', 'smu')],
      ...(notify ? [[btn(notify.telegramUsage ? 'Stop usage notices' : 'Usage notices back on', `snt:${notify.telegramUsage ? 0 : 1}`)]] : []),
      ...announceRow(announce),
      [btn('Unlink', 'sul')],
      nav('all'),
    ],
  }
}

export const unlinkConfirmView = (link) => ({
  text: `<b>Unlink this chat from ${esc(shortAddr(link.address))}?</b>\nAlerts stop arriving here. You can link again at any time.`,
  keyboard: [[btn('Yes, unlink', 'suly')], nav('set')],
})

/* ----------------------------------------------------- alert deliveries --- */

/**
 * One alert delivery: which token, the gap as a sentence, the two prices, the line about risk. An alert on many tokens
 * lists at most five, a line each. Buttons in a private chat: the stock's own card here, Mute 24h, Close. In a linked group:
 * the page and Mute 24h; it stays there for everyone, so it has no Close.
 * @param {{ alertId: string, name: string | null, conditionText: string, condition?: object | null, events: object[], test: boolean, group?: boolean }} a
 */
export function deliveryView(a) {
  const mute = btn('Mute 24h', `mute:${a.alertId}`.slice(0, 64))
  const named = a.name ? ` “${esc(String(a.name).slice(0, 40))}”` : ''
  const cond = a.condition?.type === 'gap' ? gapWords(a.condition) : a.condition?.type === 'holders' ? holderWords(a.condition) : String(a.conditionText ?? '')
  const end = a.group ? [] : [[closeBtn]]
  if (a.test) return { text: `<b>Test alert</b>${named}\nThis is where it arrives. It fires when: ${esc(cond)}.`, keyboard: a.group ? null : [[closeBtn]] }
  const shown = a.events.slice(0, 5)
  if (a.events.some((e) => e.kind === 'holders.alert')) {
    const pct = (n) => (num(n) ? `${+n.toFixed(n >= 10 ? 0 : 1)}%` : 'an unknown share')
    const lines = shown.map((e) => {
      const who = e.metric === 'top10' ? 'the top 10 wallets now hold' : e.metric === 'deployer' ? 'the wallet that made it now holds' : 'the largest group of joined wallets now holds'
      const was = num(e.previousPct) ? ` (was ${pct(e.previousPct)})` : ''
      const why = e.reason === 'above' && num(a.condition?.above) ? `, above your ${a.condition.above}% line` : e.reason === 'drop' && num(e.previousPct) && num(e.pct) ? `: they sold ${+(e.previousPct - e.pct).toFixed(1)} points of their share` : ''
      return `<b>${esc(e.symbol ?? shortAddr(e.token))}</b> on ${esc(e.chainName ?? HOLDER_CHAIN_NAMES[e.chain] ?? e.chain)}: ${who} ${pct(e.pct)}${was}${why}.`
    })
    const open = shown.slice(0, 2).map((e) => ubtn(shown.length > 1 ? `Map of ${e.symbol ?? shortAddr(e.token)}`.slice(0, 40) : 'Open the map', /^https:\/\//.test(String(e.pageUrl ?? '')) ? e.pageUrl : holdersPageUrl(e.chain, e.token)))
    return { text: [`<b>Holder alert</b>${named}`, ...lines, INFO].join('\n'), keyboard: [open, [mute], ...end] }
  }
  // the in-chat card exists only for the chains the bot knows; the others open their page
  const openBtn = (e, label) => (CODE_OF[e.chain] && !a.group ? btn(label, `c:${CODE_OF[e.chain]}:${e.ticker}:x`) : ubtn(label, stockUrl(e.chain, e.ticker)))
  if (shown.length === 1) {
    const e = shown[0]
    return { text: [`<b>${esc(e.ticker)}</b> · ${esc(e.chainName ?? chainName(e.chain))}${named}`, gapSentence(e.ticker, e.gapPct), priceLine(e.onchain, e.fair), INFO].filter(Boolean).join('\n'), keyboard: [[openBtn(e, 'Open'), mute], ...end] }
  }
  const more = a.events.length - shown.length
  return { text: [`<b>${a.events.length} stock tokens</b>${named}`, ...shown.map((e) => gapSentence(e.ticker, e.gapPct)), ...(more ? [`And <a href="${SITE}/tracker">${more} more</a>.`] : []), INFO].join('\n'), keyboard: [shown.slice(0, 3).map((e) => openBtn(e, e.ticker)), [mute], ...end] }
}

/* --------------------------------------------------------------- state --- */

const states = new Map() // chatId -> { at, ...fields }

/** The chat's view state (null after STATE_TTL_MS without use). */
export function getState(chatId, now = Date.now()) {
  const s = states.get(String(chatId))
  if (!s) return null
  if (now - s.at > STATE_TTL_MS) {
    states.delete(String(chatId))
    return null
  }
  return s
}
export function setState(chatId, patch, now = Date.now()) {
  const s = { ...(getState(chatId, now) ?? {}), ...patch, at: now }
  states.set(String(chatId), s)
  return s
}
export function sweepStates(now = Date.now()) {
  for (const [k, s] of states) if (now - s.at > STATE_TTL_MS) states.delete(k)
}
/** Test hook: forget every chat's state (as after a restart or the TTL). */
export const clearStatesForTest = () => states.clear()

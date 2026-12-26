// The bot's company screens: every Gully Labs product (bot-products.mjs), one card each, and whether it works right now.
// Pure, like telegram-ui.mjs: telegram.mjs reads the data and sends the message.
//
//   more       every product, a button each          pr:<registry id>  one product: what it is, its links, does it work
//   st         status: every product, checked now
import { PRODUCTS, TEAM_URL, countsLine } from './bot-products.mjs'
import { chipOf } from './landing-graphs.mjs'
import { STATE_WORD } from './product-state.mjs'
import { ago, btn, esc, nav, SITE, ubtn } from './telegram-ui.mjs'

const pairs = (list) => list.reduce((out, b, i) => (i % 2 ? out.at(-1).push(b) : out.push([b]), out), [])

export const productsView = () => ({
  text: `<b>🧩 Products</b>\n${countsLine()}. Tap one to see what it does, whether it is working now, and its links.`,
  keyboard: [
    ...pairs(PRODUCTS.map((p) => btn(p.state === 'live' ? p.name : `${p.name} · ${STATE_WORD[p.state]}`, `pr:${p.id}`))),
    [btn('🟢 Status', 'st'), ubtn('💳 Prices ↗', `${SITE}/pricing`)],
    nav('m'),
  ],
})

/** The same list as text with links, for a surface without these buttons (the Discord app). */
export const productsText = () => ({
  text: ['<b>Gully Labs products</b>', ...PRODUCTS.map((p) => `<b>${p.site ? `<a href="${esc(p.site)}">${esc(p.name)}</a>` : esc(p.name)}</b>: ${esc(p.line)}.${p.state === 'live' ? '' : ` ${STATE_WORD[p.state]}.`}`)].join('\n'),
  keyboard: [[ubtn('💳 Plans and prices', `${SITE}/pricing`), ubtn('📚 Docs', 'https://docs.gullylabs.xyz')], [ubtn('📝 Blog', 'https://blog.gullylabs.xyz'), ubtn('📣 News channel', 'https://t.me/GullyLabsNews')]],
})

/* ------------------------------------------------------------- status --- */

const hostOf = (url) => {
  try {
    return new URL(url).hostname
  } catch {
    return null
  }
}
// The one check that runs on another product's domain (server/hub.mjs SURFACES).
const CHECK_OF = { offerwall: 'swoop' }

/** Pure: the product a check belongs to, by its web address (docs., app. and rpc. count; the longest match wins). */
export function productOfCheck(s) {
  if (CHECK_OF[s.key]) return CHECK_OF[s.key]
  const h = hostOf(s.url)
  if (!h) return null
  return PRODUCTS.map((p) => [p.id, hostOf(p.site)]).filter(([, x]) => x && (h === x || h.endsWith(`.${x}`))).sort((a, b) => b[1].length - a[1].length)[0]?.[0] ?? null
}

/** Live products the site's own round of checks does not cover: telegram.mjs asks their sites itself. */
export const uncovered = (hub) => PRODUCTS.filter((p) => p.state === 'live' && p.site && !(hub?.services ?? []).some((s) => productOfCheck(s) === p.id))

const DOT = { live: '🟢', degraded: '🟡', down: '🔴', reading: '⚪', coming: '⏳' }
/** One product's state now: { dot, word }. A product that is not open yet shows its registry word, never "down". */
export function stateNow(p, hub) {
  if (p.state !== 'live') return { state: 'coming', dot: DOT.coming, word: STATE_WORD[p.state], ms: null }
  const c = chipOf(hub, (hub?.services ?? []).filter((s) => productOfCheck(s) === p.id).map((s) => s.key))
  const word = { live: 'Working', degraded: `Partly working, ${c.note}`, down: 'Not answering', reading: 'Not checked right now', coming: 'Not open yet' }[c.state]
  return { state: c.state, dot: DOT[c.state], word, ms: c.ms }
}

/** `hub`: { generatedAt, services }, or null when the checks could not be read. */
export function statusView(hub, now = Date.now()) {
  const all = PRODUCTS.map((p) => ({ p, s: stateNow(p, hub) }))
  const live = all.filter((x) => x.p.state === 'live')
  const read = live.filter((x) => x.s.state !== 'reading')
  const head = read.length ? `${read.filter((x) => x.s.state === 'live').length} of ${live.length} live products are working. Checked ${ago(hub.generatedAt, now) ?? 'just now'}.` : 'The checks can’t be read right now. Try again in a minute.'
  return {
    text: ['<b>🟢 Status</b>', head, '', ...all.map(({ p, s }) => `${s.dot} ${esc(p.name)}${s.state === 'live' ? '' : `: ${esc(s.word)}`}`)].join('\n'),
    keyboard: [[btn('🔄 Refresh', 'st'), ubtn('Status page ↗', 'https://status.gullylabs.xyz')], [btn('🧩 Products', 'more')], nav('m')],
  }
}

// What this bot itself does for a product, on that product's card.
const HERE = { 'gully-ai': btn('🤖 Ask a question', 'ai'), 'gully-security': btn('🛡 Check a contract', 'sec') }

export function productView(p, hub) {
  const s = stateNow(p, hub)
  const open = p.state === 'live'
  const same = (a, b) => a && b && hostOf(a) === hostOf(b)
  const links = [
    p.site && ubtn('🌐 Website ↗', p.site),
    open && p.app && !same(p.app, p.site) && ubtn('📲 App ↗', p.app),
    p.docs && ubtn('📚 Docs ↗', p.docs),
    p.telegram && ubtn('📣 Telegram ↗', p.telegram),
    p.bot && ubtn('💬 Its bot ↗', `https://t.me/${p.bot}`),
  ].filter(Boolean)
  return {
    text: [`<b>${esc(p.name)}</b>`, `${esc(p.line)}.`, `${s.dot} ${esc(s.word)}${s.state === 'live' && s.ms != null ? `, answers in ${s.ms} ms` : ''}.`].join('\n'),
    keyboard: [...(HERE[p.id] ? [[HERE[p.id]]] : []), ...pairs(links), nav('more')],
  }
}

export const teamView = () => ({
  text: '<b>👋 Join the team</b>\nTell us what you do and what you would like to work on. The form is on our team site.',
  keyboard: [[ubtn('👋 Apply ↗', TEAM_URL)], [btn('✉️ Write to us', 'ct')], nav('m')],
})

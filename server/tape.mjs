// The project tape under the gullylabs.xyz header (owner 2026-12-22: "gully ticker tape for all our projects, no crypto
// or stocks and no pause option"). Pure: built from the board document (server/labs-stats.mjs). The browser reads it at
// GET /api/labs/stats?view=tape, the same endpoint and the same cached document as the home page.
//
// Every project of the product list (server/data/labs-products.json, checked against the registry), in its order: mark,
// name, and one figure the board reads and has checked, else its status word. The figure is the first one on the
// project's home card (public/corp/home-v2.js LEAD). A held, missing or zero figure, a paused, stale or failing project
// and a project that is not live show the word. A Cairn price is never a figure here, and while its feeds are paused the
// tape says Paused. A board older than MAX_AGE_SEC is not current: live projects then say "Not read".
import { statusOf, tone, usd, WORD } from './home-v2.mjs'

export const FIGURE = { routerhouse: 'volume24h', gullycore: 'tvl', peddleswap: 'tvl', peddles: 'tvl', gullypay: 'volume30d', oriden: 'users', zayden: 'answers24h', gullyrpc: 'requests24h', cairn: 'feeds', swoop: 'paid24h' }
export const MAX_AGE_SEC = 300

const count = (v) => (v >= 1e6 ? `${(v / 1e6).toFixed(2)}M` : v.toLocaleString('en-US'))
const host = (u) => new URL(u).hostname

/** { text, label, at, source } or null: only a figure that passed its check. */
function figureOf(p, boardAt) {
  if (statusOf(p) !== 'live') return null
  const f = (p.figures ?? []).find((x) => x.key === FIGURE[p.id])
  if (!f || f.state !== 'ok' || !Number.isFinite(f.value) || f.value <= 0 || !['usd', 'count'].includes(f.unit)) return null
  if (f.unit === 'usd' && f.value < 0.005) return null // would read $0.00
  const window = f.window === 'now' || f.window === 'all time' || f.label.includes(f.window) ? '' : `, ${f.window}`
  return { text: f.unit === 'usd' ? usd(f.value) : count(f.value), label: `${f.label[0].toLowerCase()}${f.label.slice(1)}${window}`, at: p.readAt ?? boardAt, source: /^https?:/.test(f.source ?? '') ? host(f.source) : 'gullylabs.xyz', ...(f.note ? { note: f.note } : {}) }
}

/** Pure: the tape of a board document. `products` = the product list, used alone while there is no current board. */
export function tapeDoc(board, products, now = Date.now()) {
  const at = Date.parse(board?.generatedAt ?? '')
  const current = Number.isFinite(at) && now - at <= MAX_AGE_SEC * 1000
  const read = new Map(current ? board.products.map((p) => [p.id, p]) : [])
  const items = products.map((m) => {
    const p = read.get(m.id)
    const s = p ? statusOf(p) : m.status
    const known = !!p || tone(s) === 'soon' // "Soon" and "Launching" are the registry's words; "Live" needs a read
    return {
      id: m.id, name: m.name, mark: `/corp/marks/${m.mark.dark}`, href: p?.href ?? m.fallback ?? m.href,
      status: known ? WORD[s] ?? 'Not read' : 'Not read', tone: known ? tone(s) : 'none', figure: p ? figureOf(p, board.generatedAt) : null,
    }
  })
  return { now: new Date(now).toISOString(), readAt: current ? board.generatedAt : null, maxAgeSec: MAX_AGE_SEC, items }
}

/** Puts the tape under the header of a server-drawn page. `frame`: whose tokens it wears ("v2" the home, "page" the rest). */
export function withTape(html, frame, doc) {
  const at = html.search(/<main[\s>]/)
  if (at < 0) return html
  const boot = JSON.stringify(doc).replace(/</g, '\\u003c')
  return `${html.slice(0, at)}<div class="gtape" data-tape data-tape-frame="${frame}"></div>\n${html.slice(at)}`
    .replace('</head>', () => '<link rel="stylesheet" href="/corp/tape.css"></head>')
    .replace(/<\/body>(?![\s\S]*<\/body>)/, () => `<script type="application/json" id="tape-boot">${boot}</script><script src="/corp/tape.js"></script></body>`)
}

// The project tape under the gullylabs.xyz header (owner 2026-12-22: "gully ticker tape for all our projects, no crypto
// or stocks and no pause option"). Pure: built from the board document (server/labs-stats.mjs). The browser reads it at
// GET /api/labs/stats?view=tape, the same endpoint and the same cached document as the home page.
//
// Every project of the product list (server/data/labs-products.json, checked against the registry), in its order: mark,
// name, and the first fact of its home card (server/facts.mjs, owner approval 2026-12-29), else its status word. Money is
// here only when the card shows it too (moneyRule). A project whose own feed did not answer says "Not read"; one with
// nothing open yet shows the registry's word. A Cairn price is never a figure here. A board older than MAX_AGE_SEC is not
// current: live projects then say "Not read".
import { MAX_AGE_SEC } from './facts.mjs'
import { tone, WORD } from './home-v2.mjs'

export { MAX_AGE_SEC }

/** Pure: the tape of a board document. `products` = the product list, used alone while there is no current board. */
export function tapeDoc(board, products, now = Date.now()) {
  const at = Date.parse(board?.generatedAt ?? '')
  const current = Number.isFinite(at) && now - at <= MAX_AGE_SEC * 1000
  const read = new Map(current ? board.products.map((p) => [p.id, p]) : [])
  const items = products.map((m) => {
    const p = read.get(m.id), f = current ? board.facts?.[m.id] : null, a = f?.facts[0]
    const word = tone(m.status) === 'soon' ? WORD[m.status] : 'Not read' // "Soon" and "Launching" are the registry's words; "Live" needs a read
    return {
      id: m.id, name: m.name, mark: `/corp/marks/${m.mark.dark}`, href: p?.href ?? m.fallback ?? m.href,
      status: f?.part?.text ?? word, tone: f?.part?.tone ?? (word === 'Not read' ? 'none' : 'soon'), figure: a ? { text: a.v, label: a.l, at: a.at, source: a.src } : null,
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

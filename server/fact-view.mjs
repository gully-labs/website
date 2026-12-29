// The drawing of server/facts.mjs on the gullylabs.xyz home page: the fact row and the chips of a product card, and the
// chain cards of "Live across chains" (the same card and the same row). The server draws the first paint with it, and
// GET /api/labs/stats?view=home sends the same pieces again every minute, so there is one drawing and no second copy.
import { chainsFrom, countLive, leftOut } from './facts.mjs'

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const cap = (s) => s[0].toUpperCase() + s.slice(1)
/* the marks and bars come in one after the other */
const turn = (i) => `style="animation-delay:${i * 28}ms"`
const mk = (x, i) => `<span class="mk${x.disc ? ' disc' : ''}" ${turn(i)} title="${esc(x.n)}"><img src="${esc(x.src)}" alt="${esc(x.n)}" width="16" height="16" loading="lazy" decoding="async"></span>`
const many = (n, cls, f = () => '') => Array.from({ length: n }, (_, i) => `<i class="${cls}${f(i)}" ${turn(i)}></i>`).join('')
function line(a, x) {
  if (a.length < 3) return ''
  const lo = Math.min(...a), hi = Math.max(...a), step = 200 / (a.length - 1)
  const d = a.map((v, i) => `${i ? 'L' : 'M'}${(i * step).toFixed(1)} ${(21 - ((v - lo) / (hi - lo || 1)) * 18).toFixed(1)}`).join('')
  return `<svg viewBox="0 0 200 24" preserveAspectRatio="none" role="img" aria-label="${x.unit === 'usd' ? 'Volume per day, 30 days' : `Answer time, last 30 minutes: ${lo} to ${hi} ms`}"><path pathLength="1" d="${d}"/></svg>`
}
/* A row holds eight marks or 38 letters on the narrowest card. More ends in "+3", with every name in the tip. */
const more = (n, names) => `<span class="w" title="${esc(names.join(', '))}">+${n}</span>`
const marks = (d) => (d.length <= 8 ? d.map(mk).join('') : d.slice(0, 7).map(mk).join('') + more(d.length - 7, d.map((x) => x.n)))
function words(d) {
  let n = d.length
  const text = () => d.slice(0, n).join(', ') + (n < d.length ? `, +${d.length - n}` : '')
  while (n > 1 && text().length > 38) n--
  return `<span class="w"${n < d.length ? ` title="${esc(d.join(', '))}"` : ''}>${esc(text())}</span>`
}
const VIZ = {
  marks,
  words,
  pips: (n) => many(n, 'pip'),
  feeds: (d) => many(d.length, 'fd', (i) => (d[i].ok ? '' : ' no')),
  split: (n) => `<span class="bar"><i style="width:${Number(n)}%"></i></span>`,
  line,
  blocks: () => many(4, 'bk', (i) => (i === 3 ? ' n' : '')),
  none: () => '',
}
/** The fact row: one label (with the second fact behind it), one figure, one small drawing. */
export function factRow(f) {
  const [a, b] = f?.facts ?? []
  if (!a) return `<span class="note">${f?.soon === 'Soon' ? 'Nothing open yet' : 'Not read right now'}</span>`
  return `<span class="f"><small>${esc(cap(a.l))}${b ? `, ${esc(b.v)} ${esc(b.l)}` : ''}</small><b>${esc(a.v)}</b></span><span class="hf-v z-${a.viz}">${VIZ[a.viz](a.data, a)}</span>`
}
/** The chips: which part is open, and which is not yet. */
export const chips = (f) => `${f?.part ? `<span class="chip ${f.part.tone}"${f.part.tip ? ` title="${esc(f.part.tip)}"` : ''}>${esc(f.part.text)}</span>` : ''}${f?.soon || !f ? `<span class="chip soon">${esc(f?.soon ?? 'Not read')}</span>` : ''}`

/** One card per chain, with the products that are open there. */
export function chainCards(facts, products) {
  const by = new Map(products.map((p) => [p.id, p]))
  const list = chainsFrom(facts)
  if (!list.length) return '<p class="note hf-none">Not read right now</p>'
  return list.map((c) => {
    const marks = c.products.map((id) => by.get(id)).filter(Boolean).map((p) => ({ n: p.name, src: `/corp/marks/${p.mark.dark}` }))
    return `<div class="pcard" data-chain="${esc(c.id)}"><span class="mark lg${c.disc ? ' disc' : ''}"><img src="/chains/${esc(c.file)}" alt="" width="28" height="28" loading="lazy" decoding="async"></span><span class="pc-b"><b>${esc(c.name)}</b><small>${c.id === 'solana' ? 'Solana mainnet' : 'EVM mainnet'}</small></span><span class="pc-k hf">${factRow({ facts: [{ v: String(marks.length), l: marks.length === 1 ? 'product open' : 'products open', viz: 'marks', data: marks }] })}</span></div>`
  }).join('')
}
/** Under the chain cards' heading: which products are not in the counts. */
export const missing = (facts, products) => { const l = leftOut(facts, products); return l.length && chainsFrom(facts).length ? ` Not counted: ${l.map((p) => esc(p.name)).join(', ')}.` : '' }
/** The line under the opening. It says what it counts. */
export function proof(facts) {
  const c = countLive(facts), n = chainsFrom(facts).length
  return `<span title="Products whose card names a live part: live in the Gully registry, and the product itself answered at this read"><b class="num">${c.live}</b> live</span><span><b class="num">${c.other}</b> in test or soon</span>${c.notRead ? `<span><b class="num">${c.notRead}</b> not read</span>` : ''}<span><b class="num">${n}</b> chains</span>`
}
/** Everything the page swaps in on a refresh. */
export function homeView(doc, products, board, now = Date.now()) {
  const facts = doc?.facts ?? {}
  return {
    now: new Date(now).toISOString(), readAt: doc?.generatedAt ?? null, board, proof: proof(facts), chains: chainCards(facts, products), missing: missing(facts, products),
    cards: Object.fromEntries(products.filter((p) => p.home).map((p) => [p.id, { row: factRow(facts[p.id]), chips: chips(facts[p.id]) }])),
  }
}

// gullylabs.xyz home on the Gully Labs Design System v2 (owner approval 2026-12-21: "approved pixel perfect no design
// gaps no ai text or look"; approved screen gully-protocol design/gullylabs-v2-2026-12-21/screen-site.html).
// Pure: the page from the board document (GET /api/labs/stats, server/labs-stats.mjs) and the resolved Company menu
// (server/home-menu.mjs). Every figure is the board's own, with its source and read time; a figure that is not ok is a
// word ("Not read", "Soon"), never 0 and never a sample. public/corp/home-v2.js draws the charts and refreshes every 60 s.
// The header is the shared site navigation (server/site-nav.mjs: Products, Build, Company, Help, All + Open app); it
// keeps the menu contract of the reach and nav gates (scripts/design/reach-check.mjs, nav-check.mjs):
// header .nav .menu, header .acts, #drawer, [data-menu], [data-burger], #labs-boot.
// What a card, the top line and the chain cards say: server/facts.mjs, drawn by server/fact-view.mjs.
// Styles: public/gully-v2 (the shared package, byte-identical) + public/corp/home-v2.css (tokens only, v2-system check).

import { AREAS, HOME_MENU } from './home-menu.mjs'
import { siteNav } from './site-nav.mjs'
import { STATE_WORD } from './product-state.mjs'
import { chainCards, chips, factRow, missing, proof } from './fact-view.mjs'

export const V2 = '/gully-v2/'
const M = '/corp/marks/'
// The public jobs page of the team portal, and the repeating jobs an ambassador takes: the same words as team/server/join.mjs
// (scripts/test-landing-truth.mjs compares them). How many are open now is read live by home-v2.js, never typed here.
export const JOIN_URL = HOME_MENU.flatMap((g) => g.rows).find((r) => r.id === 'ambassador').href
export const JOIN_JOBS = [
  ['search', 'Try a product on your phone and report what is broken'],
  ['message-circle', 'Answer one question on a forum you use'],
  ['book-open', 'Draft one short tutorial'],
  ['film', 'Record one short clip of a product'],
]
const WORDS = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen', 'Twenty']
export const GROUPS = AREAS.filter((a) => a.id !== 'more')
export const WORD = { ...STATE_WORD, renaming: 'Renaming', paused: 'Paused', stale: 'Stale', error: 'Not answering', held: 'Not shown yet' }

export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const json = (o) => JSON.stringify(o).replace(/</g, '\\u003c')
export const usd = (v) => (v >= 1e6 ? `$${(v / 1e6).toFixed(2)}M` : v >= 1e4 ? `$${(v / 1e3).toFixed(1)}K` : `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)
const icon = (n, cls = '') => `<i data-i="${n}"${cls ? ` class="${cls}"` : ''}></i>`
export const host = (u) => String(u || '').replace(/^https?:\/\/|\/$/g, '')
export const statusOf = (p) => (p.state === 'error' ? 'error' : p.state === 'stale' ? 'stale' : p.paused ? 'paused' : p.status)
export const tone = (s) => (s === 'live' ? 'good' : s === 'error' || s === 'stale' || s === 'paused' ? 'warn' : 'soon')
export const markImg = (p, size = 20, cls = '') => `<span class="mark${size >= 28 ? ' lg' : size <= 16 ? ' sm' : ''}${cls ? ' ' + cls : ''}"><img src="${M}${esc(p.mark?.dark)}" alt="" width="${size}" height="${size}" decoding="async"></span>`

/** The board as the page needs it: names, marks, the figures of the sources panel, the facts and the money tiles (empty
    while no product may show money, facts.mjs moneyRule). A money figure whose feed does not say it leaves our own activity
    out is not sent at all (labs-stats.mjs ownOut). Keeps the page light on slow phones (phone gate, slow 4G). */
export const slim = (doc) => ({
  generatedAt: doc.generatedAt, servedAt: new Date().toISOString(), facts: doc.facts ?? {}, money: doc.money ?? {}, homeTiles: doc.homeTiles ?? {}, ownLeftOut: doc.ownLeftOut ?? {}, events: (doc.events ?? []).slice(0, 12),
  products: (doc.products ?? []).map((p) => ({ id: p.id, name: p.name, mark: p.mark, href: p.href, readAt: p.readAt, figures: (p.figures ?? []).filter((f) => f.unit === 'usd' && f.ownOut === true && !/^apiPrice/.test(f.key)), ...(doc.money?.[p.id] ? { series: p.series, byChain30: p.byChain30 } : {}) })),
})

/** Pure: the page. `doc` may be null (the board could not be read): figures then say "Not read" and the script retries. */
export function renderHomeV2(head, { doc, menu, products, analytics = '' }) {
  const home = products.filter((p) => p.home)
  const byId = Object.fromEntries((doc?.products ?? []).map((p) => [p.id, p]))
  const live = (p) => ({ ...p, ...(byId[p.id] ?? {}) })
  const ps = home.map(live)
  const facts = doc?.facts ?? {}
  const money = Object.values(doc?.money ?? {}).some(Boolean)
  const groups = GROUPS.filter((g) => ps.some((p) => p.group === g.id))
  const hero = ['routerhouse', 'gullypay', 'kre8', 'cairn'].map((id) => ps.find((p) => p.id === id)).filter(Boolean)

  /* ---- header: the shared site navigation (server/site-nav.mjs; contract of the reach and nav gates) */
  const nav = siteNav({ products: (doc?.products ?? products).map(live), home: true, money })
  const X = 'https://x.com/Gully_Labs'
  const xMark = (w = 16) => `<img class="logo-d" src="${V2}assets/social/x-white.png" alt="" width="${w}" height="${w}"><img class="logo-l" src="${V2}assets/social/x-black.png" alt="" width="${w}" height="${w}">`
  const logo = (w, h) => `<img class="logo-d" src="${V2}assets/kit/logotype-reversed.svg" alt="Gully Labs" width="${w}" height="${h}"><img class="logo-l" src="${V2}assets/kit/logotype-color.svg" alt="Gully Labs" width="${w}" height="${h}">`

  /* ---- figures (server-drawn so the first paint has them; home-v2.js adds sparklines and refreshes) */
  /* the money tiles (owner 2026-12-21, only by the money rule since 2026-12-29): doc.homeTiles, server/stat-tiles.mjs over the products that may show money; home-v2.js draws the charts into the
     fixed-height .tc slot (no layout shift) and rolls the figures on refresh. A tile without data says so in words. */
  const readAt = doc?.generatedAt ? new Date(doc.generatedAt).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' PT' : null
  const TL = doc?.homeTiles ?? {}
  const chip = (x) => `<span class="tchip">${x.mark ? `<span class="mk"><img src="${M}${esc(x.mark)}" alt="" width="14" height="14"></span>` : ''}<span>${esc(x.name)}</span><b class="num">${usd(x.usd)}</b></span>`
  const why = (t) => `<p class="twhy">${icon('info', 's16')}${esc(t)}</p>`
  const tile = (id, ic, label, t, inner, src, extra = '') => `<section class="pane kpi tile k-${id}" id="${id}" tabindex="-1"${extra}><span class="l">${icon(ic)}<span data-tl>${esc(label)}</span></span><span class="v num" data-v>${t?.usd != null ? usd(t.usd) : t?.n != null ? `${t.n} <span class="of">of ${t.of}</span>` : 'Not read'}</span>${inner}<span class="tsrc" data-src>${esc(src)}</span></section>`
  const v0 = TL.volume?.['24h']
  const tileVolume = tile('volume', 'chart-line', 'Volume, 24 h', v0, `<div class="tc" data-tc="volume">${v0 && !v0.bars ? why(v0.why) : ''}</div><div class="tchips" data-chips="volume">${(v0?.parts ?? []).map(chip).join('')}</div>`, `Product indexers, read from chain${readAt ? ` · ${readAt}` : ''}`)
  const L = TL.locked
  const tileLocked = tile('locked', 'lock', 'Value locked', L, `<span class="d" data-d>${L?.change7d ? `${L.change7d.usd >= 0 ? '+' : ''}${usd(L.change7d.usd)} (${L.change7d.pct}%) vs 7 d ago` : L?.since ? `Recorded since ${esc(new Date(L.since).toLocaleDateString('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric' }))}` : ''}</span><div class="tc" data-tc="locked">${L && !L.line ? why(L.why) : ''}</div><div class="tsplit" data-split="locked"></div>`, `Each pool, read on chain${readAt ? ` · ${readAt}` : ''}`)
  const F = TL.fees
  const tileFees = tile('fees', 'scale', 'Fees, 30 d', F, `<span class="d">Into each product's own Safe</span><div class="tc" data-tc="fees">${F && !F.bars ? why(F.why ?? 'No daily fee history yet') : ''}</div><div class="tchips" data-chips="fees">${(F?.parts ?? []).map((x) => `<button type="button" class="tchip" data-safe="${esc(x.id)}" aria-label="${esc(x.name)} fees ${usd(x.usd)}: see its Safe">${x.mark ? `<span class="mk"><img src="${M}${esc(x.mark)}" alt="" width="14" height="14"></span>` : ''}<span>${esc(x.name)}</span><b class="num">${usd(x.usd)}</b></button>`).join('')}</div>`, `Fee inflows, read from chain${readAt ? ` · ${readAt}` : ''}`)
  const rh = byId.routerhouse
  const rhSeries = (rh?.series ?? []).filter((x) => typeof x.v === 'number')
  /* a card: mark, name, the fact row and the chips (server/fact-view.mjs), and beside it the button of its sources panel */
  const card = (p) => {
    const inner = `${markImg(p, 28)}<span class="pc-b"><b>${esc(p.name)}</b><small>${esc(p.line)}</small></span><span class="pc-k hf" data-k="${esc(p.id)}">${factRow(facts[p.id])}</span><span class="pc-f"><span class="hf-chips" data-chips-of="${esc(p.id)}">${chips(facts[p.id])}</span></span>${p.link === false ? '' : icon('arrow-up-right', 'hf-a')}`
    const label = `${esc(p.name)}, ${esc(host(p.href))}`
    return `<div class="hf-c" data-g="${esc(p.group)}">${p.link === false ? `<div class="pcard" id="p-${esc(p.id)}">${inner}</div>` : `<a class="pcard" id="p-${esc(p.id)}" href="${esc(p.href)}" target="_blank" rel="noopener" title="${label}" aria-label="${label}">${inner}</a>`}<button type="button" class="hf-b" data-src-of="${esc(p.id)}" aria-haspopup="dialog" aria-label="${esc(p.name)}: sources and money figures">${icon('chart-column')}</button></div>`
  }

  return `<!doctype html><html lang="en" data-theme="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${head}
<script src="${V2}theme-boot.js"></script>
<link rel="preload" href="${V2}assets/fonts/inter-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${V2}tokens.css"><link rel="stylesheet" href="${V2}assets/vendor/uPlot.min.css"><link rel="stylesheet" href="${V2}gl.css"><link rel="stylesheet" href="${V2}site.css"><link rel="stylesheet" href="/corp/gnav.css"><link rel="stylesheet" href="/corp/home-v2.css">${analytics}</head>
<body class="v2">
<a class="sr skip" href="#main">Skip to content</a>
<div class="gn-frame" data-gn-frame="v2">${nav.sprite}<header class="gtop" data-top><div class="wrap gn-wrap">
  <a class="brand" href="/" aria-label="Gully Labs home">${logo(146, 26)}</a>
  ${nav.nav}
  <div class="acts">${nav.search}${nav.theme}${nav.action}${nav.burger}</div>
</div></header>
${nav.drawer}</div>
<main id="main">
  <section class="wrap hero site-hero" id="about">
    <div>
      <h1>${WORDS[ps.length] ?? ps.length} products, one team</h1>
      <p>Trading, payments, identity, data and tools for creators. Each product is its own business, with its own Safe.</p>
      <div class="cta"><a class="btn primary" href="#products">${icon('boxes', 's16')}See the products</a><a class="btn" href="#build">${icon('code', 's16')}Build with us</a></div>
      <div class="hero-proof" id="live-now" tabindex="-1" data-proof>${doc ? proof(facts) : '<span>Not read right now</span>'}</div>
    </div>
    <div class="hero-art" aria-hidden="true"><div data-hero-ill></div><div class="owl-plate"><img src="${V2}assets/kit/owl-laptop.png" alt="" width="520" height="780"></div></div>
  </section>

  <section class="sec" id="products"><div class="wrap">
    <div class="sec-h"><div><h2>Products</h2><p class="lead">Pick one to visit its own site.</p></div><div class="seg" role="group" aria-label="Show products by area" data-pf><button type="button" aria-pressed="true" data-a="all">All</button>${groups.map((g) => `<button type="button" aria-pressed="false" data-a="${g.id}">${esc(g.name)}</button>`).join('')}</div></div>
    <div class="pgrid" data-pgrid>${ps.map(card).join('')}</div>
  </div></section>

  <section class="sec" id="live"><div class="wrap">
    <div class="sec-h" id="chains" tabindex="-1"><div><h2>Live across chains</h2><p class="lead">Where our products are open, read from each product${readAt ? `. Read <span data-read>${esc(readAt)}</span>` : ''}.<span data-missing>${missing(facts, products)}</span></p></div>
      ${money ? `<div class="seg" role="group" aria-label="Volume window" data-vseg>${['24h', '7d', '30d'].map((k, i) => `<button type="button" data-vwin="${k}" aria-pressed="${i === 0}">${k.replace(/(\d+)/, '$1 ')}</button>`).join('')}</div>` : ''}</div>
    ${money ? `<div class="grid figs" data-money>${tileVolume}${tileLocked}${tileFees}${doc.money.routerhouse && rhSeries.length >= 3 ? `
      <section class="pane span-12" id="stack" tabindex="-1"><div class="pane-h">${icon('chart-line')}<h3>RouterHouse volume per day, USD</h3></div><div class="pane-b"><div data-rh-chart></div><p class="cap">Source: ${esc(host(rh?.ranges?.['30d']?.source ?? 'app.routerhouse.xyz'))}${readAt ? ` · read ${esc(readAt)}` : ''}</p></div></section>` : ''}</div>` : ''}
    <div class="pgrid hf-chains" data-chains>${chainCards(facts, products)}</div>
  </div></section>

  <section class="sec" id="build"><div class="wrap">
    <div class="sec-h"><div><h2>Build with us</h2><p class="lead">Docs, status and packages for every product.</p></div></div>
    <div class="bgrid">
      <a href="https://docs.gullylabs.xyz/" class="bcard" target="_blank" rel="noopener"><span class="ic">${icon('book-open')}</span><b>Docs</b><small>Guides and API pages for each product</small></a>
      <a href="https://status.gullylabs.xyz/" class="bcard" target="_blank" rel="noopener"><span class="ic">${icon('activity')}</span><b>Status</b><small>Live state of every service</small></a>
      <a href="/downloads" class="bcard"><span class="ic">${icon('download')}</span><b>Downloads</b><small>Packages, plugins and apps</small></a>
      <a href="/partners" class="bcard"><span class="ic">${icon('mail')}</span><b>Partner with us</b><small>For launchpads, wallets and chains</small></a>
    </div>
  </div></section>

  <section class="sec" id="join"><div class="wrap join">
    <div><h2>Join the team</h2><p class="lead">Small jobs on real products. See what is open, how points work, and apply.</p>
      <div class="cta"><a class="btn primary" href="${JOIN_URL}">${icon('user-plus', 's16')}See open jobs</a></div>
      <p class="join-now" data-join-now aria-live="polite"></p></div>
    <ul class="join-jobs">${JOIN_JOBS.map(([ic, t]) => `<li><span class="ic">${icon(ic)}</span>${esc(t)}</li>`).join('')}</ul>
  </div></section>

  <section class="sec" id="contact"><div class="wrap contact">
    <div class="owl-plate"><img src="${V2}assets/kit/owl-thumbs-up.png" alt="Gully Labs owl" width="520" height="780" loading="lazy"></div>
    <div><h2>Talk to the team</h2><p class="lead">Questions, partnerships or a bug to report. We read every message.</p>
      <div class="cta"><a class="btn primary" href="mailto:team@gullylabs.xyz">${icon('mail', 's16')}team@gullylabs.xyz</a><a class="btn" href="${X}" target="_blank" rel="noopener">${xMark()}Follow on X</a></div></div>
  </div></section>
</main>
<div class="scrim" id="dlg-safe" hidden><div class="modal" role="dialog" aria-modal="true" aria-labelledby="dlg-safe-h"><div class="mh">${icon('shield-check')}<h2 id="dlg-safe-h">Safe</h2><span class="sp"></span><button type="button" class="btn icon ghost" data-close aria-label="Close">${icon('x')}</button></div><div class="mb" data-safe-list></div><div class="mf ink3" data-safe-src></div></div></div>
<footer class="foot"><div class="wrap">${logo(146, 26)}<span>© 2026 Gully Labs</span>
  <a href="/projects">${icon('boxes', 's16')}All projects</a><a href="https://docs.gullylabs.xyz/">${icon('book-open', 's16')}Docs</a><a href="https://status.gullylabs.xyz/">${icon('activity', 's16')}Status</a><a href="mailto:team@gullylabs.xyz">${icon('mail', 's16')}Email</a><a href="mailto:team@gullylabs.xyz?subject=Problem%20on%20gullylabs.xyz">${icon('message-circle', 's16')}Report a problem</a>
  <nav aria-label="Legal" class="legal"><a href="/terms">${icon('file-text', 's16')}Terms</a><a href="/privacy">${icon('lock', 's16')}Privacy</a><a href="/legal">${icon('scale', 's16')}Legal</a></nav></div></footer>
${doc ? `<script type="application/json" id="labs-boot">${json(slim(doc))}</script>` : ''}
<script type="application/json" id="labs-hero">${json(hero.map((p) => ({ name: p.name, area: GROUPS.find((g) => g.id === p.group)?.name ?? '', mark: M + p.mark.dark })))}</script>
<script src="${V2}assets/vendor/lucide-icons.js"></script><script src="${V2}assets/vendor/uPlot.iife.min.js"></script><script src="${V2}gl.js"></script><script src="/corp/gnav.js"></script>
<script src="/corp/home-v2.js"></script>
</body></html>`
}

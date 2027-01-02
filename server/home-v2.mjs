// gullylabs.xyz home in Gully V3, "Blocks" (owner pick 2026-12-29 for every Gully Labs surface): the blue lead block with
// one big figure and one action, the live volume beside it, big-figure tiles, tiles to press. The parts are the kit's.
// Pure: the page from the board document (GET /api/labs/stats, server/labs-stats.mjs) and the resolved Company menu
// (server/home-menu.mjs). Every figure is the board's own, with its source and read time; a figure that is not ok is a
// word ("Not read", "Soon"), never 0 and never a sample. public/corp/home-v2.js draws the charts and refreshes every 60 s.
// The header is the shared site navigation (server/site-nav.mjs: Products, Build, Company, Help, All + Open app); it
// keeps the menu contract of the reach and nav gates (scripts/design/reach-check.mjs, nav-check.mjs):
// header .nav .menu, header .acts, #drawer, [data-menu], [data-burger], #labs-boot.
// Styles: public/gully-v3 (the shared package, byte-identical) + public/corp/home-v2.css (tokens only, v2-system check).

import { BUILD_PATH, buildOn } from './build-switch.mjs'
import { AREAS, HOME_MENU } from './home-menu.mjs'
import { siteNav } from './site-nav.mjs'
import { STATE_WORD } from './product-state.mjs'

export const V2 = '/gully-v3/'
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
/** Chain marks (official files in the v2 package, sha256 in its SHA256SUMS). onlight = a dark mark on the white disc. */
export const CHAINS = {
  1: { name: 'Ethereum', file: 'ethereum.svg' },
  42161: { name: 'Arbitrum', file: 'arbitrum.svg' },
  8453: { name: 'Base', file: 'base.svg' },
  56: { name: 'BNB Chain', file: 'bnb.svg' },
  4663: { name: 'Robinhood Chain', file: 'robinhood.svg' },
  99901: { name: 'Kinetiq Elysium', file: 'elysium.png', onlight: true },
  6714: { name: 'Anubis', file: 'anubis.svg' },
  solana: { name: 'Solana', file: 'solana.svg' },
}
const ORDER = [8453, 56, 4663, 99901, 1, 42161, 6714, 'solana']
export const WORD = { ...STATE_WORD, renaming: 'Renaming', paused: 'Paused', stale: 'Stale', error: 'Not answering', held: 'Not shown yet' }

export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
export const json = (o) => JSON.stringify(o).replace(/</g, '\\u003c')
export const usd = (v) => (v >= 1e6 ? `$${(v / 1e6).toFixed(2)}M` : v >= 1e4 ? `$${(v / 1e3).toFixed(1)}K` : `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)
export const icon = (n, cls = '') => `<i data-i="${n}"${cls ? ` class="${cls}"` : ''}></i>`
export const host = (u) => String(u || '').replace(/^https?:\/\/|\/$/g, '')
export const statusOf = (p) => (p.state === 'error' ? 'error' : p.state === 'stale' ? 'stale' : p.paused ? 'paused' : p.status)
export const tone = (s) => (s === 'live' ? 'good' : s === 'error' || s === 'stale' || s === 'paused' ? 'warn' : 'soon')
export const chipOf = (p) => { const s = statusOf(p); return `<span class="chip ${tone(s)}">${icon(s === 'live' ? 'circle-check' : s === 'soon' || s === 'launching' ? 'clock' : 'info')}${esc(s === 'renaming' && p.was ? `Was ${p.was}` : WORD[s] || s)}</span>` }
export const markImg = (p, size = 20, cls = '') => `<span class="mark${size >= 28 ? ' lg' : size <= 16 ? ' sm' : ''}${cls ? ' ' + cls : ''}"><img src="${M}${esc(p.mark?.dark)}" alt="" width="${size}" height="${size}" decoding="async"></span>`
export const chainImg = (id, cls = '') => { const c = CHAINS[id]; return c ? `<img class="cmark ${cls}${c.onlight ? ' onlight' : ''}" src="${V2}assets/chains/${c.file}" alt="" width="24" height="24">` : '' }

/** The chains our products run on: RouterHouse swaps (24 h and 30 d) and Gully Core's deployed chains, from the board. */
export function chainsOf(doc) {
  const seen = new Set()
  for (const p of doc?.products ?? []) for (const k of ['byChain', 'byChain30']) for (const c of p[k] ?? []) if (CHAINS[c.chainId]) seen.add(c.chainId)
  return ORDER.filter((id) => seen.has(id))
}

/** The board as the first paint needs it: each product without its `extra` block, and ranges only for RouterHouse (the
    volume window). Keeps the page light on slow phones (phone gate, slow 4G); the 60 s refresh reads the full board. */
export const slim = (doc) => ({ ...doc, products: (doc.products ?? []).map(({ extra, ranges, ...p }) => (p.id === 'routerhouse' ? { ...p, ranges } : p)) })

/* ---- the frame every Gully V3 page of this site shares (server/pages-v3.mjs draws the inner pages with it) */
const logo = (w, h) => `<img class="logo-d" src="${V2}assets/kit/logotype-reversed.svg" alt="Gully Labs" width="${w}" height="${h}"><img class="logo-l" src="${V2}assets/kit/logotype-color.svg" alt="Gully Labs" width="${w}" height="${h}">`
/** The header: logo, the site navigation (server/site-nav.mjs), search, theme, Open app and the phone menu. */
export const siteTop = (nav) => `<div class="gn-frame" data-gn-frame="v2">${nav.sprite}<header class="gtop" data-top><div class="wrap gn-wrap">
  <a class="brand" href="/" aria-label="Gully Labs home">${logo(146, 26)}</a>
  ${nav.nav}
  <div class="acts">${nav.search}${nav.theme}${nav.action}${nav.burger}</div>
</div></header>
${nav.drawer}</div>`
/** The short footer. */
export const siteFoot = () => `<footer class="foot"><div class="wrap">${logo(146, 26)}<span>© 2026 Gully Labs</span>
  ${buildOn() ? `<a href="${BUILD_PATH}">${icon('hammer', 's16')}Build with us</a>` : ''}<a href="/projects">${icon('boxes', 's16')}All projects</a><a href="https://docs.gullylabs.xyz/">${icon('book-open', 's16')}Docs</a><a href="https://status.gullylabs.xyz/">${icon('activity', 's16')}Status</a><a href="mailto:team@gullylabs.xyz">${icon('mail', 's16')}Email</a><a href="mailto:team@gullylabs.xyz?subject=Problem%20on%20gullylabs.xyz">${icon('message-circle', 's16')}Report a problem</a>
  <nav aria-label="Legal" class="legal"><a href="/terms">${icon('file-text', 's16')}Terms</a><a href="/privacy">${icon('lock', 's16')}Privacy</a><a href="/legal">${icon('scale', 's16')}Legal</a></nav></div></footer>`

/** Pure: the page. `doc` may be null (the board could not be read): figures then say "Not read" and the script retries. */
export function renderHomeV2(head, { doc, menu, products, analytics = '' }) {
  const home = products.filter((p) => p.home)
  const byId = Object.fromEntries((doc?.products ?? []).map((p) => [p.id, p]))
  const live = (p) => ({ ...p, ...(byId[p.id] ?? {}) })
  const ps = home.map(live)
  const nLive = ps.filter((p) => p.status === 'live').length
  const nLater = ps.length - nLive
  const chains = chainsOf(doc)
  const groups = GROUPS.filter((g) => ps.some((p) => p.group === g.id))

  /* ---- header: the shared site navigation (server/site-nav.mjs; contract of the reach and nav gates) */
  const nav = siteNav({ products: (doc?.products ?? products).map(live), home: true })
  const X = 'https://x.com/Gully_Labs'
  const xMark = (w = 16) => `<img class="logo-d" src="${V2}assets/social/x-white.png" alt="" width="${w}" height="${w}"><img class="logo-l" src="${V2}assets/social/x-black.png" alt="" width="${w}" height="${w}">`

  /* ---- figures (server-drawn so the first paint has them; home-v2.js adds sparklines and refreshes) */
  const T = (label, win) => doc?.totals?.find((t) => t.label === label && t.window === win)
  /* the four live tiles (owner 2026-12-21): doc.tiles from server/stat-tiles.mjs; home-v2.js draws the charts into the
     fixed-height .tc slot (no layout shift) and rolls the figures on refresh. A tile without data says so in words. */
  const readAt = doc?.generatedAt ? new Date(doc.generatedAt).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' PT' : null
  const TL = doc?.tiles ?? {}
  const chip = (x) => `<span class="tchip">${x.mark ? `<span class="mk"><img src="${M}${esc(x.mark)}" alt="" width="14" height="14"></span>` : ''}<span>${esc(x.name)}</span><b class="num">${usd(x.usd)}</b></span>`
  const why = (t) => `<p class="twhy">${icon('info', 's16')}${esc(t)}</p>`
  const tile = (id, ic, label, t, inner, src, extra = '') => `<section class="pane kpi tile k-${id}" id="${id}" tabindex="-1"${extra}><span class="l">${icon(ic)}<span data-tl>${esc(label)}</span></span><span class="v num" data-v>${t?.usd != null ? usd(t.usd) : t?.n != null ? `${t.n} <span class="of">of ${t.of}</span>` : 'Not read'}</span>${inner}<span class="tsrc" data-src>${esc(src)}</span></section>`
  /* the feed's own sentence about a figure, beside it (RouterHouse volume: "Includes our own test swaps.") */
  const note = (t) => `<span class="tnote" data-note${t ? '' : ' hidden'}>${esc(t ?? '')}</span>`
  const v0 = TL.volume?.['24h']
  const tileVolume = tile('volume', 'chart-line', 'Volume, 24 h', v0, `<div class="tc" data-tc="volume">${v0 && !v0.bars ? why(v0.why) : ''}</div><div class="tchips" data-chips="volume">${(v0?.parts ?? []).map(chip).join('')}</div>${note(v0?.usd != null ? v0.note : null)}`, `Product indexers, read from chain${readAt ? ` · ${readAt}` : ''}`)
  const L = TL.locked
  const tileLocked = tile('locked', 'lock', 'Value locked', L, `<span class="d" data-d>${L?.change7d ? `${L.change7d.usd >= 0 ? '+' : ''}${usd(L.change7d.usd)} (${L.change7d.pct}%) vs 7 d ago` : L?.since ? `Recorded since ${esc(new Date(L.since).toLocaleDateString('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric' }))}` : ''}</span><div class="tc" data-tc="locked">${L && !L.line ? why(L.why) : ''}</div><div class="tsplit" data-split="locked"></div><div class="tchips" data-chips="locked">${(L?.parts ?? []).map(chip).join('')}</div>`, `Each pool, read on chain${readAt ? ` · ${readAt}` : ''}`)
  const F = TL.fees
  const tileFees = tile('fees', 'scale', 'Fees, 30 d', F, `<span class="d">Into each product's own Safe</span><div class="tc" data-tc="fees">${F && !F.bars ? why(F.why ?? 'No daily fee history yet') : ''}</div><div class="tchips" data-chips="fees">${(F?.parts ?? []).map((x) => `<button type="button" class="tchip" data-safe="${esc(x.id)}" aria-label="${esc(x.name)} fees ${usd(x.usd)}: see its Safe">${x.mark ? `<span class="mk"><img src="${M}${esc(x.mark)}" alt="" width="14" height="14"></span>` : ''}<span>${esc(x.name)}</span><b class="num">${usd(x.usd)}</b></button>`).join('')}</div>`, `Fee inflows, read from chain${readAt ? ` · ${readAt}` : ''}`)
  const LV = TL.live
  const tileLive = tile('live-n', 'circle-check', 'Products live', LV ?? { n: null }, `<button type="button" class="tring" data-live-open aria-haspopup="dialog" aria-label="${LV ? `${LV.n} of ${LV.of} products live: see the list` : 'Products'}"><span class="ringbox" data-ring></span><span>See the list</span></button>`, `Gully registry${readAt ? ` · ${readAt}` : ''}`)
  const kpi = (id, ic, label, t, sub) => `<section class="pane kpi k-${id}" id="${id}" tabindex="-1" aria-live="polite"><span class="l">${icon(ic)}${esc(label)}</span><span class="v num" data-v>${t?.usd != null ? usd(t.usd) : 'Not read'}</span><span class="d" data-d>${esc(sub)}</span>${note(t?.usd != null ? t.note : null)}<span class="spk" data-spk></span></section>`
  const named = (t) => (t?.parts ?? []).map((x) => byId[x.id]?.name).filter(Boolean).join(', ')
  const v24 = T('Volume', '24 h'), tvl = T('Value locked', 'now'), fees = T('Fees', '30 d')
  const rh = byId.routerhouse
  const rps = byId.gullyrpc?.state !== 'ok' ? null : byId.gullyrpc?.figures?.find((f) => f.key === 'rps' && f.state === 'ok')?.value ?? null
  const rhSeries = (rh?.series ?? []).filter((x) => typeof x.v === 'number')
  const rhByChain = (rh?.byChain30 ?? []).filter((c) => CHAINS[c.chainId] && c.usd > 0)

  return `<!doctype html><html lang="en" data-theme="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${head}
<script src="${V2}theme-boot.js"></script>
<link rel="preload" href="${V2}assets/fonts/inter-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="${V2}assets/kit/owl-laptop.png" as="image" media="(min-width: 768px)">
<link rel="stylesheet" href="${V2}tokens.css"><link rel="stylesheet" href="${V2}assets/vendor/uPlot.min.css"><link rel="stylesheet" href="${V2}gl.css"><link rel="stylesheet" href="${V2}site.css"><link rel="stylesheet" href="/corp/gnav.css"><link rel="stylesheet" href="/corp/home-v2.css">${analytics}</head>
<body class="v2">
<a class="sr skip" href="#main">Skip to content</a>
${siteTop(nav)}
<main id="main">
  <section class="wrap hv" id="about">
    <div class="head-block hv-lead">
      <div class="hv-t"><h1>${WORDS[ps.length] ?? ps.length} products, one team</h1>
      <p>Trading, payments, identity, data and tools for creators. Each product is its own business, with its own Safe.</p></div>
      <div class="lv num">${nLive}</div>
      <div class="ll">products live now, ${nLater} on the way${chains.length ? `, on ${chains.length} chains` : ''}</div>
      <a class="btn" href="#products">${icon('boxes', 's16')}See the products</a>
      <img class="hv-owl" loading="lazy" src="${V2}assets/kit/owl-laptop.png" alt="" width="520" height="780">
    </div>
    <section class="pane hv-now" id="now" tabindex="-1" data-now aria-label="Railhaus requests, live"><div class="pane-h"><h2>${byId.gullyrpc?.mark ? markImg(byId.gullyrpc, 16) : icon('activity')}Railhaus right now</h2></div><div class="pane-b"><div class="cnow"><span class="cv">${rps == null ? 'Not read' : Math.round(rps)}</span><span class="cu">requests per second</span></div></div></section>
  </section>

  <section class="sec" id="products"><div class="wrap">
    <div class="sec-h"><div><h2>Products</h2><p class="lead">Pick one to visit its own site.</p></div><div class="seg" role="group" aria-label="Show products by area" data-pf><button type="button" aria-pressed="true" data-a="all">All</button>${groups.map((g) => `<button type="button" aria-pressed="false" data-a="${g.id}">${esc(g.name)}</button>`).join('')}</div></div>
    <div class="pgrid" data-pgrid>${ps.map((p) => {
      const inner = `${markImg(p, 28)}<span class="pc-b"><b>${esc(p.name)}</b><small>${esc(p.line)}</small></span><span class="pc-k" data-k="${esc(p.id)}"></span><span class="pc-f">${chipOf(p)}<span class="ink3 host">${esc(host(p.href))}${p.link === false ? '' : icon('arrow-up-right', 's16')}</span></span>`
      return p.link === false ? `<div class="pcard" id="p-${esc(p.id)}" data-g="${esc(p.group)}">${inner}</div>` : `<a class="pcard" id="p-${esc(p.id)}" data-g="${esc(p.group)}" href="${esc(p.href)}" target="_blank" rel="noopener" aria-label="${esc(p.name)}, ${esc(host(p.href))}">${inner}</a>`
    }).join('')}</div>
  </div></section>

  <section class="sec" id="live"><div class="wrap">
    <div class="sec-h"><div><h2>Live across chains</h2><p class="lead">Read from each product and checked on chain${readAt ? `. Read <span data-read>${esc(readAt)}</span>` : ''}.</p></div>
      <div class="seg" role="group" aria-label="Volume window" data-vseg>${['24h', '7d', '30d'].map((k, i) => `<button type="button" data-vwin="${k}" aria-pressed="${i === 0}">${k.replace(/(\d+)/, '$1 ')}</button>`).join('')}</div></div>
    <div class="grid hv-figs">
      ${doc?.tiles ? `${tileVolume}${tileLocked}${tileFees}${tileLive}` : `${kpi('volume', 'chart-line', 'Volume, 24 h', v24, v24?.parts?.length ? named(v24) : 'Not read')}
      ${kpi('locked', 'lock', 'Value locked', tvl, tvl?.parts?.length ? named(tvl) : 'Not read')}
      ${kpi('fees', 'scale', 'Fees, 30 d', fees, fees?.parts?.length ? `Into each product's own Safe` : 'Not read')}
      <section class="pane kpi k-live" id="live-n" tabindex="-1"><span class="l">${icon('circle-check')}Products live</span><span class="v num">${nLive} <span class="of">of ${ps.length}</span></span><span class="d">Registry status</span><span class="spk"></span></section>`}
      <section class="pane span-8" id="stack" tabindex="-1"><div class="pane-h">${icon('chart-line')}<h3>RouterHouse volume per day, USD</h3><span class="sp"></span>${rhSeries.length >= 3 ? '<span class="chip good"><span class="dot live"></span>Live</span>' : ''}</div><div class="pane-b">${rhSeries.length >= 3 ? `<div data-rh-chart></div><p class="cap">Source: ${esc(host(rh?.ranges?.['30d']?.source ?? 'app.routerhouse.xyz'))}${readAt ? ` · read ${esc(readAt)}` : ''}</p>${note(rh?.note)}` : `<div class="empty"><span data-ill="chart"></span><h4>Not read right now</h4><p>The chart shows once RouterHouse answers with three days of fills.</p></div>`}</div></section>
      <section class="pane span-4"><div class="pane-h">${icon('link')}<h3>Chains</h3></div><div class="pane-b"><div class="marks-row">${chains.map((id) => `<span class="m">${chainImg(id)}${esc(CHAINS[id].name)}</span>`).join('')}${byId.morion ? `<span class="m soon"><img class="cmark logo-d" src="${V2}assets/chains/morion-mark-on-dark.svg" alt="" width="24" height="24"><img class="cmark logo-l" src="${V2}assets/chains/morion-mark-on-light.svg" alt="" width="24" height="24">Morion (soon)</span>` : ''}</div>${rhByChain.length ? `<div class="byc"><p class="cap">RouterHouse volume by chain, 30 d</p><div data-rh-split></div>${note(rh?.note)}</div>` : ''}</div></section>
    </div>
  </div></section>

  <section class="sec" id="build"><div class="wrap">
    <div class="sec-h"><div><h2>For developers</h2><p class="lead">${buildOn() ? 'Hire the team, or use our docs and packages.' : 'Docs, status and packages for every product.'}</p></div>${buildOn() ? `<a class="btn primary" href="${BUILD_PATH}">${icon('hammer', 's16')}Hire the team</a>` : ''}</div>
    <div class="press-grid hv-press">
      ${[['https://docs.gullylabs.xyz/', 'book-open', 'Read the docs', 'Guides and API pages', 1], ['https://status.gullylabs.xyz/', 'activity', 'Check status', 'Live state of every service', 1], ['/downloads', 'download', 'Get the packages', 'SDKs, plugins and apps'], ['/partners', 'mail', 'Partner with us', 'Launchpads, wallets and chains']].map(([href, ic, t, sub, out]) => `<a class="press" href="${href}"${out ? ' target="_blank" rel="noopener"' : ''}>${icon(ic)}<span>${t}<small>${sub}</small></span>${icon('arrow-up-right', 'go')}</a>`).join('\n      ')}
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
      <div class="cta">${buildOn() ? `<a class="btn primary" href="${BUILD_PATH}">${icon('hammer', 's16')}Tell us your project</a>` : ''}<a class="btn${buildOn() ? '' : ' primary'}" href="mailto:team@gullylabs.xyz">${icon('mail', 's16')}team@gullylabs.xyz</a><a class="btn" href="${X}" target="_blank" rel="noopener">${xMark()}Follow on X</a></div></div>
  </div></section>
</main>
<div class="scrim" id="dlg-live" hidden><div class="modal" role="dialog" aria-modal="true" aria-labelledby="dlg-live-h"><div class="mh">${icon('circle-check')}<h2 id="dlg-live-h">Products, live and soon</h2><span class="sp"></span><button type="button" class="btn icon ghost" data-close aria-label="Close">${icon('x')}</button></div><div class="mb" data-live-list></div><div class="mf ink3">From the Gully registry</div></div></div>
<div class="scrim" id="dlg-safe" hidden><div class="modal" role="dialog" aria-modal="true" aria-labelledby="dlg-safe-h"><div class="mh">${icon('shield-check')}<h2 id="dlg-safe-h">Safe</h2><span class="sp"></span><button type="button" class="btn icon ghost" data-close aria-label="Close">${icon('x')}</button></div><div class="mb" data-safe-list></div><div class="mf ink3" data-safe-src></div></div></div>
${siteFoot()}
${doc ? `<script type="application/json" id="labs-boot">${json(slim(doc))}</script>` : ''}
<script src="${V2}assets/vendor/lucide-icons.js"></script><script src="${V2}assets/vendor/uPlot.iife.min.js"></script><script src="${V2}gl.js"></script><script src="/corp/gnav.js"></script>
<script src="/corp/home-v2.js"></script>
</body></html>`
}

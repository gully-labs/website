// gullylabs.xyz home on the Gully Labs Design System v2 (owner approval 2026-12-21: "approved pixel perfect no design
// gaps no ai text or look"; approved screen gully-protocol design/gullylabs-v2-2026-12-21/screen-site.html).
// Pure: the page from the board document (GET /api/labs/stats, server/labs-stats.mjs) and the resolved Company menu
// (server/home-menu.mjs). Every figure is the board's own, with its source and read time; a figure that is not ok is a
// word ("Not read", "Soon"), never 0 and never a sample. public/corp/home-v2.js draws the charts and refreshes every 60 s.
// The header keeps the menu contract of the reach and nav gates (scripts/design/reach-check.mjs, nav-check.mjs):
// header .nav .menu (Products, Stats, Company), header .acts, #drawer, [data-menu], [data-burger], #labs-boot.
// Styles: public/gully-v2 (the shared package, byte-identical) + public/corp/home-v2.css (tokens only, v2-system check).

export const V2 = '/gully-v2/'
const M = '/corp/marks/'
const WORDS = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen', 'Twenty']
export const GROUPS = [
  { id: 'trade', name: 'Trade', icon: 'arrow-left-right' },
  { id: 'pay', name: 'Pay', icon: 'credit-card' },
  { id: 'identity', name: 'Identity', icon: 'fingerprint-pattern' },
  { id: 'ai', name: 'AI', icon: 'sparkles' },
  { id: 'chain', name: 'Chain', icon: 'layers' },
  { id: 'data', name: 'Data', icon: 'radar' },
  { id: 'creators', name: 'Creators', icon: 'users' },
]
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
export const WORD = { live: 'Live', launching: 'Launching', renaming: 'Renaming', paused: 'Paused', soon: 'Soon', stale: 'Stale', error: 'Not answering', held: 'Not shown yet' }

export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const json = (o) => JSON.stringify(o).replace(/</g, '\\u003c')
export const usd = (v) => (v >= 1e6 ? `$${(v / 1e6).toFixed(2)}M` : v >= 1e4 ? `$${(v / 1e3).toFixed(1)}K` : `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)
const icon = (n, cls = '') => `<i data-i="${n}"${cls ? ` class="${cls}"` : ''}></i>`
export const host = (u) => String(u || '').replace(/^https?:\/\/|\/$/g, '')
export const statusOf = (p) => (p.state === 'error' ? 'error' : p.state === 'stale' ? 'stale' : p.paused ? 'paused' : p.status)
export const tone = (s) => (s === 'live' ? 'good' : s === 'error' || s === 'stale' || s === 'paused' ? 'warn' : 'soon')
const chipOf = (p) => { const s = statusOf(p); return `<span class="chip ${tone(s)}">${icon(s === 'live' ? 'circle-check' : s === 'soon' || s === 'launching' ? 'clock' : 'info')}${esc(s === 'renaming' && p.was ? `Was ${p.was}` : WORD[s] || s)}</span>` }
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
  const hero = ['routerhouse', 'gullypay', 'kre8', 'cairn'].map((id) => ps.find((p) => p.id === id)).filter(Boolean)

  /* ---- header menus (contract of the reach and nav gates) */
  const prodRow = (p, part) => {
    const s = statusOf(p)
    const inner = `${markImg(p, part ? 16 : 20, 'ib')}<span class="tx">${esc(p.name)}<small>${esc(s === 'renaming' && p.was ? `Was ${p.was} · ${p.line}` : p.line)}</small></span>${s !== 'live' ? chipOf(p) : ''}`
    return p.link || p.link === undefined ? `<a class="${part ? 'part' : ''}" href="${esc(p.href)}" target="_blank" rel="noopener">${inner}</a>` : `<button class="mi${part ? ' part' : ''}" type="button" data-pick="${esc(p.id)}">${inner}</button>`
  }
  const prodMenu = (h) => [...GROUPS, { id: 'more', name: 'More from Gully Labs', icon: 'boxes' }].map((g) => {
    const list = (doc?.products ?? products).map(live).filter((p) => p.group === g.id && !p.part)
    return list.length ? `<div class="grp"><${h}>${icon(g.icon)}${esc(g.name)}</${h}>${list.map((p) => prodRow(p) + (doc?.products ?? products).map(live).filter((x) => x.part === p.id).map((x) => prodRow(x, true)).join('')).join('')}</div>` : ''
  }).join('')
  const STATS = [['volume', 'chart-line', 'Volume', 'Swaps and payments, 24 h, 7 d or 30 d'], ['locked', 'lock', 'Value locked', 'Pools on mainnets'], ['fees', 'scale', 'Fees', 'What the products earn, 30 d'], ['stack', 'activity', 'Live across chains', 'RouterHouse volume and chains']]
  const statRows = STATS.map(([k, ic, t, s]) => `<button class="mi" type="button" data-goto="${k}"><span class="ib">${icon(ic)}</span><span class="tx">${t}<small>${s}</small></span></button>`).join('')
  const coRow = (r) => {
    const inner = `<span class="ib">${icon(r.icon)}</span><span class="tx">${esc(r.label)}<small>${esc(r.line)}</small></span>${r.status === 'soon' ? `<span class="chip soon">${icon('clock')}Soon</span>` : ''}`
    return r.href ? `<a href="${esc(r.href)}"${r.ext ? ' target="_blank" rel="noopener"' : ''} data-reach="${esc(r.id)}">${inner}</a>` : `<span class="mi soon" role="note" aria-label="${esc(`${r.label}: soon. ${r.line}`)}" data-reach="${esc(r.id)}">${inner}</span>`
  }
  const coMenu = (h) => menu.map((g) => `<div class="grp"><${h}>${icon(g.icon)}${esc(g.title)}</${h}>${g.rows.map(coRow).join('')}</div>`).join('')
  const X = 'https://x.com/Gully_Labs', APP = 'https://app.gullylabs.xyz/'
  const xMark = (w = 16) => `<img class="logo-d" src="${V2}assets/social/x-white.png" alt="" width="${w}" height="${w}"><img class="logo-l" src="${V2}assets/social/x-black.png" alt="" width="${w}" height="${w}">`
  const logo = (w, h) => `<img class="logo-d" src="${V2}assets/kit/logotype-reversed.svg" alt="Gully Labs" width="${w}" height="${h}"><img class="logo-l" src="${V2}assets/kit/logotype-color.svg" alt="Gully Labs" width="${w}" height="${h}">`

  /* ---- figures (server-drawn so the first paint has them; home-v2.js adds sparklines and refreshes) */
  const T = (label, win) => doc?.totals?.find((t) => t.label === label && t.window === win)
  /* the four live tiles (owner 2026-12-21): doc.tiles from server/stat-tiles.mjs; home-v2.js draws the charts into the
     fixed-height .tc slot (no layout shift) and rolls the figures on refresh. A tile without data says so in words. */
  const readAt = doc?.generatedAt ? new Date(doc.generatedAt).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' PT' : null
  const TL = doc?.tiles ?? {}
  const chip = (x) => `<span class="tchip">${x.mark ? `<span class="mk"><img src="${M}${esc(x.mark)}" alt="" width="14" height="14"></span>` : ''}<span>${esc(x.name)}</span><b class="num">${usd(x.usd)}</b></span>`
  const why = (t) => `<p class="twhy">${icon('info', 's16')}${esc(t)}</p>`
  const tile = (id, ic, label, t, inner, src, extra = '') => `<section class="pane kpi tile k-${id}" id="${id}" tabindex="-1"${extra}><span class="l">${icon(ic)}<span data-tl>${esc(label)}</span></span><span class="v num" data-v>${t?.usd != null ? usd(t.usd) : t?.n != null ? `${t.n} <span class="of">of ${t.of}</span>` : 'Not read'}</span>${inner}<span class="tsrc" data-src>${esc(src)}</span></section>`
  const v0 = TL.volume?.['24h']
  const tileVolume = tile('volume', 'chart-line', 'Volume, 24 h', v0, `<div class="tc" data-tc="volume">${v0 && !v0.bars ? why(v0.why) : ''}</div><div class="tchips" data-chips="volume">${(v0?.parts ?? []).map(chip).join('')}</div>`, `Product indexers, read from chain${readAt ? ` · ${readAt}` : ''}`)
  const L = TL.locked
  const tileLocked = tile('locked', 'lock', 'Value locked', L, `<span class="d" data-d>${L?.change7d ? `${L.change7d.usd >= 0 ? '+' : ''}${usd(L.change7d.usd)} (${L.change7d.pct}%) vs 7 d ago` : L?.since ? `Recorded since ${esc(new Date(L.since).toLocaleDateString('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric' }))}` : ''}</span><div class="tc" data-tc="locked">${L && !L.line ? why(L.why) : ''}</div><div class="tsplit" data-split="locked"></div>`, `Each pool, read on chain${readAt ? ` · ${readAt}` : ''}`)
  const F = TL.fees
  const tileFees = tile('fees', 'scale', 'Fees, 30 d', F, `<span class="d">Into each product's own Safe</span><div class="tc" data-tc="fees">${F && !F.bars ? why(F.why ?? 'No daily fee history yet') : ''}</div><div class="tchips" data-chips="fees">${(F?.parts ?? []).map((x) => `<button type="button" class="tchip" data-safe="${esc(x.id)}" aria-label="${esc(x.name)} fees ${usd(x.usd)}: see its Safe">${x.mark ? `<span class="mk"><img src="${M}${esc(x.mark)}" alt="" width="14" height="14"></span>` : ''}<span>${esc(x.name)}</span><b class="num">${usd(x.usd)}</b></button>`).join('')}</div>`, `Fee inflows, read from chain${readAt ? ` · ${readAt}` : ''}`)
  const LV = TL.live
  const tileLive = tile('live-n', 'circle-check', 'Products live', LV ?? { n: null }, `<button type="button" class="tring" data-live-open aria-haspopup="dialog" aria-label="${LV ? `${LV.n} of ${LV.of} products live: see the list` : 'Products'}"><span class="ringbox" data-ring></span><span>See the list</span></button>`, `Gully registry${readAt ? ` · ${readAt}` : ''}`)
  const kpi = (id, ic, label, t, sub) => `<section class="pane kpi k-${id}" id="${id}" tabindex="-1" aria-live="polite"><span class="l">${icon(ic)}${esc(label)}</span><span class="v num" data-v>${t?.usd != null ? usd(t.usd) : 'Not read'}</span><span class="d" data-d>${esc(sub)}</span><span class="spk" data-spk></span></section>`
  const named = (t) => (t?.parts ?? []).map((x) => byId[x.id]?.name).filter(Boolean).join(', ')
  const v24 = T('Volume', '24 h'), tvl = T('Value locked', 'now'), fees = T('Fees', '30 d')
  const rh = byId.routerhouse
  const rhSeries = (rh?.series ?? []).filter((x) => typeof x.v === 'number')
  const rhByChain = (rh?.byChain30 ?? []).filter((c) => CHAINS[c.chainId] && c.usd > 0)

  return `<!doctype html><html lang="en" data-theme="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${head}
<script src="${V2}theme-boot.js"></script>
<link rel="preload" href="${V2}assets/fonts/inter-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${V2}tokens.css"><link rel="stylesheet" href="${V2}assets/vendor/uPlot.min.css"><link rel="stylesheet" href="${V2}gl.css"><link rel="stylesheet" href="${V2}site.css"><link rel="stylesheet" href="/corp/home-v2.css">${analytics}</head>
<body class="v2">
<a class="sr skip" href="#main">Skip to content</a>
<header class="gtop" data-top><div class="wrap">
  <a class="brand" href="/" aria-label="Gully Labs home">${logo(146, 26)}</a>
  <ul class="nav">
    <li><button type="button" aria-expanded="false" aria-controls="m1" data-menu="m1">${icon('boxes', 's16')}Products${icon('chevron-down', 'chev')}</button><div class="menu" id="m1" role="group" aria-label="Products" style="--cols:3"><div class="cols">${prodMenu('h4')}</div></div></li>
    <li><button type="button" aria-expanded="false" aria-controls="m2" data-menu="m2">${icon('chart-line', 's16')}Stats${icon('chevron-down', 'chev')}</button><div class="menu" id="m2" role="group" aria-label="Stats" style="--cols:1"><div class="cols"><div class="grp">${statRows}</div></div></div></li>
    <li><button type="button" aria-expanded="false" aria-controls="m3" data-menu="m3">${icon('briefcase', 's16')}Company${icon('chevron-down', 'chev')}</button><div class="menu" id="m3" role="group" aria-label="Company" style="--cols:2"><div class="cols">${coMenu('h4')}</div></div></li>
  </ul>
  <div class="acts">
    <div data-theme-toggle data-compact></div>
    <a class="btn icon ghost wide-only" href="${X}" target="_blank" rel="noopener" aria-label="Follow Gully Labs on X" title="Follow @Gully_Labs on X">${xMark()}</a>
    <a class="btn primary wide-only" href="${APP}" target="_blank" rel="noopener">${icon('arrow-up-right', 's16')}Open app</a>
    <button class="btn icon ghost burger" type="button" aria-expanded="false" aria-controls="drawer" aria-label="Menu" data-burger>${icon('menu')}</button>
  </div>
</div></header>
<nav class="drawer" id="drawer" data-drawer aria-label="Menu">${prodMenu('h3')}<div class="grp"><h3>${icon('chart-line')}Stats</h3>${statRows}</div>${coMenu('h3')}
  <div class="cta"><a class="btn" href="${X}" target="_blank" rel="noopener">${xMark()}Follow @Gully_Labs on X</a><a class="btn primary" href="${APP}" target="_blank" rel="noopener">${icon('arrow-up-right', 's16')}Open app</a></div></nav>
<main id="main">
  <section class="wrap hero site-hero" id="about">
    <div>
      <h1>${WORDS[ps.length] ?? ps.length} products, one team</h1>
      <p>Trading, payments, identity, data and tools for creators. Each product is its own business, with its own Safe.</p>
      <div class="cta"><a class="btn primary" href="#products">${icon('boxes', 's16')}See the products</a><a class="btn" href="#build">${icon('code', 's16')}Build with us</a></div>
      <div class="hero-proof"><span><b class="num">${nLive}</b> live</span><span><b class="num">${nLater}</b> launching or soon</span><span><b class="num">${chains.length}</b> chains</span></div>
    </div>
    <div class="hero-art" aria-hidden="true"><div data-hero-ill></div><div class="owl-plate"><img src="${V2}assets/kit/owl-laptop.png" alt="" width="520" height="780"></div></div>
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
    <div class="grid figs">
      ${doc?.tiles ? `${tileVolume}${tileLocked}${tileFees}${tileLive}` : `${kpi('volume', 'chart-line', 'Volume, 24 h', v24, v24?.parts?.length ? named(v24) : 'Not read')}
      ${kpi('locked', 'lock', 'Value locked', tvl, tvl?.parts?.length ? named(tvl) : 'Not read')}
      ${kpi('fees', 'scale', 'Fees, 30 d', fees, fees?.parts?.length ? `Into each product's own Safe` : 'Not read')}
      <section class="pane kpi k-live" id="live-n" tabindex="-1"><span class="l">${icon('circle-check')}Products live</span><span class="v num">${nLive} <span class="of">of ${ps.length}</span></span><span class="d">Registry status</span><span class="spk"></span></section>`}
      <section class="pane span-8" id="stack" tabindex="-1"><div class="pane-h">${icon('chart-line')}<h3>RouterHouse volume per day, USD</h3><span class="sp"></span>${rhSeries.length >= 3 ? '<span class="chip good"><span class="dot live"></span>Live</span>' : ''}</div><div class="pane-b">${rhSeries.length >= 3 ? `<div data-rh-chart></div><p class="cap">Source: ${esc(host(rh?.ranges?.['30d']?.source ?? 'app.routerhouse.xyz'))}${readAt ? ` · read ${esc(readAt)}` : ''}</p>` : `<div class="empty"><span data-ill="chart"></span><h4>Not read right now</h4><p>The chart shows once RouterHouse answers with three days of fills.</p></div>`}</div></section>
      <section class="pane span-4"><div class="pane-h">${icon('link')}<h3>Chains</h3></div><div class="pane-b"><div class="marks-row">${chains.map((id) => `<span class="m">${chainImg(id)}${esc(CHAINS[id].name)}</span>`).join('')}${byId.morion ? `<span class="m soon"><img class="cmark logo-d" src="${V2}assets/chains/morion-mark-on-dark.svg" alt="" width="24" height="24"><img class="cmark logo-l" src="${V2}assets/chains/morion-mark-on-light.svg" alt="" width="24" height="24">Morion (soon)</span>` : ''}</div>${rhByChain.length ? `<div class="byc"><p class="cap">RouterHouse volume by chain, 30 d</p><div data-rh-split></div></div>` : ''}</div></section>
    </div>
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

  <section class="sec" id="contact"><div class="wrap contact">
    <div class="owl-plate"><img src="${V2}assets/kit/owl-thumbs-up.png" alt="Gully Labs owl" width="520" height="780" loading="lazy"></div>
    <div><h2>Talk to the team</h2><p class="lead">Questions, partnerships or a bug to report. We read every message.</p>
      <div class="cta"><a class="btn primary" href="mailto:team@gullylabs.xyz">${icon('mail', 's16')}team@gullylabs.xyz</a><a class="btn" href="${X}" target="_blank" rel="noopener">${xMark()}Follow on X</a></div></div>
  </div></section>
</main>
<div class="scrim" id="dlg-live" hidden><div class="modal" role="dialog" aria-modal="true" aria-labelledby="dlg-live-h"><div class="mh">${icon('circle-check')}<h2 id="dlg-live-h">Products, live and soon</h2><span class="sp"></span><button type="button" class="btn icon ghost" data-close aria-label="Close">${icon('x')}</button></div><div class="mb" data-live-list></div><div class="mf ink3">From the Gully registry</div></div></div>
<div class="scrim" id="dlg-safe" hidden><div class="modal" role="dialog" aria-modal="true" aria-labelledby="dlg-safe-h"><div class="mh">${icon('shield-check')}<h2 id="dlg-safe-h">Safe</h2><span class="sp"></span><button type="button" class="btn icon ghost" data-close aria-label="Close">${icon('x')}</button></div><div class="mb" data-safe-list></div><div class="mf ink3" data-safe-src></div></div></div>
<footer class="foot"><div class="wrap"><img class="logo-d" src="${V2}assets/kit/mark-reversed.svg" alt="" width="25" height="24"><img class="logo-l" src="${V2}assets/kit/mark-color.svg" alt="" width="25" height="24"><span>© 2026 Gully Labs</span>
  <a href="/projects">${icon('boxes', 's16')}All projects</a><a href="https://docs.gullylabs.xyz/">${icon('book-open', 's16')}Docs</a><a href="https://status.gullylabs.xyz/">${icon('activity', 's16')}Status</a><a href="mailto:team@gullylabs.xyz">${icon('mail', 's16')}Email</a><a href="mailto:team@gullylabs.xyz?subject=Problem%20on%20gullylabs.xyz">${icon('message-circle', 's16')}Report a problem</a>
  <nav aria-label="Legal" class="legal"><a href="/terms">${icon('file-text', 's16')}Terms</a><a href="/privacy">${icon('lock', 's16')}Privacy</a><a href="/legal">${icon('scale', 's16')}Legal</a></nav></div></footer>
${doc ? `<script type="application/json" id="labs-boot">${json(slim(doc))}</script>` : ''}
<script type="application/json" id="labs-hero">${json(hero.map((p) => ({ name: p.name, area: GROUPS.find((g) => g.id === p.group)?.name ?? '', mark: M + p.mark.dark })))}</script>
<script src="${V2}assets/vendor/lucide-icons.js"></script><script src="${V2}assets/vendor/uPlot.iife.min.js"></script><script src="${V2}gl.js"></script><script src="${V2}site-nav.js"></script>
<script src="/corp/home-v2.js"></script>
</body></html>`
}

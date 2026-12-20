// gullylabs.xyz home page: option B "Shelf" (owner pick 2026-12-18, design gully-protocol design/gullylabs-onepage-2026-12-18).
// One fixed 16:9 screen (public/corp/stage.js scales it to fit every browser; phones and portrait get the stacked layout):
// company line, four totals (volume 24 h / 7 d / 30 d), the connection map (owner 2026-12-20, hybrid
// A+B: how the stack fits, Railhaus under everything, with the newest on-chain event as an in-card toast), and a shelf of
// seven groups holding every home product of server/data/labs-products.json (home: true), each tile live from GET /api/labs/stats (server/labs-stats.mjs) with a
// 24 h / 7 d / 30 d chart; a tile opens in place with every figure, chart and split. The server inlines the current board document as JSON (not a
// script: the CSP allows no inline scripts) so the first paint has real figures; public/corp/shelf.js draws and refreshes.
// Assets: public/corp (official marks byte-identical, SHA256SUMS; fonts; icons = Lucide, ISC).

import { labsStats, PRODUCTS } from './labs-stats.mjs'
import { HOME_MENU } from './home-menu.mjs'

export const ANALYTICS = '<script defer src="https://analytics.gullylabs.xyz/script.js" data-website-id="78f29233-9f70-4c45-a440-35d1457d2207" data-domains="gullylabs.xyz,docs.gullylabs.xyz,app.gullylabs.xyz,blog.gullylabs.xyz,holdermaps.xyz,gullysecurity.xyz" data-web3="true"></script>'

const json = (o) => JSON.stringify(o).replace(/</g, '\\u003c')

const WORDS = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen']
const escH = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])

/** The page. `doc` is injectable for tests; otherwise the cached board document (never waits when one exists). */
export async function renderCorporate(head, { doc, analytics = true } = {}) {
  let d = doc
  if (!d) {
    try {
      d = await labsStats()
    } catch {
      d = null // shelf.js then reads /api/labs/stats itself
    }
  }
  const home = PRODUCTS.filter((p) => p.home)
  const groups = new Set(home.map((p) => p.group)).size
  // Without script (and for search engines): every home product as a plain link list; shelf.js replaces it.
  const plain = home.map((p) => `<li><a href="${escH(p.fallback ?? p.href)}">${escH(p.name)}</a>: ${escH(p.line)}</li>`).join('')
  const stat = (id, label) => `<gl-stat id="${id}" label="${label}" unit="usd" live tabindex="-1"></gl-stat>`
  return `<!doctype html><html lang="en" data-theme="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${head}
<link rel="preload" href="/corp/fonts/figtree-latin-500.woff2" as="font" type="font/woff2" crossorigin><link rel="preload" href="/corp/fonts/ibm-plex-mono-latin-500.woff2" as="font" type="font/woff2" crossorigin>
<script src="/corp/stage.js"></script><link rel="stylesheet" href="/corp/shelf.css">${analytics ? ANALYTICS : ''}</head>
<body>
<a class="sr skip" href="#main">Skip to content</a>
<div class="bands" aria-hidden="true"></div>
<div class="stage" id="stage">
<header class="top" data-top></header>
<nav class="drawer" id="drawer" data-drawer aria-label="Menu"></nav>
<main id="main" class="wrap main">
  <section class="intro" id="about" aria-labelledby="h">
    <div class="eyebrow" data-eyebrow></div>
    <h1 id="h">We build and run onchain products.</h1>
    <p>${WORDS[home.length] ?? home.length} products in ${(WORDS[groups] ?? String(groups)).toLowerCase()} groups. Every figure is read live from each product; one that does not add up is not shown.</p>
    <div class="stats"><div class="sv">${stat('volume', 'Volume')}<div class="vseg" role="group" aria-label="Volume window">${['24h', '7d', '30d'].map((k, i) => `<button type="button" data-vwin="${k}" data-no-icon="a time window toggle: the window is its label" aria-pressed="${i === 0}">${k.replace(/(\d+)/, '$1 ')}</button>`).join('')}</div></div>${stat('locked', 'Value locked')}${stat('fees', 'Fees, 30 d')}<gl-stat id="live" label="Products live" unit="plain" full tabindex="-1"></gl-stat></div>
    <section class="stack" id="stack" tabindex="-1" aria-labelledby="stack-h"><h2 id="stack-h"><svg class="ico s16" viewBox="0 0 24 24" aria-hidden="true"><path d="M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z"/><path d="M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12"/><path d="M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17"/></svg>How it fits together</h2><div class="smap" data-map></div><div class="mtoast" data-toast data-toast-region role="status" aria-live="polite" data-toast-events="swap,trade"></div></section>
  </section>
  <section class="shelf" aria-label="Our products" data-shelf><ul class="plain">${plain}</ul></section>
</main>
<footer class="foot" data-foot><div class="wrap"><span>© 2026 Gully Labs</span><a href="mailto:team@gullylabs.xyz">team@gullylabs.xyz</a><a href="/projects">All projects</a><nav aria-label="Legal"><a href="/terms">Terms</a><a href="/privacy">Privacy</a><a href="/legal">Legal</a></nav></div></footer>
</div>
${d ? `<script type="application/json" id="labs-boot">${json(d)}</script>` : ''}
<script type="application/json" id="labs-menu">${json(HOME_MENU)}</script>
<script src="/corp/icons.js"></script>
<script type="module" src="/corp/vendor/gully-live-ui/gl-stat.js"></script>
<script src="/corp/shelf.js"></script>
</body></html>`
}

// gullylabs.xyz home page: option B "Shelf" (owner pick 2026-12-18, design gully-protocol design/gullylabs-onepage-2026-12-18).
// One fixed 16:9 screen (public/corp/stage.js scales it to fit every browser; phones and portrait get the stacked layout):
// company line, four totals, the live on-chain feed, and a shelf of six groups holding the twelve home products of
// server/data/labs-products.json (home: true), each tile live from GET /api/labs/stats (server/labs-stats.mjs) with a
// 24 h / 7 d / 30 d chart; a tile opens in place with every figure, chart and split. The server inlines the current board document as JSON (not a
// script: the CSP allows no inline scripts) so the first paint has real figures; public/corp/shelf.js draws and refreshes.
// Assets: public/corp (official marks byte-identical, SHA256SUMS; fonts; icons = Lucide, ISC).

import { labsStats, PRODUCTS } from './labs-stats.mjs'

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
    <p>${WORDS[home.length] ?? home.length} products in ${(WORDS[groups] ?? String(groups)).toLowerCase()} groups. Every figure comes from the product's own feed and is checked against the chain.</p>
    <div class="stats">${stat('volume', 'Volume, 30 d')}${stat('locked', 'Value locked')}${stat('fees', 'Fees, 30 d')}${stat('vol24', 'Volume, 24 h')}</div>
    <div class="feed" id="feed" tabindex="-1"><h2>Live on chain</h2><div class="list" data-feed aria-live="polite"></div></div>
  </section>
  <section class="shelf" aria-label="Our products" data-shelf><ul class="plain">${plain}</ul></section>
</main>
<footer class="foot" data-foot><div class="wrap"><span>© 2026 Gully Labs</span><a href="mailto:team@gullylabs.xyz">team@gullylabs.xyz</a><a href="/projects">All projects</a><nav aria-label="Legal"><a href="/terms">Terms</a><a href="/privacy">Privacy</a><a href="/legal">Legal</a></nav></div></footer>
</div>
${d ? `<script type="application/json" id="labs-boot">${json(d)}</script>` : ''}
<script src="/corp/icons.js"></script>
<script type="module" src="/corp/vendor/gully-live-ui/gl-stat.js"></script>
<script src="/corp/shelf.js"></script>
</body></html>`
}

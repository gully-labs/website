// gullylabs.xyz home page: the corporate Board (owner pick "A · Board", 2026-12-18). One page: company line, Follow on X
// (main action), Open app (app.gullylabs.xyz), every product from server/data/labs-products.json (orbit in the hero, grouped list below), and the live stats
// board from GET /api/labs/stats (server/labs-stats.mjs). The server inlines the current board document as JSON (not a
// script: the CSP allows no inline scripts) so the first paint has real figures; public/corp/board.js draws and refreshes.
// Assets: public/corp (official marks byte-identical, SHA256SUMS; fonts; icons = Lucide, ISC).

import { labsStats } from './labs-stats.mjs'

export const ANALYTICS = '<script defer src="https://analytics.gullylabs.xyz/script.js" data-website-id="78f29233-9f70-4c45-a440-35d1457d2207" data-domains="gullylabs.xyz,docs.gullylabs.xyz,app.gullylabs.xyz,blog.gullylabs.xyz,holdermaps.xyz,gullysecurity.xyz" data-web3="true"></script>'

const json = (o) => JSON.stringify(o).replace(/</g, '\\u003c')

/** The page. `doc` is injectable for tests; otherwise the cached board document (never waits when one exists). */
export async function renderCorporate(head, { doc, analytics = true } = {}) {
  let d = doc
  if (!d) {
    try {
      d = await labsStats()
    } catch {
      d = null // board.js then reads /api/labs/stats itself
    }
  }
  return `<!doctype html><html lang="en" data-theme="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${head}
<link rel="preload" href="/corp/fonts/figtree-latin-500.woff2" as="font" type="font/woff2" crossorigin><link rel="preload" href="/corp/fonts/ibm-plex-mono-latin-500.woff2" as="font" type="font/woff2" crossorigin>
<script src="/corp/theme.js"></script><link rel="stylesheet" href="/corp/board.css">${analytics ? ANALYTICS : ''}</head>
<body>
<a class="sr" href="#main">Skip to content</a>
<header class="top" data-top></header>
<nav class="drawer" id="drawer" data-drawer aria-label="Menu"></nav>
<main id="main">
  <div class="hero" id="about"><div class="wrap">
    <div>
      <div class="eyebrow" data-eyebrow></div>
      <h1>We build and run onchain products. Here is how they are doing.</h1>
      <p>Every number on this page comes from the product's own feed and is checked against the chain before it shows.</p>
      <div class="cta">
        <a class="btn solid" href="https://x.com/Gully_Labs" target="_blank" rel="noopener"><img class="xm on-dark" data-src="/corp/marks/x-black.png" alt="" width="16" height="16"><img class="xm on-light" data-src="/corp/marks/x-white.png" alt="" width="16" height="16">Follow @Gully_Labs on X</a>
        <a class="btn" href="https://app.gullylabs.xyz/" target="_blank" rel="noopener" data-i="arrow-up-right">Open app</a>
      </div>
      <div class="live-slot" data-live aria-live="polite"></div>
    </div>
    <nav class="net" data-net aria-label="Our products"></nav>
  </div></div>
  <div class="tape" id="activity" aria-label="Latest swaps on chain"><div class="row" data-tape></div></div>
  <section class="wrap" id="volume">
    <div class="sh"><h2 data-i="chart-line">Across every product</h2><span class="readat" data-read></span></div>
    <div class="totals" data-totals></div>
  </section>
  <section class="wrap" id="products">
    <div class="sh"><h2 data-i="boxes">Every product</h2><span class="readat">Status from the Gully registry and each product's own feed</span></div>
    <div class="plist" data-more></div>
  </section>
  <section class="wrap">
    <div class="sh"><h2 data-i="layout-grid">Product by product</h2><span class="readat">${'Hover a chart for each figure'}</span></div>
    <div class="wall" data-wall></div>
  </section>

</main>
<footer class="foot" data-foot></footer>
${d ? `<script type="application/json" id="labs-boot">${json(d)}</script>` : ''}
<script src="/corp/icons.js"></script>
<script src="/corp/board.js"></script>
</body></html>`
}

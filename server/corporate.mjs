// gullylabs.xyz home page. Since 2026-12-21 on the Gully Labs Design System v2 (owner: "approved pixel perfect no
// design gaps no ai text or look"; screen gully-protocol design/gullylabs-v2-2026-12-21/screen-site.html): header with
// Products, Stats and Company menus, products by area with their lead figures, live totals, RouterHouse volume and the
// chains, build links and contact. The page itself is server/home-v2.mjs (pure); this file feeds it the cached board
// document (GET /api/labs/stats, server/labs-stats.mjs) and the resolved Company menu, inlined as JSON (not a script:
// the CSP allows no inline scripts) so the first paint has real figures; public/corp/home-v2.js refreshes every 60 s.
// Shared parts: public/gully-v2 (byte-identical copy of gully-ops sites/_shared/gully-v2, drift-checked in the deploy).
// Previous home (Shelf, 2026-12-18): public/corp/shelf.js, shelf.css and stage.js, kept for one release as the rollback
// source; the deploy rollback puts the previous image back.

import { labsStats, PRODUCTS } from './labs-stats.mjs'
import { HOME_MENU } from './home-menu.mjs'
import { renderHomeV2 } from './home-v2.mjs'

export const ANALYTICS = '<script defer src="https://analytics.gullylabs.xyz/script.js" data-website-id="78f29233-9f70-4c45-a440-35d1457d2207" data-domains="gullylabs.xyz,docs.gullylabs.xyz,app.gullylabs.xyz,blog.gullylabs.xyz,holdermaps.xyz,gullysecurity.xyz" data-web3="true"></script>'

/** The page. `doc` is injectable for tests; otherwise the cached board document (never waits when one exists). */
export async function renderCorporate(head, { doc, analytics = true } = {}) {
  let d = doc
  if (!d) {
    try {
      d = await labsStats()
    } catch {
      d = null // home-v2.js then reads /api/labs/stats itself
    }
  }
  return renderHomeV2(head, { doc: d, menu: HOME_MENU, products: PRODUCTS, analytics: analytics ? ANALYTICS : '' })
}

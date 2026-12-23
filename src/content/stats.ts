// Nothing numeric lives here: every figure on the site is read live from /api/stats (server/stats.mjs), and the product
// counts come from the one product list (server/data/labs-products.json, checked against the Gully registry by
// scripts/test-corporate.mjs), so /about and /ecosystem count what the home page counts.
import list from '../../server/data/labs-products.json' with { type: 'json' }

const shown = list.products as { name: string; status: string }[]
export const PRODUCTS_TOTAL = shown.length
export const PRODUCTS_LIVE = shown.filter((p) => p.status === 'live').length
/** Names of the products that are not live yet. */
export const PRODUCTS_NEXT = shown.filter((p) => p.status !== 'live').map((p) => p.name)

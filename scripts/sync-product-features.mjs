// Refresh server/data/product-features.json: which feature of which product is live, on which chain, from gully-ops
// origin/main (stack/registry/products.json, stack/sync/products/*.json, stack/routerhouse/features.json).
// The home page's words "Swaps live" and "Solana: Soon" are built from this file (server/facts.mjs); no page types them.
//   node scripts/sync-product-features.mjs <gully-ops checkout>            write the file
//   node scripts/sync-product-features.mjs <gully-ops checkout> --check    exit 1 when the file is behind origin/main
import fs from 'node:fs'
import { execFileSync } from 'node:child_process'

const ops = process.argv[2] || '../gully-ops'
const git = (...a) => execFileSync('git', ['-C', ops, ...a], { encoding: 'utf8', maxBuffer: 1e8 })
git('fetch', '-q', 'origin')
const show = (p) => JSON.parse(git('show', `origin/main:${p}`))
// Only the price a card shows (Tendra's fee) is copied; every other price stays with its own source.
const registry = show('stack/registry/products.json').products
const synced = new Set(git('ls-tree', '--name-only', 'origin/main', 'stack/sync/products/').split('\n').filter(Boolean).map((f) => f.split('/').pop().replace(/\.json$/, '')))
const shown = JSON.parse(fs.readFileSync(new URL('../server/data/labs-products.json', import.meta.url), 'utf8')).products.map((p) => p.registry)
const products = Object.fromEntries(shown.map((id) => {
  const r = registry.find((p) => p.id === id)
  if (!r) throw new Error(`${id} is not in the registry`)
  const s = synced.has(id) ? show(`stack/sync/products/${id}.json`) : {}
  const features = s.featuresFrom ? show(`stack/${s.featuresFrom}/features.json`).features.map((f) => ({ id: f.id, name: f.title, status: f.state })) : (s.features ?? []).map((f) => ({ id: f.id, name: f.name, status: f.status }))
  return [id, { status: r.status, chains: typeof r.chains === 'object' ? r.chains : {}, features, prices: (s.prices ?? []).filter((p) => p.id === 'fee').map((p) => ({ id: p.id, text: p.text })) }]
}))
const out = { $comment: 'Vendored from gully-ops origin/main by scripts/sync-product-features.mjs. Do not edit: change the registry or the sync file, then sync.', products }
const file = new URL('../server/data/product-features.json', import.meta.url), next = JSON.stringify(out, null, 1) + '\n'
if (process.argv.includes('--check')) {
  const same = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n') === next
  console.log(same ? 'product-features.json: same as gully-ops origin/main' : 'product-features.json is behind gully-ops origin/main: run scripts/sync-product-features.mjs')
  process.exit(same ? 0 : 1)
}
fs.writeFileSync(file, next)
console.log(`product-features.json: ${Object.keys(products).length} products`)

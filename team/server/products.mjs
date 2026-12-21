// Products the team works on. One source: the hub's product list (website server/data/labs-products.json, which
// scripts/test-corporate.mjs keeps equal to the Gully registry: names, renames, status, marks). The Dockerfile copies
// that file and public/corp/marks in; nothing about a product is typed here. Retired products are not in that list.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const FILE = process.env.TEAM_PRODUCTS_FILE || [path.join(here, 'data/labs-products.json'), path.join(here, '../../server/data/labs-products.json')].find((f) => fs.existsSync(f))
const raw = JSON.parse(fs.readFileSync(FILE, 'utf8'))

const LABS = { id: 'gullylabs', registry: 'gully-labs', name: 'Gully Labs', url: 'https://gullylabs.xyz/', status: 'live', mark: { dark: 'labs-mark-reversed.svg', light: 'labs-mark-color.svg' } }
export const PRODUCTS = Object.freeze([LABS, ...raw.products.map((p) => ({ id: p.id, registry: p.registry, name: p.name, url: p.href, status: p.status, mark: p.mark, line: p.line ?? '' }))].map(Object.freeze))
const byId = new Map(PRODUCTS.map((p) => [p.id, p]))
// The registry id (gully-pay) and the hub id (gullypay) both find the product.
for (const p of PRODUCTS) if (p.registry) byId.set(p.registry, p)
export const productById = (id) => byId.get(String(id ?? '').toLowerCase()) ?? null
/** What the browser gets: name, status and where its marks are served. */
export const publicProducts = () => PRODUCTS.map((p) => ({ id: p.id, name: p.name, url: p.url, status: p.status, mark: `/brand/marks/${p.mark.dark}`, markLight: `/brand/marks/${p.mark.light}` }))

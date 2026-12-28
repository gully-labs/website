// Gully Labs' own Safes from the Gully registry (website server/data/registry-products.json, vendored from gully-ops
// stack/registry/products.json by scripts/sync-registry-products.mjs). Nothing here is typed by hand: an address the
// registry does not carry is null, and the portal says so.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const ADDR = /^0x[0-9a-fA-F]{40}$/
/** Gully Labs' own public links from the same file: website, discord, x, telegram, github. One the registry lacks is left out. */
export function labsLinks(file = process.env.TEAM_REGISTRY_FILE) {
  const f = [file, path.join(here, 'data/registry-products.json'), path.join(here, '../../server/data/registry-products.json')].find((p) => p && fs.existsSync(p))
  return f ? { ...(JSON.parse(fs.readFileSync(f, 'utf8')).labs?.links ?? {}) } : {}
}
export function labsSafes(file = process.env.TEAM_REGISTRY_FILE) {
  const f = [file, path.join(here, 'data/registry-products.json'), path.join(here, '../../server/data/registry-products.json')].find((p) => p && fs.existsSync(p))
  if (!f) return { marketing: null, master: null, source: null }
  const d = JSON.parse(fs.readFileSync(f, 'utf8'))
  const ok = (a) => (ADDR.test(String(a ?? '')) ? a : null)
  return { marketing: ok(d.labs?.safes?.['8453']), master: ok(d.labs?.masterSafe?.['8453']), source: d.source ?? null, sha: d.sha256 ? String(d.sha256).slice(0, 12) : null }
}

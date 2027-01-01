// Renamed products have no page on gullylabs.xyz (owner 2026-12-20: no old names or addresses shown anywhere): the old address
// answers 301 to the product's own site, it is not in the sitemap, and nothing this site draws links to it.
//   node --test scripts/test-renamed-pages.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { movedPageUrl, RENAMED_PRODUCT_URLS } from '../server/hosts.mjs'
import { sitemapFor } from '../server/seo.mjs'
import { RENAMED_SITES } from '../src/terminal/catalog.ts'

const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')
const REG = JSON.parse(read('server/data/registry-products.json')).products
const ID = { 'gully-id': 'gully-id', pay: 'gully-pay', rpc: 'gully-rpc', ai: 'gully-ai', safe: 'multisig', studio: 'icekut' }
const bare = (u) => String(u).replace(/\/$/, '')

test('each old address goes to the product\'s own site, the one the registry names', () => {
  assert.deepEqual(Object.keys(RENAMED_PRODUCT_URLS).sort(), Object.keys(ID).sort())
  for (const [slug, id] of Object.entries(ID)) {
    const to = RENAMED_PRODUCT_URLS[slug], reg = REG.find((p) => p.id === id)
    assert.ok(reg && reg.status !== 'retired', id)
    if (reg.site) assert.equal(bare(to), bare(reg.site), `${slug}: the registry says ${reg.site}`)
    else assert.equal(bare(to), 'https://icekut.xyz', `${slug}: only ICEKUT has no site in the registry copy`)
    assert.equal(bare(RENAMED_SITES[slug]), bare(to), `${slug}: src/terminal/catalog.ts and server/hosts.mjs name the same site`)
    for (const p of [`/products/${slug}`, `/products/${slug}/`, `/preview/products/${slug}`]) assert.equal(movedPageUrl(p), to, p)
  }
})

test('the statement about the sign-in site stays on gullylabs.xyz, at /oriden', () => {
  assert.equal(movedPageUrl('/gully-id'), 'https://gullylabs.xyz/oriden')
  assert.equal(movedPageUrl('/oriden'), null)
})

test('not in the sitemap, and no link to an old address in the menus, footer, page content or pages', () => {
  const map = sitemapFor('gullylabs.xyz')
  const old = [...Object.keys(ID).map((s) => `/products/${s}`), '/gully-id']
  for (const p of old) assert.ok(!map.includes(`gullylabs.xyz${p}<`), `${p} is in the sitemap`)
  assert.ok(map.includes('<loc>https://gullylabs.xyz/oriden</loc>'))
  for (const f of ['server/data/footer.json', 'server/data/page-content.json', 'src/content/nav.ts', 'src/components/Footer.tsx', 'src/pages/hub/hubData.ts', 'server/site-nav.mjs', 'server/home-menu.mjs', 'server/home-v2.mjs']) {
    const s = read(f)
    for (const p of old) assert.ok(!new RegExp(`['"\`]${p}['"\`#?]`).test(s), `${f} links ${p}`)
  }
})

// HolderMaps is retired into Zayden (registry: status retired; owner 2026-12-20). Owner report 2026-12-21: it was still
// listed as a product in the Gully Labs app (/projects constellation, app menus) and on Gully Security's menus.
// Regression test, blocking: node --test scripts/test-holdermaps-listed.mjs
//   no product list, menu, map or status row names HolderMaps or links holdermaps.xyz
//   where the Holder Map is offered, the link is Zayden's: https://askzayden.xyz/x/holders
//   the $9 Deep check is not sold from any list
// (The old host's own pages under src/holdermaps and the legal texts are not lists: the host answers 301 to Zayden,
// scripts/test-holdermaps-retired.mjs.)
import './_retired-env.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
const code = (p) => read(p).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/([^:'"`])\/\/ .*$/gm, '$1')
const REG = JSON.parse(read('server/data/registry-products.json'))
const ZAYDEN_MAP = 'https://askzayden.xyz/x/holders'

// every file that lists products or draws a menu, a map or a status row
const LISTS = [
  'src/console/Launcher.tsx', 'src/console/Suite.tsx', 'src/console/ui.tsx', 'src/console/figures.ts', 'src/content/site.ts', 'src/content/nav.ts', 'src/content/seoPages.ts',
  'src/docs/DocsLayout.tsx', 'src/pages/developers/services/nav.ts', 'src/pages/developers/PublicOverview.tsx', 'src/pages/hub/hubData.ts', 'src/terminal/catalog.ts',
  'src/pages/Links.tsx', 'server/hub.mjs', 'server/landing.mjs', 'server/landing-graphs.mjs', 'server/home-menu.mjs', 'server/data/home-menu.json', 'server/data/footer.json', 'server/data/labs-products.json',
]

test('the registry says HolderMaps is retired', () => {
  assert.equal(REG.products.find((p) => p.id === 'holdermaps').status, 'retired')
})

test('no product list, menu, map or status row names HolderMaps or links holdermaps.xyz', () => {
  for (const f of LISTS) {
    const s = f.endsWith('.json') ? read(f).replace(/"\$?comment[^"]*":\s*"[^"]*",?/g, '').replace(/"holdermaps":\s*"retired[^"]*",?/, '') : code(f)
    assert.ok(!/HolderMaps/.test(s), `${f} names HolderMaps`)
    assert.ok(!/https:\/\/holdermaps\.xyz(?!\/terms|\/privacy)/.test(s), `${f} links holdermaps.xyz`)
  }
})

test('/projects: no HolderMaps tile, no node on the map, no mark', async () => {
  const { renderProjects, GROUPS } = await import('../server/landing.mjs')
  const html = await renderProjects('<title>Projects</title>', { hub: null, products: null, live: null, stats: null }, { preview: true })
  assert.ok(!/HolderMaps/.test(html), 'the page says HolderMaps')
  assert.ok(!/data-(p|mk)="holdermaps"|icons\/holdermaps\.png/.test(html), 'a HolderMaps tile, node or mark')
  assert.ok(!GROUPS.some((g) => g.keys.includes('holdermaps')))
  assert.ok(html.includes(ZAYDEN_MAP), 'the Holder Map link goes to Zayden')
  // the generated page data (what crawlers read) carries no HolderMaps product either
  const L = JSON.parse(read('server/data/page-content.json')).landing
  assert.ok(!L.products.some((p) => p.key === 'holdermaps' || /HolderMaps/.test(p.name)), 'page-content.json lists HolderMaps (run node scripts/build-page-content.mjs)')
  assert.ok(!JSON.stringify(L).includes('HolderMaps'), 'page-content.json landing names HolderMaps')
})

test('the hub (app) has no HolderMaps product, edge or handoff tab; the Holder Map is a Zayden link', () => {
  const hub = code('src/pages/hub/hubData.ts')
  assert.ok(!/key: 'holdermaps'/.test(hub) && !/\['chain', 'holdermaps'/.test(hub), 'hubData still has the HolderMaps node or its edge')
  assert.ok(hub.includes(ZAYDEN_MAP), 'the Zayden node links the Holder Map')
  assert.ok(code('src/pages/developers/services/nav.ts').includes(`{ id: 'holders', label: 'Zayden holder maps', icon: ScanSearch, product: 'holders', href: '${ZAYDEN_MAP}' }`), 'the app\'s old #holders address opens the Holder Map in Zayden')
  for (const f of ['src/content/site.ts', 'src/console/Launcher.tsx', 'src/pages/Links.tsx']) assert.ok(code(f).includes(ZAYDEN_MAP), `${f}: the Holder Map link is ${ZAYDEN_MAP}`)
  // the docs menu (2026-12-24) lists the retired map's pages only while one is open
  for (const p of JSON.parse(read('server/data/docs-nav.json')).groups.flatMap((g) => g.pages)) assert.equal(!!p.hidden, /Holder Map|Gully Security/.test(p.label), p.label)
})

test('the $9 Deep check is not sold from a list', async () => {
  for (const f of LISTS.filter((x) => !x.endsWith('.json'))) assert.ok(!/Deep check: \$9|deep checks?\b/i.test(code(f).replace(/HOLDER_DEEP|priceCards[\s\S]*?\n\]/g, '')), `${f} offers the Deep check`)
  const { renderProjects } = await import('../server/landing.mjs')
  const html = await renderProjects('<title>Projects</title>', { hub: null, products: null, live: null, stats: null }, { preview: true })
  assert.ok(!/Deep check/i.test(html), '/projects offers the Deep check')
})

// The landing's data adapters (src/pages/hub/hubData.ts, "Constellation", 2026-10-27) against recorded answers of the
// real sources (scripts/fixtures/hub-landing-*.json: /api/hub, /api/hub/products, gullyid.xyz stats, gullyrpc.xyz
// status.json, the indexer feed, all read 2026-10-27/28).
//   npm run test:hub-landing      (no build, no network; node strips the TypeScript types)
import './_retired-env.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const H = await import('../src/pages/hub/hubData.ts')
const fx = (n) => JSON.parse(fs.readFileSync(new URL(`./fixtures/hub-landing-${n}.json`, import.meta.url), 'utf8'))
const hub = fx('hub')
const products = fx('products')
const { shape } = await import('../server/hub-live.mjs')
const live = { generatedAt: '2026-10-28T02:05:00Z', unread: [], id: shape('id', fx('id')), pay: shape('pay', { status: 'operational', services: { api: 'operational', checkout: 'operational', x402: 'operational', webhooks: 'operational', mobile: 'degraded' }, incidents: [] }), rpc: shape('rpc', fx('rpc')), head: shape('head', { chainId: 485590, block: 1829, timestamp: 1793153063 }), feed: shape('feed', fx('feed')) }
const full = { hub, products, live, liveState: 'ok', stats: { totals: { tvlUsd: 71401.4, volumeAllUsd: 6373.01, feesAllUsd: 431.24 } } }
const none = { hub: null, products: null, live: null, liveState: 'error', stats: null }
const NOW = Date.parse('2026-10-28T02:10:00Z')

test('catalog: seven Gully-named products in story order, every link and news item points at a real product', () => {
  assert.deepEqual(H.HUB_PRODUCTS.map((p) => p.key), ['id', 'pay', 'chain', 'rpc', 'security', 'studio', 'ai'])
  const keys = new Set(H.HUB_PRODUCTS.map((p) => p.key))
  for (const [a, b] of H.EDGES) assert.ok(keys.has(a) && keys.has(b), `${a}-${b}`)
  for (const n of H.NEWS) {
    assert.ok(keys.has(n.p), n.t)
    assert.match(n.d, /^\d{4}-\d{2}-\d{2}$/)
    assert.match(n.href, /^https:\/\//)
  }
  // every product page the landing links to exists in the product catalog (src/terminal/catalog.ts)
  const catalog = fs.readFileSync(new URL('../src/terminal/catalog.ts', import.meta.url), 'utf8')
  for (const p of H.HUB_PRODUCTS) assert.ok(catalog.includes(`slug: '${p.page}'`), `/products/${p.page}`)
  for (const p of H.HUB_PRODUCTS) for (const L of [H.MAP.wide, H.MAP.tall]) assert.ok(L.at[p.key], `${p.key} placed`)
  // honest labels checked live on 2026-10-27
  assert.ok(H.NEWS.some((n) => /tip pages/.test(n.t) && n.s === 'rolling out'))
  assert.ok(!H.NEWS.some((n) => /Sentry|Gully Chain/.test(n.t)), 'nothing of the retired chain is news')
  assert.ok(H.NEWS.some((n) => /Merchant review/.test(n.t) && n.s === 'live'))
})

test('readings from live sources: each product gets its own figure', () => {
  const R = H.readings(full, NOW)
  assert.equal(R.id.kpi.v, 31)
  assert.equal(R.id.series.rows.length, 25)
  assert.deepEqual([R.pay.kpi.v, R.pay.kpi.of], [4, 5])
  assert.equal(R.chain.kpi.v, 1829, 'indexer head wins over the hub head')
  assert.equal(R.chain.series.rows.length, 24)
  assert.deepEqual([R.rpc.kpi.v, R.rpc.kpi.of], [6, 6])
  assert.equal(R.holdermaps, undefined, 'HolderMaps is retired into Zayden: no node, no reading')
  assert.equal(R.security.kpi.v, 0, 'a real zero from the counter stays a zero')
  assert.equal(R.ai.state, 'up', 'Zayden is live (registry), no longer drawn as coming')
  assert.equal(R.ai.kpi, null)
  assert.match(R.ai.why, /with sources|Model answering/)
  // ICEKUT (key studio) is a Coming soon page: no figure, never Live
  assert.equal(R.studio.kpi, null)
  assert.equal(R.studio.state, 'coming')
  assert.match(R.studio.why, /^Soon/)
  assert.equal(H.productOf('studio').status, 'soon')
  assert.equal(H.productOf('studio').url, 'https://icekut.xyz')
})

test('no sources: no figures, every product says why', () => {
  const R = H.readings(none, NOW)
  for (const p of H.HUB_PRODUCTS) {
    assert.equal(R[p.key].kpi, null, p.key)
    assert.ok(R[p.key].why, p.key)
  }
  assert.match(R.id.why, /unreadable/)
  const s = H.suite(none)
  assert.equal(s.up, null)
  assert.equal(s.tvl, null)
  assert.deepEqual(H.liveEvents(none), [])
})

test('loading: says Loading, not offline', () => {
  const R = H.readings({ ...none, liveState: 'loading' }, NOW)
  assert.equal(R.id.why, 'Loading…')
  assert.equal(R.pay.why, 'Loading…')
})

test('suite and uptime states', () => {
  const s = H.suite(full)
  assert.equal(s.total, hub.services.filter((x) => x.state !== 'coming').length)
  assert.equal(s.up, hub.services.filter((x) => x.state === 'up').length)
  assert.equal(s.tvl, 71401.4)
  const down = { ...hub, services: hub.services.map((x) => (x.key === 'security' ? { ...x, up: false, state: 'down' } : x)) }
  assert.equal(H.upState(down, 'security'), 'down')
  assert.equal(H.upState(hub, 'security'), 'up')
  assert.equal(H.upState(null, 'pay'), 'reading')
})

test('live events: real, dated, newest first, explorer links only for real hashes', () => {
  const ev = H.liveEvents(full, 8)
  assert.ok(ev.length > 0 && ev.length <= 8)
  for (let i = 1; i < ev.length; i++) assert.ok(Date.parse(ev[i - 1].at) >= Date.parse(ev[i].at))
  for (const e of ev) if (e.href) assert.match(e.href, /^https:\/\/testnet.gullyscan.xyz\/tx\/0x[0-9a-fA-F]{64}$/)
})

test('toasts: nothing on the first reading, one per real change after', () => {
  const a = H.seenOf(full)
  assert.deepEqual(H.changes(null, a, full), [])
  assert.deepEqual(H.changes(a, a, full), [])
  const more = { ...full, hub: { ...hub, quests: { ...hub.quests, completions: hub.quests.completions + 2 } } }
  const c = H.changes(a, H.seenOf(more), more)
  assert.deepEqual(c.map((x) => x.title).sort(), ['Quest completed'])
})

test('formatting and map geometry', () => {
  assert.equal(H.kpiText(null), '–')
  assert.equal(H.kpiText({ v: 5, of: 6, label: '', short: '' }), '5/6')
  assert.equal(H.kpiText({ v: 1829, label: '', short: '' }), '1,829')
  assert.match(H.curve([0, 0], [100, 0], [50, 50]), /^M0 0 Q50\.0 -18\.0 100 0$/)
  assert.equal(H.ago('2026-10-28T02:09:30Z', NOW), 'just now')
  assert.equal(H.ago('2026-10-27T22:10:00Z', NOW), '4 h ago')
})

/* ---- the Peddle family (owner, 2026-11-05): PeddleSwap and Peddles are Gully Labs projects (PeddleQuest retired from this site 2026-12-08) ---- */
const crypto = await import('node:crypto')
const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
const sha = (p) => crypto.createHash('sha256').update(fs.readFileSync(new URL(`../${p}`, import.meta.url))).digest('hex')

test('Peddle family: PeddleSwap (DEX) and Peddles (launchpad), official logos byte for byte, links to their own sites', () => {
  assert.deepEqual(H.PEDDLE_FAMILY.map((p) => [p.key, p.kind, p.url]), [
    ['peddleswap', 'DEX', 'https://peddleswap.xyz/'],
    ['peddles', 'Launchpad', 'https://peddles.xyz/'],
  ])
  // the logo files are the projects' own (public/venues/SOURCES.json): unchanged bytes
  const want = { peddleswap: 'f773774bd341bcb8b6200bd8d2513ad67e8ec8fe38ab9e6df6d29942a5dd5239', peddles: 'cfc3e2fa5c7c215be68a3ae3f9f76fd4704232c0344aab5306cfad2821598d2e' }
  const sources = JSON.parse(read('public/venues/SOURCES.json'))
  for (const p of H.PEDDLE_FAMILY) {
    assert.equal(p.logo, sources[p.key].file, `${p.key} uses its file in public/venues`)
    assert.equal(sha(`public${p.logo}`), want[p.key], `${p.key} logo bytes`)
    assert.equal(p.status, 'live')
    assert.ok(p.line.length > 20 && p.line.length <= 90, `${p.key} one-line description`)
  }
  // each has a page on this site and is a project of the same family in the projects list
  const projects = read('src/content/projects.ts').replace(/\r\n/g, '\n')
  for (const p of H.PEDDLE_FAMILY) assert.match(projects, new RegExp(`slug: '${p.page}',\\s+key: '${p.key}',\\s+family: 'Peddle'`), p.key)
})

test('product count: nine projects (seven Gully-named + PeddleSwap and Peddles) are on /projects; the home page is the app (2026-11-20)', async () => {
  assert.equal(H.PRODUCT_COUNT, 9)
  assert.equal(H.PRODUCT_COUNT_WORD, 'nine')
  assert.ok(H.LANDING_TITLE.length + 13 <= 60 && H.LANDING_DESCRIPTION.length >= 120 && H.LANDING_DESCRIPTION.length <= 160, 'the home title and description are in range')
  // The server's head tags come from the same table as the page's (src/content/seoPages.ts, through
  // server/data/page-content.json), and its list from src/content/appServices.ts (home) and hubData (/projects).
  const { pageMeta } = await import('../server/seo.mjs')
  const served = pageMeta('gullylabs.xyz', '/')
  assert.equal(served.title, `Gully Labs · ${H.LANDING_TITLE}`, 'server title equals the page')
  assert.equal(served.description, H.LANDING_DESCRIPTION, 'server description equals the page')
  assert.equal(served.body.h1, H.LANDING_HEADLINE.join(' '), 'the served h1 is the page headline')
  assert.ok(!/Eight connected/.test(read('server/seo.mjs')))
  const apps = served.ld.find((x) => x['@type'] === 'ItemList')
  assert.equal(apps.itemListElement.length, 6, 'the home ItemList is the six services of the app')
  const projects = pageMeta('gullylabs.xyz', '/projects')
  const list = projects.ld.find((x) => x['@type'] === 'ItemList' && x.name === 'Gully Labs projects')
  for (const p of H.PEDDLE_FAMILY) assert.ok(list.itemListElement.some((i) => i.name === p.name && i.url === p.url), `${p.name} in the /projects ItemList JSON-LD`)
  assert.equal(list.itemListElement.length, H.PRODUCT_COUNT, 'the ItemList counts every project')
  // llms.txt / llms-full.txt name the family and link the two sites
  for (const f of ['server/data/llms.txt', 'server/data/llms-full.txt']) {
    const t = read(f)
    assert.match(t.split('\n').slice(0, 4).join('\n'), /Peddle family for trading and DeFi \(PeddleSwap, a DEX, at https:\/\/peddleswap\.xyz; Peddles, a launchpad at https:\/\/peddles\.xyz\)/, f)
    assert.ok(t.includes('- [PeddleSwap](https://peddleswap.xyz/): A Gully Labs project (Peddle family, DEX).'), f)
    assert.ok(t.includes('- [Peddles](https://peddles.xyz/): A Gully Labs project (Peddle family, Launchpad).'), f)
  }
  // /projects (server-drawn, server/pages-v3.mjs), /ecosystem and the footer present them
  const { PRODUCTS } = await import('../server/labs-stats.mjs')
  for (const id of ['peddleswap', 'peddles']) assert.ok(PRODUCTS.some((p) => p.id === id && p.home), `${id} is a row of /projects`)
  assert.ok(read('src/pages/Ecosystem.tsx').includes('FAMILY'))
  // the site footer lists PeddleSwap and Peddles under Products, from the one footer catalog (server/data/footer.json)
  const footer = JSON.parse(read('server/data/footer.json'))
  const labels = JSON.stringify(footer)
  for (const p of H.PEDDLE_FAMILY) assert.ok(labels.includes(`"${p.name}"`) && labels.includes(p.url), `${p.name} in the footer catalog`)
  assert.ok(!/PeddleQuest/i.test(labels), 'PeddleQuest is retired from this site')
  // the sitemap carries their pages
  const { sitemapFor } = await import('../server/seo.mjs')
  const xml = sitemapFor('gullylabs.xyz')
  for (const p of H.PEDDLE_FAMILY) assert.ok(xml.includes(`https://gullylabs.xyz/projects/${p.page}<`), `/projects/${p.page} in the sitemap`)
})

test('Peddle family readings: live figures from /api/stats, nothing invented', () => {
  const day = (i, v) => ({ t: 1793000000 + i * 86400, v })
  const stats = {
    venues: [
      { key: 'peddleswap', state: 'ok', tvlUsd: 52310.5, volumeAllUsd: null, volume30dUsd: 4100.25, volume24hUsd: 90, feesAllUsd: null, fees24hUsd: 0.27, series: { volume: [day(0, 100), day(1, 140), day(2, 90)], fees: [], tvl: [day(0, 50000), day(1, 52000)] } },
      { key: 'peddles', state: 'ok', tvlUsd: 19090.9, volumeAllUsd: 6373.01, volume24hUsd: 12, feesAllUsd: 431.24, fees24hUsd: 1, daily: [day(0, 10), day(1, 30)] },
      { key: 'gullychain', state: 'ok', tvlUsd: 1 },
    ],
  }
  const R = H.peddleReadings(stats)
  assert.deepEqual(R.peddleswap.tvl, { label: 'value locked', v: 52310.5 })
  assert.deepEqual(R.peddleswap.volume, { label: 'volume, 30 d', v: 4100.25 }, 'no all-time figure: the 30-day one, labelled as such')
  assert.deepEqual(R.peddleswap.fees, { label: 'fees, 24 h', v: 0.27 })
  assert.deepEqual([R.peddleswap.spark, R.peddleswap.sparkOf], [[100, 140, 90], 'volume'])
  assert.deepEqual(R.peddles.volume, { label: 'volume, all time', v: 6373.01 })
  assert.deepEqual(R.peddles.fees, { label: 'fees, all time', v: 431.24 })
  assert.deepEqual(R.peddles.spark, [10, 30], 'older documents: the daily volume')
  assert.equal(R.peddlequest, undefined, 'PeddleQuest is retired from this site')
  const down = H.peddleReadings({ venues: [{ key: 'peddles', state: 'error' }] })
  assert.deepEqual([down.peddles.state, down.peddles.tvl], ['error', null])
  assert.match(down.peddles.why, /unreadable/)
  // a venue with value locked but no volume history draws its value locked
  const tvlOnly = H.peddleReadings({ venues: [{ key: 'peddleswap', state: 'ok', tvlUsd: 400, volumeAllUsd: null, volume24hUsd: null, series: { volume: [], tvl: [day(0, 380), day(1, 400)] } }] })
  assert.deepEqual([tvlOnly.peddleswap.spark, tvlOnly.peddleswap.sparkOf, tvlOnly.peddleswap.volume], [[380, 400], 'tvl', null])
  // a real zero stays a zero; a missing figure stays missing
  const zero = H.peddleReadings({ venues: [{ key: 'peddles', state: 'ok', tvlUsd: 0, volumeAllUsd: null, volume24hUsd: null }] })
  assert.deepEqual([zero.peddles.tvl, zero.peddles.volume, zero.peddles.fees], [{ label: 'value locked', v: 0 }, null, null])
  // before the first answer: loading, no figures
  for (const k of ['peddleswap', 'peddles']) assert.deepEqual([H.peddleReadings(null)[k].state, H.peddleReadings(null)[k].tvl], ['loading', null])
})

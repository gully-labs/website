// The gullylabs.xyz stat row (owner 2026-12-21: "make these sections a live animated chart"): each tile draws its chart
// from real series only, its total equals the sum of its parts, and a missing series gives a reason, never points.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { statTiles } from '../server/stat-tiles.mjs'
import { feeDaily } from '../server/labs-stats.mjs'
import { renderHomeV2, slim } from '../server/home-v2.mjs'
import { HOME_MENU } from '../server/home-menu.mjs'

const NOW = Date.parse('2026-12-21T05:00:00Z')
const H = 3_600_000, D = 86_400_000
const hours = (vals) => vals.map((v, i) => ({ t: new Date(NOW - (vals.length - 1 - i) * H).toISOString(), v }))
const days = (vals) => vals.map((v, i) => ({ t: new Date(NOW - (vals.length - 1 - i) * D).toISOString().slice(0, 10), v }))
const q15 = (n) => Array.from({ length: n }, (_, i) => new Date(Math.floor((NOW - (n - 1 - i) * 6 * H) / 900_000) * 900_000).toISOString())
const tvlExtra = (ts, base) => [{ key: 'tvl', ranges: { '30d': { points: ts.map((t, i) => ({ t, v: base + i })) } } }]

function fixture() {
  const ts = q15(40) // 10 days of 6-hourly recorded points
  const rh24 = hours(Array.from({ length: 24 }, (_, i) => (i % 3) * 2))
  const core24 = hours(Array.from({ length: 24 }, (_, i) => (i === 20 ? 0.5 : 0)))
  const products = [
    { id: 'routerhouse', name: 'RouterHouse', mark: { dark: 'routerhouse.svg' }, status: 'live', home: true, href: 'https://routerhouse.xyz/', ranges: { '24h': { points: rh24 }, '7d': { points: days([1, 2, 3, 4, 5, 6, 7]) }, '30d': { points: days(Array(30).fill(2)) } }, figures: [] },
    { id: 'gullycore', name: 'Gully Core', mark: { dark: 'gullycore.svg' }, status: 'live', home: true, href: 'https://gullycore.xyz/', ranges: { '24h': { points: core24 } }, extra: tvlExtra(ts, 10), figures: [] },
    { id: 'peddleswap', name: 'PeddleSwap', mark: { dark: 'peddleswap.svg' }, status: 'live', home: true, href: 'https://peddleswap.xyz/', extra: tvlExtra(ts, 20), figures: [] },
    { id: 'peddles', name: 'Peddles', mark: { dark: 'peddles.svg' }, status: 'live', home: true, href: 'https://peddles.xyz/', extra: tvlExtra(ts, 30), figures: [{ key: 'fees30d', source: 'https://peddles.xyz/api' }] },
    { id: 'morion', name: 'Morion', mark: { dark: 'morion.svg' }, status: 'launching', home: true, href: 'https://morionhq.xyz/', figures: [] },
  ]
  const sum = (a) => +a.reduce((s, x) => s + x, 0).toFixed(2)
  const v24 = [{ id: 'routerhouse', usd: sum(rh24.map((p) => p.v)) }, { id: 'gullycore', usd: 0.5 }]
  const lockedParts = [{ id: 'gullycore', usd: 49 }, { id: 'peddleswap', usd: 59 }, { id: 'peddles', usd: 69 }]
  const feeParts = [{ id: 'peddles', usd: 2.53 }, { id: 'routerhouse', usd: 4 }, { id: 'gullycore', usd: 1 }]
  const totals = [
    { label: 'Volume', window: '24 h', usd: sum(v24.map((x) => x.usd)), parts: v24 },
    { label: 'Volume', window: '7 d', usd: 28, parts: [{ id: 'routerhouse', usd: 28 }] },
    { label: 'Volume', window: '30 d', usd: 60, parts: [{ id: 'routerhouse', usd: 60 }] },
    { label: 'Value locked', window: 'now', usd: sum(lockedParts.map((x) => x.usd)), parts: lockedParts },
    { label: 'Fees', window: '30 d', usd: sum(feeParts.map((x) => x.usd)), parts: feeParts, notCounted: [] },
  ]
  const dayRows = (n, at, usd) => Array.from({ length: 30 }, (_, i) => ({ day: new Date(NOW - (29 - i) * D).toISOString().slice(0, 10), usd: i === at ? usd : 0, count: i === at ? n : 0 }))
  const fd = feeDaily({
    feesDailyRh: { connected: true, complete: true, readAt: '2026-12-21T04:59:00Z', days: dayRows(2, 29, 4) },
    feesDailyCore: { connected: true, complete: true, readAt: '2026-12-21T04:59:00Z', days: dayRows(1, 28, 1) },
    feesSafes: { products: { routerhouse: [{ chain: 8453, address: '0x779e12e4140fc07888dc5a460f6a59b09ae2eed9' }], 'gully-core': [{ chain: 6714, address: '0xaaa3ee4e1c7b6241156516d4b630a3bf2541f786' }] } },
  })
  return { generatedAt: new Date(NOW).toISOString(), products, totals, events: [], feeDaily: fd }
}

test('each tile draws its chart from the real series, and its total is the sum of its parts', () => {
  const doc = fixture()
  const t = statTiles(doc)
  const sum = (a) => +a.reduce((s, x) => s + x, 0).toFixed(2)
  for (const [w, label] of [['24h', '24 h'], ['7d', '7 d'], ['30d', '30 d']]) {
    const v = t.volume[w], tot = doc.totals.find((x) => x.label === 'Volume' && x.window === label)
    assert.equal(v.usd, sum(v.parts.map((p) => p.usd)), `volume ${w}: total = sum of parts`)
    assert.ok(v.bars, `volume ${w}: bars drawn`)
    assert.equal(sum(v.bars.series.flatMap((s) => s.data)), tot.usd, `volume ${w}: bars add up to the total`)
  }
  assert.equal(t.volume['24h'].bars.labels.length, 24)
  assert.equal(t.locked.usd, sum(t.locked.parts.map((p) => p.usd)))
  assert.ok(t.locked.line && t.locked.line.length >= 3, 'value locked: a line from the recorded history')
  assert.ok(t.locked.change7d, 'value locked: change vs 7 d ago once a week is recorded')
  assert.equal(t.fees.usd, sum(t.fees.parts.map((p) => p.usd)))
  assert.ok(t.fees.bars, 'fees: daily bars from the fee indexer')
  assert.equal(sum(t.fees.bars.series.flatMap((s) => s.data)), 5, 'fees: bars carry what arrived in the Safes')
  const rh = t.fees.parts.find((p) => p.id === 'routerhouse')
  assert.equal(rh.safes[0].url, 'https://basescan.org/address/0x779e12e4140fc07888dc5a460f6a59b09ae2eed9', 'a Safe opens on its explorer')
  assert.equal(t.fees.parts.find((p) => p.id === 'gullycore').safes[0].url, null, 'no made-up explorer for a chain without one')
  assert.deepEqual([t.live.n, t.live.of], [4, 5])
})

test('a missing series is a reason, never points', () => {
  const doc = fixture()
  delete doc.products[0].ranges['24h']
  for (const p of doc.products) delete p.extra
  doc.feeDaily = feeDaily({ feesDailyRh: { __error: 'timeout' }, feesDailyCore: { connected: true, complete: false, catchingUp: [56] }, feesSafes: { __error: 'x' } })
  const t = statTiles(doc)
  assert.equal(t.volume['24h'].bars, null)
  assert.match(t.volume['24h'].why, /No hourly history yet for RouterHouse/)
  assert.equal(t.locked.line, null)
  assert.match(t.locked.why, /No history yet/)
  assert.equal(t.locked.change7d, null)
  assert.equal(t.fees.bars, null)
  assert.ok(t.fees.why)
  // all-zero daily fees beside a non-zero total: no chart (it would read as "no fees")
  const z = fixture()
  for (const p of z.feeDaily.products) p.days = p.days.map((d) => ({ ...d, usd: 0 }))
  assert.equal(statTiles(z).fees.bars, null)
})

test('the page draws the money tiles only by the money rule, each with its source and read time, and the client never invents points', () => {
  const doc = fixture()
  doc.tiles = statTiles(doc)
  const without = renderHomeV2('', { doc, menu: HOME_MENU, products: doc.products })
  for (const id of ['volume', 'locked', 'fees']) assert.ok(!without.includes(`id="${id}"`), `${id} without a product that may show money`)
  doc.money = { routerhouse: true }
  doc.homeTiles = doc.tiles
  const html = renderHomeV2('', { doc, menu: HOME_MENU, products: doc.products })
  for (const id of ['volume', 'locked', 'fees']) {
    const i = html.indexOf(`id="${id}"`)
    assert.ok(i > 0, `${id} tile`)
    const tile = html.slice(i, html.indexOf('</section>', i))
    assert.match(tile, /data-src>[^<]+· Dec 20, 9:00 PM PT</, `${id}: source and read time`)
  }
  assert.match(html, /data-tc="volume"/)
  assert.match(html, /data-safe="routerhouse"/)
  assert.ok(JSON.stringify(slim(doc)).includes('"homeTiles":{"volume"'), 'the inlined board carries the tiles')
  const js = fs.readFileSync(new URL('../public/corp/home-v2.js', import.meta.url), 'utf8')
  assert.ok(!/Math\.random/.test(js))
  assert.match(js, /G\.roll\(/, 'figures roll (instant with reduced motion, in the package)')
  assert.match(fs.readFileSync(new URL('../public/gully-v2/gl.js', import.meta.url), 'utf8'), /prefers-reduced-motion: reduce\)"\)\.matches\) \{ el\.textContent = fmt\(to\)/)
})

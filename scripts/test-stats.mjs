// The home ledger's data (server/stats.mjs) and its watchdog (server/stats-watchdog.mjs), against a stubbed network:
//   - per-venue daily series for volume, fees and value locked, the venue's own API first and DefiLlama second;
//   - the source named per series, `fallback` set when DefiLlama filled it;
//   - lastActivity (the last non-zero volume day), a flat venue series replaced by DefiLlama's when that shows activity;
//   - graceful degradation (DefiLlama down, an unknown slug), the cache, and Cartel Family never coming back;
//   - the pure window logic the chart uses (src/lib/ledgerSeries.ts);
//   - the watchdog: error / empty / flat, never a message, one line for the owner's daily summary after an hour.
//   npm run test:stats      (no build, no network, no real Telegram)

import './_retired-env.mjs'
import { tempDir } from './_temp-dir.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

const tmp = tempDir('gully-stats-')
process.env.DATA_DIR = tmp

const DAY = 86400
const today = Math.floor(Date.now() / 1000 / DAY) * DAY
const dayN = (n) => today - n * DAY // n days ago, seconds

/* ---- the stubbed network ---- */
const calls = []
let llamaDown = false
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const llamaChart = (pts) => ({ total24h: pts.at(-1)?.[1] ?? 0, total7d: 0, totalAllTime: pts.reduce((a, p) => a + p[1], 0), chains: ['Robinhood'], totalDataChart: pts })
const tvlDoc = (pts) => ({ currentChainTvls: { Robinhood: pts.at(-1).totalLiquidityUSD }, tvl: pts })
// Peddles: trades up to 12 days ago, then none. Fees follow the trades.
const peddlesVol = Array.from({ length: 40 }, (_, i) => [dayN(39 - i), 39 - i >= 12 ? 100 + i : 0])
const peddlesFees = peddlesVol.map(([t, v]) => [t, v / 100])
// Value locked history ends YESTERDAY, so today's point must come from the venue's own reading.
const peddlesTvl = Array.from({ length: 40 }, (_, i) => ({ date: dayN(40 - i), totalLiquidityUSD: 60_000 + i * 100 }))
const questTvl = Array.from({ length: 20 }, (_, i) => ({ date: dayN(19 - i), totalLiquidityUSD: 5000 + i }))

let chainTvlDown = false
let chainTvlStale = false
globalThis.fetch = async (input) => {
  const url = String(input?.url ?? input)
  calls.push(url)
  const u = new URL(url)
  if (u.hostname === 'api.llama.fi') {
    if (llamaDown) throw new TypeError('fetch failed')
    if (u.pathname === '/summary/dexs/peddles') return json(llamaChart(peddlesVol))
    if (u.pathname === '/summary/fees/peddles') return json(llamaChart(peddlesFees))
    if (u.pathname === '/protocol/peddles') return json(tvlDoc(peddlesTvl))
    if (u.pathname === '/summary/fees/peddlequest') return json(llamaChart(Array.from({ length: 20 }, (_, i) => [dayN(19 - i), i % 3 === 0 ? 2 : 0])))
    if (u.pathname === '/protocol/peddlequest') return json(tvlDoc(questTvl))
    return json({ message: 'Protocol not found' }, 404)
  }
  if (u.hostname === 'api.deepcore.fun') throw new Error('DeepCore is not a venue any more')
  if (u.hostname.endsWith('peddleswap.xyz')) {
    if (u.hostname !== 'api.peddleswap.xyz') throw new TypeError('fetch failed')
    return json({ volumeUsd24h: 0, tvlUsd: 0, fees24hUsd: 0, counts: { pools: 0, activeLocks: 0 }, volumeSeries: Array.from({ length: 30 }, (_, i) => ({ t: (dayN(29 - i)) * 1000, v: 0 })), tvlSeries: Array.from({ length: 5 }, (_, i) => ({ t: (dayN(5 - i)) * 1000, v: 0 })) })
  }
  if (u.hostname === 'indexer.gullychain.xyz') {
    const row = (a, vol) => ({ address: a, symbol: 'T', source: 'launchpad', creator: '0x' + '12'.repeat(20), createdAt: dayN(1), createdBlock: '74', win: { h24: { vol, buys: 1, sells: 1, makers: 1 } }, liquidityEth: 0.5, mcapEth: 2, holders: 3, txns: 4, progressPct: 10, graduated: false, pool: null, pools: [] })
    if (u.pathname === '/head') return json({ chainId: 485590, block: 207, timestamp: dayN(0) })
    if (u.pathname === '/stats/chain') return chainTvlDown ? json({ error: 'down' }, 503) : json({ chainId: 485590, status: 'ok', updatedAt: Math.floor(Date.now() / 1000) - (chainTvlStale ? 3600 : 5), totalValueUsd: 16938.7, defiTvlUsd: 1365.5, volume: { h24: 766.49, d7: 1427.34, all: 2781.63, unit: 'usd' }, txs: { h24: 306, d7: 2035, all: 5239 } })
    if (u.pathname === '/tokens') return json({ tokens: [row('0x' + 'a1'.repeat(20), 0.25), row('0x' + 'a2'.repeat(20), 0.75)] })
    if (u.pathname.endsWith('/candles')) return json({ candles: [{ t: dayN(20), v: 1 }, { t: dayN(19), v: 0.5 }, { t: dayN(0), v: 0 }] })
    return json({ error: 'not found' }, 404)
  }
  if (u.hostname === 'api.peddles.xyz') {
    if (u.pathname.endsWith('/analytics/platform')) return json({ data: { chains: [{ chainId: 4663, tvlUsd: 72_000, volume24hUsd: 0 }], poolCount: 4, totalUsers: 9, launches24h: 0 } })
    return json({ data: { creatorFees: { total: { symbol: 'ETH', currentRaw: '1000000000000000', decimals: 18 } }, allTime: { volume: { since: '2026-09-01' } } } })
  }
  throw new TypeError(`fetch failed (stub: ${u.hostname})`)
}

// The server imports its own modules with extensions; the chart's pure helpers import './stats' without one.
registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith('./') && !path.extname(spec) && ctx.parentURL?.includes('/src/')) return next(spec + '.ts', ctx)
    return next(spec, ctx)
  },
})

const S = await import('../server/stats.mjs')
const W = await import('../server/stats-watchdog.mjs')
const G = await import('../server/gully-chain.mjs')
const O = await import('../server/owner-line.mjs')
const L = await import('../src/lib/ledgerSeries.ts')

const venue = (doc, key) => doc.venues.find((v) => v.key === key)
const iso = (t) => new Date(t * 1000).toISOString()

test('every venue carries series for volume, fees and value locked, with a source per series', async () => {
  S.resetStatsForTest()
  const doc = await S.readStats()
  assert.equal(doc.venues.length, 2)
  assert.ok(!doc.venues.some((v) => v.key === 'gullychain'), 'Gully Chain testnet retired 2026-12-15: not a venue')
  assert.ok(!calls.some((u) => /indexer\.gullychain|testnet-rpc\.gullychain/.test(u)), 'nothing is read from the retired chain')
  assert.ok(!doc.venues.some((v) => /deepcore/i.test(v.key)), 'DeepCore partnership ended 2026-10-29')
  assert.ok(!calls.some((u) => /deepcore/.test(u)), 'nothing is read from DeepCore')
  assert.ok(!doc.venues.some((v) => /cartel/i.test(v.key)), 'Cartel Family never comes back')
  for (const v of doc.venues) {
    assert.equal(v.state, 'ok', `${v.key} read`)
    assert.deepEqual(Object.keys(v.series).sort(), ['fees', 'tvl', 'volume'])
    assert.deepEqual(Object.keys(v.sources).sort(), ['fees', 'tvl', 'volume'])
    assert.deepEqual(v.daily, v.series.volume, 'daily stays for older readers')
    for (const m of ['volume', 'fees', 'tvl']) for (const p of v.series[m]) assert.ok(Number.isFinite(p.t) && Number.isFinite(p.v))
  }
})

test.skip('[retired 2026-12-15: the Gully Chain testnet venue is gone] Gully Chain Testnet: test-ETH figures only, never in the dollar totals or the stacked chart', async () => {
  const doc = await S.readStats()
  const g = venue(doc, 'gullychain')
  assert.equal(g.state, 'ok')
  assert.equal(g.testnet, true)
  assert.equal(g.noUsd, true)
  for (const f of ['volumeAllUsd', 'volume24hUsd', 'tvlUsd', 'fees24hUsd', 'feesAllUsd']) assert.equal(g[f], null, f)
  assert.deepEqual(g.daily, [])
  assert.equal(g.native.symbol, 'ETH')
  assert.equal(g.native.testnet, true)
  assert.equal(g.native.volume24h, 1)
  assert.equal(g.native.volumeAll, 3)
  assert.deepEqual(g.native.daily, [{ t: dayN(20), v: 2 }, { t: dayN(19), v: 1 }, { t: dayN(0), v: 0 }])
  assert.equal(g.lastActivity, iso(dayN(19) + 86399), 'the end of its last day with volume')
  assert.equal(g.counts.launches, 2)
  assert.equal(g.counts.holders, 6)
  assert.match(g.sourceNote, /block 207/)
  for (const f of Object.keys(doc.totals.covers)) assert.ok(!doc.totals.covers[f].includes('gullychain'), `${f} never covered by the testnet`)
  assert.ok(g.notes.some((n) => /test ETH/.test(n)))
})

test.skip('[retired 2026-12-15] Gully Chain value + volume in USD from /stats/chain (total = bridged in, DeFi a part of it), kept out of the real-money totals; quiet null when stale or down', async () => {
  const doc = await S.readStats()
  const g1 = venue(doc, 'gullychain')
  assert.equal(g1.chainTvl.totalUsd, 16938.7)
  assert.equal(g1.chainTvl.defiUsd, 1365.5, 'DeFi is a part of the total, never added')
  assert.equal(g1.chainTvl.bridgedUsd, 16938.7)
  assert.equal(g1.chainTvl.volume24hUsd, 766.49)
  assert.equal(g1.chainTvl.volumeAllUsd, 2781.63)
  assert.equal(g1.tvlUsd, null, 'testnet value never enters tvlUsd')
  assert.ok(!doc.totals.covers.tvlUsd.includes('gullychain'))
  chainTvlStale = true
  S.resetStatsForTest()
  G.resetGullyChainForTest()
  assert.equal(venue(await S.readStats(), 'gullychain').chainTvl, null, 'older than 15 minutes is not shown')
  chainTvlStale = false
  chainTvlDown = true
  S.resetStatsForTest()
  G.resetGullyChainForTest()
  const g3 = venue(await S.readStats(), 'gullychain')
  assert.equal(g3.chainTvl, null)
  assert.equal(g3.state, 'ok', 'the venue itself still reads')
  chainTvlDown = false
  S.resetStatsForTest()
  G.resetGullyChainForTest()
})

test('Peddles has no daily series of its own: DefiLlama fills volume, fees and TVL, named as the fallback', async () => {
  const p = venue(await S.readStats(), 'peddles')
  assert.ok(p.series.volume.length >= 30)
  assert.ok(p.series.fees.length >= 30)
  for (const m of ['volume', 'fees']) {
    assert.equal(p.sources[m].name, 'DefiLlama')
    assert.equal(p.sources[m].fallback, true)
    assert.match(p.sources[m].url, /^https:\/\/api\.llama\.fi\/summary\//)
  }
  assert.match(p.sources.tvl.name, /^DefiLlama/)
  assert.equal(p.sources.tvl.fallback, true)
})

test('lastActivity is the last day with non-zero volume, even when the window since is all zero', async () => {
  const doc = await S.readStats()
  const p = venue(doc, 'peddles')
  assert.equal(p.lastActivity, iso(dayN(12)))
  assert.ok(p.series.volume.slice(-7).every((x) => x.v === 0), 'the last week is flat')
  assert.equal(venue(doc, 'peddleswap').lastActivity, null, 'a venue that never traded has none')
  assert.equal(doc.lastActivity, iso(dayN(12)), 'the document carries the newest')
})

test("the venue's own series comes first; DefiLlama only when it is empty or flat while DefiLlama shows activity", async () => {
  S.resetStatsForTest()
  // PeddleSwap: own 30 zeros, no DefiLlama: own.
  const ps = venue(await S.readStats(), 'peddleswap')
  assert.equal(ps.series.volume.length, 30)
  assert.equal(ps.sources.volume.fallback, false)
})

test("TVL: DefiLlama's history, with the venue's own reading as today's point and the source saying so", async () => {
  S.resetStatsForTest()
  const p = venue(await S.readStats(), 'peddles')
  const lastPt = p.series.tvl.at(-1)
  assert.equal(lastPt.t, today)
  assert.equal(lastPt.v, 72_000, "today is the Peddles API's own reading")
  assert.match(p.sources.tvl.name, /DefiLlama \+ Peddles API \(latest point\)/)
  assert.equal(venue(await S.readStats(), 'peddlequest'), undefined, 'PeddleQuest is retired from this site: not a venue any more')
})

test('a venue that cannot supply a metric says so with [] and a null source, never zeros', async () => {
  const q = venue(await S.readStats(), 'peddleswap')
  assert.deepEqual(q.series.fees, [])
  assert.equal(q.sources.fees, null)
  assert.ok(q.series.tvl.length > 0)
})

test('an unknown DefiLlama slug degrades quietly with a note; the venue stays ok', async () => {
  S.resetStatsForTest()
  const ps = venue(await S.readStats(), 'peddleswap')
  assert.equal(ps.state, 'ok')
  assert.deepEqual(ps.series.fees, [])
  assert.ok(ps.notes.some((n) => /DefiLlama has no fees history for peddleswap/.test(n)))
  assert.ok(ps.series.tvl.length >= 5, 'TVL comes from the venue API when DefiLlama has none')
  assert.equal(ps.sources.tvl?.name, 'PeddleSwap API')
  assert.deepEqual(W.findIssues({ venues: [ps] }), [], 'so the watchdog sees no empty series')
})

test('summedTvl: chains summed per day, a skipped day carries the last value, nothing before a first point', () => {
  const d = (n) => (20_000 + n) * 86400
  const a = [{ t: d(1) * 1000, v: 10 }, { t: d(3) * 1000, v: 30 }]
  const b = [{ t: d(2), v: 5 }, { t: d(3), v: 'x' }]
  assert.deepEqual(S.summedTvl([a, b, undefined]), [{ t: d(1), v: 10 }, { t: d(2), v: 15 }, { t: d(3), v: 35 }])
})

test('DefiLlama down: venues stay readable on their own APIs, series fall back to what they publish', async () => {
  S.resetStatsForTest()
  llamaDown = true
  try {
    const doc = await S.readStats()
    assert.deepEqual(doc.totals.unread, [])
    assert.equal(venue(doc, 'peddleswap').series.volume.length, 30)
    assert.deepEqual(venue(doc, 'peddles').series.volume, [])
  } finally {
    llamaDown = false
  }
})

test('the document is cached, and DefiLlama is read once per ten minutes even across documents', async () => {
  S.resetStatsForTest()
  calls.length = 0
  await S.readStats()
  const before = calls.length
  await S.readStats()
  assert.equal(calls.length, before, 'cached document: no new calls')
  S.resetStatsForTest({ documentOnly: true })
  await S.readStats()
  assert.equal(calls.filter((u) => u.includes('api.llama.fi')).length, new Set(calls.filter((u) => u.includes('api.llama.fi'))).size, 'every DefiLlama URL was read once')
})

test('a stale document is answered at once and refreshed in the background, one read at a time', async () => {
  S.resetStatsForTest()
  const first = await S.readStats()
  const realNow = Date.now
  Date.now = () => realNow() + 60_000 // past the 45 s cache
  try {
    calls.length = 0
    const t0 = realNow()
    const [a, b] = await Promise.all([S.readStats(), S.readStats()])
    assert.ok(realNow() - t0 < 200, 'no waiting on the upstreams')
    assert.equal(a.stale, true)
    assert.equal(a.generatedAt, first.generatedAt, 'generatedAt still says when it was read')
    assert.equal(b.generatedAt, first.generatedAt)
    const fresh = await S.readStats({ fresh: true })
    assert.notEqual(fresh.stale, true)
    assert.equal(calls.filter((u) => u.includes('api.peddleswap.xyz')).length, 1, 'the readers shared one refresh')
  } finally {
    Date.now = realNow
  }
})

test('the last good document survives a restart, and a too old or outdated copy is not served', async () => {
  S.resetStatsForTest()
  const doc = await S.readStats()
  const file = path.join(tmp, 'stats-last-good.json')
  const savedDoc = () => fs.existsSync(file) && fs.readFileSync(file, 'utf8').includes(doc.generatedAt)
  for (let i = 0; i < 200 && !savedDoc(); i++) await new Promise((r) => setTimeout(r, 10))
  assert.ok(savedDoc(), 'the copy is written')
  calls.length = 0
  S.resetStatsForTest({ restore: true })
  const again = await S.readStats()
  assert.equal(again.generatedAt, doc.generatedAt, 'served from the copy')
  assert.equal(calls.length, 0, 'a warm start reads no upstream')
  // A copy that still lists DeepCore (written before it was removed) is not served.
  const saved = fs.readFileSync(file, 'utf8')
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(saved), venues: [{ key: 'deepcore', state: 'ok' }] }))
  S.resetStatsForTest({ restore: true })
  assert.ok(!(await S.readStats()).venues.some((v) => v.key === 'deepcore'))
  // Older than a week: read again.
  for (let i = 0; i < 200 && fs.readFileSync(file, 'utf8').includes('"key":"deepcore"'); i++) await new Promise((r) => setTimeout(r, 10))
  const old = JSON.parse(fs.readFileSync(file, 'utf8'))
  fs.writeFileSync(file, JSON.stringify({ ...old, generatedAt: new Date(Date.now() - 8 * 86_400_000).toISOString() }))
  S.resetStatsForTest({ restore: true })
  assert.ok(Date.now() - Date.parse((await S.readStats()).generatedAt) < 60_000)
})

/* ---- the chart's pure logic ---- */

const mk = (key, vol, tvl = [], fees = [], extra = {}) => ({ key, state: 'ok', daily: vol, series: { volume: vol, tvl, fees }, ...extra })
const pts = (vals, end = today) => vals.map((v, i) => ({ t: end - (vals.length - 1 - i) * DAY, v }))

test('window logic: the default metric is the one with data, volume wins when trades are in the window', () => {
  const flat = mk('a', pts([0, 0, 0, 0, 0, 0, 0, 0]), pts([10, 10, 11, 11, 12, 12, 12, 13]))
  assert.equal(L.autoMetric([flat], 7), 'tvl')
  const trading = mk('a', pts([0, 0, 0, 0, 0, 0, 4, 5]), pts([10, 10, 11, 11, 12, 12, 12, 13]))
  assert.equal(L.autoMetric([trading], 7), 'volume')
  assert.equal(L.autoMetric([mk('a', pts([0, 0]))], 7), 'tvl', 'nothing anywhere: value locked, which then shows the ghost')
  assert.equal(L.autoMetric([mk('a', pts([0, 0]), [], pts([0, 0, 3]))], 7), 'fees')
})

test('window logic: windows are consecutive days, gaps are null (TVL carries a short gap), empty windows have no data', () => {
  const v = mk('a', [{ t: today - 3 * DAY, v: 1 }, { t: today, v: 3 }], [{ t: today - 5 * DAY, v: 50 }])
  const days = L.windowDays([v], 'volume', 7)
  assert.equal(days.length, 7)
  assert.equal(days.at(-1), today)
  assert.equal(L.valueOn(v, 'volume', today - DAY), null, 'a missing volume day is no reading, not zero')
  assert.equal(L.valueOn(v, 'tvl', today - 2 * DAY), 50, 'TVL carries the last reading across a short gap')
  assert.equal(L.valueOn(v, 'tvl', today), null, 'but not for ever')
  assert.deepEqual(L.windowDays([mk('a', [])], 'volume', 7), [])
  assert.equal(L.hasData([mk('a', pts([0, 0, 0]))], 'volume', L.windowDays([mk('a', pts([0, 0, 0]))], 'volume', 7)), false)
})

test('the empty line names the window and the last trade; without one it says so', () => {
  const f = (t) => `D${t}`
  assert.equal(L.emptyLine('volume', 7, 123, f), 'No trades in the last 7 days · last trade D123')
  assert.equal(L.emptyLine('volume', 7, null, f), 'No trades in the last 7 days · last trade not on record')
  const a = mk('a', pts([0, 0, 0]), [], [], { lastActivity: iso(dayN(12)) })
  assert.equal(L.lastActive([a], 'volume'), dayN(12))
})

test('sparklines use the column asked for, else the first metric that has activity', () => {
  const v = mk('a', pts([0, 0, 0]), pts([5, 6, 7]))
  assert.equal(L.sparkPoints(v, 'volume').metric, 'tvl')
  assert.equal(L.sparkPoints(v, 'tvl').metric, 'tvl')
  assert.equal(L.sparkPoints(mk('a', pts([1, 2, 3])), 'volume').metric, 'volume')
})

/* ---- the watchdog ---- */

const good = (key, extra = {}) => ({ key, state: 'ok', series: { volume: pts([1, 2, 3, 4]), tvl: pts([5, 6, 7, 8]), fees: pts([1, 1, 1, 1]) }, volume24hUsd: 4, volumeAllUsd: 100, feesAllUsd: 10, ...extra })
const docOf = (...venues) => ({ venues })
const NOW = Date.parse('2026-10-19T10:00:00Z')

test('findIssues: unreadable, missing series, and a flat series over a moving venue', () => {
  assert.deepEqual(W.findIssues(docOf(good('peddleswap'), good('peddles'))), [])
  const err = W.findIssues(docOf({ key: 'peddles', state: 'error', error: 'HTTP 502' }))
  assert.deepEqual(err.map((i) => i.kind), ['error'])
  assert.match(err[0].detail, /HTTP 502/)
  const empty = W.findIssues(docOf(good('peddles', { series: { volume: [], tvl: pts([1, 2]), fees: [] } })))
  assert.deepEqual(empty.map((i) => i.kind), ['empty'])
  assert.match(empty[0].detail, /volume/)
  const flat = (o) => good('peddles', { series: { volume: pts([0, 0, 0, 0]), tvl: pts([1, 2]), fees: [] }, ...o })
  assert.deepEqual(W.findIssues(docOf(flat({ volume24hUsd: 0, volumeAllUsd: 100 })), { peddles: { volumeAllUsd: 100, feesAllUsd: 10 } }), [], 'flat and totals still: a quiet venue, fine')
  const moved = W.findIssues(docOf(flat({ volume24hUsd: 0, volumeAllUsd: 150 })), { peddles: { volumeAllUsd: 100, feesAllUsd: 10 } })
  assert.deepEqual(moved.map((i) => i.kind), ['flat'])
  assert.match(moved[0].detail, /all-time volume moved/)
  assert.deepEqual(W.findIssues(docOf(flat({ volume24hUsd: 25 }))).map((i) => i.kind), ['flat'], '24 h volume while the series is flat')
  assert.deepEqual(W.findIssues(docOf({ key: 'somequest', state: 'ok', series: { volume: [], tvl: pts([1, 2]), fees: pts([1, 2]) }, volume24hUsd: null })), [], 'a venue the watchdog has no expectations for raises nothing')
})

const ownerFile = () => JSON.parse(fs.readFileSync(path.join(tmp, 'owner-alerts.json'), 'utf8'))
const MIN = 60_000

test('watchdog: a problem is on the Health card at once, never a message, and one line for the summary after an hour', async () => {
  const bad = docOf({ key: 'peddles', state: 'error', error: 'HTTP 502' }, { key: 'peddleswap', state: 'error', error: 'down' })
  calls.length = 0
  for (let m = 0; m <= 45; m += 15) await W.watchdogTick({ now: NOW + m * MIN, doc: bad })
  assert.equal(W.statsWatchdogHealth().issues.length, 2, 'the Health card shows it')
  assert.deepEqual(ownerFile().problems, [], 'under an hour: no line')
  await W.watchdogTick({ now: NOW + 60 * MIN, doc: bad })
  const { problems } = ownerFile()
  assert.equal(problems.length, 1, 'two venues, one line')
  assert.equal(problems[0].level, 'daily')
  assert.match(problems[0].what, /\(PeddleSwap, Peddles\)/)
  // Another watchdog shares the line; a source that is fine again leaves it.
  O.reportFigures('board', ['Peddles', 'Zayden'], NOW + 60 * MIN)
  assert.equal(O.reportFigures('board', ['Peddles', 'Zayden'], NOW + 120 * MIN).length, 1)
  assert.match(ownerFile().problems[0].what, /\(PeddleSwap, Peddles, Zayden\)/)
  O.reportFigures('board', [], NOW + 125 * MIN)
  await W.watchdogTick({ now: NOW + 130 * MIN, doc: docOf(good('peddles'), good('peddleswap')) })
  assert.deepEqual(ownerFile().problems, [], 'fine again: the line is gone')
  assert.ok(!calls.some((u) => /telegram/.test(u)), 'nothing was sent')
})

test('a single event is a line for one day', () => {
  O.ownerLine('ask-cap', 'Zayden hit its daily cap', NOW)
  assert.deepEqual(ownerFile().problems, [{ key: 'ask-cap', level: 'daily', what: 'Zayden hit its daily cap' }])
  assert.equal(O.reportFigures('board', [], NOW + 23 * 60 * MIN).length, 1)
  assert.deepEqual(O.reportFigures('board', [], NOW + 24 * 60 * MIN), [])
})

test('watchdog: a flat series with moving totals is caught on the next pass', async () => {
  const flatDoc = (all) => docOf(good('peddles', { series: { volume: pts([0, 0, 0, 0]), tvl: pts([1, 2]), fees: pts([1, 2]) }, volume24hUsd: 0, volumeAllUsd: all }))
  await W.watchdogTick({ now: NOW, doc: flatDoc(100) })
  assert.deepEqual(W.statsWatchdogHealth().issues, [], 'first sight of a flat series with nothing to compare against: quiet')
  await W.watchdogTick({ now: NOW + 15 * MIN, doc: flatDoc(180) })
  assert.deepEqual(W.statsWatchdogHealth().issues.map((i) => i.kind), ['flat'])
})

test('the list of open problems for admin Health: read from the shared sender, absent or broken = not read', () => {
  const f = path.join(tmp, 'owner-list.json')
  assert.equal(O.ownerList(), null)
  fs.writeFileSync(f, '{')
  assert.equal(O.ownerList(), null)
  fs.writeFileSync(f, JSON.stringify({ at: 1798189200, needs: [{ what: 'A wallet is empty', todo: 'To do: send 1 HYPE.', level: 'now', since: 1798100000 }], open: [{ what: 'A bot is slow', level: 'daily', since: 1798100000 }, { bad: 1 }] }))
  const l = O.ownerList()
  assert.equal(l.at, '2026-12-25T09:00:00.000Z')
  assert.deepEqual([l.needs[0].what, l.needs[0].todo, l.open.length, l.fixed.length], ['A wallet is empty', 'To do: send 1 HYPE.', 1, 0])
  fs.rmSync(f)
})

// The owner's chat is for what he must act on now (owner, 2026-12-25). Only these files may send to it.
test('only new contacts, the relay and an admin\'s own test send reach the operators\' chat', () => {
  const dir = new URL('../server/', import.meta.url)
  const may = ['bot-settings.mjs', 'admin-integrations-bots.mjs', 'intake-notify.mjs', 'telegram-broadcast.mjs', 'telegram-relay.mjs', 'telegram.mjs']
  const uses = fs.readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith('.mjs'))
    .filter((f) => /sendAdmin\w*|adminChatId|['"]TELEGRAM_ADMIN_CHAT_ID/.test(fs.readFileSync(new URL(f.replaceAll('\\', '/'), dir), 'utf8').replace(/^\s*(\/\/|\*|\/\*).*$/gm, '')))
  assert.deepEqual(uses.filter((f) => !may.includes(f)), [], 'use server/owner-line.mjs instead')
})

test.after(() => {
  fs.rmSync(tmp, { recursive: true, force: true })
})

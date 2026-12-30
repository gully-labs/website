// Blocking checks for server/labs-stats.mjs (the corporate page's stats board). Fixtures are real answers read from the
// gully box on 2026-12-18 04:00 UTC (scripts/fixtures/labs-stats). Each test pins one reconciliation rule: a figure that
// does not reconcile is held back, a stale or unreadable source is never shown as zero, testnet never enters money.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { collect, shapeDoc, labsWatchdogHealth, labsWatchdogTick, SOURCES, decodeSymbol, withRanges, rhHourly, derivedEvents, zaydenApiPrice, usdPrice } from '../server/labs-stats.mjs'
import { statTiles } from '../server/stat-tiles.mjs'
import { historyStore, range } from '../server/labs-history.mjs'

const dir = new URL('./fixtures/labs-stats/', import.meta.url)
const fx = (n) => JSON.parse(fs.readFileSync(new URL(`${n}.json`, dir), 'utf8'))
const NOW = Date.parse('2026-12-18T04:01:00Z')
const okChain = [{ chainId: 4663, tx: '0x1', found: true, ok: true, logs: 4 }]
function raw(over = {}) {
  return {
    rhDay: fx('rh-stats-24h'), rhAll: fx('rh-stats-all'), rh7: fx('rh-stats-7d'), rh30: fx('rh-stats-30d'), rhFills: { ...fx('rh-fills'), excludesOwn: false }, rhOut: fx('rh-fills'), rhFees: { __status: 404, __body: {} }, fees: fx('fees'),
    rhStatus: fx('rh-status'), core: fx('core-overview'), pay: fx('pay'), cairn: fx('cairn'), zayden: fx('zayden'), rpc: fx('rpc'), swoop: fx('swoop'), gid: fx('gid'),
    zaydenPricing: fx('zayden-pricing'), readAt: { zaydenPricing: NOW - 20_000 },
    venues: fx('labs-stats'), oridenUp: false, rhChain: okChain, ...over,
  }
}
const P = (doc, id) => doc.products.find((p) => p.id === id)
const F = (doc, id, key) => P(doc, id).figures.find((f) => f.key === key)

// No test here reads the network: one that did passed or failed with a live chain (2026-12-29).
globalThis.fetch = async (u) => { throw new Error(`a test reads the network: ${u?.url ?? u}`) }
test('every read of this file is a fixture: the network is off', () => assert.rejects(fetch('https://rpc.railhaus.xyz/'), /reads the network/))

test('RouterHouse: 24 h volume reconciles with chains and the chain check', () => {
  const d = shapeDoc(raw(), NOW)
  assert.equal(F(d, 'routerhouse', 'volume24h').state, 'ok')
  assert.equal(F(d, 'routerhouse', 'volume24h').value, fx('rh-stats-24h').all.totals.usd)
})

test('RouterHouse: a fill the chain does not know holds the volume back', () => {
  const d = shapeDoc(raw({ rhChain: [{ chainId: 4663, tx: '0x1', found: false, ok: false }] }), NOW)
  assert.equal(F(d, 'routerhouse', 'volume24h').state, 'held')
  assert.equal(F(d, 'routerhouse', 'volume24h').value, null)
  assert.ok(d.issues.some((i) => i.product === 'routerhouse' && i.kind === 'check'))
})

// Owner 2026-12-29/30: one figure on every surface. gullylabs.xyz showed $0.00 (24 h) while RouterHouse showed every swap.
test('RouterHouse: every swap is counted, the figures carry the sentence, and the figure without our wallets is never shown', () => {
  const d = shapeDoc(raw(), NOW)
  for (const [k, n] of [['volume24h', '24h'], ['volume7d', '7d'], ['volume30d', '30d'], ['volumeAll', 'all']]) { const f = F(d, 'routerhouse', k); assert.equal(f.value, fx(`rh-stats-${n}`).all.totals.usd, k); assert.equal(f.note, 'Includes our own test swaps.', k); assert.equal(fx(`rh-stats-${n}`).totals.usd, 0) }
  assert.equal(F(d, 'routerhouse', 'swaps24h').note, 'Includes our own test swaps.'); assert.equal(F(d, 'routerhouse', 'fees30d').note, undefined)
  for (const t of d.totals.filter((t) => t.covers.includes('routerhouse') && t.label === 'Volume')) assert.equal(t.note, 'Includes our own test swaps.', `${t.label} ${t.window}`)
  assert.equal(d.totals.find((t) => t.label === 'Fees').note, undefined)
  const tiles = statTiles(d); for (const w of ['24h', '7d', '30d']) assert.equal(tiles.volume[w].note, 'Includes our own test swaps.', `tile ${w}`)
  assert.match(SOURCES.rhFills(), /wallets=all/); assert.equal(SOURCES.rhVolume, undefined)
})

test('RouterHouse: late, short or an older listing = not read, never a zero and never the smaller figure', () => {
  const cut = (n, f) => { const j = structuredClone(fx(n)); f(j); return j }
  for (const f of [(j) => { j.read.ok = false }, (j) => { delete j.read }, (j) => { delete j.all }, (j) => { j.all = null }]) {
    const rh = P(shapeDoc(raw({ rhDay: cut('rh-stats-24h', f) }), NOW), 'routerhouse'); assert.equal(rh.state, 'error'); assert.deepEqual(rh.figures, [])
    const m = F(shapeDoc(raw({ rh30: cut('rh-stats-30d', f) }), NOW), 'routerhouse', 'volume30d'); assert.deepEqual([m.state, m.value], ['held', null])
  }
  assert.equal(F(shapeDoc(raw({ rhDay: cut('rh-stats-24h', (j) => { j.all.reconciled.ok = false }) }), NOW), 'routerhouse', 'volume24h').state, 'held')
})

test('RouterHouse: an empty swap list is right only with no swap, or only Solana swaps, in the 24 h', () => {
  const none = { excludesOwn: false, fills: [] }
  const day = (byChain) => { const j = structuredClone(fx('rh-stats-24h')); const usd = byChain.reduce((a, c) => a + c.usd, 0), fills = byChain.reduce((a, c) => a + c.fills, 0); Object.assign(j.all, { byChain, totals: { usd, fills, unpriced: 0 } }); return j }
  const vol = (over) => F(shapeDoc(raw({ rhDay: day([]), rhFills: none, rhChain: [], ...over }), NOW), 'routerhouse', 'volume24h')
  assert.deepEqual([vol({}).state, vol({}).value], ['ok', 0])
  assert.deepEqual([vol({ rhDay: day([{ chainId: 'solana', usd: 4, fills: 3 }]) }).state, vol({ rhDay: day([{ chainId: 'solana', usd: 4, fills: 3 }]) }).value], ['ok', 4])
  assert.equal(vol({ rhDay: day([{ chainId: 8453, usd: 12, fills: 1 }]) }).state, 'held', 'a figure above zero with no swap behind it')
  assert.equal(vol({ rhFills: { fills: [] } }).state, 'held', 'an empty list that explains nothing'); assert.equal(vol({ rhFills: { __error: 'timeout' } }).state, 'held', 'no answer is never a zero')
  const old = structuredClone(fx('rh-status')); for (const c of old.chains) c.at = new Date(NOW - 6 * 3_600_000).toISOString()
  assert.equal(vol({ rhStatus: old }).state, 'held', 'a feed that stopped reading is never a zero')
})

test('RouterHouse: all-time volume = the listing total when it reconciles, and names its start date', () => {
  const d = shapeDoc(raw(), NOW)
  const f = F(d, 'routerhouse', 'volumeAll')
  assert.equal(f.state, 'ok')
  assert.equal(f.value, fx('rh-stats-all').all.totals.usd)
  assert.match(f.window, /^since \d{4}-\d{2}-\d{2}$/)
  const off = structuredClone(fx('rh-stats-all')); off.all.reconciled.ok = false
  assert.equal(F(shapeDoc(raw({ rhAll: off }), NOW), 'routerhouse', 'volumeAll').state, 'held', 'not reconciled = not shown')
})

// Owner 2026-12-20: "Fees" on the hub = what ARRIVED in each product's own Safe, read from chain by the fee-inflow
// indexer (api.gullylabs.xyz/fees), reconciled with the product's own fee feed. Never 0 for a failed read.
test('Fees received: from the chain read; not read = held, catching up = Soon, never 0', () => {
  const live = fx('fees')
  assert.equal(live.connected, true); assert.equal(live.complete, true)
  const f = F(shapeDoc(raw(), NOW), 'routerhouse', 'fees30d')
  assert.equal(f.label, 'Fees received'); assert.equal(f.state, 'ok')
  assert.equal(f.value, live.products.find((x) => x.product === 'routerhouse').usd)
  assert.match(f.source, /^https:\/\/api\.gullylabs\.xyz\/fees\/v1\/fees\?period=30d$/)
  const g = F(shapeDoc(raw(), NOW), 'gullycore', 'fees30d')
  assert.equal(g.state, 'ok'); assert.equal(g.value, live.products.find((x) => x.product === 'gully-core').usd)
  for (const down of [{ __error: 'fetch failed' }, { __status: 502, __body: {} }, { ...live, connected: false }]) {
    const h = F(shapeDoc(raw({ fees: down }), NOW), 'routerhouse', 'fees30d')
    assert.equal(h.state, 'held'); assert.equal(h.value, null)
  }
  const behind = F(shapeDoc(raw({ fees: { ...live, complete: false, catchingUp: ['Base'] } }), NOW), 'routerhouse', 'fees30d')
  assert.equal(behind.state, 'soon'); assert.equal(behind.value, null); assert.match(behind.check, /Base/)
})

test('Fees received reconcile: the indexer mismatch, or more in the Safe than the router earned, is not shown', () => {
  const live = fx('fees')
  const mis = structuredClone(live); mis.reconcile.routerhouse = { ...mis.reconcile.routerhouse, ok: false, status: 'mismatch' }
  assert.equal(F(shapeDoc(raw({ fees: mis }), NOW), 'routerhouse', 'fees30d').state, 'held')
  // "catching up" = still being read: Soon and no figure, and no release issue. Any other failed status stays held back.
  const as = (status) => { const x = structuredClone(live); x.reconcile.routerhouse = { ok: false, status }; return shapeDoc(raw({ fees: x }), NOW) }
  const late = as('catching up'), lf = F(late, 'routerhouse', 'fees30d')
  assert.deepEqual([lf.state, lf.value], ['soon', null]); assert.match(lf.check, /catching up/); assert.doesNotMatch(lf.check, /does not reconcile/)
  assert.ok(!late.totals.find((x) => x.label === 'Fees').covers.includes('routerhouse'))
  assert.equal(F(late, 'gullycore', 'fees30d').state, 'ok', 'the other product keeps its figure')
  for (const s of ['mismatch', 'not read', undefined]) assert.deepEqual([F(as(s), 'routerhouse', 'fees30d').state, F(as(s), 'routerhouse', 'fees30d').value], ['held', null], String(s))
  const earned = { ...fx('rh-fees'), complete: true, catchingUp: [], totalUsd: 1.25 }
  const ok = F(shapeDoc(raw({ rhFees: earned }), NOW), 'routerhouse', 'fees30d')
  assert.equal(ok.state, 'ok'); assert.equal(ok.earnedUsd, 1.25)
  assert.equal(ok.notCollectedUsd, +(1.25 - ok.value).toFixed(2)); assert.match(ok.tip, /not collected into the Safe yet/)
  const over = structuredClone(live); over.products.find((x) => x.product === 'routerhouse').usd = 9
  const bad = F(shapeDoc(raw({ fees: over, rhFees: earned }), NOW), 'routerhouse', 'fees30d')
  assert.equal(bad.state, 'held'); assert.match(bad.check, /more arrived in the Safe/)
  // the hub total counts only figures that are shown
  const t = shapeDoc(raw({ fees: { __error: 'x' } }), NOW).totals.find((x) => x.label === 'Fees')
  assert.ok(!t.covers.includes('routerhouse') && !t.covers.includes('gullycore'))
})

test('Gully Core: testnet 485590 never enters value locked or volume', () => {
  const d = shapeDoc(raw(), NOW)
  const t = fx('core-overview').data.items.filter((i) => i.chainId !== 485590)
  const tvl = t.reduce((a, i) => a + Number(i.valueLocked?.usd ?? 0), 0)
  assert.equal(F(d, 'gullycore', 'tvl').value, +tvl.toFixed(2))
  assert.ok(!P(d, 'gullycore').byChain.some((c) => c.chainId === 485590))
  assert.ok(!d.events.some((e) => e.chainId === 485590))
})

// Owner-reported 2026-12-20 ("needs correct on-chain data", hub showed Tendra 30 d volume "—" and an empty chart): Tendra's
// totals count a payment on the retired testnet; the hub reads the mainnet daily series, shown when it equals the rails.
test('Tendra: 30 d volume = the daily series when it equals the payment rails; the testnet payment in totals is ignored', () => {
  const d = shapeDoc(raw(), NOW) // the live answer: totals 5210 c (one testnet payment), daily 5100 c = card rail 5100 c
  const f = F(d, 'gullypay', 'volume30d')
  assert.equal(f.state, 'ok')
  assert.equal(f.value, 51)
  assert.equal(F(d, 'gullypay', 'payments30d').value, 4)
  const off = fx('pay'); off.railMix[0].volumeCents = 5000
  assert.equal(F(shapeDoc(raw({ pay: off }), NOW), 'gullypay', 'volume30d').state, 'held', 'daily and rails disagree: not shown')
})

test('Cairn: every feed past staleAfter counts as not up to date and raises a paused issue', () => {
  const d = shapeDoc(raw(), NOW)
  assert.equal(F(d, 'cairn', 'feeds').value, 16)
  assert.equal(F(d, 'cairn', 'fresh').value, 0)
  assert.ok(d.issues.some((i) => i.product === 'cairn' && i.kind === 'paused'))
  // owner 2026-12-20: "x of 16" with the feeds that are not fresh named
  assert.equal(F(d, 'cairn', 'fresh').label, 'Fresh, of 16')
  assert.match(F(d, 'cairn', 'fresh').tip, /^Not updated within its window: \S/)
})

test('an unreadable source is error, never zeros', () => {
  const d = shapeDoc(raw({ rpc: { __error: 'timeout' }, core: { __status: 502 } }), NOW)
  assert.equal(P(d, 'gullyrpc').state, 'error')
  assert.equal(P(d, 'gullyrpc').figures.length, 0)
  assert.equal(P(d, 'gullycore').state, 'error')
  const tvl = d.totals.find((t) => t.label === 'Value locked')
  assert.ok(!tvl.covers.includes('gullycore'))
  assert.ok(tvl.notCounted.includes('gullycore') || !tvl.covers.includes('gullycore'))
})

test('stale: RouterHouse heads older than 15 min mark the product stale and alert', () => {
  const d = shapeDoc(raw(), NOW + 60 * 60_000)
  assert.equal(P(d, 'routerhouse').state, 'stale')
  assert.ok(d.issues.some((i) => i.product === 'routerhouse' && i.kind === 'stale'))
})

test('totals: only reconciled figures are added, and the rest are named', () => {
  const d = shapeDoc(raw(), NOW)
  const v30 = d.totals.find((t) => t.label === 'Volume' && t.window === '30 d')
  assert.deepEqual(v30.covers, ['routerhouse', 'peddleswap', 'peddles', 'gullypay'])
  assert.deepEqual(v30.covers.includes('gullypay'), true)
  const tvl = d.totals.find((t) => t.label === 'Value locked')
  assert.deepEqual(tvl.covers, ['gullycore', 'peddleswap', 'peddles'])
  const fees = d.totals.find((t) => t.label === 'Fees')
  assert.deepEqual(fees.covers, ['peddles', 'routerhouse', 'gullycore'])
})

// Owner-reported 2026-12-20: every hub total = the sum of the product cards it names, each part = that card's figure.
test('totals = the sum of the cards, part by part (unpriced tokens counted separately)', () => {
  const d = shapeDoc(raw(), NOW)
  for (const t of d.totals.filter((x) => x.usd !== null)) {
    assert.ok(Math.abs(t.usd - t.parts.reduce((a, x) => a + x.usd, 0)) <= 0.011, `${t.label} ${t.window}`)
    for (const part of t.parts) {
      const card = P(d, part.id).figures.find((f) => f.state === 'ok' && Math.abs(f.value - part.usd) <= 0.005 && f.unit === 'usd')
      assert.ok(card, `${t.label} ${t.window}: ${part.id} ${part.usd} is a figure on its card`)
    }
  }
  const tvl = d.totals.find((t) => t.label === 'Value locked')
  assert.equal(typeof tvl.parts.find((x) => x.id === 'gullycore').unpriced, 'number')
})

test('release gate: a figure that does not reconcile fails the hub release', async () => {
  const { heldFigures } = await import('../server/labs-contract.mjs')
  assert.deepEqual(heldFigures(shapeDoc(raw({ cairn: { ...fx('cairn'), block: null } }), NOW)).map((x) => `${x.product}.${x.key}`).includes('cairn.feeds'), true)
  const live = fx('rh-fees')
  assert.equal(F(shapeDoc(raw({ fees: { ...fx('fees'), complete: false, catchingUp: ['Base'] } }), NOW), 'routerhouse', 'fees30d').state, 'soon', 'a fee read still catching up is not published yet')
  // The fee-inflow answer of 2026-12-30: "catching up" passes the feed contract and the gate as Soon; a mismatch still fails the gate.
  const { feedContract } = await import('../server/labs-contract.mjs')
  const answer = (rc) => { const x = structuredClone(fx('fees')); x.reconcile.routerhouse = { ...x.reconcile.routerhouse, ok: false, ...rc }; return raw({ fees: x, rhFees: live }) }
  const fails = (r) => heldFigures(shapeDoc(r, NOW)).some((x) => x.product === 'routerhouse' && x.key === 'fees30d')
  const late = answer({ status: 'catching up', feedComplete: false, alerts: [] })
  assert.deepEqual(feedContract(late, NOW), []); assert.equal(fails(late), false)
  const gone = answer({ status: 'catching up', alerts: [] }); gone.fees.products = gone.fees.products.filter((x) => x.product !== 'routerhouse')
  assert.equal(fails(gone), true, 'a product whose Safe is no longer watched is not "Soon"')
  assert.equal(fails(answer({ status: 'mismatch', alerts: ['Base: more arrived than was paid'] })), true)
  assert.equal(fails(answer({ status: 'catching up', alerts: ['Base: more arrived than was paid'] })), true, 'an alert is never passed over')
})

test('soon products carry no figures', () => {
  const d = shapeDoc(raw(), NOW)
  assert.equal(P(d, 'morion').state, 'launching') // registry 2026-12-20: launching (mainnet not live), no figures
  assert.equal(P(d, 'kre8').state, 'launching')
  assert.equal(P(d, 'icekut').state, 'soon')
  for (const id of ['morionsafe', 'gullysecurity']) // HolderMaps left the registry 2026-12-20 assert.equal(P(d, id).state, 'nofigures')
  for (const p of d.products) if (p.state === 'soon' || p.state === 'nofigures') assert.equal(p.figures.length, 0)
})

test('our own test swaps are never a live event, and the split by chain adds up to the 30 d total', () => {
  const ev = (rhOut) => shapeDoc(raw({ rhOut }), NOW).events.filter((e) => e.product === 'routerhouse').length
  assert.ok(ev(fx('rh-fills')) > 0)
  assert.equal(ev({ ...fx('rh-fills'), excludesOwn: false }), 0, 'a list that holds our own swaps gives no event')
  assert.equal(ev({ __error: 'timeout' }), 0)
  const p = shapeDoc(raw(), NOW).products.find((x) => x.id === 'routerhouse')
  assert.ok(Math.abs(p.byChain30.reduce((a, c) => a + c.usd, 0) - p.figures.find((f) => f.key === 'volume30d').value) < 0.05, 'Solana is in the split too')
})

test('events are real fills and Core trades, newest first, mainnets only', () => {
  const d = shapeDoc(raw(), NOW)
  assert.ok(d.events.length > 0)
  for (let i = 1; i < d.events.length; i++) assert.ok(Date.parse(d.events[i - 1].at) >= Date.parse(d.events[i].at))
  assert.ok(d.events.every((e) => /^0x[0-9a-f]{64}$/i.test(e.tx)))
})

test('collect: a source that throws becomes __error; chain check reads receipts', async () => {
  const get = async (u) => {
    if (u === SOURCES.rpc()) throw new Error('boom')
    if (u === SOURCES.rhFills() || u === SOURCES.rhOut()) return fx('rh-fills')
    return {}
  }
  const r = await collect({ get, getReceipt: async () => ({ status: '0x1', logs: [1] }), samples: 2, readVenues: async () => fx('labs-stats'), probe: async () => false, getSymbol: async () => null })
  assert.equal(r.rpc.__error, 'boom')
  assert.equal(r.rhChain.length, 2)
  assert.ok(r.rhChain.every((x) => x.ok))
})

test('watchdog: the verdict goes to the Health card, nothing is sent', async () => {
  const d = shapeDoc(raw(), NOW)
  assert.ok(d.issues.length > 0)
  await labsWatchdogTick({ now: NOW, doc: d })
  assert.deepEqual(labsWatchdogHealth().issues, d.issues)
})

test('Gully Core: feed trades must add up to the 24 h volume (rolling window vs hourly buckets)', () => {
  assert.equal(F(shapeDoc(raw(), NOW), 'gullycore', 'volume24h').state, 'ok')
  const bent = fx('core-overview')
  bent.data.items.find((i) => i.chainId === 99901).volume.last24h.usd = '9.99'
  assert.equal(F(shapeDoc(raw({ core: bent }), NOW), 'gullycore', 'volume24h').state, 'held')
})

test('Swoop: hourly buckets above the 24 h total hold the figure back', () => {
  assert.equal(F(shapeDoc(raw(), NOW), 'swoop', 'completions24h').state, 'ok')
  const bent = fx('swoop')
  bent.series[3].completions = 9
  assert.equal(F(shapeDoc(raw({ swoop: bent }), NOW), 'swoop', 'completions24h').state, 'held')
})

test('Oriden (ex Gully ID): never named Gully ID; always links oriden.xyz (no old-host fallback since 2026-12-21)', () => {
  const d = shapeDoc(raw(), NOW)
  assert.ok(!JSON.stringify(d).includes('Gully ID'))
  assert.equal(P(d, 'oriden').name, 'Oriden')
  assert.equal(P(d, 'oriden').link, true)
  assert.equal(P(d, 'oriden').href, 'https://oriden.xyz/')
  assert.equal(P(d, 'oriden').status, 'live') // registry 2026-12-20: live as Oriden
  assert.equal(F(d, 'oriden', 'users').state, 'ok')
  assert.equal(F(d, 'oriden', 'signins24h').state, 'ok')
  assert.ok(P(d, 'oriden').series.length >= 7)
  const up = shapeDoc(raw({ oridenUp: true }), NOW)
  assert.equal(P(up, 'oriden').link, true)
  assert.equal(P(up, 'oriden').href, 'https://oriden.xyz/')
  assert.equal(P(up, 'oriden').status, 'live')
})

test('PeddleSwap and Peddles: figures from the venue ledger, reconciled; a missing ledger is error, never zeros', () => {
  const d = shapeDoc(raw(), NOW)
  assert.equal(F(d, 'peddleswap', 'tvl').state, 'ok')
  assert.equal(F(d, 'peddleswap', 'tvl').value, 16.25)
  assert.equal(F(d, 'peddles', 'volumeAll').state, 'ok')
  assert.equal(F(d, 'peddles', 'fees30d').state, 'ok')
  const gone = shapeDoc(raw({ venues: { __error: 'timeout' } }), NOW)
  assert.equal(P(gone, 'peddles').state, 'error')
  assert.equal(P(gone, 'peddles').figures.length, 0)
})

// 2026-12-22: Peddles traded $345 today, DefiLlama had it in the daily series and not yet in the all-time total, and the
// release gate stopped gullylabs.xyz. The running day is left out; a finished day that is missing still holds the figure.
test('Peddles: all-time volume is compared with finished days, and a missing finished day still holds it', () => {
  const ledger = (days) => {
    const doc = structuredClone(fx('labs-stats'))
    const v = doc.venues.find((x) => x.key === 'peddles')
    const day = Math.floor(Date.parse(doc.generatedAt) / 86_400_000) * 86_400
    v.volumeAllUsd = 7164.06
    v.series = { ...v.series, volume: days.map(([back, usd]) => ({ t: day - back * 86_400, v: usd })) }
    return shapeDoc(raw({ venues: doc }), NOW)
  }
  const running = F(ledger([[2, 7000], [1, 164.06], [0, 345]]), 'peddles', 'volumeAll')
  assert.equal(running.state, 'ok')
  assert.equal(running.value, 7164.06)
  assert.equal(F(ledger([[2, 7000], [1, 509.06], [0, 0]]), 'peddles', 'volumeAll').state, 'held')
})

test('no retired names in the board: Gully AI, Gully Chain', () => {
  const s = JSON.stringify(shapeDoc(raw(), NOW).products.map((p) => [p.name, p.line]))
  assert.ok(!/Gully AI|Gully Chain|Gully ID/.test(s), s)
})

test('GET /api/labs/stats answers JSON through the server send() (owner-seen 502, 2026-12-18: an object body threw after the headers)', async () => {
  const { handleLabsStats } = await import('../server/labs-stats.mjs')
  const { setLabsStatsForTest } = await import('../server/labs-stats.mjs')
  setLabsStatsForTest(shapeDoc(raw(), NOW))
  let out = null
  const res = { headersSent: false }
  // the real server.mjs send(): writeHead then end(body); end() of a non-string throws
  const send = (_r, code, body, headers) => {
    if (out) throw new Error('send called twice')
    if (typeof body !== 'string') throw new TypeError('body must be a string')
    out = { code, body, headers }
  }
  await handleLabsStats({ method: 'GET' }, res, new URL('http://x/api/labs/stats'), send)
  assert.equal(out.code, 200)
  assert.equal(out.headers['Content-Type'], 'application/json')
  assert.equal(JSON.parse(out.body).products.length, 15)
})

test('owner review 2026-12-18: figure labels are distinct per product and short enough for one line', () => {
  const d = shapeDoc(raw(), NOW)
  for (const p of d.products) {
    const labels = p.figures.map((f) => f.label)
    assert.equal(new Set(labels).size, labels.length, `${p.id}: ${labels.join(' | ')}`)
    for (const l of labels) assert.ok(l.length <= 15, `${p.id}: "${l}" is too long for one line`)
  }
  assert.ok(P(d, 'oriden').series.length > 0, 'Oriden has its sign-ins per day')
})

// Owner review 2026-12-18 (screenshot): the tape said "a token to HYPE". Regression tests first.
test('tape: a token the listing does not name is named from chain, never "a token"', () => {
  const fills = structuredClone(fx('rh-fills'))
  const f = fills.fills.find((x) => x.chainId !== 485590) ?? fills.fills[0]
  f.chainId = 99901
  f.in = { token: '0xB47C4C8F73F009cC0c0d3f92B388d13e293f0B65', symbol: null }
  f.out = { token: '0x0000000000000000000000000000000000000000', symbol: 'HYPE' }
  const named = shapeDoc(raw({ rhOut: fills, symbols: { '99901:0xb47c4c8f73f009cc0c0d3f92b388d13e293f0b65': 'USDC' } }), NOW)
  assert.ok(named.events.some((e) => /^USDC to HYPE via /.test(e.text)), JSON.stringify(named.events.map((e) => e.text)))
  const unnamed = shapeDoc(raw({ rhOut: fills }), NOW)
  assert.ok(unnamed.events.some((e) => /^0xB47C…0B65 to HYPE/.test(e.text)), 'no symbol anywhere: a short address')
  for (const d of [named, unnamed]) assert.ok(!d.events.some((e) => /a token/.test(e.text)))
})

test('collect: unnamed tokens are read from chain once (symbol()), cached', async () => {
  const fills = structuredClone(fx('rh-fills'))
  const T = '0x00000000000000000000000000000000000c0ffe' // not cached by any other test
  for (const f of fills.fills) { f.chainId = 99901; f.in = { token: T, symbol: null }; f.out = { ...f.out, symbol: 'HYPE' } }
  let calls = 0
  const opts = { get: async (u) => (u === SOURCES.rhOut() ? fills : {}), getReceipt: async () => ({ status: '0x1', logs: [1] }), samples: 0, readVenues: async () => ({}), probe: async () => false, getSymbol: async () => (calls++, 'USDC') }
  const r = await collect(opts)
  assert.equal(r.symbols[`99901:${T}`], 'USDC')
  await collect(opts)
  assert.equal(calls, 1)
})

test('decodeSymbol: string and bytes32 returns, junk refused', () => {
  const str = '0x' + '20'.padStart(64, '0') + '4'.padStart(64, '0') + Buffer.from('USDC').toString('hex').padEnd(64, '0')
  assert.equal(decodeSymbol(str), 'USDC')
  assert.equal(decodeSymbol('0x' + Buffer.from('MKR').toString('hex').padEnd(64, '0')), 'MKR')
  assert.equal(decodeSymbol('0x'), null)
  assert.equal(decodeSymbol(null), null)
})

test('renames (live in the registry since 2026-12-20): Tendra and Morion Safe link their own hosts, never the old ones', () => {
  const d = shapeDoc(raw(), NOW)
  const pay = P(d, 'gullypay'), safe = P(d, 'morionsafe')
  assert.deepEqual([pay.name, pay.was, pay.status, pay.href, pay.link], ['Tendra', undefined, 'live', 'https://tendrahq.xyz/', true])
  assert.deepEqual([safe.name, safe.was, safe.status, safe.href, safe.link], ['Morion Safe', undefined, 'live', 'https://safe.morionhq.xyz/', true])
  const up = shapeDoc(raw({ up: { gullypay: true, morionsafe: true } }), NOW)
  assert.equal(P(up, 'gullypay').href, 'https://tendrahq.xyz/')
  assert.equal(P(up, 'morionsafe').href, 'https://safe.morionhq.xyz/')
})

/* ---------------------------------------------------------------- Shelf charts (owner 2026-12-18): real points only */

test('ranges: every chart point is a point the feed published; a window with fewer than three points is not offered', () => {
  const d = shapeDoc(raw(), NOW)
  withRanges(d, raw(), historyStore({ file: null, now: () => NOW }), NOW)
  const rh = P(d, 'routerhouse')
  const days = new Map(rh.series.map((x) => [x.t, x.v]))
  for (const p of rh.ranges['30d'].points) assert.equal(p.v, days.get(p.t), `30 d point ${p.t} is the listing's own day`)
  for (const p of d.products) for (const [k, r] of Object.entries(p.ranges ?? {})) if (r && !r.held) assert.ok(r.points.length >= 3, `${p.id} ${k}`)
  // soon / launching products get no chart at all
  for (const id of ['morion', 'kre8', 'icekut']) assert.equal(P(d, id).ranges, undefined, id)
  // an hourly feed's 7 d window is recorded, and says since when while it is shorter than 7 days
  const z = P(d, 'zayden').ranges
  assert.ok(z['24h'])
  if (z['7d']) assert.ok(z['7d'].recorded && z['7d'].since)
  assert.equal(z['30d'], null, 'one day of recorded hours is not a 30 d chart')
})

test('ranges: a held figure draws no chart (Tendra 30 d payments)', () => {
  const off = fx('pay'); off.railMix[0].volumeCents = 5000
  const d = shapeDoc(raw({ pay: off }), NOW)
  withRanges(d, raw({ pay: off }), historyStore({ file: null, now: () => NOW }), NOW)
  const r = P(d, 'gullypay').ranges['30d']
  assert.ok(r.held)
  assert.deepEqual(r.points, [])
})

test('ranges: the history store keeps real reads across restarts and fills the longer windows', () => {
  const st = historyStore({ file: null, now: () => NOW })
  const hour = (h) => new Date(NOW - h * 3600_000).toISOString()
  st.put('zayden:answersHour', [{ t: hour(100), v: 2 }, { t: hour(60), v: 3 }, { t: hour(30), v: 1 }, { t: hour(2), v: 4 }])
  const d = shapeDoc(raw(), NOW)
  withRanges(d, raw(), st, NOW)
  const pts = P(d, 'zayden').ranges['7d'].points
  assert.ok(pts.some((p) => p.t === hour(100)), 'a point read four days ago is in the 7 d window')
  assert.equal(range([{ t: hour(1), v: 1 }, { t: hour(2), v: 1 }], { now: NOW, window: '24h', unit: 'count', label: 'x', step: 'hour' }), null)
})

test('RouterHouse hourly: the listing\'s own hours, only when they add up to the 24 h figure', () => {
  const h = rhHourly(raw())
  assert.equal(h.length, 24); assert.equal(h[0].t, '2026-12-17T05:00:00.000Z')
  assert.equal(+h.reduce((a, b) => a + b.v, 0).toFixed(2), fx('rh-stats-24h').all.totals.usd)
  const off = structuredClone(fx('rh-stats-24h')); off.all.hourly[20].usd += 1
  assert.equal(rhHourly({ rhDay: off }), null, 'does not add up: no hourly chart')
})

test('RouterHouse hours that do not add up now draw no hour chart, although an earlier read is stored', () => {
  const st = historyStore({ file: null, now: () => NOW })
  const ok = shapeDoc(raw(), NOW)
  withRanges(ok, raw(), st, NOW)
  assert.ok(P(ok, 'routerhouse').ranges['24h']?.points.length >= 3, 'the good read draws and is stored')
  const off = structuredClone(fx('rh-stats-24h')); off.all.hourly[20].usd += 1
  const d = shapeDoc(raw({ rhDay: off }), NOW)
  withRanges(d, raw({ rhDay: off }), st, NOW)
  assert.equal(P(d, 'routerhouse').ranges['24h'], null)
  assert.ok(P(d, 'routerhouse').ranges['30d'], 'the days stay')
})

test('live events: a rise in Oriden accounts or Swoop completed offers between two reads is an event; no rise, no event', () => {
  const doc = (users, done) => ({ generatedAt: '2026-12-18T12:00:00Z', products: [{ id: 'oriden', figures: [{ key: 'users', state: 'ok', value: users }] }, { id: 'swoop', figures: [{ key: 'completions24h', state: 'ok', value: done }, { key: 'paid24h', state: 'ok', value: 0.1 }] }] })
  assert.deepEqual(derivedEvents(null, doc(1, 1)), [])
  assert.deepEqual(derivedEvents(doc(5, 2), doc(5, 2)), [])
  const ev = derivedEvents(doc(5, 2), doc(6, 3))
  assert.deepEqual(ev.map((e) => [e.product, e.kind, e.count]), [['oriden', 'account', 1], ['swoop', 'offer', 1]])
})

/* ------------------------------------------------------------------ Zayden API price (api.askzayden.xyz/v1/pricing) --- */
// Fixture: the feed's real answer read 2026-12-19 (scripts/fixtures/labs-stats/zayden-pricing.json). Every expected
// number below is computed from the fixture, so this file holds no price of its own.

test('Zayden API price: read from the pricing feed (api.tokens), with source, read time and "Soon, not on sale"', () => {
  const t = fx('zayden-pricing').api.tokens
  const d = shapeDoc(raw(), NOW)
  const a = P(d, 'zayden').apiPrice
  assert.equal(a.state, 'soon')
  assert.equal(a.stateLabel, 'Soon, not on sale')
  assert.equal(a.onSale, false)
  assert.equal(a.inputPer1MUsd, t.inputPer1MUsd)
  assert.equal(a.outputPer1MUsd, t.outputPer1MUsd)
  assert.equal(a.text, `${usdPrice(t.inputPer1MUsd)} in / ${usdPrice(t.outputPer1MUsd)} out per 1M tokens`)
  assert.match(a.text, /^\$\d+\.\d{2,4} in \/ \$\d+\.\d{2,4} out per 1M tokens$/)
  assert.equal(a.source, SOURCES.zaydenPricing())
  assert.match(a.source, /\/v1\/pricing$/)
  assert.equal(a.readAt, new Date(NOW - 20_000).toISOString())
  assert.equal(a.opensWhen, t.opensWhen)
  assert.equal(a.later, t.later)
  assert.equal(a.riseNoticeDays, t.riseNoticeDays)
  const fin = F(d, 'zayden', 'apiPriceIn'), fout = F(d, 'zayden', 'apiPriceOut')
  for (const [f, v] of [[fin, t.inputPer1MUsd], [fout, t.outputPer1MUsd]]) {
    assert.equal(f.value, v)
    assert.equal(f.unit, 'usd')
    assert.equal(f.window, 'per 1M tokens')
    assert.equal(f.state, 'soon')
    assert.equal(f.stateLabel, 'Soon, not on sale')
    assert.equal(f.onSale, false)
    assert.equal(f.source, SOURCES.zaydenPricing())
    assert.equal(f.readAt, a.readAt)
  }
  assert.ok(!d.issues.some((i) => i.product === 'zayden' && i.kind === 'notread'))
  // the usage figures are still there, and no price enters a money total
  assert.equal(F(d, 'zayden', 'answers24h').state, 'ok')
  assert.ok(d.totals.every((x) => !x.covers.includes('zayden') && !x.notCounted.includes('zayden')))
})

test('Zayden API price: once it is on sale "opens when" is gone and nothing is missing; before that it must be there', async () => {
  const { feedContract } = await import('../server/labs-contract.mjs')
  const miss = (z) => feedContract(raw({ zaydenPricing: z }), NOW).map((b) => b.path).filter((x) => x.includes('opensWhen'))
  const sold = fx('zayden-pricing')
  delete sold.api.tokens.opensWhen
  assert.deepEqual(miss(sold), ['zaydenPricing.api.tokens.opensWhen'])
  sold.api.tokens.onSale = true
  sold.api.tokens.state = 'open'
  assert.deepEqual(miss(sold), [])
  const a = P(shapeDoc(raw({ zaydenPricing: sold }), NOW), 'zayden').apiPrice
  assert.equal(a.stateLabel, 'On sale')
  assert.equal(a.opensWhen, null)
})

test('Zayden API price: the numbers follow the feed (a changed feed changes the figures and the text)', () => {
  const bent = fx('zayden-pricing')
  bent.api.tokens.inputPer1MUsd = 0.125
  bent.api.tokens.outputPer1MUsd = 7.5
  const a = P(shapeDoc(raw({ zaydenPricing: bent }), NOW), 'zayden').apiPrice
  assert.equal(a.text, '$0.125 in / $7.50 out per 1M tokens')
  assert.equal(a.inputPer1MUsd, 0.125)
})

test('Zayden API price: on sale only when the feed says so', () => {
  const open = fx('zayden-pricing')
  Object.assign(open.api.tokens, { state: 'open', onSale: true })
  const a = zaydenApiPrice(open, NOW, NOW)
  assert.equal(a.state, 'ok')
  assert.equal(a.stateLabel, 'On sale')
  assert.equal(a.onSale, true)
  const mixed = fx('zayden-pricing')
  Object.assign(mixed.api.tokens, { state: 'soon', onSale: true }) // contradicts itself: not on sale
  assert.equal(zaydenApiPrice(mixed, NOW, NOW).state, 'soon')
})

test('Zayden API price: a failed, odd or stale read is "Not read" with no number at all, and alerts', () => {
  const noTokens = fx('zayden-pricing'); delete noTokens.api.tokens
  const eur = { ...fx('zayden-pricing'), currency: 'EUR' }
  const zero = fx('zayden-pricing'); zero.api.tokens.inputPer1MUsd = 0
  const noFlag = fx('zayden-pricing'); delete noFlag.api.tokens.onSale
  const cases = [
    [{ zaydenPricing: { __error: 'timeout' } }, 'timeout'],
    [{ zaydenPricing: { __status: 502 } }, 'HTTP 502'],
    [{ zaydenPricing: undefined }, 'no answer'],
    [{ zaydenPricing: noTokens }, 'no api.tokens'],
    [{ zaydenPricing: eur }, 'not in USD'],
    [{ zaydenPricing: zero }, 'no api.tokens'],
    [{ zaydenPricing: noFlag }, 'on sale'],
    [{ readAt: { zaydenPricing: NOW - 31 * 60_000 } }, 'min old'],
    [{ readAt: {} }, 'no read time'],
  ]
  for (const [over, reason] of cases) {
    const d = shapeDoc(raw(over), NOW)
    const a = P(d, 'zayden').apiPrice
    assert.equal(a.state, 'notread', reason)
    assert.equal(a.stateLabel, 'Not read')
    assert.ok(a.reason.includes(reason), `${a.reason} / ${reason}`)
    assert.equal(a.inputPer1MUsd, null)
    assert.equal(a.outputPer1MUsd, null)
    assert.equal(a.text, null)
    for (const k of ['apiPriceIn', 'apiPriceOut']) {
      assert.equal(F(d, 'zayden', k).value, null)
      assert.equal(F(d, 'zayden', k).state, 'notread')
    }
    assert.ok(!/\$\d/.test(JSON.stringify(a)), 'no dollar figure in a not-read price')
    assert.ok(d.issues.some((i) => i.product === 'zayden' && i.kind === 'notread'))
  }
})

test('Zayden API price: still read when the usage feed is down (and the other way round)', () => {
  const d = shapeDoc(raw({ zayden: { __error: 'timeout' } }), NOW)
  assert.equal(P(d, 'zayden').state, 'error')
  assert.equal(P(d, 'zayden').apiPrice.state, 'soon')
  const e = shapeDoc(raw({ zaydenPricing: { __error: 'timeout' } }), NOW)
  assert.equal(P(e, 'zayden').state, 'ok')
  assert.equal(F(e, 'zayden', 'answers24h').state, 'ok')
})

test('collect: reads the pricing feed and records when', async () => {
  const before = Date.now()
  const seen = []
  const get = async (u) => (seen.push(u), u === SOURCES.zaydenPricing() ? fx('zayden-pricing') : {})
  const r = await collect({ get, getReceipt: async () => null, samples: 0, readVenues: async () => fx('labs-stats'), probe: async () => false, getSymbol: async () => null })
  assert.ok(seen.includes(SOURCES.zaydenPricing()))
  assert.deepEqual(r.zaydenPricing, fx('zayden-pricing'))
  assert.ok(r.readAt.zaydenPricing >= before && r.readAt.zaydenPricing <= Date.now())
  const failing = await collect({ get: async (u) => { if (u === SOURCES.zaydenPricing()) throw new Error('down'); return {} }, getReceipt: async () => null, samples: 0, readVenues: async () => fx('labs-stats'), probe: async () => false, getSymbol: async () => null })
  assert.equal(failing.zaydenPricing.__error, 'down')
  assert.equal(failing.readAt.zaydenPricing, undefined)
})

// Hub (owner 2026-12-20, hybrid A+B): Volume 24 h / 7 d / 30 d on the home page; the 7 d total covers only what is read.
test('RouterHouse 7 d volume = /v1/stats?period=7d total, shown only when it reconciles; the 7 d total covers it', () => {
  const m7 = fx('rh-stats-7d')
  const f = F(shapeDoc(raw(), NOW), 'routerhouse', 'volume7d')
  assert.equal(f.state, 'ok')
  assert.equal(f.value, m7.all.totals.usd)
  assert.equal(f.window, '7 d')
  const off = structuredClone(m7); off.all.reconciled.ok = false
  const held = F(shapeDoc(raw({ rh7: off }), NOW), 'routerhouse', 'volume7d')
  assert.equal(held.state, 'held'); assert.equal(held.value, null)
  const t = shapeDoc(raw(), NOW).totals.find((x) => x.label === 'Volume' && x.window === '7 d')
  assert.deepEqual(t.covers, ['routerhouse'])
  assert.equal(t.usd, m7.all.totals.usd)
})

// Contract (owner 2026-12-20: "a rename must break the build, not show Held"): every field the hub reads exists in each
// feed's recorded real answer; a renamed field is caught.
test('feed contract: the recorded real answers carry every field the hub reads; a rename is caught', async () => {
  const { feedContract } = await import('../server/labs-contract.mjs')
  assert.deepEqual(feedContract(raw({ rhFees: fx('rh-fees') }), NOW), [])
  const v = structuredClone(fx('rh-stats-24h')); v.all.sum = v.all.totals; delete v.all.totals
  const miss = feedContract(raw({ rhDay: v }), NOW).map((x) => x.path)
  assert.ok(miss.includes('rhDay.all.totals'), JSON.stringify(miss))
  const fe = structuredClone(fx('fees')); fe.items = fe.products; delete fe.products
  assert.ok(feedContract(raw({ fees: fe }), NOW).some((x) => x.path === 'fees.products'), 'a renamed field of the fee-inflow answer is caught')
  assert.ok(feedContract(raw({ fees: { __error: 'fetch failed' } }), NOW).some((x) => x.feed === 'fees'), 'the fee-inflow feed not answering fails the contract')
  const down = feedContract(raw({ swoop: { __error: 'fetch failed' } }), NOW)
  assert.ok(down.some((x) => x.feed === 'swoop'), 'a feed that does not answer fails the contract')
})

test('Zayden stats are read from api.askzayden.xyz (gullyai.xyz is the old host)', () => {
  assert.match(SOURCES.zayden(), /^https:\/\/api\.askzayden\.xyz\/v1\/stats$/)
})

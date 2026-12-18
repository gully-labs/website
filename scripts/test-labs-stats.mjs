// Blocking checks for server/labs-stats.mjs (the corporate page's stats board). Fixtures are real answers read from the
// gully box on 2026-12-18 04:00 UTC (scripts/fixtures/labs-stats). Each test pins one reconciliation rule: a figure that
// does not reconcile is held back, a stale or unreadable source is never shown as zero, testnet never enters money.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { collect, shapeDoc, labsWatchdogTick, SOURCES, decodeSymbol, withRanges, rhHourly, derivedEvents } from '../server/labs-stats.mjs'
import { historyStore, range } from '../server/labs-history.mjs'

const dir = new URL('./fixtures/labs-stats/', import.meta.url)
const fx = (n) => JSON.parse(fs.readFileSync(new URL(`${n}.json`, dir), 'utf8'))
const NOW = Date.parse('2026-12-18T04:01:00Z')
const okChain = [{ chainId: 4663, tx: '0x1', found: true, ok: true, logs: 4 }]
function raw(over = {}) {
  return {
    rhVolume: fx('rh-volume'), rhAll: fx('rh-stats-365d'), rh30: fx('rh-stats-30d'), rhFills: fx('rh-fills'), rhFees: { __status: 404, __body: fx('rh-fees') },
    rhStatus: fx('rh-status'), core: fx('core-overview'), pay: fx('pay'), cairn: fx('cairn'), zayden: fx('zayden'), rpc: fx('rpc'), swoop: fx('swoop'), gid: fx('gid'),
    venues: fx('labs-stats'), oridenUp: false, rhChain: okChain, ...over,
  }
}
const P = (doc, id) => doc.products.find((p) => p.id === id)
const F = (doc, id, key) => P(doc, id).figures.find((f) => f.key === key)

test('RouterHouse: 24 h volume reconciles with chains and the chain check', () => {
  const d = shapeDoc(raw(), NOW)
  assert.equal(F(d, 'routerhouse', 'volume24h').state, 'ok')
  assert.equal(F(d, 'routerhouse', 'volume24h').value, 45.91)
})

test('RouterHouse: a fill the chain does not know holds the volume back', () => {
  const d = shapeDoc(raw({ rhChain: [{ chainId: 4663, tx: '0x1', found: false, ok: false }] }), NOW)
  assert.equal(F(d, 'routerhouse', 'volume24h').state, 'held')
  assert.equal(F(d, 'routerhouse', 'volume24h').value, null)
  assert.ok(d.issues.some((i) => i.product === 'routerhouse' && i.kind === 'check'))
})

test('RouterHouse: all-time volume leaves our own test swaps out and names its start date', () => {
  const d = shapeDoc(raw(), NOW)
  const f = F(d, 'routerhouse', 'volumeAll')
  const a = fx('rh-stats-365d')
  assert.equal(f.value, +(a.totals.usd - a.test.usd).toFixed(2))
  assert.match(f.window, /^since \d{4}-\d{2}-\d{2}$/)
})

test('RouterHouse fees: unpublished = Soon, never 0', () => {
  const f = F(shapeDoc(raw(), NOW), 'routerhouse', 'fees30d')
  assert.equal(f.state, 'soon')
  assert.equal(f.value, null)
})

test('Gully Core: testnet 485590 never enters value locked or volume', () => {
  const d = shapeDoc(raw(), NOW)
  const t = fx('core-overview').data.items.filter((i) => i.chainId !== 485590)
  const tvl = t.reduce((a, i) => a + Number(i.valueLocked?.usd ?? 0), 0)
  assert.equal(F(d, 'gullycore', 'tvl').value, +tvl.toFixed(2))
  assert.ok(!P(d, 'gullycore').byChain.some((c) => c.chainId === 485590))
  assert.ok(!d.events.some((e) => e.chainId === 485590))
})

test('Gully Pay: a 30 d total that does not equal its daily sum (or holds testnet payments) is held back', () => {
  const d = shapeDoc(raw(), NOW) // the live answer on 2026-12-18: 5210 c vs daily 5100 c, one Gully Chain testnet payment
  assert.equal(F(d, 'gullypay', 'volume30d').state, 'held')
  const fixed = fx('pay')
  fixed.totals.volumeCents = fixed.daily.reduce((a, x) => a + x.volumeCents, 0)
  fixed.chainMix = fixed.chainMix.map((c) => ({ ...c, payments: /test/.test(c.network) ? 0 : c.payments }))
  assert.equal(F(shapeDoc(raw({ pay: fixed }), NOW), 'gullypay', 'volume30d').state, 'ok')
})

test('Cairn: every feed past staleAfter counts as not up to date and raises a paused issue', () => {
  const d = shapeDoc(raw(), NOW)
  assert.equal(F(d, 'cairn', 'feeds').value, 16)
  assert.equal(F(d, 'cairn', 'fresh').value, 0)
  assert.ok(d.issues.some((i) => i.product === 'cairn' && i.kind === 'paused'))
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
  assert.deepEqual(v30.covers, ['routerhouse', 'peddleswap', 'peddles'])
  assert.deepEqual(v30.notCounted, ['gullypay'])
  const tvl = d.totals.find((t) => t.label === 'Value locked')
  assert.deepEqual(tvl.covers, ['gullycore', 'peddleswap', 'peddles'])
  const fees = d.totals.find((t) => t.label === 'Fees')
  assert.deepEqual(fees.covers, ['peddles'])
})

test('soon products carry no figures', () => {
  const d = shapeDoc(raw(), NOW)
  assert.equal(P(d, 'morion').state, 'soon')
  assert.equal(P(d, 'kre8').state, 'launching')
  assert.equal(P(d, 'icekut').state, 'soon')
  for (const id of ['morionsafe', 'holdermaps', 'gullysecurity']) assert.equal(P(d, id).state, 'nofigures')
  for (const p of d.products) if (p.state === 'soon' || p.state === 'nofigures') assert.equal(p.figures.length, 0)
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
    if (u === SOURCES.rhFills()) return fx('rh-fills')
    return {}
  }
  const r = await collect({ get, getReceipt: async () => ({ status: '0x1', logs: [1] }), samples: 2, readVenues: async () => fx('labs-stats'), probe: async () => false })
  assert.equal(r.rpc.__error, 'boom')
  assert.equal(r.rhChain.length, 2)
  assert.ok(r.rhChain.every((x) => x.ok))
})

test('watchdog: one alert per product per day per problem', async () => {
  const d = shapeDoc(raw(), NOW)
  const sent = []
  const notify = async (m) => (sent.push(m.title), { sent: true })
  await labsWatchdogTick({ now: NOW, doc: d, notify })
  const n = sent.length
  assert.ok(n > 0)
  await labsWatchdogTick({ now: NOW, doc: d, notify })
  assert.equal(sent.length, n)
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

test('Oriden (ex Gully ID): never named Gully ID; links its live host (gullyid.xyz) until oriden.xyz answers 200, never a dead link', () => {
  const d = shapeDoc(raw(), NOW)
  assert.ok(!JSON.stringify(d).includes('Gully ID'))
  assert.equal(P(d, 'oriden').name, 'Oriden')
  assert.equal(P(d, 'oriden').link, true)
  assert.equal(P(d, 'oriden').href, 'https://gullyid.xyz/')
  assert.equal(P(d, 'oriden').status, 'launching')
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
  assert.equal(JSON.parse(out.body).products.length, 16)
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
  const named = shapeDoc(raw({ rhFills: fills, symbols: { '99901:0xb47c4c8f73f009cc0c0d3f92b388d13e293f0b65': 'USDC' } }), NOW)
  assert.ok(named.events.some((e) => /^USDC to HYPE via /.test(e.text)), JSON.stringify(named.events.map((e) => e.text)))
  const unnamed = shapeDoc(raw({ rhFills: fills }), NOW)
  assert.ok(unnamed.events.some((e) => /^0xB47C…0B65 to HYPE/.test(e.text)), 'no symbol anywhere: a short address')
  for (const d of [named, unnamed]) assert.ok(!d.events.some((e) => /a token/.test(e.text)))
})

test('collect: unnamed tokens are read from chain once (symbol()), cached', async () => {
  const fills = structuredClone(fx('rh-fills'))
  const T = '0x00000000000000000000000000000000000c0ffe' // not cached by any other test
  for (const f of fills.fills) { f.chainId = 99901; f.in = { token: T, symbol: null } }
  let calls = 0
  const opts = { get: async (u) => (u === SOURCES.rhFills() ? fills : {}), getReceipt: async () => ({ status: '0x1', logs: [1] }), samples: 0, readVenues: async () => ({}), probe: async () => false, getSymbol: async () => (calls++, 'USDC') }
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

test('renames: Tendra and Morion Safe link the old live host until the new one answers 200', () => {
  const d = shapeDoc(raw(), NOW)
  const pay = P(d, 'gullypay'), safe = P(d, 'morionsafe')
  assert.deepEqual([pay.name, pay.was, pay.status, pay.href, pay.link], ['Tendra', 'Gully Pay', 'renaming', 'https://gullypay.xyz/', true])
  assert.deepEqual([safe.name, safe.was, safe.status, safe.href, safe.link], ['Morion Safe', 'Gully Multisig', 'renaming', 'https://gullymultisig.xyz/', true])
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
  const d = shapeDoc(raw(), NOW)
  withRanges(d, raw(), historyStore({ file: null, now: () => NOW }), NOW)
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

test('RouterHouse hourly: only when the fill list is complete and adds up to the 24 h figure', () => {
  const now = Date.parse('2026-12-18T12:00:00Z')
  const fill = (h, usd) => ({ chainId: 56, ts: Math.floor((now - h * 3600_000) / 1000), usd })
  const r = { rhVolume: { routed: { users24h: { usd: 3, fills: 2 } } }, rhFills: { fills: [fill(1, 1), fill(5, 2), fill(30, 9)] } }
  const h = rhHourly(r, now)
  assert.equal(h.length, 24)
  assert.equal(+h.reduce((a, b) => a + b.v, 0).toFixed(2), 3)
  assert.equal(rhHourly({ ...r, rhVolume: { routed: { users24h: { usd: 4, fills: 2 } } } }, now), null, 'does not add up: no hourly chart')
})

test('live events: a rise in Oriden accounts or Swoop completed offers between two reads is an event; no rise, no event', () => {
  const doc = (users, done) => ({ generatedAt: '2026-12-18T12:00:00Z', products: [{ id: 'oriden', figures: [{ key: 'users', state: 'ok', value: users }] }, { id: 'swoop', figures: [{ key: 'completions24h', state: 'ok', value: done }, { key: 'paid24h', state: 'ok', value: 0.1 }] }] })
  assert.deepEqual(derivedEvents(null, doc(1, 1)), [])
  assert.deepEqual(derivedEvents(doc(5, 2), doc(5, 2)), [])
  const ev = derivedEvents(doc(5, 2), doc(6, 3))
  assert.deepEqual(ev.map((e) => [e.product, e.kind, e.count]), [['oriden', 'account', 1], ['swoop', 'offer', 1]])
})

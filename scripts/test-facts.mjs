// What the home page and the strip say about each product (server/facts.mjs, server/fact-view.mjs; owner approval 2026-12-29).
//   node --test scripts/test-facts.mjs
// Blocking: no state word is typed for a product; a source that is dead, old or in another shape never leaves "live" on the
// page; RouterHouse's chains are where it takes orders itself; accounts, shops and answers are not shown; money needs
// $10,000 in 30 days, seven days in a row, without our own activity, for every product alike.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { chainsFrom, countLive, factsOf, leftOut, MONEY, moneyRead, moneyRule, moneyShown, PARTS, routerhouseOpen, withMoney } from '../server/facts.mjs'
import { chainCards, chips, factRow, homeView, proof } from '../server/fact-view.mjs'
import { renderHomeV2, slim } from '../server/home-v2.mjs'
import { HOME_MENU } from '../server/home-menu.mjs'
import { historyStore } from '../server/labs-history.mjs'
import { homeMoney, PRODUCTS, shapeDoc, SOURCES } from '../server/labs-stats.mjs'
import { tapeDoc } from '../server/tape.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const text = (f) => fs.readFileSync(path.join(root, f), 'utf8')
const read = (f) => JSON.parse(text(f))
const FX = read('scripts/fixtures/labs-stats/facts.json')
const SYNC = read('server/data/product-features.json').products
const NOW = FX.readAt.rhChains
const raw = (over = {}) => ({ ...structuredClone(FX), ...over })
const src = (k) => SOURCES[k]()
const facts = (over = {}, now = NOW, sync = SYNC) => factsOf(raw(over), PRODUCTS, src, now, sync)
const board = (f, now = NOW, more = {}) => ({ generatedAt: new Date(now).toISOString(), facts: f, money: {}, homeTiles: {}, totals: [], events: [], products: PRODUCTS.map((p) => ({ ...p, figures: [], readAt: new Date(now).toISOString() })), ...more })
const page = (doc) => renderHomeV2('', { doc, menu: HOME_MENU, products: PRODUCTS })
const visible = (html) => html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
const has = (f, id, c) => f[id].facts.some((x) => x.chains?.includes(c))

test('every product of the page has a rule, and every fact names its source and the time it was read', () => {
  const f = facts()
  assert.deepEqual(Object.keys(f), PRODUCTS.map((p) => p.id))
  assert.deepEqual(Object.keys(PARTS), PRODUCTS.map((p) => p.id))
  for (const [id, x] of Object.entries(f)) {
    assert.ok(x.part || x.soon, `${id}: a card without a word`)
    assert.ok(x.facts.length <= 2, id)
    for (const a of x.facts) { assert.ok(a.src && a.v && a.l && Number.isFinite(Date.parse(a.at)), `${id}: ${a.l}`); assert.doesNotMatch(`${a.v} ${a.l}`, /\$|USD/, `${id}: money without the money rule`) }
  }
})

test('RouterHouse: the chains where it takes swap orders itself, Solana in, Elysium out while its orders are paused', () => {
  const f = facts()
  assert.deepEqual(f.routerhouse.facts[1].data.map((x) => x.n), ['Base', 'BNB Chain', 'Robinhood Chain', 'Solana'])
  assert.equal(f.routerhouse.part.text, 'Swaps live')
  // its orders open again: the chain comes back by itself, with its exchanges
  const rhChains = structuredClone(FX.rhChains), e = rhChains.chains.find((c) => String(c.chainId) === '99901')
  Object.assign(e, { ordersOpen: true, ordersPaused: null })
  assert.ok(has(facts({ rhChains }), 'routerhouse', 99901))
  // Solana closed: no longer live in its list, a "no" in the field once it is sent, or the registry's feature off
  const sol = (o) => routerhouseOpen([{ chainId: 'solana', status: 'live', ...o }])
  assert.deepEqual([sol({}), sol({ status: 'off' }), sol({ ordersOpen: false }), sol({ ordersPaused: { code: 'X' } })].map((x) => x.length), [1, 0, 0, 0])
  const sync = structuredClone(SYNC); sync.routerhouse.features.find((x) => x.id === 'solana').status = 'soon'
  assert.ok(!has(facts({}, NOW, sync), 'routerhouse', 'solana'))
  // an exchange that gets no swaps, or only on a closed chain, is not counted
  const open = f.routerhouse.facts[1].chains.map(String)
  assert.equal(Number(f.routerhouse.facts[0].v), new Set(FX.rhVenues.venues.filter((v) => v.routed && v.state === 'live' && open.includes(String(v.chainId))).map((v) => v.profile?.brand ?? v.slug)).size)
})

test('Gully Security is never called live here, and says the state its own engine gives', () => {
  for (const state of ['partial', 'online', 'live']) {
    const x = facts({ security: { ...FX.security, state } }).gullysecurity
    assert.equal(x.live, false)
    assert.doesNotMatch(chips(x) + factRow(x), /live/i)
  }
  assert.equal(facts().gullysecurity.part.text, 'Partial')
})

test('no count of shops, stores, links, accounts or answers', () => {
  const f = facts({ pay: { merchants: 39, stores: 115, paymentLinks: 12 }, gid: { users: 77 }, zayden: { answers24h: 55 } })
  const words = JSON.stringify([f.gullypay, f.oriden, f.zayden])
  assert.doesNotMatch(words, /merchant|shop|store|account(?!")s\b|sign-ins|answers (given|today)|\b(39|115|77|55)\b/i)
  assert.match(f.gullypay.facts[0].v, /%$/)
})

test('no state word is typed: "live", "Soon" and the rest follow the registry\'s feature and chain states', () => {
  for (const [id, p] of Object.entries(PARTS)) for (const [feature, noun] of Object.values(p)) {
    assert.ok(SYNC[PRODUCTS.find((x) => x.id === id).registry].features.some((f) => f.id === feature), `${id}: no feature "${feature}" in its sync file`)
    assert.doesNotMatch(noun, /live|soon|beta|open|paused/i, `${id}: "${noun}"`)
  }
  // turn each named feature around: the word on the card turns with it
  for (const p of PRODUCTS.filter((x) => PARTS[x.id].on)) {
    const sync = structuredClone(SYNC), s = sync[p.registry]
    s.features.find((f) => f.id === PARTS[p.id].on[0]).status = 'soon'
    if (PARTS[p.id].next) s.features.find((f) => f.id === PARTS[p.id].next[0]).status = 'live'
    const x = facts({}, NOW, sync)[p.id]
    assert.deepEqual([x.part, x.live, x.soon], [null, false, `${PARTS[p.id].on[1]}: Soon`], p.id)
  }
  // the vendored states are those of the stack snapshot of this repo's sync gate
  const snap = read('.stack/snapshot.json').products
  for (const p of PRODUCTS) { const a = snap.find((x) => x.id === p.registry); if (a) assert.equal(SYNC[p.registry].status, a.status, `${p.id}: product-features.json is behind the snapshot (scripts/sync-product-features.mjs)`) }
})

test('a chain counts only when the registry has it on and the product answered for it', () => {
  const f = facts()
  for (const [id, key] of [['peddleswap', 'peddleswap'], ['peddles', 'peddles'], ['morionsafe', 'multisig']]) for (const c of f[id].facts[0].chains) assert.equal(SYNC[key].chains[String(c)], 'live', `${id} on ${c}`)
  assert.ok(!has(facts({ ps8453: { __error: 'timeout' } }), 'peddleswap', 8453))
  assert.ok(!has(facts({ ps56: { chainId: 56, updatedAt: new Date(NOW - 3 * 3600_000).toISOString() } }), 'peddleswap', 56), 'an old answer is not "now"')
})

test('Live across chains counts every product that names its chains, and says which are left out', () => {
  const f = facts(), on = (x, id) => chainsFrom(x).filter((c) => c.products.includes(id)).map((c) => c.name)
  assert.deepEqual(on(f, 'gullypay'), ['Base', 'BNB Chain', 'Robinhood Chain', 'Ethereum', 'Arbitrum'])
  assert.deepEqual(on(f, 'oriden'), ['Base', 'BNB Chain', 'Robinhood Chain', 'Kinetiq Elysium', 'Ethereum'])
  assert.deepEqual(on(f, 'zayden'), ['Base', 'Kinetiq Elysium'])
  // only what Tendra's live checkout offers counts; the registry's "off" is out for Oriden
  assert.deepEqual(on(facts({ tendraCheckout: { ways: { wallet: [{ id: 'base' }, { id: 'arbitrum' }] } } }), 'gullypay'), ['Base', 'Arbitrum'])
  assert.ok(!on(facts({ oridenLlms: '> one wallet address on Base and Anubis, and recover' }), 'oriden').includes('Anubis'))
  assert.deepEqual(on(facts({ zaydenChains: { chains: FX.zaydenChains.chains.map((c) => ({ ...c, state: 'down' })) } }), 'zayden'), [])
  // left out and said
  const names = (x) => leftOut(x, PRODUCTS).map((p) => p.name)
  assert.deepEqual(names(f), ['Gully Security', 'Swoop Ads'])
  for (const [k, id] of [['tendraCheckout', 'gullypay'], ['oridenLlms', 'oriden'], ['zaydenChains', 'zayden']]) for (const dead of [undefined, { __error: 'timeout' }, k.endsWith('Llms') ? '<html>404</html>' : {}]) {
    const x = facts({ [k]: dead })
    assert.deepEqual(on(x, id), [], `${id} without ${k}`)
    assert.ok(names(x).includes(PRODUCTS.find((p) => p.id === id).name))
  }
  assert.match(visible(page(board(f))), /Not counted: Gully Security, Swoop Ads\./)
})

test('a row that outgrows its card ends in +N and keeps every name in its tip', () => {
  const row = (viz, data) => factRow({ facts: [{ v: String(data.length), l: 'x', viz, data }] })
  const ways = ['Google', 'Apple', 'X', 'Facebook', 'Telegram', 'Email', 'Wallet', 'Solana', 'Passkey']
  assert.match(row('words', ways), /title="Google, Apple, X, Facebook, Telegram, Email, Wallet, Solana, Passkey">Google, Apple, X, Facebook, \+5</)
  assert.match(row('words', ['Google', 'Email', 'Wallet', 'Solana', 'Passkey']), /<span class="w">Google, Email, Wallet, Solana, Passkey</)
  const marks = (n) => row('marks', Array.from({ length: n }, (_, i) => ({ n: `M${i}`, src: '/x.svg' })))
  assert.deepEqual([8, 9, 12].map((n) => (marks(n).match(/<img/g) ?? []).length), [8, 7, 7])
  assert.match(marks(12), /\+5</)
})

test('a dead, old or changed source: "Not read", never "live"', () => {
  const NEED = { routerhouse: ['rhChains', 'rhVenues'], gullycore: ['core', 'coreChains'], peddles: ['peddlesChains'], gullypay: ['tendraPage'], oriden: ['oridenMethods'], zayden: ['zaydenPricing'], morion: ['morionBlock'], morionsafe: ['safeChains'], gullyrpc: ['rpc'], cairn: ['cairn'], gullysecurity: ['security'], kre8: ['kre8App'], swoop: ['swoopPricing'] }
  for (const [id, keys] of Object.entries(NEED)) for (const k of keys) for (const dead of [{ __error: 'timeout' }, { __status: 502, __body: null }, undefined, {}, { data: null, chains: null }]) {
    const x = facts({ [k]: dead })[id]
    assert.deepEqual([x.part, x.live, x.facts.length, x.soon], [null, false, 0, 'Not read'], `${id} without ${k}: ${JSON.stringify(dead)}`)
    assert.doesNotMatch(chips(x) + factRow(x), /live/i)
  }
  const none = factsOf({}, PRODUCTS, src, NOW)
  assert.deepEqual(countLive(none), { live: 0, notRead: 14, other: 1, of: 15 })
  assert.doesNotMatch(visible(page(board(none)).split('id="products"')[1].split('</section>')[0]), /\blive\b/i)
  const old = facts({}, NOW + 3600_000)
  for (const id of ['gullycore', 'peddleswap', 'gullyrpc', 'cairn', 'morion']) assert.equal(old[id].part, null, `${id}: its own clock is an hour old`)
  // a block that is not recent is not an open chain; feeds that all stopped are not live
  const s = Math.floor(NOW / 1000), block = (o) => facts({ morionBlock: { result: { number: '0x10', ...o } } }).morion.part
  for (const timestamp of [undefined, null, '', 'soon', '0x1', s - 1801, s + 600]) assert.equal(block({ timestamp }), null, `block time ${timestamp}`)
  assert.equal(block({ timestamp: `0x${s.toString(16)}`, number: undefined }), null)
  for (const t of [s, s - 1799]) assert.equal(block({ timestamp: `0x${t.toString(16)}` }).text, 'Testnet live')
  // one bad point in the answer times is left out: the line and the figure stay
  const p50 = [{ v: 210 }, { v: null }, {}, null, { v: 'x' }, { v: 190.4 }, { v: 205 }]
  const rail = facts({ rpc: { ...FX.rpc, p50 } }).gullyrpc.facts[0]
  assert.deepEqual(rail.data, [210, 190, 205])
  assert.doesNotMatch(factRow({ facts: [rail] }), /NaN/)
  const stopped = facts({ cairn: { ...FX.cairn, feeds: { 'ETH / USD': { stale: true, paused: false } } } }).cairn
  assert.deepEqual([stopped.live, stopped.part.text], [false, 'Feeds: Paused'])
})

test('one count at the top, from the cards, and it says what it counts', () => {
  const f = facts(), c = countLive(f), html = page(board(f))
  assert.equal(c.live, Object.values(f).filter((x) => x.part && x.part.tone === 'good').length)
  assert.equal(c.live + c.other + c.notRead, PRODUCTS.length)
  assert.match(html, new RegExp(`<b class="num">${c.live}</b> live</span>`))
  assert.match(proof(f), /title="Products whose card names a live part/)
  assert.equal((html.split('id="live"')[0].match(/class="chip good"/g) ?? []).length, c.live)
  assert.match(html, new RegExp(`<b class="num">${chainsFrom(f).length}</b> chains`))
})

test('the page: a fact on each card, its button, the chain cards from the same facts, no money', () => {
  const f = facts(), html = page(board(f))
  for (const p of PRODUCTS) { assert.ok(html.includes(`data-k="${p.id}">${factRow(f[p.id])}`), p.id); assert.ok(html.includes(`data-src-of="${p.id}"`), p.id) }
  assert.ok(html.includes(chainCards(f, PRODUCTS)))
  for (const c of chainsFrom(f)) for (const id of c.products) assert.ok(has(f, id, c.id) || f[id].open.chains.includes(c.id), `${id} on ${c.name}`)
  assert.doesNotMatch(visible(html), /\$\s?\d/)
  for (const id of ['volume', 'locked', 'fees', 'stack']) { assert.ok(!html.includes(`id="${id}"`), id); assert.ok(!html.includes(`data-goto="${id}"`), `menu row to ${id} without its tile`) }
  for (const m of html.matchAll(/data-goto="([\w-]+)"/g)) assert.ok(html.includes(`id="${m[1]}"`), m[1])
  // the refresh sends the same pieces
  const v = homeView(board(f), PRODUCTS, slim(board(f)))
  assert.equal(v.cards.routerhouse.row, factRow(f.routerhouse))
  assert.equal(v.chains, chainCards(f, PRODUCTS))
  assert.doesNotMatch(text('public/corp/home-v2.js'), /const (LEAD|NOTE) =|Checks live|Swaps live/)
})

test('the strip: the first fact of each card, the same words', () => {
  const f = facts(), t = tapeDoc(board(f), PRODUCTS, NOW).items
  for (const i of t) {
    const a = f[i.id].facts[0]
    assert.deepEqual(i.figure && [i.figure.text, i.figure.label, i.figure.source, i.figure.at], a ? [a.v, a.l, a.src, a.at] : null, i.id)
  }
  assert.doesNotMatch(JSON.stringify(t), /\$/)
})

test('every mark is on the site; an exchange mark is the file RouterHouse lists, byte for byte', () => {
  const marks = read('server/data/exchange-marks.json').marks
  assert.deepEqual(fs.readdirSync(path.join(root, 'public/venues/routed')).sort(), Object.values(marks).map((m) => m.file).sort())
  for (const m of Object.values(marks)) assert.equal(createHash('sha256').update(fs.readFileSync(path.join(root, 'public/venues/routed', m.file))).digest('hex'), m.sha256, m.file)
  const f = facts()
  assert.equal(f.routerhouse.facts[0].data.length, Number(f.routerhouse.facts[0].v), 'an open exchange has no mark yet')
  for (const m of [page(board(f)).matchAll(/src="(\/(?:venues|chains|corp\/marks)\/[^"]+)"/g)].flatMap((x) => [...x])) assert.ok(fs.existsSync(path.join(root, 'public', m[1])), m[1])
})

/* ------------------------------------------------------------------------------------------------- money --- */
const DAY = 86_400_000
const vol = (value, state = 'ok') => ({ id: 'routerhouse', state: 'ok', figures: [{ key: 'volume30d', value, unit: 'usd', state, source: 'https://app.routerhouse.xyz/x' }] })
const OUT = { rhFills: { excludesOwn: true } }

test('money: $10,000 in 30 days, a figure that passed its check, and a feed that says our own activity is left out', () => {
  assert.deepEqual(MONEY, { usd30d: 10_000, days: 7 })
  assert.equal(moneyRead(vol(10_000), OUT), 1)
  assert.equal(moneyRead(vol(9_999.99), OUT), 0)
  assert.equal(moneyRead(vol(1e6, 'held'), OUT), 0)
  for (const r of [{}, { rhFills: {} }, { rhFills: { excludesOwn: 'yes' } }]) assert.equal(moneyRead(vol(1e6), r), 0, 'the feed does not say so: no')
  assert.equal(moneyRead({ ...vol(1e6), state: 'error' }, OUT), null)
  for (const p of PRODUCTS) assert.notEqual(moneyRead({ id: p.id, state: 'ok', figures: vol(1e9).figures }, {}), 1, `${p.id} without the word of its feed`)
})

test('money: seven finished days in a row bring it, seven under the line take it away, a gap starts the row again', () => {
  const T = 20_000, days = (s) => new Map([...s].map((c, i) => [T - s.length + i, c === '.' ? null : Number(c)]).filter(([, v]) => v !== null))
  for (const [s, want] of [['111111', false], ['1111111', true], ['1110111', false], ['111.1111', false], ['1111111000000', true], ['11111110000000', false], ['1111111000100', true], ['', false]]) assert.equal(moneyShown(days(s), T), want, s)
})

test('money on the page: day by day through the real history, on the card, the strip, the tiles and the menu, and gone when the feed fails', () => {
  const store = historyStore({ file: null }) , T0 = Math.floor(NOW / DAY) * DAY + 3600_000
  const at = (d, r = OUT, v = 25_000) => {
    const now = T0 + d * DAY, p = { ...PRODUCTS[0], ...vol(v), readAt: new Date(now).toISOString(), series: Array.from({ length: 30 }, (_, i) => ({ t: `2026-12-${String(i % 30 + 1).padStart(2, '0')}`, v: 800 + i })) }
    const doc = board(facts(), now, { products: [p, ...PRODUCTS.slice(1).map((x) => ({ ...x, figures: [] }))], totals: [{ label: 'Volume', window: '24 h', usd: 900, parts: [{ id: 'routerhouse', usd: 500 }, { id: 'gullycore', usd: 400 }] }] })
    return homeMoney(doc, r, store, now)
  }
  for (let d = 0; d < 7; d++) assert.equal(at(d).money.routerhouse, false, `day ${d + 1}`)
  const doc = at(7)
  assert.equal(doc.money.routerhouse, true)
  assert.equal(doc.facts.routerhouse.facts[0].v, '$25.0K')
  assert.equal(doc.facts.gullycore.facts[0].v, facts().gullycore.facts[0].v, 'only the product that passes')
  const html = page(doc)
  assert.match(html, /id="volume"/); assert.match(html, /data-goto="volume"/)
  assert.equal(doc.homeTiles.volume['24h'].usd, 500, 'the tile adds up only the products that pass')
  assert.equal(tapeDoc(doc, PRODUCTS, T0 + 7 * DAY).items[0].figure.text, '$25.0K')
  // the feed stops saying that our own activity is left out: under the line from that day, and after seven days gone
  for (let d = 8; d < 15; d++) at(d, {})
  assert.equal(at(15, {}).money.routerhouse, false)
  const failed = at(16, OUT); assert.deepEqual(failed.money.routerhouse, false)
})

test('money: a figure held at this read is not shown, whatever the days before said', () => {
  const store = { get: () => Array.from({ length: 10 }, (_, i) => ({ t: new Date((Math.floor(NOW / DAY) - 10 + i) * DAY).toISOString(), v: 1 })), put() {}, save() {} }
  const one = (p) => moneyRule({ products: [p] }, OUT, store, NOW).routerhouse
  assert.deepEqual([one(vol(20_000)), one(vol(null, 'held')), one({ ...vol(20_000), state: 'error' })], [true, false, false])
  assert.equal(withMoney(facts(), board(facts()), {}).routerhouse.facts[0].viz, 'marks')
})

test('the sources panel gets a money figure only from a feed that says it leaves our own activity out', () => {
  const read = (more) => { const d = shapeDoc({ ...structuredClone(FX), venues: { venues: [] }, up: {}, ...more }, NOW); return { d, usd: slim(d).products.flatMap((p) => p.figures.map((f) => `${p.id} ${f.key}`)) } }
  const none = read({ rhFills: { fills: [] } })
  assert.ok(none.d.products.some((p) => p.figures.some((f) => f.unit === 'usd')), 'the board itself keeps its figures')
  assert.deepEqual(none.usd, [])
  const core = structuredClone(FX.core); core.data.excludesOwn = true
  assert.ok(read({ core }).usd.length > 0)
  assert.ok(read({ core }).usd.every((x) => x.startsWith('gullycore ') && x !== 'gullycore fees30d'), 'its word covers its own figures, not the fee indexer, not another product')
  assert.ok(read({ core, fees: { connected: true, complete: true, excludesOwn: true, products: [] } }).usd.includes('gullycore fees30d'))
})

test('the first page after a restart does not wait for the feeds', async () => {
  const real = globalThis.fetch
  globalThis.fetch = () => new Promise(() => {}) // a feed that never answers
  try {
    const { renderCorporate } = await import('../server/corporate.mjs')
    const t = Date.now(), html = await renderCorporate('<title>t</title>', { analytics: false })
    assert.ok(Date.now() - t < 1000)
    assert.match(html, /Not read right now/)
    assert.doesNotMatch(visible(html.split('id="products"')[1].split('</section>')[0]), /\blive\b/i)
  } finally { globalThis.fetch = real }
})

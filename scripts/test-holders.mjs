// Holder Map (server/holders.mjs, holders-card.mjs and the holder alerts in alerts.mjs), offline: every
// upstream (the RPCs, Blockscout, Moralis, Solana) is a stub, so no call leaves the machine.
// Covers balance reconstruction from Transfer logs, clustering, labels, the summary maths, the launch
// forensics, the replay, tiers, the cache, degrading without a key, CSV/card routes and holder alerts.
// Run: npm run test:holders
import { tempDir } from './_temp-dir.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = tempDir('gully-holders-')
Object.assign(process.env, { DATA_DIR: tmp, TRACKER_DATA: path.join(tmp, 'tracker.json'), TRACKER_LOOP: 'off', HOLDER_ALERTS_LOOP: 'off', BLOCKSCOUT_API: 'https://bs.test', BLOCKSCOUT_METADATA_API: 'https://meta.test', MORALIS_API: 'https://moralis.test', GULLY_RPC_4663: 'https://rpc4663.test', GULLY_RPC_56: 'https://rpc56.test', GULLY_RPC_SOLANA: 'https://sol.test', SOLANA_RPC_ONLY_ENV: '1' })
for (const k of ['BLOCKSCOUT_API_KEY', 'MORALIS_API_KEY', 'HOLDER_MAP_GATED', 'JUPITER_FEE_ACCOUNT']) delete process.env[k]

const H = await import('../server/holders.mjs')
const A = await import('../server/alerts.mjs')
const { renderHolderCardSvg, renderHolderStatusCardSvg } = await import('../server/holders-card.mjs')

const TOPIC = H.TRANSFER_TOPIC
const ZERO = '0x' + '0'.repeat(40)
const addr = (n) => '0x' + n.toString(16).padStart(40, '0')
const topic = (a) => '0x' + a.slice(2).padStart(64, '0')
const E18 = 10n ** 18n
const log = (from, to, value, block, tx, i = 0, ts = null) => ({ topics: [TOPIC, topic(from), topic(to)], data: '0x' + value.toString(16), blockNumber: '0x' + block.toString(16), transactionHash: tx, logIndex: '0x' + i.toString(16), ...(ts ? { blockTimestamp: '0x' + ts.toString(16) } : {}) })
const tr = (from, to, value, block, tx = `0x${block}`, i = 0) => ({ from, to, value, block, tx, index: i, ts: null })

/* -------------------------------------------------------------- pure parts --- */

test('decodeTransfer reads indexer and RPC log shapes and rejects other events', () => {
  const t = H.decodeTransfer(log(addr(1), addr(2), 5n * E18, 10, '0xab', 3, 1_700_000_000))
  assert.deepEqual(t, { from: addr(1), to: addr(2), value: 5n * E18, block: 10, tx: '0xab', index: 3, ts: 1_700_000_000 })
  assert.equal(H.decodeTransfer({ ...log(addr(1), addr(2), 1n, 1, '0x1'), topics: ['0x' + '1'.repeat(64), topic(addr(1)), topic(addr(2))] }), null)
  assert.equal(H.decodeTransfer({ topics: [TOPIC, topic(addr(1))], data: '0x1' }), null)
  assert.equal(H.decodeTransfer(log(addr(1), addr(2), 1n, 1, '0x1', 0, 0)).ts, null, 'a zero blockTimestamp is no time')
})

test('reconstructBalances: mints do not debit zero, burns credit it, transfers move balances exactly', () => {
  const b = H.reconstructBalances([tr(ZERO, addr(1), 1000n), tr(addr(1), addr(2), 300n), tr(addr(2), addr(3), 100n), tr(addr(1), ZERO, 50n)])
  assert.equal(b.get(addr(1)), 650n)
  assert.equal(b.get(addr(2)), 200n)
  assert.equal(b.get(addr(3)), 100n)
  assert.equal(b.get(ZERO), 50n, 'burned')
})

test('clusterize: union-find groups connected wallets, drops singletons, ignores unknown ids', () => {
  const g = H.clusterize(['a', 'b', 'c', 'd', 'e'], [['a', 'b'], ['b', 'c'], ['d', 'x']])
  assert.deepEqual(g.map((x) => x.sort()), [['a', 'b', 'c']])
})

test('pctOf and units keep precision with BigInt', () => {
  assert.equal(H.pctOf(1n, 3n), 33.3333)
  assert.equal(H.pctOf(5n, 0n), null)
  assert.equal(H.units(1234567n * 10n ** 15n, 18), 1234.567)
})

/* A launch: the kit mints 1,000,000 to itself and seeds the vault; three wallets buy in the first block of
   trading (bundled), the deployer funds wallet 7 with tokens, wallets 5 and 6 trade with each other. */
const VAULT = addr(0xa0)
const KIT = addr(0xa1)
const DEPLOYER = addr(0xd0)
const TOKEN = addr(0xee)
function launchHistory() {
  const t = []
  t.push(tr(ZERO, KIT, 1_000_000n * E18, 100, '0xseed', 0))
  t.push(tr(KIT, VAULT, 1_000_000n * E18, 100, '0xseed', 1))
  t.push(tr(VAULT, addr(1), 100_000n * E18, 110, '0xb1'))
  t.push(tr(VAULT, addr(2), 80_000n * E18, 110, '0xb2'))
  t.push(tr(VAULT, addr(3), 60_000n * E18, 110, '0xb3'))
  t.push(tr(VAULT, DEPLOYER, 50_000n * E18, 112, '0xb4'))
  t.push(tr(DEPLOYER, addr(7), 20_000n * E18, 113, '0xf1'))
  t.push(tr(VAULT, addr(5), 30_000n * E18, 115, '0xb5'))
  t.push(tr(addr(5), addr(6), 10_000n * E18, 116, '0xt1'))
  t.push(tr(addr(6), addr(5), 1_000n * E18, 117, '0xt2'))
  t.push(tr(addr(3), ZERO, 10_000n * E18, 118, '0xburn'))
  return t
}
const LAUNCH = { creator: DEPLOYER, createdAt: { blockNumber: '100', blockTimestamp: '2026-10-11T08:20:21.000Z' }, legs: [{ lock: { status: 'indexed', locker: addr(0xa2), lockedAt: { blockTimestamp: '2026-10-11T08:20:21.000Z' } } }], launchToken: { symbol: 'TST', decimals: 18 }, totalSupply: { raw: String(1_000_000n * E18) } }
// The launchpad's pool vault and launch kit, as a launchpad module (holders-launchpads.mjs) would label them.
const LABELS = () => {
  const m = H.staticLabels({ chainKey: 'robinhood', token: TOKEN, launch: LAUNCH })
  m.set(VAULT, { kind: 'pool', name: 'Launch pool (vault)' })
  m.set(KIT, { kind: 'deepcore', name: 'Launch kit' })
  return m
}

test('buildMap on a launch: exact shares, labels kept out of clusters, forensics and the plain summary', () => {
  const m = H.buildMap({ chainKey: 'robinhood', token: TOKEN, symbol: 'TST', decimals: 18, kind: 'launch', holders: null, history: { transfers: launchHistory(), complete: true }, labels: LABELS(), supply: 1_000_000n * E18, launch: LAUNCH, funding: { checked: false, recipients: [], reason: 'not checked' }, sources: {}, tier: 'pro' })
  assert.equal(m.state, 'ok')
  const by = Object.fromEntries(m.nodes.map((n) => [n.id, n]))
  assert.equal(by[VAULT].label.kind, 'pool')
  assert.equal(by[VAULT].pct, 68, 'vault keeps 680,000 of 1,000,000')
  assert.equal(by[addr(1)].pct, 10)
  assert.equal(by[addr(3)].pct, 5, '60,000 bought, 10,000 burned')
  assert.equal(by[ZERO].label.kind, 'burn')
  assert.equal(by[DEPLOYER].label.kind, 'deployer')
  // Top 10 wallets (not pools/burn): 100k + 80k + 50k + 30k(=5: 30-10+1=21k) ... computed exactly:
  const wallets = [100_000, 80_000, 50_000, 30_000, 21_000, 20_000, 9_000] // addr1, addr2, addr3, deployer, addr5, addr7, addr6
  assert.equal(m.summary.top10Pct, wallets.reduce((s, v) => s + v, 0) / 10_000)
  // Clusters: {5,6} by trading; {deployer,7} by funding. Infra (vault) never joins.
  const cl = m.clusters.map((c) => c.wallets.slice().sort())
  assert.ok(cl.some((c) => c.length === 2 && c.includes(addr(5)) && c.includes(addr(6))))
  assert.ok(cl.some((c) => c.includes(DEPLOYER) && c.includes(addr(7))))
  assert.ok(!m.clusters.some((c) => c.wallets.includes(VAULT)))
  assert.equal(m.clusters[0].pct, 5, 'deployer 30k + wallet 7 20k = 5%')
  assert.match(m.summary.line, /^Top 10 wallets hold 31%; the largest connected cluster holds 5\.0% across 2 wallets\.$/)
  // Forensics: three wallets bought in block 110, the first block of trading.
  assert.equal(m.forensics.firstTradeBlock, 110)
  assert.equal(m.forensics.bundled.wallets, 3)
  assert.equal(m.forensics.bundled.pct, 23, '100k + 80k + 50k (after the burn)')
  assert.equal(m.forensics.riskLine, '3 wallets bought in the first block of trading and hold 23% now.')
  assert.ok(by[addr(1)].flags.includes('bundled'))
  assert.equal(m.forensics.deployerPct, 3)
  assert.equal(m.forensics.funded.wallets, 1)
  assert.ok(by[addr(7)].flags.includes('funded-by-deployer'))
  assert.equal(m.forensics.liquidity.locked, true)
  assert.ok(m.summary.plain.some((p) => /liquidity lock/.test(p)))
  assert.ok(m.summary.plain.some((p) => /burned/.test(p)))
  assert.ok(m.links.some((l) => l.kind === 'funding'))
  // Replay from every transfer: the last frame equals today's shares.
  assert.equal(m.timeline.basis, 'every transfer since launch')
  assert.equal(m.timeline.frames.length, launchHistory().length)
  assert.deepEqual(m.timeline.frames.at(-1).pcts, m.nodes.slice(0, m.holders.graph).map((n) => n.pct))
})

test('a lone first buyer is not "bundled"', () => {
  const t = [tr(ZERO, KIT, 1000n, 100, '0xs', 0), tr(KIT, VAULT, 1000n, 100, '0xs', 1), tr(VAULT, addr(1), 10n, 200, '0xa'), tr(VAULT, addr(2), 10n, 205, '0xb')]
  const m = H.buildMap({ chainKey: 'robinhood', token: TOKEN, symbol: 'TST', decimals: 0, kind: 'launch', history: { transfers: t, complete: true }, labels: LABELS(), supply: 1000n, launch: LAUNCH, sources: {} })
  assert.equal(m.forensics.bundled.wallets, 0)
  assert.equal(m.forensics.bundled.firstBlockBuyers, 1)
  assert.match(m.forensics.riskLine, /^No bundled buying/)
})

test('free tier: 50 wallets listed, no replay, locked features named; the safety lines stay', () => {
  const holders = Array.from({ length: 80 }, (_, i) => ({ address: addr(i + 1), raw: BigInt(1000 - i) }))
  const free = H.buildMap({ chainKey: 'robinhood', token: TOKEN, symbol: 'X', decimals: 0, kind: 'stock', holders, history: { transfers: [tr(addr(1), addr(2), 1n, 5), tr(addr(2), addr(3), 1n, 6)], complete: false }, labels: new Map(), supply: null, sources: {}, tier: 'free' })
  assert.equal(free.nodes.length, 50)
  assert.equal(free.timeline, null)
  assert.ok(free.locked.includes('replay'))
  assert.equal(free.holders.sharesOf, 'listed holders', 'no supply: shares of the listed holders, and it says so')
  const pro = H.buildMap({ chainKey: 'robinhood', token: TOKEN, symbol: 'X', decimals: 0, kind: 'stock', holders, history: { transfers: [tr(addr(1), addr(2), 1n, 5), tr(addr(2), addr(3), 1n, 6)], complete: false }, labels: new Map(), supply: null, sources: {}, tier: 'pro' })
  assert.equal(pro.nodes.length, 80)
  assert.ok(pro.timeline, 'rolled back over the window')
  assert.equal(pro.timeline.basis, 'rolled back from today over the latest transfers')
  assert.deepEqual(pro.locked, [])
})

test('a rolled-back replay that would go negative is withheld, not drawn wrong', () => {
  // Wallet 1 holds 5 today but the window shows it receiving 10: a transfer before the window is missing.
  const tl = H.buildTimeline({ history: { transfers: [tr(addr(9), addr(1), 10n, 1), tr(addr(9), addr(2), 1n, 2)], complete: false }, balances: new Map([[addr(1), 5n], [addr(2), 1n]]), ids: [addr(1), addr(2)], wallets: [addr(1), addr(2)], total: 100n })
  assert.equal(tl, null)
})

test('stock overlay: value at the real share price, the premium, and what buyers paid against fair', () => {
  const POOL = addr(0xb0)
  const holders = [{ address: addr(1), raw: 10n * E18 }, { address: addr(2), raw: 5n * E18 }]
  const transfers = [{ ...tr(POOL, addr(1), 2n * E18, 50), ts: 1_000 }]
  const m = H.buildMap({ chainKey: 'robinhood', token: TOKEN, symbol: 'NVDA', decimals: 18, kind: 'stock', holders, history: { transfers, complete: false }, labels: new Map([[POOL, { kind: 'pool', name: 'Trading pool' }]]), supply: 100n * E18, fair: { fair: 100, onchain: 102, gapPct: 2, status: 'premium' }, fairHistory: [[990, 1.5, 101.5, 100], [5000, 0, 100, 100]], sources: {} })
  const n1 = m.nodes.find((n) => n.id === addr(1))
  assert.equal(n1.valueAtFairUsd, 1000)
  assert.equal(n1.premiumUsd, 20)
  assert.equal(n1.boughtGapPct, 1.5)
  assert.equal(m.fair.top10PremiumUsd, 30)
  assert.ok(m.summary.plain.some((p) => /premium of about \$30/.test(p)))
  // An untrusted gap never produces a premium figure.
  const u = H.buildMap({ chainKey: 'robinhood', token: TOKEN, symbol: 'NVDA', decimals: 18, kind: 'stock', holders, history: null, labels: new Map(), supply: 100n * E18, fair: { fair: 100, onchain: 140, gapPct: 40, status: 'unverified' }, sources: {} })
  assert.equal(u.nodes[0].premiumUsd, null)
  assert.equal(u.fair.gapPct, null)
})

test('labels: burn, token contract, the launch lock, Gully fee proxies on chains that have them (no partner venue contracts since 2026-11-08)', () => {
  const l = H.staticLabels({ chainKey: 'bsc', token: TOKEN, launch: LAUNCH })
  assert.equal(l.get(ZERO).kind, 'burn')
  assert.equal(l.get('0x000000000000000000000000000000000000dead').kind, 'burn')
  assert.equal(l.get(TOKEN).kind, 'token')
  assert.equal(l.get(VAULT), undefined, 'the partner launchpad’s vault is not a known label any more')
  assert.equal(l.get(addr(0xa2)).kind, 'lock')
  assert.equal(l.get('0x0dfbee143b42b41efc5a6f87bfd1ffc78c2f0ac9').kind, 'gully')
})

/* ------------------------------------------------------- IO with stubs --- */

const calls = []
let blockscoutHolders = null
function stubFetch(url, init = {}) {
  const u = new URL(String(url))
  calls.push(u.host + u.pathname)
  const ok = (body) => Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } }))
  if (u.host === 'rpc4663.test' || u.host === 'rpc56.test') {
    const body = JSON.parse(String(init.body))
    const one = (q) => ({ jsonrpc: '2.0', id: q.id, result: q.method === 'eth_getCode' ? (q.params[0] === VAULT ? '0x6080' : '0x') : q.method === 'eth_blockNumber' ? '0x3e8' : q.method === 'eth_call' ? '0x' + (1000n * E18).toString(16) : q.method === 'eth_getLogs' ? [log(addr(1), addr(2), E18, 990, '0xl1')] : q.method === 'eth_getBlockByNumber' ? { timestamp: '0x6a000000' } : null })
    return ok(Array.isArray(body) ? body.map(one) : one(body))
  }
  if (u.host === 'meta.test') return ok({ addresses: { [addr(4)]: { tags: [{ tagType: 'name', name: 'Binance 8', slug: 'binance-8' }, { tagType: 'generic', slug: 'exchange', name: 'Exchange' }] } } })
  if (u.host === 'bs.test') {
    if (u.pathname.endsWith('/holders')) return ok({ items: blockscoutHolders, next_page_params: null })
    return ok({ holders_count: '1234', total_supply: String(1000n * E18) })
  }
  return Promise.reject(new TypeError(`unexpected fetch ${u.host}`))
}
H.setHoldersFetchForTest(stubFetch)
H.setTrackerForTest(async (chain, ticker) => (ticker === 'NVDA' ? { fair: 100, onchain: 101, gapPct: 1, status: 'in-line', pool: null } : null), () => [])

test('the former partner launchpad is not read (retired 2026-11-08): its launch is any token now, no call leaves for it', async () => {
  H.resetHoldersForTest()
  calls.length = 0
  const m = await H.computeHolderMap('robinhood', TOKEN, 'pro')
  assert.notEqual(m.kind, 'deepcore-launch')
  assert.ok(['unavailable', 'not-found'].includes(m.state), `no archive RPC and no holder key in this test: honest, not a partner-index rebuild (${m.state})`)
  assert.ok(!calls.some((c) => /deepcore|dc\.test/.test(c)), 'nothing was asked of the partner API')
})

test('a token that is neither a launch nor a tracked stock is refused (no upstream hammering)', async () => {
  H.resetHoldersForTest()
  const m = await H.computeHolderMap('robinhood', addr(0x99), 'pro')
  assert.equal(m.state, 'not-found')
})

test('without a key a chain degrades to a plain "coming soon", never an env-var name', async () => {
  H.resetHoldersForTest()
  const noEnv = (m) => assert.ok(!/_KEY|GULLY_RPC|API key|RPC/.test(JSON.stringify(m)), `no env names or jargon: ${m.reason}`)
  const rh = await H.computeHolderMap('robinhood', 'NVDA', 'pro')
  assert.equal(rh.state, 'unavailable')
  assert.equal(rh.comingSoon, true)
  assert.equal(rh.reason, 'Holder history is not available yet on Robinhood Chain.', 'no archive RPC answers and no fallback key: honest, not partial')
  noEnv(rh)
  const bsc = await H.computeHolderMap('bsc', 'AAPL', 'pro')
  assert.equal(bsc.comingSoon, true)
  noEnv(bsc)
  const real = globalThis.fetch
  const rpc = process.env.GULLY_RPC_SOLANA
  globalThis.fetch = async () => new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, error: { code: 429, message: 'Too many requests' } }), { status: 429 })
  try {
    // A private RPC is set but fails: "could not be read just now", not "coming soon".
    const sol = await H.computeHolderMap('solana', 'CRCL', 'pro')
    assert.equal(sol.state, 'unavailable')
    assert.equal(sol.comingSoon, false)
    noEnv(sol)
    delete process.env.GULLY_RPC_SOLANA
    const sol2 = await H.computeHolderMap('solana', 'CRCL', 'pro')
    assert.equal(sol2.comingSoon, true)
    assert.match(sol2.reason, /Holder history is not available yet on Solana/)
    noEnv(sol2)
  } finally {
    globalThis.fetch = real
    process.env.GULLY_RPC_SOLANA = rpc
  }
})

test('holdersAvailable / holdersButtonVisible follow the data keys; the legacy launch kind is never available', () => {
  const rpc = process.env.GULLY_RPC_SOLANA
  try {
    assert.equal(H.holdersAvailable('robinhood'), false)
    assert.equal(H.holdersAvailable('bsc'), false)
    assert.equal(H.holdersAvailable('robinhood', 'deepcore-launch'), false, 'retired kind')
    assert.equal(H.holdersAvailable('bsc', 'deepcore-launch'), false)
    assert.equal(H.holdersAvailable('robinhood', 'token'), false, 'any token follows the stock sources')
    assert.equal(H.holdersAvailable('mars'), false)
    assert.equal(H.holdersAvailable('4663'), false, 'chain ids work too')
    assert.equal(H.holdersButtonVisible('robinhood', 'NVDA'), false, 'stock card: hidden without the key')
    assert.equal(H.holdersButtonVisible('robinhood', TOKEN), false, 'any token: hidden without a source too')
    process.env.BLOCKSCOUT_API_KEY = 'k'
    process.env.MORALIS_API_KEY = 'k'
    assert.equal(H.holdersAvailable('robinhood'), true)
    assert.equal(H.holdersAvailable('bsc'), true)
    assert.equal(H.holdersButtonVisible('robinhood', 'NVDA'), true)
    delete process.env.GULLY_RPC_SOLANA
    assert.equal(H.holdersAvailable('solana'), false)
    process.env.GULLY_RPC_SOLANA = 'https://sol.test'
    assert.equal(H.holdersAvailable('solana'), true)
    const health = H.holdersSourceHealth()
    const rh = health.find((h) => h.chain === 'robinhood')
    assert.equal(rh.fallbackEnv, 'BLOCKSCOUT_API_KEY')
    assert.equal(rh.env, 'GULLY_RPC_4663')
    assert.equal(rh.active, 'blockscout', 'no archive RPC answering: the fallback is the active source')
    assert.equal(rh.label, 'Blockscout (fallback)')
  } finally {
    delete process.env.BLOCKSCOUT_API_KEY
    delete process.env.MORALIS_API_KEY
    process.env.GULLY_RPC_SOLANA = rpc
  }
})

test('card.png for a chain with no data yet is a branded PNG, never JSON', async () => {
  H.resetHoldersForTest()
  const r = fakeRes()
  await H.handleHolders({ method: 'GET', url: '/api/holders/robinhood/NVDA/card.png', headers: { 'x-forwarded-for': '198.51.100.9' }, socket: { remoteAddress: '198.51.100.9' } }, r, new URL('http://x/api/holders/robinhood/NVDA/card.png'), null)
  assert.equal(r.out.status, 200)
  assert.equal(r.out.headers['Content-Type'], 'image/png')
  assert.deepEqual([...r.out.body.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47])
  const svg = renderHolderStatusCardSvg({ state: 'unavailable', comingSoon: true, chain: { name: 'Robinhood Chain' }, token: { symbol: 'NVDA' } })
  assert.match(svg, /MAP COMING SOON/)
  assert.match(svg, /NVDA/)
})

test('card.jpg is a real JPEG of the same card (Telegram inline photos must be JPEG)', async () => {
  H.resetHoldersForTest()
  const r = fakeRes()
  await H.handleHolders({ method: 'GET', url: '/api/holders/robinhood/NVDA/card.jpg', headers: { 'x-forwarded-for': '198.51.100.9' }, socket: { remoteAddress: '198.51.100.9' } }, r, new URL('http://x/api/holders/robinhood/NVDA/card.jpg'), null)
  assert.equal(r.out.status, 200)
  assert.equal(r.out.headers['Content-Type'], 'image/jpeg')
  const b = r.out.body
  assert.deepEqual([...b.subarray(0, 3)], [0xff, 0xd8, 0xff])
  assert.deepEqual([...b.subarray(b.length - 2)], [0xff, 0xd9])
  const sof = b.indexOf(Buffer.from([0xff, 0xc0]))
  assert.equal(b.readUInt16BE(sof + 5), 630)
  assert.equal(b.readUInt16BE(sof + 7), 1200)
  assert.ok(b.length > 5000 && b.length < 400_000, `size ${b.length}`)
})

test('with a Blockscout key: top holders, exchange tags, recent-transfer links and the fair overlay', async () => {
  H.resetHoldersForTest()
  process.env.BLOCKSCOUT_API_KEY = 'proapi_test'
  blockscoutHolders = [{ address: { hash: addr(1), is_contract: false }, value: String(600n * E18) }, { address: { hash: addr(4), is_contract: false }, value: String(300n * E18) }, { address: { hash: addr(2), is_contract: false }, value: String(100n * E18) }]
  try {
    const m = await H.computeHolderMap('robinhood', 'NVDA', 'pro')
    assert.equal(m.state, 'ok')
    assert.equal(m.holders.count, 1234, JSON.stringify({ n: m.nodes.length, s: m.sources }))
    assert.equal(m.nodes[1]?.label?.kind, 'exchange', JSON.stringify(m.nodes.map((n) => [n.short, n.pct, n.label])))
    assert.match(m.sources.links, /latest 1 transfers/)
    assert.equal(m.links.length, 1, 'wallets 1 and 2 traded in the window')
    assert.equal(m.clusters[0].count, 2)
    assert.equal(m.nodes[0].valueAtFairUsd, 60000)
    assert.ok(!calls.some((c) => c.includes('apikey')), 'the key never appears in a logged path')
  } finally {
    delete process.env.BLOCKSCOUT_API_KEY
  }
})

/** The launch map of TOKEN as the Holder Map builds it from a complete history, seeded into the cache per tier. */
const seedLaunch = (tiers = ['free', 'pro']) => {
  for (const tier of tiers) H.seedHolderMapForTest('robinhood', TOKEN, H.buildMap({ chainKey: 'robinhood', token: TOKEN, symbol: 'TST', decimals: 18, kind: 'launch', history: { transfers: launchHistory(), complete: true, fromBlock: 100, toBlock: 200 }, labels: LABELS(), supply: 1_000_000n * E18, launch: LAUNCH, sources: {}, tier }), [tier])
}

test('stale while revalidate: an expired good map answers at once and is re-read behind the visitor (a cold build took 42 s)', async () => {
  H.resetHoldersForTest()
  const good = H.buildMap({ chainKey: 'robinhood', token: TOKEN, symbol: 'TST', decimals: 18, kind: 'launch', history: { transfers: launchHistory(), complete: true, fromBlock: 100, toBlock: 200 }, labels: LABELS(), supply: 1_000_000n * E18, launch: LAUNCH, sources: {}, tier: 'free' })
  H.seedHolderMapForTest('robinhood', TOKEN, good, ['free'], H.cacheMs() + 60_000)
  const t0 = Date.now()
  const r = await H.readHolderMap('robinhood', TOKEN, { tier: 'free' })
  assert.equal(r.state, 'ok')
  assert.equal(r.stale, true, 'marked stale')
  assert.ok(Date.now() - t0 < 500, 'answered without waiting for a rebuild')
  // A map older than the stale window is not served as if it were current: the read waits for a rebuild.
  H.resetHoldersForTest()
  H.seedHolderMapForTest('robinhood', TOKEN, good, ['free'], 7 * 3_600_000)
  const old = await H.readHolderMap('robinhood', TOKEN, { tier: 'free' })
  assert.notEqual(old.stale, true)
  H.resetHoldersForTest()
})

test('cache: a second read within the window makes no upstream call; tiers are cached apart', async () => {
  H.resetHoldersForTest()
  process.env.BLOCKSCOUT_API_KEY = 'proapi_test'
  try {
    const a = await H.readHolderMap('robinhood', 'NVDA', { tier: 'pro' })
    assert.equal(a.state, 'ok')
    const n = calls.length
    const b = await H.readHolderMap('robinhood', 'nvda', { tier: 'pro' })
    assert.equal(calls.length, n)
    assert.equal(b.cached, true)
    assert.equal(a.asOf, b.asOf)
    assert.ok(H.cacheMs() >= 300_000)
    const f = await H.readHolderMap('robinhood', 'NVDA', { tier: 'free' })
    assert.ok(calls.length > n)
    assert.equal(f.tier, 'free')
  } finally {
    delete process.env.BLOCKSCOUT_API_KEY
  }
})

test('per-IP budget: builds beyond the limit answer busy, cached answers stay free', async () => {
  H.resetHoldersForTest()
  // Listed tokens (tracked stocks): 12 new builds a minute per IP.
  const tickers = JSON.parse(fs.readFileSync(new URL('../server/data/robinhood-stocks.json', import.meta.url), 'utf8')).stocks.slice(0, 14).map((s) => s.ticker)
  let busy = 0
  for (const t of tickers) {
    const r = await H.readHolderMap('robinhood', t, { ip: '203.0.113.9', tier: 'free' })
    if (r.state === 'busy') busy++
  }
  assert.equal(busy, 2)
  const again = await H.readHolderMap('robinhood', tickers[0], { ip: '203.0.113.9', tier: 'free' })
  assert.equal(again.cached, true, 'a cached answer is free even when the budget is spent')
})

/* --------------------------------------------------------------- routes --- */

function fakeRes() {
  const out = { status: 0, headers: {}, body: null }
  return {
    out,
    writeHead(s, h = {}) {
      out.status = s
      Object.assign(out.headers, h)
    },
    setHeader(k, v) {
      out.headers[k] = v
    },
    end(b) {
      out.body = b
    },
  }
}
const req = (p) => ({ method: 'GET', url: p, headers: { 'x-forwarded-for': '198.51.100.1' }, socket: { remoteAddress: '198.51.100.1' } })

test('routes: JSON with features, CSV gated by the switch, a PNG share card, bad input refused', async () => {
  H.resetHoldersForTest()
  seedLaunch()
  let r = fakeRes()
  await H.handleHolders(req(`/api/holders/robinhood/${TOKEN}`), r, new URL(`http://x/api/holders/robinhood/${TOKEN}`), { plan: 'anonymous' })
  assert.equal(r.out.status, 200)
  const body = JSON.parse(r.out.body)
  assert.equal(body.features.replay, true, 'switch off: everyone gets the Pro view')
  assert.equal(body.features.gated, false)
  r = fakeRes()
  await H.handleHolders(req(`/api/holders/robinhood/${TOKEN}.csv`), r, new URL(`http://x/api/holders/robinhood/${TOKEN}.csv`), { plan: 'anonymous' })
  assert.equal(r.out.status, 200)
  assert.match(String(r.out.body), /^rank,address,label,balance,percent_of_supply,cluster,flags\n1,0x/)
  process.env.HOLDER_MAP_GATED = '1'
  try {
    r = fakeRes()
    await H.handleHolders(req(`/api/holders/robinhood/${TOKEN}.csv`), r, new URL(`http://x/api/holders/robinhood/${TOKEN}.csv`), { plan: 'anonymous' })
    assert.equal(r.out.status, 403)
    r = fakeRes()
    await H.handleHolders(req(`/api/holders/robinhood/${TOKEN}`), r, new URL(`http://x/api/holders/robinhood/${TOKEN}`), { plan: 'anonymous' })
    const g = JSON.parse(r.out.body)
    assert.equal(g.tier, 'free')
    assert.equal(g.timeline, null)
    assert.ok(g.forensics.riskLine, 'the safety warning is never gated')
    r = fakeRes()
    await H.handleHolders(req(`/api/holders/robinhood/${TOKEN}`), r, new URL(`http://x/api/holders/robinhood/${TOKEN}`), { plan: 'pro' })
    assert.equal(JSON.parse(r.out.body).tier, 'pro')
  } finally {
    delete process.env.HOLDER_MAP_GATED
  }
  r = fakeRes()
  await H.handleHolders(req(`/api/holders/robinhood/${TOKEN}/card.png`), r, new URL(`http://x/api/holders/robinhood/${TOKEN}/card.png`), null)
  assert.equal(r.out.status, 200)
  assert.equal(r.out.headers['Content-Type'], 'image/png')
  assert.deepEqual([...r.out.body.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47])
  r = fakeRes()
  await H.handleHolders(req('/api/holders/robinhood/nothex'), r, new URL('http://x/api/holders/robinhood/nothex'), null)
  assert.equal(r.out.status, 400)
  r = fakeRes()
  await H.handleHolders(req(`/api/holders/mars/${TOKEN}`), r, new URL(`http://x/api/holders/mars/${TOKEN}`), null)
  assert.equal(r.out.status, 404)
})

test('the share card states the map’s own figures', async () => {
  H.resetHoldersForTest()
  seedLaunch()
  const m = await H.readHolderMap('robinhood', TOKEN, { tier: 'free' })
  const svg = renderHolderCardSvg(m)
  assert.match(svg, /HOLDER MAP/)
  assert.match(svg, /TST/)
  assert.ok(svg.includes('>68%<'), 'the vault bubble carries its share')
  assert.ok(svg.includes('wallets bought'), 'the risk line is set in words')
})

/* --------------------------------------------------------- holder alerts --- */

test('holder alerts: fire on reaching the line, re-arm below it, fire on a fall from the high, respect the cooldown', () => {
  const alert = { id: 'h1', condition: { type: 'holders', chain: 'robinhood', token: TOKEN, symbol: 'TST', metric: 'cluster', above: 20, dropPts: 5 }, disarmed: {}, lastFiredAt: null }
  const map = (pct) => ({ state: 'ok', token: { address: TOKEN, symbol: 'TST' }, asOf: new Date().toISOString(), summary: { top10Pct: 50, largestCluster: pct === null ? null : { pct, wallets: 4 } } })
  let t = 0
  assert.equal(A.stepHolderAlert(alert, map(10), (t += 3_600_000)), null)
  const e1 = A.stepHolderAlert(alert, map(22), (t += 3_600_000))
  assert.equal(e1.reason, 'above')
  assert.equal(e1.pct, 22)
  assert.equal(e1.previousPct, 10)
  alert.lastFiredAt = new Date(t).toISOString()
  assert.equal(A.stepHolderAlert(alert, map(23), (t += 3_600_000)), null, 'stays disarmed while above')
  // A sale: from a high of 23 to 17 is a fall of 6 points (and below the line re-arms "above").
  const e2 = A.stepHolderAlert(alert, map(17), (t += 3_600_000))
  assert.equal(e2.reason, 'drop')
  assert.equal(e2.previousPct, 23)
  alert.lastFiredAt = new Date(t).toISOString()
  assert.equal(A.stepHolderAlert(alert, map(25), t + 60_000), null, 'inside the cooldown nothing fires')
  assert.equal(A.stepHolderAlert(alert, map(25), (t += 3_600_000)).reason, 'above', 're-armed after dipping below')
  // No cluster at all reads as 0%; an unreadable map says nothing.
  assert.equal(A.holderMetric({ metric: 'cluster' }, map(null)), 0)
  assert.equal(A.holderMetric({ metric: 'cluster' }, { state: 'unavailable' }), null)
})

test('holder alerts end to end: created through the alerts API, evaluated from the map, delivered with the event', async () => {
  const { Readable } = await import('node:stream')
  const http = await import('node:http')
  process.env.GULLY_ALLOW_LOOPBACK_WEBHOOKS = '1'
  const got = []
  const srv = http.createServer((q, s) => {
    let b = ''
    q.on('data', (c) => (b += c))
    q.on('end', () => {
      got.push(JSON.parse(b))
      s.end('ok')
    })
  })
  await new Promise((r) => srv.listen(0, '127.0.0.1', r))
  const hook = `http://127.0.0.1:${srv.address().port}/hook`
  const owner = '0x' + 'ab'.repeat(20)
  const post = async (body) => {
    const rq = Readable.from([JSON.stringify(body)])
    Object.assign(rq, { method: 'POST', headers: {} })
    const r = fakeRes()
    await A.handleAlerts(rq, r, new URL('http://x/api/developer/alerts'), owner)
    return { status: r.out.status, body: JSON.parse(r.out.body) }
  }
  try {
    assert.equal((await post({ condition: { type: 'holders', chain: 'robinhood', token: TOKEN }, webhookUrl: hook })).status, 400, 'a line or a fall is required')
    assert.equal((await post({ condition: { type: 'holders', chain: 'mars', token: TOKEN, above: 20 }, webhookUrl: hook })).status, 400)
    const ok = await post({ condition: { type: 'holders', chain: 'robinhood', token: TOKEN, symbol: 'TST', metric: 'cluster', above: 20 }, webhookUrl: hook })
    assert.equal(ok.status, 201, JSON.stringify(ok.body))
    assert.equal(ok.body.alert.kind, 'holders')
    A.setHolderMapReaderForTest(async () => ({ state: 'ok', token: { address: TOKEN, symbol: 'TST' }, asOf: new Date().toISOString(), summary: { top10Pct: 60, largestCluster: { pct: 25, wallets: 6 } } }))
    const out = await A.evaluateHolderAlerts()
    assert.equal(out.length, 1)
    assert.equal(got.length, 1)
    assert.equal(got[0].alert.kind, 'holders')
    assert.equal(got[0].events[0].kind, 'holders.alert')
    assert.equal(got[0].events[0].pct, 25)
    assert.equal(got[0].events[0].pageUrl, `https://gullylabs.xyz/holders/robinhood/${TOKEN}`)
    assert.equal((await A.evaluateHolderAlerts()).length, 0, 'fired once; waits to re-arm')
  } finally {
    A.setHolderMapReaderForTest(null)
    srv.close()
  }
})

/* -------------------------------------------------------------- intel --- */

const I = await import('../server/holders-intel.mjs')

test('Launch Health: each part from the map, weights shown, unknown parts left out of the score', () => {
  const m = H.buildMap({ chainKey: 'robinhood', token: TOKEN, symbol: 'TST', decimals: 18, kind: 'launch', history: { transfers: launchHistory(), complete: true }, labels: LABELS(), supply: 1_000_000n * E18, launch: LAUNCH, sources: {} })
  m.deployerHistory = { checked: true, total: 0, serial: false, launches: [] }
  const h = I.launchHealth(m)
  const part = Object.fromEntries(h.parts.map((p) => [p.id, p]))
  assert.equal(part.liquidity.points, 20)
  assert.equal(part.bundle.points, Math.round(20 * (1 - 23 / 30)), 'bundled hold 23%')
  assert.equal(part.deployer.points, Math.round(20 * (1 - 5 / 20)), 'deployer 3% + funded wallet 2%')
  assert.equal(part.top10.points, Math.round(15 * (1 - 11 / 60)), 'top 10 hold 31%')
  assert.equal(part.snipers.value, '4', 'wallets 1-3 and the deployer bought in blocks 110 to 114')
  assert.equal(part.snipers.points, Math.round(10 * (1 - 4 / 10)))
  assert.equal(part.record.points, null, 'a first launch is no record either way')
  assert.equal(h.counted, 85)
  const sum = h.parts.filter((p) => p.points !== null).reduce((s, p) => s + p.points, 0)
  assert.equal(h.score, Math.round((100 * sum) / 85))
  assert.deepEqual(part.bundle.wallets.sort(), [addr(1), addr(2), addr(3)].sort(), 'tapping a part highlights its wallets')
  assert.ok(part.deployer.wallets.includes(DEPLOYER) && part.deployer.wallets.includes(addr(7)))
  // A deployer who pulled liquidity before loses the record points.
  m.deployerHistory = { checked: true, total: 1, serial: false, launches: [{ outcome: 'liquidity-pulled' }] }
  assert.equal(I.launchHealth(m).parts.find((p) => p.id === 'record').points, 0)
})

test('hidden links: a plain wallet joining two groups is drawn as "via"; contracts and hubs are not', () => {
  const X = addr(0x77)
  const C = addr(0x78)
  const holders = [1, 2, 3, 4].map((i) => ({ address: addr(i), raw: BigInt(100 - i) }))
  const t = [tr(addr(1), X, 5n, 1), tr(X, addr(3), 5n, 2), tr(addr(2), C, 1n, 3), tr(C, addr(4), 1n, 4)]
  const m = H.buildMap({ chainKey: 'robinhood', token: TOKEN, symbol: 'X', decimals: 0, kind: 'stock', holders, history: { transfers: t, complete: false }, labels: new Map(), supply: 1000n, sources: {}, codeOf: new Map([[X, false], [C, true]]) })
  assert.equal(m.hidden.length, 1)
  assert.equal(m.hidden[0].via, X)
  assert.deepEqual(m.hidden[0].connects.sort(), [addr(1), addr(3)].sort())
  assert.equal(m.links.filter((l) => l.kind === 'via').length, 2)
  assert.equal(m.clusters.length, 0, 'a hidden link does not merge clusters')
  // A wallet whose code was not checked is never drawn.
  const u = H.buildMap({ chainKey: 'robinhood', token: TOKEN, symbol: 'X', decimals: 0, kind: 'stock', holders, history: { transfers: t, complete: false }, labels: new Map(), supply: 1000n, sources: {} })
  assert.equal(u.hidden.length, 0)
})

test('search resolves $tickers across chains and addresses to stocks', async () => {
  const r = await I.resolveHolders('$nvda')
  assert.ok(r.matches.some((x) => x.chain === 'robinhood' && x.path === '/holders/robinhood/NVDA'))
  const a = await I.resolveHolders('0xd0601CE157Db5bdC3162BbaC2a2C8aF5320D9EEC')
  assert.deepEqual(a.matches.map((x) => x.token), ['NVDA'])
  assert.deepEqual((await I.resolveHolders('not a token!')).matches, [])
})

test('most scanned today: one count per visitor per token per day', () => {
  I.resetScansForTest()
  I.recordScan('robinhood', TOKEN, 'TST', 'deepcore-launch', '198.51.100.1')
  I.recordScan('robinhood', TOKEN, 'TST', 'deepcore-launch', '198.51.100.1')
  I.recordScan('robinhood', TOKEN, 'TST', 'deepcore-launch', '198.51.100.2')
  I.recordScan('bsc', 'AAPL', 'AAPL', 'stock', '198.51.100.1')
  const t = I.topScans(5)
  assert.deepEqual(t.items.map((x) => [x.symbol, x.scans]), [['TST', 2], ['AAPL', 1]])
})

/** The RPC stub with eth_getLogs answering the launch's own transfers (the live reads). */
const withLaunchLogs = async (fn) => {
  H.setHoldersFetchForTest((url, init = {}) => {
    const u = new URL(String(url))
    if (u.host === 'rpc4663.test') {
      const body = JSON.parse(String(init.body))
      const logs = launchHistory().map((x, i) => log(x.from, x.to, x.value, x.block, x.tx, i))
      const one = (q) => (q.method === 'eth_getLogs' ? { jsonrpc: '2.0', id: q.id, result: logs } : q.method === 'eth_blockNumber' ? { jsonrpc: '2.0', id: q.id, result: '0x3e8' } : null)
      const ans = Array.isArray(body) ? body.map(one) : one(body)
      if (ans && (!Array.isArray(ans) || ans.every(Boolean))) return Promise.resolve(new Response(JSON.stringify(ans), { status: 200, headers: { 'content-type': 'application/json' } }))
    }
    return stubFetch(url, init)
  })
  try {
    return await fn()
  } finally {
    H.setHoldersFetchForTest(stubFetch)
  }
}

test('live: new transfers since the cursor move the mapped shares', async () => {
  H.resetHoldersForTest()
  seedLaunch()
  const m = await H.readHolderMap('robinhood', TOKEN, { tier: 'free' })
  assert.equal(m.live.supported, true)
  const live = await withLaunchLogs(() => I.readLive('robinhood', TOKEN, 150))
  assert.equal(live.state, 'ok', live.reason)
  // The stub answers every transfer again; shares move by the net of those transfers for mapped wallets.
  assert.ok(live.transfers.length > 0)
  assert.equal(typeof live.cursor, 'number')
})

test('Cluster Watch: "sells X% of its holding" fires on a relative fall; deployer metric reads the deployer share', () => {
  const alert = { id: 'h2', condition: { type: 'holders', chain: 'robinhood', token: TOKEN, metric: 'deployer', above: null, dropPts: null, sellPct: 30 }, disarmed: {}, lastFiredAt: null }
  const map = (pct) => ({ state: 'ok', token: { address: TOKEN, symbol: 'TST' }, summary: { top10Pct: 50, largestCluster: null }, forensics: { deployerPct: pct } })
  assert.equal(A.stepHolderAlert(alert, map(10), 3_600_000), null)
  assert.equal(A.stepHolderAlert(alert, map(8), 7_200_000), null, 'sold 20%: below the line')
  const e = A.stepHolderAlert(alert, map(6.5), 10_800_000)
  assert.equal(e.reason, 'drop')
  assert.equal(e.soldPct, 35)
  assert.equal(A.holderMetric({ metric: 'deployer' }, { state: 'ok', summary: {}, forensics: null }), null, 'no deployer on a stock')
})

/* ------------------------------------------------- recent flows (motion) --- */

test('recentFlows: the latest transfers as buys, sells, transfers, mints and burns, oldest first, never invented', () => {
  const t = [...launchHistory(), tr(addr(2), VAULT, 5_000n * E18, 120, '0xs1')]
  const m = H.buildMap({ chainKey: 'robinhood', token: TOKEN, symbol: 'TST', decimals: 18, kind: 'launch', history: { transfers: t, complete: true }, labels: LABELS(), supply: 1_000_000n * E18, launch: LAUNCH, sources: {}, tier: 'free' })
  assert.ok(Array.isArray(m.recentFlows), 'free maps carry them too: they are the public transfers the map was built from')
  assert.equal(m.recentFlows.length, t.length, 'fewer transfers than the cap: all of them')
  const f = m.recentFlows
  assert.deepEqual(
    f.map((x) => x.side),
    ['mint', 'transfer', 'buy', 'buy', 'buy', 'buy', 'transfer', 'buy', 'transfer', 'transfer', 'burn', 'sell'],
  )
  const sell = f.at(-1)
  assert.equal(sell.from, addr(2))
  assert.equal(sell.to, VAULT)
  assert.equal(sell.units, 5000)
  assert.equal(sell.pct, 0.5)
  assert.equal(sell.block, 120)
  assert.equal(sell.tx, '0xs1')
  assert.equal(sell.at, null, 'no time in the log and none read: null, not a guess')
  // Capped to the latest RECENT_FLOWS, still oldest first.
  const many = Array.from({ length: H.RECENT_FLOWS + 10 }, (_, i) => tr(VAULT, addr(1 + (i % 5)), E18, 200 + i, `0xm${i}`))
  const m2 = H.buildMap({ chainKey: 'robinhood', token: TOKEN, symbol: 'TST', decimals: 18, kind: 'launch', history: { transfers: [...launchHistory(), ...many], complete: true }, labels: LABELS(), supply: 1_000_000n * E18, launch: LAUNCH, sources: {} })
  assert.equal(m2.recentFlows.length, H.RECENT_FLOWS)
  assert.equal(m2.recentFlows.at(-1).block, 200 + H.RECENT_FLOWS + 9)
  assert.ok(m2.recentFlows.every((x, i, a) => i === 0 || a[i - 1].block <= x.block))
  // Block times read for the replay are used when the log has none.
  const m3 = H.buildMap({ chainKey: 'robinhood', token: TOKEN, symbol: 'TST', decimals: 18, kind: 'launch', history: { transfers: t, complete: true }, labels: LABELS(), supply: 1_000_000n * E18, launch: LAUNCH, sources: {}, times: new Map([[120, 1_760_000_000]]) })
  assert.equal(m3.recentFlows.at(-1).at, new Date(1_760_000_000_000).toISOString())
  // No history read: no flows (an empty list, not a made-up one).
  const m4 = H.buildMap({ chainKey: 'robinhood', token: TOKEN, symbol: 'X', decimals: 0, kind: 'stock', holders: [{ address: addr(1), raw: 10n }], history: null, labels: new Map(), supply: 10n, sources: {} })
  assert.deepEqual(m4.recentFlows, [])
})

test('flowSide: pool out is a buy, pool in is a sell, zero is a mint, burn addresses burn', () => {
  const L = new Map([[VAULT, { kind: 'pool' }], [ZERO, { kind: 'burn' }]])
  const of = (a) => L.get(a)
  assert.equal(H.flowSide(VAULT, addr(1), of), 'buy')
  assert.equal(H.flowSide(addr(1), VAULT, of), 'sell')
  assert.equal(H.flowSide(ZERO, addr(1), of), 'mint')
  assert.equal(H.flowSide(addr(1), ZERO, of), 'burn')
  assert.equal(H.flowSide(addr(1), '0x000000000000000000000000000000000000dead', of), 'burn')
  assert.equal(H.flowSide(addr(1), addr(2), of), 'transfer')
})

test('live: each new transfer says buy or sell, with whole units, and the moved top 10', async () => {
  H.resetHoldersForTest()
  seedLaunch()
  await H.readHolderMap('robinhood', TOKEN, { tier: 'free' })
  const live = await withLaunchLogs(() => I.readLive('robinhood', TOKEN, 150))
  assert.equal(live.state, 'ok', live.reason)
  for (const t of live.transfers) {
    assert.ok(['buy', 'sell', 'transfer', 'mint', 'burn'].includes(t.side), t.side)
    assert.equal(typeof t.units, 'number')
  }
  assert.ok(live.transfers.some((t) => t.side === 'buy' && t.from === VAULT), 'the vault paying out is a buy')
  assert.equal(typeof live.top10Pct, 'number')
})

test('launch feed preview: the biggest bubbles and the latest flows of a cached map, nothing built for it', () => {
  const m = H.buildMap({ chainKey: 'robinhood', token: TOKEN, symbol: 'TST', decimals: 18, kind: 'launch', history: { transfers: launchHistory(), complete: true }, labels: LABELS(), supply: 1_000_000n * E18, launch: LAUNCH, sources: {} })
  const p = I.mapPreview(m)
  assert.ok(p.nodes.length > 0 && p.nodes.length <= I.PREVIEW_NODES)
  assert.equal(p.nodes[0].k, 'pool')
  assert.equal(p.nodes[0].p, 68)
  assert.ok(p.nodes.some((n) => n.k === 'deployer'))
  assert.ok(p.nodes.some((n) => n.k === 'burn'))
  assert.ok(p.flows.length > 0 && p.flows.length <= 8)
  assert.ok(p.flows.every((f) => Number.isInteger(f.f) && Number.isInteger(f.t) && typeof f.s === 'string'))
  assert.ok(p.flows.some((f) => f.s === 'buy' && f.f === 0), 'buys flow out of the pool (node 0)')
})

/* ------------------------------------------- our own Transfer-log index (stocks) --- */

const L = await import('../server/holders-logs.mjs')
const SIM_HEAD = 100_000
const SIM_DEPLOY = 40_000
/** A chain with one token: minted at its deploy block, then a transfer every 50 blocks among seven wallets. */
function simLogs(token) {
  const out = [{ ...log(ZERO, addr(1), 1_000_000n * E18, SIM_DEPLOY, '0xmint'), address: token }]
  for (let b = SIM_DEPLOY + 50, i = 0; b < SIM_HEAD; b += 50, i++) out.push({ ...log(addr(1 + (i % 7)), addr(1 + ((i + 3) % 7)), E18, b, `0xs${i}`), address: token })
  return out
}
/**
 * Two RPCs: arch.test serves history but refuses ranges over 20,000 blocks or answers over 300 logs;
 * pub.test refuses anything older than 10,000 blocks ("Archive requests require a personal token").
 */
function simRpc(token, ranges) {
  const logs = simLogs(token)
  const err = (q, message) => ({ jsonrpc: '2.0', id: q.id, error: { code: -32000, message } })
  const num = (h) => (h === 'latest' ? SIM_HEAD : Number(BigInt(h)))
  return (host, q) => {
    const archiveOk = host === 'arch.test'
    if (q.method === 'eth_blockNumber') return { jsonrpc: '2.0', id: q.id, result: '0x' + SIM_HEAD.toString(16) }
    if (q.method === 'eth_getBalance') return !archiveOk && num(q.params[1]) < SIM_HEAD - 10_000 ? err(q, 'Archive requests require a personal token') : { jsonrpc: '2.0', id: q.id, result: '0x0' }
    if (q.method === 'eth_getCode') return { jsonrpc: '2.0', id: q.id, result: String(q.params[0]).toLowerCase() === token && num(q.params[1] ?? 'latest') >= SIM_DEPLOY ? '0x6080' : '0x' }
    if (q.method === 'eth_call') {
      const data = String(q.params[0].data)
      const str = (t) => '0x' + '20'.padStart(64, '0') + t.length.toString(16).padStart(64, '0') + Buffer.from(t).toString('hex').padEnd(64, '0')
      const result = data === '0x313ce567' ? '0x' + (18).toString(16).padStart(64, '0') : data === '0x95d89b41' ? str('GEN') : data === '0x06fdde03' ? str('Generic Token') : '0x' + (1_000_000n * E18).toString(16)
      return { jsonrpc: '2.0', id: q.id, result }
    }
    if (q.method === 'eth_getLogs') {
      const f = q.params[0]
      const from = num(f.fromBlock)
      const to = num(f.toBlock)
      if (!archiveOk && from < SIM_HEAD - 10_000) return err(q, 'Archive requests require a personal token')
      if (to - from + 1 > 20_000) return err(q, 'block range is too large')
      const hit = String(f.address ?? '').toLowerCase() === token ? logs.filter((l) => Number(BigInt(l.blockNumber)) >= from && Number(BigInt(l.blockNumber)) <= to) : []
      if (hit.length > 300) return err(q, 'query returned more than 300 results')
      if (String(f.address ?? '').toLowerCase() === token) ranges.push([host, from, to])
      return { jsonrpc: '2.0', id: q.id, result: hit }
    }
    if (q.method === 'eth_getBlockByNumber') return { jsonrpc: '2.0', id: q.id, result: { timestamp: '0x6a000000' } }
    return { jsonrpc: '2.0', id: q.id, result: null }
  }
}
async function withSim(urls, fn, over = {}, tokenIn = null) {
  const token = tokenIn ?? H.findStock('robinhood', 'NVDA').token.toLowerCase()
  const ranges = []
  const sim = simRpc(token, ranges)
  const prevEnv = process.env.GULLY_RPC_4663
  process.env.GULLY_RPC_4663 = urls.map((h) => `https://${h}`).join(',')
  H.setHoldersFetchForTest((url, init = {}) => {
    const u = new URL(String(url))
    if (u.host === 'arch.test' || u.host === 'pub.test') {
      const body = JSON.parse(String(init.body))
      const out = Array.isArray(body) ? body.map((q) => sim(u.host, q)) : sim(u.host, body)
      return Promise.resolve(new Response(JSON.stringify(out), { status: 200, headers: { 'content-type': 'application/json' } }))
    }
    // The chain's public default RPCs: down in this test.
    if (!['bs.test', 'meta.test', 'moralis.test', 'sol.test'].includes(u.host)) return Promise.resolve(new Response('down', { status: 503 }))
    return stubFetch(url, init)
  })
  H.resetHoldersForTest()
  L.resetLogsForTest({ dir: fs.mkdtempSync(path.join(tmp, 'logs-')), noBackground: true, cap: 200_000, sessionCalls: 40, sessionMs: 15_000, startWindow: 5_000, ...over })
  try {
    return await fn({ token, ranges })
  } finally {
    process.env.GULLY_RPC_4663 = prevEnv
    H.setHoldersFetchForTest(stubFetch)
    L.resetLogsForTest({ dir: null, noBackground: false, cap: 200_000, sessionCalls: 40 })
    H.resetHoldersForTest()
  }
}

test('own log index: only RPCs that serve old ranges count as archive', async () => {
  await withSim(['pub.test', 'arch.test'], async () => {
    assert.deepEqual(await L.archiveUrls('robinhood'), ['https://arch.test'])
    assert.equal(L.archiveKnown('robinhood'), true)
  })
  await withSim(['pub.test'], async () => {
    assert.deepEqual(await L.archiveUrls('robinhood'), [])
  })
})

test('own log index: deploy block by binary search, windows shrink on refusals and grow on small answers, cursor resumes', async () => {
  await withSim(['pub.test', 'arch.test'], async ({ token, ranges }) => {
    // A short session first: not done, the cursor is saved.
    assert.equal(await L.backfillStep('robinhood', token, { calls: 4 }), 'backfilling')
    const s1 = L.storeForTest('robinhood', token)
    assert.equal(s1.startBlock, SIM_DEPLOY, 'the deploy block, found on the archive node')
    const cur = s1.cursor
    assert.ok(cur >= SIM_DEPLOY && cur < SIM_HEAD)
    assert.ok(ranges.every(([h]) => h === 'arch.test'), 'the backfill reads history from the archive node only')
    // Forget the working copy: the next session resumes from the file, not from the deploy block.
    L.dropMemoryForTest()
    const before = ranges.length
    assert.equal(await L.backfillStep('robinhood', token, { calls: 200 }), 'ok')
    assert.equal(ranges[before][1], cur + 1, 'resumed at the saved cursor')
    // Grew from 5,000 while answers were small; refused ranges (over 20,000 blocks or 300 logs) shrank it.
    const spans = ranges.map(([, a, b]) => b - a + 1)
    assert.equal(spans[0], 5_000)
    assert.ok(spans.some((w) => w > 5_000), 'grew')
    assert.ok(spans.some((w, i) => i > 0 && w < spans[i - 1]), 'shrank after a refusal')
    const h = await L.readOwnHistory('robinhood', token)
    assert.equal(h.state, 'ok')
    assert.equal(h.count, simLogs(token).length, 'every transfer, exactly once')
    assert.equal(h.fromBlock, SIM_DEPLOY)
    assert.equal(h.toBlock, SIM_HEAD)
  })
})

test('own log index: the stock map is built from it, exact balances, before any key-based source', async () => {
  await withSim(['arch.test'], async () => {
    process.env.BLOCKSCOUT_API_KEY = 'proapi_test'
    const n = calls.length
    try {
      const m = await H.computeHolderMap('robinhood', 'NVDA', 'pro')
      assert.equal(m.state, 'ok', m.reason)
      assert.match(m.sources.holders, /Our own index of the chain’s Transfer logs: all 1,200 transfers/)
      const people = m.nodes.filter((x) => !x.label || x.label.kind !== 'burn')
      assert.equal(Math.round(people.reduce((s, x) => s + x.pct, 0)), 100)
      assert.ok(m.links.length > 0, 'links from the full history')
      assert.ok(!calls.slice(n).some((c) => c.startsWith('bs.test/4663/api/v2/tokens')), 'Blockscout not asked while our index answers')
    } finally {
      delete process.env.BLOCKSCOUT_API_KEY
    }
  })
})

test('own log index: still reading says how far, never draws partial balances', async () => {
  await withSim(
    ['arch.test'],
    async () => {
      const m = await H.computeHolderMap('robinhood', 'NVDA', 'pro')
      assert.equal(m.state, 'unavailable')
      assert.equal(m.comingSoon, false)
      assert.match(m.reason, /being read from Robinhood Chain: \d+% so far\. The map appears once every transfer is in, never with partial balances\./)
      assert.equal(typeof m.progress, 'number')
    },
    { sessionCalls: 2 },
  )
})

test('own log index: over the cap it stops with a clear note', async () => {
  await withSim(
    ['arch.test'],
    async ({ token }) => {
      assert.equal(await L.backfillStep('robinhood', token, { calls: 500 }), 'capped')
      H.resetHoldersForTest()
      const m = await H.computeHolderMap('robinhood', 'NVDA', 'pro')
      assert.equal(m.state, 'unavailable')
      assert.match(m.reason, /more than 500 transfers, too many to rebuild its holders here yet/)
    },
    { cap: 500 },
  )
})

test('own log index: no archive RPC and no key is an honest "not available yet"', async () => {
  await withSim(['pub.test'], async ({ token }) => {
    assert.equal(await L.backfillStep('robinhood', token), 'no-archive')
    const m = await H.computeHolderMap('robinhood', 'NVDA', 'pro')
    assert.equal(m.state, 'unavailable')
    assert.equal(m.comingSoon, true)
    assert.equal(m.reason, 'Holder history is not available yet on Robinhood Chain.')
    assert.equal(H.holdersAvailable('robinhood'), false)
    assert.equal(H.holdersSourceHealth().find((x) => x.chain === 'robinhood').label, 'no archive RPC answering')
  })
  await withSim(['arch.test'], async () => {
    await L.archiveUrls('robinhood')
    assert.equal(H.holdersAvailable('robinhood'), true, 'an archive RPC answering makes stock maps available')
    assert.equal(H.holdersSourceHealth().find((x) => x.chain === 'robinhood').label, 'own RPC (archive)')
  })
})

test('Solana: the full holder list from getProgramAccounts where the RPC allows it, else the top 20', async () => {
  const MINT = 'So11111111111111111111111111111111111111112'
  const OWNER_A = '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin'
  const OWNER_B = 'HN7cABqLq46Es1jh92dQQisAq662SmxELLLsHHe4YWrH'
  const acct = (owner, amount) => ({ account: { data: { parsed: { info: { owner, tokenAmount: { amount } } } } } })
  const real = globalThis.fetch
  let allow = true
  globalThis.fetch = async (url, init) => {
    const q = JSON.parse(String(init.body))
    const res = (result) => new Response(JSON.stringify({ jsonrpc: '2.0', id: q.id, result }), { status: 200 })
    if (q.method === 'getAccountInfo') return res({ value: { owner: 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb' } })
    if (q.method === 'getProgramAccounts') return allow ? res([acct(OWNER_A, '700'), acct(OWNER_B, '200'), acct(OWNER_A, '50'), acct(OWNER_B, '0')]) : new Response(JSON.stringify({ jsonrpc: '2.0', id: q.id, error: { code: -32010, message: 'getProgramAccounts is not available' } }), { status: 200 })
    return res(null)
  }
  try {
    const all = await H.readSolanaAllHolders(MINT)
    assert.deepEqual(
      all.map((h) => [h.address, h.raw]),
      [
        [OWNER_A, 750n],
        [OWNER_B, 200n],
      ],
    )
    allow = false
    assert.equal(await H.readSolanaAllHolders(MINT), null, 'refused: the caller keeps the top 20')
  } finally {
    globalThis.fetch = real
  }
})

/* ------------------------------------------------------------ any token --- */

const ANYM = await import('../server/holders-any.mjs')
const GEN = addr(0xabc1)

test('any token: a generic ERC-20 is mapped from our own index, no launch score, named from the chain', async () => {
  await withSim(
    ['arch.test'],
    async ({ token }) => {
      const m = await H.computeHolderMap('robinhood', token, 'pro')
      assert.equal(m.state, 'ok', m.reason)
      assert.equal(m.kind, 'token')
      assert.equal(m.token.symbol, 'GEN')
      assert.equal(m.token.name, 'Generic Token')
      assert.equal(m.coverage.level, 'full')
      assert.equal(m.forensics, null, 'no launch forensics for a plain token')
      assert.equal(m.health, null, 'no launch-health score for a plain token')
      assert.match(m.sources.holders, /all 1,200 transfers/)
      assert.ok(m.clusters.length > 0)
    },
    {},
    GEN,
  )
})

test('any token: past the transfer cap the map is "top holders only", labelled; without a holder API it is unavailable with the reason', async () => {
  await withSim(
    ['arch.test'],
    async () => {
      const bare = await H.computeHolderMap('robinhood', GEN, 'pro')
      assert.equal(bare.state, 'unavailable')
      assert.match(bare.reason, /more than 500 transfers, too many to rebuild its holders here yet/)
      H.resetHoldersForTest()
      process.env.BLOCKSCOUT_API_KEY = 'proapi_test'
      blockscoutHolders = [{ address: { hash: addr(1), is_contract: false }, value: String(600n * E18) }, { address: { hash: addr(2), is_contract: false }, value: String(300n * E18) }]
      try {
        const m = await H.computeHolderMap('robinhood', GEN, 'pro')
        assert.equal(m.state, 'ok', m.reason)
        assert.equal(m.coverage.level, 'top')
        assert.match(m.coverage.reason, /more than 500 transfers/)
        assert.match(m.sources.holders, /^Blockscout \(top 2 holders\)/)
        assert.equal(m.holders.sharesOf, 'total supply')
      } finally {
        delete process.env.BLOCKSCOUT_API_KEY
        blockscoutHolders = null
      }
    },
    { anyCap: 500 },
    GEN,
  )
  // A tight read budget caps the same way, for its own reason.
  await withSim(
    ['arch.test'],
    async () => {
      const m = await H.computeHolderMap('robinhood', GEN, 'pro')
      assert.equal(m.state, 'unavailable')
      assert.match(m.reason, /too many chain reads/)
    },
    { anyMaxCalls: 3 },
    GEN,
  )
})

test('any token: a listed (stock) token keeps the larger cap; the tight one applies to unlisted tokens only', async () => {
  await withSim(['arch.test'], async () => {
    const m = await H.computeHolderMap('robinhood', 'NVDA', 'pro')
    assert.equal(m.state, 'ok', m.reason)
    assert.equal(m.kind, 'stock')
  }, { anyCap: 500 })
})

test('any token: an address that is not a token is refused with a plain reason, before any history is read', async () => {
  await withSim(['arch.test'], async ({ ranges }) => {
    const m = await H.computeHolderMap('robinhood', addr(0x77), 'pro')
    assert.equal(m.state, 'not-found')
    assert.match(m.reason, /no contract at this address on Robinhood Chain/)
    assert.equal(ranges.length, 0, 'no log read for a non-token')
  }, {}, GEN)
})

/** A chain stub for probes: tokens = { host: Set of lowercase addresses that are ERC-20 tokens }. */
function probeFetch(tokens) {
  return (url, init = {}) => {
    const u = new URL(String(url))
    if (!tokens[u.host]) return Promise.reject(new TypeError('down'))
    const one = (q) => {
      const a = String(q.params[0]?.to ?? q.params[0]).toLowerCase()
      const isTok = tokens[u.host].has(a)
      if (q.method === 'eth_getCode') return { jsonrpc: '2.0', id: q.id, result: isTok || a === CONTRACT ? '0x6080' : '0x' }
      if (q.method === 'eth_call') {
        if (!isTok) return { jsonrpc: '2.0', id: q.id, error: { code: 3, message: 'execution reverted' } }
        const d = q.params[0].data
        return { jsonrpc: '2.0', id: q.id, result: d === '0x313ce567' ? '0x' + (6).toString(16).padStart(64, '0') : d === '0x18160ddd' ? '0x' + (5000n).toString(16).padStart(64, '0') : '0x' }
      }
      return { jsonrpc: '2.0', id: q.id, result: null }
    }
    const body = JSON.parse(String(init.body))
    return Promise.resolve(new Response(JSON.stringify(Array.isArray(body) ? body.map(one) : one(body)), { status: 200, headers: { 'content-type': 'application/json' } }))
  }
}
const CONTRACT = '0xc0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0'

test('chain detection: a pasted address is probed on every chain at once; a token on several chains gives a picker', async () => {
  const X = addr(0xfeed1)
  process.env.GULLY_RPC_8453 = 'https://rpc8453.test'
  H.setHoldersFetchForTest(probeFetch({ 'rpc4663.test': new Set([X]), 'rpc56.test': new Set([X]), 'rpc8453.test': new Set() }))
  try {
    H.resetHoldersForTest()
    const { resolveHolders } = await import('../server/holders-intel.mjs')
    const r = await resolveHolders(X, { ip: '198.51.100.1' })
    assert.deepEqual(r.matches.map((m) => [m.chain, m.kind]), [['robinhood', 'token'], ['bsc', 'token']], 'a token on two chains: the picker')
    assert.deepEqual(r.checked.map((c) => [c.chain, c.status]), [['robinhood', 'token'], ['bsc', 'token'], ['base', 'not-token'], ['hyperevm', 'unreadable'], ['gully', 'unreadable']])
    assert.match(r.matches[0].path, /^\/holders\/robinhood\/0x/)
    // A contract that is not a token: no match, and every chain is named with its reason.
    const n = await resolveHolders(CONTRACT, { ip: '198.51.100.1' })
    assert.equal(n.matches.length, 0)
    assert.equal(n.checked.length, 5)
    assert.match(n.checked.find((c) => c.chain === 'robinhood').reason, /does not answer like an ERC-20/)
    assert.match(n.checked.find((c) => c.chain === 'hyperevm').reason, /did not answer/)
  } finally {
    delete process.env.GULLY_RPC_8453
    H.setHoldersFetchForTest(stubFetch)
    H.resetHoldersForTest()
  }
})

test('budgets: unlisted maps have a tighter per-IP and a global per-minute budget; busy is never cached; cached answers stay free', async () => {
  H.setHoldersFetchForTest(probeFetch({ 'rpc4663.test': new Set(Array.from({ length: 120 }, (_, i) => addr(0x9000 + i))) }))
  try {
    H.resetHoldersForTest()
    const states = []
    for (let i = 0; i < 7; i++) states.push((await H.readHolderMap('robinhood', addr(0x9000 + i), { ip: '203.0.113.20', tier: 'free' })).state)
    assert.equal(states.filter((s) => s === 'busy').length, 2, '5 new unlisted maps a minute per IP: ' + states)
    const again = await H.readHolderMap('robinhood', addr(0x9000), { ip: '203.0.113.20', tier: 'free' })
    assert.equal(again.cached, true, 'cached: free')
    // The refused token is not poisoned: another visitor builds it.
    const other = await H.readHolderMap('robinhood', addr(0x9006), { ip: '203.0.113.21', tier: 'free' })
    assert.notEqual(other.state, 'busy')
    // Global: 30 a minute across all visitors (6 used above).
    let busy = 0
    for (let i = 0; i < 30; i++) if ((await H.readHolderMap('robinhood', addr(0x9010 + i), { ip: `192.0.2.${i + 1}`, tier: 'free' })).state === 'busy') busy++
    assert.equal(busy, 6, 'the global budget of 30 a minute is spent after 24 more')
    // Listed tokens are not held back by it.
    const stock = await H.readHolderMap('robinhood', 'NVDA', { ip: '192.0.2.99', tier: 'free' })
    assert.notEqual(stock.state, 'busy')
    // Search probes have their own budget: 8 uncached addresses a minute per IP.
    ANYM.resetAnyForTest()
    let probeBusy = 0
    for (let i = 0; i < 10; i++) if ((await ANYM.detectChains(addr(0xa000 + i), { ip: '198.51.100.50' })).busy) probeBusy++
    assert.equal(probeBusy, 2)
    assert.equal((await ANYM.detectChains(addr(0xa000), { ip: '198.51.100.50' })).busy, undefined, 'a cached probe is free')
  } finally {
    H.setHoldersFetchForTest(stubFetch)
    H.resetHoldersForTest()
  }
})

test('any token: a token of another launchpad runs the launch forensics, names the venue, no partner health score', async () => {
  await withSim(
    ['arch.test'],
    async ({ token }) => {
      H.setKnownLaunchForTest(async (chain, t) => (chain === 'robinhood' && t === token ? { venue: 'peddles', chainId: 4663, token, creationBlock: null, deployer: addr(1), pool: addr(0xb0b) } : null))
      try {
        const m = await H.computeHolderMap('robinhood', token, 'pro')
        assert.equal(m.state, 'ok', m.reason)
        assert.equal(m.kind, 'launch')
        assert.equal(m.venue, 'Peddles')
        assert.ok(m.forensics, 'launch forensics unlocked by knownLaunch')
        assert.equal(m.health, null, 'no health score: its record source was retired')
        assert.equal(m.forensics.deployer, addr(1))
      } finally {
        H.setKnownLaunchForTest(null)
      }
    },
    {},
    GEN,
  )
  // The Uniswap v4 PoolManagers are pools, not wallets.
  const l = H.staticLabels({ chainKey: 'base', token: TOKEN, venue: null, launch: null })
  assert.equal(l.get('0x498581ff718922c3f8e6a244956af099b2652b2b').kind, 'pool')
})

test('any token on Solana: only a mint is mapped; every holder where the RPC allows it, else the top 20, labelled', async () => {
  const MINT = 'So11111111111111111111111111111111111111112'
  const NOT_MINT = '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin'
  const OWNER_A = '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin'
  const OWNER_B = 'HN7cABqLq46Es1jh92dQQisAq662SmxELLLsHHe4YWrH'
  const real = globalThis.fetch
  let allow = true
  const acct = (owner, amount) => ({ account: { data: { parsed: { info: { owner, tokenAmount: { amount } } } } } })
  globalThis.fetch = async (url, init) => {
    const q = JSON.parse(String(init.body))
    const res = (result) => new Response(JSON.stringify({ jsonrpc: '2.0', id: q.id, result }), { status: 200 })
    if (q.method === 'getAccountInfo') return q.params[0] === MINT ? res({ value: { owner: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', data: { parsed: { type: 'mint', info: { decimals: 6, supply: '1000' } } } } }) : res({ value: { owner: '11111111111111111111111111111111', data: { parsed: { type: 'system' } } } })
    if (q.method === 'getTokenSupply') return res({ value: { amount: '1000', decimals: 6 } })
    if (q.method === 'getTokenLargestAccounts') return res({ value: [{ address: OWNER_A, amount: '700' }, { address: OWNER_B, amount: '200' }] })
    if (q.method === 'getMultipleAccounts') return res({ value: [{ data: { parsed: { info: { owner: OWNER_A } } } }, { data: { parsed: { info: { owner: OWNER_B } } } }] })
    if (q.method === 'getProgramAccounts') return allow ? res([acct(OWNER_A, '700'), acct(OWNER_B, '200'), acct(OWNER_A, '50')]) : new Response(JSON.stringify({ jsonrpc: '2.0', id: q.id, error: { code: -32010, message: 'not available' } }), { status: 200 })
    return res(null)
  }
  try {
    H.resetHoldersForTest()
    const bad = await H.computeHolderMap('solana', NOT_MINT, 'pro')
    assert.equal(bad.state, 'not-found')
    assert.match(bad.reason, /not a token mint/)
    const full = await H.computeHolderMap('solana', MINT, 'pro')
    assert.equal(full.state, 'ok', full.reason)
    assert.equal(full.kind, 'token')
    assert.equal(full.coverage.level, 'full')
    allow = false
    H.resetHoldersForTest()
    const top = await H.computeHolderMap('solana', MINT, 'pro')
    assert.equal(top.state, 'ok', top.reason)
    assert.equal(top.coverage.level, 'top')
    assert.match(top.coverage.reason, /20 largest token accounts/)
  } finally {
    globalThis.fetch = real
  }
})

test('any token: sources report which chains map any token, and how', () => {
  const rows = H.holdersSourceHealth()
  assert.ok(rows.every((r) => ['full', 'top', 'none'].includes(r.any) && typeof r.tokens === 'boolean'))
  assert.equal(H.holdersAvailable('robinhood', 'token'), H.holdersAvailable('robinhood', 'stock'))
})

/* ------------------------------------------------ bubble map palette (src/components/holders/palette.ts) --- */

test('bubble palette: every hue is legible on the stage, its text reads on it, and no cluster looks like a sell', async () => {
  const { registerHooks } = await import('node:module')
  registerHooks({
    resolve(spec, ctx, next) {
      try {
        return next(spec, ctx)
      } catch (e) {
        if (!/^\.\.?\//.test(spec) || /\.[cm]?[jt]sx?$/.test(spec)) throw e
        return next(`${spec}.ts`, ctx)
      }
    },
  })
  const P = await import('../src/components/holders/palette.ts')
  const stage = '#111923'
  for (const h of P.ALL_HUES) {
    assert.ok(P.contrast(h, stage) >= 3, `${h} needs 3:1 on the stage, has ${P.contrast(h, stage).toFixed(2)}`)
    assert.ok(P.contrast(h, P.textOn(h)) >= 4.5, `${h} needs 4.5:1 text, has ${P.contrast(h, P.textOn(h)).toFixed(2)}`)
  }
  assert.equal(P.CLUSTER_HUES[0], '#00d2ff', 'the biggest cluster is kit cyan')
  assert.equal(new Set(P.CLUSTER_HUES).size, P.CLUSTER_HUES.length, 'cluster hues are distinct')
  assert.ok(!P.CLUSTER_HUES.includes('#ff8a7a'), 'the alert red is for sells and bundles only')
  assert.notEqual(P.clusterHue(8), P.clusterHue(1), 'hues repeat lighter past the palette')
  assert.equal(P.bandOf(86), 0)
  assert.equal(P.bandOf(0.05), 3)
})

test('Gully Chain Testnet: the launchpad curve, LP locker and routers are labelled, never counted as wallets', () => {
  const m = H.staticLabels({ chainKey: 'gully', token: '0x' + '11'.repeat(20) })
  assert.equal(m.get('0x3378b659f6dda7f13d87599b383b3995f82d0974')?.kind, 'pool')
  assert.equal(m.get('0xbab80bf7ca383461e573dc503c70083c0415d58b')?.kind, 'lock')
  assert.equal(m.get('0x1283a251e34296675cc5130a2b02871384c0436a')?.kind, 'router')
  assert.equal(m.get('0xce2c3ac523eff3bec8d3894f7e5c5f519638326b')?.kind, 'pool', 'launchpad v2.1')
  assert.equal(m.get('0x272a78b26b289c50632dcb29270aa2a07daa5709')?.kind, 'lock', 'LP locker v2')
  assert.equal(m.get('0x89350b316cf592813fccb8719aa275e776501aca')?.kind, 'pool', 'launchpad v1.0')
  assert.equal(m.get('0x26acccb2e98ca9e067e58668aa3b101bef432754')?.kind, 'token', 'WETH')
  assert.equal(H.staticLabels({ chainKey: 'base', token: '0x' + '11'.repeat(20) }).has('0x3378b659f6dda7f13d87599b383b3995f82d0974'), false, 'only on Gully Chain')
})

/* ------------------------------------------- Gully Core coins ($PILLAR fixture) --- */

// $PILLAR on Gully Chain Testnet (launched 2026-10-31, block 3118): every Transfer of the token as the
// indexer read it. The Gully Core launch kit mints the supply, seeds the Gully Core Vault (the pool) and
// sends 13009 wei of dust to one wallet; one buyer then bought twice from the pool.
const PILLAR = '0xf0fd2800d4d6201857c674369411a7536e633008'
const CORE_VAULT = '0x90c882d9c307c2bf7e961bc279b0929f92997dd4'
const CORE_KIT = '0xd46543fcb42878868eba0c62ea1f7801a357b12d'
const PILLAR_BUYER = '0x5ad50dde058b2c41298d9c5a33527a7e2150cd78'
const PILLAR_DUST = '0x205db84d9448208a7ecbecf6962865a08b2fcbfb'
const pillarHistory = () => [
  tr(ZERO, CORE_KIT, 10n ** 27n, 3118, '0x8574', 0),
  tr(CORE_KIT, CORE_VAULT, 500_000_000n * E18, 3118, '0x8574', 1),
  tr(CORE_KIT, CORE_VAULT, 300_000_000n * E18, 3118, '0x8574', 2),
  tr(CORE_KIT, CORE_VAULT, 200_000_000n * E18 - 13009n, 3118, '0x8574', 3),
  tr(CORE_KIT, PILLAR_DUST, 13009n, 3118, '0x8574', 4),
  tr(CORE_VAULT, PILLAR_BUYER, 1_093_587_722_287_119_600_000_000n, 3120, '0x987a', 0),
  tr(CORE_VAULT, PILLAR_BUYER, 6_523_049_290_744_419_913_550_712n - 1_093_587_722_287_119_600_000_000n, 3123, '0x013a', 0),
]
const pillarMap = () => H.buildMap({ chainKey: 'gully', token: PILLAR, symbol: 'PILLAR', decimals: 18, kind: 'token', holders: null, history: { transfers: pillarHistory(), complete: true }, labels: H.staticLabels({ chainKey: 'gully', token: PILLAR }), supply: 10n ** 27n, sources: {}, tier: 'pro' })

test('$PILLAR: the Gully Core vault is a locked pool, not a 99.35% wallet; top 10 counts the buyer only', () => {
  const m = pillarMap()
  assert.equal(m.state, 'ok')
  const by = Object.fromEntries(m.nodes.map((n) => [n.id, n]))
  assert.equal(by[CORE_VAULT].pct, 99.35, 'the pool keeps its share on the map')
  assert.deepEqual(by[CORE_VAULT].label, { kind: 'pool', name: 'Pool (locked) · Gully Core vault', locked: true })
  assert.equal(by[CORE_VAULT].cluster, null, 'a pool is never clustered with its buyers')
  assert.equal(by[PILLAR_BUYER].label, null)
  assert.equal(m.summary.top10Pct, 0.65, 'only the real wallets: the buyer (0.65%) and the dust wallet')
  assert.ok(m.summary.top10Pct < 100)
  assert.equal(m.clusters.length, 0, 'the buyer only traded with the pool')
  assert.equal(m.holders.count, 2, 'holders: the buyer and the dust wallet, not the vault')
  assert.deepEqual(m.summary.excluded.map((e) => [e.id, e.tag, e.pct]), [[CORE_VAULT, 'Pool (locked)', 99.35]])
  assert.ok(m.summary.plain.includes('Not counted as wallets: Pool (locked) 99%.'), m.summary.plain.join(' | '))
  assert.deepEqual(m.legend.map((l) => l.kind), ['pool'])
  assert.ok(m.timeline.frames.every((f) => f.top10Pct <= 1), 'no replay frame counts the kit or the vault')
  assert.deepEqual(m.recentFlows.slice(-2).map((f) => f.side), ['buy', 'buy'], 'buys from the pool read as buys')
})

test('Gully Chain registry: Gully Core pools, lockers, launch kit and routers are labelled; Safes stay wallets', async () => {
  const R = await import('../server/gully-chain-registry.mjs')
  const m = H.staticLabels({ chainKey: 'gully', token: PILLAR })
  const kind = (a) => m.get(a)?.kind
  assert.equal(kind(CORE_VAULT), 'pool', 'Gully Core Vault')
  assert.equal(kind('0x6d0721230b6bed4bc9eeb65e200b6f90c2c9aee6'), 'pool', 'CLPoolManager')
  assert.equal(kind('0x4255b0b14f3dd4e2350954da78707e3fa6c94e2b'), 'pool', 'BinPoolManager')
  assert.equal(kind('0x337c8e7b40132b677db2b99445ebc6b3835fd7a4'), 'pool', 'CLPositionManager')
  assert.equal(kind('0xc1eef3aaf142dffde6551a557e9700db12817719'), 'pool', 'BinPositionManager')
  assert.equal(kind('0x0ca509787bf2c6a241761586d02885b9719aca5f'), 'lock', 'GullyCoreLPLocker')
  assert.equal(kind('0x444719a68d039639655edc943f1826cc2835c5a5'), 'lock', 'GullyCoreBinLPLocker')
  assert.equal(kind('0x864b659f90b69d6b28a5c70c2d0e5502ce71485c'), 'lock', 'GullyLPLocker (v3), legacy')
  assert.equal(kind('0x2d723cd02061e3f2e0e0b2dc20c0549c66c462de'), 'pool', 'GullyLaunchpadV3 bonding curve, legacy')
  assert.equal(kind(CORE_KIT), 'gully', 'LaunchpadKitV2')
  assert.equal(kind('0xb6ab6f0d23c769329db4b3cfb947fde3a9e797a5'), 'router', 'Gully Core UniversalRouter')
  assert.equal(m.get('0x1283a251e34296675cc5130a2b02871384c0436a')?.name, 'Gully Swap router', 'the hand-written labels win over the registry')
  assert.equal(kind(ZERO), 'burn')
  assert.equal(kind('0x000000000000000000000000000000000000dead'), 'burn')
  assert.equal(kind(PILLAR), 'token', 'the token contract itself')
  assert.equal(kind('0xc5526e28b5cde3c5962a224896804a499d5bb240'), 'known', 'the governance Safe is named but counted')
  assert.equal(R.registryKindOf({ name: 'Identity (first RWA deploy, block 102-119)', category: 'RWA' }), 'gully', '"block" is not a lock')
  assert.equal(R.registryKindOf({ name: 'unidentified', category: 'Unidentified' }), null)
  assert.equal(R.registryKindOf({ name: 'SafeProxyFactory 1.4.1', category: 'Safe' }), 'gully')
  assert.ok(R.registryContracts().length > 300, 'the vendored registry is read')
  const infra = R.registryInfra()
  assert.ok(infra.has(CORE_VAULT) && infra.has(ZERO) && !infra.has('0xc5526e28b5cde3c5962a224896804a499d5bb240'))
  // A vault that the kit never seeded (another coin's liquidity added by hand) is a pool, not "locked".
  assert.equal(R.gullyCoreLaunchVault([tr(addr(9), CORE_VAULT, 1n, 1)]), null)
  assert.equal(R.gullyCoreLaunchVault(pillarHistory()), CORE_VAULT)
  assert.equal(H.staticLabels({ chainKey: 'base', token: PILLAR }).has(CORE_VAULT), false, 'only on Gully Chain')
})

test('named pool contracts (Blockscout "UniswapV3Pool") are pools, never wallets; plain named contracts stay known', () => {
  assert.equal(H.infraKindOfName('UniswapV3Pool'), 'pool')
  assert.equal(H.infraKindOfName('MetricOmmPool'), 'pool')
  assert.equal(H.infraKindOfName('PancakePair'), 'pool')
  assert.equal(H.infraKindOfName('Uniswap v4 PoolManager'), 'pool')
  assert.equal(H.infraKindOfName('UNCX LP Locker'), 'lock')
  assert.equal(H.infraKindOfName('SwapRouter02'), 'router')
  for (const n of ['Morpho', 'SafeProxy', 'Escrow', 'TimelockController', 'MEV Bot: 0x51C…a7F', 'Poolside fan', 'vitalik.eth']) assert.equal(H.infraKindOfName(n), null, n)
})

test('owner bug 2026-12-20: Blockscout 402 "requires a plan" on Base is no source, not "could not be read just now"; asked once an hour', async () => {
  H.resetHoldersForTest()
  const key = process.env.BLOCKSCOUT_API_KEY
  process.env.BLOCKSCOUT_API_KEY = 'k'
  const asked = []
  H.setHoldersFetchForTest((url) => {
    const u = new URL(String(url))
    asked.push(u.host + u.pathname)
    if (u.host === 'bs.test' && u.pathname.startsWith('/8453/')) return Promise.resolve(new Response(JSON.stringify({ error: 'Featured chain 8453 requires one of the following plans: Builder, Business, Pro', source: 'internal' }), { status: 402, headers: { 'content-type': 'application/json' } }))
    return stubFetch(url)
  })
  try {
    const TOK = '0x4ed4e862860bed51a9570b96d89af5e1b0efefed'
    const a = await H.readTopHoldersForTest('base', TOK)
    assert.equal(a.error, 'no-key', 'a chain the plan does not cover is no source (then the honest "not available" answer)')
    const n = asked.filter((x) => x.startsWith('bs.test/8453/')).length
    assert.equal(n, 1, 'one call found the plan answer')
    const b = await H.readTopHoldersForTest('base', TOK)
    assert.equal(b.error, 'no-key')
    assert.equal(asked.filter((x) => x.startsWith('bs.test/8453/')).length, n, 'not asked again within the hour')
  } finally {
    H.setHoldersFetchForTest(stubFetch)
    if (key === undefined) delete process.env.BLOCKSCOUT_API_KEY; else process.env.BLOCKSCOUT_API_KEY = key
    H.resetHoldersForTest()
  }
})

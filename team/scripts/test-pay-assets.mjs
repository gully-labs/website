// Pay in USDC, ETH or a listed token (owner "2 yes", 2026-12-21): live on-chain prices with source and time, lines that
// wait without a price, the Safe file per asset, FUND FIRST per asset, and the execution read back from Base (also when
// the Master Safe executes the Marketing Safe's batch). No network: Base is answered by a fake JSON-RPC.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as c from '../server/core.mjs'
import * as pay from '../server/pay.mjs'
import * as prices from '../server/prices.mjs'
import * as rb from '../server/readback.mjs'
import { createApp } from '../server/app.mjs'
import { BASE_USDC, usdcUnits } from '../server/chain.mjs'
import { one, openDb } from '../server/db.mjs'
import { registerPayer } from './pay-helpers.mjs'
import { addressOfKeyForTest, keccak256Hex, signPersonalForTest } from '../server/vendor/evm-sig.mjs'

const H = 3_600_000
const D = 24 * H
const T0 = Date.parse('2026-12-21T18:00:00Z')
const S = Math.floor(T0 / 1000)
const SAFE = '0xCf59D67205ccCb93ac15F9B15074b15E64a2952B'
const MASTER = '0xeeCCcDeCf535d68C85C9db20277060799B432697'
const MULTISEND = '0x9641d764fc13c8B624c04430C7356C1C7C8102e2' // MultiSendCallOnly 1.4.1 (any address works: it is decoded, not trusted)
const WETH = '0x4200000000000000000000000000000000000006'
const ETH_FEED = '0x71041dddad3595F9CEd3DcCFBe3D1F4b0a16Bb70'
const SEQ = '0xBCF85224fc0756B9Fa45aA7892530B47e10b6433'
const K = ['0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d', '0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a', '0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6']
const A = K.map(addressOfKeyForTest)
const throwsCode = (fn, code) => assert.throws(fn, (e) => e.code === code || assert.fail(`expected ${code}, got ${e.code}: ${e.message}`))

/* ------------------------------------------------------------------ fake Base --- */
const w32 = (v) => (BigInt.asUintN(256, BigInt(v))).toString(16).padStart(64, '0')
const strAbi = (s) => '0x' + w32(32) + w32(Buffer.byteLength(s)) + Buffer.from(s).toString('hex').padEnd(64, '0')
const roundAbi = ({ answer, startedAt, updatedAt, roundId = 5n, answeredInRound = 5n }) => '0x' + w32(roundId) + w32(answer) + w32(startedAt) + w32(updatedAt) + w32(answeredInRound)
function fakeBase({ ethPrice = 150498160000n, ethUpdated = S - 120, seqAnswer = 0n, seqStarted = S - 30 * 86400, desc = 'ETH / USD', balances = {}, ethBalance = 0n, txs = {}, receipts = {}, blocks = {}, logs = [] } = {}) {
  const calls = []
  const handler = (m, p) => {
    calls.push(m)
    if (m === 'eth_chainId') return '0x2105'
    if (m === 'eth_blockNumber') return '0x' + (40_000_000).toString(16)
    if (m === 'eth_getBalance') return '0x' + ethBalance.toString(16)
    if (m === 'eth_getTransactionByHash') return txs[p[0]] ?? null
    if (m === 'eth_getTransactionReceipt') return receipts[p[0]] ?? null
    if (m === 'eth_getBlockByNumber') return { timestamp: '0x' + (blocks[p[0]] ?? S).toString(16) }
    if (m === 'eth_getLogs') return logs
    if (m === 'eth_call') {
      const { to, data } = p[0]
      const t = to.toLowerCase()
      if (t === SEQ.toLowerCase()) return roundAbi({ answer: seqAnswer, startedAt: seqStarted, updatedAt: seqStarted })
      if (t === ETH_FEED.toLowerCase()) {
        if (data === '0x7284e416') return strAbi(desc)
        if (data === '0x313ce567') return '0x' + w32(8)
        return roundAbi({ answer: ethPrice, startedAt: ethUpdated, updatedAt: ethUpdated })
      }
      if (data.startsWith('0x70a08231')) return '0x' + w32(balances[t] ?? 0n)
    }
    throw new Error(`unexpected ${m} ${JSON.stringify(p)}`)
  }
  const fetchImpl = async (_u, o) => {
    const { method, params } = JSON.parse(o.body)
    try {
      return { ok: true, json: async () => ({ result: handler(method, params) }) }
    } catch (e) {
      return { ok: true, json: async () => ({ error: { message: e.message } }) }
    }
  }
  return { fetchImpl, calls, rpcUrl: 'https://rpc.test/base' }
}

/* ---------------------------------------------------------- Safe calldata --- */
const sel = (sig) => keccak256Hex(new TextEncoder().encode(sig)).slice(2, 10)
const addrW = (a) => a.toLowerCase().slice(2).padStart(64, '0')
const bytesTail = (hex) => {
  const h = hex.replace(/^0x/, '')
  return w32(h.length / 2) + h.padEnd(Math.ceil(h.length / 64) * 64, '0')
}
function execTx(to, value, data, operation) {
  const sig = '0x' + '11'.repeat(65)
  const d = data.replace(/^0x/, '')
  const dataTail = bytesTail(d)
  const head = [addrW(to), w32(value), w32(10 * 32), w32(operation), w32(0), w32(0), w32(0), addrW('0x' + '0'.repeat(40)), addrW('0x' + '0'.repeat(40)), w32(10 * 32 + dataTail.length / 2)]
  return '0x' + sel('execTransaction(address,uint256,bytes,uint8,uint256,uint256,uint256,address,address,bytes)') + head.join('') + dataTail + bytesTail(sig.slice(2))
}
function multiSend(calls) {
  const packed = calls.map((c) => '00' + c.to.toLowerCase().slice(2) + w32(c.value ?? 0) + w32((c.data ?? '0x').replace(/^0x/, '').length / 2) + (c.data ?? '0x').replace(/^0x/, '')).join('')
  return '0x' + sel('multiSend(bytes)') + w32(32) + bytesTail(packed)
}
const transferLog = (token, from, to, units) => ({ address: token, topics: [rb.TOPIC.transfer, '0x' + addrW(from), '0x' + addrW(to)], data: '0x' + w32(units), removed: false })
const successLog = (safe) => ({ address: safe, topics: [rb.TOPIC.success, '0x' + '22'.repeat(32)], data: '0x' + w32(0), removed: false })

/* ------------------------------------------------------------------ world --- */
function world() {
  const db = openDb()
  const get = (id) => one(db, 'select * from members where id = ?', id)
  const owner = get(c.ensureOwner(db, T0 - 60 * D, { sub: 'owner-sub' }))
  const add = (email, role) => {
    const m = c.invite(db, T0 - 60 * D, owner, { email, role })
    return c.memberForSignIn(db, T0 - 60 * D, { sub: `sub-${m.id}`, email, emailVerified: true, name: email.split('@')[0] })
  }
  const w = { db, owner, get, usd: add('usd@x.org', 'staff'), eth: add('eth@x.org', 'staff'), weth: add('weth@x.org', 'seo') }
  c.saveSettings(db, T0, owner, { marketing_safe: SAFE, terms_counsel_ok: 1, rate_usd_per_point: 0.5, cap_payout_month_usd: 100, min_payout_usd: 10, cap_batch_usd: 10000 })
  registerPayer(db, T0, owner) // the switch needs the registered paying wallet (owner 2026-12-28)
  pay.setPayoutsOpen(db, T0, owner, true)
  for (const [m, k] of [[w.usd, K[0]], [w.eth, K[1]], [w.weth, K[2]]]) {
    const ch = pay.walletChallenge(db, T0 - 5 * D, m, addressOfKeyForTest(k))
    pay.setPayoutWallet(db, T0 - 5 * D, m, { nonce: ch.nonce, signature: signPersonalForTest(ch.message, k) })
  }
  pay.setPlans(db, T0, owner, [w.usd.id], { schedule: 'monthly', amountType: 'salary', amountUsd: 500, currency: 'USDC' })
  pay.setPlans(db, T0, owner, [w.eth.id], { schedule: 'monthly', amountType: 'salary', amountUsd: 100, currency: 'native' })
  pay.setPlans(db, T0, owner, [w.weth.id], { schedule: 'monthly', amountType: 'salary', amountUsd: 300, currency: 'token', tokenSymbol: 'WETH', tokenAddress: WETH })
  return w
}

test('prices: Chainlink on Base with source and time; stale, off-feed, sequencer down or just back = no price', async () => {
  const eth = prices.assetByKey('ETH')
  const ok = await prices.readPrice(eth, { ...fakeBase(), now: T0 })
  assert.equal(ok.ok, true)
  assert.deepEqual([ok.usdE8, ok.source, ok.feed, ok.updatedAt, ok.readAt], ['150498160000', 'Chainlink ETH / USD on Base', ETH_FEED, (S - 120) * 1000, T0])
  assert.match((await prices.readPrice(eth, { ...fakeBase({ ethUpdated: S - 2 * 3600 }), now: T0 })).why, /older than 1 h/)
  assert.match((await prices.readPrice(eth, { ...fakeBase({ desc: 'BTC / USD' }), now: T0 })).why, /not "ETH \/ USD"/)
  assert.match((await prices.readPrice(eth, { ...fakeBase({ seqAnswer: 1n }), now: T0 })).why, /sequencer is down/)
  assert.match((await prices.readPrice(eth, { ...fakeBase({ seqStarted: S - 600 }), now: T0 })).why, /less than an hour ago/)
  assert.match((await prices.readPrice(eth, { ...fakeBase({ ethPrice: 0n }), now: T0 })).why, /no price/)
  assert.equal((await prices.readPrice(eth, { rpcUrl: '', now: T0 })).ok, false, 'no Base connection: no price')
  assert.equal((await prices.readPrice(null)).ok, false, 'an unlisted token has no source')
  assert.deepEqual((await prices.readPrice(prices.assetByKey('USDC'), { now: T0 })).usdE8, '100000000')
  // $100 at $1,504.9816 = 0.066446... ETH, rounded down to the wei
  assert.equal(prices.unitsFor(10000, eth, '150498160000'), 66445995087248907n)
  assert.equal(prices.fmtUnits(prices.unitsFor(10000, eth, '150498160000'), 18), '0.066445995087248907')
  assert.equal(prices.unitsFor(10000, prices.assetByKey('USDC'), '100000000'), usdcUnits(10000))
})

test('the asset list: every address and feed well formed, USDC is Base USDC, no Safe copied in (registry is the source)', () => {
  const f = prices.ASSETS_FILE
  assert.equal(f.chainId, 8453)
  assert.equal(f.safe, undefined)
  assert.equal(prices.assetByKey('USDC').address, BASE_USDC)
  for (const a of f.assets) {
    if (a.address) assert.match(a.address, /^0x[0-9a-fA-F]{40}$/)
    if (a.price.type === 'chainlink') assert.match(a.price.feed, /^0x[0-9a-fA-F]{40}$/) && assert.ok(a.price.maxAgeSec > 0)
  }
  assert.deepEqual(prices.listedTokens(), ['WETH', 'cbBTC', 'EURC'])
})

test('run in three assets: priced lines with source and time, Safe file per asset, FUND FIRST per asset', async () => {
  const w = world()
  const base = fakeBase()
  // without prices: the ETH and WETH lines wait, never guessed
  const bare = pay.previewRun(w.db, T0, w.owner, '2026-12')
  assert.deepEqual(bare.lines.map((l) => [l.member, l.asset]), [['usd', 'USDC']])
  assert.deepEqual(bare.held.map((h) => h.member).sort(), ['eth', 'weth'])
  assert.match(bare.held[0].reason, /never guessed/)
  // an unlisted token waits with its reason
  throwsCode(() => pay.setPlans(w.db, T0, w.owner, [w.weth.id], { schedule: 'monthly', amountType: 'salary', amountUsd: 300, currency: 'token', tokenSymbol: 'PEPE', tokenAddress: '0x' + '9'.repeat(40) }), 'not_listed')
  w.db.prepare("update pay_plans set token_symbol = 'PEPE', token_address = ? where member_id = ?").run('0x' + '9'.repeat(40), w.weth.id) // a plan saved before the list existed
  assert.match(pay.previewRun(w.db, T0, w.owner, '2026-12', { prices: await prices.readPrices(['ETH'], { ...base, now: T0 }) }).held.find((h) => h.member === 'weth').reason, /not on the payout list/)
  pay.setPlans(w.db, T0, w.owner, [w.weth.id], { schedule: 'monthly', amountType: 'salary', amountUsd: 300, currency: 'token', tokenSymbol: 'WETH', tokenAddress: WETH })
  assert.deepEqual(pay.assetsNeeded(w.db).sort(), ['ETH', 'USDC', 'WETH'])
  const pr = await prices.readPrices(['ETH', 'WETH'], { ...base, now: T0 })
  const r = pay.buildRun(w.db, T0, w.owner, '2026-12', { prices: pr })
  assert.equal(r.totalCents, 90000)
  const by = Object.fromEntries(r.lines.map((l) => [l.member, l]))
  assert.deepEqual([by.usd.asset, by.usd.units, by.usd.priceSource], ['USDC', '500000000', '1 USDC per $1 owed'])
  assert.deepEqual([by.eth.asset, by.eth.token, by.eth.units, by.eth.priceSource, by.eth.priceAt], ['ETH', null, '66445995087248907', 'Chainlink ETH / USD on Base', (S - 120) * 1000])
  assert.deepEqual([by.weth.asset, by.weth.token, by.weth.amount], ['WETH', WETH, '0.199337985261746721'])
  const f = pay.runFile(w.db, r.id)
  const t = Object.fromEntries(r.lines.map((l, i) => [l.member, f.transactions[i]]))
  assert.deepEqual(t.eth, { to: A[1], value: '66445995087248907', data: null, contractMethod: null, contractInputsValues: null }, 'native ETH: a plain value transfer')
  assert.equal(t.weth.to, WETH)
  assert.equal(t.weth.data, pay.transferData(A[2], '199337985261746721'))
  assert.equal(t.usd.to, BASE_USDC)
  assert.match(f.meta.description, /1 in USDC, 1 in ETH, 1 in WETH/)
  // FUND FIRST names each short asset and its amount; a balance not read is said, never assumed
  const s1 = pay.runSummary(r, { USDC: '500000000', ETH: '0', WETH: '100000000000000000' })
  assert.equal(s1.fundFirst, true)
  assert.match(s1.text, /FUND FIRST: send 0\.066445995087248907 ETH and 0\.099337985261746721 WETH to the Marketing Safe on Base before signing/)
  assert.match(s1.text, /\$100\.00 = 0\.066445995087248907 ETH at \$1,504\.98 \(Chainlink ETH \/ USD on Base, 2026-12-21 17:58 UTC\)/)
  const s2 = pay.runSummary(r, { USDC: '500000000', ETH: null, WETH: '199337985261746721' })
  assert.equal(s2.fundFirst, false)
  assert.match(s2.text, /ETH balance could not be read/)
  assert.match(pay.runSummary(r, { USDC: '500000000', ETH: '66445995087248907', WETH: '199337985261746721' }).text, /holds enough/)
  // the Safe balances per asset are read on Base
  const held = await prices.balances(SAFE, ['USDC', 'ETH', 'WETH'], { ...fakeBase({ ethBalance: 7n, balances: { [BASE_USDC.toLowerCase()]: 5n } }) })
  assert.deepEqual(held, { USDC: '5', ETH: '7', WETH: '0' })
  assert.deepEqual(await prices.balances(SAFE, ['ETH'], { rpcUrl: '' }), { ETH: null })
})

function executedWorld() {
  const w = world()
  return (async () => {
    const r = pay.buildRun(w.db, T0, w.owner, '2026-12', { prices: await prices.readPrices(['ETH', 'WETH'], { ...fakeBase(), now: T0 }) })
    const by = Object.fromEntries(r.lines.map((l) => [l.member, l]))
    const batch = [
      { to: BASE_USDC, data: pay.transferData(by.usd.wallet, by.usd.units) },
      { to: by.eth.wallet, value: BigInt(by.eth.units), data: '0x' },
      { to: WETH, data: pay.transferData(by.weth.wallet, by.weth.units) },
    ]
    const logs = [successLog(SAFE), transferLog(BASE_USDC, SAFE, by.usd.wallet, by.usd.units), transferLog(WETH, SAFE, by.weth.wallet, by.weth.units)]
    return { w, r, by, batch, logs }
  })()
}

test('readback: the Safe execution read from Base pays exactly its lines (direct and through the Master Safe); idempotent', async () => {
  const { w, r, by, batch, logs } = await executedWorld()
  const H1 = '0x' + 'a1'.repeat(32)
  const H2 = '0x' + 'a2'.repeat(32)
  const inner = execTx(MULTISEND, 0, multiSend(batch), 1)
  // H1: an owner key executes the Marketing Safe directly. H2: the Master Safe executes the Marketing Safe's transaction.
  const txs = { [H1]: { from: A[0], to: SAFE, value: '0x0', input: inner }, [H2]: { from: A[0], to: MASTER, value: '0x0', input: execTx(SAFE, 0, inner, 0) } }
  const receipts = { [H1]: { status: '0x1', blockNumber: '0x10', logs }, [H2]: { status: '0x1', blockNumber: '0x11', logs: [successLog(MASTER), ...logs] } }
  for (const h of [H1, H2]) {
    const e = await rb.readExecution({ txHash: h, safe: SAFE, ...fakeBase({ txs, receipts }) })
    assert.equal(e.ok, true, e.why)
    assert.equal(e.calls.length, 3, 'three calls made by the Marketing Safe')
    assert.deepEqual(rb.matchLines(r.lines.map((l) => ({ ...l, id: l.id })), e).sort(), r.lines.map((l) => l.id).sort())
  }
  // a wrong ETH amount or a missing Transfer log pays nothing for that line
  const e1 = await rb.readExecution({ txHash: H1, safe: SAFE, ...fakeBase({ txs, receipts }) })
  assert.deepEqual(rb.matchLines([{ ...by.eth, units: (BigInt(by.eth.units) + 1n).toString() }], e1), [])
  assert.deepEqual(rb.matchLines([by.weth], { ...e1, transfers: [] }), [], 'a token line needs its Transfer log too')
  // failed, foreign or unknown transactions are refused with plain words
  assert.match((await rb.readExecution({ txHash: H1, safe: SAFE, ...fakeBase({ txs, receipts: { [H1]: { status: '0x0', blockNumber: '0x10', logs } } }) })).why, /failed on Base/)
  assert.match((await rb.readExecution({ txHash: H1, safe: SAFE, ...fakeBase({ txs, receipts: { [H1]: { status: '0x1', blockNumber: '0x10', logs: logs.slice(1) } } }) })).why, /not an execution of the Marketing Safe/)
  assert.match((await rb.readExecution({ txHash: H1, safe: SAFE, ...fakeBase({ txs, receipts: { [H1]: { status: '0x1', blockNumber: '0x10', logs: [{ ...successLog(SAFE), topics: [rb.TOPIC.failure] }, ...logs] } } }) })).why, /reported this execution as failed/)
  assert.match((await rb.readExecution({ txHash: '0x12', safe: SAFE, ...fakeBase() })).why, /not a transaction hash/)
  assert.match((await rb.readExecution({ txHash: H1, safe: SAFE, ...fakeBase() })).why, /does not show this transaction yet/)

  // record: lines paid with the hash and the block time; the run is paid; a second record pays nothing twice
  const o = pay.recordExecution(w.db, T0 + H, SAFE, e1, { runId: r.id, match: rb.matchLines })
  assert.equal(o.matched, 3)
  assert.deepEqual(pay.recordExecution(w.db, T0 + H, SAFE, e1, { runId: r.id, match: rb.matchLines }).matched, 0)
  const after = pay.runDetail(w.db, r.id)
  assert.deepEqual([after.status, after.safeTxHash], ['paid', H1])
  assert.ok(after.lines.every((l) => l.status === 'paid' && l.txHash === H1 && l.paidAt === S * 1000))
  // the USDC Transfer of the same transaction, read later by the ledger sync, links to its line instead of being flagged
  pay.recordTransfers(w.db, T0 + 2 * H, SAFE, [{ txHash: H1, logIndex: 1, block: 16, ts: S * 1000, to: by.usd.wallet.toLowerCase(), units: by.usd.units }])
  const rec = pay.reconcile(w.db)
  assert.equal(rec.ok, true, JSON.stringify(rec))
  assert.equal(rec.months[0].ledgerCents, 50000, 'USDC lines reconcile against USDC transfers; ETH and WETH are proven by the readback')
  const csv = pay.ledgerCsv(w.db, { month: '2026-12' }).trim().split('\n')
  assert.match(csv.find((l) => l.includes(',eth,')), /,100\.00,.*,ETH,0\.066445995087248907,1504\.98,Chainlink ETH \/ USD on Base,2026-12-21T17:58:00\.000Z$/)
})

test('HTTP: the owner records the execution hash; preview and assets read prices on Base; members cannot', async () => {
  const { w, r, batch, logs } = await executedWorld()
  const HX = '0x' + 'b7'.repeat(32)
  const base = fakeBase({ txs: { [HX]: { from: A[0], to: SAFE, value: '0x0', input: execTx(MULTISEND, 0, multiSend(batch), 1) } }, receipts: { [HX]: { status: '0x1', blockNumber: '0x10', logs } }, ethBalance: 0n, ethUpdated: S + 3500 })
  const app = createApp({ TEAM_BASE_URL: 'http://x', TEAM_BASE_RPC: base.rpcUrl, TEAM_OWNER_SUB: 'owner-sub', TEAM_HASH_SALT: 's' }, { db: w.db, now: () => T0 + H, fetchImpl: base.fetchImpl })
  await new Promise((ok) => app.server.listen(0, '127.0.0.1', ok))
  const port = app.server.address().port
  try {
    const sess = (m) => c.createSession(w.db, T0 + H, m.id)
    const call = async (m, path, body) => {
      const s = sess(m)
      const res = await fetch(`http://127.0.0.1:${port}${path}`, { method: body ? 'POST' : 'GET', headers: { cookie: `__Host-team=${s.token}`, 'x-csrf': s.csrf, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
      return { status: res.status, body: await res.json() }
    }
    const det = await call(w.owner, `/api/runs/${r.id}`)
    assert.equal(det.status, 200)
    assert.equal(det.body.summary.fundFirst, true, 'the Safe holds nothing yet: FUND FIRST')
    assert.deepEqual(det.body.summary.funding.map((f) => [f.asset, f.short]), [['USDC', '500'], ['ETH', '0.066445995087248907'], ['WETH', '0.199337985261746721']])
    const assets = await call(w.owner, '/api/pay/assets')
    assert.equal(assets.body.assets.find((a) => a.key === 'ETH').price.source, 'Chainlink ETH / USD on Base')
    assert.equal(assets.body.assets.find((a) => a.key === 'cbBTC').price.ok, false, 'a feed the RPC does not answer: not read, never a number')
    assert.equal((await call(w.eth, '/api/pay/assets')).status, 403)
    assert.equal((await call(w.eth, `/api/runs/${r.id}/executed`, { txHash: HX })).status, 403)
    const bad = await call(w.owner, `/api/runs/${r.id}/executed`, { txHash: '0x' + 'c1'.repeat(32) })
    assert.equal(bad.status, 409)
    assert.match(bad.body.message, /does not show this transaction yet/)
    const ok = await call(w.owner, `/api/runs/${r.id}/executed`, { txHash: HX })
    assert.equal(ok.status, 200, JSON.stringify(ok.body))
    assert.equal(ok.body.matched, 3)
    assert.equal(ok.body.run.status, 'paid')
    assert.equal((await call(w.owner, `/api/runs/${r.id}/executed`, { txHash: HX })).status, 200, 'recording the same hash again is fine')
  } finally {
    app.server.close()
  }
})

// Team pay tests (node --test team/scripts/test-pay.mjs): signed wallets, amounts, the monthly run and its Safe file,
// the ledger from Base and the reconcile check, the switch, and the read-only Command Center endpoints. No network.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import * as c from '../server/core.mjs'
import * as pay from '../server/pay.mjs'
import * as fixed from '../server/fixedpay.mjs'
import { createApp } from '../server/app.mjs'
import { BASE_RPC_DEFAULT, BASE_USDC, checkUsdc, readSafe, safeUsdcTransfers, usdcUnits } from '../server/chain.mjs'
import { one, openDb } from '../server/db.mjs'
import { addressOfKeyForTest, recoverPersonalSign, signPersonalForTest } from '../server/vendor/evm-sig.mjs'
import { PAYER, registerPayer } from './pay-helpers.mjs'

const H = 3_600_000
const D = 24 * H
const T0 = Date.parse('2026-12-01T18:00:00Z')
const SAFE = '0xde709f2102306220921060314715629080e2fb77'
// Public test keys (anvil accounts 1-3): never funded, never used outside tests.
const K = ['0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d', '0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a', '0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6']
const A = K.map(addressOfKeyForTest)
const throwsCode = (fn, code) => assert.throws(fn, (e) => e.code === code || assert.fail(`expected ${code}, got ${e.code}: ${e.message}`))

function world() {
  const db = openDb()
  const get = (id) => one(db, 'select * from members where id = ?', id)
  const owner = get(c.ensureOwner(db, T0 - 60 * D, { sub: 'owner-sub' }))
  const add = (email, role) => {
    const m = c.invite(db, T0 - 60 * D, owner, { email, role })
    return c.memberForSignIn(db, T0 - 60 * D, { sub: `sub-${m.id}`, email, emailVerified: true, name: email.split('@')[0] })
  }
  return { db, owner, get, emp: add('emp@x.org', 'staff'), seo: add('seo@x.org', 'seo'), amb: add('amb@x.org', 'ambassador') }
}
const prove = (w, m, key, now) => {
  const addr = addressOfKeyForTest(key)
  const ch = pay.walletChallenge(w.db, now, m, addr)
  return pay.setPayoutWallet(w.db, now, m, { nonce: ch.nonce, signature: signPersonalForTest(ch.message, key) })
}
const open = (w, { rate = 0.5, cap = 100 } = {}) => {
  c.saveSettings(w.db, T0, w.owner, { marketing_safe: SAFE, terms_counsel_ok: 1, rate_usd_per_point: rate, cap_payout_month_usd: cap, min_payout_usd: 10, cap_batch_usd: 1000 })
  // owner 2026-12-28: the switch needs the registered paying wallet, nothing about the Safe
  registerPayer(w.db, T0, w.owner)
  pay.setPayoutsOpen(w.db, T0, w.owner, true)
}
const points = (w, m, n, ts) => w.db.prepare("insert into points (ts, member_id, kind, ref, points) values (?,?,'signup',?,?)").run(ts, m.id, `t:${m.id}:${ts}:${n}`, n)

test('signature recovery matches a viem personal_sign vector, and rejects tampering', () => {
  const msg = 'Gully Labs team portal\nPayout wallet: 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266\nMember: 7\nNonce: abc123'
  const sig = '0x13ec155f86dd59855923f4f19c5ec8013dc6901a0664981dfc93b2775947bada6c383a1943091965c89742cfdd123b25a5816f098b8b1182bc8ce085090a361c1b'
  assert.equal(recoverPersonalSign(msg, sig), '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266')
  assert.notEqual(recoverPersonalSign(msg + ' ', sig), '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266')
  assert.equal(recoverPersonalSign(msg, '0x1234'), null)
})

test('wallet: proved by signature, one-time challenge, no waiting time after a change (owner 2026-12-28), full history kept', () => {
  const w = world()
  throwsCode(() => pay.walletChallenge(w.db, T0, w.emp, '0x12'), 'bad_address')
  throwsCode(() => pay.walletChallenge(w.db, T0, w.owner, A[0]), 'owner')
  const ch = pay.walletChallenge(w.db, T0, w.emp, A[0])
  assert.match(ch.message, new RegExp(`Wallet: ${A[0]}`))
  throwsCode(() => pay.setPayoutWallet(w.db, T0, w.emp, { nonce: ch.nonce, signature: signPersonalForTest(ch.message, K[1]) }), 'bad_signature')
  throwsCode(() => pay.setPayoutWallet(w.db, T0, w.emp, { nonce: ch.nonce, signature: signPersonalForTest(ch.message, K[0]) }), 'stale') // a challenge is used once
  const ch2 = pay.walletChallenge(w.db, T0, w.emp, A[0])
  throwsCode(() => pay.setPayoutWallet(w.db, T0, w.seo, { nonce: ch2.nonce, signature: signPersonalForTest(ch2.message, K[0]) }), 'stale') // not another member's
  throwsCode(() => pay.setPayoutWallet(w.db, T0 + 11 * 60_000, w.emp, { nonce: ch2.nonce, signature: signPersonalForTest(ch2.message, K[0]) }), 'stale')
  const v = prove(w, w.emp, K[0], T0)
  assert.deepEqual([v.wallet, v.setAt, v.saved, v.replaced], [A[0], T0, true, null])
  assert.ok(!('coolingOff' in v) && !('payableFrom' in v), 'the 48-hour cooling-off is gone')
  assert.equal(pay.COOLING_MS, undefined)
  throwsCode(() => pay.setPayoutWallet(w.db, T0, w.owner, { nonce: 'x', signature: '0x' }), 'stale')
  prove(w, w.emp, K[1], T0 + D)
  const hist = pay.walletHistory(w.db, w.emp.id)
  assert.deepEqual(hist.map((x) => [x.address, x.replaced]), [[A[1], A[0]], [A[0], null]])
  assert.ok(hist.every((x) => recoverPersonalSign(x.message, x.signature) === x.address), 'every proof in the register verifies')
  assert.ok(one(w.db, "select 1 from audit where action = 'wallet.change'"))
  const [to, subject, text] = pay.walletChangeMail(w.get(w.emp.id), A[1], 'https://team.gullylabs.xyz')
  assert.equal(to, 'emp@x.org')
  assert.doesNotMatch(subject + text, /48 hours|cooling/)
  assert.match(text, /next pay run/)
})

test('switch (owner 2026-12-28): the owner opens it; no Safe, no points rate, no counsel step; the cleared counsel gate is in the audit log once and never reads as signed', () => {
  const w = world()
  throwsCode(() => pay.setPayoutsOpen(w.db, T0, w.emp, true), 'forbidden')
  // the settings form can neither open it nor set the payer
  c.saveSettings(w.db, T0, w.owner, { marketing_safe: SAFE, terms_counsel_ok: 1, rate_usd_per_point: 0.5, cap_payout_month_usd: 100, payouts_open: 1, payer_eoa: PAYER, payer_eoa_at: 5 })
  assert.equal(c.myPoints(w.db, T0, w.amb).payoutsOpen, false, 'the settings form cannot open payouts')
  // it opens with no Safe, no rate and no counsel tick at all; without a paying wallet it pays nothing
  const w2 = world()
  assert.equal(pay.setPayoutsOpen(w2.db, T0, w2.owner, true).terms_counsel_ok, 0, 'counsel signed nothing')
  throwsCode(() => fixed.buildRun(w2.db, T0, { cutDay: '2026-12-21', fromBlock: 1, ownerId: w2.owner.id }), 'no_payer')
  assert.equal(fixed.dueCut(w2.db, T0), null)
  pay.setPayoutsOpen(w2.db, T0, w2.owner, false)
  registerPayer(w2.db, T0, w2.owner)
  pay.setPayoutsOpen(w2.db, T0, w2.owner, true)
  assert.equal(c.myPoints(w2.db, T0, w2.amb).payoutsOpen, true)
  const cleared = w2.db.prepare("select detail from audit where action = 'counsel.cleared'").all()
  assert.equal(cleared.length, 1)
  assert.deepEqual([JSON.parse(cleared[0].detail).on, JSON.parse(cleared[0].detail).by], ['2026-12-28', 'owner'])
  assert.equal(JSON.parse(one(w2.db, "select detail from audit where action = 'payouts.open' order by id desc limit 1").detail).payer, PAYER)
  pay.setPayoutsOpen(w2.db, T0, w2.owner, false)
  pay.setPayoutsOpen(w2.db, T0, w2.owner, true)
  assert.equal(w2.db.prepare("select count(*) n from audit where action = 'counsel.cleared'").get().n, 1, 'recorded once')
  pay.setPayoutsOpen(w2.db, T0, w2.owner, false)
  throwsCode(() => pay.buildRun(w2.db, T0, w2.owner, '2026-12'), 'payouts_soon')
  // a Safe run still needs its Safe
  pay.setPayoutsOpen(w2.db, T0, w2.owner, true)
  throwsCode(() => pay.buildRun(w2.db, T0, w2.owner, '2026-12'), 'no_safe')
})

test('Safe run: fixed pay and capped points, a wallet changed an hour ago is paid (no cooling-off), Safe file exact, cancel returns points', () => {
  const w = world()
  open(w)
  throwsCode(() => pay.setMonthlyPay(w.db, T0, w.owner, w.amb.id, 100), 'not_employee')
  pay.setMonthlyPay(w.db, T0, w.owner, w.emp.id, 1200)
  pay.setMonthlyPay(w.db, T0, w.owner, w.seo.id, 800.5)
  points(w, w.amb, 300, T0 - 30 * D) // past the 14-day hold: 300 x $0.50 = $150, capped at $100
  points(w, w.amb, 40, T0 - D) // still on hold
  prove(w, w.emp, K[0], T0 - 3 * D)
  prove(w, w.amb, K[2], T0 - 3 * D)
  prove(w, w.seo, K[1], T0 - H) // changed an hour ago: paid all the same, there is no waiting time any more
  const pv = pay.previewRun(w.db, T0, w.owner, '2026-12')
  assert.deepEqual(pv.lines.map((l) => [l.member, l.kind, l.cents, l.wallet]), [['amb', 'points', 10000, A[2]], ['seo', 'fixed', 80050, A[1]], ['emp', 'fixed', 120000, A[0]]])
  assert.deepEqual(pv.held, [])
  throwsCode(() => pay.buildRun(w.db, T0, w.owner, '2026-12', { otherSafes: [SAFE] }), 'wrong_safe')
  throwsCode(() => pay.buildRun(w.db, T0, w.owner, '2026-12'), 'batch_cap') // $2100.50 > $1000
  c.saveSettings(w.db, T0, w.owner, { cap_batch_usd: 5000 })
  const r = pay.buildRun(w.db, T0, w.owner, '2026-12')
  assert.equal(r.totalCents, 210050)
  assert.equal(c.balance(w.db, T0, w.amb.id).total, 340 - 200, '200 points (= $100) left the balance')
  throwsCode(() => pay.buildRun(w.db, T0, w.owner, '2026-12'), 'run_open')
  const f = pay.runFile(w.db, r.id)
  assert.equal(f.chainId, '8453')
  assert.equal(f.meta.createdFromSafeAddress, SAFE)
  for (const [i, l] of r.lines.entries()) {
    const t = f.transactions[i]
    assert.equal(t.to, BASE_USDC)
    assert.equal(t.value, '0')
    assert.equal(t.contractInputsValues.to, l.wallet)
    assert.equal(t.contractInputsValues.amount, usdcUnits(l.cents).toString())
    // the calldata says the same as the readable fields: transfer(to, amount)
    assert.equal(t.data.slice(0, 10), '0xa9059cbb')
    assert.equal('0x' + t.data.slice(34, 74), l.wallet.toLowerCase())
    assert.equal(BigInt('0x' + t.data.slice(74)), usdcUnits(l.cents))
  }
  assert.equal(BASE_USDC, '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913')
  // the plain-words summary asks for funding when the Safe is short, never blocks on it
  assert.match(pay.runSummary(r, '0').text, /FUND FIRST: send 2100\.5 USDC to the Marketing Safe on Base before signing/)
  assert.equal(pay.runSummary(r, '0').fundFirst, true)
  assert.equal(pay.runSummary(r, '0').fundingShortCents, 210050)
  assert.match(pay.runSummary(r, (usdcUnits(210050) + 1n).toString()).text, /holds enough/)
  assert.match(pay.runSummary(r, null).text, /could not be read/)
  pay.cancelRun(w.db, T0 + H, w.owner, r.id)
  assert.equal(c.balance(w.db, T0 + H, w.amb.id).total, 340)
  assert.equal(pay.buildRun(w.db, T0 + 2 * H, w.owner, '2026-12').totalCents, 210050, 'a cancelled run can be built again')
})

test('ledger: Base transfers mark lines paid; unmatched transfers are flagged and stop the next run; CSV for the accountant', () => {
  const w = world()
  open(w)
  pay.setMonthlyPay(w.db, T0, w.owner, w.emp.id, 1000)
  prove(w, w.emp, K[0], T0 - 3 * D)
  const r = pay.buildRun(w.db, T0, w.owner, '2026-12')
  const tx = '0x' + 'ab'.repeat(32)
  const paidAt = Date.parse('2026-12-03T18:00:00Z')
  const tr = { txHash: tx, logIndex: 4, block: 100, ts: paidAt, to: A[0].toLowerCase(), units: usdcUnits(100000).toString() }
  assert.deepEqual(pay.recordTransfers(w.db, paidAt, SAFE, [tr]), { matched: 1, paidIds: [r.lines[0].id] })
  assert.deepEqual(pay.recordTransfers(w.db, paidAt, SAFE, [tr]), { matched: 0, paidIds: [] }, 'idempotent')
  const after = pay.runDetail(w.db, r.id)
  assert.deepEqual([after.status, after.safeTxHash, after.lines[0].status, after.lines[0].txHash], ['paid', tx, 'paid', tx])
  assert.deepEqual(c.myPayouts(w.db, w.emp.id).map((p) => [p.status, p.txHash]), [['paid', tx]], 'the member sees it')
  assert.equal(pay.reconcile(w.db).ok, true)
  // a transfer out of the Safe that matches no line: flagged, the month goes red, no new run until sorted out
  pay.recordTransfers(w.db, paidAt, SAFE, [{ ...tr, logIndex: 5, to: A[1].toLowerCase(), units: '123456' }])
  const rec = pay.reconcile(w.db)
  assert.deepEqual(rec.months, [{ month: '2026-12', chainCents: 100012, ledgerCents: 100000, unmatched: 1, ok: false }])
  throwsCode(() => pay.buildRun(w.db, paidAt, w.owner, '2027-01'), 'not_reconciled')
  const l = pay.ledger(w.db, { year: '2026' })
  assert.deepEqual([l.totalCents, l.byRole.staff, l.byMonth['2026-12'], l.unmatched.length], [100000, 100000, 100000, 1])
  const csv = pay.ledgerCsv(w.db, { month: '2026-12' }).trim().split('\n')
  assert.equal(csv[0], 'paid_utc,month,run,person,role,kind,wallet,usd,tx_hash,running_total_usd,asset,amount,price_usd,price_source,price_utc')
  assert.match(csv[1], /,emp,staff,fixed,.*,1000\.00,0xabab/)
  assert.match(csv[2], /UNMATCHED/)
  assert.deepEqual(pay.ledgerCsv(w.db, { month: '2027-01' }).trim().split('\n').length, 1, 'an empty month is a header only')
  const reg = pay.register(w.db, paidAt)
  assert.deepEqual(reg.find((p) => p.email === 'emp@x.org').paidCents, 100000)
})

test('chain reads: Safe code and owners, USDC check, transfer logs (no network)', async () => {
  const fake = (h) => async (_u, o) => {
    const { method, params } = JSON.parse(o.body)
    return { ok: true, json: async () => ({ result: h(method, params) }) }
  }
  const owners2 = '0x' + '20'.padStart(64, '0') + '2'.padStart(64, '0') + 'a'.repeat(128)
  const MASTER = '0xeeCCcDeCf535d68C85C9db20277060799B432697'
  const ownersOf = (...a) => '0x' + '20'.padStart(64, '0') + a.length.toString(16).padStart(64, '0') + a.map((x) => x.slice(2).toLowerCase().padStart(64, '0')).join('')
  const safeRpc = (list, th) => fake((m, ps) => (m === 'eth_call' ? (ps[0].data === '0xe75235b8' ? '0x' + th.toString(16).padStart(64, '0') : ownersOf(...list)) : { eth_chainId: '0x2105', eth_getCode: '0x6080' }[m]))
  assert.deepEqual(await readSafe({ address: SAFE, rpcUrl: 'https://rpc.test/base', fetchImpl: safeRpc([MASTER], 1) }), { ok: true, code: true, owners: 1, ownerList: [MASTER.toLowerCase()], threshold: 1 }, 'the Marketing Safe: one owner, the Master Safe, threshold 1')
  assert.equal((await readSafe({ address: SAFE, rpcUrl: 'https://rpc.test/base', fetchImpl: safeRpc([MASTER, '0x' + '1'.repeat(40)], 2) })).threshold, 2)
  assert.deepEqual(await readSafe({ address: SAFE, rpcUrl: 'https://rpc.test/base', fetchImpl: fake((m) => ({ eth_chainId: '0x2105', eth_getCode: '0x' })[m]) }), { ok: true, code: false, owners: 0, ownerList: [], threshold: 0 }, 'a predicted Safe that was never created')
  assert.equal((await readSafe({ address: SAFE, rpcUrl: 'https://rpc.test/base', fetchImpl: fake((m) => ({ eth_chainId: '0x1' })[m]) })).ok, false, 'not Base')
  assert.equal((await readSafe({ address: SAFE, rpcUrl: '' })).ok, false)
  // retired domains are refused before any request: Railhaus is rpc.railhaus.xyz, never rpc.gullyrpc.xyz
  const base8453 = fake((m) => ({ eth_chainId: '0x2105', eth_getCode: '0x6080', eth_call: owners2 })[m])
  assert.equal((await readSafe({ address: SAFE, rpcUrl: 'https://rpc.gullyrpc.xyz/gully-internal/evm/8453', fetchImpl: base8453 })).ok, false, 'retired host refused')
  assert.equal((await readSafe({ address: SAFE, rpcUrl: BASE_RPC_DEFAULT, fetchImpl: base8453 })).ok, true)
  assert.equal(new URL(BASE_RPC_DEFAULT).hostname, 'rpc.railhaus.xyz')
  const sym = '0x' + '20'.padStart(64, '0') + '4'.padStart(64, '0') + Buffer.from('USDC').toString('hex').padEnd(64, '0')
  assert.deepEqual(await checkUsdc({ rpcUrl: 'https://rpc.test/base', fetchImpl: fake((m, p) => (m === 'eth_chainId' ? '0x2105' : p[0].data === '0x313ce567' ? '0x6' : sym)) }), { ok: true, decimals: 6, symbol: 'USDC' })
  const log = { blockNumber: '0x64', logIndex: '0x2', transactionHash: '0x' + 'cd'.repeat(32), topics: ['0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef', '0x' + SAFE.slice(2).padStart(64, '0'), '0x' + A[0].slice(2).toLowerCase().padStart(64, '0')], data: '0x' + (12_500_000).toString(16).padStart(64, '0') }
  const seen = []
  const r = await safeUsdcTransfers({ safe: SAFE, fromBlock: 90, chunk: 5, rpcUrl: 'https://rpc.test/base', fetchImpl: fake((m, p) => { if (m === 'eth_getLogs') { seen.push(p[0]); return p[0].fromBlock === '0x64' ? [log] : [] } return { eth_chainId: '0x2105', eth_blockNumber: '0x65', eth_getBlockByNumber: { timestamp: '0x6770a0c0' } }[m] }) })
  assert.equal(r.ok, true)
  assert.deepEqual(r.transfers, [{ txHash: log.transactionHash, logIndex: 2, block: 100, ts: 0x6770a0c0 * 1000, to: A[0].toLowerCase(), units: '12500000' }])
  assert.ok(seen.every((q) => q.address === BASE_USDC && q.topics[1] === '0x' + SAFE.slice(2).padStart(64, '0')), 'only USDC out of the Safe')
  assert.deepEqual(seen.map((q) => [q.fromBlock, q.toBlock]), [['0x5a', '0x5e'], ['0x5f', '0x63'], ['0x64', '0x65']])
})

test('HTTP: Command Center reads runs and accounting with its token only; members prove wallets; owner-only admin', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'team-pay-'))
  const token = 'cc_' + 'x'.repeat(40)
  const app = createApp({ DATA_DIR: dir, TEAM_DEV_LOGIN: '1', TEAM_OWNER_SUB: 'owner-sub', TEAM_BASE_URL: 'https://team.gullylabs.xyz', TEAM_CC_TOKEN: token })
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r))
  const base = `http://127.0.0.1:${app.server.address().port}`
  try {
    const owner = one(app.db, "select * from members where role = 'owner'")
    c.invite(app.db, Date.now(), owner, { email: 'e@x.org', role: 'staff' })
    const as = async (email) => {
      const r = await fetch(`${base}/auth/dev?as=${email}`, { redirect: 'manual' })
      const cookie = r.headers.get('set-cookie').split(';')[0]
      const me = await (await fetch(`${base}/api/me`, { headers: { cookie } })).json()
      return (p, body) => fetch(base + p, body === undefined ? { headers: { cookie } } : { method: 'POST', headers: { cookie, 'content-type': 'application/json', 'x-csrf': me.csrf }, body: JSON.stringify(body) })
    }
    for (const p of ['/api/cc/runs', '/api/cc/accounting', '/api/cc/register']) {
      assert.equal((await fetch(base + p)).status, 401, p)
      assert.equal((await fetch(base + p, { headers: { authorization: 'Bearer wrong' } })).status, 401, p)
      assert.equal((await fetch(base + p, { headers: { authorization: `Bearer ${token}` } })).status, 200, p)
    }
    assert.equal((await fetch(base + '/api/cc/runs', { method: 'POST', headers: { authorization: `Bearer ${token}` } })).status, 405, 'read only')
    const reg = await (await fetch(base + '/api/cc/register', { headers: { authorization: `Bearer ${token}` } })).json()
    assert.ok(reg.length && reg.every((r) => !('email' in r)), 'no emails to Command Center')
    assert.equal((await fetch(base + '/api/cc/accounting.csv?year=2026', { headers: { authorization: `Bearer ${token}` } })).headers.get('content-type'), 'text/csv; charset=utf-8')
    const e = await as('e@x.org')
    const ch = await (await e('/api/wallet/challenge', { address: A[0] })).json()
    const set = await (await e('/api/wallet', { nonce: ch.nonce, signature: signPersonalForTest(ch.message, K[0]) })).json()
    assert.deepEqual([set.wallet, set.mailed, 'coolingOff' in set, 'payableFrom' in set], [A[0], false, false, false])
    const mine = await (await e('/api/me/pay')).json()
    assert.deepEqual([mine.wallet, mine.history.length, mine.payoutsOpen], [A[0], 1, false])
    for (const p of ['/api/runs', '/api/register', '/api/accounting']) assert.equal((await e(p)).status, 403, p)
    assert.equal((await e('/api/runs', { month: '2026-12' })).status, 403)
    const o = await as('owner@gullylabs.xyz')
    assert.equal((await o('/api/runs', { month: '2026-12' })).status, 409, 'off until the switch is on')
    assert.equal((await o('/api/payouts/open', { open: true })).status, 200)
  } finally {
    await new Promise((r) => app.server.close(r))
  }
})

test('the Command Center endpoints stay off without a long token', async () => {
  const app = createApp({ DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'team-pay-')), TEAM_OWNER_SUB: 'o', TEAM_CC_TOKEN: 'short' })
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r))
  try {
    assert.equal((await fetch(`http://127.0.0.1:${app.server.address().port}/api/cc/runs`, { headers: { authorization: 'Bearer short' } })).status, 401)
    assert.equal((await fetch(`http://127.0.0.1:${app.server.address().port}/auth/dev?as=o`, { redirect: 'manual' })).status, 404, 'no test sign-in when it is off')
  } finally {
    await new Promise((r) => app.server.close(r))
  }
})

test('Settings: the Marketing Safe comes from the registry, is read on Base and confirmed in one click; live checks; insights', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'team-reg-'))
  const MKT = '0xCf59D67205ccCb93ac15F9B15074b15E64a2952B'
  const MASTER = '0xeeCCcDeCf535d68C85C9db20277060799B432697'
  const regFile = path.join(dir, 'registry.json')
  fs.writeFileSync(regFile, JSON.stringify({ source: 'test', sha256: 'ab'.repeat(32), labs: { safes: { 8453: MKT }, masterSafe: { 8453: MASTER } } }))
  let owners = [MASTER]
  let up = true
  const word = (a) => a.slice(2).toLowerCase().padStart(64, '0')
  const fetchImpl = async (u, o) => {
    if (String(u).endsWith('/.well-known/openid-configuration')) return { ok: true, status: 200, json: async () => ({}) }
    if (!up) throw new Error('down')
    const { method, params } = JSON.parse(o.body)
    const result = method === 'eth_chainId' ? '0x2105' : method === 'eth_blockNumber' ? '0x10' : method === 'eth_getCode' ? '0x6080' : params[0].data === '0xe75235b8' ? '0x' + '1'.padStart(64, '0') : '0x' + '20'.padStart(64, '0') + owners.length.toString(16).padStart(64, '0') + owners.map(word).join('')
    return { ok: true, json: async () => ({ result }) }
  }
  const app = createApp({ DATA_DIR: dir, TEAM_DEV_LOGIN: '1', TEAM_OWNER_SUB: 'owner-sub', TEAM_BASE_URL: 'https://team.gullylabs.xyz', TEAM_BASE_RPC: 'https://rpc.test/base', TEAM_REGISTRY_FILE: regFile }, { fetchImpl })
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r))
  const base = `http://127.0.0.1:${app.server.address().port}`
  try {
    const r0 = await fetch(`${base}/auth/dev?as=owner@gullylabs.xyz`, { redirect: 'manual' })
    const cookie = r0.headers.get('set-cookie').split(';')[0]
    const me = await (await fetch(`${base}/api/me`, { headers: { cookie } })).json()
    const o = (p, body) => fetch(base + p, body === undefined ? { headers: { cookie } } : { method: 'POST', headers: { cookie, 'content-type': 'application/json', 'x-csrf': me.csrf }, body: JSON.stringify(body) })
    const st = await (await o('/api/payouts/state')).json()
    assert.equal(st.safe, null, 'nothing saved yet')
    assert.equal(st.registrySafe, MKT)
    assert.deepEqual([st.base.verified, st.base.ownedByMaster, st.base.threshold], [true, true, 1], 'read on Base before it is confirmed: never "not read" while the Safe exists')
    const set = await (await o('/api/settings')).json()
    assert.deepEqual([set.registry.marketing, set.registry.master], [MKT, MASTER])
    assert.ok(Array.isArray(set.insights.pointsDaily) && set.insights.pointsDaily.length === 14)
    const live = await (await o('/api/settings/live?force=1')).json()
    assert.deepEqual([live.checks.oriden.ok, live.checks.base.ok, live.checks.resend.ok], [true, true, false])
    assert.ok(live.checks.base.at > 0 && /Block 16/.test(live.checks.base.note))
    // a Safe the Master Safe does not own is refused
    owners = ['0x' + '1'.repeat(40)]
    assert.equal((await o('/api/settings/confirm-safe', {})).status, 409)
    owners = [MASTER]
    const ok = await (await o('/api/settings/confirm-safe', {})).json()
    assert.equal(ok.safe, MKT)
    assert.equal((await (await o('/api/payouts/state')).json()).safe, MKT, 'confirmed with one click, nothing pasted')
    up = false
    assert.equal((await o('/api/settings/live?force=1').then((r) => r.json())).checks.base.ok, false, 'a Base outage shows as not answering')
  } finally {
    await new Promise((r) => app.server.close(r))
  }
})

test('the owner row takes the Oriden name and verified email at sign-in (no "Owner / Owner" footer)', () => {
  const db = openDb()
  const id = c.ensureOwner(db, T0, { sub: 'owner-sub' })
  assert.equal(one(db, 'select name from members where id = ?', id).name, '')
  c.memberForSignIn(db, T0, { sub: 'owner-sub', email: 'boss@gullylabs.xyz', emailVerified: true, name: 'Sam Rivera' })
  const m = one(db, 'select name, email from members where id = ?', id)
  assert.deepEqual([m.name, m.email], ['Sam Rivera', 'boss@gullylabs.xyz'])
  c.memberForSignIn(db, T0, { sub: 'owner-sub', email: 'x@y.z', emailVerified: true, name: 'Other' })
  assert.equal(one(db, 'select name from members where id = ?', id).name, 'Sam Rivera', 'a real name is never overwritten')
})

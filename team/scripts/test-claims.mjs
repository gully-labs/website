// Team claims round builder tests (node --test team/scripts/test-claims.mjs). No network.
// The same builder writes the fixture that gully-ops l3/gully-core/packages/team-claims/test/fork/TeamClaimsBase.fork.t.sol
// replays on a Base fork against the real contract and real USDC (FIXTURE_OUT=<file> node team/scripts/test-claims.mjs).
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { test } from 'node:test'
import { registerPayer } from './pay-helpers.mjs'
import { BASE_USDC } from '../server/chain.mjs'
import os from 'node:os'
import path from 'node:path'
import * as c from '../server/core.mjs'
import * as pay from '../server/pay.mjs'
import { createApp } from '../server/app.mjs'
import { one, openDb } from '../server/db.mjs'
import { addressOfKeyForTest, keccak256Hex, signPersonalForTest } from '../server/vendor/evm-sig.mjs'
import { ERROR_WORDS, NATIVE, READ, SEL, buildRound, chainReader, checkRoundFile, claimData, claimsConfig, createRoundData, leafHash, linesFromRun, listRounds, myClaims, registerRound, safeBatchFile, verify } from '../server/claims.mjs'

// Fixture contract: the CreateX address DeployGullyLabsTeamClaims.s.sol predicts for the fork test's stand-in deployer
// 0x00000000000000000000000000000000000d3910 (forge: predict(address)).
const CONTRACT = '0x4081197efABB4e7C4110a30fd402A9e52e6134f6'
const SAFE = '0xCf59D67205ccCb93ac15F9B15074b15E64a2952B'
const END = Date.UTC(2027, 2, 1) / 1000 // 2027-03-01 00:00 UTC
const NOW = END - 30 * 86400
const PEOPLE = [
  ['0x1111111111111111111111111111111111111111', 125_000_000n],
  ['0x2222222222222222222222222222222222222222', 40_500_000n],
  ['0x3333333333333333333333333333333333333333', 9_990_000n],
  ['0x4444444444444444444444444444444444444444', 300_000_000n],
  ['0x5555555555555555555555555555555555555555', 1n],
]
const lines = PEOPLE.map(([account, amount]) => ({ account, amount: amount.toString() }))
const round = () => buildRound({ contract: CONTRACT, roundId: 1, token: BASE_USDC, lines, start: 0, end: END, label: '2026-12 team payouts', now: NOW })
const throwsCode = (fn, code) => assert.throws(fn, (e) => e.code === code || assert.fail(`expected ${code}, got ${e.code}: ${e.message}`))

test('selectors match the contract (cast sig)', () => {
  assert.equal(SEL.createRound, '0xed086fb9')
  assert.equal(SEL.claim, '0x5d4df3bf')
  assert.equal(SEL.approve, '0x095ea7b3')
  assert.equal(SEL.roundCount, '0x127f0b3f')
})

test('tree: every proof verifies, totals add up, a changed leaf does not', () => {
  const r = round()
  assert.equal(r.total, PEOPLE.reduce((s, [, a]) => s + a, 0n).toString())
  for (const c of r.claims) {
    const lf = leafHash({ chainId: 8453, contract: CONTRACT, roundId: 1, index: c.index, account: c.account, amount: c.amount })
    assert.ok(verify(c.proof, r.root, lf))
    assert.ok(!verify(c.proof, r.root, leafHash({ chainId: 8453, contract: CONTRACT, roundId: 1, index: c.index, account: c.account, amount: BigInt(c.amount) + 1n })))
    assert.ok(!verify(c.proof, r.root, leafHash({ chainId: 8453, contract: CONTRACT, roundId: 2, index: c.index, account: c.account, amount: c.amount })))
    assert.ok(!verify(c.proof, r.root, leafHash({ chainId: 84532, contract: CONTRACT, roundId: 1, index: c.index, account: c.account, amount: c.amount })))
  }
  assert.equal(r.signBy, END - 7 * 86400)
})

test('one-person round: root is the leaf, empty proof', () => {
  const r = buildRound({ contract: CONTRACT, roundId: 3, token: NATIVE, lines: [{ account: PEOPLE[0][0], amount: '5' }], start: 0, end: END, now: NOW })
  assert.deepEqual(r.claims[0].proof, [])
  assert.equal(r.root, leafHash({ chainId: 8453, contract: CONTRACT, roundId: 3, index: 0, account: PEOPLE[0][0], amount: 5n }))
})

test('refuses: repeated wallet, zero amount, bad address, dates outside 7..400 days, past start, long label', () => {
  const base = { contract: CONTRACT, roundId: 1, token: BASE_USDC, start: 0, end: END, now: NOW }
  throwsCode(() => buildRound({ ...base, lines: [lines[0], { ...lines[0], account: lines[0].account.toUpperCase().replace('0X', '0x') }] }), 'repeat_wallet')
  throwsCode(() => buildRound({ ...base, lines: [{ account: PEOPLE[0][0], amount: '0' }] }), 'bad_amount')
  throwsCode(() => buildRound({ ...base, lines: [{ account: '0x12', amount: '1' }] }), 'bad_address')
  throwsCode(() => buildRound({ ...base, lines: [{ account: NATIVE, amount: '1' }] }), 'bad_address')
  throwsCode(() => buildRound({ ...base, lines, end: NOW + 7 * 86400 - 1 }), 'bad_dates')
  throwsCode(() => buildRound({ ...base, lines, end: NOW + 401 * 86400 }), 'bad_dates')
  throwsCode(() => buildRound({ ...base, lines, start: NOW - 1 }), 'bad_dates')
  throwsCode(() => buildRound({ ...base, lines, label: 'x'.repeat(65) }), 'bad_label')
  throwsCode(() => buildRound({ ...base, lines: [] }), 'empty')
  throwsCode(() => buildRound({ ...base, lines, roundId: 0 }), 'bad_round')
})

test('Safe batch: exact approve + createRound for USDC; one payable createRound for ETH', () => {
  const r = round()
  const f = safeBatchFile(r, { safe: SAFE, createdAt: 0 })
  assert.equal(f.chainId, '8453')
  assert.equal(f.meta.createdFromSafeAddress, SAFE)
  assert.equal(f.transactions.length, 2)
  const [ap, cr] = f.transactions
  assert.equal(ap.to, BASE_USDC)
  assert.equal(ap.value, '0')
  assert.equal(ap.data, '0x095ea7b3' + CONTRACT.slice(2).toLowerCase().padStart(64, '0') + BigInt(r.total).toString(16).padStart(64, '0'))
  assert.equal(cr.to, CONTRACT)
  assert.equal(cr.data, createRoundData(r))
  assert.ok(cr.data.startsWith('0xed086fb9' + '1'.padStart(64, '0')))
  assert.equal((cr.data.length - 2) % 64, 8) // selector + whole words
  const e = buildRound({ contract: CONTRACT, roundId: 2, token: NATIVE, lines: [{ account: PEOPLE[0][0], amount: '1000' }], start: 0, end: END, now: NOW })
  const fe = safeBatchFile(e, { safe: SAFE })
  assert.equal(fe.transactions.length, 1)
  assert.equal(fe.transactions[0].value, '1000')
  throwsCode(() => safeBatchFile(r, {}), 'no_safe')
})

test('a portal run becomes USDC lines (cents -> 6 decimals), cancelled lines left out', () => {
  const ls = linesFromRun({ lines: [{ wallet: PEOPLE[0][0], cents: 12345, status: 'ready', member: 'A' }, { wallet: PEOPLE[1][0], cents: 5, status: 'cancelled' }] })
  assert.deepEqual(ls, [{ account: PEOPLE[0][0], amount: '123450000', member: 'A' }])
})

test('claim calldata is well formed', () => {
  const r = round()
  const d = claimData(1, r.claims[1])
  assert.ok(d.startsWith('0x5d4df3bf'))
  assert.equal((d.length - 10) / 64, 5 + 1 + r.claims[1].proof.length)
})

// The root the gully-ops fixture carries (test/fixtures/round-fixture.json). The contract side replays that fixture with
// the real contract leaf encoding (TeamClaimsFixture.t.sol without a fork, TeamClaimsBase.fork.t.sol on a Base fork), so
// this pin ties the JS tree builder to the Solidity leaf byte for byte.
test('builder output equals the fixture the contract tests replay', () => {
  const r = round()
  assert.equal(r.root, '0xa944523c7587a388be0c38fa1f982584dbbb2ed3284e2438ae92a5518a70eb26')
  assert.equal(r.total, '475490001')
  assert.equal(r.claims[0].proof[0], '0x5d5a8e5d635d1775aece0e564d53704c1b95a839d69a5ccd7d445bb35609a060')
})

test('error words cover every claim revert of the contract, by selector', () => {
  const sel = (s) => keccak256Hex(new TextEncoder().encode(s)).slice(0, 10)
  for (const s of ['ClaimsPaused()', 'NoRound(uint256)', 'RoundClosed(uint256)', 'NotStarted(uint256)', 'Ended(uint256)', 'AlreadyClaimed()', 'InvalidProof()', 'RoundOverdrawn()', 'InvalidParams()', 'NativeSendFailed()']) assert.ok(ERROR_WORDS[sel(s)], s)
  assert.equal(READ.rounds, sel('rounds(uint256)'))
  assert.equal(READ.isClaimed, sel('isClaimed(uint256,uint256)'))
})

test('config: no contract = not connected with a reason; Base by default; testnets flagged', () => {
  const off = claimsConfig({})
  assert.equal(off.connected, false)
  assert.match(off.why, /not deployed yet/)
  assert.equal(claimsConfig({ TEAM_CLAIMS_CONTRACT: '0x12' }).connected, false)
  const on = claimsConfig({ TEAM_CLAIMS_CONTRACT: CONTRACT })
  assert.deepEqual([on.connected, on.chainId, on.testnet], [true, 8453, false])
  const t = claimsConfig({ TEAM_CLAIMS_CONTRACT: CONTRACT, TEAM_CLAIMS_CHAIN: '7878787' })
  assert.deepEqual([t.connected, t.testnet, t.chain], [true, true, 'Morion testnet'])
  assert.equal(claimsConfig({ TEAM_CLAIMS_CONTRACT: CONTRACT, TEAM_CLAIMS_CHAIN: '1' }).connected, false)
})

// A fake chain: answers eth_chainId and the contract reads from a small state object.
function fakeChain({ chainId = 8453, rounds = {}, claimed = new Set(), paused = false, down = false } = {}) {
  const w = (v) => BigInt(v).toString(16).padStart(64, '0')
  const a = (x) => x.toLowerCase().replace(/^0x/, '').padStart(64, '0')
  const usdc = w(32) + w(4) + Buffer.from('USDC').toString('hex').padEnd(64, '0')
  return async (_url, init) => {
    const { method, params } = JSON.parse(init.body)
    if (down) return { ok: false, status: 502 }
    let result
    if (method === 'eth_chainId') result = '0x' + chainId.toString(16)
    else if (method === 'eth_call') {
      const d = params[0].data
      const sel = d.slice(0, 10)
      if (sel === READ.decimals) result = '0x' + w(6)
      else if (sel === READ.symbol) result = '0x' + usdc
      else if (sel === READ.claimsPaused) result = '0x' + w(paused ? 1 : 0)
      else if (sel === READ.isClaimed) result = '0x' + w(claimed.has(`${Number(BigInt('0x' + d.slice(10, 74)))}:${Number(BigInt('0x' + d.slice(74, 138)))}`) ? 1 : 0)
      else if (sel === READ.rounds) {
        const r = rounds[Number(BigInt('0x' + d.slice(10, 74)))]
        result = '0x' + (r ? r.root.slice(2) + a(r.token) + w(r.start) + w(r.end) + w(r.closed ? 1 : 0) + w(r.total) + w(r.claimed ?? 0) : w(0).repeat(7))
      }
    }
    return { ok: true, json: async () => ({ jsonrpc: '2.0', id: 1, result }) }
  }
}

const KEYS = ['0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d', '0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a'] // public anvil test keys, never funded
const ADDRS = KEYS.map(addressOfKeyForTest)
function claimsWorld() {
  const db = openDb()
  const owner = one(db, 'select * from members where id = ?', c.ensureOwner(db, NOW * 1000 - 9e9, { sub: 'owner-sub' }))
  const mk = (email, role) => {
    const m = c.invite(db, NOW * 1000 - 9e9, owner, { email, role })
    return c.memberForSignIn(db, NOW * 1000 - 9e9, { sub: `sub-${m.id}`, email, emailVerified: true, name: email.split('@')[0] })
  }
  const amb = mk('amb@x.org', 'ambassador')
  const other = mk('other@x.org', 'staff')
  const ch = pay.walletChallenge(db, NOW * 1000 - 8e9, amb, ADDRS[0])
  pay.setPayoutWallet(db, NOW * 1000 - 8e9, amb, { nonce: ch.nonce, signature: signPersonalForTest(ch.message, KEYS[0]) })
  const tree = buildRound({ contract: CONTRACT, roundId: 1, token: BASE_USDC, lines: [{ account: ADDRS[0], amount: '25000000' }, ...lines.slice(0, 3)], start: 0, end: END, label: '2026-12 team payouts', now: NOW })
  return { db, owner, amb, other, tree, cfg: claimsConfig({ TEAM_CLAIMS_CONTRACT: CONTRACT, TEAM_BASE_RPC: 'https://rpc.railhaus.xyz/gully-internal/evm/8453' }) }
}
const onchain = (tree, over = {}) => ({ 1: { root: tree.root, token: BASE_USDC, start: NOW - 3600, end: END, closed: false, total: tree.total, ...over } })

test('round file check: rebuilds every leaf, refuses tampering and files for another chain or contract', () => {
  const { tree, cfg } = claimsWorld()
  assert.equal(checkRoundFile(tree, cfg).claims.length, 4)
  const clone = () => JSON.parse(JSON.stringify(tree))
  const t1 = clone(); t1.claims[1].amount = String(BigInt(t1.claims[1].amount) + 1n); t1.total = String(BigInt(t1.total) + 1n)
  throwsCode(() => checkRoundFile(t1, cfg), 'bad_proof')
  const t2 = clone(); t2.claims[2].account = ADDRS[1]
  throwsCode(() => checkRoundFile(t2, cfg), 'bad_proof')
  const t3 = clone(); t3.total = '1'
  throwsCode(() => checkRoundFile(t3, cfg), 'bad_total')
  throwsCode(() => checkRoundFile({ ...clone(), chainId: 84532 }, cfg), 'wrong_chain')
  throwsCode(() => checkRoundFile({ ...clone(), contract: SAFE }, cfg), 'wrong_contract')
  const t4 = clone(); [t4.claims[0], t4.claims[1]] = [t4.claims[1], t4.claims[0]]
  throwsCode(() => checkRoundFile(t4, cfg), 'bad_index')
  throwsCode(() => checkRoundFile({ claims: [] }, cfg), 'bad_file')
})

test('register: owner only, token read on chain, same file twice is fine, another tree for the round is refused', async () => {
  const { db, owner, amb, tree, cfg } = claimsWorld()
  const reader = chainReader(cfg, fakeChain())
  await assert.rejects(registerRound(db, 1, amb, tree, cfg, reader), (e) => e.code === 'forbidden')
  await assert.rejects(registerRound(db, 1, owner, tree, cfg, chainReader(cfg, fakeChain({ down: true }))), (e) => e.code === 'not_read')
  assert.deepEqual(await registerRound(db, 1, owner, tree, cfg, reader), { roundId: 1, stored: true })
  assert.deepEqual(await registerRound(db, 2, owner, tree, cfg, reader), { roundId: 1, stored: false })
  const other = buildRound({ contract: CONTRACT, roundId: 1, token: BASE_USDC, lines: lines.slice(0, 2), start: 0, end: END, now: NOW })
  await assert.rejects(registerRound(db, 3, owner, other, cfg, reader), (e) => e.code === 'round_taken')
  await assert.rejects(registerRound(db, 3, owner, tree, claimsConfig({}), reader), (e) => e.code === 'not_connected')
  assert.equal(one(db, "select count(*) n from audit where action = 'claims.round'").n, 1)
})

test('my claims: only my own lines, state read from chain, calldata only when open', async () => {
  const { db, owner, amb, other, tree, cfg } = claimsWorld()
  await registerRound(db, 1, owner, tree, cfg, chainReader(cfg, fakeChain()))
  const at = (fetchImpl, who = amb) => myClaims(db, NOW * 1000, who, cfg, chainReader(cfg, fetchImpl))
  // not funded yet
  let r = await at(fakeChain())
  assert.equal(r.claims.length, 1)
  assert.deepEqual([r.claims[0].state, r.claims[0].data, r.claims[0].symbol, r.claims[0].amount], ['waiting', null, 'USDC', '25000000'])
  assert.ok(!JSON.stringify(r).includes(lines[0].account.slice(2, 12)), 'no other person in my answer')
  // open
  r = await at(fakeChain({ rounds: onchain(tree) }))
  assert.equal(r.claims[0].state, 'open')
  assert.equal(r.claims[0].data, claimData(1, tree.claims[0]))
  // claimed, paused, ended, closed, a different root on chain, chain down
  assert.equal((await at(fakeChain({ rounds: onchain(tree), claimed: new Set(['1:0']) }))).claims[0].state, 'claimed')
  assert.equal((await at(fakeChain({ rounds: onchain(tree), paused: true }))).claims[0].state, 'paused')
  assert.equal((await at(fakeChain({ rounds: onchain(tree, { end: NOW - 1 }) }))).claims[0].state, 'ended')
  assert.equal((await at(fakeChain({ rounds: onchain(tree, { closed: true, end: NOW - 1 }), claimed: new Set(['1:0']) }))).claims[0].state, 'claimed')
  assert.equal((await at(fakeChain({ rounds: onchain(tree, { start: NOW + 60 }) }))).claims[0].state, 'soon')
  assert.equal((await at(fakeChain({ rounds: onchain(tree, { root: '0x' + 'ab'.repeat(32) }) }))).claims[0].state, 'mismatch')
  assert.equal((await at(fakeChain({ down: true }))).claims[0].state, 'not_read')
  assert.equal((await at(fakeChain({ chainId: 84532, rounds: onchain(tree) }))).claims[0].state, 'not_read', 'a wrong chain is never read as data')
  // somebody with no line
  assert.equal((await at(fakeChain({ rounds: onchain(tree) }), other)).claims.length, 0)
  // not connected
  const off = await myClaims(db, NOW * 1000, amb, claimsConfig({}), null)
  assert.deepEqual([off.connected, off.claims.length], [false, 0])
  // owner list: claimed / total from chain
  const l = await listRounds(db, NOW * 1000, cfg, chainReader(cfg, fakeChain({ rounds: onchain(tree, { claimed: '25000000' }) })))
  assert.deepEqual([l.rounds.length, l.rounds[0].state, l.rounds[0].claimed, l.rounds[0].total], [1, 'open', '25000000', tree.total])
})

test('API: /api/claims for every role, rounds owner only, not connected without a contract', async () => {
  const app = createApp({ DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'team-claims-')), TEAM_DEV_LOGIN: '1', TEAM_OWNER_SUB: 'owner-sub' })
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r))
  const base = `http://127.0.0.1:${app.server.address().port}`
  try {
    const owner = one(app.db, "select * from members where role = 'owner'")
    c.invite(app.db, Date.now(), owner, { email: 'a@x.org', role: 'ambassador' })
    const as = async (who) => {
      const cookie = (await fetch(`${base}/auth/dev?as=${who}`, { redirect: 'manual' })).headers.get('set-cookie').split(';')[0]
      const me = await (await fetch(`${base}/api/me`, { headers: { cookie } })).json()
      return { me, call: (p, body) => fetch(base + p, body === undefined ? { headers: { cookie } } : { method: 'POST', headers: { cookie, 'content-type': 'application/json', 'x-csrf': me.csrf }, body: JSON.stringify(body) }) }
    }
    const a = await as('a@x.org')
    assert.equal(a.me.areas.claims, true)
    const mine = await (await a.call('/api/claims')).json()
    assert.deepEqual([mine.connected, mine.claims.length], [false, 0])
    assert.match(mine.why, /not deployed yet/)
    assert.equal((await a.call('/api/claims/rounds')).status, 403)
    assert.equal((await a.call('/api/claims/rounds', { round: {} })).status, 403)
    const o = await as(owner.email)
    const r = await o.call('/api/claims/rounds', { round: round() })
    assert.equal(r.status, 400)
    assert.equal((await r.json()).code, 'not_connected')
  } finally {
    app.server.close()
  }
})

// Owner 2026-12-21 (TEAM-VERIFY #259): chain-verified tasks earn points of kind 'onchain' (default 8). They are paid
// like post and listing points: the pay run carries them, so the claims round built from that run carries them too.
test('onchain points are paid like post and listing points: run line -> claims round leaf', () => {
  const DAYMS = 86_400_000
  const T = NOW * 1000
  const db = openDb()
  const owner = one(db, 'select * from members where id = ?', c.ensureOwner(db, T - 90 * DAYMS, { sub: 'owner-sub' }))
  const inv = c.invite(db, T - 90 * DAYMS, owner, { email: 'amb@x.org', role: 'ambassador' })
  const amb = c.memberForSignIn(db, T - 90 * DAYMS, { sub: `sub-${inv.id}`, email: 'amb@x.org', emailVerified: true, name: 'amb' })
  const old = T - 40 * DAYMS // past the hold
  assert.equal(c.award(db, old, amb.id, 'post', 'task:1'), 5)
  assert.equal(c.award(db, old, amb.id, 'listing', 'task:2'), 8)
  assert.equal(c.award(db, old, amb.id, 'onchain', 'task:3'), 8)
  assert.equal(c.award(db, old, amb.id, 'onchain', 'task:3'), 0, 'one transaction counts once')
  const ch = pay.walletChallenge(db, T - 5 * DAYMS, amb, ADDRS[0])
  pay.setPayoutWallet(db, T - 5 * DAYMS, amb, { nonce: ch.nonce, signature: signPersonalForTest(ch.message, KEYS[0]) })
  c.saveSettings(db, T, owner, { marketing_safe: SAFE, terms_counsel_ok: 1, rate_usd_per_point: 1, cap_payout_month_usd: 1000, min_payout_usd: 10, cap_batch_usd: 5000 })
  registerPayer(db, T, owner) // the switch needs the registered paying wallet (owner 2026-12-28)
  pay.setPayoutsOpen(db, T, owner, true)
  const month = new Date(T).toISOString().slice(0, 7)
  const run = pay.runDetail(db, pay.buildRun(db, T, owner, month).id)
  const line = run.lines.find((l) => l.wallet.toLowerCase() === ADDRS[0].toLowerCase())
  assert.equal(line.cents, (5 + 8 + 8) * 100, 'post 5 + listing 8 + onchain 8 points at $1')
  const ls = linesFromRun(run)
  assert.deepEqual(ls.map((l) => [l.account.toLowerCase(), l.amount]), [[ADDRS[0].toLowerCase(), String(21n * 1_000_000n)]])
  const r = buildRound({ contract: CONTRACT, roundId: 1, token: BASE_USDC, lines: ls, start: 0, end: END, now: NOW })
  assert.equal(r.total, '21000000')
  assert.ok(verify(r.claims[0].proof, r.root, leafHash({ chainId: 8453, contract: CONTRACT, roundId: 1, index: 0, account: ADDRS[0], amount: 21_000_000n })))
  // the weekly and settings views count them too
  const wk = c.weekly(db, old + 1000, owner, {})
  assert.equal(wk.people.find((x) => x.id === amb.id).points, 21, 'weekly counts onchain points')
  const ins = c.settingsInsights(db, old + 1000)
  assert.equal(ins.pointsDaily.reduce((a, [, v]) => a + v, 0), 21, 'points issued chart counts onchain points')
})

if (process.env.FIXTURE_OUT) {
  const r = round()
  const f = safeBatchFile(r, { safe: SAFE, createdAt: 0 })
  fs.writeFileSync(process.env.FIXTURE_OUT, JSON.stringify({
    $comment: 'Made by website team/scripts/test-claims.mjs (FIXTURE_OUT). Replayed on a Base fork by test/fork/TeamClaimsBase.fork.t.sol.',
    contract: CONTRACT, safe: SAFE, roundId: r.roundId, root: r.root, total: r.total, end: r.end, now: NOW,
    batch: f.transactions.map((t) => ({ to: t.to, value: t.value, data: t.data })),
    claims: r.claims.map((c) => ({ index: c.index, account: c.account, amount: c.amount, proof: c.proof })),
  }, null, 1) + '\n')
}

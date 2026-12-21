// Team claims round builder tests (node --test team/scripts/test-claims.mjs). No network.
// The same builder writes the fixture that gully-ops l3/gully-core/packages/team-claims/test/fork/TeamClaimsBase.fork.t.sol
// replays on a Base fork against the real contract and real USDC (FIXTURE_OUT=<file> node team/scripts/test-claims.mjs).
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { test } from 'node:test'
import { BASE_USDC } from '../server/chain.mjs'
import { NATIVE, SEL, buildRound, claimData, createRoundData, leafHash, linesFromRun, safeBatchFile, verify } from '../server/claims.mjs'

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

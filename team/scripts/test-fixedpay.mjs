// Fixed weekly pay and the Monday run paid from the owner's own wallet (owner rules of 2026-12-28).
// node --test team/scripts/test-fixedpay.mjs. No network: Base is scripts/fake-base.mjs (recorded contract answers,
// simulated transfers).
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import * as c from '../server/core.mjs'
import * as pay from '../server/pay.mjs'
import * as fixed from '../server/fixedpay.mjs'
import * as payrun from '../server/payrun.mjs'
import * as tg from '../server/telegram.mjs'
import { createApp } from '../server/app.mjs'
import { BASE_USDC, usdcUnits } from '../server/chain.mjs'
import { all, one, openDb, run } from '../server/db.mjs'
import { openPayouts } from '../server/open-payouts.mjs'
import { addDays, startOfDay } from '../server/time.mjs'
import { addressOfKeyForTest, keccak256Hex, signPersonalForTest } from '../server/vendor/evm-sig.mjs'
import { DISPERSE, fakeBase } from './fake-base.mjs'
import { PAYER, PAYER_KEY, registerPayer } from './pay-helpers.mjs'

const H = 3_600_000
const D = 24 * H
const MIN = 60_000
// Monday 2026-12-28, 10:00 Pacific: the day the team starts
const T0 = Date.parse('2026-12-28T18:00:00Z')
const MON = '2026-12-28'
const NEXT = '2027-01-04' // the first Monday run
const T1 = startOfDay(NEXT) + 9 * H
// Public test keys (anvil accounts 1-3, 5-6): never funded, never used outside tests.
const K = ['0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d', '0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a', '0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6', '0x8b3a350cf5c34c9194ca85829a2df0ec3153be0318b5e2d3348e872092edffba', '0x92db14e403b83dfe3df233f83dfa3a0d7096f21ca9b0d6d6b8d88b2b4ec1564e']
const A = K.map(addressOfKeyForTest)
const throwsCode = (fn, code) => assert.throws(fn, (e) => e.code === code || assert.fail(`expected ${code}, got ${e.code}: ${e.message}`))
const rejectsCode = (p, code) => assert.rejects(p, (e) => e.code === code || assert.fail(`expected ${code}, got ${e.code}: ${e.message}`))
const sel = (s) => keccak256Hex(new TextEncoder().encode(s)).slice(0, 10)

function world({ people = 3 } = {}) {
  const db = openDb()
  const get = (id) => one(db, 'select * from members where id = ?', id)
  const owner = get(c.ensureOwner(db, T0 - 60 * D, { sub: 'owner-sub' }))
  const add = (email, role = 'ambassador') => {
    const m = c.invite(db, T0 - 60 * D, owner, { email, role })
    return c.memberForSignIn(db, T0 - 60 * D, { sub: `sub-${m.id}`, email, emailVerified: true, name: email.split('@')[0] })
  }
  const w = { db, owner, get, m: Array.from({ length: people }, (_, i) => add(`p${i}@x.org`, i === 1 ? 'staff' : 'ambassador')) }
  w.prove = (m, key, now) => {
    const ch = pay.walletChallenge(db, now, get(m.id), addressOfKeyForTest(key))
    return pay.setPayoutWallet(db, now, get(m.id), { nonce: ch.nonce, signature: signPersonalForTest(ch.message, key) })
  }
  w.plan = (m, weeklyUsd, extra = {}, now = T0) => fixed.setPlan(db, now, owner, m.id, { weeklyUsd, startDay: MON, ...extra })
  return w
}
/** A world with payouts on, three people on $100, $25 and $60 a week from Monday, wallets signed, and a fake Base. */
function paying({ fund = 1_000_00n } = {}) {
  const w = world()
  registerPayer(w.db, T0, w.owner)
  pay.setPayoutsOpen(w.db, T0, w.owner, true)
  w.plan(w.m[0], 100)
  w.plan(w.m[1], 25)
  w.plan(w.m[2], 60)
  w.m.forEach((m, i) => w.prove(m, K[i], T0 + H))
  w.base = fakeBase({ time: T1 - 100 * 2000 })
  w.base.fund(PAYER, { usdc: fund * 10_000n })
  w.R = payrun.baseReader({ rpcUrl: 'https://rpc.test/evm/8453', fetchImpl: w.base.fetch })
  w.build = (now = T1, cutDay = NEXT) => fixed.buildRun(w.db, now, { cutDay, fromBlock: w.base.st.block, ownerId: w.owner.id })
  w.lines = (id) => all(w.db, 'select * from payouts where batch_id = ? order by id', id)
  /** One full step the way the browser does it: ask, the wallet sends, the hash goes back. -> { out, hash } */
  w.step = async (id, now, { mine = true } = {}) => {
    const out = await payrun.ask(w.db, now, w.owner, id, w.R)
    if (!out.tx) return { out }
    const hash = w.base.send(out.tx, { mine })
    payrun.sent(w.db, now, w.owner, out.round.id, { token: out.round.token, txHash: hash })
    return { out, hash }
  }
  /** Approve and pay the whole run. -> the last check */
  w.payAll = async (id, now = T1) => {
    const a = await w.step(id, now)
    assert.equal(a.out.round.step, 'approve')
    w.base.advance(3)
    assert.equal((await payrun.check(w.db, now + MIN, w.R)).round.state, 'done')
    const s = await w.step(id, now + 2 * MIN)
    assert.equal(s.out.round.step, 'send')
    w.base.advance(3)
    return payrun.check(w.db, now + 3 * MIN, w.R)
  }
  return w
}

/* ------------------------------------------------------------- earning --- */

test('day share: Monday to Sunday add up to the weekly amount for every amount, in whole cents, no drift', () => {
  const week = Array.from({ length: 7 }, (_, i) => addDays(MON, i))
  for (const cents of [1, 6, 7, 100, 2500, 9999, 10000, 12345, 33333, 100000, 5_000_000]) {
    const shares = week.map((d) => fixed.dayShare(cents, d))
    assert.equal(shares.reduce((a, b) => a + b, 0), cents, `${cents} a week`)
    assert.ok(shares.every((s) => Number.isInteger(s) && Math.abs(s - cents / 7) < 1), 'each day is the seventh, to the cent')
  }
  // 52 weeks of $100 are exactly $5,200.00
  let sum = 0
  for (let i = 0; i < 364; i++) sum += fixed.dayShare(10000, addDays(MON, i))
  assert.equal(sum, 520000)
  assert.deepEqual(week.map((d) => fixed.dayShare(10000, d)), [1428, 1429, 1428, 1429, 1428, 1429, 1429])
})

test('earning: a start mid-week, a pause, an end day and a change of amount pay the right days only (Pacific days)', () => {
  const w = world({ people: 5 })
  const [wed, paused, ended, raised, late] = w.m
  w.plan(wed, 100, { startDay: '2026-12-30' }) // starts Wednesday: Wed to Sun
  w.plan(paused, 70)
  fixed.setPlan(w.db, T0 + 2 * D, w.owner, paused.id, { weeklyUsd: 70, startDay: MON, paused: true }) // paused from Wednesday
  fixed.setPlan(w.db, T0 + 4 * D, w.owner, paused.id, { weeklyUsd: 70, startDay: MON, paused: false }) // back on Friday
  w.plan(ended, 140, { endDay: '2026-12-31' }) // Monday to Thursday
  w.plan(raised, 70)
  fixed.setPlan(w.db, T0 + 3 * D, w.owner, raised.id, { weeklyUsd: 140, startDay: MON }) // $70 a week, $140 from Thursday
  // saved on Tuesday 07:30 UTC, which is still Monday 23:30 in Los Angeles: the plan counts from Monday
  fixed.setPlan(w.db, Date.parse('2026-12-29T07:30:00Z'), w.owner, late.id, { weeklyUsd: 70, startDay: '2026-12-29' })
  assert.equal(one(w.db, 'select from_day from fixed_plans where member_id = ?', late.id).from_day, MON)
  for (const [m, k] of w.m.map((m, i) => [m, K[i]])) w.prove(m, k, T0)
  c.saveSettings(w.db, T0, w.owner, { min_payout_usd: 1 })
  const e = fixed.expected(w.db, NEXT)
  const by = Object.fromEntries(e.lines.map((l) => [l.memberId, l]))
  assert.deepEqual([by[wed.id].days, by[wed.id].cents], [5, 1428 + 1429 + 1428 + 1429 + 1429])
  assert.deepEqual([by[paused.id].days, by[paused.id].cents], [5, 5000], 'Monday, Tuesday, then Friday to Sunday')
  assert.deepEqual([by[ended.id].days, by[ended.id].cents], [4, 8000])
  assert.deepEqual([by[raised.id].days, by[raised.id].cents], [7, 3000 + 8000], 'three days at $70 a week, four at $140')
  assert.deepEqual([by[late.id].days, by[late.id].cents], [6, 6000], 'Tuesday to Sunday')
  assert.equal(e.week, '2026-W53')
  assert.equal(e.totalCents, e.lines.reduce((a, l) => a + l.cents, 0))
  // a removed person earns nothing from the day they were removed, and what they earned before is still due
  c.removeMember(w.db, T0 + 2 * D, w.owner, late.id) // removed Wednesday: Tuesday only... and Monday is before the start
  const after = fixed.expected(w.db, NEXT).lines.find((l) => l.memberId === late.id)
  assert.deepEqual([after.days, after.cents], [1, 1000])
})

test('DST: the week with the 23-hour day and the week with the 25-hour day pay the full weekly amount; the run is cut at Monday 00:00 Pacific', () => {
  const w = world()
  w.plan(w.m[0], 100)
  w.prove(w.m[0], K[0], T0)
  registerPayer(w.db, T0, w.owner)
  pay.setPayoutsOpen(w.db, T0, w.owner, true)
  // spring forward: Sunday 2027-03-14 has 23 hours. The run of Monday 03-15 pays the week 03-08 to 03-14.
  fixed.buildRun(w.db, startOfDay('2027-03-08'), { cutDay: '2027-03-08', fromBlock: 10, ownerId: w.owner.id })
  const spring = fixed.expected(w.db, '2027-03-15').lines[0]
  assert.deepEqual([spring.fromDay, spring.toDay, spring.days, spring.cents], ['2027-03-08', '2027-03-14', 7, 10000])
  assert.equal(startOfDay('2027-03-15'), Date.parse('2027-03-15T07:00:00Z'), 'Monday 00:00 Pacific, on summer time')
  assert.equal(fixed.dueCut(w.db, startOfDay('2027-03-15') - 1000), null, 'Sunday 23:59:59: not yet')
  assert.equal(fixed.dueCut(w.db, startOfDay('2027-03-15')), '2027-03-15', 'Monday 00:00:00: due')
  fixed.buildRun(w.db, startOfDay('2027-03-15'), { cutDay: '2027-03-15', fromBlock: 11, ownerId: w.owner.id })
  // fall back: Sunday 2027-11-07 has 25 hours
  fixed.buildRun(w.db, startOfDay('2027-11-01'), { cutDay: '2027-11-01', fromBlock: 12, ownerId: w.owner.id })
  const fall = fixed.expected(w.db, '2027-11-08').lines[0]
  assert.deepEqual([fall.fromDay, fall.toDay, fall.days, fall.cents], ['2027-11-01', '2027-11-07', 7, 10000])
  assert.equal(startOfDay('2027-11-08'), Date.parse('2027-11-08T08:00:00Z'), 'Monday 00:00 Pacific, on winter time')
})

test('plan rules: only the owner sets an amount; history in plain words and in the audit log; days in a run never change', () => {
  const w = world()
  const m = w.m[0]
  throwsCode(() => fixed.setPlan(w.db, T0, w.get(w.m[1].id), m.id, { weeklyUsd: 100, startDay: MON }), 'forbidden')
  throwsCode(() => fixed.setPlan(w.db, T0, w.get(m.id), m.id, { weeklyUsd: 100, startDay: MON }), 'forbidden')
  throwsCode(() => fixed.setPlan(w.db, T0, w.owner, w.owner.id, { weeklyUsd: 100, startDay: MON }), 'owner')
  for (const bad of [0, -5, 'x', 50_001, 10.001]) throwsCode(() => fixed.setPlan(w.db, T0, w.owner, m.id, { weeklyUsd: bad, startDay: MON }), 'bad_value')
  throwsCode(() => fixed.setPlan(w.db, T0, w.owner, m.id, { weeklyUsd: 100, startDay: '2026-02-30' }), 'bad_day')
  throwsCode(() => fixed.setPlan(w.db, T0, w.owner, m.id, { weeklyUsd: 100, startDay: MON, endDay: '2026-12-20' }), 'bad_day')
  throwsCode(() => fixed.setPlan(w.db, T0, w.owner, m.id, { weeklyUsd: 100, startDay: MON, payout: 'hourly' }), 'bad_payout')
  throwsCode(() => fixed.setPlan(w.db, T0, w.owner, m.id, { weeklyUsd: 100, startDay: '2026-09-01' }), 'bad_day') // more than 60 days back
  const p1 = w.plan(m, 100, { note: 'Agreed on the call' })
  assert.deepEqual([p1.plan.weeklyCents, p1.plan.payout, p1.plan.paused, p1.plan.startDay, p1.plan.endDay], [10000, 'weekly', false, MON, null])
  assert.equal(w.plan(m, 100, { note: 'Agreed on the call' }).history.length, 1, 'saving the same thing twice is one row')
  fixed.setPlan(w.db, T0 + D, w.owner, m.id, { weeklyUsd: 125, startDay: MON, note: 'Raise' })
  fixed.setPlan(w.db, T0 + 2 * D, w.owner, m.id, { weeklyUsd: 125, startDay: MON, note: 'Raise', paused: true, payout: 'monthly' })
  const h = fixed.personPlan(w.db, T0 + 2 * D, w.owner, m.id).history
  assert.equal(h.length, 3)
  assert.match(h[0].words, /paused/)
  assert.match(h[0].words, /first Monday of each month/)
  assert.match(h[1].words, /\$100\.00 to \$125\.00 a week.*Counts from 2026-12-29/)
  assert.match(h[2].words, /Set to \$100\.00 a week from 2026-12-28/)
  const audits = all(w.db, "select detail from audit where action = 'pay.fixed' order by id").map((r) => JSON.parse(r.detail))
  assert.equal(audits.length, 3)
  assert.deepEqual([audits[1].from.weeklyCents, audits[1].to.weeklyCents, audits[1].countsFrom], [10000, 12500, '2026-12-29'])
  // days already in a run never change: a change cannot count from a day a run covers
  const w2 = paying()
  w2.build()
  throwsCode(() => fixed.setPlan(w2.db, T1, w2.owner, w2.m[0].id, { weeklyUsd: 500, startDay: MON, fromDay: '2026-12-30' }), 'covered')
  fixed.setPlan(w2.db, T1, w2.owner, w2.m[0].id, { weeklyUsd: 500, startDay: MON }) // from today (Monday 01-04) is fine
  assert.equal(fixed.verifyRun(w2.db, 1).ok, true, 'and the built run still matches the plans')
})

test('a person on a fixed plan earns no money from points, and is in no Safe run', () => {
  const w = world()
  const amb = w.m[0]
  c.saveSettings(w.db, T0, w.owner, { marketing_safe: '0xde709f2102306220921060314715629080e2fb77', rate_usd_per_point: 0.5, cap_payout_month_usd: 500, min_payout_usd: 10 })
  registerPayer(w.db, T0, w.owner)
  pay.setPayoutsOpen(w.db, T0, w.owner, true)
  w.prove(amb, K[0], T0 - 3 * D)
  run(w.db, "insert into points (ts, member_id, kind, ref, points) values (?,?,'signup','r1',300)", T0 - 30 * D, amb.id)
  // without a plan: the points would be money ($150) and a Safe run line
  assert.equal(c.balance(w.db, T0, amb.id).availableCents, 15000)
  assert.deepEqual(pay.previewRun(w.db, T0, w.owner, '2026-12').lines.map((l) => [l.memberId, l.kind, l.cents]), [[amb.id, 'points', 15000]])
  w.plan(amb, 100)
  const b = c.balance(w.db, T0, amb.id)
  assert.deepEqual([b.total, b.available, b.availableCents, b.expectedCents, b.rate, b.fixedPlan], [300, 300, 0, 0, 0, true], 'the points stay as a record, worth nothing')
  assert.deepEqual(pay.previewRun(w.db, T0, w.owner, '2026-12').lines, [])
  assert.equal(c.award(w.db, T0, amb.id, 'signup', 'r2') > 0, true, 'points are still counted')
  // the Monday run pays the weekly amount only
  const e = fixed.expected(w.db, NEXT)
  assert.deepEqual(e.lines.map((l) => [l.memberId, l.cents]), [[amb.id, 10000]])
})

/* ------------------------------------------------------------- the run --- */

test('Monday run: every person with days, amount and wallet; no wallet and under the minimum roll to next Monday with the reason; monthly waits for the first Monday', () => {
  const w = world({ people: 5 })
  const [full, small, nowallet, monthly, soon] = w.m
  registerPayer(w.db, T0, w.owner)
  pay.setPayoutsOpen(w.db, T0, w.owner, true)
  w.plan(full, 100)
  w.plan(small, 25, { startDay: '2026-12-30' }) // 5 days of $25 a week = $17.86, under the $25 minimum
  w.plan(nowallet, 60)
  w.plan(monthly, 70, { payout: 'monthly' })
  w.plan(soon, 80, { startDay: '2027-01-11' })
  for (const [m, k] of [[full, K[0]], [small, K[1]], [monthly, K[3]], [soon, K[4]]]) w.prove(m, k, T0)
  // the run of the first Monday of January: monthly is in it
  const e = fixed.expected(w.db, NEXT)
  assert.deepEqual(e.lines.map((l) => [l.member, l.days, l.cents, l.wallet]), [['p0', 7, 10000, A[0]], ['p3', 7, 7000, A[3]]])
  assert.deepEqual(e.rolled.map((r) => [r.member, r.cents, r.reason]), [
    ['p1', 1786, 'Under the $25.00 minimum. It rolls to next Monday.'],
    ['p2', 6000, 'No payout wallet yet. It rolls to next Monday.'],
    ['p4', 0, 'Starts on 2027-01-11.'],
  ])
  // what each person sees on their home: earned so far, the next payout day and amount, and why it would wait
  const mine = fixed.myPay(w.db, T0 + 2 * D + H, w.get(full.id)) // Wednesday
  assert.deepEqual([mine.plan.weeklyCents, mine.earnedCents, mine.nextRunDay, mine.nextCents, mine.waits], [10000, 1428 + 1429 + 1428, NEXT, 10000, null])
  assert.equal(fixed.myPay(w.db, T0 + 2 * D, w.get(nowallet.id)).waits, 'wallet')
  const id = fixed.buildRun(w.db, T1, { cutDay: NEXT, fromBlock: 100, ownerId: w.owner.id })
  const v = payrun.runView(w.db, id)
  assert.deepEqual([v.week, v.fromDay, v.toDay, v.totalCents, v.payer, v.check.ok], ['2026-W53', '2026-12-28', '2027-01-03', 17000, PAYER, true])
  // next Monday: the rolled days are paid with the new week ($17.86 + $25 and two weeks of $60 once the wallet is there);
  // monthly now waits for the first Monday of February
  w.prove(nowallet, K[2], T1 + D)
  run(w.db, "update payouts set status = 'paid', paid_at = ? where batch_id = ?", T1, id)
  fixed.settleBatch(w.db, id)
  const e2 = fixed.expected(w.db, '2027-01-11')
  assert.deepEqual(e2.lines.map((l) => [l.member, l.days, l.cents, l.fromDay, l.toDay]), [['p0', 7, 10000, '2027-01-04', '2027-01-10'], ['p1', 12, 1786 + 2500, '2026-12-28', '2027-01-10'], ['p2', 14, 12000, '2026-12-28', '2027-01-10']])
  assert.deepEqual(e2.rolled.map((r) => [r.member, r.reason]), [['p3', 'Paid monthly. Next in the run of 2027-02-01.'], ['p4', 'Starts on 2027-01-11.']])
  assert.equal(fixed.nextMonthlyRun('2027-01-04'), '2027-02-01')
  assert.throws(() => w.plan(soon, 80, { payout: 'daily' }), (e) => e.code === 'bad_payout')
  assert.deepEqual(fixed.expected(w.db, '2027-01-18').lines.find((l) => l.member === 'p4').cents, 8000)
  const w3 = world()
  w3.plan(w3.m[0], 100)
  assert.equal(fixed.myPay(w3.db, T0, w3.get(w3.m[0].id)).waits, 'wallet')
  assert.equal(fixed.myPay(w3.db, T0, w3.get(w3.m[1].id)), null, 'no plan: nothing to show')
  assert.deepEqual([fixed.myPay(w.db, T0, w.get(monthly.id)).nextRunDay, fixed.myPay(w.db, T1 + D, w.get(monthly.id)).nextRunDay], [NEXT, '2027-02-01'])
})

test('Monday build: due at 00:00 Pacific, once; an unpaid older run rolls into the new one; leaving a person out rolls their days; off while payouts are off', () => {
  const w = paying()
  assert.equal(fixed.dueCut(w.db, T0), null, 'nothing was earned before this Monday')
  assert.equal(fixed.dueCut(w.db, startOfDay(NEXT) - 1000), null)
  assert.equal(fixed.dueCut(w.db, startOfDay(NEXT)), NEXT)
  pay.setPayoutsOpen(w.db, T0, w.owner, false)
  assert.equal(fixed.dueCut(w.db, startOfDay(NEXT)), null, 'payouts off: nothing is built')
  throwsCode(() => w.build(), 'payouts_off')
  pay.setPayoutsOpen(w.db, T0, w.owner, true)
  throwsCode(() => fixed.buildRun(w.db, T1, { cutDay: '2027-01-11', fromBlock: 5, ownerId: w.owner.id }), 'bad_day') // a Monday that has not started
  throwsCode(() => fixed.buildRun(w.db, T1, { cutDay: '2027-01-05', fromBlock: 5, ownerId: w.owner.id }), 'bad_day') // not a Monday
  throwsCode(() => fixed.buildRun(w.db, T1, { cutDay: NEXT, fromBlock: null, ownerId: w.owner.id }), 'base_unread')
  const id = w.build()
  assert.equal(fixed.dueCut(w.db, T1 + H), null, 'built once for this Monday')
  assert.deepEqual(w.lines(id).map((l) => [l.cents, l.days, l.from_day, l.to_day, l.wallet, l.units, l.token, l.basis]), [[10000, 7, MON, '2027-01-03', A[0], '100000000', BASE_USDC, 'weekly_fixed'], [2500, 7, MON, '2027-01-03', A[1], '25000000', BASE_USDC, 'weekly_fixed'], [6000, 7, MON, '2027-01-03', A[2], '60000000', BASE_USDC, 'weekly_fixed']])
  // the owner leaves one person out: their days roll
  throwsCode(() => fixed.leaveOut(w.db, T1, w.get(w.m[0].id), w.lines(id)[1].id), 'forbidden')
  fixed.leaveOut(w.db, T1, w.owner, w.lines(id)[1].id)
  const v = payrun.runView(w.db, id)
  assert.deepEqual([v.totalCents, v.lines.length, v.check.ok], [16000, 2, true])
  assert.deepEqual(v.rolled.map((r) => [r.member, r.reason]), [['p1', 'Left out of this run. It rolls to next Monday.']])
  // nobody paid it: next Monday the old run closes and everything is in the new one
  const T2 = startOfDay('2027-01-11') + H
  assert.equal(fixed.dueCut(w.db, T2), '2027-01-11')
  const id2 = w.build(T2, '2027-01-11')
  assert.equal(one(w.db, 'select status from batches where id = ?', id).status, 'cancelled')
  assert.deepEqual(w.lines(id2).map((l) => [l.cents, l.days, l.from_day, l.to_day]), [[20000, 14, MON, '2027-01-10'], [5000, 14, MON, '2027-01-10'], [12000, 14, MON, '2027-01-10']])
  assert.ok(one(w.db, "select 1 from audit where action = 'payrun.rolled'"))
})

test('blocking check: a tampered amount, wallet, days, token or total stops the prompt, and so does a run over the limit', async () => {
  const w = paying()
  const id = w.build()
  const line = w.lines(id)[0]
  const tamper = async (sql, ...a) => {
    const before = one(w.db, 'select * from payouts where id = ?', line.id)
    const beforeB = one(w.db, 'select * from batches where id = ?', id)
    run(w.db, sql, ...a)
    const v = fixed.verifyRun(w.db, id)
    assert.equal(v.ok, false, sql)
    await rejectsCode(payrun.ask(w.db, T1, w.owner, id, w.R), 'batch_mismatch')
    run(w.db, 'update payouts set cents = ?, units = ?, wallet = ?, days = ?, to_day = ?, token = ?, member_id = ? where id = ?', before.cents, before.units, before.wallet, before.days, before.to_day, before.token, before.member_id, line.id)
    run(w.db, 'update batches set total_cents = ?, safe = ? where id = ?', beforeB.total_cents, beforeB.safe, id)
    return v.problems
  }
  assert.match((await tamper('update payouts set cents = 99900, units = ? where id = ?', usdcUnits(99900).toString(), line.id))[0], /the run says \$999\.00 for 7 days, the plan says \$100\.00 for 7 days/)
  assert.match((await tamper('update payouts set units = ? where id = ?', '999000000', line.id))[0], /does not send exactly \$100\.00/)
  assert.match((await tamper('update payouts set wallet = ? where id = ?', A[4], line.id))[0], /their signed wallet is/)
  await tamper('update payouts set days = 9 where id = ?', line.id)
  await tamper("update payouts set to_day = '2027-01-09' where id = ?", line.id)
  await tamper('update payouts set token = ? where id = ?', A[4], line.id)
  await tamper('update batches set total_cents = 5 where id = ?', id)
  await tamper('update batches set safe = ? where id = ?', A[4], id)
  // a second line for the same person
  run(w.db, "insert into payouts (member_id, batch_id, kind, points, cents, rate, wallet, status, created_at, basis, asset, token, units, decimals, from_day, to_day, days) values (?,?,'fixed',0,100,0,?,'ready',?,'weekly_fixed','USDC',?,?,6,?,?,1)", w.m[0].id, id, A[0], T1, BASE_USDC, '1000000', '2027-01-03', '2027-01-03')
  assert.match(fixed.verifyRun(w.db, id).problems.join(' '), /in this run twice/)
  run(w.db, 'delete from payouts where id = (select max(id) from payouts)')
  assert.equal(fixed.verifyRun(w.db, id).ok, true, 'put back: the run matches the plans')
  assert.equal(w.base.st.txs.size, 0, 'nothing reached a wallet')
  // the limit for one run: $185 is over a $150 limit; the owner raises it (it is his setting)
  c.saveSettings(w.db, T1, w.owner, { cap_batch_usd: 150 })
  assert.match(fixed.verifyRun(w.db, id).problems[0], /still has \$185\.00 to pay, over the \$150\.00 limit for one run/)
  await rejectsCode(payrun.ask(w.db, T1, w.owner, id, w.R), 'batch_mismatch')
  c.saveSettings(w.db, T1, w.owner, { cap_batch_usd: 2000 })
  // a plan-side change makes the built run wrong too: the minimum raised above a line, or a wallet changed after the build
  c.saveSettings(w.db, T1, w.owner, { min_payout_usd: 30 })
  assert.match(fixed.verifyRun(w.db, id).problems[0], /p1 is in the run with \$25\.00, but the plans and wallets no longer put them in it/)
  c.saveSettings(w.db, T1, w.owner, { min_payout_usd: 25 })
  w.prove(w.m[2], K[4], T1 + MIN)
  assert.match(fixed.verifyRun(w.db, id).problems[0], /p2: the run pays .* their signed wallet is/)
  const id2 = w.build(T1 + 2 * MIN) // built again: the new wallet, flagged
  assert.equal(fixed.verifyRun(w.db, id2).ok, true)
  assert.equal(payrun.runView(w.db, id2).lines.find((l) => l.member === 'p2').walletChangedAt, T1 + MIN)
})

/* -------------------------------------------------------------- paying --- */

test('the contract and the calldata: the selectors, the pinned Disperse code and USDC are what Base answers', async () => {
  assert.equal(payrun.SEL.disperseTokenSimple, sel('disperseTokenSimple(address,address[],uint256[])'))
  assert.equal(payrun.SEL.approve, sel('approve(address,uint256)'))
  assert.equal(payrun.SEL.allowance, sel('allowance(address,address)'))
  assert.equal(payrun.SEL.transfer, sel('transfer(address,uint256)'))
  assert.equal(payrun.SEL.balanceOf, sel('balanceOf(address)'))
  assert.equal(BASE_USDC, '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913')
  assert.equal(payrun.DISPERSE, DISPERSE)
  const rec = JSON.parse(fs.readFileSync(new URL('./fixtures/base-pay/base-8453.json', import.meta.url), 'utf8'))
  // the recorded Base code hashes to the pinned value once the compiler's metadata tail is cut off
  const body = rec.disperse.code.slice(2).replace(/a165627a7a72305820[0-9a-f]{64}0029$/, '')
  assert.equal(keccak256Hex(Buffer.from(body, 'hex')), payrun.DISPERSE_CODE_KECCAK)
  assert.ok(rec.disperse.code.includes(payrun.SEL.disperseTokenSimple.slice(2)), 'the function is in the code')
  const base = fakeBase()
  const R = payrun.baseReader({ rpcUrl: 'https://rpc.test/evm/8453', fetchImpl: base.fetch })
  assert.equal(await R.disperseOk(), true)
  assert.deepEqual(await R.usdcOk(), { ok: true, decimals: 6, symbol: 'USDC' })
  base.st.disperseCode = rec.disperse.code.replace('51ba162c', '51ba162d')
  assert.equal(await R.disperseOk(), false, 'any other code is refused')
  base.st.disperseCode = '0x'
  assert.equal(await R.disperseOk(), false)
  // disperseTokenSimple(token, [a, b], [1, 2]) laid out by hand
  const d = payrun.disperseData(BASE_USDC, [A[0], A[1]], ['1', '2'])
  const words = d.slice(10).match(/.{64}/g)
  assert.deepEqual(words.map((x) => BigInt('0x' + x)), [BigInt(BASE_USDC), 0x60n, 0xc0n, 2n, BigInt(A[0]), BigInt(A[1]), 2n, 1n, 2n])
  assert.equal(payrun.approveData(DISPERSE, 5n), '0x095ea7b3' + DISPERSE.slice(2).toLowerCase().padStart(64, '0') + '5'.padStart(64, '0'))
})

test('payer: registered by its own signature only; any other signer is refused; a transfer from another address never pays a line', async () => {
  const w = world()
  throwsCode(() => payrun.payerChallenge(w.db, T0, w.get(w.m[0].id), PAYER), 'forbidden')
  throwsCode(() => payrun.payerChallenge(w.db, T0, w.owner, '0x12'), 'bad_address')
  const ch = payrun.payerChallenge(w.db, T0, w.owner, PAYER)
  assert.match(ch.message, /I pay the team from this wallet\.\nWallet: 0x15d3/)
  throwsCode(() => payrun.setPayer(w.db, T0, w.owner, { nonce: ch.nonce, signature: signPersonalForTest(ch.message, K[0]) }), 'bad_signature')
  throwsCode(() => payrun.setPayer(w.db, T0, w.owner, { nonce: ch.nonce, signature: signPersonalForTest(ch.message, PAYER_KEY) }), 'stale') // one use
  const ch2 = payrun.payerChallenge(w.db, T0, w.owner, PAYER)
  throwsCode(() => payrun.setPayer(w.db, T0, w.get(w.m[0].id), { nonce: ch2.nonce, signature: signPersonalForTest(ch2.message, PAYER_KEY) }), 'forbidden')
  throwsCode(() => pay.setPayoutWallet(w.db, T0, w.owner, { nonce: ch2.nonce, signature: signPersonalForTest(ch2.message, PAYER_KEY) }), 'stale') // not a payout wallet either
  assert.deepEqual(payrun.setPayer(w.db, T0, w.owner, { nonce: ch2.nonce, signature: signPersonalForTest(ch2.message, PAYER_KEY) }), { payer: PAYER, payerAt: T0 })
  // a member's wallet challenge cannot register a payer
  const wc = pay.walletChallenge(w.db, T0, w.get(w.m[0].id), A[0])
  throwsCode(() => payrun.setPayer(w.db, T0, w.owner, { nonce: wc.nonce, signature: signPersonalForTest(wc.message, K[0]) }), 'stale')
  assert.deepEqual(JSON.parse(one(w.db, "select detail from audit where action = 'payer.set'").detail), { from: null, to: PAYER })

  // every transaction is built for the registered payer; money from anyone else, or another amount, pays nothing
  const p = paying()
  const id = p.build()
  const other = A[4]
  p.base.fund(other, { usdc: 500_000_000n })
  p.base.send({ from: other, to: BASE_USDC, data: payrun.transferData(A[0], '100000000') }) // right wallet and amount, wrong sender
  p.base.send({ from: PAYER, to: BASE_USDC, data: payrun.transferData(A[0], '99999999') }) // the payer, one unit short
  p.base.send({ from: PAYER, to: BASE_USDC, data: payrun.transferData(A[4], '100000000') }) // the payer, another wallet
  p.base.advance(3)
  const out = await payrun.ask(p.db, T1, p.owner, id, p.R)
  assert.deepEqual(out.paidIds, [])
  assert.equal(out.tx.from, PAYER)
  assert.deepEqual(p.lines(id).map((l) => l.status), ['ready', 'ready', 'ready'])
  // changing the payer while a prompt is open is refused; after that the built run no longer matches and is blocked
  throwsCode(() => registerPayer(p.db, T1, p.owner, K[4]), 'in_flight')
  payrun.rejected(p.db, T1, p.owner, out.round.id, { token: out.round.token })
  registerPayer(p.db, T1, p.owner, K[4])
  await rejectsCode(payrun.ask(p.db, T1, p.owner, id, p.R), 'batch_mismatch')
})

test('pay: an exact approval, then one transaction; each line is paid only from its own Base log; the allowance ends at 0; alerts and the ledger follow', async () => {
  const w = paying()
  for (const m of [...w.m, w.owner]) run(w.db, 'update members set tg_user_id = ?, tg_linked_at = ? where id = ?', `tg${m.id}`, T0, m.id)
  const id = w.build()
  assert.equal(tg.collect(w.db, T1), 0) // cursors start now
  const a = await payrun.ask(w.db, T1, w.owner, id, w.R)
  // step 1: approve Disperse for exactly the total, nothing more
  assert.deepEqual([a.round.step, a.tx.from, a.tx.to, a.tx.value, a.tx.chainId], ['approve', PAYER, BASE_USDC, '0x0', '0x2105'])
  assert.equal(a.tx.data, payrun.approveData(DISPERSE, 185_000_000n))
  assert.deepEqual([a.review.totalCents, a.review.lines, a.review.contract], [18500, 3, DISPERSE])
  const h1 = w.base.send(a.tx)
  payrun.sent(w.db, T1, w.owner, a.round.id, { token: a.round.token, txHash: h1 })
  assert.equal((await payrun.check(w.db, T1, w.R)).round.state, 'confirming', 'mined, not yet two blocks deep')
  w.base.advance(3)
  assert.equal((await payrun.check(w.db, T1 + MIN, w.R)).round.state, 'done')
  assert.equal(w.base.allowance(PAYER), 185_000_000n)
  assert.deepEqual(w.lines(id).map((l) => l.status), ['ready', 'ready', 'ready'], 'an approval pays nobody')
  // step 2: one transaction, built by the server: disperseTokenSimple(USDC, the three wallets, the three amounts)
  const s = await payrun.ask(w.db, T1 + 2 * MIN, w.owner, id, w.R)
  assert.deepEqual([s.round.step, s.tx.to], ['send', DISPERSE])
  assert.equal(s.tx.data, payrun.disperseData(BASE_USDC, [A[0], A[1], A[2]], ['100000000', '25000000', '60000000']))
  const h2 = w.base.send(s.tx)
  payrun.sent(w.db, T1 + 2 * MIN, w.owner, s.round.id, { token: s.round.token, txHash: h2 })
  assert.deepEqual(w.lines(id).map((l) => l.status), ['ready', 'ready', 'ready'], 'a hash from the browser pays nobody')
  w.base.advance(3)
  const done = await payrun.check(w.db, T1 + 3 * MIN, w.R)
  assert.deepEqual([done.round.state, done.paidIds.length], ['done', 3])
  assert.deepEqual(w.lines(id).map((l) => [l.status, l.tx_hash]), [['paid', h2], ['paid', h2], ['paid', h2]])
  assert.deepEqual([w.base.usdcOf(A[0]), w.base.usdcOf(A[1]), w.base.usdcOf(A[2])], [100_000_000n, 25_000_000n, 60_000_000n])
  assert.equal(w.base.allowance(PAYER), 0n, 'the approval ended with the run')
  assert.equal(w.base.usdcOf(PAYER), 1_000_00n * 10_000n - 185_000_000n)
  assert.equal(one(w.db, 'select status from batches where id = ?', id).status, 'paid')
  // each paid line has its own Transfer log from the payer, and the ledger equals the chain
  const logs = all(w.db, 'select * from chain_transfers order by log_index')
  assert.deepEqual(logs.map((l) => [l.from_addr, l.to_addr, l.units, l.payout_id]), w.lines(id).map((l) => [PAYER.toLowerCase(), l.wallet.toLowerCase(), l.units, l.id]))
  assert.equal(pay.reconcile(w.db).ok, true)
  assert.deepEqual(c.myPayouts(w.db, w.m[0].id).map((p) => [p.status, p.txHash, p.cents, p.basis, p.days]), [['paid', h2, 10000, 'weekly_fixed', 7]])
  // the person is told on Telegram (once), the owner saw "run ready"; nothing left to ask
  tg.collect(w.db, T1 + 4 * MIN)
  const box = (m) => all(w.db, 'select kind, text from tg_outbox where member_id = ? order by id', m.id)
  assert.deepEqual(box(w.m[0]).filter((x) => x.kind === 'paid').map((x) => x.text), ['Paid: $100.00 reached your wallet on Base.'])
  assert.deepEqual(await payrun.ask(w.db, T1 + 5 * MIN, w.owner, id, w.R).catch((e) => e.code), 'bad_state')
  // the methods the server used are reads only
  assert.deepEqual([...new Set(w.base.st.calls)].filter((m) => !['eth_chainId', 'eth_blockNumber', 'eth_call', 'eth_getBalance', 'eth_getTransactionCount', 'eth_gasPrice', 'eth_getCode', 'eth_estimateGas', 'eth_getLogs', 'eth_getBlockByNumber', 'eth_getTransactionReceipt', 'eth_getTransactionByHash'].includes(m)), [])
  // the next week pays again, once
  const T2 = startOfDay('2027-01-11') + H
  const id2 = w.build(T2, '2027-01-11')
  assert.equal((await w.payAll(id2, T2)).round.state, 'done')
  assert.deepEqual([w.base.usdcOf(A[0]), w.base.usdcOf(A[1]), w.base.usdcOf(A[2])], [200_000_000n, 50_000_000n, 120_000_000n])
})

test('no double pay: a replayed answer, a second window, a reload in the middle of the prompt, a retry after release, and a late first transaction', async () => {
  const w = paying()
  const id = w.build()
  const a = await payrun.ask(w.db, T1, w.owner, id, w.R)
  // a second window (or the same request again) gets the round that is already open, never a second prompt
  const again = await payrun.ask(w.db, T1, w.owner, id, w.R)
  assert.deepEqual([again.resume, again.round.id, 'tx' in again, 'token' in again.round], [true, a.round.id, false, false])
  assert.equal(all(w.db, 'select id from pay_rounds').length, 1)
  assert.throws(() => run(w.db, "insert into pay_rounds (batch_id, step, state, live, token_hash, payer, total_units, line_ids, calldata, asked_at, ask_block) values (1,'send','asked',1,'x','x','1','[]','0x',1,1)"), /UNIQUE/, 'the database itself allows one live round')
  // nothing about the run may change while a prompt is open
  throwsCode(() => fixed.leaveOut(w.db, T1, w.owner, w.lines(id)[0].id), 'in_flight')
  throwsCode(() => w.build(T1 + MIN), 'in_flight')
  assert.equal(fixed.dueCut(w.db, startOfDay('2027-01-11')), null)
  // the answer of the wallet: only with this window's token, one hash, the same answer twice is one answer
  const h1 = w.base.send(a.tx)
  throwsCode(() => payrun.sent(w.db, T1, w.owner, a.round.id, { token: 'f'.repeat(36), txHash: h1 }), 'bad_token')
  throwsCode(() => payrun.sent(w.db, T1, w.get(w.m[0].id), a.round.id, { token: a.round.token, txHash: h1 }), 'forbidden')
  throwsCode(() => payrun.sent(w.db, T1, w.owner, a.round.id, { token: a.round.token, txHash: '0x12' }), 'bad_hash')
  payrun.sent(w.db, T1, w.owner, a.round.id, { token: a.round.token, txHash: h1 })
  assert.equal(payrun.sent(w.db, T1, w.owner, a.round.id, { token: a.round.token, txHash: h1 }).txHash, h1)
  throwsCode(() => payrun.sent(w.db, T1, w.owner, a.round.id, { token: a.round.token, txHash: '0x' + 'ab'.repeat(32) }), 'locked')
  throwsCode(() => payrun.rejected(w.db, T1, w.owner, a.round.id, { token: a.round.token }), 'bad_state')
  w.base.advance(3)
  await payrun.check(w.db, T1 + MIN, w.R)

  // the pay step: the wallet is asked, then the page is reloaded before any answer reaches the server
  const s1 = await payrun.ask(w.db, T1 + 2 * MIN, w.owner, id, w.R)
  assert.equal(s1.round.step, 'send')
  assert.equal((await payrun.check(w.db, T1 + 2 * MIN + 10_000, w.R)).round.state, 'wallet')
  const lost = await payrun.check(w.db, T1 + 4 * MIN, w.R)
  assert.deepEqual([lost.round.state, lost.round.canRelease], ['no_answer', false], 'not yet three minutes')
  await rejectsCode(payrun.release(w.db, T1 + 4 * MIN, w.owner, s1.round.id, w.R), 'not_yet')
  await rejectsCode(payrun.release(w.db, T1 + 6 * MIN, w.get(w.m[0].id), s1.round.id, w.R), 'forbidden')
  // while something of the owner's is still waiting on Base it cannot be released either
  const waiting = w.base.send({ from: PAYER, to: PAYER, data: '0x' }, { mine: false })
  assert.equal((await payrun.check(w.db, T1 + 6 * MIN, w.R)).round.canRelease, false)
  w.base.mine(waiting)
  const free = await payrun.check(w.db, T1 + 6 * MIN, w.R)
  assert.deepEqual([free.round.state, free.round.canRelease], ['no_answer', true])
  assert.equal((await payrun.release(w.db, T1 + 6 * MIN, w.owner, s1.round.id, w.R)).round.state, 'released')
  // asked again: the allowance is still exactly the total, so it is the pay step again, with no new approval
  const s2 = await payrun.ask(w.db, T1 + 7 * MIN, w.owner, id, w.R)
  assert.deepEqual([s2.round.step, s2.tx.data === s1.tx.data, s2.round.id !== s1.round.id], ['send', true, true])
  const h2 = w.base.send(s2.tx)
  payrun.sent(w.db, T1 + 7 * MIN, w.owner, s2.round.id, { token: s2.round.token, txHash: h2 })
  w.base.advance(3)
  assert.equal((await payrun.check(w.db, T1 + 8 * MIN, w.R)).round.state, 'done')
  // the first prompt's transaction arrives late after all: Base refuses it, the exact allowance is used up
  const late = w.base.send(s1.tx)
  assert.equal(w.base.st.txs.get(late).receipt.status, '0x0')
  assert.deepEqual([w.base.usdcOf(A[0]), w.base.usdcOf(A[1]), w.base.usdcOf(A[2])], [100_000_000n, 25_000_000n, 60_000_000n], 'each person once')
  // the old window's token is dead, a stale answer changes nothing, and reading Base again pays nothing twice
  throwsCode(() => payrun.sent(w.db, T1 + 9 * MIN, w.owner, s1.round.id, { token: s1.round.token, txHash: late }), 'bad_state')
  w.base.advance(5)
  assert.deepEqual(await payrun.check(w.db, T1 + 9 * MIN, w.R), { round: null, paidIds: [] })
  assert.equal(all(w.db, 'select 1 from chain_transfers').length, 3)
  assert.equal(pay.reconcile(w.db).ok, true)

  // the other reload: the wallet did send, but the browser died before the hash came back. Base is read; no second prompt.
  const x = paying()
  const idx = x.build()
  await x.step(idx, T1)
  x.base.advance(3)
  await payrun.check(x.db, T1 + MIN, x.R)
  const sx = await payrun.ask(x.db, T1 + 2 * MIN, x.owner, idx, x.R)
  x.base.send(sx.tx) // sent by the wallet, never reported
  x.base.advance(3)
  const found = await payrun.check(x.db, T1 + 2 * MIN + 20_000, x.R)
  assert.deepEqual([found.round.state, found.paidIds.length], ['done', 3])
  assert.deepEqual(x.lines(idx).map((l) => l.status), ['paid', 'paid', 'paid'])
  await rejectsCode(payrun.ask(x.db, T1 + 3 * MIN, x.owner, idx, x.R), 'bad_state')

  // a hash that is not this payment (any other transaction of the owner) proves nothing
  const y = paying()
  const idy = y.build()
  await y.step(idy, T1)
  y.base.advance(3)
  await payrun.check(y.db, T1 + MIN, y.R)
  const sy = await payrun.ask(y.db, T1 + 2 * MIN, y.owner, idy, y.R)
  const unrelated = y.base.send({ from: PAYER, to: BASE_USDC, data: payrun.transferData(A[4], '185000000') })
  payrun.sent(y.db, T1 + 2 * MIN, y.owner, sy.round.id, { token: sy.round.token, txHash: unrelated })
  y.base.advance(3)
  const no = await payrun.check(y.db, T1 + 6 * MIN, y.R)
  assert.equal(no.round.state, 'not_seen')
  assert.deepEqual(y.lines(idy).map((l) => l.status), ['ready', 'ready', 'ready'])
})

test('a payment made by hand from the paying wallet counts once: the line is paid from its log and is not in the transaction', async () => {
  const w = paying()
  const id = w.build()
  w.base.send({ from: PAYER, to: BASE_USDC, data: payrun.transferData(A[1], '25000000') }) // the owner pays p1 by hand
  w.base.advance(3)
  const a = await payrun.ask(w.db, T1, w.owner, id, w.R)
  assert.equal(a.paidIds.length, 1)
  assert.deepEqual(w.lines(id).map((l) => l.status), ['ready', 'paid', 'ready'])
  assert.equal(a.tx.data, payrun.approveData(DISPERSE, 160_000_000n), 'the approval is for what is left, exactly')
  const h = w.base.send(a.tx)
  payrun.sent(w.db, T1, w.owner, a.round.id, { token: a.round.token, txHash: h })
  w.base.advance(3)
  await payrun.check(w.db, T1 + MIN, w.R)
  const s = await w.step(id, T1 + 2 * MIN)
  assert.equal(s.out.tx.data, payrun.disperseData(BASE_USDC, [A[0], A[2]], ['100000000', '60000000']))
  w.base.advance(3)
  await payrun.check(w.db, T1 + 3 * MIN, w.R)
  assert.deepEqual([w.base.usdcOf(A[0]), w.base.usdcOf(A[1]), w.base.usdcOf(A[2])], [100_000_000n, 25_000_000n, 60_000_000n])
  // a log pays one line, once: the same amount to the same wallet next week is a new line and needs a new log
  const T2 = startOfDay('2027-01-11') + H
  const id2 = w.build(T2, '2027-01-11')
  const a2 = await payrun.ask(w.db, T2, w.owner, id2, w.R)
  assert.deepEqual([a2.paidIds, w.lines(id2).map((l) => l.status)], [[], ['ready', 'ready', 'ready']])
})

test('states: rejected, reverted, sped up, cancelled in the wallet, never seen; short of USDC, short of gas, a wallet Base refuses; wrong chain, wrong code, Base down', async () => {
  // rejected in the wallet: closed at once, nothing sent, asked again cleanly
  const w = paying()
  const id = w.build()
  const a = await payrun.ask(w.db, T1, w.owner, id, w.R)
  throwsCode(() => payrun.rejected(w.db, T1, w.owner, a.round.id, { token: 'nope' }), 'bad_token')
  assert.deepEqual([payrun.rejected(w.db, T1, w.owner, a.round.id, { token: a.round.token }).state, fixed.liveRound(w.db)], ['released', null])
  assert.equal(w.base.st.txs.size, 0)
  // reverted on Base: closed as failed, nothing paid
  await w.step(id, T1 + MIN)
  w.base.advance(3)
  await payrun.check(w.db, T1 + 2 * MIN, w.R)
  const s = await payrun.ask(w.db, T1 + 3 * MIN, w.owner, id, w.R)
  w.base.st.usdc.set(PAYER.toLowerCase(), 1n) // the wallet is emptied between the dry run and the transaction
  const hf = w.base.send(s.tx)
  payrun.sent(w.db, T1 + 3 * MIN, w.owner, s.round.id, { token: s.round.token, txHash: hf })
  w.base.advance(3)
  const failed = await payrun.check(w.db, T1 + 4 * MIN, w.R)
  assert.deepEqual([failed.round.state, failed.round.note], ['failed', 'The transaction failed on Base. Nothing was paid by it.'])
  assert.deepEqual(w.lines(id).map((l) => l.status), ['ready', 'ready', 'ready'])
  // short of USDC: said with the amounts, before any prompt
  const short = await payrun.ask(w.db, T1 + 5 * MIN, w.owner, id, w.R).catch((e) => e)
  assert.deepEqual([short.code, short.message], ['short_usdc', 'Your wallet holds $0.00 in USDC on Base and this run needs $185.00. Add $185.00 first.'])
  w.base.fund(PAYER, { usdc: 500_000_000n, eth: 0n })
  await rejectsCode(payrun.ask(w.db, T1 + 5 * MIN, w.owner, id, w.R), 'short_gas')
  w.base.fund(PAYER, { usdc: 500_000_000n })
  // a wallet Base refuses (a blocked address): named before any prompt; left out, the rest is paid
  w.base.st.blocked.add(A[1].toLowerCase())
  const bad = await payrun.ask(w.db, T1 + 5 * MIN, w.owner, id, w.R).catch((e) => e)
  assert.deepEqual([bad.code, /payment to p1\./.test(bad.message)], ['line_fails', true])
  fixed.leaveOut(w.db, T1 + 5 * MIN, w.owner, w.lines(id)[1].id)
  // sped up in the wallet: the hash is replaced by another one that pays the same lines
  const ap = await w.step(id, T1 + 6 * MIN) // the approval for the new total ($160)
  assert.equal(ap.out.tx.data, payrun.approveData(DISPERSE, 160_000_000n))
  w.base.advance(3)
  await payrun.check(w.db, T1 + 7 * MIN, w.R)
  const sp = await w.step(id, T1 + 8 * MIN, { mine: false })
  assert.equal((await payrun.check(w.db, T1 + 8 * MIN + 5000, w.R)).round.state, 'waiting')
  w.base.replace(sp.hash, sp.out.tx) // same payment, new hash
  w.base.advance(3)
  assert.equal((await payrun.check(w.db, T1 + 9 * MIN, w.R)).round.state, 'waiting', 'seen once: not decided on one read')
  const fast = await payrun.check(w.db, T1 + 10 * MIN + 5000, w.R)
  assert.deepEqual([fast.round.state, fast.round.note, fast.paidIds.length], ['done', 'Paid by the transaction that replaced it in your wallet. Read on Base.', 2])
  assert.deepEqual([w.base.usdcOf(A[0]), w.base.usdcOf(A[2])], [100_000_000n, 60_000_000n])

  // cancelled in the wallet: the hash is replaced by a transaction that pays nothing; closed, then asked again
  const x = paying()
  const idx = x.build()
  await x.step(idx, T1)
  x.base.advance(3)
  await payrun.check(x.db, T1 + MIN, x.R)
  const sx = await x.step(idx, T1 + 2 * MIN, { mine: false })
  assert.equal((await payrun.check(x.db, T1 + 2 * MIN + 3000, x.R)).round.state, 'waiting') // the page reads Base every few seconds
  x.base.replace(sx.hash, null)
  x.base.advance(3)
  await payrun.check(x.db, T1 + 3 * MIN, x.R)
  const gone = await payrun.check(x.db, T1 + 4 * MIN + 5000, x.R)
  assert.deepEqual([gone.round.state, gone.round.note], ['released', 'Replaced or cancelled in your wallet. Base shows no payment from it.'])
  assert.deepEqual(x.lines(idx).map((l) => l.status), ['ready', 'ready', 'ready'])
  // never seen on Base (dropped): it waits three minutes, then the owner may close it and ask again
  const sd = await x.step(idx, T1 + 5 * MIN, { mine: false })
  x.base.drop(sd.hash)
  assert.equal((await payrun.check(x.db, T1 + 6 * MIN, x.R)).round.state, 'waiting')
  const dropped = await payrun.check(x.db, T1 + 9 * MIN, x.R)
  assert.deepEqual([dropped.round.state, dropped.round.canRelease], ['not_seen', true])
  await payrun.release(x.db, T1 + 9 * MIN, x.owner, sd.out.round.id, x.R)
})

test('states, continued: after a dropped transaction the run is paid on the next try, once', async () => {
  const x = paying()
  const idx = x.build()
  await x.step(idx, T1)
  x.base.advance(3)
  await payrun.check(x.db, T1 + MIN, x.R)
  const sd = await x.step(idx, T1 + 5 * MIN, { mine: false })
  x.base.drop(sd.hash)
  assert.equal((await payrun.check(x.db, T1 + 6 * MIN, x.R)).round.state, 'waiting')
  const dropped = await payrun.check(x.db, T1 + 9 * MIN, x.R)
  assert.deepEqual([dropped.round.state, dropped.round.canRelease], ['not_seen', true])
  await payrun.release(x.db, T1 + 9 * MIN, x.owner, sd.out.round.id, x.R)
  const again = await x.step(idx, T1 + 10 * MIN)
  assert.equal(again.out.round.step, 'send')
  x.base.advance(3)
  assert.equal((await payrun.check(x.db, T1 + 11 * MIN, x.R)).round.state, 'done')
  assert.deepEqual([x.base.usdcOf(A[0]), x.base.usdcOf(A[1]), x.base.usdcOf(A[2])], [100_000_000n, 25_000_000n, 60_000_000n])
  // wrong chain, wrong contract code, Base down: nothing is asked of the wallet, said in plain words
  const y = paying()
  const idy = y.build()
  y.base.st.chainId = 1
  await rejectsCode(payrun.ask(y.db, T1, y.owner, idy, y.R), 'base_unread')
  y.base.st.chainId = 8453
  y.base.st.disperseCode = '0x6080'
  await rejectsCode(payrun.ask(y.db, T1, y.owner, idy, y.R), 'contract_check')
  y.base.st.disperseCode = JSON.parse(fs.readFileSync(new URL('./fixtures/base-pay/base-8453.json', import.meta.url), 'utf8')).disperse.code
  y.base.st.down = true
  const down = await payrun.ask(y.db, T1, y.owner, idy, y.R).catch((e) => e)
  assert.deepEqual([down.code, down.status], ['base_unread', 503])
  assert.equal(fixed.liveRound(y.db), null)
  // Base goes down while a round is open: the round stays, nothing is decided
  y.base.st.down = false
  const a = await payrun.ask(y.db, T1, y.owner, idy, y.R)
  y.base.st.down = true
  const blind = await payrun.check(y.db, T1 + 10 * MIN, y.R)
  assert.deepEqual([blind.round.unread, blind.round.canRelease, fixed.liveRound(y.db).id], [true, false, a.round.id])
  await rejectsCode(payrun.release(y.db, T1 + 10 * MIN, y.owner, a.round.id, y.R), 'base_unread')
  // payouts switched off in the middle: no new prompt
  y.base.st.down = false
  payrun.rejected(y.db, T1, y.owner, a.round.id, { token: a.round.token })
  pay.setPayoutsOpen(y.db, T1, y.owner, false)
  await rejectsCode(payrun.ask(y.db, T1, y.owner, idy, y.R), 'payouts_off')
  await rejectsCode(payrun.ask(y.db, T1, y.get(y.m[0].id), idy, y.R), 'forbidden')
})

test('a leftover allowance is removed with the run: when nothing is left to pay the next prompt sets it to 0', async () => {
  const w = paying()
  const id = w.build()
  await w.step(id, T1) // approved $185
  w.base.advance(3)
  await payrun.check(w.db, T1 + MIN, w.R)
  // the owner then pays everyone by hand instead
  for (const [i, u] of [[0, '100000000'], [1, '25000000'], [2, '60000000']]) w.base.send({ from: PAYER, to: BASE_USDC, data: payrun.transferData(A[i], u) })
  w.base.advance(3)
  const a = await payrun.ask(w.db, T1 + 2 * MIN, w.owner, id, w.R)
  assert.deepEqual([a.paidIds.length, a.round.step, a.tx.data], [3, 'approve', payrun.approveData(DISPERSE, 0n)])
  const h = w.base.send(a.tx)
  payrun.sent(w.db, T1 + 2 * MIN, w.owner, a.round.id, { token: a.round.token, txHash: h })
  w.base.advance(3)
  assert.equal((await payrun.check(w.db, T1 + 3 * MIN, w.R)).round.state, 'done')
  assert.equal(w.base.allowance(PAYER), 0n)
})

/* ------------------------------------------------------ wallet changes --- */

test('wallet change: no waiting time; the person and the owner are alerted; the pay run line says "wallet changed on"', () => {
  const w = paying()
  for (const m of [...w.m, w.owner]) run(w.db, 'update members set tg_user_id = ?, tg_linked_at = ? where id = ?', `tg${m.id}`, T0, m.id)
  const m = w.m[0]
  const v = w.prove(m, K[4], T0 + 2 * D)
  assert.deepEqual([v.wallet, v.saved, v.replaced], [A[4], true, A[0]])
  assert.equal(tg.walletChanged(w.db, T0 + 2 * D, w.get(m.id), v.wallet, v.replaced, 9), 2)
  const box = all(w.db, "select member_id, text, link from tg_outbox where kind = 'wallet' order by id")
  assert.deepEqual(box.map((b) => b.member_id), [m.id, w.owner.id])
  assert.match(box[0].text, /^Your payout wallet is now 0x976E…0aa9 \(it was 0x7099…79C8\)\. If you did not do this/)
  assert.match(box[1].text, /^p0 changed their payout wallet: 0x976E…0aa9 \(it was 0x7099…79C8\)\. The next pay run shows it on their line\.$/)
  assert.equal(box[1].link, `/people/${m.id}`)
  assert.equal(tg.walletChanged(w.db, T0 + 2 * D, w.get(m.id), v.wallet, v.replaced, 9), 0, 'one change, one alert each')
  const [, , ownerText] = pay.walletChangeOwnerMail('boss@x.org', w.get(m.id), v.wallet, v.replaced, 'https://team.gullylabs.xyz')
  assert.match(ownerText, /New wallet: 0x976E.*\nOld wallet: 0x7099/)
  // changed two days ago, in Monday's run all the same (no 48-hour or any other wait), with the flag on the line
  const e = fixed.expected(w.db, NEXT)
  const line = e.lines.find((l) => l.memberId === m.id)
  assert.deepEqual([line.wallet, line.walletChangedAt, line.cents], [A[4], T0 + 2 * D, 10000])
  assert.equal(e.lines.find((l) => l.memberId === w.m[1].id).walletChangedAt, null, 'a first wallet is not a change')
  const id = w.build()
  assert.equal(payrun.runView(w.db, id).lines[0].walletChangedAt, T0 + 2 * D)
  // a wallet set one second before the run is built is paid too
  const w2 = paying()
  w2.prove(w2.m[1], K[3], T1 - 1000)
  assert.equal(fixed.expected(w2.db, NEXT).lines.find((l) => l.memberId === w2.m[1].id).wallet, A[3])
  // once that wallet has been paid, the flag is gone
  run(w.db, "update payouts set status = 'paid', paid_at = ? where batch_id = ?", T1, id)
  fixed.settleBatch(w.db, id)
  assert.equal(fixed.expected(w.db, '2027-01-11').lines.find((l) => l.memberId === m.id).walletChangedAt, null)
})

test('a payment that lands after its run was rolled counts for those days, and is never paid again', async () => {
  const w = paying()
  const id = w.build()
  await w.step(id, T1)
  w.base.advance(3)
  await payrun.check(w.db, T1 + MIN, w.R)
  // the prompt stays open in the wallet: the portal is told nothing, the owner closes the step
  const s = await payrun.ask(w.db, T1 + 2 * MIN, w.owner, id, w.R)
  await payrun.check(w.db, T1 + 4 * MIN, w.R)
  await payrun.release(w.db, T1 + 6 * MIN, w.owner, s.round.id, w.R)
  // a week later the run is rolled into the next one, with two weeks for everybody
  const T2 = T1 + 7 * D
  const next = w.build(T2, '2027-01-11')
  assert.deepEqual(w.lines(next).map((l) => l.cents), [20000, 5000, 12000])
  // now the forgotten prompt is confirmed: week one is paid ($185)
  w.base.send(s.tx)
  w.base.advance(3)
  const e = await payrun.ask(w.db, T2 + MIN, w.owner, next, w.R).catch((x) => x)
  assert.deepEqual([e.code, /the run says \$200\.00 for 14 days, the plan says \$100\.00 for 7 days/.test(e.message)], ['batch_mismatch', true])
  assert.deepEqual(w.lines(id).map((l) => l.status), ['paid', 'paid', 'paid'])
  // built again: one week each, and in total everybody gets exactly two weeks
  const again = w.build(T2 + 2 * MIN, '2027-01-11')
  assert.deepEqual(w.lines(again).map((l) => l.cents), [10000, 2500, 6000])
  await w.payAll(again, T2 + 3 * MIN)
  assert.deepEqual([w.base.usdcOf(A[0]), w.base.usdcOf(A[1]), w.base.usdcOf(A[2])], [200_000_000n, 50_000_000n, 120_000_000n])
  // the same amount sent once more by hand for days already paid is the owner's own business, not a second line
  w.base.send({ from: PAYER, to: BASE_USDC, data: payrun.transferData(A[0], 100_000_000n) })
  w.base.advance(3)
  assert.deepEqual(await payrun.catchUp(w.db, T2 + 9 * MIN, w.R, w.base.st.block), [])
  assert.equal(one(w.db, "select count(*) n from payouts where member_id = ? and status = 'paid'", w.m[0].id).n, 2)
})

test('a payment made just before the Monday build is read first and not rolled as unpaid', async () => {
  const w = paying()
  const id = w.build()
  w.base.send({ from: PAYER, to: BASE_USDC, data: payrun.transferData(A[0], 100_000_000n) })
  w.base.advance(3)
  assert.equal((await payrun.catchUp(w.db, T1 + 7 * D, w.R, w.base.st.block)).length, 1)
  const next = w.build(T1 + 7 * D, '2027-01-11')
  assert.deepEqual(w.lines(next).map((l) => l.cents), [10000, 5000, 12000])
  assert.equal(w.lines(id)[0].status, 'paid')
})

test('the release opens payouts on the owner\'s word once: the log names nobody as having pressed, and a closed switch stays closed', () => {
  const w = world()
  assert.equal(openPayouts(w.db, T0), 'open')
  assert.equal(openPayouts(w.db, T0), 'already open')
  const rows = all(w.db, "select action, actor_id, detail from audit where action in ('counsel.cleared','payouts.open') order by id")
  assert.deepEqual(rows.map((r) => [r.action, r.actor_id]), [['counsel.cleared', null], ['payouts.open', null]])
  assert.match(rows[0].detail, /Counsel has not signed/)
  pay.setPayoutsOpen(w.db, T0, w.owner, false)
  assert.equal(openPayouts(w.db, T0), 'closed by the owner: left closed')
})

/* ---------------------------------------------------------------- HTTP --- */

test('HTTP: every pay-run route is the owner\'s and needs the CSRF token; the browser cannot supply an address or an amount; a member sees earned so far, the next payout day and the amount', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'team-fixed-'))
  const base = fakeBase({ time: T1 - 100 * 2000 })
  base.fund(PAYER, { usdc: 1_000_000_000n })
  const clock = { t: T0 }
  const mails = []
  const fetchImpl = async (u, o) => (String(u).includes('rpc.test') ? base.fetch(u, o) : { ok: false, status: 404, json: async () => ({}) })
  const app = createApp({ DATA_DIR: dir, TEAM_DEV_LOGIN: '1', TEAM_OWNER_SUB: 'owner-sub', TEAM_BASE_URL: 'https://team.gullylabs.xyz', TEAM_BASE_RPC: 'https://rpc.test/evm/8453' }, { fetchImpl, now: () => clock.t })
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r))
  const url = `http://127.0.0.1:${app.server.address().port}`
  void mails
  try {
    const owner = one(app.db, "select * from members where role = 'owner'")
    const m1 = c.invite(app.db, clock.t, owner, { email: 'a@x.org', role: 'ambassador' })
    const m2 = c.invite(app.db, clock.t, owner, { email: 'b@x.org', role: 'ambassador' })
    const as = async (email) => {
      const r = await fetch(`${url}/auth/dev?as=${email}`, { redirect: 'manual' })
      const cookie = r.headers.get('set-cookie').split(';')[0]
      const me = await (await fetch(`${url}/api/me`, { headers: { cookie } })).json()
      const f = (p, body, csrf = me.csrf) => fetch(url + p, body === undefined ? { headers: { cookie } } : { method: 'POST', headers: { cookie, 'content-type': 'application/json', 'x-csrf': csrf }, body: JSON.stringify(body) })
      f.json = async (p, body) => (await f(p, body)).json()
      return f
    }
    const a = await as('a@x.org')
    const o = await as('owner@gullylabs.xyz')
    // a member, and a request without the CSRF token, get nowhere on any of the routes
    const posts = [['/api/payer/challenge', { address: PAYER }], ['/api/payer', {}], [`/api/people/${m1.id}/fixed`, { weeklyUsd: 100, startDay: MON }], ['/api/payrun/build', {}], ['/api/payrun/check', {}], ['/api/payrun/1/ask', {}], ['/api/payrun/rounds/1/sent', {}], ['/api/payrun/rounds/1/rejected', {}], ['/api/payrun/rounds/1/release', {}], ['/api/payrun/lines/1/leave', {}], ['/api/payouts/open', { open: true }]]
    for (const [p, body] of posts) {
      assert.equal((await a(p, body)).status, 403, `member ${p}`)
      assert.equal((await o(p, body, 'wrong')).status, 403, `no csrf ${p}`)
      assert.equal((await fetch(url + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status, 401, `signed out ${p}`)
    }
    for (const p of ['/api/payrun', '/api/payrun/1', `/api/people/${m1.id}/fixed`]) assert.equal((await a(p)).status, 403, `member GET ${p}`)
    assert.equal(all(app.db, 'select 1 from fixed_plans').length, 0)
    // the owner: register the paying wallet by signature, set the amounts, people sign wallets, switch on
    assert.equal((await o('/api/payouts/open', { open: true })).status, 200)
    assert.equal((await o('/api/payrun/build', {})).status, 409, 'open, and still nothing can be built without a paying wallet')
    assert.equal((await o('/api/payouts/open', { open: false })).status, 200)
    const ch = await o.json('/api/payer/challenge', { address: PAYER })
    assert.equal((await o.json('/api/payer', { nonce: ch.nonce, signature: signPersonalForTest(ch.message, PAYER_KEY) })).payer, PAYER)
    assert.equal((await o('/api/settings', { payer_eoa: A[4] })).status, 200)
    assert.equal((await o.json('/api/payrun')).payer, PAYER, 'the settings form cannot change the paying wallet')
    assert.equal((await o.json(`/api/people/${m1.id}/fixed`, { weeklyUsd: 100, startDay: MON, note: 'Ambassador A' })).plan.weeklyCents, 10000)
    assert.equal((await o.json(`/api/people/${m2.id}/fixed`, { weeklyUsd: 25, startDay: MON })).plan.weeklyCents, 2500)
    assert.equal((await o(`/api/people/${m1.id}/fixed`, { weeklyUsd: -1, startDay: MON })).status, 400)
    const wch = await a.json('/api/wallet/challenge', { address: A[0] })
    const set = await a.json('/api/wallet', { nonce: wch.nonce, signature: signPersonalForTest(wch.message, K[0]) })
    assert.deepEqual([set.wallet, 'coolingOff' in set], [A[0], false])
    assert.equal((await o('/api/payouts/open', { open: true })).status, 200)
    // the member's home on Wednesday: earned so far, the next payout day and the amount
    clock.t = T0 + 2 * D
    const a2 = await as('a@x.org') // a session lasts 12 hours
    const o2 = await as('owner@gullylabs.xyz')
    const home = await a2.json('/api/home')
    assert.deepEqual([home.fixed.plan.weeklyCents, home.fixed.earnedCents, home.fixed.nextRunDay, home.fixed.nextCents, home.fixed.waits, home.fixed.payoutsOpen], [10000, 4285, NEXT, 10000, null, true])
    assert.equal((await o2.json('/api/home')).fixed, null)
    // Monday 00:00 Pacific: the run is built by the clock, with the person without a wallet rolled
    clock.t = startOfDay(NEXT) + 30_000
    await app.payrunTick()
    const a3 = await as('a@x.org')
    const o3 = await as('owner@gullylabs.xyz')
    const view = await o3.json('/api/payrun')
    assert.deepEqual([view.run.lines.map((l) => [l.member, l.days, l.cents, l.wallet]), view.run.rolled.map((r) => [r.member, r.reason]), view.run.check.ok], [[['a@x.org', 7, 10000, A[0]]], [['b@x.org', 'No payout wallet yet. It rolls to next Monday.']], true])
    assert.deepEqual([view.chain.ok, view.chain.usdcUnits, view.settings.minUsd, view.settings.capRunUsd], [true, '1000000000', 25, 2000])
    // the browser sends an address and an amount with "ask": they are ignored, the server builds the transaction
    const ask = await o3.json(`/api/payrun/${view.run.id}/ask`, { to: A[4], wallet: A[4], amount: '999999999', units: '999999999', cents: 99999900, from: A[4], lines: [{ wallet: A[4], units: '999999999' }] })
    assert.deepEqual([ask.tx.from, ask.tx.to, ask.tx.data], [PAYER, BASE_USDC, payrun.approveData(DISPERSE, 100_000_000n)])
    const h1 = base.send(ask.tx)
    assert.equal((await o3(`/api/payrun/rounds/${ask.round.id}/sent`, { token: 'x'.repeat(36), txHash: h1 })).status, 403)
    assert.equal((await o3(`/api/payrun/rounds/${ask.round.id}/sent`, { token: ask.round.token, txHash: h1 })).status, 200)
    base.advance(3)
    assert.equal((await o3.json('/api/payrun/check', {})).round.state, 'done')
    const ask2 = await o3.json(`/api/payrun/${view.run.id}/ask`, { wallet: A[4], units: '1' })
    assert.equal(ask2.tx.data, payrun.disperseData(BASE_USDC, [A[0]], ['100000000']))
    const h2 = base.send(ask2.tx)
    await o3(`/api/payrun/rounds/${ask2.round.id}/sent`, { token: ask2.round.token, txHash: h2 })
    assert.equal((await o3(`/api/payrun/rounds/${ask2.round.id}/sent`, { token: ask2.round.token, txHash: h2 })).status, 200, 'the same answer replayed')
    base.advance(3)
    assert.equal((await o3.json('/api/payrun/check', {})).round.state, 'done')
    assert.equal(base.usdcOf(A[0]), 100_000_000n)
    assert.equal(base.usdcOf(A[4]), 0n)
    const after = await o3.json(`/api/payrun/${view.run.id}`)
    assert.deepEqual([after.run.status, after.run.lines[0].status, after.run.lines[0].txHash], ['paid', 'paid', h2])
    assert.equal((await o3(`/api/payrun/${view.run.id}/ask`, {})).status, 409)
    // the member sees the payment with its transaction
    const mine = await a3.json('/api/me/pay')
    assert.deepEqual(mine.payouts.map((p) => [p.status, p.txHash, p.cents]), [['paid', h2, 10000]])
    assert.equal(mine.fixed.paidCents, 10000)
    // the Safe runs list does not mix the Monday runs in
    assert.deepEqual((await o3.json('/api/runs')).runs, [])
  } finally {
    await new Promise((r) => app.server.close(r))
  }
})

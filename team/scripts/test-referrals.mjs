// Referral rewards (owner rules of 2026-12-28): node --test team/scripts/test-referrals.mjs. No network.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import * as apply from '../server/apply.mjs'
import * as c from '../server/core.mjs'
import * as fixed from '../server/fixedpay.mjs'
import * as pay from '../server/pay.mjs'
import * as payrun from '../server/payrun.mjs'
import * as refs from '../server/referrals.mjs'
import * as applybot from '../server/applybot.mjs'
import * as bot from '../server/tgbot.mjs'
import { createApp } from '../server/app.mjs'
import { all, one, openDb, run } from '../server/db.mjs'
import { startOfDay } from '../server/time.mjs'
import { addressOfKeyForTest, signPersonalForTest } from '../server/vendor/evm-sig.mjs'
import { fakeBase } from './fake-base.mjs'
import { PAYER, registerPayer } from './pay-helpers.mjs'

const D = 86_400_000
const T0 = Date.parse('2026-12-28T18:00:00Z') // Monday 10:00 Pacific
const NEXT = '2027-01-04'
const T1 = startOfDay(NEXT) + 9 * 3_600_000
const TERMS = { ref_teammate_usd: 25, ref_teammate_tasks: 3, ref_teammate_days: 14, ref_customer_usd: 5, ref_cap_month_usd: 250 }
const K = ['0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d', '0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a']
const FORM = { name: 'Test Person', country: 'PT', timeZone: 'Europe/Lisbon', languages: 'English', x: '', telegram: '', help: ['posts'], rules: true }
const code = (fn, want) => assert.throws(fn, (e) => e.code === want || assert.fail(`expected ${want}, got ${e.code}: ${e.message}`))

function world({ terms = TERMS, at = T0 } = {}) {
  const db = openDb()
  const get = (id) => one(db, 'select * from members where id = ?', id)
  const owner = get(c.ensureOwner(db, at - 60 * D, { sub: 'owner-sub' }))
  const add = (name, role = 'ambassador') => {
    const m = c.invite(db, at - 60 * D, owner, { email: `${name}@x.org`, role })
    c.memberForSignIn(db, at - 60 * D, { sub: `sub-${name}`, email: `${name}@x.org`, emailVerified: true, name })
    run(db, 'update members set last_ip_hash = ?, last_device_hash = ? where id = ?', c.tag(`ip-${name}`), c.tag(`ua-${name}`), m.id)
    return get(m.id)
  }
  if (terms) refs.saveTerms(db, at - D, owner, terms)
  const w = { db, get, owner, add, ann: add('ann'), bob: add('bob') }
  /** Somebody applies through a link. -> the application */
  w.applies = (who, m, { now = at, ip = `ip-${who}`, device = `ua-${who}`, email = `${who}@y.org` } = {}) => {
    const app = apply.forSignIn(db, now, { sub: `sub-${who}`, email, name: who, ip, device })
    refs.recordApplicant(db, now, app.id, m.ref_code)
    return app
  }
  w.approves = (app, now = at) => {
    apply.submit(db, now, one(db, 'select * from applications where id = ?', app.id), { form: { ...FORM, name: app.name, telegram: `${app.name}_test_tg` } })
    return apply.decide(db, now, owner, app.id, { approve: true }).member
  }
  w.task = (member, now, by = owner) => run(db, "insert into tasks (template, title, product, assignee_id, created_by, created_at, status, decided_by, decided_at) values ('data_entry','t','zayden',?,?,?,'approved',?,?)", member.id, owner.id, now, by.id, now)
  w.wallet = (m, key, now) => {
    const ch = pay.walletChallenge(db, now, get(m.id), addressOfKeyForTest(key))
    return pay.setPayoutWallet(db, now, get(m.id), { nonce: ch.nonce, signature: signPersonalForTest(ch.message, key) })
  }
  w.rewards = () => all(db, 'select * from ref_rewards order by id')
  /** A referred teammate with every condition met at `now`. */
  w.done = (who, m, now, opts = {}) => {
    const t = w.approves(w.applies(who, m, { now: now - 15 * D, ...opts }), now - 15 * D)
    for (let i = 0; i < 3; i++) w.task(t, now - D)
    return t
  }
  return w
}
const signup = (w, m, account, extra = {}, now = T0) => refs.reportSignup(w.db, now, 'routerhouse', { ref: m.ref_code, account, ip: `ip-${account}`, device: `ua-${account}`, firstAction: true, ...extra })

test('amounts start empty: nothing is open, nothing is recorded, no reward; each type opens only when all of its settings and the monthly limit are set; only the owner sets them', () => {
  const w = world({ terms: null })
  assert.deepEqual([refs.openState(w.db).teammate, refs.openState(w.db).customer], [false, false])
  assert.equal(refs.linkCode(w.db, w.ann.ref_code), null)
  w.applies('zed', w.ann)
  signup(w, w.ann, 'early')
  assert.deepEqual([all(w.db, 'select 1 from referrals').length, w.rewards().length], [0, 0])
  code(() => refs.saveTerms(w.db, T0, w.ann, TERMS), 'forbidden')
  for (const k of refs.KEYS) {
    refs.saveTerms(w.db, T0, w.owner, { ...TERMS, [k]: '' })
    const o = refs.openState(w.db)
    assert.deepEqual([o.teammate, o.customer], [k === 'ref_customer_usd', !['ref_customer_usd', 'ref_cap_month_usd'].includes(k)], k)
  }
  const o = refs.saveTerms(w.db, T0, w.owner, { ...TERMS, ref_teammate_usd: '12.50' })
  assert.equal(o.terms.teammateCents, 1250)
  code(() => refs.saveTerms(w.db, T0, w.owner, { ref_teammate_usd: -1 }), 'bad_value')
  // somebody verified before the program opened is not paid afterwards by a repeated report
  signup(w, w.ann, 'early')
  assert.equal(w.rewards().length, 0)
})

test('teammate: earned only after approval, D active days and N approved tasks; once; amount of that day', () => {
  const w = world()
  const app = w.applies('cat', w.ann)
  const at = (d) => refs.settleTeammates(w.db, T0 + d * D).length
  assert.equal(at(20), 0, 'applied only')
  const t = w.approves(app)
  assert.equal(at(20), 0, 'no tasks')
  for (let i = 0; i < 3; i++) w.task(t, T0 + D)
  assert.equal(at(13), 0, 'one day short')
  run(w.db, "update members set status = 'removed' where id = ?", t.id)
  assert.equal(at(14), 0, 'not active any more')
  run(w.db, "update members set status = 'active' where id = ?", t.id)
  assert.equal(at(14), 1)
  assert.equal(at(40), 0, 'never twice')
  const [r] = w.rewards()
  assert.deepEqual([r.referrer_id, r.kind, r.cents, r.state], [w.ann.id, 'teammate', 2500, 'earned'])
  refs.saveTerms(w.db, T0, w.owner, { ref_teammate_usd: 100 })
  assert.equal(w.rewards()[0].cents, 2500, 'a new amount never changes an earned reward')
})

test('first link wins, one level only, no self-referral, no reward for a removed referrer or for the owner', () => {
  const w = world()
  const app = w.applies('cat', w.ann)
  assert.equal(refs.recordApplicant(w.db, T0, app.id, w.bob.ref_code), null)
  assert.equal(one(w.db, 'select referrer_id r from referrals where application_id = ?', app.id).r, w.ann.id)
  // their own second account (the same email) is no referral, and neither is a link of the owner
  w.applies('ann2', w.ann, { email: 'ANN@x.org' })
  w.applies('dan', w.owner)
  assert.equal(all(w.db, 'select 1 from referrals').length, 1)
  // cat brings in eve: the reward is cat's and nothing goes up to ann
  const cat = w.approves(app)
  w.done('eve', w.get(cat.id), T0 + 20 * D)
  refs.settleTeammates(w.db, T0 + 20 * D)
  assert.deepEqual(w.rewards().map((r) => r.referrer_id), [cat.id])
  w.done('fay', w.bob, T0 + 20 * D)
  run(w.db, "update members set status = 'removed' where id = ?", w.bob.id)
  assert.equal(refs.settleTeammates(w.db, T0 + 20 * D).length, 0)
})

test('one person behind two accounts: same network, a shared wallet, or tasks the referrer approved wait for the owner, are not payable, and the owner decides', () => {
  const w = world()
  const now = T0 + 20 * D
  w.done('net', w.ann, now, { ip: 'ip-ann', device: 'ua-ann' })
  const wal = w.done('wal', w.ann, now)
  w.wallet(w.bob, K[0], T0)
  run(w.db, 'insert into wallet_proofs (member_id, address, message, signature, created_at) values (?,?,?,?,?)', wal.id, addressOfKeyForTest(K[0]).toLowerCase(), 'm', 's', T0)
  const own = w.done('own', w.ann, now)
  w.task(own, now - D, w.ann)
  const twin = w.done('twin', w.bob, now, { ip: 'ip-own' })
  assert.ok(twin)
  refs.settleTeammates(w.db, now)
  const by = Object.fromEntries(refs.admin(w.db, now, w.owner).rows.map((r) => [r.who, r]))
  assert.deepEqual([by.net.stage, by.net.flags], ['review', ['Same network and device as the person who referred them.']])
  assert.deepEqual(by.wal.flags, ['Their wallet was also used by somebody else.'])
  assert.deepEqual(by.own.flags, ['Same network as another referred person.', 'The person who referred them approved some of their tasks.'])
  assert.deepEqual(by.twin.flags, ['Same network as another referred person.'])
  assert.equal(refs.payable(w.db, w.ann.id, now + D).cents, 0)
  code(() => refs.decide(w.db, now, w.ann, by.net.rewardId, { accept: true }), 'forbidden')
  refs.decide(w.db, now, w.owner, by.wal.rewardId, { accept: true })
  refs.decide(w.db, now, w.owner, by.net.rewardId, { accept: false })
  assert.equal(refs.payable(w.db, w.ann.id, now + D).cents, 2500)
  assert.equal(refs.settleTeammates(w.db, now + D).length, 0, 'a refused one does not come back')
})

test('customer: at the first real action, once per person over all products, never for somebody on the team; points for it carry no money', () => {
  const w = world()
  signup(w, w.ann, 'c1', { firstAction: false })
  assert.equal(w.rewards().length, 0, 'a sign-up alone earns nothing')
  signup(w, w.ann, 'c1')
  signup(w, w.ann, 'c1')
  refs.reportSignup(w.db, T0, 'zayden', { ref: w.bob.ref_code, account: 'c1', ip: 'other', device: 'other', firstAction: true })
  assert.deepEqual(w.rewards().map((r) => [r.referrer_id, r.cents, r.state]), [[w.ann.id, 500, 'earned']])
  assert.equal(one(w.db, "select points p from points where kind = 'signup' order by id limit 1").p, 0)
  signup(w, w.ann, 'sub-ann') // their own account: the existing self-referral check
  signup(w, w.ann, 'sub-bob') // a teammate as a "customer"
  signup(w, w.ann, 'c2', { email: 'bob@x.org' })
  assert.equal(w.rewards().length, 1)
  signup(w, w.ann, 'c3', { ip: 'ip-bob' })
  signup(w, w.bob, 'c4', { ip: 'ip-c1' })
  assert.deepEqual(w.rewards().slice(1).map((r) => [r.state, r.reason]), [['review', 'Same network as somebody on the team.'], ['review', 'Same network as a sign-up through another link.']])
})

test('the monthly limit cuts, over both types, per person and per Pacific month', () => {
  const w = world({ terms: { ...TERMS, ref_cap_month_usd: 28 } })
  const now = T0 + 20 * D // January
  w.done('cat', w.ann, now)
  refs.settleTeammates(w.db, now)
  for (const a of ['c1', 'c2']) signup(w, w.ann, a, {}, now)
  signup(w, w.bob, 'c3', {}, now)
  signup(w, w.ann, 'c4', {}, Date.parse('2027-02-01T08:00:01Z')) // midnight Pacific, February
  assert.deepEqual(w.rewards().map((r) => r.cents), [2500, 300, 0, 500, 500])
  assert.equal(refs.mine(w.db, now, w.ann, 'https://t').customers.at(-2).stage, 'capped')
})

test('Monday run: a line of its own beside weekly pay, paid once from its own Base log, back in the next run when left out, checked before paying', async () => {
  const w = world({ at: T0 - 20 * D })
  registerPayer(w.db, T0, w.owner)
  pay.setPayoutsOpen(w.db, T0, w.owner, true)
  fixed.setPlan(w.db, T0, w.owner, w.ann.id, { weeklyUsd: 25, startDay: '2026-12-28' }) // the same amount as the reward
  w.wallet(w.ann, K[0], T0)
  w.wallet(w.bob, K[1], T0)
  w.done('cat', w.ann, T0 + D)
  signup(w, w.bob, 'c1', {}, T0 + D) // $5 for somebody without weekly pay: under the $25 minimum
  refs.settleTeammates(w.db, T0 + D)
  const e = fixed.expected(w.db, NEXT)
  assert.deepEqual(e.lines.map((l) => [l.memberId, l.basis, l.cents]), [[w.ann.id, 'weekly_fixed', 2500], [w.ann.id, 'referral', 2500]])
  assert.deepEqual(e.rolled.map((l) => [l.memberId, l.basis, l.reason]), [[w.bob.id, 'referral', 'Under the $25.00 minimum. It rolls to next Monday.']])
  assert.equal(fixed.expected(w.db, '2026-12-28').lines.length, 0, 'a reward earned after the cut waits for the next run')

  const base = fakeBase({ time: T1 - 100 * 2000 })
  base.fund(PAYER, { usdc: 1_000_000_000n })
  const R = payrun.baseReader({ rpcUrl: 'https://rpc.test/evm/8453', fetchImpl: base.fetch })
  const build = (now = T1, cutDay = NEXT) => fixed.buildRun(w.db, now, { cutDay, fromBlock: base.st.block, ownerId: w.owner.id })
  let id = build()
  assert.deepEqual(fixed.verifyRun(w.db, id), { ok: true, problems: [] })
  const line = one(w.db, "select * from payouts where batch_id = ? and basis = 'referral'", id)
  const reward = refs.idsOn(w.db, line.id)[0]
  code(() => refs.decide(w.db, T1, w.owner, reward, { accept: false }), 'in_run')
  // tampered: another amount, or a reward that was refused behind its back
  run(w.db, 'update payouts set cents = 9900, units = ? where id = ?', '99000000', line.id)
  assert.match(fixed.verifyRun(w.db, id).problems[0], /says \$99\.00 for referrals, the earned rewards say \$25\.00/)
  run(w.db, 'update payouts set cents = 2500, units = ? where id = ?', '25000000', line.id)
  run(w.db, "update ref_rewards set state = 'refused' where id = ?", reward)
  assert.equal(fixed.verifyRun(w.db, id).ok, false)
  run(w.db, "update ref_rewards set state = 'earned' where id = ?", reward)
  // left out: weekly pay stays in this run, the reward is due again
  fixed.leaveOut(w.db, T1, w.owner, line.id)
  assert.equal(fixed.verifyRun(w.db, id).ok, true)
  assert.equal(refs.payable(w.db, w.ann.id, T1).cents, 2500)
  // built again (nothing paid yet): both lines, then paid in one transaction, two logs of the same amount to one wallet
  id = build()
  for (let n = 0; n < 4; n++) {
    const out = await payrun.ask(w.db, T1, w.owner, id, R)
    if (out.done || !out.tx) break
    assert.deepEqual([out.review.lines, out.review.persons], [2, 1])
    const hash = base.send(out.tx, { mine: true })
    payrun.sent(w.db, T1, w.owner, out.round.id, { token: out.round.token, txHash: hash })
    base.advance?.(3)
    await payrun.check(w.db, T1, R)
    if (one(w.db, 'select status s from batches where id = ?', id).s === 'paid') break
  }
  assert.deepEqual(all(w.db, 'select status, basis from payouts where batch_id = ? order by id', id).map((p) => [p.basis, p.status]), [['weekly_fixed', 'paid'], ['referral', 'paid']])
  assert.equal(all(w.db, 'select 1 from chain_transfers').length, 2)
  const mine = refs.mine(w.db, T1, w.ann, 'https://t')
  assert.deepEqual([mine.earnedCents, mine.paidCents, mine.teammates[0].stage], [0, 2500, 'paid'])
  assert.equal(refs.payable(w.db, w.ann.id, T1 + 30 * D).cents, 0, 'never paid twice')
  assert.deepEqual(fixed.expected(w.db, '2027-01-11').lines.map((l) => l.basis), ['weekly_fixed'])
})

test('a transfer that lands after its line was left out counts for that reward once; a second one is not taken for the same reward', () => {
  const w = world({ at: T0 - 20 * D })
  registerPayer(w.db, T0, w.owner)
  pay.setPayoutsOpen(w.db, T0, w.owner, true)
  w.wallet(w.ann, K[0], T0)
  w.done('cat', w.ann, T0 + D)
  refs.settleTeammates(w.db, T0 + D)
  const id = fixed.buildRun(w.db, T1, { cutDay: NEXT, fromBlock: 100, ownerId: w.owner.id })
  const line = one(w.db, 'select * from payouts where batch_id = ?', id)
  fixed.leaveOut(w.db, T1, w.owner, line.id)
  const log = (n) => ({ from: PAYER, to: line.wallet, units: line.units, block: 200 + n, logIndex: 0, txHash: '0x' + String(n).repeat(64) })
  assert.deepEqual(payrun.settleLogs(w.db, T1, PAYER, [log(1)], new Map()), [line.id])
  assert.equal(refs.payable(w.db, w.ann.id, T1).cents, 0)
  assert.equal(fixed.expected(w.db, NEXT).lines.length, 0)
  assert.deepEqual(payrun.settleLogs(w.db, T1, PAYER, [log(1), log(2)], new Map()), [])
})

test('a person sees stages only: nothing in their page belongs to the other person', () => {
  const w = world()
  const now = T0 + 20 * D
  const t = w.done('secretname', w.ann, now)
  w.wallet(t, K[1], now)
  signup(w, w.ann, 'secretaccount', { email: 'secret@mail.org' }, now)
  refs.settleTeammates(w.db, now)
  const s = JSON.stringify(refs.mine(w.db, now, w.ann, 'https://t')).toLowerCase()
  for (const x of ['secret', '@y.org', '0x', '"email"', '"wallet"', 'hash', '"sub"', 'flags', 'reason']) assert.ok(!s.includes(x), `the page holds ${x}`)
  code(() => refs.admin(w.db, now, w.ann), 'forbidden')
})

test('bot: a referral link opens Apply in the chat and is remembered, the first one only; the team sees its own link only while the program is open', async () => {
  // changed on purpose 2026-12-28: Apply is in the chat now, so the link is kept with the chat instead of a cookie
  const w = world()
  const u = (id, text) => ({ message: { text, chat: { id, type: 'private' }, from: { id, is_bot: false } } })
  const sent = []
  const call = async (m, b) => (sent.push(b), { ok: true, status: 200, result: { message_id: sent.length } })
  const open = async (id, code) => {
    await bot.handle(w.db, T0, call, bot.wants(w.db, u(id, `/start ref-${code}`)), { base: 'https://team.gullylabs.xyz', env: {}, xl: { configured: true } })
    return sent.at(-1).text
  }
  assert.equal(bot.wants(w.db, u(77, `/start ref-${w.ann.ref_code}`)).route, `ref:${w.ann.ref_code}`)
  const text = await open(77, w.ann.ref_code)
  assert.match(text, /A person on the team sent you the link/)
  assert.ok(!text.includes('ann'), 'not who sent it')
  assert.equal(applybot.refOf(w.db, T0, 77), w.ann.ref_code)
  const other = one(w.db, "select ref_code r from members where ref_code != ? and status = 'active' and role != 'owner'", w.ann.ref_code)?.r
  if (other) assert.equal((await open(77, other), applybot.refOf(w.db, T0, 77)), w.ann.ref_code, 'the first link stays')
  assert.equal(applybot.refOf(w.db, T0 + 31 * D, 77), null, 'as long as the cookie: 30 days')
  assert.doesNotMatch(await open(78, 'nobody1'), /sent you/)
  assert.equal(applybot.refOf(w.db, T0, 78), null)
  assert.match(bot.screen(w.db, T0, w.ann, 'invite').text, /\$25.*14 days.*3 approved tasks/s)
  refs.saveTerms(w.db, T0, w.owner, { ref_teammate_usd: 0 })
  assert.match(bot.screen(w.db, T0, w.ann, 'invite').text, /not open/)
  await open(79, w.ann.ref_code)
  assert.equal(applybot.refOf(w.db, T0, 79), null, 'closed: nothing is kept')
})

test('HTTP: the first link opened is kept, the application carries it, and only the owner sets amounts or decides', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'team-ref-'))
  const app = createApp({ DATA_DIR: dir, TEAM_DEV_LOGIN: '1', TEAM_OWNER_SUB: 'owner-sub', TEAM_BASE_URL: 'https://team.gullylabs.xyz' }, { fetchImpl: async () => ({ ok: false, status: 404, json: async () => ({}) }), now: () => T0 })
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r))
  const url = `http://127.0.0.1:${app.server.address().port}`
  try {
    const owner = one(app.db, "select * from members where role = 'owner'")
    const [m1, m2] = ['a@x.org', 'b@x.org'].map((email) => c.invite(app.db, T0, owner, { email, role: 'ambassador' }))
    const as = async (email) => {
      const r = await fetch(`${url}/auth/dev?as=${email}`, { redirect: 'manual' })
      const cookie = r.headers.get('set-cookie').split(';')[0]
      const me = await (await fetch(`${url}/api/me`, { headers: { cookie } })).json()
      return (p, body, csrf = me.csrf) => fetch(url + p, body === undefined ? { headers: { cookie } } : { method: 'POST', headers: { cookie, 'content-type': 'application/json', 'x-csrf': csrf }, body: JSON.stringify(body) })
    }
    const [a, , o] = [await as('a@x.org'), await as('b@x.org'), await as('owner@gullylabs.xyz')]
    const code1 = one(app.db, 'select ref_code r from members where id = ?', m1.id).r
    const code2 = one(app.db, 'select ref_code r from members where id = ?', m2.id).r
    // every module and stylesheet the app loads is on the server's list (a missing one is a blank page)
    const web = (f) => fs.readFileSync(new URL(`../web/${f}`, import.meta.url), 'utf8')
    for (const f of [...web('app.js').matchAll(/from '(\/[^']+\.js)'/g), ...web('index.html').matchAll(/(?:href|src)="(\/[^"]+\.(?:css|js))"/g)].map((m) => m[1])) assert.equal((await fetch(url + f)).status, 200, f)
    const visit = (code, cookie = '') => fetch(`${url}/r/${code}/team`, { redirect: 'manual', headers: { cookie } })
    let r = await visit(code1)
    assert.deepEqual([r.status, r.headers.get('location'), r.headers.get('set-cookie')], [302, '/apply', null], 'not open: no cookie')
    assert.equal((await a('/api/refer/terms', TERMS)).status, 403)
    assert.equal((await o('/api/refer/terms', TERMS, 'wrong')).status, 403)
    assert.equal((await o('/api/refer/terms', TERMS)).status, 200)
    r = await visit(code1)
    const ref = r.headers.get('set-cookie').split(';')[0]
    assert.match(r.headers.get('set-cookie'), /HttpOnly.*SameSite=Lax/)
    assert.equal((await visit(code2, ref)).headers.get('set-cookie'), null, 'the first link stays')
    await fetch(`${url}/auth/dev/apply?sub=sub-new-1&email=n@y.org&name=New`, { redirect: 'manual', headers: { cookie: ref } })
    assert.deepEqual(all(app.db, 'select referrer_id r from referrals').map((x) => x.r), [m1.id])
    const mine = (await (await a('/api/refer')).json()).mine
    assert.deepEqual([mine.link, mine.teammates.length, mine.teammates[0].stage], [`https://team.gullylabs.xyz/r/${code1}/team`, 1, 'applied'])
    assert.equal((await (await o('/api/refer')).json()).admin.rows[0].who, 'New')
    assert.equal((await a('/api/refer/rewards/1', { accept: true })).status, 403)
    assert.equal((await fetch(`${url}/api/refer`)).status, 401)
  } finally {
    app.server.close()
    app.close?.()
  }
})

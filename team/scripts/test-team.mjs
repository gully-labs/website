// Team portal tests (node --test team/scripts/test-team.mjs). No network, no browser: the rules in core.mjs and the
// HTTP layer in app.mjs against an in-memory database and a real local server.
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import * as c from '../server/core.mjs'
import { createApp } from '../server/app.mjs'
import { BASE_USDC, usdcUnits, verifyUsdcPayout } from '../server/chain.mjs'
import { all, one, openDb } from '../server/db.mjs'
import { isDisposable } from '../server/disposable.mjs'
import { bannedHits } from '../server/phrases.mjs'
import { scanProof } from '../server/proof.mjs'
import { safeBatchFile } from '../server/safe-batch.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const D = 86_400_000
const T0 = Date.parse('2026-12-01T18:00:00Z')
const SAFE = '0xde709f2102306220921060314715629080e2fb77'
const W1 = '0x52908400098527886E0F7030069857D2E4169EE7'
const W2 = '0x8617E340B3D01FA5F11F306F4090FD50E238070D'
const throwsCode = (fn, code) => assert.throws(fn, (e) => e.code === code || assert.fail(`expected ${code}, got ${e.code}: ${e.message}`))

function world() {
  const db = openDb()
  const get = (id) => one(db, 'select * from members where id = ?', id)
  const owner = get(c.ensureOwner(db, T0, { sub: 'owner-sub' }))
  const add = (email, role) => {
    const m = c.invite(db, T0, owner, { email, role })
    return c.memberForSignIn(db, T0, { sub: `sub-${m.id}`, email, emailVerified: true, name: email.split('@')[0] })
  }
  const w = { db, owner, get, lead: add('lead@x.org', 'lead'), staff: add('staff@x.org', 'staff'), staff2: add('staff2@x.org', 'staff'), seo: add('seo@x.org', 'seo'), amb: add('amb@x.org', 'ambassador'), amb2: add('amb2@x.org', 'ambassador') }
  c.setVerifiedWallet(db, T0, w.amb.id, W1)
  c.setVerifiedWallet(db, T0, w.amb2.id, W2)
  w.amb = get(w.amb.id)
  w.amb2 = get(w.amb2.id)
  return w
}
const openPayouts = (w) => w.db.prepare("insert into settings (key, value) values ('payouts_open', '1') on conflict(key) do update set value = '1'").run()
/** n verified sign-ups for a member at time t, each from its own device and IP. */
function signups(w, m, n, t, tagName = 'a') {
  for (let i = 0; i < n; i++) {
    const ev = { ref: m.ref_code, account: `${tagName}-${m.id}-${i}-${t}`, email: `u${i}@example.org`, ip: `ip-${tagName}-${i}-${t}`, device: `dev-${tagName}-${i}-${t}` }
    c.reportSignup(w.db, t, 'routerhouse', ev)
    c.reportSignup(w.db, t + 1000, 'routerhouse', { ...ev, firstAction: true })
  }
}

test('sign-in: only an invited, verified email or a linked sub gets in', () => {
  const w = world()
  assert.equal(c.memberForSignIn(w.db, T0, { sub: 'stranger', email: 'nobody@x.org', emailVerified: true }), null)
  c.invite(w.db, T0, w.owner, { email: 'new@x.org', role: 'staff' })
  assert.equal(c.memberForSignIn(w.db, T0, { sub: 's1', email: 'new@x.org', emailVerified: false }), null, 'an unverified email never claims an invite')
  const m = c.memberForSignIn(w.db, T0, { sub: 's1', email: 'NEW@x.org', emailVerified: true })
  assert.equal(m.status, 'active')
  assert.equal(c.memberForSignIn(w.db, T0, { sub: 's2', email: 'new@x.org', emailVerified: true }), null, 'an invite binds to the first Oriden account only')
  assert.equal(c.memberForSignIn(w.db, T0, { sub: 's1', email: null, emailVerified: false }).id, m.id)
  throwsCode(() => c.invite(w.db, T0, w.lead, { email: 'a@x.org', role: 'staff' }), 'forbidden')
  throwsCode(() => c.invite(w.db, T0, w.owner, { email: 'a@x.org', role: 'owner' }), 'bad_role')
})

test('removal is one call: the person is out and every session ends', () => {
  const w = world()
  const s1 = c.createSession(w.db, T0, w.staff.id)
  const s2 = c.createSession(w.db, T0, w.staff.id)
  assert.ok(c.sessionMember(w.db, T0, s1.token))
  const out = c.removeMember(w.db, T0 + 1, w.owner, w.staff.id)
  assert.equal(out.sessionsEnded, 2)
  assert.equal(c.sessionMember(w.db, T0 + 2, s1.token), null)
  assert.equal(c.sessionMember(w.db, T0 + 2, s2.token), null)
  assert.equal(c.memberForSignIn(w.db, T0 + 3, { sub: w.staff.sub, email: w.staff.email, emailVerified: true }), null, 'a removed person cannot sign back in')
  assert.ok(all(w.db, "select 1 from audit where action = 'member.remove'").length === 1)
  throwsCode(() => c.removeMember(w.db, T0, w.owner, w.owner.id), 'owner_fixed')
  throwsCode(() => c.removeMember(w.db, T0, w.lead, w.staff2.id), 'forbidden')
})

test('role isolation: each role opens only its own areas', () => {
  const w = world()
  const cant = (m, fn) => throwsCode(() => fn(m), 'forbidden')
  for (const m of [w.lead, w.staff, w.seo, w.amb]) {
    cant(m, (x) => c.listMembers(w.db, x))
    cant(m, (x) => c.peopleDashboard(w.db, T0, x))
    cant(m, (x) => c.listPayouts(w.db, x))
    cant(m, (x) => c.saveSettings(w.db, T0, x, { rate_usd_per_point: 5 }))
    cant(m, (x) => c.auditLog(w.db, x))
    cant(m, (x) => c.approveBatch(w.db, T0, x, [1]))
    cant(m, (x) => c.setEventKey(w.db, T0, x, 'routerhouse'))
    cant(m, (x) => c.addTexts(w.db, T0, x, []))
  }
  for (const m of [w.staff, w.seo, w.amb]) {
    cant(m, (x) => c.createTask(w.db, T0, x, { template: 'data_entry', title: 't', product: 'routerhouse' }))
    cant(m, (x) => c.assignable(w.db, x))
  }
  cant(w.amb, (x) => c.listListings(w.db, x))
  cant(w.amb, (x) => c.seoData(w.db, x))
  cant(w.staff, (x) => c.seoData(w.db, x))
  cant(w.staff, (x) => c.myPoints(w.db, T0, x))
  cant(w.seo, (x) => c.listTexts(w.db, x))
  cant(w.staff, (x) => c.requestPayout(w.db, T0, x))
  assert.ok(c.seoData(w.db, w.seo))
  assert.ok(c.listListings(w.db, w.staff))
})

test('no data leak across members: tasks, proof, points and home are per person', () => {
  const w = world()
  const t = c.createTask(w.db, T0, w.lead, { template: 'data_entry', title: 'Private to staff', product: 'routerhouse', assigneeId: w.staff.id })
  throwsCode(() => c.getTask(w.db, T0, w.staff2, t.id), 'not_found')
  throwsCode(() => c.getTask(w.db, T0, w.amb, t.id), 'not_found')
  throwsCode(() => c.submitProof(w.db, T0, w.staff2, t.id, { url: 'https://a.example/x' }), 'not_found')
  throwsCode(() => c.assignTask(w.db, T0, w.staff2, t.id, w.staff2.id), 'forbidden')
  assert.equal(c.listTasks(w.db, T0, w.staff2).length, 0)
  assert.equal(c.listTasks(w.db, T0, w.staff2, { scope: 'all' }).length, 0, 'scope=all is ignored for a member')
  assert.equal(c.listTasks(w.db, T0, w.staff2, { scope: 'review' }).length, 0)
  assert.equal(c.listTasks(w.db, T0, w.staff).length, 1)
  c.submitProof(w.db, T0, w.staff, t.id, { url: 'https://a.example/x' })
  throwsCode(() => c.decideTask(w.db, T0, w.staff, t.id, { approve: true }), 'forbidden')
  c.decideTask(w.db, T0 + 5, w.lead, t.id, { approve: true })
  assert.ok(!c.myHome(w.db, T0 + 10, w.staff2).events.some((e) => e.kind.startsWith('task.')), "another member's events never reach the feed")
  assert.ok(c.myHome(w.db, T0 + 10, w.staff).events.some((e) => e.title === 'Private to staff'))
  signups(w, w.amb, 2, T0)
  assert.equal(c.myPoints(w.db, T0 + D, w.amb).ledger.length, 2)
  assert.equal(c.myPoints(w.db, T0 + D, w.amb2).ledger.length, 0)
  assert.equal(c.myLinks(w.db, w.amb2, 'https://t').find((l) => l.product === 'routerhouse').signups, 0)
  // an ambassador is offered only share and post tasks from the open pool
  c.createTask(w.db, T0, w.lead, { template: 'data_entry', title: 'open data', product: 'zayden' })
  c.createTask(w.db, T0, w.lead, { template: 'social_share', title: 'open share', product: 'zayden' })
  assert.deepEqual(c.listTasks(w.db, T0, w.amb, { scope: 'open' }).map((x) => x.title), ['open share'])
})

test('duplicate blocks: one listing per site and product, one text per site', () => {
  const w = world()
  c.createTask(w.db, T0, w.lead, { template: 'listing', title: 'List', product: 'routerhouse', site: 'https://www.DappRadar.com/submit', assigneeId: w.staff.id })
  throwsCode(() => c.createTask(w.db, T0, w.lead, { template: 'listing', title: 'Again', product: 'routerhouse', site: 'dappradar.com' }), 'duplicate_listing')
  throwsCode(() => c.createTask(w.db, T0, w.lead, { template: 'submission', title: 'Again', product: 'routerhouse', site: 'dappradar.com/x' }), 'duplicate_listing')
  assert.ok(c.createTask(w.db, T0, w.lead, { template: 'listing', title: 'Other product', product: 'gullycore', site: 'dappradar.com' }), 'the same site is free for another product')
  const r = c.addListings(w.db, T0, w.lead, [{ product: 'routerhouse', site: 'dappradar.com' }, { product: 'routerhouse', site: 'saashub.com' }, { product: 'routerhouse', site: 'www.saashub.com' }])
  assert.equal(r.added, 1)
  const l = one(w.db, "select * from listings where site = 'saashub.com'")
  c.claimListing(w.db, T0, w.staff, l.id)
  throwsCode(() => c.claimListing(w.db, T0, w.staff2, l.id), 'duplicate_listing')

  const body = 'I have used this router for two weeks on Base and can share my numbers with anyone who wants them here.'
  assert.equal(c.addTexts(w.db, T0, w.owner, [{ product: 'routerhouse', title: 'A', body }, { product: 'routerhouse', title: 'A again', body: body + ' ' }]).added, 1, 'the same text is stored once')
  const tx = one(w.db, 'select id from texts')
  const p1 = c.startPost(w.db, T0, w.amb, { textId: tx.id, site: 'reddit.com' })
  throwsCode(() => c.startPost(w.db, T0, w.amb2, { textId: tx.id, site: 'https://www.reddit.com/r/defi' }), 'duplicate_text')
  throwsCode(() => c.submitProof(w.db, T0, w.amb, p1.id, { url: 'not a link' }), 'bad_url')
  throwsCode(() => c.submitProof(w.db, T0, w.amb, p1.id, {}), 'missing')
  c.submitProof(w.db, T0, w.amb, p1.id, { url: 'https://reddit.com/r/defi/1' })
  throwsCode(() => c.startPost(w.db, T0, w.amb2, { textId: tx.id, site: 'reddit.com' }), 'duplicate_text')
  // a second task for the same text that ends up on the same site is refused at proof time
  const p2 = c.startPost(w.db, T0, w.amb2, { textId: tx.id, site: 'bitcointalk.org' })
  throwsCode(() => c.submitProof(w.db, T0, w.amb2, p2.id, { url: 'https://www.reddit.com/r/other/2' }), 'duplicate_text')
  // a rejected post frees the site again
  c.decideTask(w.db, T0, w.lead, p1.id, { approve: false, reason: 'wrong sub' })
  assert.ok(c.submitProof(w.db, T0, w.amb2, p2.id, { url: 'https://www.reddit.com/r/other/2' }))
})

test('banned-phrase check blocks post text; the copy of the marketing check has not drifted', () => {
  const w = world()
  const ok = 'I moved a side project to passkey sign-in last month and can share what the setup looked like for me.'
  const r = c.addTexts(w.db, T0, w.owner, [
    { product: 'oriden', title: 'ok', body: ok },
    { product: 'routerhouse', title: 'claim', body: 'RouterHouse gives the best price on every swap and it is the cheapest router around, try it today.' },
    { product: 'zayden', title: 'retired', body: 'Gully AI explains what a transaction will do in plain words before you sign it with your wallet.' },
    { product: 'zayden', title: 'hype', body: 'This will revolutionize how you read transactions, a real game changer for every wallet user out there.' },
  ])
  assert.equal(r.added, 1)
  assert.equal(r.refused.length, 3)
  assert.ok(bannedHits('Check it out 🚀🚀🚀 #defi #base #swap').length >= 2)
  assert.deepEqual(bannedHits(ok), [])
  assert.equal(c.addAssets(w.db, T0, w.owner, [{ product: 'routerhouse', kind: 'post', title: 'p', body: 'Guaranteed profit on every swap.' }]).added, 0)
  const src = JSON.parse(fs.readFileSync(path.join(here, '../server/vendor/WORDS-SOURCE.json'), 'utf8'))
  assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.join(here, '../server/vendor/words.mjs'))).digest('hex'), src.sha256, 'vendor/words.mjs was edited: copy it again from gully-marketing')
})

test('points: verified outcomes only, ambassadors only, once per outcome, capped', () => {
  const w = world()
  const ev = { ref: w.amb.ref_code, account: 'acct-1', email: 'a@example.org', ip: '1.1.1.1', device: 'd1' }
  assert.equal(c.reportSignup(w.db, T0, 'routerhouse', ev).status, 'pending')
  assert.equal(c.balance(w.db, T0, w.amb.id).total, 0, 'a sign-up without a first action earns nothing')
  assert.equal(c.reportSignup(w.db, T0 + 1, 'routerhouse', { ...ev, firstAction: true }).status, 'verified')
  assert.equal(c.balance(w.db, T0 + 2, w.amb.id).total, 10)
  c.reportSignup(w.db, T0 + 3, 'routerhouse', { ...ev, firstAction: true })
  assert.equal(c.balance(w.db, T0 + 4, w.amb.id).total, 10, 'a replayed event pays once')
  assert.match(c.reportSignup(w.db, T0 + 5, 'routerhouse', { ...ev, ref: w.amb2.ref_code, firstAction: true }).reason, /another member/)
  assert.equal(c.balance(w.db, T0 + 6, w.amb2.id).total, 0, 'the first referrer keeps the account')
  // staff links are counted but never earn points
  c.reportSignup(w.db, T0, 'routerhouse', { ref: w.staff.ref_code, account: 'acct-s', ip: '2.2.2.2', device: 'd2', firstAction: true })
  assert.equal(c.balance(w.db, T0 + 1, w.staff.id).total, 0)
  throwsCode(() => c.reportSignup(w.db, T0, 'routerhouse', { ref: 'nope', account: 'x' }), 'unknown_ref')
  // approved post and listing
  const t = c.createTask(w.db, T0, w.lead, { template: 'social_share', title: 's', product: 'zayden', assigneeId: w.amb.id })
  c.submitProof(w.db, T0, w.amb, t.id, { url: 'https://x.com/a/1' })
  assert.equal(c.balance(w.db, T0 + 7, w.amb.id).total, 10, 'sent in is not approved')
  c.decideTask(w.db, T0 + 8, w.lead, t.id, { approve: true })
  assert.equal(c.balance(w.db, T0 + 9, w.amb.id).total, 15)
  // caps
  c.saveSettings(w.db, T0, w.owner, { cap_points_day: 30, cap_points_month: 45 })
  signups(w, w.amb, 5, T0 + 60_000)
  assert.equal(c.balance(w.db, T0 + D / 2, w.amb.id).total, 30, 'the daily cap cuts the award')
  signups(w, w.amb, 5, T0 + 2 * D)
  assert.equal(c.balance(w.db, T0 + 3 * D, w.amb.id).total, 45, 'the monthly cap cuts the award')
  assert.ok(one(w.db, "select 1 from points where note = 'cap reached' and points = 0"))
})

test('fraud checks: self-referral, same device or IP, disposable email', () => {
  const w = world()
  w.db.prepare('update members set last_ip_hash = ?, last_device_hash = ? where id = ?').run(c.tag('9.9.9.9'), c.tag('my-laptop'), w.amb.id)
  const base = { ref: w.amb.ref_code, firstAction: true }
  const r = (ev) => c.reportSignup(w.db, T0, 'routerhouse', { ...base, ...ev })
  assert.equal(r({ account: w.amb.sub, ip: '3.3.3.3', device: 'x1' }).reason, 'self-referral')
  assert.equal(r({ account: 'b', email: 'AMB@x.org', ip: '3.3.3.4', device: 'x2' }).reason, 'self-referral')
  assert.equal(r({ account: 'c', ip: '9.9.9.9', device: 'x3' }).reason, 'self-referral')
  assert.equal(r({ account: 'd', ip: '3.3.3.5', device: 'my-laptop' }).reason, 'self-referral')
  assert.equal(r({ account: 'e', email: 'q@mailinator.com', ip: '3.3.3.6', device: 'x4' }).reason, 'disposable email')
  assert.equal(r({ account: 'f', email: 'q@sub.yopmail.com', ip: '3.3.3.7', device: 'x5' }).reason, 'disposable email')
  assert.equal(r({ account: 'g', email: 'g@example.org', ip: '4.4.4.4', device: 'x6' }).status, 'verified')
  assert.match(r({ account: 'h', email: 'h@example.org', ip: '4.4.4.4', device: 'x7' }).reason, /same device or IP/)
  assert.match(r({ account: 'i', email: 'i@example.org', ip: '4.4.4.5', device: 'x6' }).reason, /same device or IP/)
  assert.equal(c.balance(w.db, T0 + 1, w.amb.id).total, 10, 'only the one clean sign-up earned points')
  assert.ok(isDisposable('guerrillamail.com') && !isDisposable('gmail.com'))
})

test('payouts: rate, wallet, 14-day hold, minimum, monthly cap, no double ask', () => {
  const w = world()
  signups(w, w.amb, 12, T0) // 120 points at T0
  const amb = () => w.get(w.amb.id)
  throwsCode(() => c.requestPayout(w.db, T0 + 20 * D, amb()), 'payouts_soon') // off until the Safe and counsel
  openPayouts(w)
  throwsCode(() => c.requestPayout(w.db, T0 + 20 * D, amb()), 'no_rate') // the rate starts at 0
  c.saveSettings(w.db, T0, w.owner, { rate_usd_per_point: 0.5, min_payout_usd: 25, cap_payout_month_usd: 40 })
  assert.equal(c.balance(w.db, T0 + 13 * D, w.amb.id).available, 0, 'inside the hold nothing is ready')
  throwsCode(() => c.requestPayout(w.db, T0 + 13 * D, amb()), 'below_minimum')
  throwsCode(() => c.saveSettings(w.db, T0, w.owner, { hold_days: 7 }), 'bad_value') // the hold cannot go under 14 days
  const b = c.balance(w.db, T0 + 15 * D, w.amb.id)
  assert.deepEqual([b.available, b.availableCents], [120, 6000])
  w.db.prepare('update members set wallet_verified_at = null where id = ?').run(w.amb.id)
  throwsCode(() => c.requestPayout(w.db, T0 + 15 * D, amb()), 'no_wallet')
  w.db.prepare('update members set wallet_verified_at = 1 where id = ?').run(w.amb.id)
  const p = c.requestPayout(w.db, T0 + 15 * D, amb())
  assert.deepEqual([p.cents, p.points], [4000, 80], 'the monthly cap limits the request; the rest stays as points')
  assert.equal(c.balance(w.db, T0 + 15 * D, w.amb.id).total, 40)
  throwsCode(() => c.requestPayout(w.db, T0 + 15 * D, amb()), 'open_request')
  // turned down: the points come back, once
  c.rejectPayout(w.db, T0 + 16 * D, w.owner, p.id, 'test')
  assert.equal(c.balance(w.db, T0 + 16 * D, w.amb.id).available, 120)
  throwsCode(() => c.rejectPayout(w.db, T0 + 16 * D, w.owner, p.id, 'again'), 'not_open')
  // below the minimum
  signups(w, w.amb2, 4, T0)
  throwsCode(() => c.requestPayout(w.db, T0 + 15 * D, w.get(w.amb2.id)), 'below_minimum')
})

test('batch: needs the marketing Safe, never another product Safe, capped; paid only with the on-chain transfer', () => {
  const w = world()
  const others = ['0x779E12e4140FC07888Dc5A460f6a59b09AE2eed9']
  c.saveSettings(w.db, T0, w.owner, { rate_usd_per_point: 1, min_payout_usd: 10, cap_batch_usd: 150 })
  signups(w, w.amb, 12, T0)
  signups(w, w.amb2, 12, T0, 'b')
  openPayouts(w)
  const p1 = c.requestPayout(w.db, T0 + 15 * D, w.amb)
  const p2 = c.requestPayout(w.db, T0 + 15 * D, w.amb2)
  throwsCode(() => c.approveBatch(w.db, T0 + 16 * D, w.owner, [p1.id]), 'no_safe')
  throwsCode(() => c.saveSettings(w.db, T0, w.owner, { marketing_safe: others[0].toLowerCase() }, { otherSafes: others }), 'wrong_safe')
  throwsCode(() => c.saveSettings(w.db, T0, w.owner, { marketing_safe: '0x123' }), 'bad_safe')
  c.saveSettings(w.db, T0, w.owner, { marketing_safe: SAFE }, { otherSafes: others })
  throwsCode(() => c.approveBatch(w.db, T0 + 16 * D, w.owner, [p1.id], { otherSafes: [SAFE] }), 'wrong_safe')
  throwsCode(() => c.approveBatch(w.db, T0 + 16 * D, w.owner, [p1.id, p2.id]), 'batch_cap') // 240 > 150
  throwsCode(() => c.approveBatch(w.db, T0 + 16 * D, w.owner, []), 'empty')
  // a wallet changed after the request, or a removed member, stops the approval
  c.setVerifiedWallet(w.db, T0 + 16 * D, w.amb2.id, '0x00000000000000000000000000000000000000Aa')
  throwsCode(() => c.approveBatch(w.db, T0 + 16 * D, w.owner, [p2.id]), 'wallet_changed')
  const b = c.approveBatch(w.db, T0 + 16 * D, w.owner, [p1.id])
  assert.equal(b.totalCents, 12000)
  throwsCode(() => c.approveBatch(w.db, T0 + 16 * D, w.owner, [p1.id]), 'not_open')
  const f = safeBatchFile(b)
  assert.equal(f.chainId, '8453')
  assert.deepEqual(f.transactions.map((x) => [x.to, x.contractInputsValues.to, x.contractInputsValues.amount]), [[BASE_USDC, W1, '120000000']])
  assert.equal(f.meta.createdFromSafeAddress, SAFE)
  const tx = '0x' + 'ab'.repeat(32)
  throwsCode(() => c.markPaid(w.db, T0 + 17 * D, w.owner, p1.id, { txHash: tx, verified: false }), 'not_on_chain')
  throwsCode(() => c.markPaid(w.db, T0 + 17 * D, w.owner, p1.id, { txHash: '0x12', verified: true }), 'bad_tx')
  c.markPaid(w.db, T0 + 17 * D, w.owner, p1.id, { txHash: tx, verified: true })
  assert.equal(one(w.db, 'select status from batches where id = ?', b.id).status, 'paid')
  throwsCode(() => c.markPaid(w.db, T0 + 17 * D, w.owner, p1.id, { txHash: tx, verified: true }), 'bad_state')
  // a failed payment returns the points
  c.rejectPayout(w.db, T0 + 17 * D, w.owner, p2.id, 'wallet changed')
  assert.equal(c.balance(w.db, T0 + 17 * D, w.amb2.id).available, 120)
})

test('payout switch: off by default; opens only with the Safe set, counsel signed and the Safe created on Base', async () => {
  const w = world()
  assert.equal(c.myPoints(w.db, T0, w.amb).payoutsOpen, false)
  throwsCode(() => c.approveBatch(w.db, T0, w.owner, [1]), 'payouts_soon')
  throwsCode(() => c.setPayoutsOpen(w.db, T0, w.lead, true, { safeIsContract: true }), 'forbidden')
  throwsCode(() => c.setPayoutsOpen(w.db, T0, w.owner, true, { safeIsContract: true }), 'no_safe')
  c.saveSettings(w.db, T0, w.owner, { marketing_safe: SAFE, payouts_open: 1 })
  assert.equal(c.myPoints(w.db, T0, w.amb).payoutsOpen, false, 'the settings form cannot open payouts')
  throwsCode(() => c.setPayoutsOpen(w.db, T0, w.owner, true, { safeIsContract: true }), 'no_counsel')
  c.saveSettings(w.db, T0, w.owner, { terms_counsel_ok: 1 })
  throwsCode(() => c.setPayoutsOpen(w.db, T0, w.owner, true, { safeIsContract: false }), 'safe_not_live')
  c.setPayoutsOpen(w.db, T0, w.owner, true, { safeIsContract: true })
  assert.equal(c.myPoints(w.db, T0, w.amb).payoutsOpen, true)
  c.setPayoutsOpen(w.db, T0, w.owner, false)
  assert.equal(c.myPoints(w.db, T0, w.amb).payoutsOpen, false, 'closing needs nothing')
  // the on-chain read: a predicted Safe that was never created has no code
  const { baseHasCode } = await import('../server/chain.mjs')
  const rpc = (code, chain = '0x2105') => async (_u, o) => ({ ok: true, json: async () => ({ result: JSON.parse(o.body).method === 'eth_chainId' ? chain : code }) })
  assert.deepEqual(await baseHasCode({ address: SAFE, rpcUrl: 'http://rpc', fetchImpl: rpc('0x') }), { ok: true, contract: false })
  assert.deepEqual(await baseHasCode({ address: SAFE, rpcUrl: 'http://rpc', fetchImpl: rpc('0x6080') }), { ok: true, contract: true })
  assert.equal((await baseHasCode({ address: SAFE, rpcUrl: 'http://rpc', fetchImpl: rpc('0x6080', '0x1') })).ok, false, 'not Base')
  assert.equal((await baseHasCode({ address: SAFE, rpcUrl: '' })).ok, false, 'no connection is never "created"')
})

test('Oriden sign-in accepts both issuers (gullyid.xyz and oriden.xyz) and nothing else', async () => {
  const { OridenLogin, oidcConfig } = await import('../server/oidc.mjs')
  const cfg = oidcConfig({})
  assert.deepEqual(cfg.issuers, ['https://gullyid.xyz', 'https://oriden.xyz'])
  const run = async (iss) => {
    const now = Date.now()
    const fake = async (u) => {
      if (u.endsWith('/oauth2/token')) {
        const nonce = new URL(started.location).searchParams.get('nonce')
        const idt = Buffer.from(JSON.stringify({ iss, aud: ['gully-team'], nonce, exp: Math.floor(now / 1000) + 600, sub: 'sub-1' })).toString('base64url')
        return { ok: true, json: async () => ({ access_token: 'at', id_token: `h.${idt}.s` }) }
      }
      return { ok: true, status: 200, json: async () => ({ sub: 'sub-1', client: 'gully-team', email: 'A@x.org' }) }
    }
    let started
    const login = new OridenLogin(cfg, { fetchImpl: fake, now: () => now })
    started = login.start('https://team.gullylabs.xyz/auth/gully/callback')
    const { state } = started
    return login.finish(new URLSearchParams({ state, code: 'c' }), state)
  }
  assert.equal((await run('https://gullyid.xyz/')).ok, true)
  assert.equal((await run('https://oriden.xyz/')).ok, true)
  assert.equal((await run('https://oriden.xyz')).ok, true)
  assert.equal((await run('https://evil.example/')).code, 'bad_id_token')
})

test('chain check: paid means Base shows the exact USDC transfer from the Safe to the wallet', async () => {
  const pad = (a) => '0x' + '0'.repeat(24) + a.slice(2).toLowerCase()
  const log = (from, to, units, address = BASE_USDC) => ({ address, topics: ['0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef', pad(from), pad(to)], data: '0x' + units.toString(16).padStart(64, '0') })
  const rpc = (receipt, chain = '0x2105') => async (_u, o) => ({ ok: true, json: async () => ({ result: JSON.parse(o.body).method === 'eth_chainId' ? chain : receipt }) })
  const args = { txHash: '0x' + 'ab'.repeat(32), safe: SAFE, wallet: W1, cents: 1250, rpcUrl: 'http://rpc' }
  const ok = { status: '0x1', logs: [log(SAFE, W1, usdcUnits(1250))] }
  assert.equal(usdcUnits(1250), 12_500_000n)
  assert.equal((await verifyUsdcPayout({ ...args, fetchImpl: rpc(ok) })).ok, true)
  assert.equal((await verifyUsdcPayout({ ...args, fetchImpl: rpc({ status: '0x1', logs: [log(SAFE, W1, usdcUnits(1249))] }) })).ok, false, 'wrong amount')
  assert.equal((await verifyUsdcPayout({ ...args, fetchImpl: rpc({ status: '0x1', logs: [log(W2, W1, usdcUnits(1250))] }) })).ok, false, 'not from the Safe')
  assert.equal((await verifyUsdcPayout({ ...args, fetchImpl: rpc({ status: '0x1', logs: [log(SAFE, W2, usdcUnits(1250))] }) })).ok, false, 'wrong wallet')
  assert.equal((await verifyUsdcPayout({ ...args, fetchImpl: rpc({ status: '0x1', logs: [log(SAFE, W1, usdcUnits(1250), W2)] }) })).ok, false, 'not USDC')
  assert.equal((await verifyUsdcPayout({ ...args, fetchImpl: rpc({ ...ok, status: '0x0' }) })).ok, false, 'reverted')
  assert.equal((await verifyUsdcPayout({ ...args, fetchImpl: rpc(ok, '0x1') })).ok, false, 'not Base')
  assert.equal((await verifyUsdcPayout({ ...args, fetchImpl: rpc(null) })).ok, false)
  assert.equal((await verifyUsdcPayout({ ...args, rpcUrl: '' })).ok, false, 'no connection is never "paid"')
})

test('proof screenshots are size-limited and scanned', () => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')
  assert.deepEqual([scanProof(png).ok, scanProof(png).type], [true, 'image/png'])
  assert.equal(scanProof(Buffer.concat([png, Buffer.from('<script>alert(1)</script>')])).ok, false, 'data after the image')
  assert.equal(scanProof(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')).ok, false)
  assert.equal(scanProof(Buffer.from('%PDF-1.7 ...')).ok, false)
  assert.equal(scanProof(Buffer.alloc(2 * 1024 * 1024 + 1, 1)).ok, false)
  const withText = Buffer.from(png)
  const evil = Buffer.concat([withText.subarray(0, 33), Buffer.from([0, 0, 0, 13]), Buffer.from('tEXt<script>x</'), Buffer.from([0, 0, 0, 0]), withText.subarray(33)])
  assert.equal(scanProof(evil).ok, false, 'markup inside a chunk')
})

test('clicks: counted once per visitor, product and day; a removed member\'s link stops working', () => {
  const w = world()
  const go = (ip, t = T0) => c.recordClick(w.db, t, { code: w.amb.ref_code, productId: 'routerhouse', ip, device: 'ua' })
  const url = new URL(go('1.1.1.1'))
  assert.equal(url.origin, 'https://routerhouse.xyz')
  assert.deepEqual([url.searchParams.get('ref'), url.searchParams.get('utm_medium')], [w.amb.ref_code, 'ambassador'])
  go('1.1.1.1')
  go('1.1.1.2')
  assert.equal(c.myLinks(w.db, w.amb, 'https://t').find((l) => l.product === 'routerhouse').clicks, 2)
  assert.equal(c.recordClick(w.db, T0, { code: 'zzzzzz', productId: 'routerhouse', ip: '1' }), null)
  c.removeMember(w.db, T0, w.owner, w.amb.id)
  assert.equal(go('1.1.1.9'), null)
  assert.ok(!all(w.db, 'select ip_hash from clicks').some((r) => r.ip_hash.includes('1.1.1')), 'no raw IP is stored')
})

test('SEO area: keywords keep history, backlinks do not repeat, a published brief needs its page', () => {
  const w = world()
  const id = c.saveKeyword(w.db, T0, w.seo, { product: 'routerhouse', keyword: 'Swap API', position: 20 })
  assert.equal(c.saveKeyword(w.db, T0 + 7 * D, w.seo, { product: 'routerhouse', keyword: 'swap api', position: 12 }), id)
  assert.equal(c.seoData(w.db, w.seo).keywords[0].history.length, 2)
  c.addBacklink(w.db, T0, w.seo, { product: 'routerhouse', sourceUrl: 'https://dev.to/a', targetUrl: 'https://routerhouse.xyz/' })
  throwsCode(() => c.addBacklink(w.db, T0, w.seo, { product: 'routerhouse', sourceUrl: 'https://dev.to/a', targetUrl: 'https://routerhouse.xyz/' }), 'duplicate_backlink')
  throwsCode(() => c.saveBrief(w.db, T0, w.seo, { product: 'zayden', title: 'x', status: 'published' }), 'missing')
  c.addFixPage(w.db, T0, w.seo, { product: 'zayden', url: 'https://askzayden.xyz/' })
  c.addFixPage(w.db, T0, w.seo, { product: 'zayden', url: 'https://askzayden.xyz/' })
  assert.equal(c.seoData(w.db, w.seo).fixes.length, c.FIX_ITEMS.length)
  const rep = c.seoReport(w.db, T0 + 8 * D, w.seo, '2026-12')
  assert.deepEqual(rep.moves, [{ product: 'routerhouse', keyword: 'swap api', from: 20, to: 12 }])
})

/* ------------------------------------------------------------ HTTP layer --- */

async function httpWorld() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'team-test-'))
  const app = createApp({ DATA_DIR: dir, TEAM_DEV_LOGIN: '1', TEAM_OWNER_SUB: 'owner-sub', TEAM_BASE_URL: 'https://team.gullylabs.xyz' })
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r))
  const base = `http://127.0.0.1:${app.server.address().port}`
  const owner = one(app.db, "select * from members where role = 'owner'")
  for (const [email, role] of [['a@x.org', 'staff'], ['b@x.org', 'staff'], ['amb@x.org', 'ambassador']]) c.invite(app.db, Date.now(), owner, { email, role })
  const as = async (email) => {
    const r = await fetch(`${base}/auth/dev?as=${email}`, { redirect: 'manual' })
    const cookie = r.headers.get('set-cookie').split(';')[0]
    const me = await (await fetch(`${base}/api/me`, { headers: { cookie } })).json()
    const call = (p, body, extra = {}) => fetch(base + p, body === undefined ? { headers: { cookie }, redirect: 'manual' } : { method: 'POST', headers: { cookie, 'content-type': 'application/json', 'x-csrf': me.csrf, ...extra }, body: JSON.stringify(body) })
    return { cookie, me, call }
  }
  return { app, base, as, close: () => new Promise((r) => app.server.close(r)) }
}

test('HTTP: signed out sees nothing; internal surface is noindex; writes need the CSRF token', async () => {
  const h = await httpWorld()
  try {
    for (const p of ['/api/me', '/api/tasks', '/api/people', '/api/payouts', '/api/audit', '/api/proof/1', '/api/batches/1/safe.json']) assert.equal((await fetch(h.base + p)).status, 401, p)
    const page = await fetch(h.base + '/people', { redirect: 'manual' })
    assert.deepEqual([page.status, page.headers.get('location')], [302, '/signin'])
    assert.match(page.headers.get('x-robots-tag'), /noindex/)
    assert.match(await (await fetch(h.base + '/robots.txt')).text(), /Disallow: \//)
    assert.match(await (await fetch(h.base + '/signin')).text(), /Sign in with Oriden/)
    const a = await h.as('a@x.org')
    assert.equal((await a.call('/api/tasks', { template: 'data_entry', title: 'x', product: 'zayden' }, { 'x-csrf': 'wrong' })).status, 403)
    assert.equal((await a.call('/api/tasks', { template: 'data_entry', title: 'x', product: 'zayden' })).status, 403, 'staff cannot make tasks')
    for (const p of ['/api/people', '/api/payouts', '/api/settings', '/api/audit', '/api/seo', '/api/points', '/api/people/1', '/api/batches/1/safe.json']) assert.equal((await a.call(p)).status, 403, p)
    assert.equal((await fetch(h.base + '/r/zzzzzz/routerhouse', { redirect: 'manual' })).headers.get('location'), 'https://gullylabs.xyz/')
    assert.equal((await fetch(h.base + '/api/events/signup', { method: 'POST', headers: { 'x-team-event-key': 'gte_wrongwrongwrongwrongwrong' }, body: '{}' })).status, 401)
  } finally {
    await h.close()
  }
})

test("HTTP: one member cannot read another member's task or proof screenshot; removal ends the session at once", async () => {
  const h = await httpWorld()
  try {
    const o = await h.as('owner@gullylabs.xyz')
    const a = await h.as('a@x.org')
    const b = await h.as('b@x.org')
    const t = await (await o.call('/api/tasks', { template: 'data_entry', title: 'For A only', product: 'zayden', assigneeId: a.me.member.id })).json()
    const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
    assert.equal((await a.call(`/api/tasks/${t.id}/proof`, { url: 'https://example.com/p', file: Buffer.from('<html><script>1</script>').toString('base64') })).status, 400)
    assert.equal((await a.call(`/api/tasks/${t.id}/proof`, { url: 'https://example.com/p', file: png })).status, 200)
    const img = await a.call(`/api/proof/${t.id}`)
    assert.deepEqual([img.status, img.headers.get('content-type')], [200, 'image/png'])
    assert.match(img.headers.get('content-security-policy'), /sandbox/)
    assert.equal((await b.call(`/api/proof/${t.id}`)).status, 404)
    assert.equal((await b.call(`/api/tasks/${t.id}`)).status, 404)
    assert.equal((await b.call(`/api/tasks/${t.id}/proof`, { url: 'https://example.com/steal' })).status, 404)
    assert.deepEqual(await (await b.call('/api/tasks')).json(), [])
    assert.equal((await b.call('/api/tasks?scope=all')).status, 200)
    assert.deepEqual(await (await b.call('/api/tasks?scope=all')).json(), [])
    assert.equal((await o.call(`/api/people/${a.me.member.id}/remove`, {})).status, 200)
    assert.equal((await a.call('/api/me')).status, 401, 'the removed member is signed out on their next request')
    assert.equal((await fetch(`${h.base}/auth/dev?as=a@x.org`, { redirect: 'manual' })).status, 404)
  } finally {
    await h.close()
  }
})

test('HTTP: a product reports sign-ups with its own key; the marketing Safe cannot be another product Safe', async () => {
  const h = await httpWorld()
  try {
    const o = await h.as('owner@gullylabs.xyz')
    const amb = await h.as('amb@x.org')
    const { key } = await (await o.call('/api/eventkeys', { product: 'routerhouse' })).json()
    const ev = (body) => fetch(h.base + '/api/events/signup', { method: 'POST', headers: { 'x-team-event-key': key, 'content-type': 'application/json' }, body: JSON.stringify(body) })
    const r = await (await ev({ ref: amb.me.member.refCode, account: 'u-1', email: 'u1@example.org', ip: '5.5.5.5', device: 'dd', firstAction: true })).json()
    assert.equal(r.status, 'verified')
    assert.equal((await (await amb.call('/api/points')).json()).balance.total, 10)
    assert.equal((await o.call('/api/settings', { marketing_safe: '0x779E12e4140FC07888Dc5A460f6a59b09AE2eed9' })).status, 409)
    assert.equal((await o.call('/api/settings', { marketing_safe: '0xCaf7C1ce6F234bED687264cBE6210a4ab5c12fd6' })).status, 409)
    assert.equal((await o.call('/api/settings', { marketing_safe: SAFE })).status, 200)
    const s = await (await o.call('/api/settings')).json()
    assert.deepEqual([s.settings.rate_usd_per_point, s.connections.tendra, s.connections.base], [0, false, false], 'the rate starts at 0; nothing claims to be connected')
  } finally {
    await h.close()
  }
})

test('HTTP: the email key is write-only and owner-only', async () => {
  const h = await httpWorld()
  try {
    const o = await h.as('owner@gullylabs.xyz')
    const a = await h.as('amb@x.org')
    assert.equal((await a.call('/api/settings/mail-key', { key: 're_' + 'A'.repeat(30) })).status, 403)
    assert.equal((await o.call('/api/settings/mail-key', { key: 'sk_not_resend' })).status, 400)
    const key = 're_' + 'B'.repeat(30)
    const r = await o.call('/api/settings/mail-key', { key })
    assert.equal(r.status, 200)
    assert.deepEqual(await r.json(), { set: true })
    const s = await (await o.call('/api/settings')).text()
    assert.ok(!s.includes(key), 'the key never comes back')
    assert.equal(JSON.parse(s).connections.resend, true)
    const audit = await (await o.call('/api/audit')).text()
    assert.ok(!audit.includes(key), 'the key is not in the audit log')
    assert.deepEqual(await (await o.call('/api/settings/mail-key', { clear: true })).json(), { set: !!process.env.TEAM_MAIL_API_KEY })
  } finally {
    await h.close()
  }
})

test('the test sign-in can never exist in production', () => {
  assert.throws(() => createApp({ NODE_ENV: 'production', TEAM_DEV_LOGIN: '1', DATA_DIR: os.tmpdir() }, { db: openDb() }), /never be set in production/)
})

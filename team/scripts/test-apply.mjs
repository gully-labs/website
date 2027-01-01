// Open sign-up tests (node --test team/scripts/test-apply.mjs). No network: X is the stand-in from fixture-x.mjs, Oriden
// is a small fake, wallets are throwaway keys. Covers the state machine, the OAuth state checks, the minimums, the
// one-X-one-wallet rules, the post check (paid read with its cap, free link read), the wallet signature, approval
// (ambassador only) and the HTTP walls between an applicant and the portal.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import * as a from '../server/apply.mjs'
import * as c from '../server/core.mjs'
import { createApp } from '../server/app.mjs'
import { all, one, openDb, run } from '../server/db.mjs'
import { addressOfKeyForTest, signPersonalForTest } from '../server/vendor/evm-sig.mjs'
import { setMailFetchForTest } from '../server/mail.mjs'
import { createFakeX } from './fixture-x.mjs'

const D = 86_400_000
const T0 = Date.parse('2026-12-21T18:00:00Z')
const BASE = 'https://team.gullylabs.xyz'
const K = ['0x' + '11'.repeat(32), '0x' + '22'.repeat(32), '0x' + '33'.repeat(32)]
const W = K.map(addressOfKeyForTest)
const KEYS = { clientId: 'x-client-id-0123456789', clientSecret: 'x-client-secret-0123456789abcdef0123' }
const code = (fn, want) => assert.throws(fn, (e) => e.code === want || assert.fail(`expected ${want}, got ${e.code}: ${e.message}`))
const codeAsync = (p, want) => assert.rejects(p, (e) => e.code === want || assert.fail(`expected ${want}, got ${e.code}: ${e.message}`))
/** The short form as a person fills it in (made-up test data). */
const FORM = { name: 'Test Person', country: 'PT', timeZone: 'Europe/Lisbon', languages: 'English, Portuguese', x: '@test_person', telegram: 'https://t.me/test_person_tg', help: ['posts', 'translate'], rules: true }
const user = (h, { days = 400, followers = 1500, id } = {}, now = T0) => ({ id: id ?? String(1000 + h.length * 7 + h.charCodeAt(0)), handle: h.toLowerCase(), shown: h, name: h, createdAt: now - days * D, followers })

function world() {
  const db = openDb()
  const owner = one(db, 'select * from members where id = ?', c.ensureOwner(db, T0, { sub: 'owner-sub' }))
  const app = (sub, extra = {}) => a.forSignIn(db, T0, { sub, email: `${sub}@x.org`, name: sub, ip: '9.9.9.9', device: 'ua', ...extra })
  const x = createFakeX({ now: () => T0 })
  const xl = new a.XLogin({ keys: () => KEYS, fetchImpl: x.fetchImpl, now: () => T0 })
  return { db, owner, app, x, xl, get: (id) => one(db, 'select * from applications where id = ?', id) }
}
/** Connects X through the real OAuth code path of XLogin, against the stand-in. */
async function connect(w, app, codeName, now = T0) {
  const s = w.xl.start(app.id, `${BASE}/apply/x/callback`)
  const out = await w.xl.finish(new URLSearchParams({ state: s.state, code: codeName }), s.tx, app.id)
  assert.equal(out.ok, true, out.message)
  return a.linkX(w.db, now, app, out.user)
}
function signWallet(w, app, key, now = T0) {
  const ch = a.walletChallenge(w.db, now, app, addressOfKeyForTest(key), BASE)
  return a.setWallet(w.db, now, app, { nonce: ch.nonce, signature: signPersonalForTest(ch.message, key) })
}
/** An application taken all the way to "ready to send". */
async function ready(w, sub, handle, key) {
  let app = await connect(w, w.app(sub), `ok-${handle}`)
  w.x.post(handle, a.postText(app.verify_code))
  app = (await a.checkPost(w.db, T0, app, { x: w.xl })).app
  return signWallet(w, app, key)
}

test('the steps come in order and each one is saved', async () => {
  const w = world()
  let app = w.app('sub-a')
  assert.equal(a.stepOf(app), 'x')
  code(() => a.walletChallenge(w.db, T0, app, W[0], BASE), 'no_post') // the wallet is the last step
  app = await connect(w, app, 'ok-alice')
  assert.equal(a.stepOf(app), 'post')
  assert.match(app.verify_code, /^GL-[A-Z2-9]{6}$/)
  assert.equal(app.x_handle, 'alice')
  code(() => a.walletChallenge(w.db, T0, app, W[0], BASE), 'no_post')
  w.x.post('alice', a.postText(app.verify_code))
  app = (await a.checkPost(w.db, T0, app, { x: w.xl })).app
  assert.equal(a.stepOf(app), 'wallet')
  app = signWallet(w, app, K[0])
  assert.equal(a.stepOf(app), 'review')
  // a returning applicant gets the same application, where they stopped
  assert.equal(a.stepOf(a.forSignIn(w.db, T0 + D, { sub: 'sub-a' })), 'review')
  app = a.submit(w.db, T0, app, { form: FORM })
  assert.equal(a.stepOf(app), 'submitted')
  code(() => a.unlinkX(w.db, T0, app), 'not_draft') // nothing changes while it is being read
  code(() => a.clearWallet(w.db, T0, app), 'not_draft')
})

test('without X keys nothing is ever marked verified, and the form still goes to the owner', async () => {
  const w = world()
  const off = new a.XLogin({ keys: () => null, fetchImpl: w.x.fetchImpl, now: () => T0 })
  assert.equal(off.configured, false)
  assert.equal(off.start(1, `${BASE}/apply/x/callback`), null)
  const sent = a.submit(w.db, T0, w.app('sub-a'), { form: FORM })
  assert.equal(sent.status, 'submitted')
  assert.equal(sent.x_verified_at, null)
  assert.equal(sent.x_handle, null)
  assert.equal(a.view(w.db, T0, w.app('sub-new'), { xOn: false }).xOn, false)
})

test('X sign-in: PKCE, a state bound to the cookie and the application, used once; no refresh scope', async () => {
  const w = world()
  const app = w.app('sub-a')
  const s = w.xl.start(app.id, `${BASE}/apply/x/callback`)
  const q = new URL(s.location).searchParams
  assert.equal(new URL(s.location).origin + new URL(s.location).pathname, 'https://x.com/i/oauth2/authorize')
  assert.equal(q.get('code_challenge_method'), 'S256')
  assert.ok(q.get('code_challenge').length >= 43)
  assert.equal(q.get('scope'), 'tweet.read users.read') // no offline.access: X issues no refresh token
  assert.equal(q.get('redirect_uri'), `${BASE}/apply/x/callback`)
  const cb = (state, c2 = 'ok-alice') => new URLSearchParams({ state, code: c2 })
  assert.equal((await w.xl.finish(cb(s.state), 'someone-elses-cookie-value-xxxxxxxx', app.id)).code, 'x_state')
  // the cookie of another sign-in does not fit this state, and the state alone is not a cookie
  assert.equal((await w.xl.finish(cb(s.state), w.xl.start(app.id, `${BASE}/apply/x/callback`).tx, app.id)).code, 'x_state')
  assert.equal((await w.xl.finish(cb(s.state), s.state, app.id)).code, 'x_state')
  const s2 = w.xl.start(app.id, `${BASE}/apply/x/callback`)
  assert.equal((await w.xl.finish(cb(s2.state), s2.tx, app.id + 1)).code, 'x_state') // another application's session
  assert.equal((await w.xl.finish(cb(s2.state), s2.tx, app.id)).code, 'x_state') // the state died with that try: one use
  const s3 = w.xl.start(app.id, `${BASE}/apply/x/callback`)
  assert.equal((await w.xl.finish(new URLSearchParams({ state: s3.state, error: 'access_denied' }), s3.tx, app.id)).code, 'x_denied')
  assert.equal(w.x.calls.token, 0) // none of the refused tries reached X
  const s4 = w.xl.start(app.id, `${BASE}/apply/x/callback`)
  const ok = await w.xl.finish(cb(s4.state), s4.tx, app.id)
  assert.equal(ok.ok, true)
  assert.equal((await w.xl.finish(cb(s4.state), s4.tx, app.id)).code, 'x_state') // one use
  assert.equal(ok.user.handle, 'alice')
  assert.equal(JSON.stringify(ok).includes('tok-'), false) // the token never leaves XLogin
  // the token is in memory only: no table holds it
  for (const t of all(w.db, "select name from sqlite_master where type = 'table'")) assert.equal(JSON.stringify(all(w.db, `select * from ${t.name}`)).includes('tok-alice'), false, t.name)
})

test('minimums: 90 days and 100 followers by default, changed in Settings, said in plain words', async () => {
  const w = world()
  const app = w.app('sub-a')
  code(() => a.linkX(w.db, T0, app, user('Young', { days: 41 })), 'x_too_new')
  assert.throws(() => a.linkX(w.db, T0, app, user('Young', { days: 41 })), /41 days old.*at least 90 days/)
  code(() => a.linkX(w.db, T0, app, user('Small', { followers: 12 })), 'x_too_small')
  assert.equal(a.stepOf(w.get(app.id)), 'x') // nothing was linked
  c.saveSettings(w.db, T0, w.owner, { apply_min_x_age_days: 30, apply_min_x_followers: 10 })
  assert.equal(a.linkX(w.db, T0, app, user('Young', { days: 41, followers: 12 })).x_handle, 'young')
  code(() => c.saveSettings(w.db, T0, { role: 'ambassador' }, { apply_min_x_followers: 0 }), 'forbidden')
})

test('one X account per person: a second application, or a member, with the same account is refused at once', async () => {
  const w = world()
  await connect(w, w.app('sub-a'), 'ok-alice')
  await codeAsync(connect(w, w.app('sub-b'), 'ok-alice'), 'x_taken')
  // a team member's linked handle is taken too
  const m = c.invite(w.db, T0, w.owner, { email: 'amb@x.org', role: 'ambassador' })
  c.setXHandle(w.db, T0, c.memberForSignIn(w.db, T0, { sub: 'sub-m', email: 'amb@x.org', emailVerified: true }), '@Carol')
  assert.ok(m.id)
  await codeAsync(connect(w, w.app('sub-c'), 'ok-carol'), 'x_taken')
  // the same person may reconnect their own account (a new code is made)
  const again = await connect(w, w.get(1), 'ok-alice')
  assert.equal(again.x_handle, 'alice')
})

test('post check: the paid read finds the code, is counted, and stops at three tries and at the daily cap', async () => {
  const w = world()
  let app = await connect(w, w.app('sub-a'), 'ok-alice')
  let r = await a.checkPost(w.db, T0, app, { x: w.xl })
  assert.equal(r.found, false)
  assert.equal(r.paid, true)
  assert.equal(a.spentMicros(w.db, T0), a.RULES.postReadMicros) // an empty answer is booked as one read
  await codeAsync(a.checkPost(w.db, T0 + 1000, w.get(app.id), { x: w.xl }), 'slow_down')
  w.x.post('alice', 'something else entirely')
  w.x.post('alice', a.postText(app.verify_code))
  r = await a.checkPost(w.db, T0 + 30_000, w.get(app.id), { x: w.xl })
  assert.equal(r.found, true)
  assert.equal(a.stepOf(r.app), 'wallet')
  assert.match(r.app.post_url, /^https:\/\/x\.com\/Alice\/status\/\d+$/)
  assert.equal(w.xl.tokenFor(app.id), null) // verified: the token is dropped
  assert.equal(w.x.calls.revoke >= 0, true)
  // three paid tries, then the link
  app = await connect(w, w.app('sub-b'), 'ok-bob')
  for (let i = 0; i < 3; i++) assert.equal((await a.checkPost(w.db, T0 + i * 30_000, w.get(app.id), { x: w.xl })).paid, true)
  const fourth = await a.checkPost(w.db, T0 + 200_000, w.get(app.id), { x: w.xl })
  assert.equal(fourth.paid, false)
  assert.equal(fourth.needLink, true)
  // the cap: no paid read once today's limit is reached; the owner is told once
  c.saveSettings(w.db, T0, w.owner, { apply_x_cap_usd_day: 0.02 })
  const before = w.x.calls.timeline
  app = await connect(w, w.app('sub-c'), 'ok-carol')
  const capped = await a.checkPost(w.db, T0, app, { x: w.xl })
  assert.equal(capped.needLink, true)
  assert.equal(w.x.calls.timeline, before)
  assert.equal(a.budgetFor(w.db, T0, a.RULES.userReadMicros), false)
  assert.equal(a.budgetFor(w.db, T0 + D, a.RULES.userReadMicros), true) // a new day
})

test('the spend alert goes out once a day at 80 % of the cap', () => {
  const w = world()
  c.saveSettings(w.db, T0, w.owner, { apply_x_cap_usd_day: 0.1 })
  a.book(w.db, T0, 50_000, 't')
  assert.equal(all(w.db, "select * from audit where action = 'x.cap_alert'").length, 0)
  a.book(w.db, T0, 30_000, 't')
  a.book(w.db, T0, 10_000, 't')
  assert.equal(all(w.db, "select * from audit where action = 'x.cap_alert'").length, 1)
  assert.equal(all(w.db, "select * from tg_outbox where kind = 'x_cap'").length, 1)
  assert.deepEqual(a.spendView(w.db, T0), { day: '2026-12-21', spentUsd: 0.09, capUsd: 0.1, reads: 3 })
})

test('post check by link: free, must be by the connected account, carry the code, and count once', async () => {
  const w = world()
  let app = await connect(w, w.app('sub-a'), 'ok-alice')
  const other = w.x.post('mallory', a.postText(app.verify_code))
  const noCode = w.x.post('alice', 'hello')
  const good = w.x.post('alice', a.postText(app.verify_code))
  const f = { fetchImpl: w.x.fetchImpl }
  await codeAsync(a.checkPost(w.db, T0, app, { url: 'https://example.com/x', ...f }), 'bad_link')
  assert.match((await a.checkPost(w.db, T0, app, { url: other.url, ...f })).why, /by @mallory.*@Alice/)
  assert.match((await a.checkPost(w.db, T0, app, { url: noCode.url, ...f })).why, /does not carry your code/)
  assert.match((await a.checkPost(w.db, T0, app, { url: 'https://x.com/alice/status/1234567890123', ...f })).why, /no public post/)
  const r = await a.checkPost(w.db, T0, app, { url: good.url, ...f })
  assert.equal(r.found, true)
  assert.equal(a.spentMicros(w.db, T0), 0) // nothing paid
  assert.equal(w.x.calls.timeline, 0)
  // the same post cannot verify a second application
  run(w.db, "update applications set x_handle = 'alice2', x_user_id = 'zz' where id = ?", app.id)
  const b = a.linkX(w.db, T0, w.app('sub-b'), user('Alice', { id: '777' }))
  run(w.db, 'update applications set verify_code = ? where id = ?', app.verify_code, b.id)
  await codeAsync(a.checkPost(w.db, T0, w.get(b.id), { url: good.url, ...f }), 'post_used')
  // ten link checks an hour
  const cc = await connect(w, w.app('sub-c'), 'ok-carol')
  for (let i = 0; i < 10; i++) await a.checkPost(w.db, T0, cc, { url: noCode.url, ...f })
  await codeAsync(a.checkPost(w.db, T0, cc, { url: noCode.url, ...f }), 'slow_down')
})

test('wallet: a signed message bound to the site, the address, Base, a nonce and ten minutes', async () => {
  const w = world()
  let app = await connect(w, w.app('sub-a'), 'ok-alice')
  w.x.post('alice', a.postText(app.verify_code))
  app = (await a.checkPost(w.db, T0, app, { x: w.xl })).app
  code(() => a.walletChallenge(w.db, T0, app, '0x123', BASE), 'bad_address')
  const ch = a.walletChallenge(w.db, T0, app, W[0].toLowerCase(), BASE)
  assert.ok(ch.message.startsWith(`team.gullylabs.xyz wants you to sign in with your Ethereum account:\n${W[0]}\n`))
  for (const line of ['URI: https://team.gullylabs.xyz/apply', 'Chain ID: 8453', `Nonce: ${ch.nonce}`, 'Issued At: 2026-12-21T18:00:00.000Z', 'Expiration Time: 2026-12-21T18:10:00.000Z', 'sends no transaction']) assert.ok(ch.message.includes(line), line)
  // signed by another wallet
  code(() => a.setWallet(w.db, T0, app, { nonce: ch.nonce, signature: signPersonalForTest(ch.message, K[1]) }), 'wrong_wallet')
  // a challenge is used once, even by a failed try
  code(() => a.setWallet(w.db, T0, app, { nonce: ch.nonce, signature: signPersonalForTest(ch.message, K[0]) }), 'stale')
  const ch2 = a.walletChallenge(w.db, T0, app, W[0], BASE)
  code(() => a.setWallet(w.db, T0 + 11 * 60_000, app, { nonce: ch2.nonce, signature: signPersonalForTest(ch2.message, K[0]) }), 'stale')
  const ch3 = a.walletChallenge(w.db, T0, app, W[0], BASE)
  code(() => a.setWallet(w.db, T0, w.app('sub-other'), { nonce: ch3.nonce, signature: signPersonalForTest(ch3.message, K[0]) }), 'stale') // not another application's
  code(() => a.setWallet(w.db, T0, app, { nonce: ch3.nonce, signature: '0x1234' }), 'bad_signature')
  app = signWallet(w, app, K[0])
  assert.equal(app.wallet, W[0])
  assert.equal(a.stepOf(app), 'review')
})

test('one wallet per person: taken by another application or by a member', async () => {
  const w = world()
  await ready(w, 'sub-a', 'alice', K[0])
  let b = await connect(w, w.app('sub-b'), 'ok-bob')
  w.x.post('bob', a.postText(b.verify_code))
  b = (await a.checkPost(w.db, T0, b, { x: w.xl })).app
  code(() => a.walletChallenge(w.db, T0, b, W[0], BASE), 'wallet_taken')
  assert.throws(() => a.walletChallenge(w.db, T0, b, W[0], BASE), /One wallet per person/)
  const m = c.memberForSignIn(w.db, T0, { sub: 'sub-m', email: c.invite(w.db, T0, w.owner, { email: 'amb@x.org', role: 'ambassador' }).email, emailVerified: true })
  run(w.db, 'update members set payout_wallet = ? where id = ?', W[1], m.id)
  code(() => a.walletChallenge(w.db, T0, b, W[1], BASE), 'wallet_taken')
  assert.equal(signWallet(w, b, K[2]).wallet, W[2])
})

test('the one-time wallet link: 15 minutes, once, and only for a draft', async () => {
  const w = world()
  let app = await connect(w, w.app('sub-a'), 'ok-alice')
  code(() => a.signLink(w.db, T0, app, BASE), 'no_post')
  w.x.post('alice', a.postText(app.verify_code))
  app = (await a.checkPost(w.db, T0, app, { x: w.xl })).app
  const l = a.signLink(w.db, T0, app, BASE)
  const token = l.url.split('/').pop()
  assert.ok(l.url.startsWith(`${BASE}/apply/sign/`))
  assert.equal(JSON.stringify(all(w.db, 'select * from apply_links')).includes(token), false) // only its hash is stored
  assert.equal(a.appForSignLink(w.db, T0, token).id, app.id)
  assert.equal(a.appForSignLink(w.db, T0 + 16 * 60_000, token), null)
  assert.equal(a.appForSignLink(w.db, T0, token.slice(0, -2) + 'zz'), null)
  const l2 = a.signLink(w.db, T0, app, BASE) // a new link kills the old one
  assert.equal(a.appForSignLink(w.db, T0, token), null)
  const t2 = l2.url.split('/').pop()
  a.useSignLink(w.db, T0, t2)
  assert.equal(a.appForSignLink(w.db, T0, t2), null)
})

test('approve makes an ambassador and nothing else; reject keeps them out; applying again waits 30 days', async () => {
  const w = world()
  let app = a.submit(w.db, T0, await ready(w, 'sub-a', 'alice', K[0]), { form: FORM })
  assert.equal(all(w.db, "select * from tg_outbox where kind = 'application'").length, 1) // the owner is told
  assert.equal(c.memberForSignIn(w.db, T0, { sub: 'sub-a', email: 'sub-a@x.org', emailVerified: true }), null) // not in before approval
  code(() => a.decide(w.db, T0, { role: 'lead', id: 9 }, app.id, { approve: true }), 'forbidden')
  const out = a.decide(w.db, T0 + 1000, w.owner, app.id, { approve: true, role: 'staff' })
  assert.equal(out.member.role, 'ambassador') // never another role, whatever is sent
  assert.equal(out.member.status, 'active')
  assert.equal(out.member.x_handle, 'alice')
  assert.equal(out.member.payout_wallet, W[0])
  const proof = one(w.db, 'select * from wallet_proofs where member_id = ?', out.member.id)
  assert.equal(proof.address, W[0])
  assert.ok(proof.signature.startsWith('0x'))
  const m = c.memberForSignIn(w.db, T0 + 2000, { sub: 'sub-a', email: 'sub-a@x.org', emailVerified: true })
  assert.equal(m.role, 'ambassador')
  assert.equal(c.canOpen(m, 'people'), false)
  assert.equal(c.canOpen(m, 'applications'), false)
  assert.equal(c.canOpen(m, 'settings'), false)
  code(() => a.decide(w.db, T0, w.owner, app.id, { approve: true }), 'not_waiting')
  // reject, with and without a reason
  let b = a.submit(w.db, T0, await ready(w, 'sub-b', 'bob', K[1]), { form: FORM })
  b = w.get(a.decide(w.db, T0, w.owner, b.id, { approve: false, reason: ' Not a fit right now ' }).application.id)
  assert.equal(b.status, 'rejected')
  assert.equal(a.view(w.db, T0, b, {}).reason, 'Not a fit right now')
  assert.equal(c.memberForSignIn(w.db, T0, { sub: 'sub-b', email: 'sub-b@x.org', emailVerified: true }), null)
  code(() => a.again(w.db, T0 + 29 * D, b), 'too_soon')
  const fresh = a.again(w.db, T0 + 31 * D, b)
  assert.equal(a.stepOf(fresh), 'x')
  assert.equal(fresh.wallet, null)
  // mails
  assert.match(a.decisionMail({ email: 'p@x.org', name: 'P' }, true, BASE)[2], /approved/)
  assert.match(a.decisionMail({ email: 'p@x.org', reason: 'Why' }, false, BASE)[2], /Reason: Why/)
  assert.equal(a.decisionMail({ email: null }, true, BASE), null)
})

test('screening hints are hints: young, small, look-alike, our names, bursts from one network', async () => {
  const w = world()
  const A = await ready(w, 'sub-a', 'alice', K[0])
  assert.deepEqual(a.hints(w.db, T0, A).map((h) => h.key), [])
  assert.equal(a.skeleton('Al1ce__'), a.skeleton('alice'))
  const b = a.linkX(w.db, T0, w.app('sub-b', { ip: '8.8.8.8' }), user('A1ice', { days: 100, followers: 150 }))
  assert.deepEqual(a.hints(w.db, T0, b).map((h) => h.key).sort(), ['lookalike', 'small', 'young'])
  const g = a.linkX(w.db, T0, w.app('sub-g', { ip: '7.7.7.7' }), user('GullyLabs_Help', { id: '4242' }))
  assert.ok(a.hints(w.db, T0, g).some((h) => h.key === 'brand'))
  for (const s of ['n1', 'n2', 'n3']) w.app(s, { ip: '5.5.5.5' })
  assert.ok(a.hints(w.db, T0, w.app('n1', { ip: '5.5.5.5' })).some((h) => h.key === 'burst'))
  // a hint never decides: the application is still listed as it was
  assert.equal(a.list(w.db, T0).applications.find((r) => r.id === g.id).status, 'draft')
})

test('the post wording is one value, carries the code and the disclosure, and fits a post', () => {
  const t = a.postText('GL-ABC234')
  assert.ok(t.includes('GL-ABC234'))
  assert.ok(/may pay me/.test(t)) // the disclosure line
  assert.ok(t.length <= 280)
  assert.equal(a.postText('GL-X', { TEAM_APPLY_POST_TEXT: 'Mine {code}' }), 'Mine GL-X')
  assert.equal(a.postText('GL-X', { TEAM_APPLY_POST_TEXT: 'no placeholder' }), a.postText('GL-X')) // a text without the code is ignored
  assert.ok(a.intentUrl(t).startsWith('https://x.com/intent/post?text=I%20am%20applying'))
})

test('X keys are write-only: saved to a 0600 file, never returned', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'team-apply-'))
  assert.equal(a.xKeys(dir, {}), null)
  assert.throws(() => a.saveXKeys(dir, { clientId: 'short', clientSecret: 'x' }, {}), (e) => e.code === 'bad_key')
  assert.equal(a.saveXKeys(dir, KEYS, {}), true)
  assert.deepEqual(a.xKeys(dir, {}), KEYS)
  assert.equal(a.saveXKeys(dir, null, {}), false)
  assert.equal(a.saveXKeys(dir, null, { TEAM_X_CLIENT_ID: 'a', TEAM_X_CLIENT_SECRET: 'b' }), true) // the env pair still counts
})

/* ------------------------------------------------------------------- HTTP --- */

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
/** A server with a fake Oriden and the X stand-in behind fetch, like production wiring (no test sign-in). */
async function prodLike(env = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'team-apply-'))
  const x = createFakeX()
  let nonce = null
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(String(url))
    if (u.hostname === 'oriden.xyz' && u.pathname === '/oauth2/token') {
      const sub = new URLSearchParams(init.body).get('code')
      return Response.json({ access_token: `at-${sub}`, id_token: `h.${b64({ iss: 'https://oriden.xyz', aud: 'gully-team', nonce, exp: Math.floor(Date.now() / 1000) + 600, sub })}.s` })
    }
    if (u.hostname === 'oriden.xyz' && u.pathname === '/v1/profile') {
      const sub = init.headers.authorization.replace('Bearer at-', '')
      return Response.json({ sub, client: 'gully-team', email: `${sub}@x.org`, displayName: sub })
    }
    return x.fetchImpl(url, init)
  }
  const app = createApp({ DATA_DIR: dir, TEAM_OWNER_SUB: 'owner-sub', TEAM_BASE_URL: BASE, TEAM_HASH_SALT: 's', ...env }, { fetchImpl })
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r))
  const base = `http://127.0.0.1:${app.server.address().port}`
  /** A browser: keeps cookies, never follows redirects. */
  const browser = () => {
    const jar = new Map()
    const go = async (p, { body, csrf } = {}) => {
      const r = await fetch(base + p, { method: body ? 'POST' : 'GET', redirect: 'manual', headers: { cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '), ...(body ? { 'content-type': 'application/json', 'x-csrf': csrf ?? '' } : {}) }, body: body ? JSON.stringify(body) : undefined })
      for (const sc of r.headers.getSetCookie()) {
        const [k, ...v] = sc.split(';')[0].split('=')
        v.join('=') ? jar.set(k, v.join('=')) : jar.delete(k)
      }
      return r
    }
    const signIn = async (sub, as) => {
      const s = await go(`/auth/start${as ? `?as=${as}` : ''}`)
      const q = new URL(s.headers.get('location')).searchParams
      nonce = q.get('nonce')
      return go(`/auth/gully/callback?state=${q.get('state')}&code=${sub}`)
    }
    return { go, signIn, jar }
  }
  return { app, base, x, browser, dir, close: () => new Promise((r) => app.server.close(r)) }
}

test('HTTP: a non-member who signs in lands on Apply, never on the old error, and cannot reach the portal', async () => {
  const s = await prodLike({ TEAM_X_CLIENT_ID: KEYS.clientId, TEAM_X_CLIENT_SECRET: KEYS.clientSecret })
  try {
    const b = s.browser()
    const cb = await b.signIn('newcomer')
    assert.equal(cb.status, 302)
    assert.equal(cb.headers.get('location'), '/apply')
    assert.ok(b.jar.has('__Host-team_apply'))
    assert.equal(b.jar.has('__Host-team'), false) // no member session
    const page = await b.go('/apply')
    assert.equal(page.status, 200)
    assert.match(await page.text(), /apply\.js/)
    const st = await (await b.go('/api/apply')).json()
    assert.equal(st.step, 'x')
    assert.equal(st.xOn, true)
    assert.equal(st.email, 'newcomer@x.org')
    // the walls: no member page or API answers an applicant
    for (const p of ['/', '/tasks', '/people', '/settings', '/applications']) assert.equal((await b.go(p)).headers.get('location'), '/signin', p)
    for (const p of ['/api/me', '/api/people', '/api/applications', '/api/settings', '/api/tasks']) assert.equal((await b.go(p)).status, 401, p)
    assert.equal((await b.go('/api/applications/1/decide', { body: { approve: true }, csrf: st.csrf })).status, 401)
    // every write needs the page's CSRF token
    assert.equal((await b.go('/api/apply/x/disconnect', { body: {}, csrf: 'wrong' })).status, 403)
    // connect X: the state cookie and the application must match
    const start = await b.go('/apply/x/start')
    const loc = new URL(start.headers.get('location'))
    assert.equal(loc.hostname, 'x.com')
    assert.ok(b.jar.has('__Host-team_xtx'))
    const stranger = s.browser()
    await stranger.signIn('stranger')
    assert.equal((await stranger.go(`/apply/x/callback?state=${loc.searchParams.get('state')}&code=ok-alice`)).headers.get('location'), '/apply?x=x_state')
    // the stranger's try burnt nothing of the newcomer's application; the newcomer starts again and links
    const start2 = await b.go('/apply/x/start')
    const done = await b.go(`/apply/x/callback?state=${new URL(start2.headers.get('location')).searchParams.get('state')}&code=ok-alice`)
    assert.equal(done.headers.get('location'), '/apply?x=linked')
    let v = await (await b.go('/api/apply')).json()
    assert.equal(v.step, 'post')
    assert.equal(v.x.handle, 'Alice')
    assert.ok(v.post.intentUrl.includes(encodeURIComponent(v.post.code)))
    assert.equal(JSON.stringify(v).includes('tok-'), false)
    // a too-new account says why, once
    const y = s.browser()
    await y.signIn('young-one')
    const ys = await y.go('/apply/x/start')
    assert.equal((await y.go(`/apply/x/callback?state=${new URL(ys.headers.get('location')).searchParams.get('state')}&code=new-bob`)).headers.get('location'), '/apply?x=x_too_new')
    const yv = await (await y.go('/api/apply')).json()
    assert.match(yv.notice.message, /(9|10) days old/)
    assert.equal((await (await y.go('/api/apply')).json()).notice, null)
    // post, check, wallet through the one-time link (no session there), send
    s.x.post('alice', v.post.text)
    v = await (await b.go('/api/apply/post/check', { body: {}, csrf: st.csrf })).json()
    assert.equal(v.found, true)
    const link = await (await b.go('/api/apply/wallet/link', { body: {}, csrf: st.csrf })).json()
    const tok = link.url.split('/').pop()
    const anon = s.browser()
    assert.equal((await anon.go(`/apply/sign/${tok}`)).status, 200)
    const ch = await (await anon.go(`/api/apply/sign/${tok}/challenge`, { body: { address: W[0] } })).json()
    assert.equal((await anon.go(`/api/apply/sign/${tok}/save`, { body: { nonce: ch.nonce, signature: signPersonalForTest(ch.message, K[0]) } })).status, 200)
    assert.equal((await anon.go(`/api/apply/sign/${tok}`)).status, 410) // used
    assert.equal((await b.go('/api/apply/submit', { body: { form: FORM }, csrf: st.csrf })).status, 400) // rules not ticked
    v = await (await b.go('/api/apply/submit', { body: { terms: true, form: FORM }, csrf: st.csrf })).json()
    assert.equal(v.status, 'submitted')
    // approved: the next visit to /apply becomes a member session of an ambassador
    const owner = one(s.app.db, "select * from members where role = 'owner'")
    a.decide(s.app.db, Date.now(), owner, v.id, { approve: true })
    const into = await b.go('/apply')
    assert.equal(into.headers.get('location'), '/')
    assert.ok(b.jar.has('__Host-team'))
    assert.equal(b.jar.has('__Host-team_apply'), false)
    const me = await (await b.go('/api/me')).json()
    assert.equal(me.member.role, 'ambassador')
    assert.equal(me.areas.people, false)
    assert.equal(me.areas.applications, false)
    assert.equal((await b.go('/api/applications')).status, 403)
    // nothing secret in what the server logged about X: the audit holds no token and no key
    const log = JSON.stringify(all(s.app.db, 'select * from audit'))
    assert.equal(/tok-|x-client-secret/.test(log), false)
  } finally {
    await s.close()
  }
})

test('HTTP: without X keys the form is still sent; an invite and a closed sign-up work as before', async () => {
  const s = await prodLike()
  try {
    const b = s.browser()
    await b.signIn('newcomer')
    const st = await (await b.go('/api/apply')).json()
    assert.equal(st.xOn, false)
    assert.equal((await b.go('/apply/x/start')).headers.get('location'), '/apply?x=x_off')
    const wrong = await b.go('/api/apply/submit', { body: { terms: true, form: { ...FORM, country: 'ZZ' } }, csrf: st.csrf })
    assert.equal(wrong.status, 400)
    assert.equal((await wrong.json()).field, 'country') // the page marks the field
    assert.equal(s.x.calls.token + s.x.calls.me, 0)
    // a removed member does not come back as an applicant
    const owner = one(s.app.db, "select * from members where role = 'owner'")
    c.invite(s.app.db, Date.now(), owner, { email: 'gone@x.org', role: 'staff' })
    const g = s.browser()
    assert.equal((await g.signIn('gone')).headers.get('location'), '/')
    c.removeMember(s.app.db, Date.now(), owner, one(s.app.db, "select id from members where email = 'gone@x.org'").id)
    assert.equal((await s.browser().signIn('gone')).headers.get('location'), '/signin?e=removed')
    // an invited person still joins by invite, as staff, without applying
    c.invite(s.app.db, Date.now(), owner, { email: 'hire@x.org', role: 'staff' })
    assert.equal((await s.browser().signIn('hire')).headers.get('location'), '/')
    // closed: back to invite-only
    c.saveSettings(s.app.db, Date.now(), owner, { apply_open: 0 })
    assert.equal((await s.browser().signIn('late')).headers.get('location'), '/signin?e=not_invited')
    assert.equal(one(s.app.db, "select count(*) n from applications where sub = 'late'").n, 0)
    // the owner saves X keys in Settings: write-only, then Connect X opens
    const o = s.browser()
    assert.equal((await o.signIn('owner-sub')).headers.get('location'), '/')
    const me = await (await o.go('/api/me')).json()
    const set = await (await o.go('/api/settings/x-key', { body: KEYS, csrf: me.csrf })).json()
    assert.deepEqual(set, { set: true })
    const settings = await (await o.go('/api/settings')).text()
    assert.equal(settings.includes(KEYS.clientSecret) || settings.includes(KEYS.clientId), false)
    assert.equal(JSON.parse(settings).connections.x, true)
    assert.equal((await (await b.go('/api/apply')).json()).xOn, true)
    assert.equal((await o.go('/api/settings/x-key', { body: { clientId: 'nope', clientSecret: 'nope' }, csrf: me.csrf })).status, 400)
    const list = await (await o.go('/api/applications')).json()
    assert.equal(list.counts.started, 1)
    assert.equal(list.xOn, true)
  } finally {
    await s.close()
  }
})

// Regression (deploy run 20261222T015427Z, apply journey gate red at the 5th and 6th applicant): the write limit was
// one counter per IP, shared by every applicant behind it (and with tracked-link clicks), so ordinary use by a few
// people on one network answered "Too many requests".
test('HTTP: the write limit is per application; several applicants on one network do not block each other', async () => {
  const s = await prodLike({ TEAM_X_CLIENT_ID: KEYS.clientId, TEAM_X_CLIENT_SECRET: KEYS.clientSecret })
  try {
    // tracked-link clicks from the same address do not use up an applicant's writes
    for (let i = 0; i < 30; i++) await fetch(`${s.base}/r/abcd/tendra`, { redirect: 'manual' })
    let last
    for (let n = 0; n < 6; n++) {
      const b = s.browser()
      await b.signIn(`shared-net-${n}`)
      const st = await (await b.go('/api/apply')).json()
      for (let i = 0; i < 12; i++) {
        const r = await b.go('/api/apply/wallet/remove', { body: {}, csrf: st.csrf })
        assert.notEqual(r.status, 429, `applicant ${n + 1}, write ${i + 1}`)
      }
      last = { b, st }
    }
    // one application that hammers is still slowed down
    let slowed = false
    for (let i = 0; i < 40 && !slowed; i++) slowed = (await last.b.go('/api/apply/wallet/remove', { body: {}, csrf: last.st.csrf })).status === 429
    assert.equal(slowed, true)
    // and so is one address far past what a shared network of applicants needs
    const other = s.browser()
    await other.signIn('shared-net-fresh')
    const ost = await (await other.go('/api/apply')).json()
    assert.notEqual((await other.go('/api/apply/wallet/remove', { body: {}, csrf: ost.csrf })).status, 429)
  } finally {
    await s.close()
  }
})

test('the form: every field checked, handles tidied, and nothing else kept (no ID, address or wallet key)', () => {
  const w = world()
  const app = w.app('sub-f')
  for (const [field, v] of [['name', ' '], ['country', 'ZZ'], ['country', 'Portugal'], ['timeZone', 'Mars/Base'], ['languages', ''], ['x', 'not a handle'], ['telegram', 'abc'], ['help', []], ['help', ['nothing we list']], ['rules', false]]) {
    assert.throws(() => a.submit(w.db, T0, app, { form: { ...FORM, [field]: v } }), (e) => e.code === 'bad_form' && e.field === field, field)
  }
  assert.throws(() => a.submit(w.db, T0, app, { form: { ...FORM, x: '', telegram: '' } }), /X handle, your Telegram username, or both/)
  const sent = a.submit(w.db, T0, app, { form: { ...FORM, x: 'https://x.com/Test_Person?s=20', passport: 'X123', homeAddress: '1 Street', privateKey: '0xdead', seedPhrase: 'one two' } })
  assert.deepEqual(JSON.parse(sent.form), { name: 'Test Person', country: 'PT', timeZone: 'Europe/Lisbon', languages: 'English, Portuguese', x: 'Test_Person', telegram: 'test_person_tg', help: ['posts', 'translate'] })
  assert.equal(/X123|1 Street|0xdead|one two/.test(JSON.stringify(all(w.db, 'select * from applications'))), false)
})

test('text from strangers: no markup, links, hidden characters or long text; it reaches Telegram and mail as plain words', () => {
  const w = world()
  const app = w.app('sub-h')
  const bads = ['<img src=x onerror=alert(1)>', '<b>Ann</b>', 'claim at evil.com', 'https evil', 'http://evil.com', '=HYPERLINK("x")', '@channel', 'Ann\u202Egnp', 'Ann\u200B', '[x](y)', 'a'.repeat(81)]
  for (const name of bads) assert.throws(() => a.submit(w.db, T0, app, { form: { ...FORM, name } }), (e) => e.field === 'name', name)
  for (const languages of ['<script>', 'see evil.com', 'x'.repeat(121)]) assert.throws(() => a.submit(w.db, T0, app, { form: { ...FORM, languages } }), (e) => e.field === 'languages', languages)
  for (const v of ['"><script>', 'a b', 'javascript:alert(1)', 'x'.repeat(40)]) {
    assert.throws(() => a.submit(w.db, T0, app, { form: { ...FORM, x: v } }), (e) => e.field === 'x', v)
    assert.throws(() => a.submit(w.db, T0, app, { form: { ...FORM, telegram: v } }), (e) => e.field === 'telegram', v)
  }
  for (const v of [null, 5, 'x', [], { name: {} }]) assert.throws(() => a.submit(w.db, T0, app, { form: v }), (e) => e.code === 'bad_form')
  assert.equal(a.waiting(w.db), 0)
  // real names pass
  for (const name of ["Zoë O'Brien-Smith", 'J. R. Ortega', 'J.R. Ortega', '李小龙', 'Анна Петрова', 'أحمد علي', 'प्रिया नायर']) assert.equal(a.cleanForm({ ...FORM, name }).name, name)
})

test('a flood is held: ten applications a day from one network, others still get through, and it opens again', () => {
  const w = world()
  const send = (n, ip, at = T0) => a.submit(w.db, at, w.app(`f-${n}`, { ip }), { form: { ...FORM, x: '', telegram: `person_${n}` } })
  for (let i = 0; i < 10; i++) send(i, '6.6.6.6')
  code(() => send(10, '6.6.6.6'), 'slow_down')
  assert.equal(w.app('f-10').status, 'draft') // nothing lost: the same person sends it later
  assert.equal(send(11, '7.7.7.7').status, 'submitted')
  assert.equal(send(10, '6.6.6.6', T0 + D + 1000).status, 'submitted')
})

test('approve with the form alone: no wallet and no X proof needed; a handle somebody has is not taken over', () => {
  const w = world()
  const one1 = a.submit(w.db, T0, w.app('sub-1'), { form: FORM })
  const m1 = a.decide(w.db, T0, w.owner, one1.id, { approve: true }).member
  assert.deepEqual([m1.name, m1.role, m1.x_handle, m1.payout_wallet], ['Test Person', 'ambassador', 'test_person', null])
  const two = a.submit(w.db, T0, w.app('sub-2'), { form: { ...FORM, name: 'Second' } })
  assert.ok(a.hints(w.db, T0, two).some((h) => h.key === 'x_member')) // the owner sees it before the tap
  assert.equal(a.decide(w.db, T0, w.owner, two.id, { approve: true }).member.x_handle, null)
})

test('a database from before the form gets the column and keeps its rows', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'team-old-'))
  const file = path.join(dir, 'team.db')
  let db = openDb(file)
  a.forSignIn(db, T0, { sub: 'old', email: 'old@x.org' })
  db.exec('alter table applications drop column form')
  db.close()
  db = openDb(file)
  assert.equal(one(db, "select form from applications where sub = 'old'").form, null)
  db.close()
})

test('HTTP: a new person joins: one button, Oriden, the form, the queue; the owner is told and approves in one tap; a first day waits', async () => {
  const CC = 'cc_' + 'x'.repeat(40)
  const s = await prodLike({ TEAM_OWNER_EMAIL: 'owner@example.org', TEAM_CC_TOKEN: CC }) // no X keys, as in production today
  const key = process.env.TEAM_MAIL_API_KEY
  const mails = []
  try {
    const b = s.browser()
    const html = await (await b.go('/signin')).text()
    for (const t of ['Continue with Oriden', 'Have an invite?', 'New here?', 'The owner decides', 'A person reads it']) assert.ok(html.includes(t), t)
    assert.deepEqual([...html.matchAll(/<a class="sso[^"]*" href="([^"]+)"/g)].map((m) => m[1]), ['/auth/start'])
    const open = await (await b.go('/api/open')).json()
    assert.deepEqual(open, { open: true, mail: false })
    assert.equal((await b.signIn('joiner')).headers.get('location'), '/apply')
    process.env.TEAM_MAIL_API_KEY = 're_test_0123456789abcdef'
    setMailFetchForTest(async (_u, init) => { mails.push(JSON.parse(init.body)); return new Response('{}') })
    const st = await (await b.go('/api/apply')).json()
    const sent = await b.go('/api/apply/submit', { body: { terms: true, form: FORM }, csrf: st.csrf })
    assert.equal(sent.status, 200, await sent.clone().text())
    const v = await sent.json()
    assert.equal(v.status, 'submitted')
    assert.equal(a.waiting(s.app.db), 1)
    assert.match(one(s.app.db, "select text from tg_outbox where kind = 'application'").text, /Test Person, Portugal.*posts on x, translations/)
    await new Promise((r) => setTimeout(r, 50))
    assert.deepEqual(mails.map((m) => m.to), [['owner@example.org']])
    assert.match(mails[0].text, /\/applications#app-\d+/)
    // Command Center's Today list: who waits and where to decide, with its token only, and no email address
    assert.equal((await fetch(s.base + '/api/cc/applications')).status, 401)
    const cc = await (await fetch(s.base + '/api/cc/applications', { headers: { authorization: `Bearer ${CC}` } })).json()
    assert.deepEqual(Object.keys(cc.waiting[0]).sort(), ['country', 'help', 'id', 'link', 'name', 'submittedAt'])
    assert.equal(cc.counts.waiting, 1)
    assert.equal(cc.waiting[0].link, `${BASE}/applications#app-${v.id}`)
    assert.equal(JSON.stringify(cc).includes('joiner@'), false)
    // the owner's one tap
    const o = s.browser()
    await o.signIn('owner-sub')
    const me = await (await o.go('/api/me')).json()
    const ok = await o.go(`/api/applications/${v.id}/decide`, { body: { approve: true }, csrf: me.csrf })
    assert.equal(ok.status, 200, await ok.clone().text())
    // the new ambassador is taken in, with three first tasks and a task to do
    assert.equal((await b.go('/apply')).headers.get('location'), '/')
    const home = await (await b.go('/api/home')).json()
    assert.deepEqual(home.started, { tour: false, share: false, task: false, practice: false })
    const tasks = await (await b.go('/api/tasks?scope=mine')).json()
    assert.equal(tasks.length, 1)
    assert.equal(tasks[0].title, 'Say hello as a Gully Labs ambassador')
  } finally {
    setMailFetchForTest(fetch)
    if (key === undefined) delete process.env.TEAM_MAIL_API_KEY
    else process.env.TEAM_MAIL_API_KEY = key
    await s.close()
  }
})

test('HTTP: "Join with an invite" without an invite says so and makes no application; the other door still works', async () => {
  const s = await prodLike()
  try {
    const b = s.browser()
    assert.equal((await b.signIn('wrongmail', 'team')).headers.get('location'), '/signin?e=no_invite')
    assert.equal(one(s.app.db, "select count(*) n from applications where sub = 'wrongmail'").n, 0)
    assert.equal((await b.signIn('wrongmail')).headers.get('location'), '/apply')
    // back later through the invite door: their own application, not an error
    assert.equal((await b.signIn('wrongmail', 'team')).headers.get('location'), '/apply')
    const owner = one(s.app.db, "select * from members where role = 'owner'")
    c.invite(s.app.db, Date.now(), owner, { email: 'hired@x.org', role: 'staff' })
    assert.equal((await s.browser().signIn('hired', 'team')).headers.get('location'), '/')
  } finally {
    await s.close()
  }
})

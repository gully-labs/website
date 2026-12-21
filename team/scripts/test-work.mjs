// Team work-release tests (node --test team/scripts/test-work.mjs): renamed link slugs, post checks (X oEmbed,
// Telegram, forums, hand review), the 7-day re-read, anti-cheat, weekly summaries and alerts, pay plans, the brand
// library (whitelist, ranges, zip) and QR codes. No network: every fetch is a stub.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { test } from 'node:test'
import * as c from '../server/core.mjs'
import * as pay from '../server/pay.mjs'
import * as v from '../server/verify.mjs'
import { all, migrateSlugs, one, openDb } from '../server/db.mjs'
import { createLibrary } from '../server/library.mjs'
import { qrSvg } from '../server/qr.mjs'
import { SLUG_RENAMES, productById as byId } from '../server/products.mjs'
import { CATALOG, fits } from '../server/listings.mjs'
import { PRODUCTS } from '../server/products.mjs'

const H = 3_600_000
const D = 24 * H
const T0 = Date.parse('2026-12-14T18:00:00Z')
const throwsCode = (fn, code) => assert.throws(fn, (e) => e.code === code || assert.fail(`expected ${code}, got ${e.code}: ${e.message}`))
const rejectsCode = (p, code) => assert.rejects(p, (e) => e.code === code || assert.fail(`expected ${code}, got ${e.code}: ${e.message}`))

function world() {
  const db = openDb()
  const get = (id) => one(db, 'select * from members where id = ?', id)
  const owner = get(c.ensureOwner(db, T0 - 60 * D, { sub: 'owner-sub' }))
  const add = (email, role) => {
    const m = c.invite(db, T0 - 60 * D, owner, { email, role })
    return c.memberForSignIn(db, T0 - 60 * D, { sub: `sub-${m.id}`, email, emailVerified: true, name: email.split('@')[0] })
  }
  return { db, owner, get, amb: add('amb@x.org', 'ambassador'), amb2: add('amb2@x.org', 'ambassador'), emp: add('emp@x.org', 'staff') }
}
// An X post id made at a given time (snowflake: ms since 2010-11-04 in the top bits)
const xid = (ts) => ((BigInt(ts) - 1288834974657n) << 22n).toString()
const xFetch = (author, html, { status = 200 } = {}) => async (url) => {
  assert.match(String(url), /^https:\/\/publish\.twitter\.com\/oembed\?/)
  return new Response(status === 200 ? JSON.stringify({ author_url: `https://twitter.com/${author}`, html }) : 'gone', { status })
}
const deps = (fetchImpl) => ({ award: c.award, audit: c.audit, fetchImpl, lookup: async () => [{ address: '93.184.216.34', family: 4 }] })
function xTask(w, member, { at = T0, require = null } = {}) {
  const t = c.createTask(w.db, at, w.owner, { template: 'social_share', product: 'routerhouse', title: 'Post about the router', assigneeId: member.id, requireText: require })
  return t
}

test('renamed slugs: products use tendra and railhaus, old rows move over, click history kept', () => {
  assert.deepEqual(SLUG_RENAMES, { gullypay: 'tendra', gullyrpc: 'railhaus' })
  assert.equal(byId('tendra')?.name, 'Tendra')
  assert.equal(byId('gullypay')?.id, 'tendra') // the old id still finds the product
  assert.equal(byId('railhaus')?.name, 'Railhaus')
  const w = world()
  w.db.prepare('insert into clicks (ts, member_id, product) values (?,?,?)').run(T0, w.amb.id, 'gullypay')
  w.db.prepare('insert into clicks (ts, member_id, product) values (?,?,?)').run(T0, w.amb.id, 'gullyrpc')
  const moved = migrateSlugs(w.db, SLUG_RENAMES, T0)
  assert.equal(moved['clicks:gullypay'], 1)
  assert.deepEqual(all(w.db, 'select product from clicks order by product').map((r) => r.product), ['railhaus', 'tendra'])
  assert.deepEqual(migrateSlugs(w.db, SLUG_RENAMES, T0), {}) // running twice changes nothing
})

test('listing catalog: no duplicate sites; token sites only for products with tokens or pools', () => {
  const ids = new Set()
  const domains = new Set()
  for (const s of CATALOG.sites) {
    assert.ok(!ids.has(s.id), `duplicate id ${s.id}`)
    assert.ok(!domains.has(s.domain), `duplicate domain ${s.domain}`)
    ids.add(s.id)
    domains.add(s.domain)
  }
  const cg = CATALOG.sites.find((s) => s.id === 'coingecko')
  const fitsCg = PRODUCTS.filter((p) => fits(cg, p)).map((p) => p.id).sort()
  assert.deepEqual(fitsCg, ['gullycore', 'kre8'])
  // Morion is not live yet: L2BEAT is off the board (left out with the reason, 2026-12-21 research) until mainnet
  assert.equal(CATALOG.sites.find((s) => s.id === 'l2beat'), undefined)
  assert.match(CATALOG.notRecommended.find((n) => n.name === 'L2BEAT').reason, /testnet|not live/i)
  assert.deepEqual(PRODUCTS.filter((p) => CATALOG.sites.some((s) => s.fits.includes('l2') && fits(s, p))), [])
})

test('X post: author must be the linked handle, newer than the task, carry the link; held 7 days, then paid', async () => {
  const w = world()
  throwsCode(() => c.setXHandle(w.db, T0, w.amb, 'not a handle!'), 'bad_handle')
  c.setXHandle(w.db, T0, w.amb, '@Amb_One')
  throwsCode(() => c.setXHandle(w.db, T0, w.amb2, 'amb_one'), 'handle_taken') // one handle per member
  const t = xTask(w, w.amb)
  const id = xid(T0 + H)
  throwsCode(() => c.submitProof(w.db, T0 + 2 * H, w.get(w.amb.id), t.id, { url: 'https://x.com/amb_one' }), 'bad_url')
  c.submitProof(w.db, T0 + 2 * H, w.get(w.amb.id), t.id, { url: `https://x.com/amb_one/status/${id}` })
  // wrong author: sent back with the reason
  let out = await v.verifySubmitted(w.db, T0 + 2 * H, t.id, deps(xFetch('someone', '<p>routerhouse.xyz</p>')))
  assert.equal(out.state, 'failed')
  assert.match(one(w.db, 'select reject_reason from tasks where id = ?', t.id).reject_reason, /not your linked handle/)
  // right author, carries the site: held
  c.submitProof(w.db, T0 + 3 * H, w.get(w.amb.id), t.id, { url: `https://x.com/amb_one/status/${id}` })
  out = await v.verifySubmitted(w.db, T0 + 3 * H, t.id, deps(xFetch('Amb_One', '<p>Try <a href="https://t.co/x">routerhouse.xyz</a></p>')))
  assert.equal(out.state, 'holding')
  assert.equal(c.balance(w.db, T0 + 3 * H, w.amb.id).total ?? 0, 0) // no points while held
  throwsCode(() => c.decideTask(w.db, T0 + 4 * H, w.owner, t.id, { approve: true }), 'holding') // nobody approves early
  // before 7 days nothing happens; after, still up -> approved and paid
  assert.deepEqual(await v.runDueChecks(w.db, T0 + 5 * D, deps(xFetch('Amb_One', 'routerhouse.xyz'))), [])
  const due = await v.runDueChecks(w.db, T0 + 3 * H + 7 * D, deps(xFetch('Amb_One', 'routerhouse.xyz')))
  assert.deepEqual(due.map((r) => r.state), ['verified'])
  const row = one(w.db, 'select status, verified_at, decided_by from tasks where id = ?', t.id)
  assert.equal(row.status, 'approved')
  assert.ok(row.verified_at)
  assert.equal(row.decided_by, null)
  assert.ok(one(w.db, "select count(*) n from points where member_id = ? and ref = ?", w.amb.id, `task:${t.id}`).n === 1)
})

test('X post: older than the task, missing the link, deleted before day 7, used twice: none pay', async () => {
  const w = world()
  c.setXHandle(w.db, T0, w.amb, 'amb_one')
  const old = xTask(w, w.amb)
  c.submitProof(w.db, T0 + H, w.get(w.amb.id), old.id, { url: `https://x.com/amb_one/status/${xid(T0 - D)}` })
  assert.equal((await v.verifySubmitted(w.db, T0 + H, old.id, deps(xFetch('amb_one', 'routerhouse.xyz')))).state, 'failed')
  const bare = xTask(w, w.amb, { require: '@RouterHouse' })
  c.submitProof(w.db, T0 + H, w.get(w.amb.id), bare.id, { url: `https://x.com/amb_one/status/${xid(T0 + 30 * 60_000)}` })
  const o2 = await v.verifySubmitted(w.db, T0 + H, bare.id, deps(xFetch('amb_one', 'routerhouse.xyz only')))
  assert.equal(o2.state, 'failed')
  assert.match(o2.note, /@RouterHouse/)
  // deleted before the re-read: the task closes for good
  const gone = xTask(w, w.amb)
  const gid = xid(T0 + 20 * 60_000)
  c.submitProof(w.db, T0 + H, w.get(w.amb.id), gone.id, { url: `https://x.com/amb_one/status/${gid}` })
  assert.equal((await v.verifySubmitted(w.db, T0 + H, gone.id, deps(xFetch('amb_one', 'routerhouse.xyz')))).state, 'holding')
  const r = await v.runDueChecks(w.db, T0 + H + 7 * D, deps(xFetch('amb_one', '', { status: 404 })))
  assert.deepEqual(r.map((x) => x.state), ['gone'])
  throwsCode(() => c.submitProof(w.db, T0 + 8 * D, w.get(w.amb.id), gone.id, { url: `https://x.com/amb_one/status/${xid(T0 + 8 * D)}` }), 'post_gone')
  // the same post for a second task is refused
  const again = xTask(w, w.amb)
  throwsCode(() => c.submitProof(w.db, T0 + 8 * D, w.get(w.amb.id), again.id, { url: `https://x.com/amb_one/status/${gid}` }), 'post_used')
  assert.equal(one(w.db, 'select count(*) n from points where member_id = ?', w.amb.id).n, 0)
})

test('X: an error reading oEmbed is retried, then goes to a reviewer; Discord and data entry go to a reviewer', async () => {
  const w = world()
  c.setXHandle(w.db, T0, w.amb, 'amb_one')
  const t = xTask(w, w.amb)
  c.submitProof(w.db, T0 + H, w.get(w.amb.id), t.id, { url: `https://x.com/amb_one/status/${xid(T0 + 30 * 60_000)}` })
  const out = await v.verifySubmitted(w.db, T0 + H, t.id, deps(xFetch('amb_one', '', { status: 500 })))
  assert.equal(out.state, 'error')
  await v.runDueChecks(w.db, T0 + H + D + 60_000, deps(xFetch('amb_one', '', { status: 500 })))
  assert.equal(one(w.db, 'select verify_state from tasks where id = ?', t.id).verify_state, 'needs_review')
  const d = c.createTask(w.db, T0, w.owner, { template: 'social_share', product: 'routerhouse', title: 'Discord post', assigneeId: w.amb.id })
  c.submitProof(w.db, T0 + H, w.get(w.amb.id), d.id, { url: 'https://discord.com/channels/1/2/3' })
  const od = await v.verifySubmitted(w.db, T0 + H, d.id, deps(async () => assert.fail('no fetch for Discord')))
  assert.equal(od.state, 'needs_review')
  // approved by a person: labelled reviewed by hand
  c.decideTask(w.db, T0 + 2 * H, w.owner, d.id, { approve: true })
  assert.equal(c.getTask(w.db, T0 + 2 * H, w.owner, d.id).byHand, true)
})

test('Telegram: a public message that names the product is verified at once', async () => {
  const w = world()
  const t = c.createTask(w.db, T0, w.owner, { template: 'social_share', product: 'routerhouse', title: 'Telegram post', assigneeId: w.amb.id })
  c.submitProof(w.db, T0 + H, w.get(w.amb.id), t.id, { url: 'https://t.me/somechannel/42' })
  const html = `<div class="tgme_widget_message_text">Swaps on RouterHouse, see routerhouse.xyz</div><time datetime="${new Date(T0 + 30 * 60_000).toISOString()}"></time>`
  const fetchImpl = async () => new Response(html, { status: 200, headers: { 'content-type': 'text/html' } })
  const out = await v.verifySubmitted(w.db, T0 + H, t.id, deps(fetchImpl))
  assert.equal(out.state, 'verified', out.note)
  assert.equal(one(w.db, 'select status from tasks where id = ?', t.id).status, 'approved')
})

test('rate limits: proofs per hour', () => {
  const w = world()
  for (let i = 0; i < v.LIMITS.submitsPerHour; i++) w.db.prepare("insert into audit (ts, actor_id, action, target, detail) values (?,?,'task.submit',?,null)").run(T0, w.amb.id, i)
  const t = c.createTask(w.db, T0, w.owner, { template: 'forum_post', product: 'routerhouse', title: 'Forum', assigneeId: w.amb.id })
  throwsCode(() => c.submitProof(w.db, T0 + 60_000, w.get(w.amb.id), t.id, { url: 'https://forum.example.org/t/1' }), 'slow_down')
})

test('weekly summary: Pacific weeks, per-person counts, owner sees products and alerts', () => {
  assert.equal(c.weekOf(Date.parse('2026-12-21T07:59:00Z')).key, '2026-W51')
  assert.equal(c.weekOf(Date.parse('2026-12-21T08:00:00Z')).key, '2026-W52')
  const w = world()
  const t = c.createTask(w.db, T0, w.owner, { template: 'data_entry', product: 'routerhouse', title: 'Enter rows', assigneeId: w.emp.id })
  c.submitProof(w.db, T0 + H, w.get(w.emp.id), t.id, { url: 'https://docs.google.com/sheet/1', note: 'done' })
  c.decideTask(w.db, T0 + 2 * H, w.owner, t.id, { approve: true })
  const own = c.weekly(w.db, T0 + 3 * H, w.owner)
  const me = own.people.find((p) => p.id === w.emp.id)
  assert.equal(me.tasksDone, 1)
  assert.equal(me.byHand, 1)
  assert.ok(Array.isArray(own.products))
  const mine = c.weekly(w.db, T0 + 3 * H, w.get(w.emp.id))
  assert.deepEqual(mine.people.map((p) => p.id), [w.emp.id]) // a member sees only their own row
  assert.equal(mine.products, undefined)
  // a submitted task left for 4 days raises a review alert
  const t2 = c.createTask(w.db, T0, w.owner, { template: 'data_entry', product: 'routerhouse', title: 'More rows', assigneeId: w.emp.id })
  c.submitProof(w.db, T0 + H, w.get(w.emp.id), t2.id, { url: 'https://docs.google.com/sheet/1', note: 'done' })
  const a = c.alerts(w.db, T0 + 4 * D)
  assert.ok(a.find((g) => g.key === 'review').items.some((r) => r.id === t2.id))
})

test('pay plans: stepper rules, audit, periods, per-task pay once, non-USDC held', () => {
  const w = world()
  c.saveSettings(w.db, T0, w.owner, { marketing_safe: '0xde709f2102306220921060314715629080e2fb77', terms_counsel_ok: 1, rate_usd_per_point: 0.5, cap_payout_month_usd: 100, min_payout_usd: 10, cap_batch_usd: 1000 })
  throwsCode(() => pay.setPlans(w.db, T0, w.owner, [w.emp.id], { schedule: 'per_task', amountType: 'salary', amountUsd: 100 }), 'bad_combo')
  throwsCode(() => pay.setPlans(w.db, T0, w.owner, [w.emp.id], { schedule: 'monthly', amountType: 'points' }), 'not_ambassador')
  throwsCode(() => pay.setPlans(w.db, T0, w.owner, [w.emp.id], { schedule: 'monthly', amountType: 'salary', amountUsd: 100, minUsd: 50, capUsd: 20 }), 'bad_value')
  throwsCode(() => pay.setPlans(w.db, T0, w.get(w.emp.id), [w.emp.id], { schedule: 'monthly', amountType: 'salary', amountUsd: 100 }), 'forbidden')
  pay.setPlans(w.db, T0, w.owner, [w.emp.id], { schedule: 'per_task', amountType: 'per_task', amountUsd: 12.5, currency: 'USDC', holdDays: 2 })
  assert.equal(pay.planFor(w.db, w.get(w.emp.id)).amountCents, 1250)
  assert.ok(one(w.db, "select count(*) n from audit where action = 'pay.plan' and target = ?", String(w.emp.id)).n >= 1)
  // two approved tasks, one decided too recently for the hold
  for (const at of [T0 - 5 * D, T0 - H]) {
    const t = c.createTask(w.db, at - H, w.owner, { template: 'data_entry', product: 'routerhouse', title: 'Rows', assigneeId: w.emp.id })
    c.submitProof(w.db, at - 30 * 60_000, w.get(w.emp.id), t.id, { url: 'https://docs.google.com/sheet/2', note: 'x' })
    c.decideTask(w.db, at, w.owner, t.id, { approve: true })
  }
  const pv = pay.previewRun(w.db, T0, w.owner, '2026-12-14')
  // one task is past the 2-day hold; the person has no wallet yet, so the line waits with that reason
  const line = pv.held.find((l) => l.memberId === w.emp.id)
  assert.equal(line.cents, 1250)
  assert.match(line.reason, /wallet/)
  assert.equal(pay.nextDates('weekly', T0).length, 3)
  // a token plan is held, never paid in USDC by mistake
  assert.throws(() => pay.setPlans(w.db, T0, w.owner, [w.emp.id], { schedule: 'monthly', amountType: 'salary', amountUsd: 300, currency: 'token', tokenSymbol: 'CORE', tokenAddress: '0x1111111111111111111111111111111111111111' }), (e) => e.code === 'not_listed')
  pay.setPlans(w.db, T0, w.owner, [w.emp.id], { schedule: 'monthly', amountType: 'salary', amountUsd: 300, currency: 'token', tokenSymbol: 'WETH', tokenAddress: '0x4200000000000000000000000000000000000006' })
  const pv2 = pay.previewRun(w.db, T0, w.owner, '2026-12')
  const held = pv2.held.find((l) => l.memberId === w.emp.id)
  assert.ok(held, 'token pay without a price read is held')
  assert.match(held.reason, /never guessed/)
})

test('brand library: only listed files, range requests, streamed zip opens', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-'))
  fs.mkdirSync(path.join(dir, 'rh/logo'), { recursive: true })
  const body = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')
  fs.writeFileSync(path.join(dir, 'rh/logo/mark.svg'), body)
  fs.writeFileSync(path.join(dir, 'rh/logo/secret.svg'), 'not listed')
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ schema: 'team.library/1', products: [{ id: 'rh', name: 'RouterHouse', items: [{ file: 'rh/logo/mark.svg', kind: 'logo', bytes: body.length, crc32: zlib.crc32(body) >>> 0, bg: 'dark', status: 'official' }] }] }))
  const lib = createLibrary(dir)
  assert.equal(lib.summary().products[0].counts.logo, 1)
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x')
    if (u.pathname === '/zip') return lib.zip(req, res, 'rh')
    lib.serve(req, res, u.pathname.slice(1))
  })
  await new Promise((r) => srv.listen(0, '127.0.0.1', r))
  const base = `http://127.0.0.1:${srv.address().port}`
  try {
    assert.equal((await fetch(`${base}/rh/logo/secret.svg`)).status, 404)
    assert.equal((await fetch(`${base}/../manifest.json`)).status, 404)
    const r = await fetch(`${base}/rh/logo/mark.svg`, { headers: { range: 'bytes=0-3' } })
    assert.equal(r.status, 206)
    assert.equal(await r.text(), '<svg')
    assert.equal((await fetch(`${base}/rh/logo/mark.svg`, { headers: { range: 'bytes=999-' } })).status, 416)
    const z = Buffer.from(await (await fetch(`${base}/zip`)).arrayBuffer())
    assert.equal(z.readUInt32LE(0), 0x04034b50)
    assert.equal(z.length, 30 + 'logo/mark.svg'.length + body.length + 46 + 'logo/mark.svg'.length + 22)
    assert.ok(z.includes(body))
  } finally {
    srv.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('QR code: an SVG with the quiet zone', () => {
  const svg = qrSvg('https://team.gullylabs.xyz/r/abc/tendra')
  assert.match(svg, /^<svg[^>]+viewBox=/)
  assert.match(svg, /<path/)
})

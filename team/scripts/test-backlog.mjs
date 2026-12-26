// Launch backlog tests (node --test team/scripts/test-backlog.mjs): off until the owner says so, made once, real work
// for every product with a deadline, a proof and the owner's review, open to any member, and nothing it may not ask for.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as B from '../server/backlog.mjs'
import * as c from '../server/core.mjs'
import * as R from '../server/routines.mjs'
import { all, one, openDb, run } from '../server/db.mjs'
import { runChecks, seedCatalog, siteCost, siteInfo } from '../server/listings.mjs'
import { PRODUCTS } from '../server/products.mjs'
import { CONNECTION, wordHits } from '../server/taskrules.mjs'

const H = 3_600_000
const D = 24 * H
const T0 = Date.parse('2026-12-23T18:00:00Z')
const code = (fn, want) => assert.throws(fn, (e) => e.code === want || assert.fail(`expected ${want}, got ${e.code}: ${e.message}`))
function world() {
  const db = openDb()
  const owner = one(db, 'select * from members where id = ?', c.ensureOwner(db, T0 - 60 * D, { sub: 'o' }))
  const add = (role) => {
    const m = c.invite(db, T0 - 60 * D, owner, { email: `${role}@x.org`, role })
    return c.memberForSignIn(db, T0 - 60 * D, { sub: `s-${m.id}`, email: `${role}@x.org`, emailVerified: true, name: role })
  }
  const w = { db, owner, lead: add('lead'), staff: add('staff'), seo: add('seo'), amb: add('ambassador') }
  R.seedStarter(db, T0)
  seedCatalog(db, T0)
  w.live = () => all(db, "select * from tasks where period = 'launch' and closed_at is null order by id")
  return w
}

test('off until the owner switches it on; then made once', () => {
  const w = world()
  R.tick(w.db, T0)
  assert.equal(w.live().length, 0)
  assert.equal(B.backlogView(w.db, T0).on, false)
  code(() => B.setBacklog(w.db, T0, w.lead, true), 'forbidden')
  const v = B.setBacklog(w.db, T0, w.owner, true)
  assert.ok(v.on && v.changed > 80)
  assert.equal(B.setBacklog(w.db, T0 + H, w.owner, true).changed, 0)
  R.tick(w.db, T0 + 30 * D) // the clock never repeats it, and late work stays open
  assert.equal(w.live().length, v.changed)
  assert.ok(B.backlogView(w.db, T0 + 60 * D).late > 0)
  assert.ok(!R.listRoutines(w.db, T0, w.owner).routines.some((r) => r.title === 'Launch backlog'))
  assert.deepEqual(R.coverage(w.db, T0).missing, [])
})

test('every product has work, each with a deadline and a proof; one not open yet gets checks only', () => {
  const w = world()
  B.setBacklog(w.db, T0, w.owner, true)
  for (const p of PRODUCTS) {
    const mine = w.live().filter((t) => t.product === p.id)
    const open = p.status === 'live' || p.status === 'renaming'
    assert.ok(mine.length >= 2, p.name)
    for (const t of mine) {
      assert.ok(t.due_at > T0 && t.due_at < T0 + 36 * D, t.title)
      assert.ok(['link', 'shot', 'note'].includes(t.proof_need))
      assert.ok(!/[{}]/.test(t.title + t.details))
      if (!open) assert.ok(t.template === 'team_work' && t.posts === 0, t.title)
    }
    if (open) for (const k of ['phone', 'docs', 'seo', 'tutorial', 'partners']) assert.ok(mine.some((t) => t.routine_key.includes(`:${k}:`)), `${p.name} has no ${k}`)
  }
})

test('no likes, follows, reposts or votes; outreach says who is writing', () => {
  for (const x of B.WORK) for (const k of ['title', 'steps', 'soon_title', 'soon_steps']) assert.deepEqual(wordHits(x[k] ?? ''), [], `${x.id} ${k}`)
  const w = world()
  B.setBacklog(w.db, T0, w.owner, true)
  const out = w.live().filter((t) => t.routine_key.includes(':partners:'))
  assert.ok(out.length && out.every((t) => t.posts === 1 && t.details.includes(CONNECTION)))
  assert.ok(w.live().every((t) => t.template !== 'social_share' && t.template !== 'forum_post'))
})

test('listings: real free rows, never one that another task holds', () => {
  const w = world()
  R.tick(w.db, T0) // the daily listing tasks hold theirs already
  B.setBacklog(w.db, T0, w.owner, true)
  R.tick(w.db, T0 + D)
  const held = all(w.db, 'select listing_id id, product from tasks where listing_id is not null and closed_at is null')
  assert.equal(new Set(held.map((r) => r.id)).size, held.length)
  for (const r of held) {
    const l = one(w.db, 'select * from listings where id = ?', r.id)
    assert.equal(l.product, r.product)
    assert.notEqual(siteCost(siteInfo(l))?.type, 'paid')
  }
})

test('any member takes any of it; only the owner approves, also after the listing check read it live', async () => {
  const w = world()
  B.setBacklog(w.db, T0, w.owner, true)
  for (const m of [w.lead, w.staff, w.seo, w.amb]) assert.equal(c.listTasks(w.db, T0, m, { scope: 'open' }).filter((t) => t.routine?.launch).length, w.live().length, m.role)
  const docs = w.live().find((t) => t.routine_key.includes(':docs:'))
  c.assignTask(w.db, T0, w.amb, docs.id, w.amb.id)
  code(() => c.assignTask(w.db, T0, w.staff, docs.id, w.staff.id), 'taken')
  c.submitProof(w.db, T0 + H, w.amb, docs.id, { note: 'Two old names found, right words are here.' })
  code(() => c.decideTask(w.db, T0 + 2 * H, w.lead, docs.id, { approve: true }), 'owner_review')
  assert.equal(c.decideTask(w.db, T0 + 2 * H, w.owner, docs.id, { approve: true }).status, 'approved')
  const li = w.live().find((t) => t.listing_id && t.product === 'routerhouse')
  // no Listings page for an ambassador, but the kit of the row they hold
  code(() => c.needListing(w.db, w.amb, li.listing_id), 'forbidden')
  c.assignTask(w.db, T0, w.amb, li.id, w.amb.id)
  c.needListing(w.db, w.amb, li.listing_id)
  c.submitProof(w.db, T0 + H, w.amb, li.id, { url: `https://${li.site.split('/')[0]}/item/1` })
  const page = async () => new Response('<html><title>RouterHouse</title><body>RouterHouse <a href="https://routerhouse.xyz">RouterHouse</a></body></html>', { headers: { 'content-type': 'text/html' } })
  await runChecks(w.db, T0 + 2 * H, { id: li.listing_id, fetchImpl: page, lookup: async () => [{ address: '93.184.216.34', family: 4 }] })
  assert.equal(one(w.db, 'select check_state s from listings where id = ?', li.listing_id).s, 'live')
  assert.equal(one(w.db, 'select status s from tasks where id = ?', li.id).s, 'submitted')
  assert.equal(c.decideTask(w.db, T0 + 3 * H, w.owner, li.id, { approve: true }).status, 'approved')
})

test('off: what nobody took is put away and its listing is free; on again brings it back without doubles', () => {
  const w = world()
  const n = B.setBacklog(w.db, T0, w.owner, true).changed
  const t = w.live()[0]
  c.assignTask(w.db, T0, w.staff, t.id, w.staff.id)
  assert.equal(B.setBacklog(w.db, T0 + H, w.owner, false).changed, n - 1)
  assert.deepEqual(w.live().map((x) => x.id), [t.id])
  assert.equal(Number(one(w.db, "select count(*) n from listings where status = 'assigned'").n), 0)
  assert.equal(B.setBacklog(w.db, T0 + 9 * D, w.owner, true).changed, n - 1)
  assert.equal(w.live().length, n)
  assert.ok(w.live().filter((x) => x.id !== t.id).every((x) => x.due_at > T0 + 9 * D))
  const ids = w.live().filter((x) => x.listing_id).map((x) => x.listing_id)
  assert.equal(new Set(ids).size, ids.length)
  // Weekly counts daily and weekly work only
  assert.equal(R.weekStats(w.db, T0 + 9 * D, w.owner).made, 0)
})

test('Weekly: the small day bars do not share a class with the "Who did what" table (it was squashed to a 24 px row)', async () => {
  const { readFileSync } = await import('node:fs')
  const css = readFileSync(new URL('../web/app.css', import.meta.url), 'utf8')
  const app = readFileSync(new URL('../web/app.js', import.meta.url), 'utf8')
  assert.match(app, /<table class="wk">/)
  assert.doesNotMatch(css, /^\.wk\s*\{/m)
})

test('A decided task says who decided, also when that person has no name set (never an email)', async () => {
  const { readFileSync } = await import('node:fs')
  const core = readFileSync(new URL('../server/core.mjs', import.meta.url), 'utf8')
  assert.match(core, /reviewedBy: .*'the owner'.*'a lead'/)
  const app = readFileSync(new URL('../web/app.js', import.meta.url), 'utf8')
  const dlg = app.slice(app.indexOf('function dialog('), app.indexOf('const closeDialog'))
  // the answer to a press sits inside the open window; drawing the window again must not wipe it
  assert.ok(dlg.indexOf('toasts?.remove()') < dlg.indexOf('d.innerHTML') && dlg.indexOf('d.append(toasts)') > dlg.indexOf('d.innerHTML'))
})

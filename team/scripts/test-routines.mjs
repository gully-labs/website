// Routine tests (node --test team/scripts/test-routines.mjs): made once per day and slot, both daylight-saving changes,
// restart, today only, rotation over every active product, missed work, listings never held twice, roles, what a task
// may never ask for, no points for X posts, the starter set, the morning list, migration of an older database. No network.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import * as c from '../server/core.mjs'
import * as pay from '../server/pay.mjs'
import * as R from '../server/routines.mjs'
import { createApp } from '../server/app.mjs'
import { all, one, openDb, run } from '../server/db.mjs'
import { seedCatalog, siteCost, siteInfo } from '../server/listings.mjs'
import { PRODUCTS } from '../server/products.mjs'
import { STARTER } from '../server/starter.mjs'
import { isPlace } from '../server/steplinks.mjs'
import { CONNECTION, engagementHits, wordHits } from '../server/taskrules.mjs'
import { addDays, laDay, pacificAt, startOfDay, weekday } from '../server/time.mjs'

const H = 3_600_000
const D = 24 * H
const T0 = Date.parse('2026-12-21T08:01:00Z') // Monday, one minute past midnight Pacific
const code = (fn, want) => assert.throws(fn, (e) => e.code === want || assert.fail(`expected ${want}, got ${e.code}: ${e.message}`))

function world({ starter = false, at = T0 } = {}) {
  const db = openDb()
  const get = (id) => one(db, 'select * from members where id = ?', id)
  const owner = get(c.ensureOwner(db, at - 60 * D, { sub: 'owner-sub' }))
  const add = (role) => {
    const m = c.invite(db, at - 60 * D, owner, { email: `${role}@x.org`, role })
    return c.memberForSignIn(db, at - 60 * D, { sub: `sub-${m.id}`, email: `${role}@x.org`, emailVerified: true, name: role })
  }
  const w = { db, owner, get, lead: add('lead'), staff: add('staff'), seo: add('seo'), amb: add('ambassador') }
  if (starter) R.seedStarter(db, at)
  w.routine = (b = {}) => R.saveRoutine(db, at, owner, null, { title: 'Check the front page', steps: 'Open it and read it.', template: 'team_work', product: '*', who: 'owner,lead,staff', days: 'daily', dueTime: '17:00', copies: 1, minutes: 15, proof: 'note', ...b })
  return w
}
const open = (db) => all(db, "select * from tasks where routine_id is not null and status = 'open' and closed_at is null order by id")

test('made once: a second tick, a restart and "make now" add nothing', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rt-'))
  const file = path.join(dir, 'team.sqlite')
  let db = openDb(file)
  c.ensureOwner(db, T0, { sub: 'o' })
  R.seedStarter(db, T0)
  seedCatalog(db, T0)
  const first = R.tick(db, T0).made
  assert.equal(first, STARTER.reduce((a, r) => a + r.copies, 0), 'a Monday at midnight makes every daily and weekly task')
  assert.equal(R.tick(db, T0 + 60_000).made, 0)
  db.close()
  db = openDb(file) // the server restarts
  assert.equal(R.seedStarter(db, T0 + 2 * H), 0)
  assert.equal(R.tick(db, T0 + 2 * H).made, 0)
  assert.equal(R.makeNow(db, T0 + 3 * H, one(db, 'select * from members')).made, 0)
  assert.equal(Number(one(db, 'select count(*) n from tasks').n), first)
  // the database itself refuses a double
  assert.throws(() => run(db, "insert into tasks (template, title, product, created_by, created_at, routine_id, routine_key) select template, title, product, created_by, created_at, routine_id, routine_key from tasks limit 1"), /UNIQUE/)
  db.close()
  fs.rmSync(dir, { recursive: true, force: true })
})

test('today only: days the server slept through are not made up', () => {
  const w = world()
  w.routine()
  R.tick(w.db, T0)
  const later = R.tick(w.db, T0 + 5 * D + 10 * H)
  assert.equal(later.made, 1)
  assert.deepEqual(all(w.db, 'select routine_day d from tasks order by id').map((r) => r.d), ['2026-12-21', '2026-12-26'])
  // a first start in the afternoon still gives today's work, due by the end of today; a posting slot already gone is left out
  const x = world({ at: pacificAt('2026-12-23', '18:30') })
  x.routine({ dueTime: '17:00' })
  x.routine({ dueTime: '08:45', strict: true })
  R.tick(x.db, pacificAt('2026-12-23', '18:30'))
  const t = open(x.db)
  assert.equal(t.length, 1)
  assert.equal(t[0].due_at, startOfDay('2026-12-24') - 60_000)
})

test('week: made on Monday, due on its day; a start in the middle of the week skips what is already behind', () => {
  const w = world()
  w.routine({ days: 'weekly', weekday: 1, title: 'Plan the week' })
  w.routine({ days: 'weekly', weekday: 4, title: 'Read the search pages' })
  w.routine({ days: 'weekday', weekday: 3, title: 'Only on Wednesday' })
  w.routine({ days: 'weekdays', title: 'Working days' })
  const made = []
  for (let i = 0; i < 7; i++) made.push(R.tick(w.db, T0 + i * D).made)
  assert.deepEqual(made, [3, 1, 2, 1, 1, 0, 0])
  const thu = one(w.db, "select * from tasks where title = 'Read the search pages'")
  assert.equal(thu.due_at, pacificAt('2026-12-24', '17:00'))
  assert.equal(thu.close_at, startOfDay('2026-12-28'))
  const x = world()
  x.routine({ days: 'weekly', weekday: 1, title: 'Plan the week' })
  x.routine({ days: 'weekly', weekday: 4, title: 'Read the search pages' })
  R.tick(x.db, T0 + 2 * D)
  assert.deepEqual(open(x.db).map((t) => t.title), ['Read the search pages'])
})

test('daylight saving: one task a day and the right clock time through both changes', () => {
  assert.equal(new Date(pacificAt('2027-03-13', '17:00')).toISOString(), '2027-03-14T01:00:00.000Z')
  assert.equal(new Date(pacificAt('2027-03-14', '17:00')).toISOString(), '2027-03-15T00:00:00.000Z')
  assert.equal(new Date(pacificAt('2027-11-06', '17:00')).toISOString(), '2027-11-07T00:00:00.000Z')
  assert.equal(new Date(pacificAt('2027-11-07', '17:00')).toISOString(), '2027-11-08T01:00:00.000Z')
  assert.equal(new Date(pacificAt('2027-03-14', '02:30')).toISOString(), '2027-03-14T10:30:00.000Z') // skipped hour
  assert.equal(new Date(pacificAt('2027-11-07', '01:30')).toISOString(), '2027-11-07T08:30:00.000Z') // the first of two
  assert.equal(startOfDay('2027-03-15') - startOfDay('2027-03-14'), 23 * H)
  assert.equal(startOfDay('2027-11-08') - startOfDay('2027-11-07'), 25 * H)
  for (const [from, days] of [['2027-03-12', 5], ['2027-11-05', 5]]) {
    const w = world({ at: startOfDay(from) - D })
    w.routine({ dueTime: '08:45' })
    // every 30 minutes, right through the change
    for (let t = startOfDay(from); t < startOfDay(addDays(from, days)); t += H / 2) R.tick(w.db, t)
    const rows = all(w.db, 'select * from tasks order by id')
    assert.deepEqual(rows.map((r) => r.routine_day), Array.from({ length: days }, (_, i) => addDays(from, i)))
    for (const r of rows) {
      assert.equal(r.due_at, pacificAt(r.routine_day, '08:45'))
      assert.equal(laDay(r.close_at), addDays(r.routine_day, 1))
    }
    // nobody took them: each closes at its own due time (2026-12-25), the last day's too, also on the day of the change
    for (const r of rows) assert.deepEqual([r.closed_as, r.closed_at >= r.due_at && r.closed_at < r.due_at + H / 2], ['missed', true])
  }
  // the week holding a change is 7 calendar days, not 7 x 24 hours
  assert.equal(c.weekOf(Date.parse('2027-11-05T20:00:00Z')).end, startOfDay('2027-11-08'))
  assert.equal(c.weekOf(Date.parse('2027-03-12T20:00:00Z')).end, startOfDay('2027-03-15'))
})

test('every active product gets a task within 7 days, from any day, and nothing outside the registry list ever does', () => {
  const w = world({ starter: true })
  for (let i = 0; i < 40; i++) assert.deepEqual(R.coverage(w.db, T0 + i * D).missing, [], `starting ${laDay(T0 + i * D)}`)
  // the same with the tasks really made, listings left out (which site is next depends on the list)
  for (let i = 0; i < 7; i++) R.tick(w.db, T0 + i * D)
  const got = new Set(all(w.db, "select distinct product p from tasks where template != 'listing'").map((r) => r.p))
  assert.deepEqual(PRODUCTS.filter((p) => !got.has(p.id)).map((p) => p.name), [])
  assert.deepEqual([...got].filter((id) => !PRODUCTS.some((p) => p.id === id)), [])
  const RETIRED = /Gully\s?(Chain|Studio|AI|ID|Pay|RPC|Multisig|Portal)\b|HolderMaps|DeepCore/i
  for (const t of all(w.db, 'select title, details from tasks')) assert.doesNotMatch(`${t.title}\n${t.details}`, RETIRED)
  // switched off: the page says which products are left out
  for (const r of all(w.db, "select id from routines where product = '*'")) R.setRoutineOn(w.db, T0, w.owner, r.id, false)
  assert.ok(R.coverage(w.db, T0).missing.length > 10)
})

test('rotation: one routine goes round every product before it repeats', () => {
  const w = world()
  w.routine({ title: 'Read {product}', steps: 'Open {site}.' })
  for (let i = 0; i < PRODUCTS.length; i++) R.tick(w.db, T0 + i * D)
  assert.equal(new Set(all(w.db, 'select product p from tasks').map((r) => r.p)).size, PRODUCTS.length)
  assert.ok(all(w.db, 'select title, details from tasks').every((t) => !/[{}]/.test(t.title + t.details)))
})

test('a product that is not open yet gets honest work only: Soon words, nothing public to post, no post type', () => {
  const w = world({ starter: true })
  for (let i = 0; i < 35; i++) R.tick(w.db, T0 + i * D)
  const closed = PRODUCTS.filter((p) => p.status !== 'live' && p.status !== 'renaming').map((p) => p.id)
  assert.ok(closed.length)
  const rows = all(w.db, `select * from tasks where template != 'listing' and product in (${closed.map(() => '?').join(',')})`, ...closed)
  assert.ok(rows.length > 10)
  for (const t of rows) {
    assert.equal(t.template, 'team_work', t.title)
    assert.equal(t.posts, 0, t.title)
    assert.match(`${t.title}\n${t.details}`, /Soon|not open|today/i)
  }
})

test('missed: nobody took it, it closes at its due time; one a person took has a day more; sent work never closes', () => {
  const w = world()
  w.routine({ copies: 4 })
  R.tick(w.db, T0)
  const [a, b, d] = open(w.db)
  c.assignTask(w.db, T0 + H, w.staff, a.id, w.staff.id)
  c.assignTask(w.db, T0 + H, w.staff, b.id, w.staff.id)
  c.submitProof(w.db, T0 + 2 * H, w.staff, b.id, { note: 'Read the front page, all correct.' })
  const st = (id) => one(w.db, 'select closed_as k from tasks where id = ?', id).k
  const due = pacificAt('2026-12-21', '17:00')
  assert.equal(R.tick(w.db, due - 1000).closed, 0)
  assert.equal(R.tick(w.db, due).closed, 2)
  assert.equal(st(d.id), 'missed')
  assert.equal(st(a.id), null, 'the one a person took stays with them')
  R.tick(w.db, startOfDay('2026-12-22'))
  assert.equal(st(a.id), null)
  R.tick(w.db, startOfDay('2026-12-23'))
  assert.equal(st(a.id), 'missed')
  assert.equal(st(b.id), null)
  // a closed task is on no list and in no count, and cannot be taken or sent
  code(() => c.assignTask(w.db, T0 + 3 * D, w.staff, d.id, w.staff.id), 'missed')
  code(() => c.submitProof(w.db, T0 + 3 * D, w.staff, a.id, { note: 'Late, but here it is.' }), 'missed')
  assert.ok(!c.listTasks(w.db, T0 + 3 * D, w.owner, { scope: 'all' }).some((t) => [a.id, d.id].includes(t.id)))
  assert.ok(!c.listTasks(w.db, T0 + 3 * D, w.staff, { scope: 'mine' }).some((t) => t.id === a.id))
  assert.equal(c.myHome(w.db, T0 + 3 * D, w.staff).tasks.overdue, 0)
  assert.equal(c.peopleDashboard(w.db, T0 + 3 * D, w.owner).people.find((p) => p.id === w.staff.id).tasksOpen, 0)
  // and it shows in Weekly, per product and per person
  const s = R.weekStats(w.db, T0 + 2 * D, w.owner)
  const mine = s.people.find((p) => p.id === w.staff.id)
  assert.deepEqual([mine.done, mine.missed], [1, 1])
  assert.ok(s.people.find((p) => p.id === null).missed >= 2)
  assert.equal(s.products.reduce((n, p) => n + p.missed, 0), s.missed)
  assert.equal(s.daily.reduce((n, x) => n + x.missed, 0), s.missed)
  const own = R.weekStats(w.db, T0 + 2 * D, w.staff)
  assert.deepEqual(own.people.map((p) => p.id), [w.staff.id])
})

test('off and paused: no new tasks, open ones end without counting as missed, a pause ends by itself', () => {
  const w = world()
  const r = w.routine()
  R.tick(w.db, T0)
  R.setRoutineOn(w.db, T0 + H, w.owner, r.id, false)
  assert.equal(R.tick(w.db, T0 + D).made, 0)
  assert.equal(one(w.db, 'select closed_as k from tasks').k, 'off')
  R.setRoutineOn(w.db, T0 + D, w.owner, r.id, true)
  assert.equal(R.tick(w.db, T0 + D).made, 1)
  assert.equal(R.pauseRoutine(w.db, T0 + D, w.owner, r.id, 2).pausedUntil, '2026-12-25')
  assert.deepEqual([2, 3, 4].map((i) => R.tick(w.db, T0 + i * D).made), [0, 0, 1])
  code(() => R.setRoutineOn(w.db, T0, w.lead, r.id, false), 'forbidden')
  code(() => R.saveRoutine(w.db, T0, w.staff, r.id, {}), 'forbidden')
  code(() => R.makeNow(w.db, T0, w.lead), 'forbidden')
})

test('listings: free and best first, never one row in two tasks, paid locked, a missed row goes back', () => {
  const w = world()
  seedCatalog(w.db, T0)
  w.routine({ title: 'Submit one listing', template: 'listing', who: 'owner,lead,staff,seo', copies: 3 })
  for (let i = 0; i < 12; i++) {
    R.tick(w.db, T0 + i * D)
    const live = open(w.db)
    assert.equal(live.length, 3)
    assert.equal(new Set(live.map((t) => t.listing_id)).size, 3)
    assert.equal(new Set(live.map((t) => t.site)).size, 3)
    for (const t of live) {
      const l = one(w.db, 'select * from listings where id = ?', t.listing_id)
      assert.equal(l.task_id, t.id)
      assert.equal(l.product, t.product)
      assert.ok(['live', 'renaming'].includes(PRODUCTS.find((p) => p.id === t.product).status), `${t.product} is not open yet and was sent to a listing site`)
      assert.notEqual(siteCost(siteInfo(l))?.type, 'paid', `${l.site} costs money and was handed out`)
      // each one is worked, so none of these rows may come back
      c.assignTask(w.db, T0 + i * D + H, w.staff, t.id, w.staff.id)
      c.submitProof(w.db, T0 + i * D + 2 * H, w.staff, t.id, { url: `https://${l.site.split('/')[0]}/item/${t.id}` })
    }
  }
  const ids = all(w.db, 'select listing_id id from tasks where listing_id is not null').map((r) => r.id)
  assert.equal(new Set(ids).size, ids.length)
  // free first: every row handed out so far is on a free site while free rows are left
  assert.ok(ids.every((id) => siteCost(siteInfo(one(w.db, 'select * from listings where id = ?', id)))?.type === 'free'))
  // missed: the row is free again, and a member can press Start on a row a waiting daily task holds
  R.tick(w.db, T0 + 12 * D)
  const [x, y] = open(w.db)
  assert.equal(c.listListings(w.db, w.seo).find((l) => l.id === x.listing_id).status, 'todo')
  assert.equal(c.claimListing(w.db, T0 + 12 * D + H, w.seo, x.listing_id).id, x.id)
  code(() => c.claimListing(w.db, T0 + 12 * D + H, w.staff, x.listing_id), 'duplicate_listing')
  R.closeMissed(w.db, T0 + 13 * D)
  assert.deepEqual({ ...one(w.db, 'select status, task_id from listings where id = ?', y.listing_id) }, { status: 'todo', task_id: null })
})

test('listings: when only paid sites are left, nothing is made until the owner approves one', () => {
  const w = world()
  seedCatalog(w.db, T0)
  const paid = all(w.db, 'select * from listings').find((l) => siteCost(siteInfo(l))?.type === 'paid')
  run(w.db, "update listings set status = 'live' where id != ?", paid.id)
  w.routine({ title: 'Submit one listing', template: 'listing', who: 'owner,lead,staff,seo' })
  assert.equal(R.tick(w.db, T0).made, 0)
  c.setListingPaidOk(w.db, T0, w.owner, paid.id, true)
  assert.equal(R.tick(w.db, T0 + H).made, 1)
})

test('roles: each role sees and takes only what is for it; a second person is told it is gone; every role has work', () => {
  const w = world({ starter: true })
  seedCatalog(w.db, T0)
  R.tick(w.db, T0)
  const seen = (m) => c.listTasks(w.db, T0, m, { scope: 'open' })
  for (const m of [w.owner, w.lead, w.staff, w.seo, w.amb]) {
    const d = R.dayView(w.db, T0, m)
    assert.ok(d.openToday >= 1, `${m.role} has nothing to do today`)
    assert.ok(d.suggest.length >= 1, `${m.role} is offered nothing`)
  }
  assert.ok(seen(w.amb).every((t) => t.template !== 'listing' && !/Approve the/.test(t.title)))
  assert.ok(!seen(w.staff).some((t) => /Approve the/.test(t.title)))
  const post = open(w.db).find((t) => /Approve the/.test(t.title))
  code(() => c.assignTask(w.db, T0, w.staff, post.id, w.staff.id), 'forbidden')
  const walk = open(w.db).find((t) => /Walk/.test(t.title) || /Check what/.test(t.title))
  c.assignTask(w.db, T0, w.staff, walk.id, w.staff.id)
  code(() => c.assignTask(w.db, T0, w.amb, walk.id, w.amb.id), 'taken')
  code(() => w.routine({ template: 'listing', who: 'staff,ambassador' }), 'bad_who')
  code(() => w.routine({ who: '' }), 'bad_who')
  // one person: it is theirs at once; when they leave, leads get it
  w.routine({ title: 'For one person', who: `m:${w.seo.id}` })
  R.tick(w.db, T0)
  assert.equal(one(w.db, "select assignee_id a from tasks where title = 'For one person'").a, w.seo.id)
  c.removeMember(w.db, T0, w.owner, w.seo.id)
  R.tick(w.db, T0 + D)
  const next = one(w.db, "select * from tasks where title = 'For one person' order by id desc")
  assert.equal(next.assignee_id, null)
  assert.equal(next.for_roles, 'owner,lead')
})

test('no task may ask for likes, reposts, follows, votes, reviews or replies for replies', () => {
  const bad = ['Like and repost our launch', 'Please like the thread', 'Like our post on X', 'Get 20 likes on it', 'Retweet the banner', 'Follow us on X', 'Follow the account and comment', 'Upvote us on Product Hunt', 'Vote for the project', 'Ask friends to leave a review', 'Write a five star rating', 'Reply for reply with other teams', 'Join the engagement group', 'Repost it from your account']
  const fine = ['Reply to mentions on X from the brand account', 'Follow the steps in the kit', 'Check what others like RouterHouse shipped', 'Open the review queue', 'Follow up with the site', 'Read what a page like this needs']
  for (const t of bad) assert.ok(engagementHits(t).length, `not caught: ${t}`)
  for (const t of fine) assert.deepEqual(engagementHits(t), [], `wrongly caught: ${t}`)
  const w = world()
  for (const t of bad) {
    code(() => w.routine({ title: t }), 'bad_words')
    code(() => w.routine({ steps: `Open the page.\n${t}` }), 'bad_words')
    code(() => c.createTask(w.db, T0, w.owner, { template: 'social_share', product: 'routerhouse', title: t }), 'no_engagement')
  }
  for (const t of ['Send mass DMs to holders', 'Message everyone in the group', 'Use a second account', 'Say the price will double', 'Say it is audited', 'Tell them about the profit', 'It is safe to use']) code(() => w.routine({ steps: t }), 'bad_words')
  assert.deepEqual(wordHits('Open Morion Safe and read the page.'), []) // a product's own name is not a claim
})

test('an X post from a routine earns nothing, on every path; the same work off X is paid as before', () => {
  const w = world()
  const X = 'https://x.com/someone/status/2070000000000000000'
  w.routine({ title: 'Share one screen', template: 'social_share', product: 'routerhouse', who: 'ambassador', copies: 2 })
  w.routine({ title: 'Answer one question', template: 'forum_post', product: 'routerhouse', who: 'ambassador', copies: 2 })
  R.tick(w.db, T0)
  const points = () => all(w.db, 'select points from points').length
  const [s1, s2, f1, f2] = open(w.db)
  const done = (t, url) => {
    if (t.routine_id) c.assignTask(w.db, T0, w.amb, t.id, w.amb.id)
    c.submitProof(w.db, T0 + H, w.amb, t.id, { url, connection: true })
    run(w.db, "update tasks set verify_state = 'needs_review' where id = ?", t.id)
    c.decideTask(w.db, T0 + 2 * H, w.lead, t.id, { approve: true })
  }
  done(s1, X)
  done(f1, 'https://mobile.twitter.com/someone/status/2070000000000000001')
  assert.equal(points(), 0)
  assert.equal(c.award(w.db, T0 + 3 * H, w.amb.id, 'post', `task:${s1.id}`), 0)
  done(s2, 'https://t.me/somechannel/12')
  done(f2, 'https://forum.example.org/t/12')
  assert.equal(points(), 2)
  // a task made by hand keeps today's behaviour (the owner decides about that one)
  const hand = c.createTask(w.db, T0, w.owner, { template: 'social_share', product: 'routerhouse', title: 'Post the screen', assigneeId: w.amb.id })
  done(hand, 'https://x.com/someone/status/2070000000000000002')
  assert.equal(points(), 3)
  // and the per-task pay plan leaves the X ones out too
  assert.match(fs.readFileSync(new URL('../server/pay.mjs', import.meta.url), 'utf8'), /t\.routine_id is not null and \(coalesce\(t\.verify_kind, ''\) = 'x'/)
  assert.ok(pay.SCHEDULES.includes('per_task'))
})

test('saying who you work for: in the steps, ticked before the proof, and read on the page', () => {
  const w = world({ starter: true })
  for (let i = 0; i < 7; i++) R.tick(w.db, T0 + i * D)
  for (const t of all(w.db, "select * from tasks where template in ('forum_post','social_share')")) {
    assert.equal(t.posts, 1)
    assert.ok(t.details.includes(CONNECTION))
    assert.equal(t.require_text, CONNECTION)
  }
  const t = all(w.db, "select * from tasks where posts = 1 and proof_need = 'note' and closed_at is null and status = 'open'").at(-1)
  assert.ok(t.details.includes(CONNECTION))
  const at = T0 + 6 * D + H
  c.assignTask(w.db, at, w.staff, t.id, w.staff.id)
  code(() => c.submitProof(w.db, at, w.staff, t.id, { note: 'Answered four questions today.' }), 'say_connection')
  assert.equal(c.submitProof(w.db, at, w.staff, t.id, { note: 'Answered four questions today.', connection: true }).status, 'submitted')
  assert.equal(one(w.db, 'select connection_at a from tasks where id = ?', t.id).a, at)
  // the owner cannot edit the line away: the generator adds it, whatever the steps say
  const r = w.routine({ title: 'Answer in a forum', template: 'forum_post', steps: 'Answer one question.', posts: 0 })
  assert.equal(r.posts, 1)
})

test('proof: a note or a screenshot when that is what it needs; a lead reads it, the owner is done at once', () => {
  const w = world()
  w.routine({ proof: 'note', copies: 2 })
  w.routine({ proof: 'shot' })
  R.tick(w.db, T0)
  const [n, n2, s] = open(w.db)
  c.assignTask(w.db, T0, w.staff, n.id, w.staff.id)
  c.assignTask(w.db, T0, w.staff, s.id, w.staff.id)
  code(() => c.submitProof(w.db, T0, w.staff, n.id, { note: 'ok' }), 'need_note')
  code(() => c.submitProof(w.db, T0, w.staff, s.id, { note: 'It all worked fine.' }), 'need_shot')
  const v = c.submitProof(w.db, T0 + H, w.staff, n.id, { note: 'Read it and fixed one line.' })
  assert.deepEqual([v.status, v.verifyState], ['submitted', 'needs_review'])
  assert.equal(c.decideTask(w.db, T0 + 2 * H, w.lead, n.id, { approve: true }).status, 'approved')
  c.assignTask(w.db, T0, w.owner, n2.id, w.owner.id)
  assert.equal(c.submitProof(w.db, T0 + H, w.owner, n2.id, { note: 'Read it, all correct.' }).status, 'approved')
})

test('today: the ring counts sent work, the streak counts finished days, weekends off do not break it', () => {
  const w = world({ at: startOfDay('2026-12-17') })
  w.routine({ copies: 2 })
  const work = (day, n = 2) => {
    const t0 = startOfDay(day) + 60_000
    R.tick(w.db, t0)
    for (const t of open(w.db).filter((x) => x.routine_day === day).slice(0, n)) {
      c.assignTask(w.db, t0 + H, w.staff, t.id, w.staff.id)
      c.submitProof(w.db, t0 + 2 * H, w.staff, t.id, { note: 'Did the steps, all correct.' })
    }
  }
  work('2026-12-17')
  work('2026-12-18')
  assert.equal(weekday('2026-12-19'), 6)
  const mon = startOfDay('2026-12-21') + 60_000
  R.tick(w.db, mon)
  assert.equal(c.streakOf(w.db, mon, w.staff.id), 2)
  const [a, b] = open(w.db).filter((x) => x.routine_day === '2026-12-21')
  c.assignTask(w.db, mon, w.staff, a.id, w.staff.id)
  c.assignTask(w.db, mon, w.staff, b.id, w.staff.id)
  c.submitProof(w.db, mon + H, w.staff, a.id, { note: 'Did the steps, all correct.' })
  const d = R.dayView(w.db, mon + 2 * H, w.staff)
  assert.deepEqual([d.done, d.total, d.minutesLeft], [1, 2, 15])
  assert.equal(c.streakOf(w.db, mon + 2 * H, w.staff.id), 3)
  R.tick(w.db, startOfDay('2026-12-23')) // b was theirs and never sent: that day does not count
  assert.equal(c.streakOf(w.db, startOfDay('2026-12-22') + H, w.staff.id), 0)
})

test('starter set: passes the word checks, is sized for a small team, and never overwrites the owner', () => {
  for (const r of STARTER) for (const k of ['title', 'steps', 'soon_title', 'soon_steps']) assert.deepEqual(wordHits(r[k]), [], `${r.key} ${k}`)
  const dailies = STARTER.filter((r) => r.days !== 'weekly')
  assert.ok(dailies.length >= 10 && dailies.length <= 12)
  assert.equal(STARTER.length - dailies.length, 10)
  assert.ok(STARTER.every((r) => r.minutes >= 5 && r.minutes <= 45))
  const w = world({ starter: true })
  const r = one(w.db, "select * from routines where key = 'walk'")
  const v = R.listRoutines(w.db, T0, w.owner).routines.find((x) => x.id === r.id)
  R.saveRoutine(w.db, T0, w.owner, r.id, { ...v, title: 'My own title', copies: 1 })
  R.setRoutineOn(w.db, T0, w.owner, r.id, false)
  assert.equal(R.seedStarter(w.db, T0 + D), 0)
  const after = one(w.db, 'select * from routines where id = ?', r.id)
  assert.deepEqual([after.title, after.copies, after.active, after.soon_title], ['My own title', 1, 0, r.soon_title])
})

test('morning list: off by default, once per person at 8 AM Pacific, only through the Telegram outbox', () => {
  const w = world({ starter: true })
  run(w.db, "update members set tg_user_id = '77' where id = ?", w.staff.id)
  const eight = pacificAt('2026-12-21', '08:00')
  const n = () => all(w.db, "select * from tg_outbox where kind = 'today'")
  R.tick(w.db, eight)
  assert.equal(n().length, 0)
  c.saveSettings(w.db, T0, w.owner, { routine_reminders: 1 })
  R.tick(w.db, eight - 60_000)
  assert.equal(n().length, 0)
  R.tick(w.db, eight)
  R.tick(w.db, eight + 60_000)
  assert.equal(n().length, 1)
  assert.match(n()[0].text, /open to take/)
  R.tick(w.db, pacificAt('2026-12-22', '14:00')) // switched on or restarted in the afternoon: no late morning list
  assert.equal(n().length, 1)
})

test('migration: a database from before routines gains the columns and keeps every row', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rt-'))
  const file = path.join(dir, 'team.sqlite')
  const old = new DatabaseSync(file)
  old.exec(`create table members (id integer primary key, email text not null unique, name text not null default '', role text not null, status text not null default 'invited', sub text unique, wallet text, wallet_verified_at integer, ref_code text not null unique, invited_by integer, invited_at integer not null, joined_at integer, removed_at integer, last_ip_hash text, last_device_hash text, pay_cents_month integer not null default 0, payout_wallet text, payout_wallet_at integer);
create table tasks (id integer primary key, template text not null, title text not null, product text not null, site text, details text not null default '', assignee_id integer, created_by integer not null, created_at integer not null, due_at integer, status text not null default 'open', proof_url text, proof_file text, proof_note text, submitted_at integer, decided_by integer, decided_at integer, reject_reason text, text_id integer, listing_id integer);
insert into members (id, email, role, status, sub, ref_code, invited_at) values (1, 'o@x.org', 'owner', 'active', 'o', 'abcde', 1);
insert into tasks (id, template, title, product, created_by, created_at) values (7, 'data_entry', 'Kept', 'routerhouse', 1, 1);`)
  old.close()
  const db = openDb(file)
  assert.equal(one(db, 'select title from tasks where id = 7').title, 'Kept')
  R.seedStarter(db, T0)
  assert.ok(R.tick(db, T0).made > 10)
  assert.equal(R.closeMissed(db, T0 + 40 * D) > 10, true)
  assert.equal(one(db, 'select closed_at from tasks where id = 7').closed_at, null) // a task made by hand never closes itself
  db.close()
  fs.rmSync(dir, { recursive: true, force: true })
})

// Owner-reported, 2026-12-25: a task due 8:45 AM was still offered 12 hours later.
test('a daily task past its time is offered to nobody, and leads and the owner find it under Missed', () => {
  const w = world({ starter: true })
  seedCatalog(w.db, T0)
  R.tick(w.db, T0)
  const nine = one(w.db, "select * from tasks where title = 'Approve the 9 AM posts'")
  const at = pacificAt('2026-12-21', '08:45')
  const offered = (t, m) => c.listTasks(w.db, t, m, { scope: 'open' }).some((x) => x.id === nine.id)
  assert.ok(offered(at - 1000, w.lead))
  // the second it is due, before the tick has closed it
  assert.ok(!offered(at, w.lead) && !offered(at, w.owner))
  assert.equal(c.getTask(w.db, at, w.owner, nine.id).canTake, false)
  code(() => c.assignTask(w.db, at, w.lead, nine.id, w.lead.id), 'missed')
  R.tick(w.db, at + 60_000)
  const missed = (m) => c.listTasks(w.db, at + 60_000, m, { scope: 'missed' }).filter((x) => x.id === nine.id)
  assert.equal(missed(w.lead)[0].status, 'missed')
  assert.equal(missed(w.owner).length, 1)
  assert.equal(missed(w.staff).length, 0, 'only leads and the owner see what others missed')
  assert.ok(one(w.db, 'select 1 from tasks where id = ?', nine.id), 'nothing is deleted')
  // a week's task keeps its week
  assert.ok(c.listTasks(w.db, pacificAt('2026-12-21', '13:00'), w.lead, { scope: 'open' }).some((x) => x.title === 'Pick the product of the week'))
})

test('who: every starter task is seen and taken only by a role it names, and only where that role opens its page', () => {
  const w = world({ starter: true })
  seedCatalog(w.db, T0)
  R.tick(w.db, T0)
  const people = { owner: w.owner, lead: w.lead, staff: w.staff, seo: w.seo, ambassador: w.amb }
  const page = { listing: 'listings', seo_fix: 'seo' }
  let no = 0
  for (const t of open(w.db)) for (const [role, m] of Object.entries(people)) {
    const may = t.for_roles.split(',').includes(role) && (!page[t.template] || c.canOpen(m, page[t.template]))
    assert.equal(c.listTasks(w.db, T0, m, { scope: 'open' }).some((x) => x.id === t.id), may, `${role} and "${t.title}"`)
    if (may) continue
    no++
    assert.throws(() => c.assignTask(w.db, T0, m, t.id, m.id), (e) => e.status === 403, `${role} took "${t.title}"`)
    if (role !== 'owner' && role !== 'lead') code(() => c.getTask(w.db, T0, m, t.id), 'not_found')
  }
  assert.ok(no > 20)
  // a routine for employees only: a lead sees it to manage it, but is not offered it and cannot take it
  w.routine({ title: 'Employees only', who: 'staff' })
  R.tick(w.db, T0)
  const s = open(w.db).find((t) => t.title === 'Employees only')
  assert.equal(c.getTask(w.db, T0, w.lead, s.id).canTake, false)
  assert.ok(!c.listTasks(w.db, T0, w.lead, { scope: 'open' }).some((x) => x.id === s.id))
  code(() => c.assignTask(w.db, T0, w.lead, s.id, w.lead.id), 'not_your_role')
  assert.equal(c.assignTask(w.db, T0, w.lead, s.id, w.staff.id).assigneeId, w.staff.id)
})

test('steps: a button to each page from the registry, only pages the role opens, and it stays with its own words', () => {
  const lines = (s) => s.split('\n').length
  for (const r of STARTER) for (const [links, steps] of [[r.links, r.steps], [r.soon_links, r.soon_steps]]) {
    assert.ok(links.length <= lines(steps), `${r.key}: more links than steps`)
    for (const k of links.flat().filter(Boolean)) assert.ok(isPlace(k), `${r.key}: ${k}`)
  }
  const w = world({ starter: true })
  seedCatalog(w.db, T0)
  R.tick(w.db, T0)
  const get = (title, m) => c.getTask(w.db, T0, m, open(w.db).find((t) => t.title === title).id)
  const groups = get('Answer questions in our groups, morning', w.staff).steps[0].links
  assert.ok(groups.length > 2 && groups.every((l) => /^https:\/\/(t\.me|discord\.gg)\//.test(l.href)))
  assert.deepEqual(get("Check yesterday's links and sign-ups", w.staff).steps[0].links.map((l) => l.href), ['/week', '/share'])
  const results = get("Write down the week's results", w.owner).steps.map((x) => x.links.map((l) => l.href))
  assert.deepEqual(results, [['/week'], [], ['/routines'], []])
  assert.deepEqual(get("Write down the week's results", w.lead).steps[2].links, [], 'a lead does not open Routines')
  const listing = open(w.db).find((t) => t.template === 'listing')
  assert.ok(c.getTask(w.db, T0, w.seo, listing.id).steps[0].links[0].kit)
  // an edited step loses its button, the untouched one keeps it
  const r = R.listRoutines(w.db, T0, w.owner).routines.find((x) => x.title.startsWith('Check yesterday'))
  R.saveRoutine(w.db, T0, w.owner, r.id, { ...r, steps: r.steps.replace('Open Weekly and Share kit.', 'Open two pages.') })
  assert.deepEqual(JSON.parse(one(w.db, 'select links from routines where id = ?', r.id).links), [null, null, 'page:share', null])
  // rows made before the buttons get them once, but not where the words were changed
  run(w.db, 'update routines set links = null, soon_links = null')
  run(w.db, 'update tasks set step_links = null')
  run(w.db, "update tasks set details = 'My own words.' where title = 'Answer questions in our groups, evening'")
  R.seedStarter(w.db, T0)
  assert.equal(get('Answer questions in our groups, morning', w.staff).steps[0].links.length, groups.length)
  assert.deepEqual(get('Answer questions in our groups, evening', w.staff).steps[0].links, [])
  assert.equal(one(w.db, 'select links from routines where id = ?', r.id).links, null)
})

test('ticks: kept for the person who has the task, nobody else sets them, and they stay when it is sent back', () => {
  const w = world()
  w.routine({ steps: 'Open it.\nRead it.\nNote here what you saw.' })
  R.tick(w.db, T0)
  const id = open(w.db)[0].id
  code(() => c.tickStep(w.db, T0, w.staff, id, { step: 0, on: true }), 'not_found')
  c.assignTask(w.db, T0, w.staff, id, w.staff.id)
  assert.deepEqual(c.tickStep(w.db, T0, w.staff, id, { step: 1, on: true }).ticks, [1])
  c.tickStep(w.db, T0, w.staff, id, { step: 0, on: true })
  assert.deepEqual(c.tickStep(w.db, T0, w.staff, id, { step: 1, on: false }).ticks, [0])
  code(() => c.tickStep(w.db, T0, w.lead, id, { step: 1, on: true }), 'not_found')
  for (const step of [3, -1, 0.5, '0', null]) code(() => c.tickStep(w.db, T0, w.staff, id, { step, on: true }), 'bad_value')
  c.submitProof(w.db, T0 + H, w.staff, id, { note: 'All of it reads well.' })
  code(() => c.tickStep(w.db, T0 + H, w.staff, id, { step: 1, on: true }), 'closed')
  c.decideTask(w.db, T0 + H, w.lead, id, { approve: false, reason: 'Say which page.' })
  assert.deepEqual(c.getTask(w.db, T0 + H, w.staff, id).ticks, [0])
  c.submitProof(w.db, T0 + 2 * H, w.staff, id, { note: 'The front page reads well.' })
  const done = c.decideTask(w.db, T0 + 2 * H, w.lead, id, { approve: true })
  assert.deepEqual([done.status, done.reviewedBy], ['approved', 'lead'])
})

test('HTTP: a start seeds and makes today\'s work; Routines is the owner\'s; take, tick, send, weekly', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rt-'))
  const db = openDb()
  const env = { NODE_ENV: 'test', TEAM_DEV_LOGIN: '1', TEAM_OWNER_SUB: 'o', TEAM_BASE_URL: 'http://localhost', DATA_DIR: dir }
  const app = createApp(env, { db, now: () => T0, fetchImpl: async () => new Response('', { status: 503 }) })
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r))
  const base = `http://127.0.0.1:${app.server.address().port}`
  const owner = one(db, 'select * from members')
  c.invite(db, T0, owner, { email: 's@x.org', role: 'staff' })
  const as = async (mail) => {
    const cookie = (await fetch(`${base}/auth/dev?as=${mail}`, { redirect: 'manual' })).headers.get('set-cookie').split(';')[0]
    const get = async (p) => { const r = await fetch(base + p, { headers: { cookie } }); return { status: r.status, body: await r.json() } }
    const { csrf } = (await get('/api/me')).body
    return { get, post: async (p, b) => { const r = await fetch(base + p, { method: 'POST', headers: { cookie, 'x-csrf': csrf, 'content-type': 'application/json' }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json() } } }
  }
  const o = await as(owner.email)
  const s = await as('s@x.org')
  const list = (await o.get('/api/routines')).body
  assert.equal(list.routines.length, STARTER.length)
  assert.deepEqual(list.coverage.missing, [])
  assert.equal(list.reminders, false)
  assert.equal((await s.get('/api/routines')).status, 403)
  assert.equal((await s.post('/api/routines/run', {})).status, 403)
  assert.equal((await o.post('/api/routines/run', {})).body.made, 0)
  const openTasks = (await s.get('/api/tasks?scope=open')).body
  const g = openTasks.find((t) => /groups, morning/.test(t.title))
  assert.equal((await s.post(`/api/tasks/${g.id}/assign`, { assigneeId: (await s.get('/api/me')).body.member.id })).status, 200)
  assert.equal((await s.post(`/api/tasks/${g.id}/proof`, { note: 'Answered three questions.' })).body.code, 'say_connection')
  assert.equal((await s.post(`/api/tasks/${g.id}/proof`, { note: 'Answered three questions.', connection: true })).body.status, 'submitted')
  const day = (await s.get('/api/home')).body.day
  assert.deepEqual([day.done, day.total], [1, 1])
  assert.equal((await o.get('/api/week')).body.routines.done, 1)
  const r0 = list.routines[0]
  assert.equal((await o.post(`/api/routines/${r0.id}/on`, { on: false })).body.active, false)
  assert.equal((await o.post(`/api/routines/${r0.id}/pause`, { days: 0 })).status, 200)
  assert.equal((await o.post(`/api/routines/${r0.id}/save`, { ...r0, title: 'Edited' })).body.title, 'Edited')
  app.server.close()
  fs.rmSync(dir, { recursive: true, force: true })
})

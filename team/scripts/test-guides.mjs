// How to cards, the first day, the practice task, and work for every product (node --test team/scripts/test-guides.mjs).
// The 28-day run prints tasks per product.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { test } from 'node:test'
import * as B from '../server/backlog.mjs'
import * as c from '../server/core.mjs'
import * as R from '../server/routines.mjs'
import { all, one, openDb, TEMPLATES } from '../server/db.mjs'
import { GUIDES, guideOf, guides, practiceTask, RULES } from '../server/guides.mjs'
import { seedCatalog } from '../server/listings.mjs'
import { PRODUCTS } from '../server/products.mjs'
import { wordHits } from '../server/taskrules.mjs'
import { addDays, laDay, startOfDay } from '../server/time.mjs'

const H = 3_600_000
const T0 = startOfDay('2026-12-23') + 60_000
function world() {
  const db = openDb()
  const owner = one(db, 'select * from members where id = ?', c.ensureOwner(db, T0 - 9e9, { sub: 'o' }))
  const add = (role) => {
    const m = c.invite(db, T0 - 9e9, owner, { email: `${role}@x.org`, role })
    return c.memberForSignIn(db, T0 - 9e9, { sub: `s-${m.id}`, email: `${role}@x.org`, emailVerified: true, name: role })
  }
  const w = { db, owner, lead: add('lead'), staff: add('staff'), seo: add('seo'), ambassador: add('ambassador') }
  seedCatalog(db, T0)
  R.seedStarter(db, T0)
  return w
}

test('28 days: every active product has work in every 7 days, and every calendar week', () => {
  const w = world()
  const days = Array.from({ length: 28 }, (_, i) => addDays('2026-12-23', i))
  for (const d of days) R.tick(w.db, startOfDay(d) + 60_000)
  const rows = all(w.db, 'select product, template, created_at from tasks')
  const table = {}
  for (const p of PRODUCTS) {
    const mine = rows.filter((r) => r.product === p.id)
    const work = mine.filter((r) => r.template !== 'listing')
    const wk = [0, 1, 2, 3].map((i) => mine.filter((r) => days.slice(i * 7, i * 7 + 7).includes(laDay(r.created_at))).length)
    table[p.name] = { status: p.status, week1: wk[0], week2: wk[1], week3: wk[2], week4: wk[3], total: mine.length, listings: mine.length - work.length }
    // listings do not count here: they run out one day, the other work does not
    for (let i = 0; i + 7 <= 28; i++) assert.ok(work.some((r) => days.slice(i, i + 7).includes(laDay(r.created_at))), `${p.name} has nothing from ${days[i]} to ${days[i + 6]}`)
  }
  console.table(table)
  // listings go round the open products that have free sites left, not to the same few
  const withRows = new Set(all(w.db, 'select distinct product p from listings').map((r) => r.p))
  const none = PRODUCTS.filter((p) => p.status === 'live' && withRows.has(p.id) && !table[p.name].listings).map((p) => p.name)
  assert.deepEqual(none, [])
  assert.deepEqual([...new Set(rows.map((r) => r.product))].filter((id) => !PRODUCTS.some((p) => p.id === id)), [])
})

test('Work per product: 7 days without work is a warning, a new plan is not', () => {
  const w = world()
  R.tick(w.db, T0)
  const first = R.workPerProduct(w.db, T0)
  assert.equal(first.length, PRODUCTS.length)
  assert.ok(first.some((x) => x.state === 'soon') && first.every((x) => x.state !== 'none'))
  for (let i = 1; i < 14; i++) R.tick(w.db, T0 + i * 24 * H)
  assert.ok(R.workPerProduct(w.db, T0 + 13 * 24 * H).every((x) => x.state === 'ok' && x.days.length === 7 && x.days.reduce((a, b) => a + b) === x.made))
  // every routine that goes round is switched off: within 7 days the products it carried turn to a warning
  for (const r of all(w.db, "select id from routines where product = '*'")) R.setRoutineOn(w.db, T0 + 13 * 24 * H, w.owner, r.id, false)
  for (let i = 14; i < 22; i++) R.tick(w.db, T0 + i * 24 * H)
  const late = R.workPerProduct(w.db, T0 + 21 * 24 * H)
  assert.ok(late.filter((x) => x.state === 'none').length > 10)
  assert.equal(late[0].state, 'none', 'warnings come first')
  assert.ok(late.find((x) => x.state === 'none').last)
})

test('every task links to its own card, and every card is complete', () => {
  const ids = new Set(GUIDES.map((g) => g.id))
  for (const id of ['listing', 'forum', 'phone', 'docs', 'tutorial', 'seo', 'partner', 'onchain']) assert.ok(ids.has(id), id)
  for (const g of GUIDES) {
    assert.ok(g.steps.length >= 3 && g.steps.length <= 5, g.id)
    assert.ok(g.good && g.bad.length >= 2 && g.minutes, g.id)
  }
  const w = world()
  R.tick(w.db, T0)
  B.setBacklog(w.db, T0, w.owner, true)
  for (let i = 1; i < 8; i++) R.tick(w.db, T0 + i * 24 * H)
  const got = {}
  for (const t of all(w.db, 'select * from tasks')) {
    const id = guideOf(w.db, t)
    assert.ok(ids.has(id), `${t.title}: ${id}`)
    got[id] = (got[id] ?? 0) + 1
    if (/^List /.test(t.title)) assert.equal(id, 'listing')
    if (/on a phone/.test(t.title)) assert.equal(id, 'phone', t.title)
    if (/docs page|docs from first/.test(t.title)) assert.equal(id, 'docs', t.title)
    if (/five partners/.test(t.title)) assert.equal(id, 'partner', t.title)
    if (/Answer questions in our groups/.test(t.title)) assert.equal(id, 'groups', t.title)
  }
  for (const id of ['listing', 'forum', 'phone', 'docs', 'tutorial', 'seo', 'partner', 'groups', 'report']) assert.ok(got[id], `no task uses ${id}`)
  for (const t of TEMPLATES) assert.ok(ids.has(guideOf(w.db, { template: t, title: '' })), t)
})

test('the cards keep our own rules, and take names and links from the registry', () => {
  const text = (g) => [...g.steps, g.good, g.title].join('\n')
  for (const g of GUIDES) assert.deepEqual(wordHits(text(g)), [], g.id)
  assert.equal(RULES.length, 4)
  assert.match(RULES.flat().join(' '), /I work with Gully Labs[\s\S]*likes, follows, reposts or votes[\s\S]*price or profit[\s\S]*audited/)
  for (const g of GUIDES) assert.doesNotMatch(JSON.stringify(g), /https?:|\.xyz|\.fun|RouterHouse|Zayden|Tendra|Oriden/, `${g.id} has a hand-typed product or link`)
  const d = guides()
  const p = PRODUCTS.find((x) => x.id === 'routerhouse')
  assert.ok(d.cards.some((g) => g.good.includes(p.name)) && d.cards.every((g) => !/[{}]/.test(g.good)))
})

test('the first day differs by role, starts with the tour and ends with the practice task', () => {
  const w = world()
  const lists = Object.fromEntries(['owner', 'lead', 'staff', 'seo', 'ambassador'].map((r) => [r, Object.keys(c.myHome(w.db, T0, w[r]).started)]))
  for (const [role, l] of Object.entries(lists)) assert.deepEqual([l[0], l.at(-1)], ['tour', 'practice'], role)
  assert.equal(new Set(Object.values(lists).map(String)).size, 5)
  assert.ok(['routines', 'invite', 'review'].every((k) => lists.owner.includes(k)))
  assert.ok(lists.seo.includes('seofix') && lists.staff.includes('listing') && lists.ambassador.includes('share'))
  assert.equal(c.myHome(w.db, T0, w.owner).started.routines, false)
  R.makeNow(w.db, T0, w.owner)
  assert.equal(c.myHome(w.db, T0, w.owner).started.routines, true)
  const js = fs.readFileSync(new URL('../web/app.js', import.meta.url), 'utf8')
  const first = js.slice(js.indexOf('const FIRST = {'), js.indexOf('function started('))
  for (const k of new Set(Object.values(lists).flat())) assert.ok(new RegExp(`^  ${k}: \\[`, 'm').test(first), `no words for the step ${k}`)
})

test('practice: once per person, done when sent, no points, never paid, on no list of others', () => {
  const w = world()
  const { id } = practiceTask(w.db, T0, w.ambassador)
  assert.equal(practiceTask(w.db, T0 + H, w.ambassador).id, id)
  assert.notEqual(practiceTask(w.db, T0, w.staff).id, id)
  assert.equal(guideOf(w.db, one(w.db, 'select * from tasks where id = ?', id)), 'report')
  const v = c.submitProof(w.db, T0 + H, w.ambassador, id, { note: 'The docs check, because I read a lot.' })
  assert.deepEqual([v.status, v.practice], ['approved', true])
  assert.equal(all(w.db, 'select 1 from points').length, 0)
  assert.equal(c.award(w.db, T0 + H, w.ambassador.id, 'post', `task:${id}`), 0, 'no path pays it')
  const s = c.myHome(w.db, T0 + 2 * H, w.ambassador).started
  assert.deepEqual([s.practice, s.task], [true, false], 'practice is not the first real task')
  assert.ok(!c.listTasks(w.db, T0, w.lead, { scope: 'review' }).some((t) => t.id === id))
  assert.equal(R.weekStats(w.db, T0, w.owner).made, 0)
  assert.match(fs.readFileSync(new URL('../server/pay.mjs', import.meta.url), 'utf8'), /coalesce\(t\.period, ''\) != 'practice'/)
})

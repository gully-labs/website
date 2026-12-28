// GET /api/cc/summary (Command Center, Bearer TEAM_CC_TOKEN) and GET /internal/team (business feed, docker network only):
// the exact fields the Command Center reads (OxForged/reggie PR #11, schema gullylabs.team/1). A field that is renamed or
// dropped here breaks this test before it breaks the Team page. node --test team/scripts/test-cc-summary.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { createApp } from '../server/app.mjs'
import { one, run } from '../server/db.mjs'
import { PRODUCTS } from '../server/products.mjs'
import { seed } from './seed-design.mjs'

const TOKEN = 'cc_' + 'k3'.repeat(24)
const BASE = 'https://team.gullylabs.xyz'
const SHAPE = {
  applications: ['waiting'],
  members: ['active', 'byRole', 'invited'],
  points: ['awaiting', 'month', 'total'],
  payouts: ['dueCents', 'nextDate', 'waitingRuns'],
}
const COUNTS = ['late', 'open', 'waitingReview']
const isN = (v) => Number.isInteger(v) && v >= 0

let SEEDED = null
async function portal(env = {}) {
  if (!SEEDED) {
    SEEDED = fs.mkdtempSync(path.join(os.tmpdir(), 'team-cc-seed-'))
    const db = await seed(SEEDED)
    db.close?.()
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'team-cc-'))
  fs.cpSync(SEEDED, dir, { recursive: true })
  const app = createApp({ DATA_DIR: dir, TEAM_OWNER_SUB: 'design-owner', TEAM_BASE_URL: BASE, TEAM_CC_TOKEN: TOKEN, ...env })
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r))
  const base = `http://127.0.0.1:${app.server.address().port}`
  return { app, base, get: (p, headers = {}, o = {}) => fetch(base + p, { headers, ...o }), stop: () => new Promise((r) => (app.server.closeAllConnections?.(), app.server.close(r))) }
}
function shape(j, taskKeys) {
  assert.equal(j.schema, 'gullylabs.team/1')
  assert.ok(Number.isFinite(Date.parse(j.asOf)))
  assert.deepEqual(Object.keys(j).sort(), ['applications', 'asOf', 'members', 'payouts', 'points', 'schema', 'tasks'])
  for (const [k, f] of Object.entries(SHAPE)) assert.deepEqual(Object.keys(j[k]).sort(), f, k)
  assert.deepEqual(Object.keys(j.tasks).sort(), taskKeys)
  for (const v of [j.applications.waiting, j.members.active, j.members.invited, ...COUNTS.map((k) => j.tasks[k]), ...SHAPE.points.map((k) => j.points[k]), j.payouts.dueCents, j.payouts.waitingRuns, ...Object.values(j.members.byRole)]) assert.ok(isN(v), String(v))
  assert.ok(j.payouts.nextDate === null || /^\d{4}-\d\d-\d\d$/.test(j.payouts.nextDate))
}

test('summary: only with the right token, read only, and the token is never logged or sent back', async () => {
  const s = await portal()
  const logged = []
  const keep = { log: console.log, error: console.error, warn: console.warn }
  for (const k of Object.keys(keep)) console[k] = (...a) => logged.push(a.join(' '))
  try {
    const bad = [{}, { authorization: 'Bearer wrong' }, { authorization: `Bearer ${TOKEN}x` }, { authorization: `Bearer ${TOKEN.slice(0, -1)}` }, { authorization: TOKEN }, { authorization: `Basic ${TOKEN}` }, { 'x-token': TOKEN }]
    for (const h of bad) {
      const r = await s.get('/api/cc/summary', h)
      assert.equal(r.status, 401, JSON.stringify(Object.keys(h)))
      const text = await r.text()
      assert.ok(!text.includes(TOKEN) && !/applications|members/.test(text))
    }
    assert.equal((await s.get(`/api/cc/summary?token=${TOKEN}`)).status, 401, 'never in the address')
    const auth = { authorization: `Bearer ${TOKEN}` }
    for (const method of ['POST', 'PUT', 'DELETE']) assert.equal((await s.get('/api/cc/summary', auth, { method })).status, 405, method)
    const ok = await s.get('/api/cc/summary', auth)
    assert.equal(ok.status, 200)
    assert.match(ok.headers.get('cache-control') ?? '', /no-store/)
  } finally {
    Object.assign(console, keep)
    await s.stop()
  }
  assert.ok(!logged.join('\n').includes(TOKEN))
  for (const t of ['', 'short']) {
    const off = await portal({ TEAM_CC_TOKEN: t })
    try {
      assert.equal((await off.get('/api/cc/summary', { authorization: `Bearer ${t}` })).status, 401, 'off without a long token')
    } finally {
      await off.stop()
    }
  }
})

test('summary: the agreed fields, figures that match the database, no email or wallet', async () => {
  const s = await portal()
  try {
    const db = s.app.db
    const read = async () => (await s.get('/api/cc/summary', { authorization: `Bearer ${TOKEN}` })).json()
    const j = await read()
    shape(j, [...COUNTS, 'list'].sort())
    const count = (q) => Number(one(db, `select count(*) n ${q}`).n)
    assert.equal(j.members.active, count("from members where status = 'active'"))
    assert.equal(Object.values(j.members.byRole).reduce((a, x) => a + x, 0), j.members.active)
    assert.equal(j.applications.waiting, count("from applications where status = 'submitted'"))
    assert.equal(j.tasks.waitingReview, count("from tasks where status = 'submitted' and closed_at is null"))
    assert.ok(j.tasks.waitingReview > 0 && j.tasks.late > 0 && j.tasks.late <= j.tasks.open)
    // the Monday run of the sample data waits to be paid, and is counted; closed payouts say no date
    assert.deepEqual([j.payouts.waitingRuns, j.payouts.dueCents], [count("from batches where status in ('ready','partial')"), Number(one(db, "select sum(cents) c from payouts where status = 'ready'").c)])
    assert.match(j.payouts.nextDate, /^\d{4}-\d\d-\d\d$/)
    run(db, "update settings set value = '0' where key = 'payouts_open'")
    assert.equal((await read()).payouts.nextDate, null, 'no payout date is said while payouts are closed')

    const ids = new Set(PRODUCTS.map((p) => p.id))
    assert.ok(j.tasks.list.length > 0 && j.tasks.list.length <= 50)
    for (const t of j.tasks.list) {
      assert.deepEqual(Object.keys(t).sort(), ['assignee', 'dueAt', 'id', 'link', 'product', 'status', 'title'])
      assert.ok(typeof t.id === 'string' && ids.has(t.product), t.product)
      assert.equal(t.link, `${BASE}/tasks/${t.id}`)
      assert.ok(t.dueAt === null || Number.isFinite(Date.parse(t.dueAt)))
    }
    const text = JSON.stringify(j)
    assert.ok(!/@[a-z0-9-]+\.[a-z]/i.test(text), 'no email')
    assert.ok(!/0x[0-9a-f]{40}/i.test(text), 'no wallet')
    // a person without a name is shown by role, never by email
    const t = j.tasks.list[0]
    run(db, "update members set name = '' where id = (select assignee_id from tasks where id = ?)", Number(t.id))
    assert.match((await read()).tasks.list.find((x) => x.id === t.id).assignee, /^(Owner|Admin|Employee|SEO|Ambassador)$/)
  } finally {
    await s.stop()
  }
})

test('/internal/team: counts only, a bare 404 for anything that came through the edge', async () => {
  const s = await portal()
  try {
    const j = await (await s.get('/internal/team')).json()
    shape(j, COUNTS)
    const full = await (await s.get('/api/cc/summary', { authorization: `Bearer ${TOKEN}` })).json()
    const { list, ...counts } = full.tasks
    assert.deepEqual({ ...j, asOf: 0 }, { ...full, tasks: counts, asOf: 0 }, 'one source for both')
    for (const h of ['cf-connecting-ip', 'cf-ray', 'x-real-ip', 'x-forwarded-for', 'forwarded']) {
      const r = await s.get('/internal/team', { [h]: '203.0.113.9' })
      assert.deepEqual([r.status, await r.text()], [404, ''], h)
    }
    assert.equal((await s.get('/internal/team', {}, { method: 'POST' })).status, 404)
  } finally {
    await s.stop()
  }
})

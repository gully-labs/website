// Learn guides: pictures for every step in both themes, words that match the portal, progress kept per person
// (node --test team/scripts/test-learn.mjs).
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import * as c from '../server/core.mjs'
import { all, one, openDb } from '../server/db.mjs'
import { GUIDES } from '../server/guides.mjs'
import * as L from '../server/learn.mjs'
import { wordHits } from '../server/taskrules.mjs'

const web = path.join(path.dirname(fileURLToPath(import.meta.url)), '../web')
const read = (f) => fs.readFileSync(path.join(web, f), 'utf8')
const T0 = Date.parse('2026-12-26T18:00:00Z')

test('every step has its picture in dark and light, and a ring inside it', () => {
  const s = L.shotList()
  const want = L.LESSONS.flatMap((l) => l.steps.map((_, i) => `${l.id}-${i + 1}`))
  assert.deepEqual(Object.keys(s).sort(), [...want].sort(), 'run team/scripts/learn-shots.mjs')
  for (const k of want) {
    for (const t of ['dark', 'light']) {
      const b = fs.readFileSync(path.join(web, `learn/${k}-${t}.webp`))
      assert.equal(b.subarray(8, 12).toString(), 'WEBP', k)
      assert.ok(b.length < 120_000, `${k} ${t} is ${b.length} bytes`)
    }
    const [x, y, w, h] = s[k].box
    assert.ok(x >= 0 && y >= 0 && w > 2 && h > 2 && x + w <= 100.1 && y + h <= 100.1, k)
  }
  const files = fs.readdirSync(path.join(web, 'learn')).filter((f) => f.endsWith('.webp'))
  assert.equal(files.length, want.length * 2, 'a picture no step uses')
})

test('a button a guide names is still in the portal; words are short and keep our own rules', () => {
  const src = ['app.js', 'chat.js', 'tg.js'].map(read).join('\n') + fs.readFileSync(path.join(web, '../server/telegram.mjs'), 'utf8')
  const cards = new Set(GUIDES.map((g) => g.id))
  assert.equal(L.LESSONS.length, 8)
  for (const l of L.LESSONS) {
    assert.ok(l.steps.length >= 3 && l.steps.length <= 5, l.id)
    assert.ok(!l.more || cards.has(l.more), l.id)
    for (const s of l.steps) {
      assert.ok(s.text.split(/\s+/).length <= 25, `${l.id}: ${s.title} is long`)
      if (l.id !== 'honest') assert.deepEqual(wordHits(`${s.title}. ${s.text.replace(/"[^"]*"/g, '')}`), [], s.title) // the portal's own button names are not a request; the honest guide says what never to ask for
      for (const m of s.text.matchAll(/"([^"]+)"/g)) assert.ok(src.includes(m[1]), `"${m[1]}" in ${l.id} is not in the portal`)
    }
  }
})

test('progress: one row a step, per person, twice is once; a link only to pages the role opens; gone with the person', () => {
  const db = openDb()
  const owner = one(db, 'select * from members where id = ?', c.ensureOwner(db, T0, { sub: 'o' }))
  const add = (role) => {
    const m = c.invite(db, T0, owner, { email: `${role}@x.org`, role })
    return c.memberForSignIn(db, T0, { sub: `s-${m.id}`, email: `${role}@x.org`, emailVerified: true, name: role })
  }
  const amb = add('ambassador')
  const staff = add('staff')
  assert.deepEqual([L.learn(db, amb).done, L.learn(db, amb).next], [0, 'first-day'])
  for (const [i] of L.LESSONS[0].steps.entries()) L.seen(db, T0, amb, { lesson: 'first-day', step: i })
  L.seen(db, T0 + 1, amb, { lesson: 'first-day', step: 0 })
  const mine = L.learn(db, amb)
  assert.deepEqual([mine.done, mine.next, mine.lessons[0].finished], [1, 'take-task', true])
  assert.equal(all(db, 'select * from learn_steps').length, L.LESSONS[0].steps.length)
  assert.equal(L.learn(db, staff).done, 0, 'nobody else sees it as theirs')
  assert.throws(() => L.seen(db, T0, amb, { lesson: 'nope', step: 0 }), (e) => e.status === 404)
  assert.throws(() => L.seen(db, T0, amb, { lesson: 'share', step: 99 }), (e) => e.status === 400)
  assert.equal(mine.lessons.find((l) => l.id === 'listing').go, null, 'no Listings page for an ambassador')
  assert.match(L.learn(db, staff).lessons.find((l) => l.id === 'points').go.href, /^\/me/, 'no Points page for an employee')
  assert.equal(all(db, 'select 1 from points').length, 0, 'nothing is paid for it')
  db.prepare('delete from members where id = ?').run(amb.id)
  assert.equal(all(db, 'select * from learn_steps').length, 0)
})

test('every icon the pages ask for exists: none falls back to the question mark', async () => {
  globalThis.document ??= { createElementNS: () => ({ setAttribute() {}, appendChild() {} }) }
  const { ICONS } = await import('../web/vendor/lucide.js')
  for (const f of ['app', 'chat', 'tg', 'signin', 'apply', 'kit']) {
    const src = read(`${f}.js`)
    const own = new Set([...(f === 'app' ? read('chat.js') : src).matchAll(/ICONS(?:\.([a-z]+)|\['([a-z-]+)'\]) \?\?=/g)].map((m) => m[1] ?? m[2]))
    for (const m of src.matchAll(/\b(?:ic|gi)\('([a-z0-9-]+)'/g)) assert.ok(ICONS[m[1]] || own.has(m[1]), `${f}.js: ${m[1]}`)
  }
  for (const l of L.LESSONS) assert.ok(ICONS[l.icon], l.icon)
  // the public pages (sign-in, jobs) name their icons in the markup
  const root = new URL('../', import.meta.url)
  for (const f of ['web/signin.html', 'web/board.js', 'web/pub.js', 'server/join.mjs']) {
    const src = fs.readFileSync(new URL(f, root), 'utf8')
    for (const m of src.matchAll(/data-i="([a-z0-9-]+)"|\bic\('([a-z0-9-]+)'\)|\['([a-z0-9-]+)', '[A-Z]/g)) {
      const n = m[1] ?? m[2] ?? m[3]
      if (n) assert.ok(ICONS[n], `${f}: ${n}`)
    }
  }
  for (const n of ['moon', 'sun', 'monitor', 'menu']) assert.ok(ICONS[n], n)
})

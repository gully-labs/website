// The public side of /apply (server/join.mjs). Names, emails, handles, wallets and the words of every task are planted
// in every table, and nothing of them may come out of the page or of GET /api/public/join: counts and settings only.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import * as c from '../server/core.mjs'
import * as R from '../server/routines.mjs'
import { createApp } from '../server/app.mjs'
import { all, one, openDb, run } from '../server/db.mjs'
import { createJoin, joinData, readActivity, renderJoin, renderSignin } from '../server/join.mjs'

const D = 86_400_000
const T0 = Date.parse('2026-12-21T17:00:00Z')
const PLANT = ['Zebulon', 'Quimby', 'zebulon.quimby@secret-mail.test', 'zq_handle', 'SECRETWORD', 'secret-site.test', 'Hidden Contact', '0x1111111111111111111111111111111111111111', '777123777']
const GOOD = { generatedAt: new Date(T0).toISOString(), tiles: { volume: { '30d': { readAt: new Date(T0).toISOString(), bars: { labels: ['2026-12-19', '2026-12-20', '2026-12-21'], series: [
  { id: 'routerhouse', name: 'SECRETWORD', data: [10, 20.005, 30] }, { id: 'peddles', data: [0, 0, 0] }, { id: 'unknown-one', name: 'SECRETWORD', data: [1, 2, 3] }, { id: 'gullycore', data: [1, 'x', 3] }, { id: 'gullypay', data: [0, 3, 0] }] } } } } }

function world() {
  const db = openDb()
  const owner = one(db, 'select * from members where id = ?', c.ensureOwner(db, T0 - 60 * D, { sub: 'owner-sub', email: 'zebulon.quimby@secret-mail.test', name: 'Zebulon Quimby' }))
  const add = (role, i) => {
    const m = c.invite(db, T0 - 9 * D, owner, { email: `quimby${i}@secret-mail.test`, name: `Quimby ${i}`, role })
    return c.memberForSignIn(db, T0 - 9 * D, { sub: `s${i}`, email: `quimby${i}@secret-mail.test`, emailVerified: true, name: `Quimby ${i}` })
  }
  const amb = add('ambassador', 1)
  c.invite(db, T0, owner, { email: 'invited@secret-mail.test', name: 'Hidden Contact', role: 'staff' }) // invited, not in yet
  c.setXHandle(db, T0, amb, 'zq_handle')
  run(db, 'update members set wallet = ?, tg_user_id = ? where id = ?', '0x1111111111111111111111111111111111111111', '777123777', amb.id)
  const task = (b) => c.createTask(db, T0, owner, { details: 'SECRETWORD steps for Hidden Contact at https://secret-site.test/', ...b })
  task({ template: 'social_share', product: 'routerhouse', title: 'SECRETWORD post one' })
  task({ template: 'forum_post', product: 'routerhouse', title: 'SECRETWORD post two' })
  task({ template: 'team_work', product: 'zayden', title: 'SECRETWORD for staff', site: 'https://secret-site.test' })
  task({ template: 'social_share', product: 'zayden', title: 'SECRETWORD taken', assigneeId: amb.id })
  run(db, "insert into applications (sub, email, name, status, created_at, updated_at, form) values ('ap', 'zebulon.quimby@secret-mail.test', 'Zebulon', 'submitted', 1, 1, '{\"name\":\"Hidden Contact\"}')")
  return { db, owner, amb, task }
}
const clean = (text, what) => {
  for (const w of PLANT) assert.ok(!text.toLowerCase().includes(w.toLowerCase()), `${what} carries "${w}"`)
  const mails = (text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/g) ?? []).filter((m) => m !== 'team@gullylabs.xyz')
  assert.deepEqual(mails, [], `${what}: an email address`)
  assert.ok(!/0x[0-9a-fA-F]{40}/.test(text), `${what}: a wallet address`)
}

test('counts are the database: open and not taken, split by who may take them', () => {
  const w = world()
  const j = joinData(w.db, T0)
  assert.equal(j.people, 2) // the owner and one ambassador; the person only invited is not counted
  assert.equal(j.jobs.total, 3)
  assert.equal(j.jobs.forYou, 2)
  assert.deepEqual(j.jobs.products.map((p) => [p.id, p.count, p.soon]), [['routerhouse', 2, false]])
  assert.deepEqual(j.jobs.products[0].kinds.map((k) => k.label).sort(), ['Answer a question on a forum', 'Share an approved post'])
  // what the page calls open is what an ambassador really finds under Open
  assert.equal(c.listTasks(w.db, T0, w.amb, { scope: 'open' }).length, j.jobs.forYou)
})

test('the starter routines: the public count is the ambassador\'s own Open list, each job under its public name', () => {
  const w = world()
  R.seedStarter(w.db, T0)
  R.tick(w.db, T0)
  const j = joinData(w.db, T0)
  assert.equal(c.listTasks(w.db, T0, w.amb, { scope: 'open' }).length, j.jobs.forYou)
  assert.ok(j.jobs.forYou > 2)
  assert.equal(j.work.length, 4)
  assert.ok(!j.jobs.products.some((p) => p.kinds.some((k) => k.label === 'Team job')))
  for (const t of all(w.db, 'select title from tasks')) assert.ok(!JSON.stringify(j).includes(t.title), `a task title is public: ${t.title}`)
})

test('an edited routine never puts its own words on the page', () => {
  const w = world()
  R.seedStarter(w.db, T0)
  run(w.db, "update routines set title = 'SECRETWORD plan for Hidden Contact', steps = 'SECRETWORD' where key = 'walk'")
  R.tick(w.db, T0)
  const j = joinData(w.db, T0)
  assert.equal(j.work.length, 3)
  assert.ok(j.jobs.products.some((p) => p.kinds.some((k) => k.label === 'Team job')))
  clean(JSON.stringify(j), 'the public answer')
  clean(renderJoin({ ...j, activity: null }), 'the page')
})

test('points and pay are the settings: no cash value is promised while the rate is 0 or payouts are off', () => {
  const w = world()
  const page = () => renderJoin({ ...joinData(w.db, T0), activity: null })
  assert.match(page(), /Payouts are not open yet/)
  assert.match(page(), /no cash value today/)
  c.saveSettings(w.db, T0, w.owner, { rate_usd_per_point: 0.05 })
  assert.match(page(), /Payouts are not open yet/) // a rate alone opens nothing
  assert.ok(!page().includes('0.05'))
  run(w.db, "insert into settings (key, value) values ('payouts_open', '1') on conflict (key) do update set value = '1'")
  assert.match(page(), /One point is worth \$0\.05 today/)
  const s = joinData(w.db, T0).points
  assert.deepEqual([s.signup, s.post, s.capDay, s.capMonth, s.holdDays], [10, 5, 200, 2000, 14])
  assert.match(page(), /X post earns none/) // routines proved by an X post (taskrules.mjs earnsNothing)
})

test('the board feed: registry names, checked numbers, no unknown product, no zero line', () => {
  const a = readActivity(GOOD)
  assert.deepEqual(a.series.map((s) => [s.id, s.name, s.usd]), [['routerhouse', 'RouterHouse', 60.01], ['tendra', 'Tendra', 3]])
  assert.ok(!JSON.stringify(a).includes('SECRETWORD'))
  for (const bad of [null, {}, { tiles: { volume: { '30d': { bars: { labels: ['<b>', 'x', 'y'], series: [] } } } } }]) assert.equal(readActivity(bad), null)
})

test('RouterHouse volume carries the board\'s own sentence, and the page shows it under the chart', () => {
  const SAY = 'Includes our own test swaps.'
  const doc = structuredClone(GOOD); doc.tiles.volume['30d'].note = SAY
  assert.equal(readActivity(doc).note, SAY)
  assert.equal(readActivity(GOOD).note, undefined, 'nothing is made up')
  doc.tiles.volume['30d'].bars.series = doc.tiles.volume['30d'].bars.series.filter((s) => s.id !== 'routerhouse')
  assert.equal(readActivity(doc)?.note, undefined, 'no RouterHouse on the chart, no sentence about it')
  assert.match(fs.readFileSync(new URL('../web/join.js', import.meta.url), 'utf8'), /a\.note \? `<p class="j-note">RouterHouse: \$\{esc\(a\.note\)\}/)
})

test('the board is read once for many visitors, a failure keeps the last answer, a day-old answer is not shown', async () => {
  let t = T0, reads = 0, up = true
  const j = createJoin(openDb(), { now: () => t, fetchImpl: async () => { reads++; if (!up) throw new Error('down'); return new Response(JSON.stringify(GOOD)) } })
  const first = await Promise.all([j({ waitMs: 1000 }), j({ waitMs: 1000 }), j({ waitMs: 1000 })])
  assert.equal(reads, 1)
  assert.equal(first[0].activity.usd, 63.01)
  up = false
  t += 6 * 60_000
  await j(); await new Promise((r) => setTimeout(r, 20))
  assert.equal((await j()).activity.usd, 63.01)
  t += D
  assert.equal((await j()).activity, null)
  assert.match(renderJoin(await j()), /could not be read just now/)
})

test('over HTTP: /apply and the public counts answer signed out and leak nothing', async () => {
  const w = world()
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'team-join-'))
  const app = createApp({ TEAM_OWNER_SUB: 'owner-sub', TEAM_BASE_URL: 'https://team.gullylabs.xyz', DATA_DIR: dir }, { db: w.db, now: () => T0, fetchImpl: async () => new Response(JSON.stringify(GOOD)) })
  await new Promise((ok) => app.server.listen(0, '127.0.0.1', ok))
  const base = `http://127.0.0.1:${app.server.address().port}`
  try {
    const page = await fetch(`${base}/apply`, { redirect: 'manual' })
    assert.equal(page.status, 200)
    assert.match(page.headers.get('x-robots-tag'), /noindex/)
    const html = await page.text()
    clean(html, '/apply')
    assert.match(html, /href="\/auth\/start"/)
    assert.match(html, /href="\/auth\/start\?as=team"/)
    const r = await fetch(`${base}/api/public/join`, { headers: { origin: 'https://gullylabs.xyz' } })
    assert.equal(r.headers.get('access-control-allow-origin'), '*')
    assert.equal(r.headers.get('access-control-allow-credentials'), null)
    const j = await r.json()
    clean(JSON.stringify(j), '/api/public/join')
    assert.deepEqual(Object.keys(j).sort(), ['activity', 'at', 'jobs', 'open', 'pay', 'people', 'points', 'work'])
    assert.deepEqual(Object.keys(j.jobs.products[0]).sort(), ['count', 'id', 'kinds', 'mark', 'markLight', 'name', 'soon'])
    for (const p of ['/apply', '/api/open', '/api/apply']) assert.equal((await fetch(base + p)).headers.get('access-control-allow-origin'), null, p)
    assert.equal((await fetch(`${base}/api/public/join`, { method: 'POST' })).status, 405)
    for (const p of ['/api/apply', '/api/tasks', '/api/people']) assert.equal((await fetch(base + p)).status, 401, p)
    for (const f of ['/join.js', '/join.css']) assert.equal((await fetch(base + f)).status, 200, f)
  } finally {
    app.server.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('closed applications: the page says so and has no apply button', () => {
  const w = world()
  run(w.db, "insert into settings (key, value) values ('apply_open', '0') on conflict (key) do update set value = '0'")
  const html = renderJoin({ ...joinData(w.db, T0), activity: null })
  assert.match(html, /Applications are closed right now/)
  assert.ok(!html.includes('href="/auth/start"'))
})

// Owner 2026-12-28, "bad ux" on the signed-out page: two equal cards with the same blue button, no menu, no icons, the
// theme switch as a block at the bottom, no live part. These fail on the page as it was.
const signinPage = (d, o) => renderSignin(d, o)
test('sign-in page: ONE main action, and it sends each person on by itself', () => {
  const w = world()
  const html = signinPage({ ...joinData(w.db, T0), activity: null })
  const main = [...html.matchAll(/<a class="sso[^"]*" href="([^"]+)"/g)].map((m) => m[1])
  assert.deepEqual(main, ['/auth/start'], 'one Oriden button, to the entry that routes a member, an invite and a new person')
  assert.equal((html.match(/class="[^"]*\bbtn pri\b/g) ?? []).length, 0, 'no second filled button')
  assert.match(html, /data-signin-options>\s*<a class="sso sg-go" href="\/auth\/start" data-signin-option="gullyid"><span>Continue with Oriden<\/span>/)
  for (const old of ['class="doors"', 'class="card door"', 'Join with Oriden', 'Become an ambassador', '?as=team']) assert.ok(!html.includes(old), `the old page: ${old}`)
  assert.match(html, /Have an invite\?<\/b> Use the email it was sent to\./)
  assert.match(html, /New here\?<\/b>/)
  const lead = /<p class="sg-sub">([^<]+)<\/p>/.exec(html)[1]
  assert.ok(lead.split(/\s+/).length <= 25, 'the intro is at most 25 words')
})

test('sign-in page: a header with the menu and the theme control, nothing buried, no block of theme buttons', () => {
  const html = signinPage(null)
  const top = /<header class="j-top">[\s\S]*?<\/header>/.exec(html)?.[0] ?? ''
  for (const cls of ['j-nl', 'j-ml']) {
    const links = [...top.matchAll(new RegExp(`<a class="${cls}" href="([^"]+)"><i class="ji" data-i="[a-z-]+" aria-hidden="true"></i>([^<]+)</a>`, 'g'))].map((m) => [m[2], m[1]])
    assert.deepEqual(links, [['Open jobs', '/apply#h-board'], ['Roles', '/apply#roles'], ['Points', '/apply#points'], ['Help', 'mailto:team@gullylabs.xyz']], `${cls}: every link has an icon`)
  }
  assert.match(top, /<button type="button" class="icon-btn" data-theme-next/)
  assert.match(top, /labs-logotype-reversed\.svg/)
  assert.ok(!html.includes('class="seg"'), 'the theme switch is not a block on the page')
  // the menu's targets exist on the jobs page, which wears the same header
  const w = world()
  const jobs = renderJoin({ ...joinData(w.db, T0), activity: null })
  for (const id of ['h-board', 'roles', 'points']) assert.match(jobs, new RegExp(`id="${id}"`), id)
  assert.match(jobs, /<a class="j-nl" href="#roles">/)
})

test('sign-in page: the board is the public join answer, or says "Not connected"; never a number of its own', () => {
  const w = world()
  const d = { ...joinData(w.db, T0), activity: null }
  const html = signinPage(d)
  clean(html, '/signin')
  assert.match(html, new RegExp(`data-total>${d.jobs.forYou}</b>`))
  for (const p of d.jobs.products.slice(0, 4)) assert.match(html, new RegExp(`<li data-p="${p.id}">`))
  assert.equal((html.match(/<li data-p=/g) ?? []).length, Math.min(4, d.jobs.products.length), 'at most four rows')
  assert.deepEqual(Object.keys(JSON.parse(/id="join-data">([^<]*)</.exec(html)[1])).sort(), ['at', 'jobs', 'open'])
  const off = signinPage(null)
  assert.match(off, /<b>Not connected\.<\/b>/)
  assert.ok(!/data-total|<li data-p=/.test(off), 'no count and no row without an answer')
  assert.match(off, /Continue with Oriden/, 'signing in still works')
  const none = signinPage({ ...d, jobs: { total: 0, forYou: 0, products: [] } })
  assert.match(none, /Every job is taken right now/)
})

test('sign-in page: three short steps with icons, the safety line, and closed applications said in place', () => {
  const html = signinPage(null, { mail: true })
  const steps = [...html.matchAll(/<li><span class="sg-dot"><i class="ji" data-i="([a-z-]+)" aria-hidden="true"><\/i><\/span><b>([^<]+)<\/b><span>([^<]+)<\/span><\/li>/g)]
  assert.deepEqual(steps.map((m) => m[2]), ['Send the form', 'The owner decides', 'You get the answer'])
  for (const m of steps) assert.ok(`${m[2]} ${m[3]}`.split(/\s+/).length <= 7, `"${m[2]} ${m[3]}" is short`)
  assert.equal(steps[2][3], 'By email too')
  assert.match(html, /data-i="shield-check"[^>]*><\/i><span>We never ask for ID documents, your home address, or a wallet key or seed phrase\./)
  const w = world()
  run(w.db, "insert into settings (key, value) values ('apply_open', '0') on conflict (key) do update set value = '0'")
  assert.match(signinPage({ ...joinData(w.db, T0), activity: null }), /id="gate" role="status">.*Applications are closed right now\. Invites still work\./)
})

test('over HTTP: /signin is drawn from the same counts as /api/public/join, and its files answer signed out', async () => {
  const w = world()
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'team-signin-'))
  const app = createApp({ TEAM_OWNER_SUB: 'owner-sub', TEAM_BASE_URL: 'https://team.gullylabs.xyz', DATA_DIR: dir }, { db: w.db, now: () => T0, fetchImpl: async () => new Response(JSON.stringify(GOOD)) })
  await new Promise((ok) => app.server.listen(0, '127.0.0.1', ok))
  const base = `http://127.0.0.1:${app.server.address().port}`
  try {
    const page = await fetch(`${base}/signin`, { redirect: 'manual' })
    assert.equal(page.status, 200)
    assert.match(page.headers.get('content-type'), /text\/html/)
    assert.match(page.headers.get('cache-control'), /no-store/)
    assert.match(page.headers.get('x-robots-tag'), /noindex/)
    const html = await page.text()
    clean(html, '/signin')
    const j = await (await fetch(`${base}/api/public/join`)).json()
    assert.match(html, new RegExp(`data-total>${j.jobs.forYou}</b>`))
    assert.ok(!html.includes('<!--'.concat('board')), 'every slot of the template is filled')
    for (const slot of ['top', 'gate', 'board', 'answer', 'data']) assert.ok(!html.includes(`<!--${slot}-->`), slot)
    for (const f of ['/signin.js', '/signin.css', '/pub.js', '/board.js', '/join.css', '/kit.js', '/vendor/lucide.js']) assert.equal((await fetch(base + f)).status, 200, f)
  } finally {
    app.server.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('no page still names the two old buttons', () => {
  for (const f of ['apply.js', 'signin.js', 'signin.html', 'join.js']) {
    const src = fs.readFileSync(new URL(`../web/${f}`, import.meta.url), 'utf8')
    for (const old of ['Join with an invite', 'Join with Oriden', 'Become an ambassador']) assert.ok(!src.includes(old), `${f}: ${old}`)
  }
})

// Fit check at 360 px (2026-12-28): the header went 22 px past the screen and the board cut its job line short.
test('360 px: the header Sign in is an icon button on a phone, and the board never cuts a label', () => {
  const join = fs.readFileSync(new URL('../web/join.css', import.meta.url), 'utf8')
  const sg = fs.readFileSync(new URL('../web/signin.css', import.meta.url), 'utf8')
  assert.match(join, /\.j-top \.j-in \{ min-width: 44px; padding: 0; \}/)
  assert.match(renderJoin({ ...joinData(world().db, T0), activity: null }), /aria-label="Sign in"[^>]*>.*?<span class="j-wide">Sign in<\/span>/s)
  assert.ok(!/\.sg-board[^{]*\{[^}]*text-overflow: ellipsis/.test(sg), 'no cut labels on the board')
})

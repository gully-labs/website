// Signed in by Telegram (server/tgsession.mjs, owner 2026-12-29). A linked person is let in once per opening, from data
// the server checked; everything about money, wallets, people and settings still wants Oriden. No network.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import * as c from '../server/core.mjs'
import * as tg from '../server/telegram.mjs'
import { MAX_AGE_S, needsOriden } from '../server/tgsession.mjs'
import { createHash } from 'node:crypto'
import { createApp } from '../server/app.mjs'
import { all, one, openDb } from '../server/db.mjs'

const T0 = Date.parse('2026-12-29T18:00:00Z')
const TOKEN = '7012345678:AAH9-test_token_never_real_0123456789ab'
let q = 0
const signed = (id, { at = T0, token = TOKEN, ...more } = {}) => tg.signInitDataForTest({ query_id: `AAE${++q}`, user: JSON.stringify({ id, first_name: 'Ada', username: 'ada' }), auth_date: String(Math.floor(at / 1000)), ...more }, token)

async function world(fn) {
  const db = openDb()
  const owner = one(db, 'select * from members where id = ?', c.ensureOwner(db, T0, { sub: 'owner-sub' }))
  const add = (email, role) => {
    const m = c.invite(db, T0, owner, { email, role })
    return c.memberForSignIn(db, T0, { sub: `sub-${m.id}`, email, emailVerified: true, name: email.split('@')[0] })
  }
  const amb = add('amb@x.org', 'ambassador')
  const other = add('other@x.org', 'ambassador')
  tg.link(db, T0, amb, { id: '4242', username: 'ada' })
  tg.link(db, T0, owner, { id: '900', username: 'boss' })
  const clock = { t: T0 + 5000 }
  const app = createApp({ TEAM_BASE_URL: 'http://x', TEAM_OWNER_SUB: 'owner-sub', TEAM_HASH_SALT: 's', DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'tgs-')), TEAM_TG_BOT_TOKEN: TOKEN }, { db, now: () => clock.t, fetchImpl: async () => ({ ok: false, status: 500, json: async () => ({}) }) })
  await new Promise((ok) => app.server.listen(0, '127.0.0.1', ok))
  const base = `http://127.0.0.1:${app.server.address().port}`
  let ip = 0
  const signIn = async (initData, { cookie = '', head = { 'x-tg': '1' } } = {}) => {
    const r = await fetch(`${base}/api/tg/signin`, { method: 'POST', headers: { 'content-type': 'application/json', cookie, 'cf-connecting-ip': `10.0.0.${++ip}`, ...head }, body: JSON.stringify({ initData }) })
    return { status: r.status, body: await r.json(), set: r.headers.get('set-cookie') ?? '', cookie: (r.headers.get('set-cookie') ?? '').split(';')[0] }
  }
  const as = async (cookie) => {
    const get = async (p) => fetch(`${base}${p}`, { headers: { cookie }, redirect: 'manual' })
    const me = await (await get('/api/me')).json()
    const post = async (p, body = {}) => {
      const r = await fetch(`${base}${p}`, { method: 'POST', headers: { cookie, 'x-csrf': me.csrf ?? '', 'content-type': 'application/json' }, body: JSON.stringify(body) })
      return { status: r.status, body: await r.json().catch(() => null) }
    }
    return { me, get, post }
  }
  const strong = (m) => as(`__Host-team=${c.createSession(db, clock.t, m.id).token}`)
  try {
    await fn({ db, owner, amb, other, clock, base, signIn, as, strong })
  } finally {
    app.server.close()
  }
}

test('a linked person is in at once, as themselves; the same start data never works twice', () => world(async (w) => {
  const data = signed(4242)
  const r = await w.signIn(data)
  assert.equal(r.status, 200, JSON.stringify(r.body))
  assert.match(r.set, /^__Host-team=[\w-]{43}; Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=43200$/)
  const a = await w.as(r.cookie)
  assert.deepEqual([a.me.member.id, a.me.member.role, a.me.signIn], [w.amb.id, 'ambassador', 'telegram'])
  const twice = await w.signIn(data)
  assert.deepEqual([twice.status, twice.body.code, twice.set], [410, 'tg_used', ''])
  // the fields in another order are the same data
  const turned = new URLSearchParams([...new URLSearchParams(data)].reverse()).toString()
  assert.equal((await w.signIn(turned)).body.code, 'tg_used')
  // the page loaded again with its own session: it goes on, nothing new is made
  const n = all(w.db, 'select 1 from sessions').length
  const again = await w.signIn(data, { cookie: r.cookie })
  assert.deepEqual([again.status, again.body.kept, again.set], [200, true, ''])
  assert.equal(all(w.db, 'select 1 from sessions').length, n)
  assert.equal(all(w.db, "select 1 from audit where action = 'signin.telegram'").length, 1)
  assert.ok(!all(w.db, 'select hash from tg_used').some((x) => x.hash.length !== 64))
}))

test('refused: forged, another bot, old, from the future, a field twice, a stranger, somebody removed, a foreign page', () => world(async (w) => {
  const bad = async (d, code, status) => {
    const r = await w.signIn(d)
    assert.deepEqual([r.status, r.body.code, r.set], [status, code, ''], d.slice(0, 60))
  }
  await bad('', 'bad_init_data', 400)
  await bad(signed(4242).replace('4242', '900'), 'bad_init_data', 400)
  await bad(signed(4242, { token: '7012345678:AAH9-another_bot_token_0123456789abcd' }), 'bad_init_data', 400)
  await bad(signed(4242, { at: T0 + 3_600_000 }), 'bad_init_data', 400)
  await bad(`${signed(4242)}&user=%7B%22id%22%3A900%7D`, 'bad_init_data', 400)
  await bad(signed(4242, { at: w.clock.t - (MAX_AGE_S + 5) * 1000 }), 'tg_old', 410)
  await bad(signed(5555), 'not_linked', 404)
  assert.equal((await w.signIn(signed(4242), { head: {} })).status, 403, 'no header: a foreign page')
  assert.equal((await fetch(`${w.base}/api/tg/signin?initData=x`)).status, 403, 'never by a link')
  assert.equal((await w.signIn(signed(4242, { at: w.clock.t - (MAX_AGE_S - 5) * 1000 }))).status, 200)
  c.removeMember(w.db, w.clock.t, w.owner, w.amb.id)
  await bad(signed(4242), 'not_linked', 404)
  // invited again: the old Telegram link does not come back with them
  c.invite(w.db, w.clock.t, w.owner, { email: 'amb@x.org', role: 'staff' })
  c.memberForSignIn(w.db, w.clock.t, { sub: 'new-sub', email: 'amb@x.org', emailVerified: true, name: 'New' })
  await bad(signed(4242), 'not_linked', 404)
}))

test('daily work is open; money, wallets, people and settings want Oriden, for the owner too', () => world(async (w) => {
  const a = await w.as((await w.signIn(signed(4242))).cookie)
  const o = await w.as((await w.signIn(signed(900))).cookie)
  const task = c.createTask(w.db, T0, w.owner, { template: 'forum_post', product: 'routerhouse', title: 'One' })
  for (const p of ['/api/home', '/api/tasks', '/api/points', '/api/me/pay', '/api/learn', '/api/chat', '/api/tg']) assert.equal((await a.get(p)).status, 200, p)
  assert.equal((await a.post(`/api/tasks/${task.id}/assign`, { assigneeId: w.amb.id })).status, 200, 'take a task')
  assert.equal((await a.post(`/api/tasks/${task.id}/proof`, { url: 'https://example.com/p', note: 'x' })).status, 200, 'send proof')
  assert.equal((await a.post('/api/tg/alerts', { on: true })).status, 200)
  const held = async (s, how, p, body) => {
    const r = how === 'get' ? await s.get(p).then(async (x) => ({ status: x.status, body: await x.json().catch(() => null) })) : await s.post(p, body)
    assert.deepEqual([r.status, r.body?.code], [403, 'oriden_first'], `${how} ${p}`)
  }
  for (const p of ['/api/wallet', '/api/wallet/challenge', '/api/me/xhandle', '/api/tg/link']) await held(a, 'post', p)
  for (const p of ['/api/people', `/api/people/${w.amb.id}`, '/api/people/2/fixed', '/api/applications', '/api/payplans', '/api/payrun', '/api/payouts/state', '/api/pay/assets', '/api/runs', '/api/runs/1/safe.json', '/api/accounting', '/api/accounting.csv', '/api/register', '/api/settings', '/api/settings/live', '/api/audit', '/api/claims/rounds', '/api/refer', '/api/assignable', '/api/tg/group']) await held(o, 'get', p)
  for (const p of ['/api/refer', '/api/tg/group']) assert.equal((await a.get(p)).status, 200, `${p}: their own`)
  // every write the portal has, but the daily ones
  const src = fs.readFileSync(new URL('../server/app.mjs', import.meta.url), 'utf8')
  const writes = new Set([...src.slice(src.indexOf("if (req.method !== 'POST') return json(res, 405")).matchAll(/'(\/api\/[a-z/-]+)'/g)].map((m) => m[1]))
  for (const m of src.matchAll(/^      '((?:tasks|routines|listings|people|runs)\/[a-z]+)': /gm)) writes.add(`/api/${m[1].replace('/', '/7/')}`)
  const daily = new Set(['/api/tg/alerts', '/api/tg/unlink', '/api/tg/group/join', '/api/learn', '/api/practice', '/api/questions/ask', '/api/me/onboarding', '/api/texts/start', '/api/tasks/7/tick', '/api/listings/7/claim'])
  assert.ok(writes.size > 45, `only ${writes.size} writes found`)
  for (const p of writes) if (!daily.has(p) && !p.endsWith('/')) await held(o, 'post', p)
  for (const p of daily) assert.notEqual((await a.post(p === '/api/tg/unlink' ? '/api/tg/alerts' : p, {})).body?.code, 'oriden_first', p)
  await held(o, 'post', `/api/tasks/${task.id}/assign`, { assigneeId: w.other.id })
  // rights are still those of the person: Telegram opens nothing an ambassador could not open
  assert.equal((await a.get('/api/seo')).status, 403)
  // the same requests after an Oriden sign-in are answered as before
  const s = await w.strong(w.owner)
  assert.equal(s.me.signIn, 'oriden')
  for (const p of ['/api/people', '/api/settings', '/api/applications', '/api/audit']) assert.equal((await s.get(p)).status, 200, p)
}))

test('the way in ends with the link: unlinked, or another Telegram linked, and the old one is out', () => world(async (w) => {
  const cookie = (await w.signIn(signed(4242))).cookie
  const strong = await w.strong(w.amb)
  tg.link(w.db, w.clock.t, w.amb, { id: '777', username: 'ada2' }) // as the bot does (golink.mjs)
  assert.equal((await fetch(`${w.base}/api/me`, { headers: { cookie } })).status, 401, 'the old Telegram is out')
  assert.equal((await w.signIn(signed(4242))).body.code, 'not_linked')
  const next = (await w.signIn(signed(777))).cookie
  assert.equal((await (await w.as(next)).post('/api/tg/unlink')).status, 200)
  assert.equal((await fetch(`${w.base}/api/me`, { headers: { cookie: next } })).status, 401)
  assert.equal((await strong.get('/api/me')).status, 200, 'the Oriden session stays')
}))

test('two people on one phone: the Telegram that opens the page decides who is in, never the session left there', () => world(async (w) => {
  const first = (await w.signIn(signed(4242))).cookie
  const r = await w.signIn(signed(900), { cookie: first })
  assert.equal((await w.as(r.cookie)).me.member.role, 'owner')
  // a session made with Oriden keeps its rights when the same person's Telegram opens the page
  const s = `__Host-team=${c.createSession(w.db, w.clock.t, w.owner.id).token}`
  assert.deepEqual([(await w.signIn(signed(900), { cookie: s })).body.kept, (await w.as(s)).me.signIn], [true, 'oriden'])
}))

test('a page asked for while signed out opens after the sign-in; only pages of the portal', () => world(async (w) => {
  const at = async (p) => (await fetch(`${w.base}${p}`, { redirect: 'manual' })).headers
  assert.match((await at('/payouts')).get('set-cookie'), /^team_next=%2Fpayouts;/)
  for (const p of ['//evil', '//evil/', '/', '/robots', '/files/library/x']) assert.equal((await at(p)).get('set-cookie'), null, p)
  for (const [n, want] of [['/payouts', '%2Fpayouts'], ['/people/3', '%2Fpeople%2F3'], ['/tg', '%2Ftg'], ['//evil', null], ['https://evil.example', null], ['/auth/signout', null]]) {
    const c1 = (await at(`/auth/start?next=${encodeURIComponent(n)}`)).get('set-cookie')
    assert.equal(/team_next=([^;]+)/.exec(c1)?.[1] ?? null, want, n)
  }
}))

test('the page: one main button in every state, no "Soon", and the server decides', () => {
  const js = fs.readFileSync(new URL('../web/tg.js', import.meta.url), 'utf8')
  assert.doesNotMatch(js, /\bSoon\b/)
  for (const s of ['welcome', 'again', 'broken']) {
    const call = js.slice(js.indexOf(`show('${s}'`))
    assert.ok(js.includes(`show('${s}'`), s)
    assert.match(call.slice(0, call.indexOf('\n}') + 1 || 600), /action: /, s)
  }
  assert.doesNotMatch(js, /tg\/link/, 'linking is the bot\'s')
})

/* Every address app.mjs and chat-http.mjs answer to a signed-in person, sorted by hand. A new one fails here until
   somebody puts it on a list: open to a Telegram session (tgsession.mjs) or held back (below). */
const HELD_READS = ['/api/applications', '/api/assignable', '/api/payplans', '/api/claims/rounds', '/api/runs', '/api/runs/7', '/api/runs/7/safe.json', '/api/runs/preview', '/api/accounting', '/api/accounting.csv', '/api/register', '/api/people', '/api/people/7', '/api/people/7/fixed', '/api/payrun', '/api/payrun/7', '/api/pay/assets', '/api/payouts/state', '/api/settings', '/api/settings/live', '/api/audit']
const OPEN_READS = ['/api/me', '/api/me/pay', '/api/home', '/api/tasks', '/api/tasks/7', '/api/listings', '/api/listings/7/kit', '/api/texts', '/api/share', '/api/library', '/api/library/a', '/api/week', '/api/learn', '/api/routines', '/api/refer', '/api/points', '/api/questions', '/api/claims', '/api/tg', '/api/tg/group', '/api/qr', '/api/proof/7', '/api/seo', '/api/seo/report', '/api/announcements', '/api/chat', '/api/chat/stream', '/api/chat/changes', '/api/chat/choices', '/api/chat/rooms/7', '/api/chat/task/7', '/files/library/zips/a.zip', '/files/library/', '/kit/', '/sitemark/a', '/api/articles', '/api/articles/7', '/writingmark/a']
const HELD_CHAT = ['/api/announcements', '/api/announcements/7/delete']
const OPEN_CHAT = ['/api/chat/here', '/api/chat/choices', '/api/chat/direct', '/api/chat/rooms/7/send', '/api/chat/rooms/7/read', '/api/chat/rooms/7/mute', '/api/chat/task/7/send', '/api/chat/messages/7/edit', '/api/chat/messages/7/delete', '/api/announcements/7/read']

/** A route pattern of the source as one address: digits 7, a name "a", each choice of (x|y) on its own. */
function addresses(re) {
  let list = [re.replace(/^\^/, '').replace(/\$$/, '').replace(/\\([/.])/g, '$1').replace(/\(\[a-z0-9\.-\]\+\(\?:.*$/, 'a').replace(/\(\[a-z(?:0-9-)?\]\+\)/g, 'a')]
  list = list.flatMap((x) => (x.includes('(?:/(\\d+))?') ? [x.replace('(?:/(\\d+))?', ''), x.replace('(?:/(\\d+))?', '/7')] : [x]))
  return list.map((x) => x.replace(/\(\\d\+\)|\\d\+/g, '7'))
}
test('every route of the portal is sorted: open to a Telegram session, or held back', () => {
  const app = fs.readFileSync(new URL('../server/app.mjs', import.meta.url), 'utf8')
  const chat = fs.readFileSync(new URL('../server/chat-http.mjs', import.meta.url), 'utf8')
  const from = (s, a, z) => s.slice(s.indexOf(a), s.indexOf(z, s.indexOf(a)))
  const paths = (src) => new Set([
    ...[...src.matchAll(/'(\/(?:api|files|kit|sitemark)[a-z/.-]*)'(?::| \)| &&|\))/g)].map((m) => m[1]),
    ...[...src.matchAll(/= \/(\^.*?)\/i?\.(?:exec|test)\(p\)/g)].flatMap((m) => addresses(m[1])),
  ])
  const reads = new Set([...paths(from(app, 'if (held()) return', "if (req.method !== 'POST') return json(res, 405")), ...paths(from(chat, 'function get(', 'function post('))])
  reads.delete('/api/') // the plain 404 of the api
  const known = new Set([...HELD_READS, ...OPEN_READS])
  assert.ok(reads.size > 45, `only ${reads.size} reads found`)
  assert.deepEqual([...reads].filter((x) => !known.has(x)).sort(), [], 'new address: put it on a list')
  const sess = (role) => ({ via: 'telegram', member: { id: 1, role } })
  for (const p of HELD_READS) for (const r of ['owner', 'lead', 'ambassador']) assert.equal(needsOriden(sess(r), 'GET', p), true, `${r} ${p}`)
  for (const p of OPEN_READS) assert.equal(needsOriden(sess('ambassador'), 'GET', p === '/files/library/' ? '/files/library/a.png' : p), false, p)
  const said = new Set([...from(chat, 'function post(', 'return { get, post').matchAll(/what === '([a-z/]+)'/g)].map((m) => `/api/${m[1].replace(/\/([a-z]+)$/, '/7/$1')}`))
  for (const m of from(chat, 'function post(', 'return { get, post').matchAll(/p === '([^']+)'/g)) said.add(m[1])
  assert.deepEqual([...said].filter((x) => !HELD_CHAT.includes(x) && !OPEN_CHAT.includes(x)), [], 'new chat write: put it on a list')
  for (const p of HELD_CHAT) assert.equal(needsOriden(sess('owner'), 'POST', p), true, p)
  for (const p of OPEN_CHAT) assert.equal(needsOriden(sess('ambassador'), 'POST', p), false, p)
  // articles on other sites: a person's own steps are open, a lead's look and the accounts are held
  for (const x of ['tick', 'link']) assert.equal(needsOriden(sess('staff'), 'POST', `/api/articles/7/${x}`), false, x)
  for (const x of ['/api/articles/7/confirm', '/api/articles/team']) assert.equal(needsOriden(sess('owner'), 'POST', x), true, x)
  // anything nobody has named is held, reads and writes
  for (const how of ['GET', 'POST']) for (const p of ['/api/new', '/api/tasks/7/new', '/api/chat/new', '/api/me/new', '/files/other']) assert.equal(needsOriden(sess('ambassador'), how, p), true, `${how} ${p}`)
})

test('an older version put back finds no Telegram session, so it never gives one full rights', () => world(async (w) => {
  const r = await w.signIn(signed(900))
  const plain = createHash('sha256').update(r.cookie.split('=')[1]).digest('hex')
  assert.equal(one(w.db, 'select 1 from sessions where id = ?', plain), undefined, 'how the version before looks a session up')
  assert.equal(one(w.db, 'select via from sessions where id = ?', `tg:${plain}`).via, 'telegram')
  const a = await w.as(r.cookie)
  assert.equal((await fetch(`${w.base}/auth/signout`, { method: 'POST', headers: { cookie: r.cookie, 'x-csrf': a.me.csrf } })).status, 204)
  assert.equal(one(w.db, "select 1 from sessions where via = 'telegram'"), undefined, 'signing out ends it')
}))

test('no Telegram session sees the email of somebody without a name, whatever the list', () => world(async (w) => {
  const { db } = w
  db.prepare("update members set name = '' where id in (?, ?)").run(w.other.id, w.amb.id)
  const t1 = c.createTask(db, T0, w.owner, { template: 'forum_post', product: 'routerhouse', title: 'One', assigneeId: w.other.id })
  const strong = await w.strong(w.other)
  assert.equal((await strong.post('/api/questions/ask', { text: 'Where do I send the proof?', question: 'Where do I send the proof?' })).status, 200)
  db.prepare('update members set name = ? where id = ?').run('Other@X.org', w.other.id)
  assert.equal((await strong.post('/api/questions/ask', { text: 'And where do I see the answer?' })).status, 200)
  const room = (await (await strong.get('/api/chat')).json()).rooms.find((r) => r.kind === 'team')
  assert.equal((await strong.post(`/api/chat/rooms/${room.id}/send`, { text: 'Hello all', nonce: 'hello-all-1' })).status, 200)
  const lead = c.invite(db, T0, w.owner, { email: 'lead@x.org', name: 'Lead', role: 'lead' })
  c.memberForSignIn(db, T0, { sub: 'sub-lead', email: 'lead@x.org', emailVerified: true, name: 'Lead' })
  tg.link(db, T0, lead, { id: '901', username: 'lead' })
  const label = `Member without a name (${String(w.other.id).padStart(3, '0')})`
  // also when the email was saved as the name, whatever its letters
  for (const saved of ['', 'other@x.org', ' Other@X.org']) for (const who of [900, 901, 4242]) {
    db.prepare('update members set name = ? where id = ?').run(saved, w.other.id)
    w.clock.t += 1000
    const s = await w.as((await w.signIn(signed(who, { at: w.clock.t }))).cookie)
    let seen = ''
    for (const p of ['/api/me', '/api/home', '/api/tasks', '/api/tasks?scope=all', `/api/tasks/${t1.id}`, '/api/questions', '/api/week', '/api/points', '/api/chat', `/api/chat/rooms/${room.id}`, '/api/listings', '/api/claims', '/api/routines', '/api/seo', '/api/announcements']) {
      const body = await (await s.get(p)).text()
      const own = one(db, 'select email from members where tg_user_id = ?', String(who)).email
      assert.deepEqual((body.match(/[a-z0-9.]+@x\.org/gi) ?? []).filter((x) => x !== own), [], `${who} ${p}`)
      seen += body
    }
    if (who !== 4242) assert.ok(seen.includes(label), `${who} sees the short id`)
  }
  assert.deepEqual(all(db, 'select * from tg_outbox').filter((x) => /@x\.org/i.test(JSON.stringify(x))), [], 'nor does an alert in the chat')
  // after an Oriden sign-in the owner sees it as before
  assert.match(await (await (await w.strong(w.owner)).get('/api/questions')).text(), /other@x\.org/i)
}))

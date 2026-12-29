// The team portal in Telegram (owner "2 yes", 2026-12-21): initData checked on the server, linking, alerts collected
// once per member and event, sending through the Bot API, the Mini App page and its sign-in. No network.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import * as c from '../server/core.mjs'
import * as tg from '../server/telegram.mjs'
import { createApp } from '../server/app.mjs'
import { all, one, openDb } from '../server/db.mjs'

const H = 3_600_000
const D = 24 * H
const T0 = Date.parse('2026-12-21T18:00:00Z')
const TOKEN = '7012345678:AAH9-test_token_never_real_0123456789ab'
const signed = (user, at = T0, token = TOKEN) => tg.signInitDataForTest({ query_id: 'AAE1', user: JSON.stringify(user), auth_date: String(Math.floor(at / 1000)) }, token)

function world() {
  const db = openDb()
  const get = (id) => one(db, 'select * from members where id = ?', id)
  const owner = get(c.ensureOwner(db, T0 - 60 * D, { sub: 'owner-sub' }))
  const add = (email, role) => {
    const m = c.invite(db, T0 - 60 * D, owner, { email, role })
    return c.memberForSignIn(db, T0 - 60 * D, { sub: `sub-${m.id}`, email, emailVerified: true, name: email.split('@')[0] })
  }
  return { db, owner, get, emp: add('emp@x.org', 'staff'), amb: add('amb@x.org', 'ambassador') }
}

test('initData: Telegram HMAC checked on the server; tampered, foreign, old or unsigned data refused', () => {
  const raw = signed({ id: 4242, username: 'amb_tg', first_name: 'Amb' })
  const ok = tg.checkInitData(raw, TOKEN, { now: T0 + 60_000 })
  assert.deepEqual(ok, { ok: true, user: { id: '4242', username: 'amb_tg', firstName: 'Amb' }, authDate: Math.floor(T0 / 1000) })
  assert.match(tg.checkInitData(raw.replace('amb_tg', 'owner_tg'), TOKEN, { now: T0 }).why, /did not come from/)
  assert.match(tg.checkInitData(signed({ id: 1 }, T0, '7012345678:AAH9-another_bot_token_0123456789abcd'), TOKEN, { now: T0 }).why, /did not come from/)
  assert.match(tg.checkInitData(raw, TOKEN, { now: T0 + 2 * D }).why, /old/)
  assert.match(tg.checkInitData(raw.replace(/hash=[0-9a-f]+/, ''), TOKEN, { now: T0 }).why, /not signed/)
  assert.match(tg.checkInitData(raw, '', { now: T0 }).why, /not connected/)
  assert.match(tg.checkInitData('', TOKEN).why, /Open this page from @GullyLabsBot/)
  assert.match(tg.checkInitData(signed({ id: -5 }), TOKEN, { now: T0 }).why, /who you are/)
})

test('link, alerts collected once per member and event, alerts off, sending with blocked chats', async () => {
  const w = world()
  // cursors start now: nothing from before is sent
  w.db.prepare("insert into points (ts, member_id, kind, ref, points) values (?,?,'signup','signup:old',5)").run(T0 - D, w.amb.id)
  assert.equal(tg.collect(w.db, T0), 0)
  tg.link(w.db, T0, w.amb, { id: '4242', username: 'amb_tg' })
  tg.link(w.db, T0, w.emp, { id: '5151', username: 'emp_tg' })
  assert.throws(() => tg.link(w.db, T0, w.emp, { id: '4242', username: 'x' }), (e) => e.code === 'tg_taken')
  // a task approved with points, a sign-up's points, a pay run with two lines, a paid line
  const t = c.createTask(w.db, T0 + H, w.owner, { template: 'data_entry', product: 'routerhouse', title: 'Rows', assigneeId: w.amb.id })
  c.submitProof(w.db, T0 + H, w.get(w.amb.id), t.id, { url: 'https://docs.google.com/sheet/2', note: 'x' })
  c.decideTask(w.db, T0 + 2 * H, w.owner, t.id, { approve: true })
  w.db.prepare("insert into points (ts, member_id, kind, ref, points) values (?,?,'signup','signup:new',7)").run(T0 + 2 * H, w.amb.id)
  const bid = Number(w.db.prepare("insert into batches (month, created_at, created_by, status, total_cents, safe, file_json) values ('2026-12', ?, ?, 'ready', 30000, '0x1', '')").run(T0 + 2 * H, w.owner.id).lastInsertRowid)
  for (const [m, cents] of [[w.amb, 10000], [w.emp, 20000]]) w.db.prepare("insert into payouts (member_id, batch_id, kind, cents, wallet, status, created_at) values (?,?,'fixed',?,'0x2','ready',?)").run(m.id, bid, cents, T0 + 2 * H)
  w.db.prepare("update payouts set status = 'paid', paid_at = ?, tx_hash = '0xab' where member_id = ?").run(T0 + 3 * H, w.emp.id)
  const n = tg.collect(w.db, T0 + 4 * H)
  const rows = all(w.db, 'select member_id, kind, text, link from tg_outbox order by id')
  assert.equal(n, rows.length)
  const amb = rows.filter((r) => r.member_id === w.amb.id).map((r) => r.kind)
  assert.deepEqual(amb.sort(), ['points', 'run', 'task'])
  assert.match(rows.find((r) => r.kind === 'task').text, /^Task approved: Rows\./)
  assert.match(rows.find((r) => r.kind === 'points').text, /\+7 points for a verified sign-up/)
  assert.deepEqual(rows.filter((r) => r.member_id === w.emp.id).map((r) => r.kind).sort(), ['paid', 'run'])
  assert.equal(rows.filter((r) => r.member_id === w.owner.id).length, 0, 'the owner has not linked Telegram: nothing queued')
  assert.equal(tg.collect(w.db, T0 + 5 * H), 0, 'nothing twice')
  // alerts off: nothing new for that member
  tg.setAlerts(w.db, w.amb, false)
  w.db.prepare("insert into points (ts, member_id, kind, ref, points) values (?,?,'signup','signup:new2',3)").run(T0 + 5 * H, w.amb.id)
  assert.equal(tg.collect(w.db, T0 + 6 * H), 0)
  // claim open: the member whose signed wallet is in an open round
  w.db.prepare("update members set payout_wallet = '0x00000000000000000000000000000000000000c1' where id = ?").run(w.emp.id)
  w.db.prepare("insert into claim_rounds (chain_id, contract, round_id, token, symbol, decimals, root, total, start_at, end_at, label, lines, tree, created_at, created_by) values (8453, '0xc0', 1, '0x0', 'ETH', 18, '0x1', '1', 0, ?, 'Dec', 1, ?, 0, 1)").run(Math.floor(T0 / 1000) + 8 * 86400, JSON.stringify({ claims: [{ index: 0, account: '0x00000000000000000000000000000000000000C1', amount: '1', proof: [] }] }))
  const rounds = { contract: '0xc0', rounds: [{ roundId: 1, label: 'Dec', state: 'open', end: Math.floor(T0 / 1000) + 8 * 86400 }] }
  assert.equal(tg.collectClaims(w.db, T0 + 6 * H, rounds), 1)
  assert.equal(tg.collectClaims(w.db, T0 + 6 * H, rounds), 0, 'once')
  assert.equal(tg.collectClaims(w.db, T0 + 6 * H, { ...rounds, rounds: [{ ...rounds.rounds[0], state: 'waiting' }] }), 0)

  // sending: one chat works, one blocked the bot; no token = nothing sent
  assert.deepEqual(await tg.send(w.db, T0, '', 'https://team.test'), { sent: 0, failed: 0, connected: false })
  const seen = []
  const fetchImpl = async (u, o) => {
    const b = JSON.parse(o.body)
    seen.push({ u, b })
    return b.chat_id === '5151' ? { ok: true, status: 200, json: async () => ({ ok: true }) } : { ok: false, status: 403, json: async () => ({ ok: false }) }
  }
  const out = await tg.send(w.db, T0 + 7 * H, TOKEN, 'https://team.test', fetchImpl)
  assert.equal(out.sent, 3)
  assert.equal(out.failed, 3)
  assert.ok(seen.every((s) => s.u === `https://api.telegram.org/bot${TOKEN}/sendMessage`))
  assert.equal(seen.find((s) => s.b.chat_id === '5151').b.reply_markup.inline_keyboard[0][0].web_app.url.startsWith('https://team.test/'), true)
  assert.match(tg.view(w.db, w.amb.id).recent[0].error, /Start @GullyLabsBot/)
  assert.equal((await tg.send(w.db, T0 + 8 * H, TOKEN, 'https://team.test', fetchImpl)).sent, 0, 'sent rows are not sent again')
  tg.unlink(w.db, T0, w.amb)
  assert.equal(tg.view(w.db, w.amb.id).linked, false)
})

test('bot token: write-only file wins over env, format checked, never sent back', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tg-'))
  assert.equal(tg.botToken(dir, {}), '')
  assert.equal(tg.botToken(dir, { TEAM_TG_BOT_TOKEN: TOKEN }), TOKEN)
  assert.throws(() => tg.saveBotToken(dir, 'not-a-token', {}), (e) => e.code === 'bad_key')
  assert.equal(tg.saveBotToken(dir, TOKEN, {}), true)
  assert.equal(tg.botToken(dir, { TEAM_TG_BOT_TOKEN: 'x' }), TOKEN)
  assert.equal(tg.saveBotToken(dir, '', {}), false)
})

/** Runs the real web/tg.js against the test server, with just enough of a page around it. -> what it asked and drew */
async function openTgPage(address, cookie) {
  const web = (f) => fs.readFileSync(new URL(`../web/${f}`, import.meta.url), 'utf8').replace(/^import .*$/gm, '').replace(/^export /gm, '')
  const src = `${web('tgbridge.js')}\n${web('tg.js')}`
  const at = new URL(address)
  const store = new Map()
  const root = { innerHTML: '<p>', dataset: {}, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] }
  const asked = []
  let busy = 0
  const fetchHere = async (p, o = {}) => {
    asked.push(`${o.method ?? 'GET'} ${p}`)
    busy++
    try {
      return await fetch(new URL(p, at), { ...o, headers: { ...o.headers, cookie } })
    } finally {
      setTimeout(() => busy--, 50)
    }
  }
  const win = { external: {}, addEventListener() {} }
  win.parent = win
  const scope = {
    ICONS: { 'circle-help': [] }, createElement: () => ({ setAttribute() {}, outerHTML: '' }), signInIcon: () => '', header() {}, MutationObserver: class { observe() {} }, getComputedStyle: () => ({ getPropertyValue: () => '' }),
    document: { getElementById: () => root, addEventListener() {}, documentElement: { dataset: {} } }, window: win, location: { hash: at.hash, search: at.search, pathname: at.pathname, origin: at.origin, replace() {} },
    history: { replaceState() {} }, sessionStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) }, fetch: fetchHere,
  }
  new Function(...Object.keys(scope), src)(...Object.values(scope))
  do await new Promise((ok) => setTimeout(ok, 30))
  while (busy)
  return { asked, html: root.innerHTML }
}

test('HTTP: /tg is public and framed by nobody; nothing is linked from here, also not for a tab from before', async () => {
  const w = world()
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tgapp-'))
  const app = createApp({ TEAM_BASE_URL: 'http://x', TEAM_OWNER_SUB: 'owner-sub', TEAM_HASH_SALT: 's', DATA_DIR: dir, TEAM_TG_BOT_TOKEN: TOKEN }, { db: w.db, now: () => T0 + 60_000, fetchImpl: async () => ({ ok: false, status: 500, json: async () => ({}) }) })
  await new Promise((ok) => app.server.listen(0, '127.0.0.1', ok))
  const base = `http://127.0.0.1:${app.server.address().port}`
  try {
    const page = await fetch(`${base}/tg`)
    assert.equal(page.status, 200)
    assert.match(page.headers.get('content-security-policy'), /frame-ancestors 'none'/)
    assert.match(await page.text(), /src="\/tg\.js"/)
    assert.equal((await fetch(`${base}/tg.js`)).status, 200)
    assert.equal((await fetch(`${base}/api/tg`)).status, 401, 'signed out: no data')
    const s = c.createSession(w.db, T0, w.amb.id)
    const call = async (p, body, csrf = s.csrf) => {
      const r = await fetch(`${base}${p}`, { method: body ? 'POST' : 'GET', headers: { cookie: `__Host-team=${s.token}`, 'x-csrf': csrf, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
      return { status: r.status, body: await r.json() }
    }
    assert.deepEqual((await call('/api/tg')).body.bot, true)
    const start = signed({ id: 777, username: 'amb_tg' })
    assert.equal((await call('/api/tg/link', { initData: start }, 'wrong')).status, 403, 'CSRF')
    const old = await call('/api/tg/link', { initData: start })
    assert.deepEqual([old.status, old.body.code], [410, 'link_in_bot'])
    assert.match(old.body.message, /open @GullyLabsBot and press Start/)
    // the page itself, with somebody's signed start data in the address, opened where a member is signed in
    const seen = await openTgPage(`${base}/tg#tgWebAppData=${encodeURIComponent(start)}`, `__Host-team=${s.token}`)
    assert.deepEqual(seen.asked, ['GET /api/me', 'GET /api/tg'], 'the page only reads')
    assert.match(seen.html, /Not linked yet\. Open the bot and press Start/)
    assert.equal(one(w.db, 'select tg_user_id from members where id = ?', w.amb.id).tg_user_id, null)
    assert.equal(Number(one(w.db, "select count(*) n from audit where action = 'tg.link'").n), 0)
    assert.equal((await call('/api/tg/alerts', { on: false })).body.alerts, false)
    assert.equal((await call('/api/settings/tg-key', { key: TOKEN })).status, 403, 'only the owner sets the token')
    assert.equal((await app.alerts()).connected, true)
  } finally {
    app.server.close()
  }
})

/* ------------------------------------------- announcements on Telegram, 2026-12-26 --- */

test('the shared bot: the portal only reads its name and writes to linked members; nothing is set for the whole bot', () => {
  const dir = new URL('../server/', import.meta.url)
  const used = new Set()
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.mjs'))) {
    const src = fs.readFileSync(new URL(f, dir), 'utf8')
    for (const m of src.matchAll(/(?:api\.telegram\.org\/[^`'"\s]*?|\$\{api\})\/([A-Za-z]+)[`'"]/g)) used.add(m[1])
    assert.doesNotMatch(src.replace(/\/\/.*$/gm, ''), /getUpdates|setWebhook|deleteWebhook|setMyDescription|logOut/, f)
  }
  assert.deepEqual([...used].sort(), [...tg.ALLOWED].sort())
})

test('the portal in Telegram without a BotFather app: no direct link is left, and each linked chat gets its own menu button', async () => {
  for (const d of ['../server/', '../web/']) {
    const dir = new URL(d, import.meta.url)
    for (const f of fs.readdirSync(dir).filter((x) => /\.(mjs|js|html)$/.test(x))) assert.doesNotMatch(fs.readFileSync(new URL(f, dir), 'utf8'), /GullyLabsBot\/team|\/newapp/, f)
  }
  const w = world()
  const calls = []
  let ok = true
  const fetchImpl = async (url, o) => (calls.push({ m: String(url).split('/').at(-1), b: JSON.parse(o.body) }), { ok, status: ok ? 200 : 400, json: async () => ({ ok }) })
  const sync = (at) => tg.syncMenus(w.db, at, TOKEN, 'https://team.gullylabs.xyz', fetchImpl)
  assert.deepEqual(await sync(T0), { set: 0, reset: 0 })
  tg.link(w.db, T0, w.amb, { id: '4242', username: 'amb_tg' })
  ok = false
  await sync(T0)
  await sync(T0 + 60_000)
  assert.equal(calls.length, 1, 'a refusal waits an hour')
  ok = true
  assert.deepEqual(await sync(T0 + 3_600_000), { set: 1, reset: 0 })
  assert.deepEqual(calls.at(-2), { m: 'setChatMenuButton', b: { chat_id: 4242, menu_button: { type: 'web_app', text: 'Team portal', web_app: { url: 'https://team.gullylabs.xyz/tg' } } } })
  assert.equal(calls.at(-1).m, 'setMyCommands')
  assert.deepEqual(calls.at(-1).b.scope, { type: 'chat', chat_id: 4242 })
  assert.deepEqual(calls.at(-1).b.commands.map((c) => c.command), ['start', 'portal', 'tasks', 'proof', 'pay', 'invite', 'tutorial', 'products', 'status', 'gap', 'ask', 'alerts', 'contact', 'help', 'stop'])
  assert.deepEqual(await sync(T0 + 3_700_000), { set: 0, reset: 0 }, 'set once')
  tg.unlink(w.db, T0, w.amb)
  assert.deepEqual(await sync(T0 + 3_800_000), { set: 0, reset: 1 })
  assert.deepEqual(calls.slice(-2), [{ m: 'setChatMenuButton', b: { chat_id: 4242, menu_button: { type: 'default' } } }, { m: 'deleteMyCommands', b: { scope: { type: 'chat', chat_id: 4242 } } }])
  assert.ok(calls.every((c) => Number.isInteger(c.b.chat_id ?? c.b.scope?.chat_id)), 'never for the whole bot')
})

test('announcement to roles, also on Telegram: only those people, whole words, no copy without a bot', async () => {
  const chat = await import('../server/chat.mjs')
  const w = world()
  tg.link(w.db, T0, w.amb, { id: '4242', username: 'amb_tg' })
  tg.link(w.db, T0, w.emp, { id: '5151', username: 'emp_tg' })
  const f = { title: 'Call at 9', text: 'Same link as always.', roles: ['ambassador'], telegram: true }
  assert.throws(() => chat.announce(w.db, T0, w.owner, f), (e) => e.code === 'tg_not_connected')
  assert.equal(all(w.db, 'select 1 from announcements').length, 0, 'refused means nothing was written')
  assert.throws(() => chat.announce(w.db, T0, w.owner, { ...f, roles: ['boss'] }, { bot: true }), (e) => e.code === 'bad_roles')
  assert.throws(() => chat.announce(w.db, T0, w.owner, { ...f, roles: [] }, { bot: true }), (e) => e.code === 'bad_roles')
  assert.throws(() => chat.announce(w.db, T0, w.owner, { ...f, roles: ['seo'] }, { bot: true }), (e) => e.code === 'nobody')
  assert.throws(() => chat.announce(w.db, T0, w.amb, f, { bot: true }), (e) => e.code === 'forbidden')
  chat.here(w.db, T0, w.amb) // has the portal open: still gets it
  const a = chat.announce(w.db, T0, w.owner, f, { bot: true })
  assert.deepEqual(a.telegram, { total: 1, sent: 0, failed: 0 })
  const rows = all(w.db, 'select member_id, kind, text, link from tg_outbox')
  assert.deepEqual(rows.map((r) => [r.member_id, r.kind, r.link]), [[w.amb.id, 'news', '/announcements']])
  assert.match(rows[0].text, /^Call at 9\n\nSame link as always\.\n\n[\s\S]*Answer in the team portal: nobody reads what you write to this bot\.$/)
  // the page: only the people it is for, and the owner
  assert.equal(chat.news(w.db, w.get(w.emp.id)).list.length, 0)
  assert.equal(chat.homeNews(w.db, w.get(w.emp.id)).length, 0)
  assert.throws(() => chat.readNews(w.db, T0, w.get(w.emp.id), a.id), (e) => e.status === 404)
  assert.equal(chat.news(w.db, w.get(w.amb.id)).list.length, 1)
  assert.equal(chat.news(w.db, w.get(w.amb.id)).reach, undefined, 'counts are for writers')
  chat.trimAlerts(w.db, T0 + 2 * H)
  let n = 0
  const ok = async () => (n++, { ok: true, status: 200, json: async () => ({ ok: true }) })
  assert.equal((await tg.send(w.db, T0 + 2 * H, TOKEN, 'https://team.test', ok)).sent, 1, 'a late minute does not drop it')
  assert.deepEqual(chat.news(w.db, w.owner, { bot: true }).list[0].telegram, { total: 1, sent: 1, failed: 0 })
  assert.equal(n, 1)
  // the longest announcement still fits one Telegram message
  assert.ok(chat.telegramText('N'.repeat(60), 'T'.repeat(120), 'x'.repeat(4000)).length <= 4000)
  // switched off by the person, or all alerts off: not sent
  chat.setChoices(w.db, w.get(w.amb.id), { alerts: { chat_news: false } })
  assert.equal(chat.announce(w.db, T0 + 3 * H, w.owner, f, { bot: true }).telegram.total, 0)
  const reach = chat.news(w.db, w.owner, { bot: true }).reach
  assert.deepEqual(reach, [{ role: 'staff', people: 1, telegram: 1 }, { role: 'ambassador', people: 1, telegram: 0 }])
  // deleted before it went out: not sent any more
  const b = chat.announce(w.db, T0 + 4 * H, w.owner, { ...f, roles: null }, { bot: true })
  assert.equal(b.telegram.total, 1)
  chat.removeNews(w.db, T0 + 4 * H, w.owner, b.id)
  assert.equal(all(w.db, "select 1 from tg_outbox where kind = 'news' and sent_at is null").length, 0)
})

// Owner 2026-12-28: Settings tells him every step in plain words, and the list stays after the token is saved
// (it used to vanish, taking the "make the bot's app" and group steps with it).
test('Settings: the four Telegram steps stay on the page, with the group and the commands', async () => {
  const fs = await import('node:fs')
  const js = fs.readFileSync(new URL('../web/app.js', import.meta.url), 'utf8')
  const ol = /const tgSteps = [\s\S]*?\n}\n/.exec(js)?.[0] ?? ''
  assert.equal((ol.match(/^    row\(/gm) ?? []).length, 4)
  for (const w of ['Save the bot token', 'Do not press Revoke', 'Link your own Telegram', 'Open the team group', 'Get code', 'Send the link to the team', 'linked.']) assert.ok(ol.includes(w), w)
  assert.match(js, /\$\{tgSteps\(c, telegram\)\}/)
  assert.ok(!/\$\{c\.telegram \? '' : `<ol class="todo"/.test(js), 'the list is not hidden once the token is saved')
})

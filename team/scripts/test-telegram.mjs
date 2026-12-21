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

test('HTTP: /tg is public and framed by nobody; linking needs a session, the CSRF token and signed initData', async () => {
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
    assert.equal((await call('/api/tg/link', { initData: signed({ id: 777, username: 'amb_tg' }) }, 'wrong')).status, 403, 'CSRF')
    assert.equal((await call('/api/tg/link', { initData: signed({ id: 777, username: 'amb_tg' }).replace('777', '778') })).status, 400)
    const ok = await call('/api/tg/link', { initData: signed({ id: 777, username: 'amb_tg' }) })
    assert.equal(ok.status, 200, JSON.stringify(ok.body))
    assert.deepEqual([ok.body.linked, ok.body.username], [true, 'amb_tg'])
    assert.equal(one(w.db, 'select tg_user_id from members where id = ?', w.amb.id).tg_user_id, '777')
    assert.equal((await call('/api/tg/alerts', { on: false })).body.alerts, false)
    assert.equal((await call('/api/settings/tg-key', { key: TOKEN })).status, 403, 'only the owner sets the token')
    assert.equal((await app.alerts()).connected, true)
  } finally {
    app.server.close()
  }
})

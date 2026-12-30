// @GullyLabsBot and the public chat t.me/GullyLabsChat (server/public-chat/own.mjs): it watches until it is handed the chat, takes it only with
// its rights confirmed, keeps every record, stops when a right is gone, and gives the chat back in one step. Fake Telegram; nothing is sent.
//   node --test scripts/test-public-chat.mjs
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { after, test } from 'node:test'
import { tempDir } from './_temp-dir.mjs'
import { BROKEN_MS, createPublicChat, GAP_MS, GONE_MS, HANDS_MS, PART_MS, SETTLE_MS, signGuard } from '../server/public-chat/own.mjs'
import { Card, createTgGroup } from '../server/public-chat/lib/tg-group.mjs'

const GROUP = -1001234567890
const TOKEN = '7012345678:AAH9-test_token_never_real_0123456789ab'
const FOUR = { status: 'administrator', can_pin_messages: true, can_delete_messages: true, can_restrict_members: true, can_invite_users: true }
const CHAT = { id: GROUP, type: 'supergroup', join_by_request: true, join_to_send_messages: true, title: 'Gully Labs', username: 'GullyLabsChat', description: Card.DESCRIPTION, photo: {}, linked_chat_id: -1009999999999, permissions: {} }
const WRITES = /^(send|edit|delete|pin|unpin|set|restrict|ban|approve|decline|create)/
const wait = async () => undefined

// the hub's own webhook against a fake Telegram on this machine
const seen = []
const fake = http.createServer((req, res) => {
  let b = ''
  req.on('data', (c) => (b += c))
  req.on('end', () => {
    const method = req.url.split('/').pop()
    let p = {}
    try {
      p = JSON.parse(b)
    } catch {
      /* an upload */
    }
    seen.push({ method, p })
    const result = method === 'getMe' ? { id: 7012345678, username: 'GullyLabsBot' } : method === 'getChat' ? CHAT : method === 'getChatMember' ? { ...(p.user_id === 7012345678 ? FOUR : { status: 'member' }), user: { id: p.user_id } } : method === 'getChatAdministrators' ? [] : { message_id: seen.length }
    res.end(JSON.stringify({ ok: true, result }))
  })
})
await new Promise((ok) => fake.listen(0, '127.0.0.1', ok))
Object.assign(process.env, { DATA_DIR: tempDir('publicchat-hub-'), TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_API: `http://127.0.0.1:${fake.address().port}`, TEAM_PORTAL_URL: 'off' })
const tg = await import('../server/telegram.mjs')
const hub = http.createServer((req, res) => tg.handleTelegramWebhook(req, res, new URL(req.url, 'http://x')))
await new Promise((ok) => hub.listen(0, '127.0.0.1', ok))
after(() => (fake.close(), hub.close()))
const base = `http://127.0.0.1:${hub.address().port}/api/telegram`
let uid = 1
const hook = (u) => fetch(`${base}/${tg.webhookPathFor(TOKEN)}`, { method: 'POST', headers: { 'x-telegram-bot-api-secret-token': tg.webhookSecretFor(TOKEN) }, body: JSON.stringify({ update_id: (uid += 1), ...u }) })
const guardCall = (body, { ts = String(Date.now()), sig = null, raw = JSON.stringify(body) } = {}) => fetch(`${base}/chat-guard`, { method: 'POST', headers: { 'x-gully-ts': ts, 'x-gully-sig': sig ?? signGuard(TOKEN, ts, raw) }, body: raw })

function rig({ file = path.join(tempDir('publicchat-'), 'public-chat.json'), t0 = Date.parse('2026-12-28T20:00:00Z') } = {}) {
  let t = t0
  let mid = 1000
  const calls = []
  const alerts = []
  const tele = { me: { ...FOUR }, chat: { ...CHAT }, net: false }
  const api = {
    async call(method, params = {}) {
      calls.push({ method, params })
      if (method === 'getChatMember') return { status: params.user_id === 999 ? 'administrator' : 'member' }
      return /^send/.test(method) ? { message_id: (mid += 1) } : true
    },
    upload: (method, f, k) => api.call(method, { ...f, [k]: 'file' }),
    async read(method) {
      if (tele.err) return { ok: false, description: tele.err }
      if (tele.net) return { ok: false, net: true, description: 'Telegram did not answer' }
      if (method === 'getChat') return { ok: true, result: tele.chat }
      if (method === 'getMe') return { ok: true, result: { id: 78, username: 'GullyLabsBot' } }
      if (method === 'getChatMember') return { ok: true, result: tele.me }
      if (method === 'getChatAdministrators') return { ok: true, result: [{ status: 'creator', user: { id: 999 } }, { ...FOUR, user: { id: 42, is_bot: true, username: 'routerhousebot' } }] }
      return { ok: false }
    },
  }
  const make = () => createPublicChat({ file, token: () => TOKEN, api, now: () => t, log: () => undefined, alert: async (x) => void alerts.push(x), wait, pace: 0, later: () => undefined })
  const pc = make()
  return { pc, make, api, file, calls, alerts, tele, now: () => t, pass: (ms) => (t += ms), writes: () => calls.filter((c) => WRITES.test(c.method) && c.method !== 'setMyCommands'), disk: () => JSON.parse(fs.readFileSync(file, 'utf8')) }
}
let id = 500
const chat = { id: GROUP, type: 'supergroup', username: 'GullyLabsChat' }
const say = (text, from = { id: 5100, first_name: 'Bo' }, x = {}) => ({ message: { message_id: (id += 1), chat, from, text, ...x } })
const asks = (uid) => ({ chat_join_request: { chat, from: { id: uid, first_name: 'Ana' }, user_chat_id: uid } })
const priv = (text, uid = 7001) => ({ message: { message_id: 1, chat: { id: uid, type: 'private' }, from: { id: uid }, text } })
const press = (data, uid = 7001) => ({ callback_query: { id: 'q', data, from: { id: uid }, message: { message_id: 3, chat: { id: uid, type: 'private' } } } })
const SCAM = 'Claim your reward at https://gully-drop.example'
const records = (h, state = {}) => ({ v: 1, at: h.now(), from: 'routerhousebot', chatId: GROUP, welcome: 77, state: { join: {}, newbies: {}, strikes: {}, people: {}, questions: [], ...state } })
const guarding = async (state) => {
  const h = rig()
  await h.pc.tick()
  await h.pc.take(records(h, state))
  h.steps = [...h.calls]
  h.calls.length = 0
  h.alerts.length = 0
  return h
}

test('from the first minute it only watches: writes down what it would do, changes nothing, writes to nobody', async () => {
  const h = rig()
  await h.pc.tick()
  assert.equal(h.pc.setting().guard, 'routerhousebot')
  for (const u of [asks(7001), say(SCAM), say('DM me now'), say('/help@routerhousebot'), say('/report', undefined, { reply_to_message: { message_id: 3 } }), { edited_message: say('see tendrahq.com').message }]) assert.equal(await h.pc.handle(u), true)
  h.pass(11 * 60_000)
  await h.pc.tick()
  assert.deepEqual(h.writes(), [])
  assert.equal(h.alerts.length, 0)
  const w = h.pc.view().watch.n
  assert.ok(w['Message removed: link to a fake copy of our site'] || w['Message removed: scam words with a link'])
  assert.ok(w['message to a person'] >= 1)
  assert.equal(h.pc.setting().acting, false)
  await assert.rejects(h.pc.release(), /guards already/)
})

test('only the public chat and its join check are taken from the rest of the bot', async () => {
  const h = rig()
  await h.pc.tick()
  const team = { id: -100777, type: 'supergroup' }
  for (const u of [{ chat_join_request: { chat: team, from: { id: 1 } } }, { chat_member: { chat: team, new_chat_member: { user: { id: 1 } } } }, { message: { ...say('/help').message, chat: team } }, priv('/start'), priv('/start join-us'), priv('/start gl-nothing-here'), priv('/start portal'), priv('hello'), press('m'), press('tm:home'), { inline_query: { id: '1' } }, { update_id: 1 }]) assert.equal(await h.pc.handle(u), false, JSON.stringify(u).slice(0, 80))
  for (const u of [priv('/start join'), priv('/join'), priv('/start gl-p-tendra'), press('gl:p'), press('jg:1'), { chat_member: { chat: { id: GROUP }, new_chat_member: { status: 'member', user: { id: 5 } } } }]) assert.equal(await h.pc.handle(u), true)
  // while the other bot guards, the check is there
  assert.match(h.calls.find((c) => c.method === 'sendMessage').params.text, /The check is with @routerhousebot now/)
})

test('it takes the chat only with all four rights confirmed by Telegram at that moment, and the right settings of the chat', async () => {
  for (const [me, re] of [[{ status: 'member' }, /not an admin/], [{ ...FOUR, can_delete_messages: false }, /Delete messages/], [{ ...FOUR, can_restrict_members: false }, /Ban users/], [{ ...FOUR, can_invite_users: false }, /Invite users via link/], [{ ...FOUR, can_pin_messages: false }, /Pin messages/]]) {
    const h = rig()
    await h.pc.tick()
    h.tele.me = me
    assert.match((await h.pc.ready()).blockers.join(), re)
    await assert.rejects(h.pc.take(records(h)), re)
    assert.equal(h.pc.setting().guard, 'routerhousebot')
    assert.deepEqual(h.writes(), [])
  }
  const h = rig()
  await h.pc.tick()
  h.tele.net = true
  await assert.rejects(h.pc.take(records(h)), /did not answer/)
  h.tele.net = false
  h.tele.chat = { ...CHAT, join_by_request: false }
  await assert.rejects(h.pc.take(records(h)), /Approve new members is off/)
  h.tele.chat = CHAT
  for (const bad of [null, {}, { ...records(h), from: 'GullyLabsBot' }, { ...records(h), chatId: 1 }, { ...records(h), at: h.now() - 61_000 }]) await assert.rejects(h.pc.take(bad))
  assert.equal(h.disk().guard, 'routerhousebot')
})

test('taking over: records are ours and on disk, one welcome with the Gully Labs banner is pinned, the old one goes, what came in meanwhile is dealt with', async () => {
  const h = rig()
  await h.pc.tick()
  const doc = records(h, { strikes: { 5100: { n: 1, scam: 1, at: h.now() } }, newbies: { 5200: h.now() }, join: { 7001: { at: h.now(), status: 'asked', reasons: [], dm: 7001, path: 'request' }, 7002: { at: h.now(), heldAt: h.now(), status: 'held', reasons: ['spam-bio'] } } })
  h.pass(2000)
  await h.pc.handle(say(SCAM)) // nobody acted on this one: the other bot had stopped
  assert.deepEqual(h.writes(), [])
  const r = await h.pc.take(doc)
  assert.equal(r.guard, 'GullyLabsBot')
  assert.ok(r.steps.every((s) => s.action !== 'failed'), JSON.stringify(r.steps))
  const m = h.calls.map((c) => c.method)
  assert.ok(m.includes('banChatMember'), 'his second scam: the first one was counted by the other bot')
  assert.equal(m.filter((x) => x === 'pinChatMessage').length, 1)
  const w = h.calls.find((c) => c.method === 'sendAnimation').params
  assert.match(w.caption, /^<b>Welcome to Gully Labs<\/b>/)
  assert.doesNotMatch(w.caption, /RouterHouse/)
  assert.ok(h.calls.some((c) => c.method === 'deleteMessage' && c.params.message_id === 77))
  assert.equal(h.pc.setting().acting, true)
  assert.equal(h.disk().tgGroup.newbies['5200'], doc.state.newbies['5200'])
  assert.equal(h.pc.view().held[0].uid, '7002')
  // the open check goes on here, under this bot's name, and lets the person in
  h.calls.length = 0
  h.pass(61_000)
  await h.pc.tick()
  const c = h.calls.find((x) => x.method === 'sendAnimation' && x.params.chat_id === 7001).params
  const want = /Tap the (\S+) below/.exec(c.caption)[1]
  h.pass(2000)
  await h.pc.handle(press(c.reply_markup.inline_keyboard.flat().find((b) => b.text === want).callback_data))
  assert.ok(h.calls.some((x) => x.method === 'approveChatJoinRequest' && x.params.user_id === 7001))
  assert.equal((await h.pc.decide({ uid: '7002', action: 'decline', by: 'admin' })).status, 200)
})

test('it guards after a restart and in the next container of a deploy, on the newest records; a tick of the old one never writes over them', async () => {
  const h = await guarding()
  const next = h.make()
  assert.equal(next.setting().acting, true)
  await next.handle(say(SCAM))
  await h.pc.tick()
  await h.pc.handle(say(SCAM, { id: 5100, first_name: 'Bo' }))
  assert.equal(h.disk().tgGroup.strikes['5100'].scam, 2)
  assert.ok(h.calls.some((c) => c.method === 'banChatMember'))
  // records that cannot be read are never treated as none
  fs.writeFileSync(h.file, '{broken')
  assert.equal(h.make().setting().broken, true)
  await h.make().handle(say('hello'))
  assert.equal(fs.readFileSync(h.file, 'utf8'), '{broken')
})

test('a tick that was overtaken by another container drops its own copy', async () => {
  const h = await guarding()
  const other = h.make()
  let once = true
  const read = h.tele
  h.pass(61_000)
  Object.defineProperty(h.tele, 'me', { get: () => {
    if (once) {
      once = false
      const d = h.disk()
      d.tgGroup.strikes['1'] = { n: 1, at: h.now() }
      fs.writeFileSync(h.file, JSON.stringify(d))
    }
    return FOUR
  } })
  await h.pc.tick()
  assert.ok(read && h.disk().tgGroup.strikes['1'])
  assert.equal(other.setting().guard, 'GullyLabsBot')
})

test('a right is taken away: it stops at once and says so; the right comes back: it waits until the other bot has stopped, then goes through what came in', async () => {
  const h = await guarding()
  h.tele.me = { ...FOUR, can_delete_messages: false }
  await h.pc.handle({ my_chat_member: { chat, old_chat_member: FOUR, new_chat_member: { ...h.tele.me, user: { id: 78, username: 'GullyLabsBot' } } } })
  assert.equal(h.pc.setting().acting, false)
  assert.equal(h.pc.setting().guard, 'GullyLabsBot')
  assert.match(h.alerts.join(), /cannot guard any more: The bot needs: Delete messages\. @routerhousebot takes over/)
  await h.pc.handle(say(SCAM))
  assert.deepEqual(h.writes(), [])
  h.tele.me = { ...FOUR }
  h.pass(PART_MS + 1000)
  await h.pc.tick()
  assert.equal(h.pc.setting().acting, false, 'not yet: the other one may still act')
  h.pass(SETTLE_MS - HANDS_MS + 1000)
  await h.pc.handle(say(SCAM, { id: 5300, first_name: 'Di' }))
  assert.deepEqual(h.writes(), [])
  h.pass(HANDS_MS)
  await h.pc.tick()
  assert.equal(h.pc.setting().acting, true)
  const s = h.disk().tgGroup.strikes
  assert.equal(s['5300'].scam, 1)
  assert.equal(s['5100'], undefined, 'that one was the other bot\'s')
})

test('nobody looked for a while (the server was down): it waits before it acts again; Telegram not answering changes nothing', async () => {
  const h = await guarding()
  h.tele.net = true
  h.pass(61_000)
  await h.pc.tick()
  assert.equal(h.pc.setting().acting, true)
  h.tele.net = false
  h.pass(GAP_MS + 1000)
  await h.pc.tick()
  assert.equal(h.pc.setting().acting, false)
  h.pass(SETTLE_MS)
  await h.pc.tick()
  assert.equal(h.pc.setting().acting, true)
})

test('the way back in one step: it stops first, gives every record away, and stays silent', async () => {
  const h = await guarding()
  await h.pc.handle(say(SCAM))
  const doc = await h.pc.release()
  assert.equal(doc.from, 'GullyLabsBot')
  assert.equal(doc.state.strikes['5100'].scam, 1)
  assert.ok(doc.welcome > 0)
  assert.equal(h.disk().guard, 'routerhousebot')
  h.calls.length = 0
  await h.pc.handle(say(SCAM))
  h.pass(61_000)
  await h.pc.tick()
  assert.deepEqual(h.writes(), [])
  assert.deepEqual(h.disk().tgGroup.welcome, undefined)
})

test('the guard is the same code as @routerhousebot\'s: every file has the sum that gully-ops wrote down', () => {
  const dir = new URL('../server/public-chat/lib/', import.meta.url)
  const { files, lures, commands } = JSON.parse(fs.readFileSync(new URL('chat-guard-shared.json', dir), 'utf8'))
  assert.ok(Object.keys(files).length >= 7)
  for (const [f, sum] of Object.entries(files)) assert.equal(crypto.createHash('sha256').update(fs.readFileSync(new URL(f, dir), 'utf8').replace(/\r\n/g, '\n')).digest('hex'), sum, `${f} differs: change it in gully-ops l3/routerhouse-bot/lib, then tools/chat-guard-shared.mjs --write and --copy`)
  assert.ok(lures.length > 5)
  assert.deepEqual(commands.map((c) => c.command).sort(), ['help', 'products', 'report'])
  assert.equal(typeof createTgGroup, 'function')
})

/* ------------------------------------------------------ the findings of the independent read, 2026-12-29 --- */

test('1. nine ordinary messages over three minutes, gone through at once, are no flood', async () => {
  const h = rig()
  await h.pc.tick()
  const doc = records(h)
  for (let i = 0; i < 9; i += 1) {
    h.pass(5000)
    await h.pc.handle(say(`ordinary line number ${i}`, { id: 5100, first_name: 'Bo' }, { date: Math.floor(h.now() / 1000) }))
  }
  await h.pc.take(doc)
  assert.equal(h.calls.filter((c) => c.method === 'restrictChatMember').length, 0)
})

test('3. an error of a gateway or anything Telegram does not say about the bot itself is no answer: the guard goes on; a real "not a member" stops it', async () => {
  for (const err of ['Bad Gateway', 'Internal Server Error', 'HTTP 502', 'Gateway Timeout']) {
    const h = await guarding()
    h.tele.err = err
    h.pass(61_000)
    await h.pc.tick()
    assert.equal(h.pc.setting().acting, true, err)
    assert.equal(h.alerts.length, 0)
    await h.pc.handle(say(SCAM))
    assert.equal(h.calls.filter((c) => c.method === 'deleteMessage').length, 1)
  }
  for (const err of ['Bad Request: user not found', 'Forbidden: bot was kicked from the supergroup chat', 'Bad Request: chat not found', 'Unauthorized']) {
    const h = await guarding()
    h.tele.err = err
    h.pass(61_000)
    await h.pc.tick()
    assert.equal(h.pc.setting().acting, false, err)
  }
})

test('4. a right is lost and back within a minute, too short for the other bot to step in: the spam in between is dealt with', async () => {
  const h = await guarding()
  h.tele.me = { ...FOUR, can_delete_messages: false }
  await h.pc.handle({ my_chat_member: { chat, new_chat_member: { ...h.tele.me, user: { id: 78 } } } })
  h.pass(5000)
  await h.pc.handle(say(SCAM))
  assert.deepEqual(h.writes(), [])
  h.pass(20_000)
  h.tele.me = { ...FOUR }
  await h.pc.handle({ my_chat_member: { chat, new_chat_member: { ...FOUR, user: { id: 78 } } } })
  h.pass(SETTLE_MS + 1000)
  await h.pc.tick()
  assert.equal(h.calls.filter((c) => c.method === 'deleteMessage').length, 1)
})

test('8. records that cannot be read stop only the public chat: everything else of the bot goes on, the team is told once, the file is left alone', async () => {
  for (const fresh of [true, false]) {
    const h = await guarding()
    fs.writeFileSync(h.file, '{broken')
    const pc = fresh ? h.make() : h.pc
    const team = { id: -100777, type: 'supergroup' }
    for (const u of [priv('/start'), priv('/start join'), priv('hello'), press('tm:home'), press('jg:1'), { chat_join_request: { chat: team, from: { id: 1 } } }, { message: { ...say('/help').message, chat: team } }]) assert.equal(await pc.handle(u), false, JSON.stringify(u))
    assert.equal(await pc.handle(say(SCAM)), true, 'the chat stays the chat')
    await pc.tick()
    await pc.tick()
    assert.deepEqual(h.writes(), [])
    assert.equal(h.alerts.filter((a) => /records .*could not be read/.test(a)).length, 1)
    const s = pc.setting()
    assert.deepEqual([s.broken, s.acting, s.guard], [true, false, undefined], 'said in public, so that the other bot guards; who had the chat cannot be known')
    assert.equal(fs.readFileSync(h.file, 'utf8'), '{broken')
  }
})

test('the records can be read again: it waits until the other bot has stopped, says for how long, and goes through what nobody acted on', async () => {
  for (const [fresh, long] of [[false, false], [true, false], [false, true], [true, true]]) {
    const h = await guarding()
    const good = fs.readFileSync(h.file, 'utf8')
    fs.writeFileSync(h.file, '{broken')
    const pc = fresh ? h.make() : h.pc
    assert.equal(pc.setting().broken, true)
    await pc.handle(say(SCAM))
    h.pass(long ? BROKEN_MS + 1000 : 5000)
    assert.equal(pc.setting().brokenFor, long ? BROKEN_MS + 1000 : 5000)
    fs.writeFileSync(h.file, good)
    const s = pc.setting()
    assert.deepEqual([s.guard, s.acting, s.waits, s.broken], ['GullyLabsBot', false, SETTLE_MS, undefined], 'the other one may be covering')
    await pc.handle(say('hi'))
    assert.deepEqual(h.writes(), [])
    h.pass(SETTLE_MS)
    await pc.tick()
    assert.equal(pc.setting().acting, true)
    assert.equal(pc.setting().waits, null)
    assert.equal(h.calls.filter((c) => c.method === 'deleteMessage').length, long ? 0 : 1, 'only what nobody dealt with')
  }
})

test('a server that comes back after a long stop does not act on its first update: the other bot may be covering', async () => {
  const h = await guarding()
  h.pass(GAP_MS + 1000)
  const pc = h.make()
  await pc.handle(say(SCAM))
  assert.deepEqual(h.writes(), [])
  assert.equal(pc.setting().acting, false)
})

test('the other bot covers until HANDS_MS before the end of the wait: what comes in after that is gone through, what came before is its own', async () => {
  const h = await guarding()
  h.tele.me = { status: 'member' }
  await h.pc.handle({ my_chat_member: { chat, new_chat_member: { ...h.tele.me, user: { id: 78 } } } })
  h.pass(GONE_MS + 1000)
  h.tele.me = { ...FOUR }
  await h.pc.tick()
  assert.equal(h.pc.setting().waits, SETTLE_MS)
  h.pass(10_000)
  await h.pc.handle(say(SCAM, { id: 5400, first_name: 'Fi' }))
  h.pass(SETTLE_MS - HANDS_MS)
  await h.pc.handle(say(SCAM, { id: 5401, first_name: 'Gi' }))
  h.pass(HANDS_MS)
  await h.pc.tick()
  const s = h.disk().tgGroup.strikes
  assert.deepEqual([s['5400'], s['5401']?.scam], [undefined, 1])
})

test('9. two containers during a deploy: an update that was under way in one never undoes a hand-over that the other one finished', async () => {
  for (const back of [false, true]) {
    const h = back ? await guarding() : rig()
    await h.pc.tick()
    const other = h.make()
    h.pass(1000)
    let once = true
    // the update is under way (it asks Telegram who wrote) while the other container finishes the hand-over
    const call = h.api.call
    h.api.call = async (m, p) => {
      if (m === 'getChatMember' && once) {
        once = false
        await (back ? other.release() : other.take(records(h)))
      }
      return call(m, p)
    }
    await h.pc.handle(say(SCAM))
    assert.equal(once, false)
    assert.equal(h.disk().guard, back ? 'routerhousebot' : 'GullyLabsBot')
    assert.equal(h.pc.setting().guard, h.disk().guard)
  }
})

test('the welcome was deleted while two containers run: one new post, on the disk before it is sent, and neither writes over the other one', async () => {
  for (const [first, killed] of [[true, false], [false, false], [true, true]]) {
    const h = await guarding()
    const other = h.make()
    const old = h.disk().tgGroup.welcome.mid
    const call = h.api.call
    let sent = 0
    h.api.call = async (m, p) => {
      if (m === 'editMessageReplyMarkup' && p.message_id === old) throw Object.assign(new Error('x'), { description: 'Bad Request: message to edit not found' })
      if (m === 'sendAnimation' && p.chat_id === GROUP) {
        sent += 1
        assert.ok(h.disk().tgGroup.welcomeUnclear, 'written down before the send')
        if (killed) throw Object.assign(new Error('x'), { code: 'KILLED' })
        await other.handle(say(SCAM)) // the other container writes the file in the middle of it
        await other.tick()
      }
      return call(m, p)
    }
    if (!first) await h.pc.setup(false, 'admin')
    for (let i = 0; i < 70 && !sent; i += 1) {
      h.pass(60_000)
      await h.pc.tick()
    }
    assert.equal(sent, 1)
    if (!killed) {
      const g = h.disk().tgGroup
      assert.notEqual(g.welcome.mid, old)
      assert.equal(g.welcomeUnclear, undefined)
    }
    for (let i = 0; i < 130; i += 1) {
      h.pass(60_000)
      await other.tick()
      await h.pc.tick()
      if (i % 40 === 0) await h.make().tick()
    }
    assert.equal(sent, 1)
  }
})

test('the setting is asked for, or the chat is handed over, or Apply is pressed in the other container, while a welcome is being posted: never two', async () => {
  for (const what of ['asked before', 'asked during', 'released', 'apply']) {
    const h = await guarding()
    h.pass(1000)
    const other = h.make()
    const old = h.disk().tgGroup.welcome.mid
    const call = h.api.call
    let sent = 0
    let busy = false
    h.api.call = async (m, p) => {
      if (m === 'editMessageReplyMarkup' && p.message_id === old) {
        if (what === 'asked before' && !busy) {
          busy = true
          await other.handle(say('hello there'))
          h.pc.setting()
          h.pc.view()
        }
        throw Object.assign(new Error('x'), { description: 'Bad Request: message to edit not found' })
      }
      const r = await call(m, p)
      if (m === 'sendAnimation' && p.chat_id === GROUP) {
        sent += 1
        h.last = r.message_id
        if (what === 'asked during') await other.handle(say('hello there'))
        if (what === 'released') await other.release()
        if (what === 'apply') await other.setup(false, 'admin')
        assert.equal(h.pc.setting().guard, what === 'released' ? 'routerhousebot' : 'GullyLabsBot')
      }
      return r
    }
    await h.pc.setup(false, 'admin')
    for (let i = 0; i < 70; i += 1) {
      h.pass(60_000)
      await other.tick()
      await h.pc.tick()
    }
    assert.equal(sent, 1, what)
    const gone = h.calls.some((c) => c.method === 'deleteMessage' && c.params.message_id === h.last)
    if (what === 'released') assert.ok(gone, 'nobody would know of it')
    else assert.deepEqual([gone, h.disk().tgGroup.welcome?.mid, h.disk().tgGroup.welcomeUnclear], [false, h.last, undefined], what)
  }
})

/* ------------------------------------------------------ through the real webhook --- */

test('the webhook: the public setting names the guard and no member; a hand-over needs a call signed inside the container', async () => {
  assert.ok(tg.ALLOWED_UPDATES.includes('edited_message') && ['chat_member', 'my_chat_member', 'chat_join_request'].every((k) => tg.ALLOWED_UPDATES.includes(k)))
  const s = await (await fetch(`${base}/chat-guard`)).json()
  assert.deepEqual(Object.keys(s).sort(), ['acting', 'botId', 'chat', 'guard', 'since', 'waits', 'welcome'])
  assert.equal(s.guard, 'routerhousebot')
  assert.equal(JSON.stringify(s).includes(String(GROUP)), false)
  const doc = { v: 1, at: Date.now(), from: 'routerhousebot', chatId: GROUP, welcome: 77, state: {} }
  for (const o of [{ sig: 'f'.repeat(64) }, { sig: 'x' }, { ts: String(Date.now() - 61_000) }]) assert.equal((await guardCall({ do: 'take', records: doc }, o)).status, 404)
  assert.equal((await (await guardCall({ do: 'ready' })).json()).ready, true)
  // watching: silent in the chat, whatever is typed there
  seen.length = 0
  for (const t of ['/help', '/menu@GullyLabsBot', 'hello', SCAM]) await hook(say(t))
  assert.deepEqual(seen.filter((c) => WRITES.test(c.method)), [])
  assert.equal((await guardCall({ do: 'take', records: { ...doc, at: Date.now() } })).status, 200)
  assert.equal((await (await fetch(`${base}/chat-guard`)).json()).guard, 'GullyLabsBot')
  seen.length = 0
  await hook(say('DM me now'))
  assert.equal(seen.filter((c) => c.method === 'deleteMessage').length, 1)
  await hook({ edited_message: say('join t.me/+AbCdEf12345').message })
  assert.equal(seen.filter((c) => c.method === 'deleteMessage').length, 2)
  // an edit anywhere else reaches nobody
  seen.length = 0
  await hook({ edited_message: { ...say('/help').message, chat: { id: 5, type: 'private' } } })
  assert.equal(seen.length, 0)
  assert.equal((await guardCall({ do: 'release' })).status, 200)
  assert.equal((await (await fetch(`${base}/chat-guard`)).json()).guard, 'routerhousebot')
})

// The team's Telegram group (tggroup.mjs): who may register it, who gets in, who is taken out, and what the portal may
// ask of the shared bot. Telegram is a stand-in here (a small in-memory group); no network.
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import * as c from '../server/core.mjs'
import * as tg from '../server/telegram.mjs'
import * as g from '../server/tggroup.mjs'
import { createApp } from '../server/app.mjs'
import { all, one, openDb, run } from '../server/db.mjs'

const D = 86_400_000
const T0 = Date.parse('2026-12-27T18:00:00Z')
const TOKEN = '7012345678:AAH9-test_token_never_real_0123456789ab'
const BOT = 7012345678
const CHAT = -1001234567890
const OTHER = -1009999999999
const ALL_RIGHTS = { can_invite_users: true, can_restrict_members: true, can_change_info: true, can_pin_messages: true }

/** A stand-in for Telegram: one supergroup with members, the bot's rights, and a log of every call. */
function telegram({ rights = ALL_RIGHTS, type = 'supergroup' } = {}) {
  const chats = new Map([[CHAT, { type, title: 'gullylabs team', members: new Map([[BOT, { status: 'administrator', user: { id: BOT, is_bot: true, first_name: 'Gully Labs' }, ...rights }]]) }], [OTHER, { type: 'supergroup', title: 'someone else', members: new Map() }]])
  const calls = []
  let n = 0
  const put = (chat, id, status, user = {}) => chats.get(chat).members.set(id, { status, user: { id, is_bot: false, first_name: `u${id}`, ...user } })
  const fetchImpl = async (url, init) => {
    const method = url.split('/').pop()
    assert.ok(!url.includes('getUpdates') && !url.includes('Webhook'))
    const b = init.body instanceof FormData ? Object.fromEntries([...init.body.entries()].map(([k, v]) => [k, typeof v === 'string' ? v : { size: v.size, bytes: v }])) : JSON.parse(init.body)
    calls.push({ method, b })
    const chat = chats.get(Number(b.chat_id))
    const ok = (result) => ({ ok: true, status: 200, json: async () => ({ ok: true, result }) })
    const no = (status, description) => ({ ok: false, status, json: async () => ({ ok: false, description }) })
    if (!chat) return no(400, 'Bad Request: chat not found')
    const me = chat.members.get(BOT)
    const need = (r) => me?.status === 'administrator' && me[r]
    if (method === 'getChat') return ok({ id: Number(b.chat_id), type: chat.type, title: chat.title })
    if (method === 'getChatMember') return ok(chat.members.get(Number(b.user_id)) ?? { status: 'left', user: { id: Number(b.user_id), is_bot: false } })
    if (method === 'getChatAdministrators') return ok([...chat.members.values()].filter((m) => ['creator', 'administrator'].includes(m.status)))
    if (method === 'getChatMemberCount') return ok(chat.members.size)
    if (method === 'createChatInviteLink') return need('can_invite_users') ? ok({ invite_link: `https://t.me/+test${++n}`, creates_join_request: b.creates_join_request, expire_date: b.expire_date }) : no(400, 'Bad Request: not enough rights')
    if (method === 'approveChatJoinRequest') return (put(Number(b.chat_id), Number(b.user_id), 'member'), ok(true))
    if (method === 'banChatMember') return need('can_restrict_members') ? (put(Number(b.chat_id), Number(b.user_id), 'kicked'), ok(true)) : no(400, 'Bad Request: not enough rights')
    if (method === 'unbanChatMember') return (put(Number(b.chat_id), Number(b.user_id), 'left'), ok(true))
    if (method === 'sendMessage') return ok({ message_id: 900 + ++n })
    return ok(true)
  }
  return { chats, calls, put, fetchImpl, of: (m) => calls.filter((x) => x.method === m) }
}

function world(opts) {
  const db = openDb()
  const get = (id) => one(db, 'select * from members where id = ?', id)
  const owner = get(c.ensureOwner(db, T0 - 60 * D, { sub: 'owner-sub' }))
  const add = (email, role) => {
    const m = c.invite(db, T0 - 60 * D, owner, { email, role })
    return c.memberForSignIn(db, T0 - 60 * D, { sub: `sub-${m.id}`, email, emailVerified: true, name: email.split('@')[0] })
  }
  const w = { db, get, owner, emp: add('emp@x.org', 'staff'), amb: add('amb@x.org', 'ambassador'), t: telegram(opts) }
  tg.link(db, T0, owner, { id: '100', username: 'owner_tg' })
  tg.link(db, T0, w.emp, { id: '200', username: 'emp_tg' })
  w.t.put(CHAT, 100, 'creator')
  w.up = (u, at = T0) => g.handleUpdate(db, at, TOKEN, u, { fetchImpl: w.t.fetchImpl })
  w.cmd = (text, from = 100, chat = CHAT, type = w.t.chats.get(chat)?.type ?? 'supergroup') => w.up({ message: { text, from: { id: from, is_bot: false }, chat: { id: chat, type, title: 'x' } } })
  w.audits = (a) => all(db, 'select * from audit where action = ?', a)
  return w
}
/** A world whose group is registered and confirmed. */
async function ready(opts) {
  const w = world(opts)
  await w.cmd(`/teamgroup ${g.newCode(w.db, T0, w.owner).code}`)
  await g.confirm(w.db, T0, w.owner, TOKEN, g.botApi(TOKEN, w.t.fetchImpl))
  w.t.calls.length = 0
  return w
}
const grp = (db) => one(db, 'select * from tg_group where id = 1')
const view = (w, me, at = T0) => g.view(w.db, at, me, TOKEN, { fetchImpl: w.t.fetchImpl })
const jr = (id, chat = CHAT, extra = {}) => ({ chat_join_request: { chat: { id: chat, type: 'supergroup' }, from: { id, is_bot: false, first_name: `u${id}`, ...extra }, date: 1 } })

test('the shared bot: the portal calls only the listed methods, each for one chat, and never reads updates', async () => {
  assert.deepEqual([...g.GROUP_METHODS].sort(), ['approveChatJoinRequest', 'banChatMember', 'createChatInviteLink', 'declineChatJoinRequest', 'getChat', 'getChatAdministrators', 'getChatMember', 'getChatMemberCount', 'pinChatMessage', 'revokeChatInviteLink', 'sendMessage', 'setChatDescription', 'setChatPermissions', 'setChatPhoto', 'setChatTitle', 'unbanChatMember'])
  const src = fs.readFileSync(new URL('../server/tggroup.mjs', import.meta.url), 'utf8')
  const used = new Set([...src.matchAll(/'((?:get|set|create|revoke|approve|decline|ban|unban|send|pin|delete|edit|leave|promote|restrict|export)[A-Z][A-Za-z]+)'/g)].map((m) => m[1]))
  assert.deepEqual([...used].sort(), [...g.GROUP_METHODS].sort(), 'every method named in the file is on the list, and the list has nothing unused')
  assert.equal(src.match(/api\.telegram\.org/g).length, 1, 'one place builds the Bot API address')
  await assert.rejects(() => g.botApi(TOKEN, async () => assert.fail('no call'))('setMyCommands', {}), /not a method the portal may call/)
  await assert.rejects(() => g.botApi(TOKEN, async () => assert.fail('no call'))('getUpdates', {}), /not a method/)
  // every call the portal makes in a full life of the group names the group or nothing else
  const w = await ready()
  w.emp = w.get(w.emp.id)
  await g.join(w.db, T0, w.emp, TOKEN, { fetchImpl: w.t.fetchImpl })
  await w.up(jr(200))
  await g.setup(w.db, T0, w.owner, TOKEN, { fetchImpl: w.t.fetchImpl, photoFile: new URL('../../public/brand/telegram/avatar-640.png', import.meta.url) })
  assert.ok(w.t.calls.length > 8)
  assert.ok(w.t.calls.every((x) => String(x.b.chat_id) === String(CHAT)), 'no call without the team chat')
})

test('registering the group: only the owner, with a fresh code, in a group Telegram says they run, and confirmed in the portal', async () => {
  const w = world()
  assert.throws(() => g.newCode(w.db, T0, w.emp), (e) => e.code === 'forbidden')
  const { code, command } = g.newCode(w.db, T0, w.owner)
  assert.match(code, /^[A-Z2-9]{8}$/)
  assert.equal(command, `/teamgroup@GullyLabsBot ${code}`)
  assert.ok(!JSON.stringify(grp(w.db)).includes(code), 'only the hash of the code is kept')

  // a stranger sends the right code from another group: nothing happens, and nothing is said
  w.t.put(OTHER, 666, 'creator')
  assert.deepEqual(await w.cmd(`/teamgroup ${code}`, 666, OTHER), { handled: true })
  // a team member who is not the owner sends it in the real group
  await w.cmd(`/teamgroup ${code}`, 200)
  assert.equal(w.t.calls.length, 0, 'not the owner: no call to Telegram at all')
  assert.equal(grp(w.db).state, 'none')

  // forged: the message says it is from the owner, in a group the owner is not in. Telegram is asked, and says no.
  await w.cmd(`/teamgroup ${code}`, 100, OTHER)
  assert.equal(grp(w.db).pending_chat_id, null, 'a group the owner does not run is refused')
  assert.equal(w.audits('tg.group.register_refused').length, 1)
  assert.equal(w.t.of('sendMessage').length, 0, 'and nothing is posted there')

  // wrong and old codes
  await w.cmd('/teamgroup AAAAAAAA')
  assert.equal(grp(w.db).pending_chat_id, null)
  await w.cmd(`/teamgroup ${code}`, 100, CHAT, 'supergroup').then(() => null)
  assert.equal(grp(w.db).pending_chat_id, String(CHAT), 'the owner, the code, the right group')
  assert.equal(grp(w.db).state, 'pending')
  assert.equal(grp(w.db).code_hash, null, 'the code works once')
  assert.equal((await view(w, w.emp)).state, 'no_group', 'found is not on: nothing opens before the owner confirms')
  assert.equal((await g.join(w.db, T0, w.get(w.emp.id), TOKEN, { fetchImpl: w.t.fetchImpl }).catch((e) => e.code)), 'no_group')
  assert.deepEqual(await w.up(jr(200)), { handled: false }, 'no join request is answered before the owner confirms')

  await assert.rejects(() => g.confirm(w.db, T0, w.emp, TOKEN, g.botApi(TOKEN, w.t.fetchImpl)), (e) => e.code === 'forbidden')
  await g.confirm(w.db, T0, w.owner, TOKEN, g.botApi(TOKEN, w.t.fetchImpl))
  assert.deepEqual([grp(w.db).state, grp(w.db).chat_id, grp(w.db).title], ['on', String(CHAT), 'gullylabs team'])
  const o = (await view(w, w.owner)).owner
  assert.deepEqual([o.groupState, o.needs.length, o.announce], ['on', 0, false], 'group posts of announcements start off')

  // the used code cannot move the group somewhere else
  w.t.put(OTHER, 100, 'creator')
  await w.cmd(`/teamgroup ${code}`, 100, OTHER)
  assert.equal(grp(w.db).pending_chat_id, null)
  assert.equal(grp(w.db).chat_id, String(CHAT))
})

test('registering: an expired code, a basic group and an owner who has not linked Telegram are refused in plain words', async () => {
  const w = world({ type: 'group' })
  const { code } = g.newCode(w.db, T0, w.owner)
  await w.cmd(`/teamgroup ${code}`, 100, CHAT, 'group')
  assert.match(w.t.of('sendMessage').at(-1).b.text, /Chat history for new members/)
  assert.equal(grp(w.db).pending_chat_id, null)
  assert.ok(grp(w.db).code_hash, 'the code is still good for the second try')
  await g.handleUpdate(w.db, T0 + g.CODE_MS + 1, TOKEN, { message: { text: `/teamgroup ${code}`, from: { id: 100 }, chat: { id: CHAT, type: 'supergroup' } } }, { fetchImpl: w.t.fetchImpl })
  assert.match(w.t.of('sendMessage').at(-1).b.text, /not valid or is over 10 minutes old/)
  assert.equal(grp(w.db).pending_chat_id, null)
  tg.unlink(w.db, T0, w.owner)
  assert.throws(() => g.newCode(w.db, T0, w.get(w.owner.id)), (e) => e.code === 'tg_not_linked')
})

test('joining: only an active, linked member gets a link; it is theirs, lasts 15 minutes and only asks to join', async () => {
  const w = await ready()
  const emp = w.get(w.emp.id)
  assert.equal((await view(w, w.amb)).state, 'not_linked')
  assert.equal(await g.join(w.db, T0, w.amb, TOKEN, { fetchImpl: w.t.fetchImpl }).catch((e) => e.code), 'tg_not_linked')
  assert.equal(await g.join(w.db, T0, emp, '', { fetchImpl: w.t.fetchImpl }).catch((e) => e.code), 'tg_not_connected')
  assert.equal((await g.view(w.db, T0, emp, '', { fetchImpl: w.t.fetchImpl })).state, 'not_connected')
  assert.equal((await view(w, emp)).state, 'ready')
  assert.equal((await view(w, emp)).invite, null, 'no link exists until the person asks for one')

  const a = await g.join(w.db, T0, emp, TOKEN, { fetchImpl: w.t.fetchImpl })
  const made = w.t.of('createChatInviteLink')[0].b
  assert.equal(made.creates_join_request, true, 'the link only makes a join request')
  assert.equal(made.member_limit, undefined)
  assert.equal(made.expire_date, Math.floor((T0 + g.INVITE_MS) / 1000))
  assert.ok(g.INVITE_MS <= 15 * 60_000)
  assert.equal(a.expiresAt, T0 + g.INVITE_MS)
  assert.equal((await view(w, emp)).invite.link, a.link)
  assert.equal((await view(w, w.owner)).invite, null, "another person never sees someone's link")
  assert.equal((await view(w, emp, T0 + g.INVITE_MS)).invite, null, 'an old link is not shown')

  const b = await g.join(w.db, T0 + 60_000, emp, TOKEN, { fetchImpl: w.t.fetchImpl })
  assert.notEqual(b.link, a.link)
  assert.deepEqual(w.t.of('revokeChatInviteLink').map((x) => x.b.invite_link), [a.link], 'a new link ends the older one')

  // removed from the team: no link, and the one they hold stops working
  c.removeMember(w.db, T0 + 2 * 60_000, w.owner, emp.id)
  assert.equal(await g.join(w.db, T0 + 2 * 60_000, w.get(emp.id), TOKEN, { fetchImpl: w.t.fetchImpl }).catch((e) => e.code), 'not_active')
  await g.sweep(w.db, T0 + 2 * 60_000, TOKEN, { fetchImpl: w.t.fetchImpl })
  assert.ok(w.t.of('revokeChatInviteLink').some((x) => x.b.invite_link === b.link))
})

test('joining: a bot without the invite right says so and makes no link', async () => {
  const w = await ready({ rights: { can_invite_users: false, can_restrict_members: true } })
  assert.equal((await view(w, w.get(w.emp.id))).state, 'bot_rights')
  assert.deepEqual((await view(w, w.owner)).owner.needs.map((n) => n.label), ['Invite users via link', 'Change group info', 'Pin messages'])
  // even if the page is stale and the person presses Join
  run(w.db, "update tg_group set rights = '{\"can_invite_users\":true}' where id = 1")
  assert.equal(await g.join(w.db, T0, w.get(w.emp.id), TOKEN, { fetchImpl: w.t.fetchImpl }).catch((e) => e.code), 'bot_rights')
  assert.equal(all(w.db, 'select 1 from tg_group_invites').length, 0)
})

test("join requests: a member's Telegram account is approved; a stranger, a removed member and a bot are declined; other groups are left alone", async () => {
  const w = await ready()
  assert.deepEqual(await w.up(jr(200)), { handled: true })
  assert.deepEqual(w.t.of('approveChatJoinRequest').map((x) => x.b.user_id), [200])
  assert.equal(w.audits('tg.group.approve').length, 1)
  assert.equal((await view(w, w.get(w.emp.id))).state, 'joined')

  // a stranger who was handed a member's link
  await w.up(jr(666, CHAT, { username: 'stranger' }))
  assert.deepEqual(w.t.of('declineChatJoinRequest').map((x) => x.b.user_id), [666])
  assert.equal(w.t.of('approveChatJoinRequest').length, 1)
  assert.equal(JSON.parse(w.audits('tg.group.decline')[0].detail).tg, '666')

  // a bot wearing a member's id, and a person who has left the team
  await w.up(jr(200, CHAT, { is_bot: true }))
  tg.link(w.db, T0, w.amb, { id: '300', username: 'amb_tg' })
  c.removeMember(w.db, T0, w.owner, w.amb.id)
  await w.up(jr(300))
  assert.deepEqual(w.t.of('declineChatJoinRequest').map((x) => x.b.user_id), [666, 200, 300])
  assert.equal(w.t.of('approveChatJoinRequest').length, 1)

  // the public bot is an admin of somebody else's group: the portal neither approves nor declines there
  const before = w.t.calls.length
  assert.deepEqual(await w.up(jr(200, OTHER)), { handled: false })
  assert.deepEqual(await w.up(jr(666, OTHER)), { handled: false })
  assert.equal(w.t.calls.length, before)
})

test('leaving the team: the person is taken out of the group and it is written down; the owner, admins, bots and unlinked people stay', async () => {
  const w = await ready()
  tg.link(w.db, T0, w.amb, { id: '300', username: 'amb_tg' })
  await w.up(jr(200))
  await w.up(jr(300))
  // someone the owner added by hand, never linked to a member
  w.t.put(CHAT, 555, 'member', { first_name: 'Friend' })
  await w.up({ chat_member: { chat: { id: CHAT }, new_chat_member: w.t.chats.get(CHAT).members.get(555) } })
  w.t.calls.length = 0

  assert.deepEqual(await g.sweep(w.db, T0, TOKEN, { fetchImpl: w.t.fetchImpl }), { removed: 0, kept: 0 })
  assert.equal(w.t.of('banChatMember').length, 0, 'nobody leaves while everyone is on the team')

  c.removeMember(w.db, T0 + 1000, w.owner, w.emp.id)
  assert.deepEqual(await g.sweep(w.db, T0 + 1000, TOKEN, { fetchImpl: w.t.fetchImpl }), { removed: 1, kept: 0 })
  assert.deepEqual(w.t.of('banChatMember').map((x) => [x.b.user_id, x.b.revoke_messages]), [[200, false]])
  assert.deepEqual(w.t.of('unbanChatMember').map((x) => [x.b.user_id, x.b.only_if_banned]), [[200, true]], 'out, not barred for good')
  const a = w.audits('tg.group.remove')
  assert.equal(a.length, 1)
  assert.deepEqual([a[0].target, JSON.parse(a[0].detail).tg], [String(w.emp.id), '200'])
  assert.deepEqual(await g.sweep(w.db, T0 + 2000, TOKEN, { fetchImpl: w.t.fetchImpl }), { removed: 0, kept: 0 }, 'once')
  assert.equal(w.t.of('banChatMember').length, 1)

  // unlinking first does not keep a place in the group
  tg.unlink(w.db, T0 + 3000, w.get(w.amb.id))
  c.removeMember(w.db, T0 + 3000, w.owner, w.amb.id)
  assert.equal((await g.sweep(w.db, T0 + 3000, TOKEN, { fetchImpl: w.t.fetchImpl })).removed, 1)
  assert.deepEqual(w.t.of('banChatMember').map((x) => x.b.user_id), [200, 300])

  // the friend and the owner are still there, and the owner sees the friend listed
  const o = (await view(w, w.owner, T0 + 4000)).owner
  assert.deepEqual(o.unlinked.map((p) => p.name), ['Friend'])
  assert.ok(!w.t.of('banChatMember').some((x) => [100, 555, BOT].includes(x.b.user_id)))
})

test('leaving: a group admin, a bot and a left member who was never in the group are not touched', async () => {
  const w = await ready()
  tg.link(w.db, T0, w.amb, { id: '300', username: 'amb_tg' })
  await w.up(jr(200))
  w.t.put(CHAT, 200, 'administrator')
  c.removeMember(w.db, T0, w.owner, w.emp.id)
  c.removeMember(w.db, T0, w.owner, w.amb.id)
  assert.deepEqual(await g.sweep(w.db, T0, TOKEN, { fetchImpl: w.t.fetchImpl }), { removed: 0, kept: 1 })
  assert.equal(w.t.of('banChatMember').length, 0)
  assert.equal(w.audits('tg.group.kept').length, 1)
  await g.sweep(w.db, T0 + 3_600_000, TOKEN, { fetchImpl: w.t.fetchImpl })
  assert.equal(w.audits('tg.group.kept').length, 1, 'said once')
  assert.equal((await view(w, w.owner, T0 + 3_700_000)).owner.unlinked.find((p) => p.kept)?.was, 'emp')
  // the owner's own row can never be a target, whatever the table says
  run(w.db, "update tg_group_people set member_id = ?, in_group = 1, note = null where tg_user_id = '100'", w.owner.id)
  run(w.db, "insert into tg_group_people (tg_user_id, member_id, is_bot, in_group, seen_at) values ('100', ?, 0, 1, 0) on conflict(tg_user_id) do update set member_id = excluded.member_id, in_group = 1", w.owner.id)
  await g.sweep(w.db, T0 + 2 * 3_600_000, TOKEN, { fetchImpl: w.t.fetchImpl })
  assert.equal(w.t.of('banChatMember').length, 0)
  // no right to remove: written down, tried again later, never loops in one minute
  const w2 = await ready({ rights: { can_invite_users: true, can_restrict_members: false } })
  await w2.up(jr(200))
  c.removeMember(w2.db, T0, w2.owner, w2.emp.id)
  await g.sweep(w2.db, T0, TOKEN, { fetchImpl: w2.t.fetchImpl })
  await g.sweep(w2.db, T0 + 60_000, TOKEN, { fetchImpl: w2.t.fetchImpl })
  assert.equal(w2.t.of('banChatMember').length, 1)
  assert.equal(w2.audits('tg.group.remove_failed').length, 1)
})

test('set-up: each step only with its right; the picture is the kit file; the welcome is sent once and holds no personal data', async () => {
  const photoFile = new URL('../../public/brand/telegram/avatar-640.png', import.meta.url)
  assert.equal(crypto.createHash('sha256').update(fs.readFileSync(photoFile)).digest('hex'), g.PHOTO_SHA256, 'byte-identical to kit/social/telegram-pfp.png')
  const w = await ready()
  await assert.rejects(() => g.setup(w.db, T0, w.emp, TOKEN, { fetchImpl: w.t.fetchImpl, photoFile }), (e) => e.code === 'forbidden')
  const { steps } = await g.setup(w.db, T0, w.owner, TOKEN, { fetchImpl: w.t.fetchImpl, photoFile })
  assert.deepEqual(steps.map((s) => [s.key, s.ok]), [['title', true], ['description', true], ['photo', true], ['permissions', true], ['welcome', true], ['pin', true]])
  assert.equal(w.t.of('setChatPhoto')[0].b.photo.size, fs.statSync(photoFile).size)
  const p = w.t.of('setChatPermissions')[0].b.permissions
  assert.deepEqual([p.can_send_messages, p.can_invite_users, p.can_change_info, p.can_pin_messages], [true, false, false, false], 'people come in through the portal, not through each other')
  const welcome = w.t.of('sendMessage')[0].b
  assert.doesNotMatch(JSON.stringify(welcome), /0x[0-9a-f]{6}|@x\.org|\$\d/i)
  assert.ok(welcome.reply_markup.inline_keyboard.flat().every((b) => b.url && !b.web_app), 'Telegram refuses Mini App buttons in groups')
  await g.setup(w.db, T0, w.owner, TOKEN, { fetchImpl: w.t.fetchImpl, photoFile })
  assert.equal(w.t.of('sendMessage').length, 1, 'no second welcome')
  assert.equal(grp(w.db).title, g.GROUP_TITLE)

  const w2 = await ready({ rights: { can_invite_users: true } })
  const s2 = (await g.setup(w2.db, T0, w2.owner, TOKEN, { fetchImpl: w2.t.fetchImpl, photoFile })).steps
  assert.deepEqual(s2.filter((s) => !s.ok).map((s) => s.key), ['title', 'description', 'photo', 'permissions', 'pin'])
  assert.match(s2[0].why, /Change group info/)
  assert.equal(w2.t.of('setChatTitle').length + w2.t.of('setChatPermissions').length + w2.t.of('pinChatMessage').length, 0, 'a step without its right is not even tried')
})

test('the group commands answer only in the team group, with no personal data; announcements go there only when switched on', async () => {
  const w = await ready()
  assert.deepEqual(await w.cmd('/today', 200), { handled: true })
  const m = w.t.of('sendMessage')[0].b
  assert.match(m.text, /^\d+ tasks? (is|are) open to take\. Your own list is in the portal\.$/)
  assert.equal(m.reply_markup.inline_keyboard[0][0].url, tg.APP_LINK)
  assert.deepEqual(await w.cmd('/portal@GullyLabsBot', 200), { handled: true })
  assert.deepEqual(await w.cmd('/today', 666, OTHER), { handled: false }, 'another group: the hub goes on as before')
  assert.deepEqual(await w.cmd('/gap TSLA', 200), { handled: false }, "the hub's own commands are not ours")
  assert.equal(w.t.of('sendMessage').length, 2)

  const news = { id: 1, title: 'Call at 9', text: 'Same link as always.', author: 'Owner', roles: null }
  assert.deepEqual(await g.postNews(w.db, T0, TOKEN, news, { fetchImpl: w.t.fetchImpl }), { sent: false }, 'off until the owner switches it on')
  assert.throws(() => g.setAnnounce(w.db, T0, w.emp, true), (e) => e.code === 'forbidden')
  g.setAnnounce(w.db, T0, w.owner, true)
  assert.deepEqual(await g.postNews(w.db, T0, TOKEN, { ...news, roles: ['ambassador'] }, { fetchImpl: w.t.fetchImpl }), { sent: false }, 'an announcement for some roles never goes to the whole group')
  assert.deepEqual(await g.postNews(w.db, T0, TOKEN, news, { fetchImpl: w.t.fetchImpl }), { sent: true })
  assert.equal(w.t.of('sendMessage').at(-1).b.text, 'Call at 9\n\nSame link as always.\n\nOwner, Gully Labs')
})

test('HTTP: the hub hand-over needs the docker network and a good signature; the pages need a session; owner actions need the owner', async () => {
  const w = world()
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tgg-'))
  let at = T0
  const app = createApp({ TEAM_BASE_URL: 'http://x', TEAM_OWNER_SUB: 'owner-sub', TEAM_HASH_SALT: 's', DATA_DIR: dir, TEAM_TG_BOT_TOKEN: TOKEN }, { db: w.db, now: () => at, fetchImpl: w.t.fetchImpl })
  await new Promise((ok) => app.server.listen(0, '127.0.0.1', ok))
  const base = `http://127.0.0.1:${app.server.address().port}`
  try {
    const hand = async (u, { ts = String(at), token = TOKEN, headers = {}, sig } = {}) => {
      const raw = JSON.stringify(u)
      const r = await fetch(`${base}/internal/tg/update`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-gully-ts': ts, 'x-gully-sig': sig ?? g.signForward(token, ts, raw), ...headers }, body: raw })
      return { status: r.status, body: r.status === 200 ? await r.json() : null }
    }
    const sessions = Object.fromEntries(['owner', 'emp', 'amb'].map((k) => [k, c.createSession(w.db, T0, w[k].id)]))
    const call = async (who, p, body) => {
      const s = sessions[who]
      const r = await fetch(`${base}${p}`, { method: body ? 'POST' : 'GET', headers: { cookie: `__Host-team=${s.token}`, 'x-csrf': s.csrf, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
      return { status: r.status, body: await r.json() }
    }
    assert.equal((await fetch(`${base}/api/tg/group`)).status, 401)
    assert.equal((await fetch(`${base}/internal/tg/update`)).status, 404)
    assert.equal((await call('emp', '/api/tg/group/code', {})).status, 403)
    assert.equal((await call('emp', '/api/tg/group/setup', {})).status, 403)
    assert.equal((await call('emp', '/api/tg/group/announce', { on: true })).status, 403)
    assert.equal((await call('emp', '/api/tg/group/forget', {})).status, 403)
    const code = (await call('owner', '/api/tg/group/code', {})).body.code
    const reg = { message: { text: `/teamgroup ${code}`, from: { id: 100, is_bot: false }, chat: { id: CHAT, type: 'supergroup', title: 'x' } } }

    // forged hand-overs: no signature, another bot's key, an old time stamp, a changed body, or through the edge proxy
    assert.equal((await hand(reg, { sig: '' })).status, 404)
    assert.equal((await hand(reg, { token: '7012345678:AAH9-another_bot_token_0123456789abcd' })).status, 404)
    assert.equal((await hand(reg, { ts: String(at - 6 * 60_000) })).status, 404)
    assert.equal((await hand(reg, { sig: g.signForward(TOKEN, String(at), JSON.stringify({ ...reg, x: 1 })) })).status, 404)
    assert.equal((await hand(reg, { headers: { 'x-forwarded-for': '203.0.113.9' } })).status, 404)
    assert.equal(grp(w.db).pending_chat_id, null, 'none of them registered anything')

    assert.deepEqual((await hand(reg)).body, { handled: true })
    assert.equal((await call('owner', '/api/tg/group')).body.owner.pending.title, 'gullylabs team')
    assert.equal((await call('emp', '/api/tg/group/confirm', {})).status, 403)
    assert.equal((await call('owner', '/api/tg/group/confirm', {})).body.owner.groupState, 'on')
    const mine = await call('emp', '/api/tg/group')
    assert.deepEqual([mine.body.state, mine.body.title, mine.body.owner], ['ready', 'gullylabs team', undefined], 'a member sees no owner data')
    const link = (await call('emp', '/api/tg/group/join', {})).body.link
    assert.match(link, /^https:\/\/t\.me\/\+/)
    assert.equal((await call('amb', '/api/tg/group/join', {})).body.code, 'tg_not_linked')
    assert.deepEqual((await hand(jr(200))).body, { handled: true })
    assert.equal((await call('emp', '/api/tg/group')).body.state, 'joined')
    assert.equal((await call('emp', '/api/tg/group/join', {})).body.code, 'already_in')

    // removed in the portal: out of the group in the same breath
    at += 60_000
    assert.equal((await call('owner', `/api/people/${w.emp.id}/remove`, {})).status, 200)
    for (let i = 0; i < 50 && !w.t.of('banChatMember').length; i++) await new Promise((r) => setTimeout(r, 20))
    assert.deepEqual(w.t.of('banChatMember').map((x) => x.b.user_id), [200])
    assert.equal((await fetch(`${base}/group`, { redirect: 'manual' })).status, 302, 'signed out: the page goes to sign-in')
  } finally {
    app.server.close()
  }
})

/* ---- a member's own commands in a private chat, and the group posts for new tasks and approvals (owner 2026-12-28) ---- */
const pm = (w, text, from) => {
  if (!w.t.chats.has(from)) w.t.chats.set(from, { type: 'private', title: '', members: new Map() })
  return w.up({ message: { text, from: { id: from, is_bot: false }, chat: { id: from, type: 'private' } } })
}

test('private commands: only the linked account of a person on the team is answered, in their own chat, with their own tasks', async () => {
  const w = await ready()
  tg.link(w.db, T0, w.amb, { id: '300', username: 'amb_tg' })
  const mine = c.createTask(w.db, T0, w.owner, { template: 'forum_post', product: 'routerhouse', title: 'Answer one question', assigneeId: w.amb.id })
  c.createTask(w.db, T0, w.owner, { template: 'forum_post', product: 'zayden', title: 'SOMEONE ELSE TASK', assigneeId: w.emp.id })
  c.createTask(w.db, T0, w.owner, { template: 'forum_post', product: 'zayden', title: 'Free to take' })
  assert.deepEqual([...g.MEMBER_COMMANDS], ['tasks', 'proof', 'points', 'teamhelp'])

  assert.deepEqual(await pm(w, '/tasks', 300), { handled: true })
  let sent = w.t.of('sendMessage').at(-1).b
  assert.equal(String(sent.chat_id), '300')
  assert.match(sent.text, /You hold 1 task:\n1\. Answer one question/)
  assert.match(sent.text, /1 more is open to take\./)
  assert.ok(!sent.text.includes('SOMEONE ELSE'), "another person's task never shows")
  assert.match(sent.reply_markup.inline_keyboard[0][0].web_app.url, /^https:\/\/team\.gullylabs\.xyz\/tg\?to=%2Ftasks$/)

  await pm(w, '/proof', 300)
  sent = w.t.of('sendMessage').at(-1).b
  assert.match(sent.text, /Proof is sent in the portal/)
  assert.equal(sent.reply_markup.inline_keyboard[0][0].web_app.url, `https://team.gullylabs.xyz/tg?to=${encodeURIComponent(`/tasks/${mine.id}`)}`)

  await pm(w, '/points', 300)
  sent = w.t.of('sendMessage').at(-1).b
  assert.match(sent.text, /You have 0 points\.\nPoints have no cash value today\./, 'no rate, no money words')
  await pm(w, '/points', 200)
  assert.match(w.t.of('sendMessage').at(-1).b.text, /Points are counted for ambassadors/)
  await pm(w, '/teamhelp', 300)
  assert.match(w.t.of('sendMessage').at(-1).b.text, /\/tasks .*\n\/proof .*\n\/points /)
  assert.equal(w.audits('tg.command').length, 5)

  // /start portal: the door, for anyone; it names nobody and nothing of the team
  assert.deepEqual(await pm(w, '/start portal', 999), { handled: true })
  sent = w.t.of('sendMessage').at(-1).b
  assert.equal(sent.reply_markup.inline_keyboard[0][0].web_app.url, 'https://team.gullylabs.xyz/tg')
  assert.match(sent.text, /You can apply there/)
  await pm(w, '/start portal', 300)
  assert.match(w.t.of('sendMessage').at(-1).b.text, /^Your tasks, messages and pay/)
  assert.deepEqual(await pm(w, '/start', 300), { handled: false }, 'a plain /start stays with the hub')

  // nobody else: a stranger, a removed person, a group chat, another person's chat id, a command with words after it
  const before = w.t.of('sendMessage').length
  assert.deepEqual(await pm(w, '/tasks', 999), { handled: false })
  c.removeMember?.(w.db, T0, w.owner, w.amb.id) ?? w.db.prepare("update members set status = 'removed' where id = ?").run(w.amb.id)
  assert.deepEqual(await pm(w, '/tasks', 300), { handled: false })
  assert.deepEqual(await w.up({ message: { text: '/tasks', from: { id: 200, is_bot: false }, chat: { id: 300, type: 'private' } } }), { handled: false }, 'the chat must be the sender\'s own')
  assert.deepEqual(await w.cmd('/tasks', 200), { handled: false }, 'never in a group')
  assert.deepEqual(await w.cmd('/points', 200), { handled: false })
  assert.equal(w.t.of('sendMessage').length, before, 'nothing was sent to any of them')
})

test('group posts: new tasks as one count and approvals by title, only when the owner switched posts on, never a person or points', async () => {
  const w = await ready()
  const post = (at) => g.postTaskNews(w.db, at, TOKEN, { fetchImpl: w.t.fetchImpl })
  // off: nothing is sent and nothing is saved up
  c.createTask(w.db, T0 + 1, w.owner, { template: 'forum_post', product: 'zayden', title: 'Before the switch' })
  assert.deepEqual(await post(T0 + 2), { sent: 0 })
  g.setAnnounce(w.db, T0 + 3, w.owner, true)
  assert.deepEqual(await post(T0 + 4), { sent: 0 }, 'no backlog when it is switched on')
  tg.link(w.db, T0, w.amb, { id: '300', username: 'amb_tg' })
  c.createTask(w.db, T0 + 10, w.owner, { template: 'forum_post', product: 'zayden', title: 'One' })
  c.createTask(w.db, T0 + 11, w.owner, { template: 'forum_post', product: 'zayden', title: 'Two' })
  const held = c.createTask(w.db, T0 + 12, w.owner, { template: 'forum_post', product: 'routerhouse', title: 'Held by amb', assigneeId: w.amb.id })
  assert.deepEqual(await post(T0 + 20), { sent: 1 })
  let m = w.t.of('sendMessage').at(-1).b
  assert.equal(Number(m.chat_id), CHAT)
  assert.equal(m.text, '2 new tasks are open to take.')
  assert.equal(m.disable_notification, true)
  assert.deepEqual(await post(T0 + 30), { sent: 0 }, 'told once')
  w.db.prepare("update tasks set status = 'approved', decided_at = ?, decided_by = ? where id = ?").run(T0 + 40, w.owner.id, held.id)
  w.db.prepare("insert into points (ts, member_id, kind, ref, points) values (?,?,?,?,?)").run(T0 + 40, w.amb.id, 'post', `task:${held.id}`, 5)
  assert.deepEqual(await post(T0 + 50), { sent: 1 })
  m = w.t.of('sendMessage').at(-1).b
  assert.equal(m.text, '1 task was approved:\n• Held by amb')
  assert.ok(!/amb@|amb_tg|points|\$/.test(m.text), 'no person, no points, no money in the group')
  assert.deepEqual(await post(T0 + 60), { sent: 0 })
  // a send that fails is tried again
  c.createTask(w.db, T0 + 70, w.owner, { template: 'forum_post', product: 'zayden', title: 'Three' })
  const bad = { fetchImpl: async () => ({ ok: false, status: 500, json: async () => ({ ok: false }) }) }
  assert.deepEqual(await g.postTaskNews(w.db, T0 + 80, TOKEN, bad), { sent: 0 })
  assert.deepEqual(await post(T0 + 90), { sent: 1 })
  // without a token nothing is called
  assert.deepEqual(await g.postTaskNews(w.db, T0 + 100, '', { fetchImpl: async () => assert.fail('no call') }), { sent: 0 })
})

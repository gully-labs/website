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
import * as q from '../server/questions.mjs'
import { startRoute } from '../server/tgbot.mjs'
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
    if (!chat && Number(b.chat_id) > 0 && method === 'sendMessage') return ok({ message_id: 900 + ++n }) // a private chat
    if (!chat) return no(400, 'Bad Request: chat not found')
    const me = chat.members.get(BOT)
    const need = (r) => me?.status === 'administrator' && me[r]
    if (method === 'getChat') return ok({ id: Number(b.chat_id), type: chat.type, title: chat.title, ...chat.full })
    if (method === 'getChatMember') return ok(chat.members.get(Number(b.user_id)) ?? { status: 'left', user: { id: Number(b.user_id), is_bot: false } })
    if (method === 'getChatAdministrators') return ok([...chat.members.values()].filter((m) => ['creator', 'administrator'].includes(m.status)))
    if (method === 'getChatMemberCount') return ok(chat.members.size)
    if (method === 'createChatInviteLink') return need('can_invite_users') ? ok({ invite_link: `https://t.me/+test${++n}`, creates_join_request: b.creates_join_request, expire_date: b.expire_date }) : no(400, 'Bad Request: not enough rights')
    if (method === 'approveChatJoinRequest') return (put(Number(b.chat_id), Number(b.user_id), 'member'), ok(true))
    if (method === 'banChatMember') return need('can_restrict_members') ? (put(Number(b.chat_id), Number(b.user_id), 'kicked'), ok(true)) : no(400, 'Bad Request: not enough rights')
    if (method === 'unbanChatMember') return (put(Number(b.chat_id), Number(b.user_id), 'left'), ok(true))
    if (method === 'sendMessage') return ok({ message_id: 900 + ++n })
    if (method === 'sendAnimation') return ok({ message_id: 900 + ++n, animation: { file_id: 'F', file_unique_id: 'U' } })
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
  w.atConfirm = w.t.calls.slice()
  w.t.calls.length = 0
  return w
}
const grp = (db) => one(db, 'select * from tg_group where id = 1')
const view = (w, me, at = T0) => g.view(w.db, at, me, TOKEN, { fetchImpl: w.t.fetchImpl })
const jr = (id, chat = CHAT, extra = {}) => ({ chat_join_request: { chat: { id: chat, type: 'supergroup' }, from: { id, is_bot: false, first_name: `u${id}`, ...extra }, date: 1 } })

test('the shared bot: the portal calls only the listed methods, each for one chat, and never reads updates', async () => {
  // on purpose, 2026-12-28: the group's own command list (one chat, below) and the bot's own cards (Close)
  assert.deepEqual([...g.GROUP_METHODS].sort(), ['answerCallbackQuery', 'approveChatJoinRequest', 'banChatMember', 'createChatInviteLink', 'declineChatJoinRequest', 'deleteMessage', 'deleteMyCommands', 'editMessageText', 'getChat', 'getChatAdministrators', 'getChatMember', 'getChatMemberCount', 'pinChatMessage', 'revokeChatInviteLink', 'sendAnimation', 'sendMessage', 'setChatDescription', 'setChatPermissions', 'setChatPhoto', 'setChatTitle', 'setMyCommands', 'unbanChatMember', 'unpinChatMessage'])
  const src = fs.readFileSync(new URL('../server/tggroup.mjs', import.meta.url), 'utf8')
  const used = new Set([...src.matchAll(/'((?:get|set|create|revoke|approve|decline|ban|unban|send|pin|unpin|delete|edit|leave|promote|restrict|export|answer)[A-Z][A-Za-z]+)'/g)].map((m) => m[1]))
  assert.deepEqual([...used].sort(), [...g.GROUP_METHODS].sort(), 'every method named in the file is on the list, and the list has nothing unused')
  assert.equal(src.match(/api\.telegram\.org/g).length, 1, 'one place builds the Bot API address')
  await assert.rejects(() => g.botApi(TOKEN, async () => assert.fail('no call'))('setMyDescription', {}), /not a method the portal may call/)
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
  assert.deepEqual([o.groupState, o.needs.length, o.announce], ['on', 0, true])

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
  assert.ok(w.t.of('sendMessage').every((x) => x.b.chat_id === 100), 'the owner is told in private, the group stays quiet')
  assert.equal(grp(w.db).pending_chat_id, null)
  assert.ok(grp(w.db).code_hash, 'the code is still good for the second try')
  await g.handleUpdate(w.db, T0 + g.CODE_MS + 1, TOKEN, { message: { text: `/teamgroup ${code}`, from: { id: 100 }, chat: { id: CHAT, type: 'supergroup' } } }, { fetchImpl: w.t.fetchImpl })
  assert.match(w.t.of('sendMessage').at(-1).b.text, /not valid or is over 10 minutes old/)
  assert.equal(grp(w.db).pending_chat_id, null)
  // a group anyone can open by its public link is never the team's
  const p = world()
  p.t.chats.get(CHAT).full = { username: 'open_group' }
  const line = `/teamgroup ${g.newCode(p.db, T0, p.owner).code}`
  await p.cmd(line)
  assert.match(p.t.of('sendMessage').at(-1).b.text, /public link/)
  assert.equal(grp(p.db).pending_chat_id, null)
  p.t.chats.get(CHAT).full = {}
  await p.cmd(line)
  p.t.chats.get(CHAT).full = { username: 'open_group' }
  await assert.rejects(() => g.confirm(p.db, T0, p.owner, TOKEN, g.botApi(TOKEN, p.t.fetchImpl)), (e) => e.code === 'public_group')
  assert.equal(grp(p.db).state, 'pending')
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
  assert.deepEqual(steps.map((s) => [s.key, s.ok]), [['title', true], ['description', true], ['photo', true], ['permissions', true], ['welcome', true], ['pin', true], ['rights', true], ['private', true], ['history', true], ['topics', true]])
  assert.equal(w.t.of('setChatPhoto')[0].b.photo.size, fs.statSync(photoFile).size)
  const p = w.t.of('setChatPermissions')[0].b.permissions
  assert.deepEqual([p.can_send_messages, p.can_invite_users, p.can_change_info, p.can_pin_messages], [true, false, false, false], 'people come in through the portal, not through each other')
  const welcome = w.t.of('sendAnimation')[0].b
  assert.equal(welcome.chat_id, String(CHAT))
  assert.ok(welcome.caption.replace(/<[^>]+>/g, '').split('\n').length <= 3)
  const kb = JSON.parse(welcome.reply_markup).inline_keyboard
  assert.deepEqual(kb.map((r) => r.length), [2, 2, 1])
  for (const u of kb.flat()) assert.ok(startRoute(new URL(u.url).searchParams.get('start')), `${u.text} opens a screen`)
  assert.doesNotMatch(JSON.stringify(welcome), /0x[0-9a-f]{6}|@x\.org|\$\d/i)
  assert.ok(kb.flat().every((b) => b.url && !b.web_app), 'Telegram refuses Mini App buttons in groups')
  await g.setup(w.db, T0, w.owner, TOKEN, { fetchImpl: w.t.fetchImpl, photoFile })
  assert.equal(w.t.of('sendAnimation').length, 1, 'no second card')
  // a newer card takes the place of an older one: sent, pinned, and the old one unpinned
  const old = grp(w.db).welcome_msg_id
  run(w.db, "update alert_cursors set value = 'older' where key = 'tgg_card'")
  await g.setup(w.db, T0, w.owner, TOKEN, { fetchImpl: w.t.fetchImpl, photoFile })
  assert.equal(w.t.of('sendAnimation').length, 2)
  assert.equal(w.t.of('unpinChatMessage')[0].b.message_id, old)
  assert.equal(w.t.of('pinChatMessage').at(-1).b.message_id, grp(w.db).welcome_msg_id)
  assert.equal(w.t.of('sendMessage').filter((x) => x.b.chat_id === String(CHAT)).length, 0)
  // what only the owner can set in Telegram is said
  w.t.chats.get(CHAT).full = { has_visible_history: true, is_forum: true, username: 'x_y_z' }
  const s3 = (await g.setup(w.db, T0, w.owner, TOKEN, { fetchImpl: w.t.fetchImpl, photoFile })).steps
  assert.deepEqual(s3.filter((s) => !s.ok).map((s) => s.key), ['private', 'history', 'topics'])
  assert.equal(grp(w.db).title, g.GROUP_TITLE)

  const w2 = await ready({ rights: { can_invite_users: true } })
  const s2 = (await g.setup(w2.db, T0, w2.owner, TOKEN, { fetchImpl: w2.t.fetchImpl, photoFile })).steps
  assert.deepEqual(s2.filter((s) => !s.ok).map((s) => s.key), ['title', 'description', 'photo', 'permissions', 'pin', 'rights'])
  const w3 = await ready({ rights: { ...ALL_RIGHTS, can_manage_chat: true, can_delete_messages: true } })
  const s4 = (await g.setup(w3.db, T0, w3.owner, TOKEN, { fetchImpl: w3.t.fetchImpl, photoFile })).steps
  assert.deepEqual(s4.filter((s) => !s.ok).map((s) => [s.key, s.why]), [['rights', 'Switch off: Delete messages.']])
  assert.ok(g.GROUP_DESCRIPTION.length <= 255)
  assert.match(s2[0].why, /Change group info/)
  assert.equal(w2.t.of('setChatTitle').length + w2.t.of('setChatPermissions').length + w2.t.of('pinChatMessage').length, 0, 'a step without its right is not even tried')
})

test('a command in the team group gets one line and one button there, for every kind of person; announcements only when switched on', async () => {
  const w = await ready()
  const card = async (text, from) => {
    const out = await w.cmd(text, from)
    assert.equal(out.handled, true, text)
    if (!out.after) return null
    await out.after()
    const x = w.t.of('sendMessage').at(-1).b
    assert.equal(String(x.chat_id), String(CHAT))
    return [x.text, new URL(x.reply_markup.inline_keyboard[0][0].url).searchParams.get('start')]
  }
  assert.deepEqual(await card('/today', 200), ['Open tasks are in our private chat.', 'tm-open'])
  assert.deepEqual(await card('/portal@GullyLabsBot', 200), ['The team side opens in our private chat.', 'portal'])
  assert.deepEqual(await card('/pay', 200), ['Pay is only shown in our private chat.', 'tm-pay'])
  assert.deepEqual(await card('/gap TSLA', 200), ['TSLA against the real share price.', 'gap-TSLA'])
  assert.deepEqual(await card('/gap@GullyLabsBot', 200), ['Which stock? Example: /gap NVDA', 'go-gap'])
  assert.deepEqual(await card('/tasks', 666), ['That is for people on the team.', 'apply'], 'somebody who is not on the team gets the way in')
  assert.equal(await card('/nothing', 200), null)
  // Close: a toast for somebody else, gone for the person who asked
  await card('/tasks', 200)
  const id = one(w.db, 'select message_id m from tg_cards').m
  const press = async (from, data = 'tm:x') => {
    const out = await w.up({ callback_query: { id: 'q', data, from: { id: from }, message: { message_id: id, chat: { id: CHAT, type: 'supergroup' } } } })
    await out.after?.()
    return out.handled
  }
  await press(666)
  assert.match(w.t.of('answerCallbackQuery').at(-1).b.text, /Only the person who asked/)
  assert.ok(one(w.db, 'select 1 from tg_cards'))
  await press(200)
  assert.equal(one(w.db, 'select 1 from tg_cards'), undefined)
  assert.equal(w.t.of('deleteMessage').at(-1).b.message_id, id)
  assert.equal(await press(200, 'tm:takeit:1'), false, 'no other button of ours works in a group')
  // the command list belongs to this one chat, and goes when the group is given up
  const set = w.atConfirm.find((x) => x.method === 'setMyCommands').b
  assert.deepEqual([set.scope.type, String(set.scope.chat_id), set.commands.map((c) => c.command).join()], ['chat', String(CHAT), 'tasks,proof,pay,invite,tutorial,menu,help'])
  assert.deepEqual(await w.up({ chat_check: { id: CHAT } }), { handled: true })
  assert.deepEqual(await w.up({ chat_check: { id: OTHER } }), { handled: false })
  assert.deepEqual(await w.cmd('/today', 666, OTHER), { handled: false }, 'another group: the hub goes on as before')

  const news = { id: 1, title: 'Call at 9', text: 'Same link as always.', author: 'Owner', roles: null }
  assert.throws(() => g.setAnnounce(w.db, T0, w.emp, true), (e) => e.code === 'forbidden')
  g.setAnnounce(w.db, T0, w.owner, false)
  assert.equal(g.postNews(w.db, T0, news), false, 'posts are off')
  g.setAnnounce(w.db, T0, w.owner, true)
  assert.equal(g.postNews(w.db, T0, { ...news, roles: ['ambassador'] }), false, 'an announcement for some roles never goes to the whole group')
  assert.equal(g.postNews(w.db, T0, news), true)
  assert.equal(g.postNews(w.db, T0, news), false, 'queued once')
  await g.forget(w.db, T0, w.owner, g.botApi(TOKEN, w.t.fetchImpl))
  assert.deepEqual(w.t.of('deleteMyCommands').at(-1).b.scope, { type: 'chat', chat_id: String(CHAT) })
})

test('the owner is told in private when an admin or the bot changes, or a stranger gets in; ordinary joins are quiet', async () => {
  const w = await ready()
  const told = () => w.t.of('sendMessage').filter((x) => x.b.chat_id === 100).map((x) => x.b.text)
  const n = told().length
  const change = (id, was, is) => w.up({ chat_member: { chat: { id: CHAT }, old_chat_member: { user: { id, first_name: 'Kim' }, ...was }, new_chat_member: { user: { id, first_name: 'Kim' }, ...is } } })
  await change(200, { status: 'left' }, { status: 'member' })
  assert.equal(told().length, n, 'a teammate')
  await change(555, { status: 'left' }, { status: 'member' })
  assert.match(told().at(-1), /Kim got in and is not linked/)
  await change(200, { status: 'member' }, { status: 'administrator', can_pin_messages: true })
  assert.match(told().at(-1), /now an admin/)
  await change(200, { status: 'administrator', can_pin_messages: true }, { status: 'administrator', can_pin_messages: true, can_promote_members: true })
  assert.match(told().at(-1), /admin rights of Kim changed/)
  w.t.chats.get(CHAT).members.get(BOT).can_restrict_members = false
  await w.up({ my_chat_member: { chat: { id: CHAT }, new_chat_member: {} } })
  assert.match(told().at(-1), /lacks: Ban users/)
  assert.equal(told().length, n + 4)
  assert.equal(w.t.of('sendMessage').filter((x) => Number(x.b.chat_id) === CHAT).length, 0)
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

/* ---- posts in the group, questions and reminders (owner 2026-12-28); a member's own screens: test-tgbot.mjs ---- */
const at = (s) => Date.parse(s)
const TUE = at('2026-12-29T18:00:00Z') // 10 AM Pacific
test('group posts: one card for new tasks, the pay run without names or amounts, one reminder a week, each once; quiet at night', async () => {
  const w = await ready()
  const post = (t, o = { fetchImpl: w.t.fetchImpl }) => g.groupPosts(w.db, t, TOKEN, o)
  const task = (t, title) => c.createTask(w.db, t, w.owner, { template: 'forum_post', product: 'zayden', title })
  const said = () => w.t.of('sendMessage').filter((x) => Number(x.b.chat_id) === CHAT)
  g.setAnnounce(w.db, TUE, w.owner, false)
  task(TUE + 1, 'Before the switch')
  assert.deepEqual(await post(TUE + 2), { sent: 0 })
  g.setAnnounce(w.db, TUE + 3, w.owner, true)
  assert.deepEqual(await post(TUE + 4), { sent: 0 }, 'no backlog when it is switched on')
  const only = task(TUE + 10, 'Write one reply')
  assert.deepEqual(await post(TUE + 20), { sent: 1 })
  assert.equal(said().at(-1).b.text, 'New task: Write one reply')
  assert.deepEqual(said().at(-1).b.reply_markup.inline_keyboard, [[{ text: 'Take it', url: `https://t.me/GullyLabsBot?start=tm-take-${only.id}` }]])
  assert.deepEqual(await post(TUE + 30), { sent: 0 }, 'told once')

  // Telegram is down: it waits and goes out later, once
  task(TUE + 40, 'Two')
  assert.deepEqual(await post(TUE + 50, { fetchImpl: async () => ({ ok: false, status: 500, json: async () => ({ ok: false }) }) }), { sent: 0 })
  assert.deepEqual(await post(TUE + 60), { sent: 1 })

  // the pay run: paid from the owner's own wallet, all of it. No name, no amount
  w.db.prepare("insert into batches (month, created_at, created_by, status, total_cents, safe, file_json, payer_kind) values ('2026-12', ?, ?, 'partial', 12345, '0x', '{}', 'eoa')").run(TUE, w.owner.id)
  assert.deepEqual(await post(TUE + 70), { sent: 0 }, 'not before all of it is paid')
  w.db.prepare("update batches set status = 'paid'").run()
  assert.deepEqual(await post(TUE + 80), { sent: 1 })
  assert.equal(said().at(-1).b.text, "Monday's pay run is sent.")

  // 11 PM Pacific: nothing, and the night's tasks are one card at 8 AM
  const NIGHT = at('2026-12-30T07:00:00Z')
  task(NIGHT - 5, 'Three'); task(NIGHT - 4, 'Four')
  g.postNews(w.db, NIGHT, { id: 7, title: 'Call at 9', text: 'Same link.', author: 'Owner', roles: null })
  assert.deepEqual(await post(NIGHT), { sent: 0 })
  assert.deepEqual(await post(at('2026-12-30T15:59:00Z')), { sent: 0 }, '7:59 AM')
  assert.deepEqual(await post(at('2026-12-30T16:00:00Z')), { sent: 2 }, '8 AM')
  assert.deepEqual(said().slice(-2).map((x) => x.b.text).sort(), ['2 new tasks are open to take.', 'Call at 9\n\nSame link.\n\nOwner, Gully Labs'])
  // Wednesday 10 AM: the week's one reminder
  assert.deepEqual(await post(at('2026-12-30T18:00:00Z')), { sent: 1 })
  assert.equal(said().at(-1).b.text, '5 tasks are still open to take this week.')
  assert.deepEqual(await post(at('2026-12-30T22:00:00Z')), { sent: 0 })
  assert.deepEqual([g.quietHours(at('2026-12-30T04:59:00Z')), g.quietHours(at('2026-12-30T05:00:00Z'))], [false, true], 'from 9 PM')

  // an announcement deleted while it waited is not sent
  const n = Number(w.db.prepare("insert into announcements (author_id, title, body, created_at, deleted_at) values (?, 'x', 'y', ?, ?)").run(w.owner.id, NIGHT, NIGHT + 1).lastInsertRowid)
  g.postNews(w.db, at('2026-12-30T22:00:00Z'), { id: n, title: 'Oops', text: 'no', author: 'Owner', roles: null })
  assert.deepEqual(await post(at('2026-12-30T22:01:00Z')), { sent: 0 })

  // nothing private in anything the group ever got
  for (const x of said()) assert.doesNotMatch(JSON.stringify(x.b), /emp_tg|@x\.org|0x[0-9a-f]{6}|\$\s?\d|USDC|points/i)
  assert.deepEqual(await g.groupPosts(w.db, TUE, '', { fetchImpl: async () => assert.fail('no call') }), { sent: 0 })
})

test('remind: the owner only, one private message a day, only what is left, never to somebody the bot cannot reach', async () => {
  const w = await ready()
  const out = () => all(w.db, "select member_id m, text t, link l from tg_outbox where kind = 'remind'").map((x) => ({ ...x }))
  assert.throws(() => g.remind(w.db, T0, w.emp, w.emp.id), (e) => e.code === 'forbidden')
  assert.throws(() => g.remind(w.db, T0, w.owner, w.amb.id), (e) => e.code === 'not_linked')
  g.remind(w.db, T0, w.owner, w.emp.id)
  assert.deepEqual(out(), [{ m: w.emp.id, t: 'A reminder from Gully Labs: please join the team group and set your payout wallet. It takes a minute.', l: '/group' }])
  assert.throws(() => g.remind(w.db, T0 + 1000, w.owner, w.emp.id), (e) => e.code === 'reminded')
  g.remind(w.db, T0 + D + 1, w.owner, w.emp.id)
  assert.equal(out().length, 2)
  const o = (await view(w, w.owner)).owner
  assert.deepEqual(o.roster.map((p) => [p.linked, p.inGroup, p.wallet]), [[true, false, false], [false, false, false]])
  assert.equal((await view(w, w.emp)).owner, undefined)
})

test('questions: seen by the one who asked and the owner; the answer goes to them in private; a key is refused', () => {
  const w = world()
  q.ask(w.db, T0, w.emp, { text: 'How do I send proof?' })
  assert.equal(q.list(w.db, w.amb).items.length, 0)
  assert.equal(q.list(w.db, w.owner).items[0].who, 'emp')
  const mine = q.list(w.db, w.emp).items[0]
  assert.equal(mine.who, undefined)
  assert.throws(() => q.answer(w.db, T0, w.emp, { id: mine.id, text: 'no' }), (e) => e.code === 'forbidden')
  q.answer(w.db, T0 + 1, w.owner, { id: mine.id, text: 'Open the task and press Send.' })
  assert.throws(() => q.answer(w.db, T0 + 2, w.owner, { id: mine.id, text: 'again' }), (e) => e.code === 'answered')
  assert.equal(q.list(w.db, w.emp).items[0].answer, 'Open the task and press Send.')
  const box = all(w.db, "select member_id m, kind k from tg_outbox where kind in ('question','answer')")
  assert.deepEqual(box.map((x) => [x.m, x.k]), [[w.owner.id, 'question'], [w.emp.id, 'answer']])
  assert.throws(() => q.ask(w.db, T0, w.emp, { text: `my key ${'ab'.repeat(32)}` }), (e) => e.code === 'looks_secret')
  q.ask(w.db, T0, w.emp, { text: `see https://basescan.org/tx/0x${'ab'.repeat(32)}` })
  for (let i = 0; i < 3; i++) q.ask(w.db, T0, w.emp, { text: `more ${i}` })
  assert.throws(() => q.ask(w.db, T0, w.emp, { text: 'one too many' }), (e) => e.code === 'slow_down')
})

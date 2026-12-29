// Team communication: the Team room, one-to-one messages, a thread on each task, announcements and who is online.
// Rules only, no HTTP (chat-http.mjs has the routes and the live stream), so every rule has a test (scripts/test-chat.mjs).
//
//   who reads what   the Team room: every active member. One-to-one: the two people in it, nobody else; no admin call
//                    returns those messages. A task thread: whoever may open the task (core.seesTask).
//   order            one row in chat_events per change, with an ever-growing id. A browser asks for "what came after N",
//                    over the live stream or by polling, so a dropped connection never loses or doubles a message.
//   text             stored as typed, plain text only. The browser escapes it. Anything that looks like a key or
//                    recovery words is refused before it is written (web/secrets.js) and never logged.
//   kept             12 months (cleanup() runs once a day). A member's messages go with their account (forgetMember).
//   Telegram         alerts say who and where, never what was written. The one exception is an announcement whose writer
//                    ticked "Also send it on Telegram": then its words go to the people it is for. Answers come back here.
import { all, one, ROLES, run, tx } from './db.mjs'
import { audit, DAY, fail, needOwner, seesTask } from './core.mjs'
import { isMail, queue } from './telegram.mjs'
import { looksSecret } from '../web/secrets.js'
import { WORDS } from '../web/vendor/bip39-english.js'

const WORD_SET = new Set(WORDS.split(' '))
export const LIMITS = Object.freeze({ text: 4000, title: 120, announcement: 4000, page: 50, keepDays: 365, eventDays: 3, activeMs: 120_000, alertMaxAgeMs: 3_600_000 })
/** Telegram alert kinds a member can switch on and off one by one. */
export const ALERTS = Object.freeze({ chat_dm: 'Direct messages', chat_mention: 'Mentions', chat_news: 'Announcements', chat_comment: 'Task comments' })
const KINDS = Object.keys(ALERTS)
const SENT = [...KINDS, 'news'] // 'news' = an announcement sent in full, see announce()
const isManager = (m) => m.role === 'owner' || m.role === 'lead'
const named = (m) => (isMail(m?.name) ? '' : String(m?.name ?? '').trim()) || String(m?.email ?? '').split('@')[0] || 'Someone'
const memberRow = (db, id) => one(db, 'select * from members where id = ?', Number(id))
const activeMembers = (db) => all(db, "select * from members where status = 'active' order by name, id")

/* ------------------------------------------------------------------- text --- */

/** Plain text, line breaks kept: control and direction-changing characters go, the ends are trimmed. */
export function cleanText(v, max, what = 'The message') {
  const s = String(v ?? '')
    .replace(/\r\n?/g, '\n')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, (c) => (c === '\t' ? ' ' : ''))
    .replace(/\n{4,}/g, '\n\n\n')
    .trim()
  if (!s) fail(400, 'empty', `${what} is empty.`)
  if (s.length > max) fail(400, 'too_long', `${what} is too long (${max.toLocaleString('en-US')} characters at most).`)
  const bad = looksSecret(s, WORD_SET)
  if (bad) fail(422, 'looks_secret', bad.message)
  return s
}

/* ------------------------------------------------------------------ rooms --- */

const teamRoom = (db, now) => {
  const r = one(db, "select * from chat_rooms where kind = 'team'")
  if (r) return r
  run(db, "insert or ignore into chat_rooms (kind, ref, created_at) values ('team', 'team', ?)", now)
  return one(db, "select * from chat_rooms where kind = 'team'")
}
const taskOf = (db, id) => one(db, 'select * from tasks where id = ?', Number(id))
function maySee(db, me, room) {
  if (!room || me.status !== 'active') return false
  if (room.kind === 'team') return true
  if (room.kind === 'direct') return room.a_id === me.id || room.b_id === me.id
  const t = taskOf(db, room.task_id)
  return !!t && seesTask(me, t)
}
/** The room, or the same 404 whether it does not exist or is not yours: the answer never tells which. */
function roomFor(db, me, id) {
  const room = one(db, 'select * from chat_rooms where id = ?', Number(id) || 0)
  return maySee(db, me, room) ? room : fail(404, 'not_found', 'No such conversation.')
}
const otherId = (room, me) => (room.a_id === me.id ? room.b_id : room.a_id)
/** Everyone who may be named or told in a room. */
function people(db, room) {
  if (room.kind === 'team') return activeMembers(db)
  if (room.kind === 'direct') return activeMembers(db).filter((m) => m.id === room.a_id || m.id === room.b_id)
  const t = taskOf(db, room.task_id)
  return t ? activeMembers(db).filter((m) => seesTask(m, t)) : []
}

export function openDirect(db, now, me, memberId) {
  const other = memberRow(db, memberId)
  if (!other || other.status !== 'active') fail(404, 'not_found', 'That person is not on the team.')
  if (other.id === me.id) fail(400, 'self', 'You cannot message yourself.')
  const [a, b] = me.id < other.id ? [me.id, other.id] : [other.id, me.id]
  run(db, "insert or ignore into chat_rooms (kind, ref, a_id, b_id, created_at) values ('direct', ?, ?, ?, ?)", `${a}:${b}`, a, b, now)
  return { id: one(db, "select id from chat_rooms where kind = 'direct' and ref = ?", `${a}:${b}`).id }
}
/** The thread of a task. Made when the first comment is written; before that it reads as an empty one. */
function taskRoom(db, now, me, taskId, make) {
  const t = taskOf(db, taskId)
  if (!t || !seesTask(me, t)) fail(404, 'not_found', 'No such task.')
  if (make) run(db, "insert or ignore into chat_rooms (kind, ref, task_id, created_at) values ('task', ?, ?, ?)", `t${t.id}`, t.id, now)
  return one(db, "select * from chat_rooms where kind = 'task' and task_id = ?", t.id)
}

const readRow = (db, me, room) => one(db, 'select * from chat_reads where member_id = ? and room_id = ?', me.id, room.id)
// In the Team room a new member starts at the day they joined; in the others everything counts.
const unreadOf = (db, me, room, rd) =>
  one(db, `select count(*) n, count(mm.member_id) named from chat_messages m left join chat_mentions mm on mm.message_id = m.id and mm.member_id = ?
    where m.room_id = ? and m.id > ? and m.author_id != ? and m.deleted_at is null and m.created_at >= ?`, me.id, room.id, rd?.last_read ?? 0, me.id, room.kind === 'team' ? Number(me.joined_at ?? 0) : 0)

/* --------------------------------------------------------------- messages --- */

const snippet = (s, n = 90) => {
  const t = String(s).replace(/\s+/g, ' ').trim()
  return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t
}
function view(db, me, m) {
  const gone = !!m.deleted_at
  const author = memberRow(db, m.author_id)
  const re = m.reply_to && !gone ? one(db, 'select * from chat_messages where id = ?', m.reply_to) : null
  const t = m.task_id && !gone ? taskOf(db, m.task_id) : null
  return {
    id: m.id,
    room: m.room_id,
    authorId: m.author_id,
    author: named(author),
    mine: m.author_id === me.id,
    text: gone ? '' : m.body,
    at: m.created_at,
    edited: !gone && !!m.edited_at,
    deleted: gone,
    nonce: m.author_id === me.id ? m.nonce : undefined,
    mentions: gone ? [] : all(db, 'select x.member_id id, p.name, p.email from chat_mentions x join members p on p.id = x.member_id where x.message_id = ?', m.id).map((p) => ({ id: p.id, name: named(p) })),
    replyTo: m.reply_to && !gone ? (re && !re.deleted_at ? { id: re.id, author: named(memberRow(db, re.author_id)), text: snippet(re.body) } : { id: null, author: null, text: null }) : null,
    // the title shows only to someone who may open the task
    task: t ? { id: t.id, title: seesTask(me, t) ? t.title : null } : null,
  }
}

function roomView(db, me, room) {
  const rd = readRow(db, me, room)
  const n = unreadOf(db, me, room, rd)
  const last = one(db, 'select * from chat_messages where room_id = ? and deleted_at is null order by id desc limit 1', room.id)
  const other = room.kind === 'direct' ? memberRow(db, otherId(room, me)) : null
  const t = room.kind === 'task' ? taskOf(db, room.task_id) : null
  return {
    id: room.id,
    kind: room.kind,
    title: room.kind === 'team' ? 'Team room' : room.kind === 'direct' ? named(other) : t.title,
    withId: other?.id ?? null,
    taskId: t?.id ?? null,
    closed: !!other && other.status !== 'active',
    muted: !!rd?.muted,
    unread: Number(n.n),
    named: Number(n.named),
    lastRead: rd?.last_read ?? 0,
    last: last ? { id: last.id, author: last.author_id === me.id ? 'You' : named(memberRow(db, last.author_id)), text: snippet(last.body), at: last.created_at } : null,
  }
}

/** The Messages page: the Team room, one-to-one conversations with something in them, and task threads you were told of. */
export function listRooms(db, now, me) {
  teamRoom(db, now)
  const rows = [
    ...all(db, "select * from chat_rooms where kind = 'team'"),
    ...all(db, "select * from chat_rooms r where kind = 'direct' and (a_id = ? or b_id = ?) and exists (select 1 from chat_messages m where m.room_id = r.id)", me.id, me.id),
    ...all(db, "select r.* from chat_rooms r join chat_reads c on c.room_id = r.id and c.member_id = ? where r.kind = 'task'", me.id),
  ].filter((r) => maySee(db, me, r))
  const out = rows.map((r) => roomView(db, me, r))
  return out.sort((a, b) => (a.kind === 'team' ? -1 : b.kind === 'team' ? 1 : (b.last?.at ?? 0) - (a.last?.at ?? 0)))
}
/** The numbers on the menu. A muted conversation adds only the messages that name you. */
export function counts(db, now, me) {
  const rooms = listRooms(db, now, me)
  return { messages: rooms.reduce((a, r) => a + (r.muted ? r.named : r.unread), 0), announcements: unreadNews(db, me).length }
}

/** A page of a conversation, newest last. `before`: the oldest message id already on screen. */
export function readRoom(db, me, roomId, { before } = {}) {
  const room = roomFor(db, me, roomId)
  return page(db, me, room, before)
}
function page(db, me, room, before) {
  const top = Number(before) > 0 ? Number(before) : Number.MAX_SAFE_INTEGER
  const rows = all(db, 'select * from chat_messages where room_id = ? and id < ? order by id desc limit ?', room.id, top, LIMITS.page + 1)
  return { room: roomView(db, me, room), more: rows.length > LIMITS.page, messages: rows.slice(0, LIMITS.page).reverse().map((m) => view(db, me, m)), people: people(db, room).filter((p) => p.id !== me.id).map((p) => ({ id: p.id, name: named(p) })) }
}
export function readTaskThread(db, now, me, taskId, q = {}) {
  const room = taskRoom(db, now, me, taskId, false)
  if (room) return page(db, me, room, q.before)
  const t = taskOf(db, taskId)
  return { room: null, more: false, messages: [], people: people(db, { kind: 'task', task_id: t.id }).filter((p) => p.id !== me.id).map((p) => ({ id: p.id, name: named(p) })) }
}

const event = (db, now, kind, roomId, messageId) => run(db, 'insert into chat_events (at, kind, room_id, message_id) values (?,?,?,?)', now, kind, roomId, messageId)
const setRead = (db, memberId, roomId, id) => run(db, 'insert into chat_reads (member_id, room_id, last_read) values (?,?,?) on conflict(member_id, room_id) do update set last_read = max(last_read, excluded.last_read)', memberId, roomId, id)
/** The people a message names: only those who can open the conversation, and only when the text really has "@Name". */
function namedIn(db, me, room, text, ids) {
  const want = new Set((Array.isArray(ids) ? ids : []).slice(0, 50).map(Number))
  return want.size ? people(db, room).filter((p) => p.id !== me.id && want.has(p.id) && text.includes(`@${named(p)}`)) : []
}

export function send(db, now, me, roomId, body) {
  return write(db, now, me, roomFor(db, me, roomId), body)
}
export function comment(db, now, me, taskId, body) {
  const text = cleanText(body.text, LIMITS.text, 'The comment') // checked first: a refused comment makes no thread
  return write(db, now, me, taskRoom(db, now, me, taskId, true), { ...body, text })
}
function write(db, now, me, room, body) {
  const text = cleanText(body.text, LIMITS.text)
  const nonce = /^[A-Za-z0-9_-]{8,64}$/.test(String(body.nonce ?? '')) ? String(body.nonce) : fail(400, 'bad_nonce', 'That did not come through. Try again.')
  // the same press sent twice (a slow phone, a retry) is one message
  const have = one(db, 'select * from chat_messages where author_id = ? and nonce = ?', me.id, nonce)
  if (have) return have.room_id === room.id ? view(db, me, have) : fail(409, 'bad_nonce', 'That did not come through. Try again.')
  if (room.kind === 'direct') {
    const o = memberRow(db, otherId(room, me))
    if (o?.status !== 'active') fail(409, 'gone', `${named(o)} is no longer on the team, so new messages do not reach them.`)
  }
  let replyTo = null
  if (body.replyTo != null) {
    const r = one(db, 'select id from chat_messages where id = ? and room_id = ? and deleted_at is null', Number(body.replyTo), room.id)
    replyTo = r?.id ?? fail(400, 'bad_reply', 'The message you answer is no longer here.')
  }
  let taskId = null
  if (body.taskId != null) {
    const t = taskOf(db, body.taskId)
    taskId = t && seesTask(me, t) ? t.id : fail(400, 'bad_task', 'You cannot open that task, so it cannot be linked.')
  }
  const names = namedIn(db, me, room, text, body.mentions)
  const m = tx(db, () => {
    const id = Number(run(db, 'insert into chat_messages (room_id, author_id, nonce, reply_to, task_id, body, created_at) values (?,?,?,?,?,?,?)', room.id, me.id, nonce, replyTo, taskId, text, now).lastInsertRowid)
    for (const p of names) run(db, 'insert or ignore into chat_mentions (message_id, member_id) values (?,?)', id, p.id)
    alertsFor(db, now, me, room, id, names)
    setRead(db, me.id, room.id, id)
    event(db, now, 'message', room.id, id)
    return one(db, 'select * from chat_messages where id = ?', id)
  })
  return view(db, me, m)
}

function own(db, me, id) {
  const m = one(db, 'select * from chat_messages where id = ?', Number(id) || 0)
  if (!m || !maySee(db, me, one(db, 'select * from chat_rooms where id = ?', m.room_id))) fail(404, 'not_found', 'No such message.')
  if (m.author_id !== me.id) fail(403, 'not_yours', 'Only the person who wrote a message can change it.')
  if (m.deleted_at) fail(409, 'deleted', 'This message was deleted.')
  return m
}
export function edit(db, now, me, id, body) {
  const m = own(db, me, id)
  const text = cleanText(body.text, LIMITS.text)
  if (text === m.body) return view(db, me, m)
  const room = one(db, 'select * from chat_rooms where id = ?', m.room_id)
  const names = namedIn(db, me, room, text, body.mentions)
  tx(db, () => {
    run(db, 'update chat_messages set body = ?, edited_at = ? where id = ?', text, now, m.id)
    run(db, 'delete from chat_mentions where message_id = ?', m.id)
    for (const p of names) {
      run(db, 'insert or ignore into chat_mentions (message_id, member_id) values (?,?)', m.id, p.id)
      if (room.kind !== 'direct') tell(db, now, me, p, 'chat_mention', String(m.id), mentionLine(db, me, room), linkOf(room))
    }
    event(db, now, 'message', m.room_id, m.id)
  })
  return view(db, me, one(db, 'select * from chat_messages where id = ?', m.id))
}
/** The words are wiped, the place stays: the others see "deleted" and answers to it still make sense. */
export function remove(db, now, me, id) {
  const m = own(db, me, id)
  tx(db, () => {
    run(db, "update chat_messages set body = '', deleted_at = ?, task_id = null where id = ?", now, m.id)
    run(db, 'delete from chat_mentions where message_id = ?', m.id)
    run(db, "delete from tg_outbox where kind = 'chat_mention' and ref = ? and sent_at is null", String(m.id))
    event(db, now, 'message', m.room_id, m.id)
  })
  return view(db, me, one(db, 'select * from chat_messages where id = ?', m.id))
}
export function markRead(db, me, roomId, upTo) {
  const room = roomFor(db, me, roomId)
  const top = one(db, 'select coalesce(max(id), 0) n from chat_messages where room_id = ? and id <= ?', room.id, Number(upTo) || 0).n
  setRead(db, me.id, room.id, Number(top))
  return roomView(db, me, room)
}
export function mute(db, me, roomId, on) {
  const room = roomFor(db, me, roomId)
  run(db, 'insert into chat_reads (member_id, room_id, last_read, muted) values (?,?,0,?) on conflict(member_id, room_id) do update set muted = excluded.muted', me.id, room.id, on ? 1 : 0)
  if (on) run(db, "delete from tg_outbox where member_id = ? and kind in ('chat_dm','chat_comment') and ref like ? and sent_at is null", me.id, `${room.id}:%`)
  return roomView(db, me, room)
}

/* ---------------------------------------------------------------- changes --- */

export const lastEvent = (db) => Number(one(db, 'select coalesce(max(id), 0) n from chat_events').n)
/**
 * What changed after event `after`, for this member. A message carries its state now, so an edit and its message can
 * never arrive in the wrong order. `reset`: the browser was away longer than the log is kept and must load again.
 */
export function changes(db, me, after, limit = 200) {
  const from = Number(after) || 0
  const top = lastEvent(db)
  const first = one(db, 'select min(id) n from chat_events').n
  if (from > top || (first != null && from < Number(first) - 1) || (first == null && from !== top)) return { cursor: top, reset: true, items: [], more: false }
  const rows = all(db, 'select * from chat_events where id > ? order by id limit ?', from, limit)
  const items = []
  const done = new Set()
  let reset = false
  for (const e of rows) {
    if (e.kind === 'reset') reset = true
    if (e.kind === 'news' && !done.has('news')) (done.add('news'), items.push({ kind: 'news' }))
    if (e.kind !== 'message' || done.has(e.message_id)) continue
    done.add(e.message_id)
    const room = one(db, 'select * from chat_rooms where id = ?', e.room_id)
    if (!maySee(db, me, room)) continue
    const m = one(db, 'select * from chat_messages where id = ?', e.message_id)
    if (!m) continue
    items.push({ kind: 'message', roomKind: room.kind, taskId: room.task_id ?? null, muted: !!readRow(db, me, room)?.muted, message: view(db, me, m) })
  }
  return { cursor: rows.length ? Number(rows.at(-1).id) : from, reset, items, more: rows.length === limit }
}

/* --------------------------------------------------------------- presence --- */

export function here(db, now, me) {
  run(db, 'update members set here_at = ? where id = ?', now, me.id)
}
const isActive = (now, m) => now - Number(m.here_at ?? 0) < LIMITS.activeMs
/** Everyone on the team. Someone who chose to look offline has no dot and no time, whatever they are doing. */
export function team(db, now, me) {
  return activeMembers(db)
    .filter((m) => m.id !== me.id)
    .map((m) => ({ id: m.id, name: named(m), role: m.role, online: !m.hide_online && isActive(now, m), seenAt: m.hide_online || !m.here_at ? null : Math.floor(m.here_at / 60_000) * 60_000 }))
}
export const onlineIds = (db, now) => activeMembers(db).filter((m) => !m.hide_online && isActive(now, m)).map((m) => m.id)

/* ---------------------------------------------------------------- choices --- */

const offKinds = (m) => new Set(String(m.chat_alerts_off ?? '').split(',').filter((k) => KINDS.includes(k)))
export function choices(db, memberId) {
  const m = memberRow(db, memberId)
  const off = offKinds(m)
  return { hideOnline: !!m.hide_online, alerts: KINDS.map((k) => ({ kind: k, label: ALERTS[k], on: !off.has(k) })) }
}
export function setChoices(db, me, body) {
  if (typeof body.hideOnline === 'boolean') run(db, 'update members set hide_online = ? where id = ?', body.hideOnline ? 1 : 0, me.id)
  if (body.alerts && typeof body.alerts === 'object') {
    const off = offKinds(memberRow(db, me.id))
    for (const k of KINDS) if (typeof body.alerts[k] === 'boolean') body.alerts[k] ? off.delete(k) : off.add(k)
    run(db, 'update members set chat_alerts_off = ? where id = ?', [...off].join(','), me.id)
    for (const k of off) run(db, 'delete from tg_outbox where member_id = ? and kind = ? and sent_at is null', me.id, k)
  }
  return choices(db, me.id)
}

/* ---------------------------------------------------------- announcements --- */

// "Everyone" is the team as it was when it was written: a person who joins later finds it on the page, not on Home.
const forRole = (a, role) => !a.roles || a.roles.split(',').includes(role)
const audience = (db, a) => activeMembers(db).filter((m) => m.id !== a.author_id && Number(m.joined_at ?? 0) <= a.created_at && forRole(a, m.role))
const maySeeNews = (me, a) => a.author_id === me.id || me.role === 'owner' || forRole(a, me.role)
const unreadNews = (db, me) => all(db, 'select a.* from announcements a where a.deleted_at is null and a.author_id != ? and a.created_at >= ? and not exists (select 1 from announcement_reads r where r.announcement_id = a.id and r.member_id = ?) order by a.id desc', me.id, Number(me.joined_at ?? 0), me.id).filter((a) => forRole(a, me.role))
function newsView(db, me, a) {
  const mine = a.author_id === me.id
  const out = { id: a.id, title: a.title, text: a.body, author: named(memberRow(db, a.author_id)), authorId: a.author_id, mine, at: a.created_at, roles: a.roles ? a.roles.split(',') : null, read: mine || !!one(db, 'select 1 from announcement_reads where announcement_id = ? and member_id = ?', a.id, me.id), canDelete: mine || me.role === 'owner' }
  if (mine) {
    // who has read it, for the writer only; names, never times
    const read = new Set(all(db, 'select member_id from announcement_reads where announcement_id = ?', a.id).map((r) => r.member_id))
    out.readers = audience(db, a).map((m) => ({ id: m.id, name: named(m), read: read.has(m.id) }))
    if (a.telegram) {
      const t = all(db, "select sent_at, error from tg_outbox where kind = 'news' and ref = ?", String(a.id))
      out.telegram = { total: t.length, sent: t.filter((r) => r.sent_at && !r.error).length, failed: t.filter((r) => r.sent_at && r.error).length }
    }
  }
  return out
}
export const canAnnounce = isManager
const reachable = (m) => !!m.tg_user_id && m.tg_alerts !== 0 && !offKinds(m).has('chat_news')
/** For the form: how many people each role has, and how many of them Telegram reaches. Numbers only, no names. */
const reach = (db, me) => ROLES.map((role) => { const l = activeMembers(db).filter((m) => m.role === role && m.id !== me.id); return { role, people: l.length, telegram: l.filter(reachable).length } }).filter((r) => r.people)
export function news(db, me, { bot = false } = {}) {
  const list = all(db, 'select * from announcements where deleted_at is null order by id desc limit 100').filter((a) => maySeeNews(me, a)).map((a) => newsView(db, me, a))
  return { canWrite: isManager(me), ...(isManager(me) ? { reach: reach(db, me), bot, tgMax: TG_TEXT } : {}), list }
}
export const homeNews = (db, me) => unreadNews(db, me).slice(0, 3).map((a) => newsView(db, me, a))
export const TG_TEXT = 3400 // Telegram takes 4,096 characters a message; the title and the last line need the rest
/** The message as Telegram shows it: the writer's own words, and where to answer. */
export const telegramText = (from, title, text) => `${title}\n\n${text.length > TG_TEXT ? `${text.slice(0, TG_TEXT).trimEnd()}…\nThe rest is in the team portal.` : text}\n\n${from}, Gully Labs. Answer in the team portal: nobody reads what you write to this bot.`
export function announce(db, now, me, body, { bot = false } = {}) {
  if (!isManager(me)) fail(403, 'forbidden', 'Only a lead or the owner can write an announcement.')
  const title = cleanText(body.title, LIMITS.title, 'The title').replace(/\n+/g, ' ')
  const text = cleanText(body.text, LIMITS.announcement, 'The announcement')
  let roles = null
  if (body.roles != null) {
    if (!Array.isArray(body.roles) || !body.roles.length || body.roles.some((r) => !ROLES.includes(r))) fail(400, 'bad_roles', 'Pick at least one role, or Everyone.')
    roles = ROLES.filter((r) => body.roles.includes(r)).join(',')
  }
  const telegram = body.telegram === true
  if (telegram && !bot) fail(409, 'tg_not_connected', 'Telegram is not connected, so nothing was sent. Untick it, or connect the bot in Settings.')
  const to = audience(db, { author_id: me.id, created_at: now, roles })
  if (roles && !to.length) fail(409, 'nobody', 'Nobody on the team has that role yet.')
  const id = tx(db, () => {
    const n = Number(run(db, 'insert into announcements (author_id, title, body, created_at, roles, telegram) values (?,?,?,?,?,?)', me.id, title, text, now, roles, telegram ? 1 : 0).lastInsertRowid)
    for (const m of to) {
      // its own kind: sent also to someone who has the portal open, and never dropped for being an hour old
      if (telegram) reachable(m) && queue(db, now, m.id, 'news', String(n), telegramText(named(me), title, text), '/announcements', 4000)
      else tell(db, now, me, m, 'chat_news', String(n), `New announcement from ${named(me)}.`, '/announcements')
    }
    event(db, now, 'news', null, null)
    return n
  })
  audit(db, now, me.id, 'announcement.write', id, { roles: roles ?? 'everyone', telegram })
  return newsView(db, me, one(db, 'select * from announcements where id = ?', id))
}
export function readNews(db, now, me, id) {
  const a = one(db, 'select * from announcements where id = ? and deleted_at is null', Number(id) || 0) ?? fail(404, 'not_found', 'No such announcement.')
  if (!maySeeNews(me, a)) fail(404, 'not_found', 'No such announcement.')
  if (a.author_id === me.id) return { ok: true }
  run(db, 'insert or ignore into announcement_reads (announcement_id, member_id, read_at) values (?,?,?)', a.id, me.id, now)
  run(db, "delete from tg_outbox where member_id = ? and kind in ('chat_news','news') and ref = ? and sent_at is null", me.id, String(a.id))
  return { ok: true }
}
export function removeNews(db, now, me, id) {
  const a = one(db, 'select * from announcements where id = ? and deleted_at is null', Number(id) || 0) ?? fail(404, 'not_found', 'No such announcement.')
  if (a.author_id !== me.id && me.role !== 'owner') fail(403, 'forbidden', 'Only the writer or the owner can delete an announcement.')
  tx(db, () => {
    run(db, "update announcements set title = '', body = '', deleted_at = ? where id = ?", now, a.id)
    run(db, "delete from tg_outbox where kind in ('chat_news','news') and ref = ? and sent_at is null", String(a.id))
    event(db, now, 'news', null, null)
  })
  audit(db, now, me.id, 'announcement.delete', a.id)
  return { ok: true }
}

/* --------------------------------------------------------------- Telegram --- */

const linkOf = (room) => (room.kind === 'task' ? `/tasks/${room.task_id}` : `/messages/${room.id}`)
const mentionLine = (db, me, room) => (room.kind === 'task' ? `${named(me)} named you on a task: ${snippet(taskOf(db, room.task_id).title, 120)}` : `${named(me)} named you in the Team room.`)
/** One Telegram alert, unless the person is in the app right now or switched this kind off. */
function tell(db, now, me, to, kind, ref, text, link) {
  if (to.id === me.id || to.status !== 'active' || isActive(now, to) || offKinds(to).has(kind)) return false
  return queue(db, now, to.id, kind, ref, text, link)
}
/**
 * Who is told about a new message, one alert a person at most. One-to-one messages and task comments are told once
 * until the person has read them (the ref holds where they stopped reading), so ten messages in a row are one alert.
 */
function alertsFor(db, now, me, room, messageId, names) {
  const told = new Set()
  for (const p of names) {
    if (room.kind === 'direct') continue
    tell(db, now, me, p, 'chat_mention', String(messageId), mentionLine(db, me, room), linkOf(room))
    told.add(p.id)
  }
  const once = (m, kind, text) => {
    const rd = readRow(db, m, room)
    if (!rd?.muted) tell(db, now, me, m, kind, `${room.id}:${rd?.last_read ?? 0}`, text, linkOf(room))
  }
  if (room.kind === 'direct') once(memberRow(db, otherId(room, me)), 'chat_dm', `${named(me)} sent you a message.`)
  if (room.kind !== 'task') return
  const t = taskOf(db, room.task_id)
  // the assignee, the reviewer (who decided it, else the lead who made it, else the owner) and those already in the thread
  const lead = [t.decided_by, t.created_by].map((id) => id && memberRow(db, id)).find((m) => m && m.status === 'active' && isManager(m)) ?? one(db, "select * from members where role = 'owner' and status = 'active' order by id limit 1")
  const ids = new Set([t.assignee_id, lead?.id, ...names.map((p) => p.id), ...all(db, 'select member_id from chat_reads where room_id = ?', room.id).map((r) => r.member_id)])
  for (const id of ids) {
    const m = id && id !== me.id ? memberRow(db, id) : null
    if (!m || m.status !== 'active' || !seesTask(m, t)) continue
    // the thread joins their Messages list; what was written before they came in is not counted as unread
    run(db, 'insert or ignore into chat_reads (member_id, room_id, last_read) values (?,?,?)', m.id, room.id, messageId - 1)
    if (!told.has(m.id)) once(m, 'chat_comment', `${named(me)} commented on a task: ${snippet(t.title, 120)}`)
  }
}
/** Before the bot sends: drops what the person has seen since, and anything over an hour old (a bot connected late never floods). */
export function trimAlerts(db, now) {
  let n = 0
  for (const r of all(db, `select o.id, o.member_id, o.kind, o.ref, o.created_at, m.here_at from tg_outbox o join members m on m.id = o.member_id where o.sent_at is null and o.kind in (${KINDS.map(() => '?').join(',')})`, ...KINDS)) {
    let seen = now - r.created_at > LIMITS.alertMaxAgeMs || now - Number(r.here_at ?? 0) < LIMITS.activeMs
    if (!seen && (r.kind === 'chat_dm' || r.kind === 'chat_comment')) {
      const [room, from] = r.ref.split(':').map(Number)
      seen = Number(one(db, 'select last_read from chat_reads where member_id = ? and room_id = ?', r.member_id, room)?.last_read ?? 0) > from
    }
    if (!seen && r.kind === 'chat_mention') seen = !one(db, 'select 1 from chat_messages m left join chat_reads c on c.room_id = m.room_id and c.member_id = ? where m.id = ? and m.deleted_at is null and m.id > coalesce(c.last_read, 0)', r.member_id, Number(r.ref))
    if (seen) n += Number(run(db, 'delete from tg_outbox where id = ?', r.id).changes)
  }
  return n
}

/* -------------------------------------------------------------- retention --- */

/** Once a day: messages, comments and announcements older than 12 months go, and the change log older than 3 days. */
export function cleanup(db, now) {
  const old = now - LIMITS.keepDays * DAY
  return tx(db, () => {
    run(db, 'delete from chat_mentions where message_id in (select id from chat_messages where created_at < ?)', old)
    const messages = Number(run(db, 'delete from chat_messages where created_at < ?', old).changes)
    run(db, 'delete from announcement_reads where announcement_id in (select id from announcements where created_at < ?)', old)
    const announcements = Number(run(db, 'delete from announcements where created_at < ?', old).changes)
    const events = Number(run(db, 'delete from chat_events where at < ? and id < (select max(id) from chat_events)', now - LIMITS.eventDays * DAY).changes)
    run(db, `delete from tg_outbox where kind in (${SENT.map(() => '?').join(',')}) and (created_at < ? or (sent_at is null and created_at < ?))`, ...SENT, old, now - DAY)
    return { messages, announcements, events }
  })
}

/** Deletes everything a person wrote and every trace of their reading. The owner does this for someone who left. */
export function forgetMember(db, now, actor, id) {
  needOwner(actor)
  const m = memberRow(db, id) ?? fail(404, 'not_found', 'No such person.')
  if (m.status !== 'removed') fail(409, 'still_here', 'Remove the person from the team first.')
  const messages = tx(db, () => {
    const n = Number(run(db, 'delete from chat_messages where author_id = ?', m.id).changes)
    run(db, 'delete from chat_mentions where member_id = ? or message_id not in (select id from chat_messages)', m.id)
    run(db, 'delete from chat_reads where member_id = ?', m.id)
    run(db, 'delete from announcement_reads where member_id = ? or announcement_id in (select id from announcements where author_id = ?)', m.id, m.id)
    run(db, 'delete from announcements where author_id = ?', m.id)
    run(db, `delete from tg_outbox where member_id = ? and kind in (${SENT.map(() => '?').join(',')})`, m.id, ...SENT)
    run(db, 'update members set here_at = null where id = ?', m.id)
    event(db, now, 'reset', null, null)
    return n
  })
  audit(db, now, actor.id, 'member.messages_delete', m.id, { messages })
  return { messages }
}

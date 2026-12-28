// The team's Telegram group (owner 2026-12-27): one private group, @GullyLabsBot as its admin, and only people on the
// team in it.
//
//   register  the owner gets a one-time code here (10 minutes, only its hash is kept) and sends "/teamgroup CODE" in the
//             group. The hub forwards that message. It counts only when the sender is the owner's own linked Telegram
//             account, the code is right, and Telegram itself says that account is an admin of that group. Then the owner
//             confirms the group by name in the portal. Until then nothing is done in the group.
//   join      an active, linked member asks for a link here. The link is theirs, lasts 15 minutes and only makes a join
//             request. The bot approves a request when the Telegram account belongs to an active member, and declines
//             anyone else. No permanent link is ever made or shown.
//   leave     a person who is removed from the team is taken out of the group (sweep, once a minute and at once on
//             removal), with an audit line. The owner, group admins and bots are never taken out. People in the group
//             who are not linked are listed for the owner and left alone.
//   set-up    title, description, the kit picture, member permissions and one pinned Start here card, each only when the bot has
//             the right for it. The group gets no pay, wallet or personal data.
//
// Quiet (owner 2026-12-28): a command typed in the group is answered to its sender in private and never in the group.
// Private: a group with a public link is refused, and set-up says so when old messages are shown to new members. The
// owner is told in private when an admin or the bot's rights change, or when somebody not on the team gets in.
//
// The split with the hub (website/server/telegram-team.mjs) stays: the hub owns the webhook and is the only reader of
// updates. It passes on, signed with a key both sides derive from the bot token, only join requests, member changes and
// the three team commands. This file never reads updates from Telegram and never sets anything for the whole bot: every
// call below names one chat. GROUP_METHODS is the whole list; test-tggroup.mjs fails on any other method.
import crypto from 'node:crypto'
import fs from 'node:fs'
import { all, one, run } from './db.mjs'
import { APP_LINK } from './telegram.mjs'
import { groupRoute, show, startLink } from './tgbot.mjs'
import { fail } from './core.mjs'

export const GROUP_METHODS = Object.freeze(['getChat', 'getChatMember', 'getChatAdministrators', 'getChatMemberCount', 'createChatInviteLink', 'revokeChatInviteLink', 'approveChatJoinRequest', 'declineChatJoinRequest', 'banChatMember', 'unbanChatMember', 'setChatTitle', 'setChatDescription', 'setChatPhoto', 'setChatPermissions', 'sendMessage', 'sendAnimation', 'pinChatMessage', 'unpinChatMessage'])
export const TEAM_COMMANDS = Object.freeze(['teamgroup', 'today', 'portal'])
export const GROUP_TITLE = 'Gully Labs Team'
/** The owner's words, 2026-12-28. Telegram takes at most 255 characters. */
export const GROUP_DESCRIPTION = 'Private group of the Gully Labs team. Tasks, help and announcements.\n\nTasks and pay: team.gullylabs.xyz\n\nNever share your recovery phrase, wallet key or login codes, not even with us.'
/** The kit's own Telegram picture (kit/social/telegram-pfp.png), byte for byte. */
export const PHOTO_SHA256 = 'd0de233408a9db33493bdeab913e2a6823d8e6f7927129b86e3f3c72120b3cfc'
export const INVITE_MS = 15 * 60_000
export const CODE_MS = 10 * 60_000
const MAX_SKEW_MS = 5 * 60_000
const FRESH_MS = 60_000
/** What the bot must be allowed to do as an admin of the group, in Telegram's own words for each switch. */
export const RIGHTS = Object.freeze([
  ['can_invite_users', 'Invite users via link', 'Lets it make each person a link and answer join requests.'],
  ['can_restrict_members', 'Ban users', 'Lets it take out a person who has left the team.'],
  ['can_change_info', 'Change group info', 'Lets it set the name, the description and the picture.'],
  ['can_pin_messages', 'Pin messages', 'Lets it pin the Start here card.'],
])

const EXTRA_WORDS = { can_delete_messages: 'Delete messages', can_promote_members: 'Add new admins', can_manage_video_chats: 'Manage video chats', is_anonymous: 'Remain anonymous', can_manage_topics: 'Manage topics', can_post_stories: 'Post stories', can_edit_stories: 'Edit stories', can_delete_stories: 'Delete stories' }
const audit = (db, now, actorId, action, target, detail) => run(db, 'insert into audit (ts, actor_id, action, target, detail) values (?,?,?,?,?)', now, actorId, action, target == null ? null : String(target), detail == null ? null : JSON.stringify(detail))
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex')
const group = (db) => one(db, 'select * from tg_group where id = 1') ?? (run(db, "insert or ignore into tg_group (id, state) values (1, 'none')"), one(db, 'select * from tg_group where id = 1'))
const ownerRow = (db) => one(db, "select * from members where role = 'owner' and status = 'active'")
const activeByTg = (db, tgId) => one(db, "select * from members where tg_user_id = ? and status = 'active'", String(tgId))
const IN = new Set(['creator', 'administrator', 'member', 'restricted'])
const isIn = (cm) => !!cm && IN.has(cm.status) && (cm.status !== 'restricted' || cm.is_member === true)
const nameOf = (u) => [u?.first_name, u?.last_name].filter(Boolean).join(' ').slice(0, 64) || null

/* ------------------------------------------------- the hub's signed hand-over --- */

const forwardKey = (token) => crypto.createHmac('sha256', String(token)).update('gully-team-forward').digest()
/** The signature the hub puts on a forwarded update: hex HMAC-SHA256 of "<ts>.<raw body>". */
export const signForward = (token, ts, raw) => crypto.createHmac('sha256', forwardKey(token)).update(`${ts}.${raw}`).digest('hex')
export function checkForward(token, ts, raw, sig, now = Date.now()) {
  if (!token || !/^\d{10,16}$/.test(String(ts ?? '')) || !/^[0-9a-f]{64}$/.test(String(sig ?? ''))) return false
  if (Math.abs(now - Number(ts)) > MAX_SKEW_MS) return false
  return crypto.timingSafeEqual(Buffer.from(signForward(token, ts, raw), 'hex'), Buffer.from(sig, 'hex'))
}

/* ------------------------------------------------------------------ Bot API --- */

/** -> call(method, body): { ok, status, result, error }. Never throws, never returns or logs the token. */
export function botApi(token, fetchImpl = fetch, methods = GROUP_METHODS) {
  return async (method, body) => {
    if (!methods.includes(method)) throw new Error(`tggroup: ${method} is not a method the portal may call`)
    if (!token) return { ok: false, status: null, result: null, error: 'not connected' }
    try {
      const form = body instanceof FormData
      const r = await fetchImpl(`https://api.telegram.org/bot${token}/${method}`, { method: 'POST', headers: form ? {} : { 'content-type': 'application/json' }, body: form ? body : JSON.stringify(body ?? {}), signal: AbortSignal.timeout(8000) })
      const j = await r.json().catch(() => null)
      const ok = r.ok && !!j?.ok
      return { ok, status: r.status, result: ok ? j.result : null, error: ok ? null : String(j?.description ?? `Telegram answered ${r.status}`).split(token).join('').slice(0, 160) }
    } catch {
      return { ok: false, status: null, result: null, error: 'Telegram did not answer' }
    }
  }
}
const botIdOf = (token) => String(token).split(':')[0]

/* ------------------------------------------------------------------- people --- */

function seen(db, now, user, cm, { memberId } = {}) {
  const id = String(user.id)
  const m = memberId ?? one(db, 'select id from members where tg_user_id = ?', id)?.id ?? null
  run(
    db,
    `insert into tg_group_people (tg_user_id, member_id, name, username, is_bot, tg_status, in_group, seen_at) values (?,?,?,?,?,?,?,?)
     on conflict(tg_user_id) do update set member_id = coalesce(excluded.member_id, member_id), name = coalesce(excluded.name, name), username = excluded.username,
       is_bot = excluded.is_bot, tg_status = excluded.tg_status, in_group = excluded.in_group, seen_at = excluded.seen_at,
       note = case when excluded.in_group = 1 and excluded.tg_status not in ('creator','administrator') then null else note end`,
    id, m, nameOf(user), typeof user.username === 'string' ? user.username.slice(0, 64) : null, user.is_bot ? 1 : 0, cm?.status ?? null, isIn(cm) ? 1 : 0, now,
  )
}

async function refreshRights(db, now, call, token) {
  const g = group(db)
  if (g.state !== 'on') return null
  const r = await call('getChatMember', { chat_id: g.chat_id, user_id: Number(botIdOf(token)) })
  const cm = r.ok ? r.result : null
  const rights = { read: r.ok, admin: cm?.status === 'administrator', inGroup: isIn(cm) }
  // rights beyond the four (can_manage_chat comes with every admin): named, so the owner can switch them off
  rights.extra = cm?.status === 'administrator' ? Object.keys(cm).filter((k) => (k === 'is_anonymous' || (k.startsWith('can_') && !['can_manage_chat', 'can_be_edited'].includes(k))) && cm[k] === true && !RIGHTS.some(([r]) => r === k)) : []
  for (const [k] of RIGHTS) rights[k] = cm?.status === 'administrator' && cm[k] === true
  // "chat not found" or "bot was kicked": Telegram answered, and the bot is not in the group
  if (!r.ok && r.status !== 400 && r.status !== 403) return JSON.parse(g.rights ?? 'null')
  run(db, 'update tg_group set rights = ?, rights_at = ? where id = 1', JSON.stringify(rights), now)
  return rights
}
const rightsOf = (g) => {
  try {
    return JSON.parse(g.rights ?? 'null')
  } catch {
    return null
  }
}
const missing = (rights) => RIGHTS.filter(([k]) => !rights?.[k]).map(([k, label, why]) => ({ key: k, label, why }))

/* ------------------------------------------------------------- registration --- */

/** Owner: a new one-time code. The older one stops working. Shown once. */
export function newCode(db, now, me) {
  if (me.role !== 'owner') fail(403, 'forbidden', 'Only the owner can do this.')
  if (!one(db, 'select tg_user_id from members where id = ?', me.id)?.tg_user_id) fail(409, 'tg_not_linked', 'Link your own Telegram first, so the bot knows the command comes from you.')
  group(db)
  const code = Array.from(crypto.randomBytes(8), (b) => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join('')
  run(db, 'update tg_group set code_hash = ?, code_expires = ? where id = 1', sha(code), now + CODE_MS)
  audit(db, now, me.id, 'tg.group.code', null, null)
  return { code, command: `/teamgroup@GullyLabsBot ${code}`, expiresAt: now + CODE_MS }
}

async function register(db, now, call, msg, code) {
  const g = group(db)
  const owner = ownerRow(db)
  const from = String(msg.from?.id ?? '')
  // Not the owner's linked account: say nothing, so a stranger's group gets no answer and learns nothing.
  if (!owner?.tg_user_id || from !== String(owner.tg_user_id) || msg.from?.is_bot) return
  const chatId = String(msg.chat.id)
  const say = (text) => call('sendMessage', { chat_id: Number(from), text, disable_web_page_preview: true }) // to the owner, never in the group
  if (!g.code_hash || !(g.code_expires > now) || !crypto.timingSafeEqual(Buffer.from(sha(code.toUpperCase())), Buffer.from(g.code_hash))) return void (await say('That code is not valid or is over 10 minutes old. Get a new one in the team portal, under Team group.'))
  if (msg.chat.type !== 'supergroup') return void (await say('One step first: in this group open Edit, then Chat history for new members, and pick Visible. Then send the command again. Telegram needs that for join requests.'))
  // Telegram's own word that this account runs this group; the forwarded message alone is never enough.
  const cm = await call('getChatMember', { chat_id: chatId, user_id: Number(from) })
  if (!cm.ok || !['creator', 'administrator'].includes(cm.result?.status)) return void audit(db, now, owner.id, 'tg.group.register_refused', chatId, { why: cm.ok ? 'not an admin of that group' : 'Telegram did not confirm' })
  const chat = await call('getChat', { chat_id: chatId })
  if (!chat.ok) return void (await say('Telegram did not answer about that group. Send the line again.'))
  if (chat.result.username) return void (await say('That group has a public link, so anyone can read it. Make it private in Telegram, then send the line again.'))
  const title = String(chat.result?.title ?? msg.chat.title ?? '').slice(0, 128)
  run(db, 'update tg_group set code_hash = null, code_expires = null, pending_chat_id = ?, pending_title = ?, pending_at = ? where id = 1', chatId, title, now)
  if (g.state === 'none') run(db, "update tg_group set state = 'pending' where id = 1")
  audit(db, now, owner.id, 'tg.group.found', chatId, { title })
  await call('sendMessage', { chat_id: Number(from), text: `Found: ${title}. Confirm it in the portal.`, reply_markup: { inline_keyboard: [[{ text: 'Open Team group', web_app: { url: 'https://team.gullylabs.xyz/tg?to=%2Fgroup' } }]] } })
}

/** Owner: yes, that is the group. Only now does the bot act in it. */
export async function confirm(db, now, me, token, call) {
  if (me.role !== 'owner') fail(403, 'forbidden', 'Only the owner can do this.')
  const g = group(db)
  if (!g.pending_chat_id) fail(409, 'nothing_to_confirm', 'No group is waiting. Send the command in the group first.')
  const chat = await call('getChat', { chat_id: g.pending_chat_id })
  if (!chat.ok) fail(409, 'tg_no_answer', 'Telegram did not answer about that group. Try again in a minute.')
  if (chat.result?.username) fail(409, 'public_group', 'That group has a public link. Make it private in Telegram first.')
  run(db, "update tg_group set state = 'on', chat_id = pending_chat_id, title = pending_title, confirmed_at = ?, pending_chat_id = null, pending_title = null, pending_at = null, rights = null, rights_at = null, welcome_msg_id = case when chat_id = pending_chat_id then welcome_msg_id else null end where id = 1", now)
  if (g.chat_id && g.chat_id !== g.pending_chat_id) run(db, 'delete from tg_group_people'), run(db, 'update tg_group_invites set revoked_at = ? where revoked_at is null', now)
  audit(db, now, me.id, 'tg.group.confirm', g.pending_chat_id, { title: g.pending_title })
  await refreshRights(db, now, call, token)
}
/** Owner: stop using the group. Nobody is taken out; links stop working. */
export async function forget(db, now, me, call) {
  if (me.role !== 'owner') fail(403, 'forbidden', 'Only the owner can do this.')
  const g = group(db)
  if (g.state === 'on') for (const i of all(db, 'select * from tg_group_invites where revoked_at is null and expires_at > ?', now)) await call('revokeChatInviteLink', { chat_id: g.chat_id, invite_link: i.link })
  run(db, 'update tg_group_invites set revoked_at = ? where revoked_at is null', now)
  run(db, "update tg_group set state = 'none', chat_id = null, title = null, pending_chat_id = null, pending_title = null, pending_at = null, code_hash = null, code_expires = null, rights = null, rights_at = null, announce = 0, welcome_msg_id = null, people_count = null where id = 1")
  run(db, 'delete from tg_group_people')
  audit(db, now, me.id, 'tg.group.forget', g.chat_id, null)
}
export function setAnnounce(db, now, me, on) {
  if (me.role !== 'owner') fail(403, 'forbidden', 'Only the owner can do this.')
  group(db)
  run(db, 'update tg_group set announce = ? where id = 1', on ? 1 : 0)
  audit(db, now, me.id, 'tg.group.announce', null, { on: !!on })
}

/** A safety line to the owner, in private and at once, whatever their alert switch says; kept in the audit list. */
async function tellOwner(db, now, call, action, text) {
  const o = ownerRow(db)
  const r = o?.tg_user_id ? await call('sendMessage', { chat_id: Number(o.tg_user_id), text }) : { ok: false, error: 'the owner has not linked Telegram' }
  audit(db, now, null, action, null, { text, ...(r.ok ? {} : { error: r.error }) })
}
const adminRights = (x) => JSON.stringify(Object.entries(x ?? {}).filter(([k]) => /^(can_|is_anonymous)/.test(k) && k !== 'can_be_edited').sort())

/* --------------------------------------------------------------- the updates --- */

/**
 * One update handed over by the hub. -> { handled }. Anything about another chat is left alone: the bot is public and
 * sits in other people's groups, where the portal must never answer, approve or decline.
 */
export async function handleUpdate(db, now, token, u, { fetchImpl = fetch } = {}) {
  const call = botApi(token, fetchImpl)
  const g = group(db)
  const ours = (chat) => g.state === 'on' && !!chat && String(chat.id) === String(g.chat_id)
  // the hub asks whether a chat is the team group, so it stays quiet there; no message is passed on for that
  if (u?.chat_check) return { handled: ours(u.chat_check) }
  const msg = u?.message
  if (msg?.chat && typeof msg.text === 'string') {
    const m = /^\/([a-z]+)(?:@\w+)?(?:\s+(\S+))?\s*$/i.exec(msg.text.slice(0, 200))
    const cmd = m?.[1].toLowerCase()
    if (!m || !['group', 'supergroup'].includes(msg.chat.type)) return { handled: false }
    if (cmd === 'teamgroup') {
      if (m[2] && /^[A-Za-z0-9]{8}$/.test(m[2])) await register(db, now, call, msg, m[2])
      return { handled: true }
    }
    if (!ours(msg.chat)) return { handled: false }
    // in private, to the person who typed it, and only when they are on the team
    const route = msg.from?.id && !msg.from.is_bot && activeByTg(db, msg.from.id) ? groupRoute(msg.text) : null
    return { handled: true, ...(route ? { show: { route, user: msg.from, chat: msg.from.id, cb: null } } : {}) }
  }
  const jr = u?.chat_join_request
  if (jr) {
    if (!ours(jr.chat) || !jr.from?.id) return { handled: false }
    const m = jr.from.is_bot ? null : activeByTg(db, jr.from.id)
    const r = await call(m ? 'approveChatJoinRequest' : 'declineChatJoinRequest', { chat_id: g.chat_id, user_id: jr.from.id })
    if (m && r.ok) seen(db, now, jr.from, { status: 'member' }, { memberId: m.id })
    audit(db, now, m?.id ?? null, m ? 'tg.group.approve' : 'tg.group.decline', m ? m.id : null, { tg: String(jr.from.id), username: jr.from.username ?? null, ...(r.ok ? {} : { error: r.error }) })
    return { handled: true }
  }
  const cmu = u?.chat_member
  if (cmu) {
    if (!ours(cmu.chat) || !cmu.new_chat_member?.user?.id) return { handled: false }
    const [was, is] = [cmu.old_chat_member, cmu.new_chat_member]
    seen(db, now, is.user, is)
    const who = nameOf(is.user) || 'Somebody'
    const adm = (x) => ['creator', 'administrator'].includes(x?.status)
    if (adm(was) !== adm(is)) await tellOwner(db, now, call, 'tg.group.admin', `Team group: ${who} is ${adm(is) ? 'now an admin' : 'no longer an admin'}.`)
    else if (adm(is) && adminRights(was) !== adminRights(is)) await tellOwner(db, now, call, 'tg.group.admin', `Team group: the admin rights of ${who} changed.`)
    if (!isIn(was) && isIn(is) && !is.user.is_bot && !activeByTg(db, is.user.id)) await tellOwner(db, now, call, 'tg.group.stranger', `Team group: ${who} got in and is not linked to anyone on the team. Check who it is.`)
    if (!isIn(was) && isIn(is) && is.user.is_bot) await tellOwner(db, now, call, 'tg.group.stranger', `Team group: a bot was added, ${who}.`)
    return { handled: true }
  }
  const mine = u?.my_chat_member
  if (mine) {
    if (!ours(mine.chat)) return { handled: false }
    const before = rightsOf(g)
    const after = await refreshRights(db, now, call, token)
    if (after && JSON.stringify(before) !== JSON.stringify(after)) {
      const lost = missing(after).map((x) => x.label)
      await tellOwner(db, now, call, 'tg.group.rights', !after.inGroup ? 'Team group: the bot was taken out of the group.' : lost.length ? `Team group: the bot's rights changed. It now lacks: ${lost.join(', ')}.` : "Team group: the bot's rights changed. It has all it needs.")
    }
    return { handled: true }
  }
  return { handled: false }
}

/* -------------------------------------------- new tasks and approvals, in the group --- */

const count = (n, one, many) => `${n} ${n === 1 ? one : many}`

const cur = (db, key, init) => {
  const r = one(db, 'select value from alert_cursors where key = ?', key)
  if (r) return Number(r.value)
  run(db, 'insert into alert_cursors (key, value) values (?, ?)', key, String(init))
  return Number(init)
}
const setCur = (db, key, v) => run(db, 'insert into alert_cursors (key, value) values (?, ?) on conflict(key) do update set value = excluded.value', key, String(v))

/**
 * Tells the team group what is new, when the owner has switched group posts on: how many tasks opened, and which tasks
 * were approved. Task titles only: no person, no points, no pay. Starts at "now", so switching it on sends no backlog.
 * One message a kind a run; a failed send is tried again on the next run.
 */
export async function postTaskNews(db, now, token, { fetchImpl = fetch } = {}) {
  const g = group(db)
  const nc = cur(db, 'tgg_new', now), ac = cur(db, 'tgg_approved', now)
  if (!token || g.state !== 'on' || g.announce !== 1) {
    // nothing is saved up for later while posts are off
    setCur(db, 'tgg_new', now)
    setCur(db, 'tgg_approved', now)
    return { sent: 0 }
  }
  const call = botApi(token, fetchImpl)
  const button = (text) => ({ inline_keyboard: [[{ text, url: APP_LINK }]] })
  let sent = 0
  const fresh = all(db, "select id, created_at from tasks where created_at > ? and created_at <= ? and assignee_id is null and status = 'open' and closed_at is null order by created_at limit 500", nc, now)
  if (fresh.length) {
    const r = await call('sendMessage', { chat_id: g.chat_id, text: `${count(fresh.length, 'new task is', 'new tasks are')} open to take.`, disable_notification: true, reply_markup: button('Open Today') })
    if (r.ok) (setCur(db, 'tgg_new', fresh.at(-1).created_at), sent++)
    audit(db, now, null, r.ok ? 'tg.group.tasks' : 'tg.group.tasks_failed', null, r.ok ? { new: fresh.length } : { error: r.error })
  }
  const done = all(db, "select id, title, decided_at from tasks where status = 'approved' and decided_at > ? and decided_at <= ? order by decided_at limit 200", ac, now)
  if (done.length) {
    const lines = done.slice(0, 5).map((t) => `• ${t.title}`)
    const text = `${count(done.length, 'task was', 'tasks were')} approved:\n${lines.join('\n')}${done.length > 5 ? `\nand ${done.length - 5} more.` : ''}`
    const r = await call('sendMessage', { chat_id: g.chat_id, text: text.slice(0, 3500), disable_notification: true, disable_web_page_preview: true, reply_markup: button('Open the team portal') })
    if (r.ok) (setCur(db, 'tgg_approved', done.at(-1).decided_at), sent++)
    audit(db, now, null, r.ok ? 'tg.group.approved' : 'tg.group.approved_failed', null, r.ok ? { approved: done.length } : { error: r.error })
  }
  return { sent }
}

/* ------------------------------------------------------------------- joining --- */

async function liveMember(db, now, call, g, tgId) {
  const p = one(db, 'select * from tg_group_people where tg_user_id = ?', String(tgId))
  if (p && now - p.seen_at < 20_000) return p.in_group === 1
  const r = await call('getChatMember', { chat_id: g.chat_id, user_id: Number(tgId) })
  if (!r.ok) return p ? p.in_group === 1 : false
  seen(db, now, r.result.user ?? { id: tgId }, r.result)
  return isIn(r.result)
}

/** What one person sees: where they stand, and for the owner how the group is set. */
export async function view(db, now, me, token, { fetchImpl = fetch, quick = false } = {}) {
  const call = botApi(token, fetchImpl)
  let g = group(db)
  const row = one(db, 'select tg_user_id, tg_username, status from members where id = ?', me.id)
  const linked = !!row?.tg_user_id
  let rights = rightsOf(g)
  if (!quick && token && g.state === 'on' && (!rights || now - (g.rights_at ?? 0) > FRESH_MS)) rights = await refreshRights(db, now, call, token)
  let state
  if (!token) state = 'not_connected'
  else if (g.state !== 'on') state = 'no_group'
  else if (!rights?.can_invite_users) state = 'bot_rights'
  else if (!linked) state = 'not_linked'
  else if (quick) state = one(db, 'select in_group from tg_group_people where tg_user_id = ?', String(row.tg_user_id))?.in_group === 1 ? 'joined' : 'ready'
  else state = (await liveMember(db, now, call, g, row.tg_user_id)) ? 'joined' : 'ready'
  const inv = state === 'ready' ? one(db, 'select link, expires_at from tg_group_invites where member_id = ? and revoked_at is null and expires_at > ? order by id desc limit 1', me.id, now + 30_000) : null
  const out = { state, title: g.state === 'on' ? g.title : null, linked, username: row?.tg_username ?? null, appLink: APP_LINK, invite: inv ? { link: inv.link, expiresAt: inv.expires_at } : null }
  if (me.role !== 'owner' || quick) return out
  if (token && g.state === 'on' && now - (one(db, "select max(seen_at) t from tg_group_people where tg_status in ('creator','administrator')").t ?? 0) > FRESH_MS) {
    const [ad, n] = await Promise.all([call('getChatAdministrators', { chat_id: g.chat_id }), call('getChatMemberCount', { chat_id: g.chat_id })])
    if (ad.ok) for (const a of ad.result) seen(db, now, a.user, a)
    if (n.ok) run(db, 'update tg_group set people_count = ? where id = 1', Number(n.result))
    g = group(db)
  }
  const people = all(db, "select p.*, m.status as m_status, m.name as m_name, m.email as m_email from tg_group_people p left join members m on m.tg_user_id = p.tg_user_id where p.in_group = 1 and p.is_bot = 0 order by p.name")
  const prev = (p) => (p.member_id ? one(db, 'select name, email, status from members where id = ?', p.member_id) : null)
  out.owner = {
    groupState: g.state,
    pending: g.pending_chat_id ? { title: g.pending_title, at: g.pending_at } : null,
    codeLive: !!g.code_hash && g.code_expires > now,
    ownerLinked: linked,
    rights,
    needs: g.state === 'on' ? missing(rights) : RIGHTS.map(([key, label, why]) => ({ key, label, why })),
    botIn: g.state === 'on' ? rights?.inGroup !== false : null,
    announce: g.announce === 1,
    welcomed: !!g.welcome_msg_id,
    count: g.people_count ?? null,
    known: people.length,
    linkedIn: people.filter((p) => p.m_status === 'active').length,
    teamLinked: Number(one(db, "select count(*) n from members where status = 'active' and tg_user_id is not null").n),
    team: Number(one(db, "select count(*) n from members where status = 'active'").n),
    // in the group, and no active member has this Telegram account: shown, never taken out by the bot unless they left the team
    unlinked: people.filter((p) => p.m_status !== 'active').map((p) => { const was = prev(p); return { name: p.name, username: p.username, role: p.tg_status, was: was ? was.name || was.email : null, kept: p.note === 'kept_admin' } }),
  }
  return out
}

/** A member's own link: 15 minutes, makes a join request, replaces their older one. */
export async function join(db, now, me, token, { fetchImpl = fetch } = {}) {
  const call = botApi(token, fetchImpl)
  if (!token) fail(409, 'tg_not_connected', 'The team bot is not connected yet.')
  const g = group(db)
  if (g.state !== 'on') fail(409, 'no_group', 'The team group is not set up yet.')
  const m = one(db, 'select * from members where id = ?', me.id)
  if (m?.status !== 'active') fail(403, 'not_active', 'Only people on the team can join.')
  if (!m.tg_user_id) fail(409, 'tg_not_linked', 'Link your Telegram first.')
  if (Number(one(db, 'select count(*) n from tg_group_invites where member_id = ? and created_at > ?', m.id, now - 3_600_000).n) >= 6) fail(429, 'slow_down', 'That is a lot of links in an hour. Use the last one, or try again later.')
  if (await liveMember(db, now, call, g, m.tg_user_id)) fail(409, 'already_in', 'You are in the group already.')
  for (const i of all(db, 'select * from tg_group_invites where member_id = ? and revoked_at is null and expires_at > ?', m.id, now)) await call('revokeChatInviteLink', { chat_id: g.chat_id, invite_link: i.link })
  run(db, 'update tg_group_invites set revoked_at = ? where member_id = ? and revoked_at is null', now, m.id)
  const r = await call('createChatInviteLink', { chat_id: g.chat_id, name: `member ${m.id}`, expire_date: Math.floor((now + INVITE_MS) / 1000), creates_join_request: true })
  if (!r.ok || typeof r.result?.invite_link !== 'string') {
    await refreshRights(db, now, call, token)
    fail(409, 'bot_rights', 'The bot could not make a link. The owner has to give it the right to invite people.')
  }
  run(db, 'insert into tg_group_invites (member_id, link, created_at, expires_at) values (?,?,?,?)', m.id, r.result.invite_link, now, now + INVITE_MS)
  audit(db, now, m.id, 'tg.group.invite', m.id, null)
  return { link: r.result.invite_link, expiresAt: now + INVITE_MS }
}

/* ------------------------------------------------------------------- leaving --- */

/**
 * Takes out of the group every Telegram account whose team member is no longer active. Never the portal owner, a group
 * admin or creator, or a bot; never someone who was never linked to a member. -> { removed, kept }
 */
export async function sweep(db, now, token, { fetchImpl = fetch } = {}) {
  const g = group(db)
  if (!token || g.state !== 'on') return { removed: 0, kept: 0 }
  const call = botApi(token, fetchImpl)
  // their unused links stop working
  for (const i of all(db, "select i.* from tg_group_invites i left join members m on m.id = i.member_id where i.revoked_at is null and (m.id is null or m.status != 'active')")) {
    if (i.expires_at > now) await call('revokeChatInviteLink', { chat_id: g.chat_id, invite_link: i.link })
    run(db, 'update tg_group_invites set revoked_at = ? where id = ?', now, i.id)
  }
  // someone who left the team and was never seen in the group: ask Telegram once
  for (const m of all(db, "select id, tg_user_id from members where status != 'active' and role != 'owner' and tg_user_id is not null and tg_user_id not in (select tg_user_id from tg_group_people) limit 20")) {
    const r = await call('getChatMember', { chat_id: g.chat_id, user_id: Number(m.tg_user_id) })
    if (r.ok) seen(db, now, r.result.user ?? { id: m.tg_user_id }, r.result, { memberId: m.id })
  }
  let removed = 0
  let kept = 0
  const due = all(db, "select p.*, m.id as m_id, m.role as m_role, m.status as m_status from tg_group_people p left join members m on m.id = p.member_id where p.in_group = 1 and p.member_id is not null and p.is_bot = 0 and (m.id is null or m.status != 'active') and (p.note is null or (p.note != 'kept_admin' and p.seen_at < ?)) limit 20", now - 10 * 60_000)
  for (const p of due) {
    if (p.m_role === 'owner') continue
    // the account is linked to an active member again (a new row for the same person): leave it
    if (activeByTg(db, p.tg_user_id)) continue
    const cm = await call('getChatMember', { chat_id: g.chat_id, user_id: Number(p.tg_user_id) })
    if (!cm.ok) {
      run(db, "update tg_group_people set note = 'unread', seen_at = ? where tg_user_id = ?", now, p.tg_user_id)
      continue
    }
    if (cm.result?.user?.is_bot || ['creator', 'administrator'].includes(cm.result?.status)) {
      run(db, "update tg_group_people set note = 'kept_admin', tg_status = ?, is_bot = ?, seen_at = ? where tg_user_id = ?", cm.result.status, cm.result.user?.is_bot ? 1 : 0, now, p.tg_user_id)
      audit(db, now, null, 'tg.group.kept', p.member_id, { tg: p.tg_user_id, why: 'group admin: take them out by hand' })
      kept++
      continue
    }
    if (!isIn(cm.result)) {
      run(db, 'update tg_group_people set in_group = 0, tg_status = ?, seen_at = ?, note = null where tg_user_id = ?', cm.result.status, now, p.tg_user_id)
      continue
    }
    const ban = await call('banChatMember', { chat_id: g.chat_id, user_id: Number(p.tg_user_id), revoke_messages: false })
    if (!ban.ok) {
      run(db, "update tg_group_people set note = 'failed', seen_at = ? where tg_user_id = ?", now, p.tg_user_id)
      audit(db, now, null, 'tg.group.remove_failed', p.member_id, { tg: p.tg_user_id, error: ban.error })
      continue
    }
    // out, not barred: they can come back if they join the team again
    await call('unbanChatMember', { chat_id: g.chat_id, user_id: Number(p.tg_user_id), only_if_banned: true })
    run(db, "update tg_group_people set in_group = 0, tg_status = 'left', removed_at = ?, seen_at = ?, note = null where tg_user_id = ?", now, now, p.tg_user_id)
    audit(db, now, null, 'tg.group.remove', p.member_id, { tg: p.tg_user_id, why: 'left the team' })
    removed++
  }
  return { removed, kept }
}

/* -------------------------------------------------------------------- set-up --- */

/** The pinned card. Its buttons open the bot in private: Telegram takes only links under a group message. */
export const CARD = Object.freeze({
  clip: 'home',
  text: '<b>Start here</b>\nNew? How it works is 5 short steps, in private.\nKeep pay, wallets and keys out of this group.',
  keyboard: [
    [{ text: 'How it works', url: startLink('tm-first') }, { text: 'Open app', url: APP_LINK }],
    [{ text: 'My tasks', url: startLink('tm-tasks') }, { text: 'Pay', url: startLink('tm-pay') }],
    [{ text: 'Help', url: startLink('tm-help') }],
  ],
})
const CARD_SHA = sha(JSON.stringify(CARD)).slice(0, 12)
const cardIs = (db) => one(db, "select value from alert_cursors where key = 'tgg_card'")?.value === CARD_SHA

/** Owner: name, description, picture, permissions, pinned welcome. Each step runs only with its right. -> steps */
export async function setup(db, now, me, token, { fetchImpl = fetch, photoFile, base = 'https://team.gullylabs.xyz' } = {}) {
  if (me.role !== 'owner') fail(403, 'forbidden', 'Only the owner can do this.')
  if (!token) fail(409, 'tg_not_connected', 'The team bot is not connected yet.')
  const g = group(db)
  if (g.state !== 'on') fail(409, 'no_group', 'Confirm the group first.')
  const call = botApi(token, fetchImpl)
  const rights = (await refreshRights(db, now, call, token)) ?? {}
  const steps = []
  const step = async (key, label, right, fn) => {
    if (right && !rights[right]) return void steps.push({ key, label, ok: false, why: `The bot lacks "${RIGHTS.find(([k]) => k === right)[1]}".` })
    const r = await fn()
    steps.push({ key, label, ok: !!r.ok, ...(r.ok ? {} : { why: r.error ?? 'Telegram refused.' }) })
  }
  const same = (r) => (!r.ok && /not modified|same/i.test(r.error ?? '') ? { ok: true } : r)
  await step('title', 'Name', 'can_change_info', async () => same(await call('setChatTitle', { chat_id: g.chat_id, title: GROUP_TITLE })))
  await step('description', 'Description', 'can_change_info', async () => same(await call('setChatDescription', { chat_id: g.chat_id, description: GROUP_DESCRIPTION })))
  await step('photo', 'Picture', 'can_change_info', async () => {
    let buf
    try {
      buf = fs.readFileSync(photoFile)
    } catch {
      return { ok: false, error: 'The kit picture is not in this build.' }
    }
    if (crypto.createHash('sha256').update(buf).digest('hex') !== PHOTO_SHA256) return { ok: false, error: 'The picture is not the kit file.' }
    const form = new FormData()
    form.set('chat_id', String(g.chat_id))
    form.set('photo', new Blob([buf], { type: 'image/png' }), 'gully-labs.png')
    return call('setChatPhoto', form)
  })
  // members talk and share; only admins rename, pin or invite (people come in through the portal)
  await step('permissions', 'What members can do', 'can_restrict_members', () =>
    call('setChatPermissions', {
      chat_id: g.chat_id,
      use_independent_chat_permissions: true,
      permissions: { can_send_messages: true, can_send_audios: true, can_send_documents: true, can_send_photos: true, can_send_videos: true, can_send_video_notes: true, can_send_voice_notes: true, can_send_polls: true, can_send_other_messages: true, can_add_web_page_previews: true, can_change_info: false, can_invite_users: false, can_pin_messages: false, can_manage_topics: false },
    }),
  )
  await step('welcome', 'Start here card', null, async () => {
    if (g.welcome_msg_id && cardIs(db)) return { ok: true }
    const r = await show(db, call, g.chat_id, CARD)
    if (r.ok) {
      run(db, 'update tg_group set welcome_msg_id = ? where id = 1', r.result.message_id)
      setCur(db, 'tgg_card', CARD_SHA)
      if (g.welcome_msg_id && rights.can_pin_messages) await call('unpinChatMessage', { chat_id: g.chat_id, message_id: g.welcome_msg_id }) // an older card
    }
    return r
  })
  await step('pin', 'Card pinned', 'can_pin_messages', async () => {
    const id = group(db).welcome_msg_id
    return id ? call('pinChatMessage', { chat_id: g.chat_id, message_id: id, disable_notification: true }) : { ok: false, error: 'No card to pin.' }
  })
  // what only the owner can set in Telegram: said, never skipped over
  const chat = (await call('getChat', { chat_id: g.chat_id })).result
  const own = (key, label, ok, why) => steps.push({ key, label, ok: !!chat && ok, ...(chat && ok ? {} : { why: chat ? why : 'Telegram did not answer. Try again.' }) })
  const extra = rights.extra ?? []
  steps.push({ key: 'rights', label: 'The bot has its four rights and no more', ok: !missing(rights).length && !extra.length, ...(extra.length ? { why: `Switch off: ${extra.map((k) => EXTRA_WORDS[k] ?? k).join(', ')}.` } : missing(rights).length ? { why: 'A right is missing, see the list above.' } : {}) })
  own('private', 'No public link', !chat?.username, 'In Telegram: Edit, Group type, Private.')
  own('history', 'Old messages hidden from new people', !chat?.has_visible_history, 'In Telegram: Edit, Chat history for new members, Hidden.')
  own('topics', 'Topics off', !chat?.is_forum, 'In Telegram: Edit, Topics, off.')
  if (steps[0].ok) run(db, 'update tg_group set title = ? where id = 1', GROUP_TITLE)
  audit(db, now, me.id, 'tg.group.setup', g.chat_id, Object.fromEntries(steps.map((s) => [s.key, s.ok])))
  return { steps }
}

/** An announcement for everyone, in the group, when the owner has switched that on. Words only: the writer's own. */
export async function postNews(db, now, token, news, { fetchImpl = fetch } = {}) {
  const g = group(db)
  if (!token || g.state !== 'on' || g.announce !== 1 || news?.roles) return { sent: false }
  const text = `${news.title}\n\n${String(news.text).slice(0, 3400)}\n\n${news.author}, Gully Labs`
  const r = await botApi(token, fetchImpl)('sendMessage', { chat_id: g.chat_id, text, disable_web_page_preview: true, reply_markup: { inline_keyboard: [[{ text: 'Read in the portal', url: APP_LINK }]] } })
  audit(db, now, null, r.ok ? 'tg.group.news' : 'tg.group.news_failed', news.id, r.ok ? null : { error: r.error })
  return { sent: r.ok }
}

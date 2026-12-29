// The bot's own short cards in the team group: one line, one button into the private chat, and Close (owner 2026-12-28).
// A new card replaces the bot's last one. Close is for the person who asked, or a group admin. A card nobody touches goes
// away after about two minutes. Only messages written down here are ever deleted, and the row is written when the bot
// sends the card: a person's message, a post, the pinned card or anything else can never be in this table.
import { all, one, run } from './db.mjs'

export const CARD_MS = 120_000
export const CLOSED = 'Closed.'
const NOT_THERE = /message to delete not found|message to edit not found|message is not modified/i

const drop = (db, chat, id) => run(db, 'delete from tg_cards where chat_id = ? and message_id = ?', String(chat), Number(id))
export const isCard = (db, chat, id) => one(db, 'select * from tg_cards where chat_id = ? and message_id = ?', String(chat), Number(id)) ?? null
/** Somebody pinned it: from now on it is theirs, and the bot leaves it alone. */
export const pinned = (db, chat, id) => Number(drop(db, chat, id).changes) > 0

/** Takes one card away. When Telegram refuses (too old), it becomes one short line without buttons. */
export async function close(db, call, chat, id) {
  if (!isCard(db, chat, id)) return false
  const r = await call('deleteMessage', { chat_id: chat, message_id: Number(id) })
  if (!r.ok && r.status !== 400 && r.status !== 403) return false // Telegram is slow or down: tried again
  if (!r.ok && !NOT_THERE.test(r.error ?? '')) {
    const e = await call('editMessageText', { chat_id: chat, message_id: Number(id), text: CLOSED, reply_markup: { inline_keyboard: [] } })
    if (!e.ok && e.status !== 400 && e.status !== 403) return false
  }
  drop(db, chat, id)
  return true
}
export async function open(db, now, call, chat, asker, view) {
  for (const c of all(db, 'select * from tg_cards where chat_id = ?', String(chat))) await close(db, call, chat, c.message_id)
  const r = await call('sendMessage', { chat_id: chat, text: view.text, disable_notification: true, disable_web_page_preview: true, reply_markup: { inline_keyboard: view.keyboard } })
  if (r.ok && r.result?.message_id) run(db, 'insert or replace into tg_cards (chat_id, message_id, asker, created_at) values (?,?,?,?)', String(chat), r.result.message_id, asker == null ? null : String(asker), now)
  return r
}
/** The Close press. -> the toast, or null when the card is closed. */
export async function press(db, call, chat, id, from) {
  const c = isCard(db, chat, id)
  let may = !!c && c.asker === String(from)
  if (!may) {
    const m = await call('getChatMember', { chat_id: chat, user_id: Number(from) })
    may = m.ok && ['creator', 'administrator'].includes(m.result?.status)
  }
  if (!may) return 'Only the person who asked, or a group admin, can close this.'
  if (!c) return 'This one stays. A group admin can delete it in Telegram.'
  return (await close(db, call, chat, id)) ? null : 'Telegram did not answer. Try again.'
}
/** Once a minute, and after a restart: closes what is old. A card that was pinned since is left where it is. */
export async function sweep(db, now, call) {
  const due = all(db, 'select * from tg_cards where created_at <= ? order by created_at limit 20', now - CARD_MS)
  let n = 0
  for (const c of due) {
    const chat = await call('getChat', { chat_id: c.chat_id })
    if (!chat.ok && chat.status !== 400 && chat.status !== 403) break
    if (chat.result?.pinned_message?.message_id === c.message_id) drop(db, c.chat_id, c.message_id)
    else if (await close(db, call, c.chat_id, c.message_id)) n++
    else if (c.tries >= 10) drop(db, c.chat_id, c.message_id)
    else run(db, 'update tg_cards set tries = tries + 1 where chat_id = ? and message_id = ?', c.chat_id, c.message_id)
  }
  return n
}

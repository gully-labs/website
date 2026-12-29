// From the chat to the phone's real browser and back (owner 2026-12-28). Passkeys do not work in Telegram's own browser,
// so signing in with Oriden, connecting X and signing with a wallet happen in the person's browser. This file is the
// whole bridge, for people on the team ("link my account") and for people who apply:
//
//   1 make     the bot makes a link /go/<token>: one Telegram account, one step, 15 minutes, used once, only its hash
//              is kept. A newer link for the same step ends the older one.
//   2 open     the page says which Telegram account it is for. Reading the page uses nothing up (chat apps read links
//              for previews); the press on "Continue" does, and that browser gets a pass (a cookie, 20 minutes).
//   3 confirm  after the sign-in the page names both sides, "@ada" and "Ada L.", and asks. Yes gives that browser a
//              return code: t.me/GullyLabsBot?start=ok-<code>, 10 minutes, used once.
//   4 finish   the code counts only when the SAME Telegram account that asked for the link brings it back. So:
//              - a link sent on to somebody else: they sign in as themselves, press yes, and their own Telegram account
//                brings the code. It is not the one the link was made for, so nothing is linked and the code is dead.
//              - a link that somebody took: they can only sign in as themselves, and the code again needs the first account.
//
// Nothing here signs anybody in or decides who is on the team: the portal's own Oriden sign-in does (app.mjs).
import crypto from 'node:crypto'
import { all, one, run } from './db.mjs'
import { fail } from './core.mjs'

export const GO_MS = 15 * 60_000
export const PASS_MS = 20 * 60_000
export const CODE_MS = 10 * 60_000
export const PER_HOUR = 20
export const STEPS = Object.freeze(['team', 'apply', 'x', 'wallet'])
export const TOKEN = /^[A-Za-z0-9_-]{43}$/
export const START = 'ok-'
export const BOT = 'GullyLabsBot'
export const botLink = (start) => `https://t.me/${BOT}${start ? `?start=${start}` : ''}`

const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex')
const secret = () => crypto.randomBytes(32).toString('base64url')

/** 1: a link for this Telegram account and this step. `user` is Telegram's own word (message.from / callback_query.from). */
export function make(db, now, user, step, base, applicationId = null) {
  if (!STEPS.includes(step)) throw new Error(`golink: ${step}`)
  const id = String(user.id)
  run(db, 'delete from tg_go where created_at < ?', now - 86_400_000)
  if (Number(one(db, 'select count(*) n from tg_go where tg_user_id = ? and created_at > ?', id, now - 3_600_000).n) >= PER_HOUR) fail(429, 'slow_down', 'That is a lot of links in an hour. Try again later.')
  run(db, 'update tg_go set opened_at = ? where tg_user_id = ? and step = ? and opened_at is null', now, id, step)
  const token = secret()
  run(db, 'insert into tg_go (token_hash, tg_user_id, tg_username, tg_name, step, application_id, created_at) values (?,?,?,?,?,?,?)', sha(token), id, typeof user.username === 'string' ? user.username.slice(0, 64) : null, String([user.first_name, user.last_name].filter(Boolean).join(' ')).slice(0, 64) || null, step, applicationId, now)
  return `${String(base).replace(/\/+$/, '')}/go/${token}`
}
export const who = (g) => ({ username: g.tg_username, name: g.tg_name })
/** The link as the page may show it, or null: unknown, used, replaced or too old. */
export function peek(db, now, token) {
  if (!TOKEN.test(String(token ?? ''))) return null
  const g = one(db, 'select * from tg_go where token_hash = ?', sha(token))
  return g && !g.opened_at && now - g.created_at <= GO_MS ? g : null
}
/** 2: uses the link up. -> { row, pass } or null. Two presses at once: one of them wins. */
export function open(db, now, token) {
  if (!peek(db, now, token)) return null
  const pass = secret()
  const h = sha(token)
  if (Number(run(db, 'update tg_go set opened_at = ?, pass_hash = ? where token_hash = ? and opened_at is null', now, sha(pass), h).changes) !== 1) return null
  return { row: one(db, 'select * from tg_go where token_hash = ?', h), pass }
}
/** The step this browser is in the middle of, or null. */
export function byPass(db, now, pass) {
  if (!TOKEN.test(String(pass ?? ''))) return null
  const g = one(db, 'select * from tg_go where pass_hash = ?', sha(pass))
  return g && !g.done_at && now - g.opened_at <= PASS_MS ? g : null
}
/** Names one link to its own page without giving the link away: the yes must be for the link the page showed. */
export const nameOf = (g) => sha(`name:${g.token_hash}`).slice(0, 24)
/** 3: the person said yes in the browser. `subject`: "member:<id>" or "application:<id>". Only the last code counts. */
export function confirm(db, now, g, subject) {
  const code = secret()
  run(db, 'update tg_go set code_hash = ?, code_at = ?, subject = ? where token_hash = ?', sha(code), now, subject, g.token_hash)
  return botLink(`${START}${code}`)
}
/** 4: the code came back in Telegram. -> { ok, row } | { ok: false, why: 'dead' | 'other' }. Any try uses the code up. */
export function finish(db, now, code, userId) {
  const g = TOKEN.test(String(code ?? '')) ? one(db, 'select * from tg_go where code_hash = ?', sha(code)) : null
  if (!g || g.done_at || now - g.code_at > CODE_MS) return { ok: false, why: 'dead', row: g ?? undefined }
  run(db, 'update tg_go set done_at = ? where token_hash = ?', now, g.token_hash)
  return String(userId) === g.tg_user_id ? { ok: true, row: g } : { ok: false, why: 'other', row: g }
}
/** The step is over without a code (X connected, wallet signed): the pass ends with it. */
export const end = (db, now, g) => run(db, 'update tg_go set done_at = ? where token_hash = ? and done_at is null', now, g.token_hash)
export const openFor = (db, userId) => all(db, 'select * from tg_go where tg_user_id = ? order by created_at', String(userId))

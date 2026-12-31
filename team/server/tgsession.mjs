// Signed in by Telegram (owner 2026-12-29: "Sign in with Telegram: Soon" while the bot greets the same person already).
// The Mini App hands over Telegram's own signed start data; the portal lets the member in whose Telegram is linked.
//
//   who       only a Telegram account that a member linked themselves after an Oriden sign-in (telegram.mjs link,
//             golink.mjs), and only while that member is active. Nobody is added to the team here.
//   checked   signature with this bot's token, not older than 10 minutes, and used once (tg_used keeps its hash for a day)
//   may do    the person's own daily work: read, take a task, tick, send proof, write messages. The session is marked
//             "telegram", and needsOriden() below holds back everything else: money, wallets, people, settings, approvals.
//             The list is of what IS allowed, so a new route is held back until somebody adds it here.
//   ends      like any session (12 hours, 2 hours idle), and at once when Telegram is unlinked or another one is linked.
import { audit, createSession } from './core.mjs'
import { all, one, run } from './db.mjs'
import { callName, checkInitData, isMail } from './telegram.mjs'

export const MAX_AGE_S = 600
export const VIA = 'telegram'
const no = (status, code, message, more = {}) => ({ ok: false, status, code, message, ...more })

/** `current`: this browser's session or null. -> { ok, token, kept } | { ok: false, status, code, message } */
export function signIn(db, now, raw, botToken, current = null) {
  if (!botToken) return no(503, 'tg_not_connected', 'The bot is not connected right now. Sign in with Oriden.')
  // the signature first; the age is judged below, so an old page of the right bot gets a kinder answer than a forged one
  const chk = checkInitData(raw, botToken, { now, maxAgeSec: Infinity })
  if (!chk.ok) return no(400, 'bad_init_data', chk.why)
  const m = one(db, "select * from members where tg_user_id = ? and status = 'active'", chk.user.id)
  // the page was loaded again: the session of the same person goes on, with the rights it has
  if (m && current?.member.id === m.id) return { ok: true, kept: true, member: m }
  if (!m) return no(404, 'not_linked', 'This Telegram account is not linked to anybody on the team yet.')
  if (now / 1000 - chk.authDate > MAX_AGE_S) return no(410, 'tg_old', 'This page has been open for a while. Close it and open it again from the bot.')
  const hash = new URLSearchParams(raw).get('hash')
  run(db, 'delete from tg_used where at < ?', now - 86_400_000)
  if (Number(run(db, 'insert or ignore into tg_used (hash, at) values (?, ?)', hash, now).changes) !== 1) return no(410, 'tg_used', 'This page was opened before. Close it and open it again from the bot.')
  const s = createSession(db, now, m.id, VIA)
  audit(db, now, m.id, 'signin.telegram', String(m.id))
  return { ok: true, kept: false, token: s.token, member: m }
}

/** What a Telegram session may ask for. Everything else is held back; test-tgsession.mjs fails on a route of the portal
 *  that is neither here nor on its list of held ones, so somebody has to decide about each new one. */
export const READ_OK = Object.freeze([
  /^\/api\/(?:me|me\/pay|home|tasks|listings|texts|share|library|week|learn|routines|points|questions|claims|tg|qr|seo|seo\/report|announcements|articles)$/,
  /^\/api\/(?:tasks|proof|articles)\/\d+$/,
  /^\/api\/library\/[a-z0-9-]+$/,
  /^\/api\/listings\/\d+\/kit$/,
  /^\/api\/chat(?:\/(?:stream|changes|choices|rooms\/\d+|task\/\d+))?$/,
  /^\/(?:files\/library|kit|sitemark|writingmark)\//,
])
/** Their own page only: the owner's answer on the same address is team admin. */
const READ_OWN = /^\/api\/(?:refer|tg\/group)$/
export const WRITE_OK = Object.freeze([
  /^\/api\/tasks\/\d+\/(?:proof|tick)$/,
  /^\/api\/listings\/\d+\/(?:claim|url|check)$/,
  // an article on another site: tick a step, paste the address. Confirming it and the accounts are a lead's: held
  /^\/api\/articles\/\d+\/(?:tick|link)$/,
  /^\/api\/chat\/(?:here|choices|direct|(?:rooms|task)\/\d+\/send|messages\/\d+\/(?:edit|delete)|rooms\/\d+\/(?:read|mute))$/,
  /^\/api\/announcements\/\d+\/read$/,
  /^\/api\/(?:learn|practice|texts\/start|me\/onboarding|questions\/ask|tg\/alerts|tg\/unlink|tg\/group\/join)$/,
])
/** Does this request need the stronger sign-in? Always false for a session made with Oriden. */
export function needsOriden(sess, method, p, body = null) {
  if (sess.via !== VIA) return false
  if (method === 'GET' || method === 'HEAD') return !(READ_OK.some((r) => r.test(p)) || (READ_OWN.test(p) && sess.member.role !== 'owner'))
  // taking a task for yourself is daily work; giving one to somebody is a lead's step
  if (/^\/api\/tasks\/\d+\/assign$/.test(p)) return Number(body?.assigneeId) !== sess.member.id
  return !WRITE_OK.some((r) => r.test(p))
}
/** Many lists show the email where a person has no name. A Telegram session never gets it: every JSON answer goes
 *  through this, so a new list is covered too. Their own address stays. -> a replacer for JSON.stringify */
export function noMail(db, me) {
  const key = (v) => v.trim().toLowerCase()
  const shown = new Map(all(db, 'select id, name, email from members where id != ?', me.id).flatMap((m) => [m.email, m.name ?? ''].filter(isMail).map((v) => [key(v), callName(m)])))
  return (_, v) => (typeof v === 'string' && isMail(v) ? shown.get(key(v)) ?? v : v)
}
export const ORIDEN_FIRST = Object.freeze({ code: 'oriden_first', message: 'This part needs your Oriden sign-in. Telegram opens your daily work; money, wallets and team admin ask for more.' })

// The hand-over to the team portal (team/server/tggroup.mjs). The team has one private Telegram group with this bot
// as its admin; the portal decides who may be in it. The hub stays the only reader of updates and the owner of the
// webhook, the menu and the commands. It passes on, and nothing else:
//
//   chat_join_request, chat_member, my_chat_member   whatever the chat (the portal ignores every chat but its own)
//   /teamgroup, /today, /portal                      typed in a group
//   /tasks, /proof, /pay, /tutorial ... (below)      typed to the bot in a private chat (owner 2026-12-28). The portal
//                                                    answers only the linked account of a person on the team; for anyone
//                                                    else it says "not handled" and the hub goes on as with any message.
//
//   any command typed in the team's own group         answered there by the portal, with one line and one button. The hub asks
//                                                    the portal whether a group is that one (its id only, no message),
//                                                    keeps the answer for a while, and says nothing there itself
//   /apply, /start portal|apply|tm-...|ok-..., and buttons "tm:..."   the team's screens and Apply (team/server/tgbot.mjs). A plain
//                                                    /start is the hub's own menu, for everybody
//   words typed in a private chat                    only while Apply waits for an answer there: the hub asks with the
//                                                    person's id (teamWaits) and passes the words on only after a yes
//
// POST <TEAM_PORTAL_URL>/internal/tg/update on our own docker network, the update as JSON, with
//   x-gully-ts   the time in ms
//   x-gully-sig  hex HMAC-SHA256("<ts>.<body>") under a key both sides derive from the bot token
// so nothing else on that network can make the portal act. The portal answers { handled }. A portal that is down or
// slow never holds the bot up: 3 s, then the hub goes on as before. As a group admin the bot is sent every message
// of that group by Telegram; the hub reads only commands and keeps none of it.
//
//   TEAM_PORTAL_URL   default http://gullylabs-team:8080 in production, off elsewhere. "off" switches it off.
import crypto from 'node:crypto'

export const TEAM_UPDATES = Object.freeze(['chat_join_request', 'chat_member', 'my_chat_member'])
export const TEAM_COMMANDS = Object.freeze(['teamgroup', 'today', 'portal'])
export const MEMBER_COMMANDS = Object.freeze(['tasks', 'proof', 'pay', 'points', 'invite', 'teamhelp', 'tutorial', 'links', 'portal', 'apply', 'team'])
const START = '(?:portal|apply|ref-[a-z0-9]{4,16}|ok-[A-Za-z0-9_-]{43}|tm-[a-z]+(?:-\\d{1,12})?)'
/** A start parameter that belongs to the team portal. */
export const isTeamStart = (p) => new RegExp(`^${START}$`, 'i').test(String(p ?? ''))
/** Buttons of the team's screens carry this in front; the hub never uses it. */
export const TEAM_BUTTON = 'tm:'
const CMD = new RegExp(`^/(?:${TEAM_COMMANDS.join('|')})(?:@\\w+)?(?:\\s|$)`, 'i')
const MCMD = new RegExp(`^/(?:(?:${MEMBER_COMMANDS.join('|')})(?:@\\w+)?|start(?:@\\w+)?\\s+${START})\\s*$`, 'i')
const TIMEOUT_MS = 3_000

export function teamPortalUrl(env = process.env) {
  const v = String(env.TEAM_PORTAL_URL ?? '').trim()
  if (v.toLowerCase() === 'off') return ''
  if (/^https?:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(v)) return v
  return env.NODE_ENV === 'production' ? 'http://gullylabs-team:8080' : ''
}
/** True for the updates the portal is told about. */
export function isTeamUpdate(u) {
  if (!u || typeof u !== 'object') return false
  if (TEAM_UPDATES.some((k) => u[k])) return true
  if (u.callback_query) return u.callback_query.message?.chat?.type === 'private' && String(u.callback_query.data ?? '').startsWith(TEAM_BUTTON)
  const m = u.message
  if (!m || typeof m.text !== 'string') return false
  if (m.chat?.type === 'private') return MCMD.test(m.text)
  return ['group', 'supergroup'].includes(m.chat?.type) && CMD.test(m.text)
}
const groupOf = (u) => {
  const c = (u?.message ?? u?.edited_message ?? u?.callback_query?.message)?.chat
  return c && ['group', 'supergroup'].includes(c.type) ? c : null
}
/** The public chat belongs to its guard (public-chat/own.mjs), which sees every update of it first. Should one get past, nothing else answers there. */
export const SILENT_GROUPS = Object.freeze(['gullylabschat'])
const teamChats = new Map() // chat id -> { is, until }
const YES_MS = 600_000
const NO_MS = 60_000
/** True when the hub must not answer here: the team's private group, or a silent one. The team group's commands go to the portal. */
export async function quietGroup(u, token, opt = {}) {
  const c = groupOf(u)
  if (!c) return false
  if (SILENT_GROUPS.includes(String(c.username ?? '').toLowerCase())) return true
  const now = (opt.now ?? Date.now)()
  let k = teamChats.get(c.id)
  if (!k || k.until <= now) {
    const is = await forwardToTeam({ chat_check: { id: c.id } }, token, { ...opt, answer: true })
    // the portal did not answer: a group known as the team's stays quiet
    k = { is: is ?? k?.is ?? false, until: now + (is ? YES_MS : NO_MS) }
    if (teamChats.size > 2_000) teamChats.clear()
    teamChats.set(c.id, k)
  }
  // commands, the Close button of the portal's own cards, and "somebody pinned a message"
  if (k.is && (/^\/[a-z]/i.test(u.message?.text ?? '') || u.message?.pinned_message || String(u.callback_query?.data ?? '').startsWith(TEAM_BUTTON))) await forwardToTeam(u, token, opt)
  return k.is
}
export const signTeamForward = (token, ts, raw) => crypto.createHmac('sha256', crypto.createHmac('sha256', String(token)).update('gully-team-forward').digest()).update(`${ts}.${raw}`).digest('hex')

/** Hands one update to the portal. -> true when the portal dealt with it. Never throws. */
export async function forwardToTeam(u, token, { fetchImpl = fetch, now = Date.now, env = process.env, answer = false, onTeam = null } = {}) {
  const down = answer ? null : false // `answer`: tell "no" from "no answer"
  const base = teamPortalUrl(env)
  if (!base || !token) return down
  try {
    const raw = JSON.stringify(u)
    const ts = String(now())
    const r = await fetchImpl(`${base}/internal/tg/update`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-gully-ts': ts, 'x-gully-sig': signTeamForward(token, ts, raw) }, body: raw, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) })
    if (r.status !== 200) return down
    const j = await r.json().catch(() => null)
    if (typeof j?.team === 'boolean') onTeam?.(j.team)
    return j?.handled === true
  } catch {
    return down
  }
}
/** Is a question of Apply waiting for what this person types? Asked with the id alone. */
export const teamWaits = async (id, token, opt = {}) => /^\d{1,20}$/.test(String(id ?? '')) && (await forwardToTeam({ apply_check: { id: String(id) } }, token, opt))

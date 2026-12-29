// The team portal in Telegram (owner "2 yes", 2026-12-21): @GullyLabsBot opens the portal as a Mini App
// (web_app buttons in private chats and the menu button of each linked person's own chat) and sends each member short alerts: task approved, points, pay run ready, paid, claim open.
//
//   sign-in   a member who linked their Telegram is signed in at once from Telegram's signed start data, for their daily
//             work only (owner 2026-12-29; tgsession.mjs). It was "Soon" because sign-in was left to a bot of Oriden's
//             that does not exist; the link below, made after an Oriden sign-in, already says who the person is.
//   link      only through the bot (golink.mjs): the page names both accounts, the person says yes, and the code comes
//             back from the same Telegram account. The Mini App's initData alone never links anybody.
//   alerts    collected from the portal's own tables (cursor per kind, one row per member, kind and ref, so nothing is
//             sent twice) into tg_outbox, then sent by the Bot API. No token = nothing is sent and Settings says
//             "Not connected". A member can switch alerts off.
//             The button opens the Mini App page (/tg?to=<page>), which signs the person in when needed and goes there.
//   token     TEAM_TG_BOT_TOKEN (box .env), or the owner pastes it in Settings: written to DATA_DIR/secrets/tg-bot.key
//             (mode 600), never shown or sent back again. The file wins.
//   shared    the hub (website/server/telegram.mjs) runs the same bot: it answers people through a webhook and owns the
//             bot's menu button, commands and texts. The portal only calls the methods in ALLOWED below, and only with
//             the chat of a linked member (the menu button and command list too: never without that chat_id). It never reads updates and never sets anything for the whole bot, so the two
//             cannot break each other. test-telegram.mjs fails on any other method.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { all, one, run } from './db.mjs'
import { CHAT_COMMANDS } from './botfacts.mjs'

/** Everything the portal may ask of the shared bot. getMe reads the bot's own name (Settings, app.mjs). */
export const ALLOWED = Object.freeze(['getMe', 'sendMessage', 'setChatMenuButton', 'setMyCommands', 'deleteMyCommands'])
/** For groups and web pages: opens the private chat, where the bot answers with the button that opens the portal (tggroup.mjs). */
export const APP_LINK = 'https://t.me/GullyLabsBot?start=portal'
export const TOKEN_RE = /^\d{5,16}:[A-Za-z0-9_-]{30,64}$/
const keyFile = (dataDir) => path.join(dataDir ?? process.env.DATA_DIR ?? '.data', 'secrets', 'tg-bot.key')
export function botToken(dataDir, env = process.env) {
  try {
    const k = fs.readFileSync(keyFile(dataDir), 'utf8').trim()
    if (k) return k
  } catch {
    /* no file: the env value */
  }
  return env.TEAM_TG_BOT_TOKEN || ''
}
/** Write-only: store or clear the bot token. Returns whether a token is set afterwards. */
export function saveBotToken(dataDir, token, env = process.env) {
  const f = keyFile(dataDir)
  if (!token) {
    fs.rmSync(f, { force: true })
    return !!botToken(dataDir, env)
  }
  if (!TOKEN_RE.test(token)) throw Object.assign(new Error('bad token'), { code: 'bad_key' })
  fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 })
  fs.writeFileSync(`${f}.new`, token, { mode: 0o600 })
  fs.renameSync(`${f}.new`, f)
  return true
}

/**
 * Checks Telegram Web App initData (the raw query string). -> { ok, user: { id, username, firstName }, authDate } |
 * { ok: false, why }. data_check_string = every field but hash, sorted, "key=value" joined by "\n";
 * secret = HMAC_SHA256(key "WebAppData", bot token); hash = hex HMAC_SHA256(secret, data_check_string).
 */
export function checkInitData(raw, token, { now = Date.now(), maxAgeSec = 86_400 } = {}) {
  if (!token) return { ok: false, why: 'The Telegram bot is not connected yet.' }
  if (typeof raw !== 'string' || !raw || raw.length > 4096) return { ok: false, why: 'Open this page from @GullyLabsBot in Telegram.' }
  const params = new URLSearchParams(raw)
  if (new Set(params.keys()).size !== [...params.keys()].length) return { ok: false, why: 'The Telegram data repeats a field.' }
  const hash = params.get('hash') ?? ''
  if (!/^[0-9a-f]{64}$/.test(hash)) return { ok: false, why: 'The Telegram data is not signed.' }
  params.delete('hash')
  const dcs = [...params.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, v]) => `${k}=${v}`).join('\n')
  const secret = crypto.createHmac('sha256', 'WebAppData').update(token).digest()
  const want = crypto.createHmac('sha256', secret).update(dcs).digest()
  if (!crypto.timingSafeEqual(want, Buffer.from(hash, 'hex'))) return { ok: false, why: 'The Telegram data did not come from @GullyLabsBot.' }
  const authDate = Number(params.get('auth_date'))
  if (!(authDate > 0) || now / 1000 - authDate > maxAgeSec || authDate - now / 1000 > 300) return { ok: false, why: 'This Telegram session is old. Close the Mini App and open it again.' }
  let user
  try {
    user = JSON.parse(params.get('user') ?? 'null')
  } catch {
    user = null
  }
  if (!user || !Number.isSafeInteger(user.id) || user.id <= 0) return { ok: false, why: 'Telegram did not say who you are.' }
  return { ok: true, user: { id: String(user.id), username: typeof user.username === 'string' ? user.username.slice(0, 64) : null, firstName: typeof user.first_name === 'string' ? user.first_name.slice(0, 64) : null }, authDate }
}

/** Test helper: initData signed with `token`, as Telegram would send it. */
export function signInitDataForTest(fields, token) {
  const p = new URLSearchParams(fields)
  const dcs = [...p.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join('\n')
  const secret = crypto.createHmac('sha256', 'WebAppData').update(token).digest()
  p.set('hash', crypto.createHmac('sha256', secret).update(dcs).digest('hex'))
  return p.toString()
}

const fail = (status, code, message) => {
  throw Object.assign(new Error(message), { status, code })
}
/** The old Telegram account loses its way in the moment another one, or none, is linked. */
function endTelegramSessions(db, memberId, nextId) {
  if (one(db, 'select tg_user_id from members where id = ?', memberId)?.tg_user_id !== nextId) run(db, "delete from sessions where member_id = ? and via = 'telegram'", memberId)
}
export function link(db, now, member, user) {
  const other = one(db, 'select id from members where tg_user_id = ? and id != ?', user.id, member.id)
  if (other) fail(409, 'tg_taken', 'This Telegram account is linked to another team member. Unlink it there first.')
  endTelegramSessions(db, member.id, user.id)
  run(db, 'update members set tg_user_id = ?, tg_username = ?, tg_linked_at = ? where id = ?', user.id, user.username, now, member.id)
  run(db, 'insert into audit (ts, actor_id, action, target, detail) values (?,?,?,?,?)', now, member.id, 'tg.link', String(member.id), JSON.stringify({ username: user.username }))
  return view(db, member.id)
}
/** What a person is called in Telegram: their name, never an email, also not one saved as the name. */
export const isMail = (v) => /@.*\./.test(v ?? '')
export const callName = (m) => (isMail(m.name) ? '' : m.name?.trim()) || `Member without a name (${String(m.id).padStart(3, '0')})`
export function unlink(db, now, member) {
  endTelegramSessions(db, member.id, null)
  run(db, 'update members set tg_user_id = null, tg_username = null, tg_linked_at = null where id = ?', member.id)
  run(db, "delete from tg_outbox where member_id = ? and sent_at is null", member.id)
  run(db, 'insert into audit (ts, actor_id, action, target, detail) values (?,?,?,?,?)', now, member.id, 'tg.unlink', String(member.id), null)
  return view(db, member.id)
}
export function setAlerts(db, member, on) {
  run(db, 'update members set tg_alerts = ? where id = ?', on ? 1 : 0, member.id)
  return view(db, member.id)
}
export function view(db, memberId) {
  const m = one(db, 'select tg_user_id, tg_username, tg_linked_at, tg_alerts from members where id = ?', memberId)
  const recent = all(db, 'select kind, text, link, created_at, sent_at, error from tg_outbox where member_id = ? order by id desc limit 10', memberId).map((r) => ({ kind: r.kind, text: r.text, link: r.link, at: r.created_at, sent: !!r.sent_at && !r.error, error: r.error }))
  return { linked: !!m?.tg_user_id, username: m?.tg_username ?? null, linkedAt: m?.tg_linked_at ?? null, alerts: m?.tg_alerts !== 0, recent }
}

/* ----------------------------------------------------------------- alerts --- */

const cursor = (db, key, init) => {
  const r = one(db, 'select value from alert_cursors where key = ?', key)
  if (r) return Number(r.value)
  run(db, 'insert into alert_cursors (key, value) values (?, ?)', key, String(init))
  return Number(init)
}
const setCursor = (db, key, v) => run(db, 'insert into alert_cursors (key, value) values (?, ?) on conflict(key) do update set value = excluded.value', key, String(v))
const usd = (cents) => `$${(cents / 100).toFixed(2)}`
/** Queues one alert for a linked member with alerts on. Same member, kind and ref twice = once. */
export function queue(db, now, memberId, kind, ref, text, link = null, max = 900) {
  const m = one(db, 'select tg_user_id, tg_alerts, status from members where id = ?', memberId)
  if (!m?.tg_user_id || m.tg_alerts === 0 || m.status !== 'active') return false
  return Number(run(db, 'insert or ignore into tg_outbox (member_id, kind, ref, text, link, created_at) values (?,?,?,?,?,?)', memberId, kind, ref, text.slice(0, max), link, now).changes) > 0
}
const POINT_WORDS = { signup: 'a verified sign-up', listing: 'a listing found live', post: 'an approved post', onchain: 'an on-chain action', adjust: 'an adjustment by Gully Labs' }

/**
 * Turns new portal events into queued alerts. Cursors start at "now" on first run, so turning alerts on never sends a
 * backlog. -> number queued
 */
export function collect(db, now) {
  let n = 0
  // task approved (with its points, if any)
  const tc = cursor(db, 'tg_task', now)
  let tmax = tc
  for (const t of all(db, "select id, title, assignee_id, decided_at from tasks where status = 'approved' and decided_at > ? and assignee_id is not null order by decided_at limit 500", tc)) {
    const pts = one(db, "select points from points where ref = ? and member_id = ?", `task:${t.id}`, t.assignee_id)?.points ?? 0
    n += queue(db, now, t.assignee_id, 'task', String(t.id), `Task approved: ${t.title}${pts ? `. +${pts} points.` : '.'}`, `/tasks/${t.id}`) ? 1 : 0
    tmax = Math.max(tmax, t.decided_at)
  }
  setCursor(db, 'tg_task', tmax)
  // points not tied to a task (sign-ups, listings, adjustments)
  const pc = cursor(db, 'tg_points', Number(one(db, 'select coalesce(max(id), 0) n from points').n))
  let pmax = pc
  for (const p of all(db, "select id, member_id, kind, points from points where id > ? and points > 0 and ref not like 'task:%' and kind not in ('payout', 'payout_return') order by id limit 1000", pc)) {
    n += queue(db, now, p.member_id, 'points', String(p.id), `+${p.points} points for ${POINT_WORDS[p.kind] ?? 'your work'}.`, '/points') ? 1 : 0
    pmax = Math.max(pmax, p.id)
  }
  setCursor(db, 'tg_points', pmax)
  // pay run ready: the owner, and each person with a line in it
  const rc = cursor(db, 'tg_run', Number(one(db, 'select coalesce(max(id), 0) n from batches').n))
  let rmax = rc
  for (const b of all(db, 'select id, month, total_cents, payer_kind from batches where id > ? order by id limit 50', rc)) {
    const lines = all(db, "select member_id, cents from payouts where batch_id = ? and status != 'cancelled'", b.id)
    const owner = one(db, "select id from members where role = 'owner' and status = 'active'")
    if (b.payer_kind === 'eoa') {
      // the Monday run paid from the owner's own wallet (payrun.mjs)
      if (owner) n += queue(db, now, owner.id, 'run', String(b.id), `Monday pay run is ready: ${lines.length} ${lines.length === 1 ? 'payment' : 'payments'}, ${usd(b.total_cents)}. Open it, check the list and pay from your wallet.`, '/payouts') ? 1 : 0
      for (const l of lines) n += queue(db, now, l.member_id, 'run', String(b.id), `Your pay of ${usd(l.cents)} is in Monday's run. You are told again when it reaches your wallet.`, '/') ? 1 : 0
      rmax = Math.max(rmax, b.id)
      continue
    }
    if (owner) n += queue(db, now, owner.id, 'run', String(b.id), `Pay run ${b.month} is ready to sign: ${lines.length} ${lines.length === 1 ? 'payment' : 'payments'}, ${usd(b.total_cents)}. Check FUND FIRST before you sign.`, `/payouts/${b.id}`) ? 1 : 0
    for (const l of lines) n += queue(db, now, l.member_id, 'run', String(b.id), `Your payout of ${usd(l.cents)} is in the ${b.month} run. It is paid once the Gully Labs Marketing Safe signs it.`, '/points') ? 1 : 0
    rmax = Math.max(rmax, b.id)
  }
  setCursor(db, 'tg_run', rmax)
  // paid (read back from Base)
  const yc = cursor(db, 'tg_paid', now)
  let ymax = yc
  for (const p of all(db, "select id, member_id, cents, paid_at from payouts where status = 'paid' and paid_at > ? order by paid_at limit 500", yc)) {
    n += queue(db, now, p.member_id, 'paid', String(p.id), `Paid: ${usd(p.cents)} reached your wallet on Base.`, '/points') ? 1 : 0
    ymax = Math.max(ymax, p.paid_at)
  }
  setCursor(db, 'tg_paid', ymax)
  return n
}

/**
 * A payout wallet was set or changed: the person and the owner are told at once (owner 2026-12-28, in place of the old
 * 48-hour wait). `ref` = the wallet proof's id, so one change is one alert each. -> number queued
 */
export function walletChanged(db, now, member, wallet, replaced, ref) {
  const short = (a) => `${a.slice(0, 6)}…${a.slice(-4)}`
  let n = queue(db, now, member.id, 'wallet', String(ref), `Your payout wallet is now ${short(wallet)}${replaced ? ` (it was ${short(replaced)})` : ''}. If you did not do this, tell team@gullylabs.xyz at once.`, '/me') ? 1 : 0
  const owner = one(db, "select id from members where role = 'owner' and status = 'active'")
  if (owner) n += queue(db, now, owner.id, 'wallet', String(ref), `${callName(member)} ${replaced ? 'changed' : 'set'} their payout wallet: ${short(wallet)}${replaced ? ` (it was ${short(replaced)})` : ''}. The next pay run shows it on their line.`, `/people/${member.id}`) ? 1 : 0
  return n
}

/**
 * Claim open: each stored round read on chain (claims.listRounds); a round that reads "open" queues one alert to each
 * member with a line in it (their signed wallets). `rounds` = listRounds() output.
 */
export function collectClaims(db, now, rounds) {
  let n = 0
  for (const r of rounds?.rounds ?? []) {
    if (r.state !== 'open') continue
    const row = one(db, 'select tree from claim_rounds where round_id = ? and lower(contract) = lower(?)', r.roundId, rounds.contract)
    if (!row) continue
    for (const c of JSON.parse(row.tree).claims) {
      const m = one(db, "select m.id from members m where lower(m.payout_wallet) = lower(?) or exists (select 1 from wallet_proofs w where w.member_id = m.id and lower(w.address) = lower(?)) limit 1", c.account, c.account)
      if (!m) continue
      n += queue(db, now, m.id, 'claim', `${r.roundId}:${c.index}`, `Your claim in round ${r.roundId}${r.label ? ` (${r.label})` : ''} is open. Claim it before ${new Date(r.end * 1000).toISOString().slice(0, 10)}; you pay the gas.`, '/claims') ? 1 : 0
    }
  }
  return n
}

/** Sends due alerts through the Bot API (25 a call). A blocked bot or a bad chat stops that row, never the queue. */
export async function send(db, now, token, base, fetchImpl = fetch) {
  if (!token) return { sent: 0, failed: 0, connected: false }
  let sent = 0
  let failed = 0
  for (const r of all(db, 'select o.*, m.tg_user_id from tg_outbox o join members m on m.id = o.member_id where o.sent_at is null and m.tg_user_id is not null and o.tries < 5 order by o.id limit 25')) {
    const body = { chat_id: r.tg_user_id, text: r.text, disable_web_page_preview: true, ...(r.link ? { reply_markup: { inline_keyboard: [[{ text: 'Open in the team portal', web_app: { url: `${base}/tg?to=${encodeURIComponent(r.link)}` } }]] } } : {}) }
    try {
      const res = await fetchImpl(`https://api.telegram.org/bot${token}/sendMessage`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(8000) })
      const j = await res.json().catch(() => ({}))
      if (res.ok && j.ok) {
        run(db, 'update tg_outbox set sent_at = ?, error = null where id = ?', now, r.id)
        sent++
      } else if (res.status === 403 || res.status === 400) {
        // the member blocked the bot or never started it: stop this row, keep the reason for their page
        run(db, 'update tg_outbox set sent_at = ?, tries = tries + 1, error = ? where id = ?', now, res.status === 403 ? 'Start @GullyLabsBot in Telegram so it can message you.' : 'Telegram refused this message.', r.id)
        failed++
      } else {
        run(db, 'update tg_outbox set tries = tries + 1, error = ? where id = ?', `Telegram answered ${res.status}`, r.id)
        failed++
      }
    } catch {
      run(db, "update tg_outbox set tries = tries + 1, error = 'Telegram did not answer' where id = ?", r.id)
      failed++
    }
  }
  return { sent, failed, connected: true }
}

/**
 * The menu button of a linked person's own chat opens the portal; once they unlink or leave the team it goes back to the
 * bot's own. Each chat is set once (alert_cursors 'tg-menu3:<chat>': 1 = set, a later time = refused, try again then).
 */
export async function syncMenus(db, now, token, base, fetchImpl = fetch) {
  if (!token) return { set: 0, reset: 0 }
  const linked = new Set(all(db, "select tg_user_id id from members where status = 'active' and tg_user_id is not null").map((r) => String(r.id)))
  const known = new Map(all(db, "select key, value from alert_cursors where key like 'tg-menu3:%'").map((r) => [r.key.slice(9), Number(r.value)]))
  const ask = async (url, body) => {
    try {
      const r = await fetchImpl(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(8000) })
      return r.ok && (await r.json().catch(() => null))?.ok === true
    } catch {
      return false
    }
  }
  const api = `https://api.telegram.org/bot${token}`
  // the portal button and the team's command list, or both back to the bot's own
  const put = async (chat, menu_button) => {
    const scope = { type: 'chat', chat_id: Number(chat) }
    return (await ask(`${api}/setChatMenuButton`, { chat_id: Number(chat), menu_button })) && (menu_button.type === 'default' ? ask(`${api}/deleteMyCommands`, { scope }) : ask(`${api}/setMyCommands`, { scope, commands: CHAT_COMMANDS }))
  }
  const out = { set: 0, reset: 0 }
  for (const id of [...linked].filter((x) => !known.has(x) || (known.get(x) > 1 && known.get(x) <= now)).slice(0, 25)) {
    const ok = await put(id, { type: 'web_app', text: 'Team portal', web_app: { url: `${base}/tg` } })
    setCursor(db, `tg-menu3:${id}`, ok ? 1 : now + 3_600_000)
    if (ok) out.set++
  }
  for (const id of [...known.keys()].filter((x) => !linked.has(x)).slice(0, 25)) {
    if (known.get(id) !== 1 || (await put(id, { type: 'default' }))) {
      run(db, 'delete from alert_cursors where key = ?', `tg-menu3:${id}`)
      out.reset++
    }
  }
  return out
}

/** For Settings: how many people have linked their Telegram, out of everyone active. */
export const reach = (db) => ({ linked: Number(one(db, "select count(*) n from members where status = 'active' and tg_user_id is not null").n), people: Number(one(db, "select count(*) n from members where status = 'active'").n) })

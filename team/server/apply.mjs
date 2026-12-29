// Open sign-up for ambassadors (owner 2026-12-21). Anyone signs in with Oriden and applies; nobody gets into the portal
// until the owner approves. An applicant is NOT a member: applications and their sessions live in their own tables and
// their own cookie, so an applicant session can never open a member page or API. Staff stay invite-only.
//
//   1 Oriden     the sign-in itself (app.mjs sends a non-member here instead of the old "not on the team" error)
//   2 Connect X  OAuth 2.0 Authorization Code with PKCE (confidential client). Proves the account; the handle is never
//                typed. The access token is kept in memory only, for the post check, and dropped (and revoked) as soon
//                as the post is verified, the applicant disconnects, or 2 hours pass. No refresh token is asked for.
//   3 Post       the applicant posts a prefilled text with a personal one-time code. Checked automatically with the X
//                API (pay per use: every paid read is counted against a daily cap), or free through X's public oEmbed
//                when the applicant pastes the post link.
//   4 Wallet     the applicant signs a plain message (EIP-191, sign-in-with-Ethereum style: domain, address, nonce,
//                chain, expiry). No transaction, no cost.
//   Submit ->    the owner approves or rejects. Approval makes an ambassador (never another role).
//
// Without X keys the flow says "Opens soon" and nothing can be submitted. Nothing is ever marked verified by hand.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { all, getSettings, one, run, tx } from './db.mjs'
import { audit, Fail, fail, sha, tag } from './core.mjs'
import { normHandle, readX, xPostId } from './verify.mjs'
import { recoverPersonalSign, toChecksum } from './vendor/evm-sig.mjs'

const DAY = 86_400_000
const lc = (s) => String(s ?? '').trim().toLowerCase()
const b64u = (b) => Buffer.from(b).toString('base64url')
export const ADDR = /^0x[0-9a-fA-F]{40}$/

/* ----------------------------------------------------------------- config --- */

// PENDING COUNSEL (owner list 2026-12-21): the one place the verification post is worded. {code} is the applicant's
// one-time code. It says what the post is, and that a later ambassador may be paid. TEAM_APPLY_POST_TEXT replaces it.
export const POST_TEXT_PENDING_COUNSEL = 'I am applying to be a Gully Labs ambassador. This post verifies my X account. Code: {code}\n\nIf I am accepted, @Gully_Labs may pay me for posts about its products.'
export const postText = (code, env = process.env) => {
  const t = String(env.TEAM_APPLY_POST_TEXT || '').trim()
  return (t.includes('{code}') && t.length <= 260 ? t : POST_TEXT_PENDING_COUNSEL).replaceAll('{code}', code)
}
export const intentUrl = (text) => `https://x.com/intent/post?text=${encodeURIComponent(text)}`

export const RULES = Object.freeze({
  sentPerNetworkDay: 10, // applications one network may send in 24 hours
  sentPerDay: 200, // and everybody together, so a flood cannot bury the real ones
  autoChecks: 3, // paid X reads per application; after that the applicant pastes the link (free)
  autoCheckGapMs: 20_000,
  linkChecksPerHour: 10,
  connectsPerDay: 5,
  challengeTtlMs: 10 * 60_000,
  signLinkTtlMs: 15 * 60_000,
  sessionMs: 12 * 3_600_000,
  idleMs: 2 * 3_600_000,
  reapplyDays: 30,
  tokenMs: 2 * 3_600_000,
  // X pay-per-use prices in millionths of a dollar (docs.x.com/x-api/getting-started/pricing, read 2026-12-21)
  userReadMicros: 10_000,
  postReadMicros: 5_000,
  timelinePosts: 5,
})

/* ------------------------------------------------------------- X app keys --- */

const keyFile = (dataDir) => path.join(dataDir, 'secrets', 'x-client.json')
export const X_ID_RE = /^[A-Za-z0-9_-]{16,80}$/
export const X_SECRET_RE = /^[A-Za-z0-9_-]{32,128}$/
/** -> { clientId, clientSecret } or null. The file (written from Settings) wins over the env values. */
export function xKeys(dataDir, env = process.env) {
  try {
    const j = JSON.parse(fs.readFileSync(keyFile(dataDir), 'utf8'))
    if (j.clientId && j.clientSecret) return { clientId: j.clientId, clientSecret: j.clientSecret }
  } catch {
    /* no file: the env values */
  }
  return env.TEAM_X_CLIENT_ID && env.TEAM_X_CLIENT_SECRET ? { clientId: env.TEAM_X_CLIENT_ID, clientSecret: env.TEAM_X_CLIENT_SECRET } : null
}
/** Write-only: store or clear the X app keys. Returns whether keys are set afterwards. Never returns a key. */
export function saveXKeys(dataDir, keys, env = process.env) {
  const f = keyFile(dataDir)
  if (!keys) {
    fs.rmSync(f, { force: true })
    return !!xKeys(dataDir, env)
  }
  if (!X_ID_RE.test(keys.clientId ?? '') || !X_SECRET_RE.test(keys.clientSecret ?? '')) throw Object.assign(new Error('bad key'), { code: 'bad_key' })
  fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 })
  fs.writeFileSync(`${f}.new`, JSON.stringify({ clientId: keys.clientId, clientSecret: keys.clientSecret }), { mode: 0o600 })
  fs.renameSync(`${f}.new`, f)
  return true
}

/* ------------------------------------------------------------ spend meter --- */

const utcDay = (ts) => new Date(ts).toISOString().slice(0, 10)
export const capMicros = (db) => Math.round(Number(getSettings(db).apply_x_cap_usd_day) * 1e6)
export const spentMicros = (db, now) => Number(one(db, 'select micros from x_spend where day = ?', utcDay(now))?.micros ?? 0)
/** Is there room for a read that costs up to `micros` today? */
export const budgetFor = (db, now, micros) => spentMicros(db, now) + micros <= capMicros(db)
/** Books a paid read. The first booking that reaches the cap is logged and sent to the owner's Telegram once a day. */
export function book(db, now, micros, what) {
  const day = utcDay(now)
  run(db, 'insert into x_spend (day, micros, reads) values (?,?,1) on conflict(day) do update set micros = micros + excluded.micros, reads = reads + 1', day, micros)
  const row = one(db, 'select * from x_spend where day = ?', day)
  // the alert: 80 % of the cap, once a day
  if (!row.alerted && row.micros >= capMicros(db) * 0.8) {
    run(db, 'update x_spend set alerted = 1 where day = ?', day)
    audit(db, now, null, 'x.cap_alert', day, { spentUsd: row.micros / 1e6, capUsd: capMicros(db) / 1e6, last: what })
    const owner = one(db, "select id from members where role = 'owner' and status = 'active'")
    if (owner) run(db, 'insert or ignore into tg_outbox (member_id, kind, ref, text, link, created_at) values (?,?,?,?,?,?)', owner.id, 'x_cap', day, `X checks have used $${(row.micros / 1e6).toFixed(2)} of today's $${(capMicros(db) / 1e6).toFixed(2)} limit. At the limit, applicants paste their post link instead.`, '/applications', now)
  }
  return row.micros
}
export const spendView = (db, now) => ({ day: utcDay(now), spentUsd: spentMicros(db, now) / 1e6, capUsd: capMicros(db) / 1e6, reads: Number(one(db, 'select reads from x_spend where day = ?', utcDay(now))?.reads ?? 0) })

/* ---------------------------------------------------------------- X OAuth --- */

export const X_COOKIE = '__Host-team_xtx'
const X_TX_TTL = 10 * 60_000
const xfail = (code, message) => ({ ok: false, code, message })

/**
 * X sign-in for one application. `keys()` is read on every call, so keys saved in Settings work without a restart.
 * urls: { authorize, api } (the real ones unless a test passes others).
 */
export class XLogin {
  constructor({ keys, fetchImpl = (...a) => fetch(...a), now = Date.now, urls = {} } = {}) {
    Object.assign(this, { keys, fetch: fetchImpl, now })
    this.urls = { authorize: 'https://x.com/i/oauth2/authorize', api: 'https://api.x.com', ...urls }
    this.tx = new Map() // state -> { verifier, appId, redirectUri, t }
    this.tokens = new Map() // application id -> { token, exp }: memory only, never written anywhere
  }
  get configured() {
    return !!this.keys()
  }
  start(appId, redirectUri) {
    const k = this.keys()
    if (!k) return null
    const t = this.now()
    for (const [s, v] of this.tx) if (t - v.t > X_TX_TTL) this.tx.delete(s)
    while (this.tx.size >= 2000) this.tx.delete(this.tx.keys().next().value)
    const state = b64u(crypto.randomBytes(24))
    const verifier = b64u(crypto.randomBytes(32))
    this.tx.set(state, { verifier, appId, redirectUri, t })
    // tweet.read + users.read only: read who this is and their own posts. No offline.access, so no refresh token.
    const q = new URLSearchParams({ response_type: 'code', client_id: k.clientId, redirect_uri: redirectUri, scope: 'tweet.read users.read', state, code_challenge: b64u(crypto.createHash('sha256').update(verifier).digest()), code_challenge_method: 'S256' })
    return { location: `${this.urls.authorize}?${q}`, state }
  }
  /** -> { ok: true, user: { id, handle, name, createdAt, followers } } | { ok: false, code, message } */
  async finish(query, cookieState, appId) {
    const state = String(query.get('state') ?? '')
    const entry = state ? this.tx.get(state) : null
    if (entry) this.tx.delete(state)
    const same = typeof cookieState === 'string' && cookieState.length === state.length && state.length > 0 && crypto.timingSafeEqual(Buffer.from(cookieState), Buffer.from(state))
    if (!entry || !same || entry.appId !== appId || this.now() - entry.t > X_TX_TTL) return xfail('x_state', 'That X link was stale or was not started on this page. Connect X again.')
    if (query.get('error')) return xfail('x_denied', 'You did not allow the connection on X, so nothing was linked.')
    const code = String(query.get('code') ?? '')
    if (!code || code.length > 2048) return xfail('x_state', 'X sent no code. Connect X again.')
    const k = this.keys()
    if (!k) return xfail('x_off', 'Connecting X opens soon.')
    let tok
    try {
      const r = await this.fetch(`${this.urls.api}/2/oauth2/token`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json', authorization: `Basic ${Buffer.from(`${encodeURIComponent(k.clientId)}:${encodeURIComponent(k.clientSecret)}`).toString('base64')}` },
        body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: entry.redirectUri, code_verifier: entry.verifier, client_id: k.clientId }).toString(),
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
      })
      if (!r.ok) return xfail('x_refused', 'X refused the connection. Connect X again.')
      tok = await r.json()
    } catch {
      return xfail('x_unavailable', 'X did not answer. Try again in a minute.')
    }
    if (typeof tok?.access_token !== 'string' || !tok.access_token) return xfail('x_refused', 'X sent no access. Connect X again.')
    let me
    try {
      const r = await this.fetch(`${this.urls.api}/2/users/me?user.fields=created_at,public_metrics`, { headers: { authorization: `Bearer ${tok.access_token}`, accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(8000) })
      if (!r.ok) {
        this.revoke(tok.access_token)
        return xfail(r.status === 402 || r.status === 429 ? 'x_paused' : 'x_unavailable', r.status === 402 || r.status === 429 ? 'X checks are paused right now. Try again tomorrow.' : 'X did not answer. Try again in a minute.')
      }
      me = (await r.json())?.data
    } catch {
      this.revoke(tok.access_token)
      return xfail('x_unavailable', 'X did not answer. Try again in a minute.')
    }
    const handle = normHandle(me?.username)
    const createdAt = Date.parse(me?.created_at ?? '')
    const followers = Number(me?.public_metrics?.followers_count)
    if (!me || !/^\d{1,25}$/.test(String(me.id ?? '')) || !handle || !Number.isFinite(createdAt) || !Number.isFinite(followers)) {
      this.revoke(tok.access_token)
      return xfail('x_unavailable', 'X sent an answer we could not read. Try again.')
    }
    this.tokens.set(appId, { token: tok.access_token, exp: this.now() + Math.min(RULES.tokenMs, (Number(tok.expires_in) || 7200) * 1000) })
    return { ok: true, user: { id: String(me.id), handle, shown: String(me.username), name: String(me.name ?? '').slice(0, 80), createdAt, followers } }
  }
  tokenFor(appId) {
    const e = this.tokens.get(appId)
    if (!e) return null
    if (this.now() > e.exp) {
      this.tokens.delete(appId)
      return null
    }
    return e.token
  }
  /** Forget the token and tell X to revoke it (best effort; it expires by itself in 2 hours). */
  drop(appId) {
    const e = this.tokens.get(appId)
    this.tokens.delete(appId)
    if (e) this.revoke(e.token)
  }
  revoke(token) {
    const k = this.keys()
    if (!k || !token) return
    Promise.resolve()
      .then(() => this.fetch(`${this.urls.api}/2/oauth2/revoke`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', authorization: `Basic ${Buffer.from(`${encodeURIComponent(k.clientId)}:${encodeURIComponent(k.clientSecret)}`).toString('base64')}` }, body: new URLSearchParams({ token, token_type_hint: 'access_token', client_id: k.clientId }).toString(), signal: AbortSignal.timeout(8000) }))
      .catch(() => {})
  }
  /** The account's newest posts (paid). -> { ok, posts: [{ id, text }] } | { ok: false, status } */
  async recentPosts(appId, xUserId) {
    const token = this.tokenFor(appId)
    if (!token) return { ok: false, status: 0 }
    try {
      const r = await this.fetch(`${this.urls.api}/2/users/${xUserId}/tweets?max_results=${RULES.timelinePosts}&exclude=retweets,replies&tweet.fields=created_at`, { headers: { authorization: `Bearer ${token}`, accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(8000) })
      if (!r.ok) return { ok: false, status: r.status }
      const j = await r.json()
      return { ok: true, posts: (Array.isArray(j?.data) ? j.data : []).map((p) => ({ id: String(p.id), text: String(p.text ?? '') })) }
    } catch {
      return { ok: false, status: -1 }
    }
  }
}

/* ----------------------------------------------------------- applications --- */

const CODE_ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
const newCode = () => `GL-${Array.from(crypto.randomBytes(6), (b) => CODE_ABC[b % CODE_ABC.length]).join('')}`
const get = (db, id) => one(db, 'select * from applications where id = ?', Number(id))

/** The application of an Oriden account that is not a member: found, or started (status draft). */
export function forSignIn(db, now, { sub, email, name, ip, device }) {
  let a = one(db, 'select * from applications where sub = ?', sub)
  if (!a) {
    const id = Number(run(db, "insert into applications (sub, email, name, status, created_at, updated_at, ip_hash, device_hash) values (?,?,?,'draft',?,?,?,?)", sub, email ? lc(email) : null, String(name ?? '').slice(0, 80), now, now, tag(ip), tag(device)).lastInsertRowid)
    audit(db, now, null, 'apply.start', id)
    a = get(db, id)
  } else {
    run(db, 'update applications set email = coalesce(?, email), name = case when ? != \'\' then ? else name end, ip_hash = coalesce(?, ip_hash), device_hash = coalesce(?, device_hash) where id = ?', email ? lc(email) : null, String(name ?? '').slice(0, 80), String(name ?? '').slice(0, 80), tag(ip), tag(device), a.id)
    a = get(db, a.id)
  }
  return a
}

export function createSession(db, now, appId) {
  const token = b64u(crypto.randomBytes(32))
  const csrf = b64u(crypto.randomBytes(24))
  run(db, 'delete from apply_sessions where created < ?', now - RULES.sessionMs)
  run(db, 'insert into apply_sessions (id, application_id, csrf, created, seen) values (?,?,?,?,?)', sha(token), appId, csrf, now, now)
  return { token, csrf }
}
export function sessionApp(db, now, token) {
  if (typeof token !== 'string' || token.length < 20 || token.length > 100) return null
  const id = sha(token)
  const s = one(db, 'select * from apply_sessions where id = ?', id)
  if (!s) return null
  if (now - s.created > RULES.sessionMs || now - s.seen > RULES.idleMs) {
    run(db, 'delete from apply_sessions where id = ?', id)
    return null
  }
  const app = get(db, s.application_id)
  if (!app) return null
  if (now - s.seen > 60_000) run(db, 'update apply_sessions set seen = ? where id = ?', now, id)
  return { app, csrf: s.csrf }
}
export const endSession = (db, token) => typeof token === 'string' && run(db, 'delete from apply_sessions where id = ?', sha(token))

/** Where an application stands: the next thing to do. */
export function stepOf(a) {
  if (a.status !== 'draft') return a.status // submitted | approved | rejected
  if (!a.x_user_id) return 'x'
  if (!a.x_verified_at) return 'post'
  if (!a.wallet) return 'wallet'
  return 'review'
}

const minimums = (db) => {
  const s = getSettings(db)
  return { ageDays: s.apply_min_x_age_days, followers: s.apply_min_x_followers }
}
const short = (w) => `${w.slice(0, 6)}…${w.slice(-4)}`

/** What the applicant's page shows. Nothing here is secret: it is their own application. */
export function view(db, now, a, { xOn, autoOn, env } = {}) {
  const step = stepOf(a)
  const s = getSettings(db)
  const text = a.verify_code ? postText(a.verify_code, env) : null
  return {
    id: a.id,
    status: a.status,
    step,
    open: s.apply_open === 1,
    name: a.name || null,
    email: a.email || null,
    xOn: !!xOn,
    form: formOf(a),
    helpList: Object.entries(HELP),
    min: minimums(db),
    x: a.x_user_id ? { handle: a.x_shown || a.x_handle, followers: a.x_followers, createdAt: a.x_created_at } : null,
    post: a.x_user_id ? { code: a.verify_code, text, intentUrl: intentUrl(text), verified: !!a.x_verified_at, url: a.post_url || null, autoLeft: autoOn ? Math.max(0, RULES.autoChecks - a.x_checks) : 0 } : null,
    wallet: a.wallet ? { address: a.wallet, at: a.wallet_at } : null,
    submittedAt: a.submitted_at,
    decidedAt: a.decided_at,
    reason: a.status === 'rejected' ? a.reason || null : null,
    againFrom: a.status === 'rejected' ? a.decided_at + RULES.reapplyDays * DAY : null,
    payoutsOpen: s.payouts_open === 1,
  }
}

const needDraft = (a) => a.status === 'draft' || fail(409, 'not_draft', a.status === 'submitted' ? 'Your application is already sent. Nothing can change while it is being read.' : 'This application is closed.')

/**
 * Step 2, after X answered: checks the minimums and that nobody else holds this X account, then links it and makes the
 * one-time code. Throws a plain sentence; the X numbers that failed are in the sentence.
 */
export function linkX(db, now, a, user) {
  needDraft(a)
  const min = minimums(db)
  const ageDays = Math.floor((now - user.createdAt) / DAY)
  if (ageDays < min.ageDays) fail(409, 'x_too_new', `@${user.shown ?? user.handle} is ${ageDays} ${ageDays === 1 ? 'day' : 'days'} old. Applications need an X account that is at least ${min.ageDays} days old.`)
  if (user.followers < min.followers) fail(409, 'x_too_small', `@${user.shown ?? user.handle} has ${user.followers.toLocaleString('en-US')} ${user.followers === 1 ? 'follower' : 'followers'}. Applications need at least ${min.followers.toLocaleString('en-US')}.`)
  if (one(db, 'select 1 from applications where x_user_id = ? and id != ?', user.id, a.id) || one(db, 'select 1 from applications where x_handle = ? and id != ?', user.handle, a.id) || one(db, 'select 1 from members where lower(x_handle) = ? and coalesce(sub, \'\') != ?', user.handle, a.sub)) {
    audit(db, now, null, 'apply.duplicate_x', a.id, { handle: user.handle })
    fail(409, 'x_taken', `@${user.shown ?? user.handle} is already on another application or team account. One X account per person.`)
  }
  run(db, 'update applications set x_user_id = ?, x_handle = ?, x_shown = ?, x_name = ?, x_created_at = ?, x_followers = ?, x_connected_at = ?, verify_code = ?, x_verified_at = null, post_id = null, post_url = null, x_checks = 0, updated_at = ? where id = ?', user.id, user.handle, user.shown ?? user.handle, user.name ?? '', user.createdAt, user.followers, now, newCode(), now, a.id)
  audit(db, now, null, 'apply.x_linked', a.id, { handle: user.handle, followers: user.followers, ageDays })
  return get(db, a.id)
}
export function connectAllowed(db, now, a) {
  needDraft(a)
  const n = Number(one(db, "select count(*) n from audit where action = 'apply.x_start' and target = ? and ts > ?", String(a.id), now - DAY).n)
  if (n >= RULES.connectsPerDay) fail(429, 'slow_down', `That is ${RULES.connectsPerDay} tries today. Connect X again tomorrow.`)
  audit(db, now, null, 'apply.x_start', a.id)
}
export function unlinkX(db, now, a) {
  needDraft(a)
  run(db, 'update applications set x_user_id = null, x_handle = null, x_shown = null, x_name = null, x_created_at = null, x_followers = null, x_connected_at = null, verify_code = null, x_verified_at = null, post_id = null, post_url = null, x_checks = 0, updated_at = ? where id = ?', now, a.id)
  audit(db, now, null, 'apply.x_unlinked', a.id, { handle: a.x_handle })
  return get(db, a.id)
}

const hasCode = (text, code) => lc(text).includes(lc(code))
function markVerified(db, now, a, postId, by) {
  if (one(db, 'select 1 from applications where post_id = ? and id != ?', postId, a.id)) fail(409, 'post_used', 'That post is already on another application.')
  run(db, 'update applications set x_verified_at = ?, post_id = ?, post_url = ?, updated_at = ? where id = ?', now, postId, `https://x.com/${a.x_shown || a.x_handle}/status/${postId}`, now, a.id)
  audit(db, now, null, 'apply.post_verified', a.id, { by, post: postId })
  return get(db, a.id)
}

/**
 * Step 3. With a link: the post is read through X's public oEmbed (free) and must be by the connected account and
 * carry the code. Without: the account's newest posts are read with the X API (paid, counted, capped).
 * -> { app, found: bool, why? , paid: bool }
 */
export async function checkPost(db, now, a, { url, x, fetchImpl } = {}) {
  needDraft(a)
  if (!a.x_user_id) fail(409, 'no_x', 'Connect X first.')
  if (a.x_verified_at) return { app: a, found: true, paid: false }
  const link = String(url ?? '').trim()
  if (link) {
    const hour = Number(one(db, "select count(*) n from audit where action = 'apply.post_check' and target = ? and ts > ?", String(a.id), now - 3_600_000).n)
    if (hour >= RULES.linkChecksPerHour) fail(429, 'slow_down', `That is ${RULES.linkChecksPerHour} checks in an hour. Try again later.`)
    audit(db, now, null, 'apply.post_check', a.id, { by: 'link' })
    if (!xPostId(link) || !/^https?:\/\/(www\.|mobile\.)?(x|twitter)\.com\//i.test(link)) fail(400, 'bad_link', 'That is not a link to an X post. Open your post, tap Share, copy the link and paste it here.')
    const p = await readX(link, { fetchImpl })
    if (p.up === null) fail(503, 'x_unavailable', 'X did not answer. Try again in a minute.')
    if (!p.up) return { app: a, found: false, paid: false, why: 'X shows no public post at that link. If your account is private, make the post public and try again.' }
    if (p.author !== a.x_handle) return { app: a, found: false, paid: false, why: `That post is by @${p.author ?? '?'}. It must come from @${a.x_shown || a.x_handle}, the account you connected.` }
    if (!hasCode(p.html, a.verify_code)) return { app: a, found: false, paid: false, why: `That post does not carry your code ${a.verify_code}. Post the prepared text without removing the code.` }
    return { app: markVerified(db, now, a, p.id, 'link'), found: true, paid: false }
  }
  // automatic: a paid read of the newest posts
  if (a.x_checks >= RULES.autoChecks) return { app: a, found: false, paid: false, needLink: true, why: 'Paste the link to your post and we check it.' }
  if (a.x_check_at && now - a.x_check_at < RULES.autoCheckGapMs) fail(429, 'slow_down', 'Just checked. Give X a few seconds, then check again.')
  const cost = RULES.timelinePosts * RULES.postReadMicros
  if (!x?.tokenFor(a.id) || !budgetFor(db, now, cost)) return { app: a, found: false, paid: false, needLink: true, why: 'Paste the link to your post and we check it.' }
  run(db, 'update applications set x_checks = x_checks + 1, x_check_at = ? where id = ?', now, a.id)
  const r = await x.recentPosts(a.id, a.x_user_id)
  if (!r.ok) return { app: get(db, a.id), found: false, paid: false, needLink: true, why: 'X did not answer the automatic check. Paste the link to your post and we check it.' }
  book(db, now, Math.max(1, r.posts.length) * RULES.postReadMicros, 'timeline')
  const hit = r.posts.find((p) => hasCode(p.text, a.verify_code))
  if (!hit) return { app: get(db, a.id), found: false, paid: true, why: `No post with your code ${a.verify_code} on @${a.x_shown || a.x_handle} yet. It can take a few seconds after you post.` }
  const app = markVerified(db, now, a, hit.id, 'api')
  x.drop(a.id) // verification is done: the token is forgotten and revoked
  return { app, found: true, paid: true }
}

/* ----------------------------------------------------------------- wallet --- */

/**
 * Step 4a: the text the applicant signs. Sign-in-with-Ethereum layout (EIP-4361 fields) so wallets show it clearly:
 * bound to this site, the address, Base, a one-time nonce and a 10-minute expiry.
 */
export function walletChallenge(db, now, a, address, base) {
  needDraft(a)
  if (!a.x_verified_at) fail(409, 'no_post', 'Verify your X account first. The wallet is the last step.')
  if (!ADDR.test(String(address ?? ''))) fail(400, 'bad_address', 'That is not a wallet address (0x and 40 characters).')
  const addr = toChecksum(address)
  dupWallet(db, now, a, addr)
  run(db, 'delete from apply_challenges where created_at < ?', now - RULES.challengeTtlMs)
  if (Number(one(db, 'select count(*) n from apply_challenges where application_id = ?', a.id).n) >= 20) fail(429, 'slow_down', 'Too many tries. Wait ten minutes and try again.')
  const nonce = crypto.randomBytes(12).toString('hex')
  const u = new URL(base)
  const message = `${u.host} wants you to sign in with your Ethereum account:\n${addr}\n\nSend my Gully Labs ambassador payouts to this wallet. Signing is free and sends no transaction.\n\nURI: ${u.origin}/apply\nVersion: 1\nChain ID: 8453\nNonce: ${nonce}\nIssued At: ${new Date(now).toISOString()}\nExpiration Time: ${new Date(now + RULES.challengeTtlMs).toISOString()}`
  run(db, 'insert into apply_challenges (nonce, application_id, address, message, created_at) values (?,?,?,?,?)', nonce, a.id, addr, message, now)
  return { nonce, message, address: addr }
}
function dupWallet(db, now, a, addr) {
  const w = lc(addr)
  if (one(db, 'select 1 from applications where lower(wallet) = ? and id != ?', w, a.id) || one(db, "select 1 from members where (lower(payout_wallet) = ? or lower(wallet) = ?) and coalesce(sub, '') != ?", w, w, a.sub)) {
    audit(db, now, null, 'apply.duplicate_wallet', a.id, { wallet: addr })
    fail(409, 'wallet_taken', `${short(addr)} is already on another application or team account. One wallet per person.`)
  }
}
/** Step 4b: the signature. The recovered signer must be the address the message names. */
export function setWallet(db, now, a, { nonce, signature }) {
  needDraft(a)
  const c = one(db, 'select * from apply_challenges where nonce = ? and application_id = ?', String(nonce ?? ''), a.id)
  if (!c || now - c.created_at > RULES.challengeTtlMs) fail(400, 'stale', 'That message expired. Start the wallet step again.')
  run(db, 'delete from apply_challenges where nonce = ?', c.nonce)
  const signer = recoverPersonalSign(c.message, signature)
  if (!signer) fail(400, 'bad_signature', 'That is not a signature of the message. Sign it again in your wallet.')
  if (lc(signer) !== lc(c.address)) fail(400, 'wrong_wallet', `The signature comes from ${short(signer)}, not ${short(c.address)}. Sign with the wallet you chose.`)
  return tx(db, () => {
    dupWallet(db, now, a, signer)
    run(db, 'update applications set wallet = ?, wallet_msg = ?, wallet_sig = ?, wallet_at = ?, updated_at = ? where id = ?', signer, c.message, String(signature).toLowerCase(), now, now, a.id)
    audit(db, now, null, 'apply.wallet', a.id, { wallet: signer })
    return get(db, a.id)
  })
}
export function clearWallet(db, now, a) {
  needDraft(a)
  run(db, 'update applications set wallet = null, wallet_msg = null, wallet_sig = null, wallet_at = null, updated_at = ? where id = ?', now, a.id)
  return get(db, a.id)
}
/**
 * A one-time link that carries only the wallet step to another browser (a wallet app's own browser on a phone, where
 * the applicant is not signed in). 15 minutes, used once. It can add a wallet signature to this application and
 * nothing else; the signature still has to come from the wallet the message names.
 */
export function signLink(db, now, a, base) {
  needDraft(a)
  if (!a.x_verified_at) fail(409, 'no_post', 'Verify your X account first. The wallet is the last step.')
  run(db, 'delete from apply_links where created_at < ? or application_id = ?', now - RULES.signLinkTtlMs, a.id)
  const token = b64u(crypto.randomBytes(32))
  run(db, 'insert into apply_links (token_hash, application_id, created_at) values (?,?,?)', sha(token), a.id, now)
  return { url: `${String(base).replace(/\/+$/, '')}/apply/sign/${token}`, expiresAt: now + RULES.signLinkTtlMs }
}
export function appForSignLink(db, now, token) {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{40,50}$/.test(token)) return null
  const l = one(db, 'select * from apply_links where token_hash = ?', sha(token))
  if (!l || l.used_at || now - l.created_at > RULES.signLinkTtlMs) return null
  const a = get(db, l.application_id)
  return a && a.status === 'draft' ? a : null
}
export const useSignLink = (db, now, token) => run(db, 'update apply_links set used_at = ? where token_hash = ?', now, sha(token))

/* ------------------------------------------------------- the form and submit --- */

/** The rules an applicant agrees to, word for word the ones on the web page (web/apply.js; test-applybot.mjs compares). */
export const RULE_LINES = Object.freeze([
  'Say you are a Gully Labs ambassador when you post about our products.',
  'Promise no prices, profits or returns, and give no financial advice.',
  'No bots, fake accounts, paid sign-ups or signing up yourself.',
  'Points are not money. The owner decides on every payout.',
])

/** What a person can offer to help with (owner 2026-12-22). The page, the owner's card and the checks read this list. */
export const HELP = Object.freeze({ posts: 'Posts on X', video: 'Videos and images', writing: 'Articles and SEO', listings: 'Listings and directories', translate: 'Translations', chats: 'Answering people in chats', testing: 'Testing products' })
const REGION = new Intl.DisplayNames(['en'], { type: 'region' })
export const countryName = (cc) => (/^(?!EU|EZ|UN|XA|XB|ZZ|QO)[A-Z]{2}$/.test(cc ?? '') && REGION.of(cc) !== cc ? REGION.of(cc) : null)
const isZone = (z) => {
  try {
    return typeof z === 'string' && z.length < 60 && !!new Intl.DateTimeFormat('en', { timeZone: z })
  } catch {
    return false
  }
}
/**
 * The short form: name, country, time zone, languages, X and Telegram handles, what they want to help with. Nothing
 * else is read from the request, so an ID document, a home address or a key is never stored even if somebody sends one.
 */
export function cleanForm(b) {
  const t = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n)
  const bad = (field, msg) => { throw Object.assign(new Fail(400, 'bad_form', msg), { field }) }
  // Strangers write this, and it lands in the owner's Telegram and email, where a web address becomes a link: names and
  // languages are words only. No markup, no address, no invisible or direction-changing characters.
  const words = (v, more) => new RegExp(`^[\\p{L}][\\p{L}\\p{M}\\p{N} '’${more}-]*$`, 'u').test(v) && !/\.\p{L}{2}/u.test(v) && !/https?|www/i.test(v)
  if (String(b?.name ?? '').length > 80) bad('name', 'Your name can have up to 80 characters.')
  if (String(b?.languages ?? '').length > 120) bad('languages', 'Languages can have up to 120 characters.')
  const name = t(b?.name, 80)
  if (name.length < 2) bad('name', 'Write your name.')
  if (!words(name, '.')) bad('name', 'A name has letters, spaces, dots, hyphens and apostrophes only.')
  if (!countryName(b?.country)) bad('country', 'Pick your country.')
  if (!isZone(b?.timeZone)) bad('timeZone', 'Pick your time zone.')
  const languages = t(b?.languages, 120)
  if (languages.length < 2) bad('languages', 'Write the languages you speak.')
  if (!words(languages, ',/()&')) bad('languages', 'Write languages as words, with commas between them.')
  const x = t(b?.x, 100).replace(/^(https?:\/\/)?(www\.)?(x|twitter)\.com\//i, '').replace(/^@/, '').replace(/[/?].*$/, '')
  if (x && !/^[A-Za-z0-9_]{1,15}$/.test(x)) bad('x', 'An X handle has letters, numbers and _ only, up to 15.')
  const telegram = t(b?.telegram, 100).replace(/^(https?:\/\/)?t\.me\//i, '').replace(/^@/, '').replace(/[/?].*$/, '')
  if (telegram && !/^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(telegram)) bad('telegram', 'A Telegram username has 5 to 32 letters, numbers or _.')
  if (!x && !telegram) bad('x', 'Add your X handle, your Telegram username, or both.')
  const help = [...new Set(Array.isArray(b?.help) ? b.help : [])].filter((h) => Object.hasOwn(HELP, h))
  if (!help.length) bad('help', 'Pick at least one thing you want to help with.')
  if (b?.rules !== true) bad('rules', 'Tick the box to agree to the rules.')
  return { name, country: b.country, timeZone: b.timeZone, languages, x: x || null, telegram: telegram || null, help }
}
export const formOf = (a) => (a.form ? JSON.parse(a.form) : null)
/** What the owner sees an applicant called in one line. */
export const label = (a) => {
  const f = formOf(a)
  return f?.name || a.name || (a.x_handle ? `@${a.x_shown || a.x_handle}` : 'Someone')
}

/** Sends the application. The owner's decision is the gate: no X check and no wallet are needed to apply. */
export function submit(db, now, a, { form } = {}) {
  needDraft(a)
  if (getSettings(db).apply_open !== 1) fail(409, 'closed', 'Applications are closed right now.')
  const f = cleanForm(form)
  const sent = (where, ...v) => Number(one(db, `select count(*) n from applications where submitted_at > ? ${where}`, now - DAY, ...v).n)
  if ((a.ip_hash && sent('and ip_hash = ?', a.ip_hash) >= RULES.sentPerNetworkDay) || sent('') >= RULES.sentPerDay) fail(429, 'slow_down', 'Too many applications came in today. Your answers are kept here. Send it again tomorrow.')
  run(db, "update applications set status = 'submitted', form = ?, name = ?, submitted_at = ?, updated_at = ? where id = ?", JSON.stringify(f), f.name, now, now, a.id)
  audit(db, now, null, 'apply.submit', a.id, null)
  const owner = one(db, "select id from members where role = 'owner' and status = 'active'")
  if (owner) run(db, 'insert or ignore into tg_outbox (member_id, kind, ref, text, link, created_at) values (?,?,?,?,?,?)', owner.id, 'application', `${a.id}:${now}`, `New ambassador application: ${f.name}, ${countryName(f.country)}. Wants to help with ${f.help.map((h) => HELP[h].toLowerCase()).join(', ')}.`, `/applications#app-${a.id}`, now)
  return get(db, a.id)
}
/** A rejected applicant may start again after the wait. X and wallet are cleared; everything is proven again. */
export function again(db, now, a) {
  if (a.status !== 'rejected') fail(409, 'not_rejected', 'Only a closed application can be started again.')
  if (now < a.decided_at + RULES.reapplyDays * DAY) fail(409, 'too_soon', `You can apply again from ${new Date(a.decided_at + RULES.reapplyDays * DAY).toISOString().slice(0, 10)}.`)
  run(db, "update applications set status = 'draft', submitted_at = null, decided_at = null, decided_by = null, reason = null, x_user_id = null, x_handle = null, x_shown = null, x_name = null, x_created_at = null, x_followers = null, x_connected_at = null, verify_code = null, x_verified_at = null, post_id = null, post_url = null, x_checks = 0, wallet = null, wallet_msg = null, wallet_sig = null, wallet_at = null, updated_at = ? where id = ?", now, a.id)
  audit(db, now, null, 'apply.again', a.id)
  return get(db, a.id)
}

/* ------------------------------------------------------------------ admin --- */

const SWAPS = { 0: 'o', 1: 'l', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b' }
/** A handle with the easy tricks removed: case, underscores, digits that stand in for letters, doubled letters. */
export const skeleton = (h) => lc(h).replace(/_/g, '').replace(/[0134578]/g, (d) => SWAPS[d]).replace(/i/g, 'l').replace(/(.)\1+/g, '$1')

/** Screening hints for one application. Hints only: nothing here rejects anybody. */
export function hints(db, now, a) {
  const out = []
  if (a.x_user_id) {
    const min = minimums(db)
    const age = Math.floor(((a.x_connected_at ?? now) - a.x_created_at) / DAY)
    if (age < min.ageDays * 2) out.push({ key: 'young', text: `X account ${age} days old` })
    if (a.x_followers < min.followers * 3) out.push({ key: 'small', text: `${a.x_followers} followers` })
    const sk = skeleton(a.x_handle)
    const near = [...all(db, 'select x_handle as h from members where x_handle is not null and coalesce(sub, \'\') != ?', a.sub), ...all(db, 'select x_handle as h from applications where x_handle is not null and id != ?', a.id)].map((r) => r.h).filter((h) => lc(h) !== a.x_handle && skeleton(h) === sk)
    if (near.length) out.push({ key: 'lookalike', text: `Handle looks like @${near[0]}` })
    if (/gully|routerhouse|kre8|oriden|tendra|railhaus|morion|zayden|swoop|cairn|icekut/.test(a.x_handle.replace(/_/g, ''))) out.push({ key: 'brand', text: 'Handle uses one of our names' })
  }
  const f = formOf(a)
  if (f?.x && one(db, 'select 1 from members where lower(x_handle) = ?', lc(f.x))) out.push({ key: 'x_member', text: `@${f.x} belongs to a team member already` })
  else if (f?.x && one(db, "select 1 from applications where id != ? and lower(json_extract(form, '$.x')) = ?", a.id, lc(f.x))) out.push({ key: 'x_twice', text: `@${f.x} is on another application too` })
  if (f?.x && !a.x_user_id && /gully|routerhouse|kre8|oriden|tendra|railhaus|morion|zayden|swoop|cairn|icekut/.test(lc(f.x).replace(/_/g, ''))) out.push({ key: 'brand', text: 'Handle uses one of our names' })
  const since = (a.created_at ?? now) - DAY
  const until = (a.created_at ?? now) + DAY
  const sameIp = a.ip_hash ? Number(one(db, 'select count(*) n from applications where ip_hash = ? and id != ? and created_at between ? and ?', a.ip_hash, a.id, since, until).n) : 0
  const sameDev = a.device_hash ? Number(one(db, 'select count(*) n from applications where device_hash = ? and ip_hash = ? and id != ? and created_at between ? and ?', a.device_hash, a.ip_hash ?? '', a.id, since, until).n) : 0
  if (sameIp >= 2) out.push({ key: 'burst', text: `${sameIp + 1} applications from one network in a day` })
  else if (sameDev >= 1) out.push({ key: 'burst', text: `${sameDev + 1} applications from one device in a day` })
  return out
}

const adminView = (db, now, a) => ({
  id: a.id,
  status: a.status,
  step: stepOf(a),
  name: a.name || null,
  email: a.email || null,
  form: ((f) => f && { ...f, countryName: countryName(f.country), help: f.help.map((h) => HELP[h]).filter(Boolean) })(formOf(a)),
  x: a.x_user_id ? { handle: a.x_shown || a.x_handle, name: a.x_name, followers: a.x_followers, createdAt: a.x_created_at, verified: !!a.x_verified_at, postUrl: a.post_url } : null,
  wallet: a.wallet || null,
  startedAt: a.created_at,
  submittedAt: a.submitted_at,
  decidedAt: a.decided_at,
  reason: a.reason || null,
  memberId: a.member_id ?? null,
  hints: hints(db, now, a),
})
export function list(db, now) {
  const rows = all(db, "select * from applications order by status = 'submitted' desc, coalesce(submitted_at, created_at) desc limit 300")
  const n = (s) => Number(one(db, 'select count(*) n from applications where status = ?', s).n)
  // applications received per day, last 14 days (real rows only)
  const days = Array.from({ length: 14 }, (_, i) => utcDay(now - (13 - i) * DAY))
  const per = Object.fromEntries(all(db, 'select submitted_at from applications where submitted_at > ?', now - 14 * DAY).reduce((m, r) => m.set(utcDay(r.submitted_at), (m.get(utcDay(r.submitted_at)) ?? 0) + 1), new Map()))
  return { applications: rows.map((a) => adminView(db, now, a)), counts: { waiting: n('submitted'), started: n('draft'), approved: n('approved'), rejected: n('rejected') }, daily: days.map((d) => [d, per[d] ?? 0]), spend: spendView(db, now), min: minimums(db), open: getSettings(db).apply_open === 1 }
}
export const waiting = (db) => Number(one(db, "select count(*) n from applications where status = 'submitted'").n)

/**
 * The owner's one tap. Approve: an ambassador is made from the application (Oriden account, X handle, the signed
 * wallet with its proof), in one transaction. The role is always ambassador here; staff are invited, never approved.
 */
export function decide(db, now, actor, id, { approve, reason } = {}) {
  if (actor.role !== 'owner') fail(403, 'forbidden', 'Only the owner can do this.')
  const a = get(db, id) ?? fail(404, 'not_found', 'No such application.')
  if (a.status !== 'submitted') fail(409, 'not_waiting', 'This application is not waiting for a decision.')
  const why = String(reason ?? '').trim().slice(0, 300)
  if (!approve) {
    run(db, "update applications set status = 'rejected', decided_at = ?, decided_by = ?, reason = ?, updated_at = ? where id = ?", now, actor.id, why || null, now, a.id)
    audit(db, now, actor.id, 'apply.reject', a.id, { reason: why || null })
    return { application: adminView(db, now, get(db, a.id)), member: null }
  }
  return tx(db, () => {
    if (one(db, 'select 1 from members where sub = ?', a.sub)) fail(409, 'already_member', 'This Oriden account is already on the People list.')
    const mail = a.email || `applicant-${a.id}@no-email.invalid`
    if (one(db, 'select 1 from members where email = ?', mail)) fail(409, 'email_taken', `${mail} is already on the People list. Remove or change that person first.`)
    if (a.x_handle && one(db, 'select 1 from members where lower(x_handle) = ?', a.x_handle)) fail(409, 'x_taken', `@${a.x_handle} is already linked to a team member.`)
    // a handle that was only typed is taken over when it is free; a taken one is left for the person to sort out on Me
    const typed = formOf(a)?.x ? lc(formOf(a).x) : null
    const handle = a.x_handle ?? (typed && !one(db, 'select 1 from members where lower(x_handle) = ?', typed) ? typed : null)
    if (a.wallet && one(db, 'select 1 from members where lower(payout_wallet) = ?', lc(a.wallet))) fail(409, 'wallet_taken', 'That wallet is already the payout wallet of a team member.')
    const ref = crypto.randomBytes(5).toString('base64url').replace(/[-_]/g, 'x').toLowerCase()
    const mid = Number(run(db, "insert into members (email, name, role, status, sub, ref_code, invited_by, invited_at, joined_at, x_handle, x_handle_at, payout_wallet, payout_wallet_at) values (?,?,'ambassador','active',?,?,?,?,?,?,?,?,?)", mail, a.name || a.x_name || '', a.sub, ref, actor.id, now, now, handle, handle ? now : null, a.wallet, a.wallet ? now : null).lastInsertRowid)
    if (a.wallet) run(db, 'insert into wallet_proofs (member_id, address, message, signature, created_at, replaced) values (?,?,?,?,?,null)', mid, a.wallet, a.wallet_msg, a.wallet_sig, a.wallet_at)
    run(db, "update applications set status = 'approved', decided_at = ?, decided_by = ?, reason = null, member_id = ?, updated_at = ? where id = ?", now, actor.id, mid, now, a.id)
    audit(db, now, actor.id, 'apply.approve', a.id, { member: mid })
    audit(db, now, mid, 'member.join', mid, { by: 'application' })
    return { application: adminView(db, now, get(db, a.id)), member: one(db, 'select * from members where id = ?', mid) }
  })
}

/** The owner is told of a new application by email too, when mail is set and the owner's real address is known. */
export function submittedMail(db, a, base) {
  const to = one(db, "select email from members where role = 'owner' and status = 'active'")?.email
  if (!to || to === 'owner@gullylabs.xyz') return null
  return [to, `New ambassador application: ${label(a)}`, `${label(a)} applied to be a Gully Labs ambassador.\n\nRead it and decide: ${base}/applications#app-${a.id}`]
}
/** Public, for the sign-in page: whether applications are open, and whether answers go out by email. */
export const openState = (db, { mail }) => ({ open: getSettings(db).apply_open === 1, mail: !!mail })
/** For Gully Command Center's Today list: who waits, in one line each, with the page where the owner decides. No email. */
export const waitingList = (db, base) => all(db, "select * from applications where status = 'submitted' order by submitted_at limit 50").map((a) => {
  const f = formOf(a)
  return { id: a.id, name: label(a), country: f ? countryName(f.country) : null, help: f ? f.help.map((h) => HELP[h]) : [], submittedAt: a.submitted_at, link: `${base}/applications#app-${a.id}` }
})
export const counts = (db) => {
  const n = (s) => Number(one(db, 'select count(*) n from applications where status = ?', s).n)
  return { waiting: n('submitted'), started: n('draft'), approved: n('approved'), rejected: n('rejected') }
}
export const decisionMail = (a, approved, base) =>
  !a.email
    ? null
    : approved
      ? [a.email, 'You are a Gully Labs ambassador', `Hi${a.name ? ` ${a.name}` : ''},\n\nYour application was approved. You are now a Gully Labs ambassador.\n\nOpen the team portal: ${base}/\nUse "Continue with Oriden" with the same account you applied with.\n\nYour wallet is saved and can be changed on the Me page.\n\nQuestions: team@gullylabs.xyz\n\nGully Labs`]
      : [a.email, 'Your Gully Labs ambassador application', `Hi${a.name ? ` ${a.name}` : ''},\n\nYour application was not accepted this time.${a.reason ? `\n\nReason: ${a.reason}` : ''}\n\nYou can apply again in ${RULES.reapplyDays} days: ${base}/apply\n\nQuestions: team@gullylabs.xyz\n\nGully Labs`]

// Who may use the admin dashboard (admin.gullylabs.xyz, /api/admin/*). Owner decision 2026-10-30:
//
//   1. Sign in with Oriden + allowlist (admin-gully-id.mjs, shared with the other Gully admin consoles).
//      GET /auth/gully/start (admin host) runs a server-side OIDC code flow with PKCE on client gully-labs; the callback
//      GET /auth/gully/callback (registered automatically: admin.gullylabs.xyz is an origin of gully-labs) checks the
//      token at gullyid.xyz /v1/profile, requires client === gully-labs and the sub in ADMIN_GULLY_SUBS, and sets an
//      HttpOnly, Secure, SameSite=Strict session cookie (__Host-gl_admin; 8 h, 2 h idle). Sessions are saved in
//      DATA_DIR/admin-sessions.json as a hash of the token only, so a restart or a deploy signs nobody out (owner
//      2026-12-19); the CSRF token follows from the cookie token and is never stored. Every admin call
//      then sends the session's CSRF token as `Authorization: Bearer <csrf>`, so the dashboard code is unchanged: a
//      cross-site page can neither read that token nor add the header, and the cookie alone is never enough.
//   2. Break-glass: the old `Authorization: Bearer <ADMIN_TOKEN>` while ADMIN_PASSWORD_LOGIN=on (default on for this
//      release). The owner sets ADMIN_PASSWORD_LOGIN=off once an Oriden sign-in works; scripts that call /api/admin
//      with ADMIN_TOKEN stop working then.
//
//   3. Passkey step-up (Integrations writes, admin-integrations.mjs): GET /auth/gully/stepup on the admin host, for a
//      Oriden session only, runs the same code flow again with prompt=login and max_age=300 and comes back to the same
//      callback. The id_token must name the same sub, carry amr "passkey" (or webauthn / hwk) and an auth_time at most
//      5 minutes old (integrations-guard.mjs, shared with the other Gully admin consoles). The session then holds `su`
//      (that auth_time) and writes are open for 60 minutes (owner 2026-12-19). With ?popup=1 the step-up runs in a small
//      window that closes itself, so the page and anything typed stay. The break-glass token can never step up.
//
// The dashboard is off (503) unless one way in exists. Logs: one JSON line per sign-in, the sub as a 12-hex tag only.
import { AdminSessions, GullyIdAdminLogin, TX_COOKIE, adminAuthConfig, logAuth, parseCookies, publicAuthConfig, same, txCookie, refusedAccount } from './admin-gully-id.mjs'
import { STEP_UP_MAX_AGE_S, stepUpClaimsOk, stepUpFresh } from './integrations-guard.mjs'
import { DATA_DIR, bearer, json } from './http.mjs'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

export const ADMIN_COOKIE = '__Host-gl_admin'
const TX_PATH = '/auth/gully'

let st = null
/** Writes stay open this long after one passkey confirmation (owner 2026-12-19: once an hour). */
export const WRITE_WINDOW_S = 3600
const SEEN_EVERY_MS = 30_000 // activity is written to disk at most this often

const hashOf = (token) => createHash('sha256').update(token).digest('hex')
const csrfOf = (token) => createHash('sha256').update('csrf:' + token).digest('base64url')

/**
 * The shared session store (admin-gully-id.mjs), saved to a file so a restart keeps everyone
 * signed in. Only the sha256 of the cookie token is saved, with via, sub, times and the passkey time `su`. The CSRF
 * token is derived from the cookie token, so it is never stored either.
 */
class SavedSessions extends AdminSessions {
  constructor(opts, file, listed) {
    super(opts)
    this.listed = listed
    this.file = file
    this.saved = 0
    try {
      const rows = JSON.parse(fs.readFileSync(file, 'utf8'))
      for (const [id, r] of Object.entries(rows ?? {})) if (/^[0-9a-f]{64}$/.test(id) && r && typeof r.via === 'string') this.map.set(id, { via: r.via, sub: r.sub ?? null, created: Number(r.created), seen: Number(r.seen), ...(r.su ? { su: Number(r.su) } : {}) })
    } catch {
      /* no file yet, or unreadable: start empty */
    }
    for (const [id, s] of this.map) if (s.via !== 'gully_id' || listed(s.sub) === false) this.map.delete(id)
    this.sweep()
  }

  persist() {
    this.saved = this.now()
    const rows = {}
    for (const [id, s] of this.map) rows[id] = { via: s.via, sub: s.sub, created: s.created, seen: s.seen, ...(s.su ? { su: s.su } : {}) }
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true })
      fs.writeFileSync(this.file + '.tmp', JSON.stringify(rows), { mode: 0o600 })
      fs.renameSync(this.file + '.tmp', this.file)
    } catch (e) {
      console.error(JSON.stringify({ evt: 'admin_sessions_save', result: 'fail', error: String(e?.code ?? e) }))
    }
  }

  create(via, sub = null) {
    const { token } = super.create(via, sub)
    const s = this.map.get(hashOf(token))
    s.csrf = csrfOf(token)
    this.persist()
    return { token, csrf: s.csrf }
  }

  get(token) {
    const n = this.map.size
    const s = super.get(token)
    if (!s) {
      if (this.map.size !== n) this.persist()
      return null
    }
    // An Oriden session counts only while its account is on the list. Read at every request, so taking an id off ends its
    // open sessions, also those saved before a restart.
    const on = s.via === 'gully_id' && this.listed(s.sub)
    if (!on) {
      if (on !== null) this.destroy(token)
      return null
    }
    s.csrf ??= csrfOf(token)
    if (this.now() - this.saved >= SEEN_EVERY_MS) this.persist()
    return s
  }

  destroy(token) {
    super.destroy(token)
    this.persist()
  }
}

/** The step-up sign-in: the same login with prompt=login + max_age. finish() hands back the id_token's claims (amr, auth_time). */
class StepUpLogin extends GullyIdAdminLogin {
  start(redirectUri) {
    const r = super.start(redirectUri)
    const u = new URL(r.location)
    u.searchParams.set('prompt', 'login')
    u.searchParams.set('max_age', String(STEP_UP_MAX_AGE_S))
    return { ...r, location: u.href }
  }
}
let lastTokenLog = 0
/** Settings are read on first use (tests set the environment before importing the server). */
function state() {
  if (!st) configureAdminAuth()
  return st
}

const CONFIG = { clientId: 'gully-labs', sessionHours: 8, idleMinutes: 120 }
/** Is this Oriden id on ADMIN_GULLY_SUBS (or its file) right now? null = the list is empty or cannot be read: nobody gets in, nothing is deleted. */
const listed = (sub) => {
  const c = adminAuthConfig(process.env, CONFIG)
  if (!c.gullyId || !c.subs.size) return null
  return !!sub && c.subs.has(sub)
}

/** (Re)reads the settings. Tests pass a fetch for a mock Oriden and a clock. */
export function configureAdminAuth({ fetchImpl, now = Date.now } = {}) {
  const c = adminAuthConfig(process.env, CONFIG)
  st = {
    c,
    origin: String(process.env.ADMIN_ORIGIN || 'https://admin.gullylabs.xyz').replace(/\/+$/, ''),
    login: new GullyIdAdminLogin(c, { ...(fetchImpl ? { fetchImpl } : {}), now }),
    stepUp: new StepUpLogin(c, { ...(fetchImpl ? { fetchImpl } : {}), now }),
    now,
    sessions: new SavedSessions({ ttlMs: c.sessionMs, idleMs: c.idleMs, now }, path.join(process.env.DATA_DIR ?? DATA_DIR, 'admin-sessions.json'), listed),
    popups: new Set(),
  }
  return st
}

const tokenOk = () => {
  const t = process.env.ADMIN_TOKEN
  return typeof t === 'string' && t.length >= 24
}

function cookieOf(req) {
  return parseCookies(req.headers.cookie)[ADMIN_COOKIE]
}

const sessionCookie = (token, c) => `${ADMIN_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${Math.floor(c.sessionMs / 1000)}`
const clearSession = () => `${ADMIN_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`

/** Is this request allowed into /api/admin/*? -> { ok: true, via } | { ok: false, status, error, counts } */
export function checkAdmin(req) {
  const { c, sessions } = state()
  const password = c.passwordLogin && tokenOk()
  const gully = c.gullyId && !!c.clientId && c.subs.size > 0
  if (!password && !gully) return { ok: false, status: 503, error: 'The admin dashboard is disabled: set ADMIN_GULLY_SUBS (Sign in with Oriden), or ADMIN_TOKEN with ADMIN_PASSWORD_LOGIN=on.', counts: false }
  const b = bearer(req) ?? ''
  const s = sessions.get(cookieOf(req))
  if (s && same(b, s.csrf)) return { ok: true, via: s.via }
  if (password && same(b, process.env.ADMIN_TOKEN)) {
    // The token has no sign-in step: log its use at most every 10 minutes, so break-glass use stays visible.
    if (Date.now() - lastTokenLog > 600_000) {
      lastTokenLog = Date.now()
      logAuth(console, 'login', { result: 'ok', via: 'token' })
    }
    return { ok: true, via: 'token' }
  }
  if (b && !s) logAuth(console, 'login', { result: 'fail', via: 'token', code: 'bad_token' })
  if (s) return { ok: false, status: 403, error: 'Missing or wrong CSRF token. Reload the page.', counts: true }
  return { ok: false, status: 401, error: b ? 'Wrong admin token.' : 'Sign in first.', counts: !!b }
}

/** The Oriden admin session behind this request (cookie + its CSRF bearer), or null (no session, or the token). */
export function adminSessionOf(req) {
  const { sessions } = state()
  const s = sessions.get(cookieOf(req))
  return s && same(bearer(req) ?? '', s.csrf) ? s : null
}

/** Until when (ms) this session's passkey step-up allows writes, or null. */
export function stepUpUntil(s) {
  const { now } = state()
  return s && stepUpFresh(s, now(), WRITE_WINDOW_S) ? (Number(s.su) + WRITE_WINDOW_S) * 1000 : null
}

/** /api/admin/auth/*: the sign-in card's options, the cookie session's CSRF token, sign-out. Before checkAdmin. */
export function handleAdminAuth(req, res, url) {
  const p = url.pathname
  if (!p.startsWith('/api/admin/auth/')) return false
  const { c, sessions } = state()
  if (p === '/api/admin/auth/config' && req.method === 'GET') {
    const pub = publicAuthConfig(c)
    return json(res, 200, { ...pub, passwordLogin: c.passwordLogin && tokenOk() }), true
  }
  if (p === '/api/admin/auth/session' && req.method === 'GET') {
    const s = sessions.get(cookieOf(req))
    if (!s) return json(res, 401, { error: 'No admin session.' }, { 'Set-Cookie': clearSession() }), true
    return json(res, 200, { csrf: s.csrf, via: s.via, expiresAt: new Date(s.created + c.sessionMs).toISOString() }), true
  }
  if (p === '/api/admin/auth/logout' && req.method === 'POST') {
    const token = cookieOf(req)
    const s = sessions.get(token)
    if (s && !same(bearer(req) ?? '', s.csrf)) return json(res, 403, { error: 'Missing or wrong CSRF token. Reload the page.' }), true
    if (s) logAuth(console, 'logout', { result: 'ok', via: s.via, sub: s.sub ?? undefined })
    sessions.destroy(token)
    return json(res, 200, { ok: true }, { 'Set-Cookie': clearSession() }), true
  }
  return json(res, 404, { error: 'not found' }), true
}

const esc = (v) => String(v).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch])
function page(res, status, title, body, headers = {}, back = true) {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex, nofollow"><title>${esc(title)} · Gully Labs admin</title><style>*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0E1C38;color:#F4F1FF;font:15px/1.5 Inter,system-ui,sans-serif;padding:24px}main{max-width:440px;border:1px solid #2A2540;border-radius:16px;padding:28px;background:#0E0B1A}h1{margin:0 0 8px;font-size:24px}code{display:block;word-break:break-all;background:#0E1C38;border:1px solid #2A2540;border-radius:8px;padding:8px 10px;margin:6px 0}a{display:inline-flex;margin-top:12px;color:#F9AE1B}a.main{display:flex;justify-content:center;align-items:center;min-height:44px;border-radius:999px;background:#F9AE1B;color:#0E0B1A;font-weight:600;text-decoration:none}.fine{font-size:13px;opacity:.75}</style></head><body><main><h1>${esc(title)}</h1>${body}${back ? '<a href="/">Back to the admin sign-in</a>' : ''}</main></body></html>`
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', ...headers })
  res.end(html)
}

/**
 * The session cookie is SameSite=Strict: the browser leaves it off when Oriden sends the person back from a step-up. One page
 * here loads the same address again, and that visit carries it (as in gully-ops sites/_shared/admin-stepup). null = it was
 * loaded again already.
 */
function bounceTo(url) {
  if (url.searchParams.get('again') === '1') return null
  const q = new URLSearchParams(url.searchParams)
  q.set('again', '1')
  return `${url.pathname}?${q}`
}

/** GET /auth/gully/start and /auth/gully/callback on the admin host. Returns true when handled. */
export async function handleGullyAdminRoute(req, res, url) {
  const p = url.pathname
  if (p === '/auth/gully/confirmed.js') {
    // The small confirm window has done its job: it closes itself (script-src 'self', so a file, not inline).
    res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' })
    return res.end('window.close();\n'), true
  }
  if (p !== '/auth/gully/start' && p !== '/auth/gully/callback' && p !== '/auth/gully/stepup') return false
  const { c, login, stepUp, sessions, origin, now, popups } = state()
  if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'GET only' }), true
  if (!login.enabled) return json(res, 404, { error: 'Sign in with Oriden is turned off on this dashboard.' }), true
  if (p === '/auth/gully/start') {
    const { location, tx } = login.start(`${origin}/auth/gully/callback`, undefined, { other: url.searchParams.get('other') === '1' })
    res.writeHead(302, { Location: location, 'Set-Cookie': txCookie(tx, TX_PATH), 'Cache-Control': 'no-store' })
    return res.end(), true
  }
  if (p === '/auth/gully/stepup') {
    const s = sessions.get(cookieOf(req))
    if (!s || s.via !== 'gully_id' || !s.sub) return page(res, 401, 'Sign in with Oriden first', '<p>Confirming with a passkey needs an Oriden admin session. The admin token cannot do it.</p>'), true
    const { location, state: started, tx } = stepUp.start(`${origin}/auth/gully/callback`)
    if (url.searchParams.get('popup') === '1') {
      popups.add(started)
      while (popups.size > 200) popups.delete(popups.values().next().value)
    }
    res.writeHead(302, { Location: location, 'Set-Cookie': txCookie(tx, TX_PATH), 'Cache-Control': 'no-store' })
    return res.end(), true
  }
  // Which of the two started it is told by whose signature the cookie carries. A popup's state is known here too, so a popup
  // whose cookie is gone still ends in its own small window.
  const tx = parseCookies(req.headers.cookie)[TX_COOKIE]
  const st8 = url.searchParams.get('state') ?? ''
  const clearTx = () => (login.holds(tx) ? [] : stepUp.clearTx(tx, TX_PATH)) // another sign-in of this browser that still runs stays
  if (stepUp.owns(st8, tx) || popups.has(st8)) {
    // Back from a passkey step-up: the same admin, a passkey, a fresh auth_time.
    const again = sessions.get(cookieOf(req)) ? null : bounceTo(url)
    if (again) return page(res, 200, 'One moment', `<meta http-equiv="refresh" content="0;url=${esc(again)}"><p><a href="${esc(again)}">Go on</a></p>`), true
    const r = await stepUp.finish(url.searchParams, tx)
    const s = sessions.get(cookieOf(req))
    const chk = !r.ok ? { ok: false, why: r.code } : s && s.via === 'gully_id' && s.sub === r.sub ? stepUpClaimsOk(r.claims, s.sub, now()) : { ok: false, why: 'other_account' }
    logAuth(console, 'step_up', { result: chk.ok ? 'ok' : 'fail', via: 'gully_id', code: chk.ok ? undefined : chk.why, sub: s?.sub ?? r.sub })
    if (chk.ok) {
      s.su = chk.at
      sessions.persist()
    }
    if (popups.delete(st8)) {
      const why = { not_passkey: 'Use a passkey, not another sign-in method.', stale: 'That sign-in was too old. Try again.', other_account: 'Confirm with the same Oriden account you are signed in with.' }[chk.why] ?? 'Close this window and press Confirm again.'
      return page(res, 200, chk.ok ? 'Confirmed' : 'Not confirmed', chk.ok ? '<p>Confirmed. This window closes by itself; you can go back to the dashboard.</p><script src="/auth/gully/confirmed.js"></script>' : `<p>Your passkey was not confirmed. ${esc(why)}</p>`, { 'Set-Cookie': clearTx() }), true
    }
    res.writeHead(302, { Location: `/?stepup=${encodeURIComponent(chk.ok ? 'ok' : (chk.why ?? 'denied'))}#integrations`, 'Cache-Control': 'no-store', 'Set-Cookie': clearTx() })
    return res.end(), true
  }
  const r = await login.finish(url.searchParams, tx)
  if (!r.ok) {
    logAuth(console, 'login', { result: 'fail', via: 'gully_id', code: r.code, sub: r.sub })
    const no = r.code === 'not_allowlisted' ? refusedAccount({ sub: r.sub, who: r.who, start: '/auth/gully/start', button: 'main' }) : null
    return page(res, r.status, no ? no.title : 'Sign-in failed', no ? no.html : `<p>${esc(r.message)}</p>`, { 'Set-Cookie': clearTx() }, !no), true
  }
  const s = sessions.create('gully_id', r.sub)
  logAuth(console, 'login', { result: 'ok', via: 'gully_id', sub: r.sub })
  res.writeHead(302, { Location: '/', 'Cache-Control': 'no-store', 'Set-Cookie': [...clearTx(), sessionCookie(s.token, c)] })
  return res.end(), true
}

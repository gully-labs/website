// Sign in with Oriden: server-side OIDC code flow with PKCE (issuer https://oriden.xyz, public first-party client
// "gully-team"; gully-id docs/integrate-current.md). The browser never holds an Oriden token. The server exchanges the
// code, checks the id_token (iss, aud, nonce, exp), then asks GET /v1/profile who the token belongs to and requires
// that it was issued to this client. What comes back: the sub, the VERIFIED email (Oriden only returns a verified
// address), the display name and the account's wallet. Who gets in is decided by core.memberForSignIn, not here.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'

const b64u = (b) => Buffer.from(b).toString('base64url')
const TX_TTL_MS = 10 * 60_000
export const TX_COOKIE = '__Host-team_tx'
const fail = (status, code, message) => ({ ok: false, status, code, message })

export function oidcConfig(env = process.env) {
  // Sign-in starts on oriden.xyz (owner 2026-12-21); an env that still names gullyid.xyz (or id.gullychain.xyz) means
  // oriden.xyz, so a stale .env never sends people back to gullyid.xyz/oauth2/auth.
  let issuer = String(env.GULLY_ID_ISSUER || 'https://oriden.xyz').trim().replace(/\/+$/, '')
  if (/\/\/(id\.gullychain\.xyz|(?:[a-z0-9-]+\.)?gullyid\.xyz)$/i.test(issuer)) issuer = 'https://oriden.xyz'
  // A token keeps the issuer it was made under: id_tokens from gullyid.xyz (before the move) are still accepted
  // (TEAM_OIDC_ISSUERS: comma list of extra issuers, default https://gullyid.xyz).
  const extra = String(env.TEAM_OIDC_ISSUERS ?? 'https://gullyid.xyz').split(',').map((s) => s.trim().replace(/\/+$/, '')).filter((s) => /^https:\/\/[a-z0-9.-]+$/i.test(s))
  const issuers = [...new Set([issuer, ...extra])]
  return { issuer, issuers, clientId: String(env.TEAM_OIDC_CLIENT_ID || 'gully-team').trim(), enabled: !/^(off|0|false|no)$/i.test(String(env.TEAM_OIDC ?? 'on')) }
}

export class OridenLogin {
  constructor(config, { fetchImpl = (...a) => fetch(...a), now = Date.now } = {}) {
    Object.assign(this, { c: config, fetch: fetchImpl, now })
    this.tx = new Map()
  }
  start(redirectUri) {
    const t = this.now()
    for (const [k, v] of this.tx) if (t - v.t > TX_TTL_MS) this.tx.delete(k)
    while (this.tx.size >= 500) this.tx.delete(this.tx.keys().next().value)
    const state = b64u(randomBytes(24))
    const verifier = b64u(randomBytes(32))
    const nonce = b64u(randomBytes(16))
    this.tx.set(state, { verifier, nonce, redirectUri, t })
    const q = new URLSearchParams({ response_type: 'code', client_id: this.c.clientId, redirect_uri: redirectUri, scope: 'openid profile email', state, nonce, code_challenge: b64u(createHash('sha256').update(verifier).digest()), code_challenge_method: 'S256' })
    return { location: `${this.c.issuer}/oauth2/auth?${q}`, state }
  }
  /** -> { ok: true, sub, email, name, wallet } | { ok: false, status, code, message } */
  async finish(query, txState) {
    const state = query.get('state') ?? ''
    const entry = state ? this.tx.get(state) : null
    if (entry) this.tx.delete(state)
    if (query.get('error')) return fail(401, 'idp_error', 'Oriden did not complete the sign-in.')
    if (!entry || typeof txState !== 'string' || txState.length !== state.length || !timingSafeEqual(Buffer.from(txState), Buffer.from(state))) return fail(400, 'bad_state', 'This sign-in link is stale or was not started here. Start again.')
    if (this.now() - entry.t > TX_TTL_MS) return fail(400, 'bad_state', 'This sign-in took too long. Start again.')
    const code = query.get('code')
    if (!code || code.length > 2048) return fail(400, 'no_code', 'Oriden sent no code. Start again.')
    let tok
    try {
      const r = await this.fetch(`${this.c.issuer}/oauth2/token`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: entry.redirectUri, client_id: this.c.clientId, code_verifier: entry.verifier }).toString(), redirect: 'error', signal: AbortSignal.timeout(8000) })
      if (!r.ok) return fail(401, 'token_exchange', 'Oriden refused the sign-in code. Start again.')
      tok = await r.json()
    } catch {
      return fail(503, 'oriden_unavailable', 'Oriden is unreachable right now. Try again.')
    }
    if (!tok || typeof tok.access_token !== 'string' || !tok.access_token) return fail(401, 'token_exchange', 'Oriden sent no access token.')
    let idt = null
    try {
      idt = JSON.parse(Buffer.from(String(tok.id_token).split('.')[1], 'base64url').toString('utf8'))
    } catch {
      /* checked below */
    }
    const aud = idt ? (Array.isArray(idt.aud) ? idt.aud : [idt.aud]) : []
    const okIss = (this.c.issuers ?? [this.c.issuer]).some((i) => idt?.iss === `${i}/` || idt?.iss === i)
    if (!idt || !okIss || !aud.includes(this.c.clientId) || idt.nonce !== entry.nonce || !(Number(idt.exp) * 1000 > this.now())) return fail(401, 'bad_id_token', 'The Oriden token did not match this sign-in.')
    let prof
    try {
      const r = await this.fetch(`${this.c.issuer}/v1/profile?client_id=${encodeURIComponent(this.c.clientId)}`, { headers: { authorization: `Bearer ${tok.access_token}`, accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(8000) })
      if (r.status === 401 || r.status === 403) return fail(401, 'token_invalid', 'The Oriden sign-in failed or expired.')
      if (!r.ok) return fail(503, 'oriden_unavailable', 'Oriden is unavailable right now. Try again.')
      prof = await r.json()
    } catch {
      return fail(503, 'oriden_unavailable', 'Oriden is unreachable right now. Try again.')
    }
    if (!prof || typeof prof.sub !== 'string' || !prof.sub || prof.sub.length > 128) return fail(401, 'token_invalid', 'The Oriden sign-in failed or expired.')
    if (prof.client !== this.c.clientId) return fail(401, 'wrong_client', 'This Oriden sign-in was not made for the team portal.')
    if (idt.sub !== prof.sub) return fail(401, 'bad_id_token', 'The Oriden token did not match this sign-in.')
    const wallet = typeof prof.wallet?.address === 'string' && /^0x[0-9a-fA-F]{40}$/.test(prof.wallet.address) ? prof.wallet.address : null
    return { ok: true, sub: prof.sub, email: typeof prof.email === 'string' ? prof.email.trim().toLowerCase() : null, name: String(prof.displayName || prof.name || '').slice(0, 80), wallet }
  }
}

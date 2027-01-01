// Admin dashboard: the way back from Oriden after "confirm with your passkey" (server/admin-auth.mjs), in a real browser.
//
//   npm run test:admin-stepup-return     (no build needed; CHROME_BIN, or Chrome where it is usually installed;
//                                         BROWSER_REQUIRED=1 makes a missing browser a failure)
//
// The session cookie is SameSite=Strict: a browser leaves it off when another site sends the person back, which tests that set
// the cookie by hand cannot see. The mock Oriden is on 127.0.0.1 and the dashboard on localhost: for a browser, two sites.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { test } from 'node:test'
import { tempDir } from './_temp-dir.mjs'

const OWNER = 'owner-sub-0001'
const b64u = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
const listen = (srv, host) => new Promise((r) => srv.listen(0, host, () => r(srv.address().port)))
const tmp = tempDir('gully-admin-return-')

const nonces = new Map()
let n = 0
const idp = http.createServer(async (q, r) => {
  const u = new URL(q.url, 'http://idp')
  if (u.pathname === '/oauth2/auth') {
    const code = `c${++n}`
    nonces.set(code, u.searchParams.get('nonce'))
    r.setHeader('content-type', 'text/html')
    return r.end(`<script>location.href=${JSON.stringify(`${u.searchParams.get('redirect_uri')}?code=${code}&state=${u.searchParams.get('state')}`)}</script>`)
  }
  let body = ''
  for await (const c of q) body += c
  r.setHeader('content-type', 'application/json')
  if (u.pathname !== '/oauth2/token') return r.end(JSON.stringify({ sub: OWNER, client: 'gully-labs' }))
  const now = Math.floor(Date.now() / 1000)
  r.end(JSON.stringify({ access_token: 'at', id_token: `x.${b64u({ iss: `${issuer}/`, aud: ['gully-labs'], sub: OWNER, nonce: nonces.get(new URLSearchParams(body).get('code')), exp: now + 600, auth_time: now, oriden_auth_time: now, amr: ['passkey'] })}.x` }))
})
const issuer = `http://127.0.0.1:${await listen(idp, '127.0.0.1')}`

const seen = []
let sent = false
let popup = false
const srv = http.createServer(async (q, r) => {
  const u = new URL(q.url, 'http://dash')
  r.on('finish', () => seen.push(`${u.pathname}${u.search.startsWith('?stepup') ? u.search : ''} ${r.statusCode}`))
  if (u.pathname === '/') {
    r.setHeader('content-type', 'text/html')
    const go = !sent
    sent = true
    return r.end(go ? `<script>location.href="/auth/gully/stepup${popup ? '?popup=1' : ''}"</script>` : 'dashboard')
  }
  if (!(await auth.handleGullyAdminRoute(q, r, u))) r.writeHead(404).end()
})
const origin = `http://localhost:${await listen(srv, 'localhost')}`
Object.assign(process.env, { DATA_DIR: tmp, GULLY_ID_ISSUER: issuer, ADMIN_GULLY_SUBS: OWNER, ADMIN_ORIGIN: origin, ADMIN_PASSWORD_LOGIN: 'off' })
for (const k of ['ADMIN_GULLY_SUBS_FILE', 'ADMIN_GULLY_ID', 'ADMIN_GULLY_ID_CLIENT_ID']) delete process.env[k]
const auth = await import('../server/admin-auth.mjs')
test.after(() => {
  for (const s of [srv, idp]) {
    s.closeAllConnections()
    s.close()
  }
})

const bin = [process.env.CHROME_BIN, '/usr/bin/google-chrome', '/usr/bin/chromium', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find((f) => f && fs.existsSync(f))
for (const small of [false, true]) {
  test(`a passkey confirmation counts after the real way back from Oriden (${small ? 'small window' : 'same window'})`, { skip: !bin && process.env.BROWSER_REQUIRED !== '1' && 'no browser here' }, async () => {
    assert.ok(bin, 'no browser here')
    seen.length = 0
    sent = false
    popup = small
    const p = spawn(bin, ['--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--no-default-browser-check', `--user-data-dir=${path.join(tmp, `prof-${small}`)}`, `${origin}/auth/gully/start`], { stdio: 'ignore' })
    const gone = new Promise((r) => p.once('exit', r))
    try {
      const end = () => (small ? seen.some((l) => l.startsWith('/auth/gully/confirmed.js')) : seen.some((l) => l.startsWith('/?stepup')))
      for (let i = 0; i < 75 && !end(); i++) await new Promise((r) => setTimeout(r, 200))
      assert.ok(small ? end() : seen.includes('/?stepup=ok 200'), seen.join('\n'))
      const saved = Object.values(JSON.parse(fs.readFileSync(path.join(tmp, 'admin-sessions.json'), 'utf8')))
      assert.ok(saved.at(-1).su > 0, 'the confirmation is on the session')
    } finally {
      p.kill()
      await gone
    }
  })
}

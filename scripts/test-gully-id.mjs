// Sign in with Oriden on the Gully Labs App (app.gullylabs.xyz).
//
//   npm run test:gully-id     (no build needed) starts its own server IN THIS PROCESS on port 8806 (TEST_PORT overrides)
//                              with a fresh DATA_DIR and a mock Oriden (/v1/profile) on a random local port.
//
// Checks: the official button renders (kit SVG, label "Sign in with Oriden") and is on the signed-out app page; the
// SVG is byte-identical to the Oriden brand kit v1; the app host's CSP allows https://gullyid.xyz scripts (the main
// site's does not); POST /api/developer/gully signs in as the Oriden's wallet and refuses bad tokens, tokens made
// for another app, Gully IDs without a wallet, cross-site posts and GULLY_ID_SIGNIN=off.

import { tempDir } from './_temp-dir.mjs'
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { registerHooks } from 'node:module'
import { guardTestRun, hostRequest, makeChecker, makeClient } from './test-helpers.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const t = makeChecker()
const check = t.check

/* ------------------------------------------------- the button, offline --- */

// The app imports its own modules without an extension; Vite adds it, Node needs help (as in test-chart-kit.mjs).
registerHooks({
  resolve(spec, ctx, next) {
    try {
      return next(spec, ctx)
    } catch (e) {
      if (spec.startsWith('.') && !path.extname(spec)) return next(`${spec}.ts`, ctx)
      throw e
    }
  },
})
const { renderToStaticMarkup } = await import('react-dom/server')
const { GullyIdButton, OridenCreateButton, GULLY_ID_CREATE_SDK_PATHS, gullyIdAccessToken, hasCreate, GULLY_ID_BUTTON_SRC, GULLY_ID_URL, GULLY_ID_CLIENT_ID, GULLY_ID_SDK_PATHS, isGullyIdReturn } = await import('../src/pages/developers/gullyId.ts')

const html = renderToStaticMarkup(GullyIdButton({ onClick: () => {} }))
// React 19 may hoist a <link rel="preload"> for the image ahead of the button.
check('the Oriden account option renders as a button', /<button[^>]*type="button"[^>]*>\s*<img /.test(html), html.slice(0, 120))
check('the button is labelled "Sign in with Oriden"', html.includes('aria-label="Sign in with Oriden"') && html.includes('alt="Sign in with Oriden"'))
check('the button shows the kit SVGs, one per theme', ['dark', 'light'].every((t) => html.includes(`src="${GULLY_ID_BUTTON_SRC[t]}"`) && html.includes(`gl-on-${t}`)))
const busy = renderToStaticMarkup(GullyIdButton({ onClick: () => {}, busy: true }))
check('busy: disabled + aria-busy', busy.includes('disabled=""') && busy.includes('aria-busy="true"'))
check('issuer is gullyid.xyz, client gully-labs', GULLY_ID_URL === 'https://gullyid.xyz' && GULLY_ID_CLIENT_ID === 'gully-labs')
check('SDK from /sdk/v1.js, then the legacy /sdk.js', GULLY_ID_SDK_PATHS.join(' ') === '/sdk/v1.js /sdk.js')
check('redirect return detected only with code + state', isGullyIdReturn('?code=a&state=b') && !isGullyIdReturn('?code=a') && !isGullyIdReturn(''))

const page = fs.readFileSync(path.join(root, 'src/pages/developers/DevelopersPage.tsx'), 'utf8')
check('the signed-out app page renders the Oriden account option first, Connect wallet under it', /<GullyIdButton onClick=\{\(\) => gully\(\)\}/.test(page) && page.includes('gullyOn={session.gullyId !== false}') && page.indexOf('<GullyIdButton') < page.indexOf("'Connect wallet'"))

// Create account opens Oriden's create step (UX audit L21): its own button, SDK 1.17.0's signIn({ create: true }).
const createHtml = renderToStaticMarkup(OridenCreateButton({ onClick: () => {} }))
check('?new=1 shows "Create account with Oriden", never "Sign in with Oriden"', createHtml.includes('Create account with Oriden') && !/Sign in/.test(createHtml))
check('the create button opens the create step', /isNew \? \(\s*<OridenCreateButton onClick=\{\(\) => gully\(true\)\}/.test(page) && page.includes('gullyIdAccessToken(create)'))
check('the create step needs SDK 1.17.0 and falls back to the sign-in SDK', GULLY_ID_CREATE_SDK_PATHS.join(' ') === '/sdk/v1.17.0.js /sdk/v1.js /sdk.js' && hasCreate('1.17.0') && hasCreate('2.0.0') && !hasCreate('1.12.0') && !hasCreate())
{
  // A fake page: Sign in first (1.12.0), then Create account. Each call must reach an SDK that knows it, sign-in unchanged.
  const calls = []
  const w = {}
  globalThis.window = w
  globalThis.document = {
    createElement: () => ({}),
    head: { appendChild: (s) => { const version = s.src.includes('1.17.0') ? '1.17.0' : '1.12.0'; w.GullyID ??= { version, init: () => ({ signIn: async (o) => (calls.push([version, o]), { accessToken: 't' }) }) }; s.onload() } },
  }
  await gullyIdAccessToken()
  await gullyIdAccessToken(true)
  await gullyIdAccessToken()
  check('sign-in still asks 1.12.0 for { mode } only; create asks 1.17.0 for the create step', JSON.stringify(calls) === JSON.stringify([['1.12.0', { mode: 'popup' }], ['1.17.0', { mode: 'popup', create: true }], ['1.12.0', { mode: 'popup' }]]), JSON.stringify(calls))
  delete globalThis.window
  delete globalThis.document
}

// Oriden kit, buttons/sign-in-with-oriden-{light,dark}-m.svg: never redraw or re-export, copy byte-identically.
const KIT_SHA = { dark: '5f133615fff46d558b0d3d759516749d7ae55711a50a2c93a93186a2144e3ca2', light: '78ad706d206f1b9169380da0d8879aaaae3ceea4c08ddfaaf1fada7673701c31' }
for (const [t, sha] of Object.entries(KIT_SHA)) {
  const [file, v] = GULLY_ID_BUTTON_SRC[t].split('?v=')
  const svg = fs.readFileSync(path.join(root, 'public', file))
  check(`the ${t}-theme button is byte-identical to the Oriden kit and its address carries the hash`, crypto.createHash('sha256').update(svg).digest('hex') === sha && v === sha.slice(0, 12))
}

/* ------------------------------------------------- the server --- */

const WALLET = '0x' + crypto.randomBytes(20).toString('hex')
const [U1, U2, U3] = [1, 2, 3].map(() => crypto.randomUUID())
const PROFILES = {
  good: { sub: U1, client: 'gully-labs', gullyName: 'tester.gully', wallet: { chainId: 485590, address: WALLET.toUpperCase().replace('0X', '0x'), kind: 'kernel-v3.3' } },
  other: { sub: U2, client: 'gully-app', wallet: { chainId: 485590, address: WALLET, kind: 'kernel-v3.3' } },
  nowallet: { sub: U3, client: 'gully-labs', wallet: null },
}
// Oriden's answer about locks: only with the key, and only about people it knows here
const LOCK_KEY = crypto.randomBytes(24).toString('hex')
const locked = new Set()
let lockDown = false
let lockRows = (subs) => subs.map((sub) => (sub === U1 ? { sub, known: true, locked: locked.has(sub) } : { sub, known: false }))
const lockRowsOk = lockRows
const asked = []
const mock = http.createServer((req, res) => {
  if (req.url === '/v1/clients/account-status') {
    let raw = ''
    return void req.on('data', (d) => (raw += d)).on('end', () => {
      if (lockDown) return res.writeHead(503).end()
      if (req.headers.authorization !== `Bearer ${LOCK_KEY}`) return res.writeHead(401).end('{}')
      const { subs } = JSON.parse(raw)
      asked.push(subs.length)
      // as the real one: one id that is not an account id, or more than 200, and nobody is answered
      if (!subs.length || subs.length > 200 || !subs.every((x) => /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(x))) return res.writeHead(400).end('{}')
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ at: new Date().toISOString(), accounts: lockRows(subs) }))
    })
  }
  const tok = String(req.headers.authorization ?? '').replace(/^Bearer /, '')
  if (req.url !== '/v1/profile' || !PROFILES[tok]) return res.writeHead(401, { 'content-type': 'application/json' }).end('{"code":"unauthorized"}')
  res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(PROFILES[tok]))
})
await new Promise((r) => mock.listen(0, '127.0.0.1', r))
const MOCK = `http://127.0.0.1:${mock.address().port}`

const PORT = Number(process.env.TEST_PORT) || 8806
await guardTestRun(PORT)
const tmp = tempDir('gully-gid-')
Object.assign(process.env, { PORT: String(PORT), DATA_DIR: tmp, TRACKER_DATA: path.join(tmp, 'tracker-history.json'), DIST_DIR: path.join(tmp, 'no-dist'), ADMIN_TOKEN: crypto.randomBytes(24).toString('hex'), TRACKER_LOOP: 'off', DEEPCORE_LOOP: 'off', TRACKER_SKIP_APIS: '1', ASK_REMOTE: 'off', GULLY_ID_URL: MOCK })
for (const k of ['TELEGRAM_BOT_TOKEN', 'ZAYDEN_API_KEY', 'GULLY_TREASURY_ADDRESS', 'GULLY_ID_SIGNIN', 'GULLY_ID_CLIENT_ID', 'GULLY_ID_ISSUER']) delete process.env[k]
process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true }))
await import('../server/server.mjs')
await new Promise((r) => setTimeout(r, 300))
const BASE = `http://localhost:${PORT}`

// CSP: the SDK may load on the app host only.
const app = await hostRequest(BASE, 'app.gullylabs.xyz', '/')
const appCsp = String(app.headers['content-security-policy'] ?? '')
const scriptSrc = (csp) => (csp.split(';').find((d) => d.trim().startsWith('script-src')) ?? '')
// GULLY_ID_URL points at the mock here, so the app host names the mock's origin; production names https://gullyid.xyz.
check('app host CSP: script-src allows the Oriden account origin', scriptSrc(appCsp).includes(MOCK), scriptSrc(appCsp))
check('app host keeps COOP same-origin-allow-popups (the popup can answer)', app.headers['cross-origin-opener-policy'] === 'same-origin-allow-popups')
const main = await hostRequest(BASE, 'gullylabs.xyz', '/')
check('main site CSP does not load Oriden scripts', !scriptSrc(String(main.headers['content-security-policy'] ?? '')).includes(MOCK))
const { gullyIdConfig } = await import('../server/gully-id.mjs')
check('default issuer https://gullyid.xyz, client gully-labs, on', JSON.stringify(gullyIdConfig({})) === JSON.stringify({ enabled: true, url: 'https://gullyid.xyz', clientId: 'gully-labs' }))
check('a non-https issuer falls back to https://gullyid.xyz', gullyIdConfig({ GULLY_ID_URL: 'http://evil.example' }).url === 'https://gullyid.xyz')
check('GULLY_ID_ISSUER is read first; GULLY_ID_SIGNIN=false also turns it off', gullyIdConfig({ GULLY_ID_ISSUER: 'https://id.example', GULLY_ID_URL: 'https://x.example' }).url === 'https://id.example' && gullyIdConfig({ GULLY_ID_SIGNIN: 'false' }).enabled === false)

const c = makeClient(BASE)
const signIn = async (accessToken, extra) => {
  const r = await c.post('/api/developer/gully', { accessToken }, { useCookie: false, ...extra })
  return r
}
const bad = await signIn('nope')
check('a bad token is refused (401)', bad.status === 401 && bad.data?.code === 'gully-token-invalid', `${bad.status}`)
const other = await signIn('other')
check('a token made for another Gully app is refused (401)', other.status === 401 && other.data?.code === 'gully-wrong-client', `${other.status}`)
const none = await signIn('nowallet')
check('an Oriden account without a wallet gets a clear 409', none.status === 409 && /wallet/.test(none.data?.error ?? ''), `${none.status}`)
const xsite = await c.call('/api/developer/gully', { method: 'POST', body: { accessToken: 'good' } })
check('without X-Requested-With (cross-site) it is refused (403)', xsite.status === 403, `${xsite.status}`)
const foreign = await signIn('good', { headers: { origin: 'https://evil.example' } })
check('a foreign Origin is refused (403)', foreign.status === 403, `${foreign.status}`)

const ok = await signIn('good')
const cookie = (ok.headers.get('set-cookie') ?? '').split(';')[0]
check('a good token signs in (200, session cookie, HttpOnly)', ok.status === 200 && !!cookie && /HttpOnly/i.test(ok.headers.get('set-cookie') ?? ''), `${ok.status}`)
check('the account is the Oriden wallet, lower-cased', ok.data?.address === WALLET && ok.data?.via === 'gully-id')
c.cookie = cookie
const s = await c.call('/api/developer/session')
check('the session is signed in', s.data?.signedIn === true)
check('the session probe shows the Oriden account flag (on)', s.data?.gullyId?.enabled === true && s.data?.gullyId?.clientId === 'gully-labs')
const acct = await c.call('/api/developer/account')
check('/account answers for the Oriden wallet', acct.status === 200 && String(acct.data?.address ?? '').toLowerCase() === WALLET, `${acct.status}`)

// a lock in Oriden ends access here, and only that
{
  const { checkLocks } = await import('../server/oriden-lock.mjs')
  const { findKey, getAccount, issueKey, setBlocked, touchAccount } = await import('../server/store.mjs')
  const { secret } = issueKey({ owner: WALLET, name: 'k' })
  const inNow = async () => (await c.call('/api/developer/session')).data?.signedIn === true
  check('no key set: Oriden is not asked', (await checkLocks({ key: '' })) === null)
  await checkLocks({ key: LOCK_KEY })
  check('an account that is not locked goes on', (await inNow()) && !!findKey(secret))
  locked.add(U1)
  lockDown = true
  check('no answer changes nothing', (await checkLocks({ key: LOCK_KEY })) === null && (await inNow()))
  lockDown = false
  check('a wrong key changes nothing', (await checkLocks({ key: 'wrong' })) === null && (await inNow()))
  const r = await checkLocks({ key: LOCK_KEY })
  check('a locked account is signed out and its API key stops', r?.blocked === 1 && !(await inNow()) && findKey(secret) === null)
  const again = await signIn('good')
  check('it can not sign in again, by its wallet either (403)', again.status === 403 && getAccount(WALLET).blocked === true, `${again.status}`)
  locked.clear()
  await checkLocks({ key: LOCK_KEY })
  const back = await signIn('good')
  check('the lock taken off in Oriden opens it again', back.status === 200 && !!findKey(secret), `${back.status}`)
  setBlocked(WALLET, true)
  await checkLocks({ key: LOCK_KEY })
  check("an admin's own block here stays", getAccount(WALLET).blocked === true)
  setBlocked(WALLET, false)

  // closed by its owner in Oriden: not a lock
  lockRows = (subs) => subs.map((sub) => ({ sub, known: true, locked: false, closed: true, since: new Date().toISOString() }))
  check('an account its owner closed in Oriden is not blocked here', (await checkLocks({ key: LOCK_KEY }))?.blocked === 0 && !getAccount(WALLET).blocked)

  // an answer that can not be read lifts no lock and sets none
  lockRows = lockRowsOk
  locked.add(U1)
  await checkLocks({ key: LOCK_KEY })
  for (const [name, rows] of Object.entries({
    'without locked': (subs) => subs.map((sub) => ({ sub, known: true })),
    'about somebody else': (subs) => subs.map(() => ({ sub: U2, known: true, locked: false })),
    'too short': () => [],
    'with an empty row': (subs) => subs.map(() => null),
  })) {
    lockRows = rows
    check(`an answer ${name} changes nothing`, (await checkLocks({ key: LOCK_KEY })) === null && getAccount(WALLET).blocked === true)
  }
  lockRows = lockRowsOk

  // a second wallet of the same person, 450 other people, and one id from before Oriden
  const second = '0x' + crypto.randomBytes(20).toString('hex')
  touchAccount(second).oridenSub = U1
  for (let i = 0; i < 450; i++) touchAccount('0x' + crypto.randomBytes(20).toString('hex')).oridenSub = crypto.randomUUID()
  touchAccount('0x' + crypto.randomBytes(20).toString('hex')).oridenSub = 'old-id'
  asked.length = 0
  const many = await checkLocks({ key: LOCK_KEY })
  check('every wallet of a locked person is blocked; more than 200 people are asked in parts; people Oriden does not know are counted', many?.blocked === 1 && getAccount(second).blocked === true && asked.join() === '200,200,51' && many.unknown === 450, `${asked} ${JSON.stringify(many)}`)

  // the admin page can not take off what Oriden would put back
  const admin = (what) => fetch(`${BASE}/api/admin/accounts/${WALLET}/${what}`, { method: 'POST', headers: { authorization: `Bearer ${process.env.ADMIN_TOKEN}`, 'content-type': 'application/json', 'x-requested-with': 'gully' }, body: '{}' }).then((r) => r.status)
  process.env.ORIDEN_STATUS_KEY = LOCK_KEY
  check('admin: unblock of an account locked in Oriden is refused with the reason (409)', (await admin('unblock')) === 409 && getAccount(WALLET).blocked === true)
  delete process.env.ORIDEN_STATUS_KEY
  check('admin: without the lock check the block can be taken off here', (await admin('unblock')) === 200 && getAccount(WALLET).blocked === false)
  locked.clear()
  await checkLocks({ key: LOCK_KEY })
}

process.env.GULLY_ID_SIGNIN = 'off'
const off = await signIn('good')
check('GULLY_ID_SIGNIN=off turns the route off (404)', off.status === 404, `${off.status}`)
const offProbe = await makeClient(BASE).call('/api/developer/session')
check('GULLY_ID_SIGNIN=off is visible signed out (session probe enabled: false)', offProbe.data?.signedIn === false && offProbe.data?.gullyId?.enabled === false)
delete process.env.GULLY_ID_SIGNIN

mock.close()
console.log(`\n${t.passed} passed, ${t.failed} failed`)
process.exit(t.failed ? 1 : 0)

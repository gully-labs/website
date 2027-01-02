// "Build with us" (server/build-*.mjs): off means nothing exists; on, the brief, the booking, the board, the emails, the feed.
//
//   node scripts/test-build-with-us.mjs        (no build needed)
//
// The real server in this process with a temporary DATA_DIR; Oriden, Resend and Telegram are mocks, so nothing is ever sent.
import { tempDir } from './_temp-dir.mjs'
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { guardTestRun, hostRequest, makeChecker } from './test-helpers.mjs'

const PORT = Number(process.env.TEST_PORT) || 8817
const BASE = `http://localhost:${PORT}`
await guardTestRun(PORT)
const tmp = tempDir('gully-build-')
const dist = path.join(tmp, 'dist')
const DIR = path.join(tmp, 'integrations')
fs.mkdirSync(path.join(dist, 'assets'), { recursive: true })
fs.writeFileSync(path.join(dist, 'index.html'), '<!doctype html><html><head><title>Gully Labs</title></head><body><div id="root"></div></body></html>')

// ---- mock gullyid.xyz
const codes = new Map()
const tokens = new Map()
const b64u = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
let clock = Date.now()
const mock = http.createServer((req, res) => {
  let body = ''
  req.on('data', (c) => (body += c))
  req.on('end', () => {
    const u = new URL(req.url, 'http://x')
    const send = (status, o) => {
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify(o))
    }
    if (u.pathname === '/oauth2/token' && req.method === 'POST') {
      const f = new URLSearchParams(body)
      const c = codes.get(f.get('code'))
      codes.delete(f.get('code'))
      const ok = c && f.get('client_id') === 'gully-labs' && f.get('redirect_uri') === c.redirectUri && crypto.createHash('sha256').update(f.get('code_verifier') ?? '').digest('base64url') === c.challenge
      if (!ok) return send(400, { error: 'invalid_grant' })
      const at = crypto.randomBytes(16).toString('hex')
      tokens.set(at, c)
      return send(200, { access_token: at, token_type: 'bearer', id_token: `${b64u({ alg: 'RS256' })}.${b64u({ iss: `${ISSUER}/`, aud: ['gully-labs'], sub: c.sub, nonce: c.nonce, exp: Math.floor(clock / 1000) + 3600, amr: c.amr, auth_time: c.authTime })}.sig` })
    }
    if (u.pathname === '/v1/profile') {
      const t = tokens.get(String(req.headers.authorization ?? '').replace(/^Bearer /, ''))
      return t ? send(200, { sub: t.sub, name: 'Owner', client: 'gully-labs' }) : send(401, { error: 'unauthorized' })
    }
    send(404, { error: 'not found' })
  })
})
await new Promise((r) => mock.listen(0, '127.0.0.1', r))
const ISSUER = `http://127.0.0.1:${mock.address().port}`
const OWNER = 'owner-sub-0001'
const OTHER = 'other-admin-2'
const ADMIN = crypto.randomBytes(24).toString('hex')

Object.assign(process.env, {
  PORT: String(PORT), DATA_DIR: tmp, TRACKER_DATA: path.join(tmp, 'tracker-history.json'), DIST_DIR: dist,
  ADMIN_TOKEN: ADMIN, TRACKER_LOOP: 'off', TRACKER_SKIP_APIS: '1', DEEPCORE_LOOP: 'off', ASK_REMOTE: 'off',
  IPFS_API: 'http://127.0.0.1:9', IPFS_GATEWAY: 'http://127.0.0.1:9', GULLYPAY_STATUS_URL: 'http://127.0.0.1:9', GULLYRPC_STATUS_URL: 'http://127.0.0.1:9',
  GULLY_ID_ISSUER: ISSUER, ADMIN_GULLY_SUBS: `${OWNER}, ${OTHER}`, ADMIN_PASSWORD_LOGIN: 'on', CHAINKIT_INTEGRATIONS_DIR: DIR,
  ASK_STARTUP_PROBE: '0', BUILD_WITH_US: '', INTAKE_DIGEST: 'off', ASK_EMBED_URL: 'http://127.0.0.1:9',
})
for (const k of ['TELEGRAM_BOT_TOKEN', 'GULLY_TREASURY_ADDRESS', 'ANTHROPIC_API_KEY', 'ANTHROPIC_API_URL', 'ZAYDEN_API_KEY', 'ZAYDEN_API_URL', 'VOYAGE_API_KEY', 'ASK_DAILY_CAP', 'ASK_DAILY_LIMIT', 'ASK_FALLBACK_MODEL', 'ASK_PRICE_INPUT_PER_MTOK', 'ASK_PRICE_OUTPUT_PER_MTOK', 'ADMIN_GULLY_ID', 'ADMIN_GULLY_ID_CLIENT_ID', 'CHAINKIT_INTEGRATIONS_GID', 'CHAINKIT_INTEGRATIONS_UID']) delete process.env[k]

const logs = []
const realLog = console.log
const realError = console.error
console.log = (...a) => (logs.push(a.join(' ')), realLog(...a))
console.error = (...a) => (logs.push(a.join(' ')), realError(...a))

await import('../server/server.mjs')
const auth = await import('../server/admin-auth.mjs')
const desk = await import('../server/build-desk.mjs')
const store = await import('../server/build-store.mjs')
const mail = await import('../server/build-mail.mjs')
const slots = await import('../server/build-slots.mjs')
const sw = await import('../server/build-switch.mjs')
const menu = await import('../server/home-menu.mjs')
const intake = await import('../server/intake-notify.mjs')
const { runMailCheck } = await import('../server/admin-integrations-mail.mjs')
auth.configureAdminAuth({ now: () => clock })
await new Promise((r) => setTimeout(r, 300))

const t = makeChecker()
const { check } = t
const A = 'admin.gullylabs.xyz'
const get = (p, opts) => hostRequest(BASE, A, p, opts)
const cookies = (r) => [r.headers['set-cookie'] ?? []].flat()
const sessionCookie = (r) => cookies(r).find((c) => c.startsWith('__Host-gl_admin=') && !/Max-Age=0/.test(c))

/** Start (or step up) -> simulated authorize at the mock -> callback. */
async function round(startPath, { sub = OWNER, amr = ['passkey'], authTime = Math.floor(clock / 1000), cookie } = {}) {
  const s = await get(startPath, { headers: cookie ? { cookie } : {} })
  if (s.status !== 302) return { start: s }
  const loc = new URL(s.headers.location)
  const q = loc.searchParams
  const tx = cookies(s).find((c) => c.startsWith('gid_admin_tx=')).split(';')[0]
  const code = crypto.randomBytes(8).toString('hex')
  codes.set(code, { sub, nonce: q.get('nonce'), challenge: q.get('code_challenge'), redirectUri: q.get('redirect_uri'), amr, authTime })
  const r = await get(`/auth/gully/callback?code=${code}&state=${encodeURIComponent(q.get('state'))}`, { headers: { cookie: [tx, cookie].filter(Boolean).join('; ') } })
  return { start: s, q, r }
}
async function signIn(sub = OWNER) {
  const { r } = await round('/auth/gully/start', { sub, amr: ['pwd'] })
  const cookie = sessionCookie(r).split(';')[0]
  const csrf = (await get('/api/admin/auth/session', { headers: { cookie } })).data.csrf
  return { cookie, bearer: csrf }
}
const api = (p, { cookie, bearer, method = 'GET', body } = {}) => get(p, { method, body, headers: { ...(cookie ? { cookie } : {}), ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) } })

const SITE = 'gullylabs.xyz'
const posix = process.platform !== 'win32'
const HOUR = 3_600_000, DAY = 24 * HOUR
const pub = (act, body, headers = {}) => hostRequest(BASE, SITE, `/api/build/${act}`, { method: 'POST', body: body ?? {}, headers })
const said = [] // what went to the owner's Telegram chat
intake.setIntakeNotifyForTest({ retryMs: -1, send: { admin: async (html) => (said.push(html), { ok: true }), chat: async () => ({ ok: true }) } })
const mails = []
let mailStatus = 200
mail.setMailFetch(async (url, o) => (mails.push({ url, key: o.headers['idempotency-key'], auth: o.headers.authorization, ...JSON.parse(o.body) }), new Response('{}', { status: mailStatus })))
const setNow = (ms) => { clock = ms; desk.setBuildForTest({ now: () => clock, minFormMs: 0 }) }
const wait = (ms = 60) => new Promise((r) => setTimeout(r, ms))
// Monday 2027-02-01, 09:00 in Los Angeles
const MON = Date.parse('2027-02-01T17:00:00Z')
const HOURS = { mon: ['10:00', '12:00'], tue: ['10:00', '12:00'], wed: ['10:00', '12:00'], thu: ['10:00', '12:00'], fri: ['10:00', '12:00'], sat: null, sun: null }
const SETTINGS = { hours: HOURS, minutes: 30, buffer: 0, notice: 24, ahead: 21, perDay: 4, off: [], link: 'https://meet.example.com/abc' }
const BRIEF = { what: ['dex', 'wallet'], chains: ['base'], state: 'idea', budget: 'u50', timing: 'quarter', details: 'A swap page\nhttps://files.example.com/spec', name: 'Ada Example', contactKind: 'email', contact: 'ada@example.com', consent: true, x9: '' }
const start = async () => (await hostRequest(BASE, SITE, '/api/build/start')).data.form
const ask1 = async (over = {}) => pub('request', { ...BRIEF, form: await start(), ...over })
const saveKey = (name, v) => { fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(path.join(DIR, name), v, { mode: 0o600 }) }

try {
  setNow(MON)
  /* ---- off: nothing exists */
  process.env.BUILD_WITH_US = ''
  {
    const s = await Promise.all([hostRequest(BASE, SITE, '/build-with-us'), hostRequest(BASE, SITE, '/api/build/start'), pub('request', BRIEF), hostRequest(BASE, SITE, '/api/cc/build')])
    check('off: page, form, request and feed are all 404', s.every((r) => r.status === 404), s.map((r) => r.status).join())
    const home = await hostRequest(BASE, SITE, '/'), other = await hostRequest(BASE, SITE, '/services'), map = await hostRequest(BASE, SITE, '/sitemap.xml')
    check('off: no link to it on the home page, in the shell or in the sitemap', home.status === 200 && ![home, other, map].some((r) => /build-with-us/.test(r.text)))
    check('off: no row in "Needs you", no digest line', desk.buildNeeds().length === 0 && !/Project request/.test((intake.setDigestSourcesForTest(() => ({ contact: [new Date(MON).toISOString()] })), await intake.digestMessage({ now: MON })) ?? ''))
    check('off: nothing is stored on disk', !fs.existsSync(path.join(tmp, 'build')))
    const o = await signIn()
    check('off: the admin board is 404 for the owner too', (await api('/api/admin/build', o)).status === 404)
  }
  process.env.BUILD_WITH_US = 'on'
  intake.setDigestSourcesForTest(null)

  /* ---- on: reachable in one click */
  {
    const page = await hostRequest(BASE, SITE, '/build-with-us')
    check('page: 200, never stored, never changed on the way, no analytics or third-party script', page.status === 200 && /no-store/.test(page.headers['cache-control']) && /no-transform/.test(page.headers['cache-control']) && !/analytics\.gullylabs/.test(page.text) && !/<script[^>]+src="https?:/.test(page.text))
    check('page: no cookie is set', !page.headers['set-cookie'])
    check('page: no outside reviews, clients or audit claims', !/trusted by|testimonial|our clients|audited/i.test(page.text))
    const home = await hostRequest(BASE, SITE, '/')
    const foot = home.text.slice(home.text.indexOf('<footer')), nav = home.text.slice(0, home.text.indexOf('<main'))
    check('home: menu, body and footer each link it', [nav, home.text.slice(home.text.indexOf('<main'), home.text.indexOf('<footer')), foot].every((h) => h.includes('href="/build-with-us"')))
    check('home: /services stays in the menu', nav.includes('href="/services"'))
    check('React pages learn the switch from the shell', /<meta name="build-with-us"/.test((await hostRequest(BASE, SITE, '/services')).text))
    check('sitemap lists it', (await hostRequest(BASE, SITE, '/sitemap.xml')).text.includes('https://gullylabs.xyz/build-with-us'))
    check('the menu keeps its limits', menu.checkLimits(menu.siteMenu((await import('../server/labs-stats.mjs')).PRODUCTS)).length === 0)
    const hrefs = (nav + foot).match(/href="[^"]+"/g).map((h) => new URL(h.slice(6, -1).replaceAll('&amp;', '&'), 'https://gullylabs.xyz/').href)
    const gone = JSON.parse(fs.readFileSync(new URL('./design/reach.json', import.meta.url), 'utf8')).required.filter((p) => !p.soon && !hrefs.some((h) => new RegExp(p.href).test(h))).map((p) => p.id)
    check('the reach gate still finds its places', gone.length === 0, gone.join())
    for (const h of ['app.gullylabs.xyz', 'docs.gullylabs.xyz', 'holdermaps.xyz', 'gullypay.xyz', A]) check(`not on ${h}`, (await hostRequest(BASE, h, '/api/build/start')).status !== 200)
    check('footer catalog: Contact gives its place', sw.footerWithBuild({ columns: [{ id: 'company', links: [{ label: 'Contact' }, { label: 'Docs' }] }] }).columns[0].links.map((l) => l.label).join() === 'Build with us,Docs')
  }

  /* ---- who may read it */
  const owner = await signIn()
  {
    const P = ['/api/admin/build', '/api/admin/build/export.csv', '/api/admin/build/calls.ics?id=x']
    for (const p of P) {
      check(`${p}: signed out 401`, (await api(p)).status === 401)
      check(`${p}: the admin token is refused (403)`, (await api(p, { bearer: ADMIN })).status === 403)
      check(`${p}: not on the public host`, (await hostRequest(BASE, SITE, p, { headers: { cookie: owner.cookie, authorization: `Bearer ${owner.bearer}` } })).status === 404)
    }
    check('a change with the session cookie but without its bearer is refused (another site cannot make one)', [401, 403].includes((await api('/api/admin/build/settings', { cookie: owner.cookie, method: 'POST', body: SETTINGS })).status))
    const stranger = await round('/auth/gully/start', { sub: 'somebody-else' })
    check('a person who is not on the admin list gets no session', !sessionCookie(stranger.r))
    for (const p of ['settings', 'lead/aaaaaaaaaaaa', 'lead/aaaaaaaaaaaa/delete', 'lead/aaaaaaaaaaaa/cancel']) {
      check(`POST ${p}: signed out 401, admin token 403`, (await api(`/api/admin/build/${p}`, { method: 'POST', body: {} })).status === 401 && (await api(`/api/admin/build/${p}`, { bearer: ADMIN, method: 'POST', body: {} })).status === 403)
    }
  }
  const save = (s) => api('/api/admin/build/settings', { ...owner, method: 'POST', body: s })
  const board = async () => (await api('/api/admin/build', owner)).data

  /* ---- settings */
  {
    check('needs you: times, then mail', desk.buildNeeds().map((r) => r.id).join() === 'build-hours,build-mail')
    for (const [what, bad] of [['an end before the start', { hours: { mon: ['12:00', '10:00'] } }], ['a plain http link', { link: 'http://meet.example.com' }], ['a script link', { link: 'javascript:alert(1)' }], ['a date that is none', { off: ['2027-13-40'] }], ['a 7 minute call', { minutes: 7 }], ['NaN', { buffer: null }]]) check(`settings: ${what} is refused`, (await save({ ...SETTINGS, ...bad })).status === 400)
    const ok = await save(SETTINGS)
    check('settings: saved and read back', ok.status === 200 && ok.data.settings.hours.mon.join() === '10:00,12:00' && ok.data.settings.link === SETTINGS.link)
  }

  /* ---- the brief */
  let r1
  {
    for (const [step, over] of [['what', { what: [] }], ['what', { what: ['dex', 'x'] }], ['what', { what: ['constructor'] }], ['chains', { chains: 'base' }], ['state', { state: 'toString' }], ['budget', { budget: '' }], ['timing', { timing: null }], ['contact', { contact: 'not an email' }], ['contact', { contact: 'a@b.co\r\nbcc: x@y.zz' }], ['contact', { contactKind: 'phone' }], ['contact', { consent: false }]]) {
      const r = await ask1(over)
      check(`brief: refused with its question (${step}, ${JSON.stringify(over).slice(0, 40)})`, r.status === 400 && r.data.step === step)
    }
    check('brief: a made-up form token is refused', (await pub('request', { ...BRIEF, form: 'aaaaaaaa.aaaaaaaaaaaaaaaa.' + 'a'.repeat(43) })).data.code === 'form_old')
    check('brief: a form post from another site (not JSON) is refused', (await pub('request', BRIEF, { 'content-type': 'text/plain' })).status === 415)
    desk.setBuildForTest({ now: () => clock })
    check('brief: sent within a blink is refused', (await ask1()).data.code === 'too_fast')
    setNow(MON)
    const before = (await board()).leads.length
    const filled = await ask1({ x9: 'https://ada.example', name: 'Password Manager' }), kept = (await board()).leads[0]
    check('brief: a filled hidden field loses no request: it is kept, marked, and the sender gets the normal answer', filled.status === 200 && /^[\w-]{12}\./.test(filled.data.r ?? '') && kept.name === 'Password Manager' && kept.flagged === true)
    const js = fs.readFileSync(new URL('../public/corp/build-with-us.js', import.meta.url), 'utf8')
    check('brief: no form field has a name a password manager fills', !/name="(website|url|company|address|phone)"/.test(js))
    await pub('forget', { r: filled.data.r }); setNow(MON)
    const form = await start()
    r1 = (await pub('request', { ...BRIEF, form })).data.r
    check('brief: saved, answered with a private token', /^[\w-]{12}\.[\w-]{43}$/.test(r1))
    check('brief: the same form sent twice is one request', (await pub('request', { ...BRIEF, form })).data.r === r1 && (await board()).leads.length === before + 1)
    await wait()
    const note = said.at(-1)
    check('alert: what, budget and when; never the name, the contact or the details', /New project request/.test(note) && /DEX or swap/.test(note) && /\$25k to \$50k/.test(note) && !/Ada|ada@|files\.example/.test(note) && note.includes('#projects'), note)
    const l = (await board()).leads[0]
    check('board: the brief as written', l.stage === 'new' && l.name === 'Ada Example' && l.contact === 'ada@example.com' && l.details.includes('\nhttps://files.example.com/spec') && l.what.length === 2)
  }
  {
    setNow(MON)
    const got = []
    for (let i = 0; i < 4; i++) got.push((await ask1({ contactKind: 'telegram', contact: `person_${i}` })).status)
    check('rate limit: three requests an hour from one address, then 429', got.join() === '200,200,200,429', got.join())
    setNow(MON)
    const same = []
    for (let i = 0; i < 4; i++) same.push((await ask1({ contact: 'flood@example.com' })).status)
    check('rate limit: one email address cannot be flooded', same.at(-1) === 429)
    setNow(MON)
    for (const b of (await board()).leads.filter((l) => l.contact !== 'ada@example.com')) await api(`/api/admin/build/lead/${b.id}/delete`, { ...owner, method: 'POST', body: {} })
    check('owner: deletes a request', (await board()).leads.length === 1)
  }

  /* ---- the private link */
  {
    const bad = `${r1.slice(0, -2)}${r1.slice(-2) === 'aa' ? 'bb' : 'aa'}`
    for (const act of ['mine', 'times', 'call', 'cancel', 'ics', 'forget']) check(`${act}: a wrong token opens nothing (404)`, (await pub(act, { r: bad })).status === 404 && (await pub(act, {})).status === 404)
    const m = await pub('mine', { r: r1 })
    check('mine: says what was asked, never who asked', m.status === 200 && !/Ada|ada@|example\.com\/spec/.test(m.text), m.text)
  }

  /* ---- booking */
  const tues = Date.parse('2027-02-02T18:00:00Z') // Tuesday 10:00 PST
  let r2
  {
    const t1 = await pub('times', { r: r1 })
    check('times: 24 h notice, open days only, the owner\'s hours', t1.data.times[0] === tues && t1.data.times.length > 20 && t1.data.times.every((x) => x % (HOUR / 2) === 0))
    check('book: a time that was never offered is refused', (await pub('call', { r: r1, start: tues + 60_000 })).status === 409 && (await pub('call', { r: r1, start: MON })).status === 409 && (await pub('call', { r: r1, start: 'x' })).status === 409)
    r2 = (await ask1({ contactKind: 'telegram', contact: 'someone_else' })).data.r
    const both = await Promise.all([pub('call', { r: r1, start: tues }), pub('call', { r: r2, start: tues })])
    check('book: two people, one time: one gets it, the other is told and shown what is left', both.map((x) => x.status).sort().join() === '200,409' && both.find((x) => x.status === 409).data.times.every((x) => x !== tues))
    if (both[0].status !== 200) { await pub('cancel', { r: r2 }); await pub('call', { r: r1, start: tues }) }
    let threw = false
    try { store.run("insert into calls (id, lead_id, start_at, end_at, set_at) values ('zzzzzzzzzzzz', ?, ?, ?, 0)", r2.split('.')[0], tues, tues + 1) } catch { threw = true }
    check('book: the database itself refuses a second call at one time', threw)
    const m = (await pub('mine', { r: r1 })).data
    check('book: the call shows with the meeting link', m.call.start === tues && m.call.end === tues + HOUR / 2 && m.call.link === SETTINGS.link)
    await wait()
    check('alert: the call time in Pacific, no name', /Tuesday, February 2 at 10:00 AM Pacific/.test(said.at(-1)) && !/Ada/.test(said.at(-1)), said.at(-1))
    const moved = await pub('call', { r: r1, start: tues + HOUR })
    check('move: same call, new time; the old time is free again', moved.data.call.start === tues + HOUR && (await pub('times', { r: r2 })).data.times.includes(tues))
    const f = await pub('ics', { r: r1 })
    check('calendar file: the move raised its number, CRLF lines, 75 octets at most', /SEQUENCE:1\r\n/.test(f.text) && /DTSTART:20270202T190000Z\r\n/.test(f.text) && f.text.split('\r\n').every((l) => Buffer.byteLength(l) <= 75) && !/[^\r]\n/.test(f.text) && !/ada@/.test(f.text))
    check('calendar file: never holds the private link', !/#r=/.test(f.text.replace(/\r\n /g, '')))
    check('owner: a request with a call ahead is not deleted before the call is cancelled', (await api(`/api/admin/build/lead/${r1.split('.')[0]}/delete`, { ...owner, method: 'POST', body: {} })).status === 409)
    check('owner: the call as a calendar file', /BEGIN:VEVENT/.test((await api(`/api/admin/build/calls.ics?id=${(await board()).leads.find((l) => l.call).call.id}`, owner)).text))
  }
  {
    await save({ ...SETTINGS, buffer: 30, perDay: 2, off: ['2027-02-03'] })
    const t2 = (await pub('times', { r: r2 })).data.times
    check('times: the pause around a call, and a day off', !t2.includes(tues + HOUR) && !t2.includes(tues + HOUR / 2) && t2.includes(tues) && !t2.some((x) => new Date(x).toISOString().startsWith('2027-02-03')))
    await save(SETTINGS)
  }

  /* ---- email: no key yet, then a key */
  {
    check('mail: without a key nothing is queued or sent', mails.length === 0 && store.all('select * from mails').length === 0)
    saveKey('RESEND_API_KEY', 're_xxxxxxxxxxxxxxxxxxxx')
    const r3 = (await ask1({ contact: 'bo@example.com', name: 'Bo <b>Example</b>' })).data.r
    await desk.sendDue()
    check('mail: the "we have it" email waits ten minutes', mails.length === 0)
    const b3 = await pub('call', { r: r3, start: tues })
    await desk.sendDue(); await wait()
    const m = mails.at(-1)
    check('mail: booked, with the calendar file, from our address, with a key that stops a double send', b3.status === 200 && mails.length === 1 && m.url === 'https://api.resend.com/emails' && m.to[0] === 'bo@example.com' && /@gullylabs\.xyz>$/.test(m.from) && m.attachments[0].filename.endsWith('.ics') && /^build-/.test(m.key))
    check('mail: holds no word the visitor typed', !/Bo |Example|swap page|files\.example/.test(m.subject + m.text))
    const cal = Buffer.from(m.attachments[0].content, 'base64').toString()
    check('mail: the calendar file is an invitation to that address', /METHOD:REQUEST/.test(cal) && cal.replace(/\r\n /g, '').includes('mailto:bo@example.com') && !/#r=/.test(cal.replace(/\r\n /g, '')))
    check('mail: the private link is after the #', /https:\/\/gullylabs\.xyz\/build-with-us#r=/.test(m.text))
    setNow(MON + 11 * 60_000); await desk.sendDue()
    check('mail: booked in time, so "we have it" is not sent', mails.length === 1)
    // reminder: booked 25 h ahead, so it comes one hour before
    setNow(tues - 2 * HOUR); desk.queueReminders(); await desk.sendDue()
    check('reminder: not two hours before', mails.length === 1)
    setNow(tues - 50 * 60_000); desk.queueReminders(); desk.queueReminders(); await desk.sendDue()
    check('reminder: once, in the last hour', mails.length === 2 && /^Reminder/.test(mails.at(-1).subject))
    setNow(MON + 20 * 60_000); mailStatus = 500
    await pub('call', { r: r3, start: tues + 2 * DAY }); await desk.sendDue(); await wait()
    const n = mails.length
    mailStatus = 200; setNow(MON + 30 * 60_000); await desk.sendDue()
    check('mail: a failed send is tried again with the same key', mails.length === n + 1 && mails.at(-1).key === mails.at(-2).key && /moved/.test(mails.at(-1).subject))
    mailStatus = 422
    await api(`/api/admin/build/lead/${r3.split('.')[0]}/cancel`, { ...owner, method: 'POST', body: {} }); await desk.sendDue(); await wait()
    check('mail: cancelled by us is a cancellation in the calendar', /METHOD:CANCEL/.test(Buffer.from(mails.at(-1).attachments[0].content, 'base64').toString()))
    check('mail: a refused email is said on the card', (await board()).leads.find((l) => l.id === r3.split('.')[0]).history.some((h) => h.kind === 'mail'))
    mailStatus = 200
    setNow(MON + 40 * 60_000)
    check('visitor: deletes the request and everything with it', (await pub('forget', { r: r3 })).status === 200 && (await pub('mine', { r: r3 })).status === 404 && !['leads', 'events', 'calls', 'mails'].some((x) => JSON.stringify(store.all(`select * from ${x}`)).includes(r3.split('.')[0])))
    const file = fs.readFileSync(path.join(tmp, 'build', 'requests.db'))
    check('deleted means gone from the file too', !file.includes('bo@example.com') && file.includes('ada@example.com'))
    if (posix) check('the file is readable by this process only', (fs.statSync(path.join(tmp, 'build', 'requests.db')).mode & 0o777) === 0o600)
  }

  /* ---- email limits: in the database, for every kind of mail */
  {
    await save({ ...SETTINGS, perDay: 20 })
    const T0 = MON + 2 * HOUR, victim = 'victim@example.com', to = (a) => mails.filter((m) => m.to[0] === a).length
    setNow(T0)
    const r = (await ask1({ contact: victim })).data.r
    const go = async (t, n) => {
      const got = []
      for (let i = 0; i < n; i++) {
        setNow(T0 + i * 1000) // also empties every limiter in memory, as a restart does
        got.push((await pub(i % 2 ? 'cancel' : 'call', { r: t, start: tues + DAY + (i % 4 ? HOUR : 0) })).status)
        await desk.sendDue(); await wait(5)
      }
      return got
    }
    const got = await go(r, 40)
    check('mail: booking and cancelling 40 times sends one address at most four, also after a restart', to(victim) <= 4 && to(victim) >= 2, `${to(victim)} sent`)
    check('book: the ninth change of a call in a day is refused', got.includes(429))
    check('page: does not promise an email that was not sent', (await pub('mine', { r })).data.mailed === false)
    check('board: an email held back by the limit is said on the card', (await board()).leads.find((l) => l.id === r.split('.')[0]).history.some((h) => h.kind === 'mail' && /limit/.test(h.text)))
    await pub('forget', { r })
    check('mail: after a deletion the count is kept without the address', !fs.readFileSync(path.join(tmp, 'build', 'requests.db')).includes(victim) && store.all('select * from mail_log').length >= 4)
    setNow(T0 + 2 * HOUR)
    const again = (await ask1({ contact: victim.toUpperCase() })).data.r
    await pub('call', { r: again, start: tues + DAY }); await desk.sendDue(); await wait()
    check('mail: a new request for the same address does not start the count again', to(victim) + to(victim.toUpperCase()) <= 4)
    await pub('forget', { r: again })
    // the same mailbox under other spellings
    const spelled = ['m.ary.example@gmail.com', 'maryexample+1@gmail.com', 'mary.example+two@googlemail.com', 'Mary.Example@gmail.com', 'm.a.r.y.example@gmail.com', 'maryexample+x.y@gmail.com']
    for (const [i, contact] of spelled.entries()) {
      setNow(T0 + 2.5 * HOUR + i * 1000)
      const r1b = (await ask1({ contact })).data.r
      await pub('call', { r: r1b, start: tues + DAY }); await desk.sendDue(); await wait(5)
      await pub('forget', { r: r1b })
    }
    const mary = spelled.reduce((n, a) => n + to(a), 0)
    check('mail: +tags and Gmail dots are one mailbox, with one limit', mary >= 1 && mary <= 4, `${mary} sent`)
    check('mail: two people are not one mailbox', desk.mailbox('a.b@example.com') !== desk.mailbox('ab@example.com') && desk.mailbox('a+x@Example.com') === 'a@example.com')
    setNow(T0 + 2.6 * HOUR)
    const tries = []
    for (let i = 0; i < 4; i++) { const r = await pub('request', { ...BRIEF, form: await start(), contact: `nia+${i}@example.com` }, { 'cf-connecting-ip': `10.9.9.${i}` }); tries.push(r.status); if (r.data.r) await pub('forget', { r: r.data.r }) }
    check('rate limit: a +tag is not a new address for requests either', tries.join() === '200,200,200,429', tries.join())
    // ours have their own places: a cancel by us still reaches somebody who used up the visitor's share
    setNow(T0 + 3 * HOUR)
    Object.assign(owner, await signIn()) // the admin session has run out by this clock
    const c = (await ask1({ contact: 'cy@example.com' })).data.r
    for (let i = 0; i < 4; i++) { await pub('call', { r: c, start: tues + 2 * DAY + (i % 2) * HOUR }); await desk.sendDue(); await wait(5) }
    const n = to('cy@example.com')
    await api(`/api/admin/build/lead/${c.split('.')[0]}/cancel`, { ...owner, method: 'POST', body: {} }); await desk.sendDue(); await wait()
    check('mail: a cancel by us is still told', to('cy@example.com') === n + 1 && /cancelled/.test(mails.at(-1).subject))
    await pub('forget', { r: c })
    // the daily total
    setNow(T0 + 4 * HOUR)
    for (let i = store.one('select count(*) n from mail_log').n; i < desk.MAIL_MAX.allDay[0]; i++) store.run("insert into mail_log (who, at) values (?, ?)", `x${i}`, clock)
    const d = (await ask1({ contact: 'dee@example.com' })).data.r
    await pub('call', { r: d, start: tues + DAY }); await desk.sendDue(); await wait()
    check('mail: the daily total holds for an address never seen, and the owner is told', to('dee@example.com') === 0 && desk.buildNeeds().some((x) => x.id === 'build-mail-limit'))
    await pub('forget', { r: d })
    store.run('delete from mail_log')
    const { RateLimit } = await import('../server/integrations-guard.mjs')
    const l = new RateLimit(1, HOUR)
    l.take('me', 1000)
    for (let i = 0; i < 4999; i++) l.take(`k${i}`, 1000)
    l.take('me', 2000); l.take('one more', 2000)
    check('limiter: more than 5,000 callers do not hand everybody a fresh limit', !l.take('k4000', 3000) && l.hits.size <= 5000)
    setNow(MON + 40 * 60_000); Object.assign(owner, await signIn()); await save(SETTINGS)
  }

  /* ---- one source for how long work takes, and no promise nobody keeps */
  {
    const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')
    const w = JSON.parse(read('server/data/page-content.json')).timelines, cat = read('src/terminal/catalog.ts')
    const page = await hostRequest(BASE, SITE, '/build-with-us')
    check('times: the page, /services and the services list say the same', [w.apps, w.payments, w.ai].every((x) => page.text.includes(x)) && ['apps', 'payments', 'ai'].every((k) => new RegExp(`key: '${k}',.*timeline: '${w[k]}'`).test(cat)) && read('src/content/services.ts').split("name: 'dApps & Frontends'")[1].split('description')[0].includes(`'${w.apps}'`))
    check('page: no promised answer time', !/working day/.test(page.text + read('public/corp/build-with-us.js')))
    check('deletion: the page and the privacy text say what backups keep', ['public/corp/build-with-us.js', 'src/pages/legal/Privacy.tsx'].every((f) => /[Cc]opies in backups go within about 8 days/.test(read(f))) && page.text.includes('opies in backups go within about 8 days') && !/Nothing of it is left/.test(read('public/corp/build-with-us.js')))
  }

  /* ---- switched off with requests kept: the promises hold, the rest is gone */
  {
    const gone = (await ask1({ contactKind: 'telegram', contact: 'leaves_now' })).data.r
    process.env.BUILD_WITH_US = ''
    const r = await Promise.all([...['mine', 'times', 'call', 'cancel', 'ics', 'request'].map((a) => pub(a, { r: gone })), hostRequest(BASE, SITE, '/api/build/start')])
    check('off, kept: every other address is 404', r.every((x) => x.status === 404), r.map((x) => x.status).join())
    const page = await hostRequest(BASE, SITE, '/build-with-us')
    check('off, kept: the private link still has its page, not for search engines and without the form', page.status === 200 && /noindex/.test(page.text) && /"closed":true/.test(page.text) && !/Seven short questions/.test(page.text))
    check('off, kept: the privacy page still knows', /build-with-us-kept/.test((await hostRequest(BASE, SITE, '/privacy')).text))
    check('off, kept: a wrong link deletes nothing', (await pub('forget', { r: gone.slice(0, -2) + 'zz' })).status === 404 && store.all('select id from leads').length === 3)
    check('off, kept: the private link deletes', (await pub('forget', { r: gone })).status === 200 && store.all('select id from leads').length === 2)
    process.env.BUILD_WITH_US = 'on'
  }

  /* ---- the board */
  {
    const id = r1.split('.')[0], post1 = (b) => api(`/api/admin/build/lead/${id}`, { ...owner, method: 'POST', body: b })
    check('board: an unknown column or date is refused', (await post1({ stage: 'maybe' })).status === 400 && (await post1({ nextAt: '2027-02-31' })).status === 400)
    await post1({ stage: 'talked', nextStep: '=HYPERLINK("http://x")', nextAt: '2027-02-05', note: 'Wants it by May' })
    const l = (await board()).leads.find((x) => x.id === id)
    check('board: column, next step and note are saved with their history', l.stage === 'talked' && l.nextAt === '2027-02-05' && ['note', 'stage', 'next', 'created'].every((k) => l.history.some((h) => h.kind === k)))
    const csv = await api('/api/admin/build/export.csv', owner)
    check('CSV: one line each, a formula is made harmless', csv.status === 200 && csv.text.includes('ada@example.com') && csv.text.includes("'=HYPERLINK") && /attachment/.test(csv.headers['content-disposition']))
    const over = await api('/api/admin/overview', owner)
    const rows = over.data?.needs?.filter((n) => n.id.startsWith('build-')) ?? []
    check('"Needs you": counts only', rows.length > 0 && !/ada|someone_else|example\.com/i.test(JSON.stringify(rows)), JSON.stringify(rows).slice(0, 300))
  }

  /* ---- Gully Command Center */
  {
    const K = crypto.randomBytes(32).toString('hex'), cc = (h) => hostRequest(BASE, SITE, '/api/cc/build', { headers: h ? { authorization: `Bearer ${h}` } : {} })
    check('feed: without a key set it does not exist', (await cc(K)).status === 404)
    saveKey('BUILD_CC_TOKEN', K)
    check('feed: no key or a wrong one is 401', (await cc()).status === 401 && (await cc(K.slice(1) + '0')).status === 401)
    const d = (await cc(K)).data
    const leaves = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? leaves(v, `${p}${k}.`) : [[p + k, v]]))
    check('feed: numbers only, besides its name, time and link', leaves(d).every(([k, v]) => ['schema', 'asOf', 'link'].includes(k) || Number.isInteger(v)) && d.requests.open === 2, JSON.stringify(d))
  }

  /* ---- deleted after a year */
  {
    setNow(MON + 364 * DAY); desk.purge()
    check('kept: 364 days after the last change', store.all('select id from leads').length === 2)
    setNow(MON + 366 * DAY + HOUR); process.env.BUILD_WITH_US = ''; desk.startBuild(); desk.stopBuild(); process.env.BUILD_WITH_US = 'on'
    check('deleted: a year after the last change, also while switched off', store.all('select id from leads').length === 0 && store.all('select * from events').length === 0)
  }

  /* ---- a full or broken disk */
  {
    setNow(MON)
    store.buildDb().exec('pragma query_only = on')
    const r = await ask1()
    store.buildDb().exec('pragma query_only = off')
    check('a request that cannot be saved says so', r.status === 503 && r.data.code === 'not_saved' && /team@gullylabs\.xyz/.test(r.data.error))
  }

  /* ---- summer time: the clock on the wall decides */
  {
    const s = { ...slots.DEFAULTS, hours: { ...slots.DEFAULTS.hours, sun: [60, 240], mon: [600, 660] }, minutes: 30, buffer: 0, notice: 1, ahead: 8, perDay: 20 }
    const la = (t) => new Date(t).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    const spring = slots.freeSlots(s, [], Date.parse('2027-03-13T20:00:00Z')).map(la)
    check('spring: 2 o\'clock does not exist that Sunday and is not offered', spring.slice(0, 4).join() === 'Sun 01:00,Sun 01:30,Sun 03:00,Sun 03:30', spring.slice(0, 5).join())
    check('spring: Monday 10:00 is 10:00', spring.includes('Mon 10:00'))
    const autumn = slots.freeSlots(s, [], Date.parse('2027-11-06T20:00:00Z'))
    check('autumn: no time twice', new Set(autumn).size === autumn.length && autumn.slice(0, 6).map(la).join() === 'Sun 01:00,Sun 01:30,Sun 02:00,Sun 02:30,Sun 03:00,Sun 03:30', autumn.slice(0, 7).map(la).join())
  }

  /* ---- the list of times is cheap: it runs on the one thread that serves every page */
  {
    const s = { ...slots.DEFAULTS, hours: Object.fromEntries(slots.DAYS.map((d) => [d, [0, 1440]])), minutes: 15, buffer: 0, notice: 1, ahead: 60, perDay: 20 }
    const ms = (f) => { const a = performance.now(); f(); return performance.now() - a }
    const first = ms(() => slots.freeSlots(s, [], MON)), again = Math.min(...[1, 2, 3].map(() => ms(() => slots.freeSlots(s, [], MON + 60_000))))
    check('times: the longest list an owner can set takes under 500 ms once and under 30 ms after that', first < 500 && again < 30, `${first.toFixed()} ms, then ${again.toFixed(1)} ms`)
    console.log(`times: ${first.toFixed()} ms, then ${again.toFixed(1)} ms`)
    const src = fs.readFileSync(new URL('../server/build-desk.mjs', import.meta.url), 'utf8'), locked = src.slice(src.indexOf(': tx(() => {', src.indexOf('function book(')), src.indexOf('return r.taken ? taken()'))
    check('book: the list is not worked out under the write lock', locked.length > 100 && !/openSlots|freeSlots|timesFor/.test(locked))
  }

  /* ---- the Resend check: reads, sends nothing */
  {
    const c = (status, body = {}) => runMailCheck('re_x', async () => new Response(JSON.stringify(body), { status }))
    check('key check: a full key and a send-only key are good, others are not', (await c(200)).ok && (await c(401, { name: 'restricted_api_key' })).ok && !(await c(401, { name: 'invalid_api_key' })).ok && (await runMailCheck('')).result === 'incomplete')
  }
  check('logs: no name, address or private token in any line', !logs.some((l) => /ada@|bo@example|Ada Example|flood@|someone_else/.test(l) || l.includes(r1)))
} finally {
  console.log = realLog
  console.error = realError
  store.closeBuildDb()
  mock.close()
  try { fs.rmSync(tmp, { recursive: true, force: true }) } catch { /* a leftover temp folder is harmless */ }
}

console.log(`\n${t.passed} passed, ${t.failed} failed`)
process.exit(t.failed ? 1 : 0)

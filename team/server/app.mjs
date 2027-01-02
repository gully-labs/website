// Gully Labs team portal (team.gullylabs.xyz): the HTTP side. No dependencies.
// Internal surface: every answer carries X-Robots-Tag noindex and robots.txt disallows everything.
// Public without a session: /healthz, /robots.txt, /signin + its static files, /apply and GET /api/public/join (counts
// and settings only, join.mjs), /auth/*, /r/<code>/<product> (a member's
// tracked link) and POST /api/events/signup (a product's server, with that product's key). Everything else needs a
// session; every write needs the session's CSRF token.
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as core from './core.mjs'
import { Fail } from './core.mjs'
import { all, getSettings, migrateSlugs, one, openDb } from './db.mjs'
import { baseBlockNumber, readSafe, safeUsdcTransfers, usdcBalance } from './chain.mjs'
import * as pay from './pay.mjs'
import * as fixed from './fixedpay.mjs'
import * as payrun from './payrun.mjs'
import * as refs from './referrals.mjs'
import { inviteMail, mailConfigured, receiptMail, saveMailKey, sendMail, setMailDataDir } from './mail.mjs'
import { OridenLogin, oidcConfig, TX_COOKIE } from './oidc.mjs'
import { productById, publicProducts, SLUG_RENAMES } from './products.mjs'
import { liveFetch } from './public-fetch.mjs'
import { CHAIN_TEMPLATES, chainsFor, isChainTemplate } from './onchain.mjs'
import { labsLinks, labsSafes } from './registry.mjs'
import * as lst from './listings.mjs'
import * as articles from './articles.mjs'
import { MAX_PROOF_BYTES, PROOF_TYPES, proofPath, scanProof, storeProof } from './proof.mjs'
import { createStatsCache, isInternalRequest } from './stats.mjs'
import * as vf from './verify.mjs'
import { createLibrary } from './library.mjs'
import { qrSvg } from './qr.mjs'
import * as claims from './claims.mjs'
import * as prices from './prices.mjs'
import * as readback from './readback.mjs'
import * as tg from './telegram.mjs'
import * as tgs from './tgsession.mjs'
import * as tgg from './tggroup.mjs'
import * as tgbot from './tgbot.mjs'
import * as questions from './questions.mjs'
import { createChat } from './chat-http.mjs'
import * as chatRules from './chat.mjs'
import * as apply from './apply.mjs'
import * as applybot from './applybot.mjs'
import { createGo, GO_COOKIE } from './go-http.mjs'
import * as golink from './golink.mjs'
import * as cards from './tgcards.mjs'
import { createJoin, renderJoin, renderSignin } from './join.mjs'
import * as routines from './routines.mjs'
import * as backlog from './backlog.mjs'
import { guideOf, guides, practiceTask } from './guides.mjs'
import * as learn from './learn.mjs'
import { teamInternal, teamSummary } from './cc.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const pick = (...c) => c.find((p) => p && fs.existsSync(p))
const SESSION_COOKIE = '__Host-team'
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', woff2: 'font/woff2', json: 'application/json', txt: 'text/plain; charset=utf-8', mp4: 'video/mp4', gif: 'image/gif', ico: 'image/x-icon' }
/** On-chain task types for the task form: label, product, what counts as proof and the chains each runs on now. */
const chainTaskTypes = () =>
  Object.entries(CHAIN_TEMPLATES).map(([template, c]) => {
    const p = productById(c.product)
    return { template, label: c.label, product: p?.id ?? c.product, productName: p?.name ?? c.product, proof: c.proof, chains: chainsFor(template), open: chainsFor(template).length > 0 }
  })
const PAGE = /^\/(messages|announcements|group|learn|tasks|applications|routines|listings|articles|posts|share|brand|week|pay|points|claims|seo|me|people|payouts|accounting|settings|audit|terms)?(\/[a-z0-9-]+)?\/?$/
const NEXT_COOKIE = 'team_next'
const REF_COOKIE = '__Host-team_ref' // whose link brought this visitor to Apply (referrals.mjs)
const APPLY_COOKIE = '__Host-team_apply'
const NEXTS = new Set(['/tg', '/go'])
const AS_COOKIE = '__Host-team_as'
/** Where a sign-in may lead back to: the bot's two pages, or a page of the portal. Never a free address. */
const nextPage = (x) => (typeof x === 'string' && (NEXTS.has(x) || (/^\/[a-z]/.test(x) && PAGE.test(x))) ? x : null)

// One row is read for whoever holds its task (needListing checked it first); the whole list stays with the roles that open Listings.
const rowReader = (me) => (core.AREAS.listings.includes(me.role) ? me : { ...me, role: 'staff' })

export function createApp(env = process.env, { db, now = Date.now, fetchImpl = liveFetch, lookup } = {}) {
  const prod = env.NODE_ENV === 'production'
  const devLogin = env.TEAM_DEV_LOGIN === '1'
  if (prod && devLogin) throw new Error('TEAM_DEV_LOGIN must never be set in production')
  const DATA = env.DATA_DIR || '.data'
  db ??= openDb(path.join(DATA, 'team.sqlite'))
  const BASE = String(env.TEAM_BASE_URL || 'https://team.gullylabs.xyz').replace(/\/+$/, '')
  const WEB = pick(env.TEAM_WEB_DIR, path.join(here, 'web'), path.join(here, '../web'))
  const MARKS = pick(env.TEAM_MARKS_DIR, path.join(WEB, 'brand/marks'), path.join(here, '../../public/corp/marks'))
  const FONTS = pick(env.TEAM_FONTS_DIR, path.join(WEB, 'fonts'), path.join(here, '../../public/corp/fonts'))
  const OWL = pick(env.TEAM_OWL_DIR, path.join(WEB, 'brand/owl'), path.join(here, '../../public/brand/kit/owl'))
  const SIGNIN = pick(env.TEAM_SIGNIN_DIR, path.join(WEB, 'brand/oriden'), path.join(here, '../../public/brand/oriden'))
  const PROOFS = path.join(DATA, 'proofs')
  setMailDataDir(DATA)
  const KIT = path.join(DATA, 'kit')
  const otherSafes = JSON.parse(fs.readFileSync(pick(path.join(here, 'data/other-safes.json'), path.join(here, '../data/other-safes.json')), 'utf8')).safes.map((s) => s.address)
  const cfg = oidcConfig(env)
  const login = new OridenLogin(cfg, { fetchImpl, now })
  // Team claims (GullyLabsTeamClaims): the config is read once; unset contract = "not connected" on the Claim page.
  const claimsCfg = claims.claimsConfig(env)
  const claimsReader = () => claims.chainReader(claimsCfg, fetchImpl)
  const asFail = async (fn) => {
    try {
      return await fn()
    } catch (e) {
      throw e instanceof Fail || !e.code ? e : new Fail(e.code === 'forbidden' ? 403 : 400, e.code, e.message)
    }
  }
  const internalStats = createStatsCache(db, now)
  core.ensureOwner(db, now(), { sub: env.TEAM_OWNER_SUB, email: env.TEAM_OWNER_EMAIL || 'owner@gullylabs.xyz' })
  // retired link slugs (gullypay, gullyrpc) move to the current ones with their click history
  migrateSlugs(db, SLUG_RENAMES, now())
  const markJobs = new Set()
  const library = createLibrary(pick(env.TEAM_LIBRARY_DIR, '/library', path.join(DATA, 'library')))
  const verifyTask = (id) => vf.verifySubmitted(db, now(), id, { award: core.award, audit: core.audit, fetchImpl, lookup, env })
  const dueChecks = () => vf.runDueChecks(db, now(), { award: core.award, audit: core.audit, fetchImpl, lookup, env })
  const tgToken = () => tg.botToken(DATA, env)
  const TG_PHOTO = pick(env.TEAM_TG_PHOTO, path.join(here, '../../public/brand/telegram/avatar-640.png'))
  const groupSweep = () => tgg.sweep(db, now(), tgToken(), { fetchImpl }).catch((e) => (console.error('[team] telegram group', e.message), null))
  // Open sign-up (apply.mjs). X keys come from Settings (write-only file) or the box .env; without them Connect X says
  // "Opens soon". With the test sign-in on (never in production) X is the stand-in from scripts/fixture-x.mjs.
  let fakeX = null
  const loadFakeX = async () => (fakeX ??= (await import('../scripts/fixture-x.mjs')).createFakeX({ now }))
  const xFetch = devLogin ? async (...a) => (await loadFakeX()).fetchImpl(...a) : fetchImpl
  const xl = new apply.XLogin({ keys: () => apply.xKeys(DATA, env), fetchImpl: xFetch, now, urls: devLogin ? { authorize: `${BASE}/auth/dev/x-authorize` } : {} })
  const notices = new Map() // application id -> the sentence its next page load shows once (why X could not be linked)
  const connections = () => ({ oriden: cfg.enabled && !!cfg.clientId, tendra: false, base: !!env.TEAM_BASE_RPC, resend: mailConfigured(), telegram: !!tgToken(), x: xl.configured })
  const REG = labsSafes(env.TEAM_REGISTRY_FILE)
  // Listings: the catalog is seeded for every live product it fits (never an empty page); checks run on a timer.
  lst.seedCatalog(db, now())
  // Routines: the starter set is added once (never over the owner's edits), then today's tasks are made if missing.
  routines.seedStarter(db, now())
  const routineTick = () => routines.tick(db, now())
  routineTick()
  const checkListings = (ids) => lst.runChecks(db, now(), { ids, award: core.award, audit: core.audit, fetchImpl, lookup })
  const readGates = () => lst.readGates(db, now(), { fetchImpl, lookup })
  const articleSweep = () => articles.sweep(db, now(), library)
  const articleTick = async () => {
    await articles.readBlogs(db, now(), { fetchImpl, lookup })
    articleSweep()
    await articles.recheck(db, now(), library, { fetchImpl, lookup })
  }
  // Live checks for Settings, at most once a minute: Oriden answers its discovery document, Base answers its block
  // number on the Base chain id, the email key is set. Each carries the time it was read.
  let liveCache = null
  async function liveChecks(force = false) {
    if (!force && liveCache && now() - liveCache.at < 60_000) return liveCache.checks
    const at = now()
    const timed = (pr) => Promise.race([pr, new Promise((_, no) => setTimeout(() => no(new Error('timeout')), 4000))])
    const oriden = !(cfg.enabled && cfg.clientId)
      ? { ok: false, at, why: 'Sign-in is not set up' }
      : await timed(fetchImpl(`${cfg.issuer}/.well-known/openid-configuration`)).then((r) => (r.ok ? { ok: true, at, note: new URL(cfg.issuer).host } : { ok: false, at, why: `Answered ${r.status}` }), () => ({ ok: false, at, why: 'Did not answer' }))
    const base = !env.TEAM_BASE_RPC
      ? { ok: false, at, why: 'No Base connection on the server' }
      : await timed(baseBlockNumber({ rpcUrl: env.TEAM_BASE_RPC, fetchImpl })).then((b) => ({ ok: true, at, note: `Block ${b.toLocaleString('en-US')}` }), (e) => ({ ok: false, at, why: e.why ?? 'Did not answer' }))
    const resend = mailConfigured() ? { ok: true, at, note: 'Key set' } : { ok: false, at, why: 'No key, so no emails are sent' }
    // the bot answers getMe with its own name (a read; nothing is sent)
    const tok = tgToken()
    const telegram = !tok
      ? { ok: false, at, why: 'No bot token, so no alerts are sent' }
      : await timed(fetchImpl(`https://api.telegram.org/bot${tok}/getMe`).then((r) => r.json())).then((j) => (j.ok ? { ok: true, at, note: `@${j.result.username}` } : { ok: false, at, why: 'Telegram refused the token' }), () => ({ ok: false, at, why: 'Telegram did not answer' }))
    const x = xl.configured ? { ok: true, at, note: 'Keys set' } : { ok: false, at, why: 'No keys, so Connect X says "Opens soon"' }
    liveCache = { at, checks: { oriden, base, resend, telegram, x } }
    return liveCache.checks
  }
  // The Marketing Safe from the registry, read on Base: code, owners (must include the Master Safe) and threshold.
  let safeCache = null
  async function safeCheck(address, force = false) {
    if (!address) return null
    if (!force && safeCache && safeCache.address === address && now() - safeCache.at < 60_000) return safeCache.out
    const r = await readSafe({ address, rpcUrl: env.TEAM_BASE_RPC, fetchImpl }).catch(() => ({ ok: false }))
    const master = REG.master?.toLowerCase()
    const out = { ...r, address, at: now(), master: REG.master, ownedByMaster: !!(r.ok && master && r.ownerList?.includes(master)) }
    out.verified = !!(r.ok && r.code && r.threshold >= 1 && (master ? out.ownedByMaster : r.owners > 0))
    safeCache = { address, at: now(), out }
    return out
  }
  const hits = new Map() // bucket|key -> [timestamps]: each limit counts only its own requests

  const send = (res, status, body, headers = {}) => {
    res.writeHead(status, { 'Cache-Control': 'no-store', ...headers })
    res.end(body)
  }
  const json = (res, status, body) => send(res, status, JSON.stringify(body, res.noMail), { 'Content-Type': 'application/json' })
  const cookies = (req) => Object.fromEntries(String(req.headers.cookie ?? '').split(';').map((c) => c.trim().split('=')).filter((p) => p[0]).map(([k, ...v]) => [k, v.join('=')]))
  const ipOf = (req) => String(req.headers['cf-connecting-ip'] ?? req.headers['x-forwarded-for']?.split(',')[0] ?? req.socket?.remoteAddress ?? '').trim()
  const deviceOf = (req) => `${req.headers['user-agent'] ?? ''}|${req.headers['accept-language'] ?? ''}`
  // `bucket` names the limit, `key` who it counts (the address unless given): limits never share a counter.
  const limited = (req, max, bucket, key = ipOf(req), windowMs = 60_000) => {
    const k = `${bucket}|${key}`
    const t = now()
    const l = (hits.get(k) ?? []).filter((x) => x > t - windowMs)
    l.push(t)
    hits.set(k, l)
    if (hits.size > 20_000) hits.clear()
    return l.length > max
  }
  const readBody = (req, max) =>
    new Promise((resolve) => {
      const chunks = []
      let n = 0
      req.on('data', (c) => {
        n += c.length
        if (n > max) {
          resolve(undefined)
          req.destroy()
        } else chunks.push(c)
      })
      req.on('end', () => {
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || 'null'))
        } catch {
          resolve(null)
        }
      })
      req.on('error', () => resolve(null))
    })
  const readRaw = (req, max) =>
    new Promise((resolve) => {
      const chunks = []
      let n = 0
      req.on('data', (c) => {
        n += c.length
        if (n > max) {
          resolve(null)
          req.destroy()
        } else chunks.push(c)
      })
      req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
      req.on('error', () => resolve(null))
    })
  // `req` given: the file is checked with the server on every use (no-cache + ETag, a 304 when unchanged), so a release
  // never meets an older copy of one of the portal's own scripts or styles in a browser.
  function file(res, dir, rel, cache = 'public, max-age=300', req = null) {
    const full = path.normalize(path.join(dir, rel))
    if (!dir || !full.startsWith(path.normalize(dir) + path.sep) || !fs.existsSync(full) || !fs.statSync(full).isFile()) return send(res, 404, 'Not found', { 'Content-Type': TYPES.txt })
    const type = TYPES[path.extname(full).slice(1).toLowerCase()] ?? 'application/octet-stream'
    if (req) {
      const st = fs.statSync(full)
      const etag = `"${st.size.toString(36)}-${Math.round(st.mtimeMs).toString(36)}"`
      if (req.headers['if-none-match'] === etag) return res.writeHead(304, { ETag: etag, 'Cache-Control': 'no-cache' }).end()
      res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache', ETag: etag })
      return fs.createReadStream(full).pipe(res)
    }
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': cache })
    fs.createReadStream(full).pipe(res)
  }
  const sessionCookie = (token, maxAge) => `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`
  // Cookies of the apply flow. With the test sign-in (plain http, never production) the __Host- prefix and Secure go.
  const ckName = (n) => (devLogin ? n.replace('__Host-', '') : n)
  const ck = (n, v, maxAge) => `${ckName(n)}=${v}; Path=/; HttpOnly; ${devLogin ? '' : 'Secure; '}SameSite=Lax; Max-Age=${maxAge}`
  const memberCookie = (token) => (devLogin ? sessionCookie(token, 12 * 3600).replace('__Host-team', devCookie).replace(' Secure;', '') : sessionCookie(token, 12 * 3600))
  const applyView = (a) => apply.view(db, now(), a, { xOn: xl.configured, autoOn: !!xl.tokenFor(a.id) && apply.budgetFor(db, now(), apply.RULES.timelinePosts * apply.RULES.postReadMicros), env })
  const areasFor = (m) => ({ ...Object.fromEntries(Object.keys(core.AREAS).map((a) => [a, core.canOpen(m, a)])), manage: m.role === 'owner' || m.role === 'lead' })

  // The bot side of Apply and "link my account" (tgbot.mjs, golink.mjs)
  const botOpt = () => ({ base: BASE, link: tg.link, xl, env, xFetch, mail: (...m) => sendMail(...m) })
  const botCall = () => tgg.botApi(tgToken(), fetchImpl, tgbot.METHODS)
  const pushApply = (applicationId, note = null) => tgToken() ? tgbot.pushApply(db, now(), botCall(), applicationId, botOpt(), note).catch((e) => console.error('[team] telegram apply', e.message)) : null
  const goCk = (req) => cookies(req)[ckName(GO_COOKIE)]
  const goHttp = createGo({ db, base: BASE, json, limited, readBody, ck, read: goCk, notices, page: (res) => file(res, WEB, 'go.html', 'no-store') })

  const chat = createChat({ db, now, limited, json, bot: () => !!tgToken(), onNews: (n) => void tgg.postNews(db, now(), n) })
  const join = createJoin(db, { now, fetchImpl, url: env.TEAM_BOARD_URL || undefined })

  async function handle(req, res) {
    const url = new URL(req.url, 'http://x')
    const p = url.pathname
    const t = now()
    res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains')
    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self' https://gullyid.xyz https://oriden.xyz https://x.com")

    if (p === '/healthz') return json(res, 200, { ok: true })
    /* Business feed for the owner's Command Center (stats.mjs): docker network only, a bare 404 through the edge. */
    if (p === '/internal/stats' || p === '/internal/team') {
      if (req.method !== 'GET' || !isInternalRequest(req)) return send(res, 404, '', { 'Content-Length': '0' })
      try {
        return json(res, 200, p === '/internal/team' ? teamInternal(db, now()) : internalStats())
      } catch (e) {
        console.error('[team] internal stats', e.message)
        return json(res, 503, { error: 'stats not read' })
      }
    }
    /* Updates the hub hands over for the team group (tggroup.mjs): docker network only, signed with a key from the bot token. */
    if (p === '/internal/tg/update') {
      if (req.method !== 'POST' || !isInternalRequest(req)) return send(res, 404, '', { 'Content-Length': '0' })
      const raw = await readRaw(req, 64_000)
      if (raw == null || !tgg.checkForward(tgToken(), req.headers['x-gully-ts'], raw, req.headers['x-gully-sig'], now())) return send(res, 404, '', { 'Content-Length': '0' })
      let u = null
      try {
        u = JSON.parse(raw)
      } catch {
        return json(res, 400, { handled: false })
      }
      // the team's screens (tgbot.mjs): said to be taken at once, answered right after, so the hub never waits
      // only "is a question waiting for this person's words?": the hub asks with the id, and passes words on only after a yes
      if (u?.apply_check) return json(res, 200, { handled: applybot.waitsForText(db, now(), String(u.apply_check.id)) })
      const w = tgbot.wants(db, u, now())
      if (w) {
        json(res, 200, { handled: true, team: tgbot.onTeam(db, w.user.id) })
        return void tgbot.handle(db, now(), botCall(), w, botOpt()).catch((e) => console.error('[team] telegram menu', e.message))
      }
      try {
        const out = await tgg.handleUpdate(db, now(), tgToken(), u, { fetchImpl })
        json(res, 200, { handled: out.handled })
        // a command or a Close press in the team group: answered there, after the hub has its answer
        if (out.after) out.after().catch((e) => console.error('[team] telegram group card', e.message))
        return
      } catch (e) {
        console.error('[team] telegram group update', e.message)
        return json(res, 200, { handled: false })
      }
    }
    if (p === '/robots.txt') return send(res, 200, 'User-agent: *\nDisallow: /\n', { 'Content-Type': TYPES.txt })

    /* a member's tracked link: count the click, forward to the product */
    const r = /^\/r\/([a-z0-9]{4,16})\/([a-z0-9-]{2,40})\/?$/.exec(p)
    if (r && (req.method === 'GET' || req.method === 'HEAD')) {
      if (limited(req, 60, 'click')) return send(res, 429, 'Too many requests', { 'Content-Type': TYPES.txt })
      // a retired slug answers 301 to the current one (the click is counted there, once)
      if (SLUG_RENAMES[r[2]]) return send(res, 301, '', { Location: `/r/${r[1]}/${SLUG_RENAMES[r[2]]}${url.search}`, 'Cache-Control': 'public, max-age=86400' })
      if (r[2] === 'team') {
        // a teammate's referral link: remembered for the application, and the first link opened stays the one that counts
        const code = cookies(req)[ckName(REF_COOKIE)] || req.method === 'HEAD' ? null : refs.linkCode(db, r[1])
        return send(res, 302, '', { Location: '/apply', ...(code ? { 'Set-Cookie': ck(REF_COOKIE, code, refs.COOKIE_DAYS * 86_400) } : {}) })
      }
      const to = core.recordClick(db, t, { code: r[1], productId: r[2], ip: ipOf(req), device: deviceOf(req) })
      return send(res, 302, '', { Location: to ?? 'https://gullylabs.xyz/' })
    }

    /* a product's server reports a sign-up that came in with ?ref=<code> */
    if (p === '/api/events/signup' && req.method === 'POST') {
      if (limited(req, 600, 'event')) return json(res, 429, { code: 'slow_down', message: 'Too many requests.' })
      const productId = core.productForEventKey(db, String(req.headers['x-team-event-key'] ?? ''))
      if (!productId) return json(res, 401, { code: 'bad_key', message: 'Unknown event key.' })
      const body = await readBody(req, 10_000)
      if (!body) return json(res, 400, { code: 'bad_body', message: 'Send JSON: { ref, account, email?, ip?, device?, firstAction? }.' })
      return json(res, 200, refs.reportSignup(db, t, productId, body))
    }

    /* Command Center: read-only payout runs and accounting, with its own token (TEAM_CC_TOKEN). No money logic there. */
    if (p.startsWith('/api/cc/')) {
      if (req.method !== 'GET') return json(res, 405, { code: 'method', message: 'Read only.' })
      if (!ccAllowed(req)) return json(res, 401, { code: 'bad_token', message: 'Unknown token.' })
      const q = Object.fromEntries(url.searchParams)
      const rf = /^\/api\/cc\/runs\/(\d+)\/safe\.json$/.exec(p)
      if (rf) return sendRunFile(res, rf[1])
      const rd = /^\/api\/cc\/runs\/(\d+)$/.exec(p)
      if (rd) return json(res, 200, await runWithSummary(rd[1]))
      if (p === '/api/cc/applications') return json(res, 200, { counts: apply.counts(db), waiting: apply.waitingList(db, BASE), ...apply.openState(db, { mail: mailConfigured() }), link: `${BASE}/applications` })
      if (p === '/api/cc/summary') return json(res, 200, teamSummary(db, t, BASE))
      if (p === '/api/cc/runs') return json(res, 200, { runs: pay.listRuns(db).map(ccRun), settings: payoutState() })
      if (p === '/api/cc/accounting') return json(res, 200, { ...pay.ledger(db, { year: q.year, month: q.month }), reconcile: pay.reconcile(db) })
      if (p === '/api/cc/accounting.csv') return sendCsv(res, q)
      if (p === '/api/cc/register') return json(res, 200, pay.register(db, now()).map(({ email, ...r }) => r))
      return json(res, 404, { code: 'not_found', message: 'Not found.' })
    }

    /* sign-in */
    if (p === '/auth/start') {
      if (!cfg.enabled) return send(res, 302, '', { Location: '/signin?e=off' })
      const s = login.start(`${BASE}/auth/gully/callback`)
      // "Join with an invite" says so (?as=team): an account with no invite is then told that, not sent to the ambassador form
      const team = url.searchParams.get('as') === 'team'
      const nx = nextPage(url.searchParams.get('next'))
      const ck = [`${TX_COOKIE}=${s.tx}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=600`, `${AS_COOKIE}=${team ? 'team' : ''}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${team ? 600 : 0}`, ...(nx ? [`${NEXT_COOKIE}=${encodeURIComponent(nx)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=600`] : [])]
      return send(res, 302, '', { Location: s.location, 'Set-Cookie': ck })
    }
    if (p === '/auth/gully/callback') {
      const out = await login.finish(url.searchParams, cookies(req)[TX_COOKIE])
      // another sign-in of this browser that still runs stays (a newer tab, or a made-up callback)
      const clear = login.open.holds(cookies(req)[TX_COOKIE]) ? [] : [`${TX_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`]
      if (!out.ok) return send(res, 302, '', { Location: `/signin?e=${out.code}`, 'Set-Cookie': clear })
      // The owner is the fixed Oriden account; everyone else needs an invite for their verified email.
      const m = core.memberForSignIn(db, t, { sub: out.sub, email: out.email, emailVerified: !!out.email, name: out.name })
      if (!m) {
        // Not on the team. An account that was removed stays out; anyone else lands on Apply (owner 2026-12-21), with
        // an applicant session that opens the apply page and nothing else.
        const was = one(db, 'select status from members where sub = ?', out.sub)
        // came from the bot (golink.mjs): every answer is shown on that page, which knows the way back to the chat
        const g = decodeURIComponent(cookies(req)[NEXT_COOKIE] ?? '') === '/go' ? goHttp.pass(req, t) : null
        if (was || getSettings(db).apply_open !== 1) {
          core.audit(db, t, null, 'signin.refused', null, { sub: core.tag(out.sub).slice(0, 12) })
          return send(res, 302, '', { Location: g ? `/go?e=${was ? 'removed' : 'closed'}` : `/signin?e=${was ? 'removed' : 'not_invited'}`, 'Set-Cookie': clear })
        }
        const invited = cookies(req)[AS_COOKIE] === 'team' && !one(db, 'select 1 from applications where sub = ?', out.sub)
        if (invited) return send(res, 302, '', { Location: g ? '/go?e=no_invite' : '/signin?e=no_invite', 'Set-Cookie': clear })
        const first = !one(db, 'select 1 from applications where sub = ?', out.sub)
        const a = apply.forSignIn(db, t, { sub: out.sub, email: out.email, name: out.name, ip: ipOf(req), device: deviceOf(req) })
        // whose link: the one opened in this browser, else the one this person opened in the bot (?start=ref-<code>)
        if (first) refs.recordApplicant(db, t, a.id, cookies(req)[ckName(REF_COOKIE)] || (g && applybot.refOf(db, t, g.tg_user_id)))
        const as = apply.createSession(db, t, a.id)
        return send(res, 302, '', { Location: g ? '/go' : '/apply', 'Set-Cookie': [...clear, ck(APPLY_COOKIE, as.token, 12 * 3600), `${NEXT_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`] })
      }
      if (out.wallet) core.setVerifiedWallet(db, t, m.id, out.wallet)
      db.prepare('update members set last_ip_hash = ?, last_device_hash = ? where id = ?').run(core.tag(ipOf(req)), core.tag(deviceOf(req)), m.id)
      const s = core.createSession(db, t, m.id)
      // back to the Telegram Mini App when the sign-in started there (only listed pages, never a free URL)
      const nx = nextPage(decodeURIComponent(cookies(req)[NEXT_COOKIE] ?? ''))
      return send(res, 302, '', { Location: nx ?? '/', 'Set-Cookie': [...clear, sessionCookie(s.token, 12 * 3600), `${NEXT_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`] })
    }
    if (p === '/auth/dev' && devLogin) {
      // Local design shots and browser tests only. createApp refuses to start with this switch in production.
      const m = one(db, "select * from members where email = ? and status != 'removed'", String(url.searchParams.get('as') ?? '').toLowerCase())
      if (!m) return send(res, 404, 'No such member', { 'Content-Type': TYPES.txt })
      if (m.status === 'invited') db.prepare("update members set status = 'active', sub = ?, joined_at = ? where id = ?").run(`dev-${m.id}`, t, m.id)
      const s = core.createSession(db, t, m.id)
      return send(res, 302, '', { Location: url.searchParams.get('to') || '/', 'Set-Cookie': sessionCookie(s.token, 12 * 3600).replace('__Host-team', devCookie).replace(' Secure;', '') })
    }

    if (devLogin && p === '/auth/dev/apply') {
      // Test sign-in as a NON-member: what Oriden would hand back for an account that is not on the team.
      const sub = String(url.searchParams.get('sub') ?? '').slice(0, 64)
      if (!/^[a-z0-9-]{3,64}$/.test(sub) || one(db, 'select 1 from members where sub = ?', sub)) return send(res, 404, 'No such applicant', { 'Content-Type': TYPES.txt })
      const a = apply.forSignIn(db, t, { sub, email: url.searchParams.get('email') || null, name: url.searchParams.get('name') || '', ip: url.searchParams.get('ip') || ipOf(req), device: deviceOf(req) })
      if (!one(db, 'select 1 from referrals where application_id = ?', a.id)) refs.recordApplicant(db, t, a.id, cookies(req)[ckName(REF_COOKIE)])
      const as = apply.createSession(db, t, a.id)
      return send(res, 302, '', { Location: url.searchParams.get('to') === '/go' ? '/go' : '/apply', 'Set-Cookie': [ck(APPLY_COOKIE, as.token, 12 * 3600), `${devCookie}=; Path=/; Max-Age=0`] })
    }
    if (devLogin && p === '/auth/dev/x-authorize') {
      // The stand-in for X's consent page: answers at once. ?dev=ok-<handle> | new-<handle> | small-<handle> | deny
      const back = new URL(String(url.searchParams.get('redirect_uri')))
      const dev = url.searchParams.get('dev') || 'ok-tester'
      back.searchParams.set('state', url.searchParams.get('state') ?? '')
      if (dev === 'deny') back.searchParams.set('error', 'access_denied')
      else back.searchParams.set('code', dev)
      return send(res, 302, '', { Location: `${back.pathname}${back.search}` })
    }
    if (devLogin && p === '/auth/dev/x-post') {
      const made = (await loadFakeX()).post(String(url.searchParams.get('u') ?? ''), String(url.searchParams.get('text') ?? ''))
      return json(res, 200, made)
    }
    // Any other /auth/ path (the test sign-in when it is off, typos) is a plain 404, never the sign-in redirect.
    if (p.startsWith('/auth/') && p !== '/auth/signout') return send(res, 404, 'Not found', { 'Content-Type': TYPES.txt })
    const token = cookies(req)[SESSION_COOKIE] ?? (devLogin ? cookies(req)[devCookie] : undefined)
    // the live stream and its slower stand-in are asked for by the page itself: they never extend a session
    const sess = core.sessionMember(db, t, token, { touch: p !== '/api/chat/stream' && p !== '/api/chat/changes' })

    if (p === '/auth/signout' && req.method === 'POST') {
      if (sess && req.headers['x-csrf'] === sess.csrf) (core.endSession(db, token), chat.sweep())
      return send(res, 204, '', { 'Set-Cookie': sessionCookie('', 0) })
    }

    /* static files that the sign-in page needs too */
    if (req.method === 'GET' || req.method === 'HEAD') {
      if (p === '/signin') {
        if (sess) return send(res, 302, '', { Location: '/' })
        // The board of open jobs on it is the public join answer (the jobs page's own source). Not read = the page says "Not connected".
        const d = await join().catch(() => null)
        return send(res, 200, req.method === 'HEAD' ? '' : renderSignin(d, { mail: mailConfigured() }), { 'Content-Type': TYPES.html })
      }
      if (p === '/tg' || p === '/tg/') return file(res, WEB, 'tg.html', 'no-store')
      if (p.startsWith('/brand/marks/')) return file(res, MARKS, p.slice('/brand/marks/'.length), 'public, max-age=86400')
      if (p.startsWith('/brand/owl/')) return file(res, OWL, p.slice('/brand/owl/'.length), 'public, max-age=86400')
      if (p.startsWith('/brand/oriden/')) return file(res, SIGNIN, p.slice('/brand/oriden/'.length), 'public, max-age=86400')
      if (p.startsWith('/fonts/')) return file(res, FONTS, p.slice('/fonts/'.length), 'public, max-age=31536000, immutable')
      if (/^\/(app\.css|app\.js|boot\.js|signin\.js|signin\.css|pub\.js|board\.js|join\.js|join\.css|apply\.js|apply\.css|kit\.js|chat\.js|chat\.css|pay\.js|refer\.js|articles\.js|pay\.css|secrets\.js|tg\.js|tg\.css|tgbridge\.js|go\.js|go\.css|gowallet\.js|terms\.html|favicon\.svg)$/.test(p)) return file(res, WEB, p.slice(1), '', req)
      if (p.startsWith('/vendor/')) return file(res, WEB, p.slice(1))
      if (/^\/learn\/[a-z0-9-]+\.webp$/.test(p)) return file(res, WEB, p.slice(1), 'public, max-age=3600')
      if (p.startsWith('/gully-shell/')) return file(res, WEB, p.slice(1), 'public, max-age=3600')
    }

    /* what the public apply page and the gullylabs.xyz home page show: counts and settings, never a name or a task's words */
    if (p === '/api/public/join') {
      // public counts, the same for everyone: any page may read them (gullylabs.xyz does); no cookie is read or sent
      res.setHeader('Access-Control-Allow-Origin', '*')
      if (req.method !== 'GET') return json(res, 405, { code: 'method', message: 'Read only.' })
      if (limited(req, 60, 'join')) return json(res, 429, { code: 'slow_down', message: 'Too many requests. Wait a minute.' })
      return json(res, 200, await join())
    }
    if (p === '/api/open' && req.method === 'GET') return json(res, 200, apply.openState(db, { mail: mailConfigured() }))

    /* opened inside Telegram by somebody whose Telegram is linked: signed in at once (tgsession.mjs) */
    if (p === '/api/tg/signin') {
      // a header no other site can send without our leave (no CORS here): nobody is signed in from a foreign page
      if (req.method !== 'POST' || req.headers['x-tg'] !== '1') return json(res, 403, { code: 'csrf', message: 'Reload this page and try again.' })
      if (limited(req, 30, 'tg-signin')) return json(res, 429, { code: 'slow_down', message: 'Too many tries. Wait a minute.' })
      const out = tgs.signIn(db, t, String((await readBody(req, 6000))?.initData ?? ''), tgToken(), sess)
      if (!out.ok) return json(res, out.status, { code: out.code, message: out.message })
      if (!out.kept) db.prepare('update members set last_ip_hash = ?, last_device_hash = ? where id = ?').run(core.tag(ipOf(req)), core.tag(deviceOf(req)), out.member.id)
      return send(res, 200, JSON.stringify({ ok: true, kept: out.kept }), { 'Content-Type': 'application/json', ...(out.kept ? {} : { 'Set-Cookie': memberCookie(out.token) }) })
    }

    /* ---- from the bot into this browser and back (go-http.mjs) ---- */
    if (p === '/go' || p.startsWith('/go/') || p === '/api/go' || p.startsWith('/api/go/')) {
      // the Mini App of somebody not linked asks for their link here: Telegram's signed word says who they are
      if (p === '/api/go/new' && req.method === 'POST') {
        if (limited(req, 20, 'go-new')) return json(res, 429, { code: 'slow_down', message: 'Too many requests. Wait a minute.' })
        const chk = tg.checkInitData(String((await readBody(req, 6000))?.initData ?? ''), tgToken(), { now: t })
        if (!chk.ok) return json(res, 400, { code: 'bad_init_data', message: chk.why })
        return json(res, 200, { url: golink.make(db, t, { id: chk.user.id, username: chk.user.username, first_name: chk.user.firstName }, 'team', BASE) })
      }
      if (await goHttp.handle(req, res, p, t, { sess: sess?.via === tgs.VIA ? null : sess, app: apply.sessionApp(db, t, cookies(req)[ckName(APPLY_COOKIE)])?.app ?? null })) return
      return send(res, 404, 'Not found', { 'Content-Type': TYPES.txt })
    }

    /* ---- open sign-up. An applicant has their own cookie and reaches only the routes in this block. ---- */
    if (p === '/apply' || p.startsWith('/apply/') || p === '/api/apply' || p.startsWith('/api/apply/')) {
      const aTok = cookies(req)[ckName(APPLY_COOKIE)]
      const asess = apply.sessionApp(db, t, aTok)
      const isGet = req.method === 'GET' || req.method === 'HEAD'
      // the wallet step carried to a wallet app's browser by a one-time link: no session, the link is the permission
      const sg = /^\/apply\/sign\/([A-Za-z0-9_-]{40,50})$/.exec(p)
      if (sg && isGet) return file(res, WEB, 'go.html', 'no-store')
      const sga = /^\/api\/apply\/sign\/([A-Za-z0-9_-]{40,50})(\/challenge|\/save)?$/.exec(p)
      if (sga) {
        if (limited(req, 30, 'sign', sga[1]) || limited(req, 300, 'sign-ip')) return json(res, 429, { code: 'slow_down', message: 'Too many requests. Wait a minute.' })
        const a = apply.appForSignLink(db, t, sga[1])
        if (!a) return json(res, 410, { code: 'link_dead', message: 'This link was used or is older than 15 minutes. Go back to the apply page and make a new one.' })
        if (isGet && !sga[2]) return json(res, 200, { ok: true, handle: a.x_shown || a.x_handle })
        if (req.method !== 'POST' || !sga[2]) return json(res, 405, { code: 'method', message: 'Not allowed.' })
        const body = await readBody(req, 4000)
        if (!body || typeof body !== 'object') return json(res, 400, { code: 'bad_body', message: 'That did not come through. Try again.' })
        if (sga[2] === '/challenge') return json(res, 200, apply.walletChallenge(db, t, a, String(body.address ?? ''), BASE))
        const done = apply.setWallet(db, t, a, body)
        apply.useSignLink(db, t, sga[1])
        pushApply(done.id)
        return json(res, 200, { ok: true, wallet: done.wallet })
      }
      if (p === '/apply' || p === '/apply/') {
        if (!isGet) return json(res, 405, { code: 'method', message: 'Not allowed.' })
        if (sess) return send(res, 302, '', { Location: '/' })
        if (!asess) {
          // Not signed in: the public page (join.mjs). The board gets a moment to answer on the first visit.
          if (limited(req, 120, 'join-page')) return send(res, 429, 'Too many requests. Wait a minute.', { 'Content-Type': TYPES.txt })
          return send(res, 200, req.method === 'HEAD' ? '' : renderJoin(await join({ waitMs: 1500 })), { 'Content-Type': TYPES.html })
        }
        // Approved: the applicant is a member now, so this visit becomes a member session and opens the portal.
        const m = asess.app.status === 'approved' && asess.app.member_id ? one(db, "select * from members where id = ? and status = 'active'", asess.app.member_id) : null
        if (m) {
          apply.endSession(db, aTok)
          return send(res, 302, '', { Location: '/', 'Set-Cookie': [ck(APPLY_COOKIE, '', 0), memberCookie(core.createSession(db, t, m.id).token)] })
        }
        return file(res, WEB, 'apply.html', 'no-store')
      }
      if (!asess) return p.startsWith('/api/') ? json(res, 401, { code: 'signed_out', message: 'Sign in first.' }) : send(res, 302, '', { Location: '/signin' })
      const app = asess.app
      if (p === '/apply/x/start' && isGet) {
        // started from the bot: the page that knows the way back shows the answer
        const g = goHttp.pass(req, t)
        const back = (code) => send(res, 302, '', { Location: `${g?.application_id === app.id ? '/go' : '/apply'}?x=${code}` })
        if (!xl.configured) return back('x_off')
        if (!apply.budgetFor(db, t, apply.RULES.userReadMicros)) return back('x_paused')
        try {
          apply.connectAllowed(db, t, app)
        } catch (e) {
          if (!(e instanceof Fail)) throw e
          notices.set(app.id, { code: e.code, message: e.message })
          return back(e.code)
        }
        const s = xl.start(app.id, `${BASE}/apply/x/callback`)
        const dev = devLogin && url.searchParams.get('dev') ? `&dev=${encodeURIComponent(url.searchParams.get('dev'))}` : ''
        return send(res, 302, '', { Location: s.location + dev, 'Set-Cookie': ck(apply.X_COOKIE, s.tx, 600) })
      }
      if (p === '/apply/x/callback' && isGet) {
        const xTx = cookies(req)[ckName(apply.X_COOKIE)]
        const out = await xl.finish(url.searchParams, xTx, app.id)
        const clearX = xl.open.holds(xTx) ? [] : [ck(apply.X_COOKIE, '', 0)]
        let code = 'linked'
        if (!out.ok) {
          code = out.code
          notices.set(app.id, { code: out.code, message: out.message })
        } else {
          apply.book(db, t, apply.RULES.userReadMicros, 'users/me')
          try {
            apply.linkX(db, t, apply.sessionApp(db, t, aTok).app, out.user)
          } catch (e) {
            if (!(e instanceof Fail)) throw e
            xl.drop(app.id)
            code = e.code
            notices.set(app.id, { code: e.code, message: e.message })
          }
        }
        const g = goHttp.pass(req, t)
        if (g?.step === 'x' && g.application_id === app.id && code === 'linked') golink.end(db, t, g)
        pushApply(app.id, code === 'linked' ? null : notices.get(app.id)?.message ?? null)
        return send(res, 302, '', { Location: `${g?.step === 'x' && g.application_id === app.id ? '/go' : '/apply'}?x=${code}`, 'Set-Cookie': clearX })
      }
      if (p === '/api/apply' && isGet) {
        const notice = notices.get(app.id) ?? null
        notices.delete(app.id)
        return json(res, 200, { ...applyView(app), csrf: asess.csrf, notice, mail: mailConfigured() })
      }
      if (req.method !== 'POST') return json(res, 404, { code: 'not_found', message: 'Not found.' })
      if (req.headers['x-csrf'] !== asess.csrf) return json(res, 403, { code: 'csrf', message: 'This page is out of date. Reload it and try again.' })
      // 40 writes a minute for one application; an address shared by many applicants (an office, a campus) gets 300
      if (limited(req, 40, 'apply', app.id) || limited(req, 300, 'apply-ip')) return json(res, 429, { code: 'slow_down', message: 'Too many requests. Wait a minute.' })
      const body = await readBody(req, 4000)
      if (body === undefined || body === null || typeof body !== 'object') return json(res, 400, { code: 'bad_body', message: 'That did not come through. Try again.' })
      if (p === '/api/apply/signout') {
        apply.endSession(db, aTok)
        xl.drop(app.id)
        return send(res, 204, '', { 'Set-Cookie': ck(APPLY_COOKIE, '', 0) })
      }
      if (p === '/api/apply/x/disconnect') {
        xl.drop(app.id)
        return json(res, 200, applyView(apply.unlinkX(db, t, app)))
      }
      if (p === '/api/apply/post/check') {
        const r = await apply.checkPost(db, t, app, { url: body.url, x: xl, fetchImpl: xFetch })
        return json(res, 200, { ...applyView(r.app), found: r.found, why: r.why ?? null, needLink: !!r.needLink })
      }
      if (p === '/api/apply/wallet/challenge') return json(res, 200, apply.walletChallenge(db, t, app, String(body.address ?? ''), BASE))
      if (p === '/api/apply/wallet') return json(res, 200, applyView(apply.setWallet(db, t, app, body)))
      if (p === '/api/apply/wallet/remove') return json(res, 200, applyView(apply.clearWallet(db, t, app)))
      if (p === '/api/apply/wallet/link') return json(res, 200, apply.signLink(db, t, app, BASE))
      if (p === '/api/apply/submit') {
        if (body.terms !== true) return json(res, 400, { code: 'terms', message: 'Tick the box to agree to the rules.' })
        const sent = apply.submit(db, t, app, { form: { ...body.form, rules: true } })
        const mail = apply.submittedMail(db, sent, BASE)
        if (mail) sendMail(...mail).catch(() => {}) // the application is in the queue whatever the mail does
        return json(res, 200, applyView(sent))
      }
      if (p === '/api/apply/again') return json(res, 200, applyView(apply.again(db, t, app)))
      return json(res, 404, { code: 'not_found', message: 'Not found.' })
    }

    if (!sess) {
      if (p.startsWith('/api/')) return json(res, 401, { code: 'signed_out', message: 'Sign in first.' })
      // the page they asked for opens after the sign-in
      const nx = req.method === 'GET' ? nextPage(p) : null
      return send(res, 302, '', { Location: '/signin', ...(nx ? { 'Set-Cookie': `${NEXT_COOKIE}=${encodeURIComponent(nx)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=600` } : {}) })
    }
    const me = sess.member
    if (sess.via === tgs.VIA) res.noMail = tgs.noMail(db, me)
    const held = (body) => tgs.needsOriden(sess, req.method, p, body)

    if (req.method === 'GET' || req.method === 'HEAD') {
      if (PAGE.test(p)) return file(res, WEB, 'index.html', 'no-store')
      if (held()) return json(res, 403, tgs.ORIDEN_FIRST)
      const zp = /^\/files\/library\/zips\/([a-z0-9-]+)\.zip$/.exec(p)
      if (zp) {
        core.need(me, 'share')
        return library.zip(req, res, zp[1])
      }
      if (p.startsWith('/files/library/')) {
        core.need(me, 'share')
        return library.serve(req, res, decodeURIComponent(p.slice('/files/library/'.length)), { download: url.searchParams.get('dl') === '1' })
      }
      if (p === '/api/qr') {
        core.need(me, 'share')
        const d = String(url.searchParams.get('d') ?? '')
        if (!d || d.length > 600) return json(res, 400, { code: 'bad_text', message: 'Nothing to draw.' })
        return send(res, 200, qrSvg(d, { size: Number(url.searchParams.get('s')) === 512 ? 512 : 192 }), { 'Content-Type': TYPES.svg, 'Cache-Control': 'private, max-age=86400', ...(url.searchParams.get('dl') === '1' ? { 'Content-Disposition': `attachment; filename="${String(url.searchParams.get('n') ?? 'link').replace(/[^\w.-]/g, '_')}-qr.svg"` } : {}) })
      }
      const lib = /^\/api\/library\/([a-z0-9-]+)$/.exec(p)
      if (lib) {
        core.need(me, 'share')
        return json(res, 200, library.view(lib[1]) ?? { missing: true })
      }
      if (p.startsWith('/kit/')) {
        core.need(me, 'share')
        return file(res, KIT, p.slice(5), 'private, max-age=3600')
      }
      const wm = /^\/writingmark\/([a-z]+)$/.exec(p)
      if (wm) {
        core.need(me, 'articles')
        const m = articles.siteMarkFile(wm[1], url.searchParams.get('t'))
        return m ? file(res, m.dir, m.file, 'private, max-age=86400') : json(res, 404, { code: 'not_found', message: 'Not found.' })
      }
      const sm = /^\/sitemark\/([a-z0-9.-]+(?:\/[a-z0-9._-]+)*)$/i.exec(p)
      if (sm) {
        if (!one(db, 'select 1 from tasks where listing_id is not null and assignee_id = ? and closed_at is null', me.id)) core.need(me, 'listings')
        // Only sites on the list: the server never fetches a domain a person typed into this path.
        const d = sm[1].toLowerCase().split('/')[0]
        if (!articles.SITES.some((s) => s.domain === d) && !one(db, "select 1 from listings where site = ? or site like ? || '/%'", d, d)) return json(res, 404, { code: 'not_found', message: 'Not on the list.' })
        // A mark not read yet answers at once with the Gully Labs mark (short cache) and is fetched in the background,
        // so a page of new sites never waits on slow favicons.
        const cached = one(db, 'select at from site_marks where domain = ?', d)
        if (!cached) {
          if (!markJobs.has(d)) {
            markJobs.add(d)
            lst.siteMark(db, Date.now(), DATA, d, { fetchImpl, lookup }).catch(() => null).finally(() => markJobs.delete(d))
          }
          return file(res, MARKS, 'labs-mark-color.svg', 'private, max-age=300')
        }
        const mark = await lst.siteMark(db, t, DATA, d, { fetchImpl, lookup }).catch(() => null)
        if (!mark) return file(res, MARKS, 'labs-mark-color.svg', 'private, max-age=86400')
        res.writeHead(200, { 'Content-Type': mark.type, 'Cache-Control': 'private, max-age=86400', 'Content-Security-Policy': "default-src 'none'; sandbox", 'X-Content-Type-Options': 'nosniff' })
        return fs.createReadStream(mark.file).pipe(res)
      }
      const lk = /^\/api\/listings\/(\d+)\/kit$/.exec(p)
      if (lk) {
        core.needListing(db, me, lk[1])
        const l = one(db, 'select * from listings where id = ?', Number(lk[1]))
        if (!l) return json(res, 404, { code: 'not_found', message: 'No such listing.' })
        const k = await lst.kit(db, t, l.product, { fetchImpl, lookup }, lst.siteInfo(l))
        return json(res, 200, { ...k, texts: lst.siteTexts(lst.siteInfo(l), lst.gateOf(db, t, l)), site: lst.siteInfo(l), listing: core.listListings(db, rowReader(me), { product: l.product, now: t }).find((x) => x.id === l.id) })
      }
      const pf = /^\/api\/proof\/(\d+)$/.exec(p)
      if (pf) {
        core.getTask(db, t, me, pf[1]) // 404 unless this member may see the task
        const name = one(db, 'select proof_file from tasks where id = ?', Number(pf[1]))?.proof_file
        const full = name && proofPath(PROOFS, name)
        if (!full || !fs.existsSync(full)) return json(res, 404, { code: 'not_found', message: 'No screenshot on this task.' })
        res.writeHead(200, { 'Content-Type': PROOF_TYPES[name.split('.').pop()], 'Cache-Control': 'private, no-store', 'Content-Security-Policy': "default-src 'none'; sandbox", 'Content-Disposition': 'inline' })
        return fs.createReadStream(full).pipe(res)
      }
      const q = Object.fromEntries(url.searchParams)
      if (chat.get(req, res, p, q, me, sess.id)) return
      const owner = () => me.role === 'owner' || (() => { throw new Fail(403, 'forbidden', 'Only the owner can do this.') })()
      const rf = /^\/api\/runs\/(\d+)\/safe\.json$/.exec(p)
      if (rf && owner()) return sendRunFile(res, rf[1])
      const rd = /^\/api\/runs\/(\d+)$/.exec(p)
      if (rd && owner()) return json(res, 200, await runWithSummary(rd[1]))
      if (p === '/api/accounting.csv' && owner()) return sendCsv(res, q)
      if (p === '/api/runs/preview' && owner()) return json(res, 200, pay.previewRun(db, t, me, q.month, { prices: await runPrices() }))
      if (p === '/api/pay/assets' && owner()) {
        // every payout asset with its price read on Base now (source and time), and what the Safe holds of it
        const keys = prices.ASSETS.map((a) => a.key)
        const [pr, held] = await Promise.all([prices.readPrices(keys, { rpcUrl: env.TEAM_BASE_RPC, fetchImpl, now: t }), getSettings(db).marketing_safe ? prices.balances(getSettings(db).marketing_safe, keys, { rpcUrl: env.TEAM_BASE_RPC, fetchImpl }) : {}])
        return json(res, 200, { safe: getSettings(db).marketing_safe || null, assets: prices.ASSETS.map((a) => ({ key: a.key, symbol: a.symbol, name: a.name, address: a.address, decimals: a.decimals, price: pr.get(a.key), held: held[a.key] ?? null })) })
      }
      if (p === '/api/payouts/state' && owner()) {
        const st = payoutState()
        // The Safe to read: the one saved in Settings, else the registry's (so "Safe created on Base" is read from
        // chain as soon as the registry carries it, before the owner confirms it).
        const addr = st.safe || REG.marketing
        const base = addr ? await safeCheck(addr) : null
        const usdcUnits = st.safe && base?.ok ? await usdcBalance({ address: st.safe, rpcUrl: env.TEAM_BASE_RPC, fetchImpl }).catch(() => null) : null
        return json(res, 200, { ...st, registrySafe: REG.marketing, masterSafe: REG.master, base, usdcUnits: usdcUnits == null ? null : String(usdcUnits) })
      }
      if (p === '/api/settings/live' && owner()) {
        const s = getSettings(db)
        return json(res, 200, { checks: await liveChecks(q.force === '1'), safe: await safeCheck(s.marketing_safe || REG.marketing, q.force === '1') })
      }
      // fixed weekly pay and the Monday run from the owner's own wallet (owner only)
      const pf2 = /^\/api\/people\/(\d+)\/fixed$/.exec(p)
      if (pf2 && owner()) return json(res, 200, fixed.personPlan(db, t, me, pf2[1]))
      const pr = /^\/api\/payrun(?:\/(\d+))?$/.exec(p)
      if (pr && owner()) {
        const out = await payrun.view(db, t, me, baseR(), { runId: pr[1] ?? null })
        return json(res, 200, out)
      }
      const person = /^\/api\/people\/(\d+)$/.exec(p)
      const task = /^\/api\/tasks\/(\d+)$/.exec(p)
      const get = {
        '/api/me': () => ({ member: core.me(me), csrf: sess.csrf, signIn: sess.via, areas: areasFor(me), products: publicProducts(), links: labsLinks(), chainTasks: chainTaskTypes() }),
        '/api/home': () => ({ ...core.myHome(db, t, me), fixed: me.role === 'owner' ? null : fixed.myPay(db, t, me), day: routines.dayView(db, t, me), news: chatRules.homeNews(db, me), ...(me.role === 'owner' || me.role === 'lead' ? { alerts: core.alerts(db, t).reduce((a, x) => a + x.items.length, 0) } : {}), ...(me.role === 'owner' ? { applicationsWaiting: apply.waiting(db) } : {}) }),
        '/api/applications': () => (owner(), { ...apply.list(db, t), xOn: xl.configured, mail: mailConfigured(), told: { telegram: !!tgToken() && !!one(db, 'select tg_user_id from members where id = ?', me.id)?.tg_user_id, email: mailConfigured() && me.email !== 'owner@gullylabs.xyz' } }),
        '/api/tasks': () => core.listTasks(db, t, me, { scope: q.scope }),
        '/api/assignable': () => core.assignable(db, me),
        '/api/listings': () => core.listListings(db, me, { ...q, now: t }),
        '/api/articles': () => articles.list(db, t, me, library),
        '/api/texts': () => core.listTexts(db, me, q),
        '/api/share': () => ({ links: core.myLinks(db, me, BASE), assets: core.listAssets(db, me, q), clicks30: core.myHome(db, t, me).clicks30, library: library.shareItems(), libraryDates: library.dates() }),
        '/api/library': () => (core.need(me, 'share'), library.summary()),
        '/api/week': () => ({ ...core.weekly(db, t, me, { week: q.week }), routines: routines.weekStats(db, t, me, q.week), work: me.role === 'owner' ? routines.workPerProduct(db, t) : null }),
        '/api/learn': () => ({ ...learn.learn(db, me), ...guides() }),
        '/api/routines': () => ({ ...routines.listRoutines(db, t, me), backlog: backlog.backlogView(db, t), telegram: !!tgToken() }),
        '/api/refer': () => (refs.settleTeammates(db, t), me.role === 'owner' ? { admin: refs.admin(db, t, me) } : { mine: refs.mine(db, t, me, BASE) }),
        '/api/payplans': () => (owner(), { people: pay.listPlans(db, me), totals: pay.planTotals(db, t), dates: Object.fromEntries(pay.SCHEDULES.map((k) => [k, pay.nextDates(k, t)])), settings: { rate: getSettings(db).rate_usd_per_point, holdDays: getSettings(db).hold_days, capMonthUsd: getSettings(db).cap_payout_month_usd, minUsd: getSettings(db).min_payout_usd } }),
        '/api/points': () => ({ ...core.myPoints(db, t, me), switch: publicSwitch() }),
        '/api/questions': () => questions.list(db, me),
        '/api/tg/group': () => tgg.view(db, t, me, tgToken(), { fetchImpl, quick: q.quick === '1' }),
        '/api/tg': () => ({ bot: !!tgToken(), botName: 'GullyLabsBot', appLink: tg.APP_LINK, ...tg.view(db, me.id) }),
        '/api/claims': () => (core.need(me, 'claims'), claims.myClaims(db, t, me, claimsCfg, claimsReader())),
        '/api/claims/rounds': () => (owner(), claims.listRounds(db, t, claimsCfg, claimsReader())),
        '/api/runs': () => (owner(), { runs: pay.listRuns(db), settings: payoutState() }),
        '/api/accounting': () => (owner(), { ...pay.ledger(db, { year: q.year, month: q.month }), reconcile: pay.reconcile(db) }),
        '/api/register': () => (owner(), pay.register(db, t)),
        '/api/me/pay': () => ({ ...pay.walletView(one(db, 'select * from members where id = ?', me.id), t), fixed: me.role === 'owner' ? null : fixed.myPay(db, t, me), history: pay.walletHistory(db, me.id), payouts: core.myPayouts(db, me.id), payoutsOpen: getSettings(db).payouts_open === 1 }),
        '/api/people': () => core.peopleDashboard(db, t, me),
        '/api/settings': () => {
          if (me.role !== 'owner') throw new Fail(403, 'forbidden', 'Only the owner can do this.')
          return { settings: getSettings(db), telegram: tg.reach(db), connections: connections(), eventKeys: all(db, 'select product from event_keys').map((r) => r.product), registry: { marketing: REG.marketing, master: REG.master, sha: REG.sha }, insights: core.settingsInsights(db, t) }
        },
        '/api/seo': () => core.seoData(db, me, q),
        '/api/seo/report': () => core.seoReport(db, t, me, q.month),
        '/api/audit': () => core.auditLog(db, me, q),
      }
      if (get[p]) return json(res, 200, await get[p]())
      const art = /^\/api\/articles\/(\d+)$/.exec(p)
      if (art) return json(res, 200, articles.view(db, t, me, library, art[1]))
      if (person) return json(res, 200, core.personDashboard(db, t, me, person[1]))
      if (task) return json(res, 200, { ...core.getTask(db, t, me, task[1]), guide: guideOf(db, one(db, 'select * from tasks where id = ?', Number(task[1]))) })
      return p.startsWith('/api/') ? json(res, 404, { code: 'not_found', message: 'Not found.' }) : file(res, WEB, 'index.html', 'no-store')
    }

    if (req.method !== 'POST') return json(res, 405, { code: 'method', message: 'Not allowed.' })
    if (req.headers['x-csrf'] !== sess.csrf) return json(res, 403, { code: 'csrf', message: 'This page is out of date. Reload it and try again.' })
    const isProof = /^\/api\/tasks\/\d+\/proof$/.test(p)
    const body = await readBody(req, isProof ? Math.ceil(MAX_PROOF_BYTES * 1.4) + 8_000 : p === '/api/import' ? 8_000_000 : 400_000)
    if (body === undefined) return json(res, 413, { code: 'too_large', message: isProof ? 'The screenshot is over 2 MB. Crop it or save it smaller.' : 'That is too much to send at once.' })
    if (body === null || typeof body !== 'object') return json(res, 400, { code: 'bad_body', message: 'That did not come through. Try again.' })
    if (held(body)) return json(res, 403, tgs.ORIDEN_FIRST)
    const id = Number(/\/(\d+)(?:\/|$)/.exec(p)?.[1])

    if (chat.post(req, res, p, body, me)) return

    if (isProof) {
      let name = null
      if (body.file) {
        // a screenshot is never proof of an on-chain task: the chain is read instead (refused before any file check)
        if (isChainTemplate(core.getTask(db, t, me, id).template)) return json(res, 400, { code: 'no_screenshots', message: 'A screenshot is not proof of an on-chain task. Send the transaction hash; the portal reads it on chain.' })
        const buf = Buffer.from(String(body.file), 'base64')
        const scan = scanProof(buf)
        if (!scan.ok) return json(res, 400, { code: 'bad_file', message: scan.why })
        name = storeProof(PROOFS, buf, scan)
      }
      try {
        core.submitProof(db, t, me, id, { url: body.url, note: body.note, file: name, connection: body.connection === true })
        // the automatic check runs at once (X, Telegram, web pages); listings have their own check
        const check = await verifyTask(id).catch((e) => (console.error('[team] verify', e.message), null))
        return json(res, 200, { ...core.getTask(db, now(), me, id), check })
      } catch (e) {
        if (name) fs.rmSync(proofPath(PROOFS, name), { force: true })
        throw e
      }
    }
    if (p === '/api/people') {
      const m = core.invite(db, t, me, body)
      return json(res, 200, { ...m, emailed: await sendMail(...inviteMail(m, BASE)) })
    }
    if (p === '/api/refer/terms') return json(res, 200, refs.saveTerms(db, t, me, body))
    const rw = /^\/api\/refer\/rewards\/(\d+)$/.exec(p)
    if (rw) return json(res, 200, refs.decide(db, t, me, rw[1], { accept: body.accept === true }))
    if (p === '/api/payouts/open') {
      // owner 2026-12-28: no Safe read and no counsel step; a run still needs the registered paying wallet
      if (me.role !== 'owner') throw new Fail(403, 'forbidden', 'Only the owner can do this.')
      const out = pay.setPayoutsOpen(db, t, me, body.open === true)
      // The Safe ledger reads Base from the block where payouts opened (earlier transfers are not team payouts).
      if (body.open === true && !getSettings(db).ledger_from_block) {
        try {
          const b = await baseBlockNumber({ rpcUrl: env.TEAM_BASE_RPC, fetchImpl })
          db.prepare("insert into settings (key, value) values ('ledger_from_block', ?) on conflict(key) do update set value = excluded.value").run(String(b))
        } catch {
          /* set on the next open */
        }
      }
      return json(res, 200, out)
    }
    /* The Monday run from the owner's own wallet. Owner only; nothing below takes an address or an amount from the
       browser: the server builds every line and every transaction (payrun.mjs). */
    if (p === '/api/payer/challenge' || p === '/api/payer' || p.startsWith('/api/payrun') || /^\/api\/people\/\d+\/fixed$/.test(p)) {
      if (me.role !== 'owner') throw new Fail(403, 'forbidden', 'Only the owner can do this.')
      if (limited(req, 1200, 'payrun', me.id, 3_600_000)) throw new Fail(429, 'slow_down', 'That is a lot in one hour. Try again later.')
      if (p === '/api/payer/challenge') return json(res, 200, payrun.payerChallenge(db, t, me, String(body.address ?? '')))
      if (p === '/api/payer') return json(res, 200, payrun.setPayer(db, t, me, { nonce: body.nonce, signature: body.signature }))
      if (/\/fixed$/.test(p)) return json(res, 200, fixed.setPlan(db, t, me, id, { weeklyUsd: body.weeklyUsd, startDay: body.startDay, endDay: body.endDay, payout: body.payout, paused: body.paused === true, note: body.note, fromDay: body.fromDay }))
      if (p === '/api/payrun/build') return json(res, 200, { id: await buildMonday(true) })
      if (p === '/api/payrun/check') return json(res, 200, await paid(payrun.check(db, t, baseR())))
      const pa = /^\/api\/payrun\/(\d+)\/ask$/.exec(p)
      if (pa) return json(res, 200, await paid(payrun.ask(db, t, me, pa[1], baseR())))
      const prd = /^\/api\/payrun\/rounds\/(\d+)\/(sent|rejected|release)$/.exec(p)
      if (prd?.[2] === 'sent') return json(res, 200, { round: payrun.sent(db, t, me, prd[1], { token: body.token, txHash: body.txHash }) })
      if (prd?.[2] === 'rejected') return json(res, 200, { round: payrun.rejected(db, t, me, prd[1], { token: body.token }) })
      if (prd?.[2] === 'release') return json(res, 200, await paid(payrun.release(db, t, me, prd[1], baseR())))
      const pl = /^\/api\/payrun\/lines\/(\d+)\/leave$/.exec(p)
      if (pl) return json(res, 200, fixed.leaveOut(db, t, me, pl[1]))
      return json(res, 404, { code: 'not_found', message: 'Not found.' })
    }
    // Our articles on other sites: the ticks, the address of the post (read at once), a lead's own look, who is invited
    const ar = /^\/api\/articles\/(\d+)\/(tick|link|confirm)$/.exec(p)
    if (ar) return json(res, 200, await { tick: articles.tick, link: articles.setLink, confirm: articles.confirm }[ar[2]](db, t, me, library, ar[1], body, { fetchImpl, lookup }))
    if (p === '/api/articles/team') return json(res, 200, articles.setTeam(db, t, me, library, body))
    const lu = /^\/api\/listings\/(\d+)\/(url|check)$/.exec(p)
    if (lu) {
      // The person who has the listing pastes its link: it is sent in as proof and read at once.
      core.needListing(db, me, lu[1])
      const l = one(db, 'select * from listings where id = ?', Number(lu[1])) ?? (() => { throw new Fail(404, 'not_found', 'No such listing.') })()
      const task = l.task_id && one(db, 'select * from tasks where id = ?', l.task_id)
      const managerOk = me.role === 'owner' || me.role === 'lead'
      if (!task || (task.assignee_id !== me.id && !managerOk)) throw new Fail(403, 'not_yours', 'Only the person who has this listing can send its link.')
      if (lu[2] === 'url') core.submitProof(db, t, me, task.id, { url: String(body.url ?? '').trim(), note: 'Listing link' })
      else if (!one(db, 'select live_url from listings where id = ?', l.id)?.live_url) throw new Fail(400, 'no_url', 'Paste the listing link first.')
      const [r] = await checkListings([l.id])
      return json(res, 200, { check: r ?? null, listing: core.listListings(db, rowReader(me), { product: l.product, now: t }).find((x) => x.id === l.id) })
    }
    if (p === '/api/me/xhandle') return json(res, 200, core.setXHandle(db, t, me, body.handle))
    if (p === '/api/claims/rounds') {
      if (me.role !== 'owner') throw new Fail(403, 'forbidden', 'Only the owner can do this.')
      return json(res, 200, await asFail(() => claims.registerRound(db, t, me, body.round, claimsCfg, claimsReader())))
    }
    if (p === '/api/payplans') return json(res, 200, pay.setPlans(db, t, me, body.memberIds, body.plan ?? {}))
    if (p === '/api/me/onboarding') return json(res, 200, core.setOnboarding(db, t, me, { tour: body.tour, hideStarted: body.hideStarted === true }))
    if (p === '/api/wallet/challenge') return json(res, 200, pay.walletChallenge(db, t, me, String(body.address ?? '')))
    if (p === '/api/wallet') {
      const w = pay.setPayoutWallet(db, t, me, body)
      const m = one(db, 'select * from members where id = ?', me.id)
      let mailed = false
      if (w.saved) {
        // no waiting time after a change (owner 2026-12-28): the person and the owner are told at once instead
        tg.walletChanged(db, t, m, w.wallet, w.replaced, one(db, 'select max(id) n from wallet_proofs where member_id = ?', m.id).n)
        mailed = await sendMail(...pay.walletChangeMail(m, w.wallet, BASE))
        const boss = one(db, "select email from members where role = 'owner' and status = 'active'")
        if (boss?.email && boss.email !== 'owner@gullylabs.xyz') await sendMail(...pay.walletChangeOwnerMail(boss.email, m, w.wallet, w.replaced, BASE))
        void alerts().catch(() => {})
      }
      return json(res, 200, { wallet: w.wallet, setAt: w.setAt, mailed })
    }
    if (p === '/api/runs') {
      if (me.role !== 'owner') throw new Fail(403, 'forbidden', 'Only the owner can do this.')
      return json(res, 200, pay.buildRun(db, t, me, String(body.month ?? ''), { otherSafes, prices: await runPrices() }))
    }
    const ex = /^\/api\/runs\/(\d+)\/executed$/.exec(p)
    if (ex) {
      // The owner pastes the Safe execution's transaction hash; it is read on Base and matched to this run's lines.
      if (me.role !== 'owner') throw new Fail(403, 'forbidden', 'Only the owner can do this.')
      const r = pay.runDetail(db, ex[1]) ?? (() => { throw new Fail(404, 'not_found', 'No such run.') })()
      const exec = await readback.readExecution({ txHash: String(body.txHash ?? '').trim(), safe: r.safe, rpcUrl: env.TEAM_BASE_RPC, fetchImpl })
      if (!exec.ok) throw new Fail(409, 'not_read', exec.why)
      const out = pay.recordExecution(db, now(), r.safe, exec, { runId: r.id, match: readback.matchLines })
      if (!out.matched && !one(db, 'select 1 from payouts where batch_id = ? and lower(tx_hash) = ?', r.id, exec.txHash)) throw new Fail(409, 'no_match', 'Base shows this Safe execution, but it pays none of the lines waiting in this run. Check the hash.')
      await mailReceipts(out.paidIds)
      return json(res, 200, { matched: out.matched, txHash: exec.txHash, block: exec.block, run: await runWithSummary(r.id) })
    }
    if (p === '/api/ledger/sync') {
      if (me.role !== 'owner') throw new Fail(403, 'forbidden', 'Only the owner can do this.')
      return json(res, 200, await syncLedger())
    }
    if (p === '/api/settings/confirm-safe') {
      // One click: the registry's Marketing Safe becomes the payout Safe, only once Base shows it with the Master Safe
      // among its owners. Nothing is pasted, so nothing can be mistyped.
      if (me.role !== 'owner') throw new Fail(403, 'forbidden', 'Only the owner can do this.')
      if (!REG.marketing) throw new Fail(409, 'no_registry_safe', 'The registry does not list the Gully Labs Marketing Safe yet.')
      const c = await safeCheck(REG.marketing, true)
      if (!c?.ok) throw new Fail(503, 'base_unread', 'Base could not be read right now. Try again in a minute.')
      if (!c.verified) throw new Fail(409, 'safe_unverified', c.code ? 'The Safe on Base is not owned by the Master Safe. Nothing was saved.' : 'There is no Safe at the registry address on Base yet.')
      core.saveSettings(db, t, me, { marketing_safe: REG.marketing }, { otherSafes })
      return json(res, 200, { safe: REG.marketing, check: c })
    }
    // Telegram is linked from the bot only (golink.mjs: both names on the page, a yes, and the code back in the same chat).
    // A tab that is still open from before asks here and gets a plain answer.
    if (p === '/api/tg/link') {
      if (!limited(req, 3, 'tg-old-link', me.id, 3_600_000)) core.audit(db, t, me.id, 'tg.link_failed', me.id, { why: 'old_page' })
      throw new Fail(410, 'link_in_bot', 'Link Telegram from the bot: open @GullyLabsBot and press Start.')
    }
    if (p === '/api/learn') return json(res, 200, learn.seen(db, t, me, body))
    if (p === '/api/tg/group/join') {
      if (limited(req, 12, 'tg-join', me.id, 3_600_000)) throw new Fail(429, 'slow_down', 'That is a lot of links in an hour. Try again later.')
      return json(res, 200, await tgg.join(db, t, me, tgToken(), { fetchImpl }))
    }
    if (p === '/api/questions/ask') return json(res, 200, questions.ask(db, t, me, body))
    if (p === '/api/questions/answer') return json(res, 200, questions.answer(db, t, me, body))
    if (p === '/api/tg/group/remind') return json(res, 200, { roster: tgg.remind(db, t, me, body.id) })
    if (p === '/api/tg/group/code') return json(res, 200, tgg.newCode(db, t, me))
    if (p === '/api/tg/group/confirm') return (await tgg.confirm(db, t, me, tgToken(), tgg.botApi(tgToken(), fetchImpl)), json(res, 200, await tgg.view(db, t, me, tgToken(), { fetchImpl })))
    if (p === '/api/tg/group/forget') return (await tgg.forget(db, t, me, tgg.botApi(tgToken(), fetchImpl)), json(res, 200, await tgg.view(db, t, me, tgToken(), { fetchImpl })))
    if (p === '/api/tg/group/setup') return json(res, 200, await tgg.setup(db, t, me, tgToken(), { fetchImpl, photoFile: TG_PHOTO, base: BASE }))
    if (p === '/api/tg/group/announce') return (tgg.setAnnounce(db, t, me, body.on === true), json(res, 200, { on: body.on === true }))
    if (p === '/api/tg/unlink') return json(res, 200, tg.unlink(db, t, me))
    if (p === '/api/tg/alerts') return json(res, 200, tg.setAlerts(db, me, body.on === true))
    if (p === '/api/settings/tg-key') {
      if (me.role !== 'owner') throw new Fail(403, 'forbidden', 'Only the owner can do this.')
      let set
      try {
        set = tg.saveBotToken(DATA, body.clear === true ? '' : String(body.key ?? '').trim(), env)
      } catch {
        throw new Fail(400, 'bad_key', 'That does not look like a bot token from BotFather (digits, a colon, then letters).')
      }
      core.audit(db, t, me.id, body.clear === true ? 'settings.tg_key_clear' : 'settings.tg_key_set', null, null)
      return json(res, 200, { set })
    }
    const ad = /^\/api\/applications\/(\d+)\/decide$/.exec(p)
    if (ad) {
      const out = apply.decide(db, t, me, ad[1], { approve: body.approve === true, reason: body.reason })
      xl.drop(Number(ad[1]))
      const a = one(db, 'select * from applications where id = ?', Number(ad[1]))
      // the new ambassador finds a first task waiting, so the first-day list never points at an empty page
      if (out.member) core.createTask(db, t, me, { template: 'social_share', product: 'gullylabs', assigneeId: out.member.id, dueAt: t + 7 * 86_400_000, title: 'Say hello as a Gully Labs ambassador', details: 'Write one post in your own words, on X or in your Telegram channel: who you are and which Gully Labs product you will talk about. Say that you are a Gully Labs ambassador. No price or profit promises. Then paste the link to your post here.' })
      if (tgToken()) tgbot.tellDecisions(db, now(), botCall(), botOpt()).catch((e) => console.error('[team] telegram decision', e.message))
      const mail = apply.decisionMail(a, body.approve === true, BASE)
      return json(res, 200, { application: out.application, emailed: mail ? await sendMail(...mail) : false })
    }
    if (p === '/api/settings/x-key') {
      if (me.role !== 'owner') throw new Fail(403, 'forbidden', 'Only the owner can do this.')
      let set
      try {
        set = apply.saveXKeys(DATA, body.clear === true ? null : { clientId: String(body.clientId ?? '').trim(), clientSecret: String(body.clientSecret ?? '').trim() }, env)
      } catch {
        throw new Fail(400, 'bad_key', 'Those do not look like an X app Client ID and Client Secret (OAuth 2.0 keys from the X developer console).')
      }
      liveCache = null
      core.audit(db, t, me.id, body.clear === true ? 'settings.x_key_clear' : 'settings.x_key_set', null, null)
      return json(res, 200, { set })
    }
    if (p === '/api/settings/mail-key') {
      if (me.role !== 'owner') throw new Fail(403, 'forbidden', 'Only the owner can do this.')
      const key = String(body.key ?? '').trim()
      let set
      try {
        set = saveMailKey(body.clear === true ? '' : key)
      } catch {
        throw new Fail(400, 'bad_key', 'That does not look like a Resend key (it starts with re_).')
      }
      core.audit(db, t, me.id, body.clear === true ? 'settings.mail_key_clear' : 'settings.mail_key_set', null, null)
      return json(res, 200, { set })
    }
    const post = {
      '/api/routines': () => routines.saveRoutine(db, t, me, null, body),
      '/api/practice': () => practiceTask(db, t, me),
      '/api/routines/backlog': () => backlog.setBacklog(db, t, me, body.on === true),
      '/api/routines/run': () => routines.makeNow(db, t, me),
      '/api/tasks': () => core.createTask(db, t, me, body),
      '/api/listings': () => core.addListings(db, t, me, body.rows),
      '/api/texts/start': () => core.startPost(db, t, me, body),
      '/api/settings': () => core.saveSettings(db, t, me, body, { otherSafes }),
      '/api/eventkeys': () => core.setEventKey(db, t, me, body.product),
      '/api/seo/keywords': () => ({ id: core.saveKeyword(db, t, me, body) }),
      '/api/seo/fixes': () => (core.addFixPage(db, t, me, body), { ok: true }),
      '/api/seo/backlinks': () => ({ id: core.addBacklink(db, t, me, body) }),
      '/api/seo/briefs': () => ({ id: core.saveBrief(db, t, me, body) }),
      '/api/import': () => ({ listings: core.addListings(db, t, me, body.listings ?? []), texts: core.addTexts(db, t, me, body.texts ?? []), assets: core.addAssets(db, t, me, body.assets ?? []) }),
    }
    if (post[p]) return json(res, 200, post[p]())
    const sub = /^\/api\/([a-z]+(?:\/[a-z]+)?)\/\d+\/([a-z]+)$/.exec(p)
    const byId = {
      'tasks/assign': () => core.assignTask(db, t, me, id, body.assigneeId),
      'tasks/tick': () => core.tickStep(db, t, me, id, body),
      'tasks/decide': () => core.decideTask(db, t, me, id, body),
      'routines/save': () => routines.saveRoutine(db, t, me, id, body),
      'routines/on': () => routines.setRoutineOn(db, t, me, id, body.on === true),
      'routines/pause': () => routines.pauseRoutine(db, t, me, id, body.days),
      'listings/claim': () => core.claimListing(db, t, me, id),
      'listings/cost': () => core.setListingPaidOk(db, t, me, id, body.ok !== false),
      'people/role': () => (core.setRole(db, t, me, id, body.role), { ok: true }),
      'people/remove': () => {
        const out = core.removeMember(db, t, me, id)
        chat.sweep() // their open page stops receiving at once
        void groupSweep() // and they leave the Telegram group
        return out
      },
      'people/forget': () => {
        const out = chatRules.forgetMember(db, t, me, id)
        chat.wake()
        return out
      },
      'people/pay': () => pay.setMonthlyPay(db, t, me, id, body.monthlyUsd),
      'runs/cancel': () => (pay.cancelRun(db, t, me, id), { ok: true }),
    }
    if (sub && byId[`${sub[1]}/${sub[2]}`]) return json(res, 200, byId[`${sub[1]}/${sub[2]}`]())
    const fix = /^\/api\/seo\/fixes\/(\d+)$/.exec(p)
    if (fix) return json(res, 200, (core.setFix(db, t, me, fix[1], !!body.done), { ok: true }))
    return json(res, 404, { code: 'not_found', message: 'Not found.' })
  }
  const devCookie = 'team_dev'

  function ccAllowed(req) {
    const want = String(env.TEAM_CC_TOKEN ?? '')
    const got = /^Bearer (.+)$/.exec(String(req.headers.authorization ?? ''))?.[1] ?? ''
    if (want.length < 32 || !got) return false
    const a = crypto.createHash('sha256').update(want).digest()
    const b = crypto.createHash('sha256').update(got).digest()
    return crypto.timingSafeEqual(a, b)
  }
  const baseR = () => payrun.baseReader({ rpcUrl: env.TEAM_BASE_RPC, fetchImpl })
  /** After a pay-run call: a receipt by email for every line Base showed paid (the Telegram alert is queued with it). */
  const paid = async (promise) => {
    const out = await promise
    if (out?.paidIds?.length) {
      await mailReceipts(out.paidIds)
      void alerts().catch(() => {})
    }
    return out
  }
  /** Builds the Monday run when one is due (every Monday 00:00 Pacific; later if Base could not be read then). */
  async function buildMonday(byOwner = false) {
    refs.settleTeammates(db, now())
    const owner = one(db, "select id from members where role = 'owner' and status = 'active'")
    const cut = byOwner ? core.weekOf(now()).monday : fixed.dueCut(db, now())
    if (!cut || !owner) return null
    const R = baseR()
    let block
    try {
      block = await R.head()
      if (!fixed.liveRound(db)) await paid(payrun.catchUp(db, now(), R, block).then((paidIds) => ({ paidIds })))
    } catch {
      if (byOwner) throw new Fail(503, 'base_unread', 'Base could not be read, so the run was not built. Try again in a minute.')
      return null
    }
    return fixed.buildRun(db, now(), { cutDay: cut, fromBlock: block, ownerId: owner.id, auto: !byOwner })
  }
  /** Every minute: build the Monday run when due, and follow a payment that is waiting on Base (the tab may be closed). */
  async function payrunTick() {
    await buildMonday(false)
    if (fixed.liveRound(db)) await paid(payrun.check(db, now(), baseR()))
  }
  const payoutState = () => {
    const s = getSettings(db)
    return { open: s.payouts_open === 1, payer: s.payer_eoa || null, safe: s.marketing_safe || null, counselSigned: s.terms_counsel_ok === 1, rateUsdPerPoint: s.rate_usd_per_point, capPersonMonthUsd: s.cap_payout_month_usd, capRunUsd: s.cap_batch_usd }
  }
  // The payout switch as an ambassador sees it: four yes/no steps, no addresses. "Safe found on Base" comes from the last
  // read (at most a minute old); a missing read starts one and says "not read" until it lands.
  const publicSwitch = () => {
    const s = getSettings(db)
    return {
      open: s.payouts_open === 1,
      steps: [
        { key: 'payer', ok: pay.ADDR.test(String(s.payer_eoa ?? '')), label: 'Paying wallet registered' },
        { key: 'on', ok: s.payouts_open === 1, label: 'Payouts switched on' },
      ],
    }
  }
  const ccRun = (r) => ({ id: r.id, month: r.month, status: r.status, createdAt: r.createdAt, totalCents: r.totalCents, paidCents: r.paidCents, safe: r.safe, safeTxHash: r.safeTxHash, lines: r.lines.length })
  async function runWithSummary(id) {
    const r = pay.runDetail(db, id)
    if (!r) throw new Fail(404, 'not_found', 'No such run.')
    if (r.status === 'cancelled' || r.status === 'paid') return { ...r, summary: null }
    const held = await prices.balances(r.safe, pay.runNeeds(r).map((n) => n.asset), { rpcUrl: env.TEAM_BASE_RPC, fetchImpl })
    return { ...r, summary: { ...pay.runSummary(r, held), readAt: now() } }
  }
  function sendRunFile(res, id) {
    const f = pay.runFile(db, id)
    if (!f) throw new Fail(404, 'not_found', 'No such run.')
    return send(res, 200, JSON.stringify(f, null, 2), { 'Content-Type': 'application/json', 'Content-Disposition': `attachment; filename="gully-labs-team-payouts-run-${Number(id)}.json"` })
  }
  function sendCsv(res, q) {
    const month = /^\d{4}-\d{2}$/.test(q.month ?? '') ? q.month : undefined
    const year = /^\d{4}$/.test(q.year ?? '') ? q.year : undefined
    if (!month && !year) throw new Fail(400, 'bad_period', 'Pick a month (YYYY-MM) or a year (YYYY).')
    return send(res, 200, pay.ledgerCsv(db, { month, year }), { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="gully-labs-team-payouts-${month ?? year}.csv"` })
  }
  /** Prices for every asset the plans pay in, read on Base now (USDC needs none). */
  const runPrices = () => prices.readPrices(pay.assetsNeeded(db).filter((k) => k !== 'USDC'), { rpcUrl: env.TEAM_BASE_RPC, fetchImpl, now: now() })
  async function mailReceipts(ids) {
    for (const id of ids) {
      const row = one(db, 'select p.*, m.email from payouts p join members m on m.id = p.member_id where p.id = ?', id)
      const a = pay.lineAsset(row)
      await sendMail(...receiptMail({ id: row.id, email: row.email, cents: row.cents, points: row.points, wallet: row.wallet, txHash: row.tx_hash, paidAt: row.paid_at, symbol: a.symbol, amount: a.amount, priceE8: a.priceE8, priceSource: a.priceSource, priceAt: a.priceAt }, BASE))
    }
  }
  /** Reads Base for USDC transfers out of the marketing Safe and matches them to run lines; emails a receipt per paid line. */
  async function syncLedger() {
    const s = getSettings(db)
    if (!pay.ADDR.test(String(s.marketing_safe ?? '')) || !s.ledger_from_block) return { ok: false, why: 'Payouts have not been opened yet, so there is nothing on Base to read.' }
    const from = Math.max(Number(s.ledger_from_block), Number(s.ledger_cursor || 0) - 50)
    const r = await safeUsdcTransfers({ safe: s.marketing_safe, fromBlock: from, rpcUrl: env.TEAM_BASE_RPC, fetchImpl })
    if (!r.ok) return r
    const out = pay.recordTransfers(db, now(), s.marketing_safe, r.transfers)
    db.prepare("insert into settings (key, value) values ('ledger_cursor', ?) on conflict(key) do update set value = excluded.value").run(String(r.toBlock))
    await mailReceipts(out.paidIds)
    // Lines in ETH or a listed token have no USDC log: every execution of the Safe is read back and matched instead.
    let execMatched = 0
    if (one(db, "select 1 from payouts where status = 'ready' and coalesce(asset, 'USDC') != 'USDC'")) {
      const ef = Math.max(Number(s.ledger_from_block), Number(one(db, "select value from alert_cursors where key = 'exec_cursor'")?.value ?? 0) - 50)
      const ex = await readback.safeExecutions({ safe: s.marketing_safe, fromBlock: ef, rpcUrl: env.TEAM_BASE_RPC, fetchImpl })
      if (ex.ok) {
        for (const e of ex.executions) {
          if (one(db, 'select 1 from exec_seen where tx_hash = ?', e.txHash)) continue
          const exec = await readback.readExecution({ txHash: e.txHash, safe: s.marketing_safe, rpcUrl: env.TEAM_BASE_RPC, fetchImpl })
          if (!exec.ok) continue // read again next time
          const o = pay.recordExecution(db, now(), s.marketing_safe, exec, { match: readback.matchLines })
          execMatched += o.matched
          await mailReceipts(o.paidIds)
        }
        db.prepare("insert into alert_cursors (key, value) values ('exec_cursor', ?) on conflict(key) do update set value = excluded.value").run(String(ex.toBlock))
      }
    }
    return { ok: true, read: r.transfers.length, matched: out.matched + execMatched, toBlock: r.toBlock, reconcile: pay.reconcile(db) }
  }

  const server = http.createServer((req, res) => {
    handle(req, res).catch((e) => {
      if (e instanceof Fail) return json(res, e.status, { code: e.code, message: e.message, ...(e.field ? { field: e.field } : {}) })
      console.error('[team]', e)
      if (!res.headersSent) json(res, 500, { code: 'server', message: 'Something broke on our side. Try again.' })
      else res.destroy()
    })
  })
  /** Collects new alerts (and claim rounds that opened on chain) and sends them through @GullyLabsBot. */
  async function alerts() {
    const token = tgToken()
    if (!token) return { connected: false, queued: 0, sent: 0 }
    let queued = tg.collect(db, now())
    if (claimsCfg.connected && one(db, 'select 1 from claim_rounds limit 1')) {
      const rounds = await claims.listRounds(db, now(), claimsCfg, claimsReader()).catch(() => null)
      if (rounds) queued += tg.collectClaims(db, now(), rounds)
    }
    chatRules.trimAlerts(db, now())
    const out = await tg.send(db, now(), token, BASE, fetchImpl)
    await tg.syncMenus(db, now(), token, BASE, fetchImpl)
    await tgbot.tellDecisions(db, now(), botCall(), botOpt()).catch((e) => console.error('[team] telegram decision', e.message))
    const groupCall = tgg.botApi(token, fetchImpl)
    await tgg.syncCommands(db, now(), groupCall).catch((e) => console.error('[team] telegram group list', e.message))
    await cards.sweep(db, now(), groupCall).catch((e) => console.error('[team] telegram group cards', e.message))
    await groupSweep()
    await tgg.groupPosts(db, now(), token, { fetchImpl }).catch((e) => (console.error('[team] telegram group posts', e.message), null))
    return { connected: true, queued, ...out }
  }
  server.on('close', chat.stop)
  return { server, db, chat, chatCleanup: () => chatRules.cleanup(db, now()), xl, routineTick, connections, syncLedger, payrunTick, groupSweep, checkListings, readGates, articleTick, articleSweep, dueChecks, alerts, seed: () => lst.seedCatalog(db, now()) }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { server, db, syncLedger, payrunTick, checkListings, readGates, articleTick, articleSweep, dueChecks, alerts, seed, routineTick, chatCleanup } = createApp()
  // The Monday pay run: built at 00:00 Pacific on Mondays, and a payment waiting on Base is followed (every minute)
  setInterval(() => payrunTick().catch((e) => console.error('[team] pay run', e.message)), 60_000).unref()
  // Routines every minute: new tasks at midnight Pacific, unfinished ones closed, the 8 AM list when it is switched on
  setInterval(() => {
    try {
      routineTick()
    } catch (e) {
      console.error('[team] routines', e.message)
    }
  }, 60_000).unref()
  // Telegram alerts every minute (nothing without a bot token)
  setInterval(() => alerts().catch((e) => console.error('[team] telegram alerts', e.message)), 60_000).unref()
  // messages, comments and announcements are kept 12 months: once a day, and once soon after a start
  const tidy = () => {
    try {
      chatCleanup()
    } catch (e) {
      console.error('[team] message cleanup', e.message)
    }
  }
  setTimeout(tidy, 45_000).unref()
  setInterval(tidy, 86_400_000).unref()
  // task checks: X posts read again after 7 days, checks that could not read their source retried (every 30 minutes)
  setInterval(() => dueChecks().catch((e) => console.error('[team] task checks', e.message)), 1_800_000).unref()
  setTimeout(() => dueChecks().catch(() => {}), 90_000).unref()
  // Listing checks every 30 minutes (sent-in links within 6 h, live ones every 7 days); the catalog again once a day.
  setInterval(() => checkListings().catch((e) => console.error('[team] listing checks', e.message)), 1_800_000).unref()
  setTimeout(() => checkListings().catch(() => {}), 120_000).unref()
  // Sites that wait for a product's own public answer (listing-sites.json gates): read every 30 minutes.
  setInterval(() => readGates().catch((e) => console.error('[team] listing gates', e.message)), 1_800_000).unref()
  setTimeout(() => readGates().catch(() => {}), 20_000).unref()
  // Our blogs every 30 minutes, the tasks they give every 5 minutes; published posts are read again every 7 days.
  setInterval(() => articleTick().catch((e) => console.error('[team] articles', e.message)), 1_800_000).unref()
  setTimeout(() => articleTick().catch((e) => console.error('[team] articles', e.message)), 30_000).unref()
  setInterval(articleSweep, 300_000).unref()
  setInterval(seed, 86_400_000).unref()
  // The ledger follows Base every 10 minutes once payouts are open (a read; nothing is sent).
  setInterval(() => syncLedger().catch((e) => console.error('[team] ledger sync', e.message)), 600_000).unref()
  // A consistent copy of the database once a day (SQLite's own VACUUM INTO), for ops/backup.sh to pick up with the volume.
  const snapshot = () => {
    try {
      const dir = path.join(process.env.DATA_DIR || '.', 'backup')
      fs.mkdirSync(dir, { recursive: true })
      const tmp = path.join(dir, 'team.sqlite.new')
      fs.rmSync(tmp, { force: true })
      db.exec(`vacuum into '${tmp.replaceAll("'", "''")}'`)
      fs.renameSync(tmp, path.join(dir, 'team.sqlite'))
    } catch (e) {
      console.error('[team] snapshot failed', e.message)
    }
  }
  setTimeout(snapshot, 60_000).unref()
  setInterval(snapshot, 86_400_000).unref()
  const port = Number(process.env.PORT) || 8080
  server.listen(port, process.env.HOST || '0.0.0.0', () => console.log(`team portal on :${port}`))
}

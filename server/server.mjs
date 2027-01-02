// Production server for self-hosting: serves the built site from dist/ with an
// SPA fallback, handles POST /api/contact and answers GET /api/stats (the live
// cross-venue figures, see stats.mjs). No dependencies beyond Node.
import http from 'node:http'
import { handleIndexNowKey } from './indexnow.mjs'
import { readStats } from './stats.mjs'
import { startStatsWatchdog } from './stats-watchdog.mjs'
import { handlePeddlesOnchain, startPeddlesLoop } from './peddles.mjs'
import { onSnapshot, readGapIndex, readHistory, readHistoryDays, readMovers, readTracker, startTrackerLoop } from './tracker.mjs'
import { shapeMovers } from './movers.mjs'
import { evaluateAlerts, startHolderAlerts } from './alerts.mjs'
import { handleDeepcoreLaunches, handleDeepcoreQuote } from './deepcore.mjs' // retired 2026-11-08: both answer 410
import { alertChannels, handleTelegramWebhook, startPublicChat, startTelegram } from './telegram.mjs'
import { handleMiniApp } from './telegram-miniapp.mjs'
import { handleHolders, startHolderWarm } from './holders.mjs'
import { readHero } from './holders-hero.mjs'
import { handleHolderBadge, handlePartnerLaunch } from './holders-partners.mjs'
import { handleHolderDeep, startDeepRunner } from './holders-deep-routes.mjs'
import { handleGullyPayWebhook } from './gullypay.mjs'
import { handleChainOrders } from './chain-orders.mjs'
import { handleBadgeRoutes } from './badge-routes.mjs'
import { startChannel } from './telegram-channel.mjs'
import { handleBroadcastRedirect, startBroadcasts } from './telegram-broadcast.mjs'
import { ANONYMOUS, PLANS, publicPlans } from './plans.mjs'
import { apiAccess, flushUsage, observe } from './access.mjs'
import { addEnquiry, addToLaunchList } from './store.mjs'
import { notifyIntake, startIntakeDigest } from './intake-notify.mjs'
import { clientIp, DATA_DIR, publicError, readJson } from './http.mjs'
import { handleAdmin } from './admin.mjs'
import { handleGullyAdminRoute } from './admin-auth.mjs'
import { handleEcosystem } from './ecosystem.mjs'
import { handleDiscovery } from './discovery.mjs'
import { headTags, pageMeta, renderHead, robotsFor, sitemapFor } from './seo.mjs'
import { landingAsset, renderLanding, renderProjects } from './landing.mjs'
import { renderAiTools, renderDownloads, renderExplain } from './extra-pages.mjs'
import { productMeta, renderProduct } from './product-pages.mjs'
import { brandsJson } from './brand-registry.mjs'
import { handleBlog } from './blog.mjs'
import { handleOg } from './og.mjs'
import { handleAnalytics } from './analytics.mjs'
import { flushAnalyticsUsage } from './analytics-accounts.mjs'
import { handleDeveloper } from './developer.mjs'
import { handleIpfs } from './ipfs.mjs'
import { handleIpfsAbuse } from './ipfs-abuse.mjs'
import { handleIpfsPins, startIpfsPins } from './ipfs-pins.mjs'
import { handleHub } from './hub.mjs'
import { handleHubProducts } from './hub-products.mjs'
import { handleHubLive } from './hub-live.mjs'
import { handleLabsStats, labsDoc, labsTape, PRODUCTS, startLabsStatsWatchdog } from './labs-stats.mjs'
import { handleBuild, handleBuildCc, startBuild } from './build-desk.mjs'
import { buildMeta, renderBuild } from './build-page.mjs'
import { buildKept } from './build-store.mjs'
import { BUILD_PATH, buildOn } from './build-switch.mjs'
import { withTape } from './tape.mjs'
import { renderCorporate } from './corporate.mjs'
import { renderDocsHomeV2 as renderDocsHome, renderUiKitGuide } from './docs-v2.mjs'
import { handleProductStatus } from './product-status.mjs'
import { API_URL, APP_URL, appTabUrl, holderApiNotice, holderMapsRetired, holderMapsRetiredIcon, ZAYDEN_HOLDERS_HOME, ZAYDEN_URL, zaydenMovedUrl, holderMapsPrimary, holderMapsRoute, holderShortPath, HOLDERMAPS_URL, hostPolicy, isApiHost, isAppHost, isEmbedHost, isHolderMapsHost, isPayHost, isSecurityHost, legalCanonicalPath, MAIN_URL, movedDocsUrl, movedPageUrl, PAY_URL, securityPrimary, securityRoute, SECURITY_URL } from './hosts.mjs'
import { gullyIdConfig } from './gully-id.mjs'
import { handleManifest, HOLDERMAPS_MANIFEST } from './pwa.mjs'
import { brandRootIcon } from './product-brand.mjs'
import { handlePay } from './invoices.mjs'
import { handleGas } from './gas.mjs'
import { handleFeeHistory } from './fee-history.mjs'
import { handleSecurityPublic } from './security-routes.mjs'
import { handleChains } from './chains-waitlist.mjs'
import { startEngine as startSecurityEngine } from './security-engine.mjs'
import { CHAIN_LIST, rpc } from './payments.mjs'
import { treasury } from './plans.mjs'
import { startTreasuryWatch } from './treasury-chains.mjs'
import { geoFor } from './geo.mjs'
import { handleAsk, startAsk } from './ask.mjs'
import { handleExplainTx } from './ai/explain-tx.mjs'
import { handleSurfaces } from './surfaces/index.mjs'
import { handleSolana } from './solana-routes.mjs'
import { GUARD_PUBLIC_ERROR, PaymentGuardError } from './pay-guard.mjs'
import { startFeeProxyMonitor } from './fee-proxy-monitor.mjs'
import { startSecMonitor } from './sec-monitor.mjs'
import { handleScore, startScoreRefresh } from './gully-score.mjs'
import { flushStatus, handleStatus, startStatusLoop } from './status.mjs'
import https from 'node:https'
import net from 'node:net'
import { tendraPage } from './tendra-brand.mjs'
import fs from 'node:fs'
import path from 'node:path'

const PORT = Number(process.env.PORT ?? 8080)
const ROOT = path.resolve(process.env.DIST_DIR ?? 'dist')
const INDEX = path.join(ROOT, 'index.html')
const ASSET_ARCHIVE = path.join(DATA_DIR, 'assets-archive')
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/
const MAX_BODY = 20_000

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, headers)
  res.end(body)
}

// The contact form (landing #contact, /services): at most CONTACT_PER_HOUR posts per address per rolling hour, and a
// honeypot field (`website`, hidden from people) that bots fill: those get a normal-looking 200 and go nowhere.
const CONTACT_PER_HOUR = 5
const contactHits = new Map()
function contactAllowed(ip, now = Date.now()) {
  const hits = (contactHits.get(ip) ?? []).filter((t) => now - t < 3_600_000)
  if (hits.length >= CONTACT_PER_HOUR) return false
  contactHits.set(ip, [...hits, now])
  if (contactHits.size > 5000) contactHits.delete(contactHits.keys().next().value)
  return true
}

function handleContact(req, res) {
  if (!contactAllowed(clientIp(req))) return send(res, 429, JSON.stringify({ ok: false, error: 'Too many messages from this address. Try again in an hour, or write to us on Telegram.' }), { 'Content-Type': 'application/json' })
  let body = ''
  req.on('data', (chunk) => {
    body += chunk
    if (body.length > MAX_BODY) req.destroy()
  })
  req.on('end', async () => {
    let data
    try {
      data = JSON.parse(body)
    } catch {
      return send(res, 400, JSON.stringify({ ok: false }), { 'Content-Type': 'application/json' })
    }
    // Honeypot: a person never sees the field, so anything in it is a bot. Answered like a success, saved nowhere.
    if (typeof data?.website === 'string' && data.website.trim()) return send(res, 200, JSON.stringify({ ok: true }), { 'Content-Type': 'application/json' })
    // An email, or (from the Gully Chains "Message us" box) a Telegram handle instead.
    const handle = typeof data?.telegram === 'string' ? data.telegram.trim() : ''
    const tgOk = /^@?[A-Za-z][A-Za-z0-9_]{4,31}$/.test(handle)
    if (!(EMAIL_RE.test(data?.email ?? '') || (!data?.email && tgOk)) || !Array.isArray(data?.types) || data.types.length === 0) {
      return send(res, 400, JSON.stringify({ ok: false }), { 'Content-Type': 'application/json' })
    }
    // Saved for the admin dashboard (/admin) and announced to the operators' Telegram chat (intake-notify.mjs).
    const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '')
    const enq = { name: str(data.name, 120), email: str(data.email, 254), message: str(data.message, 5000), types: data.types.slice(0, 8).map((t) => str(t, 40)), budget: str(data.budget, 40) }
    if (!enq.email) enq.message = `Telegram: @${handle.replace(/^@/, '')}

${enq.message}`.slice(0, 5000)
    const saved = addEnquiry(enq)
    const told = notifyIntake({ kind: 'contact', title: `New contact form message${enq.name ? ` from ${enq.name}` : ''}`, fields: [['Email', enq.email || '(Telegram, see message)'], ['Interested in', enq.types.join(', ')], ['Budget', enq.budget], ['Message', enq.message]], contact: enq.email || '@' + handle.replace(/^@/, '') })
    // Not on disk: it counts as received only when it reached the operators' chat; otherwise the person is told, and can send it another way.
    if (!saved && !(await told.catch(() => null))?.sent) return send(res, 503, JSON.stringify({ ok: false, error: 'Your message could not be saved. Please write to team@gullylabs.xyz instead.' }), { 'Content-Type': 'application/json' })
    console.log(saved ? 'New enquiry saved' : 'New enquiry not saved on disk, sent to the admin chat')
    send(res, 200, JSON.stringify({ ok: true }), { 'Content-Type': 'application/json' })
  })
}

function serveFile(res, file, method) {
  const ext = path.extname(file)
  // Hashed build assets never change; everything else revalidates.
  const cache = file.includes(`${path.sep}assets${path.sep}`) && /-[\w-]{8}\./.test(file)
    ? 'public, max-age=31536000, immutable'
    : /[\\/](tokens|chains|social)[\\/]/.test(file)
      ? 'public, max-age=86400'
      // the team email signature's pictures: their names and bytes stay (scripts/test-reach.mjs)
      : /[\\/]brand[\\/]email[\\/]/.test(file)
        ? 'public, max-age=2592000'
        : 'no-cache'
  res.writeHead(200, { 'Content-Type': TYPES[ext] ?? 'application/octet-stream', 'Cache-Control': cache })
  if (method === 'HEAD') return res.end()
  fs.createReadStream(file).pipe(res)
}

// The public API may be called from any site (the widget, integrators): read-only GETs, no credentials.
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Max-Age': '86400' }

const notifyHits = new Map()

/* Security headers. The CSP keeps scripts to this origin (no inline scripts exist in the build); styles allow
   inline because React style props need it; connections allow any https/wss origin because the app
   dashboard's wallets and payment checks talk to public RPCs and WalletConnect relays chosen at runtime.
   The admin host and the app may not be framed at all; the main site only by itself.
   The Telegram Mini App (/tg on the main host) also loads Telegram's WebApp SDK from telegram.org and may be
   framed by Telegram Web (web.telegram.org), which shows Mini Apps in an iframe. */
const TG_SDK_URL = 'https://telegram.org/js/telegram-web-app.js'
function securityHeaders(host, pathname = '/') {
  const local = /^(localhost|127.0.0.1|[::1])$/.test(host)
  const pay = isPayHost(host)
  const strict = host.startsWith('admin.') || isAppHost(host) || pay
  // The docs host runs the widget's live examples, which load https://embed.gullylabs.xyz/widget.js (and, for older snippets, https://gullylabs.xyz/widget.js) (its
  // reads of /api/tracker and the logos are covered by connect-src https: and img-src https:).
  const docs = host.startsWith('docs.') || local
  const miniApp = !strict && !host.startsWith('docs.') && (pathname === '/tg' || pathname.startsWith('/tg/'))
  // The embeddable Holder Map (widget.js) is the one page any site may frame.
  const embed = !strict && !host.startsWith('docs.') && pathname.startsWith('/embed/')
  // pay. and embed. load nothing from third parties: no analytics beacon, no Cloudflare insights.
  const bare = pay || isEmbedHost(host)
  // Sign in with Oriden loads the Oriden SDK (https://gullyid.xyz/sdk/v1.js) on the app host only (connect-src and
  // img-src already allow https:); the sign-in itself
  // runs in a popup on that origin (COOP below keeps same-origin-allow-popups, so the popup can answer).
  const gullyId = (isAppHost(host) || local) && gullyIdConfig().enabled ? ` ${new URL(gullyIdConfig().url).origin}` : ''
  const csp = [
    "default-src 'self'",
    // Cloudflare Web Analytics is enabled on the zone and injects its beacon into every page.
    bare ? "script-src 'self'" : `script-src 'self' https://static.cloudflareinsights.com https://analytics.gullylabs.xyz${docs ? ' https://gullylabs.xyz https://embed.gullylabs.xyz' : ''}${miniApp ? ` ${TG_SDK_URL}` : ''}${gullyId}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    "connect-src 'self' https: wss:",
    // The checkout frames nothing but WalletConnect's verification page; every other host keeps https:.
    pay ? 'frame-src https://verify.walletconnect.org https://verify.walletconnect.com' : 'frame-src https:',
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    `frame-ancestors ${strict ? "'none'" : embed ? '*' : miniApp ? "'self' https://web.telegram.org" : "'self'"}`,
    ...(local ? [] : ['upgrade-insecure-requests']),
  ].join('; ')
  return {
    ...(local ? {} : { 'Strict-Transport-Security': 'max-age=31536000; includeSubDomains' }),
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': pay ? 'no-referrer' : 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    // Wallet popups (Coinbase Wallet, WalletConnect) need to talk back to the opener.
    'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
    // X-Frame-Options cannot name another origin; the Mini App relies on frame-ancestors alone.
    ...(miniApp || embed ? {} : { 'X-Frame-Options': strict ? 'DENY' : 'SAMEORIGIN' }),
    'Content-Security-Policy': csp,
  }
}

/* A handler that throws answers 500 instead of leaving the request hanging. A payment instruction refused by the
   fee-proxy guard (pay-guard.mjs PaymentGuardError, already logged there) is one such case: nothing is emitted. */
const server = http.createServer(async (req, res) => {
  try {
    await handleRequest(req, res)
  } catch (e) {
    if (!(e instanceof PaymentGuardError)) console.error(`request ${req.method} ${String(req.url ?? '').split('?')[0]}:`, e?.stack ?? e)
    if (!res.headersSent) send(res, 500, JSON.stringify({ error: e instanceof PaymentGuardError ? GUARD_PUBLIC_ERROR : 'Internal error.' }), { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
    else res.destroy()
  }
})

async function handleRequest(req, res) {
  const url = new URL(req.url ?? '/', 'http://localhost')

  // Hosts. The admin dashboard and its API live on admin.gullylabs.xyz only: on any other public host
  // /admin is a permanent redirect and /api/admin is not found. localhost keeps both for development.
  const host = String(req.headers.host ?? '').split(':')[0].toLowerCase()
  const isLocal = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(host)
  const isAdmin = host.startsWith('admin.')
  // The blog is self-hosted Ghost in its own container; every path on its host goes there.
  if (handleIndexNowKey(req, res, url)) return
  // www.gullylabs.xyz (and www. of any host not handled below): 301 to the bare host, path and query kept. holdermaps.xyz
  // and gullysecurity.xyz handle their own www. in hosts.mjs.
  if (host.startsWith('www.') && !isHolderMapsHost(host) && !isSecurityHost(host) && (req.method === 'GET' || req.method === 'HEAD')) {
    return send(res, 301, '', { Location: `https://${host.slice(4)}${url.pathname}${url.search}`, 'Cache-Control': 'public, max-age=3600' })
  }
  if (host.startsWith('blog.')) return handleBlog(req, res, url)
  // Gully Analytics (Umami fork) in its own container; every path on its host goes there.
  if (host.startsWith('analytics.')) return handleAnalytics(req, res)
  // Security headers for everything this server answers itself (the blog and analytics set their own).
  for (const [k, v] of Object.entries(securityHeaders(host, url.pathname))) res.setHeader(k, v)
  // /pay alone (no checkout id) was Gully Pay's product page: gullypay.xyz, in one hop from every host. Without this the
  // main host sent it to pay.gullylabs.xyz/pay, whose host policy sent it back to gullylabs.xyz/pay (a loop).
  if (!isLocal && /^\/pay\/?$/.test(url.pathname) && (req.method === 'GET' || req.method === 'HEAD')) {
    return send(res, 301, '', { Location: movedPageUrl('/pay'), 'Cache-Control': 'public, max-age=3600' })
  }
  // Service hosts (hosts.mjs): pay. and embed. answer only their own pages and APIs, api. only /api/*.
  const policy = hostPolicy(host, url.pathname)
  if (policy === 'redirect') {
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 404, JSON.stringify({ error: 'not found' }), { 'Content-Type': 'application/json' })
    return send(res, 301, '', { Location: MAIN_URL + url.pathname + url.search, 'Cache-Control': 'public, max-age=3600' })
  }
  // holdermaps.xyz (hosts.mjs): the Holder Map at the root with short paths, its API on the same origin; www. and
  // /holders/... 301 to the short address, any other page 301s to gullylabs.xyz.
  // HolderMaps is part of Zayden (HOLDERMAPS_RETIRED=1, owner 2026-12-20): pages 301 to the matching Zayden page; the
  // data API, embed, widget and badges keep answering with a deprecation notice (hosts.mjs holderApiNotice).
  if (holderMapsRetired() && (req.method === 'GET' || req.method === 'HEAD')) {
    const onHm = isHolderMapsHost(host)
    // The old host's own icons and manifest keep answering 200 (hosts.mjs HOLDERMAPS_RETIRED_ICONS).
    const icon = onHm ? holderMapsRetiredIcon(url.pathname) : null
    if (icon === 'manifest') return send(res, 200, req.method === 'HEAD' ? '' : JSON.stringify(HOLDERMAPS_MANIFEST), { 'Content-Type': 'application/manifest+json; charset=utf-8', 'Cache-Control': 'public, max-age=3600' })
    if (icon) {
      const file = path.join(ROOT, icon)
      if (file.startsWith(ROOT + path.sep) && fs.existsSync(file)) return serveFile(res, file, req.method)
    }
    if (onHm || (!isLocal && !isAdmin && !host.startsWith('docs.'))) {
      const to = zaydenMovedUrl(url.pathname, onHm) ?? (onHm && url.pathname === '/sitemap.xml' ? `${ZAYDEN_URL}/sitemap.xml` : null) ?? (onHm && !url.pathname.startsWith('/api/') && !url.pathname.startsWith('/embed/') && !url.pathname.startsWith('/assets/') && !/\.[a-z0-9]+$/i.test(url.pathname) ? ZAYDEN_HOLDERS_HOME : null)
      if (to) return send(res, 301, '', { Location: to, 'Cache-Control': 'public, max-age=3600' })
    }
    if (url.pathname.startsWith('/api/holders')) for (const [k, v] of Object.entries(holderApiNotice(url.pathname))) res.setHeader(k, v)
  }
  if (isHolderMapsHost(host)) {
    const hm = holderMapsRoute(host, url.pathname, url.search)
    // A path that is no page on gullylabs.xyz either (a mistyped token address, an unknown chain, a dead link) is
    // HolderMaps' own 404 here, with its mascot, rather than a hop to the main site's 404 (redesign 2026-10-26).
    if (hm.kind === 'redirect' && hm.location.startsWith(MAIN_URL) && (req.method === 'GET' || req.method === 'HEAD') && !mainSitePage(url.pathname)) hm.kind = 'allow'
    if (hm.kind === 'redirect') {
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 404, JSON.stringify({ error: 'not found' }), { 'Content-Type': 'application/json' })
      return send(res, 301, '', { Location: hm.location, 'Cache-Control': 'public, max-age=3600' })
    }
    if (hm.kind === 'deny') return send(res, 404, JSON.stringify({ error: 'not found' }), { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
  } else if (holderMapsPrimary() && !isLocal && !isAdmin && !host.startsWith('docs.') && (req.method === 'GET' || req.method === 'HEAD')) {
    // Once holdermaps.xyz is the Holder Map's home (HOLDERMAPS_PRIMARY), the main site's Holder Map pages move there
    // for good. Only the pages: /api/holders/*, /embed/holders/*, widget.js and the badges stay put.
    const short = holderShortPath(url.pathname)
    if (short) return send(res, 301, '', { Location: HOLDERMAPS_URL + short + url.search, 'Cache-Control': 'public, max-age=3600' })
  }
  // gullysecurity.xyz (hosts.mjs): the Security pages at the root with short paths, their API on the same origin; www.
  // and /security/... 301 to the short address, any other page 301s to gullylabs.xyz.
  const isSecurity = isSecurityHost(host)
  // SECURITY_PRIMARY=1 (2026-10-25): Gully Security is its own app (gully-labs/gully-security) on gullysecurity.xyz.
  // This server stops answering that host (421: the request reached the wrong server; DNS points at the new app).
  if (isSecurity && securityPrimary()) return send(res, 421, 'gullysecurity.xyz is served by the Gully Security app, not by gully-web.', { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' })
  if (isSecurity) {
    const sr = securityRoute(host, url.pathname, url.search)
    if (sr.kind === 'redirect') {
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 404, JSON.stringify({ error: 'not found' }), { 'Content-Type': 'application/json' })
      return send(res, 301, '', { Location: sr.location, 'Cache-Control': 'public, max-age=3600' })
    }
    if (sr.kind === 'deny') return send(res, 404, JSON.stringify({ error: 'not found' }), { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
  } else if (securityPrimary() && !isLocal && !isAdmin && !host.startsWith('docs.') && !isHolderMapsHost(host) && (req.method === 'GET' || req.method === 'HEAD')) {
    // Once gullysecurity.xyz is Security's home (SECURITY_PRIMARY), the main site's Security pages move there for
    // good. Only the pages: /api/security/*, /api/developer/security/*, the report badges and Gully Pay stay put.
    // Path preserved: the standalone app answers the old /security/* paths itself.
    if (url.pathname === '/security' || url.pathname.startsWith('/security/')) return send(res, 301, '', { Location: SECURITY_URL + url.pathname + url.search, 'Cache-Control': 'public, max-age=3600' })
  }
  // embed.: widget.js, the iframe pages and badges are read by other sites: open CORS for GET, and this host sets no cookies.
  if (isEmbedHost(host)) {
    for (const [k, v] of Object.entries(CORS)) res.setHeader(k, v)
    if (req.method === 'OPTIONS') return send(res, 204, '')
  }
  // pay.: private by link, never indexed.
  if (isPayHost(host)) res.setHeader('X-Robots-Tag', 'noindex, nofollow')
  if (policy === 'deny') return send(res, 404, JSON.stringify({ error: 'not found' }), { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
  // The pay pages moved to pay.gullylabs.xyz: old /pay/ links 301 there (GET and HEAD only, path and query kept).
  if (!isLocal && !isPayHost(host) && /^\/pay\/./.test(url.pathname) && (req.method === 'GET' || req.method === 'HEAD')) {
    return send(res, 301, '', { Location: PAY_URL + url.pathname + url.search, 'Cache-Control': 'public, max-age=3600' })
  }
  // The public API stays served on every host (POSTs and existing integrations cannot follow a redirect);
  // its canonical home is api.gullylabs.xyz, with the same paths.
  if (!isLocal && !isApiHost(host) && url.pathname.startsWith('/api/')) {
    // Keep a Link the HolderMaps deprecation notice set (its successor on the Zayden API) next to the canonical one.
    const prev = res.getHeader('Link')
    res.setHeader('Link', `<${API_URL}${url.pathname}>; rel="canonical"${prev ? `, ${prev}` : ''}`)
  }
  // No public host names the admin console (owner 2026-11-10: no admin or internal data on live public sites):
  // /admin there is a plain 404, not a redirect to the console's host.
  if (!isAdmin && !isLocal && (url.pathname === '/admin' || url.pathname.startsWith('/admin/'))) {
    return send(res, 404, 'Not found', { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' })
  }
  // Products on their own domains (hosts.mjs movedPageUrl / movedDocsUrl): their old pages here, and their docs pages
  // on docs.gullylabs.xyz, answer 301 to the product's own domain (GET/HEAD; the APIs, embeds and badges never move).
  if (!isLocal && !isAdmin && (req.method === 'GET' || req.method === 'HEAD')) {
    const moved = host.startsWith('docs.') ? movedDocsUrl(url.pathname) : isHolderMapsHost(host) || isSecurity ? null : movedPageUrl(url.pathname)
    if (moved) return send(res, 301, '', { Location: moved, 'Cache-Control': 'public, max-age=3600' })
  }
  // The Gully Labs App (the app dashboard) lives on app.gullylabs.xyz (hosts.mjs). Elsewhere /app and the
  // retired /developers path answer 301 to https://app.gullylabs.xyz/; on that host any other page belongs
  // to the main site.
  const isApp = isAppHost(host)
  const isPage = url.pathname !== '/healthz' && !url.pathname.startsWith('/api/') && !url.pathname.startsWith('/assets/') && !(/\.[a-z0-9]+$/i.test(url.pathname) && !/^\/(?:tracker|holders)\/[a-z0-9-]+\/[A-Z]+\.[A-Z]$/.test(url.pathname))
  if (!isApp && !isLocal && /^\/(app|developers)(\/|$)/.test(url.pathname)) {
    return send(res, 301, '', { Location: `${APP_URL}/`, 'Cache-Control': 'public, max-age=3600' })
  }
  // Create a chain signs in with Oriden, so it lives on the app host (the only host whose CSP loads the Oriden SDK).
  const createChain = /^\/create-chain(\/|$)/.test(url.pathname)
  if (createChain && !isApp && !isLocal) return send(res, 301, '', { Location: APP_URL + url.pathname + url.search, 'Cache-Control': 'public, max-age=3600' })
  if (isApp && isPage && url.pathname !== '/' && !createChain) {
    // A dashboard page by path (/keys, /billing/plans, /dashboard): that page of the app, not a gullylabs.xyz 404.
    const tab = appTabUrl(url.pathname)
    if (tab) return send(res, 301, '', { Location: tab, 'Cache-Control': 'public, max-age=3600' })
    return send(res, 301, '', { Location: 'https://gullylabs.xyz' + url.pathname + url.search, 'Cache-Control': 'public, max-age=3600' })
  }
  // The docs live on their own host; /docs on the main site moves there, path kept.
  if (!isLocal && !host.startsWith('docs.') && (url.pathname === '/docs' || url.pathname.startsWith('/docs/'))) {
    return send(res, 301, '', { Location: 'https://docs.gullylabs.xyz' + (url.pathname.slice(5) || '/'), 'Cache-Control': 'public, max-age=3600' })
  }
  // PeddleQuest is retired from this site (owner, 2026-12-08): its old page and share image go to /projects.
  if (/^\/projects\/peddlequest\/?$/i.test(url.pathname) || url.pathname === '/social/og-project-peddlequest.png') {
    return send(res, 301, '', { Location: '/projects', 'Cache-Control': 'public, max-age=3600' })
  }
  // The merchant terms' old address (linked from early checkouts) moves to /legal/merchant-terms for good.
  if (url.pathname === '/gully-pay/merchant-terms' || url.pathname === '/gully-pay/merchant-terms/') {
    return send(res, 301, '', { Location: '/legal/merchant-terms', 'Cache-Control': 'public, max-age=86400' })
  }
  // The scan terms live with the other legal pages; /security/terms is the short address the scan pages use.
  if (url.pathname === '/security/terms' || url.pathname === '/security/terms/') {
    return send(res, 301, '', { Location: '/legal/scan-terms', 'Cache-Control': 'public, max-age=86400' })
  }
  // The policies live at their short addresses (hosts.mjs legalCanonicalPath, 2026-11-03): /legal/terms, /legal/privacy
  // and a trailing slash answer 301 to /terms and /privacy, on gullylabs.xyz and (for HolderMaps' own) holdermaps.xyz.
  // (Not on gullysecurity.xyz, where /terms is the scan terms page.)
  const legal = isSecurity ? null : legalCanonicalPath(url.pathname)
  if (legal && legal !== url.pathname && (req.method === 'GET' || req.method === 'HEAD')) return send(res, 301, '', { Location: legal + url.search, 'Cache-Control': 'public, max-age=86400' })
  if (handleDiscovery(req, res, url)) return
  // The landing scripts.
  if (url.pathname === '/landing/live.js' || url.pathname === '/landing/graphs.mjs' || url.pathname === '/landing/fx.js' || url.pathname === '/landing/product.js') return send(res, 200, landingAsset(url.pathname), { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' })
  // The new landing is the home page of gullylabs.xyz (owner, 2026-11-08), with the home page's head tags. The old unlinked
  // preview path redirects to it. Other hosts keep their own home pages.
  if (url.pathname === '/preview/landing' && host === 'gullylabs.xyz' && (req.method === 'GET' || req.method === 'HEAD')) return send(res, 301, '', { Location: '/', 'Cache-Control': 'public, max-age=300' })
  // Any other host (local runs, the suite) still serves the preview path, noindex, so the page can be tested without the live host name.
  if (url.pathname === '/preview/landing') {
    const meta = pageMeta(host, url.pathname)
    if (meta.found) return send(res, 200, withTape(await renderLanding(headTags(meta), null, { preview: true }), 'page', labsTape()), { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Robots-Tag': 'noindex' })
  }
  // docs.gullylabs.xyz home (stale audit 2026-12-20): the A · Board docs map, every product's docs host and status from the
  // Gully registry (server/docs-home.mjs). /preview/docs-home serves it on any other host (local runs, the suite).
  if (url.pathname === '/' && host.startsWith('docs.') && (req.method === 'GET' || req.method === 'HEAD')) {
    const meta = pageMeta(host, '/')
    if (meta.found) return send(res, 200, renderDocsHome(headTags(meta)), { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' })
  }
  // Design System v2 guide "Use the Gully Labs UI kit" (server/docs-v2.mjs), on the docs host; /preview/docs-ui-kit elsewhere.
  if ((url.pathname === '/ui-kit' && host.startsWith('docs.')) || url.pathname === '/preview/docs-ui-kit') {
    if (req.method === 'GET' || req.method === 'HEAD') {
      const meta = pageMeta('docs.gullylabs.xyz', '/ui-kit')
      const pv = url.pathname.startsWith('/preview/')
      if (meta.found) return send(res, 200, renderUiKitGuide(headTags(meta), { analytics: !pv }), { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', ...(pv ? { 'X-Robots-Tag': 'noindex' } : {}) })
    }
  }
  if (url.pathname === '/preview/docs-home' && (req.method === 'GET' || req.method === 'HEAD')) {
    const meta = pageMeta('docs.gullylabs.xyz', '/')
    if (meta.found) return send(res, 200, renderDocsHome(headTags(meta), { analytics: false }), { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Robots-Tag': 'noindex' })
  }
  // Home page since 2026-12-18: the corporate Board (owner pick "A · Board"): company line, Follow on X, Open app and the
  // live stats of every product (server/corporate.mjs). /preview/corporate serves it on any other host (local runs, the suite).
  if (url.pathname === '/' && host === 'gullylabs.xyz' && (req.method === 'GET' || req.method === 'HEAD')) {
    const meta = pageMeta(host, '/')
    if (meta.found) return send(res, 200, withTape(await renderCorporate(headTags(meta)), 'v2', labsTape()), { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' })
  }
  if (url.pathname === '/preview/corporate' && (req.method === 'GET' || req.method === 'HEAD')) {
    const meta = pageMeta(host, '/preview/landing')
    if (meta.found) return send(res, 200, withTape(await renderCorporate(headTags(meta), { analytics: false }), 'v2', labsTape()), { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Robots-Tag': 'noindex' })
  }
  // /projects (owner, 2026-11-20): every Gully project and product that is not a service of the app, drawn by the server
  // like the home page. Local runs (and the suite) serve it too; the other hosts send /projects to the main site.
  if (url.pathname.replace(/(.)\/+$/, '$1') === '/projects' && (req.method === 'GET' || req.method === 'HEAD') && !isAppHost(host) && !isHolderMapsHost(host) && !isSecurityHost(host) && !host.startsWith('docs.') && !host.startsWith('admin.')) {
    const meta = pageMeta(host, '/projects')
    if (meta.found) return send(res, 200, withTape(tendraPage(await renderProjects(headTags(meta)), url.pathname), 'v2', labsTape()), { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' })
  }
  // /downloads, /explain, /ai-tools (2026-11-27, design lane): server-drawn on the same frame (server/extra-pages.mjs).
  const extraPath = url.pathname.replace(/(.)\/+$/, '$1')
  const extra = { '/downloads': renderDownloads, '/explain': renderExplain, '/ai-tools': renderAiTools }[extraPath]
  if (extra && (req.method === 'GET' || req.method === 'HEAD') && !isAppHost(host) && !isHolderMapsHost(host) && !isSecurityHost(host) && !host.startsWith('docs.') && !host.startsWith('admin.')) {
    const meta = pageMeta(host, extraPath)
    if (meta.found) return send(res, 200, withTape(tendraPage(extra(headTags(meta), { doc: labsDoc() }), url.pathname), extraPath === '/explain' ? 'page' : 'v2', labsTape()), { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' })
  }
  // /build-with-us (BUILD_WITH_US, off by default): the brief form and the booking. Off: nobody owns the path, unless requests are
  // still kept: then it is the page where a private link deletes one. no-transform and
  // no-store: nothing between us and the visitor adds a script to a page where people type their contact details.
  if (extraPath === BUILD_PATH && (buildOn() || buildKept()) && (req.method === 'GET' || req.method === 'HEAD') && (host === 'gullylabs.xyz' || isLocal)) {
    return send(res, 200, renderBuild(headTags(buildMeta()), { doc: labsDoc(), products: PRODUCTS }), { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store, no-transform' })
  }
  // One page per product and per Gully Core build, on the shared template: preview only, noindex, until the owner flips them.
  const preview = /^\/preview\/(products|build)\/([a-z0-9-]+)$/.exec(url.pathname)
  if (preview && (req.method === 'GET' || req.method === 'HEAD')) {
    const kind = preview[1] === 'build' ? 'build' : 'product'
    const m = productMeta(kind, preview[2])
    if (m) return send(res, 200, withTape(await renderProduct(headTags({ ...pageMeta(host, '/preview/landing'), title: m.title, description: m.description }), kind, preview[2]), 'page', labsTape()), { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Robots-Tag': 'noindex' })
  }
  if (url.pathname === '/robots.txt') return send(res, 200, robotsFor(host), { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' })
  if (url.pathname === '/sitemap.xml') {
    const map = sitemapFor(host)
    if (!map) return send(res, 404, '', { 'Cache-Control': 'public, max-age=3600' })
    return send(res, 200, map, { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' })
  }
  // The web app manifest, one per host (pwa.mjs): the site's, the app's, none for admin and docs.
  if (handleManifest(req, res, url, host)) return
  if (isAdmin) res.setHeader('X-Robots-Tag', 'noindex, nofollow')
  // Sign in with Oriden for the admin dashboard (admin-auth.mjs): a full-page redirect flow, admin host only.
  if (isAdmin && url.pathname.startsWith('/auth/gully/') && (await handleGullyAdminRoute(req, res, url))) return

  if (url.pathname.startsWith('/api/admin/')) {
    if (!isAdmin && !isLocal) return send(res, 404, JSON.stringify({ error: 'not found' }), { 'Content-Type': 'application/json' })
    if (await handleAdmin(req, res, url)) return
    return send(res, 404, JSON.stringify({ error: 'not found' }), { 'Content-Type': 'application/json' })
  }
  if (url.pathname.startsWith('/api/developer/')) {
    if (await handleDeveloper(req, res, url)) return
    return send(res, 404, JSON.stringify({ error: 'not found' }), { 'Content-Type': 'application/json' })
  }
  // Zayden on other surfaces (Discord, Farcaster, Telegram Mini App, embed, account links): surfaces/index.mjs, each off until its flag is 1.
  if (/^\/(api\/(discord|farcaster|surfaces|ask\/embed|tg\/ask)|embed\/ask|\.well-known\/farcaster\.json)/.test(url.pathname) && (await handleSurfaces(req, res, url))) return
  // The Telegram Mini App's API (telegram-miniapp.mjs): initData-authenticated, 404 without a bot token.
  if (url.pathname.startsWith('/api/tg/')) return void (await handleMiniApp(req, res, url))
  // Telegram's webhook (telegram.mjs): 404 unless the bot is configured and the secret path matches.
  if (url.pathname.startsWith('/api/telegram/')) return void (await handleTelegramWebhook(req, res, url))
  // Tracked links in bot broadcasts (telegram-broadcast.mjs): count one open, redirect to the broadcast's own button URL.
  if (url.pathname.startsWith('/r/')) return void handleBroadcastRedirect(req, res, url)
  // Which alert delivery channels this server offers (the pricing page and the docs read it). Public.
  // The products on their own domains: Gully Pay's and Railhaus's own public status, for the hub's cards (product-status.mjs).
  if (url.pathname === '/api/products/status') return void (await handleProductStatus(req, res, url, send))
  // What is live across Gully (hub.mjs): every public surface probed, Gully Quests, x402 networks, the RPC gateway, the status page.
  if (url.pathname === '/api/hub') return void (await handleHub(req, res, url, send))
  // Per-product chart data (hub-products.mjs): Gully Chain by hour, indexer activity, Gully Bridge, HolderMaps, Gully Security.
  if (url.pathname === '/api/hub/products') return void (await handleHubProducts(req, res, url, send))
  // The landing's cross-origin sources (hub-live.mjs): Oriden stats, Gully Pay status, Railhaus status.json, the indexer.
  if (url.pathname === '/api/hub/live') return void (await handleHubLive(req, res, url, send))
  if (url.pathname === '/api/labs/stats') return void (await handleLabsStats(req, res, url, send))
  // Gully IPFS (ipfs.mjs): repo size, pinned CIDs and gateway health, read from the node over the docker network. Public.
  // Self-serve pinning (ipfs-pins.mjs): the Pinning Service API at /api/ipfs/psa, uploads, and the replica's sync routes.
  if (url.pathname.startsWith('/api/ipfs/')) {
    if (await handleIpfsAbuse(req, res, url)) return
    if (await handleIpfsPins(req, res, url)) return
    if (await handleIpfs(req, res, url, send)) return
    return send(res, 404, JSON.stringify({ error: 'not found' }), { 'Content-Type': 'application/json' })
  }
  // The product brand registry (brand-registry.mjs): each product's official kit icon and logo, with its SHA-256. Public.
  if (url.pathname === '/api/brands') return send(res, 200, JSON.stringify(brandsJson()), { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=300', 'Access-Control-Allow-Origin': '*' })
  if (url.pathname === '/api/alerts/channels') {
    if (req.method !== 'GET') return send(res, 405, '', { Allow: 'GET' })
    return send(res, 200, JSON.stringify(await alertChannels()), { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60', 'Access-Control-Allow-Origin': '*' })
  }
  // /api/deepcore/*: RETIRED 2026-11-08 (owner). Both answer 410 with a pointer to gullycore.xyz; kept so old clients get a clear answer.
  if (url.pathname === '/api/deepcore/quote') return void (await handleDeepcoreQuote(req, res, url, geoFor(req, isLocal)))
  if (url.pathname === '/api/deepcore/launches') return void (await handleDeepcoreLaunches(req, res, url))
  if (url.pathname.startsWith('/api/logo/') || url.pathname === '/api/logo') return void (await (await import('./token-logos.mjs')).handleLogo(req, res, url)) // token logos (token-logos.mjs), public, cached
  // Solana (solana-routes.mjs): the RPC proxy and the Solana Pay reference lookup.
  if (url.pathname.startsWith('/api/solana/')) {
    if (await handleSolana(req, res, url, geoFor(req, isLocal))) return
    return send(res, 404, JSON.stringify({ error: 'not found' }), { 'Content-Type': 'application/json' })
  }
  // The Gully Score (gully-score.mjs): the public index, one contract's score, and its embeddable badge.
  // Once Security is its own app (SECURITY_PRIMARY), /api/score* is answered by it: GET/HEAD are proxied (old clients
  // keep working without following a cross-origin redirect), anything else is a 308 to the same path there.
  if (securityPrimary() && !isLocal && (url.pathname === '/api/score' || url.pathname.startsWith('/api/score/'))) return void (await proxyScore(req, res, url))
  if (url.pathname === '/api/score' || url.pathname.startsWith('/api/score/') || (url.pathname.startsWith('/score/') && url.pathname.endsWith('/badge.svg'))) {
    if (await handleScore(req, res, url)) return
    return send(res, 404, JSON.stringify({ error: 'not found' }), { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' })
  }
  // Gully Ask (ask.mjs): POST /api/ask, GET /api/ask/status and POST /api/ask/feedback.
  // Its status is public and read-only: the docs host reads it cross-origin.
  if (url.pathname === '/api/ask/status' || url.pathname === '/api/ask/knowledge') res.setHeader('Access-Control-Allow-Origin', '*')
  if (url.pathname === '/api/ask' || url.pathname === '/api/ask/status' || url.pathname === '/api/ask/knowledge' || url.pathname === '/api/ask/feedback') return void (await handleAsk(req, res, url))
  // Zayden Explain this transaction (ai/explain-tx.mjs): 404 unless AI_EXPLAIN_TX=1.
  if (url.pathname === '/api/ai/explain-tx') return void (await handleExplainTx(req, res, url))

  // Gully Pay gas costs per chain, cached (gas.mjs): the app's Merchant tab reads it. Public.
  if (url.pathname === '/api/pay/gas') {
    // Public and read-only: the docs host reads it cross-origin (writeHead keeps headers set here).
    res.setHeader('Access-Control-Allow-Origin', '*')
    return void (await handleGas(req, res))
  }
  // Gully Pay: public invoice pages read and pay through here (invoices.mjs).
  if (url.pathname.startsWith('/api/pay/')) {
    if (await handlePay(req, res, url)) return
    return send(res, 404, JSON.stringify({ error: 'not found' }), { 'Content-Type': 'application/json' })
  }
  // Base fee history of the Gully L3's candidate parent chains (fee-history.mjs), for the docs chart. Public.
  if (url.pathname === '/api/chain/fee-history') return void (await handleFeeHistory(req, res))
  // Public status (status.mjs): every check, 24 h of uptime per component and the incident history.
  if (url.pathname === '/api/status') return void (await handleStatus(req, res))
  // Gully Security (security-routes.mjs): published reports, the scan counter, review requests.
  if (url.pathname.startsWith('/api/chains/')) return void ((await handleChains(req, res, url)) || send(res, 404, JSON.stringify({ error: 'not found' }), { 'Content-Type': 'application/json' }))
  if (url.pathname.startsWith('/api/security/')) return void ((await handleSecurityPublic(req, res, url)) || send(res, 404, JSON.stringify({ error: 'not found' }), { 'Content-Type': 'application/json' }))
  // Holder Map partners (holders-partners.mjs): launch.created in (own key limits) and the cached-only health badge.
  if (url.pathname === '/api/partners/launch') return void (await handlePartnerLaunch(req, res))
  if (url.pathname.startsWith('/api/holders/') && url.pathname.endsWith('/badge.svg') && (await handleHolderBadge(req, res, url))) return
  // Gully Pay's signed merchant webhook (gullypay.mjs): checkout.session.* events, the signature is the auth.
  if (url.pathname === '/api/gullypay/webhook') return void (await handleGullyPayWebhook(req, res))
  // Create a chain (chain-orders.mjs): the offer, orders, and their own signed Gully Pay webhook.
  if (url.pathname === '/api/chain-orders' || url.pathname.startsWith('/api/chain-orders/')) return void ((await handleChainOrders(req, res, url)) || send(res, 404, JSON.stringify({ error: 'not found' }), { 'Content-Type': 'application/json' }))
  // Holder Map Deep check (holders-deep-routes.mjs): paid per token through Gully Pay.
  if (url.pathname === '/api/holders/deep' || url.pathname.startsWith('/api/holders/deep/')) return void (await handleHolderDeep(req, res, url))
  // Badges (badge-routes.mjs): the Holder Map badge and "Built by Gully Labs". Open and cacheable, never metered.
  if (url.pathname.startsWith('/badges/')) {
    if (await handleBadgeRoutes(req, res, url)) return
    return send(res, 404, JSON.stringify({ error: 'not found' }), { 'Content-Type': 'application/json' })
  }
  let access = null
  // /api/plans is metered like the tracker (P2-22): it is in access.mjs ENDPOINTS, so a key's dashboard counts it.
  if (url.pathname.startsWith('/api/tracker') || url.pathname.startsWith('/api/holders/') || url.pathname === '/api/plans') {
    if (req.method === 'OPTIONS') return send(res, 204, '', CORS)
    access = apiAccess(req)
    // Keyed requests are recorded (status class, latency) for the holder's dashboard once answered.
    observe(req, res, access.keyId)
    if (!access.ok) {
      return send(res, access.status, JSON.stringify({ error: access.error }), { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...CORS, ...(access.retryAfter ? { 'Retry-After': String(access.retryAfter) } : {}) })
    }
    if (access.limit) {
      res.setHeader('X-RateLimit-Limit', String(access.limit))
      res.setHeader('X-RateLimit-Remaining', String(access.remaining))
    }
    for (const [k, v] of Object.entries(CORS)) res.setHeader(k, v)
  }

  // Holder Map (holders.mjs): who holds a token or a stock token, with the same key limits as the tracker.
  if (url.pathname.startsWith('/api/holders/')) {
    // The front page's map on holdermaps.xyz, never waiting on a build (holders-hero.mjs).
    if (url.pathname === '/api/holders/hero') {
      if (req.method !== 'GET') return send(res, 405, '', { Allow: 'GET' })
      const hero = readHero()
      return send(res, 200, JSON.stringify(hero), { 'Content-Type': 'application/json', 'Cache-Control': hero.state === 'ok' ? 'public, max-age=60' : 'no-store', 'Access-Control-Allow-Origin': '*' })
    }
    if (await handleHolders(req, res, url, access)) return
    return send(res, 404, JSON.stringify({ error: 'not found' }), { 'Content-Type': 'application/json' })
  }

  // "Notify me" on a project still in the lab: saves the email to the launch list (admin dashboard).
  if (url.pathname === '/api/notify') {
    if (req.method !== 'POST') return send(res, 405, '', { Allow: 'POST' })
    const ip = clientIp(req)
    const hits = (notifyHits.get(ip) ?? []).filter((t) => Date.now() - t < 3_600_000)
    if (hits.length >= 10) return send(res, 429, JSON.stringify({ error: 'Too many sign-ups from this address. Try again later.' }), { 'Content-Type': 'application/json' })
    notifyHits.set(ip, [...hits, Date.now()])
    const body = await readJson(req, 2_000)
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase().slice(0, 254) : ''
    const slot = typeof body?.slot === 'string' && /^\d{2}$/.test(body.slot) ? body.slot : null
    if (!EMAIL_RE.test(email) || !slot) return send(res, 400, JSON.stringify({ error: 'A valid email is required.' }), { 'Content-Type': 'application/json' })
    const added = addToLaunchList(email, slot)
    return send(res, 200, JSON.stringify({ ok: true, alreadyOnList: !added }), { 'Content-Type': 'application/json' })
  }
  // "Build with us" (build-desk.mjs): the brief, the booking and the counts for Gully Command Center. Main site only, off = 404 below.
  if ((host === 'gullylabs.xyz' || isLocal) && ((await handleBuild(req, res, url)) || handleBuildCc(req, res, url))) return
  // Ecosystem page: the launchpad registry and "List your launchpad" submissions (ecosystem.mjs; stored, never auto-listed).
  if (url.pathname === '/api/ecosystem' || url.pathname.startsWith('/api/ecosystem/')) {
    if (await handleEcosystem(req, res, url)) return
    return send(res, 404, JSON.stringify({ error: 'not found' }), { 'Content-Type': 'application/json' })
  }
  if (url.pathname === '/api/contact') {
    if (req.method !== 'POST') return send(res, 405, '', { Allow: 'POST' })
    return handleContact(req, res)
  }
  // Fair-price tracker. Both answers are cacheable at the edge: every visitor shares one upstream read
  // per refresh, however many there are.
  if (url.pathname === '/api/tracker') {
    if (req.method !== 'GET') return send(res, 405, '', { Allow: 'GET' })
    return readTracker().then(
      (body) => send(res, 200, JSON.stringify(body), { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=30, s-maxage=60, stale-while-revalidate=300' }),
      (err) => send(res, 502, JSON.stringify({ error: publicError(err) }), { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }),
    )
  }
  if (url.pathname === '/api/tracker/gap-index') {
    if (req.method !== 'GET') return send(res, 405, '', { Allow: 'GET' })
    return readGapIndex().then(
      (body) => send(res, 200, JSON.stringify(body), { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60, s-maxage=60, stale-while-revalidate=300' }),
      (err) => send(res, 502, JSON.stringify({ error: publicError(err) }), { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }),
    )
  }
  if (url.pathname === '/api/tracker/history') {
    if (req.method !== 'GET') return send(res, 405, '', { Allow: 'GET' })
    const ticker = (url.searchParams.get('ticker') ?? '').toUpperCase()
    const chain = (url.searchParams.get('chain') ?? 'robinhood').toLowerCase()
    if (!/^[A-Z.]{1,8}$/.test(ticker) || !/^[a-z]{2,12}$/.test(chain)) return send(res, 400, JSON.stringify({ error: 'chain and ticker' }), { 'Content-Type': 'application/json' })
    // ?days= asks for a window; beyond seven days it needs a plan that includes that much history.
    const daysParam = url.searchParams.get('days')
    if (daysParam === null) return send(res, 200, JSON.stringify({ chain, ticker, points: readHistory(chain, ticker) }), { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60, s-maxage=120, stale-while-revalidate=600' })
    const days = Number(daysParam)
    const maxDays = PLANS.business.historyDays
    if (!Number.isInteger(days) || days < 1 || days > maxDays) return send(res, 400, JSON.stringify({ error: `days must be a whole number from 1 to ${maxDays}` }), { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
    const allowed = access?.historyDays ?? ANONYMOUS.historyDays
    if (days > allowed) {
      const needs = Object.values(PLANS).find((p) => p.historyDays >= days)
      return send(res, 403, JSON.stringify({ error: `Your ${access.keyId ? 'plan' : 'anonymous access'} includes ${allowed} days of history; ${days} days needs the ${needs?.name ?? 'Business'} plan (https://gullylabs.xyz/pricing).`, historyDays: allowed }), { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...CORS })
    }
    // Within the public 7 days the answer is the same for everyone; past it, it depends on the key.
    const cache = days <= ANONYMOUS.historyDays ? 'public, max-age=60, s-maxage=120, stale-while-revalidate=600' : 'private, max-age=60'
    return send(res, 200, JSON.stringify({ chain, ticker, days, points: readHistoryDays(chain, ticker, days) }), { 'Content-Type': 'application/json', 'Cache-Control': cache, ...(days > ANONYMOUS.historyDays ? { Vary: 'Authorization' } : {}) })
  }
  // Top movers: each trusted token's gap and price change over 1h or 24h, from the snapshots above.
  if (url.pathname === '/api/tracker/movers') {
    if (req.method !== 'GET') return send(res, 405, '', { Allow: 'GET' })
    const window = url.searchParams.get('window') ?? '24h'
    const limit = Number(url.searchParams.get('limit') ?? 10)
    const chain = url.searchParams.get('chain')?.toLowerCase() ?? null
    const ticker = url.searchParams.get('ticker')?.toUpperCase() ?? null
    if (window !== '1h' && window !== '24h') return send(res, 400, JSON.stringify({ error: 'window must be 1h or 24h' }), { 'Content-Type': 'application/json' })
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) return send(res, 400, JSON.stringify({ error: 'limit must be a whole number from 1 to 50' }), { 'Content-Type': 'application/json' })
    if ((chain !== null && !/^[a-z]{2,12}$/.test(chain)) || (ticker !== null && (!chain || !/^[A-Z.]{1,8}$/.test(ticker)))) return send(res, 400, JSON.stringify({ error: 'chain, and ticker with a chain' }), { 'Content-Type': 'application/json' })
    return readMovers(window).then(
      (full) => send(res, 200, JSON.stringify(shapeMovers(full, { limit, chain, ticker })), { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=30, s-maxage=60, stale-while-revalidate=300' }),
      (err) => send(res, 502, JSON.stringify({ error: publicError(err) }), { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }),
    )
  }
  // The paid tiers: limits and prices from plans.mjs, and whether checkout is open. Public.
  if (url.pathname === '/api/plans') {
    if (req.method !== 'GET') return send(res, 405, '', { Allow: 'GET' })
    return send(res, 200, JSON.stringify(publicPlans()), { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60', 'Access-Control-Allow-Origin': '*' })
  }
  if (url.pathname === '/api/peddles/onchain') {
    if (req.method !== 'GET') return send(res, 405, '', { Allow: 'GET' })
    return handlePeddlesOnchain().then(
      (body) => send(res, 200, JSON.stringify(body), { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=20' }),
      (err) => send(res, 502, JSON.stringify({ error: publicError(err) }), { 'Content-Type': 'application/json' }),
    )
  }
  if (url.pathname === '/api/stats') {
    if (req.method !== 'GET') return send(res, 405, '', { Allow: 'GET' })
    return readStats().then(
      (body) => send(res, 200, JSON.stringify(body), { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=30', 'Access-Control-Allow-Origin': '*' }),
      (err) => send(res, 502, JSON.stringify({ error: publicError(err) }), { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }),
    )
  }
  // Whether the stock pages may show the swap here (geo.mjs). Per visitor, so never cached.
  if (url.pathname === '/api/geo') {
    if (req.method !== 'GET') return send(res, 405, '', { Allow: 'GET' })
    return send(res, 200, JSON.stringify(geoFor(req, isLocal)), { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' })
  }
  // Any other /api/ path is not an endpoint: one JSON 404 shape for the whole API (never the HTML app shell).
  if (url.pathname.startsWith('/api/')) return send(res, 404, JSON.stringify({ error: 'not found' }), { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
  // Blog share images (og:image), one per post, rendered from the post's banner (og.mjs).
  if (url.pathname.startsWith('/og/blog/')) {
    if (await handleOg(req, res, url)) return
    return send(res, 404, '')
  }
  if (url.pathname === '/healthz') return send(res, 200, 'ok')
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, '')

  // holdermaps.xyz: the icons a browser asks for by itself (/favicon.ico, /apple-touch-icon.png…) are HolderMaps'
  // own (product-brand.mjs), not the Gully Labs ones at those paths.
  const brandIcon = isHolderMapsHost(host) ? brandRootIcon('holdermaps', url.pathname) : null
  const file = path.join(ROOT, decodeURIComponent(brandIcon ?? url.pathname))
  if (!file.startsWith(ROOT)) return send(res, 400, '')

  fs.stat(file, (err, stat) => {
    if (!err && stat.isFile()) return serveFile(res, file, req.method)
    // A code file from an earlier build, asked for by a page opened before the last deploy.
    if (url.pathname.startsWith('/assets/')) {
      const old = path.join(ASSET_ARCHIVE, path.basename(url.pathname))
      if (fs.existsSync(old)) return serveFile(res, old, req.method)
      return send(res, 404, '')
    }
    // Every other path gets the app shell, with that page's own head tags so crawlers and link
    // previews see the right title, description and canonical. A path no page owns is a 404.
    fs.readFile(INDEX, 'utf8', (e, html) => {
      if (e) return send(res, 500, '')
      const meta = pageMeta(host, url.pathname)
      // pay. and embed.: no-transform tells Cloudflare not to inject its Web Analytics beacon, which their CSP
      // refuses (a console error on every checkout and every embedded map, D4-11).
      const bareHost = isPayHost(host) || isEmbedHost(host)
      res.writeHead(meta.found ? 200 : 404, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': bareHost ? 'no-cache, no-transform' : 'no-cache', ...(!meta.found || meta.noindex ? { 'X-Robots-Tag': 'noindex' } : {}) })
      // pay. and embed. carry no analytics beacon (their CSP would refuse it anyway).
      // The browser learns that holdermaps.xyz is the Holder Map's home from this tag (src/site-host.ts holderMapsPrimary).
      // Likewise gullysecurity.xyz for Gully Security (src/site-host.ts securityPrimary).
      const flags = [holderMapsPrimary() && '  <meta name="holdermaps-primary" content="1" />\n', securityPrimary() && '  <meta name="security-primary" content="1" />\n', buildOn() && '  <meta name="build-with-us" content="1" />\n', buildKept() && '  <meta name="build-with-us-kept" content="1" />\n'].filter(Boolean).join('')
      const page = tendraPage(renderHead(flags ? html.replace('</head>', `${flags}  </head>`) : html, meta), url.pathname)
      res.end(req.method === 'HEAD' ? undefined : isPayHost(host) || isEmbedHost(host) ? page.replace(/\s*<script defer src="https:\/\/analytics\.gullylabs\.xyz[^>]*><\/script>/, '') : page)
    })
  })
}

/** Whether gullylabs.xyz answers a path with a page (or moves it somewhere that does): holdermaps.xyz sends those
    there and answers every other path with its own 404. */
function mainSitePage(pathname) {
  if (pageMeta(MAIN_URL.replace('https://', ''), pathname).found) return true
  if (movedPageUrl(pathname)) return true
  // Hosts and hand-offs the main site answers before any page: the app, admin, docs, Telegram, checkouts, the embed.
  return /^\/(admin|app|developers|docs|tg|pay|embed|blog|status|holders|security)(\/|$)/.test(pathname)
}

// Keep every build's hashed files for 30 days in the data volume, so a page left open across a deploy
// can still load the chunks it was built with. Hashed names never collide between builds.
function archiveAssets() {
  try {
    fs.mkdirSync(ASSET_ARCHIVE, { recursive: true })
    const live = path.join(ROOT, 'assets')
    for (const f of fs.existsSync(live) ? fs.readdirSync(live) : []) {
      const dst = path.join(ASSET_ARCHIVE, f)
      if (!fs.existsSync(dst)) fs.copyFileSync(path.join(live, f), dst)
    }
    const cutoff = Date.now() - 30 * 86_400_000
    for (const f of fs.readdirSync(ASSET_ARCHIVE)) {
      const p = path.join(ASSET_ARCHIVE, f)
      if (fs.statSync(p).mtimeMs < cutoff && !fs.existsSync(path.join(live, f))) fs.rmSync(p)
    }
  } catch (e) {
    console.error('asset archive:', e?.message ?? e)
  }
}
archiveAssets()

server.listen(PORT, () => console.log(`gully-web listening on :${PORT}`))
// Keep the last minute of API usage across a restart or redeploy.
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => (flushUsage(), flushAnalyticsUsage(), flushStatus(), process.exit(0)))
// Gap alerts are evaluated on every recorded tracker snapshot.
onSnapshot((rows, at) => evaluateAlerts(rows, at))

/* Background loops (upstream polls that fire alerts, the Telegram webhook, Gully Ask's refresh). During a
   zero-downtime deploy (ops/deploy.sh) the new container starts with GULLY_STANDBY=1: it answers requests
   (health checks, warm-up) but runs no loops, so alerts are not sent twice while the old container still
   serves. The deploy promotes it with SIGUSR2 once traffic is on it. Promotion is remembered in the data
   volume per container (its hostname is the container id), so a later restart of the same container
   starts its loops at once. */
let loopsStarted = false
function startLoops() {
  if (loopsStarted) return
  loopsStarted = true
  // TRACKER_LOOP=off (tests) skips the five-minute upstream reads; the API still answers on demand.
  if (process.env.TRACKER_LOOP !== 'off') startTrackerLoop()
  // Peddles read on chain: backfill once, then every 30 s (peddles.mjs). PEDDLES_LOOP=off skips it.
  startPeddlesLoop()
  // Holder Map alerts: each watched token's map is re-read every ten minutes (alerts.mjs).
  startHolderAlerts()
  // Stock Holder Maps are read ahead so a first visit is not a cold build (holders.mjs warmStockMaps).
  startHolderWarm()
  // Project requests: reminders, emails waiting to go out, and the deletion after a year (build-desk.mjs).
  startBuild()
  // The Telegram bot registers its webhook and commands when TELEGRAM_BOT_TOKEN is set; otherwise it stays off.
  startTelegram().catch((e) => console.error('telegram start:', e?.message ?? e))
  startPublicChat() // t.me/GullyLabsChat: the guard's rights, reminders and tidying (public-chat/own.mjs)
  startChannel() // @GullyLabsNews: scheduled posts and auto posts (telegram-channel.mjs)
  startBroadcasts() // bot DMs: scheduled broadcasts, and resuming one a restart interrupted (telegram-broadcast.mjs)
  // Gully Ask: log pruning, and the remote corpus refresh when ZAYDEN_API_KEY is set.
  startAsk()
  // Hourly balance check of every fee-proxy contract (fee-proxy-monitor.mjs): non-zero = a third-party mis-send.
  startFeeProxyMonitor()
  // Daily intake digest to the operators' Telegram chat at INTAKE_DIGEST_TIME (UTC, default 09:00; intake-notify.mjs).
  startIntakeDigest()
  // Every 15 min: are the home ledger's venue feeds and series sane? The verdict is on the admin Health card, no message (stats-watchdog.mjs).
  if (process.env.STATS_WATCHDOG !== 'off' && process.env.TRACKER_LOOP !== 'off') startStatsWatchdog()
  if (process.env.STATS_WATCHDOG !== 'off' && process.env.TRACKER_LOOP !== 'off') startLabsStatsWatchdog()
  // Gully Security's scan queue (server/security): requeues interrupted scans and starts the runner.
  startSecurityEngine()
  startDeepRunner() // Holder Map Deep checks interrupted by a restart run again
  // Gully Security monitoring: watched contracts read every minute, alerts by Telegram and webhook (sec-monitor.mjs).
  startSecMonitor()
  // Gully Score: listed scores refreshed every 6 hours, and soon after a monitored change (gully-score.mjs).
  startScoreRefresh()
  // Public status: every part of the stack checked once a minute, 24 h kept (status.mjs; GET /api/status).
  startStatusLoop()
  // Gully IPFS pinning: the denylist file, and pins a restart left half-done go back to the queue (ipfs-pins.mjs).
  startIpfsPins()
}
// The treasury deployment gate (treasury-chains.mjs) runs in standby too: a standby answers /api/plans and quotes,
// so it must know on which chains the Safe treasury exists. Read-only (eth_getCode), hourly, timers unref'd.
startTreasuryWatch({ rpc, chains: CHAIN_LIST, treasury })
const PROMOTED = path.join(DATA_DIR, `.promoted-${(process.env.HOSTNAME ?? 'local').replace(/[^\w-]/g, '')}`)
if (process.env.GULLY_STANDBY !== '1' || fs.existsSync(PROMOTED)) startLoops()
else console.log('standby: serving requests; background loops wait for SIGUSR2 (ops/deploy.sh)')
process.on('SIGUSR2', () => {
  if (loopsStarted) return
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true })
    fs.writeFileSync(PROMOTED, new Date().toISOString())
    // Markers of containers that no longer exist are tiny; keep the newest five.
    const old = fs.readdirSync(DATA_DIR).filter((f) => f.startsWith('.promoted-')).map((f) => [f, fs.statSync(path.join(DATA_DIR, f)).mtimeMs]).sort((a, b) => b[1] - a[1]).slice(5)
    for (const [f] of old) fs.rmSync(path.join(DATA_DIR, f), { force: true })
  } catch (e) {
    console.error('promote marker:', e?.message ?? e)
  }
  console.log('promoted: starting background loops')
  startLoops()
})

// Optional public port for Cloudflare. It speaks both HTTPS and plain HTTP on the
// same port (sniffing the first byte), so it works whatever the zone's SSL mode is.
const TLS_PORT = process.env.TLS_PORT
if (TLS_PORT) {
  const tls = https.createServer(
    { cert: fs.readFileSync(process.env.TLS_CERT ?? '/certs/origin.pem'), key: fs.readFileSync(process.env.TLS_KEY ?? '/certs/origin.key') },
    server.listeners('request')[0],
  )
  net
    .createServer((socket) => {
      socket.once('data', (buf) => {
        socket.pause()
        socket.unshift(buf)
        // 0x16 is a TLS handshake record.
        ;(buf[0] === 0x16 ? tls : server).emit('connection', socket)
        process.nextTick(() => socket.resume())
      })
      socket.on('error', () => socket.destroy())
    })
    .listen(Number(TLS_PORT), () => console.log(`gully-web public listener on :${TLS_PORT}`))
}


/** The Gully Security app's origin for /api/score while clients migrate (SECURITY_API_ORIGIN overrides it in tests). */
const securityApiOrigin = () => String(process.env.SECURITY_API_ORIGIN || SECURITY_URL).replace(/\/$/, '')
async function proxyScore(req, res, url) {
  const target = securityApiOrigin() + url.pathname + url.search
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 308, '', { Location: target, 'Cache-Control': 'no-store' })
  try {
    const up = await fetch(target, { method: req.method, headers: { accept: req.headers.accept || 'application/json', 'x-forwarded-for': String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '') }, signal: AbortSignal.timeout(15_000), redirect: 'manual' })
    const headers = { 'Content-Type': up.headers.get('content-type') || 'application/json', 'Cache-Control': up.headers.get('cache-control') || 'no-store', 'Access-Control-Allow-Origin': '*' }
    const loc = up.headers.get('location')
    if (loc) headers.Location = new URL(loc, target).toString()
    const body = req.method === 'HEAD' ? '' : Buffer.from(await up.arrayBuffer())
    return send(res, up.status, body, headers)
  } catch {
    return send(res, 502, JSON.stringify({ error: 'Gully Security could not be reached' }), { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' })
  }
}

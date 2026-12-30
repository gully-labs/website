// The app host, in one place for the server (src/site-host.ts holds the same names for the browser).
//
//   app.gullylabs.xyz         the Gully Labs App (the account dashboard for the services Gully Labs itself offers:
//                             chains, Gully IPFS, Gully Analytics, development services, API keys, billing).
//
// The dashboard's old host (developers.*) was retired on 2026-10-17: its DNS record is gone and nothing
// here routes it any more. The main site's /app and /developers paths still answer 301 to the app.

export const APP_HOST = 'app.gullylabs.xyz'
export const APP_URL = `https://${APP_HOST}`

/** app.* (the dashboard). */
export const isAppHost = (host) => host.startsWith('app.')

/* The dashboard is one page at app.gullylabs.xyz/; its pages are hashes (#keys, #settings/profile). The ids are
   src/pages/developers/Dashboard.tsx TABS plus services/nav.ts REMOVED_TABS, AI_TAB and HANDOFF_TABS
   (scripts/test-hosts.mjs checks they agree). A typed or old path for one of them (app.gullylabs.xyz/keys,
   /billing/plans) answers 301 to that page instead of leaving for gullylabs.xyz, where no such page exists. The
   removed pages (products, tracker, score, widgets) stay listed: their hashes leave for the web from the app (nav.ts
   redirectFor). alerts and telegram open Settings at its Telegram section (nav.ts settingsSectionFor). */
export const APP_TABS = ['overview', 'activity', 'chains', 'ipfs', 'analytics', 'services', 'keys', 'billing', 'team', 'settings', 'merchant', 'scans', 'products', 'tracker', 'alerts', 'score', 'widgets', 'telegram', 'ai', 'chain', 'pay', 'rpc', 'holders', 'security', 'studio']
// Paths people use for the dashboard home.
const APP_HOME_PATHS = new Set(['dashboard', 'home', 'app', 'developers'])
// Tabs whose bare path is also a public gullylabs.xyz page (the tracker, Gully Score, Analytics, the products hub, the
// Holder Map, Security): those paths keep going to that page on the main site.
const MAIN_SITE_PAGES = new Set(['tracker', 'score', 'analytics', 'products', 'holders', 'security'])
/** The app address for a path on app.gullylabs.xyz that names a dashboard page (/keys, /settings/profile, /dashboard),
    or null when the path is not one. */
export function appTabUrl(pathname) {
  const m = /^\/([a-z0-9-]+)(?:\/([a-z0-9-]+))?\/?$/.exec(String(pathname ?? '').toLowerCase())
  if (!m) return null
  if (APP_HOME_PATHS.has(m[1]) && !m[2]) return `${APP_URL}/`
  if (!APP_TABS.includes(m[1]) || (MAIN_SITE_PAGES.has(m[1]) && !m[2])) return null
  if (m[1] === 'overview' && !m[2]) return `${APP_URL}/`
  return `${APP_URL}/#${m[1]}${m[2] ? `/${m[2]}` : ''}`
}
/** Production hosts whose SIWE domain the dashboard accepts. */
export const SIGN_IN_HOSTS = [APP_HOST]

/* Public service hosts (added 2026-10-19). One bundle and one server answer all of them; the host decides what
   is served (hostPolicy below, applied in handleRequest in server.mjs).
   pay.gullylabs.xyz         Gully Pay checkout, invoices, pay links, merchant pages and receipts (/pay/*).
   api.gullylabs.xyz         the public API (/api/*), path-compatible with the main host: clients change the host only.
   embed.gullylabs.xyz       widget.js, the Holder Map iframe (/embed/*) and the badges.
   status.gullylabs.xyz      a SEPARATE status service on another server; this server only links to it. */
export const PAY_HOST = 'pay.gullylabs.xyz'
export const PAY_URL = `https://${PAY_HOST}`
export const API_HOST = 'api.gullylabs.xyz'
export const API_URL = `https://${API_HOST}`
export const EMBED_HOST = 'embed.gullylabs.xyz'
export const EMBED_URL = `https://${EMBED_HOST}`
export const STATUS_HOST = 'status.gullylabs.xyz'
export const STATUS_URL = `https://${STATUS_HOST}`
export const MAIN_URL = 'https://gullylabs.xyz'

export const isPayHost = (host) => host.startsWith('pay.')
export const isApiHost = (host) => host.startsWith('api.')
export const isEmbedHost = (host) => host.startsWith('embed.')

/** Where the links the server writes (emails, webhooks, Telegram, statements) send payers. GULLY_PAY_URL overrides. */
export const payBase = () => String(process.env.GULLY_PAY_URL ?? PAY_URL).replace(/\/+$/, '')
/** A full Gully Pay URL for a /pay/... path. */
export const payUrl = (path) => `${payBase()}${path}`

// What each service host answers. Anything else on pay. and embed. goes to the main site (301 for GET/HEAD, JSON 404
// for an /api/ path); on api. anything outside /api/ is a JSON 404. Static files (a path with an extension, and
// /assets/) are served on every host.
const PAY_PAGES = /^\/pay\//
const PAY_APIS = /^\/api\/(pay\/|solana\/|logo(\/|$)|geo$)/
const EMBED_PAGES = /^\/(embed\/|badges\/|score\/[^/]+\/[^/]+\/badge\.svg$)/
const EMBED_APIS = /^\/api\/(holders\/|logo(\/|$)|score\/|tracker(\/|$)|plans$)/
// The session-only dashboard, admin, Telegram and webhook endpoints are not part of the public API host.
const API_DENIED = /^\/api\/(admin|developer|tg|telegram)(\/|$)/

/** The host's policy for one request path: 'allow', 'redirect' (to the main site) or 'deny' (JSON 404). */
export function hostPolicy(host, pathname) {
  if (pathname === '/healthz' || pathname === '/robots.txt') return 'allow'
  const file = pathname.startsWith('/assets/') || /\.[a-z0-9]+$/i.test(pathname)
  const other = file ? 'allow' : pathname.startsWith('/api/') ? 'deny' : 'redirect'
  if (isPayHost(host)) return PAY_PAGES.test(pathname) || PAY_APIS.test(pathname) ? 'allow' : other
  if (isEmbedHost(host)) return EMBED_PAGES.test(pathname) || EMBED_APIS.test(pathname) ? 'allow' : other
  if (isApiHost(host)) return pathname.startsWith('/api/') && !API_DENIED.test(pathname) ? 'allow' : 'deny'
  return 'allow'
}

/* HolderMaps (added 2026-10-24): the Holder Map on its own domain. Same bundle, same server; the host decides.
   holdermaps.xyz            the Holder Map app at the root, with short paths:
                               /                     the Holder Map home (the main site's /holders)
                               /<chain>/<token>      one token's map      (/holders/<chain>/<token>)
                               /deep/<id>            a Deep check report  (/holders/deep/<id>)
                             plus the /api/* the pages call (same origin), static files and the head files
                             (robots.txt, sitemap.xml, manifest). /holders/... there 301s to the short path;
                             any other page 301s to the same path on gullylabs.xyz.
   www.holdermaps.xyz        301 to holdermaps.xyz, path and query kept.
   The main site keeps /holders/* working. HOLDERMAPS_PRIMARY=1 (set it once holdermaps.xyz resolves to this
   server) makes holdermaps.xyz the Holder Map's home everywhere: gullylabs.xyz/holders* answers 301 there and the
   links the server writes (alerts, Telegram, Zayden, partners, share cards) name holdermaps.xyz. The API
   (/api/holders/*), the embed (/embed/holders/*), widget.js and the badges stay where they are: the SDK and
   integrators' snippets call those, and they never move. */
export const HOLDERMAPS_HOST = 'holdermaps.xyz'
export const HOLDERMAPS_URL = `https://${HOLDERMAPS_HOST}`
export const HOLDER_CHAIN_KEYS = ['robinhood', 'bsc', 'base', 'hyperevm', 'solana', 'gully']

/** holdermaps.xyz and www.holdermaps.xyz. */
export const isHolderMapsHost = (host) => /^(www\.)?holdermaps\.xyz$/.test(String(host ?? '').split(':')[0].toLowerCase())
/** HOLDERMAPS_PRIMARY: holdermaps.xyz is the Holder Map's canonical home (read per call, so tests can flip it). */
export const holderMapsPrimary = () => /^(1|true|on|yes)$/i.test(String(process.env.HOLDERMAPS_PRIMARY ?? ''))

const HOLDER_TOKEN = '(?:[A-Za-z0-9]{1,64}|[A-Za-z]{1,6}\\.[A-Za-z])'
const HOLDER_CHAINS_RE = HOLDER_CHAIN_KEYS.join('|')
const INTERNAL_HOLDER = new RegExp(`^/holders(?:/deep/(hd_[A-Za-z0-9_-]{1,64})|/(${HOLDER_CHAINS_RE})/(${HOLDER_TOKEN}))?/?$`)
const SHORT_HOLDER = new RegExp(`^(?:/|/deep/(hd_[A-Za-z0-9_-]{1,64})|/(${HOLDER_CHAINS_RE})/(${HOLDER_TOKEN}))/?$`)

/** The holdermaps.xyz path for a main-site Holder Map path (/holders, /holders/<chain>/<token>, /holders/deep/<id>),
    or null when the path is not a Holder Map page. */
export function holderShortPath(pathname) {
  const m = INTERNAL_HOLDER.exec(pathname)
  if (!m) return null
  return m[1] ? `/deep/${m[1]}` : m[2] ? `/${m[2]}/${m[3]}` : '/'
}

/** The main-site path for a holdermaps.xyz page path, or null when it is not one of its pages. */
export function holderInternalPath(pathname) {
  const m = SHORT_HOLDER.exec(pathname)
  if (!m) return null
  return m[1] ? `/holders/deep/${m[1]}` : m[2] ? `/holders/${m[2]}/${m[3]}` : '/holders'
}

/* HolderMaps folded into Zayden (owner 2026-12-20, "B. Fold HolderMaps into Zayden"): with HOLDERMAPS_RETIRED=1 every
   HolderMaps page (holdermaps.xyz/*, gullylabs.xyz/holders*) answers 301 to the matching Zayden Holder Map page, and the
   links this server writes name Zayden. Unset the flag to roll back. The data API (/api/holders/*), the embed, widget.js
   and the badges keep answering, with a Deprecation notice and a Link to the Zayden API (holderApiNotice). */
export const ZAYDEN_URL = 'https://askzayden.xyz'
export const ZAYDEN_HOLDERS_HOME = `${ZAYDEN_URL}/x/holders`
export const HOLDERMAPS_SUNSET = 'Sat, 20 Mar 2027 00:00:00 GMT'
export const holderMapsRetired = () => /^(1|true|on|yes)$/i.test(String(process.env.HOLDERMAPS_RETIRED ?? ''))
/** HolderMaps chain keys -> the Zayden chain key that serves them. Chains Zayden does not read yet go to the start page. */
const ZAYDEN_CHAIN = { robinhood: 'robinhood', bsc: 'bnb', base: 'base' }
/** The Zayden Holder Map page for a token (EVM addresses lower case; tickers only on Robinhood Chain). */
export function zaydenHolderUrl(chain, token) {
  const z = ZAYDEN_CHAIN[String(chain ?? '').toLowerCase()]
  const t = String(token ?? '')
  if (!z) return ZAYDEN_HOLDERS_HOME
  if (/^0x[0-9a-fA-F]{40}$/.test(t)) return `${ZAYDEN_URL}/x/${z}/${t.toLowerCase()}/holders`
  if (z === 'robinhood' && /^[A-Za-z][A-Za-z0-9.]{0,9}$/.test(t)) return `${ZAYDEN_URL}/x/robinhood/${t.toLowerCase()}/holders`
  return ZAYDEN_HOLDERS_HOME
}
/**
 * Where a HolderMaps page moved in Zayden, for a path on holdermaps.xyz (short form) or on the main site (/holders...),
 * or null when the path is not a HolderMaps page. Deep check reports (no paid check was ever run, 2026-12-20) and the
 * home go to the Zayden start page; HolderMaps' Terms and Privacy to Zayden's.
 */
export function zaydenMovedUrl(pathname, onHolderMapsHost) {
  const p = String(pathname ?? '').replace(/(.)\/+$/, '$1')
  if (onHolderMapsHost && (p === '/terms' || p === '/legal/terms')) return `${ZAYDEN_URL}/terms`
  if (onHolderMapsHost && (p === '/privacy' || p === '/legal/privacy')) return `${ZAYDEN_URL}/privacy`
  const internal = onHolderMapsHost ? holderInternalPath(p) ?? (INTERNAL_HOLDER.test(p) ? p : null) : INTERNAL_HOLDER.test(p) ? p : null
  if (!internal) return null
  const m = INTERNAL_HOLDER.exec(internal)
  return m && m[2] ? zaydenHolderUrl(m[2], m[3]) : ZAYDEN_HOLDERS_HOME
}
/** Once retired, holdermaps.xyz keeps answering 200 for its own icons and manifest (the same HolderMaps files as
   before, byte-identical) while every page 301s to Zayden: browsers, crawlers and the branding gate still find the
   old host's icons at the usual root names. Path -> file under the built site, or 'manifest' for the web manifest. */
export const HOLDERMAPS_RETIRED_ICONS = {
  '/favicon.svg': 'brand/holdermaps/icon-transparent.svg',
  '/favicon.ico': 'brand/holdermaps/favicon.ico',
  '/apple-touch-icon.png': 'brand/holdermaps/icon-180.png',
  '/apple-touch-icon-180.png': 'brand/holdermaps/icon-180.png',
  '/apple-touch-icon-precomposed.png': 'brand/holdermaps/icon-180.png',
  '/site.webmanifest': 'manifest',
  '/manifest.json': 'manifest',
  '/manifest.webmanifest': 'manifest',
}
export function holderMapsRetiredIcon(pathname) {
  const p = String(pathname ?? '')
  if (Object.hasOwn(HOLDERMAPS_RETIRED_ICONS, p)) return HOLDERMAPS_RETIRED_ICONS[p]
  return /^\/brand\/holdermaps\/[A-Za-z0-9._-]+\.(svg|png|ico)$/.test(p) ? p.slice(1) : null
}
/** Headers on the old HolderMaps data API once retired: deprecated, its successor, and the date it may stop. */
export function holderApiNotice(pathname) {
  const m = /^\/api\/holders\/([a-z]+)\/([A-Za-z0-9.]{1,64})\/?$/.exec(String(pathname ?? ''))
  const z = m ? ZAYDEN_CHAIN[m[1]] : null
  const succ = z ? `https://api.askzayden.xyz/v1/holders/${z}/${m[2]}` : 'https://api.askzayden.xyz/v1/holders/chains'
  return { Deprecation: '@1797724800', Sunset: HOLDERMAPS_SUNSET, Link: `<${succ}>; rel="successor-version", <https://docs.askzayden.xyz/explain/>; rel="deprecation"` }
}

/** The public address of a token's Holder Map, for links the server writes (Zayden once HolderMaps is retired). */
export function holderPageUrl(chain, token) {
  if (holderMapsRetired()) return zaydenHolderUrl(chain, token)
  const c = encodeURIComponent(chain)
  const t = encodeURIComponent(token)
  return holderMapsPrimary() ? `${HOLDERMAPS_URL}/${c}/${t}` : `${MAIN_URL}/holders/${c}/${t}`
}
/** The Holder Map's home page, for links the server writes. */
export const holderHomeUrl = () => (holderMapsRetired() ? ZAYDEN_HOLDERS_HOME : holderMapsPrimary() ? `${HOLDERMAPS_URL}/` : `${MAIN_URL}/holders`)

/* The policies' canonical short addresses (2026-11-03). gullylabs.xyz/terms and /privacy are the Gully Labs Terms and
   Privacy Policy, /legal lists every Gully product's; the old /legal/terms and /legal/privacy answer 301 to them (the
   merchant and scan terms keep their /legal/ paths). holdermaps.xyz/terms and /privacy are HolderMaps' own. */
export const HOLDERMAPS_LEGAL = ['/terms', '/privacy']
const LEGAL_MOVED = { '/legal/terms': '/terms', '/legal/privacy': '/privacy' }
/** The canonical path of a policy path (/terms for /terms, /terms/ and /legal/terms), or null when it is not one. */
export function legalCanonicalPath(pathname) {
  const p = String(pathname ?? '').replace(/(.)\/+$/, '$1')
  return LEGAL_MOVED[p] ?? (HOLDERMAPS_LEGAL.includes(p) ? p : null)
}
/** On holdermaps.xyz: the path of HolderMaps' own policy page for a request path (itself when it is one), or null. */
export const holderMapsLegalPath = (pathname) => legalCanonicalPath(pathname)

/**
 * Where a request on holdermaps.xyz goes: { kind: 'allow' }, { kind: 'deny' } (JSON 404) or
 * { kind: 'redirect', location } (301). Static files and every /api/ path the main host serves (minus the
 * session-only dashboard, admin and Telegram routes) answer here, so the pages call their API on the same origin.
 */
export function holderMapsRoute(host, pathname, search = '') {
  const h = String(host ?? '').split(':')[0].toLowerCase()
  if (h.startsWith('www.')) return { kind: 'redirect', location: `https://${h.slice(4)}${pathname}${search}` }
  if (pathname === '/healthz' || pathname === '/robots.txt' || pathname === '/sitemap.xml') return { kind: 'allow' }
  if (pathname.startsWith('/api/')) return API_DENIED.test(pathname) ? { kind: 'deny' } : { kind: 'allow' }
  if (pathname.startsWith('/assets/') || /\.[a-z0-9]+$/i.test(pathname)) return { kind: 'allow' }
  if (holderInternalPath(pathname)) return { kind: 'allow' }
  // HolderMaps' own Terms and Privacy Policy (2026-11-03); the old /legal/terms and /legal/privacy links move to them.
  const legal = holderMapsLegalPath(pathname)
  if (legal === pathname) return { kind: 'allow' }
  if (legal) return { kind: 'redirect', location: `${legal}${search}` }
  // The old long form on this host: the short path.
  const short = holderShortPath(pathname)
  if (short) return { kind: 'redirect', location: `${short}${search}` }
  return { kind: 'redirect', location: `${MAIN_URL}${pathname}${search}` }
}

/* Gully Security (added 2026-10-24): the Security product on its own domain, the same way as holdermaps.xyz above.
   gullysecurity.xyz          the Security pages at the root, with short paths:
                                /                    the Security home        (the main site's /security)
                                /reports             published scan reports   (/security/reports)
                                /reports/<id>        one published report     (/security/reports/<id>; noindex unless
                                                                               its owner opted in)
                                /sample              the sample report        (/security/sample)
                                /terms               the AI Security Scan terms (/legal/scan-terms; /security/terms)
                              plus the /api/* the pages call (same origin), static files and the head files (robots.txt,
                              sitemap.xml, manifest). /security/... there 301s to the short path; any other page 301s
                              to the same path on gullylabs.xyz. Monitoring has no page of its own: it is a section of
                              the home (/#monitoring) and the monitors themselves live in the app.
   www.gullysecurity.xyz      301 to gullysecurity.xyz, path and query kept.
   The main site keeps /security/* working. Gully Security is now its own app (gully-labs/gully-security, 2026-10-25).
   SECURITY_PRIMARY=1 (set it once that app's container is live on gullysecurity.xyz) hands over: this server answers the
   gullysecurity.xyz host with 421, /api/score* is proxied there (GET/HEAD; other methods 308) until clients migrate,
   gullylabs.xyz/security* (GET/HEAD) answers 301 there with the path kept (the app answers /security/*), and the
   links the server writes (Telegram, Zayden, Gully Score, badges, the reports API) name gullysecurity.xyz. The API
   (/api/security/*, /api/developer/security/*, the review form's POST), the report badges, Gully Pay invoices for paid
   scans (/pay/<id> on pay.gullylabs.xyz) and the scan engine never move: the app, the SDK and other sites call them. */
export const SECURITY_HOST = 'gullysecurity.xyz'
export const SECURITY_URL = `https://${SECURITY_HOST}`

/** gullysecurity.xyz and www.gullysecurity.xyz. */
export const isSecurityHost = (host) => /^(www\.)?gullysecurity\.xyz$/.test(String(host ?? '').split(':')[0].toLowerCase())
/** SECURITY_PRIMARY: gullysecurity.xyz is Gully Security's canonical home (read per call, so tests can flip it). */
export const securityPrimary = () => /^(1|true|on|yes)$/i.test(String(process.env.SECURITY_PRIMARY ?? ''))

const REPORT_ID = 'sec_[A-Za-z0-9_-]{1,64}'
const INTERNAL_SECURITY = new RegExp(`^/security(?:/(reports)(?:/(${REPORT_ID}))?|/(sample)|/(terms))?/?$`)
const SHORT_SECURITY = new RegExp(`^(?:/|/(reports)(?:/(${REPORT_ID}))?|/(sample)|/(terms))/?$`)

/** The gullysecurity.xyz path for a main-site Security path (/security, /security/reports[/<id>], /security/sample,
    /security/terms), or null when the path is not a Security page. */
export function securityShortPath(pathname) {
  const m = INTERNAL_SECURITY.exec(pathname)
  if (!m) return null
  return m[2] ? `/reports/${m[2]}` : m[1] ? '/reports' : m[3] ? '/sample' : m[4] ? '/terms' : '/'
}

/** The main-site path for a gullysecurity.xyz page path, or null when it is not one of its pages. /terms is the scan
    terms page, which lives with the other legal pages on the main site. */
export function securityInternalPath(pathname) {
  const m = SHORT_SECURITY.exec(pathname)
  if (!m) return null
  return m[2] ? `/security/reports/${m[2]}` : m[1] ? '/security/reports' : m[3] ? '/security/sample' : m[4] ? '/legal/scan-terms' : '/security'
}

/** The public address of a main-site Security path (/security..., hash kept), for links the server writes:
    gullysecurity.xyz once it is primary, else gullylabs.xyz. */
export function securityUrl(path = '/security') {
  const at = path.search(/[?#]/)
  const [p, rest] = at < 0 ? [path, ''] : [path.slice(0, at), path.slice(at)]
  const short = securityPrimary() ? securityShortPath(p) : null
  return short ? `${SECURITY_URL}${short}${rest}` : `${MAIN_URL}${path}`
}
/** A published report's public page. */
export const securityReportUrl = (id) => securityUrl(`/security/reports/${encodeURIComponent(id)}`)

/**
 * Where a request on gullysecurity.xyz goes: { kind: 'allow' }, { kind: 'deny' } (JSON 404) or
 * { kind: 'redirect', location } (301). Static files and every /api/ path the main host serves (minus the
 * session-only dashboard, admin and Telegram routes) answer here, so the pages call their API on the same origin.
 */
export function securityRoute(host, pathname, search = '') {
  const h = String(host ?? '').split(':')[0].toLowerCase()
  if (h.startsWith('www.')) return { kind: 'redirect', location: `https://${h.slice(4)}${pathname}${search}` }
  if (pathname === '/healthz' || pathname === '/robots.txt' || pathname === '/sitemap.xml') return { kind: 'allow' }
  if (pathname.startsWith('/api/')) return API_DENIED.test(pathname) ? { kind: 'deny' } : { kind: 'allow' }
  if (pathname.startsWith('/assets/') || /\.[a-z0-9]+$/i.test(pathname)) return { kind: 'allow' }
  if (securityInternalPath(pathname)) return { kind: 'allow' }
  // The old long form on this host: the short path.
  const short = securityShortPath(pathname)
  if (short) return { kind: 'redirect', location: `${short}${search}` }
  return { kind: 'redirect', location: `${MAIN_URL}${pathname}${search}` }
}
/** An absolute gullylabs.xyz address as the server should write it now: a Security page moves to gullysecurity.xyz once
    it is primary (Zayden's indexed sources name gullylabs.xyz/security...); anything else is returned unchanged. */
export function currentPageUrl(url) {
  const s = String(url ?? '')
  if (!securityPrimary() || !s.startsWith(`${MAIN_URL}/security`)) return s
  const rest = s.slice(MAIN_URL.length)
  const at = rest.search(/[?#]/)
  return securityShortPath(at < 0 ? rest : rest.slice(0, at)) ? securityUrl(rest) : s
}

/* Products on their own domains (2026-10-26). Gully Labs (gullylabs.xyz, app.gullylabs.xyz) is the parent brand and
   the hub; these products moved out and are no longer full features here. Their old main-site and docs pages answer
   301 (GET/HEAD) to the equivalent page on the product's own domain, deep path kept where one exists there.
     Gully Chain     gullychain.xyz (site), docs.gullychain.xyz; the app (launch flow, launchpad) is kre8.fun since
                     2026-10-29 (it was app.gullychain.xyz, which now 301s there)
     Gully Pay       gullypay.xyz (x402, checkout, merchants, USDC; developer docs at /docs)
     Railhaus       gullyrpc.xyz, app.gullyrpc.xyz (keys, portal)
     ICEKUT          icekut.xyz (replaced Gully Labs' old game studio 2026-12-18; its domains 301 there)
   Gully Security (gullysecurity.xyz) and HolderMaps (holdermaps.xyz) keep their own switches above (SECURITY_PRIMARY,
   HOLDERMAPS_PRIMARY). What never moves: pay.gullylabs.xyz (Gully Labs' own checkout: plans, paid scans, live
   invoices), /terms, /privacy, /legal and /legal/*, every /api/* path, /embed/*, widget.js and the badges: other sites and the SDK call them. */
export const CHAIN_URL = 'https://morionhq.xyz'
/** The Gully Chain app (kre8.fun since 2026-10-29, was app.gullychain.xyz). GULLY_APP_URL overrides it. */
export const CHAIN_APP_URL = String(process.env.GULLY_APP_URL || 'https://kre8.fun').replace(/\/+$/, '')
export const CHAIN_DOCS_URL = 'https://docs.morionhq.xyz'
export const GULLYPAY_URL = 'https://tendrahq.xyz'
export const RPC_URL = 'https://railhaus.xyz'
export const STUDIO_URL = 'https://icekut.xyz'

// Pages gullypay.xyz and gullyrpc.xyz serve under the same name (checked 2026-10-26).
const GULLYPAY_PAGES = new Set(['docs', 'x402', 'overview', 'verticals', 'status', 'security', 'extension', 'about'])
const RPC_PAGES = new Set(['docs', 'status'])

/* No testnet on gullylabs.xyz (owner, 2026-12-01: "take testnet off our production sites"). A product that runs only on
   a test network has no page here: /products/<slug> (and its unlinked preview) answers 301 to the product's own site,
   where its state is labelled. The list is src/terminal/catalog.ts (pricing 'free-testnet');
   scripts/build-page-content.mjs refuses to build when the two differ. */
export const TESTNET_PRODUCT_URLS = {
  chain: 'https://morionhq.xyz',
  street: 'https://kre8.fun',
  bridge: 'https://morionhq.xyz',
  'gully-sentry': 'https://morionhq.xyz',
  quests: 'https://kre8.fun',
  offerwall: 'https://swoopads.xyz',
  'gully-social': 'https://kre8.fun',
  'copy-trading': 'https://kre8.fun',
}

/* Products that are retired in the Gully registry and folded into another one: their old page here opens the new home. */
export const RETIRED_PRODUCT_URLS = { holders: ZAYDEN_HOLDERS_HOME }

/* Products that were renamed: their page here still carried the old name in its address and told the product's story a second
   time. It opens the product's own site instead (owner 2026-12-20: no old names or addresses shown anywhere). The addresses are
   the registry's (scripts/test-renamed-pages.mjs compares them). */
export const RENAMED_PRODUCT_URLS = {
  'gully-id': 'https://oriden.xyz/',
  pay: `${GULLYPAY_URL}/`,
  rpc: `${RPC_URL}/`,
  ai: `${ZAYDEN_URL}/`,
  safe: 'https://safe.morionhq.xyz/',
  studio: `${STUDIO_URL}/`,
}

/** The new home of a moved main-site page (gullylabs.xyz), or null when the path still belongs to Gully Labs. */
export function movedPageUrl(pathname) {
  const p = String(pathname ?? '').replace(/(.)\/+$/, '$1')
  const tn = /^\/(?:preview\/)?products\/([a-z0-9-]+)$/.exec(p)
  if (tn && Object.hasOwn(TESTNET_PRODUCT_URLS, tn[1])) return TESTNET_PRODUCT_URLS[tn[1]]
  if (tn && Object.hasOwn(RETIRED_PRODUCT_URLS, tn[1])) return RETIRED_PRODUCT_URLS[tn[1]]
  if (tn && Object.hasOwn(RENAMED_PRODUCT_URLS, tn[1])) return RENAMED_PRODUCT_URLS[tn[1]]
  // The statement that the sign-in site is ours (Safe Browsing review, 2026-10-31) stays on this domain, under the product's name.
  if (p === '/gully-id') return 'https://gullylabs.xyz/oriden'
  // The DeepCore partnership ended on 2026-10-29: its old pages open Gully Core, Gully Chain's own launchpad and DEX core.
  if (p === '/products/deepcore' || p === '/projects/deepcore') return 'https://gullylabs.xyz/products/gully-core'
  // The product list moved to /projects (owner, 2026-11-20); each product keeps its own page at /products/<slug>.
  if (p === '/products') return 'https://gullylabs.xyz/projects'
  // The partner page sold the retired Holder Map; the partner programme is Zayden's. (UX audit 2026-12-24, L08)
  if (p === '/partners') return `${ZAYDEN_URL}/partners`
  // The explainer's field is on Zayden's own page. (L30)
  if (p === '/explain') return `${ZAYDEN_URL}/explain`
  // The project form. (L12)
  if (p === '/contact') return 'https://gullylabs.xyz/services#contact'
  // Gully Chain has its own site: old links to /projects/gullychain land there in one hop.
  if (p === '/projects/gullychain') return `${CHAIN_URL}/`
  // Gully Chain: the L3 offer, its launch flow and Chain Kit.
  // The chain logos in public/chains are files, not the old /chains pages.
  if (/^\/chains\/[a-z0-9-]+\.(?:svg|png)$/.test(p)) return null
  if (p === '/chains/launch') return `${CHAIN_APP_URL}/`
  if (/^\/(chains|chain-kit|gully-chain|gully-chains|l3)(\/|$)/.test(p)) return `${CHAIN_URL}/`
  // /pay alone is not a checkout (those are /pay/<id>, /pay/l/<id>, /pay/m/<id> on pay.gullylabs.xyz): it was Gully
  // Pay's old product page, which lives on gullypay.xyz now. (server.mjs answers it before the /pay/* hand-off to pay.,
  // on every host, so it resolves in one hop.)
  if (p === '/pay') return `${GULLYPAY_URL}/`
  // Gully Pay: the product pages (Gully Labs' checkout on pay.gullylabs.xyz and the merchant terms stay).
  if (p === '/gully-pay/merchant-terms') return null
  const pay = /^\/(?:gully-pay|gullypay)(?:\/([a-z0-9-]+))?(\/|$)/.exec(p)
  if (pay) return `${GULLYPAY_URL}/${pay[1] && GULLYPAY_PAGES.has(pay[1]) ? pay[1] : ''}`
  if (p === '/x402') return `${GULLYPAY_URL}${p}`
  // Railhaus.
  const rpc = /^\/(?:rpc|gully-rpc)(?:\/([a-z0-9-]+))?(\/|$)/.exec(p)
  if (rpc) return `${RPC_URL}/${rpc[1] && RPC_PAGES.has(rpc[1]) ? `${rpc[1]}/` : ''}`
  // The old game studio pages: ICEKUT replaced it.
  if (/^\/(studio|gully-studio|games)(\/|$)/.test(p)) return `${STUDIO_URL}/`
  return null
}

/** The new home of a moved docs page (docs.gullylabs.xyz/<slug>), or null when the page stays. Gully Security's
    docs move with SECURITY_PRIMARY, like its pages. */
export function movedDocsUrl(pathname) {
  const p = String(pathname ?? '').replace(/(.)\/+$/, '$1')
  const map = {
    '/gully-pay': `${GULLYPAY_URL}/docs`,
    '/gully-pay-merchants': `${GULLYPAY_URL}/docs`,
    '/chain-kit': `${CHAIN_DOCS_URL}/`,
    '/roadmap-l3': `${CHAIN_DOCS_URL}/`,
  }
  if (map[p]) return map[p]
  if (p === '/gully-security' && securityPrimary()) return `${SECURITY_URL}/`
  return null
}

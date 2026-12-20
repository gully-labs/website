import { tempDir } from './_temp-dir.mjs'
import http from 'node:http'
// HolderMaps folded into Zayden (owner 2026-12-20): HOLDERMAPS_RETIRED=1 sends every HolderMaps page (holdermaps.xyz,
// gullylabs.xyz/holders) 301 to the matching Zayden page; the data API stays with a deprecation notice. Regression test.
//
//   npm run test:holdermaps-retired       (no build needed)
//
// The real server runs IN THIS PROCESS on TEST_PORT (default 8799) with a temporary DATA_DIR and a stub
// dist/; every request names its host in the Host header, as Cloudflare does. Checks the routing table in
// server/hosts.mjs: pay. serves only pay pages and their APIs (strict CSP, no analytics, noindex, canonical
// on pay.), everything else on pay./embed. is a 301 to the main site; the old /pay links 301 to pay.;
// /api stays served on the main host with a canonical Link header and also answers on api.; embed. sets no
// cookies and opens CORS; links the server writes use pay.

import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { guardTestRun, hostRequest, makeChecker } from './test-helpers.mjs'

const PORT = Number(process.env.TEST_PORT) || 8798
const BASE = `http://localhost:${PORT}`
await guardTestRun(PORT)
const tmp = tempDir('gully-hosts-')
const dist = path.join(tmp, 'dist')
fs.mkdirSync(path.join(dist, 'assets'), { recursive: true })
fs.writeFileSync(
  path.join(dist, 'index.html'),
  '<!doctype html><html><head><meta name="theme-color" content="#0E1C38" />\n<!-- Icons: the Gully Labs brand kit (public/brand/icon), unchanged. -->\n<link rel="icon" type="image/png" sizes="16x16" href="/brand/icon/favicon-16.png" />\n<link rel="icon" type="image/png" sizes="32x32" href="/brand/icon/favicon-32.png" />\n<link rel="apple-touch-icon" sizes="180x180" href="/brand/icon/app-icon-180.png" />\n<title>Gully Labs</title><meta name="description" content="x" />\n<meta property="og:site_name" content="Gully Labs" />\n<meta property="og:image" content="https://gullylabs.xyz/brand/social/og-image-1200x630.png" />\n<meta property="og:image:alt" content="Gully Labs logo with mascot" />\n    <script defer src="https://analytics.gullylabs.xyz/script.js" data-website-id="x"></script>\n<link rel="canonical" href="https://gullylabs.xyz/" /></head><body><div id="root"></div></body></html>',
)
fs.writeFileSync(path.join(dist, 'assets', 'index-abcdef12.js'), 'console.log(1)')
fs.writeFileSync(path.join(dist, 'widget.js'), '/* widget */')
// Root icons: the site's, and HolderMaps' own (holdermaps.xyz answers /favicon.ico with its own file).
fs.writeFileSync(path.join(dist, 'favicon.ico'), 'GULLY-ICO')
fs.mkdirSync(path.join(dist, 'brand', 'holdermaps'), { recursive: true })
fs.writeFileSync(path.join(dist, 'brand', 'holdermaps', 'favicon.ico'), 'HOLDERMAPS-ICO')
fs.writeFileSync(path.join(dist, 'brand', 'holdermaps', 'icon-180.png'), 'HOLDERMAPS-180')
fs.writeFileSync(path.join(dist, 'brand', 'holdermaps', 'icon-transparent.svg'), 'HOLDERMAPS-SVG')
fs.writeFileSync(path.join(dist, 'brand', 'holdermaps', 'icon-192.png'), 'HOLDERMAPS-192')
fs.writeFileSync(path.join(dist, 'brand', 'holdermaps', 'icon-512.png'), 'HOLDERMAPS-512')
// Two published scan reports for gullysecurity.xyz: one its owner let search engines index, one private (noindex).
const SEC_PUB = 'sec_' + 'p'.repeat(16)
const SEC_PRIV = 'sec_' + 'q'.repeat(16)
const SEC_ADDR = '0x' + '5'.repeat(40)
const secJob = (id, indexable, publishedAt) => ({ id, workspace: 'ws_test', createdAt: publishedAt, input: { kind: 'address', chain: 'base', address: SEC_ADDR }, upload: null, free: true, priceCents: '0', invoiceId: null, state: 'started', status: 'done', completedAt: publishedAt, counts: { critical: 0, high: 1, medium: 0, low: 0, info: 2 }, published: true, publishedAt, indexable, snapshot: { mode: 'ai', label: 'AI review only', summary: { counts: { critical: 0, high: 1, medium: 0, low: 0, info: 2 } } } })
fs.writeFileSync(path.join(tmp, 'security.json'), JSON.stringify({ jobs: [secJob(SEC_PUB, true, '2026-10-20T00:00:00.000Z'), secJob(SEC_PRIV, false, '2026-10-19T00:00:00.000Z')], reviews: [], credits: {} }))

Object.assign(process.env, {
  PORT: String(PORT),
  DATA_DIR: tmp,
  TRACKER_DATA: path.join(tmp, 'tracker-history.json'),
  DIST_DIR: dist,
  ADMIN_TOKEN: crypto.randomBytes(24).toString('hex'),
  TRACKER_LOOP: 'off',
  TRACKER_SKIP_APIS: '1',
  DEEPCORE_LOOP: 'off',
  ASK_REMOTE: 'off',
  IPFS_API: 'http://127.0.0.1:9',
  IPFS_GATEWAY: 'http://127.0.0.1:9',
  GULLYPAY_STATUS_URL: 'http://127.0.0.1:9',
  GULLYRPC_STATUS_URL: 'http://127.0.0.1:9',
})
delete process.env.TELEGRAM_BOT_TOKEN
delete process.env.GULLY_TREASURY_ADDRESS
delete process.env.ANTHROPIC_API_KEY
delete process.env.GULLY_PAY_URL
delete process.env.HOLDERMAPS_PRIMARY
delete process.env.SECURITY_PRIMARY

process.env.HOLDERMAPS_RETIRED = '1'

await import('../server/server.mjs')
const { zaydenHolderUrl, zaydenMovedUrl, holderPageUrl, holderHomeUrl, holderApiNotice, holderMapsRetiredIcon } = await import('../server/hosts.mjs')
await new Promise((r) => setTimeout(r, 300))
const t = makeChecker()
const { check } = t
const Z = 'https://askzayden.xyz'
const ADDR = '0x' + 'AbC'.repeat(13) + 'a'
try {
  // Every HolderMaps page shape, on holdermaps.xyz and on the main site, lands on the matching Zayden page.
  const cases = [
    ['holdermaps.xyz', '/', `${Z}/x/holders`],
    ['holdermaps.xyz', `/base/${ADDR}`, `${Z}/x/base/${ADDR.toLowerCase()}/holders`],
    ['holdermaps.xyz', `/bsc/${ADDR}`, `${Z}/x/bnb/${ADDR.toLowerCase()}/holders`],
    ['holdermaps.xyz', '/robinhood/NVDA', `${Z}/x/robinhood/nvda/holders`],
    ['holdermaps.xyz', '/solana/NVDA', `${Z}/x/holders`],
    ['holdermaps.xyz', '/hyperevm/' + ADDR, `${Z}/x/holders`],
    ['holdermaps.xyz', '/deep/hd_kJxw24f33jpDi4u5', `${Z}/x/holders`],
    ['holdermaps.xyz', '/holders/robinhood/TSLA', `${Z}/x/robinhood/tsla/holders`],
    ['holdermaps.xyz', '/terms', `${Z}/terms`],
    ['holdermaps.xyz', '/privacy', `${Z}/privacy`],
    ['holdermaps.xyz', '/sitemap.xml', `${Z}/sitemap.xml`],
    ['holdermaps.xyz', '/some/old/page', `${Z}/x/holders`],
    ['www.holdermaps.xyz', `/base/${ADDR}`, `${Z}/x/base/${ADDR.toLowerCase()}/holders`],
    ['gullylabs.xyz', '/holders', `${Z}/x/holders`],
    ['gullylabs.xyz', `/holders/base/${ADDR}`, `${Z}/x/base/${ADDR.toLowerCase()}/holders`],
    ['gullylabs.xyz', '/holders/deep/hd_eOW56zNq_MU7yy4u', `${Z}/x/holders`],
  ]
  for (const [host, p, want] of cases) {
    const r = await hostRequest(BASE, host, p)
    check(`${host}${p} -> 301 ${want}`, r.status === 301 && r.headers.location === want, `${r.status} ${r.headers.location}`)
  }
  // Icons and manifest: the old host keeps answering 200 with HolderMaps' own files (the branding gate reads them),
  // while every page above is a 301. Regression for the 2026-12-20 rollback (favicon/manifest 404 behind the 301).
  const icons = [
    ['/favicon.svg', 'HOLDERMAPS-SVG'],
    ['/favicon.ico', 'HOLDERMAPS-ICO'],
    ['/apple-touch-icon-180.png', 'HOLDERMAPS-180'],
    ['/apple-touch-icon.png', 'HOLDERMAPS-180'],
    ['/brand/holdermaps/icon-transparent.svg', 'HOLDERMAPS-SVG'],
    ['/brand/holdermaps/icon-192.png', 'HOLDERMAPS-192'],
  ]
  for (const [p, body] of icons) {
    const r = await hostRequest(BASE, 'holdermaps.xyz', p)
    check(`holdermaps.xyz${p} -> 200 HolderMaps file`, r.status === 200 && r.text === body, `${r.status} ${r.headers.location ?? ''} ${r.text.slice(0, 20)}`)
  }
  for (const p of ['/site.webmanifest', '/manifest.json', '/manifest.webmanifest']) {
    const r = await hostRequest(BASE, 'holdermaps.xyz', p)
    check(`holdermaps.xyz${p} -> 200 HolderMaps manifest with icons`, r.status === 200 && r.data?.name === 'HolderMaps' && Array.isArray(r.data?.icons) && r.data.icons.length > 0, `${r.status} ${r.headers.location ?? ''}`)
  }
  const mi = await hostRequest(BASE, 'holdermaps.xyz', '/site.webmanifest')
  for (const ic of mi.data?.icons ?? []) {
    const r = await hostRequest(BASE, 'holdermaps.xyz', ic.src)
    check(`manifest icon ${ic.src} -> 200`, r.status === 200, String(r.status))
  }
  check('icon matcher: only HolderMaps icon files', holderMapsRetiredIcon('/brand/holdermaps/../x.png') === null && holderMapsRetiredIcon('/brand/icon/favicon-16.png') === null && holderMapsRetiredIcon('/index.html') === null)
  const mainIcon = await hostRequest(BASE, 'gullylabs.xyz', '/favicon.ico')
  check('gullylabs.xyz/favicon.ico stays the site icon', mainIcon.status === 200 && mainIcon.text === 'GULLY-ICO', mainIcon.text)
  // Pages that are not HolderMaps stay where they are.
  const home = await hostRequest(BASE, 'gullylabs.xyz', '/')
  check('gullylabs.xyz/ is not redirected', home.status === 200, String(home.status))
  // The data API keeps answering, with the deprecation notice and the Zayden successor.
  const api = await hostRequest(BASE, 'gullylabs.xyz', `/api/holders/base/${ADDR.toLowerCase()}`)
  check('/api/holders keeps answering (not a redirect)', api.status !== 301, String(api.status))
  check('/api/holders carries Deprecation + Sunset', !!api.headers.deprecation && /2027/.test(api.headers.sunset ?? ''), `${api.headers.deprecation} ${api.headers.sunset}`)
  check('/api/holders Link names the Zayden API', (api.headers.link ?? '').includes(`https://api.askzayden.xyz/v1/holders/base/${ADDR.toLowerCase()}`), api.headers.link)
  const hmApi = await hostRequest(BASE, 'holdermaps.xyz', '/api/holders/deep')
  check('holdermaps.xyz/api/* is not redirected', hmApi.status !== 301, String(hmApi.status))
  // Links the server writes (Telegram, alerts, Ask) name Zayden.
  check('holderPageUrl -> Zayden', holderPageUrl('bsc', ADDR) === `${Z}/x/bnb/${ADDR.toLowerCase()}/holders`, holderPageUrl('bsc', ADDR))
  check('holderHomeUrl -> Zayden', holderHomeUrl() === `${Z}/x/holders`)
  check('zaydenHolderUrl: tickers only on Robinhood', zaydenHolderUrl('base', 'NVDA') === `${Z}/x/holders`)
  check('zaydenMovedUrl: a non-HolderMaps main-site path is null', zaydenMovedUrl('/products', false) === null)
  check('holderApiNotice: deprecation date is 2026-12-20', holderApiNotice('/api/holders/x').Deprecation === '@1797724800')
  // Rollback: unset the flag and holdermaps.xyz serves its own pages again.
  delete process.env.HOLDERMAPS_RETIRED
  const back = await hostRequest(BASE, 'holdermaps.xyz', '/')
  check('flag off (rollback): holdermaps.xyz/ is served again', back.status === 200, String(back.status))
} finally {
  console.log(`\n${t.passed} passed, ${t.failed} failed`)
  fs.rmSync(tmp, { recursive: true, force: true })
  process.exit(t.failed ? 1 : 0)
}

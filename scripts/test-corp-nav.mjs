// gullylabs.xyz header menus and phone drawer in a real browser (owner report 2026-12-18: "gullylabs navigation is
// broken"). The rules are in scripts/design/nav-check.mjs; the deploy gate (gl-gate.mjs) runs the same check on the live site.
//   npm run test:corp-nav                         the home page drawn here from the labs-stats fixtures (no build)
//   node scripts/test-corp-nav.mjs --serve        only serve that page (TEST_PORT picks the port), to look at it
//   node scripts/test-corp-nav.mjs --base https://gullylabs.xyz [--shots dir]     a running site, with its other pages
import './_retired-env.mjs'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { navCheck } from './design/nav-check.mjs'

const arg = (k) => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? null : process.argv[i + 1] }
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const shots = arg('shots')
if (shots) fs.mkdirSync(shots, { recursive: true })
let base = arg('base')?.replace(/\/$/, ''), server = null

if (!base) {
  const { renderCorporate } = await import('../server/corporate.mjs')
  const { shapeDoc } = await import('../server/labs-stats.mjs')
  const fx = (n) => JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/fixtures/labs-stats', `${n}.json`), 'utf8'))
  const doc = shapeDoc({
    rhVolume: fx('rh-volume'), rhAll: fx('rh-stats-all'), rh7: fx('rh-stats-7d'), rh30: fx('rh-stats-30d'), rhFills: fx('rh-fills'), rhFees: fx('rh-fees'), fees: fx('fees'),
    rhStatus: fx('rh-status'), core: fx('core-overview'), pay: fx('pay'), cairn: fx('cairn'), zayden: fx('zayden'), rpc: fx('rpc'), swoop: fx('swoop'), gid: fx('gid'),
    venues: fx('labs-stats'), oridenUp: false, rhChain: [{ chainId: 4663, tx: '0x1', found: true, ok: true, logs: 4 }],
  }, Date.parse('2026-12-18T04:01:00Z'))
  doc.facts = (await import('./fixtures/home-facts.mjs')).homeFacts()
  const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json', '.ico': 'image/x-icon' }
  server = http.createServer(async (req, res) => {
    const p = new URL(req.url, 'http://x').pathname
    if (p === '/') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(await renderCorporate('<title>Gully Labs</title>', { doc, analytics: false })) }
    if (p === '/api/labs/stats') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify(doc)) }
    const f = path.join(ROOT, 'public', path.normalize(p))
    if (!f.startsWith(path.join(ROOT, 'public')) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404); return res.end() }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] ?? 'application/octet-stream' }); res.end(fs.readFileSync(f))
  })
  await new Promise((r) => server.listen(Number(process.env.TEST_PORT ?? 0), '127.0.0.1', r))
  base = `http://127.0.0.1:${server.address().port}`
}

if (process.argv.includes('--serve')) { console.log(`serving ${base} (Ctrl+C stops)`); await new Promise(() => {}) }
const browser = await chromium.launch()
let findings
try { findings = await navCheck(browser, base, { pages: !server, shots }) } finally { await browser.close(); server?.close() }
for (const f of findings) console.log(`FAIL ${f.at}: ${f.note}`)
console.log(`${findings.length ? 'NAV FAIL' : 'NAV PASS'} ${base}: ${findings.length} findings`)
process.exit(findings.length ? 1 : 0)

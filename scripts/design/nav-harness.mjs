// A small local site for the navigation tests (no build): the home page drawn from the labs-stats fixtures, the
// server-drawn pages on the page frame (/projects, /downloads, /ai-tools, /explain) and the files of public/.
//   node scripts/design/nav-harness.mjs [port]      serve it, to look at it (Ctrl+C stops)
//   import { startNavHarness } from './design/nav-harness.mjs'   in a test: { base, close }
import '../_retired-env.mjs'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const TYPES = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json', '.ico': 'image/x-icon' }

export async function startNavHarness(port = 0) {
  const { renderCorporate } = await import('../../server/corporate.mjs')
  const { shapeDoc } = await import('../../server/labs-stats.mjs')
  const { renderProjects, landingAsset } = await import('../../server/landing.mjs')
  const { renderDownloads, renderAiTools, renderExplain } = await import('../../server/extra-pages.mjs')
  const fx = (n) => JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/fixtures/labs-stats', `${n}.json`), 'utf8'))
  const doc = shapeDoc({
    rhVolume: fx('rh-volume'), rhAll: fx('rh-stats-all'), rh7: fx('rh-stats-7d'), rh30: fx('rh-stats-30d'), rhFills: fx('rh-fills'), rhFees: fx('rh-fees'), fees: fx('fees'),
    rhStatus: fx('rh-status'), core: fx('core-overview'), pay: fx('pay'), cairn: fx('cairn'), zayden: fx('zayden'), rpc: fx('rpc'), swoop: fx('swoop'), gid: fx('gid'),
    venues: fx('labs-stats'), oridenUp: false, rhChain: [{ chainId: 4663, tx: '0x1', found: true, ok: true, logs: 4 }],
  }, Date.parse('2026-12-20T04:01:00Z'))
  doc.facts = (await import('../fixtures/home-facts.mjs')).homeFacts()
  const html = (res, body) => { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(body) }
  const pages = {
    '/': () => renderCorporate('<title>Gully Labs</title>', { doc, analytics: false }),
    '/projects': () => renderProjects('<title>Projects</title>', { hub: null, products: null, live: null, stats: null }, { preview: true }),
    '/downloads': () => renderDownloads('<title>Downloads</title>'),
    '/ai-tools': () => renderAiTools('<title>AI tools</title>'),
    '/explain': () => renderExplain('<title>Explain</title>'),
  }
  const server = http.createServer(async (req, res) => {
    try {
      const p = new URL(req.url, 'http://x').pathname
      if (pages[p]) return html(res, await pages[p]())
      if (p === '/api/labs/stats') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify(doc)) }
      const asset = p.startsWith('/landing/') ? landingAsset(p) : null
      if (asset) { res.writeHead(200, { 'Content-Type': 'text/javascript' }); return res.end(asset) }
      const f = path.join(ROOT, 'public', path.normalize(p))
      if (!f.startsWith(path.join(ROOT, 'public')) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404); return res.end() }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] ?? 'application/octet-stream' }); res.end(fs.readFileSync(f))
    } catch (e) { res.writeHead(500, { 'Content-Type': 'text/plain' }); res.end(String(e?.stack ?? e)) }
  })
  await new Promise((r) => server.listen(port, '127.0.0.1', r))
  return { base: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((r) => server.close(r)) }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const h = await startNavHarness(Number(process.argv[2] ?? process.env.TEST_PORT ?? 0))
  console.log(`serving ${h.base} (Ctrl+C stops)`)
}

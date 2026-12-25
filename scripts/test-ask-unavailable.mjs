// /ask while its writing service is down: the page says so first, promises nothing, and points to the place that answers.
// (Coordinator 2026-12-25: the greeting still said "I answer ..." above a notice that it could not.)
//   npm run build && node scripts/test-ask-unavailable.mjs
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { THEME_BOOT } from '../server/gl-tokens.mjs'

const DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist')
if (!fs.existsSync(path.join(DIST, 'index.html'))) { console.error('dist/ is missing: run npm run build first'); process.exit(1) }
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.json': 'application/json', '.html': 'text/html; charset=utf-8' }
let provider = 'ok'
const server = http.createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  if (p === '/api/ask/status') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ configured: true, model: 'm', indexSize: 1406, updatedAt: '2026-12-24T21:24:25.953Z', retrieval: 'hybrid', provider, cap: null })) }
  if (p.startsWith('/api/')) { res.writeHead(503, { 'Content-Type': 'application/json' }); return res.end('{"error":"test"}') }
  let f = path.join(DIST, path.normalize(p))
  if (!f.startsWith(DIST) || !fs.existsSync(f) || !fs.statSync(f).isFile()) f = path.join(DIST, 'index.html')
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] ?? 'application/octet-stream' })
  // the real server puts the theme script in the head
  res.end(f.endsWith('index.html') ? fs.readFileSync(f, 'utf8').replace('<head>', `<head><script>${THEME_BOOT}</script>`) : fs.readFileSync(f))
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const base = `http://127.0.0.1:${server.address().port}`
const browser = await chromium.launch()
let failed = 0
const check = (name, ok, note = '') => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !note ? '' : `: ${note}`}`) }
const shots = process.env.SHOTS
if (shots) fs.mkdirSync(shots, { recursive: true })
try {
  for (const [width, height] of [[390, 844], [768, 1024], [1440, 900], [1920, 1080]]) for (const theme of ['dark', 'light']) {
    provider = 'unavailable'
    const page = await browser.newPage({ viewport: { width, height }, colorScheme: theme, reducedMotion: 'reduce' })
    await page.addInitScript((t) => localStorage.setItem('gl-theme', t), theme)
    await page.goto(`${base}/ask`)
    const note = page.getByTestId('ask-unavailable')
    await note.first().waitFor({ timeout: 15000 })
    const at = `${width} ${theme}`
    const text = (await note.first().innerText()).replace(/\s+/g, ' ')
    check(`${at}: says plainly that it cannot answer`, /cannot answer/i.test(text), text)
    check(`${at}: links to the chat that answers`, (await note.first().locator('a[href="https://askzayden.xyz/chat"]').count()) === 1)
    check(`${at}: says it once`, (await note.count()) === 1, `${await note.count()} notices`)
    check(`${at}: no greeting that promises answers`, (await page.getByText('I answer from the Gully Labs docs').count()) === 0)
    const [n, s, box] = [await note.first().boundingBox(), await page.getByRole('group', { name: /./ }).first().boundingBox(), await page.locator('textarea').first().boundingBox()]
    check(`${at}: the notice stands above the suggestions and the box`, n && s && box && n.y < s.y && n.y < box.y, JSON.stringify({ n: n?.y, s: s?.y, box: box?.y }))
    check(`${at}: the notice is on the first screen`, n && n.y + n.height <= height, `${n && Math.round(n.y + n.height)} of ${height}`)
    // Zayden's own block is dark in both themes (its kit); the site header follows the visitor's choice.
    const ink = await page.locator('header button, header a').last().evaluate((e) => getComputedStyle(e.closest('header')).color.match(/\d+/g).slice(0, 3).reduce((x, y) => x + Number(y), 0) / 3)
    check(`${at}: the site header is drawn in the ${theme} theme`, theme === 'dark' ? ink > 128 : ink < 128, `text brightness ${Math.round(ink)}`)
    if (shots) await page.screenshot({ path: path.join(shots, `ask-down-${width}-${theme}.png`) })
    await page.close()
  }
  provider = 'ok'
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  await page.goto(`${base}/ask`)
  await page.getByText('I answer from the Gully Labs docs').waitFor({ timeout: 15000 })
  check('when the service answers: the greeting is back and there is no notice', (await page.getByTestId('ask-unavailable').count()) === 0)
} finally { await browser.close(); server.close() }
console.log(failed ? `${failed} failed` : 'all passed')
process.exit(failed ? 1 : 0)

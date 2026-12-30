// gullylabs.xyz home, watched frame by frame in a real browser (owner 2026-12-30, live on every page): a new reading moves the
// same charts in small steps and the figures with them; the same reading moves nothing; a toast only for a real event; a failed
// reading puts the dot out; the arrow keys read every point; with reduced motion the new reading is there at once; nothing jumps.
import './_retired-env.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import test, { after, before } from 'node:test'
import { launch } from './design/launch.mjs'
import { renderCorporate } from '../server/corporate.mjs'

const PUB = path.resolve(import.meta.dirname, '../public')
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2' }
const iso = (ms) => new Date(ms).toISOString()
/** A board as the server sends it; `n` readings later the figures are a little higher. */
function board(n, events = []) {
  const t = Date.now(), H = 3_600_000, D = 24 * H
  const bars = (k, f) => ({ labels: Array.from({ length: k }, (_, i) => iso(t - (k - 1 - i) * H).slice(0, k > 24 ? 10 : 24)), series: [{ name: 'RouterHouse', data: Array.from({ length: k }, (_, i) => (i === k - 1 ? f : (i % 5) + 1)) }] })
  const part = (usd) => [{ id: 'routerhouse', name: 'RouterHouse', mark: 'routerhouse.svg', usd, safes: [] }]
  const vol = { usd: 60 + n, bars: bars(24, 4 + 5 * n), parts: part(60 + n) }
  return {
    generatedAt: iso(t), events, issues: [], totals: [],
    products: [
      { id: 'gullyrpc', name: 'Railhaus', status: 'live', state: 'ok', mark: { dark: 'railhaus-app-icon.svg' }, figures: [{ key: 'rps', label: 'Per second', state: 'ok', value: 50, unit: 'rate', window: 'now', source: 'https://status.railhaus.xyz/x' }], series: Array.from({ length: 60 }, (_, i) => ({ t: iso(t - (59 - i) * 30_000), v: 50 + ((i + n * 2) % 7) })) },
      { id: 'routerhouse', name: 'RouterHouse', status: 'live', state: 'ok', mark: { dark: 'routerhouse.svg' }, figures: [], byChain30: [{ chainId: 8453, usd: 9 }], series: Array.from({ length: 30 }, (_, i) => ({ t: iso(t - (29 - i) * D).slice(0, 10), v: i === 29 ? 5 + 9 * n : (i % 4) * 3 })) },
      { id: 'oriden', name: 'Oriden', status: 'live', state: 'ok', mark: { dark: 'oriden.svg' }, figures: [] },
    ],
    tiles: { volume: { '24h': vol, '7d': vol, '30d': vol }, locked: { usd: 90 + n, line: Array.from({ length: 12 }, (_, i) => ({ t: iso(t - (11 - i) * D), v: 80 + (i % 4) + (i === 11 ? 6 * n : 0) })), parts: part(90 + n) }, fees: { usd: 7 + n, bars: bars(30, 2 + 4 * n), parts: part(7 + n) }, live: { n: 1, of: 1, rows: [] } },
  }
}

let now, server, base, browser
before(async () => {
  server = http.createServer(async (q, a) => {
    const p = new URL(q.url, 'http://x').pathname
    if (p === '/') { a.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return a.end(await renderCorporate('<title>t</title>', { doc: now, analytics: false })) }
    if (p === '/api/labs/stats') { if (!now) { a.writeHead(502); return a.end() } a.writeHead(200, { 'content-type': 'application/json' }); return a.end(JSON.stringify(now)) }
    const f = path.join(PUB, path.normalize(p))
    if (!f.startsWith(PUB) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { a.writeHead(404); return a.end() }
    a.writeHead(200, { 'content-type': TYPES[path.extname(f)] ?? 'application/octet-stream' }); a.end(fs.readFileSync(f))
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${server.address().port}`
  browser = await launch()
})
after(async () => { await browser?.close(); server?.closeAllConnections?.(); server?.close() })

/** The page with its 60 s timer in our hands: window.__read() is the page's own refresh. */
async function open(reducedMotion) {
  now = board(0)
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 2600 }, reducedMotion })).newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route(/team\.gullylabs\.xyz/, (r) => r.abort())
  await page.addInitScript(() => {
    const real = window.setInterval
    window.setInterval = (f, ms, ...a) => (ms === 60_000 ? ((window.__read = f), 0) : real(f, ms, ...a))
    window.__shift = 0
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__shift += e.value }).observe({ type: 'layout-shift', buffered: true })
  })
  await page.goto(base + '/')
  await page.waitForFunction(() => document.querySelector('#fees .mbars') && document.querySelector('[data-rh-chart] canvas'))
  await page.waitForTimeout(1500)
  await page.evaluate(() => { window.__shift = 0 })
  return { page, errors }
}
/** How many different pictures each part showed while the page took the next reading. */
const watch = (page) => page.evaluate(async () => {
  const q = (s) => document.querySelector(s), all = (s, a) => [...document.querySelectorAll(s)].map((x) => x.getAttribute(a)).join()
  const parts = {
    now: () => q('#now .cline .ln, [data-now] .cline .ln').getAttribute('d'), volume: () => all('#volume .mbars .v', 'height'), locked: () => q('#locked .spark .ln').getAttribute('d'),
    fees: () => all('#fees .mbars .v', 'height'), perDay: () => { const c = q('[data-rh-chart] canvas').toDataURL(); let h = 0; for (let i = 0; i < c.length; i += 7) h = (h * 31 + c.charCodeAt(i)) | 0; return h }, figure: () => q('#volume [data-v]').textContent,
  }
  const seen = Object.fromEntries(Object.keys(parts).map((k) => [k, new Set()])), t0 = performance.now()
  const nodes = ['[data-now] .cline', '#volume .mbars', '#locked .spark', '#fees .mbars', '[data-rh-chart] canvas'].map(q)
  window.__read()
  while (performance.now() - t0 < 1800) { for (const k in parts) seen[k].add(parts[k]()); await new Promise((r) => requestAnimationFrame(r)) }
  return { ...Object.fromEntries(Object.entries(seen).map(([k, v]) => [k, v.size])), sameDrawings: nodes.every((n) => n.isConnected), toasts: document.querySelectorAll('.toast').length, read: q('[data-readago]').textContent }
})
const CHARTS = ['now', 'volume', 'locked', 'fees', 'perDay', 'figure']

test('a new reading glides, the same one is still, a toast is a real event, a failed one says so', async () => {
  const { page, errors } = await open('no-preference')
  assert.match(await page.textContent('[data-readago]'), /^Read \d+ seconds? ago$/)
  now = { ...now, generatedAt: iso(Date.now()) }
  let r = await watch(page)
  for (const k of CHARTS) assert.equal(r[k], 1, `${k} moved for the same reading`)
  assert.equal(r.toasts, 0)
  now = board(1)
  r = await watch(page)
  for (const k of CHARTS) assert.ok(r[k] >= 6, `${k} jumped: ${r[k]} pictures`) // a slow machine draws fewer frames; a jump is 2
  assert.equal(r.sameDrawings, true, 'the same drawings moved, none was thrown away')
  assert.equal(r.toasts, 0, 'no event, no toast')
  assert.equal(await page.textContent('#volume [data-v]'), '$61.00')
  now = board(2, [{ product: 'oriden', kind: 'account', at: iso(Date.now()), text: '1 new Oriden account', usd: null, count: 1 }])
  r = await watch(page)
  assert.equal(r.toasts, 1)
  assert.match(await page.textContent('.toast'), /New account on Oriden.*Oriden count, just now/)
  // RouterHouse alone fails: the board answers, its old line stays, and nothing calls it Live
  now = board(2); now.products[1] = { ...now.products[1], state: 'error', series: [] }
  r = await watch(page)
  assert.match(r.read, /^Read \d+ seconds? ago$/); assert.equal(await page.isVisible('[data-live-chip]'), false, 'RouterHouse did not answer')
  // the server hands out an old board: the dot is out and nothing is Live
  now = { ...board(2), generatedAt: iso(Date.now() - 40 * 60_000) }
  r = await watch(page)
  assert.equal(r.read, 'Read 40 minutes ago'); assert.equal(await page.isVisible('[data-live-chip]'), false, 'an old board'); assert.equal(await page.locator('[data-readago] .livedot.ok').count(), 0)
  now = null
  r = await watch(page)
  assert.match(r.read, /^Not connected\. Last read 40 minutes ago$/)
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('[data-readago] i')).animationName), 'none')
  assert.equal(await page.isVisible('[data-live-chip]'), false, 'an old line is never Live')
  now = board(3)
  await watch(page)
  assert.match(await page.textContent('[data-readago]'), /^Read \d+ seconds? ago$/)
  assert.equal(await page.isVisible('[data-live-chip]'), true)
  assert.ok((await page.evaluate(() => window.__shift)) <= 0.01, 'the page jumped')
  assert.deepEqual(errors, [])
})

test('a board that is old when the page opens is asked for again within seconds', async () => {
  now = { ...board(0), generatedAt: iso(Date.now() - 6 * 60_000) }
  const page = await (await browser.newContext({ reducedMotion: 'reduce' })).newPage()
  await page.route(/team\.gullylabs\.xyz/, (r) => r.abort())
  await page.goto(base + '/')
  await page.waitForFunction(() => /^Read 6 minutes ago$/.test(document.querySelector('[data-readago]').textContent))
  now = board(1)
  await page.waitForFunction(() => /^Read \d+ seconds? ago$/.test(document.querySelector('[data-readago]').textContent), null, { timeout: 12_000 })
  await page.context().close()
})

test('the arrow keys read every point; reduced motion shows the new reading at once', async () => {
  const { page, errors } = await open('reduce')
  for (const s of ['#volume [data-tc]', '[data-rh-chart]']) {
    await page.focus(s)
    await page.keyboard.press('End')
    const last = await page.textContent(`${s} .tip.on`)
    await page.keyboard.press('ArrowLeft')
    assert.notEqual(await page.textContent(`${s} .tip.on`), last, s)
  }
  now = board(1)
  const r = await watch(page)
  for (const k of CHARTS) assert.ok(r[k] <= 2, `${k} slid with reduced motion: ${r[k]} pictures`)
  assert.equal(await page.textContent('#volume [data-v]'), '$61.00')
  assert.deepEqual(errors, [])
})

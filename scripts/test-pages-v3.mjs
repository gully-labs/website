// /projects and /ai-tools stay true while they are open (server/pages-v3.mjs, public/corp/pages-v3.js): a product that stops answering
// loses its figure and its Live chip, a count keeps the time it was read, a failed refresh says so. In a real browser, no network.
import './_retired-env.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import test, { after, before } from 'node:test'
import { launch } from './design/launch.mjs'
import { answering, leadFigure, renderAiToolsV3, renderProjectsV3 } from '../server/pages-v3.mjs'
import { PRODUCTS } from '../server/labs-stats.mjs'

const PUB = path.resolve(import.meta.dirname, '../public')
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' }
const at = (m) => new Date(Date.parse('2026-12-30T17:00:00Z') + m * 60_000).toISOString()
const hub = (m, up) => ({ generatedAt: at(m), services: ['a', 'b', 'c'].map((k, i) => ({ key: k, name: k, url: `https://${k}.example`, up: i < up, state: i < up ? 'up' : 'down', ms: 200, history: Array.from({ length: 6 }, (_, n) => ({ t: at(m - 5 + n), ms: 200 + n * 10 })) })) })
const rh = (over) => ({ id: 'routerhouse', state: 'ok', figures: [{ key: 'volume30d', label: '30 d volume', value: 40.06, unit: 'usd', window: '30 d', state: 'ok' }], series: [1, 3, 2].map((v, i) => ({ t: at(i), v })), ...over })
const zay = { id: 'zayden', state: 'ok', figures: [{ key: 'answers24h', label: 'Answers', value: 262, unit: 'count', window: '24 h', state: 'ok' }], series: [4, 9, 6].map((v, i) => ({ t: at(i * 60), v })) }
const doc = (m, ...products) => ({ generatedAt: at(m), products })

let now, server, base, browser
before(async () => {
  server = http.createServer((q, a) => {
    const p = new URL(q.url, 'http://x').pathname
    if (p === '/projects' || p === '/ai-tools') {
      if (!now) { a.writeHead(502); return a.end() }
      a.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      return a.end(p === '/projects' ? renderProjectsV3('<title>t</title>', { ...now, products: PRODUCTS }) : renderAiToolsV3('<title>t</title>', { doc: now.doc, products: PRODUCTS }))
    }
    const f = path.join(PUB, path.normalize(p))
    if (!f.startsWith(PUB) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { a.writeHead(404); return a.end() }
    a.writeHead(200, { 'content-type': TYPES[path.extname(f)] ?? 'application/octet-stream' }); a.end(fs.readFileSync(f))
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${server.address().port}`
  browser = await launch()
})
after(async () => { await browser?.close(); server?.closeAllConnections?.(); server?.close() })

async function open(p) {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })).newPage()
  await page.clock.install({ time: new Date(at(0)) })
  await page.goto(base + p)
  await page.waitForFunction(() => document.querySelector('.cline, .live-c svg'))
  return page
}
const text = (page, s) => page.locator(s).first().innerText().then((t) => t.replace(/\s+/g, ' ').trim())

test('/projects: read, then a product fails, then the page itself cannot be read', async () => {
  now = { doc: doc(0, rh()), hub: hub(0, 3) }
  const page = await open('/projects')
  const row = '[data-p="routerhouse"]'
  assert.match(await text(page, row), /Live.*\$40\.06/)
  assert.equal(await text(page, '[data-lead]'), '3')
  assert.equal(await text(page, '[data-lead-label]'), 'of 3 services answered at 9:00 AM PT')
  assert.equal(await text(page, '[data-read]'), 'Figures read 9:00 AM PT')

  now = { doc: doc(1, rh({ state: 'error', figures: [], series: [] })), hub: hub(1, 2) }
  await page.clock.runFor(61_000)
  await page.waitForFunction(() => document.querySelector('[data-lead]').textContent === '2')
  const failed = await text(page, row)
  assert.ok(!/\$|Live/.test(failed) && /Not read right now/.test(failed), failed)
  assert.equal(await page.locator('[data-s="routerhouse"] svg').count(), 0, 'no line without a reading')
  assert.equal(await text(page, '[data-lead-label]'), 'of 3 services answered at 9:01 AM PT')
  assert.match(await text(page, '.toasts'), /A service stopped answering/)

  now = null
  await page.clock.runFor(61_000)
  await page.waitForFunction(() => /^Could not refresh/.test(document.querySelector('[data-read]').textContent))
  assert.equal(await text(page, '[data-read]'), 'Could not refresh. Figures read 9:01 AM PT')
  assert.equal(await text(page, '[data-lead-label]'), 'of 3 services answered at 9:01 AM PT', 'the old count keeps its own time')
  assert.ok(!/^Live$/.test(await text(page, '[data-ld]')), 'the line is not Live')

  now = { doc: doc(3, rh()), hub: hub(3, 3) }
  await page.clock.runFor(61_000)
  await page.waitForFunction(() => document.querySelector('[data-read]').textContent === 'Figures read 9:03 AM PT')
  assert.match(await text(page, row), /Live.*\$40\.06/)
  await page.context().close()
})

test('/ai-tools: a failed refresh keeps the count with its time and says so', async () => {
  now = { doc: doc(0, zay), hub: null }
  const page = await open('/ai-tools')
  assert.equal(await text(page, '[data-questions] .cv'), '262')
  now = null
  await page.clock.runFor(61_000)
  await page.waitForFunction(() => /^Could not refresh/.test(document.querySelector('.live-src').textContent))
  assert.match(await text(page, '.live-src'), /^Could not refresh\. Per hour, from Zayden's own count, read 9:00 AM PT$/)
  await page.context().close()
})

test('a figure is the one the product is known by, or it is not read: never another kind in its place', () => {
  const price = { key: 'priceIn', label: 'API price in', value: 0.4, unit: 'usd', state: 'ok' }
  assert.deepEqual(leadFigure({ id: 'zayden', status: 'live', state: 'ok', figures: [price] }), { text: null, label: 'Not read right now' })
  assert.equal(leadFigure({ id: 'morionsafe', status: 'live' }).label, 'No public figures yet')
  assert.equal(leadFigure({ id: 'morion', status: 'launching' }).label, 'Not open yet')
})

test('a service that is not open is not counted; no services = no count', () => {
  const h = hub(0, 3)
  h.services.push({ key: 'd', name: 'd', url: 'https://d.example', up: true, state: 'coming', history: [] })
  assert.deepEqual([answering(h).up, answering(h).of, answering(h).at], [3, 3, at(0)])
  assert.equal(answering({ services: [] }), null)
  // a server that just started has one check and no line: its own mean is shown, never "Not read" beside a count
  const one = { services: [{ name: 'a', url: 'https://a.example', up: true, state: 'live', ms: 100, history: [{ t: at(0), ms: 100 }] }, { name: 'b', url: 'https://b.example', up: true, state: 'live', ms: 201, history: [{ t: at(0), ms: 201 }] }, { name: 'c', url: 'https://c.example', up: false, state: 'live', ms: null, history: [] }] }
  assert.deepEqual([answering(one).now, answering(one).line.length], [151, 0])
  const first = renderProjectsV3('', { doc: null, hub: one, products: PRODUCTS }), side = first.slice(first.indexOf('data-answer'), first.indexOf('</section>', first.indexOf('data-answer')))
  assert.match(side, />151<\/span>/); assert.match(side, /The line starts after three readings/); assert.doesNotMatch(side, /Not read/)
  assert.match(renderProjectsV3('', { doc: null, hub: null, products: PRODUCTS }), /Not read/)
  assert.equal(answering(null), null)
})

test('each row says its state and figure to a screen reader', () => {
  const html = renderProjectsV3('', { doc: doc(0, rh()), hub: null, products: PRODUCTS })
  for (const m of html.matchAll(/<a class="pr"[^>]*>/g)) assert.ok(!/aria-label/.test(m[0]), m[0])
})

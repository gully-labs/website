// The project tape under the site header (server/tape.mjs, public/corp/tape.js, public/corp/tape.css).
//   node --test scripts/test-tape.mjs
// No network: the board is a stand-in, and every figure on the page must be one the endpoint sent.
// The browser part draws the home (v2 frame) and /downloads (page frame) with the real renderers.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { FIGURE, MAX_AGE_SEC, tapeDoc, withTape } from '../server/tape.mjs'
import { renderCorporate } from '../server/corporate.mjs'
import { renderDownloads } from '../server/extra-pages.mjs'
import { PRODUCTS, handleLabsStats, labsTape, setLabsStatsForTest } from '../server/labs-stats.mjs'

const PUB = fileURLToPath(new URL('../public', import.meta.url))
const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')
const T0 = Date.parse('2026-12-22T20:00:00Z')
/** A board: every live project with a figure carries 1234.5 (USD) or 1234567 (count); `change` overrides a product. */
const COUNT = new Set(['oriden', 'zayden', 'gullyrpc', 'cairn'])
const boardAt = (t, change = {}) => ({
  generatedAt: new Date(t).toISOString(), totals: [], events: [], issues: [],
  products: PRODUCTS.map((p) => ({ ...p, state: FIGURE[p.id] ? 'ok' : 'nofigures', readAt: new Date(t - 1000).toISOString(), figures: FIGURE[p.id] ? [{ key: FIGURE[p.id], label: 'Total', value: COUNT.has(p.id) ? 1234567 : 1234.5, unit: COUNT.has(p.id) ? 'count' : 'usd', window: '24 h', source: 'https://example.test/v1', state: 'ok' }] : [], ...(change[p.id] ?? {}) })),
})
const withFig = (id, over) => ({ [id]: { figures: [{ ...boardAt(T0).products.find((p) => p.id === id).figures[0], ...over }] } })
const one = (id, change) => tapeDoc(boardAt(T0, change), PRODUCTS, T0).items.find((i) => i.id === id)

test('all our projects, each once, in the product list order, with their link and official mark; no retired name', () => {
  const { items } = tapeDoc(boardAt(T0), PRODUCTS, T0)
  assert.deepEqual(items.map((i) => [i.name, i.href]), PRODUCTS.map((p) => [p.name, p.href]))
  for (const i of items) assert.ok(fs.existsSync(path.join(PUB, i.mark)), i.mark)
  assert.doesNotMatch(items.map((i) => i.name).join('|'), /Gully (ID|AI|Pay|RPC|Chain|Multisig|Studio|Oracle)|HolderMaps|Passwell/)
  const registry = JSON.parse(read('server/data/registry-products.json')).products, list = JSON.parse(read('server/data/labs-products.json'))
  for (const r of registry.filter((x) => ['live', 'launching', 'soon'].includes(x.status) && !list.excluded[x.id])) assert.ok(PRODUCTS.some((p) => p.registry === r.id && items.some((i) => i.id === p.id)), r.id)
})

test('a figure is the board\'s own, with unit, source and read time, and the same one as on the home card', () => {
  assert.deepEqual(one('routerhouse').figure, { text: '$1,234.50', label: 'total, 24 h', at: new Date(T0 - 1000).toISOString(), source: 'example.test' })
  assert.equal(one('gullyrpc').figure.text, '1.23M')
  assert.equal(one('swoop', withFig('swoop', { label: 'Paid (USDC)' })).figure.label, 'paid (USDC), 24 h')
  const lead = Object.fromEntries([...read('public/corp/home-v2.js').match(/const LEAD = \{(.*?)\}\n/)[1].matchAll(/(\w+): \['(\w+)'/g)].map((m) => [m[1], m[2]]))
  assert.deepEqual(FIGURE, lead)
})

test('no figure to show = the status word: held, soon, missing, zero, stale, failing, paused, not live yet', () => {
  for (const over of [{ state: 'held', value: null }, { state: 'soon' }, { value: null }, { value: 0 }, { value: NaN }, { value: 0.001 }]) { const i = one('routerhouse', withFig('routerhouse', over)); assert.equal(i.figure, null, JSON.stringify(over)); assert.equal(i.status, 'Live') }
  assert.deepEqual([one('routerhouse', { routerhouse: { state: 'stale' } })].map((i) => [i.figure, i.status]), [[null, 'Stale']])
  assert.deepEqual([one('routerhouse', { routerhouse: { state: 'error' } })].map((i) => [i.figure, i.status]), [[null, 'Not answering']])
  for (const p of PRODUCTS.filter((x) => x.status !== 'live')) { assert.equal(one(p.id).figure, null); assert.ok(['Launching', 'Soon', 'Renaming'].includes(one(p.id).status)) }
})

test('Cairn: Paused while its feeds are stale, and never a price', () => {
  const i = one('cairn', { cairn: { paused: true } })
  assert.deepEqual([i.status, i.figure], ['Paused', null])
  assert.equal(FIGURE.cairn, 'feeds', 'the only Cairn figure is how many feeds there are')
})

test('no coin or stock price, no quote, no outside source, no pause button', () => {
  const src = read('server/tape.mjs') + read('public/corp/tape.js') + read('public/corp/tape.css') + read('src/components/SiteTape.tsx')
  assert.doesNotMatch(src, /https:\/\/|\/v1\/|change24h|stocks\/|tokens\/(eth|btc)|<button|'button'/)
  assert.doesNotMatch(read('public/corp/tape.js'), /\$\d|Math\.random/)
  assert.doesNotMatch(read('public/corp/tape.css').replace(/\/\*[\s\S]*?\*\//g, ''), /#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/, 'no raw colour')
})

test('no current board: live projects say Not read, no figure; launching and soon keep the registry\'s word', () => {
  for (const b of [null, boardAt(T0 - (MAX_AGE_SEC + 1) * 1000)]) {
    const d = tapeDoc(b, PRODUCTS, T0)
    assert.equal(d.readAt, null)
    assert.equal(d.items.length, PRODUCTS.length)
    for (const i of d.items) { assert.equal(i.figure, null); assert.equal(i.status, PRODUCTS.find((p) => p.id === i.id).status === 'live' ? 'Not read' : { launching: 'Launching', soon: 'Soon', renaming: 'Renaming' }[PRODUCTS.find((p) => p.id === i.id).status]) }
  }
})

test('GET /api/labs/stats?view=tape: small, short cache; without the view the board is unchanged', async () => {
  setLabsStatsForTest(boardAt(Date.now()))
  const ask = async (q) => { let out; await handleLabsStats({ method: 'GET' }, {}, new URL(`http://x/api/labs/stats${q}`), (_r, code, body, h) => { out = { code, body, h } }); return out }
  const t = await ask('?view=tape')
  assert.equal(t.code, 200)
  assert.equal(t.h['Cache-Control'], 'public, max-age=15')
  assert.ok(t.body.length < 6000, `${t.body.length} bytes`)
  assert.deepEqual(JSON.parse(t.body).items, labsTape().items)
  assert.ok(JSON.parse((await ask('')).body).products)
})

/* ---------------------------------------------------------------------------------------------- in a browser --- */
let server, base, browser
let feed = null // what the endpoint answers in a test; null = the real handler
const TYPES = { '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json' }
const fresh = () => { feed = null; setLabsStatsForTest(boardAt(Date.now())) }
before(async () => {
  fresh()
  server = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x')
    if (u.pathname === '/api/labs/stats') {
      if (feed && u.searchParams.get('view') === 'tape') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(feed())) }
      return handleLabsStats(req, res, u, (r, code, body, h) => { r.writeHead(code, h); r.end(body) })
    }
    const html = u.pathname === '/home' ? withTape(await renderCorporate('<title>t</title>', { doc: boardAt(Date.now()), analytics: false }), 'v2', feed ? feed() : labsTape()) : u.pathname === '/downloads' ? withTape(renderDownloads('<title>t</title>'), 'page', feed ? feed() : labsTape()) : null
    if (html) { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(html) }
    const f = path.join(PUB, path.normalize(u.pathname))
    if (!f.startsWith(PUB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end() }
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)] ?? 'application/octet-stream' })
    res.end(fs.readFileSync(f))
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${server.address().port}`
  browser = await chromium.launch()
})
after(async () => { await browser?.close(); server?.closeAllConnections?.(); server?.close() })

async function open(p, { width = 1440, theme = 'dark', reducedMotion = 'no-preference' } = {}) {
  const phone = width < 768
  const ctx = await browser.newContext({ viewport: { width, height: phone ? 844 : 900 }, reducedMotion, isMobile: phone, hasTouch: phone })
  await ctx.addInitScript((t) => {
    localStorage.setItem('gl-theme', t)
    window.__shift = []
    window.__room = new Set() // px between the header and the content, on every frame from the first one
    const look = () => { const h = document.querySelector('header'), m = document.querySelector('main'); if (h && m && document.styleSheets.length) window.__room.add(Math.round((m.getBoundingClientRect().top - h.getBoundingClientRect().bottom) * 10) / 10); requestAnimationFrame(look) }
    requestAnimationFrame(look)
    new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__shift.push({ v: e.value, src: e.sources.map((x) => { const n = x.node?.nodeType === 1 ? x.node : x.node?.parentElement; return `${n?.closest('.gtape') ? 'TAPE ' : ''}${n?.tagName}.${n?.className} y ${x.previousRect.y}>${x.currentRect.y} x ${x.previousRect.x}>${x.currentRect.x}` }) }) }).observe({ type: 'layout-shift', buffered: true })
  }, theme)
  const page = await ctx.newPage()
  await page.goto(base + p, { waitUntil: 'load' })
  await page.waitForSelector('.tp-row a')
  return page
}
const X = (page) => page.evaluate(() => new DOMMatrix(getComputedStyle(document.querySelector('.tp-track')).transform).m41)
const moved = async (page) => { const a = await X(page); await page.waitForTimeout(400); return Math.abs((await X(page)) - a) }

test('browser: every project, figure and status on the tape is the endpoint\'s, in order, under the header', async () => {
  for (const p of ['/home', '/downloads']) {
    fresh()
    const page = await open(p)
    const doc = await page.evaluate(() => fetch('/api/labs/stats?view=tape').then((r) => r.json()))
    const shown = await page.$$eval('.tp-row:not(.tp-clone) a', (as) => as.map((a) => ({ href: a.getAttribute('href'), name: a.querySelector('b').textContent, value: a.querySelector('.tp-n,.tp-s').textContent, label: a.querySelector('.tp-l')?.textContent ?? null, title: a.title })))
    assert.deepEqual(shown.map(({ title, ...x }) => x), doc.items.map((i) => ({ href: i.href, name: i.name, value: i.figure?.text ?? i.status, label: i.figure?.label ?? null })))
    for (const s of shown) assert.match(s.title, /Read \d{1,2}:\d\d [AP]M PT/, 'says when it was read')
    for (const s of shown.filter((x) => x.label)) assert.match(s.title, /PT from example\.test/, 'names its source')
    const box = await page.evaluate(() => { const h = document.querySelector('header').getBoundingClientRect(), t = document.querySelector('.gtape').getBoundingClientRect(); return { gap: Math.round(t.top - h.bottom), height: t.height, broken: [...document.querySelectorAll('.gtape img')].filter((i) => i.complete && !i.naturalWidth).length, buttons: document.querySelectorAll('.gtape button').length } })
    assert.deepEqual(box, { gap: 0, height: 53, broken: 0, buttons: 0 })
    await page.context().close()
  }
})

test('browser: a stale or failed source leaves the tape and nothing below it moves', async () => {
  fresh()
  const page = await open('/home')
  assert.ok(await page.locator('.tp-row:not(.tp-clone) .tp-n').count() > 0)
  await page.waitForTimeout(500)
  await page.evaluate(() => { window.__shift = [] })
  const top = await page.evaluate(() => document.querySelector('main').getBoundingClientRect().top)
  feed = () => tapeDoc(null, PRODUCTS)
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await page.waitForFunction(() => !document.querySelector('.tp-n'))
  assert.equal(await page.locator('.tp-row:not(.tp-clone) a').count(), PRODUCTS.length)
  assert.equal(await page.evaluate(() => document.querySelector('main').getBoundingClientRect().top), top)
  assert.deepEqual(await page.evaluate(() => window.__shift), [])
  await page.context().close()
})

test('browser: a figure past its age limit goes even when the server no longer answers', async () => {
  const old = tapeDoc(boardAt(Date.now()), PRODUCTS)
  feed = () => ({ ...old, now: new Date().toISOString(), readAt: new Date(Date.now() - (MAX_AGE_SEC - 4) * 1000).toISOString() })
  const page = await open('/home')
  assert.ok(await page.locator('.tp-n').count() > 0)
  await page.route('**/api/labs/stats*', (r) => r.abort())
  await page.waitForFunction(() => !document.querySelector('.tp-n'), null, { timeout: 15_000 })
  await page.context().close()
})

test('browser: layout shift from the tape is 0, no sideways scroll, 44 px targets, at 390, 768, 1440 and 1920', async () => {
  fresh()
  for (const p of ['/home', '/downloads']) for (const width of [390, 768, 1440, 1920]) for (const theme of ['dark', 'light']) {
    fresh()
    const page = await open(p, { width, theme })
    await page.waitForTimeout(700)
    const r = await page.evaluate(() => ({
      // the page's own header controls and web fonts settle by themselves; the tape must add nothing to that
      shift: window.__shift.filter((x) => x.src.some((n) => n.startsWith('TAPE'))),
      room: [...window.__room],
      wide: document.scrollingElement.scrollWidth - innerWidth,
      small: [...document.querySelectorAll('.gtape a')].filter((e) => e.getBoundingClientRect().height < 44 || e.getBoundingClientRect().width < 44).length,
    }))
    assert.deepEqual(r, { shift: [], room: [53], wide: 0, small: 0 }, `${p} ${width} ${theme}`)
    await page.context().close()
  }
})

test('browser: text is AA on the tape in both themes', async () => {
  fresh()
  for (const p of ['/home', '/downloads']) for (const theme of ['dark', 'light']) {
    const page = await open(p, { theme })
    const low = await page.evaluate(() => {
      const cv = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
      const rgb = (c) => { cv.clearRect(0, 0, 1, 1); cv.fillStyle = c; cv.fillRect(0, 0, 1, 1); return [...cv.getImageData(0, 0, 1, 1).data].slice(0, 3) }
      const lum = (c) => { const [r, g, b] = rgb(c).map((v) => (v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
      const bg = lum(getComputedStyle(document.querySelector('.gtape')).backgroundColor)
      return [...document.querySelectorAll('.tp-row:not(.tp-clone) :is(b,.tp-n,.tp-l,.tp-s)')].map((e) => { const l = lum(getComputedStyle(e).color); return [e.className || e.tagName, +((Math.max(l, bg) + 0.05) / (Math.min(l, bg) + 0.05)).toFixed(2)] }).filter(([, c]) => c < 4.5)
    })
    assert.deepEqual(low, [], `${p} ${theme}`)
    await page.context().close()
  }
})

test('browser: it runs, and stops for the pointer and the keyboard', async () => {
  fresh()
  const page = await open('/home')
  assert.ok(await moved(page) > 5, 'it moves')
  await page.hover('.tp-view')
  assert.equal(await moved(page), 0, 'stops under the pointer')
  await page.mouse.move(700, 700)
  assert.ok(await moved(page) > 5)
  await page.focus('.tp-row:not(.tp-clone) a')
  for (let i = 0; i < 9; i++) await page.keyboard.press('Tab')
  assert.equal(await moved(page), 0, 'stops while the keyboard is inside')
  const f = await page.evaluate(() => { const a = document.activeElement, r = a.getBoundingClientRect(), v = document.querySelector('.tp-view').getBoundingClientRect(); return { inRow: !!a.closest('.tp-row:not(.tp-clone)'), seen: r.left >= v.left - 1 && r.right <= v.right + 1 } })
  assert.deepEqual(f, { inRow: true, seen: true })
  await page.context().close()
})

test('browser: reduced motion = one still row that scrolls by hand', async () => {
  fresh()
  for (const width of [390, 1440]) {
    const page = await open('/home', { width, reducedMotion: 'reduce' })
    assert.equal(await moved(page), 0)
    const r = await page.evaluate(() => { const v = document.querySelector('.tp-view'); v.scrollLeft = 200; return { anim: getComputedStyle(document.querySelector('.tp-track')).animationName, copy: getComputedStyle(document.querySelector('.tp-clone')).display, left: v.scrollLeft, height: document.querySelector('.gtape').getBoundingClientRect().height } })
    assert.deepEqual(r, { anim: 'none', copy: 'none', left: 200, height: 53 })
    await page.context().close()
  }
})

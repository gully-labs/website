// RouterHouse volume counts our own swaps (owner, 2026-12-29): wherever a page shows it, the same tile says so once, in the
// feed's own words; a figure that was not read says "Not read", never $0. In a real browser, on the home page (phone and
// desktop), the tape and the docs, with a stand-in board.   node --test --test-force-exit scripts/test-rh-volume.mjs
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { RH_NOTE } from '../server/labs-stats.mjs'
import { statTiles } from '../server/stat-tiles.mjs'
import { renderHomeV2 } from '../server/home-v2.mjs'
import { renderUiKitGuide } from '../server/docs-v2.mjs'
import { HOME_MENU } from '../server/home-menu.mjs'
import { tapeDoc, withTape } from '../server/tape.mjs'

const PUB = fileURLToPath(new URL('../public', import.meta.url))
const PRODUCTS = JSON.parse(fs.readFileSync(new URL('../server/data/labs-products.json', import.meta.url), 'utf8')).products
const DAY = 86_400_000
const V = { '24 h': 39.12, '7 d': 214.56, '30 d': 1061.4 }

/** ok: the figures and the sentence · held: the 24 h figure was not read · error: the product was not read */
function board(state = 'ok') {
  const now = Date.now(), ago = (ms) => new Date(now - ms).toISOString()
  const daily = Array.from({ length: 30 }, (_, i) => ({ t: ago((29 - i) * DAY).slice(0, 10), v: i === 29 ? 39.12 : 35.25 }))
  const hourly = Array.from({ length: 24 }, (_, i) => ({ t: ago((23 - i) * 3_600_000), v: i === 23 ? 39.12 : 0 }))
  const f = (key, window) => ({ key, label: `${window} volume`, window, unit: 'usd', source: 'https://app.routerhouse.xyz/api/listing/v1/stats', note: RH_NOTE, ...(state === 'held' && window === '24 h' ? { state: 'held', value: null } : { state: 'ok', value: V[window] }) })
  const rh = state === 'error' ? { state: 'error', error: 'a chain behind the RouterHouse volume is late', figures: [] }
    : { state: 'ok', note: RH_NOTE, readAt: ago(1000), figures: [f('volume24h', '24 h'), f('volume7d', '7 d'), f('volume30d', '30 d')], series: daily, byChain30: [{ chainId: 8453, usd: 900 }, { chainId: 56, usd: 161.4 }], ranges: { '24h': { points: hourly }, '7d': { points: daily.slice(-7) }, '30d': { points: daily, source: 'https://app.routerhouse.xyz/' } } }
  const totals = Object.entries(V).map(([window, usd]) => (state === 'error' || (state === 'held' && window === '24 h') ? { label: 'Volume', window, usd: null, parts: [] } : { label: 'Volume', window, usd, note: RH_NOTE, parts: [{ id: 'routerhouse', usd }] }))
  const doc = { generatedAt: ago(1000), products: PRODUCTS.map((p) => ({ ...p, href: p.href ?? p.fallback, link: true, figures: [], state: 'nofigures', ...(p.id === 'routerhouse' ? rh : {}) })), totals, events: [] }
  doc.tiles = statTiles(doc)
  return doc
}

let server, base, browser, now = 'ok'
const TYPES = { '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' }
before(async () => {
  server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x'), send = (type, body) => { res.writeHead(200, { 'content-type': type }); res.end(body) }
    if (u.pathname === '/api/labs/stats') return send('application/json', JSON.stringify(u.searchParams.get('view') === 'tape' ? tapeDoc(board(now), PRODUCTS) : board(now)))
    if (u.pathname === '/home') return send('text/html; charset=utf-8', withTape(renderHomeV2('<title>t</title>', { doc: board(now), menu: HOME_MENU, products: PRODUCTS }), 'v2', tapeDoc(board(now), PRODUCTS)))
    if (u.pathname === '/docs') return send('text/html; charset=utf-8', renderUiKitGuide('<title>t</title>', { analytics: false }))
    const f = path.join(PUB, path.normalize(u.pathname))
    if (!f.startsWith(PUB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end() }
    send(TYPES[path.extname(f)] ?? 'application/octet-stream', fs.readFileSync(f))
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${server.address().port}`
  browser = await chromium.launch()
})
after(async () => { await browser?.close(); server?.closeAllConnections?.(); server?.close() })
async function open(p, width) {
  const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: 'reduce' })
  await page.goto(base + p, { waitUntil: 'load' })
  await page.waitForTimeout(900)
  return page
}

/** Every shown RouterHouse volume, with how often its own tile says the sentence. */
const shown = (page, figures, note) => page.evaluate(({ figures, note }) => {
  const out = []
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    if (!figures.some((f) => n.textContent.includes(f)) || n.parentElement.closest('script,style,template')) continue
    if (!n.parentElement.getClientRects().length) continue
    const t = n.parentElement.closest('.pcard,.pane,.tp-i,[data-ex]')
    out.push({ at: t ? t.id || t.className || 'docs example' : `no tile: ${n.parentElement.outerHTML.slice(0, 80)}`, says: t ? [...t.querySelectorAll('*')].filter((e) => e.getClientRects().length && [...e.childNodes].some((c) => c.nodeType === 3 && c.textContent.includes(note))).length : 0 })
  }
  return out
}, { figures, note })
const FIGS = ['$39.12', '$214.56', '$1,061.40', '$900.00', '$161.40', '$35.25']

test('the sentence is the agreed one', () => assert.equal(RH_NOTE, 'Includes our own test swaps.'))

test('home, phone and desktop: every RouterHouse volume has the sentence on its own tile, once, in every window', async () => {
  now = 'ok'
  for (const width of [360, 1440]) {
    const page = await open('/home', width)
    for (const win of ['24h', '7d', '30d']) {
      await page.click(`[data-vwin="${win}"]`)
      const s = await shown(page, FIGS, RH_NOTE)
      for (const x of s) assert.equal(x.says, 1, `${width} px, ${win}: ${JSON.stringify(x)}`)
      for (const id of ['p-routerhouse', 'volume']) assert.ok(s.some((x) => x.at === id), `${width} px, ${win}: ${id} shows the volume`)
      assert.ok(s.some((x) => /tp-i/.test(x.at)), 'the tape shows the volume')
    }
    for (const sel of ['#stack', '.byc']) assert.equal(await page.locator(`${sel} [data-note]`).innerText(), RH_NOTE, `${sel}: the chart says it too`)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0)
    await page.close()
  }
})

test('the docs example shows the volume with the sentence', async () => {
  now = 'ok'
  const page = await open('/docs', 1440)
  assert.match(await page.locator('[data-ex]').innerText(), /\$39/)
  assert.equal((await page.locator('[data-ex]').innerText()).split(RH_NOTE).length, 2)
  await page.close()
})

test('not read says so and is never $0; the sentence goes with the figure', async () => {
  for (const s of ['held', 'error']) {
    now = s
    const page = await open('/home', 1440)
    const card = await page.locator('#p-routerhouse [data-k]').innerText(), tile = await page.locator('#volume').innerText()
    assert.match(card, /Not read/, `${s}: card`)
    assert.match(tile, /Not read/, `${s}: volume tile`)
    for (const t of [card, tile]) assert.doesNotMatch(t, /\$0(\.00)?\b/, s)
    assert.ok(!tile.includes(RH_NOTE), `${s}: no sentence without its figure`)
    assert.equal(await page.locator('.tp-row:not(.tp-clone) .tp-i', { hasText: 'RouterHouse' }).locator('.tp-n').count(), 0, `${s}: tape`)
    await page.close()
  }
})

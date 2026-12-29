// The facts on the home page in a real browser (server/fact-view.mjs, public/corp/home-v2.js).
//   node --test scripts/test-home-facts-page.mjs
// Blocking: the approved row, chips and button on every card at the four widths; what was read more than five minutes ago
// goes, also when the server no longer answers; the sources panel by keyboard; still with reduced motion; no page movement.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { startNavHarness } from './design/nav-harness.mjs'
import { homeFacts } from './fixtures/home-facts.mjs'
import { homeView } from '../server/fact-view.mjs'
import { renderHomeV2, slim } from '../server/home-v2.mjs'
import { HOME_MENU } from '../server/home-menu.mjs'
import { PRODUCTS } from '../server/labs-stats.mjs'
import { current } from '../server/corporate.mjs'

let h, browser
before(async () => { h = await startNavHarness(); browser = await chromium.launch() })
after(async () => { await browser?.close(); await h?.close() })

const board = (ageSec = 0, facts = homeFacts()) => ({ generatedAt: new Date(Date.now() - ageSec * 1000).toISOString(), facts, money: {}, homeTiles: {}, totals: [], events: [], products: PRODUCTS.map((p) => ({ ...p, state: 'ok', readAt: new Date().toISOString(), figures: [{ key: 'volume30d', label: 'Volume', window: '30 d', unit: 'usd', value: 1.51, state: 'ok', source: 'https://example.test/v1', ownOut: p.id === 'routerhouse' }] })) })
const draw = (doc) => renderHomeV2('<title>t</title>', { doc, menu: HOME_MENU, products: PRODUCTS })
/** `doc`: what the page was drawn from; `feed`: what the server answers after that (null = nothing). */
async function open({ width = 1440, theme = 'dark', reducedMotion = 'no-preference', doc = board(), feed = null } = {}) {
  const phone = width < 768
  const ctx = await browser.newContext({ viewport: { width, height: phone ? 844 : 900 }, reducedMotion, isMobile: phone, hasTouch: phone })
  await ctx.addInitScript((t) => { localStorage.setItem('gl-theme', t); window.__cls = 0; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__cls += e.value }).observe({ type: 'layout-shift', buffered: true }) }, theme)
  const page = await ctx.newPage()
  await page.route('**/api/labs/stats*', (r) => { const d = feed?.(); return d ? r.fulfill({ json: homeView(d, PRODUCTS, slim(d)) }) : r.abort() })
  await page.route(`${h.base}/`, (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', body: draw(doc) }))
  await page.goto(`${h.base}/`, { waitUntil: 'load' })
  return page
}
const live = (page) => page.locator('#products .chip.good').count()

test('every card at 390, 768, 1024, 1440 and 1920, dark and light: the row fits, 44 px button, nothing moves, no broken mark', async () => {
  for (const width of [390, 768, 1024, 1440, 1920]) for (const theme of ['dark', 'light']) {
    const page = await open({ width, theme })
    await page.waitForTimeout(600)
    const r = await page.evaluate(() => {
      const box = (e) => e.getBoundingClientRect(), bad = []
      for (const c of document.querySelectorAll('.pcard')) {
        const b = box(c), row = c.querySelector('.pc-k'), v = c.querySelector('.hf-v'), n = c.querySelector('.f b'), id = c.id || c.dataset.chain
        for (const e of c.querySelectorAll('.f small, .hf-v, .hf-v > *, .chip')) if (box(e).right > b.right - 12 || box(e).left < b.left + 12) bad.push(`${id}: ${e.className || e.tagName} is out of its card`)
        if (v && box(n).right > box(v).left + 1) bad.push(`${id}: the figure is under the drawing`)
        if (c.id && box(row).height !== 61) bad.push(`${id}: row ${box(row).height} px`)
        const btn = c.parentElement.querySelector('.hf-b')
        if (c.id && (!btn || box(btn).width < 44 || box(btn).height < 44)) bad.push(`${id}: button`)
        if (btn) for (const chip of c.querySelectorAll('.chip')) if (box(chip).right > box(btn).left + 8) bad.push(`${id}: a chip is under the button`)
      }
      return { bad, cls: window.__cls, wide: document.documentElement.scrollWidth - innerWidth, cards: document.querySelectorAll('#products .pcard').length }
    })
    assert.deepEqual(r.bad, [], `${width} ${theme}`)
    assert.deepEqual([r.wide, r.cards], [0, PRODUCTS.length])
    assert.ok(r.cls <= 0.01, `${width} ${theme}: the page moved ${r.cls}`)
    for (const id of ['products', 'live']) await page.locator(`#${id} img`).evaluateAll((l) => Promise.all(l.map((i) => { i.loading = 'eager'; return i.decode() })))
    await page.context().close()
  }
})

test('a read older than five minutes goes, although the server no longer answers', async () => {
  const page = await open({ doc: board(296) })
  assert.ok(await live(page) > 5)
  await page.waitForFunction(() => !document.querySelector('#products .chip.good, #products .pc-k b'), null, { timeout: 15_000 })
  assert.doesNotMatch(await page.locator('#products').innerText(), /\blive\b/i)
  assert.match(await page.locator('[data-proof]').innerText(), /Not read/)
  assert.equal(await page.locator('.hf-chains .pcard').count(), 0)
  await page.locator('[data-src-of="routerhouse"]').click()
  assert.doesNotMatch(await page.locator('dialog[open]').innerText(), /\$|exchanges/i)
  await page.context().close()
})

test('a page drawn from an old board says nothing is live, and fills in with the next read', async () => {
  const page = await open({ doc: current(board(3600)), feed: () => board() })
  assert.equal(await live(page), 0)
  await page.waitForFunction(() => document.querySelectorAll('#products .chip.good').length > 5, null, { timeout: 15_000 })
  assert.match(await page.locator('[data-proof]').innerText(), /\d+\s+live/)
  await page.context().close()
})

test('the first page after a restart has no board: it asks at once, fills in, and nothing moves', async () => {
  for (const width of [390, 768, 1024, 1440]) {
    const page = await open({ width, doc: null, feed: () => board() })
    await page.waitForFunction(() => document.querySelectorAll('#products .chip.good').length > 5, null, { timeout: 5_000 })
    assert.match(await page.locator('[data-proof]').innerText(), /\d+\s+live/)
    const moved = await page.evaluate(() => window.__cls)
    assert.ok(moved <= 0.01, `${width}: the page moved ${moved}`)
    await page.context().close()
  }
})

test('a product whose feed fails at the next read says Not read; a chain that opens is a toast', async () => {
  let facts = homeFacts()
  const was = structuredClone(facts), r = was.routerhouse.facts[1]
  r.chains = r.chains.filter((c) => c !== 'solana'); r.data = r.data.filter((d) => d.n !== 'Solana')
  facts = { ...facts, cairn: { part: null, soon: 'Not read', facts: [], live: false } }
  const page = await open({ doc: board(0, was), feed: () => board(0, facts) })
  await page.evaluate(() => { Object.defineProperty(performance, 'now', { value: () => 61_000 + Date.now() - performance.timeOrigin }); document.dispatchEvent(new Event('visibilitychange')) })
  await page.waitForFunction(() => /Not read right now/.test(document.querySelector('[data-k="cairn"]').textContent))
  assert.match(await page.locator('body').innerText(), /RouterHouse is open on Solana/)
  assert.doesNotMatch(await page.locator('body').innerText(), /is open on (Base|Anubis)/)
  await page.context().close()
})

test('the sources panel by keyboard: facts, sources, times and money; Escape gives the focus back', async () => {
  const page = await open()
  const btn = page.locator('[data-src-of="routerhouse"]')
  await btn.focus()
  await page.keyboard.press('Enter')
  const said = await page.locator('dialog[open]').innerText()
  assert.match(said, /Exchanges connected/); assert.match(said, /api\.routerhouse\.xyz/); assert.match(said, /[AP]M PT/); assert.match(said, /Volume, 30 d\s+\$1\.51/)
  assert.equal(await page.locator('dialog[open]').getAttribute('aria-label'), 'RouterHouse')
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('dialog[open]').count(), 0)
  assert.equal(await page.evaluate(() => document.activeElement.dataset.srcOf), 'routerhouse')
  // a product whose feed does not say it leaves our own activity out: no money at all
  await page.locator('[data-src-of="gullypay"]').click()
  assert.doesNotMatch(await page.locator('dialog[open]').innerText(), /Money|\$/)
  await page.context().close()
})

test('the area filter hides whole cards, and reduced motion means nothing moves', async () => {
  const page = await open({ reducedMotion: 'reduce' })
  await page.locator('[data-pf] [data-a="pay"]').click()
  assert.deepEqual(await page.locator('#products .hf-c:visible .pc-b b').allInnerTexts(), PRODUCTS.filter((p) => p.group === 'pay').map((p) => p.name))
  assert.equal(await page.locator('#products .hf-b:visible').count(), PRODUCTS.filter((p) => p.group === 'pay').length)
  await page.locator('[data-pf] [data-a="all"]').click()
  assert.deepEqual(await page.locator('.hf .mk, .hf .pip, .hf .fd, .hf .bk, .hf .bar i, .hf path').evaluateAll((l) => [...new Set(l.map((e) => getComputedStyle(e).animationName))]), ['none'])
  await page.context().close()
})

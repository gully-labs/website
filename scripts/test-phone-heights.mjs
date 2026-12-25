// A phone page has a height budget per page type (UX audit Dec 24, L18: /downloads was 19 screens, /tracker 11.4).
//   npm run build && node --test scripts/test-phone-heights.mjs      (SHOTS=<dir> saves every page in full)
// BLOCKING. The budgets (scripts/design/phone-heights.json) may only shrink, and what a page folds away still opens.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import test, { after } from 'node:test'
import { launch } from './design/launch.mjs'

const ROOT = path.resolve(import.meta.dirname, '..')
const FILE = 'scripts/design/phone-heights.json'
const B = JSON.parse(fs.readFileSync(path.join(ROOT, FILE), 'utf8'))

test('the budgets only shrink, and no page leaves the list', (t) => {
  let old
  try { old = JSON.parse(execFileSync('git', ['show', `origin/main:${FILE}`], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })) } catch { return t.skip('no copy on main to compare with') }
  for (const [k, v] of Object.entries(old.types)) assert.ok(B.types[k] <= v, `${k}: ${v} screens on main, ${B.types[k]} here`)
  for (const [p, k] of Object.entries(old.pages)) assert.ok(B.pages[p] && B.types[B.pages[p]] <= old.types[k], `${p}: dropped, or moved to a taller type`)
})

const built = fs.existsSync(path.join(ROOT, 'dist/index.html'))
const skip = !built && 'dist/ is missing: npm run build'
let env = null
async function open(p, { width = 390, theme = 'dark', tracker = (d) => d } = {}) {
  const H = await import('./e2e-harness.mjs')
  env ??= { base: (await H.bootServer({ port: Number(process.env.TEST_PORT) || 8797 })).base, browser: await launch() }
  const small = width < 700
  const ctx = await env.browser.newContext({ viewport: { width, height: small ? 844 : 900 }, isMobile: small, hasTouch: small, reducedMotion: 'reduce' })
  await ctx.route((u) => u.origin !== new URL(env.base).origin, (r) => r.abort())
  // Zayden's own service, which the chat reads from the browser: up, with its limits (no question is asked in this file).
  await ctx.route('https://api.askzayden.xyz/v1/status', (r) => r.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { state: 'up', ask: { ready: true, chunks: 1685, builtAt: '2026-12-25T15:12:58.981Z' }, free: { noAccountTotal: 3, accountPerDay: 20 } } }))
  await ctx.route(`${env.base}/api/tracker`, (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(tracker(H.trackerFixture())) }))
  await ctx.addInitScript((t) => localStorage.setItem('gl-theme', t), theme)
  const page = await ctx.newPage()
  await page.goto(env.base + p, { waitUntil: 'load' })
  await page.locator('h1').first().waitFor({ timeout: 20_000 })
  await page.waitForTimeout(1200)
  if (process.env.SHOTS) {
    fs.mkdirSync(process.env.SHOTS, { recursive: true })
    await page.evaluate(async () => { for (let y = 0; y < document.documentElement.scrollHeight; y += 500) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 120)) } window.scrollTo(0, 0) })
    await page.screenshot({ path: path.join(process.env.SHOTS, `${p.replace(/\W+/g, '-').slice(1)}-${width}-${theme}.png`), fullPage: true })
  }
  return page
}
after(async () => {
  await env?.browser.close()
  if (built) setTimeout(() => process.exit(), 200).unref()
})

test('every page fits its budget at 390', { skip }, async () => {
  const over = []
  for (const [p, type] of Object.entries(B.pages)) {
    const page = await open(p)
    const screens = (await page.evaluate(() => document.documentElement.scrollHeight)) / B.screen
    console.log(`height ${p} ${screens.toFixed(1)} of ${B.types[type]}`)
    if (screens > B.types[type]) over.push(`${p}: ${screens.toFixed(1)} screens, a ${type} page may have ${B.types[type]}`)
    await page.context().close()
  }
  assert.deepEqual(over, [])
})

test('nothing folded away is lost: rows open, addresses open their row, views have their own address', { skip }, async () => {
  const dl = await open('/downloads')
  assert.equal(await dl.locator('details.dlg[open]').count(), 1)
  const id = await dl.locator('details.dlg:not([open]) .dlb').last().getAttribute('id')
  await dl.context().close()
  const at = await open(`/downloads#${id}`)
  assert.ok(await at.locator(`#${id}`).isVisible(), `/downloads#${id} opens its row`)
  await at.context().close()

  const sv = await open('/services')
  const row = sv.locator('.gt-services > li').nth(1)
  assert.ok(!(await row.locator('.gt-dl').isVisible()))
  await row.getByRole('button', { expanded: false }).tap()
  assert.ok(await row.locator('.gt-dl').isVisible(), 'a service opens on a tap')
  await sv.context().close()

  const tr = await open('/tracker')
  const views = tr.getByRole('navigation', { name: 'Tracker views' })
  assert.ok(await tr.locator('#tracker-detail').isVisible())
  await views.getByRole('link', { name: 'Charts' }).tap()
  await tr.waitForURL(/#charts$/)
  await tr.getByRole('heading', { name: 'How far off' }).waitFor()
  assert.ok(!(await tr.locator('#tracker-detail').isVisible()) && (await tr.getByRole('heading', { name: 'How far off' }).isVisible()))
  await tr.context().close()

  const wide = await open('/tracker', { width: 1440 })
  assert.ok((await wide.locator('#tracker-detail').isVisible()) && (await wide.getByRole('heading', { name: 'How far off' }).isVisible()), 'a wide screen shows all of it')
  assert.ok(!(await wide.getByRole('navigation', { name: 'Tracker views' }).isVisible()))
  await wide.context().close()
})

// Dec 25: the X button of the picked stock stood 3 px off a 360 px phone, but only while a stock with a long row was the widest gap.
test('tracker: the picked stock fits a 360 px phone with the longest ticker, name, price and every badge', { skip }, async () => {
  const long = (rows, k) => rows.map((r) => r[k]).sort((a, b) => b.length - a.length)[0]
  const { rows } = (await import('./e2e-harness.mjs')).trackerFixture(), ticker = long(rows, 'ticker').padEnd(6, 'W'), id = `${rows[0].chain}:${ticker}`
  const off = []
  for (const status of ['premium', 'discount', 'drifting', 'in-line', 'thin', 'unverified', 'no-pool', 'pool-unreadable', 'feed-unreadable']) {
    const worst = (d) => ({ ...d, rows: [{ ...d.rows[0], ticker, name: long(d.rows, 'name'), fair: 88_888.88, onchain: 99_999.99, gapPct: -14.99, rawGapPct: -14.99, trusted: true, status, pool: { ...d.rows[0].pool, liquidityUsd: 888_888_888 } }] })
    const page = await open(`/tracker?stock=${encodeURIComponent(id)}`, { width: 360, tracker: worst })
    const bad = await page.locator('#tracker-detail').evaluate((el) => {
      const seen = [...el.querySelectorAll('a,button,h2,dd,span')].filter((e) => e.checkVisibility())
      return { links: el.querySelectorAll('a').length, out: seen.map((e) => [e.getAttribute('aria-label') || e.textContent.trim(), e.getBoundingClientRect()]).filter(([, r]) => r.width && (r.right > innerWidth - 16 || r.left < 16)).map(([t, r]) => `${t.slice(0, 40)} ${Math.round(r.left)} to ${Math.round(r.right)}`) }
    })
    assert.ok(bad.links >= 3, `${status}: the page, pool and X links are there`)
    if (bad.out.length) off.push(`${status}: ${bad.out.join(' | ')}`)
    await page.context().close()
  }
  assert.deepEqual(off, [])
})

// Dec 25: with Zayden answering, the "cannot answer" box is gone and the side column ran 288 px past the question box at 1920.
test('ask: the side column does not leave an empty field beside it on a wide screen', { skip }, async () => {
  for (const width of [1440, 1920]) {
    const page = await open('/ask', { width })
    assert.equal(await page.getByTestId('ask-unavailable').count(), 0, 'Zayden answers in this test')
    const gap = await page.evaluate(() => document.querySelector('aside[aria-label="What Zayden reads"]').getBoundingClientRect().bottom - document.querySelector('[data-testid="ask-page"] form').getBoundingClientRect().bottom)
    console.log(`ask ${width}: side column ends ${Math.round(gap)} px below the question box`)
    assert.ok(gap < 230, `${width}: ${Math.round(gap)} px`)
    await page.context().close()
  }
})

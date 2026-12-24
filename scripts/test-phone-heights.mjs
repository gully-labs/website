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
async function open(p, { width = 390, theme = 'dark' } = {}) {
  const H = await import('./e2e-harness.mjs')
  env ??= { base: (await H.bootServer({ port: Number(process.env.TEST_PORT) || 8797 })).base, browser: await launch() }
  const small = width < 700
  const ctx = await env.browser.newContext({ viewport: { width, height: small ? 844 : 900 }, isMobile: small, hasTouch: small, reducedMotion: 'reduce' })
  await ctx.route((u) => u.origin !== new URL(env.base).origin, (r) => r.abort())
  await ctx.route(`${env.base}/api/tracker`, (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(H.trackerFixture()) }))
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

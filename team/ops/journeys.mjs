// Journey gate for the team portal (blocking in deploy-team.sh). Runs in the Playwright CI image against a candidate
// seeded by team/scripts/seed-journeys.mjs, whose chain reads are answered from recorded real mainnet transactions.
// The same journey at 390 and 1440, dark and light (one run each, one real transaction each):
//   sign-in page -> ambassador takes an on-chain task -> sends the transaction hash -> sees "Verified" with the
//   explorer link -> a lead approves it from the review queue -> the ambassador's points show the on-chain points.
// Also: a screenshot field is not offered on an on-chain task; a wrong hash is refused with a reason; no page errors,
// console errors, failed requests or sideways scroll on any step. Shots: <out>/journey-<run>-<step>.jpg
//   node journeys.mjs --base http://host:port --src /src --out /out
import fs from 'node:fs'
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const arg = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d)
const BASE = arg('--base')
const OUT = arg('--out', '/out')
const SRC = arg('--src', '/src')
fs.mkdirSync(OUT, { recursive: true })
const { journeyPicks } = await import(`${SRC}/team/scripts/journey-picks.mjs`)
const HEIGHT = { 390: 844, 1440: 900 }
const fails = []
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})

for (const j of journeyPicks()) {
  const f = j.fixture
  const ctx = await browser.newContext({ viewport: { width: j.width, height: HEIGHT[j.width] }, colorScheme: j.theme })
  await ctx.addInitScript((t) => localStorage.setItem('team-theme', t), j.theme)
  const page = await ctx.newPage()
  let step = 'start'
  const where = () => `${j.run} ${step}`
  page.on('pageerror', (e) => fails.push(`${where()}: page error ${e.message}`))
  page.on('console', (m) => m.type() === 'error' && !/status of 4\d\d/.test(m.text()) && fails.push(`${where()}: console ${m.text()}`))
  page.on('requestfailed', (r) => fails.push(`${where()}: request failed ${r.url()}`))
  page.on('response', (r) => r.status() >= 500 && fails.push(`${where()}: ${r.status()} ${r.url()}`))
  const shot = (name) => page.screenshot({ path: `${OUT}/journey-${j.run}-${name}.jpg`, type: 'jpeg', quality: 70, fullPage: false })
  const sideways = async () => {
    const w = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    if (w > 1) fails.push(`${where()}: sideways scroll ${w}px`)
  }
  const as = async (email, to) => {
    await page.goto(`${BASE}/auth/dev?as=${encodeURIComponent(email)}&to=${encodeURIComponent(to)}`)
    await page.waitForLoadState('networkidle')
  }
  const openTask = async (list) => {
    await as(...list)
    const row = page.locator('button.item', { hasText: j.title }).first()
    await row.waitFor({ timeout: 15_000 })
    await row.click()
    await page.locator('dialog[open]').waitFor({ timeout: 10_000 })
  }
  // toasts are the Design System v2 toast (.toasts > .toast, GL.toast); wait for the one this click makes
  const clickToast = async (loc) => {
    const toasts = page.locator('.toasts > .toast')
    const before = await toasts.count()
    await loc.click()
    for (let i = 0; i < 60 && (await toasts.count()) <= before; i++) await page.waitForTimeout(250)
    return (await toasts.last().textContent().catch(() => '')) ?? ''
  }
  try {
    step = 'signin'
    await page.goto(`${BASE}/signin`)
    if (!(await page.getByText('Sign in with Oriden').first().isVisible())) fails.push(`${where()}: no Oriden sign-in button`)
    await sideways()
    await shot('1-signin')

    step = 'take'
    await openTask([j.email, '/tasks/open'])
    const d = page.locator('dialog[open]')
    // taking a task re-reads the open list; wait for that read before the next sign-in navigates away
    await Promise.all([page.waitForResponse((r) => r.url().includes('/api/tasks?scope=open'), { timeout: 15_000 }), d.locator('[data-do=take]').click()])
    await page.waitForLoadState('networkidle')

    step = 'proof'
    await openTask([j.email, '/tasks'])
    if (await d.locator('input[type=file]').count()) fails.push(`${where()}: an on-chain task offers a screenshot upload`)
    // a wrong hash is refused with a reason (Not found), and the task can be sent again
    await d.locator('input[name=url]').fill('0x' + '12'.repeat(32))
    const nf = await clickToast(d.locator('[data-do=proof]'))
    if (!/Not accepted|No transaction/i.test(nf)) fails.push(`${where()}: a hash no chain knows was not refused (toast: ${nf.slice(0, 120)})`)
    await page.waitForLoadState('networkidle')
    await openTask([j.email, '/tasks'])
    await d.locator('input[name=url]').fill(f.tx.hash)
    await shot('2-proof')
    const ok = await clickToast(d.locator('[data-do=proof]'))
    if (!/Verified on chain/i.test(ok)) fails.push(`${where()}: the real transaction was not verified (toast: ${ok.slice(0, 160)})`)
    await page.waitForLoadState('networkidle')

    step = 'verified'
    await openTask([j.email, '/tasks'])
    const note = d.locator('[data-chain-note]')
    await note.waitFor({ timeout: 10_000 })
    const text = await note.textContent()
    if (!/Verified/.test(text)) fails.push(`${where()}: the task does not say Verified (${text.slice(0, 120)})`)
    const link = await note.locator('a[href*="/tx/0x"]').getAttribute('href').catch(() => null)
    if (!link || !link.toLowerCase().includes(f.tx.hash.toLowerCase())) fails.push(`${where()}: no explorer link to the transaction`)
    if (await d.locator('[data-do=approve]').count()) fails.push(`${where()}: an ambassador sees Approve`)
    await sideways()
    await shot('3-verified')

    step = 'approve'
    await openTask(['maya@example.com', '/tasks/review'])
    await d.locator('[data-chain-note]').waitFor({ timeout: 10_000 })
    await shot('4-review')
    const ap = await clickToast(d.locator('[data-do=approve]'))
    if (!/Approved/i.test(ap)) fails.push(`${where()}: approve did not go through (toast: ${ap.slice(0, 120)})`)
    await page.waitForLoadState('networkidle')

    step = 'points'
    await as(j.email, '/points')
    const pts = await page.evaluate(async () => (await (await fetch('/api/points')).json()).ledger)
    if (!pts.some((r) => r.kind === 'onchain' && r.points > 0)) fails.push(`${where()}: no on-chain points after the approve`)
    await sideways()
    await shot('5-points')
  } catch (e) {
    fails.push(`${where()}: ${e.message.split('\n')[0]}`)
    await shot('error').catch(() => {})
  }
  await ctx.close()
}
await browser.close()
if (fails.length) {
  console.log(fails.slice(0, 60).join('\n'))
  console.log(`journeys: ${fails.length} problems`)
  process.exit(1)
}
console.log(`journeys: ${journeyPicks().length} runs (390/1440 x dark/light), 0 problems`)

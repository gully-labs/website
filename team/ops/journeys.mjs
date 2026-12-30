// Journey gate for the team portal (blocking in deploy-team.sh). Runs in the Playwright CI image against a candidate
// seeded by team/scripts/seed-journeys.mjs, whose chain reads are answered from recorded real mainnet transactions.
// The same journey at 390 and 1440, dark and light (one run each, one real transaction each):
//   sign-in page -> ambassador takes an on-chain task -> sends the transaction hash -> sees "Verified" with the
//   explorer link -> a lead approves it from the review queue -> the ambassador's points show the on-chain points.
// Also: a screenshot field is not offered on an on-chain task; a wrong hash is refused with a reason; no page errors,
// console errors, failed requests or sideways scroll on any step. Shots: <out>/journey-<run>-<step>.jpg
// The task window (owner 2026-12-25, "very confusing"), one journey per role at 390 and 1440: open, take, tick, send,
//   sent back once, send again, approved. In every state the main button is inside the window and nothing covers it, the
//   marked state is the true one (an untaken task never says it is taken), and the proof box is there from the start.
//   node journeys.mjs --base http://host:port --src /src --out /out
import fs from 'node:fs'
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const arg = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d)
const BASE = arg('--base')
const OUT = arg('--out', '/out')
const SRC = arg('--src', '/src')
fs.mkdirSync(OUT, { recursive: true })
const { journeyPicks, windowRuns } = await import(`${SRC}/team/scripts/journey-picks.mjs`)
const HEIGHT = { 390: 844, 1440: 900 }
const fails = []
// a long list shows 12 rows; the rest is behind Show more, which a person presses
const reveal = async (page, row) => {
  await row.waitFor({ state: 'attached', timeout: 15_000 })
  if (!(await row.isVisible())) await page.locator('[data-showmore]').locator('visible=true').first().click()
  return row
}
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})

for (const j of journeyPicks()) {
  const f = j.fixture
  const ctx = await browser.newContext({ viewport: { width: j.width, height: HEIGHT[j.width] }, colorScheme: j.theme })
  await ctx.addInitScript((t) => localStorage.setItem('team-theme', t), j.theme)
  const page = await ctx.newPage()
  page.on('load', () => page.mouse.move((page.viewportSize()?.width ?? 1440) - 4, 300).catch(() => {})) // off the icon rail: a page draws with its pointer at 0,0, over it
  let step = 'start'
  const where = () => `${j.run} ${step}`
  page.on('pageerror', (e) => fails.push(`${where()}: page error ${e.message}`))
  page.on('console', (m) => m.type() === 'error' && !/status of 4\d\d/.test(m.text()) && fails.push(`${where()}: console ${m.text()}`))
  // after a press the page loads its list and window again: wait for those answers before moving on
  const busy = new Set()
  page.on('request', (r) => /\/api\//.test(r.url()) && !/\/api\/chat\/stream/.test(r.url()) && busy.add(r))
  for (const ev of ['requestfinished', 'requestfailed']) page.on(ev, (r) => busy.delete(r))
  const settle = async () => {
    for (let calm = 0, i = 0; calm < 3 && i < 60; i++) {
      calm = busy.size ? 0 : calm + 1
      await page.waitForTimeout(200)
    }
  }
  // leaving a page always cuts its open live connection; every other failed request counts, that one too when it fails by itself
  page.on('requestfailed', (r) => !(/\/api\/chat\/stream/.test(r.url()) && r.failure()?.errorText === 'net::ERR_ABORTED') && fails.push(`${where()}: request failed ${r.url()}`))
  page.on('response', (r) => r.status() >= 500 && fails.push(`${where()}: ${r.status()} ${r.url()}`))
  const shot = (name) => page.screenshot({ path: `${OUT}/journey-${j.run}-${name}.jpg`, type: 'jpeg', quality: 70, fullPage: false })
  const sideways = async () => {
    const w = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    if (w > 1) fails.push(`${where()}: sideways scroll ${w}px`)
  }
  const as = async (email, to) => {
    await page.goto(`${BASE}/auth/dev?as=${encodeURIComponent(email)}&to=${encodeURIComponent(to)}`)
    await page.waitForLoadState('networkidle')
    await settle()
  }
  const openTask = async (list) => {
    await as(...list)
    const row = page.locator('button.item, .item .tk', { hasText: j.title }).first()
    await (await reveal(page, row)).click()
    await page.locator('dialog[open]').waitFor({ timeout: 10_000 })
  }
  // toasts are the kit's (.gls-toast); wait for the one this click makes
  const clickToast = async (loc) => {
    const toasts = page.locator('.gls-toast')
    const before = await toasts.count()
    await loc.click()
    for (let i = 0; i < 60 && (await toasts.count()) <= before; i++) await page.waitForTimeout(250)
    return (await toasts.last().textContent().catch(() => '')) ?? ''
  }
  try {
    step = 'signin'
    await page.goto(`${BASE}/signin`)
    if (!(await page.getByText('Continue with Oriden').first().isVisible())) fails.push(`${where()}: no Oriden sign-in button`)
    await sideways()
    await shot('1-signin')

    step = 'take'
    await openTask([j.email, '/tasks/open'])
    const d = page.locator('dialog[open]')
    await d.locator('[data-do=take]').click()
    await page.waitForLoadState('networkidle')
    await settle()

    step = 'proof'
    await openTask([j.email, '/tasks'])
    if (await d.locator('input[type=file]').count()) fails.push(`${where()}: an on-chain task offers a screenshot upload`)
    // a wrong hash is refused with a reason (Not found), and the task can be sent again
    await d.locator('input[name=url]').fill('0x' + '12'.repeat(32))
    const nf = await clickToast(d.locator('[data-do=proof]'))
    if (!/Not accepted|No transaction/i.test(nf)) fails.push(`${where()}: a hash no chain knows was not refused (toast: ${nf.slice(0, 120)})`)
    await page.waitForLoadState('networkidle')
    await settle()
    await openTask([j.email, '/tasks'])
    await d.locator('input[name=url]').fill(f.tx.hash)
    await shot('2-proof')
    const ok = await clickToast(d.locator('[data-do=proof]'))
    if (!/Verified on chain/i.test(ok)) fails.push(`${where()}: the real transaction was not verified (toast: ${ok.slice(0, 160)})`)
    await page.waitForLoadState('networkidle')
    await settle()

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
    await settle()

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
for (const j of windowRuns()) {
  const run = `window-${j.role}-${j.width}`
  const ctx = await browser.newContext({ viewport: { width: j.width, height: HEIGHT[j.width] }, colorScheme: j.theme })
  await ctx.addInitScript((t) => localStorage.setItem('team-theme', t), j.theme)
  const page = await ctx.newPage()
  page.on('load', () => page.mouse.move((page.viewportSize()?.width ?? 1440) - 4, 300).catch(() => {})) // off the icon rail: a page draws with its pointer at 0,0, over it
  page.setDefaultTimeout(15_000)
  let step = 'start'
  const bad = (m) => fails.push(`${run} ${step}: ${m}`)
  page.on('pageerror', (e) => bad(`page error ${e.message}`))
  page.on('console', (m) => m.type() === 'error' && bad(`console ${m.text()}`))
  page.on('requestfailed', (r) => !/\/api\/chat\/stream/.test(r.url()) && r.failure()?.errorText !== 'net::ERR_ABORTED' && bad(`request failed ${r.url()}`))
  page.on('response', (r) => r.status() >= 400 && bad(`${r.status()} ${r.url()}`))
  const d = page.locator('dialog.task[open]')
  const open = async (email, to) => {
    await page.goto(`${BASE}/auth/dev?as=${encodeURIComponent(email)}&to=${encodeURIComponent(to)}`)
    await (await reveal(page, page.locator('button.item, .item .tk', { hasText: j.title }).first())).click()
    await d.waitFor()
  }
  // the state on screen: the main button by its words, the marked step, and what the window must never do
  const see = async (name, words, at) => {
    step = name
    await d.locator('.df .btn', { hasText: words }).waitFor().catch(() => bad(`no "${words}" button`))
    await page.waitForTimeout(350)
    const s = await page.evaluate((w) => {
      const dlg = document.querySelector('dialog.task[open]')
      const b = [...dlg.querySelectorAll('.df .btn')].find((x) => x.textContent.includes(w))
      const r = b?.getBoundingClientRect()
      const hit = r && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
      const small = [...dlg.querySelectorAll('button, a.btn, summary, .tickbox, input:not([type=checkbox]), textarea')].filter((e) => e.offsetParent && e.getBoundingClientRect().height < 43.5 && !e.closest('.gls-toast'))
      return {
        inside: !!r && r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth,
        clear: !!hit && (hit === b || b.contains(hit) || b.disabled),
        on: [...dlg.querySelectorAll('.steps [aria-current=step]')].map((x) => x.textContent.trim()).join(),
        filled: dlg.querySelectorAll('.steps li.done').length,
        blue: [...dlg.querySelectorAll('.btn.pri')].map((x) => x.textContent.trim()),
        small: small.map((e) => (e.getAttribute('aria-label') || e.textContent || e.name || e.tagName).trim().slice(0, 30)),
        side: Math.max(document.documentElement.scrollWidth - innerWidth, dlg.querySelector('.db').scrollWidth - dlg.querySelector('.db').clientWidth),
        icons: [...dlg.querySelectorAll('.df .btn, .slinks .btn')].filter((x) => !x.querySelector('svg, img')).length,
        broken: [...dlg.querySelectorAll('img')].filter((i) => i.complete && !i.naturalWidth && i.offsetParent).length,
      }
    }, words)
    if (!s.inside) bad(`"${words}" is not inside the window on screen`)
    if (!s.clear) bad(`something covers "${words}"`)
    if (s.on !== at) bad(`the marked state is "${s.on}", expected "${at}"`)
    if (at === 'Open' && s.filled) bad('an untaken task shows a finished step')
    if (s.blue.length > 1) bad(`${s.blue.length} main buttons: ${s.blue.join(' / ')}`)
    if (s.small.length) bad(`small targets: ${s.small.join(' / ')}`)
    if (s.side > 1) bad(`sideways scroll ${s.side}px`)
    if (s.icons) bad('a button without an icon')
    if (s.broken) bad('a broken image')
    await page.screenshot({ path: `${OUT}/${run}-${name}.jpg`, type: 'jpeg', quality: 75 })
  }
  const send = d.locator('[data-do=proof]')
  const box = d.locator('#proof textarea[name=note]')
  try {
    await open(j.email, '/tasks/open')
    await see('1-open', 'Take this task', 'Open')
    if (!(await box.isVisible()) || (await box.isEnabled())) bad('the proof box is not shown, or is open before the task is taken')
    if (!/What you would change and why/.test(await d.locator('.tosend').textContent())) bad('the proof box does not say what to send')
    if ((await d.locator('.slinks a[href="https://gullylabs.xyz/"]').count()) !== 0) bad('a routine without links shows one')
    await d.locator('[data-do=take]').focus()
    await page.keyboard.press('Enter')
    await see('2-yours', 'Send for review', 'Yours')
    if (!(await page.evaluate(() => document.activeElement?.matches('.ticks input')))) bad('after taking, the first step does not have the focus')
    await page.keyboard.press('Space')
    await d.locator('[data-ticked]', { hasText: '1 of 2' }).waitFor()
    await page.waitForTimeout(400)
    // nothing typed: said at the field, nothing sent
    await send.click()
    if (!(await page.evaluate(() => document.activeElement?.name === 'note'))) bad('an empty proof does not lead to the field')
    // closed and opened again: the tick and the words are still there
    await box.fill('The first line is long.')
    await page.keyboard.press('Escape')
    await page.waitForTimeout(300)
    await page.locator('.gls-side a[href="/tasks"], .gls-ptabs a[href="/tasks"]').locator('visible=true').first().click()
    await page.locator('button.item', { hasText: j.title }).first().click()
    await d.waitFor()
    if ((await box.inputValue()) !== 'The first line is long.') bad('what was typed is lost when the window is closed')
    if (!(await d.locator('.ticks input').first().isChecked())) bad('the tick was not saved')
    await send.click()
    await see('3-review', 'Waiting for review', 'In review')

    step = 'send back'
    await open(j.reviewer, '/tasks/review')
    await see('4-reviewer', 'Approve', 'In review')
    if (!/The first line is long/.test(await d.locator('.db').textContent())) bad('the reviewer does not see what was sent')
    await d.locator('#why input').fill('Say what you would write instead.')
    await d.locator('[data-do=reject]').click()
    await d.waitFor({ state: 'hidden' })

    await open(j.email, '/tasks')
    await see('5-sent-back', 'Send for review', 'Sent back')
    if (!/Say what you would write instead/.test(await d.locator('.note.warn').first().textContent())) bad('the reason is not shown')
    if ((await box.inputValue()) !== 'The first line is long.') bad('the first answer is not there to correct')
    if (!(await d.locator('.ticks input').first().isChecked())) bad('the ticks are lost when it is sent back')
    await box.fill('The first line is long. I would write: We build products.')
    await send.click()
    await see('6-again', 'Waiting for review', 'In review')

    step = 'approve'
    await open(j.reviewer, '/tasks/review')
    await d.locator('[data-do=approve]').click()
    await d.waitFor({ state: 'hidden' })
    // the person is told once, by name of the task, and presses Done
    await page.goto(`${BASE}/auth/dev?as=${encodeURIComponent(j.email)}&to=/tasks`)
    const cheer = page.locator('[data-cheer]')
    await cheer.waitFor()
    if (!(await cheer.textContent()).includes(j.title)) bad('the approval message does not name the task')
    await cheer.locator('[data-cheer-ok]').click()
    await cheer.waitFor({ state: 'detached' })
    await (await reveal(page, page.locator('button.item', { hasText: j.title }).first())).click()
    await d.waitFor()
    await see('7-done', 'Done', 'Done')
    if (!/Approved by/.test(await d.locator('.say').textContent())) bad('it does not say who approved it')
  } catch (e) {
    bad(e.message.split('\n')[0])
    await page.screenshot({ path: `${OUT}/${run}-error.jpg`, type: 'jpeg', quality: 70 }).catch(() => {})
  }
  await ctx.close()
}
await browser.close()
if (fails.length) {
  console.log(fails.slice(0, 60).join('\n'))
  console.log(`journeys: ${fails.length} problems`)
  process.exit(1)
}
console.log(`journeys: ${journeyPicks().length} runs (390/1440 x dark/light), and ${windowRuns().length} task window runs (3 roles x 390/1440), 0 problems`)

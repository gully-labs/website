// Apply-journey gate for the team portal (blocking in deploy-team.sh). Runs in the Playwright CI image against a seeded
// candidate with the test sign-in on, where X is the stand-in from scripts/fixture-x.mjs (never the real X). The
// candidate starts WITHOUT X keys, as production does. All data is made up.
// The whole journey of a person who is not on the team, at 390, 768 and 1440, dark and light:
//   the public jobs page, signed out (team/server/join.mjs) -> sign-in page with ONE main button, a header menu and the live board -> the form -> sent empty (each wrong field is named and focused) -> filled in,
//   reloaded (nothing is lost) -> on one run the owner saves the X keys and the person connects X (denied, then linked)
//   -> rules not ticked -> "We got it" with what happens next -> back later: the same page -> the owner sees it in
//   Applications and approves in one tap (dark runs) or rejects (light runs) -> the applicant opens the portal as an
//   ambassador with the first-day list and a first task, or reads why not.
// On every step: no page error, no console error, no failed request, no sideways scroll, 44 px targets, and the
// applicant session opens no member page. Shots: <out>/apply-<width>-<theme>-<step>.jpg
//   node apply-journey.mjs --base http://host:port --out /out [--widths 390]
import fs from 'node:fs'
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const arg = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d)
const BASE = arg('--base')
const OUT = arg('--out', '/out')
fs.mkdirSync(OUT, { recursive: true })
const HEIGHT = { 390: 844, 768: 1024, 1440: 900 }
const WIDTHS = arg('--widths', '390,768,1440').split(',').map(Number)
const X_KEYS = { clientId: 'gate-client-id-0123456789', clientSecret: 'gate-client-secret-0123456789abcdef01' }
const fails = []
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})
const stamp = Date.now().toString(36).slice(-5)
let n = 0

for (const width of WIDTHS) {
  for (const theme of ['dark', 'light']) {
    const run = `${width}-${theme}`
    const id = `${stamp}${n++}`
    const handle = `amb${id}`.slice(0, 15)
    let step = 'start'
    const where = () => `apply ${run} ${step}`
    const mk = async () => {
      const ctx = await browser.newContext({ viewport: { width, height: HEIGHT[width] }, colorScheme: theme, hasTouch: width < 768 })
      await ctx.addInitScript((t) => localStorage.setItem('team-theme', t), theme)
      const page = await ctx.newPage()
      page.on('load', () => page.mouse.move((page.viewportSize()?.width ?? 1440) - 4, 300).catch(() => {})) // off the icon rail: a page draws with its pointer at 0,0, over it
      page.on('pageerror', (e) => fails.push(`${where()}: page error ${e.message}`))
      page.on('console', (m) => m.type() === 'error' && !/status of 4\d\d/.test(m.text()) && fails.push(`${where()}: console ${m.text()}`))
      page.on('requestfailed', (r) => !/x\.com|metamask|cb-w\.com|trustwallet/.test(r.url()) && fails.push(`${where()}: request failed ${r.url()}`))
      page.on('response', (r) => r.status() >= 500 && fails.push(`${where()}: ${r.status()} ${r.url()}`))
      return { ctx, page }
    }
    const { ctx, page } = await mk()
    const shot = (name, p = page) => p.screenshot({ path: `${OUT}/apply-${run}-${name}.jpg`, type: 'jpeg', quality: 72, fullPage: true })
    const expect = async (loc, what, p = page) => {
      try {
        await loc.first().waitFor({ timeout: 12_000 })
      } catch {
        fails.push(`${where()}: ${what} did not show`)
        await shot(`FAIL-${step}`, p).catch(() => {})
        throw new Error('stop')
      }
    }
    // layout rules on the page as it stands
    const rules = async (p = page) => {
      const out = await p.evaluate(() => {
        const bad = []
        if (document.documentElement.scrollWidth > innerWidth + 1) bad.push(`sideways scroll ${document.documentElement.scrollWidth - innerWidth}px`)
        for (const e of document.querySelectorAll('button, a.btn, .linkbtn, summary, input:not([type=checkbox]), select, .pick, .ap-foot a, .icon-btn')) {
          const b = e.getBoundingClientRect()
          if (b.width && b.height && (b.height < 43.5 || b.width < 43.5)) bad.push(`small target "${(e.getAttribute('aria-label') || e.textContent || e.name || '').trim().slice(0, 28)}" ${Math.round(b.width)}x${Math.round(b.height)}`)
        }
        for (const e of document.querySelectorAll('.btn, .chip, h1, h2')) if (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow !== 'visible') bad.push(`clipped "${e.textContent.trim().slice(0, 28)}"`)
        for (const i of document.images) if (i.complete && !i.naturalWidth && i.getBoundingClientRect().width) bad.push(`broken image ${i.src}`)
        if (document.querySelector('.ap-top') && !document.querySelector('.ap-top img.logo')) bad.push('no Gully Labs logo')
        return bad
      })
      for (const o of out) fails.push(`${where()}: ${o}`)
    }
    const xGo = async (dev) => {
      await page.goto(`${BASE}/apply/x/start?dev=${dev}`)
      await page.waitForLoadState('networkidle')
    }
    const asOwner = async (to) => {
      const o = await mk()
      await o.page.goto(`${BASE}/auth/dev?as=owner@gullylabs.xyz&to=${encodeURIComponent(to)}`)
      await o.page.waitForLoadState('networkidle')
      return o
    }
    try {
      step = 'public'
      await page.goto(`${BASE}/apply`)
      await page.waitForLoadState('networkidle')
      await expect(page.getByRole('heading', { name: 'Open to ambassadors' }), 'the open jobs, signed out')
      const apply = page.locator('[data-cta] a[href="/auth/start"]')
      const cta = await apply.boundingBox()
      if (!cta || cta.y + cta.height > HEIGHT[width]) fails.push(`${where()}: the apply button is not in the first view`)
      const shown = Number((await page.locator('[data-total]').textContent()).replace(/\D/g, ''))
      const served = await (await page.request.get(`${BASE}/api/public/join`)).json()
      if (shown !== served.jobs.forYou) fails.push(`${where()}: the page says ${shown} jobs, the server ${served.jobs.forYou}`)
      // the seed's own names, addresses and task words are nowhere on it
      const said = `${await page.content()}${JSON.stringify(served)}`
      for (const m of said.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/g) ?? []) if (m !== 'team@gullylabs.xyz') fails.push(`${where()}: ${m} is public`)
      for (const w of ['Journey ', 'Tag 60 forum threads', 'launch walk-through']) if (said.includes(w)) fails.push(`${where()}: task words are public ("${w}")`)
      await rules()
      if (await page.evaluate(() => { scrollTo(0, document.body.scrollHeight); return new Promise((r) => setTimeout(() => r(document.querySelector('[data-late]').hidden), 400)) })) fails.push(`${where()}: no apply button in the header after scrolling`)
      await rules()
      await shot('0-public')
      if (width === 1440) {
        await page.focus('.j-plot svg').then(() => page.keyboard.press('ArrowLeft')).then(() => expect(page.locator('.j-tip b'), 'the day under the arrow keys')).catch((e) => served.activity && fails.push(`${where()}: chart ${e.message}`))
      }

      step = 'signin'
      await page.goto(`${BASE}/signin`)
      await page.waitForLoadState('networkidle')
      // Owner 2026-12-28 ("bad ux": two equal cards with the same button, no menu, the page scrolled): ONE main action, in
      // the first view; a header menu; the board shows the server's own count; nothing to scroll at a common screen.
      const go = page.locator('[data-signin-options] a.sso')
      if ((await go.count()) !== 1 || (await page.locator('main .btn.pri, main .sso').count()) !== 1) fails.push(`${where()}: the sign-in page has more than one main button`)
      if ((await go.getAttribute('href')) !== '/auth/start') fails.push(`${where()}: the button does not start at /auth/start`)
      await expect(page.getByText('Continue with Oriden'), 'the one button')
      const gb = await go.boundingBox()
      if (!gb || gb.y + gb.height > HEIGHT[width]) fails.push(`${where()}: the sign-in button is not in the first view`)
      if (!(await go.locator('.si-tile img').first().evaluate((i) => i.complete && i.naturalWidth > 0).catch(() => false))) fails.push(`${where()}: no Oriden mark on the button`)
      const menu = width >= 960 ? page.locator('.j-top .j-nav a') : page.locator('.j-top .j-menu nav a')
      if (width < 960) await page.locator('.j-top .j-menu summary').click()
      const names = await menu.evaluateAll((as) => as.filter((a) => a.getBoundingClientRect().height >= 43.5 && a.querySelector('svg')).map((a) => a.textContent.trim()))
      if (names.join() !== 'Open jobs,Roles,Points,Help') fails.push(`${where()}: the header menu shows "${names.join()}" (each with an icon, 44 px high)`)
      if (width < 960) { await page.keyboard.press('Escape'); if (await page.locator('.j-top .j-menu[open]').count()) fails.push(`${where()}: Escape does not shut the menu`) }
      if (!(await page.locator('.j-top [data-theme-next]').isVisible()) || (await page.locator('.seg').count())) fails.push(`${where()}: the theme control is not the small one in the header`)
      const onPage = Number(((await page.locator('.sg-board [data-total]').textContent().catch(() => '')) ?? '').replace(/\D/g, '') || NaN)
      const srv = await (await page.request.get(`${BASE}/api/public/join`)).json()
      if (onPage !== srv.jobs.forYou) fails.push(`${where()}: the sign-in board says ${onPage} jobs, the server ${srv.jobs.forYou}`)
      if ((await page.locator('.sg-steps li svg').count()) !== 3) fails.push(`${where()}: the three steps do not each have an icon`)
      // one view, nothing to scroll: 390x844 and 1366x768 (and every size this gate opens that is at least as tall)
      for (const [vw, vh] of [[390, 844], [1366, 768]]) {
        await page.setViewportSize({ width: vw, height: vh })
        await page.waitForTimeout(150)
        const over = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)
        if (over > 0) fails.push(`${where()}: the sign-in page scrolls ${over} px at ${vw}x${vh}`)
      }
      await page.setViewportSize({ width, height: HEIGHT[width] })
      await rules()
      await shot('0a-signin')
      if (await page.getByText('not on the team').count()) fails.push(`${where()}: the old "not on the team" error is on the sign-in page`)

      step = 'apply-start'
      await page.goto(`${BASE}/auth/dev/apply?sub=gate-${id}&email=${handle}@example.com&name=Gate%20${id}`)
      await page.waitForLoadState('networkidle')
      await expect(page.getByRole('heading', { name: 'Become a Gully Labs ambassador' }), 'the form')
      await expect(page.getByText('We never ask for ID documents'), 'what we never ask for')
      // the applicant session opens nothing of the portal
      for (const p of ['/api/me', '/api/people', '/api/applications']) if ((await page.request.get(`${BASE}${p}`)).status() !== 401) fails.push(`${where()}: ${p} answers an applicant`)
      if (!new URL((await page.request.get(`${BASE}/people`, { maxRedirects: 0 })).headers().location ?? 'http://x/', BASE).pathname.startsWith('/signin')) fails.push(`${where()}: /people is not closed to an applicant`)

      step = 'form-empty'
      await rules()
      await shot('1-form')
      await page.keyboard.press('Tab')
      const ring = await page.evaluate(() => {
        const e = document.activeElement
        const s = e && getComputedStyle(e)
        return !!e && e !== document.body && (s.outlineStyle !== 'none' || s.boxShadow !== 'none')
      })
      if (!ring) fails.push(`${where()}: no visible focus ring on the first keyboard stop`)
      const send = page.locator('[data-form] button.btn.pri')
      if (n === 1) {
        // a stranger's account name is markup: it must show as text on their page and on the owner's, never run
        step = 'hostile-text'
        const evil = '<img src=x onerror=window.__ran=1>'
        const h = await mk()
        await h.page.goto(`${BASE}/auth/dev/apply?sub=gate-evil-${id}&name=${encodeURIComponent(evil)}`)
        await expect(h.page.locator('#f-name'), 'the form for a hostile account name', h.page)
        if ((await h.page.inputValue('#f-name')) !== evil) fails.push(`${where()}: the name is not shown as plain text`)
        const o = await asOwner('/applications')
        await expect(o.page.getByText(evil), 'the hostile name as plain text in the owner list', o.page)
        for (const p of [h.page, o.page]) if (await p.evaluate(() => window.__ran || document.querySelector('img[src="x"]'))) fails.push(`${where()}: text from a stranger became markup`)
        await h.ctx.close()
        await o.ctx.close()
        step = 'form-empty'
      }
      await page.fill('#f-name', '')
      await page.locator('#f-rules').check()
      await send.click()
      await expect(page.locator('#e-name', { hasText: 'Write your name' }), 'the message at the empty name')
      if ((await page.evaluate(() => document.activeElement?.id)) !== 'f-name') fails.push(`${where()}: the wrong field is not focused`)
      await rules()
      await shot('2-form-error')

      step = 'form-fill'
      await page.fill('#f-name', 'Gate Person')
      await page.selectOption('#f-country', 'PT')
      await page.selectOption('#f-timeZone', 'Europe/Lisbon')
      await page.fill('#f-languages', 'English, Portuguese')
      await page.fill('#f-x', `@${handle}`)
      await page.fill('#f-telegram', 'gate_person')
      await page.locator('.pick', { hasText: 'Posts on X' }).click()
      await page.locator('.pick', { hasText: 'Translations' }).click()
      await page.reload()
      await page.waitForLoadState('networkidle')
      if ((await page.inputValue('#f-languages')) !== 'English, Portuguese' || !(await page.locator('input[name=help][value=translate]').isChecked())) fails.push(`${where()}: a reload lost what was typed`)

      if (n === 1) {
        step = 'x-connect'
        if (await page.locator('[data-x-connect]').count()) fails.push(`${where()}: "connect X" is offered without keys`)
        const o = await asOwner('/settings')
        await expect(o.page.locator('#xk'), 'the X keys slot in Settings', o.page)
        await o.page.fill('#xk input[name=clientId]', X_KEYS.clientId)
        await o.page.fill('#xk input[name=clientSecret]', X_KEYS.clientSecret)
        await o.page.locator('[data-xkey]').click()
        await expect(o.page.locator('#xk [data-xkeyclear]'), 'the saved state of the X keys', o.page)
        if ((await o.page.content()).includes(X_KEYS.clientSecret)) fails.push(`${where()}: the X secret is shown back`)
        await o.ctx.close()
        await page.reload()
        await expect(page.locator('[data-x-connect]'), 'the optional "connect X" link')
        await xGo('deny')
        await expect(page.locator('.msg.bad', { hasText: 'did not allow' }), 'the "X denied" message')
        await shot('3-x-denied')
        await xGo(`ok-${handle}`)
        await expect(page.locator('.fact', { hasText: 'connected' }), 'the connected handle')
        if ((await page.inputValue('#f-name')) !== 'Gate Person') fails.push(`${where()}: connecting X lost the form`)
        await rules()
        await shot('3b-x-linked')
      }

      step = 'send'
      await page.locator('#f-rules').uncheck()
      await send.click()
      await expect(page.locator('.ferr', { hasText: 'Tick the box' }), 'the "agree to the rules" message')
      await page.locator('[data-terms] summary').click()
      await expect(page.locator('.ap-terms-text h2'), 'the full terms, opened in place')
      await page.locator('#f-rules').check()
      await shot('4-filled')
      await send.click()
      await expect(page.getByRole('heading', { name: 'We got it' }), '"We got it"')
      await expect(page.getByText('The owner reads it'), 'what happens next')
      await page.locator('details.more summary').click()
      await expect(page.locator('.ap-sent', { hasText: 'Portugal' }), 'what the person sent')
      await rules()
      await shot('5-received')
      await page.goto(`${BASE}/auth/dev/apply?sub=gate-${id}`)
      await expect(page.getByRole('heading', { name: 'We got it' }), 'the status page after signing in again')

      step = 'owner'
      const o = await asOwner('/applications')
      const card = o.page.locator('.appc', { hasText: new RegExp(`@${handle}`, 'i') })
      await expect(card, 'the application in the owner list', o.page)
      if (!(await o.page.locator('nav a[href="/applications"]').count()) && width >= 1024) fails.push(`${where()}: Applications is not in the menu`)
      await o.page.screenshot({ path: `${OUT}/apply-${run}-10-owner-list.jpg`, type: 'jpeg', quality: 72, fullPage: true })
      if (theme === 'dark') await card.locator('[data-app-ok]').click()
      else {
        await card.locator('[data-app-no]').click()
        await o.page.locator('dialog[open] input[name=reason]').fill('Gate run: not this time')
        await o.page.locator('dialog[open] [data-do=reject]').click()
      }
      await o.page.waitForLoadState('networkidle')
      await o.page.waitForTimeout(600)
      await o.ctx.close()

      step = 'answer'
      await page.goto(`${BASE}/apply`)
      await page.waitForLoadState('networkidle')
      if (theme === 'dark') {
        if (new URL(page.url()).pathname !== '/') fails.push(`${where()}: an approved applicant is not taken into the portal (${page.url()})`)
        const me = await (await page.request.get(`${BASE}/api/me`)).json()
        if (me.member?.role !== 'ambassador') fails.push(`${where()}: approved as ${me.member?.role}, not ambassador`)
        if (me.areas?.people || me.areas?.settings || me.areas?.applications) fails.push(`${where()}: a new ambassador opens admin pages`)
        if ((page.viewportSize()?.width ?? 1440) < 768) {
          // the first sign-in tour opens over the page: put it away as a person does, then the first-day list is one tap away
          await page.locator('dialog.tour[open]').waitFor({ timeout: 12_000 }).then(() => page.keyboard.press('Escape'), () => fails.push(`${where()}: the tour did not open for a new ambassador`))
          await page.click('[data-pv-tab="day"]')
        }
        await expect(page.getByRole('heading', { name: 'Your first day' }), 'the first-day list')
        if ((await page.locator('.gsi').count()) !== 4) fails.push(`${where()}: the first day is not four steps`)
        const mine = await (await page.request.get(`${BASE}/api/tasks?scope=mine`)).json()
        if (mine.length !== 1) fails.push(`${where()}: a new ambassador has ${mine.length} tasks, not one`)
        await shot('11-approved-portal')
        // the first step does what it says: the tour opens and ticks itself
        if (!(await page.locator('dialog[open]').count())) await page.locator('.gsi[data-tour]').click()
        await page.locator('dialog[open]').waitFor()
        await page.keyboard.press('Escape')
        // ending the tour puts a phone back on Now; the first-day list is under My day
        if ((page.viewportSize()?.width ?? 1440) < 768) await page.waitForLoadState('networkidle').then(() => page.click('[data-pv-tab="day"]'))
        await expect(page.locator('.gsi.ok', { hasText: 'tour' }), 'the tour ticked once it was seen or skipped')
      } else {
        await expect(page.getByRole('heading', { name: 'Not accepted this time' }), 'the rejection on the status page')
        await expect(page.getByText('Gate run: not this time'), 'the reason')
        await rules()
        await shot('11-rejected')
      }
    } catch (e) {
      if (e.message !== 'stop') fails.push(`${where()}: ${e.message.split('\n')[0]}`)
    }
    await ctx.close()
  }
}
await browser.close()
if (fails.length) {
  console.log(fails.join('\n'))
  console.log(`apply journey gate: ${fails.length} problem(s)`)
  process.exit(1)
}
console.log(`apply journey gate: ${WIDTHS.length * 2} runs green (${WIDTHS.join(', ')} px, dark and light)`)

// Apply-journey gate for the team portal (blocking in deploy-team.sh). Runs in the Playwright CI image against a seeded
// candidate with the test sign-in on, where X is the stand-in from scripts/fixture-x.mjs (never the real X) and the
// wallet is a throwaway key behind a window.ethereum the test injects. The candidate starts WITHOUT X keys.
// The whole journey of a person who is not on the team, at 390, 768 and 1440, dark and light:
//   sign-in page invites to apply -> Apply with "Opens soon" (no keys: nothing can be sent) -> the owner saves the X
//   keys in Settings -> X denied -> X account too new -> Connect X -> the prepared post with the one-time code ->
//   "Check my post" before posting (not found yet) -> a wrong link -> the right link -> wallet signed by the wrong
//   wallet -> the right wallet (on one run through the one-time link, like a phone wallet app) -> terms not ticked ->
//   Application received -> a second person with the same X account is refused -> the owner sees it in Applications
//   and approves (dark runs) or rejects (light runs) -> the applicant opens the portal as an ambassador, or reads why not.
// On every step: no page error, no console error, no failed request, no sideways scroll, 44 px targets, and the
// applicant session opens no member page. Shots: <out>/apply-<width>-<theme>-<step>.jpg
//   node apply-journey.mjs --base http://host:port --src /src --out /out [--widths 390]
import fs from 'node:fs'
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const arg = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d)
const BASE = arg('--base')
const OUT = arg('--out', '/out')
const SRC = arg('--src', '/src')
fs.mkdirSync(OUT, { recursive: true })
const { addressOfKeyForTest, signPersonalForTest } = await import(`${SRC.startsWith('/') ? '' : 'file:///'}${SRC}/team/server/vendor/evm-sig.mjs`)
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
    const KEY = '0x' + (n + 16).toString(16).padStart(2, '0').repeat(32)
    const WRONG = '0x' + (n + 96).toString(16).padStart(2, '0').repeat(32)
    const ADDR = addressOfKeyForTest(KEY)
    let step = 'start'
    const where = () => `apply ${run} ${step}`
    const mk = async () => {
      const ctx = await browser.newContext({ viewport: { width, height: HEIGHT[width] }, colorScheme: theme, hasTouch: width < 768 })
      await ctx.addInitScript((t) => localStorage.setItem('team-theme', t), theme)
      // a wallet in the page: answers with the test address and signs through the gate process (no key in the page)
      await ctx.exposeFunction('__gateSign', (msg, wrong) => signPersonalForTest(msg, wrong ? WRONG : KEY))
      await ctx.addInitScript((addr) => {
        window.ethereum = { request: async ({ method, params }) => (method === 'eth_requestAccounts' ? [addr] : method === 'personal_sign' ? window.__gateSign(params[0], !!window.__wrongWallet) : Promise.reject(new Error(`gate wallet: ${method}`))) }
      }, ADDR)
      const page = await ctx.newPage()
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
        for (const e of document.querySelectorAll('button, a.btn, .linkbtn, summary, input:not([type=checkbox]), .ap-foot a, .icon-btn')) {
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
      step = 'signin'
      await page.goto(`${BASE}/signin`)
      await expect(page.getByText('apply to be an ambassador'), 'the invitation to apply on the sign-in page')
      if (await page.getByText('not on the team').count()) fails.push(`${where()}: the old "not on the team" error is on the sign-in page`)

      step = 'apply-start'
      await page.goto(`${BASE}/auth/dev/apply?sub=gate-${id}&email=${handle}@example.com&name=Gate%20${id}`)
      await page.waitForLoadState('networkidle')
      await expect(page.getByRole('heading', { name: 'Apply to be a Gully Labs ambassador' }), 'the apply page')
      await expect(page.getByText('Payouts open soon'), '"Payouts open soon"')
      // the applicant session opens nothing of the portal
      for (const p of ['/api/me', '/api/people', '/api/applications']) if ((await page.request.get(`${BASE}${p}`)).status() !== 401) fails.push(`${where()}: ${p} answers an applicant`)
      if (!new URL((await page.request.get(`${BASE}/people`, { maxRedirects: 0 })).headers().location ?? 'http://x/', BASE).pathname.startsWith('/signin')) fails.push(`${where()}: /people is not closed to an applicant`)

      if (n === 1) {
        step = 'opens-soon'
        await expect(page.locator('.ap-step.is-now .chip', { hasText: 'Opens soon' }), '"Opens soon" on Connect X without keys')
        if (!(await page.locator('.ap-step.is-now button[disabled]', { hasText: 'Connect X' }).count())) fails.push(`${where()}: Connect X is not disabled without keys`)
        await rules()
        await shot('0-opens-soon')
        // the owner saves the X keys in Settings (the write-only slot)
        step = 'settings-keys'
        const o = await asOwner('/settings')
        await expect(o.page.locator('#xk'), 'the X keys slot in Settings', o.page)
        await o.page.fill('#xk input[name=clientId]', X_KEYS.clientId)
        await o.page.fill('#xk input[name=clientSecret]', X_KEYS.clientSecret)
        await o.page.locator('[data-xkey]').click()
        await expect(o.page.locator('#xk [data-xkeyclear]'), 'the saved state of the X keys', o.page)
        if ((await o.page.content()).includes(X_KEYS.clientSecret)) fails.push(`${where()}: the X secret is shown back`)
        await o.page.screenshot({ path: `${OUT}/apply-${run}-0b-settings-x.jpg`, type: 'jpeg', quality: 72, fullPage: true })
        await o.ctx.close()
        await page.reload()
        await page.waitForLoadState('networkidle')
      }

      step = 'x'
      await expect(page.locator('.ap-step.is-now a.btn.pri', { hasText: 'Connect X' }), 'the Connect X button')
      await rules()
      await shot('1-connect-x')
      // keyboard: the first Tab stops show a focus ring
      await page.keyboard.press('Tab')
      const ring = await page.evaluate(() => {
        const e = document.activeElement
        const s = e && getComputedStyle(e)
        return !!e && e !== document.body && (s.outlineStyle !== 'none' || s.boxShadow !== 'none')
      })
      if (!ring) fails.push(`${where()}: no visible focus ring on the first keyboard stop`)

      step = 'x-denied'
      await xGo('deny')
      await expect(page.locator('.msg.bad', { hasText: 'did not allow' }), 'the "X denied" message')
      await rules()
      await shot('2-x-denied')

      step = 'x-too-new'
      await xGo(`new-${handle}`)
      await expect(page.locator('.msg.bad', { hasText: 'days old' }), 'the "account too new" message')
      await shot('2b-x-too-new')

      step = 'x-linked'
      await xGo(`ok-${handle}`)
      await expect(page.locator('.ap-step.is-now', { hasText: 'Post to verify' }), 'the post step')
      await expect(page.locator('.ap-step.is-done', { hasText: `@${handle[0].toUpperCase()}${handle.slice(1)}` }), 'the connected handle')
      const code = (await page.locator('.xpost .code').textContent()).trim()
      if (!/^GL-[A-Z2-9]{6}$/.test(code)) fails.push(`${where()}: no one-time code in the post (${code})`)
      const intent = await page.locator('[data-post-open]').getAttribute('href')
      if (!intent.startsWith('https://x.com/intent/post?text=') || !decodeURIComponent(intent).includes(code)) fails.push(`${where()}: the Post on X link does not carry the code`)
      await rules()
      await shot('3-post')

      step = 'post-not-found'
      // "Post on X" opens X in a new tab; the gate has no X, so only the click is followed here
      await page.evaluate(() => document.querySelector('[data-post-open]').addEventListener('click', (e) => e.preventDefault()))
      await page.locator('[data-post-open]').click()
      await expect(page.locator('[data-post-check]'), 'the "Check my post" button')
      await page.locator('[data-post-check]').click()
      await expect(page.locator('.msg.bad', { hasText: 'No post with your code' }), 'the "not found yet" message')
      await rules()
      await shot('4-post-not-found')

      step = 'post-link'
      const text = await page.locator('.xpost .txt').textContent()
      await page.fill('input[name=posturl]', 'https://example.com/not-a-post')
      await page.locator('[data-post-link]').click()
      await expect(page.locator('.msg.bad', { hasText: 'not a link to an X post' }), 'the "wrong link" message')
      const made = await (await page.request.get(`${BASE}/auth/dev/x-post?u=${handle}&text=${encodeURIComponent(text)}`)).json()
      await page.fill('input[name=posturl]', made.url)
      await page.locator('[data-post-link]').click()
      await expect(page.locator('.ap-step.is-now', { hasText: 'Payout wallet' }), 'the wallet step')
      await rules()
      await shot('5-wallet')

      step = 'wallet-wrong'
      await page.evaluate(() => (window.__wrongWallet = true))
      await page.locator('[data-wallet-connect]').first().click()
      await expect(page.locator('.msg.bad', { hasText: 'The signature comes from' }), 'the "wrong wallet" message')
      await rules()
      await shot('6-wallet-wrong')
      await page.evaluate(() => (window.__wrongWallet = false))

      step = 'wallet'
      if (width === 390 && theme === 'dark') {
        // like a phone: the one-time link opened in a wallet app's browser, where nobody is signed in
        await page.locator('[data-wallet-link]').click()
        await expect(page.locator('[data-copy^="http"]'), 'the one-time link')
        await rules()
        await shot('6b-wallet-link')
        const link = await page.locator('[data-copy^="http"]').getAttribute('data-copy')
        const w = await mk()
        await w.page.goto(link)
        await expect(w.page.getByRole('heading', { name: 'Add your payout wallet' }), 'the wallet page of the one-time link', w.page)
        await expect(w.page.locator('[data-s-connect]'), 'the sign button on the one-time page', w.page)
        await rules(w.page)
        await shot('6c-sign-page', w.page)
        await w.page.locator('[data-s-connect]').first().click()
        await expect(w.page.locator('.msg.good', { hasText: 'added' }), 'the "wallet added" message', w.page)
        await shot('6d-sign-done', w.page)
        await w.page.reload()
        await expect(w.page.locator('.msg.bad', { hasText: 'used' }), 'the used-link message', w.page)
        await w.ctx.close()
        await page.reload()
      } else await page.locator('[data-wallet-connect]').first().click()
      await expect(page.locator('[data-submit]'), 'the Send application button')
      await expect(page.locator('.ap-step.is-done', { hasText: `${ADDR.slice(0, 6)}…${ADDR.slice(-4)}` }), 'the signed wallet')
      if ((await page.locator('.ap-step.is-done').count()) !== 4) fails.push(`${where()}: not four ticks before sending`)
      await rules()
      await shot('7-ready')

      step = 'send'
      await page.locator('[data-submit]').click()
      await expect(page.locator('.msg.bad', { hasText: 'Tick the box' }), 'the "tick the terms" message')
      await page.locator('[data-terms] summary').click()
      await expect(page.locator('.ap-terms-text h2'), 'the ambassador terms, opened in place')
      await page.locator('input[name=terms]').check()
      await page.locator('[data-submit]').click()
      await expect(page.getByRole('heading', { name: 'Application received' }), '"Application received"')
      await rules()
      await shot('8-received')
      // coming back later shows the same status page
      await page.goto(`${BASE}/auth/dev/apply?sub=gate-${id}`)
      await expect(page.getByRole('heading', { name: 'Application received' }), 'the status page after signing in again')

      step = 'duplicate'
      const d = await mk()
      await d.page.goto(`${BASE}/auth/dev/apply?sub=gate-dup-${id}`)
      await d.page.goto(`${BASE}/apply/x/start?dev=ok-${handle}`)
      await expect(d.page.locator('.msg.bad', { hasText: 'One X account per person' }), 'the "X account already used" message', d.page)
      await rules(d.page)
      await shot('9-x-taken', d.page)
      await d.ctx.close()

      step = 'owner'
      const o = await asOwner('/applications')
      const card = o.page.locator('.appc', { hasText: `@${handle[0].toUpperCase()}${handle.slice(1)}` })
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
        await shot('11-approved-portal')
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

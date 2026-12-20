// UI gate for the team portal, run by deploy-team.sh in the Playwright CI image against a SEEDED candidate (dev sign-in,
// sample data, never production data). Blocking checks on every screen at 390, 768 and 1440, dark and light:
//   no page errors or failed requests, no sideways scroll, every button/link/field at least 44 px tall (inline text links
//   and table cells excepted), every chart drawn, an icon on every nav item, no broken image,
//   and on the phone the main action of Today (the next task's button) inside the first view.
// Shots: <out>/<screen>-<width>-<theme>.jpg (the pixel references for the next release).
//   node ui-gate.mjs --base http://host:port --out /out
import fs from 'node:fs'
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const arg = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d)
const BASE = arg('--base')
const OUT = arg('--out', '/out')
fs.mkdirSync(OUT, { recursive: true })
const SCREENS = {
  owner: [['today', '/'], ['tasks', '/tasks'], ['review', '/tasks/review'], ['listings', '/listings'], ['posts', '/posts'], ['seo', '/seo'], ['people', '/people'], ['payruns', '/payouts'], ['accounting', '/accounting'], ['register', '/accounting/register'], ['settings', '/settings'], ['audit', '/audit'], ['me-owner', '/me']],
  amb: [['amb-today', '/'], ['amb-tasks', '/tasks'], ['points', '/points'], ['share', '/share'], ['me', '/me']],
  staff: [['staff-today', '/'], ['staff-me', '/me']],
}
const fails = []
const browser = await chromium.launch()
const ctx = await browser.newContext()
const page = await ctx.newPage()
let cur = ''
page.on('pageerror', (e) => fails.push(`${cur}: page error ${e.message}`))
page.on('console', (m) => m.type() === 'error' && fails.push(`${cur}: console ${m.text()}`))
page.on('requestfailed', (r) => fails.push(`${cur}: request failed ${r.url()}`))
page.on('response', (r) => r.status() >= 500 && fails.push(`${cur}: ${r.status()} ${r.url()}`))

await page.goto(`${BASE}/auth/dev?as=owner@gullylabs.xyz`)
const people = (await (await page.request.get(`${BASE}/api/people`)).json()).people
const emails = { owner: 'owner@gullylabs.xyz', amb: people.find((p) => p.role === 'ambassador').email, staff: people.find((p) => p.role === 'staff').email }
let shots = 0
for (const [who, list] of Object.entries(SCREENS)) {
  await page.goto(`${BASE}/auth/dev?as=${encodeURIComponent(emails[who])}`)
  for (const theme of ['dark', 'light']) {
    await page.evaluate((t) => localStorage.setItem('team-theme', t), theme)
    for (const w of [390, 768, 1440]) {
      await page.setViewportSize({ width: w, height: w === 390 ? 844 : w === 768 ? 1024 : 900 })
      for (const [name, path] of list) {
        cur = `${name} ${w} ${theme}`
        const t0 = Date.now()
        try {
          await page.goto(BASE + path, { waitUntil: 'load', timeout: 45_000 })
          await page.waitForSelector('main h1', { timeout: 20_000 })
          await page.waitForFunction(() => !document.querySelector('.skel'), null, { timeout: 20_000 })
        } catch (e) {
          fails.push(`${cur}: did not load (${e.message.split('\n')[0]})`)
          continue
        }
        if (Date.now() - t0 > 8000) console.log(`  slow: ${cur} ${Date.now() - t0} ms`)
        await page.waitForTimeout(400)
        const r = await page.evaluate(() => {
          const out = []
          if (document.documentElement.scrollWidth > innerWidth + 1) out.push(`sideways scroll ${document.documentElement.scrollWidth}px`)
          for (const e of document.querySelectorAll('button, a[href], input:not([type=checkbox]):not([type=radio]), select, [role=button]')) {
            const b = e.getBoundingClientRect()
            if (!b.width || !b.height || getComputedStyle(e).visibility === 'hidden') continue
            if (e.closest('table, p, .hint, .note, .copy, .s, .sr-only, .uc, .dayline, .item .t, small, h1, h2')) continue
            if (b.height < 43.5) out.push(`small target ${Math.round(b.height)}px: ${(e.getAttribute('aria-label') || e.textContent || e.tagName).trim().slice(0, 30)}`)
          }
          for (const a of document.querySelectorAll('.nav a, .tabbar a')) if (!a.querySelector('svg')) out.push(`nav item without icon: ${a.textContent.trim()}`)
          for (const i of document.querySelectorAll('img')) if (i.complete && !i.naturalWidth && i.offsetParent) out.push(`broken image ${i.getAttribute('src')}`)
          for (const c of document.querySelectorAll('.uc-plot')) if (!c.querySelector('canvas')) out.push(`chart not drawn: ${c.id}`)
          if (innerWidth <= 400 && location.pathname === '/') {
            const a = document.querySelector('.next .btn')
            if (!a || a.getBoundingClientRect().bottom > innerHeight - 64) out.push('phone: the main action of Today is not in the first view')
          }
          return out
        })
        for (const f of r) fails.push(`${cur}: ${f}`)
        await page.screenshot({ path: `${OUT}/${name}-${w}-${theme}.jpg`, type: 'jpeg', quality: 72, scale: 'css' })
        shots++
      }
    }
  }
}
await browser.close()
const uniq = [...new Set(fails)]
fs.writeFileSync(`${OUT}/ui-gate.json`, JSON.stringify({ shots, fails: uniq }, null, 1))
console.log(`ui gate: ${shots} screens, ${uniq.length} problems`)
for (const f of uniq.slice(0, 60)) console.log('  ' + f)
process.exit(uniq.length ? 1 : 0)

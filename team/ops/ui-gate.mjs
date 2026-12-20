// UI gate for the team portal, run by deploy-team.sh in the Playwright CI image against a SEEDED candidate (dev sign-in,
// sample data, never production data). Blocking, on every screen at 360, 390, 768, 1024, 1440 and 1920 (1920 x 912, the
// owner's desktop), dark and light, plus the rail at 1280 x 720:
//   - no page errors, console errors or failed requests; no broken image; no sideways scroll
//   - every button/link/field has a 44 px hit area (a ::before that widens the hit area counts; inline text links excepted)
//   - an icon on every nav item; no letter placeholder where a product mark belongs (.pmark and Sign-up reports are images)
//   - one page scroll only: no element scrolls vertically inside the page (the rail fits without scrolling at >= 720 px
//     tall; tables may scroll sideways)
//   - no clipped or cut text in the rail, header, tab bar, page heads, buttons, chips, field labels and tiles
//   - no dead space: no card more than 96 px taller than its content; side-by-side columns not wildly uneven
//   - fields in one row share one top line and one height
//   - charts: every plot drawn, inside its box; no empty-axis chart (an all-zero series is one flat line and a sentence)
//   - a visible focus ring on the first keyboard stops (1440 dark)
//   - on the phone, the main action of Today inside the first view
// Shots: <out>/<screen>-<width>-<theme>.jpg (the pixel references for the next release).
//   node ui-gate.mjs --base http://host:port --out /out [--only settings,today] [--widths 390,1920]
import fs from 'node:fs'
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const arg = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d)
const BASE = arg('--base')
const OUT = arg('--out', '/out')
const ONLY = arg('--only', '') ? new Set(arg('--only').split(',')) : null
fs.mkdirSync(OUT, { recursive: true })
const SCREENS = {
  owner: [['today', '/'], ['tasks', '/tasks'], ['review', '/tasks/review'], ['listings', '/listings'], ['posts', '/posts'], ['share-owner', '/share'], ['seo', '/seo'], ['people', '/people'], ['payruns', '/payouts'], ['accounting', '/accounting'], ['register', '/accounting/register'], ['settings', '/settings'], ['audit', '/audit'], ['terms', '/terms'], ['me-owner', '/me']],
  amb: [['amb-today', '/'], ['amb-tasks', '/tasks'], ['points', '/points'], ['share', '/share'], ['me', '/me']],
  staff: [['staff-today', '/'], ['staff-me', '/me']],
}
const VIEWS = { 360: 740, 390: 844, 768: 1024, 1024: 768, 1440: 900, 1920: 912 }
const WIDTHS = arg('--widths', '') ? arg('--widths').split(',').map(Number) : Object.keys(VIEWS).map(Number)
const fails = []
const browser = await chromium.launch()
const ctx = await browser.newContext()
const page = await ctx.newPage()
let cur = ''
page.on('pageerror', (e) => fails.push(`${cur}: page error ${e.message}`))
page.on('console', (m) => m.type() === 'error' && fails.push(`${cur}: console ${m.text()}`))
page.on('requestfailed', (r) => fails.push(`${cur}: request failed ${r.url()}`))
page.on('response', (r) => r.status() >= 500 && fails.push(`${cur}: ${r.status()} ${r.url()}`))

// Every layout rule, run in the page. Returns a list of problems.
const CHECKS = () => {
  const out = []
  const vis = (e) => {
    const b = e.getBoundingClientRect()
    return b.width > 0 && b.height > 0 && getComputedStyle(e).visibility !== 'hidden'
  }
  const label = (e) => (e.getAttribute('aria-label') || e.textContent || e.tagName).trim().replace(/\s+/g, ' ').slice(0, 32)
  if (document.documentElement.scrollWidth > innerWidth + 1) out.push(`sideways scroll ${document.documentElement.scrollWidth}px`)
  // 44 px hit areas
  for (const e of document.querySelectorAll('button, a[href], input:not([type=checkbox]):not([type=radio]), select, [role=button]')) {
    if (!vis(e)) continue
    if (e.closest('table, p, .hint, .note, .copy, .s, .sr-only, .uc, .dayline, .item .t, small, h1, h2')) continue
    const b = e.getBoundingClientRect()
    const be = getComputedStyle(e, '::before')
    const grow = be.content !== 'none' && be.position === 'absolute' ? Math.max(0, -parseFloat(be.top) || 0) + Math.max(0, -parseFloat(be.bottom) || 0) : 0
    if (b.height + grow < 43.5) out.push(`small target ${Math.round(b.height + grow)}px: ${label(e)}`)
  }
  for (const a of document.querySelectorAll('.nav a, .tabbar a, .tabbar button')) if (!a.querySelector('svg')) out.push(`nav item without icon: ${label(a)}`)
  for (const i of document.querySelectorAll('img')) if (i.complete && !i.naturalWidth && i.offsetParent) out.push(`broken image ${i.getAttribute('src')}`)
  for (const m of document.querySelectorAll('.pmark')) if (m.tagName !== 'IMG') out.push(`letter placeholder instead of a mark: ${label(m)}`)
  for (const t of document.querySelectorAll('.pt')) if (!t.querySelector('.pm img')) out.push(`product without its mark: ${label(t)}`)
  // one page scroll only
  for (const e of document.querySelectorAll('body *')) {
    if (!vis(e) || e.matches('textarea, select, .sheet .panel, dialog, dialog *')) continue
    const oy = getComputedStyle(e).overflowY
    if ((oy === 'auto' || oy === 'scroll') && e.scrollHeight > e.clientHeight + 1) out.push(`inner scrollbar: ${e.className || e.tagName} (${e.scrollHeight}px in ${e.clientHeight}px)`)
  }
  const rail = document.querySelector('.rail')
  if (rail && vis(rail) && innerHeight >= 720 && rail.scrollHeight > rail.clientHeight + 1) out.push(`rail does not fit: ${rail.scrollHeight}px in ${rail.clientHeight}px`)
  // clipped or cut text in the frame and key labels
  for (const box of [...document.querySelectorAll('.rail, .top, .tabbar')].filter(vis)) {
    const r = box.getBoundingClientRect()
    for (const e of box.querySelectorAll('a, span, b, small, img')) {
      if (!vis(e) || e.closest('.sr-only') || getComputedStyle(e).position === 'absolute') continue
      const b = e.getBoundingClientRect()
      if (b.right > r.right + 0.5 || b.left < r.left - 0.5 || b.bottom > r.bottom + 0.5) out.push(`cut off at the edge of ${box.className.split(' ')[0]}: ${label(e)}`)
    }
  }
  for (const e of document.querySelectorAll('.nav .l, .brand span, .who b, .head h1, .card h2, .btn, .chip, .fl, .tile .k, .tabbar span, .cx .cl b, .pt .pn b')) {
    if (!vis(e)) continue
    if (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow !== 'visible') out.push(`text cut: ${label(e)}`)
  }
  // dead space: a card much taller than what is in it
  for (const c of document.querySelectorAll('main .card')) {
    if (!vis(c)) continue
    const b = c.getBoundingClientRect()
    const kids = [...c.children].filter(vis)
    if (!kids.length) continue
    const bottom = Math.max(...kids.map((k) => k.getBoundingClientRect().bottom))
    const slack = b.bottom - parseFloat(getComputedStyle(c).paddingBottom) - bottom
    if (slack > 96) out.push(`card with ${Math.round(slack)}px of empty space: ${label(c.querySelector('h2') ?? c)}`)
  }
  // uneven side-by-side columns
  for (const g of document.querySelectorAll('main .grid.split')) {
    const cols = [...g.children].filter(vis)
    if (cols.length !== 2) continue
    const [a, b] = cols.map((c) => c.getBoundingClientRect())
    if (Math.abs(a.top - b.top) > 2) continue // stacked at this width
    const d = Math.abs(a.height - b.height)
    if (d > Math.max(900, innerHeight * 1.2)) out.push(`columns uneven by ${Math.round(d)}px`)
  }
  // fields in one row: one top line, one height
  const rows = new Map()
  const all = [...document.querySelectorAll('main *')]
  for (const f of document.querySelectorAll('main label.f')) {
    const inp = f.querySelector('input:not([type=checkbox]), select')
    if (!inp || !vis(inp) || !f.parentElement) continue
    const key = `${all.indexOf(f.parentElement)}:${Math.round(f.getBoundingClientRect().top)}`
    const ib = inp.getBoundingClientRect()
    if (!rows.has(key)) rows.set(key, [])
    rows.get(key).push([ib.top, ib.height, label(f)])
  }
  for (const r of rows.values()) {
    if (r.length < 2) continue
    if (Math.max(...r.map((x) => x[0])) - Math.min(...r.map((x) => x[0])) > 1 || Math.max(...r.map((x) => x[1])) - Math.min(...r.map((x) => x[1])) > 1) out.push(`fields not aligned in a row: ${r.map((x) => x[2]).join(' / ')}`)
  }
  // charts
  for (const c of document.querySelectorAll('.uc-plot')) {
    const cv = c.querySelector('canvas')
    if (!cv) {
      out.push(`chart not drawn: ${c.id}`)
      continue
    }
    const pb = c.getBoundingClientRect()
    const cb = cv.getBoundingClientRect()
    if (cb.right > pb.right + 1 || cb.left < pb.left - 1) out.push(`chart wider than its box: ${c.id}`)
    if (/^[$0.,\s]+$/.test(c.closest('.uc')?.querySelector('figcaption .n')?.textContent ?? 'x')) out.push(`empty-axis chart: ${c.id}`)
  }
  if (innerWidth <= 400 && location.pathname === '/') {
    const a = document.querySelector('.next .btn')
    if (!a || a.getBoundingClientRect().bottom > innerHeight - 64) out.push('phone: the main action of Today is not in the first view')
  }
  return out
}

await page.goto(`${BASE}/auth/dev?as=owner@gullylabs.xyz`)
const people = (await (await page.request.get(`${BASE}/api/people`)).json()).people
const emails = { owner: 'owner@gullylabs.xyz', amb: people.find((p) => p.role === 'ambassador').email, staff: people.find((p) => p.role === 'staff').email }
let shots = 0
const open = async (path) => {
  await page.goto(BASE + path, { waitUntil: 'load', timeout: 45_000 })
  await page.waitForSelector('main h1', { timeout: 20_000 })
  await page.waitForFunction(() => !document.querySelector('.skel'), null, { timeout: 20_000 })
  // charts draw a frame after the page: give them up to 5 s (a chart still empty then is reported)
  await page.waitForFunction(() => [...document.querySelectorAll('.uc-plot')].every((c) => c.querySelector('canvas')), null, { timeout: 5000 }).catch(() => {})
  await page.waitForTimeout(450)
}
for (const [who, list] of Object.entries(SCREENS)) {
  await page.goto(`${BASE}/auth/dev?as=${encodeURIComponent(emails[who])}`)
  for (const theme of ['dark', 'light']) {
    await page.evaluate((t) => (localStorage.setItem('team-theme', t), localStorage.removeItem('team-rail')), theme)
    for (const w of WIDTHS) {
      await page.setViewportSize({ width: w, height: VIEWS[w] })
      for (const [name, path] of list) {
        if (ONLY && !ONLY.has(name)) continue
        cur = `${name} ${w}x${VIEWS[w]} ${theme}`
        const t0 = Date.now()
        try {
          await open(path)
        } catch (e) {
          fails.push(`${cur}: did not load (${e.message.split('\n')[0]})`)
          continue
        }
        if (Date.now() - t0 > 8000) console.log(`  slow: ${cur} ${Date.now() - t0} ms`)
        for (const f of await page.evaluate(CHECKS)) fails.push(`${cur}: ${f}`)
        if (w === 1440 && theme === 'dark') {
          // keyboard: the first stops each show a focus ring
          await page.mouse.click(1, 1).catch(() => {})
          for (let i = 0; i < 4; i++) {
            await page.keyboard.press('Tab')
            const ring = await page.evaluate(() => {
              const e = document.activeElement
              if (!e || e === document.body) return null
              const s = getComputedStyle(e)
              return { ok: (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 1) || (s.boxShadow && s.boxShadow !== 'none'), what: (e.getAttribute('aria-label') || e.textContent || e.tagName).trim().slice(0, 30) }
            })
            if (ring && !ring.ok) fails.push(`${cur}: no focus ring on ${ring.what}`)
          }
        }
        await page.screenshot({ path: `${OUT}/${name}-${w}-${theme}.jpg`, type: 'jpeg', quality: 72, scale: 'css' })
        shots++
      }
    }
  }
  if (ONLY) continue
  // the rail on a short desktop: everything fits with no inner scrollbar
  await page.evaluate(() => localStorage.setItem('team-theme', 'dark'))
  await page.setViewportSize({ width: 1280, height: 720 })
  cur = `${who} rail 1280x720`
  try {
    await open('/')
    for (const f of await page.evaluate(CHECKS)) fails.push(`${cur}: ${f}`)
    await page.screenshot({ path: `${OUT}/${who}-rail-1280x720.jpg`, type: 'jpeg', quality: 72, scale: 'css' })
  } catch (e) {
    fails.push(`${cur}: did not load (${e.message.split('\n')[0]})`)
  }
}
await browser.close()
const uniq = [...new Set(fails)]
fs.writeFileSync(`${OUT}/ui-gate.json`, JSON.stringify({ shots, fails: uniq }, null, 1))
console.log(`ui gate: ${shots} screens, ${uniq.length} problems`)
for (const f of uniq.slice(0, 80)) console.log('  ' + f)
process.exit(uniq.length ? 1 : 0)

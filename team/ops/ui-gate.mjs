// UI gate for the team portal, run by deploy-team.sh in the Playwright CI image against a SEEDED candidate (dev sign-in,
// sample data, never production data). Blocking, on every screen at 360, 390, 768, 1024, 1440 and 1920 (1920 x 912, the
// owner's desktop), dark and light, plus the rail at 1280 x 720:
//   - no page errors, console errors or failed requests; no broken image; no sideways scroll
//   - every button/link/field has a 44 px hit area (a ::before that widens the hit area counts; inline text links excepted)
//   - an icon on every nav item; no letter placeholder where a product mark belongs (.pmark and Sign-up reports are images)
//   - (Gully V3) a phone screen in panels: no page scroll, one open panel, the first panel fits one view
//   - one page scroll only: no element scrolls vertically inside the page (the rail fits without scrolling at >= 720 px
//     tall; tables may scroll sideways)
//   - no clipped or cut text in the rail, header, tab bar, page heads, buttons, chips, field labels and tiles
//   - no dead space: no card more than 96 px taller than its content; side-by-side columns not wildly uneven
//   - fields in one row share one top line and one height
//   - charts: every plot drawn, inside its box; no empty-axis chart (an all-zero series is one flat line and a sentence)
//   - a visible focus ring on the first keyboard stops (1440 dark)
//   - on the phone, the main action of Today inside the first view
//   - (2026-12-20) real laptop windows (Windows scaling 125/150 %, browser chrome included): every screen at 1046 x 626
//     and 1307 x 782, Today and the money screen at 1280x720, 1307x782, 1366x768, 1536x864, 1440x900, 1280x585,
//     1366x657, 1536x730: the side menu never scrolls (it folds its groups instead); a folded group opens in place
//   - chips and badges no wider than their text and padding; no card more than 60 % empty; at most one paragraph over
//     25 words per screen; every money or activity screen shows a live component ([data-live], a drawn chart, a ring)
// Shots: <out>/<screen>-<width>-<theme>.jpg (the pixel references for the next release).
// deploy-team.sh runs it twice side by side, once for the owner's screens and once for everyone else's (--who).
//   node ui-gate.mjs --base http://host:port --out /out [--who owner|amb,staff] [--only settings,today] [--widths 390,1920]
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const arg = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d)
const BASE = arg('--base')
const OUT = arg('--out', '/out')
const ONLY = arg('--only', '') ? new Set(arg('--only').split(',')) : null
fs.mkdirSync(OUT, { recursive: true })
const SCREENS = {
  owner: [['questions', '/ask'], ['today', '/'], ['messages', '/messages'], ['chat-team', '/messages/1'], ['chat-direct', '/messages/2'], ['news', '/announcements'], ['group', '/group'], ['tasks', '/tasks'], ['learn', '/learn'], ['learn-work', '/learn/work'], ['learn-listing', '/learn/listing'], ['review', '/tasks/review'], ['open', '/tasks/open'], ['missed', '/tasks/missed'], ['routines', '/routines'], ['listings', '/listings'], ['first50', '/listings?show=first'], ['articles', '/articles?show=all'], ['article', '/articles/1'], ['article-accounts', '/articles?show=accounts'], ['posts', '/posts'], ['share-owner', '/share'], ['seo', '/seo'], ['people', '/people'], ['applications', '/applications'], ['payruns', '/payouts'], ['payruns-safe', '/payouts/safe'], ['payrun', '/payouts/1'], ['person-pay', '/people/7'], ['accounting', '/accounting'], ['register', '/accounting/register'], ['settings', '/settings'], ['brand', '/brand'], ['brand-rh', '/brand/routerhouse'], ['brand-gc', '/brand/gullycore?kind=banner'], ['week', '/week'], ['pay', '/pay'], ['claims-owner', '/claims'], ['audit', '/audit'], ['terms', '/terms'], ['me-owner', '/me']],
  amb: [['amb-questions', '/ask'], ['amb-today', '/'], ['amb-messages', '/messages'], ['amb-chat-team', '/messages/1'], ['amb-news', '/announcements'], ['amb-group', '/group'], ['amb-tasks', '/tasks'], ['amb-learn', '/learn'], ['amb-lesson', '/learn/share'], ['amb-open', '/tasks/open'], ['points', '/points'], ['claims', '/claims'], ['share', '/share'], ['amb-week', '/week'], ['amb-brand', '/brand/gullycore'], ['me', '/me']],
  staff: [['staff-today', '/'], ['staff-open', '/tasks/open'], ['staff-week', '/week'], ['staff-me', '/me']],
}
const WHO = arg('--who', '')
if (WHO) for (const k of Object.keys(SCREENS)) if (!WHO.split(',').includes(k)) delete SCREENS[k]
if (!Object.keys(SCREENS).length) throw new Error(`--who ${WHO} names no screens`)
const VIEWS = { 360: 740, 390: 844, 768: 1024, 1024: 768, 1440: 900, 1920: 912 }
// laptop windows: screen sizes at 125/150 % scaling, and the page area left inside a browser window on them
const LAPTOPS = [[1280, 720], [1307, 782], [1366, 768], [1536, 864], [1440, 900], [1280, 585], [1366, 657], [1536, 730], [1046, 626]]
// screens that show money or activity: each needs a live component
const LIVE = new Set(['routines', 'staff-week', 'today', 'amb-today', 'staff-today', 'points', 'people', 'applications', 'payruns', 'payruns-safe', 'person-pay', 'accounting', 'share', 'share-owner', 'seo', 'audit', 'settings', 'week', 'amb-week', 'pay', 'me', 'staff-me', 'me-owner', 'claims', 'claims-owner'])
// a chart counts even when its range is empty (one flat line and a sentence is the chart's own empty state)
const WIDTHS = arg('--widths', '') ? arg('--widths').split(',').map(Number) : Object.keys(VIEWS).map(Number)
const fails = []
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})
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
  for (const a of document.querySelectorAll('.gls-nav a, .gls-ptabs a, .gls-ptabs button')) if (!a.querySelector('svg')) out.push(`nav item without icon: ${label(a)}`)
  for (const i of document.querySelectorAll('img')) if (i.complete && !i.naturalWidth && i.offsetParent) out.push(`broken image ${i.getAttribute('src')}`)
  for (const m of document.querySelectorAll('.pmark')) if (m.tagName !== 'IMG') out.push(`letter placeholder instead of a mark: ${label(m)}`)
  for (const t of document.querySelectorAll('.pt')) if (!t.querySelector('.pm img')) out.push(`product without its mark: ${label(t)}`)
  // one page scroll only
  for (const e of document.querySelectorAll('body *')) {
    // (Gully V3) a phone screen in panels has no page scroll at all: its open panel is the one part that may move
    if (!vis(e) || e.matches('textarea, select, .gls-sheet .gls-sb, dialog, dialog *') || (innerWidth < 768 && e.matches('main.gls-page .pv.on'))) continue
    const oy = getComputedStyle(e).overflowY
    if ((oy === 'auto' || oy === 'scroll') && e.scrollHeight > e.clientHeight + 1) out.push(`inner scrollbar: ${e.className || e.tagName} (${e.scrollHeight}px in ${e.clientHeight}px)`)
  }
  // (Gully V3, owner 2026-12-27 'main screens never scroll') a phone screen in panels: the page does not scroll, the
  // frame ends at the bottom of the window, the first panel (the main action) fits whole, and the tab bar hides none of it
  const pvs = [...document.querySelectorAll('main.gls-page .pv')]
  if (pvs.length && innerWidth < 768) {
    const over = document.documentElement.scrollHeight - innerHeight
    if (over > 1) out.push(`a screen in panels scrolls ${Math.round(over)}px as a page`)
    const on = pvs.filter((p) => p.classList.contains('on'))
    if (on.length !== 1) out.push(`${on.length} panels open at once`)
    const bar = document.querySelector('.pv-tabs')
    if (pvs.length > 1 && (!bar || !vis(bar))) out.push('panels without their bar')
    else if (pvs.length > 1 && [...bar.querySelectorAll('[role=tab]')].filter((t) => t.getAttribute('aria-selected') === 'true').length !== 1) out.push('the panel bar does not mark one open panel')
    if (pvs.length > 1 && on[0] === pvs[0] && pvs[0].scrollHeight > pvs[0].clientHeight + 1) out.push(`the first panel does not fit one view: ${pvs[0].scrollHeight}px in ${pvs[0].clientHeight}px`)
    const tabs = document.querySelector('.gls-ptabs')
    const last = on[0] && [...on[0].children].filter(vis).pop()
    // read at the END of the panel: a list (Tasks) moves inside its panel, and its last row must come up clear of the bar
    if (tabs && vis(tabs) && last) {
      const was = on[0].scrollTop
      on[0].scrollTop = on[0].scrollHeight
      const edge = tabs.getBoundingClientRect().top + 0.5
      if (last.getBoundingClientRect().bottom > edge) out.push('the tab bar covers the end of the open panel')
      if (on[0].getBoundingClientRect().bottom > edge) out.push('the open panel runs under the tab bar')
      on[0].scrollTop = was
    }
    // no part of a panel is squeezed under its own content, and none lies over the next one (2026-12-30: the blue block
    // of Today had shrunk to its title, its button hidden behind the tiles, and every other rule passed)
    const parts = on[0] ? [...on[0].children].filter(vis) : []
    parts.forEach((p, i) => {
      if (p.scrollHeight > p.clientHeight + 2 && getComputedStyle(p).display !== 'inline') out.push(`a part of the panel is squeezed: ${label(p)} (${p.scrollHeight}px in ${p.clientHeight}px)`)
      if (parts[i + 1] && p.getBoundingClientRect().bottom > parts[i + 1].getBoundingClientRect().top + 1) out.push(`parts of the panel overlap: ${label(p)}`)
    })
  }
  if (pvs.length && innerWidth >= 768 && (pvs.some((p) => getComputedStyle(p).display !== 'contents') || vis(document.querySelector('.pv-tabs') ?? document.createElement('i')))) out.push('panels are a phone layout: from 768 px every part shows and the bar is gone')
  const rail = document.querySelector('.gls-side')
  if (rail && vis(rail) && innerHeight >= 460 && rail.scrollHeight > rail.clientHeight + 1) out.push(`rail does not fit: ${rail.scrollHeight}px in ${rail.clientHeight}px`)
  // chips and badges sized to their text: never stretched across a card
  for (const c of document.querySelectorAll('main .chip, main .n, dialog .chip')) {
    if (!vis(c)) continue
    const w0 = c.getBoundingClientRect().width
    const keep = c.style.cssText
    c.style.width = 'max-content'
    c.style.flex = 'none'
    const w1 = c.getBoundingClientRect().width
    c.style.cssText = keep
    if (w0 > w1 + 2 && !c.matches('.chips a.chip')) out.push(`chip stretched ${Math.round(w0)}px for ${Math.round(w1)}px of text: ${label(c)}`)
  }
  // no card more than 60 % empty: the box around everything drawn in it covers at least 40 % of its inside
  for (const c of document.querySelectorAll('main .card')) {
    if (!vis(c) || c.getBoundingClientRect().height < 120) continue // stat tiles are compact by design
    const cs = getComputedStyle(c)
    const b = c.getBoundingClientRect()
    const inner = { l: b.left + parseFloat(cs.paddingLeft), r: b.right - parseFloat(cs.paddingRight), t: b.top + parseFloat(cs.paddingTop), b: b.bottom - parseFloat(cs.paddingBottom) }
    let L = Infinity, R = -Infinity, T = Infinity, B = -Infinity
    const take = (r) => { if (r.width < 1 || r.height < 1) return; L = Math.min(L, r.left); R = Math.max(R, r.right); T = Math.min(T, r.top); B = Math.max(B, r.bottom) }
    const tw = document.createTreeWalker(c, NodeFilter.SHOW_TEXT)
    for (let n = tw.nextNode(); n; n = tw.nextNode()) if (n.textContent.trim() && n.parentElement && vis(n.parentElement)) { const rg = document.createRange(); rg.selectNodeContents(n); take(rg.getBoundingClientRect()) }
    for (const e of c.querySelectorAll('svg, img, canvas, input, select, textarea, .sbar, .meter, .rl, .btn')) if (vis(e)) take(e.getBoundingClientRect())
    const area = Math.max(1, (inner.r - inner.l) * (inner.b - inner.t))
    const used = R > L ? ((Math.min(R, inner.r) - Math.max(L, inner.l)) * (Math.min(B, inner.b) - Math.max(T, inner.t))) / area : 0
    if (used < 0.4) out.push(`card ${Math.round((1 - used) * 100)}% empty: ${label(c.querySelector('h2') ?? c)}`)
  }
  // no paragraph walls: at most one block over 25 words per screen (terms and posted texts are content, not UI copy)
  const walls = [...document.querySelectorAll('main p, main .hint, main small, main .el, main li')].filter((e) => vis(e) && !e.closest('.terms, .post, pre, .tip-pop, .howto, table') && !e.querySelector('p, li') && e.textContent.trim().split(/\s+/).length > 25)
  if (walls.length > 1) out.push(`${walls.length} paragraphs over 25 words: ${walls.map((e) => label(e)).join(' / ')}`)
  // clipped or cut text in the frame and key labels
  for (const box of [...document.querySelectorAll('.gls-side, .gls-top, .gls-ptabs')].filter(vis)) {
    const r = box.getBoundingClientRect()
    for (const e of box.querySelectorAll('a, span, b, small, img')) {
      if (!vis(e) || e.closest('.sr-only') || getComputedStyle(e).position === 'absolute') continue
      const b = e.getBoundingClientRect()
      if (b.right > r.right + 0.5 || b.left < r.left - 0.5 || b.bottom > r.bottom + 0.5) out.push(`cut off at the edge of ${box.className.split(' ')[0]}: ${label(e)}`)
    }
  }
  for (const e of document.querySelectorAll('.gls-nav .l, .gls-surface, .gls-who .nm, .gls-page-h h1, .card h2, .btn, .chip, .fl, .tile .k, .gls-ptabs span, .cx .cl b, .pt .pn b')) {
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
    const a = document.querySelector('.t-lead .gls-btn')
    const ab = a?.getBoundingClientRect()
    const on = ab?.height && document.elementFromPoint(ab.left + ab.width / 2, ab.top + ab.height / 2)
    // other panels of Today do not hold the action; the first pass is always the Now panel (checked where the pass is made)
    if (document.querySelector('[data-pv="now"].on') && !document.querySelector('dialog[open]') && (!ab?.height || ab.bottom > innerHeight - 64 || !a.contains(on))) out.push('phone: the main action of Today is not in the first view')
  }
  return out
}

await page.goto(`${BASE}/auth/dev?as=owner@gullylabs.xyz`)
const people = (await (await page.request.get(`${BASE}/api/people`)).json()).people
const emails = { owner: 'owner@gullylabs.xyz', amb: people.find((p) => p.role === 'ambassador').email, staff: people.find((p) => p.role === 'staff').email }
let shots = 0
// The rail rests shut and opens under the pointer: it must fit both ways, with no scrollbar of its own when open.
async function railOpen() {
  const r = await page.$('.gls-side')
  if (!r || !(await r.isVisible()) || (await page.$('dialog[open]'))) return
  await page.mouse.move(30, 200)
  await page.waitForTimeout(400)
  const f = await page.evaluate(() => {
    const s = document.querySelector('.gls-side')
    const in1 = [...s.querySelectorAll('*')].filter((e) => /auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 1)
    return { w: s.offsetWidth, sh: s.scrollHeight, ch: s.clientHeight, inner: in1.map((e) => e.className || e.tagName), tall: innerHeight >= 460 }
  })
  if (f.w < 200) fails.push(`${cur}: the rail does not open under the pointer (${f.w}px)`)
  if (f.tall && f.sh > f.ch + 1) fails.push(`${cur}: open rail does not fit: ${f.sh}px in ${f.ch}px`)
  for (const i of f.inner) fails.push(`${cur}: open rail: inner scrollbar: ${i}`)
  await page.mouse.move(page.viewportSize().width - 4, 300)
  await page.waitForTimeout(300)
}
const open = async (path) => {
  await page.goto(BASE + path, { waitUntil: 'load', timeout: 45_000 })
  // the pointer rests on the page, not at 0,0 over the icon rail (which opens under it and covers the page)
  await page.mouse.move(page.viewportSize().width - 4, 300)
  await page.waitForSelector('main h1', { timeout: 20_000 })
  await page.waitForFunction(() => !document.querySelector('.skel'), null, { timeout: 20_000 })
  // charts draw a frame after the page: give them up to 5 s (a chart still empty then is reported)
  await page.waitForFunction(() => [...document.querySelectorAll('.uc-plot')].every((c) => c.querySelector('canvas')), null, { timeout: 5000 }).catch(() => {})
  await page.waitForTimeout(450)
}
// The first sign-in tour: opens by itself, five steps, all by keyboard, and never again once done.
async function tourCheck(who) {
  cur = `${who} tour`
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(BASE + '/', { waitUntil: 'load' })
  const dlg = await page.waitForSelector('dialog.tour[open]', { timeout: 8000 }).catch(() => null)
  if (!dlg) return fails.push(`${cur}: the tour did not open on first sign-in`)
  let steps = 0
  const paths = new Set()
  for (; steps < 8; steps++) {
    if (!(await page.$('dialog.tour[open]'))) break
    const focused = await page.evaluate(() => document.activeElement?.matches('[data-tnext]'))
    if (!focused) fails.push(`${cur}: step ${steps + 1}: Next does not have the keyboard focus`)
    if (steps === 1) await page.screenshot({ path: `${OUT}/${who}-tour-1440.jpg`, type: 'jpeg', quality: 72, scale: 'css' })
    // each step stands on its own screen, with the part it talks about outlined
    await page.waitForSelector('main .tour-hi', { timeout: 8000 }).catch(() => fails.push(`${cur}: step ${steps + 1} outlines nothing on ${new URL(page.url()).pathname}`))
    paths.add(new URL(page.url()).pathname)
    await page.keyboard.press('Enter')
    await page.waitForTimeout(120)
  }
  if (steps !== 5) fails.push(`${cur}: ${steps} steps by keyboard, expected 5`)
  if (paths.size !== 5) fails.push(`${cur}: the tour visited ${[...paths].join(', ')}, expected five screens`)
  await page.waitForTimeout(300)
  await page.goto(BASE + '/', { waitUntil: 'load' })
  await page.waitForTimeout(800)
  if (await page.$('dialog.tour[open]')) fails.push(`${cur}: the tour opened again after it was done`)
}
// Listings: never empty; the kit opens from the keyboard and walks all four steps; every filled field matches the registry.
const REGFILE = ['/reg/registry-products.json', fileURLToPath(new URL('../../server/data/registry-products.json', import.meta.url))].find((f) => fs.existsSync(f))
async function listingsCheck() {
  cur = 'listings kit'
  await page.setViewportSize({ width: 1440, height: 900 })
  await open('/listings?show=all')
  const n = await page.$$eval('.lrow', (r) => r.length)
  if (!n) fails.push(`${cur}: the Listings page has no sites`)
  const api = await (await page.request.get(`${BASE}/api/listings`)).json()
  if (!api.length) return fails.push(`${cur}: the catalog is empty`)
  await open('/listings')
  const start = await page.$('[data-lstart]')
  if (!start) return fails.push(`${cur}: no Start button on Open to take`)
  const id = Number(await start.getAttribute('data-lstart'))
  await start.focus()
  await page.keyboard.press('Enter')
  if (!(await page.waitForSelector('dialog.kit[open]', { timeout: 15_000 }).catch(() => null))) return fails.push(`${cur}: Start did not open the kit`)
  // take it with the keyboard, then Next through the steps
  for (let step = 0; step < 4; step++) {
    const on = await page.$eval('dialog.kit .kstepper [aria-current="step"]', (b) => b.textContent.trim()).catch(() => null)
    if (!on) fails.push(`${cur}: step ${step + 1} is not marked as the current step`)
    if (step === 1) {
      await page.screenshot({ path: `${OUT}/listing-kit-1440.jpg`, type: 'jpeg', quality: 72, scale: 'css' })
      const shown = await page.$$eval('dialog.kit .kf', (rows) => rows.map((r) => [r.querySelector('.kl')?.childNodes[0]?.textContent.trim(), r.querySelector('.kv')?.textContent.trim()]))
      const kit = await (await page.request.get(`${BASE}/api/listings/${id}/kit`)).json()
      const reg = REGFILE ? JSON.parse(fs.readFileSync(REGFILE, 'utf8')).products : []
      const r = reg.find((x) => x.name === kit.name || (x.site && kit.fields.find((f) => f.key === 'website')?.value === x.site))
      for (const f of kit.fields.filter((x) => x.value)) {
        const row = shown.find(([l]) => l === f.label)
        if (!row || row[1] !== f.value) fails.push(`${cur}: field ${f.label} on screen does not match the kit`)
        if (r && f.source === 'Gully registry') {
          const want = { name: r.name, website: r.site, docs: r.docs, mcp: r.mcp && new URL(r.mcp).origin + '/' }[f.key] ?? r.links?.[f.key]
          if (want !== undefined && want !== f.value) fails.push(`${cur}: ${f.label} "${f.value}" is not the registry's "${want}"`)
        }
      }
      if (!r) fails.push(`${cur}: ${kit.name} not found in the registry`)
    }
    const next = await page.$('dialog.kit [data-ktake], dialog.kit [data-knext]')
    if (!next) break
    const focused = await page.evaluate(() => document.activeElement?.matches('[data-ktake], [data-knext]'))
    if (!focused) fails.push(`${cur}: step ${step + 1}: the main button does not have the keyboard focus`)
    await page.keyboard.press('Enter')
    await page.waitForTimeout(step === 0 ? 1500 : 200)
    await page.waitForSelector('dialog.kit[open]', { timeout: 15_000 }).catch(() => {})
  }
  const last = await page.$eval('dialog.kit .kstepper [aria-current="step"]', (b) => b.textContent.trim()).catch(() => '')
  if (!/Paste the link/.test(last)) fails.push(`${cur}: the last step was not reached by keyboard (at "${last}")`)
  if (!(await page.$('dialog.kit input[name=url]:not([disabled])'))) fails.push(`${cur}: the link field is not open after taking the listing`)
  await page.keyboard.press('Escape')
  for (const [w, h] of [[390, 844]]) {
    await page.setViewportSize({ width: w, height: h })
    await open('/listings?show=mine')
    await page.click('[data-lstart]')
    await page.waitForSelector('dialog.kit[open]', { timeout: 15_000 }).catch(() => {})
    for (const f of await page.evaluate(CHECKS)) fails.push(`${cur} ${w}: ${f}`)
    await page.screenshot({ path: `${OUT}/listing-kit-${w}.jpg`, type: 'jpeg', quality: 72, scale: 'css' })
    await page.keyboard.press('Escape')
  }
}
for (const [who, list] of Object.entries(SCREENS)) {
  await page.goto(`${BASE}/auth/dev?as=${encodeURIComponent(emails[who])}`)
  if (!ONLY) await tourCheck(who)
  else await page.request.post(`${BASE}/api/me/onboarding`, { data: { tour: true }, headers: { 'x-csrf': (await (await page.request.get(`${BASE}/api/me`)).json()).csrf } })
  if (who === 'owner' && !ONLY) await listingsCheck()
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
        await railOpen()
        // the first pass of Today on a phone is the Now panel with nothing over it, or the main-action rule would not look
        if (w <= 400 && path === '/' && !(await page.evaluate(() => document.querySelector('[data-pv="now"].on') && !document.querySelector('dialog[open]')))) fails.push(`${cur}: Today does not open on Now, or a dialog lies over it`)
        if (w < 768) {
          for (const k of (await page.$$eval('[data-pv-tab]', (l) => l.map((x) => x.dataset.pvTab))).slice(1)) {
            await page.click(`[data-pv-tab="${k}"]`)
            await page.waitForTimeout(350)
            for (const f of await page.evaluate(CHECKS)) fails.push(`${cur} panel ${k}: ${f}`)
            await page.screenshot({ path: `${OUT}/${name}-${k}-${w}-${theme}.jpg`, type: 'jpeg', quality: 72, scale: 'css' })
            shots++
          }
          await page.$('[data-pv-tab]').then((b) => b?.click())
        }
        if (LIVE.has(name) && !(await page.$('main [data-live], main .uc-plot canvas, main .ring, main .dayline, main .spk, main .cx'))) fails.push(`${cur}: a money or activity screen without a live component`)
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
  // laptop windows: every screen at the two sizes the owner uses, Today and the money screen at every laptop size
  const money = list.find(([n]) => n === 'points' || n === 'payruns' || n === 'staff-me')
  const plan = [...list.flatMap(([n, p]) => [[n, p, 1046, 626, 'dark'], [n, p, 1307, 782, 'light']]), ...LAPTOPS.flatMap(([w, h]) => [list[0], money].filter(Boolean).map(([n, p]) => [n, p, w, h, 'dark']))]
  for (const [name, path, w, h, theme] of plan) {
    await page.evaluate((t) => (localStorage.setItem('team-theme', t), localStorage.removeItem('team-rail')), theme)
    await page.setViewportSize({ width: w, height: h })
    cur = `${name} ${w}x${h} ${theme} (laptop)`
    try {
      await open(path)
    } catch (e) {
      fails.push(`${cur}: did not load (${e.message.split('\n')[0]})`)
      continue
    }
    for (const f of await page.evaluate(CHECKS)) fails.push(`${cur}: ${f}`)
    await railOpen()
    await page.screenshot({ path: `${OUT}/${name}-${w}x${h}-${theme}.jpg`, type: 'jpeg', quality: 72, scale: 'css' })
    shots++
  }
  // (2026-12-24, v2 shell) the side menu shows from 1100 px wide; in a short window it folds its groups (kit fold-out
  // group). A folded group opens in place with every link 44 px, Escape shuts it and gives the focus back.
  await page.setViewportSize({ width: 1280, height: 585 })
  cur = `${who} side menu fold 1280x585`
  await open('/')
  const gb = await page.$('.gls-side button.gls-g[aria-expanded="false"]')
  if (who === 'owner' && !gb) fails.push(`${cur}: the owner side menu at 585 px tall has no folded group`)
  if (gb) {
    await gb.focus()
    await page.keyboard.press('Enter')
    await page.waitForTimeout(450)
    const sub = await page.evaluate(() => {
      const b = document.activeElement
      const s = b?.nextElementSibling
      if (!b?.matches('button.gls-g') || !s) return null
      const links = [...s.querySelectorAll('a')]
      return { open: b.getAttribute('aria-expanded') === 'true' && !s.hasAttribute('inert') && getComputedStyle(s).visibility !== 'hidden', n: links.length, small: links.filter((a) => a.getBoundingClientRect().height < 43.5).length }
    })
    if (!sub || !sub.open || !sub.n) fails.push(`${cur}: the folded group did not open`)
    else {
      if (sub.small) fails.push(`${cur}: ${sub.small} links of the opened group under 44 px`)
      await page.screenshot({ path: `${OUT}/${who}-side-fold-1280x585.jpg`, type: 'jpeg', quality: 72, scale: 'css' })
      await page.keyboard.press('Escape')
      await page.waitForTimeout(120)
      const shut = await page.evaluate(() => document.activeElement?.matches('button.gls-g[aria-expanded="false"]'))
      if (!shut) fails.push(`${cur}: Escape did not shut the group and give the focus back`)
    }
  }
}
await browser.close()
const uniq = [...new Set(fails)]
fs.writeFileSync(`${OUT}/ui-gate.json`, JSON.stringify({ shots, fails: uniq }, null, 1))
console.log(`ui gate: ${shots} screens, ${uniq.length} problems`)
for (const f of uniq.slice(0, 80)) console.log('  ' + f)
process.exit(uniq.length ? 1 : 0)

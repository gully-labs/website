#!/usr/bin/env node
// Gully Labs design gate (owner, 2026-11-26: one design standard, pixel perfect). Two checks on real pages in Chromium:
//   layout: no sideways scroll, no blank region of 288x288 px or more inside the content column, no clipped text,
//           no tap target under 44 px on phones, no console error, no failed request to our own hosts.
//   cls:    page layout shift (every layout-shift entry from navigation to the check, 2.5 s after load) above 0.02
//           fails on every page (owner, 2026-12-06: the whole body moved 48 px after load).
//   status: on the server-drawn pages (home, projects) no chip says Down while /api/hub says the component is up
//           (scripts/design/status-check.mjs; owner, 2026-11-28).
//   text-fit: no button or link narrower than its words and no text cut by its box, dots included (text-fits.mjs).
//   nav:    the home page's header menus and phone drawer with a real mouse, keyboard and touch, and the links of the
//           other pages' headers (scripts/design/nav-check.mjs; owner report 2026-12-18). Findings count for `home`.
//   pixel:  the first screen of each page, data masked (live numbers, charts, times), against the approved reference in
//           design/reference/<screen>-<width>-<theme>.png; more than 8 % of pixels different fails.
// Usage: node scripts/design/gl-gate.mjs --base https://gullylabs.xyz [--out dir] [--pixel] [--update-ref] [--audit]
//        [--routes /,/projects] [--widths 390,768,1440,1920] [--themes dark,light] [--ref design/reference]
// --audit writes full-page screenshots too and never fails (exit 0); without it any finding exits 1.
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'
import { PNG } from 'pngjs'
import pixelmatch from 'pixelmatch'
import { collectStatus, statusFindings } from './status-check.mjs'
import { navCheck } from './nav-check.mjs'
import { menuFit } from './menu-fit.mjs'
import { textFits } from './text-fits.mjs'

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : process.argv[i + 1] }
const flag = (k) => process.argv.includes(`--${k}`)
const BASE = arg('base', 'https://gullylabs.xyz').replace(/\/$/, '')
const OUT = arg('out', 'design-gate-out')
const REF = arg('ref', path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1')), '..', '..', 'design', 'reference'))
const AUDIT = flag('audit')
const PIXEL = flag('pixel') || flag('update-ref')
const UPDATE = flag('update-ref')
const LIMIT = Number(arg('limit', '8'))
/** Page CLS limit, the same for every page (owner, 2026-12-06). */
export const CLS_LIMIT = 0.02
/** --ignore-net: network-level failures (a filtered laptop network) are not page findings. The box run never sets it. */
const IGNORE_NET = flag('ignore-net')
/** Screens that fail the deploy. The rest are measured and printed (REPORT lines) until their redesign round brings
 *  them to zero; a screen joins BLOCKING after two clean runs (same rule as kre8's gate 3). 2026-11-27: downloads,
 *  explain and ai-tools joined (clean on the live round-3 deploy gate and the round-4 candidate). */
/** The gated screens: every page of the site that is drawn on the server or is a public read view. `key` names the file. */
export const SCREENS = [
  { key: 'home', path: '/' },
  { key: 'projects', path: '/projects' },
  { key: 'services', path: '/services' },
  { key: 'about', path: '/about' },
  { key: 'tracker', path: '/tracker' },
  { key: 'pricing', path: '/pricing' },
  { key: 'status', path: '/status' },
  { key: 'gully-id', path: '/gully-id' },
  { key: 'ecosystem', path: '/ecosystem' },
  // HolderMaps folded into Zayden (2026-12-20, PRs #232 + #235): /holders 301s to Zayden's own page. A moved screen is
  // not drawn here (Zayden's page has its own gate in its own repo); the gate checks the redirect itself instead, so a
  // page that stops redirecting, or redirects elsewhere, fails this screen.
  { key: 'holders', path: '/holders', moved: 'https://askzayden.xyz/x/holders' },
  { key: 'ask', path: '/ask' },
  // Zayden's page looks different while it works, while it cannot answer and with an answer on it, and only one of them is
  // live at a time (2026-12-25: the working page had an empty field no check had seen). Drawn from a recorded answer
  // (ask-fixture.json) that never leaves the browser, so no question is asked.
  { key: 'ask-ready', path: '/ask', ask: 'ready' },
  { key: 'ask-down', path: '/ask', ask: 'down' },
  { key: 'ask-answered', path: '/ask', ask: 'answered' },
  { key: 'terms', path: '/terms' },
  { key: 'downloads', path: '/downloads' },
  // The explainer moved to Zayden's own page (UX audit 2026-12-24, L30, #302): same rule as holders.
  { key: 'explain', path: '/explain', moved: 'https://askzayden.xyz/explain' },
  { key: 'ai-tools', path: '/ai-tools' },
  // Gully Labs docs on Design System v2 (2026-12-21, #257): the docs.gullylabs.xyz home and the UI kit guide, drawn
  // through their /preview/ paths so the gate reaches them on the main host.
  { key: 'docs-home', path: '/preview/docs-home' },
  { key: 'docs-ui-kit', path: '/preview/docs-ui-kit' },
]
/** --home /preview/landing: where the home page lives on a local server (the root path needs the built SPA there). */
const HOME = arg('home', '/')
const pick = arg('routes', '')
// Every screen blocks (design round 5, 2026-11-27): pixel < 8 % vs design/reference and the layout rules. --blocking a,b narrows it.
const BLOCKING = new Set(arg('blocking', SCREENS.map((s) => s.key).join(',')).split(','))
/** --pixel-report: the owner's standing OK (2026-12-08) for ONE release that changes screens on purpose. Only the pixel
 *  comparison is printed instead of failing; layout, nav, jumps and redirects keep blocking on every screen. */
const PIXEL_REPORT = flag('pixel-report')
export const blocks = (f, { blocking, pixelReport }) => blocking.has(f.at.split(' ')[0]) && !(pixelReport && f.rule === 'pixel')
const screens = pick ? SCREENS.filter((s) => pick.split(',').includes(s.path) || pick.split(',').includes(s.key)) : SCREENS
const widths = arg('widths', '390,768,1440,1920').split(',').map(Number)
const themes = arg('themes', 'dark,light').split(',')
/** The pages drawn from /api/hub on the server: their chips are checked against it. */
const STATUS_SCREENS = new Set(['home', 'projects'])
const OWN = /(^|\.)gullylabs\.xyz$|^127\.0\.0\.1$|^localhost$/
/** Live figures, charts and clocks change every minute: hidden (layout kept) before the pixel shot. [data-live] = the
 *  ECharts frames of the React pages, tracker-kpis = the tracker figures, tbody td = live table rows. */
const MASK = '[data-live],[data-live-area],[data-testid=tracker-kpis] *,tbody td,[data-b],[data-tk],[data-u],[data-sv-word],[data-sv-ms],[data-mask],.g,.cells,.cmap,.orbit,.spark,time,.toast,#toasts,.kpis b,.st,canvas,iframe,video{visibility:hidden!important}*,*:before,*:after{animation:none!important;transition:none!important;caret-color:transparent!important}'

fs.mkdirSync(OUT, { recursive: true })
const findings = []
const pixels = []
// Moved screens: one look at the redirect (no browser, no pixel); the answer must be a 301 to exactly `moved`.
for (const s of screens.filter((x) => x.moved)) {
  const at = `${s.key} - -`
  try {
    const r = await fetch(BASE + s.path, { redirect: 'manual', signal: AbortSignal.timeout(20_000) })
    const loc = r.headers.get('location') ?? ''
    if (r.status !== 301 || loc !== s.moved) findings.push({ at, rule: 'moved', note: `expected 301 to ${s.moved}, got ${r.status} ${loc || '(no location)'}` })
    else console.log(`MOVED ${s.key}: ${s.path} 301 -> ${loc}`)
  } catch (e) { findings.push({ at, rule: 'moved', note: String(e.message ?? e).slice(0, 200) }) }
}
const drawn = screens.filter((x) => !x.moved)
const browser = await chromium.launch()
for (const theme of themes) {
  for (const width of widths) {
    const ctx = await browser.newContext({ viewport: { width, height: width <= 430 ? 844 : 900 }, colorScheme: theme, deviceScaleFactor: 1, reducedMotion: 'reduce', isMobile: width <= 430, hasTouch: width <= 430 })
    // The theme is the visitor's saved choice (owner 2026-12-17/18: dark is the default and the device is never followed
    // unless the visitor picks System), so the light pass saves Light the way the toggle does.
    await ctx.addInitScript((t) => { try { localStorage.setItem('gl-theme', t) } catch {} }, theme)
    // Every layout shift from the first paint on. hadRecentInput entries are counted too: the gate gives no input before
    // it reads the total, and mobile emulation can mark a load-time shift as after input.
    await ctx.addInitScript(() => { window.__glCls = []; try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__glCls.push({ v: e.value, src: (e.sources || []).map((s) => s.node && s.node.nodeType === 1 ? s.node.tagName.toLowerCase() + (s.node.id ? '#' + s.node.id : '') : '?').slice(0, 3).join(',') }) }).observe({ type: 'layout-shift', buffered: true }) } catch {} })
    for (const s of drawn) {
      const page = await ctx.newPage()
      const errs = []
      page.on('console', (m) => { if (m.type() === 'error' && !(IGNORE_NET && /net::ERR_/.test(m.text()))) errs.push(m.text().slice(0, 200)) })
      page.on('response', (r) => { try { const u = new URL(r.url()); if (OWN.test(u.hostname) && r.status() >= 400 && !u.pathname.startsWith('/api/auth')) errs.push(`${r.status()} ${u.pathname}`) } catch {} })
      const at = `${s.key} ${width} ${theme}`
      if (s.ask) await askState(page, s.ask)
      try {
        await page.goto(BASE + (s.path === '/' ? HOME : s.path), { waitUntil: 'load', timeout: 45_000 })
        await page.waitForTimeout(2500)
        const shifts = await page.evaluate(() => window.__glCls || [])
        const cls = shifts.reduce((a, e) => a + e.v, 0)
        if (cls > CLS_LIMIT) { const top = [...shifts].sort((a, b) => b.v - a.v)[0]; findings.push({ at, rule: 'cls', note: `page layout shift ${cls.toFixed(4)} (limit ${CLS_LIMIT}); largest ${top.v.toFixed(4)} from ${top.src || '?'}` }) }
        if (s.ask) await askShown(page, s.ask)
        // The pointer starts at 0,0, on top of the V3 side rail, and opens it over the page: the gate then judged and kept a
        // hovered menu. It rests on the right margin instead (after the shift reading, which must see no input).
        if (width > 430) { await page.mouse.move(width - 2, 450); await page.waitForTimeout(400) }
        const r = await page.evaluate(checkLayout, { phone: width <= 430 })
        for (const f of r) findings.push({ at, ...f })
        // text-fit (owner 2026-12-23): no control narrower than its text, no text cut by its box (text-fits.mjs)
        for (const f of await page.evaluate(textFits)) findings.push({ at, rule: 'text-fit', note: f })
        for (const e of errs) findings.push({ at, rule: 'console', note: e })
        if (STATUS_SCREENS.has(s.key)) {
          let st = statusFindings(await page.evaluate(collectStatus))
          // A state that changed between the page's reading and ours is not a finding: look once more on a fresh load.
          if (st.length) {
            await page.reload({ waitUntil: 'load', timeout: 45_000 })
            await page.waitForTimeout(2500)
            st = statusFindings(await page.evaluate(collectStatus))
          }
          for (const f of st) findings.push({ at, ...f })
        }
        if (AUDIT) await page.screenshot({ path: path.join(OUT, `${s.key}-${width}-${theme}-full.png`), fullPage: true, clip: undefined, timeout: 30_000 }).catch(() => {})
        if (PIXEL) {
          await page.addStyleTag({ content: MASK })
          await page.evaluate(() => window.scrollTo(0, 0))
          await page.waitForTimeout(300)
          const buf = await page.screenshot({ fullPage: false })
          const file = `${s.key}-${width}-${theme}.png`
          fs.writeFileSync(path.join(OUT, file), buf)
          if (UPDATE) { fs.mkdirSync(REF, { recursive: true }); fs.writeFileSync(path.join(REF, file), buf) }
          else if (fs.existsSync(path.join(REF, file))) {
            const a = PNG.sync.read(fs.readFileSync(path.join(REF, file)))
            const b = PNG.sync.read(buf)
            if (a.width !== b.width || a.height !== b.height) { pixels.push({ at, pct: 100 }); findings.push({ at, rule: 'pixel', note: 'size differs from reference' }) }
            else {
              const diff = new PNG({ width: a.width, height: a.height })
              const n = pixelmatch(a.data, b.data, diff.data, a.width, a.height, { threshold: 0.1 })
              const pct = Math.round((n / (a.width * a.height)) * 10000) / 100
              pixels.push({ at, pct })
              if (pct > LIMIT) { findings.push({ at, rule: 'pixel', note: `${pct}% of the first screen differs from the reference (limit ${LIMIT}%)` }); fs.writeFileSync(path.join(OUT, `${s.key}-${width}-${theme}-diff.png`), PNG.sync.write(diff)) }
            }
          } else pixels.push({ at, pct: null, note: 'no reference' })
        }
      } catch (e) { findings.push({ at, rule: 'load', note: String(e.message ?? e).slice(0, 200) }) }
      await page.close()
    }
    await ctx.close()
  }
}
// Navigation (nav-check.mjs, and menu-fit.mjs: every menu whole in the window, at most 8 rows, no holes). A finding must show twice: one more look on a fresh run before it counts.
if (drawn.some((s) => s.key === 'home') && !flag('no-nav')) {
  try {
    const run = async () => [...await navCheck(browser, BASE, { home: HOME, pages: HOME === '/' }), ...await menuFit(browser, BASE, { home: HOME })]
    let nav = await run()
    if (nav.length) { const again = new Set((await run()).map((f) => f.at + f.note)); nav = nav.filter((f) => again.has(f.at + f.note)) }
    findings.push(...nav)
  } catch (e) { findings.push({ at: 'home nav', rule: 'nav', note: String(e.message ?? e).slice(0, 200) }) }
}
await browser.close()
fs.writeFileSync(path.join(OUT, 'findings.json'), JSON.stringify({ base: BASE, at: new Date().toISOString(), findings, pixels }, null, 2))
const blocking = findings.filter((f) => blocks(f, { blocking: BLOCKING, pixelReport: PIXEL_REPORT }))
for (const f of findings) console.log(`${blocks(f, { blocking: BLOCKING, pixelReport: PIXEL_REPORT }) ? 'FAIL' : 'REPORT'} ${f.at}: ${f.rule}: ${f.note}`)
for (const p of pixels) console.log(`PIXEL ${p.at}: ${p.pct == null ? p.note : `${p.pct}%`}`)
console.log(`${blocking.length ? 'GATE FAIL' : 'GATE PASS'}: ${screens.length} screens x ${widths.length} widths x ${themes.length} themes, ${blocking.length} blocking findings, ${findings.length - blocking.length} report-only`)
process.exit(blocking.length && !AUDIT ? 1 : 0)

/** One state of /ask: its status and its answer come from the recorded file, inside this browser. */
async function askState(page, state) {
  const rec = JSON.parse(fs.readFileSync(new URL('./ask-fixture.json', import.meta.url), 'utf8'))
  // The chat reads Zayden's own service from the browser (api.askzayden.xyz): the recorded status and answer, in its shape.
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }
  await page.route('https://api.askzayden.xyz/**', (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors })
    if (new URL(r.request().url()).pathname === '/v1/status') return r.fulfill({ headers: cors, json: { state: state === 'down' ? 'down' : 'up', ask: { ready: true, chunks: rec.status.indexSize, builtAt: rec.status.updatedAt }, free: { noAccountTotal: 3, accountPerDay: 20 } } })
    return r.fulfill({ headers: cors, json: { mode: 'answer', state: 'up', answer: rec.answer.answer, citations: rec.answer.citations.map((c) => ({ n: c.n, section: c.title, url: c.url, product: c.source })), quota: { kind: 'signed_out', period: 'total', used: 1, limit: 3, left: 2, signin: false } } })
  })
}
/** Asks the first ready question for the answered state; throws when the page does not show the state it was given. */
async function askShown(page, state) {
  const body = page.getByTestId('ask-page')
  if ((await body.getByTestId('ask-unavailable').count() > 0) !== (state === 'down')) throw new Error(`the page does not show the state "${state}"`)
  if (state !== 'answered') return
  await body.getByRole('group').getByRole('button').first().click()
  await body.getByText('JSON-RPC gateway').first().waitFor({ timeout: 15_000 })
  await page.waitForTimeout(1500)
}

/** Runs in the page. Returns [{ rule, note }]. */
function checkLayout({ phone }) {
  const out = []
  const W = innerWidth
  const de = document.scrollingElement || document.documentElement
  if (de.scrollWidth > W + 1) out.push({ rule: 'sideways', note: `page is ${de.scrollWidth}px wide at ${W}px` })
  // Screen-reader-only boxes (1 px, clipped) are meant to be invisible: never a finding.
  const vis = (el) => { const cs = getComputedStyle(el); const r = el.getBoundingClientRect(); if (el.closest('.sr-only,.visually-hidden') || (cs.clip && cs.clip !== 'auto') || cs.clipPath.startsWith('inset(50%')) return false; return cs.visibility !== 'hidden' && cs.display !== 'none' && r.width > 2 && r.height > 2 }
  // Tap targets on phones: links and buttons that stand alone (not words inside a sentence).
  if (phone) {
    let small = []
    for (const el of document.querySelectorAll('a[href],button,[role=tab],input:not([type=hidden]),select')) {
      if (!vis(el)) continue
      const cs = getComputedStyle(el)
      if (cs.display === 'inline' && el.closest('p,li p,td,figcaption,.prose,article')) continue
      const r = el.getBoundingClientRect()
      if (r.height < 43.5 || r.width < 24) small.push(`${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? '.' + el.className.split(' ')[0] : ''} "${(el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 24)}" ${Math.round(r.width)}x${Math.round(r.height)}`)
    }
    if (small.length) out.push({ rule: 'tap', note: `${small.length} targets under 44 px: ${small.slice(0, 4).join('; ')}` })
  }
  // Clipped text: a box that cuts its own words with no ellipsis.
  const clipped = []
  for (const el of document.querySelectorAll('h1,h2,h3,p,b,span,a,button,li,small,td,th')) {
    if (!vis(el) || !el.childNodes.length || ![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue
    const cs = getComputedStyle(el)
    if (cs.overflowX === 'visible' || cs.textOverflow === 'ellipsis') continue
    if (el.scrollWidth > el.clientWidth + 2 && el.clientWidth > 0) clipped.push(`${el.tagName.toLowerCase()} "${el.textContent.trim().slice(0, 30)}"`)
  }
  if (clipped.length) out.push({ rule: 'clipped', note: `${clipped.length} cut text boxes: ${clipped.slice(0, 3).join('; ')}` })
  // Blank regions inside the content column: sample the page every 32 px; a point is blank when it lands on a plain
  // layout box (no own words, no media, no border, no fill). 9 x 9 blank cells (288 px) in one rectangle fails.
  const inner = [...document.querySelectorAll('main .w, main .gt-wrap, main .hm-wrap')]
  // The content column: the page's own .w / .gt-wrap boxes; on pages without one (the React pages), the span of every
  // box in <main> that carries words, so a centred column's side gutters are not counted as blank regions.
  let cols = (inner.length ? inner : []).map((e) => e.getBoundingClientRect()).filter((r) => r.width > 200)
  if (!cols.length) {
    const words = [...document.querySelectorAll('main *')].filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && vis(e)).map((e) => e.getBoundingClientRect())
    cols = words.length ? [{ left: Math.min(...words.map((r) => r.left)), right: Math.max(...words.map((r) => r.right)) }] : [...document.querySelectorAll('main')].map((e) => e.getBoundingClientRect())
  }
  const left = Math.max(0, Math.min(...cols.map((r) => r.left), W))
  const right = Math.min(W, Math.max(...cols.map((r) => r.right), 0))
  // Only <main> is judged: the header and footer have their own layouts and gutters.
  const mainEl = document.querySelector('main')
  const mainTop = mainEl ? Math.max(0, mainEl.getBoundingClientRect().top + de.scrollTop) : 0
  const H = Math.min(mainEl ? mainTop + mainEl.getBoundingClientRect().height : de.scrollHeight, 9000)
  const STEP = 32
  const nx = Math.floor((right - left) / STEP)
  const known = new Map()
  const filled = (box) => {
    if (known.has(box)) return known.get(box)
    const b = box.getBoundingClientRect(), y = []
    const seen = (r) => { if (r.width > 0 && r.height > 0) y.push(r.top, r.bottom) }
    for (const x of box.querySelectorAll('svg, img, canvas, video, input, button')) if (vis(x)) seen(x.getBoundingClientRect())
    const words = document.createTreeWalker(box, NodeFilter.SHOW_TEXT)
    for (let n = words.nextNode(); n; n = words.nextNode()) if (n.textContent.trim() && vis(n.parentElement)) { const g = document.createRange(); g.selectNodeContents(n); for (const r of g.getClientRects()) seen(r) }
    const free = y.length ? Math.max(Math.min(...y) - b.top, b.bottom - Math.max(...y)) : b.height
    const ok = !(free > 160 && free > b.height / 2)
    known.set(box, ok)
    return ok
  }
  const plain = (el) => {
    if (!el) return true
    for (let e = el, d = 0; e && d < 3; e = e.parentElement, d++) {
      const t = e.tagName
      if (/^(IMG|SVG|CANVAS|VIDEO|PICTURE|INPUT|BUTTON|SELECT|TEXTAREA|IFRAME|path|rect|circle|text|g)$/i.test(t)) return false
      // A box that is still loading (ChartSkeleton, a .gl-skeleton placeholder, an ECharts host) holds its place: not blank space.
      if (e.hasAttribute && (e.hasAttribute('data-gl-skeleton') || e.hasAttribute('data-chart') || e.classList.contains('gl-skeleton'))) return false
      // A drawn chart's surface (a box mostly filled by its svg or canvas) is the chart, not blank space, even where the
      // plot has no marks (elementFromPoint returns the box because the svg lets pointer events through).
      if (d === 0 && e.querySelector) {
        const m = e.querySelector('svg, canvas')
        if (m) { const r = m.getBoundingClientRect(), b = e.getBoundingClientRect(); if (r.width * r.height > 0.5 * b.width * b.height) return false }
      }
      const cs = getComputedStyle(e)
      if (d === 0 && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) return false
      if (parseFloat(cs.borderTopWidth) > 0 || parseFloat(cs.borderLeftWidth) > 0) return false
      if (cs.backgroundImage !== 'none') return false
      // The "no fill" of the rule above. It was never tested, because every v2 card also had a border; a Gully V3 card has
      // none, so the solid blue lead block and a card around a drawn chart counted as blank ground. A rounded box in a colour
      // of its own that its content fills is a card, as a bordered one is. Filled = the fit check's own measure: no free ground at
      // the top or the foot that is both over 160 px and over half the box. A mostly empty card, and bare ground, stay blank.
      if (parseFloat(cs.borderTopLeftRadius) >= 8 && !/^(transparent|rgba\(.*, 0\))$/.test(cs.backgroundColor) && cs.backgroundColor !== getComputedStyle(document.body).backgroundColor && filled(e)) return false
      if (d === 0 && /^(HTML|BODY|MAIN|SECTION|DIV|ARTICLE|HEADER|FOOTER|NAV|UL|OL)$/.test(t) === false) return false
    }
    return true
  }
  const grid = []
  const y0 = Math.floor(mainTop / STEP) * STEP
  for (let y = y0; y < H; y += STEP) {
    window.scrollTo(0, Math.max(0, y - innerHeight / 2))
    const sy = y - de.scrollTop
    const row = []
    for (let i = 0; i < nx; i++) row.push(plain(document.elementFromPoint(left + i * STEP + STEP / 2, sy + STEP / 2)) ? 1 : 0)
    grid.push(row)
  }
  window.scrollTo(0, 0)
  // Largest all-blank rectangle (histogram method), ignoring the footer's last rows.
  const hgt = new Array(nx).fill(0)
  let best = { a: 0 }
  for (let r = 0; r < grid.length; r++) {
    for (let c = 0; c < nx; c++) hgt[c] = grid[r][c] ? hgt[c] + 1 : 0
    const st = []
    for (let c = 0; c <= nx; c++) {
      const h = c < nx ? hgt[c] : 0
      let start = c
      while (st.length && st[st.length - 1][1] >= h) { const [i, hh] = st.pop(); const w = c - i; if (w >= 9 && hh >= 9 && w * hh > best.a) best = { a: w * hh, x: left + i * STEP, y: y0 + (r - hh + 1) * STEP, w: w * STEP, h: hh * STEP }; start = i }
      st.push([start, h])
    }
  }
  if (best.a) out.push({ rule: 'blank', note: `blank ${best.w}x${best.h} at ${Math.round(best.x)},${best.y}` })
  return out
}

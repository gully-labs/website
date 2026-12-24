// Menu limits (owner 2026-12-21: "all menus on projects are either too big or too long, update navigation menus with a
// good UX"). Blocking: node --test scripts/test-menu-limits.mjs
//   header   at most 6 items (Products, Build, Tools, Company, Help, All), Sign in and ONE action (Create account)
//   menu     at most 8 rows, each icon + name (3 words) + line (5 words); two columns at most
//   height   no open dropdown is taller than 60 % of the window (measured in Chromium at 1440, 1280 and 1024 wide)
//   All      one panel with every product and page and a search field; Ctrl K opens it
//   phone    390 and 768: one full-screen sheet, Create account and Sign in, search, groups collapsed, 44 px targets, groups of 8 rows at most
// The limits live in server/data/home-menu.json `limits`; the judge is checkLimits() in server/home-menu.mjs. The same
// rules hold for the three headers that draw the menu: the home page, the server-drawn pages and the React pages.
import './_retired-env.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { HOME_MENU, MENU_LIMITS, checkLimits, siteMenu, areaRow, AREAS } from '../server/home-menu.mjs'
import { siteNav } from '../server/site-nav.mjs'
import { launch } from './design/launch.mjs'
import { PRODUCTS } from '../server/labs-stats.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8')
const menu = siteMenu(PRODUCTS)
const words = (s) => s.trim().split(/\s+/).filter(Boolean).length
const strip = (h) => h.replace(/<svg[\s\S]*?<\/svg>|<img[^>]*>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()

test('the limits are the owner\'s: 6 header items, 1 action, 8 rows, 5 words, 2 columns, 60 % of the window', () => {
  assert.deepEqual(MENU_LIMITS, { top: 6, actions: 1, rows: 8, words: 5, labelWords: 3, columns: 2, heightPct: 60 })
})

test('the menu is inside the limits', () => {
  assert.deepEqual(checkLimits(menu), [])
  assert.deepEqual(menu.top.map((g) => g.title), ['Products', 'Build', 'Tools', 'Company', 'Help'])
  for (const g of menu.top) assert.ok(g.rows.length >= 6 && g.rows.length <= 8, `${g.title}: ${g.rows.length} rows (6 to 8)`)
})

test('the judge fails a menu that grows: a ninth row, a six-word line, a sixth header item, a second action, the old 25-row Company menu', () => {
  const row = (i, line = 'Short line') => ({ id: `r${i}`, label: `Row ${i}`, line, icon: 'box', href: '/x' })
  const withTop = (top) => ({ ...menu, top })
  const nine = withTop([{ ...menu.top[0], rows: Array.from({ length: 9 }, (_, i) => row(i)) }, ...menu.top.slice(1)])
  assert.match(checkLimits(nine).join('\n'), /Products: 9 rows, the limit is 8/)
  const wordy = withTop([{ ...menu.top[1], rows: [row(1, 'This line has six words here')] }])
  assert.match(checkLimits(wordy).join('\n'), /is 6 words, the limit is 5/)
  const holed = withTop([{ ...menu.top[1], rows: Array.from({ length: 7 }, (_, i) => row(i)) }])
  assert.match(checkLimits(holed).join('\n'), /7 rows leave a hole in 2 columns/)
  const six = withTop([...menu.top, { id: 'x', title: 'Extra', icon: 'box', rows: [row(1)] }])
  assert.match(checkLimits(six).join('\n'), /the header has 7 items/)
  assert.match(checkLimits({ ...menu, action: [menu.action, menu.action] }).join('\n'), /more than 1 action/)
  const old = withTop([{ id: 'company', title: 'Company', icon: 'briefcase', rows: Array.from({ length: 25 }, (_, i) => row(i, 'Stock tokens against the share price')) }])
  const f = checkLimits(old)
  assert.ok(f.some((x) => /25 rows/.test(x)) && f.some((x) => /6 words/.test(x)), f.join('\n'))
  assert.match(checkLimits({ ...menu, all: [{ id: 'g', title: 'Big', kind: 'products', rows: Array.from({ length: 9 }, () => ({})) }] }).join('\n'), /All > Big: 9 rows/)
  const noIcon = withTop([{ ...menu.top[1], rows: [{ ...row(1), icon: '' }] }])
  assert.match(checkLimits(noIcon).join('\n'), /no icon/)
})

test('the Products menu comes from the product list: one row per area, names cut to one line, then All projects', () => {
  const p = menu.top[0]
  const areas = AREAS.filter((a) => PRODUCTS.some((x) => x.group === a.id))
  assert.deepEqual(p.rows.map((r) => r.label), [...areas.map((a) => a.name), 'All projects'])
  for (const a of areas) {
    const r = p.rows.find((x) => x.area === a.id), names = PRODUCTS.filter((x) => x.group === a.id).map((x) => x.name)
    assert.ok(r.line.startsWith(names[0]), `${a.name}: the line starts with its first product (${r.line})`)
    assert.equal(r.href, `/?area=${a.id}#products`)
  }
  const many = Array.from({ length: 9 }, (_, i) => ({ group: 'trade', name: `Product Number ${i}` }))
  const cut = areaRow(AREAS[0], many, 5)
  assert.ok(words(cut.line) <= 5 && /\+\d+$/.test(cut.line), cut.line)
  // every product of the list is in the All panel, under its area
  const inAll = menu.all.filter((g) => g.kind === 'products').flatMap((g) => g.rows.map((x) => x.id))
  assert.deepEqual(inAll.sort(), PRODUCTS.map((x) => x.id).sort())
})

/* ---- the three headers draw the same menu, inside the limits */
const { renderHomeV2 } = await import('../server/home-v2.mjs')
const { pageTop } = await import('../server/landing.mjs')
const react = JSON.parse(read('src/content/site-nav.json'))
const HEADERS = {
  home: renderHomeV2('', { doc: null, menu: HOME_MENU, products: PRODUCTS }),
  'server-drawn pages': pageTop(),
  'React pages': `<div class="gn-frame">${react.sprite}<header>${react.nav}${react.search}${react.account}${react.burger}</header>${react.drawer}</div>`,
}
const between = (h, a, b) => { const i = h.indexOf(a); const j = h.indexOf(b, i); assert.ok(i >= 0 && j > i, `markup has ${a}`); return h.slice(i, j) }
for (const [name, htmlAll] of Object.entries(HEADERS)) {
  test(`${name}: 6 header items, Sign in and one action, every menu inside the limits, an icon on every row`, () => {
    const header = between(htmlAll, '<header', '</header>')
    const drawer = between(htmlAll, '<nav class="drawer', '</nav>')
    assert.equal((header.match(/data-menu="/g) ?? []).length, 6, 'six header items')
    assert.equal((header.match(/class="gn-act/g) ?? []).length, 1, 'one action in the header')
    assert.match(header, /<a class="gn-in wide-only" href="https:\/\/app\.gullylabs\.xyz\/\?signin=1"[^>]*>[\s\S]*?Sign in<\/span><\/a><a class="gn-act wide-only" href="https:\/\/app\.gullylabs\.xyz\/\?new=1"[^>]*>[\s\S]*?Create account</, 'Sign in and Create account')
    assert.ok(!/gid-chip"? href|Start a project/.test(header), 'no second or third action')
    assert.equal((header.match(/data-gn-search/g) ?? []).length, 1, 'one search button')
    const menus = [...header.matchAll(/<div class="menu" id="(m\d)" role="group" aria-label="([^"]+)"><div class="gn-rows r\d">([\s\S]*?)<\/div><button type="button" class="gn-more"/g)]
    assert.deepEqual(menus.map((m) => m[2]), ['Products', 'Build', 'Tools', 'Company', 'Help'])
    for (const [, , title, body] of menus) {
      const rows = [...body.matchAll(/<(a|span) [^>]*>([\s\S]*?)<\/\1>(?=<a |<span class="mi|$)/g)].map((m) => m[0])
      assert.ok(rows.length >= 6 && rows.length <= MENU_LIMITS.rows, `${title}: ${rows.length} rows`)
      for (const r of rows) {
        assert.match(r, /<span class="ib"><svg class="gi/, `${title}: a row without an icon: ${strip(r)}`)
        const line = strip(/<small[^>]*>([\s\S]*?)<\/small>/.exec(r)?.[1] ?? '')
        const label = strip(r.replace(/<small[^>]*>[\s\S]*?<\/small>/, '').replace(/<span class="chip[\s\S]*?<\/span>/, ''))
        assert.ok(line && words(line.replace(/&amp;/g, '&')) <= MENU_LIMITS.words, `${title} > ${label}: "${line}" is over ${MENU_LIMITS.words} words`)
        assert.ok(words(label) <= MENU_LIMITS.labelWords, `${title} > ${label}: a name of ${MENU_LIMITS.labelWords} words or fewer`)
      }
    }
    // ONE All panel with a search field, and the same rows in the phone sheet; nothing is only in a dropdown
    const panel = between(header, '<div class="menu gn-panel"', '</nav>')
    assert.equal((header.match(/class="menu gn-panel"/g) ?? []).length, 1)
    assert.match(panel, /<input id="gn-q" type="search"[^>]*data-gn-q>/)
    assert.match(drawer, /^<nav class="drawer gn-sheet" id="drawer" data-drawer aria-label="Menu"><div class="cta"><a class="gn-act" [\s\S]*?Create account<\/span><\/a><a class="gn-in" [\s\S]*?Sign in<\/span><\/a><\/div><div class="gn-sheet-in"><div class="gn-find">/, 'the sheet starts with Create account, Sign in and the search field')
    const hrefs = (h) => [...new Set([...h.matchAll(/<a href="([^"]+)"/g)].map((m) => m[1]))]
    const top = menus.flatMap((m) => hrefs(m[3])).filter((h) => !h.startsWith('/?area='))
    for (const h of top) { assert.ok(panel.includes(`href="${h}"`), `${h} is in a menu but not in All`); assert.ok(drawer.includes(`href="${h}"`), `${h} is in a menu but not in the phone sheet`) }
    for (const h of hrefs(panel)) assert.ok(drawer.includes(`href="${h}"`), `${h} is in All but not in the phone sheet`)
    for (const p of PRODUCTS) { assert.ok(panel.includes(`>${p.name}</span>`), `${p.name} is in All`); assert.ok(drawer.includes(`>${p.name}</span>`), `${p.name} is in the phone sheet`) }
    // phone sheet: collapsed groups of at most 8 rows
    const groups = [...drawer.matchAll(/<div class="gn-body" id="dg-[\w-]+" hidden>([\s\S]*?)<\/div><\/section>/g)].map((m) => m[1])
    assert.ok(groups.length >= 10, `the sheet has ${groups.length} collapsed groups`)
    for (const g of groups) { const n = (g.match(/<a |<button class="mi"|<span class="mi/g) ?? []).length; assert.ok(n >= 1 && n <= MENU_LIMITS.rows, `a sheet group of ${n} rows`) }
    assert.equal((drawer.match(/aria-expanded="true"/g) ?? []).length, 0, 'every sheet group starts collapsed')
    // every icon the markup points at is in the sprite
    const sprite = between(htmlAll, '<svg class="gn-sprite"', '</svg><header')
    for (const id of new Set([...htmlAll.matchAll(/<use href="#(gi-[\w-]+)"/g)].map((m) => m[1]))) assert.ok(sprite.includes(`<symbol id="${id}"`), `${id} is drawn but not in the sprite`)
    assert.ok(!/Gully Pay|Gully ID\b|Gully RPC|Gully AI\b|Gully Chain|Gully Studio|Gully Multisig|HolderMaps/.test(strip(header + drawer)), 'a retired name in the menu')
  })
}

test('generated copies are current: the icon data equals the Lucide file, the React copy equals the menu', async () => {
  const { expected } = await import('./build-nav-icons.mjs')
  assert.deepEqual(JSON.parse(read('server/data/nav-icons.json')), expected, 'run node scripts/build-nav-icons.mjs')
  const { buildSiteNav } = await import('./build-site-nav.mjs')
  assert.deepEqual(react, JSON.parse(JSON.stringify(await buildSiteNav())), 'run node scripts/build-site-nav.mjs')
  assert.ok(read('index.html').includes('href="/corp/gnav.css"'), 'the React pages load /corp/gnav.css')
})

test('the stylesheet uses the frame tokens only (no raw colour), shows the sheet below 1024 px and respects reduced motion', () => {
  const css = read('public/corp/gnav.css').replace(/\/\*[\s\S]*?\*\//g, '')
  assert.deepEqual(css.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(|gradient\(/g) ?? [], [], 'raw colours or gradients in gnav.css')
  assert.match(css, /--gn-max: 60vh/)
  assert.match(css, /\.gn-main ul\.gn-nav\.nav \.menu|\.gn-main \.menu \{[^}]*max-height: var\(--gn-max\)/)
  assert.match(css, /@media \(min-width: 1024px\) \{\s*\.gn-main \{ display: block; \}\s*\.gn-btn\.burger, \.gn-sheet \{ display: none; \}/)
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{[^}]*transition: none !important/)
  assert.match(css, /grid-template-columns: repeat\(2, /, 'a menu is two columns')
})

/* ---- in a real browser: heights, columns, the sheet, search, Ctrl K */
test('in Chromium: no menu over 60 % of the window at 1440, 1280 and 1024; one full-screen sheet with search at 390 and 768', async (t) => {
  let browser
  try { browser = await launch() } catch { return t.skip('Chromium is not installed here (the deploy gate runs it on the box)') }
  const { startNavHarness } = await import('./design/nav-harness.mjs')
  const h = await startNavHarness()
  const report = []
  try {
    for (const p of ['/', '/downloads']) {
      for (const [w, ht] of [[1440, 900], [1280, 720], [1024, 768]]) {
        const ctx = await browser.newContext({ viewport: { width: w, height: ht }, reducedMotion: 'reduce' })
        const page = await ctx.newPage()
        await page.goto(h.base + p, { waitUntil: 'load' }); await page.waitForSelector('header [data-menu]'); await page.waitForTimeout(300)
        const ids = await page.$$eval('header [data-menu]', (bs) => bs.filter((b) => b.getBoundingClientRect().width > 0).map((b) => b.dataset.menu))
        assert.equal(ids.length, 6, `${p} ${w}: six header items show`)
        for (const id of ids) {
          await page.locator(`[data-menu="${id}"]`).click(); await page.waitForTimeout(120)
          const m = await page.evaluate((id) => {
            const el = document.getElementById(id), r = el.getBoundingClientRect()
            const rows = [...el.querySelectorAll('.gn-rows > *')]
            return { name: el.getAttribute('aria-label'), open: el.classList.contains('open') && getComputedStyle(el).visibility === 'visible', h: r.height, pct: (r.height / innerHeight) * 100, top: r.top, bottom: r.bottom, left: r.left, right: r.right, vw: document.documentElement.clientWidth, vh: innerHeight, cols: new Set(rows.map((x) => Math.round(x.getBoundingClientRect().left))).size, rows: rows.length, lines: Math.max(0, ...rows.map((x) => x.getBoundingClientRect().height)), motion: getComputedStyle(el).transitionDuration }
          }, id)
          report.push(`${p} ${w}x${ht} ${m.name}: ${Math.round(m.h)} px = ${m.pct.toFixed(1)} %`)
          assert.ok(m.open, `${p} ${w} ${m.name}: opens`)
          assert.ok(m.rows === 0 || m.pct <= MENU_LIMITS.heightPct + 0.05, `${p} ${w}x${ht} ${m.name}: ${m.pct.toFixed(1)} % of the window height, the limit is ${MENU_LIMITS.heightPct} %`)
          assert.ok(m.top >= 0 && m.bottom <= m.vh && m.left >= 0 && m.right <= m.vw + 0.5, `${p} ${w} ${m.name}: stays inside the window`)
          if (m.rows) { assert.ok(m.cols <= MENU_LIMITS.columns, `${p} ${w} ${m.name}: ${m.cols} columns`); assert.ok(m.lines <= 56, `${p} ${w} ${m.name}: a row is one name and one line (${m.lines} px)`) }
          assert.match(m.motion, /^0s(, 0s)*$/, 'reduced motion: no transition')
          await page.keyboard.press('Escape')
        }
        if (p === '/' && w === 1440) {
          // Ctrl K opens All with the caret in the search field; typing filters; Escape clears, then closes
          await page.keyboard.press('Control+k'); await page.waitForTimeout(120)
          assert.equal(await page.evaluate(() => document.activeElement?.id), 'gn-q', 'Ctrl K puts the caret in the search field')
          await page.keyboard.type('tendra'); await page.waitForTimeout(80)
          const seen = await page.$$eval('.gn-panel a, .gn-panel button.mi', (els) => els.filter((e) => e.getBoundingClientRect().height > 0).map((e) => e.querySelector('.tx').textContent.trim()))
          assert.deepEqual(seen, ['Tendra', 'Ask Zayden'], 'the product, then the Ask Zayden row')
          await page.keyboard.type('zzzz'); await page.waitForTimeout(80)
          assert.ok(await page.locator('.gn-panel .gn-none').isVisible(), 'no match says so')
          await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await page.waitForTimeout(120)
          assert.equal(await page.evaluate(() => document.querySelector('.gn-panel').classList.contains('open')), false)
          // "All products and pages" at the foot of a menu opens the same panel
          await page.locator('[data-menu="m2"]').click(); await page.locator('#m2 [data-gn-all]').click(); await page.waitForTimeout(120)
          assert.equal(await page.evaluate(() => document.querySelector('.gn-panel').classList.contains('open') && document.activeElement?.id === 'gn-q'), true)
        }
        await ctx.close()
      }
      for (const [w, ht] of [[390, 844], [768, 1024]]) {
        const ctx = await browser.newContext({ viewport: { width: w, height: ht }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' })
        const page = await ctx.newPage()
        await page.goto(h.base + p, { waitUntil: 'load' }); await page.waitForSelector('[data-burger]'); await page.waitForTimeout(300)
        assert.equal(await page.$$eval('header [data-menu]', (bs) => bs.filter((b) => b.getBoundingClientRect().width > 0).length), 0, `${p} ${w}: no header menus beside the Menu button`)
        await page.locator('[data-burger]').tap(); await page.waitForTimeout(150)
        const s = await page.evaluate(() => {
          const d = document.getElementById('drawer'), r = d.getBoundingClientRect(), head = document.querySelector('header').getBoundingClientRect(), box = d.querySelector('.gn-sheet-in')
          const vis = (e) => e.getBoundingClientRect().height > 0
          return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, headBottom: head.bottom, vw: innerWidth, vh: innerHeight, firstField: d.querySelector('.gn-sheet-in :is(input,a,button)')?.matches('[data-gn-q]'), rowsShown: [...d.querySelectorAll('.gn-body a, .gn-body button')].filter(vis).length, groups: d.querySelectorAll('[data-gn-acc]').length, scroll: box.scrollHeight - box.clientHeight, small: [...d.querySelectorAll('input,[data-gn-acc],.gn-one a,.cta a')].filter((e) => vis(e) && e.getBoundingClientRect().height < 43.5).length, sideways: document.documentElement.scrollWidth > innerWidth + 1 }
        })
        report.push(`${p} ${w}x${ht} sheet: full screen below the header, ${s.groups} collapsed groups, ${s.scroll} px to scroll`)
        assert.ok(Math.abs(s.top - s.headBottom) <= 1 && s.bottom >= s.vh - 0.5 && s.left <= 0.5 && s.right >= s.vw - 0.5, `${p} ${w}: the sheet fills the screen below the header`)
        assert.ok(s.firstField, `${p} ${w}: search is the first field`)
        assert.equal(s.rowsShown, 0, `${p} ${w}: groups are collapsed`)
        assert.equal(s.small, 0, `${p} ${w}: a target under 44 px`)
        assert.ok(!s.sideways, `${p} ${w}: no sideways scroll`)
        if (p === '/') assert.ok(s.scroll <= 0, `${p} ${w}: the collapsed sheet fits one screen (${s.scroll} px over)`)
        // every group: opens on a tap, at most 8 rows of 44 px or more, one open at a time
        for (let i = 0; i < s.groups; i++) {
          const b = page.locator('[data-gn-acc]').nth(i)
          await b.tap(); await page.waitForTimeout(40)
          const g = await page.evaluate((i) => { const btns = [...document.querySelectorAll('[data-gn-acc]')], b = btns[i], body = document.getElementById(b.getAttribute('aria-controls')); const rows = [...body.querySelectorAll('a,button,span.mi')]; return { name: b.textContent.trim(), open: btns.filter((x) => x.getAttribute('aria-expanded') === 'true').length, rows: rows.length, small: rows.filter((r) => r.getBoundingClientRect().height < 43.5).length } }, i)
          assert.equal(g.open, 1, `${p} ${w} ${g.name}: one group open at a time`)
          assert.ok(g.rows >= 1 && g.rows <= MENU_LIMITS.rows, `${p} ${w} ${g.name}: ${g.rows} rows`)
          assert.equal(g.small, 0, `${p} ${w} ${g.name}: a row under 44 px`)
        }
        // search filters across groups; Escape closes the sheet and gives the focus back
        await page.locator('#drawer [data-gn-q]').fill('tendra'); await page.waitForTimeout(80)
        assert.deepEqual(await page.$$eval('#drawer .gn-sheet-in a, #drawer .gn-sheet-in button.mi', (els) => els.filter((e) => e.getBoundingClientRect().height > 0).map((e) => e.querySelector('.tx').textContent.trim())).then((r) => r.sort()), ['Ask Zayden', 'Tendra'])
        await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await page.waitForTimeout(120)
        assert.equal(await page.evaluate(() => document.querySelector('[data-burger]').getAttribute('aria-expanded') === 'false' && document.activeElement?.hasAttribute('data-burger')), true, `${p} ${w}: Escape closes the sheet`)
        // the search button opens the sheet with the caret in the field
        await page.locator('[data-gn-search]').tap(); await page.waitForTimeout(150)
        assert.equal(await page.evaluate(() => document.activeElement?.id), 'gn-q2', `${p} ${w}: the search button opens the sheet's search`)
        await ctx.close()
      }
    }
  } finally { await browser.close(); await h.close() }
  t.diagnostic(report.join('\n'))
  console.log(report.join('\n'))
})

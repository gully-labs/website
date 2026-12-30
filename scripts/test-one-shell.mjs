// One shell and one search on every page (UX audit Dec 24, L19 and L33).
//   npm run build && node --test scripts/test-one-shell.mjs      (SHOTS=<dir> also saves a picture of every page measured)
//
// Site pages (home, one page per type): the same header (64 px, the logotype at one size, the theme as one icon button)
// and the same logo in the foot. App and docs pages: the kit's shell. On every one of them Ctrl K opens the search of
// products and pages, never Zayden, and "Ask Zayden" is one row of it whatever is typed.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test, { after } from 'node:test'
import { launch } from './design/launch.mjs'

const ROOT = path.resolve(import.meta.dirname, '..')
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8')
const nav = JSON.parse(read('server/data/docs-nav.json'))
const menuPages = [nav.start, ...nav.groups.flatMap((g) => g.pages)]

test('the docs menu: every docs page once, nothing that does not exist, the same list on the docs home', async () => {
  const slugs = [...read('src/docs/nav.ts').match(/DOC_PAGES = \[([\s\S]*?)\] as const/)[1].matchAll(/slug: '([^']*)'/g)].map((m) => m[1])
  const menu = menuPages.filter((p) => p.slug !== 'ui-kit').map((p) => p.slug)
  assert.deepEqual([...menu].sort(), [...slugs].sort())
  assert.equal(new Set(menu).size, menu.length, 'a page is listed twice')
  const { renderDocsHomeV2 } = await import('../server/docs-v2.mjs')
  const side = renderDocsHomeV2('', { analytics: false }).match(/<aside class="side"[\s\S]*?<\/aside>/)[0]
  for (const p of menuPages) assert.equal(side.includes(`href="/${p.slug}"`), !p.hidden, `docs home menu: ${p.label}`)
  assert.match(read('src/docs/DocsLayout.tsx'), /from '..\/..\/server\/data\/docs-nav\.json'/)
  const lucide = read('public/gully-v3/assets/vendor/lucide-icons.js')
  const layout = read('src/docs/DocsLayout.tsx')
  for (const n of [...menuPages, ...nav.groups, nav.products, ...nav.end, ...nav.foot].map((x) => x.icon)) {
    assert.ok(lucide.includes(`"${n}"`) || lucide.includes(`'${n}'`) || new RegExp(`[{,]${n}:`).test(lucide), `the kit has no icon "${n}"`)
    assert.ok(layout.includes(`'${n}':`) || layout.includes(` ${n}: `), `DocsLayout.tsx draws no icon "${n}"`)
  }
})

test('Ctrl K has one owner: nothing but the search listens for it', () => {
  const files = fs.globSync('{src,public/corp,public/docs-v2,server}/**/*.{ts,tsx,js,mjs}', { cwd: ROOT })
  const owners = files.filter((f) => /(metaKey|ctrlKey)[^\n]*['"]k['"]/.test(read(f))).map((f) => f.replaceAll('\\', '/')).sort()
  assert.deepEqual(owners, ['public/corp/gnav.js', 'src/shell/Finder.tsx'])
  assert.ok(!/keyshortcuts|⌘K|Ctrl\+K/.test(read('src/components/ask/AskLauncher.tsx')), 'the Zayden button claims no shortcut')
})

const built = fs.existsSync(path.join(ROOT, 'dist/index.html'))
let env = null
async function site() {
  if (env) return env
  const { bootServer } = await import('./e2e-harness.mjs')
  const { base } = await bootServer({ port: Number(process.env.TEST_PORT) || 8794 })
  return (env = { base, browser: await launch() })
}
after(async () => {
  await env?.browser.close()
  if (built) setTimeout(() => process.exit(), 200).unref()
})
export const SITE = ['/preview/corporate', '/projects', '/downloads', '/services', '/tracker', '/pricing', '/about', '/ecosystem', '/links']
export const SHELL = ['/preview/docs-home', '/preview/docs-ui-kit', '/docs/integrate', '/docs/api', '/docs/gully-ai', '/docs/status', '/app']
const shotDir = process.env.SHOTS || null
if (shotDir) fs.mkdirSync(shotDir, { recursive: true })

async function open(path_, width, theme = 'dark') {
  const { base, browser } = await site()
  const ctx = await browser.newContext({ viewport: { width, height: width < 700 ? 844 : 900 }, isMobile: width < 700, hasTouch: width < 700, reducedMotion: 'reduce' })
  await ctx.route((u) => u.origin !== new URL(base).origin, (r) => r.abort())
  await ctx.addInitScript((t) => localStorage.setItem('gl-theme', t), theme)
  const page = await ctx.newPage()
  await page.goto(base + path_, { waitUntil: 'load' })
  await page.mouse.move(700, 450) // a pointer at rest over the left edge opens the icon rail
  await page.locator('h1').first().waitFor({ timeout: 20_000 })
  await page.waitForTimeout(900)
  if (shotDir) await page.screenshot({ path: path.join(shotDir, `${path_.replace(/\W+/g, '-').slice(1)}-${width}-${theme}.png`) })
  return page
}

for (const [width, theme] of [[1440, 'dark'], [390, 'dark'], [1440, 'light'], [390, 'light']]) {
  test(`site pages at ${width}, ${theme}: one header, one logo size, one theme button, one foot logo`, { skip: !built && 'dist/ is missing: npm run build' }, async () => {
    for (const p of SITE) {
      const page = await open(p, width, theme)
      const m = await page.evaluate(() => {
        const box = (e) => { const r = e?.getBoundingClientRect(); return r ? [Math.round(r.width), Math.round(r.height)] : null }
        const seen = (s) => [...document.querySelectorAll(s)].filter((e) => e.getBoundingClientRect().height > 0)
        const head = document.querySelector('[data-gn-frame] > header')
        const th = seen('header .gn-theme')
        // the bar has the page's own ground: /services kept a dark bar on a light page, the logo unreadable on it
        const ground = getComputedStyle(head).backgroundColor.match(/[\d.]+/g).map(Number)
        return { light: ground[3] === 0 ? null : ground[0] > 127, head: box(head)?.[1], logo: box(seen('[data-gn-frame] > header a[aria-label="Gully Labs home"] img')[0]), file: seen('[data-gn-frame] > header a[aria-label="Gully Labs home"] img')[0]?.getAttribute('src').split('/').pop(), theme: th.map(box), themeText: th.map((e) => e.innerText.trim()).join(''), themeIcons: th.flatMap((e) => [...e.querySelectorAll('svg')]).filter((e) => e.getBoundingClientRect().height > 0).length, foot: seen('footer img[src*="/logotype-"]').map(box)[0], wide: document.documentElement.scrollWidth - innerWidth }
      })
      const h = width < 421 ? 22 : 26
      assert.ok(m.head >= 64 && m.head <= 65, `${p}: the header is ${m.head} px`)
      assert.equal(m.logo?.[1], h, `${p}: the logo is ${m.logo} px`)
      assert.equal(m.file, theme === 'dark' ? 'logotype-reversed.svg' : 'logotype-color.svg', `${p}: the logotype`)
      if (m.light !== null) assert.equal(m.light, theme === 'light', `${p}: the bar is ${m.light ? 'light' : 'dark'} on a ${theme} page`)
      assert.deepEqual([m.theme, m.themeText, m.themeIcons], [[[44, 44]], '', 1], `${p}: the theme is one 44 px icon button`)
      assert.equal(m.foot?.[1], 26, `${p}: the foot logo is ${m.foot} px`)
      assert.ok(m.wide <= 0, `${p}: ${m.wide} px wider than the window`)
      await page.context().close()
    }
  })
}

test('app and docs pages: the kit shell, the same sidebar parts', { skip: !built && 'dist/ is missing: npm run build' }, async () => {
  for (const p of SHELL) {
    const page = await open(p, 1440)
    const m = await page.evaluate(() => {
      const q = (a) => document.querySelector(`.gls-${a}`) ?? document.querySelector(`.${a}`)
      const h = (e) => Math.round(e?.getBoundingClientRect().height ?? 0)
      const side = q('side')
      const brand = [...side.querySelectorAll('.gls-brand img, .brand img')].find((e) => h(e))
      // the app's Overview opens with the V3 lead block: its big line stands where the page title stands elsewhere
      const lead = document.querySelector('.gls-head-block'), title = document.querySelector('.gls-page-h h1, .page-h h1') ?? lead?.querySelector('h1')
      return { side: Math.round(side.getBoundingClientRect().width), brand: h(brand), file: brand.getAttribute('src').split('/').pop(), search: [side.querySelector('.gls-search > span, .search > span').textContent.trim(), side.querySelector('kbd').textContent.trim()].join(' '), named: [...side.querySelectorAll('nav a, nav button')].every((e) => e.title && (e.getAttribute('aria-label') || e.innerText.trim() || e.textContent.trim())), theme: side.querySelectorAll('.gls-seg button, .seg button').length, title: lead ? (parseFloat(getComputedStyle(lead.querySelector('.gls-lv')).fontSize) >= 40 && getComputedStyle(title).fontSize === '15px' ? '30px' : 'the lead block is not the kit\'s') : getComputedStyle(title).fontSize, foot: !!document.querySelector('footer a[href$="/terms"]') && !!document.querySelector('footer img[alt="Powered by Gully Labs"]'), wide: document.documentElement.scrollWidth - innerWidth }
    })
    assert.deepEqual(m, { side: 72, brand: 28, file: 'mark-reversed.svg', search: 'Search Ctrl K', named: true, theme: 3, title: '30px', foot: true, wide: m.wide }, p)
    assert.ok(m.wide <= 0, `${p}: ${m.wide} px wider than the window`)
    await page.context().close()
  }
})

test('Ctrl K opens the search on every page, and Ask Zayden is one row of it', { skip: !built && 'dist/ is missing: npm run build' }, async () => {
  for (const p of [...SITE, ...SHELL]) {
    const page = await open(p, 1440)
    await page.keyboard.press('Control+k')
    await page.waitForTimeout(250)
    assert.equal(await page.evaluate(() => document.activeElement?.tagName), 'INPUT', `${p}: the caret is in the search`)
    assert.equal(await page.getByTestId('ask-dialog').count(), 0, `${p}: Ctrl K does not open Zayden`)
    const rows = () => page.evaluate(() => {
      const box = document.activeElement.closest('.gn-panel, .palette, .hub-find')
      return [...box.querySelectorAll('a, li[role="option"], button.mi')].filter((e) => e.getBoundingClientRect().height > 0).map((e) => e.innerText.replace(/\s+/g, ' ').trim())
    })
    const ask = (r) => r.filter((x) => x.startsWith('Ask Zayden')).length
    let r = await rows()
    assert.equal(ask(r), 1, `${p}: Ask Zayden is one row: ${r.join(' | ').slice(0, 300)}`)
    await page.keyboard.type('Tendra')
    await page.waitForTimeout(150)
    r = await rows()
    assert.ok(r.some((x) => x.startsWith('Tendra')) && ask(r) === 1, `${p}: "Tendra" finds the product, Ask Zayden stays: ${r.join(' | ').slice(0, 300)}`)
    if (shotDir && ['/services', '/docs/api', '/preview/docs-home', '/app'].includes(p)) await page.screenshot({ path: path.join(shotDir, `search-${p.replace(/\W+/g, '-').slice(1)}.png`) })
    await page.keyboard.type('zzz')
    await page.waitForTimeout(150)
    r = await rows()
    assert.ok(r.length === 1 && ask(r) === 1, `${p}: no match leaves Ask Zayden: ${r.join(' | ').slice(0, 300)}`)
    await page.context().close()
  }
})

/* The three faults the shared layout check found on Dec 24. */
test('light mode: every header label reads at 4.5:1 or better, and the menu draws its marks on the dark plate', { skip: !built && 'dist/ is missing: npm run build' }, async () => {
  for (const p of ['/products/ipfs', '/services', '/tracker', '/no-such-page', '/preview/corporate']) {
    const page = await open(p, 1440, 'light')
    const r = await page.evaluate(() => {
      const lum = (c) => c.match(/[\d.]+/g).slice(0, 3).map((x) => x / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)).reduce((a, x, i) => a + x * [0.2126, 0.7152, 0.0722][i], 0)
      const ground = (e) => { for (let x = e; x; x = x.parentElement) { const b = getComputedStyle(x).backgroundColor; if (b !== 'transparent' && !/, 0\)$/.test(b)) return b } return 'rgb(255, 255, 255)' }
      const low = []
      for (const e of document.querySelectorAll('header .gn-nav > li > button, header .gn-in, header .gn-act, main .gt-logo-mark > span')) {
        if (!e.checkVisibility({ visibilityProperty: true })) continue
        const [a, b] = [lum(getComputedStyle(e).color), lum(ground(e))]
        const c = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
        if (c < 4.5) low.push(`${e.textContent.trim()} ${c.toFixed(2)}:1`)
      }
      const plates = [...document.querySelectorAll('.gn-panel .ib.mark')]
      return { low, n: plates.length, pale: plates.filter((e) => lum(ground(e)) > 0.1).length }
    })
    assert.deepEqual(r.low, [], p)
    assert.ok(r.n >= 10 && r.pale === 0, `${p}: ${r.pale} of ${r.n} marks on a pale plate`)
    await page.context().close()
  }
})

test('the All panel and the footer at 1024 px, beside a scroll bar: no label is cut', { skip: !built && 'dist/ is missing: npm run build' }, async () => {
  for (const p of ['/tracker', '/preview/corporate']) {
    const page = await open(p, 1024)
    await page.evaluate(() => { document.body.style.width = '1009px' }) // a classic scroll bar takes 15 px
    await page.keyboard.press('Control+k')
    await page.locator('.gn-panel.open').waitFor()
    const cut = await page.locator('.gn-panel .tx').evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth || e.scrollHeight > e.clientHeight + 1).map((e) => `${e.textContent}: ${e.scrollWidth} px in ${e.clientWidth} px`))
    if (shotDir) await page.screenshot({ path: path.join(shotDir, `all-1024${p.replace(/\W+/g, '-')}.png`) })
    assert.deepEqual(cut, [], p)
    const foot = await page.locator('footer a, footer a .lbl').evaluateAll((els) => els.filter((e) => e.checkVisibility() && e.scrollWidth > e.clientWidth && getComputedStyle(e).display !== 'inline').map((e) => `${e.textContent}: ${e.scrollWidth} px in ${e.clientWidth} px`))
    assert.deepEqual(foot, [], `${p}: footer`)
    await page.context().close()
  }
})

test('the 404 page lists the menu\'s products, with no chain panel, retired name or testnet figure', { skip: !built && 'dist/ is missing: npm run build' }, async () => {
  for (const [width, theme] of [[390, 'light'], [768, 'dark'], [1440, 'light'], [1920, 'dark']]) {
    const page = await open('/no-such-page', width, theme)
    const main = page.locator('.notfound')
    assert.doesNotMatch(await main.innerText(), /gully chain|testnet|latest block|holder ?map|gully (pay|rpc|id)\b/i)
    const names = await main.locator('.nf-list b').allInnerTexts()
    assert.deepEqual(names, JSON.parse(read('src/content/site-nav.json')).products.map((x) => x.name))
    const bad = await main.locator('.nf-list a').evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height < 44 || !e.querySelector('img').naturalWidth || e.scrollWidth > e.clientWidth).map((e) => e.textContent))
    assert.deepEqual(bad, [])
    await page.context().close()
  }
})

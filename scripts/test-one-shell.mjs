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
  const lucide = read('public/gully-v2/assets/vendor/lucide-icons.js')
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
      const title = document.querySelector('.gls-page-h h1, .page-h h1')
      return { side: Math.round(side.getBoundingClientRect().width), brand: h(brand), file: brand.getAttribute('src').split('/').pop(), search: side.querySelector('.gls-search, .search').innerText.replace(/\s+/g, ' ').trim(), theme: side.querySelectorAll('.gls-seg button, .seg button').length, title: getComputedStyle(title).fontSize, foot: !!document.querySelector('footer a[href$="/terms"]') && !!document.querySelector('footer img[alt="Powered by Gully Labs"]'), wide: document.documentElement.scrollWidth - innerWidth }
    })
    assert.deepEqual(m, { side: 248, brand: 26, file: 'logotype-reversed.svg', search: 'Search Ctrl K', theme: 3, title: '30px', foot: true, wide: m.wide }, p)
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

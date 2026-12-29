// The one ad slot of the home page and All projects (server/ad-slot.mjs, public/corp/ad-slot.js, ad-slot.css).
//   node --test scripts/test-ad-slot.mjs
// No network: Swoop is a stand-in, and a request that leaves for the real one fails the test. The page is served under the
// name gullylabs.xyz inside the browser only.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { chromium } from 'playwright'
import { startNavHarness } from './design/nav-harness.mjs'
import { adSlotOn, withAdSlot } from '../server/ad-slot.mjs'

const text = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')
const ON = { GULLY_AD_SLOT: 'on' }
const PAGE = { '/': 'home-a', '/projects': 'projects-a' }
let h, browser
const html = {}
before(async () => { h = await startNavHarness(); for (const p of Object.keys(PAGE)) html[p] = await (await fetch(h.base + p)).text(); browser = await chromium.launch() })
after(async () => { await browser?.close(); await h?.close() })

test('off by default: the pages are byte for byte what they are without the slot', () => {
  for (const env of [{}, { GULLY_AD_SLOT: '' }, { GULLY_AD_SLOT: '1' }, { GULLY_AD_SLOT: 'off' }]) {
    assert.equal(adSlotOn(env), false)
    for (const [p, place] of Object.entries(PAGE)) assert.equal(withAdSlot(html[p], place, env), html[p])
  }
})

test('on: one slot, under the opening and above Products, and before Build on All projects; nowhere else', () => {
  for (const [p, place] of Object.entries(PAGE)) {
    const one = withAdSlot(html[p], place, ON)
    assert.equal(one.split('data-gl-ad').length, 2, p)
    assert.match(one, place === 'home-a' ? /<\/aside>\n<section class="sec" id="products">/ : /<\/aside>\n<section class="s" id="build">/)
    assert.equal(withAdSlot(one, place, ON), one, 'never a second one')
  }
  assert.equal(withAdSlot('<html></html>', 'home-a', ON), '<html></html>')
  assert.equal((text('server/server.mjs').match(/withAdSlot\(/g) ?? []).length, 2, 'the two approved pages only')
  assert.doesNotMatch(text('public/corp/ad-slot.js'), /document\.cookie|localStorage|sessionStorage|indexedDB|prefetch|innerHTML = .*(b\.|banner)/)
})

const PIC = (w, hh, c) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${hh}"><rect width="100%" height="100%" fill="${c}"/></svg>`
const banner = (size, over = {}) => { const [w, hh] = size.split('x').map(Number); return { serve: 's1', label: 'From Gully Labs', message: 'm', size, width: w, height: hh, theme: 'dark', animated: 'https://swoopads.xyz/m/moving.svg', static: 'https://swoopads.xyz/m/still.svg', alt: 'Ad spots that pay creators. Paid in USDC on Base.', riskLine: null, href: 'https://offers.kre8.fun/v1/house/go?s=s1', beacons: { seen: 'https://offers.kre8.fun/v1/house/seen', hide: 'https://offers.kre8.fun/v1/house/hide', report: 'https://offers.kre8.fun/v1/house/report', minVisibleMs: 1000 }, ...over } }
/** person: not a robot. answer(url) -> { status, json, wait } | 'dead'. */
async function open(p, { width = 1440, theme = 'dark', person = true, answer = (u) => ({ json: { banner: banner(u.searchParams.get('size')) } }), host = 'gullylabs.xyz', js = true, reducedMotion = 'no-preference', at = p } = {}) {
  const phone = width < 768
  const ctx = await browser.newContext({ viewport: { width, height: phone ? 844 : 900 }, isMobile: phone, hasTouch: phone, javaScriptEnabled: js, reducedMotion })
  await ctx.addInitScript(({ theme, person }) => {
    try { localStorage.setItem('gl-theme', theme); localStorage.setItem('gully-theme', theme) } catch { /* no storage here */ }
    if (person) Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false })
    window.__ls = []
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__ls.push([e.value, e.sources.map((s) => { const n = s.node?.nodeType === 1 ? s.node : s.node?.parentElement; return `${n?.closest?.('.gl-ad') ? 'SLOT ' : ''}${n?.id || n?.className || n?.nodeName}` })]) }).observe({ type: 'layout-shift', buffered: true })
  }, { theme, person })
  const page = await ctx.newPage(), asked = [], sent = [], err = []
  page.on('pageerror', (e) => err.push(e.message))
  await ctx.route('**/*', async (r) => {
    const u = new URL(r.request().url())
    if (u.hostname === host) {
      if (u.pathname === at) return r.fulfill({ contentType: 'text/html; charset=utf-8', body: withAdSlot(html[p], PAGE[p], ON) })
      const f = await fetch(h.base + u.pathname + u.search)
      return r.fulfill({ status: f.status, contentType: f.headers.get('content-type') ?? 'text/plain', body: Buffer.from(await f.arrayBuffer()) })
    }
    if (u.hostname === 'offers.kre8.fun' && u.pathname === '/v1/house/pick') {
      asked.push(u)
      const a = answer(u)
      if (a === 'dead') return r.abort()
      if (a.wait) await new Promise((ok) => setTimeout(ok, a.wait))
      return r.fulfill({ status: a.status ?? 200, headers: { 'access-control-allow-origin': '*' }, json: a.json ?? {} }).catch(() => {})
    }
    if (u.hostname === 'offers.kre8.fun') { sent.push([u.pathname.split('/').pop(), JSON.parse(r.request().postData()), r.request().headers()['content-type'], r.request().method()]); return r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } }) }
    if (u.hostname === 'swoopads.xyz') { const [w, hh] = width < 768 ? [320, 100] : [728, 90]; return r.fulfill({ contentType: 'image/svg+xml', body: PIC(w, hh, /moving/.test(u.pathname) ? 'orange' : 'coral') }) }
    return r.abort()
  })
  await page.goto(`https://${host}${at}`, { waitUntil: 'load' })
  return { page, asked, sent, err, slot: page.locator('.gl-ad') }
}
const high = (page) => page.evaluate(() => document.querySelector('.gl-ad').getBoundingClientRect().height)
const shift = (page) => page.evaluate(() => window.__ls.filter((x) => x[1].some((s) => s.startsWith('SLOT'))).reduce((a, x) => a + x[0], 0))
const src = (page) => page.locator('.gl-ad .ga-cr img').getAttribute('src')
/** The space is off the screen on the way down, then the visitor is back at the top. */
const past = async (page) => { await page.evaluate(() => scrollTo(0, document.body.scrollHeight)); await page.waitForTimeout(300) }

test('the four sizes: the height is held before anything loads, the exact picture, "Ad", who paid, Why, Hide, 44 px, nothing moves', async () => {
  for (const [p, widths] of [['/', [390, 768, 1024, 1440, 1920]], ['/projects', [390, 768, 1440]]]) for (const width of widths) for (const theme of ['dark', 'light']) {
    const { page, asked, slot, err } = await open(p, { width, theme })
    await slot.locator('img').waitFor()
    await slot.scrollIntoViewIfNeeded()
    const at = `${p} ${width} ${theme}`
    assert.equal(await high(page), width < 768 ? 168 : width < 1024 ? 166 : 138, at)
    assert.equal(asked.length, 1, at)
    assert.deepEqual(['property', 'size', 'path'].map((k) => asked[0].searchParams.get(k)), ['website', width < 768 ? '320x100' : '728x90', p])
    const r = await page.evaluate(() => {
      const e = document.querySelector('.gl-ad'), b = (x) => x.getBoundingClientRect(), i = b(e.querySelector('img')), own = b(e), bad = []
      for (const x of e.querySelectorAll('button')) if (b(x).height < 44 || b(x).width < 44) bad.push('small button')
      for (const x of e.querySelectorAll('.ga-tag,.ga-who,button,img')) if (b(x).left < 0 || b(x).right > innerWidth || b(x).bottom > own.bottom || b(x).top < own.top) bad.push(`out: ${x.className || x.nodeName}`)
      if (i.right > b(e.querySelector('a')).right + 0.5) bad.push('the ad is cut off')
      return { bad, pic: [i.width, i.height], said: e.innerText.replace(/\s+/g, ' ').trim(), wide: document.documentElement.scrollWidth - innerWidth, alt: e.querySelector('img').alt, rel: e.querySelector('a').rel, target: e.querySelector('a').target }
    })
    assert.deepEqual(r, { bad: [], pic: width < 768 ? [320, 100] : [728, 90], said: 'Ad Our own ad Why this ad Hide', wide: 0, alt: banner('728x90').alt, rel: 'noopener sponsored', target: '_blank' }, at)
    assert.ok(await shift(page) <= 0.01, `${at}: moved ${await shift(page)}`)
    assert.deepEqual(err, [])
    await page.context().close()
  }
})

test('no ad, an error, a wrong size, a broken link, no answer: no words of an ad, nothing moves, and the space goes once it is off the screen', async () => {
  const cases = { none: { json: { banner: null, reason: 'no_fill' } }, bad: { status: 400, json: {} }, odd: { json: { banner: banner('728x90', { width: 970 }) } }, link: { json: { banner: banner('728x90', { href: 'javascript:alert(1)' }) } }, plain: { json: { banner: banner('728x90', { static: 'http://swoopads.xyz/a.svg' }) } }, unlabelled: { json: { banner: banner('728x90', { label: '' }) } }, dead: 'dead' }
  for (const [name, a] of Object.entries(cases)) {
    const { page, sent, slot } = await open('/', { answer: () => a })
    await page.waitForFunction(() => document.querySelector('.gl-ad').dataset.state)
    assert.equal(await slot.innerText(), '', name)
    if (await slot.getAttribute('data-state') === 'held') assert.equal(await slot.evaluate((e) => getComputedStyle(e).visibility), 'hidden', name)
    await past(page)
    assert.equal(await high(page), 0, `${name}: the space is gone`)
    assert.ok(await shift(page) <= 0.01, `${name}: moved ${await shift(page)}`)
    assert.deepEqual(sent, [], `${name}: nothing reported`)
    await page.context().close()
  }
})

test('an answer after four seconds is no ad', async () => {
  const { page, slot, sent } = await open('/', { answer: (u) => ({ wait: 5000, json: { banner: banner(u.searchParams.get('size')) } }) })
  await page.waitForTimeout(6000)
  assert.equal(await slot.locator('img').count(), 0)
  assert.ok(await slot.getAttribute('data-state'))
  assert.deepEqual(sent, [])
  await page.context().close()
})

test('a view is told once, after a second with half of the ad on the screen; not for a glance', async () => {
  const { page, sent, slot } = await open('/')
  await slot.locator('img').waitFor()
  await slot.scrollIntoViewIfNeeded()
  await page.waitForTimeout(1600)
  await past(page); await slot.scrollIntoViewIfNeeded(); await page.waitForTimeout(1400)
  assert.deepEqual(sent, [['seen', { serve: 's1', visibleMs: 1000 }, 'text/plain', 'POST']])
  await page.context().close()
  const b = await open('/', { width: 390 })
  await b.slot.locator('img').waitFor()
  await past(b.page); await b.page.waitForTimeout(300)
  await b.slot.scrollIntoViewIfNeeded(); await b.page.waitForTimeout(350); await past(b.page); await b.page.waitForTimeout(1200)
  assert.deepEqual(b.sent, [])
  await b.page.context().close()
})

test('our own robots never ask Swoop and never report a view; other addresses do not ask either', async () => {
  for (const p of Object.keys(PAGE)) {
    const { page, asked, sent, slot } = await open(p, { person: false })
    await slot.scrollIntoViewIfNeeded()
    await page.waitForTimeout(1600)
    assert.match(await slot.innerText(), /Ad[\s\S]*Our own ad[\s\S]*Swoop Ads/)
    await slot.locator('[data-hide]').click()
    assert.deepEqual([asked.length, sent.length], [0, 0], p)
    await page.context().close()
  }
  for (const o of [{ host: 'preview.gullylabs.test' }, { at: '/preview/landing-home' }]) {
    const { page, asked, slot } = await open('/', o)
    await page.waitForFunction(() => document.querySelector('.gl-ad').dataset.state)
    assert.equal(asked.length, 0)
    assert.equal(await slot.innerText(), '')
    await page.context().close()
  }
})

test('Why this ad by keyboard, Escape gives the focus back; Hide and Report take the ad away and tell Swoop once', async () => {
  for (const [how, what, body] of [['hide', 'hide', { serve: 's1' }], ['report', 'report', { serve: 's1', reason: 'other' }]]) {
    const { page, sent, slot } = await open('/')
    await slot.locator('img').waitFor()
    await slot.locator('[data-why]').focus()
    await page.keyboard.press('Enter')
    assert.match(await page.locator('.gl-why[open]').innerText(), /one of our own products[\s\S]*chosen for the page, not for you[\s\S]*One ad on a page/)
    await page.keyboard.press('Escape')
    assert.ok(await page.evaluate(() => document.activeElement.hasAttribute('data-why')))
    if (how === 'hide') { await page.keyboard.press('Tab'); await page.keyboard.press('Enter') } else { await slot.locator('[data-why]').click(); await page.locator('.gl-why [data-r]').click() }
    await page.waitForTimeout(200)
    assert.equal(await high(page), 0)
    assert.equal(await page.evaluate(() => document.activeElement.id), 'products', 'the focus goes on to the next part')
    assert.deepEqual(sent.filter((x) => x[0] !== 'seen').map((x) => x.slice(0, 2)), [[what, body]])
    assert.ok(await shift(page) <= 0.01)
    await page.context().close()
  }
})

test('movement: only on the screen, 24 seconds in all, then still; never with reduced motion', async () => {
  const { page, slot } = await open('/')
  await slot.locator('img').waitFor()
  await slot.scrollIntoViewIfNeeded()
  await page.waitForFunction(() => /moving/.test(document.querySelector('.gl-ad img').src))
  await past(page)
  assert.match(await src(page), /still/, 'off the screen it rests')
  await slot.scrollIntoViewIfNeeded()
  await page.waitForFunction(() => /moving/.test(document.querySelector('.gl-ad img').src))
  await page.waitForTimeout(24_500)
  assert.match(await src(page), /still/, 'after 24 seconds')
  await past(page); await slot.scrollIntoViewIfNeeded(); await page.waitForTimeout(400)
  assert.match(await src(page), /still/, 'and it does not start again')
  await page.context().close()
  const calm = await open('/', { reducedMotion: 'reduce' })
  await calm.slot.locator('img').waitFor(); await calm.slot.scrollIntoViewIfNeeded(); await calm.page.waitForTimeout(500)
  assert.match(await src(calm.page), /still/)
  await calm.page.context().close()
})

test('without JavaScript there is no slot', async () => {
  const { page } = await open('/', { js: false })
  assert.equal(await page.locator('.gl-ad').evaluate((e) => e.offsetHeight), 0)
  await page.context().close()
})

// Every menu fits (owner report 2026-12-22: "gullylabs navigation is broken": the Company menu was cut at the bottom of a
// 1440x860 window, the Products menu had holes). Real Chromium, by mouse, keyboard and touch, at the owner's window sizes.
//   cut      every menu, All included, shows every row at once: nothing below its edge, no scroll inside it. Only the phone
//            sheet scrolls inside itself, and there every row must come fully into view
//   holes    a dropdown's columns hold the same number of rows
//   length   a dropdown has at most 8 rows
//   phone    the sheet starts with Create account and Sign in, then groups that are closed until tapped
//   account  Create account and Sign in are in the header on wide screens
// Used by gl-gate.mjs (blocking in every deploy) and scripts/test-menu-fit.mjs (local). On a live site:
//   node scripts/design/menu-fit.mjs https://gullylabs.xyz
export const FIT_SIZES = [[1440, 860], [1366, 768], [1280, 720]]
export const FIT_PHONES = [[768, 1024], [390, 844]]
export const MAX_ROWS = 8

/** In the page: how an open menu sits in the window. */
const measure = (page, sel) => page.evaluate((sel) => {
  const box = document.querySelector(sel), r = box.getBoundingClientRect(), cs = getComputedStyle(box)
  const rows = [...box.querySelectorAll('a,button,[data-reach]')].filter((e) => !e.closest('[hidden]') && e.getBoundingClientRect().height > 0)
  const clip = (e) => { let t = 0, b = innerHeight; for (let p = e.parentElement; p; p = p.parentElement) { const o = getComputedStyle(p).overflowY; if (o === 'auto' || o === 'scroll' || o === 'hidden') { const q = p.getBoundingClientRect(); if (p !== document.documentElement && p !== document.body) { t = Math.max(t, q.top); b = Math.min(b, q.bottom) } } if (p === box) break } return [t, b] }
  const name = (e) => e.textContent.trim().replace(/\s+/g, ' ').slice(0, 24)
  const whole = (e) => { const q = e.getBoundingClientRect(), [t, b] = clip(e); return q.top >= t - 1 && q.bottom <= b + 1 && q.left >= -1 && q.right <= innerWidth + 1 }
  const cut = rows.filter((e) => !whole(e)).map(name)
  const lost = rows.filter((e) => { e.scrollIntoView({ block: 'nearest' }); return !whole(e) }).map(name)
  for (const s of [box, ...box.querySelectorAll('*')]) if (s.scrollTop) s.scrollTop = 0
  const cols = {}
  for (const e of box.querySelectorAll('.gn-rows > *')) { const x = Math.round(e.getBoundingClientRect().left); cols[x] = (cols[x] ?? 0) + 1 }
  return {
    open: cs.visibility === 'visible' && cs.opacity === '1' && r.height > 0, inside: r.top >= -0.5 && r.bottom <= innerHeight + 0.5 && r.left >= -0.5 && r.right <= innerWidth + 0.5,
    bottom: Math.round(r.bottom), vh: innerHeight, search: !!box.querySelector('input[type=search]'), n: box.querySelectorAll('.gn-rows').length ? box.querySelectorAll('.gn-rows > *').length : rows.length, cut, lost, cols: Object.values(cols),
  }
}, sel)

function judge(bad, at, m) {
  if (!m.open) return bad(at, 'does not open')
  if (!m.inside) bad(at, `leaves the window (bottom ${m.bottom} of ${m.vh})`)
  if (m.lost.length) bad(at, `${m.lost.length} rows can never be seen whole: ${m.lost.slice(0, 4).join(', ')}`)
  if (m.sheet) return
  if (m.cut.length) bad(at, `${m.cut.length} rows are cut off: ${m.cut.slice(0, 4).join(', ')}`)
  if (m.search) return // All lists every product and page
  if (m.n > MAX_ROWS) bad(at, `${m.n} rows, the limit is ${MAX_ROWS}`)
  if (new Set(m.cols).size > 1) bad(at, `columns of ${m.cols.join(' and ')} rows leave a hole`)
}

export async function menuFit(browser, base, { home = '/', shots = null, wide = FIT_SIZES, phones = FIT_PHONES } = {}) {
  const findings = []
  const bad = (at, note) => findings.push({ at: `home ${at}`, rule: 'menu-fit', note })
  const visit = async (opts) => {
    const ctx = await browser.newContext({ reducedMotion: 'reduce', ...opts })
    const page = await ctx.newPage()
    await page.goto(base + home, { waitUntil: 'load', timeout: 45_000 })
    await page.waitForSelector('header [data-menu], header [data-burger]', { state: 'attached', timeout: 20_000 })
    await page.waitForTimeout(500)
    return { ctx, page }
  }
  const settled = async (page, sel) => { let m = await measure(page, sel); for (let i = 0; !m.open && i < 20; i++) { await page.waitForTimeout(60); m = await measure(page, sel) } return m }
  for (const [w, h] of wide) for (const by of ['mouse', 'keyboard', 'touch']) {
    const { ctx, page } = await visit({ viewport: { width: w, height: h }, hasTouch: by === 'touch' })
    try {
      const menus = await page.$$eval('header [data-menu]', (bs) => bs.filter((b) => b.getBoundingClientRect().width > 0).map((b) => [b.dataset.menu, b.textContent.trim()]))
      if (!menus.length) bad(`${w}x${h}`, 'no header menus')
      for (const [id, name] of menus) {
        const btn = page.locator(`header [data-menu="${id}"]`)
        if (by === 'mouse') await btn.click()
        else if (by === 'touch') await btn.tap()
        else { await btn.focus(); await page.keyboard.press('Enter') }
        judge(bad, `${w}x${h} ${by} ${name}`, await settled(page, `#${id}`))
        if (shots && by === 'mouse') await page.screenshot({ path: `${shots}/fit-${name.toLowerCase()}-${w}x${h}.png` })
        await page.keyboard.press('Escape'); await page.waitForTimeout(60)
      }
      if (by === 'mouse') {
        const seen = await page.$$eval('header a', (as) => as.filter((a) => a.getBoundingClientRect().width > 0 && !a.closest('.menu')).map((a) => a.textContent.trim()))
        for (const t of ['Sign in', 'Create account']) if (!seen.includes(t)) bad(`${w}x${h}`, `the header has no "${t}"`)
      }
    } catch (e) { bad(`${w}x${h} ${by}`, `check stopped: ${String(e.message ?? e).split('\n')[0].slice(0, 160)}`) }
    await ctx.close()
  }
  for (const [w, h] of phones) for (const by of ['touch', 'keyboard']) {
    const at = `${w}x${h} ${by} menu`
    const { ctx, page } = await visit({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true })
    try {
      const burger = page.locator('[data-burger]')
      if (by === 'touch') await burger.tap()
      else { await burger.focus(); await page.keyboard.press('Enter') }
      const m = await settled(page, '#drawer')
      judge(bad, at, { ...m, sheet: true })
      const s = await page.evaluate(() => {
        const d = document.getElementById('drawer'), on = (e) => e.getBoundingClientRect().height > 0
        const first = [...d.querySelectorAll('a,button')].filter(on)
        return { first: first.slice(0, 2).map((e) => e.textContent.trim()), groups: [...d.querySelectorAll('[aria-expanded]')].filter(on).length, open: first.filter((e) => e.closest('.gn-body')).length }
      })
      if (s.first.join('|') !== 'Create account|Sign in') bad(at, `starts with "${s.first.join('", "')}", not Create account and Sign in`)
      if (!s.groups || s.open) bad(at, 'is one long list: its groups do not start closed')
      if (shots && by === 'touch') await page.screenshot({ path: `${shots}/fit-phone-${w}.png` })
      for (let i = 0; i < s.groups; i++) {
        const b = page.locator('#drawer [aria-expanded]').nth(i)
        if (by === 'touch') await b.tap()
        else { await b.focus(); await page.keyboard.press('Enter') }
        await page.waitForTimeout(60)
        const g = await measure(page, '#drawer'), name = (await b.textContent()).trim()
        if (g.lost.length) bad(`${at} ${name}`, `${g.lost.length} rows can never be seen whole: ${g.lost.slice(0, 3).join(', ')}`)
        if ((await b.getAttribute('aria-expanded')) !== 'true') bad(`${at} ${name}`, 'does not open')
      }
    } catch (e) { bad(at, `check stopped: ${String(e.message ?? e).split('\n')[0].slice(0, 160)}`) }
    await ctx.close()
  }
  return findings
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('design/menu-fit.mjs')) {
  const { launch } = await import('./launch.mjs')
  const browser = await launch()
  const f = await menuFit(browser, process.argv[2] ?? 'https://gullylabs.xyz', { shots: process.argv[3] ?? null })
  await browser.close()
  for (const x of f) console.log(`FAIL ${x.at}: ${x.note}`)
  console.log(f.length ? `MENU FIT: FAIL ${f.length}` : 'MENU FIT: PASS')
  process.exit(f.length ? 1 : 0)
}

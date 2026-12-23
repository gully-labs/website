// gullylabs.xyz navigation check (owner report 2026-12-18: "gullylabs navigation is broken"). Real Chromium, real mouse,
// keyboard and touch. Run by gl-gate.mjs in every deploy (blocking, screen key `home`) and by scripts/test-corp-nav.mjs
// on a local server. What it pins:
//   hover-click  a header menu opened by hover stays open when its button is clicked (it used to close)
//   on top       an open menu is above the page: every row is the top element at its place and takes the click (the
//                fixed stage drew <main> over the menus, so no row could be clicked)
//   fits         every menu, open, ends inside the window at 1280x720 .. 1920x1080 and at 125 % zoom; every row reachable
//   dead-link    no link with href "#" (or none); every product once in the menu and once in the phone drawer, with its mark
//   keyboard     Enter opens, arrows walk the rows, Escape closes and gives the focus back; a closed menu takes no focus
//   stats        each Live figures row shows its figure (in view, ringed) and closes the menu, on the stage and on phones
//   phone        the Menu button opens the sheet (account actions, search, collapsed groups), 44 px rows, X + Open app + theme,
//                closes on a choice or Escape
// Since 2026-12-21 the header is the shared site navigation (server/site-nav.mjs): Products, Build, Tools, Company, Help and the
// All panel (every product and page, with search). Products are listed once in All and once in the phone sheet; the
// size limits of the menus are in scripts/test-menu-limits.mjs.
//   touch        a tap opens a header menu and it stays open (no hover on touch screens)
//   pages        (live only) /projects, /about, /services, /downloads: no "#" links, no link to a home section that is gone

/** The owner's screens, then the same screens at 125 % browser zoom (CSS px = px / 1.25). */
export const NAV_SIZES = [[1280, 720], [1366, 768], [1440, 900], [1536, 864], [1920, 1080]]
const ZOOMED = NAV_SIZES.map(([w, h]) => [Math.round(w / 1.25), Math.round(h / 1.25), 1.25])
export const NAV_PAGES = ['/projects', '/about', '/services', '/downloads']

const READY = 'header [data-menu], header [data-burger]'
const read = (page, id) => page.evaluate((id) => {
  const b = document.querySelector(`[data-menu="${id}"]`), m = document.getElementById(id)
  const cs = getComputedStyle(m), r = m.getBoundingClientRect()
  return { open: b.getAttribute('aria-expanded') === 'true' && cs.opacity === '1' && cs.pointerEvents !== 'none' && cs.visibility === 'visible', expanded: b.getAttribute('aria-expanded'), top: r.top, bottom: r.bottom, left: r.left, right: r.right, w: r.width, h: r.height, vw: document.documentElement.clientWidth, vh: innerHeight }
}, id)
/** Every row of an open menu can be brought inside the window (the menu scrolls inside itself when it has to) and is
 *  the top thing there: nothing of the page is drawn over it or takes its clicks. */
const unreachable = (page, id) => page.evaluate((id) => {
  const m = document.getElementById(id), out = []
  for (const el of m.querySelectorAll('a,button')) {
    if (el.closest('[hidden]')) continue
    el.scrollIntoView({ block: 'nearest' })
    const r = el.getBoundingClientRect(), box = m.getBoundingClientRect()
    if (r.top < Math.max(0, box.top) - 1 || r.bottom > Math.min(innerHeight, box.bottom) + 1 || r.left < -1 || r.right > innerWidth + 1) out.push(el.textContent.trim().slice(0, 24))
    else { const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); if (!el.contains(top)) out.push(`${el.textContent.trim().slice(0, 16)} (under ${top?.tagName.toLowerCase()}${top?.className && typeof top.className === 'string' ? '.' + top.className.split(' ')[0] : ''})`) }
  }
  m.scrollTop = 0
  return out
}, id)
const settle = (page) => page.waitForTimeout(260)
/** The menu's state. With `want`, waits up to 1.5 s for it to be open (or closed): a busy machine can take longer than
 *  the 160 ms fade, and a slow fade is not a broken menu. */
async function state(page, id, want) {
  let s = await read(page, id)
  for (let i = 0; want !== undefined && s.open !== want && i < 25; i++) { await page.waitForTimeout(60); s = await read(page, id) }
  return s
}

export async function navCheck(browser, base, { home = '/', pages = false, shots = null } = {}) {
  const findings = []
  const bad = (at, note) => findings.push({ at: `home ${at}`, rule: 'nav', note })
  const open = async (ctx) => { const page = await ctx.newPage(); await page.goto(base + home, { waitUntil: 'load', timeout: 45_000 }); await page.waitForSelector(READY, { state: 'attached', timeout: 20_000 }); await page.waitForTimeout(600); return page }

  /* ---- desktop: hover then click, fit, close rules, at every size */
  let homeIds = []
  for (const [w, h, dpr = 1] of [...NAV_SIZES, ...ZOOMED]) {
    const at = `${w}x${h}${dpr > 1 ? '@125%' : ''}`
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dpr, reducedMotion: 'reduce' })
    try {
      const page = await open(ctx)
      const ids = await page.$$eval('[data-menu]', (bs) => bs.filter((b) => b.getBoundingClientRect().width > 0).map((b) => b.dataset.menu))
      if (ids.length !== 6) bad(at, `header shows ${ids.length} menus, expected Products, Build, Tools, Company, Help and All`)
      for (const id of ids) {
        const btn = page.locator(`[data-menu="${id}"]`)
        const name = (await btn.innerText()).trim()
        await page.mouse.move(2, h - 2)
        await btn.hover(); await settle(page)
        if (!(await state(page, id, true)).open) bad(at, `${name}: hover does not open the menu`)
        await btn.click(); await settle(page)
        let s = await state(page, id, true)
        if (!s.open) bad(at, `${name}: hover then click leaves the menu closed (aria-expanded ${s.expanded})`)
        else {
          if (s.bottom > s.vh + 0.5 || s.top < 0 || s.right > s.vw + 0.5 || s.left < 0) bad(at, `${name}: the open menu leaves the window (${Math.round(s.w)}x${Math.round(s.h)}, bottom ${Math.round(s.bottom)} of ${s.vh}, right ${Math.round(s.right)} of ${s.vw})`)
          const lost = await unreachable(page, id)
          if (lost.length) bad(at, `${name}: ${lost.length} rows cannot be reached or are covered by the page: ${lost.slice(0, 4).join(', ')}`)
          if (shots && dpr === 1) await page.screenshot({ path: `${shots}/menu-${id}-${w}x${h}.png` }).catch(() => {})
        }
        // the pointer leaving a clicked (pinned) menu does not close it; a click outside does
        await page.mouse.move(2, h - 2); await settle(page)
        if (s.open && !(await state(page, id)).open) bad(at, `${name}: a clicked menu closes when the pointer leaves`)
        await page.mouse.click(2, h - 2); await settle(page)
        if ((await state(page, id, false)).open) bad(at, `${name}: a click outside does not close the menu`)
        // click, click = open, closed
        await btn.click(); await settle(page); await page.mouse.move(2, h - 2)
        await btn.click(); await settle(page)
        if ((await state(page, id, false)).open) bad(at, `${name}: a second click does not close the menu`)
        await page.mouse.move(2, h - 2); await settle(page)
      }
      if (ids.length > 1) {
        await page.locator(`[data-menu="${ids[0]}"]`).click(); await settle(page)
        await page.locator(`[data-menu="${ids[1]}"]`).click(); await settle(page)
        if ((await state(page, ids[0], false)).open || !(await state(page, ids[1], true)).open) bad(at, 'opening a second menu does not close the first')
        await page.keyboard.press('Escape'); await settle(page)
      }
      if (w === 1536 && dpr === 1) {
        homeIds = await page.$$eval('[id]', (els) => els.map((e) => e.id))
        await desktopOnce(page, at, ids)
      }
    } catch (e) { bad(at, `check stopped: ${String(e.message ?? e).split('\n')[0].slice(0, 180)}`) }
    await ctx.close()
  }

  async function desktopOnce(page, at, ids) {
    // dead links, products once each with a mark, an icon on every row and group heading
    const dom = await page.evaluate(() => {
      const doc = JSON.parse(document.getElementById('labs-boot')?.textContent || 'null')
      const rows = (root) => [...root.querySelectorAll('a,button')].map((el) => ({ t: ([...el.children].find((c) => c.tagName === 'SPAN' && !c.classList.contains('ib') && !c.classList.contains('chip'))?.firstChild?.textContent ?? el.textContent).trim(), icon: !!el.querySelector('img,svg'), img: [...el.querySelectorAll('img')].every((i) => i.complete && i.naturalWidth > 0) }))
      return {
        products: doc ? doc.products.map((p) => p.name) : null,
        dead: [...document.querySelectorAll('a')].filter((a) => !a.getAttribute('href') || a.getAttribute('href') === '#').map((a) => a.textContent.trim().slice(0, 30)),
        menu: rows(document.querySelector('.menu.gn-panel .gn-cols')), drawer: rows(document.querySelector('#drawer .gn-sheet-in')).filter((r) => r.t !== 'Ask Zayden' || r.icon),
        other: [...document.querySelectorAll('.menu a,.menu button')].filter((el) => !el.closest('.gn-none')).map((el) => ({ t: el.textContent.trim().slice(0, 20), icon: !!el.querySelector('img,svg') })),
        heads: [...document.querySelectorAll('.menu.gn-panel h4, #drawer h3')].filter((h) => !h.querySelector('svg')).map((h) => h.textContent.trim()),
        focusable: [...document.querySelectorAll('.menu:not(.open) a,.menu:not(.open) button')].filter((el) => getComputedStyle(el).visibility !== 'hidden').length,
      }
    })
    if (dom.dead.length) bad(at, `${dom.dead.length} dead links (href "#" or none): ${dom.dead.slice(0, 5).join(', ')}`)
    for (const [where, rows] of [['All panel', dom.menu], ['phone sheet', dom.drawer]]) {
      for (const n of dom.products ?? []) { const c = rows.filter((r) => r.t === n).length; if (c !== 1) bad(at, `${where}: ${n} is listed ${c} times, expected once`) }
      const bare = rows.filter((r) => !r.icon || !r.img).map((r) => r.t)
      if (bare.length) bad(at, `${where}: rows without a loaded mark or icon: ${bare.slice(0, 5).join(', ')}`)
    }
    const bare = dom.other.filter((r) => !r.icon).map((r) => r.t)
    if (bare.length) bad(at, `menu rows without an icon: ${bare.join(', ')}`)
    if (dom.heads.length) bad(at, `group headings without an icon: ${dom.heads.join(', ')}`)
    if (dom.focusable) bad(at, `${dom.focusable} rows of closed menus can still take keyboard focus`)

    // keyboard: Enter opens, arrows walk, End, Escape closes and returns the focus
    const where = () => page.evaluate(() => { const a = document.activeElement; return { menu: a?.closest('.menu')?.id ?? null, btn: a?.dataset?.menu ?? null, i: a?.closest('.menu') ? [...a.closest('.menu').querySelectorAll('a,button')].indexOf(a) : -1, n: a?.closest('.menu')?.querySelectorAll('a,button').length ?? 0 } })
    await page.locator(`[data-menu="${ids[0]}"]`).focus()
    await page.keyboard.press('Enter'); await settle(page)
    if (!(await state(page, ids[0], true)).open) bad(at, 'keyboard: Enter does not open the menu')
    await page.keyboard.press('ArrowDown'); let f = await where()
    if (f.menu !== ids[0] || f.i !== 0) bad(at, `keyboard: Arrow Down does not move to the first row (focus ${JSON.stringify(f)})`)
    await page.keyboard.press('ArrowDown'); f = await where()
    if (f.i !== 1) bad(at, 'keyboard: Arrow Down does not move to the next row')
    await page.keyboard.press('End'); f = await where()
    if (f.i !== f.n - 1) bad(at, 'keyboard: End does not move to the last row')
    await page.keyboard.press('ArrowUp'); f = await where()
    if (f.i !== f.n - 2) bad(at, 'keyboard: Arrow Up does not move to the row above')
    await page.keyboard.press('Escape'); await settle(page); f = await where()
    if ((await state(page, ids[0], false)).open || f.btn !== ids[0]) bad(at, 'keyboard: Escape does not close the menu and give the focus back to its button')
    await page.keyboard.press('ArrowRight'); f = await where()
    if (f.btn !== ids[1]) bad(at, 'keyboard: Arrow Right does not move to the next menu button')
    await page.keyboard.press('Space'); await settle(page)
    if (!(await state(page, ids[1], true)).open) bad(at, 'keyboard: Space does not open the menu')
    await page.keyboard.press('Escape'); await settle(page)

    // Stats rows: each one shows its figure, ringed, and closes the menu
    const stats = await page.$$eval('.menu [data-goto]', (els) => els.map((e) => [e.closest('.menu').id, e.dataset.goto, e.textContent.trim().slice(0, 20)]))
    if (!stats.length) bad(at, 'the All panel has no Live figures rows')
    for (const [mid, key, label] of stats) {
      await page.locator(`[data-menu="${mid}"]`).click(); await settle(page)
      await page.locator(`#${mid} [data-goto="${key}"]`).click(); await page.waitForTimeout(450)
      const r = await page.evaluate((key) => { const t = document.getElementById(key); if (!t) return null; const b = t.getBoundingClientRect(); return { in: b.top >= 0 && b.bottom <= innerHeight && b.width > 0, ring: t.classList.contains('flash') && getComputedStyle(t).animationName !== 'none' } }, key)
      if (!r) bad(at, `Stats > ${label}: nothing on the page to show (#${key})`)
      else if (!r.in || !r.ring) bad(at, `Stats > ${label}: the figure is not ${r.in ? 'ringed' : 'in view'} after the click`)
      if ((await state(page, mid, false)).open) bad(at, `Stats > ${label}: the menu stays open after the choice`)
      if (shots && key === stats[0][1]) await page.screenshot({ path: `${shots}/stats-goto-${key}.png` }).catch(() => {})
    }
  }

  /* ---- touch: a tap opens a header menu and it stays open (stacked layout wide enough to show the header menus) */
  {
    const at = '1024x1366 touch'
    const ctx = await browser.newContext({ viewport: { width: 1024, height: 1366 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' })
    try {
      const page = await open(ctx)
      const ids = await page.$$eval('[data-menu]', (bs) => bs.filter((b) => b.getBoundingClientRect().width > 0).map((b) => b.dataset.menu))
      if (!ids.length) bad(at, 'no header menus on a 1024 px wide touch screen')
      for (const id of ids) {
        await page.locator(`[data-menu="${id}"]`).tap(); await settle(page)
        const s = await state(page, id, true)
        if (!s.open) bad(at, `${id}: a tap does not open the menu`)
        else if (s.bottom > s.vh + 0.5 || s.right > s.vw + 0.5 || s.left < 0) bad(at, `${id}: the open menu leaves the window`)
        const lost = s.open ? await unreachable(page, id) : []
        if (lost.length) bad(at, `${id}: ${lost.length} rows cannot be reached`)
        await page.locator(`[data-menu="${id}"]`).tap(); await settle(page)
        if ((await state(page, id, false)).open) bad(at, `${id}: a second tap does not close the menu`)
      }
    } catch (e) { bad(at, `check stopped: ${String(e.message ?? e).split('\n')[0].slice(0, 180)}`) }
    await ctx.close()
  }

  /* ---- phone: the Menu button and its drawer */
  for (const [w, h] of [[390, 844], [768, 1024]]) {
    const at = `${w}x${h} phone`
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' })
    try {
      const page = await open(ctx)
      const dr = () => page.evaluate(() => { const d = document.getElementById('drawer'), b = document.querySelector('[data-burger]'), cs = getComputedStyle(d), r = d.getBoundingClientRect(); return { open: b.getAttribute('aria-expanded') === 'true' && cs.opacity === '1' && cs.pointerEvents !== 'none' && cs.visibility === 'visible' && r.height > 200, burger: b.getBoundingClientRect().width } })
      const burger = page.locator('[data-burger]')
      if (!(await dr()).burger) { bad(at, 'no Menu button'); await ctx.close(); continue }
      if ((await page.$$eval('.nav>li>button', (bs) => bs.filter((b) => b.getBoundingClientRect().width > 0).length)) > 0) bad(at, 'header menus and the Menu button show together')
      await burger.tap(); await settle(page)
      if (!(await dr()).open) bad(at, 'a tap on Menu does not open the drawer')
      if (shots) await page.screenshot({ path: `${shots}/drawer-${w}x${h}.png` }).catch(() => {})
      const d = await page.evaluate(() => {
        const el = document.getElementById('drawer')
        const rows = [...el.querySelectorAll('a,button')].filter((r) => !r.closest('.gn-none'))
        const collapsed = rows.filter((r) => r.closest('.gn-body')).filter((r) => r.getBoundingClientRect().height > 0).length
        // every group open, to measure its rows; then closed again, as the visitor finds it
        const bodies = [...el.querySelectorAll('.gn-body')]
        bodies.forEach((b) => { b.hidden = false })
        const small = rows.filter((r) => { const b = r.getBoundingClientRect(); return b.height < 43.5 || b.width < 44 }).map((r) => r.textContent.trim().slice(0, 20))
        bodies.forEach((b) => { b.hidden = true })
        return {
          small, collapsed, search: !!el.querySelector('.gn-find input[type=search]'),
          x: rows.some((r) => /x\.com\/Gully_Labs/.test(r.href || '')), app: rows.some((r) => /^https:\/\/app\.gullylabs\.xyz\/?$/.test(r.href || '')),
          theme: (() => { const t = document.querySelector('[data-gn-theme], [data-theme-toggle]')?.getBoundingClientRect(); return !!t && t.width >= 44 && t.height >= 44 })(),
          sideways: document.documentElement.scrollWidth > innerWidth + 1 || el.scrollWidth > el.clientWidth + 1,
          stats: rows.filter((r) => r.dataset.goto).map((r) => r.dataset.goto),
        }
      })
      if (d.small.length) bad(at, `drawer rows under 44 px: ${d.small.slice(0, 5).join(', ')}`)
      if (d.collapsed) bad(at, `${d.collapsed} rows show before a group is opened: the sheet opens with its groups collapsed`)
      if (!d.search) bad(at, 'the sheet has no search field')
      const openGroup = async (sel) => { const id = await page.evaluate((sel) => document.querySelector(sel)?.closest('.gn-body')?.id ?? null, sel); if (id && (await page.evaluate((id) => document.getElementById(id).hidden, id))) { await page.locator(`[aria-controls="${id}"]`).tap(); await settle(page) } }
      if (!d.x) bad(at, 'the drawer has no Follow on X')
      if (!d.app) bad(at, 'the drawer has no Open app row')
      if (!d.theme) bad(at, 'no 44 px theme button on the phone header')
      if (d.sideways) bad(at, 'the open drawer scrolls sideways')
      if (!d.stats.length) bad(at, 'the sheet has no Live figures rows')
      // a Stats row: the drawer closes and the figure is in view, ringed
      for (const key of d.stats) {
        if (!(await dr()).open) { await burger.tap(); await settle(page) }
        await openGroup(`#drawer [data-goto="${key}"]`)
        await page.locator(`#drawer [data-goto="${key}"]`).tap(); await page.waitForTimeout(700)
        const r = await page.evaluate((key) => { const t = document.getElementById(key); if (!t) return null; const b = t.getBoundingClientRect(); return { in: b.top >= 60 && b.bottom <= innerHeight + 1 && b.width > 0, ring: t.classList.contains('flash') } }, key)
        if ((await dr()).open) bad(at, `Stats > ${key}: the drawer stays open over the page`)
        if (!r) bad(at, `Stats > ${key}: nothing on the page to show`)
        else if (!r.in || !r.ring) bad(at, `Stats > ${key}: the figure is not ${r.in ? 'ringed' : 'in view below the header'}`)
      }
      // a product link: opens its site in a new tab and the drawer closes behind it
      await ctx.route(/^https:\/\/(?!gullylabs\.xyz)/, (r) => (r.request().isNavigationRequest() ? r.fulfill({ status: 200, contentType: 'text/html', body: '<title>ok</title>' }) : r.fallback()))
      if (!(await dr()).open) { await burger.tap(); await settle(page) }
      await openGroup('#drawer .gn-body a[target=_blank]')
      const link = page.locator('#drawer .gn-body a[target=_blank]').first()
      const [pop] = await Promise.all([ctx.waitForEvent('page', { timeout: 8000 }).catch(() => null), link.tap()])
      await pop?.close().catch(() => {})
      await settle(page)
      if (!pop) bad(at, 'a product row in the drawer opens nothing')
      if ((await dr()).open) bad(at, 'the drawer stays open after a product is chosen')
      // Escape closes and gives the focus back to Menu
      await burger.tap(); await settle(page)
      await page.keyboard.press('Escape'); await settle(page)
      if ((await dr()).open || !(await page.evaluate(() => document.activeElement?.hasAttribute('data-burger')))) bad(at, 'Escape does not close the drawer and give the focus back to Menu')
      // theme: Dark -> Light on a tap
      const t0 = await page.evaluate(() => document.documentElement.dataset.theme)
      await page.locator('[data-gn-theme], [data-theme-toggle]').first().tap(); await page.waitForTimeout(100)
      if ((await page.evaluate(() => document.documentElement.dataset.theme)) === t0) bad(at, 'the theme button does nothing')
    } catch (e) { bad(at, `check stopped: ${String(e.message ?? e).split('\n')[0].slice(0, 180)}`) }
    await ctx.close()
  }

  /* ---- the other pages (live): no "#" links, no link to a home section that no longer exists */
  if (pages) {
    for (const [w, h] of [[1536, 864], [390, 844]]) {
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: w < 500, isMobile: w < 500, reducedMotion: 'reduce' })
      for (const p of NAV_PAGES) {
        const at = `${p} ${w}`
        try {
          const page = await ctx.newPage()
          await page.goto(base + p, { waitUntil: 'load', timeout: 45_000 }); await page.waitForTimeout(1500)
          const r = await page.evaluate(() => ({
            dead: [...document.querySelectorAll('a')].filter((a) => a.getAttribute('href') === '#' || a.getAttribute('href') === '').map((a) => a.textContent.trim().slice(0, 30) || a.getAttribute('aria-label')),
            homeAnchors: [...new Set([...document.querySelectorAll('a[href^="/#"]')].map((a) => a.getAttribute('href').slice(2)))],
            header: document.querySelectorAll('header a[href]').length,
          }))
          if (r.dead.length) bad(at, `${r.dead.length} dead links (href "#"): ${r.dead.slice(0, 5).join(', ')}`)
          const gone = r.homeAnchors.filter((id) => id && !homeIds.includes(id))
          if (gone.length) bad(at, `links to home sections that are gone: ${gone.map((g) => '/#' + g).join(', ')}`)
          if (!r.header) bad(at, 'the header has no links')
          await page.close()
        } catch (e) { bad(at, `check stopped: ${String(e.message ?? e).split('\n')[0].slice(0, 180)}`) }
      }
      await ctx.close()
    }
  }
  return findings
}

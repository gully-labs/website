// gullylabs.xyz reach gate (owner 2026-12-14 and 2026-12-20, "nothing buried"): every place in scripts/design/reach.json and
// every product of the home page document is one click from the home page, in the desktop header (1440x900: its menus
// and header buttons) AND in the phone menu (390x844: the drawer and the phone header buttons). A place marked soon may
// be a "Soon" row (data-reach=<id>, a .chip.soon, no link) while its host is planned in the registry; a Soon row that
// is a link, or a link that points nowhere, fails. Blocking in the gully-web deploy (gully-ops deploy-gully-web-v2.sh,
// through scripts/design/reach-gate.mjs) and in the repo (scripts/test-reach.mjs). Removing a place needs the owner.
import fs from 'node:fs'

const LIST = JSON.parse(fs.readFileSync(new URL('./reach.json', import.meta.url), 'utf8'))
export const REACH = LIST.required
export const FILES = LIST.files
/** Every file of reach.json answers 200 with its own image type (the team email signature loads them). */
export async function filesCheck(base, files = FILES, fetchImpl = fetch) {
  const out = []
  for (const f of files) {
    const r = await fetchImpl(base + f.path, { signal: AbortSignal.timeout(20_000) }).catch((e) => ({ status: 0, headers: new Headers(), why: e.message }))
    const type = String(r.headers.get('content-type') ?? '').split(';')[0]
    if (r.status !== 200 || type !== f.type) out.push({ at: `file ${f.path}`, rule: 'reach', note: `answers ${r.status || r.why} ${type || 'no type'}, not 200 ${f.type}` })
  }
  return out
}
export const SITE = 'https://gullylabs.xyz'
export const VIEWS = { desktop: [1440, 900, false], phone: [390, 844, true] }

/** Runs in the page: the one-click places of one view. Relative links are read as gullylabs.xyz links. */
export function collectInPage(phone) {
  const abs = (h) => (h && h.startsWith('/') ? `https://gullylabs.xyz${h}` : h)
  const shown = (el) => { const r = el.getBoundingClientRect(), cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden' }
  const spotOf = (el) => {
    const grp = el.closest('.grp')?.querySelector('h3,h4')?.textContent.trim()
    if (el.closest('#drawer')) return `Menu${grp ? ` > ${grp}` : el.closest('.cta') ? ' > buttons' : ''}`
    const m = el.closest('.menu')
    if (m) return `${m.getAttribute('aria-label')}${grp ? ` > ${grp}` : ''}`
    return 'header'
  }
  const roots = []
  const nav = document.querySelector('header .nav')
  if (!phone && nav && shown(nav)) roots.push(...nav.querySelectorAll('.menu'))
  if (phone) { const d = document.getElementById('drawer'); if (d) roots.push(d) }
  const acts = [...document.querySelectorAll('header .acts a[href]')].filter(shown)
  const rows = []
  for (const root of roots) {
    for (const a of root.querySelectorAll('a[href]')) rows.push({ href: abs(a.getAttribute('href')), reach: a.dataset.reach ?? null, text: a.textContent.trim().replace(/\s+/g, ' ').slice(0, 60), spot: spotOf(a), link: true })
    for (const el of root.querySelectorAll('[data-reach]:not(a)')) rows.push({ href: null, reach: el.dataset.reach, text: el.textContent.trim().replace(/\s+/g, ' ').slice(0, 60), spot: spotOf(el), link: false, soon: !!el.querySelector('.chip.soon'), clickable: el.matches('button,[href],[onclick],[tabindex]') })
    for (const b of root.querySelectorAll('button[data-pick]')) rows.push({ href: null, pick: b.dataset.pick, text: b.textContent.trim().replace(/\s+/g, ' ').slice(0, 60), spot: spotOf(b), link: false })
  }
  for (const a of acts) rows.push({ href: abs(a.getAttribute('href')), reach: null, text: (a.getAttribute('aria-label') || a.textContent).trim().slice(0, 60), spot: 'header', link: true })
  const page = [...document.querySelectorAll('a[href]')].map((a) => abs(a.getAttribute('href')))
  let doc = null
  try { doc = JSON.parse(document.getElementById('labs-boot')?.textContent || 'null') } catch {}
  const products = (doc?.products ?? []).map((p) => ({ id: p.id, name: p.name }))
  return { rows, page, products }
}

/** Pure: findings and the audit table from what each view shows. */
export function judge(required, views) {
  const findings = [], table = []
  for (const r of required) {
    const re = new RegExp(r.href)
    const where = {}
    for (const [view, v] of Object.entries(views)) {
      if (r.in === 'page') { where[view] = v.page.some((h) => re.test(h)) ? 'on the page (footer)' : null; continue }
      const link = v.rows.find((x) => x.link && re.test(x.href ?? ''))
      const soonRow = v.rows.find((x) => !x.link && x.reach === r.id)
      if (link) where[view] = link.spot
      else if (soonRow && r.soon && soonRow.soon && !soonRow.clickable) where[view] = `${soonRow.spot} (Soon, no link)`
      else if (soonRow) { where[view] = null; findings.push({ at: `reach ${view}`, rule: 'reach', note: `${r.name}: a row without a working link${r.soon ? ' that is not a plain Soon row' : ''} (only a link to ${r.href} counts)` }) ; continue }
      else where[view] = null
      if (!where[view]) findings.push({ at: `reach ${view}`, rule: 'reach', note: `${r.name} (${r.id}) is not one click from the home page ${view === 'phone' ? 'phone menu' : 'header menus'}` })
    }
    table.push({ id: r.id, name: r.name, ...where })
  }
  // every product of the page document, in the Products menu (desktop) and the drawer (phone)
  const any = Object.values(views)[0]
  for (const p of any?.products ?? []) {
    const where = {}
    for (const [view, v] of Object.entries(views)) {
      const hit = v.rows.find((x) => x.pick === p.id || (x.spot.startsWith(view === 'phone' ? 'Menu' : 'Products') && x.text.startsWith(p.name)))
      where[view] = hit ? hit.spot : null
      if (!hit) findings.push({ at: `reach ${view}`, rule: 'reach', note: `product ${p.name} is not in the ${view === 'phone' ? 'phone menu' : 'Products menu'}` })
    }
    table.push({ id: p.id, name: p.name, ...where })
  }
  if (!any?.products?.length) findings.push({ at: 'reach', rule: 'reach', note: 'the home page carries no product list (labs-boot): the products cannot be checked' })
  return { findings, table }
}

/** Opens the home page at each view and judges it. */
export async function reachCheck(browser, base, { home = '/', required = REACH } = {}) {
  const views = {}, findings = []
  for (const [view, [w, h, phone]] of Object.entries(VIEWS)) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: phone, isMobile: phone, reducedMotion: 'reduce' })
    try {
      const page = await ctx.newPage()
      await page.goto(base + home, { waitUntil: 'load', timeout: 45_000 })
      await page.waitForSelector('header [data-menu], header [data-burger]', { state: 'attached', timeout: 20_000 })
      await page.waitForTimeout(600)
      views[view] = await page.evaluate(collectInPage, phone)
    } catch (e) {
      findings.push({ at: `reach ${view}`, rule: 'reach', note: `check stopped: ${String(e.message ?? e).split('\n')[0].slice(0, 180)}` })
      views[view] = { rows: [], page: [], products: [] }
    }
    await ctx.close()
  }
  const j = judge(required, views)
  return { findings: [...findings, ...j.findings], table: j.table }
}

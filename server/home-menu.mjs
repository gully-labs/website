// The Gully Labs site menu (owner 2026-12-20 "nothing buried"; 2026-12-21 "all menus are too big or too long"):
// server/data/home-menu.json resolved against its sources. One menu for every header (home, the server-drawn pages, the
// React pages): server/site-nav.mjs draws it. A registry host marked planned (verify.gullylabs.xyz until its DNS and
// site are up) becomes a "Soon" row with no link; once the registry drops `planned` it is a plain link. Footer rows
// take their label and href from server/data/footer.json; bot rows from the registry's Gully Labs bots. A row whose
// source is missing throws: the page never draws a guessed link (scripts/test-reach.mjs pins every case).
// The limits (items in the header, rows per menu, words per line) are data too: checkLimits() is the judge that
// scripts/test-menu-limits.mjs runs, so a menu that grows past them fails the build instead of shipping.
import fs from 'node:fs'
import { buildOn, menuWithBuild } from './build-switch.mjs'

const read = (f) => JSON.parse(fs.readFileSync(new URL(`./data/${f}`, import.meta.url), 'utf8'))
export const MAIL = 'team@gullylabs.xyz'

/** The product areas, in menu order (the home page's product filter uses the same ids). */
export const AREAS = [
  { id: 'trade', name: 'Trade', icon: 'arrow-left-right' },
  { id: 'pay', name: 'Pay', icon: 'credit-card' },
  { id: 'identity', name: 'Identity', icon: 'fingerprint-pattern' },
  { id: 'ai', name: 'AI', icon: 'sparkles' },
  { id: 'chain', name: 'Chain', icon: 'layers' },
  { id: 'data', name: 'Data', icon: 'radar' },
  { id: 'creators', name: 'Creators', icon: 'users' },
  { id: 'more', name: 'More', icon: 'boxes' },
]

const words = (s) => String(s ?? '').trim().split(/\s+/).filter(Boolean).length

/** Pure: the resolved groups from the three files (injectable for tests). */
export function resolveMenu(menu = read('home-menu.json'), registry = read('registry-products.json'), footer = read('footer.json')) {
  const hosts = registry.labs?.hosts ?? []
  const bots = registry.labs?.bots ?? []
  const row = (r) => {
    const base = { id: r.id, label: r.label, line: r.line, icon: r.icon, status: r.chip === 'soon' ? 'soon' : 'live', ...(r.mark ? { mark: r.mark } : {}) }
    if (r.host) {
      const h = hosts.find((x) => x.url === r.host)
      if (!h) throw new Error(`home-menu ${r.id}: ${r.host} is not a Gully Labs host in the registry`)
      return h.planned ? { ...base, href: null, status: 'soon', host: r.host } : { ...base, href: r.host + (r.path ?? ''), ext: true }
    }
    if (r.footer) {
      const [col, label] = r.footer.split('/')
      const f = footer.columns.find((c) => c.id === col)?.links.find((l) => l.label === label)
      if (!f) throw new Error(`home-menu ${r.id}: footer ${r.footer} not found`)
      return { ...base, label: r.label ?? f.label, href: f.href, ext: /^https?:/.test(f.href) }
    }
    if (r.bot) {
      const b = bots.find((x) => x.username === r.bot)
      if (!b) throw new Error(`home-menu ${r.id}: bot @${r.bot} is not a Gully Labs bot in the registry`)
      return { ...base, href: `https://t.me/${b.username}`, ext: true }
    }
    if (r.mail !== undefined) return { ...base, href: `mailto:${MAIL}${r.mail ? `?subject=${encodeURIComponent(r.mail)}` : ''}` }
    if (r.page) return { ...base, href: r.page }
    throw new Error(`home-menu ${r.id}: no source`)
  }
  return menu.groups.map((g) => ({ id: g.id, title: g.title, icon: g.icon, top: g.top !== false, areas: !!g.areas, rows: g.rows.map(row) }))
}

/** Pure: a product area as a menu row. Its line is the area's product names, cut to the word limit and to one line of
    the menu ("+2" = two more; the All panel names them all). */
export function areaRow(area, products, limit = 5, chars = 34) {
  const own = products.filter((p) => p.group === area.id), names = own.map((p) => p.name)
  let shown = own.length
  let line = names.join(', ')
  for (let keep = names.length - 1; (words(line) > limit || line.length > chars) && keep > 0; keep--) { shown = keep; line = `${names.slice(0, keep).join(', ')} +${names.length - keep}` }
  return { id: `area-${area.id}`, area: area.id, label: area.name, line, icon: area.icon, href: `/?area=${area.id}#products`, status: 'live', n: names.length, marks: own.slice(0, shown) }
}

/** Pure: the whole menu as the pages draw it. `products` = the product list (server/labs-stats.mjs PRODUCTS, or the
    board's products on the home page). top = the header menus; all = every group of the All panel and the phone sheet. */
export function siteMenu(products, groups = buildOn() ? BUILD_MENU : HOME_MENU, raw = RAW) {
  const areas = AREAS.filter((a) => products.some((p) => p.group === a.id))
  const top = groups.filter((g) => g.top).map((g) => (g.areas ? { ...g, rows: [...areas.map((a) => areaRow(a, products, raw.limits.words)), ...g.rows] } : g))
  const productGroups = areas.map((a) => ({ id: `p-${a.id}`, title: a.name, icon: a.icon, kind: 'products', rows: products.filter((p) => p.group === a.id) }))
  // the Products group's own rows (All projects) close the product part of the All panel; they are not a group of one
  const pages = groups.filter((g) => !g.areas).map((g) => ({ ...g, kind: 'pages' }))
  const productLinks = groups.filter((g) => g.areas).flatMap((g) => g.rows)
  const hosts = raw.registryHosts ?? read('registry-products.json').labs?.hosts ?? []
  const account = (a) => {
    const host = hosts.find((h) => h.url === a.host)
    if (!host || host.planned) throw new Error(`home-menu ${a.id}: ${a.host} is not an open Gully Labs host in the registry`)
    return { ...a, href: a.host + (a.path ?? '') }
  }
  return { limits: raw.limits, action: account(raw.account.signup), signin: account(raw.account.signin), top, all: [...productGroups, ...pages], productLinks }
}

/** Pure: every way a menu breaks the limits (empty = fine). The header shows the top menus plus the All panel. */
export function checkLimits(m) {
  const L = m.limits, out = []
  if (m.top.length + 1 > L.top) out.push(`the header has ${m.top.length + 1} items (the menus and All), the limit is ${L.top}`)
  if ([m.action].flat().filter(Boolean).length > L.actions) out.push(`the header has more than ${L.actions} action`)
  for (const g of m.top) {
    if (g.rows.length > L.rows) out.push(`${g.title}: ${g.rows.length} rows, the limit is ${L.rows}`)
    else if (g.rows.length % L.columns) out.push(`${g.title}: ${g.rows.length} rows leave a hole in ${L.columns} columns`)
    if (words(g.title) > 1) out.push(`${g.title}: a header item is one word`)
  }
  for (const g of m.all) if (g.rows.length > L.rows) out.push(`All > ${g.title}: ${g.rows.length} rows, the limit is ${L.rows}`)
  for (const g of [...m.top, ...m.all.filter((x) => x.kind === 'pages')]) for (const r of g.rows) {
    if (!r.label || words(r.label) > L.labelWords) out.push(`${g.title} > ${r.label ?? r.id}: a name of ${L.labelWords} words or fewer`)
    if (!r.line || words(r.line) > L.words) out.push(`${g.title} > ${r.label}: "${r.line}" is ${words(r.line)} words, the limit is ${L.words}`)
    if (!r.icon) out.push(`${g.title} > ${r.label}: no icon`)
  }
  return [...new Set(out)]
}

const RAW = read('home-menu.json')
export const MENU_LIMITS = RAW.limits
export const HOME_MENU = resolveMenu(RAW)
/** The same menu with "Build with us" on (BUILD_WITH_US, server/build-switch.mjs). */
export const BUILD_MENU = resolveMenu(menuWithBuild(RAW))

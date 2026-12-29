// The Gully Labs site navigation, drawn once for every header (owner 2026-12-21: "all menus are too big or too long,
// update navigation menus with a good UX"). The menu itself is data (server/data/home-menu.json through
// server/home-menu.mjs); this file turns it into markup, pure and with its icons inline, so the home page
// (server/home-v2.mjs), the server-drawn pages (server/landing.mjs pageTop) and the React pages (src/content/site-nav.json,
// written by scripts/build-site-nav.mjs) show the same menus. Styles: public/corp/gnav.css; behaviour: public/corp/gnav.js.
//   header   at most 6 items (Products, Build, Tools, Company, Help, All), Sign in and one action (Create account)
//   menu     at most 8 rows of icon + name + 5 words, two even columns, ends with a link to All
//   All      ONE panel with every product and page and a search field on top (Ctrl K)
//   phone    one full-screen sheet: Create account and Sign in, search, collapsed groups
// Markup contract of the reach and nav gates (scripts/design/reach-check.mjs, nav-check.mjs): header .nav .menu,
// [data-menu], [data-burger], #drawer, .grp h3|h4, [data-reach], .chip.soon, button[data-pick], [data-goto].
import fs from 'node:fs'
import { siteMenu } from './home-menu.mjs'
import { STATE_WORD } from './product-state.mjs'

const ICONS = JSON.parse(fs.readFileSync(new URL('./data/nav-icons.json', import.meta.url), 'utf8')).icons
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
/** One Lucide icon (16 px grid, the stroke of the kit): a reference to its drawing in the sprite, so a page carries
    each icon once however many rows show it. */
export function navIcon(n, cls = '') {
  if (!ICONS[n]) throw new Error(`site-nav: icon "${n}" is not in server/data/nav-icons.json (node scripts/build-nav-icons.mjs)`)
  return `<svg class="gi${cls ? ` ${cls}` : ''}" width="16" height="16" aria-hidden="true"><use href="#gi-${n}"/></svg>`
}
/** The drawings navIcon() points at: one hidden <svg> per page, before the header. */
export const NAV_SPRITE = `<svg class="gn-sprite" width="0" height="0" aria-hidden="true" focusable="false">${Object.entries(ICONS).map(([n, d]) => `<symbol id="gi-${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d.replace(/ \/>/g, '/>').replace(/> </g, '><')}</symbol>`).join('')}</svg>`
/** The X mark (the official glyph, one path, drawn in the text colour so it is right in both themes). */
const X_MARK = '<svg class="gi gx" viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true" focusable="false"><path d="M18.9 2H22l-6.8 7.8L23.2 22h-6.3l-4.9-6.4L6.4 22H3.3l7.3-8.3L2.9 2h6.4l4.4 5.9zm-1.1 18h1.7L7.3 3.9H5.5z"/></svg>'
/** The "Live figures" rows of the home page: the money rows only while the page shows that money (facts.mjs moneyRule). */
const CHAINS_ROW = ['chains', 'link', 'Live across chains', 'Which products run where']
const MONEY = [['volume', 'chart-line', 'Volume', 'Swaps and payments'], ['locked', 'lock', 'Value locked', 'Pools on mainnets'], ['fees', 'scale', 'Fees', 'What the products earn'], ['stack', 'activity', 'RouterHouse volume', 'Per day, 30 days']]
const WORD = { ...STATE_WORD, renaming: 'Renaming', paused: 'Paused', stale: 'Stale', error: 'Not answering', held: 'Not shown yet' }
const statusOf = (p) => (p.state === 'error' ? 'error' : p.state === 'stale' ? 'stale' : p.paused ? 'paused' : p.status)
const tone = (s) => (s === 'live' ? 'good' : s === 'error' || s === 'stale' || s === 'paused' ? 'warn' : 'soon')
const chip = (s, word) => `<span class="chip ${tone(s)}">${navIcon(s === 'soon' || s === 'launching' ? 'clock' : 'info')}${esc(word ?? WORD[s] ?? s)}</span>`

/**
 * The parts of a header. `products`: the product list (PRODUCTS, or the board's products on the home page).
 * home: the page has the live figures (adds the "Live figures" rows that scroll to them). Ctrl K opens the search on every page
 * and Ask Zayden is its last row while searching, whatever is typed (UX audit Dec 24, L33). marks: where the product marks are served.
 */
export function siteNav({ products, home = false, money = false, marks = '/corp/marks/' }) {
  const m = siteMenu(products)
  const STATS = money ? [...MONEY, CHAINS_ROW] : [CHAINS_ROW, ['live-now', 'circle-check', 'What is live now', 'Products and chains']]
  // the account pages open in this tab: a new tab would leave the visitor's own page behind them for nothing
  const link = (a, cls) => `<a class="${cls}" href="${esc(a.href)}" data-reach="${esc(a.id)}">${navIcon(a.icon)}<span class="lbl">${esc(a.label)}</span></a>`
  const accountLinks = (wide = '') => link(m.action, `gn-act${wide}`) + link(m.signin, `gn-in${wide}`)
  const kbd = '<kbd class="gn-kbd">Ctrl K</kbd>'

  /* ---- rows */
  const pageRow = (r, { compact = false, grp = '' } = {}) => {
    const ib = `<span class="ib">${r.mark === 'x' ? X_MARK : navIcon(r.icon)}</span>`
    // a product area names its products with their own marks; every other row has one short line
    const line = r.marks ? r.marks.map((p) => `<span class="gn-pm"><img src="${esc(marks + p.mark?.dark)}" alt="" width="14" height="14" decoding="async"></span><span class="gn-pn">${esc(p.name)}</span>`).join('') + (r.n > r.marks.length ? `<span class="gn-pn">+${r.n - r.marks.length}</span>` : '') : esc(r.line)
    const tx = `<span class="tx">${esc(r.label)}${compact ? '' : `<small${r.marks ? ` class="pms" title="${esc(r.line)}"` : ''}>${line}</small>`}</span>`
    const soon = r.status === 'soon' ? `<span class="chip soon">${navIcon('clock')}Soon</span>` : ''
    const k = ''
    if (!r.href) return `<span class="mi soon" role="note" aria-label="${esc(`${r.label}: soon. ${r.line}`)}" data-reach="${esc(r.id)}"${k}>${ib}${tx}${soon}</span>`
    return `<a href="${esc(r.href)}"${r.ext ? ' target="_blank" rel="noopener noreferrer"' : ''}${r.area ? ` data-area="${esc(r.area)}"` : ` data-reach="${esc(r.id)}"`}${compact ? ` title="${esc(r.line)}"` : ''}${k}>${ib}${tx}${soon}</a>`
  }
  const productRow = (p, grp) => {
    const s = statusOf(p)
    const inner = `<span class="ib mark"><img src="${esc(marks + p.mark?.dark)}" alt="" width="16" height="16" decoding="async"></span><span class="tx">${esc(p.name)}</span>${s !== 'live' ? chip(s, s === 'renaming' && p.was ? `Was ${p.was}` : undefined) : ''}`
    const k = ` title="${esc(p.line)}"`
    return p.link === false ? `<button class="mi" type="button" data-pick="${esc(p.id)}"${k}>${inner}</button>` : `<a href="${esc(p.href)}" target="_blank" rel="noopener noreferrer"${k}>${inner}</a>`
  }
  const statRow = ([k, ic, t, s]) => `<button class="mi" type="button" data-goto="${k}" title="${esc(s)}"><span class="ib">${navIcon(ic)}</span><span class="tx">${t}</span></button>`
  const groupRows = (g) => (g.kind === 'products' ? g.rows.map((p) => productRow(p, g.title)) : g.rows.map((r) => pageRow(r, { compact: true, grp: g.title }))).join('')
  const groups = [...m.all.filter((g) => g.kind === 'products'), ...m.all.filter((g) => g.kind === 'pages')]
  const projects = m.productLinks.map((r) => pageRow(r, { compact: true, grp: 'products' })).join('')
  const find = (id) => `<div class="gn-find"><label class="sr-gn" for="${id}">Search products and pages</label>${navIcon('search')}<input id="${id}" type="search" placeholder="Search products and pages" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="go" data-gn-q>${kbd}</div><p class="gn-none" role="status" hidden>Nothing here by that name.</p>`

  /* ---- desktop: the menus and the All panel */
  const menus = m.top.map((g, i) => {
    const id = `m${i + 1}`
    return `<li><button type="button" aria-expanded="false" aria-controls="${id}" data-menu="${id}">${navIcon(g.icon)}${esc(g.title)}${navIcon('chevron-down', 'chev')}</button><div class="menu" id="${id}" role="group" aria-label="${esc(g.title)}"><div class="gn-rows r${Math.ceil(g.rows.length / 2)}">${g.rows.map((r) => pageRow(r)).join('')}</div><button type="button" class="gn-more" data-gn-all>${navIcon('layout-grid')}<span>All products and pages</span>${kbd}</button></div></li>`
  }).join('')
  const allId = `m${m.top.length + 1}`
  const all = `<li class="gn-li-all"><button type="button" aria-expanded="false" aria-controls="${allId}" data-menu="${allId}" data-gn-all-btn>${navIcon('layout-grid')}All${navIcon('chevron-down', 'chev')}</button><div class="menu gn-panel" id="${allId}" role="group" aria-label="Products and pages">${find('gn-q')}<div class="gn-cols">${groups.map((g) => `<div class="grp" data-gn-grp><h4>${navIcon(g.icon)}${esc(g.title)}</h4>${groupRows(g)}${g.id === groups.filter((x) => x.kind === 'products').at(-1)?.id ? projects : ''}</div>`).join('')}${home ? `<div class="grp" data-gn-grp><h4>${navIcon('chart-line')}Live figures</h4>${STATS.map(statRow).join('')}</div>` : ''}</div></div></li>`
  const nav = `<nav class="gn-main" aria-label="Main"><ul class="nav gn-nav">${menus}${all}</ul></nav>`

  /* ---- phone: one sheet, the two account actions on top, then search and collapsed groups */
  const acc = (id, icon, title, body) => `<section class="grp" data-gn-grp><h3><button type="button" class="gn-acc" aria-expanded="false" aria-controls="dg-${id}" data-gn-acc>${navIcon(icon)}<span>${esc(title)}</span>${navIcon('chevron-down', 'chev')}</button></h3><div class="gn-body" id="dg-${id}" hidden>${body}</div></section>`
  const lastProduct = groups.filter((g) => g.kind === 'products').length
  const parts = groups.map((g) => acc(g.id, g.icon, g.title, groupRows(g)))
  const drawer = `<nav class="drawer gn-sheet" id="drawer" data-drawer aria-label="Menu"><div class="cta">${accountLinks()}</div><div class="gn-sheet-in">${find('gn-q2')}<p class="gn-lab">Products</p>${parts.slice(0, lastProduct).join('')}<div class="gn-one">${projects}</div><p class="gn-lab">Gully Labs</p>${parts.slice(lastProduct).join('')}${home ? acc('stats', 'chart-line', 'Live figures', STATS.map(statRow).join('')) : ''}</div></nav>`

  const search = `<button class="gn-btn gn-search" type="button" data-gn-search aria-label="Search products and pages" title="Search products and pages (Ctrl K)">${navIcon('search')}</button>`
  const theme = `<button class="gn-btn gn-theme" type="button" data-gn-theme aria-label="Theme: Dark. Change theme" title="Theme: Dark">${navIcon('moon', 't-dark')}${navIcon('sun', 't-light')}${navIcon('monitor', 't-system')}</button>`
  const burger = `<button class="gn-btn burger" type="button" aria-expanded="false" aria-controls="drawer" aria-label="Menu" data-burger>${navIcon('menu', 'b-open')}${navIcon('x', 'b-close')}</button>`
  const action = link(m.signin, 'gn-in wide-only') + link(m.action, 'gn-act wide-only')
  // the product list for the search of the app and the docs (src/shell/Finder.tsx)
  const list = m.all.filter((g) => g.kind === 'products').flatMap((g) => g.rows).filter((p) => p.link !== false).map((p) => ({ id: p.id, name: p.name, href: p.href, host: p.href.replace(/^https?:\/\/|\/$/g, ''), mark: `${marks}${p.mark?.dark}` }))
  // themeFx: the same button on the pages whose theme is kept by /landing/fx.js (gl-tokens.mjs)
  return { menu: m, sprite: NAV_SPRITE, nav, drawer, search, theme, themeFx: theme.replace('data-gn-theme', 'data-theme-toggle'), burger, action, list }
}

// The Gully Labs App's navigation (owner, 2026-11-08: "clean up the dashboard and have only the services gullylabs
// offers on the app / the other projects are on the web"):
//
//   npm run test:hub-nav        (no build, no browser: Vite SSR loads the TypeScript)
//
// 1. The sidebar lists exactly ten pages, in order, each with a Lucide icon that renders as an <svg>, and none of them
//    is another product or a HolderMaps / Gully Security tool. 2. Every hash that left the app goes somewhere sensible
//    on the web (redirectFor): the removed pages to the feature's page or the product's home, the products to their own
//    apps, the old Gully Chain hashes too, while the app's own pages stay. 3. The phone tab bar is four sidebar pages.
//    4. The DeepCore ban: no file under src/ carries the capitalised brand word (the partnership ended 2026-10-29).
//    5. server/hosts.mjs APP_TABS still knows every id.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import react from '@vitejs/plugin-react'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const vite = await createServer({ root: ROOT, configFile: false, plugins: [react()], logLevel: 'error', server: { middlewareMode: true, hmr: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } })
after(() => vite.close())

const nav = await vite.ssrLoadModule('/src/pages/developers/services/nav.ts')
// The site's own header and footer (the tests at the end of this file). Loaded here, before any test runs: the
// `after` hook above closes Vite as soon as the tests declared so far have finished.
const site = await vite.ssrLoadModule('/src/content/nav.ts')
const chrome = await vite.ssrLoadModule('/src/console/Chrome.tsx')
const { APP_TABS } = await import('../server/hosts.mjs')

const SIDEBAR_IDS = ['overview', 'activity', 'chains', 'ipfs', 'analytics', 'services', 'keys', 'billing', 'team', 'settings']
const PRODUCT_IDS = ['chain', 'pay', 'rpc', 'holders', 'security', 'studio', 'ai', 'street', 'bridge', 'safe', 'quests', 'gully-core', 'products']
const TOOL_IDS = ['tracker', 'score', 'widgets', 'telegram', 'alerts']
const svgOf = (icon) => renderToStaticMarkup(createElement(icon, { size: 16 }))

test('sidebar: exactly ten pages, in order, each with an svg icon, no product or tool among them', () => {
  const ids = nav.SIDEBAR.map((s) => s.id)
  assert.deepEqual(ids, SIDEBAR_IDS)
  assert.equal(nav.HUB_NAV_IDS, ids.join(','))
  for (const s of nav.SIDEBAR) {
    assert.equal(typeof s.label, 'string')
    assert.ok(s.label.length > 1, `${s.id}: label`)
    assert.match(svgOf(s.icon), /^<svg\b/, `${s.id}: its icon renders as an <svg>`)
    assert.match(svgOf(s.icon), /class="lucide/, `${s.id}: a Lucide icon`)
  }
  for (const id of [...PRODUCT_IDS, ...TOOL_IDS]) assert.ok(!ids.includes(id), `${id} is not a sidebar page`)
  assert.equal(new Set(nav.SIDEBAR.map((s) => s.label)).size, 10, 'ten distinct labels')
  // The one link to the other products: the web, not a page here.
  assert.equal(nav.PRODUCTS_URL, 'https://gullylabs.xyz/projects')
})

test('tab bar: four sidebar pages (Overview, Activity, Analytics, Billing)', () => {
  assert.deepEqual(nav.TAB_BAR_IDS, ['overview', 'activity', 'analytics', 'billing'])
  for (const id of nav.TAB_BAR_IDS) assert.ok(SIDEBAR_IDS.includes(id), `${id} is a sidebar page`)
})

test('removed pages: Products and the three tools with a page on the web leave for the web, each with a destination that says what it is', () => {
  assert.deepEqual(nav.REMOVED_TABS.map((t) => t.id).sort(), ['products', 'score', 'tracker', 'widgets'])
  const want = {
    products: ['https://gullylabs.xyz/projects', 'page'],
    tracker: ['https://gullylabs.xyz/tracker', 'page'],
    score: ['https://gullylabs.xyz/score', 'page'],
    widgets: ['https://gullylabs.xyz/widget', 'page'],
  }
  for (const t of nav.REMOVED_TABS) {
    assert.match(svgOf(t.icon), /^<svg\b/, `${t.id}: icon`)
    assert.ok(['Zayden', 'Gully Security', 'Gully Labs'].includes(t.of), `${t.id}: belongs to a product`)
    assert.deepEqual([t.href, t.where], want[t.id], t.id)
    assert.equal(nav.redirectFor(t.id), t.href, t.id)
    assert.equal(nav.redirectFor(`#${t.id}`), t.href, `#${t.id}`)
    assert.equal(nav.redirectFor(`${t.id}/anything`), t.href, `${t.id}/sub`)
    assert.ok(nav.isRemovedTab(t.id))
    assert.equal(nav.leavingFor(t.id)?.href, t.href)
  }
  // Zayden is not a page any more: the floating assistant opens instead.
  assert.equal(nav.AI_TAB.id, 'ai')
  assert.equal(nav.redirectFor('ai'), null)
})

// Owner bug 2026-12-28: the bot said "make a new link in the Alerts tab" and linked to #alerts, which this app sent away to
// Zayden's holder maps, so nobody could connect Telegram. Connecting lives in Settings, Telegram; every old link lands there.
test('Connect Telegram: #telegram and #alerts open Settings at Telegram, whatever follows them, and never leave the app', () => {
  for (const h of ['telegram', '#telegram', 'alerts', '#alerts', '#alerts?connect', 'telegram/connect', 'alerts/new']) {
    assert.equal(nav.redirectFor(h), null, `${h} stays`)
    assert.equal(nav.settingsSectionFor(h), 'telegram', `${h} opens the Telegram section`)
  }
  for (const h of ['overview', 'settings', 'tracker', 'holders', '']) assert.equal(nav.settingsSectionFor(h), null, h)
  const read = (f) => fs.readFileSync(path.join(ROOT, 'src/pages/developers', f), 'utf8')
  assert.match(read('Settings.tsx'), /'telegram'/, 'Settings has the section')
  assert.match(read('TelegramSection.tsx'), /\/api\/developer\/telegram\/connect/, 'and the section makes the one-time link')
})

test('every link to a page of the app, in the bot, the site and the docs, names a page the app still has', () => {
  const files = []
  const walk = (d) => {
    for (const e of fs.readdirSync(path.join(ROOT, d), { withFileTypes: true })) {
      if (e.isDirectory()) walk(`${d}/${e.name}`)
      else if (/\.(mjs|ts|tsx)$/.test(e.name)) files.push(`${d}/${e.name}`)
    }
  }
  for (const d of ['server', 'src', 'team/server']) walk(d)
  const gone = []
  for (const f of files) {
    const s = fs.readFileSync(path.join(ROOT, f), 'utf8')
    for (const m of s.matchAll(/(?:app\.gullylabs\.xyz|\$\{APP_URL\}|\$\{PORTAL\})[^\s'"`#<]*#([a-z][a-z0-9-]*)/g)) if (nav.redirectFor(m[1])) gone.push(`${f}: #${m[1]}`)
    // the words, too: the app has no Alerts tab
    if (/\bAlerts tab\b/.test(s)) gone.push(`${f}: names the Alerts tab`)
  }
  assert.deepEqual(gone, [])
})

test('products: every product hash leaves for the product\'s own app; the app\'s pages stay', () => {
  const want = {
    chain: 'https://morionhq.xyz',
    pay: 'https://tendrahq.xyz',
    rpc: 'https://app.railhaus.xyz',
    holders: 'https://askzayden.xyz/x/holders',
    security: 'https://gullysecurity.xyz',
    studio: 'https://icekut.xyz',
  }
  assert.deepEqual(nav.HANDOFF_TABS.map((h) => h.id).sort(), Object.keys(want).sort())
  for (const [id, url] of Object.entries(want)) {
    assert.equal(nav.redirectFor(id), url, id)
    assert.equal(nav.redirectFor(`#${id}`), url, `#${id}`)
    assert.equal(nav.redirectFor(`${id}/anything`), url, `${id}/sub`)
    assert.match(url, /^https:\/\/[a-z0-9.-]+(\/|$)/, 'an https address on the product\'s own domain')
    assert.equal(nav.leavingFor(id)?.href, url)
  }
  // The old Gully Chain hashes go to Gully Chain's app; #chains alone is this app's Chains page.
  for (const h of ['chains/launch', 'chain-kit', 'deepcore']) assert.equal(nav.redirectFor(h), 'https://morionhq.xyz', h)
  // The app's own pages and the Zayden drawer never leave. (#ipfs is a page of this app now.)
  for (const id of [...SIDEBAR_IDS, 'ai', 'merchant', 'scans', '', 'receipt=1:0xabc', 'chains', 'ipfs/anything']) assert.equal(nav.redirectFor(id), null, id)
  assert.equal(nav.leavingFor('overview'), null)
})

test('server: hosts.mjs APP_TABS is exactly the app\'s page ids (sidebar, the two leftover pages, the removed pages, Zayden, the products)', () => {
  const ids = [...nav.SIDEBAR.map((s) => s.id), 'merchant', 'scans', ...nav.REMOVED_TABS.map((t) => t.id), ...nav.MOVED_TO_SETTINGS.map((t) => t.id), nav.AI_TAB.id, ...nav.HANDOFF_TABS.map((h) => h.id)]
  assert.deepEqual([...APP_TABS].sort(), [...new Set(ids)].sort())
})

/* ---- the site footer and header (owner, 2026-12-08: one compact footer, no link twice) ---- */
const FOOTER_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'server/data/footer.json'), 'utf8'))
const RETIRED = /PeddleQuest|peddlequest|Gully Offerwall|Gully Social|Copy Trading/
const at = async (url, el) => {
  const { MemoryRouter } = await import('react-router')
  return renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [url] }, createElement(el)))
}
const linksOf = (html) => [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)].map((m) => ({ href: /href="([^"]*)"/.exec(m[1])?.[1] ?? '', attrs: m[1], text: m[2].replace(/<svg[\s\S]*?<\/svg>|<img[^>]*>|<[^>]+>/g, '').trim() }))

test('footer: ONE catalog (src/content/nav.ts = server/data/footer.json = the blog copy), four columns, no label or address twice, no retired name', () => {
  const flat = (cols) => cols.map((c) => ({ id: c.id, title: c.title, wide: !!c.wide, tag: c.tag ?? null, href: c.href ?? null, links: c.links.map((l) => ({ label: l.label, href: l.to ?? l.href, icon: l.icon })) }))
  assert.deepEqual(flat(site.FOOTER_COLUMNS), flat(FOOTER_JSON.columns), 'src/content/nav.ts FOOTER_COLUMNS differs from server/data/footer.json')
  assert.deepEqual(site.FOOTER_LEGAL.map((l) => [l.label, l.to]), FOOTER_JSON.legal.map((l) => [l.label, l.href]))
  assert.equal(site.FOOTER_TAGLINE, FOOTER_JSON.brand.tagline)
  assert.equal(site.FOOTER_COPY, FOOTER_JSON.brand.copy)
  assert.equal(site.FOOTER_FIGURES, FOOTER_JSON.brand.figures)
  assert.equal(site.FOOTER_FIGURES, 'Figures are read live from each service; a source that cannot be read says so.')
  for (const f of ['server/data/footer.json', 'ghost/footer-data.json', 'src/content/nav.ts']) assert.ok(!RETIRED.test(fs.readFileSync(path.join(ROOT, f), 'utf8')), `${f} names a retired footer item`)
  assert.deepEqual(fs.readFileSync(path.join(ROOT, 'ghost/footer-data.json'), 'utf8'), fs.readFileSync(path.join(ROOT, 'server/data/footer.json'), 'utf8'), 'the blog copy is the site catalog')
  assert.ok(!fs.existsSync(path.join(ROOT, 'server/data/footer-app.json')), 'no second footer catalog')

  const cols = site.FOOTER_COLUMNS
  assert.deepEqual(cols.map((c) => c.title), ['Products', 'Tools', 'Company', 'Follow'])
  const all = [...cols.flatMap((c) => c.links), ...site.FOOTER_LEGAL, ...cols.filter((c) => c.href).map((c) => ({ label: c.title, href: c.href }))]
  const where = (l) => (l.to ?? l.href).replace(/\/$/, '')
  assert.equal(new Set(all.map((l) => l.label)).size, all.length, `a footer label repeats: ${all.map((l) => l.label).filter((x, i, a) => a.indexOf(x) !== i)}`)
  assert.equal(new Set(all.map(where)).size, all.length, `a footer address repeats: ${all.map(where).filter((x, i, a) => a.indexOf(x) !== i)}`)
  const products = cols[0].links
  for (const [label, href] of [['Swoop Ads', 'https://swoopads.xyz'], ['Cairn', 'https://cairnfeeds.xyz'], ['PeddleSwap', 'https://peddleswap.xyz/'], ['Peddles', 'https://peddles.xyz/']]) assert.ok(products.some((l) => l.label === label && l.href === href), `${label} is under Products`)
  // Gully Chain is retired (2026-12-17): no column, no link to it; Morion is one link to its own site.
  assert.ok(products.some((l) => l.label === 'Morion' && l.href === 'https://morionhq.xyz'))
  assert.ok(!all.some((l) => /gully\s?chain/i.test(`${l.label} ${l.to ?? l.href}`)), 'a link to the retired Gully Chain')
  for (const c of cols.filter((x) => !x.tag)) for (const l of c.links) assert.ok(!/test\s?net|faucet/i.test(`${l.label} ${l.to ?? l.href}`), `${l.label}: test-network links belong to the tagged column`)
  for (const l of all) assert.ok(!/testnet/i.test(l.label), `${l.label}: no Testnet tail on a single link`)
})

test('footer, rendered: brand line with the kit badge, the four columns, one legal line; every link once, with an icon; external links in a new tab', async () => {
  const html = await at('/pricing', chrome.ConsoleFooter)
  const home = await at('/', chrome.ConsoleFooter)
  assert.equal(html.replace(' aria-current="page"', ''), home, 'the same footer on every page (no extra row off the home page)')
  const links = linksOf(html)
  const drawn = links.filter((l) => l.href !== '/') // the kit badge links home
  const cat = [...site.FOOTER_COLUMNS.flatMap((c) => [...(c.href ? [{ label: c.title, href: c.href }] : []), ...c.links]), ...site.FOOTER_LEGAL]
  assert.deepEqual(drawn.map((l) => l.href).sort(), cat.map((l) => l.to ?? l.href).sort(), 'the footer draws the catalog and nothing else')
  assert.equal(new Set(drawn.map((l) => l.href.replace(/\/$/, ''))).size, drawn.length, 'an address is drawn twice')
  for (const l of drawn) if (/^https?:/.test(l.href)) assert.ok(/target="_blank"/.test(l.attrs) && /rel="noopener noreferrer"/.test(l.attrs), `${l.text}: new tab`)
  assert.equal((html.match(/<nav\b/g) ?? []).length, 5, 'four columns and the legal line')
  assert.ok(!/Testnet|Gully Chain/.test(html), 'no test network and no retired chain in the footer')
  assert.ok(html.includes('/brand/kit/powered-by-clear-white.svg') && html.includes('/brand/kit/powered-by-clear-navy.svg'), 'the kit badge, dark and light')
  assert.ok(!RETIRED.test(html) && !/Gully Sentry/.test(html))
  // Every catalog icon is a known Lucide icon here (a missing one would fall back to the grid).
  for (const c of site.FOOTER_COLUMNS) for (const l of c.links) assert.ok(chrome.FOOTER_ICON[l.icon], `${l.label}: no Lucide icon for "${l.icon}" in src/console/Chrome.tsx`)
  // The kit files are the kit's, byte for byte (public/brand/kit is checked against the kit lock by test-blog-theme).
  for (const f of ['powered-by-clear-white.svg', 'powered-by-clear-navy.svg', 'wordmark-reversed.svg', 'wordmark-color.svg']) assert.ok(fs.existsSync(path.join(ROOT, 'public/brand/kit', f)), f)
})

test('header: the shared site navigation (five menus and All, search, theme, Sign in and Create account); the Menu sheet has no retired name', async () => {
  const head = await at('/pricing', chrome.ConsoleHeader)
  assert.ok(head.includes('<nav class="gn-main" aria-label="Main">'), 'the shared nav')
  assert.equal((head.slice(0, head.indexOf('id="drawer"')).match(/data-menu="/g) ?? []).length, 6, 'five menus and All')
  const bar = head.slice(head.indexOf('<header'), head.indexOf('</header>'))
  assert.equal((bar.match(/class="gn-act/g) ?? []).length, 1, 'one main action')
  assert.ok(bar.includes('href="https://app.gullylabs.xyz/?new=1"') && bar.includes('Create account'), 'Create account')
  assert.ok(bar.includes('href="https://app.gullylabs.xyz/?signin=1"') && bar.includes('Sign in'), 'Sign in')
  assert.ok(!/Start a project|gully-id-chip|Launch app/.test(bar), 'no second action')
  assert.deepEqual(site.headerNav(false), site.headerNav(true), 'one menu on every page')
  const sheet = head.slice(head.indexOf('id="drawer"'))
  assert.ok(linksOf(sheet).length >= 30, 'the sheet lists the products and pages')
  assert.ok(!RETIRED.test(sheet) && !/· Testnet/.test(sheet), 'retired names or Testnet tails in the Menu sheet')
  assert.ok(!/Testnet|Gully Chain|HolderMaps/.test(sheet), 'no test network and no retired product in the sheet')
})

test('DeepCore ban: no file under src/ names the old partner', () => {
  const hits = []
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const f = path.join(dir, e.name)
      if (e.isDirectory()) walk(f)
      else if (/\.(ts|tsx|css|md|json|mjs|js|html)$/.test(e.name)) {
        const lines = fs.readFileSync(f, 'utf8').split('\n')
        lines.forEach((l, i) => {
          // The brand word at a word start (`onDeepcorePool`, `wantsDeepcore` are API fields the server still sends).
          if (/(?<![a-z])(DeepCore|Deepcore)/.test(l)) hits.push(`${path.relative(ROOT, f)}:${i + 1}: ${l.trim().slice(0, 100)}`)
        })
      }
    }
  }
  walk(path.join(ROOT, 'src'))
  assert.deepEqual(hits, [], `DeepCore is still named in src:\n${hits.join('\n')}`)
})

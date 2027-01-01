// The server-rendered landing (server/landing.mjs): the first response is the page, nothing waits on a script.
// No build, no network. npm run test:landing
import './_retired-env.mjs'
import { tempDir } from './_temp-dir.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import zlib from 'node:zlib'

process.env.DATA_DIR = tempDir('landing-')
process.env.GULLY_CORE_STATIC = '1'
const { headTags, pageMeta, sitemapFor, robotsFor } = await import('../server/seo.mjs')
const L = await import('../server/landing.mjs')
const G = await import('../server/landing-graphs.mjs')
const C = await import('../server/gully-core.mjs')
const { PRODUCTS } = await import('../server/labs-stats.mjs')

const svc = (key, state, ms) => ({ key, name: key, url: `https://${key}.example`, up: state === 'up', state, ms, history: [{ ms: 100 }, { ms: ms ?? null }] })
const data = {
  hub: { generatedAt: '2026-12-30T17:00:00Z', chain: { head: 4501 }, gateway: { ok: 5, total: 6, networks: [{ alias: 'gully-testnet', state: 'OK' }, { alias: 'base', state: 'DOWN' }] }, services: [svc('gully-id', 'up', 120), svc('safe', 'up', 180), svc('ai-api', 'coming', null), svc('pay', 'down', null)] },
  products: { chain: { hourly: [{ txs: 3 }, { txs: 0 }] }, activity: { hourly: [{ launches: 2, trades: 1, swaps: 0 }] }, holders: { daily: [{ maps: 5 }] }, security: { daily: [{ scans: 0 }], total: 0 } },
  live: { id: { totals: { users: 35 }, dailySignins: [{ n: 4 }] }, pay: { services: { api: 'operational', webhooks: 'degraded' } } },
  stats: { totals: { tvlUsd: 64884 }, venues: [{ key: 'peddles', state: 'ok', tvlUsd: 64884, daily: [{ v: 1 }, { v: 2 }] }, { key: 'gullychain', state: 'ok', tvlUsd: null, chainTvl: { totalUsd: 17462.68 } }] },
}
const meta = pageMeta('gullylabs.xyz', '/preview/landing')
const html = await L.renderLanding(headTags(meta), data)
// the registry board as GET /api/labs/stats gives it: one product read, one not
const board = { generatedAt: '2026-12-30T17:00:00Z', products: [{ id: 'peddles', state: 'ok', figures: [{ key: 'tvl', label: 'Value locked', value: 64884, unit: 'usd', window: 'now', state: 'ok' }], series: [] }, { id: 'zayden', state: 'error', figures: [{ key: 'answers24h', label: 'Answers', value: null, unit: 'count', window: '24 h', state: 'error' }], series: [] }] }
const phtml = await L.renderProjects(headTags(pageMeta('gullylabs.xyz', '/projects')), { doc: board, hub: data.hub })
const APPS = (await import('../src/content/appServices.ts')).APP_SERVICES

test('the first response is the page: one h1, products, footer and figures, no loader', () => {
  assert.equal((html.match(/<h1[\s>]/g) ?? []).length, 1)
  assert.ok(!/id="root"|class="[^"]*(spinner|loader)[^"]*"|Loading…/.test(html), 'no app shell and no loader')
  for (const t of ['Chains, storage, analytics and builds, in one app.', 'You Think It, We Ship It', 'Everything in the app', 'Powered by Gully Labs', ...APPS.map((x) => x.title)]) assert.ok(html.includes(t), t)
  // The home page sells what the app offers (owner, 2026-11-20). Since 2026-11-28 it also names the product family, in
  // one compact row that links out (#family); everywhere else no other Gully project is named or sold.
  const main = html.slice(html.indexOf('<main>'), html.indexOf('</main>'))
  const fam = main.slice(main.indexOf('<section class="s" id="family">'), main.indexOf('<section class="s" id="proof"'))
  const rest = main.replace(fam, '')
  for (const t of ['Gully Core', 'Morion Safe', 'PeddleSwap', 'Peddles', 'HolderMaps', 'Gully Security', 'Gully Pay', 'Railhaus', 'kre8', 'ICEKUT', 'Swoop']) assert.ok(!rest.includes(t), `${t} is a project: outside the family row it belongs on /projects`)
  for (const t of ['Morion', 'Gully Core', 'kre8', 'Swoop Ads', 'Gully Pay', 'Oriden', 'Railhaus']) assert.ok(fam.includes(`<b>${t}</b>`), `${t} is in the family row`)
  for (const t of ['Morion Safe', 'PeddleSwap', 'ICEKUT']) assert.ok(!fam.includes(t), `${t} is not in the family row`)
  assert.ok(!/admin\.|internal|e2e/i.test(main), 'no admin or internal text on a public page')
  assert.ok(!/gully safe|safe\.gullychain|deepcore/i.test(html))
})

// Owner, 2026-12-01: no testnet on this site. The test network's value, blocks and activity are on gullychain.xyz only
// (scripts/test-no-testnet.mjs holds the whole rule).
test('/projects shows mainnet figures only: no Gully Chain test-network value, block or activity chart', () => {
  assert.ok(!phtml.includes('data-chain-stat') && !/\$17\.5K/.test(phtml) && !phtml.includes('gl-live') && !phtml.includes('projects-live.js'))
  assert.match(phtml, /data-f="peddles"><b class="num">\$64\.9K<\/b><small>Value locked<\/small>/, 'the figure stands in its own product row')
  assert.ok(!html.includes('data-b="block"') && html.includes('<small>Value locked · Peddle family</small><b data-b="tvl">$64.9K</b>'), 'the home page proof row reads value locked, not a block height')
})

test('a source that cannot be read shows a dash, never a zero or an invented figure', async () => {
  const none = await L.renderLanding(headTags(meta), { hub: null, products: null, live: null, stats: null })
  assert.ok(none.includes('data-b="up">–<') && none.includes('data-b="ms">–<') && none.includes('data-b="tvl">–<'))
  assert.match(phtml, /data-f="zayden"><b class="num na"><\/b><small>Answers, 24 h: not read<\/small>/, 'a figure that was not read is words')
  assert.match(phtml, /data-lead>2<\/div>\s*<div class="ll" data-lead-label>of 3 services answered at 9:00 AM PT/, 'the count of services is the check itself; one that is not open yet is not counted')
  const noneP = await L.renderProjects(headTags(pageMeta('gullylabs.xyz', '/projects')), { doc: null, hub: null })
  assert.match(noneP, /class="lv num words" data-lead>Not read</)
  assert.ok(!/data-f="[^"]*"><b class="num">/.test(noneP), 'no figure at all without a reading')
  assert.match(noneP, /data-f="routerhouse"><b class="num na"><\/b><small>Not read right now</, 'a product with figures says they were not read')
  assert.match(noneP, /data-f="morionsafe"><b class="num na"><\/b><small>No public figures yet</)
  const c = G.cards({})
  for (const [k, v] of Object.entries(c)) if (v.how == null) assert.equal(v.value, '–', k)
})

test('every menu item has an icon; external links open in a new tab', () => {
  for (const m of html.matchAll(/<li><a href="([^"]*)"([^>]*)>(.*?)<\/a><\/li>/gs)) if (!m[0].includes('news')) assert.ok(m[3].includes('class="ic"') || !/<span>/.test(m[3]), m[1])
  for (const m of html.matchAll(/<a href="(https?:[^"]*)"([^>]*)>/g)) assert.ok(/target="_blank"/.test(m[2]) && /noopener noreferrer/.test(m[2]), m[1])
})

test('the scripts reach the browser without comments and draw the same as the source', async () => {
  for (const f of ['/landing/live.js', '/landing/graphs.mjs', '/landing/product.js']) assert.ok(!/^\s*(\/\/|\/\*)/m.test(L.landingAsset(f)), f)
  const S = await import(`data:text/javascript;base64,${Buffer.from(L.landingAsset('/landing/graphs.mjs')).toString('base64')}`)
  assert.deepEqual(Object.keys(S).sort(), Object.keys(G).sort())
  assert.deepEqual(S.cards(data), G.cards(data))
  assert.deepEqual(S.board(data), G.board(data))
  assert.deepEqual(S.mapNodes(data), G.mapNodes(data))
  assert.equal(L.stripComments("const a = 'https://x' // kept\n  // gone\n/* gone\n too */ const b = `/* kept */`\n"), "const a = 'https://x' // kept\n const b = `/* kept */`\n")
})

test('budget: the page and its scripts stay under 100 KB compressed', () => {
  const gz = (s) => zlib.gzipSync(s).length
  const scripts = gz(L.landingAsset('/landing/live.js')) + gz(L.landingAsset('/landing/graphs.mjs'))
  assert.ok(scripts < 13_500, `scripts ${scripts}`)
  assert.ok(gz(html) + scripts < 100_000, `total ${gz(html) + scripts}`)
})

test('motion is opt-in: without the script nothing is left part-drawn; reduced motion is respected', () => {
  assert.ok(html.includes('prefers-reduced-motion:reduce'))
  assert.ok(!/\n\.g-bar\{[^}]*animation/.test(html) && /\.in \.g-bar\{/.test(html))
})

test('the preview is noindex, not in the sitemap, and robots does not list it', () => {
  assert.equal(meta.noindex, true)
  assert.ok(/<meta name="robots" content="noindex">/.test(html))
  assert.ok(!sitemapFor('gullylabs.xyz').includes('/preview/'))
  assert.ok(robotsFor('gullylabs.xyz').includes('Sitemap:'))
})

test('the Follow on X bar: a plain link in a new tab, a 44 px dismiss, a blocking script from this origin', () => {
  assert.ok(html.includes('<a href="https://x.com/Gully_Labs" target="_blank" rel="noopener noreferrer"><svg') && html.includes('<span>Follow @Gully_Labs on X</span>'))
  assert.ok(/\.fx button\{[^}]*width:44px;height:44px/.test(html))
  assert.ok(html.indexOf('/landing/fx.js') < html.indexOf('<style>'), 'read before the first paint')
  assert.match(L.landingAsset('/landing/fx.js'), /gl-follow-x-dismissed/)
})

test('as the home page it carries the head of the home page: title, canonical, JSON-LD, no noindex', () => {
  const m = pageMeta('gullylabs.xyz', '/')
  const h = headTags(m)
  assert.ok(h.includes('<link rel="canonical" href="https://gullylabs.xyz/">'))
  assert.ok(!/noindex/.test(h))
  assert.ok(/"@type":"Organization"/.test(h) && /"@type":"WebSite"/.test(h))
})

test('every image on the page is a file we hold, served at its own path', async () => {
  const { movedPageUrl } = await import('../server/hosts.mjs')
  const paths = new Set([...(html + phtml).matchAll(/(?:src|href)="(\/[^"]+\.(?:png|svg|webp|jpg))"/g)].map((m) => m[1]))
  assert.ok(paths.size > 10)
  for (const f of paths) {
    assert.ok(fs.existsSync(new URL(`../public${f}`, import.meta.url)), `${f} is not in public/`)
    assert.equal(movedPageUrl(f), null, `${f} would redirect`)
  }
})

test('the owl, logotype, badge and the Gully Core mark are the official files, byte for byte', async () => {
  const { createHash } = await import('node:crypto')
  const sha = (f) => createHash('sha256').update(fs.readFileSync(new URL(`../public${f}`, import.meta.url))).digest('hex')
  const want = {
    '/brand/kit/owl/owl-presenting.png': '602a46f137f4e76586f1994423981d0c52ce45ff93b6f889cc053164829f70ef', // Gully Labs kit mascot/owl-presenting.png
    '/brand/kit/logotype-reversed.svg': 'db34f10cdf149859f31121b3b03c61f9064301a254d54fd0238d30c630ee13a6', // kit logo/logotype-reversed.svg
    '/brand/kit/powered-by-clear-white.svg': '21ba7df99a68c2bd1849af36c5debd9a8956bcdd207ab2a52e5f37e3a03295c1', // kit badges/powered-by-clear-white.svg
    '/brand/web/logos/gc-icon.svg': '4f86d2a0c2bb1afda317f21ae7c2198564ca61241f2c48cc75df1cb87033739b', // Gully Chain kit v4 logo/gc-icon.svg
  }
  for (const [f, h] of Object.entries(want)) assert.equal(sha(f), h, f)
  assert.ok(html.includes('/brand/kit/owl/owl-presenting.png') && !html.includes('owl-presenting-400.webp'), 'the page serves the kit owl')
  assert.ok(!html.includes('gully-core-emblem-192.png'), 'no old Gully Core emblem')
  // Gully Core's own kit (2026-11-08): the hex-C (scripts/test-product-brands.mjs checks every product mark).
  assert.ok(phtml.includes('/corp/marks/gully-core-icon-orange.svg'), 'Gully Core shows its own hex-C on /projects')
})

test('an all-zero chart keeps its resting line and says so; a chart with activity does not', () => {
  const zero = G.bars([0, 0, 0], 'Maps', 'No maps in the last 24 hours')
  assert.ok(zero.includes('No maps in the last 24 hours') && zero.includes('g-rest'), 'zero series: the line and the words')
  const some = G.bars([0, 2], 'Maps', 'No maps in the last 24 hours')
  assert.ok(!some.includes('g-none') && some.includes('g-bar'), 'a series with activity draws bars')
  assert.ok(!G.bars([], 'Maps', 'No maps in the last 24 hours').includes('g-none'), 'an unreadable source stays an empty frame, not a claim of zero')
})

test('the footer is the one catalog (server/data/footer.json): compact, no link twice, no retired name; every project tile is on /projects', () => {
  const F = JSON.parse(fs.readFileSync(new URL('../server/data/footer.json', import.meta.url), 'utf8'))
  assert.ok(!fs.existsSync(new URL('../server/data/footer-app.json', import.meta.url)), 'one footer catalog: footer-app.json is gone')
  assert.deepEqual(F.columns.map((c) => c.title), ['Products', 'Tools', 'Company', 'Follow'])
  for (const c of F.columns) assert.ok(c.links.length <= (c.wide ? 20 : 8), `${c.title}: ${c.links.length} rows`)
  const all = [...F.columns.flatMap((c) => c.links), ...F.legal]
  const heads = F.columns.filter((c) => c.href).map((c) => ({ label: c.title, href: c.href }))
  const norm = (h) => h.replace(/\/$/, '')
  assert.equal(new Set([...all, ...heads].map((l) => l.label)).size, all.length + heads.length, 'a footer label repeats')
  assert.equal(new Set([...all, ...heads].map((l) => norm(l.href))).size, all.length + heads.length, 'a footer address repeats')
  assert.ok(!/PeddleQuest|peddlequest|Gully Offerwall|Gully Social|Copy Trading/.test(JSON.stringify(F)), 'a retired name is in the footer catalog')
  for (const want of [['Swoop Ads', 'https://swoopads.xyz'], ['Cairn', 'https://cairnfeeds.xyz'], ['PeddleSwap', 'https://peddleswap.xyz/'], ['Peddles', 'https://peddles.xyz/']]) assert.ok(F.columns[0].links.some((l) => l.label === want[0] && l.href === want[1]), `${want[0]} is under Products`)
  assert.ok(F.columns[0].links.some((l) => l.label === 'Morion' && l.href === 'https://morionhq.xyz'), 'Morion')
  assert.ok(!/gullychain/i.test(JSON.stringify(F)), 'nothing of the retired chain')
  assert.match(F.brand.figures, /^Figures are read live from each service; a source that cannot be read says so\.$/)
  for (const [name, page] of [['landing', html]]) {
    const foot = page.slice(page.indexOf('<footer'), page.indexOf('</footer>'))
    const links = [...foot.matchAll(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g)].map((m) => [m[1], m[2].replace(/<svg[\s\S]*?<\/svg>|<[^>]+>/g, '').trim(), m[0]])
    for (const l of all) assert.ok(foot.includes(`href="${l.href}"`) && foot.includes(`<span>${l.label}</span>`), `${name}: ${l.label} is in the footer`)
    const drawn = links.filter(([href]) => href !== '/') // the kit badge links home
    assert.equal(new Set(drawn.map(([href]) => norm(href))).size, drawn.length, `${name}: a footer address repeats`)
    assert.equal(drawn.length, all.length + heads.length, `${name}: the footer draws the catalog and nothing else`)
    // A tagged column: the heading is the link, with the tag as a chip; every link in it opens the product's own host in a new tab.
    for (const c of F.columns.filter((x) => x.tag)) {
      assert.ok(foot.includes(`href="${c.href}" target="_blank" rel="noopener noreferrer">${c.title}<span class="tg">${c.tag}</span>`), `${name}: ${c.title} heading link with its chip`)
      for (const l of c.links) assert.ok(links.some(([href, , tag]) => href === l.href && /target="_blank"/.test(tag)), `${name}: ${l.label} opens in a new tab`)
    }
    assert.ok(!/· Testnet/.test(foot), `${name}: no Testnet tail on single links`)
    assert.equal((foot.match(/powered-by-clear-(?:white|navy)\.svg/g) ?? []).length, 2, `${name}: the kit badge, dark and light`)
    for (const l of F.legal) assert.ok(foot.includes(`href="${l.href}"`), `${name}: ${l.label}`)
  }
  // The header: every link keeps a name and a tooltip when its text is hidden (under 900 px).
  const top = html.slice(html.indexOf('<header class="top"'), html.indexOf('</header>'))
  const navItems = [...top.matchAll(/<button type="button"[^>]*data-menu="m\d"[^>]*>(.*?)<\/button>/g)].map((m) => m[1])
  assert.ok(navItems.length === 6 && navItems.every((t) => /<svg class="gi"/.test(t) && t.replace(/<svg[\s\S]*?<\/svg>/g, '').trim().length >= 3), 'five menus and All, each an icon and a name (the shared site navigation)')
  assert.ok(html.slice(html.indexOf('<footer')).includes('href="/projects"'), 'the footer links /projects')
  for (const p of PRODUCTS.filter((x) => x.home)) assert.ok(phtml.includes(`data-p="${p.id}"`), `${p.name} is on /projects`)
  // /projects is on Gully V3 and wears the home's short footer
  const pfoot = phtml.slice(phtml.indexOf('<footer'), phtml.indexOf('</footer>'))
  for (const h of ['https://docs.gullylabs.xyz', 'https://status.gullylabs.xyz', '/terms', '/privacy']) assert.ok(pfoot.includes(`href="${h}`), `/projects footer: ${h}`)
  assert.ok(!/Offerwall|Copy Trading|Gully Social/.test(phtml.slice(phtml.indexOf('<footer'))), 'features are not footer items')
})

test('the app cards match the app: the sidebar pages are covered, each card opens the app or its docs in a new tab, each has a live picture', async () => {
  const { SIDEBAR } = await import('../src/pages/developers/services/nav.ts').catch(() => ({ SIDEBAR: null }))
  const sidebar = SIDEBAR ? SIDEBAR.map((x) => x.id) : ['overview', 'activity', 'chains', 'ipfs', 'analytics', 'services', 'keys', 'billing', 'team', 'settings']
  const covered = new Set([...APPS.flatMap((x) => x.pages), 'overview', 'activity', 'settings'])
  assert.deepEqual([...covered].sort(), sidebar.sort(), 'every page of the app is a card or part of the account')
  for (const t of APPS) {
    assert.ok(html.includes(`id="sv-${t.key}"`) && html.includes(`data-sv-chart="${t.key}"`) && html.includes(`data-sv-state="${t.key}"`), `${t.key}: card, status and picture`)
    assert.ok(html.includes(`<h3>${L.esc(t.benefit)}</h3>`), `${t.key}: the card leads with what it does for you`)
    assert.ok(html.includes(`href="${t.href}"`), `${t.key}: button`)
    assert.ok(/^https:\/\/app\.gullylabs\.xyz\//.test(t.href), `${t.key} opens the app`)
  }
  assert.ok(html.includes('Free ') || html.includes('Free</'), 'the plan prices chart names the free plan')
  assert.ok(/\$30/.test(html) && /\$110/.test(html), 'USD prices from server/plans.mjs')
  assert.ok(html.includes('href="/projects"') && html.includes('>Projects<'), 'the header links /projects')
})

test('the chain picker is the Gully Core manifest reading: every mainnet, its state, live mainnets first, a real mark each', () => {
  const { chains: every, liveMainnets } = C.gullyCore()
  // Mainnets only (owner, 2026-12-01): the test network is on its own site.
  const chains = L.mainnets()
  assert.ok(chains.length >= 5 && liveMainnets.length >= 1 && chains.length === every.filter((x) => x.kind !== 'testnet').length)
  for (const c of every.filter((x) => x.kind === 'testnet')) assert.ok(!phtml.includes(`data-chain="${c.key}"`) && !phtml.includes(c.cta?.href ?? 'no testnet app'), `${c.key} is not in the picker`)
  for (const c of chains) {
    assert.ok(phtml.includes(`data-chain="${c.key}"`), c.key)
    assert.match(phtml.slice(phtml.indexOf(`data-chain="${c.key}"`)), new RegExp(`^[\\s\\S]*?<b>${c.name}</b><span class="chip [a-z]+">${c.state}</span>`), `${c.key}: ${c.state}`)
    if (!c.open) assert.equal(c.cta, null, `${c.key} is not open: no button`)
    else assert.ok(c.cta && phtml.includes(c.cta.href), `${c.key}: a button to ${c.cta?.href}`)
    assert.ok(c.logo && fs.existsSync(new URL(`../public${c.logo}`, import.meta.url)), `${c.key}: a real mark served by this site (${c.logo})`)
  }
  const first = phtml.indexOf('data-chain=')
  assert.ok(phtml.slice(first, first + 60).includes(`data-chain="${chains[0].key}"`) && chains[0].status === 'live', 'a live mainnet comes first')
  for (const c of chains) assert.ok(!c.live.includes('Morion Safe') || c.multisig, c.key)
  assert.ok(!phtml.includes('core-chains'), 'no hard-coded chain list is left')
})

test('Build links go to the real Gully Core routes; no simulated motion in the scripts', () => {
  for (const r of ['launch/v2/new', 'pads/new', 'dexes/new?kind=dex', 'pads/new?kind=stocks', 'vaults/new', 'locks/new']) assert.ok(phtml.includes(`https://app.gullycore.xyz/${r}`), r)
  const js = L.landingAsset('/landing/live.js') + L.landingAsset('/landing/graphs.mjs')
  assert.ok(!/Math\.random/.test(js) && !/Math\.sin/.test(L.landingAsset('/landing/live.js')))
})

test('the stock tracker is marketed on the home page: live figures, a chart, a link, never a zero for a read that failed', async () => {
  const tracker = { rows: [
    { chain: 'robinhood', ticker: 'NVDA', gapPct: 2.4, status: 'premium', pool: { totalLiquidityUsd: 120000 } },
    { chain: 'bsc', ticker: 'AAPL', gapPct: -0.5, status: 'in-line', pool: { totalLiquidityUsd: 80000 } },
    { chain: 'bsc', ticker: 'TSLA', gapPct: 9, status: 'thin', pool: { totalLiquidityUsd: 10 } },
  ] }
  const page = await L.renderLanding(headTags(meta), { ...data, tracker })
  const main = page.slice(page.indexOf('<main>'), page.indexOf('</main>'))
  assert.ok(main.includes('id="tools"') && main.includes('href="/tracker"') && main.includes('href="/widget"'), 'a section, the tracker link and the widget link')
  const v = G.trackerView(tracker)
  assert.deepEqual([v.stocks, v.flagged, v.typical, v.liquidity], ['3', '1', '1.45%', '$200.0K'], 'a thin pool is never counted in the typical gap')
  assert.ok(main.includes(`data-tk="stocks">3<`) && main.includes('data-tk-chart') && main.includes('class="g-bar"'), 'figures and a drawn chart are in the first HTML')
  const none = G.trackerView(null)
  assert.deepEqual([none.stocks, none.flagged, none.typical, none.liquidity, none.state], ['–', '–', '–', '–', 'reading'], 'no read: dashes, not zeros')
  assert.ok(/data-tk-chart>\s*<svg/.test(html), 'even with no read the chart frame holds a resting line, not an empty box')
  const js = L.landingAsset('/landing/live.js')
  assert.ok(js.includes("tracker: ['/api/tracker'"), 'the page script keeps the tracker figures current')
  assert.ok(/Tracker<\/span>/.test(page) || page.includes('href="/tracker"'), 'the header links the tracker')
})

// Owner, 2026-11-28: "why doesn't the landing market Gully Labs app features and services? bad UX".
test('the landing sells in order: promise, the app, free tools, Zayden, prices, family, proof, questions, last action', async () => {
  const order = ['class="hero"', 'id="app"', 'id="tools"', 'id="zayden"', 'id="pricing"', 'id="family"', 'id="proof"', 'id="faq"', 'id="start"'].map((x) => html.indexOf(x))
  assert.ok(order.every((x) => x > 0), 'every section is on the page')
  assert.deepEqual(order, [...order].sort((a, b) => a - b), 'in this order')
  // The hero: one promise, one primary action and the free tools one tap away.
  const hero = html.slice(html.indexOf('class="hero"'), html.indexOf('id="app"'))
  assert.ok(hero.includes('href="https://app.gullylabs.xyz"') && hero.includes('Open the app') && hero.includes('href="#tools"') && hero.includes('Try it free'))
  // No long explanation above the cards: one short line.
  const intro = html.slice(html.indexOf('id="app"'), html.indexOf('class="svs"'))
  assert.ok((intro.match(/<p class="sub">([^<]*)</)?.[1] ?? '').length < 80, 'the line above the cards is short')
  assert.ok(!html.includes('role="tablist"'), 'every service is on the page at once: no tabs to find')
  // Free tools: each opens a page of this site that needs no account.
  const CONTENT = JSON.parse(fs.readFileSync(new URL('../server/data/page-content.json', import.meta.url), 'utf8')).landing
  const tools = html.slice(html.indexOf('id="tools"'), html.indexOf('id="zayden"'))
  for (const t of [{ title: 'Stock token tracker', href: '/tracker' }, ...CONTENT.tools]) assert.ok(tools.includes(`<h3>${t.title}</h3>`) && tools.includes(`href="${t.href}"`), t.title)
  assert.deepEqual(CONTENT.tools.map((t) => t.href), ['/holders', '/score', '/explain'])
  // Explain a transaction opens the live explainer on askzayden.xyz since 2026-12-23 (mainnet chains only), so its card no
  // longer says Coming soon; the rule of 2026-12-02 stands: no test network on this site.
  assert.ok(!tools.includes('Coming soon') && !tools.includes('Testnet') && !/Opening soon|what is coming/i.test(tools), 'the tools cards say nothing is coming, and name no test network')
  // Zayden, by name, with a real reading or an honest neutral state.
  const z = html.slice(html.indexOf('id="zayden"'), html.indexOf('id="pricing"'))
  assert.ok(z.includes('Zayden') && z.includes('href="/ask"'))
  assert.deepEqual(L.zaydenView(null), { state: 'reading', word: 'Checking', line: '' })
  assert.deepEqual(L.zaydenView({ configured: true, provider: 'ok', indexSize: 1825 }), { state: 'live', word: 'Live', line: '1,825 passages of Gully docs to answer from' })
  assert.equal(L.zaydenView({ configured: true, provider: 'unavailable', indexSize: 10 }).word, 'Answering from the docs')
  assert.equal(L.zaydenView({ configured: false, indexSize: 0 }).word, 'Opens soon')
  const withAsk = await L.renderLanding(headTags(meta), { ...data, ask: { configured: true, provider: 'ok', indexSize: 1825 } })
  assert.ok(withAsk.includes('1,825 passages of Gully docs to answer from'))
  // Prices: every figure is read from server/plans.mjs.
  const P = await import('../server/plans.mjs')
  const pr = html.slice(html.indexOf('id="pricing"'), html.indexOf('id="family"'))
  for (const n of [P.PLANS.pro.priceUsdc, P.PLANS.business.priceUsdc, P.ANALYTICS_PLANS.starter.priceUsdc, P.ANALYTICS_PLANS.growth.priceUsdc, P.SECURITY.scan.priceUsd]) assert.ok(pr.includes(`$${n}`), `$${n}`)
  assert.ok(!/Deep check/.test(pr), 'the Holder Map Deep check is not sold here (HolderMaps is retired into Zayden)')
  assert.ok(pr.includes('href="/pricing"'))
  const src = fs.readFileSync(new URL('../server/landing.mjs', import.meta.url), 'utf8')
  const home = src.slice(src.indexOf('/* ---- The home page'), src.indexOf('/** The two script files'))
  assert.ok(!/\$\d/.test(home.replace(/\$0</, '')), 'no price is typed into the home page code')
  // Questions and the last action.
  assert.equal((html.match(/<details>/g) ?? []).length, CONTENT.faq.length)
  assert.ok(CONTENT.faq.length >= 5 && CONTENT.faq.every((f) => !/\$\d/.test(f.a)), 'answers hold no typed prices')
  const last = html.slice(html.indexOf('id="start"'), html.indexOf('</main>'))
  assert.ok(last.includes('Open the app') && last.includes('Start free'))
  // Rules that hold for the whole page.
  assert.ok(!/waitlist|join the list|notify me/i.test(main()), 'no waitlists')
  assert.ok(!/\b(leverage|seamless|robust|cutting-edge|unlock|supercharge|revolutionar)/i.test(main()), 'plain words')
  function main() { return html.slice(html.indexOf('<main>'), html.indexOf('</main>')) }
})

test('a tool card shows the state of its service and a figure only when one was read', async () => {
  const quiet = await L.renderLanding(headTags(meta), { hub: null, products: null, live: null, stats: null })
  assert.ok(quiet.includes('data-tl="holdermaps" data-state="reading"><span data-u>Checking</span>'), 'unread: Checking, no dash and no zero')
  assert.ok(!/data-tl="[a-z]*" data-state="down"/.test(quiet))
})

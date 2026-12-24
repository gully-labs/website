// No testnet on gullylabs.xyz (owner, 2026-12-01: "take testnet off our production sites"; decisions 2026-12-02).
// npm run test:no-testnet. No build and no network.
//
// gullylabs.xyz, holdermaps.xyz and the signed-out page of app.gullylabs.xyz show mainnet data only: no test-network
// figures, examples, chips, chain rows, addresses or test-network-only features. A feature that exists only on a test
// network is left out or "Coming soon" with no numbers. Allowed: the text of a LINK whose target is a testnet host
// (a labelled link to the product's own site), the legal pages (counsel text), /create-chain (a customer's own testnet
// chain is the product) and the list of what an ordered chain includes.
//
// The rules are the ones the live gate applies to the served HTML (gully-ops l3/edge/no-testnet-check.mjs: PATTERNS,
// TESTNET_LINK_HOST, extract). They are copied here so a change is refused before it is deployed; keep them in step.
// Every page is rendered the way the server serves it: the server-drawn pages with full fixtures (so every live figure
// and chart is drawn), and every other URL of the sitemaps through server/seo.mjs (title, description, pre-rendered
// body) over index.html.
import { tempDir } from './_temp-dir.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
process.env.DATA_DIR = tempDir('no-testnet-')
process.env.GULLY_CORE_STATIC = '1'
process.env.HOLDERMAPS_PRIMARY = '1'
process.env.SECURITY_PRIMARY = '1'
process.env.AI_EXPLAIN_TX = '1' // the flag is on in production: /explain must be "Coming soon" all the same

const { headTags, pageMeta, renderHead, sitemapFor } = await import('../server/seo.mjs')
const L = await import('../server/landing.mjs')
const G = await import('../server/landing-graphs.mjs')
const X = await import('../server/extra-pages.mjs')
const P = await import('../server/product-pages.mjs')
const H = await import('../server/hosts.mjs')
const C = await import('../src/terminal/catalog.ts')
const INDEX = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8')

/* ---- the gate's rules (gully-ops l3/edge/no-testnet-check.mjs) ---- */
const TESTNET_LINK_HOST = /^(?:testnet[.-][a-z0-9.-]+|[a-z0-9-]+\.testnet\.[a-z0-9.-]+|faucet\.[a-z0-9.-]+|(?:[a-z0-9-]+\.)*gullychain\.xyz|(?:[a-z0-9-]+\.)*kre8\.fun|(?:pebble|skylinepad|tidalswap|meridian|keystone)\.gullycore\.xyz|testnet\.gullycore\.xyz|testnet\.gullyscan\.xyz|testnet\.peddleswap\.xyz)$/i
const PATTERNS = [
  { id: 'testnet', re: /\btest[- ]?nets?\b/gi },
  { id: 'devnet', re: /\bdevnets?\b/gi },
  { id: 'test-network', re: /\b(?:sepolia|holesky|goerli|hoodi|amoy|fuji)\b/gi },
  { id: 'testnet-chain-id', re: /(?<![\d.,$#x])(?:485590|421614|84532|46630|11155111)(?![\d.,])/g },
  { id: 'test-funds', re: /\btest (?:ETH|USDC|SOL|funds|tokens?|coins?|money)\b|\bno real(?:-world)? value\b|\bfaucets?\b/gi },
]
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', middot: '·', ndash: '–', mdash: '—', hellip: '…', copy: '©', rarr: '→' }
const decode = (s) => s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m)
const hostOf = (u) => { try { return new URL(u).hostname.toLowerCase() } catch { return '' } }
function extract(html, base) {
  let h = String(html).replace(/<!--[\s\S]*?-->/g, ' ')
  const metas = []
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(h)
  if (title) metas.push(decode(title[1]))
  for (const m of h.matchAll(/<meta\b[^>]*>/gi)) {
    if (!/(?:name|property)\s*=\s*["']?(?:description|og:description|og:title|twitter:description|twitter:title)["'\s>]/i.test(m[0])) continue
    const c = /content\s*=\s*"([^"]*)"|content\s*=\s*'([^']*)'/i.exec(m[0])
    if (c) metas.push(decode(c[1] ?? c[2] ?? ''))
  }
  // (JSON-LD is read apart, below: the gate drops scripts, this test does not let a test network into them either.)
  const ld = [...h.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/gi)].map((m) => m[1])
  h = h.replace(/<(script|style|svg|noscript|template|head)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
  h = h.replace(/<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi, (all, attrs, inner) => {
    const m = /href\s*=\s*"([^"]*)"|href\s*=\s*'([^']*)'|href\s*=\s*([^\s>]+)/i.exec(attrs)
    let href = m ? decode(m[1] ?? m[2] ?? m[3] ?? '') : ''
    try { href = new URL(href, base).href } catch { /* keep */ }
    return TESTNET_LINK_HOST.test(hostOf(href)) ? '\n' : `\n${inner}\n`
  })
  for (const m of h.matchAll(/\b(?:alt|title|aria-label|placeholder)\s*=\s*"([^"]{3,})"/gi)) metas.push(decode(m[1]))
  h = h.replace(/<(?:br|hr)\b[^>]*>|<\/(?:p|div|li|ul|ol|h\d|td|th|tr|table|section|article|header|footer|nav|main|aside|span|button|label|option|summary|details|dt|dd|figcaption|pre|code)\s*>/gi, '\n')
  const lines = new Set()
  for (const raw of [...metas, ...decode(h.replace(/<[^>]+>/g, ' ')).split('\n')]) {
    const l = raw.replace(/\s+/g, ' ').trim()
    if (l) lines.add(l)
  }
  return { lines: [...lines], ld }
}
/** What the gate's allow file lets through on these hosts (gully-ops l3/edge/no-testnet-allow.json). */
const ALLOWED = [
  (f) => /^\/(?:terms|privacy|legal|cookie|licenses|refunds)(?:\/|$)/.test(f.path), // counsel text
  (f) => f.path.startsWith('/create-chain'), // a customer's own testnet chain is the product (owner 2026-12-02)
  (f) => f.id === 'testnet' && f.line.includes('Testnet in 2–4 weeks'), // a customer chain's delivery timeline
  (f) => f.id === 'test-funds' && /explorer, (?:bridge, )?faucet/i.test(f.line), // what an ordered chain includes
  // The status board's cells name each public host that is checked: uptime of a host, not test-network data.
  (f) => f.id === 'test-funds' && /^Faucet: (?:answering|down|coming online|being checked again)$/.test(f.line),
]
function findings(html, host, pathname) {
  const { lines } = extract(html, `https://${host}${pathname}`)
  const out = []
  for (const line of lines) {
    for (const p of PATTERNS) {
      p.re.lastIndex = 0
      const m = p.re.exec(line)
      if (!m) continue
      const f = { id: p.id, path: pathname, line }
      if (!ALLOWED.some((ok) => ok(f))) out.push(`${host}${pathname}  [${p.id}] ${line.slice(0, 200)}`)
    }
  }
  return out
}

/* ---- fixtures: every source answers, with test-network readings in them, so anything still drawn would show ---- */
const svc = (key, name, state, ms) => ({ key, name, state, ms, history: [{ ms: 100 }, { ms: ms ?? null }] })
const { SURFACES } = await import('../server/hub.mjs')
const data = {
  hub: { chain: { head: 4501777 }, quests: { quests: [{ title: 'Frog Hop run', completions: 12 }] }, gateway: { ok: 5, total: 6, networks: [{ alias: 'gully-testnet', state: 'OK' }, { alias: 'base', state: 'DOWN' }] }, services: SURFACES.map((s, i) => svc(s.key, s.name, i % 7 === 3 ? 'down' : 'up', 100 + i)) },
  products: { chain: { recent: [{ txs: 3 }, { txs: 1 }] }, activity: { hourly: [{ launches: 2, trades: 5, swaps: 3 }, { launches: 1, trades: 2, swaps: 1 }] }, holders: { today: 4, daily: [{ maps: 5 }] }, security: { daily: [{ scans: 2 }], total: 9 } },
  live: { id: { signins24h: 7, totals: { users: 35 }, dailySignins: [{ n: 4 }] }, pay: { services: { api: 'operational', webhooks: 'degraded' } }, head: { block: 4501777 }, feed: { items: [{ id: 'a', kind: 'launch', block: 4501777 }] } },
  stats: { totals: { tvlUsd: 64884, volumeAllUsd: 1200000 }, venues: [{ key: 'peddles', state: 'ok', tvlUsd: 64884, daily: [{ v: 1 }, { v: 2 }] }, { key: 'gullychain', state: 'ok', tvlUsd: null, chainTvl: { totalUsd: 17462.68 } }] },
  tracker: { rows: [{ chain: 'robinhood', ticker: 'AAPL', gapPct: 0.4, status: 'ok', pool: { totalLiquidityUsd: 120000 } }] },
  ask: { configured: true, provider: 'ok', indexSize: 1700 },
}
const HOST = 'gullylabs.xyz'
const head = (p) => headTags(pageMeta(HOST, p))

const pages = [] // [host, path, html]
pages.push([HOST, '/', await L.renderLanding(head('/'), data)])
pages.push([HOST, '/projects', await L.renderProjects(head('/projects'), data)])
pages.push([HOST, '/downloads', X.renderDownloads(head('/downloads'))])
pages.push([HOST, '/explain', X.renderExplain(head('/explain'))])
pages.push([HOST, '/ai-tools', X.renderAiTools(head('/ai-tools'))])
for (const p of P.PREVIEW_PATHS) {
  const [, kind, id] = /^\/preview\/(products|build)\/(.+)$/.exec(p)
  const k = kind === 'build' ? 'build' : 'product'
  const m = P.productMeta(k, id)
  pages.push([HOST, p, await P.renderProduct(headTags({ ...pageMeta(HOST, '/preview/landing'), title: m.title, description: m.description }), k, id, data)])
}
const SERVER_DRAWN = new Set(pages.map(([, p]) => p))
const locs = (host) => [...(sitemapFor(host) ?? '').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]).pathname)
for (const host of [HOST, 'holdermaps.xyz']) {
  for (const p of new Set(['/', ...locs(host)])) {
    if (host === HOST && SERVER_DRAWN.has(p)) continue
    const meta = pageMeta(host, p)
    if (meta.found) pages.push([host, p, renderHead(INDEX, meta)])
  }
}
pages.push(['app.gullylabs.xyz', '/', renderHead(INDEX, pageMeta('app.gullylabs.xyz', '/'))])

test('no test-network wording, chain id, figure or feature on any served page (outside labelled links)', () => {
  assert.ok(pages.length > 60, `rendered ${pages.length} pages`)
  const all = pages.flatMap(([host, p, html]) => findings(html, host, p))
  assert.deepEqual(all, [], `${all.length} finding(s):\n${all.slice(0, 60).join('\n')}`)
})

test('structured data and the page scripts name no test network', () => {
  const bad = []
  for (const [host, p, html] of pages) {
    if (/^\/(?:terms|privacy|legal)/.test(p)) continue
    for (const block of extract(html, `https://${host}${p}`).ld) for (const pt of PATTERNS) { pt.re.lastIndex = 0; const m = pt.re.exec(block); if (m) bad.push(`${host}${p} JSON-LD [${pt.id}] …${block.slice(Math.max(0, m.index - 60), m.index + 60)}…`) }
  }
  // The landing's scripts are part of the page (their words become toasts and chart labels).
  // ("faucet" is a probe key there, so the funds pattern is not applied to code.)
  for (const f of ['/landing/live.js', '/landing/graphs.mjs', '/landing/product.js']) for (const pt of PATTERNS.filter((x) => x.id !== 'test-funds')) { pt.re.lastIndex = 0; if (pt.re.test(L.landingAsset(f))) bad.push(`${f} [${pt.id}]`) }
  assert.deepEqual(bad, [])
})

test('a test-network product is one labelled link to its own site: no page, no figure, no chart', () => {
  const projects = pages.find(([, p]) => p === '/projects')[2]
  const home = pages.find(([, p]) => p === '/')[2]
  // /products/<slug> of a testnet-only product moved to the product's own site, and so did its preview page
  const only = C.PRODUCTS.filter(C.isTestnetOnly)
  assert.equal(only.length, 8)
  for (const p of only) {
    assert.equal(H.movedPageUrl(`/products/${p.slug}`), p.url, p.slug)
    assert.equal(H.movedPageUrl(`/preview/products/${p.slug}/`), p.url, p.slug)
    assert.ok(TESTNET_LINK_HOST.test(hostOf(p.url)) || ['morionhq.xyz', 'swoopads.xyz'].includes(hostOf(p.url)), `${p.url} is the product's own site`)
    assert.equal(pageMeta(HOST, `/products/${p.slug}`).found, false, `${p.slug} has no page here`)
    for (const html of [home, projects]) assert.ok(!html.includes(`href="/products/${p.slug}"`), `no link to /products/${p.slug}`)
    assert.ok(!(sitemapFor(HOST) ?? '').includes(`/products/${p.slug}<`), `${p.slug} is not in the sitemap`)
  }
  for (const p of C.PUBLIC_PRODUCTS) assert.equal(H.movedPageUrl(`/products/${p.slug}`), null, p.slug)
  assert.equal(H.movedPageUrl('/projects/gullychain'), 'https://morionhq.xyz/')
  // every Testnet tile links to a testnet host and carries its stage word only, also after the page script redraws
  const tiles = [...projects.matchAll(/<a class="tile" data-p="([^"]+)" data-state="[^"]*" href="([^"]+)"[^>]*>[\s\S]*?<span class="st" data-fb="([^"]*)" data-u>([^<]*)<\/span>/g)]
  const testnet = tiles.filter((t) => /Testnet$/.test(t[3]))
  assert.deepEqual(testnet.map((t) => t[1]).sort(), [], 'no test-network tile since Gully Chain retired (2026-12-17)')
  for (const [, key, href, , shown] of testnet) {
    assert.ok(TESTNET_LINK_HOST.test(hostOf(href)), `${key} links to its own site: ${href}`)
    assert.match(shown, /^(?:Gully Chain · )?Testnet$/, `${key} shows no figure`)
    const card = G.cards(data)[key]
    assert.equal(card.value, '', `${key}: the page script has no figure to draw either`)
  }
  // the map: a Testnet node has a stage word and no metric; Gully Core says how many mainnets
  const nodes = G.mapNodes({ ...data, stages: Object.fromEntries(L.TILES.map((p) => [p.key, p.label])), facts: { core: '5 mainnets' } })
  for (const k of ['chain', 'kre8']) { assert.doesNotMatch(nodes[k].tag, /testnet/i); assert.equal(nodes[k].metric, '') }
  assert.equal(nodes.core.metric, '5 mainnets')
  // no test-network series or reading is drawn, or even sent to the page
  for (const html of [home, projects]) {
    assert.ok(!/4,501,777|4501777/.test(html), 'no block height, in the page or its data')
    assert.ok(!/\$17\.5K|17462/.test(html), 'no test-network value')
    assert.ok(!/"activity"|"feed"|"head":|"chain":\{|"quests":\{/.test(html.slice(html.indexOf('id="boot"'))), 'the page data carries no test-network activity')
    assert.ok(!html.includes('projects-live.js') && !html.includes('gl-live'), 'no test-network chart')
  }
  // the chain picker and "Where it runs" list mainnets only
  const chains = [...projects.matchAll(/data-chain="([^"]+)"/g)].map((m) => m[1])
  assert.ok(chains.length >= 5 && chains.every((k) => !/testnet/.test(k)), chains.join(','))
  assert.ok(L.mainnets().every((c) => c.kind === 'mainnet'))
  assert.match(projects, /<b>Where it runs<\/b> · live on \d+ mainnets/)
})

// 2026-12-23: the explainer is live on askzayden.xyz (mainnet chains only); this page opens it and still has no form,
// example or script of its own, so the older test network explainer of this server stays out of reach.
test('/explain opens the live explainer on askzayden.xyz: no form, no example, and no script, whatever the server flag says', () => {
  const html = pages.find(([, p]) => p === '/explain')[2]
  assert.match(html.replace(/^[\s\S]*<main/, '<main'), /href="https:\/\/askzayden\.xyz\/explain"/)
  assert.ok(!/<form|<input|explain\.js/.test(html.replace(/^[\s\S]*<main/, '<main')), 'no form, example or script on the page (the header\'s menu search is not the page)')
  const tools = pages.find(([, p]) => p === '/ai-tools')[2]
  // the footer catalog lists Explain on every page (#225, nothing buried); the card itself has no button
  assert.ok(tools.includes('<footer') && !tools.split('<footer')[0].replace(/^[\s\S]*<main/, '<main').includes('href="/explain"'), 'the AI tools card opens askzayden.xyz, never this server\'s own page')
  const home = pages.find(([, p]) => p === '/')[2]
  assert.match(home, /<span class="sv-l">[\s\S]{0,400}?Free<\/span><\/div><h3>Explain a transaction<\/h3>/)
})

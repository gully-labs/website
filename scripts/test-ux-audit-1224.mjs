// Regression tests for the Gully Labs UX audit of 2026-12-24 (gully-protocol design/ux-audit-2026-12-24/labs/REPORT.md).
// Each test names its finding. node --test scripts/test-ux-audit-1224.mjs (node 24 reads the .ts files as they are)
import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import { movedPageUrl } from '../server/hosts.mjs'
import { renderDocsHomeV2, renderUiKitGuide } from '../server/docs-v2.mjs'

const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')
const code = (f) => read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1')

test('L08: the partner page of the retired Holder Map opens the Zayden partner programme', () => {
  assert.equal(movedPageUrl('/partners'), 'https://askzayden.xyz/partners')
  assert.equal(movedPageUrl('/partners/'), 'https://askzayden.xyz/partners')
  assert.match(code('src/router.tsx'), /path: '\/partners', element: <GoTo url="https:\/\/askzayden\.xyz\/partners"/, 'a click inside the app leaves too')
  assert.ok(!fs.existsSync(new URL('../src/pages/Partners.tsx', import.meta.url)), 'the old page is gone')
})

test('L08: a launchpad can still ask to be listed, on /ecosystem', () => {
  const eco = code('src/pages/Ecosystem.tsx')
  assert.match(eco, /<ListLaunchpadForm /)
  assert.ok(!/\/partners/.test(eco), 'no link to the retired page')
})

test('L10: the 404 page has no panel of the deleted chain, and offers search', () => {
  const nf = code('src/pages/NotFound.tsx')
  assert.ok(!/NetworkCard|Gully Chain|network is still live/i.test(nf))
  assert.match(nf, /data-gn-search/)
  assert.ok(!/Seven products/.test(nf), 'no typed product count')
})

test('L11: the stock price line says why there is no price', async () => {
  const { noPriceText } = await import('../src/components/tracker/bestPriceText.ts')
  assert.equal(noPriceText('NO_ROUTE', 'RKLB', 'Robinhood Chain'), 'No exchange on Robinhood Chain can fill a $100 buy of RKLB right now.')
  assert.equal(noPriceText(null, 'RKLB', 'Robinhood Chain'), 'The price did not load.')
  const c = code('src/components/tracker/BestPriceNow.tsx')
  assert.match(c, /noPriceText\(/)
  assert.match(c, /Try again/)
})

test('L11: a chart that never arrives stops loading and can be tried again', async () => {
  const { withTimeout } = await import('../src/lib/withTimeout.ts')
  await assert.rejects(withTimeout(new Promise(() => {}), 20), /timed out/)
  assert.equal(await withTimeout(Promise.resolve(7), 20), 7)
  assert.match(code('src/components/charts/chart-utils.ts'), /withTimeout\(/)
  assert.match(code('src/lib/tracker.ts'), /AbortSignal\.timeout\(/)
  // The chart drew only once a fifth of it was on screen: a chart peeking in at the bottom said "Loading the chart…" for ever.
  assert.ok(!/threshold: 0\.2/.test(code('src/components/charts/EChart.tsx')))
})

test('L12: /contact opens the project form', () => {
  assert.equal(movedPageUrl('/contact'), 'https://gullylabs.xyz/services#contact')
  assert.match(code('src/router.tsx'), /path: '\/contact', element: <Navigate to="\/services#contact" replace \/>/)
})

test('L12: a link to a form waits for a page that is still loading', async () => {
  const saved = { document: globalThis.document, window: globalThis.window, ResizeObserver: globalThis.ResizeObserver }
  let el = null
  const tops = []
  globalThis.ResizeObserver = class { observe() {} disconnect() {} }
  globalThis.window = { scrollY: 0, scrollTo: (o) => tops.push(o.top), setTimeout, clearTimeout, addEventListener() {}, removeEventListener() {} }
  globalThis.document = { getElementById: (id) => (id === 'contact' ? el : null), body: {} }
  try {
    const { scrollToAnchorWhenReady } = await import('../src/lib/anchors.ts')
    const stop = scrollToAnchorWhenReady('contact', 'instant', { every: 5, giveUp: 500 })
    assert.deepEqual(tops, [0], 'the top first, nothing to go to yet')
    el = { getBoundingClientRect: () => ({ top: 2000 }) }
    await new Promise((r) => setTimeout(r, 40))
    assert.equal(tops[1], 1928, 'then the form, under the header')
    stop()
    await new Promise((r) => setTimeout(r, 2_100)) // the settle watch of scrollToAnchor ends by itself after 2 s
  } finally {
    Object.assign(globalThis, saved)
  }
})

const palette = (html) => JSON.parse(/id="docs-boot">([\s\S]*?)<\/script>/.exec(html)[1]).palette
test('L13: docs search finds pages and headings, not only product names', () => {
  for (const html of [renderDocsHomeV2('', { analytics: false }), renderUiKitGuide('', { analytics: false })]) {
    const p = palette(html)
    const hits = (q) => p.filter((x) => x.label.toLowerCase().includes(q))
    assert.ok(hits('api key').some((x) => x.href === '/api-keys'), 'api key')
    assert.ok(hits('rate limits').some((x) => x.href === '/api#rate-limits'), 'a heading inside a page')
    assert.ok(!p.some((x) => /holder ?map|deepcore|gully pay|gully rpc|\(retired\)/i.test(x.label)), 'no retired or old name')
    assert.equal(new Set(p.map((x) => x.href + x.label)).size, p.length, 'nothing twice')
  }
  assert.match(read('public/gully-v2/gl.js'), /x\.deep/, 'headings show once you type, not in the opening list')
})

test('L15: the Zayden docs page says where answers come from when the helper here is down', async () => {
  const { askNow } = await import('../src/docs/askNow.ts')
  assert.deepEqual(askNow({ configured: true, provider: 'unavailable' }, false), ['warn', 'quoting the docs only; askzayden.xyz answers'])
  assert.deepEqual(askNow({ configured: true, provider: 'ok' }, false), ['up', 'answering'])
  assert.match(code('src/docs/ProductCharts.tsx'), /askNow\(/)
})

test('L16: docs name the products as they are called now', () => {
  for (const f of ['src/docs/pages/GullyAiDocs.tsx', 'src/docs/pages/SolanaDocs.tsx', 'src/docs/pages/SolanaPayDocs.tsx', 'src/docs/pages/ApiKeys.tsx']) {
    const t = code(f)
    assert.ok(!/Gully Pay(?! contract)/.test(t), `${f}: Gully Pay`)
    assert.ok(!/gullyid\.xyz|gullyrpc\.xyz/.test(t), `${f}: old host`)
  }
})

test('L30: "Explain a transaction" opens the field itself', () => {
  assert.equal(movedPageUrl('/explain'), 'https://askzayden.xyz/explain')
})

test('L34: a price list that did not load is told in plain words; a search with no hit can be cleared', () => {
  assert.ok(!/e\.message/.test(code('src/lib/plans.ts')), 'no raw browser text')
  for (const f of ['src/components/AnalyticsPlans.tsx', 'src/components/demos/PayDemo.tsx', 'src/components/landing/PricingSwitch.tsx']) assert.ok(!/could not be read:/.test(code(f)), f)
  const t = code('src/components/tracker/TrackerTable.tsx')
  assert.ok(!/>Nothing matches\.</.test(t))
  assert.match(t, /Clear search/)
})

test('L29: Railhaus is drawn with its own kit, not the retired orange mark', async () => {
  const { PRODUCT_BRANDS } = await import('../src/data/productBrands.ts')
  const content = fs.readFileSync(new URL('../server/data/page-content.json', import.meta.url), 'utf8')
  assert.equal(PRODUCT_BRANDS.rpc.name, 'Railhaus')
  // branding/railhaus/icon/app-icon.svg in the gully-rpc repo, the file the menu already uses
  assert.equal(PRODUCT_BRANDS.rpc.icon.sha256, '291e84d928a443b9fab00133e87f0ffedda28694f826480b9b1d7d894abcd1cb')
  assert.ok(!JSON.stringify(PRODUCT_BRANDS.rpc).includes('GullyRPC'))
  assert.ok(!/hub\/icons\/rpc\.png|gullyrpc-logo/.test(content))
})

test('L31: below 1440 px the floating Ask button is the round face alone, so it covers less of the page', () => {
  const src = fs.readFileSync(new URL('../src/components/ask/AskLauncher.tsx', import.meta.url), 'utf8')
  const fab = src.slice(src.indexOf('data-testid="ask-fab"'), src.indexOf('data-testid="ask-launcher"'))
  for (const c of ['max-[1439px]:w-11', 'max-[1439px]:px-0', '<span className="max-[1439px]:hidden">Ask Zayden</span>']) assert.ok(fab.includes(c), c)
  assert.ok(!fab.includes('max-[600px]'))
})

test('L18: the tracker list opens with 12 stocks and one button for the rest', async () => {
  const { firstRows, FIRST_ROWS } = await import('../src/components/tracker/tableRows.ts')
  const rows = Array.from({ length: 60 }, (_, i) => ({ chain: 'bnb', ticker: `T${i}` }))
  assert.equal(FIRST_ROWS, 12)
  assert.equal(firstRows(rows, false, null).length, 12)
  assert.equal(firstRows(rows, true, null).length, 60)
  assert.equal(firstRows(rows.slice(0, 5), false, null).length, 5)
  // a stock the person picked (from a chart, or a link) is never hidden behind the button
  assert.deepEqual(firstRows(rows, false, 'bnb:T40').map((r) => r.ticker).slice(-2), ['T11', 'T40'])
  const src = fs.readFileSync(new URL('../src/components/tracker/TrackerTable.tsx', import.meta.url), 'utf8')
  assert.equal((src.match(/\{visible\.map\(/g) ?? []).length, 2, 'the table and the phone cards')
  assert.match(src, /Show all \{shown\.length\} stocks/)
})

test('tracker: once a first answer exists, an expired or restarted cache answers in under 1 s with its real read time', async () => {
  const os = await import('node:os')
  const path = await import('node:path')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gl-tracker-'))
  process.env.TRACKER_LAST = path.join(dir, 'last.json')
  const { readTracker, readTrackerFresh, setTrackerBuildForTest } = await import('../server/tracker.mjs')
  const body = (generatedAt) => ({ generatedAt, chains: [{ key: 'robinhood', poolsStale: false }], rows: [{ chain: 'robinhood', ticker: 'ZZZT', gapPct: null, onchainAt: null, trusted: true, untrustedReason: null, poolStale: false }] })
  const first = body('2026-12-24T10:00:00.000Z')
  const second = body('2026-12-24T10:10:00.000Z')
  let builds = 0
  let finish
  const slow = () => { builds++; return new Promise((r) => { finish = r }) }
  const timed = async () => { const t = performance.now(); const b = await Promise.race([readTracker(), new Promise((_, no) => setTimeout(() => no(new Error('waited 1 s for the tracker')), 1000).unref())]); return [b, performance.now() - t] }
  try {
    setTrackerBuildForTest(async () => first)
    assert.equal((await readTracker()).generatedAt, first.generatedAt)

    // expired: the last answer at once, one background read, however many visitors ask
    setTrackerBuildForTest(slow, 130_000)
    const [a, ms] = await timed()
    await timed()
    assert.ok(ms < 1000, `${ms} ms`)
    assert.equal(a.generatedAt, first.generatedAt, 'the real read time, not now')
    assert.equal(a.rows[0].trusted, true)
    assert.equal(builds, 1)
    // a channel post waits for the new read instead
    const fresh = readTrackerFresh()
    finish(second)
    assert.equal((await fresh).generatedAt, second.generatedAt)
    assert.equal((await readTracker()).generatedAt, second.generatedAt, 'the next visitor gets the new read')

    // restarted: memory empty, the saved answer is served
    setTrackerBuildForTest(slow)
    assert.equal((await timed())[0].generatedAt, second.generatedAt)

    // refreshes failing for 15 minutes: still answered, but no gap is trusted
    setTrackerBuildForTest(async () => { throw new Error('source down') }, 900_001)
    const [old] = await timed()
    assert.equal(old.generatedAt, second.generatedAt)
    assert.equal(old.rows[0].trusted, false)
    assert.equal(old.rows[0].poolStale, true)
    await assert.rejects(readTrackerFresh(), /source down/)
  } finally {
    setTrackerBuildForTest(null)
    delete process.env.TRACKER_LAST
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

// 2026-12-24: section 21 of the Terms was on the page and missing from its contents list.
test('legal pages: the contents list has every section, in order (a short name is fine on the checkout terms)', () => {
  for (const f of ['Terms', 'MerchantTerms', 'ScanTerms', 'Privacy']) {
    const src = fs.readFileSync(new URL(`../src/pages/legal/${f}.tsx`, import.meta.url), 'utf8')
    const list = [...src.match(/const SECTIONS = \[([\s\S]*?)\](?: as const)?\r?\n/)[1].matchAll(/'([^']*)'|"([^"]*)"/g)].map((m) => m[1] ?? m[2])
    const drawn = [...src.matchAll(/<S n=\{(\d+)\}/g)].map((m) => Number(m[1]))
    assert.ok(list.length >= 5, `${f}: no list read`)
    assert.deepEqual(drawn, list.map((_, i) => i + 1), `${f}: ${drawn.length} sections, ${list.length} in the contents list`)
  }
})

test('admin Integrations: every link of the page is a 44 px target', () => {
  const src = fs.readFileSync(new URL('../src/pages/admin/IntegrationsAdmin.tsx', import.meta.url), 'utf8')
  const links = [...src.matchAll(/<a [\s\S]*?className="([^"]*)"/g)].map((m) => m[1]).filter((c) => !c.includes('break-all'))
  assert.ok(links.length >= 2)
  for (const c of links) assert.match(c, /min-h-11/)
  for (const [x] of src.matchAll(/<summary[^>]*>/g)) assert.match(x, /min-h-11/, 'the fold is a 44 px target too')
})

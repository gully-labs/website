// Builds server/data/page-content.json: what the server writes into the HTML of every indexed gullylabs.xyz page
// before scripts run (server/seo.mjs), so a crawler, a link preview and a reader without JavaScript get the page's
// own title, description, headings, copy and links, not an empty shell.
//
// Nothing is written by hand here. Every string comes from the file the browser draws the page from:
//   titles and descriptions   src/content/seoPages.ts (the <Seo> component reads the same table)
//   header and footer links   src/content/nav.ts, src/terminal/catalog.ts, src/pages/hub/hubData.ts
//   product pages             src/terminal/catalog.ts (PRODUCTS, PRODUCT_SECTIONS, productFaq, pricingNote)
//   the landing               src/content/appServices.ts (what the app offers); /projects: src/pages/hub/hubData.ts (HUB_PRODUCTS, PEDDLE_FAMILY)
//   services, projects        src/terminal/catalog.ts (SERVICES), src/content/projects.ts
//   stock pages               server/data/*-stocks.json and src/content/stockCopy.ts (filled in per page by the server)
//   every other page          the page's own TSX, read as an outline (scripts/lib/jsx-outline.mjs)
// So the pre-render cannot drift from the page: change the page and the next build changes this file.
//
//   node scripts/build-page-content.mjs           write the file (also runs as `prebuild`)
//   node scripts/build-page-content.mjs --check   exit 1 when the committed file is out of date (no write)
// The output is deterministic (no dates), so an unchanged tree rewrites the same bytes.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { constLiteral, fileOutline, sections } from './lib/jsx-outline.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const OUT = path.join(ROOT, 'server', 'data', 'page-content.json')
/** Node reads these TypeScript files itself (types are stripped; they import nothing that needs a bundler). */
const load = (rel) => import(pathToFileURL(path.join(ROOT, rel)).href)
const json = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'))

/** Pages whose copy is read from their own TSX: path -> source file. */
const JSX_PAGES = {
  '/about': 'src/pages/About.tsx',
  '/pricing': 'src/pages/Pricing.tsx',
  '/status': 'src/pages/Status.tsx',
  '/widget': 'src/pages/widget/WidgetPage.tsx',
  '/analytics': 'src/pages/Products.tsx',
  '/ask': 'src/pages/ask/AskPage.tsx',
  '/links': 'src/pages/Links.tsx',
  '/score': 'src/pages/score/ScoreIndex.tsx',
  '/ecosystem': 'src/pages/Ecosystem.tsx',
  '/gully-id': 'src/pages/GullyId.tsx',
  '/tracker': 'src/pages/Tracker.tsx',
  '/services': 'src/pages/Services.tsx',
  '/legal': 'src/pages/legal/LegalIndex.tsx',
  '/terms': 'src/pages/legal/Terms.tsx',
  '/privacy': 'src/pages/legal/Privacy.tsx',
  '/legal/merchant-terms': 'src/pages/legal/MerchantTerms.tsx',
  '/legal/scan-terms': 'src/pages/legal/ScanTerms.tsx',
}
/** holdermaps.xyz pages whose copy is read from their own TSX: path -> [source file, the page's component]. Both
    policies live in one file, so each is read from its own component (server/seo.mjs serves them as
    `holdermaps:<path>`). */
const HM_JSX_PAGES = {
  '/terms': ['src/holdermaps/HmLegal.tsx', 'HmTermsPage'],
  '/privacy': ['src/holdermaps/HmLegal.tsx', 'HmPrivacyPage'],
}

/** Self-closing components that draw one fixed string, read from the file that draws them: <Mail /> is the contact
    address of src/pages/legal/kit.tsx (LEGAL.email), so a sentence ending in it is served whole. */
const TEXT = { Mail: constLiteral(path.join(ROOT, 'src/pages/legal/kit.tsx'), 'LEGAL')?.email }
if (!TEXT.Mail) throw new Error('src/pages/legal/kit.tsx: LEGAL.email not found (needed to pre-render <Mail />)')

const link = (d) => [d.to ?? d.href, d.label]
const sec = (h, { p = [], list = [], links = [], qa = [], level = 2 } = {}) => ({ h, level, p, list, links, qa })
/** A page's own headline (its h1, when it is plain text) and sentences, as sections. Links to this site's API are
    not page links. */
function fromJsx(file, within = null) {
  const { h1, sections: s } = sections(fileOutline(path.join(ROOT, file), within, TEXT))
  return { ...(h1 ? { h1 } : {}), sections: s.map((x) => sec(x.h, { level: x.level ?? 2, p: x.p, links: x.links.filter(([href]) => !href.startsWith('/api/')) })) }
}

export async function build() {
  const S = await load('src/content/seoPages.ts')
  const N = await load('src/content/nav.ts')
  const C = await load('src/terminal/catalog.ts')
  const H = await load('src/pages/hub/hubData.ts')
  const PS = await load('src/data/productStates.generated.ts')
  const P = await load('src/content/projects.ts')
  const K = await load('src/content/stockCopy.ts')
  const GC = await load('src/content/gullyCore.generated.ts')
  const B = await load('src/data/productBrands.ts')
  const A = await load('src/content/appServices.ts')
  const HOSTS = await load('server/hosts.mjs')

  /* No testnet on gullylabs.xyz (owner, 2026-12-01). A product that runs only on a test network has no page, title,
     body or list entry here: every link to it goes to its own site (C.productLink). server/hosts.mjs answers its old
     page with a 301 from the same list; the two must agree. */
  const PUB = C.PUBLIC_PRODUCTS
  const tnOnly = Object.fromEntries(C.PRODUCTS.filter(C.isTestnetOnly).map((p) => [p.slug, p.url]))
  if (JSON.stringify(Object.entries(tnOnly).sort()) !== JSON.stringify(Object.entries(HOSTS.TESTNET_PRODUCT_URLS).sort())) throw new Error('server/hosts.mjs TESTNET_PRODUCT_URLS differs from the testnet-only products of src/terminal/catalog.ts')
  const linkOf = (p) => C.productLink(p)
  /** A link's words: a testnet-only product's link says so. */
  const named = (p, text = p.name) => (C.isTestnetOnly(p) ? `${text} · ${/morionhq/.test(p.url) ? 'Coming soon' : 'Testnet'}` : text)

  /* ---- titles and descriptions ---- */
  const meta = {}
  for (const [p, e] of Object.entries(S.SEO_PAGES)) meta[p] = [S.fullTitle(p, e.title), e.description]
  for (const p of PUB) {
    const e = S.productSeo(p)
    meta[`/products/${p.slug}`] = [S.fullTitle('', e.title), e.description]
  }
  // The Peddle family's pages. (Gully Chain has its own site, gullychain.xyz.)
  const projects = P.projects.filter((p) => p.family === 'Peddle')
  for (const p of projects) {
    const e = S.projectSeo(p)
    meta[`/projects/${p.slug}`] = [S.fullTitle('', e.title), e.description]
  }
  const stocks = {}
  for (const key of Object.keys(S.STOCK_CHAIN_NAME)) {
    let rows = []
    try {
      rows = json(`server/data/${key}-stocks.json`).stocks
    } catch {
      /* no table: no pages for this chain */
    }
    stocks[key] = { name: S.STOCK_CHAIN_NAME[key], rows: rows.map((s) => [s.ticker, s.name, s.token, s.feed ?? null]) }
    for (const s of rows) {
      const e = S.stockSeo(key, s.ticker, s.name)
      meta[`/tracker/${key}/${s.ticker}`] = [S.fullTitle('', e.title), e.description]
    }
  }

  /* ---- header and footer ---- */
  // The footer is ONE catalog (src/content/nav.ts FOOTER_COLUMNS = server/data/footer.json; owner, 2026-12-08: no link
  // twice). The pre-render lists it the way server/seo.mjs draws its shell: the Company links, the product columns
  // (a group's name carries no "Testnet": only links may), then the Follow links.
  const col = (id) => N.FOOTER_COLUMNS.find((c) => c.id === id)
  const groups = N.FOOTER_COLUMNS.filter((c) => c.id === 'products' || c.tag).map((c) => ({ group: c.title, links: [...(c.href ? [[c.href, c.title]] : []), ...c.links.map(link)] }))
  const nav = {
    header: N.headerNav(false).map(link),
    headerHome: N.headerNav(true).map(link),
    footer: col('company').links.map(link),
    more: col('follow').links.map(link),
    legal: N.FOOTER_LEGAL.map(link),
    products: groups,
    tagline: N.FOOTER_TAGLINE,
    copy: `${N.FOOTER_COPY} · ${N.FOOTER_FIGURES}`,
  }

  /* ---- page bodies ---- */
  const body = {}
  for (const [p, file] of Object.entries(JSX_PAGES)) body[p] = fromJsx(file)
  for (const [p, [file, within]] of Object.entries(HM_JSX_PAGES)) body[`holdermaps:${p}`] = fromJsx(file, within)

  // /analytics: the page is drawn from one data object (ANALYTICS in src/pages/Products.tsx); the same object here.
  const an = constLiteral(path.join(ROOT, JSX_PAGES['/analytics']), 'ANALYTICS')
  if (!an?.lead || !an.features?.length || !an.how?.length) throw new Error('src/pages/Products.tsx: the ANALYTICS object was not found')
  body['/analytics'].sections.unshift(
    sec(null, { p: [an.lead], list: an.features.map((f) => `${f.title}: ${f.body}`) }),
    ...[an.live, an.figure].filter((x) => x?.title && x.body).map((x) => sec(x.title, { p: [x.body] })),
    sec(null, { list: an.how.map((h) => `${h.title}: ${h.body}`), p: an.licence ? [an.licence] : [] }),
  )

  // The landing (owner, 2026-11-20): only what the Gully Labs app offers, one section per service of the app.
  body['/'] = {
    h1: H.LANDING_HEADLINE.join(' '),
    sections: [
      sec(null, { p: [H.LANDING_LEDE] }),
      sec('Everything in the app', { p: ['Sign in once with a wallet or Oriden, then pick what you need.'] }),
      ...A.APP_SERVICES.map((v) => sec(v.title, { level: 3, p: [v.benefit, v.body], list: v.steps, links: [[v.href, v.cta], ...(v.docs ? [[v.docs, `${v.title}: docs`]] : [])] })),
      sec('Try it free, no account needed', { p: ['Open it without signing in.'], links: [['/tracker', 'Stock token tracker']] }),
      ...A.LANDING_TOOLS.map((v) => sec(v.title, { level: 3, p: [v.body], links: [[v.href, v.cta]] })),
      sec(A.LANDING_ZAYDEN.title, { p: [A.LANDING_ZAYDEN.body], links: [[A.LANDING_ZAYDEN.href, A.LANDING_ZAYDEN.cta]] }),
      sec('Questions', { p: [] }),
      ...A.LANDING_FAQ.map((v) => sec(v.q, { level: 3, p: [v.a] })),
      sec(null, { links: [['/projects', 'Every other Gully project'], ['/services', 'Development services'], ['/status', 'Live status']] }),
    ],
  }
  // /projects: every Gully project and product that is not a service of the app, with the Peddle family.
  body['/projects'] = {
    h1: 'Everything else we build and run.',
    sections: [
      sec(null, { p: ['Gully Core, Morion, kre8, payments, identity, RPC, data and games: each runs on its own site, and each is read live.'] }),
      sec('Products', { level: 3, links: PUB.filter((p) => !['ipfs'].includes(p.slug)).map((p) => [`/products/${p.slug}`, `${p.name}: ${p.line}`]) }),
      sec('On their own sites', { level: 3, links: C.PRODUCTS.filter(C.isTestnetOnly).map((p) => [p.url, named(p)]) }),
      sec('Peddle family', { level: 3, links: H.PEDDLE_FAMILY.map((p) => [`/projects/${p.page}`, `${p.name} (${p.kind}): ${p.line}`]) }),
    ],
  }

  // /downloads, /explain, /ai-tools (server/extra-pages.mjs): what crawlers read when the page is not drawn by the server.
  const { downloadsManifest } = await import('../server/downloads.mjs')
  const DLM = downloadsManifest()
  body['/downloads'] = {
    h1: 'Every download in one place.',
    sections: DLM.groups.filter((g) => g.items.length).map((g) => sec(g.title, { level: 2, list: g.items.map((i) => `${i.name}: ${i.state === 'soon' ? 'coming soon. ' + i.willDo : (i.summary ?? i.install ?? '') + (i.version ? '. Version ' + i.version + '.' : '')}`) })),
  }
  body['/explain'] = {
    h1: 'Explain a transaction in plain words.',
    sections: [sec(null, { p: ['Coming soon. Paste a transaction hash: the receipt, logs, method and token moves are read from the chain and priced in USD; Zayden, the Gully Labs assistant, writes them up, and every figure must come from the transaction. When Zayden is not answering, a fixed template writes the explanation from the same facts and the page says so.'] }), sec(null, { links: [['/ai-tools', 'Use Gully with AI tools'], ['/ask', 'Ask Zayden']] })],
  }
  body['/ai-tools'] = {
    h1: 'Use Gully with AI tools.',
    sections: [sec(null, { p: ['Zayden answers questions about every Gully product from the public docs today, on gullyai.xyz, in the docs and in Telegram. The Gully MCP server (read-only, for Claude, Cursor and other assistants), the Gully CLI and the Gully Dev Copilot editor extension are built and open as they are published. None of these tools can sign or send a transaction.'] }), sec(null, { links: [['https://gullyai.xyz', 'Ask Zayden'], ['/explain', 'Explain a transaction: coming soon'], ['/downloads', 'All downloads']] })],
  }
  // /services: every service with its deliverables and timeline.
  body['/services'].sections.push(...C.SERVICES.map((s) => sec(s.title, { level: 3, p: [s.desc, `Typical timeline: ${s.timeline}.`], list: s.deliverables, links: [[linkOf(C.productBySlug(s.proof)), named(C.productBySlug(s.proof), `Our own product that proves it: ${C.productBySlug(s.proof).name}`)]] })))

  // /ecosystem: the third-party services the code integrates with.
  // (ecosystem.ts imports the browser's host table, so its list is read as text, like the /links list below.)
  const ecoSrc = fs.readFileSync(path.join(ROOT, 'src/content/ecosystem.ts'), 'utf8')
  const integrations = [...ecoSrc.matchAll(/\{ id: '[^']+', name: '([^']+)', kind: '([^']+)', use: '([^']+)', where: '[^']*', href: '([^']+)' \}/g)].map((m) => [m[4], `${m[1]} (${m[2]}): ${m[3]}`])
  if (integrations.length < 8) throw new Error('src/content/ecosystem.ts: the integrations list was not found')
  body['/ecosystem'].sections.push(sec(null, { links: integrations }))

  // /tracker: every tracked stock token's own page, per chain.
  for (const [key, c] of Object.entries(stocks)) if (c.rows.length) body['/tracker'].sections.push(sec(c.name, { level: 3, links: c.rows.map(([ticker, name]) => [`/tracker/${key}/${ticker}`, `${ticker} · ${name}`]) }))

  // /links: the list itself (label, what it is, where it goes; the campaign tag is the page's own business).
  const linksSrc = fs.readFileSync(path.join(ROOT, JSX_PAGES['/links']), 'utf8')
  const hubLinks = [...linksSrc.matchAll(/label: '([^']+)', desc: '([^']+)', href: (?:utm\()?'([^']+)'/g)].map((m) => [m[3], `${m[1]}: ${m[2]}`])
  if (hubLinks.length < 10) throw new Error('src/pages/Links.tsx: the link list was not found')
  // the projects and their official links (generated from the registry)
  const projSrc = fs.readFileSync(path.join(ROOT, 'src/data/projectLinks.generated.ts'), 'utf8')
  for (const p of JSON.parse(projSrc.slice(projSrc.indexOf('Project[] = ') + 'Project[] = '.length))) body['/links'].sections.push(sec(p.name, { level: 3, links: p.links.map((l) => [l.url, `${p.name} ${l.label}${l.kind === 'site' ? `: ${p.line}` : ''}`]) }))
  body['/links'].sections.push(sec(null, { links: hubLinks }))

  // One page per product.
  const idx = (i) => PUB[(i + PUB.length) % PUB.length]
  PUB.forEach((p, i) => {
    const svc = C.SERVICES.find((s) => s.key === C.SERVICE_FOR[p.slug])
    body[`/products/${p.slug}`] = {
      h1: p.name,
      crumbs: [['/projects', 'Projects']],
      sections: [
        sec(null, {
          // (The line itself is the page's description, served just above.)
          p: [`${C.runsLine(p)}.`],
          links: [[p.url, p.cta ?? `Open ${p.urlLabel}`], ...(p.cta2 ? [[p.cta2[1], p.cta2[0]]] : []), ...(p.docs ? [[p.docs, `${p.name} docs`]] : [])],
        }),
        sec(C.PRODUCT_SECTIONS.features, { list: p.features.map((f) => `${f.t}: ${f.d}`) }),
        sec(C.PRODUCT_SECTIONS.how, { list: p.how.map(([t, d]) => `${t}: ${d}`) }),
        // A product with a live price table (read from /api/plans in the browser) shows no typed price here.
        ...(p.pricing === 'security' || p.pricing === 'holders' ? [] : [sec(C.PRODUCT_SECTIONS.pricing, { p: [C.pricingNote(p)] })]),
        sec(C.PRODUCT_SECTIONS.faq, { qa: C.productFaq(p) }),
        sec(C.PRODUCT_SECTIONS.links, { links: [['/status', 'Status of every Gully service'], ...(svc ? [[`/services?service=${svc.key}#contact`, `Service: ${svc.title}`]] : []), [`/products/${idx(i - 1).slug}`, idx(i - 1).name], ['/products', 'All products'], [`/products/${idx(i + 1).slug}`, idx(i + 1).name]] }),
      ],
    }
  })
  const product = Object.fromEntries(PUB.map((p) => [p.slug, { name: p.name, line: p.line, url: p.url, urlLabel: p.urlLabel, cta: p.cta ?? null, cta2: p.cta2 ?? null, docs: p.docs ?? null, group: p.group, hub: p.hub, og: p.og, category: p.category, features: p.features, how: p.how, price: C.pricingNote(p), faq: C.productFaq(p) }]))

  // One page per Peddle project.
  for (const p of projects) {
    body[`/projects/${p.slug}`] = {
      h1: p.name,
      sections: [sec(null, { p: [`${p.tag} · ${p.status} · ${p.chains.join(', ')}`], list: p.built, links: [[p.url, `Open ${p.name}`], ['/ecosystem', 'Every Gully Labs project']] })],
    }
  }
  const project = Object.fromEntries(projects.map((p) => [p.slug, { name: p.name, url: p.url, tag: p.tag }]))

  // Nothing may be empty, repeated or left with a runtime gap.
  for (const [p, b] of Object.entries(body)) {
    // holdermaps:<path> bodies take their title and description from server/seo.mjs (HM_LEGAL), not seoPages.ts.
    if (!meta[p] && !p.startsWith('holdermaps:')) throw new Error(`${p}: a page body with no title and description in src/content/seoPages.ts`)
    b.sections = b.sections.filter((s) => s.p.length || s.list.length || s.links.length || s.qa.length)
    if (!b.sections.length) throw new Error(`${p}: nothing could be read from its source`)
  }
  for (const p of Object.keys(meta)) if (!body[p] && !p.startsWith('/tracker/')) throw new Error(`${p}: a title with no page body`)

  // The landing (server/landing.mjs): the same words and marks the current landing uses.
  const statusWord = (p) => H.STATUS_LABEL[p.status]
  // `fact`: the card's fixed line when no live figure is worth showing.
  const FACT = { id: 'Passkeys, wallets, email', pay: 'Checkout and x402', chain: 'Arbitrum Orbit L3', rpc: 'One key, every network', security: 'Scan, score, monitor', studio: 'Web and phone', ai: 'Zayden assistant' }
  const productCard = (p) => ({ key: p.key, name: p.name, line: p.line, icon: p.icon, label: statusWord(p), fact: FACT[p.key], href: linkOf(C.productBySlug(p.page)) })
  const chainProduct = (slug, key, label, fact) => {
    const p = C.productBySlug(slug)
    return { key, name: p.name, line: p.short, icon: B.PRODUCT_BRANDS[key].icon.src, label, fact, href: `/products/${slug}` }
  }
  const landing = {
    headline: H.LANDING_HEADLINE,
    lede: H.LANDING_LEDE,
    latest: H.LATEST,
    appServices: A.APP_SERVICES,
    tools: A.LANDING_TOOLS,
    zayden: A.LANDING_ZAYDEN,
    family: A.LANDING_FAMILY,
    faq: A.LANDING_FAQ,
    // Morion Safe and Gully Core: state and chains from the Gully Core manifest reading (src/content/gullyCore.generated.ts).
    products: [...H.HUB_PRODUCTS.map(productCard), chainProduct('safe', 'multisig', PS.stateWord('multisig'), GC.GULLY_CORE.multisigChains.filter((n) => !/test\s?net/i.test(n)).map((n) => n.replace(/ (Network|Chain)$/, '')).join(' · ')), chainProduct('gully-core', 'core', PS.stateWord('gully-core'), `${GC.GULLY_CORE.liveMainnets.length} mainnets · ${GC.GULLY_CORE.builderFeePct}% for builders`)],
    peddle: H.PEDDLE_FAMILY.map((p) => ({ key: p.key, name: p.name, line: p.line, icon: p.logo, kind: p.kind, fact: P.projects.find((x) => x.slug === p.page).chains.join(', '), href: `/projects/${p.page}` })),
  }

  // For JSON-LD: the landing's product list (name, own site) and the services (name, one line).
  const hub = [...H.HUB_PRODUCTS, ...H.PEDDLE_FAMILY].map((p) => [p.name, p.url])
  const services = C.SERVICES.map((s) => [s.title, s.desc])
  // The product brand registry (src/data/productBrands.ts): the server-drawn pages and GET /api/brands read it here.
  // tendra: the Tendra entry the server swaps in for `pay` when TENDRA_BRAND is on (server/tendra-brand.mjs).
  return { version: 1, brands: B.PRODUCT_BRANDS, tendra: { pay: B.TENDRA_PAY_BRAND }, nav, meta, stocks, stockCopy: K.STOCK_COPY, product, project, hub, services, landing, body }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const text = JSON.stringify(await build(), null, 1) + '\n'
  const current = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : null
  if (process.argv.includes('--check')) {
    console.log(current === text ? 'page content is up to date' : 'page content is OUT OF DATE: run node scripts/build-page-content.mjs and commit server/data/page-content.json')
    process.exit(current === text ? 0 : 1)
  }
  if (current === text) console.log('page content unchanged')
  else {
    fs.writeFileSync(OUT, text)
    console.log(`page content written: ${Object.keys(JSON.parse(text).meta).length} pages, ${text.length} bytes -> ${path.relative(ROOT, OUT)}`)
  }
}

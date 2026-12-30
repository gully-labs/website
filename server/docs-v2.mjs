// docs.gullylabs.xyz on the Gully Labs Design System v2 (owner approval 2026-12-21; approved screen gully-protocol
// design/gullylabs-v2-2026-12-21/screen-docs.html): the one app shell of kit 2.2.0 (sidebar with search, Help and theme; top bar; phone tabs and
// menu, Ctrl K palette) around two server pages: the docs home (every product's own docs host and status from the Gully
// registry, server/docs-home.mjs docsMap) and the guide "Use the Gully Labs UI kit" (/ui-kit). Pure: the HTML is drawn
// here so the first paint has the whole shell (no layout shift); public/docs-v2/docs-v2.js adds the phone tabs, the
// palette, copy buttons and the guide's live example tile (RouterHouse volume per day from /api/labs/stats, real data).
// Styles: public/gully-v3 (byte-identical package) + public/docs-v2/docs-v2.css (tokens only, v2-system check).
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { docsMap } from './docs-home.mjs'
import { ANALYTICS } from './corporate.mjs'
import { STATE_WORD } from './product-state.mjs'

const V2 = '/gully-v3/'
/** The kit's own version, from the files the guide hands out: the built site in the image, public/ in a checkout.
    Not readable = '' and the guide leaves the version out; it must never stop the server from starting. */
const KIT = (() => {
  for (const f of [process.env.DIST_DIR && path.resolve(process.env.DIST_DIR, 'gully-v3/shell.json'), new URL('../public/gully-v3/shell.json', import.meta.url)].filter(Boolean)) {
    try {
      const v = JSON.parse(readFileSync(f, 'utf8')).version
      if (v) return String(v)
    } catch {
      /* next */
    }
  }
  return ''
})()
const M = '/corp/marks/'
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const json = (o) => JSON.stringify(o).replace(/</g, '\\u003c')
const host = (u) => String(u || '').replace(/^https?:\/\//, '').replace(/\/$/, '')
const ic = (n, c = '') => `<i data-i="${n}"${c ? ` class="${c}"` : ''}></i>`
const WORD = STATE_WORD
const TONE = { live: 'good' }
const GROUP = { trade: 'Trade', pay: 'Pay', identity: 'Identity', ai: 'AI', chain: 'Chain', data: 'Data', creators: 'Creators' }
const markOf = (r, cls = 'sm') => `<span class="mark ${cls}"><img src="${M}${esc(r.mark?.dark ?? 'labs-mark-reversed.svg')}" alt="" width="20" height="20" loading="lazy"></span>`

export const GUIDES = [
  ['/integrate', 'zap', 'Integrate in 5 minutes', 'Packages, scripts and public APIs'],
  ['/api', 'code', 'API reference', 'The Gully Labs REST API'],
  ['/changelog', 'file-text', 'Changelog', 'What shipped, and when'],
]

/** Every page of this docs site and the headings inside it, for the search: read from the index the build writes from the
    pages themselves (scripts/build-ask-index.mjs), so a new page is found without a list to keep. Pages about retired
    products, and headings that carry an old product name, are left out. */
const DOCS_ORIGIN = 'https://docs.gullylabs.xyz'
let pageItems = null
export function docsPages() {
  if (pageItems) return pageItems
  const { chunks } = JSON.parse(readFileSync(new URL('./data/ask-index.json', import.meta.url), 'utf8'))
  const old = /holder ?map|deepcore|gully pay|gully rpc|gully chain|\(retired\)/i
  const at = new Map()
  for (const c of chunks) {
    if (c.source !== 'Docs' || !c.url.startsWith(`${DOCS_ORIGIN}/`)) continue
    const href = c.url.slice(DOCS_ORIGIN.length)
    const [page, hash] = href.split('#')
    if (page === '/' || old.test(c.title)) continue
    if (!at.has(page) && !hash) at.set(page, { group: 'Pages', label: c.title, icon: 'file-text', href: page, hint: '' })
    if (hash && c.section && !old.test(c.section)) at.set(href, { group: 'On a page', label: c.section, icon: 'file-text', href, hint: c.title, deep: true })
  }
  const all = [...at.values()]
  return (pageItems = [...all.filter((x) => !x.deep), ...all.filter((x) => x.deep)])
}

/** Sidebar items (the same list feeds the phone menu and the palette): server/data/docs-nav.json, the one menu of the
    docs home and of every other docs page (src/docs/DocsLayout.tsx), with the product docs from the registry. */
const NAV = JSON.parse(readFileSync(new URL('./data/docs-nav.json', import.meta.url), 'utf8'))
function items(map, on) {
  const page = (p) => ({ label: p.label, icon: p.icon, href: `/${p.slug}`, on: on === (p.slug || 'home') })
  return [
    page(NAV.start),
    ...NAV.groups.map((g) => ({ group: g.title, icon: g.icon, open: g.pages.some((p) => p.slug === on), children: g.pages.filter((p) => !p.hidden).map(page) })),
    { group: NAV.products.title, icon: NAV.products.icon, open: false, children: map.withDocs.map((r) => ({ label: r.name, mark: `${M}${r.mark?.dark ?? 'labs-mark-reversed.svg'}`, href: `${r.docs}/`, ext: true })) },
    ...NAV.end.map((l) => ({ ...l, ext: true })),
    ...NAV.foot.map((l) => ({ ...l, ext: true, foot: true })),
  ]
}

/** Server port of GL.sidebar (same markup, so gl.css styles it and nothing moves when the script runs). */
function sidebar(list) {
  const item = (x) => `<a href="${esc(x.href)}"${x.ext ? ' target="_blank" rel="noopener"' : ''} class="${x.on ? 'on' : ''}"${x.on ? ' aria-current="page"' : ''} aria-label="${esc(x.label)}${x.ext ? ' (opens in a new tab)' : ''}" title="${esc(x.label)}">${x.mark ? `<span class="mark sm"><img src="${esc(x.mark)}" alt=""></span>` : ic(x.icon)}<span>${esc(x.label)}</span>${x.ext ? ic('external-link', 'ext') : ''}</a>`
  const main = list.filter((x) => !x.foot), foot = list.filter((x) => x.foot)
  return `<a class="brand" href="https://gullylabs.xyz/" aria-label="Gully Labs home"><img src="${V2}assets/kit/mark-reversed.svg" alt="Gully Labs" class="logo-d" width="29" height="28"><img src="${V2}assets/kit/mark-color.svg" alt="Gully Labs" class="logo-l" width="29" height="28"></a><div class="surface">Docs</div><button type="button" class="search" data-palette aria-label="Search" title="Search (Ctrl K)">${ic('search')}<span>Search</span><kbd>Ctrl K</kbd></button>
<nav class="nav" aria-label="Docs">${main.map((x, gi) => (x.group ? `<button type="button" class="g" aria-expanded="${!!x.open}" aria-controls="sg-${gi}" aria-label="${esc(x.group)}" title="${esc(x.group)}">${ic(x.icon)}<span>${esc(x.group)}</span>${ic('chevron-right', 'chev s16')}</button><div class="sub" id="sg-${gi}"><div>${x.children.map(item).join('')}</div></div>` : item(x))).join('')}</nav><div class="side-foot"><nav class="nav" aria-label="Help">${foot.map(item).join('')}</nav><div class="tgl" data-theme-toggle data-compact></div></div>`
}

function shell(head, { on, crumb, list, body, analytics, boot }) {
  return `<!doctype html><html lang="en" data-theme="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${head}
<script src="${V2}theme-boot.js"></script>
<link rel="preload" href="${V2}assets/fonts/inter-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${V2}tokens.css"><link rel="stylesheet" href="${V2}gl.css"><link rel="stylesheet" href="${V2}site.css"><link rel="stylesheet" href="/docs-v2/docs-v2.css">${analytics ? ANALYTICS : ''}</head>
<body class="v2" data-page="docs-${on}">
<a class="sr skip" href="#main">Skip to content</a>
<div class="app"><aside class="side" id="side">${sidebar(list)}</aside><div class="main"><header class="top">
  <a class="phone-only brand-sm" href="/" aria-label="Docs home"><img class="logo-d" src="${V2}assets/kit/mark-reversed.svg" alt="" width="25" height="24"><img class="logo-l" src="${V2}assets/kit/mark-color.svg" alt="" width="25" height="24"><b>Docs</b></a>
  <span class="crumb desk-only"><b class="tool">Docs</b>${crumb ? `${ic('chevron-right', 's16')}<span aria-current="page">${esc(crumb)}</span>` : ''}</span><span class="sp"></span>
  <button type="button" class="btn icon ghost phone-only" data-palette aria-label="Search">${ic('search')}</button>
  <a class="btn primary desk-only" href="https://app.gullylabs.xyz/" target="_blank" rel="noopener">${ic('arrow-up-right', 's16')}Open app</a>
</header><main class="page" id="main">${body}</main>
<footer class="dfoot"><img class="logo-d" src="${V2}assets/kit/mark-reversed.svg" alt="" width="21" height="20"><img class="logo-l" src="${V2}assets/kit/mark-color.svg" alt="" width="21" height="20"><span>© 2026 Gully Labs</span><a href="mailto:team@gullylabs.xyz">${ic('mail', 's16')}team@gullylabs.xyz</a><a href="https://gullylabs.xyz/projects">${ic('boxes', 's16')}All projects</a><a href="mailto:team@gullylabs.xyz?subject=Problem%20on%20docs.gullylabs.xyz">${ic('message-circle', 's16')}Report a problem</a><a href="https://gullylabs.xyz/terms">${ic('file-text', 's16')}Terms</a><a href="https://gullylabs.xyz/privacy">${ic('lock', 's16')}Privacy</a><a href="https://gullylabs.xyz/legal">${ic('scale', 's16')}Legal</a><a href="https://gullylabs.xyz/" aria-label="Powered by Gully Labs"><img class="logo-d" src="/brand/kit/powered-by-clear-white.svg" alt="Powered by Gully Labs" width="119" height="30"><img class="logo-l" src="/brand/kit/powered-by-clear-navy.svg" alt="" width="119" height="30"></a></footer>
</div></div>
<script type="application/json" id="docs-boot">${json(boot)}</script>
<script src="${V2}assets/vendor/lucide-icons.js"></script><script src="${V2}gl.js"></script><script src="/docs-v2/docs-v2.js"></script>
</body></html>`
}

const bootOf = (list, on) => ({
  on,
  tabs: [{ label: 'Start', icon: 'rocket', href: '/', on: on === 'home' }, { label: 'UI kit', icon: 'boxes', href: '/ui-kit', on: on === 'ui-kit' }, { label: 'Status', icon: 'activity', href: 'https://status.gullylabs.xyz/' }, { label: 'More', menu: true }],
  items: list,
  palette: withPages(list.flatMap((x) => (x.group ? x.children.map((c) => ({ group: x.group, label: c.label, icon: c.icon, mark: c.mark, href: c.href, hint: c.ext ? host(c.href) : '' })) : [{ group: 'Docs', label: x.label, icon: x.icon, href: x.href }]))).concat({ group: 'Ask', label: 'Ask Zayden', icon: 'sparkles', href: 'https://gullylabs.xyz/ask', hint: 'Ask a question', always: true }),
})
/** The menu's own rows first, then every page it does not already name. */
const withPages = (rows) => [...rows, ...docsPages().filter((p) => !rows.some((r) => r.href === p.href))]

/** docs.gullylabs.xyz home. `map` is injectable for tests. */
export function renderDocsHomeV2(head, { map = docsMap(), analytics = true } = {}) {
  const list = items(map, 'home')
  const card = (r) => {
    const st = WORD[r.status] ?? r.status
    return `<a class="pcard" href="${esc(r.docs)}/" target="_blank" rel="noopener" data-product="${esc(r.id)}" aria-label="${esc(r.name)} docs, ${esc(host(r.docs))}">${markOf(r, 'lg')}<span class="pc-b"><b>${esc(r.name)}</b><small>${esc(r.line || r.note)}</small></span><span class="pc-f"><span class="chip ${TONE[r.status] ?? 'soon'}" data-status="${esc(r.status)}"${r.note ? ` title="${esc(r.note)}"` : ''}>${ic(r.status === 'live' ? 'circle-check' : 'clock')}${esc(st)}</span><span class="ink3 host">${esc(host(r.docs))}${ic('arrow-up-right', 's16')}</span></span></a>`
  }
  // Beside the intro: the docs sites counted by their registry status (no figure that the registry does not give).
  const counts = {}
  for (const r of map.withDocs) counts[r.status] = (counts[r.status] ?? 0) + 1
  const sumRows = Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([s, n]) => `<li><span class="chip ${TONE[s] ?? 'soon'}">${ic(s === 'live' ? 'circle-check' : 'clock', 's16')}${esc(WORD[s] ?? s)}</span><b class="num">${n}</b></li>`)
  if (map.noDocs.length) sumRows.push(`<li><span class="chip">${ic('info', 's16')}No docs site yet</span><b class="num">${map.noDocs.length}</b></li>`)
  const summary = `<aside class="isum" aria-label="Docs sites by status"><p class="ink3">${ic('layers', 's16')}Docs sites</p><ul>${sumRows.join('')}</ul><small class="ink3">Gully registry${map.sha ? ` · ${esc(String(map.sha).slice(0, 7))}` : ''}</small></aside>`
  const body = `<div class="dwrap">
  <div class="intro-row">
  <section class="intro"><p class="kick ink3">${ic('book-open', 's16')}Gully Labs docs</p><div class="page-h"><h1>Docs for every Gully Labs product</h1><p>Each product keeps its docs on its own site. The status is the product's own, from the Gully registry.</p></div></section>${summary}</div>
  <section aria-labelledby="g-docs"><div class="sec-h"><h2 id="g-docs">Product docs</h2><span class="chip">${map.withDocs.length} sites</span></div>
    <div class="pgrid">${map.withDocs.map(card).join('')}</div>
    ${map.noDocs.length ? `<p class="nodocs ink3">${ic('info', 's16')}No docs site yet: ${map.noDocs.map((r) => `<a href="${esc(r.site)}/" target="_blank" rel="noopener">${esc(r.name)}</a>`).join(', ')}.</p>` : ''}</section>
  <section aria-labelledby="g-here"><div class="sec-h"><h2 id="g-here">On this site</h2></div>
    <div class="bgrid">${[['/ui-kit', 'boxes', 'Use the Gully Labs UI kit', 'Tokens, parts and charts for any page'], ...GUIDES].map(([h, i, t, d]) => `<a class="bcard" href="${h}"><span class="ic">${ic(i)}</span><b>${esc(t)}</b><small>${esc(d)}</small></a>`).join('')}</div></section>
</div>`
  return shell(head, { on: 'home', crumb: 'Start here', list, body, analytics, boot: bootOf(list, 'home') }).replace('<body class="v2"', `<body class="v2" data-registry-sha="${esc(String(map.sha ?? '').slice(0, 12))}"`)
}

/** The UI kit guide (the approved docs screen). Every word is about files that ship in public/gully-v3. */
export function renderUiKitGuide(head, { map = docsMap(), analytics = true, version = KIT } = {}) {
  const list = items(map, 'ui-kit')
  const code = (lang, txt) => `<div class="code"><div class="code-h"><span>${lang}</span><button type="button" class="btn ghost cp" aria-label="Copy code">${ic('copy', 's16')}Copy</button></div><pre><code>${esc(txt)}</code></pre></div>`
  const opts = [['label', 'Text', 'What the number is, in plain words'], ['data', 'Number list', 'Recent values, oldest first'], ['fmt', 'Function', 'Turns a value into text'], ['icon', 'Icon name', 'Lucide name shown before the label'], ['sub', 'Text', 'One line under the value'], ['spark', 'Yes or no', 'Hide the sparkline with false']]
  const body = `<div class="doc">
  <article class="doc-main">
    <div class="crumbs ink3">${ic('book-open', 's16')}Design system${ic('chevron-right', 's16')}<b>UI kit</b></div>
    <div class="page-h"><h1>Use the Gully Labs UI kit</h1><p>Add the kit to a page, then build with its parts. Every Gully Labs surface uses the same files.</p></div>
    <div class="meta"><span class="chip">${ic('clock')}4 min read</span>${version ? `<span class="chip">${ic('package')}Version ${esc(version)}</span>` : ''}</div>
    <h2 id="s1"><span class="stepn">1</span>Add the files</h2>
    <p>Link the stylesheets and the scripts. They work offline, with no build step.</p>
    ${code('HTML', `<link rel="stylesheet" href="/gully-v3/tokens.css">\n<link rel="stylesheet" href="/gully-v3/gl.css">\n<script src="/gully-v3/assets/vendor/lucide-icons.js"></script>\n<script src="/gully-v3/gl.js"></script>`)}
    <h2 id="s2"><span class="stepn">2</span>Set the theme before paint</h2>
    <p>Dark is the default. Load this first in the head so the page never flashes.</p>
    ${code('HTML', '<script src="/gully-v3/theme-boot.js"></script>')}
    <div class="callout">${ic('info')}<div><b>Show the toggle</b><p>Every surface shows Dark, Light and System. Add <code>data-theme-toggle</code> to any element, then call <code>GL.boot()</code>.</p></div></div>
    <h2 id="s3"><span class="stepn">3</span>Add a live stat tile</h2>
    <p>A tile takes a label, a series and a format. Push a new value and the sparkline moves.</p>
    ${code('JavaScript', `const tile = GL.kpi(el, {\n  label: "RouterHouse volume, per day",\n  data: lastDays,\n  fmt: GL.usd\n});\ntile.push(next);`)}
    <div class="example"><div class="ex-h ink3">${ic('eye', 's16')}Result<span class="sp"></span><span class="ink3" data-ex-src>Reading /api/labs/stats</span></div><div class="ex-tile" data-ex></div></div>
    <h2 id="s4">Options</h2>
    <div class="pane"><div class="tbl-wrap"><table class="tbl"><caption class="sr">Stat tile options</caption><thead><tr><th>Option</th><th>Type</th><th>What it does</th></tr></thead><tbody>${opts.map((r) => `<tr><td><code>${r[0]}</code></td><td>${r[1]}</td><td>${r[2]}</td></tr>`).join('')}</tbody></table></div></div>
    <h2 id="s5">Every part</h2>
    <p>Nav, top bar, phone menu, command palette, stat tiles, charts, tables, toasts, modals, tour, empty states, wallet cards, chain marks, progress rings and the theme toggle. Each part, its options and its markup are listed in the kit's README, next to the files.</p>
    <div class="pn"><a href="/" class="btn">${ic('chevron-left', 's16')}Start here</a><a href="/integrate" class="btn">Integrate in 5 minutes${ic('chevron-right', 's16')}</a></div>
    <div class="fb"><span>Something missing on this page?</span><a class="btn" href="mailto:team@gullylabs.xyz?subject=UI%20kit%20guide">${ic('mail', 's16')}Tell us</a></div>
  </article>
  <aside class="toc desk-only" aria-label="On this page"><b>On this page</b><a href="#s1" class="on">Add the files</a><a href="#s2">Set the theme</a><a href="#s3">Add a live stat tile</a><a href="#s4">Options</a><a href="#s5">Every part</a><div class="toc-ill"><div class="owl-plate"><img src="${V2}assets/kit/owl-tablet.png" alt="" width="520" height="780" loading="lazy"></div><p class="ink3">Stuck? Write to team@gullylabs.xyz</p></div></aside>
</div>`
  return shell(head, { on: 'ui-kit', crumb: 'UI kit', list, body, analytics, boot: bootOf(list, 'ui-kit') })
}

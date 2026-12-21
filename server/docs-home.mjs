// docs.gullylabs.xyz home (stale audit 2026-12-20 row 10): the Gully Labs docs home in the A · Board look of gullylabs.xyz
// (design gully-protocol design/gullylabs-corporate-2026-12-18). It links every product's own docs host and status
// straight from the Gully registry (server/data/registry-products.json, vendored from gully-ops
// stack/registry/products.json by scripts/sync-registry-products.mjs): no hand list, no retired product, no old name.
// Names, docs hosts, sites and status words are the registry's; the short line and the mark come from
// server/data/labs-products.json (the home board's list, itself checked against the registry by scripts/test-corporate.mjs).
// Dark by default with the Dark -> Light -> System toggle (THEME_BOOT in /landing/fx.js, before the first paint; the CSP
// refuses inline scripts). The tracker guides keep their own pages on this host (/methodology, /api, ...); the home
// page is only the map of the docs.
import fs from 'node:fs'
import { ANALYTICS } from './corporate.mjs'

const read = (f) => JSON.parse(fs.readFileSync(new URL(`./data/${f}`, import.meta.url), 'utf8'))
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const host = (u) => String(u || '').replace(/^https:\/\//, '').replace(/\/$/, '')

// Lucide (ISC) paths, the same set public/corp/icons.js draws.
const ICONS = {
  book: '<path d="M12 7v14"/><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/>',
  arrow: '<path d="M7 7h10v10"/><path d="M7 17 17 7"/>',
  moon: '<path d="M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401"/>',
  globe: '<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>',
  activity: '<path d="M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2"/>',
  pen: '<path d="M12 20h9"/><path d="M16.376 3.622a1 1 0 0 1 3.002 3.002L7.368 18.635a2 2 0 0 1-.855.506l-2.872.838a.5.5 0 0 1-.62-.62l.838-2.872a2 2 0 0 1 .506-.854z"/>',
  code: '<path d="m16 18 6-6-6-6"/><path d="m8 6-6 6 6 6"/>',
  plug: '<path d="M12 22v-5"/><path d="M9 8V2"/><path d="M15 8V2"/><path d="M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z"/>',
  history: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/>',
  mail: '<rect width="20" height="16" x="2" y="4" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>',
  grid: '<rect width="7" height="7" x="3" y="3" rx="1"/><rect width="7" height="7" x="14" y="3" rx="1"/><rect width="7" height="7" x="14" y="14" rx="1"/><rect width="7" height="7" x="3" y="14" rx="1"/>',
}
const I = (n, c = 's16') => `<svg class="ico ${c}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n]}</svg>`

const WORD = { live: 'Live', launching: 'Launching', soon: 'Soon', beta: 'Beta', paused: 'Paused' }
const GROUP = { trade: 'Trade', pay: 'Pay', identity: 'Identity', ai: 'AI', chain: 'Chain', data: 'Data', creators: 'Creators' }
const GROUP_ORDER = Object.keys(GROUP)

/** The docs map from the registry: every product with its own docs host (not retired, not this site), in the home board's
    group order; and the products that have a site but no docs host yet. `reg` and `board` are injectable for tests. */
export function docsMap({ reg = read('registry-products.json'), board = read('labs-products.json') } = {}) {
  const byReg = new Map(board.products.map((b) => [b.registry, b]))
  const active = reg.products.filter((p) => p.status !== 'retired' && p.id !== 'gully-labs')
  const row = (p) => {
    const b = byReg.get(p.id)
    return { id: p.id, name: p.name, status: p.status, note: p.statusNote ?? '', site: p.site ?? null, docs: p.docs ?? null, line: b?.line ?? '', group: b?.group ?? 'more', mark: b?.mark ?? null }
  }
  const rank = (r) => { const g = GROUP_ORDER.indexOf(r.group); const i = board.products.findIndex((b) => b.registry === r.id); return (g < 0 ? 99 : g) * 100 + (i < 0 ? 99 : i) }
  const withDocs = active.filter((p) => p.docs).map(row).sort((a, b) => rank(a) - rank(b))
  const noDocs = active.filter((p) => !p.docs && p.site).map(row).sort((a, b) => rank(a) - rank(b))
  const self = reg.products.find((p) => p.id === 'gully-labs')
  return { withDocs, noDocs, self, sha: reg.sha256 }
}

const mark = (r) => (r.mark
  ? `<img class="on-dark" src="/corp/marks/${esc(r.mark.dark)}" alt="" width="32" height="32" loading="lazy"><img class="on-light" src="/corp/marks/${esc(r.mark.light)}" alt="" width="32" height="32" loading="lazy">`
  : '<img class="on-dark" src="/corp/marks/labs-mark-reversed.svg" alt="" width="32" height="32" loading="lazy"><img class="on-light" src="/corp/marks/labs-mark-color.svg" alt="" width="32" height="32" loading="lazy">')

function card(r) {
  const st = WORD[r.status] ?? r.status
  return `<li class="dc"><a class="dc-main" href="${esc(r.docs)}/" target="_blank" rel="noopener" data-product="${esc(r.id)}">
      <span class="dc-mark">${mark(r)}</span>
      <span class="dc-body"><span class="dc-kick">${esc(GROUP[r.group] ?? 'More')}</span><span class="dc-name">${esc(r.name)}</span><span class="dc-line">${esc(r.line || r.note)}</span></span>
      <span class="dc-go">${I('arrow')}<span class="sr"> (opens in a new tab)</span></span></a>
    <div class="dc-meta"><span class="chip ${esc(r.status)}" title="${esc(r.note)}"><i></i>${esc(st)}</span><span class="dc-host num">${esc(host(r.docs))}</span>${r.site ? `<a class="dc-site" href="${esc(r.site)}/" target="_blank" rel="noopener">${I('globe')}Site<span class="sr"> of ${esc(r.name)} (opens in a new tab)</span></a>` : ''}</div>
    <p class="dc-note">${esc(r.note)}</p></li>`
}

/** The page. `map` is injectable for tests. */
export function renderDocsHome(head, { map = docsMap(), analytics = true } = {}) {
  const groups = [`<section class="grp" aria-labelledby="g-docs"><h2 id="g-docs">Product docs · ${map.withDocs.length}</h2><ul class="cards">${map.withDocs.map(card).join('')}</ul></section>`]
  const nodocs = map.noDocs.length
    ? `<p class="nodocs">No docs site yet: ${map.noDocs.map((r) => `<a href="${esc(r.site)}/" target="_blank" rel="noopener">${esc(r.name)}</a>`).join(', ')}.</p>`
    : ''
  const guides = [
    ['/integrate', 'plug', 'Integrate in 5 minutes', 'Packages, scripts and public APIs'],
    ['/api', 'code', 'API reference', 'The Gully Labs REST API'],
    ['/changelog', 'history', 'Changelog', 'What shipped, and when'],
  ].map(([h, i, t, d]) => `<li><a href="${h}">${I(i, '')}<span><b>${t}</b><small>${d}</small></span></a></li>`).join('')
  return `<!doctype html><html lang="en" data-theme="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${head}
<meta name="theme-color" content="#06080D"><script src="/landing/fx.js"></script>
<link rel="preload" href="/corp/fonts/figtree-latin-500.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/corp/docs-home.css">${analytics ? ANALYTICS : ''}</head>
<body data-page="docs-home" data-registry-sha="${esc(String(map.sha ?? '').slice(0, 12))}">
<a class="sr skip" href="#main">Skip to content</a>
<header class="top"><div class="wrap">
  <a class="brand" href="https://gullylabs.xyz/" aria-label="Gully Labs home"><img class="on-dark" src="/corp/marks/labs-logotype-reversed.svg" alt="Gully Labs" width="132" height="24"><img class="on-light" src="/corp/marks/labs-logotype-color.svg" alt="Gully Labs" width="132" height="24"></a>
  <span class="tag">${I('book')}Docs</span>
  <nav class="acts" aria-label="Gully Labs">
    <a class="btn ghost hide-s" href="https://blog.gullylabs.xyz/" target="_blank" rel="noopener">${I('pen')}Blog</a>
    <a class="btn ghost hide-s" href="https://status.gullylabs.xyz/" target="_blank" rel="noopener">${I('activity')}Status</a>
    <button class="btn icon" type="button" data-theme-toggle aria-label="Theme: Dark. Change theme">${I('moon', '')}<span class="sr" data-theme-word>Dark</span></button>
    <a class="btn solid" href="https://app.gullylabs.xyz/" target="_blank" rel="noopener">${I('arrow')}Open app</a>
  </nav>
</div></header>
<main id="main" class="wrap">
  <section class="intro" aria-labelledby="h"><h1 id="h">Docs for every Gully Labs product</h1>
    <p>Each product keeps its docs on its own site. Pick one below; the status is the product's own.</p></section>
  ${groups.join('\n  ')}
  ${nodocs}
  <section class="grp here" aria-labelledby="g-here"><h2 id="g-here">On this site</h2><ul class="guides">${guides}</ul></section>
</main>
<footer class="foot"><div class="wrap"><img class="on-dark" src="/corp/marks/labs-mark-reversed.svg" alt="" width="20" height="20"><img class="on-light" src="/corp/marks/labs-mark-color.svg" alt="" width="20" height="20"><span>© 2026 Gully Labs</span>
  <a href="mailto:team@gullylabs.xyz">${I('mail')}team@gullylabs.xyz</a><a href="https://gullylabs.xyz/projects">${I('grid')}All projects</a><a href="https://status.gullylabs.xyz/" target="_blank" rel="noopener">${I('activity')}Status</a><a href="mailto:team@gullylabs.xyz?subject=Problem%20on%20docs.gullylabs.xyz">${I('mail')}Report a problem</a>
  <nav aria-label="Legal"><a href="https://gullylabs.xyz/terms">Terms</a><a href="https://gullylabs.xyz/privacy">Privacy</a></nav></div></footer>
</body></html>`
}

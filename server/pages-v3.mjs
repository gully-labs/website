// The inner pages of gullylabs.xyz in Gully V3 "Blocks" (owner pick 2026-12-29 for every Gully Labs surface), on the home's own
// frame (server/home-v2.mjs siteTop and siteFoot): /projects, /downloads and /ai-tools. Pure: data in, page out.
//   /projects   every product of the registry board (GET /api/labs/stats) by area, with its state and live figures; how fast the
//               services answer (GET /api/hub); what to build on Gully Core and on which chains (its manifest); what is new.
//   /downloads  the registry's packages, skill packs, MCP servers and bots (server/downloads.mjs), drawn with the downloads kit.
//   /ai-tools   what Zayden can be used from today, and what is not out yet.
// A figure that was not read is a word, never 0 and never a sample. public/corp/pages-v3.js draws the charts and, once a minute, reads
// the page again and puts the fresh rows in place: the server is the only one that decides what a state or a figure says.
import fs from 'node:fs'
import { AREAS } from './home-menu.mjs'
import { chainImg, chipOf, esc, host, icon, json, markImg, siteFoot, siteTop, slim, statusOf, usd, V2 } from './home-v2.mjs'
import { ptTime } from './landing-graphs.mjs'
import { siteNav } from './site-nav.mjs'
import { jsonLd, render as renderDl } from './vendor/gully-downloads/downloads.mjs'

const DL_CSS = fs.readFileSync(new URL('./vendor/gully-downloads/downloads.css', import.meta.url), 'utf8')
const out = (href) => (/^https?:/.test(href) ? ' target="_blank" rel="noopener noreferrer"' : '')
const go = (href) => icon(/^https?:/.test(href) ? 'arrow-up-right' : 'chevron-right', 's16')

/** One page: the lead block (one figure, one action) beside one live part, then the sections. */
export function page(head, { products, id, h1, line, value, label, action, side, body, boot = {}, css = '', extra = '', analytics = '', own = '' }) {
  const nav = siteNav({ products })
  const words = !/^[\d$]/.test(String(value))
  return `<!doctype html><html lang="en" data-theme="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${head}
<script src="${V2}theme-boot.js"></script>
<link rel="preload" href="${V2}assets/fonts/inter-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${V2}tokens.css"><link rel="stylesheet" href="${V2}gl.css"><link rel="stylesheet" href="${V2}site.css"><link rel="stylesheet" href="/corp/gnav.css"><link rel="stylesheet" href="/corp/home-v2.css"><link rel="stylesheet" href="/corp/pages-v3.css">${own ? `<link rel="stylesheet" href="/corp/${own}.css">` : ''}${css ? `<style>${css}</style>` : ''}${analytics}</head>
<body class="v2">
<a class="sr skip" href="#main">Skip to content</a>
${siteTop(nav)}
<main id="main" data-page="${id}">
  <section class="wrap hv pg-top">
    <div class="head-block hv-lead pg-lead">
      <div class="hv-t"><h1>${esc(h1)}</h1><p>${esc(line)}</p></div>
      <div class="lv num${words ? ' words' : ''}" data-lead>${esc(value)}</div>
      <div class="ll" data-lead-label>${esc(label)}</div>
      <a class="btn" href="${esc(action.href)}"${out(action.href)}>${icon(action.icon, 's16')}${esc(action.label)}</a>
    </div>
    ${side}
  </section>
${body}
</main>
${siteFoot()}
<script type="application/json" id="page-boot">${json(boot)}</script>${extra}
<script src="${V2}assets/vendor/lucide-icons.js"></script><script src="${V2}gl.js"></script><script src="/corp/gnav.js"></script>
<script src="/corp/pages-v3.js"></script>${own ? `<script src="/corp/${own}.js"></script>` : ''}
</body></html>`
}
export const sec = (id, h2, lead, inner, tools = '') => `  <section class="sec" id="${id}"><div class="wrap">
    <div class="sec-h"><div><h2>${esc(h2)}</h2>${lead ? `<p class="lead">${esc(lead)}</p>` : ''}</div>${tools}</div>
    ${inner}
  </div></section>`

/* ------------------------------------------------------------------------------------------------ /projects --- */

/** The figure that says most about each product; a product not listed here shows the first figure it publishes. */
export const LEAD_FIGURE = { routerhouse: 'volume30d', gullycore: 'tvl', peddleswap: 'tvl', peddles: 'tvl', gullypay: 'volume30d', oriden: 'users', zayden: 'answers24h', gullyrpc: 'requests24h', cairn: 'rounds', swoop: 'completions24h' }
const count = (v) => (v >= 1e6 ? `${(v / 1e6).toFixed(2)}M` : v >= 1e5 ? `${(v / 1e3).toFixed(0)}K` : Math.round(v).toLocaleString('en-US'))
export const figText = (f) => (f.unit === 'usd' ? usd(f.value) : f.unit === 'pct' ? `${f.value.toFixed(1)}%` : f.unit === 'rate' ? `${f.value.toFixed(1)}/s` : count(f.value))
const figLabel = (f) => `${f.label}${!f.window || f.window === 'now' || f.label.includes(f.window) ? '' : `, ${f.window}`}`
export function leadFigure(p) {
  const want = LEAD_FIGURE[p.id]
  const f = want ? (p.figures ?? []).find((x) => x.key === want) : (p.figures ?? [])[0]
  if (!f) return { text: null, label: p.state === 'error' || want ? 'Not read right now' : statusOf(p) === 'live' ? 'No public figures yet' : 'Not open yet' }
  return f.state === 'ok' && f.value != null ? { text: figText(f), label: figLabel(f), note: f.note ?? null } : { text: null, label: `${figLabel(f)}: not read` }
}
/** How the services answer: those with an address that are open, how many answered, and the mean time of each past minute. */
export function answering(hub) {
  const open = (hub?.services ?? []).filter((s) => s.url && s.state !== 'coming')
  if (!open.length) return null
  const up = open.filter((s) => s.up).length
  const n = Math.min(...open.filter((s) => s.history?.length).map((s) => s.history.length), 60)
  const rows = open.filter((s) => (s.history?.length ?? 0) >= n && n >= 2)
  const line = rows.length ? Array.from({ length: n }, (_, i) => { const v = rows.map((s) => s.history.at(i - n)).filter((h) => typeof h?.ms === 'number'); return v.length ? { t: v[0].t, ms: Math.round(v.reduce((a, b) => a + b.ms, 0) / v.length) } : null }).filter(Boolean) : []
  const ms = open.filter((s) => s.up && typeof s.ms === 'number').map((s) => s.ms) // the mean of this check alone: there from the first one, before there is a line
  return { up, of: open.length, now: ms.length ? Math.round(ms.reduce((x, y) => x + y, 0) / ms.length) : null, at: hub.generatedAt ?? line.at(-1)?.t ?? null, line, services: open.map((s) => ({ name: s.name, up: !!s.up, ms: s.ms ?? null })) }
}
const STATE = { Live: 'good', Launching: 'soon', Soon: 'soon' }

/** `latest`, `build` and `chains` come from server/landing.mjs renderProjects: the news list, the Gully Core builds, its mainnets. */
export function renderProjectsV3(head, { doc, hub, products, latest = [], build = [], chains = [], analytics = '' }) {
  const byId = Object.fromEntries((doc?.products ?? []).map((p) => [p.id, p]))
  const ps = products.filter((p) => p.home).map((p) => ({ ...p, ...(byId[p.id] ?? {}) }))
  const areas = AREAS.filter((a) => ps.some((p) => p.group === a.id))
  const a = answering(hub)
  const row = (p) => {
    const f = leadFigure(p)
    const inner = `${markImg(p, 28)}<span class="pr-n"><b>${esc(p.name)}</b><small>${esc(p.line)}</small></span>${chipOf(p)}<span class="pr-f" data-f="${esc(p.id)}"><b class="num${f.text ? '' : ' na'}">${esc(f.text ?? '')}</b><small>${esc(f.label)}</small>${f.note ? `<small class="pr-note">${esc(f.note)}</small>` : ''}</span><span class="pr-s" data-s="${esc(p.id)}" aria-hidden="true"></span>`
    return p.link === false ? `<div class="pr" data-p="${esc(p.id)}">${inner}<span></span></div>` : `<a class="pr" data-p="${esc(p.id)}" href="${esc(p.href)}" target="_blank" rel="noopener">${inner}${go(p.href)}<span class="sr">Opens in a new tab</span></a>`
  }
  const markFor = (href) => { const h = host(href).split('/')[0]; return products.find((p) => { const x = host(p.href).split('/')[0]; return x && (h === x || h.endsWith(`.${x}`)) }) }
  const news = (n) => { const p = markFor(n.href); return `<a class="nw" href="${esc(n.href)}"${out(n.href)}>${p ? markImg(p, 28) : `<span class="mark lg"><img src="${esc(n.icon)}" alt="" width="28" height="28" loading="lazy"></span>`}<span class="pr-n"><b>${esc(n.name)}</b><small>${esc(n.line)}</small></span><span class="chip ${STATE[n.state] ?? 'soon'}">${icon(n.state === 'Live' ? 'circle-check' : 'clock')}${esc(n.state)}</span></a>` }
  const open = chains.filter((c) => c.status === 'live')
  const side = `<section class="pane hv-now" id="answer" tabindex="-1" data-answer aria-label="How fast our services answer"><div class="pane-h">${icon('activity')}<h2>Average answer time</h2></div><div class="pane-b" data-mask><div class="cnow"><span class="cv">${a?.now ?? 'Not read'}</span><span class="cu">${a?.now != null ? 'ms' : ''}</span></div>${a?.now != null && a.line.length < 3 ? '<p class="live-src">The line starts after three readings, one a minute.</p>' : ''}</div></section>`
  const body = [
    sec('products', 'By area', 'Pick one to open its own site.', `<div class="pr-grid">${areas.map((g) => `<section class="pane pr-area" id="a-${g.id}" data-g="${g.id}"><div class="pane-h">${icon(g.icon)}<h3>${esc(g.name)}</h3></div><div class="pr-rows">${ps.filter((p) => p.group === g.id).map(row).join('')}</div></section>`).join('')}</div>`, `<p class="pr-read" data-read aria-live="polite">${doc?.generatedAt ? `Figures read ${ptTime(doc.generatedAt)}` : 'The figures were not read'}</p>`),
    sec('build', 'Build on Gully Core', 'Launch your own market with no contracts to write.', `<div class="grid bd"><section class="pane bd-what"><div class="vtabs" role="tablist" aria-label="What to build">${build.map((t, i) => `<a href="#b-${t.key}" role="tab" id="t-${t.key}" aria-controls="b-${t.key}" aria-selected="${!i}" tabindex="${i ? -1 : 0}" class="${i ? '' : 'on'}" data-tab="${t.key}">${icon(t.icon)}${esc(t.label)}</a>`).join('')}</div>${build.map((t, i) => `<div class="bd-p" role="tabpanel" id="b-${t.key}" aria-labelledby="t-${t.key}"${i ? ' hidden' : ''}><h3>${esc(t.title)}</h3><p>${esc(t.body)}</p><ol>${t.steps.map((x, n) => `<li><span class="stepn">${n + 1}</span>${esc(x)}</li>`).join('')}</ol><a class="btn primary" href="${esc(t.href)}"${out(t.href)}>${esc(t.cta)}${go(t.href)}</a></div>`).join('')}</section>
      <section class="pane bd-where"><div class="pane-h">${icon('link')}<h3>Where it runs</h3><span class="sp"></span>${open.length ? `<span class="chip good">${icon('circle-check')}${open.length} chains live</span>` : ''}</div><div class="ch-rows">${chains.map((c, i) => `<details class="ch" name="chain" data-chain="${esc(c.key)}"${i ? '' : ' open'}><summary>${chainImg(c.chainId) || `<img class="cmark" src="${esc(c.logo)}" alt="" width="24" height="24">`}<b>${esc(c.name)}</b><span class="chip ${c.status === 'live' ? 'good' : 'soon'}">${esc(c.state)}</span>${icon('chevron-down', 's16')}</summary><p>${esc(c.note)}</p><ul>${c.live.map((f) => `<li>${icon('check', 's16')}${esc(f)}</li>`).join('')}${c.planned.map((f) => `<li class="ink3">${icon('clock', 's16')}${esc(f)}, soon</li>`).join('')}</ul>${c.open && c.cta ? `<a class="btn" href="${esc(c.cta.href)}"${out(c.cta.href)}>${esc(c.cta.label)}${go(c.cta.href)}</a>` : ''}</details>`).join('') || '<p class="pane-note">The chain list could not be read right now.</p>'}</div><div class="bd-fee"><b class="num">0.30%</b><span>of every trade is all a builder pays.</span></div></section></div>`),
    latest.length ? sec('new', 'New and coming', 'Where each one stands today.', `<div class="nw-grid">${latest.slice(0, 4).map(news).join('')}</div>${latest.length > 4 ? `<details class="more"><summary class="btn">${icon('chevron-down', 's16')}Show ${latest.length - 4} more</summary><div class="nw-grid">${latest.slice(4).map(news).join('')}</div></details>` : ''}`) : '',
  ].join('\n')
  return page(head, { products: ps, id: 'projects', h1: 'Everything we build and run', line: 'Trading, payments, identity, data, film and games. Each product runs on its own site.', value: a ? a.up : 'Not read', label: a ? `of ${a.of} services answered${a.at ? ` at ${ptTime(a.at)}` : ''}` : 'The service check did not answer', action: { href: '#products', icon: 'boxes', label: 'See every product' }, side, body, boot: { doc: doc ? slimSeries(doc) : null, answer: a }, analytics })
}
/** What the charts of /projects read: each product's own points and figures, nothing else. */
const slimSeries = (doc) => ({ generatedAt: doc.generatedAt, products: slim(doc).products.map((p) => ({ id: p.id, series: (p.series ?? []).slice(-30) })) })

/* ----------------------------------------------------------------------------------------------- /downloads --- */

const KIND = { skill: 'book-open', mcp: 'server', bot: 'send', app: 'layout-grid' }
const extraRow = (e) => `<li>${icon(KIND[e.kind] ?? 'box')}<span class="k">${esc(e.label)}</span>${e.state === 'soon' ? `<span class="chip soon">${icon('clock')}Coming soon</span>` : e.code ? `<span class="dl-code"><code>${esc(e.code)}</code>${copyBtn}</span>${e.href ? `<a href="${esc(e.href)}" target="_blank" rel="noopener noreferrer">How it works</a>` : ''}` : `<a href="${esc(e.href)}" target="_blank" rel="noopener noreferrer">${esc(e.text)}</a>`}</li>`
const copyBtn = `<button type="button" class="btn ghost icon cp" data-copy aria-label="Copy the command">${icon('copy', 's16')}</button>`

export function renderDownloadsV3(head, { manifest: DL, products, analytics = '' }) {
  const items = DL.groups.flatMap((g) => g.items)
  const live = items.filter((i) => i.state !== 'soon').length
  const mark = (id) => { const p = products.find((x) => x.registry === id); return p ? markImg(p, 28) : `<span class="mark lg"><img src="${V2}assets/kit/mark-reversed.svg" alt="" width="28" height="28"></span>` }
  const tally = (g) => { const all = [...g.items, ...g.extras], on = all.filter((i) => i.state !== 'soon').length; return `${on} of ${all.length} available` }
  // One row per product; the first is open. The address #dl-<product> is inside the row, so the browser opens the row it points at.
  const groups = DL.groups.map((g, i) => `<details class="pane dlg"${i ? '' : ' open'}><summary>${mark(g.id)}<h3>${esc(g.title)}</h3><span class="ink3">${tally(g)}</span>${icon('chevron-down')}</summary><div class="dlb" id="dl-${esc(g.id)}">${g.items.length ? renderDl({ product: DL.product, title: g.title, items: g.items }) : ''}${g.extras.length ? `<ul class="dlx">${g.extras.map(extraRow).join('')}</ul>` : ''}</div></details>`).join('\n    ')
  const per = DL.groups.map((g) => ({ name: g.title, id: g.id, v: g.items.filter((i) => i.state !== 'soon').length })).filter((x) => x.v).sort((x, y) => y.v - x.v)
  const side = `<section class="pane hv-now" id="per" tabindex="-1" aria-label="Packages and files, by product"><div class="pane-h">${icon('chart-line')}<h2>Packages and files, by product</h2></div><div class="pane-b" data-per><ul class="dl-per">${per.map((x) => `<li>${esc(x.name)} <b class="num">${x.v}</b></li>`).join('')}</ul></div></section>`
  const body = sec('all', 'By product', 'Packages, agent skills, MCP servers and bots.', `<div class="dl-list">${groups}</div><p class="pg-note">${icon('info', 's16')}<span>No app is in an app store yet. Package versions are the ones on npm. Checksums let you verify files.</span></p>`)
  const ld = `<script type="application/ld+json">${JSON.stringify(jsonLd({ ...DL, items })).replace(/</g, '\\u003c')}</script>`
  return page(head, { products, id: 'downloads', h1: 'Every download in one place', line: `Packages and files, read from the product registry. ${live} available today; the rest say Coming soon.`, value: live, label: 'packages and files ready to install', action: { href: '#all', icon: 'download', label: 'Pick a product' }, side, body, boot: { per }, css: DL_CSS, extra: ld, analytics })
}

/* ------------------------------------------------------------------------------------------------ /ai-tools --- */

export const AI_TOOLS = [
  { state: 'live', icon: 'message-circle', name: 'Zayden on askzayden.xyz', body: 'Ask about any Gully product. Answers come from the public docs, with the sources linked.', href: 'https://askzayden.xyz', cta: 'Ask Zayden' },
  { state: 'live', icon: 'send', name: 'Zayden in the docs and Telegram', body: 'The Ask box on every Gully docs site and the Gully Labs Telegram bot answer from the same docs.', href: 'https://docs.gullylabs.xyz', cta: 'Open the docs' },
  { state: 'live', icon: 'server', name: 'Zayden MCP server', body: 'For Claude, ChatGPT, Cursor and VS Code: docs answers, transaction explanations and chain reads. It only reads, needs no key and has nothing to install.', code: 'claude mcp add --transport http zayden https://mcp.askzayden.xyz/mcp', href: 'https://docs.askzayden.xyz/mcp/', cta: 'Set it up' },
  { state: 'live', icon: 'search', name: 'Explain a transaction', body: 'Paste a transaction and read what it did in plain words, from the chain.', href: 'https://askzayden.xyz/explain', cta: 'Explain one' },
  { state: 'soon', icon: 'code', name: 'Zayden command line', body: 'Ask, explain and read the docs from a terminal. Not on npm yet.', code: 'npx @gullylabs/core-cli', note: 'For Gully Core this one works today.' },
  { state: 'soon', icon: 'code', name: 'Zayden Dev Copilot for VS Code and Cursor', body: 'Explains code and contracts and drafts Foundry tests. You see every request before it is sent. Not in the editor stores yet.' },
]
export function renderAiToolsV3(head, { doc, products, analytics = '' }) {
  const z = (doc?.products ?? []).find((p) => p.id === 'zayden')
  const f = z?.figures?.find((x) => x.key === 'answers24h' && x.state === 'ok')
  const code = (t) => `<div class="code"><div class="code-h"><span>Terminal</span><button type="button" class="btn ghost" data-copy aria-label="Copy the command">${icon('copy', 's16')}Copy</button></div><pre><code>${esc(t)}</code></pre></div>`
  const card = (t) => `<article class="pane ait"><div class="ait-h"><span class="ic">${icon(t.icon)}</span><span class="chip ${t.state === 'live' ? 'good' : 'soon'}" data-s="${t.state}">${icon(t.state === 'live' ? 'circle-check' : 'clock')}${t.state === 'live' ? 'Live' : 'Coming soon'}</span></div><h3>${esc(t.name)}</h3><p>${esc(t.body)}</p>${t.code ? code(t.code) : ''}${t.note ? `<p class="ink3 ait-n">${esc(t.note)}</p>` : ''}${t.href ? `<a class="btn" href="${esc(t.href)}"${out(t.href)}>${esc(t.cta)}${go(t.href)}</a>` : ''}</article>`
  const live = AI_TOOLS.filter((t) => t.state === 'live')
  const side = `<section class="pane hv-now" id="questions" tabindex="-1" data-questions aria-label="Questions Zayden answered"><div class="pane-h">${z?.mark ? markImg(z, 16) : icon('activity')}<h2>Questions answered, 24 h</h2></div><div class="pane-b" data-mask><div class="cnow"><span class="cv">${f ? esc(count(f.value)) : 'Not read'}</span></div></div></section>`
  const body = [
    sec('tools', 'Pick how you use it', 'Every tool here only reads: none of them can sign or send a transaction.', `<div class="ait-grid">${AI_TOOLS.map(card).join('')}</div>`),
    sec('privacy', 'What leaves your machine', '', `<p class="pg-note">${icon('shield-check')}<span>Only the question you send. Addresses, keys and recovery phrases are removed before anything reaches a model, and a private key is refused outright.</span></p>`),
  ].join('\n')
  return page(head, { products, id: 'ai-tools', h1: 'Use Zayden with AI tools', line: 'Ask in the browser, or add it to Claude, ChatGPT, Cursor or VS Code.', value: live.length, label: `ways to use it today, ${AI_TOOLS.length - live.length} on the way`, action: { href: 'https://askzayden.xyz', icon: 'message-circle', label: 'Ask Zayden' }, side, body, boot: { zayden: z ? { series: z.series ?? [], value: f?.value ?? null, generatedAt: doc.generatedAt } : null }, analytics })
}

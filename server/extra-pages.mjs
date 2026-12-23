// Three server-drawn pages on the Gully Labs page frame (landing.mjs header, footer, tokens, Light/Dark/System):
//   /downloads  every download, drawn with the shared downloads kit (gully-ops sites/_shared/downloads, vendored
//               byte-identical in server/vendor/gully-downloads) from the registry (server/downloads.mjs: packages
//               that are on npm, skill packs, MCP servers, bots, files with a checksum; no hand list).
//               "Coming soon" items have no link, no store badge and no email capture (kit rules, enforced in code).
//   /explain    Explain a transaction: Coming soon (owner, 2026-12-02: no testnet on this site). What it will do, no form.
//   /ai-tools   Use Gully with AI tools: Zayden, the read-only Gully MCP server, the CLI and the editor extension,
//               each with its honest state.
// The words for search engines live in src/content/seoPages.ts and scripts/build-page-content.mjs like every page.
import fs from 'node:fs'
import { CSS, cap, esc, icon, pageFoot, pageTop } from './landing.mjs'
import { render as renderDl, jsonLd } from './vendor/gully-downloads/downloads.mjs'

import { downloadsManifest } from './downloads.mjs'
const DL_CSS = fs.readFileSync(new URL('./vendor/gully-downloads/downloads.css', import.meta.url), 'utf8')
const DLX_CSS = `.dlj{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:24px}.dlj a{display:inline-flex;align-items:center;min-height:44px;padding:0 14px;border:1px solid var(--blue);border-radius:999px;font-size:14px;font-weight:600;color:var(--soft);text-decoration:none}.dlj a:hover,.dlj a:focus-visible{color:var(--sky);border-color:var(--sky)}
.dlx{list-style:none;margin:12px 0 0;padding:0;display:grid;gap:8px}.dlx li{display:flex;align-items:center;flex-wrap:wrap;gap:8px 10px;min-height:44px;padding:0 14px;border:1px solid var(--blue);border-radius:12px;font-size:14px;color:var(--soft)}.dlx .ic{width:16px;height:16px;flex:none}.dlx .k{font-weight:600;min-width:132px}.dlx code{font:500 13px/1.5 'IBM Plex Mono',ui-monospace,monospace;word-break:break-word}.dlx a{display:inline-flex;align-items:center;min-height:44px;color:var(--sky)}.dlg h2{scroll-margin-top:84px}`

const PCSS = `.sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.ph{padding:22px 0 18px;background:radial-gradient(ellipse at 66% 45%,var(--hero1) 0,var(--hero2) 58%,var(--hero3) 100%)}
.ph h1{margin-top:8px}.ph .lede{max-width:62ch}.sub{margin-top:6px;max-width:62ch;font-size:16px;color:var(--soft)}
.gdl{--muted:var(--soft);--edge:var(--blue);--accent:var(--sky);--on-accent:var(--on-solid)}
.gdl-grid{margin-top:12px}.dlg .gdl-grid{display:flex;flex-wrap:wrap}.dlg .gdl-card{flex:1 1 300px;min-width:0}.dlg .gdl-priv{display:none}.dlg{margin-top:28px}.dlg:first-child{margin-top:0}.gdl-card a{color:var(--sky)}
.xnote{display:flex;align-items:center;gap:8px;margin-top:8px;font-size:13px;color:var(--soft)}
.how{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin-top:12px}.how .box h3{font-size:18px}.box h3 .chip{margin-left:8px;vertical-align:middle}
.tools{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-top:12px}.tools .box h3{font-size:20px;display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.chip{display:inline-flex;align-items:center;gap:6px;height:26px;padding:0 10px;border-radius:999px;font-size:12px;font-weight:600;white-space:nowrap;border:1px solid var(--blue);color:var(--soft)}.chip:before{content:"";width:7px;height:7px;border-radius:50%;background:none;box-shadow:inset 0 0 0 1.5px var(--soft)}.chip[data-s=live]{color:var(--fg);border-color:var(--sky)}.chip[data-s=live]:before{background:var(--ok);box-shadow:none}
.code{margin-top:10px;padding:12px 14px;border:1px solid var(--blue);border-radius:12px;background:var(--surface2);font:500 13px/1.5 'IBM Plex Mono',ui-monospace,monospace;white-space:pre-wrap;word-break:break-word}
@media (max-width:900px){.how,.tools{grid-template-columns:minmax(0,1fr)}}`

const page = (head, body, { scripts = '', extraCss = '' } = {}) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${head}<link rel="preload" href="/fonts/figtree-latin-700.woff2" as="font" type="font/woff2" crossorigin><script src="/landing/fx.js"></script><style>${CSS}${PCSS}${extraCss}</style></head><body>
${pageTop()}
<main>${body}</main>
${pageFoot()}
<div id="toasts" role="status" aria-live="polite"></div>${scripts}</body></html>`

const hero = (eye, h1, lede, cta = '') => `<section class="ph"><div class="w"><p class="eye">${esc(eye)}</p><h1>${esc(h1)}</h1><p class="lede">${esc(lede)}</p>${cta ? `<div class="cta">${cta}</div>` : ''}</div></section>`

/** /downloads: one group per product, from the hub manifest. */
const XICON = { skill: 'sparkles', mcp: 'server', bot: 'send', app: 'layout-grid' }
const extraRow = (e) => `<li>${icon(XICON[e.kind])}<span class="k">${esc(e.label)}</span>${e.state === 'soon' ? '<span class="chip">Coming soon</span>' : e.code ? `<code>${esc(e.code)}</code>${e.href ? ` <a href="${esc(e.href)}" target="_blank" rel="noopener noreferrer">How it works</a>` : ''}` : `<a href="${esc(e.href)}" target="_blank" rel="noopener noreferrer">${esc(e.text)}</a>`}</li>`
export function renderDownloads(head) {
  const DL = downloadsManifest()
  const items = DL.groups.flatMap((g) => g.items)
  const live = items.filter((i) => i.state !== 'soon').length
  const jump = `<nav class="dlj" aria-label="Products on this page">${DL.groups.map((g) => `<a href="#dl-${esc(g.id)}">${esc(g.title)}</a>`).join('')}</nav>`
  const groups = DL.groups.map((g) => `<div class="dlg"><h2 class="t" id="dl-${esc(g.id)}">${esc(g.title)}</h2>${g.items.length ? renderDl({ product: DL.product, title: g.title, items: g.items }) : ''}${g.extras.length ? `<ul class="dlx">${g.extras.map(extraRow).join('')}</ul>` : ''}</div>`).join('')
  const ld = JSON.stringify(jsonLd({ ...DL, items })).replace(/</g, '\\u003c')
  return page(head, `${hero('Downloads', 'Every download in one place.', `Packages, plugins and apps, read from the product registry. ${live} available today; the rest say Coming soon. No account needed.`)}
<section class="s"><div class="w">${jump}${groups}<p class="sub" style="margin-top:20px">No app is in an app store yet. Package versions are the ones on npm. Checksums let you verify files.</p></div></section><script type="application/ld+json">${ld}</script>`, { extraCss: DL_CSS + DLX_CSS })
}

/** /explain: Coming soon (owner, 2026-12-02). The explainer reads a test network today, and this site shows mainnet data
    only, so the page says what it will do and shows no form, no example and no figure. The server flag and the API
    (server/ai/explain-tx.mjs, POST /api/ai/explain-tx) are untouched. */
export function renderExplain(head) {
  return page(head, `${hero('Zayden', 'Explain a transaction in plain words.', 'Coming soon. Paste a transaction and read what it did, who paid, what moved and what it cost in USD, read from the chain itself. Every figure will come from the transaction; nothing is guessed.', `${cap('/ask', 'Ask Zayden', 'solid')}${cap('/ai-tools', 'Use Gully with AI tools')}`)}
<section class="s"><div class="w"><div class="box" style="margin-top:14px"><h3>Coming soon <span class="chip">Coming soon</span></h3><p>The explainer is built and opens here when it reads mainnet transactions. Until then, Zayden answers questions about every Gully product from the docs.</p></div>
<div class="how"><div class="box"><h3>1 · Read from the chain</h3><p>The receipt, the logs, the method from the verified source and the token moves, priced in USD.</p></div><div class="box"><h3>2 · Zayden writes it up</h3><p>Zayden, the Gully Labs assistant, turns those facts into a short explanation. A number that is not in the facts is refused.</p></div><div class="box"><h3>3 · When Zayden is busy</h3><p>If the model does not answer, you still get the explanation, written from the facts by a fixed template, and the page says so.</p></div></div>
<p class="sub" style="margin-top:14px">Explanations are not advice.</p></div></section>`)
}

const TOOLS = [
  { state: 'live', name: 'Zayden on askzayden.xyz', body: 'Ask Zayden, the Gully Labs assistant, about any Gully product. Answers come from the public docs of every product, with the sources linked.', href: 'https://askzayden.xyz', cta: 'Ask Zayden' },
  { state: 'live', name: 'Zayden in the docs and Telegram', body: 'The Ask box on every Gully docs site and the Gully Labs Telegram bot answer the same way, from the same docs.', href: 'https://docs.gullylabs.xyz', cta: 'Open the docs' },
  { state: 'soon', name: 'Gully MCP server', body: 'An open-source, read-only Model Context Protocol server for Claude, Cursor and other AI assistants: chain info, balances, transactions, logs, Gully Core addresses, token holders, swap quotes and docs search. It never signs or sends anything.', code: '{\n  "mcpServers": {\n    "gully": { "command": "npx", "args": ["-y", "gully-mcp"] }\n  }\n}', note: 'Not on npm yet: this is how it will be added once it is published.' },
  { state: 'soon', name: 'Gully CLI', body: 'One command line for Zayden (ask, explain), Gully Core, chain reads and docs. Telemetry is off.', code: 'npx @gullylabs/cli ai ask "How do I launch a token on Gully Core?"', note: 'Not on npm yet. For Gully Core today: npx @gullylabs/core-cli' },
  { state: 'soon', name: 'Gully Dev Copilot for VS Code and Cursor', body: 'Explain code and contracts, draft Foundry tests and check an integration from your editor. Every request is shown to you before it is sent, and secrets are removed.' },
  { state: 'soon', name: 'Explain a transaction', body: 'Paste a transaction and get what it did in plain words, with every figure from the chain.' },
]

/** /ai-tools: what exists today and what is coming, never a promise dressed as a feature. */
export function renderAiTools(head) {
  const cards = TOOLS.map((t) => `<div class="box"><h3>${esc(t.name)} <span class="chip" data-s="${t.state}">${t.state === 'live' ? 'Live' : 'Coming soon'}</span></h3><p>${esc(t.body)}</p>${t.code ? `<pre class="code"><code>${esc(t.code)}</code></pre>` : ''}${t.note ? `<p class="xnote">${icon('book-open')}<span>${esc(t.note)}</span></p>` : ''}${t.href ? cap(t.href, t.cta, 'solid') : ''}</div>`).join('')
  return page(head, `${hero('Zayden', 'Use Gully with AI tools.', 'Zayden answers from the docs today. The MCP server, the CLI and the editor extension are built and open as they are published. Every tool here only reads: none of them can sign or send a transaction.', `${cap('https://askzayden.xyz', 'Ask Zayden', 'solid')}${cap('/downloads', 'All downloads')}`)}
<section class="s"><div class="w"><div class="tools">${cards}</div>
<p class="sub" style="margin-top:14px">What leaves your machine: only the question you send. Addresses, keys and recovery phrases are removed before anything reaches a model, and a private key is refused outright.</p></div></section>`)
}

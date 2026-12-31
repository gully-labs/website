// /downloads, /ai-tools and the old /explain. The first two are on Gully V3 (server/pages-v3.mjs draws them; the downloads come from
// the registry through server/downloads.mjs: no hand list). /explain answers a 301 to askzayden.xyz on the real host; its page stays
// for local runs. The words for search engines live in src/content/seoPages.ts and scripts/build-page-content.mjs like every page.
import { CSS, cap, esc, icon, pageFoot, pageTop } from './landing.mjs'
import { PRODUCTS } from './labs-stats.mjs'
import { renderAiToolsV3, renderDownloadsV3 } from './pages-v3.mjs'
import { downloadsManifest } from './downloads.mjs'

const PCSS = `.sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.ph{padding:22px 0 18px;background:radial-gradient(ellipse at 66% 45%,var(--hero1) 0,var(--hero2) 58%,var(--hero3) 100%)}
.ph h1{margin-top:8px}.ph .lede{max-width:62ch}.sub{margin-top:6px;max-width:62ch;font-size:16px;color:var(--soft)}
.xnote{display:flex;align-items:center;gap:8px;margin-top:8px;font-size:13px;color:var(--soft)}
.how{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin-top:12px}.how .box h3{font-size:18px}.box h3 .chip{margin-left:8px;vertical-align:middle}
.chip{display:inline-flex;align-items:center;gap:6px;height:26px;padding:0 10px;border-radius:999px;font-size:12px;font-weight:600;white-space:nowrap;border:1px solid var(--blue);color:var(--soft)}.chip:before{content:"";width:7px;height:7px;border-radius:50%;background:none;box-shadow:inset 0 0 0 1.5px var(--soft)}.chip[data-s=live]{color:var(--fg);border-color:var(--sky)}.chip[data-s=live]:before{background:var(--ok);box-shadow:none}
.code{margin-top:10px;padding:12px 14px;border:1px solid var(--blue);border-radius:12px;background:var(--surface2);font:500 13px/1.5 'IBM Plex Mono',ui-monospace,monospace;white-space:pre-wrap;word-break:break-word}
@media (max-width:900px){.how{grid-template-columns:minmax(0,1fr)}}`

const page = (head, body, { scripts = '', extraCss = '' } = {}) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${head}<link rel="preload" href="/fonts/figtree-latin-700.woff2" as="font" type="font/woff2" crossorigin><script src="/landing/fx.js"></script><style>${CSS}${PCSS}${extraCss}</style></head><body>
${pageTop()}
<main>${body}</main>
${pageFoot()}
<div id="toasts" role="status" aria-live="polite"></div>${scripts}</body></html>`

const hero = (eye, h1, lede, cta = '') => `<section class="ph"><div class="w"><p class="eye">${esc(eye)}</p><h1>${esc(h1)}</h1><p class="lede">${esc(lede)}</p>${cta ? `<div class="cta">${cta}</div>` : ''}</div></section>`

/** /downloads and /ai-tools, on Gully V3 since 2026-12-30 (server/pages-v3.mjs draws them). */
export const renderDownloads = (head, { analytics = '' } = {}) => renderDownloadsV3(head, { manifest: downloadsManifest(), products: PRODUCTS, analytics })
/** `doc`: the board document (GET /api/labs/stats) for Zayden's answers per hour; without one the page reads it itself. */
export const renderAiTools = (head, { doc = null, analytics = '' } = {}) => renderAiToolsV3(head, { doc, products: PRODUCTS, analytics })

/** /explain: the explainer is live on askzayden.xyz (mainnet chains only), so this page says what it does and opens it.
    The older test network explainer of this server (server/ai/explain-tx.mjs) stays off and is not shown here. */
export function renderExplain(head) {
  return page(head, `${hero('Zayden', 'Explain a transaction in plain words.', 'Paste a transaction on askzayden.xyz and read what it did, what moved and what to check. It is free and needs no account.', `${cap('https://askzayden.xyz/explain', 'Explain a transaction', 'solid')}${cap('/ai-tools', 'Use Zayden with AI tools')}`)}
<section class="s"><div class="w"><div class="how"><div class="box"><h3>1 · Paste it</h3><p>A transaction hash, an address or call data, on any chain Zayden reads.</p></div><div class="box"><h3>2 · Zayden reads the chain</h3><p>It decodes the call and lists the tokens and coins that moved.</p></div><div class="box"><h3>3 · See the checks</h3><p>Each answer says what was found, and says so when something could not be read.</p></div></div>
<p class="sub" style="margin-top:14px">Zayden is an AI and can be wrong. Explanations are not advice.</p></div></section>`)
}

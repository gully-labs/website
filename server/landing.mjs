// The Gully Labs landing as one finished HTML response: header, hero, live board, products, footer, styled by the CSS in
// the page, with the last known figures already drawn. Nothing waits for a script, a wallet or a session. The only script
// (landing-live.mjs, with landing-graphs.mjs) keeps the figures current; without it the page is still whole.
// Words come from server/data/page-content.json (built from the files the rest of the site reads), logos from
// public/brand/kit (the 2026-11 kit, byte-identical) and each product's own kit.
import { tendraContent } from './tendra-brand.mjs'
import fs from 'node:fs'
import { hub } from './hub.mjs'
import { hubProducts } from './hub-products.mjs'
import { hubLive } from './hub-live.mjs'
import { readStats } from './stats.mjs'
import { readTracker } from './tracker.mjs'
import { board, cards, constellation, diagrams, ptTime, serviceView, STATUS_WORD, toolLine, trackerView } from './landing-graphs.mjs'
import { ANALYTICS_PLANS, ANALYTICS_TRIAL_DAYS, HOLDER_DEEP, PERIOD_DAYS, PLANS, SECURITY } from './plans.mjs'
import { ICONS } from './landing-icons.mjs'
import { gullyCore } from './gully-core.mjs'
import { TOKEN_CSS, THEME_BOOT } from './gl-tokens.mjs'

const CONTENT = tendraContent(JSON.parse(fs.readFileSync(new URL('./data/page-content.json', import.meta.url), 'utf8')))
const L = CONTENT.landing
/** The product brand registry (src/data/productBrands.ts, carried in page-content.json): every product mark on the page. */
const BR = CONTENT.brands
export const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const icon = (name) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] ?? ICONS.box}</svg>`
const ext = (href) => /^https?:/.test(href)
const a = (href, inner, cls = '') => `<a href="${esc(href)}"${cls ? ` class="${cls}"` : ''}${ext(href) ? ' target="_blank" rel="noopener noreferrer"' : ''}>${inner}</a>`

/** What the server holds now, or null: the page never waits long for a source (the script reads what is missing). */
const within = (p, ms) => Promise.race([p.catch(() => null), new Promise((r) => setTimeout(() => r(null), ms))])

const CORE = 'https://app.gullycore.xyz'
/** The Build tabs: each one links to the real Gully Core app route. (No series beside them: the only one we read is
    test-network activity, and this site shows mainnet data only: owner, 2026-12-01.) */
export const BUILD = [
  { key: 'token', label: 'Launch a token', icon: 'rocket', title: 'Launch a token', body: 'A token and its pool, tradable from the first block, with liquidity locked.', steps: ['Name your token', 'Set the launch rules', 'Go live'], cta: 'Launch a token', href: `${CORE}/launch/v2/new` },
  { key: 'pad', label: 'Launchpad', icon: 'layers', title: 'Your own launchpad', body: 'A launch site with your brand, your domain and your rules, on the shared core.', steps: ['Pick a chain', 'Add your brand', 'Set your fee share'], cta: 'Build a launchpad', href: `${CORE}/pads/new` },
  { key: 'dex', label: 'DEX', icon: 'arrow-left-right', title: 'Your own DEX', body: 'A swap site on Gully Core pools, ready to host with no contracts to deploy.', steps: ['Pick a chain', 'Choose your pairs', 'Publish your site'], cta: 'Build a DEX', href: `${CORE}/dexes/new?kind=dex` },
  { key: 'stock', label: 'Stock market', icon: 'chart-candlestick', title: 'Your own stock market', body: 'A market site for tokenised stocks, built on the same core.', steps: ['Pick a chain', 'Choose your stocks', 'Publish your site'], cta: 'Build a stock market', href: `${CORE}/pads/new?kind=stocks` },
  { key: 'vault', label: 'Vault', icon: 'vault', title: 'Managed liquidity', body: 'A vault that follows a pool and manages liquidity for its depositors.', steps: ['Pick a pool', 'Set the strategy', 'Open deposits'], cta: 'Build a vault', href: `${CORE}/vaults/new` },
  { key: 'chain', label: 'Create a chain', icon: 'boxes', title: 'Your own chain', body: 'An Arbitrum Orbit chain on the stack Gully Chain runs: explorer, bridge and RPC included. We launch it with you.', steps: ['Tell us what you need', 'We set up the chain', 'You go live'], cta: 'Start a chain', href: '/services#contact' },
  { key: 'locks', label: 'Locks + splits', icon: 'lock', title: 'Locks, vesting and splits', body: 'Lock liquidity, vest tokens, run airdrops and split revenue with your team.', steps: ['Pick a position', 'Set the date', 'Lock it'], cta: 'Set up a lock', href: `${CORE}/locks/new` },
]
const NAV = [['https://app.gullylabs.xyz', 'The app', 'layout-grid'], ['/tracker', 'Tracker', 'chart-candlestick'], ['/projects', 'Projects', 'boxes'], ['/services', 'Development', 'hammer'], ['https://docs.gullylabs.xyz', 'Docs', 'book-open'], ['/status', 'Status', 'activity']]
/** Product tiles: the landing's list, kre8 beside its chain, the Gully Core emblem from its own kit. */
/** Features with their own host and a real probe, so their status is read like any product's. */
/* Gully Chain's own tools have no kit of their own: each one wears the Gully Chain kit v4 mark and says so in its line
   ("Gully Chain · Testnet"), so five equal marks read as one family, not as five unnamed products. Gully Quests is a
   Gully Chain product (its quests open in the Gully Chain app), not a kre8 one. */
const CHAIN_TOOL = 'Gully Chain · Testnet'
const TOOLS = [{ key: 'chainapp', name: 'Gully Chain app', icon: BR.chain.icon.src, href: 'https://app.gullychain.xyz', label: 'Live' }, { key: 'bridge', name: 'Gully Bridge', icon: BR.chain.icon.src, href: 'https://testnet-bridge.gullychain.xyz', label: CHAIN_TOOL }, { key: 'faucet', name: 'Faucet', icon: BR.chain.icon.src, href: 'https://faucet.gullychain.xyz', label: CHAIN_TOOL }, { key: 'explorer', name: 'Explorer', icon: BR.chain.icon.src, href: 'https://testnet.gullyscan.xyz', label: CHAIN_TOOL }, { key: 'quests', name: 'Gully Quests', icon: BR.chain.icon.src, href: 'https://app.gullychain.xyz/rewards', label: CHAIN_TOOL }]
const KRE8 = { key: 'kre8', name: 'kre8', icon: BR.kre8.icon.src, href: 'https://testnet.kre8.fun', label: 'Testnet' }
/** Products with their own site and kit that are not among the eight hub products. Cairn is a beta: its tile says so. */
const MORE = [{ key: 'swoop', name: 'Swoop Ads', icon: BR.swoop.icon.src, href: 'https://swoopads.xyz', label: 'Live' }, { key: 'cairn', name: 'Cairn', icon: BR.cairn.icon.src, href: 'https://cairnfeeds.xyz', label: 'Beta' }]
/* No testnet on this site (owner, 2026-12-01: "take testnet off our production sites"): a product that runs only on a
   test network is one labelled link to its own site (TESTNET), with no figure, chart or chain row here. */
export const isTestnet = (p) => /test\s?net/i.test(p?.label ?? '')
/** The chains this site names: the mainnets of the Gully Core manifest reading. */
export const mainnets = () => gullyCore().chains.filter((c) => c.kind !== 'testnet')
/** A tile's brand: its own registry entry, the Gully Chain mark for the chain's tools, none for the Peddle projects. */
const brandOf = (p) => BR[p.key] ?? (TOOLS.some((t) => t.key === p.key) ? BR.chain : null)
export const iconOf = (p) => brandOf(p)?.icon.src ?? p.icon
/** A transparent mark sits inset in its disc; a mark drawn on its own ground (an app tile) fills it. */
export const insetIcon = (p) => { const b = brandOf(p); return b ? !b.icon.ground : /\.svg$/.test(p.icon) }
export const cap = (href, label, cls = '') => `<a class="cap ${cls}" href="${esc(href)}"${ext(href) ? ' target="_blank" rel="noopener noreferrer"' : ''}><b></b>${esc(label)}</a>`

export const CSS = `@font-face{font-family:Figtree;src:url(/fonts/figtree-latin-500.woff2) format("woff2");font-weight:400 500;font-display:swap}
@font-face{font-family:'IBM Plex Mono';src:url(/fonts/ibm-plex-mono-latin-500.woff2) format("woff2");font-weight:500;font-display:swap}
@font-face{font-family:Figtree;src:url(/fonts/figtree-latin-700.woff2) format("woff2");font-weight:600 800;font-display:swap}
${TOKEN_CSS}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%;scroll-behavior:smooth;scroll-padding-top:16px}
body{margin:0;background:var(--bg);color:var(--fg);font:500 16px/1.5 Figtree,system-ui,-apple-system,Segoe UI,sans-serif}
a{color:inherit;text-decoration:none}ul{list-style:none;margin:0;padding:0}h1,h2,h3,p{margin:0}
.ic{width:16px;height:16px;flex:none;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.w{max-width:1440px;margin:0 auto;padding:0 32px}
.fx-off .fx{display:none}.fx{position:relative;display:flex;align-items:center;justify-content:center;height:44px;border-bottom:1px solid var(--blue);color:var(--fg);font-size:13px}.fx a{display:flex;align-items:center;gap:8px;height:44px;padding:0 48px}.fx svg{width:14px;height:14px;fill:currentColor}.fx button{position:absolute;top:0;right:0;width:44px;height:44px;border:0;background:none;color:inherit;font:inherit;font-size:18px;cursor:pointer}
.top .w{display:flex;align-items:center;gap:18px;min-height:68px}.top .w>a:first-child{display:flex;align-items:center;min-height:44px}.top img{display:block;height:28px;width:auto}.top nav{flex:1}.top ul{display:flex;gap:2px}.top li a{display:flex;align-items:center;gap:6px;min-height:44px;padding:0 10px;border-radius:10px;font-size:14px;color:var(--soft)}.top li a:hover{color:var(--fg);background:var(--hover)}
.thm{display:inline-flex;align-items:center;gap:6px;min-width:44px;min-height:44px;padding:0 12px;border:1px solid var(--chip-edge);border-radius:999px;background:transparent;color:var(--soft);font:inherit;font-size:13px;font-weight:600;cursor:pointer;flex:none}.thm:hover{color:var(--fg)}@media (max-width:1279px){.thm{padding:0;justify-content:center}.thm span{display:none}}.gid-chip{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:44px;min-height:44px;padding:0 14px 0 10px;border:1px solid var(--chip-edge);border-radius:999px;color:var(--fg);font-size:14px;font-weight:600;white-space:nowrap;flex:none}.gid-chip:hover{border-color:#00F7FC}.gid-chip:focus-visible{outline:2px solid #00F7FC;outline-offset:2px}.top .gid-chip img{height:20px;width:auto}.gid-sep{width:1px;height:16px;background:var(--sep)}.gid-a{font-weight:500;opacity:.8}@media (max-width:1279px){.gid-chip{padding:0;width:44px}.gid-t,.gid-sep,.gid-a{display:none}}
.cap{display:inline-flex;align-items:center;gap:10px;min-height:48px;padding:0 22px 0 16px;border:1px solid var(--sky);border-radius:14px;background:transparent;color:var(--fg);font:inherit;font-size:15px;font-weight:600;white-space:nowrap;cursor:pointer}
.cap b{width:9px;height:9px;border-radius:3px;background:var(--sky);transition:width .25s ease}.cap:hover b,.cap:focus-visible b{width:18px}
.cap.solid{background:var(--solid);color:var(--on-solid);border-color:var(--solid)}.cap.solid b{background:var(--blue)}.cap.sm{min-height:44px;font-size:14px}
:focus-visible{outline:2px solid var(--sky);outline-offset:2px}
.hero .w{display:grid;grid-template-columns:minmax(0,440px) minmax(0,1fr);gap:24px;align-items:center}
.eye{font-size:14px;font-weight:600;color:var(--sky)}h1{margin-top:12px;font-size:clamp(38px,4vw,54px);line-height:1.03;font-weight:800;letter-spacing:-.03em}
.lede{margin-top:14px;max-width:46ch;font-size:18px;line-height:1.45;color:var(--soft)}.cta{display:flex;flex-wrap:wrap;gap:10px;margin-top:18px}
.hero{overflow:hidden;padding:24px 0;background:radial-gradient(ellipse at 66% 45%,var(--hero1) 0,var(--hero2) 58%,var(--hero3) 100%)}
.cmap{position:relative;min-width:0;aspect-ratio:926/646}.cmap svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible}.cmap-tall{display:none}.cfield{position:absolute;inset:-6% -10%;width:120%;height:112%;object-fit:cover;pointer-events:none;opacity:.9;-webkit-mask-image:radial-gradient(closest-side,#000 55%,transparent);mask-image:radial-gradient(closest-side,#000 55%,transparent)}
.edge{fill:none;stroke:var(--sky);stroke-opacity:.45;stroke-width:1.5}.edge.plan{stroke:var(--blue);stroke-opacity:1;stroke-dasharray:4 5}.spark{fill:var(--soft)}.nd2 .out{fill:none;stroke:var(--c);stroke-opacity:.22}.nd2 .halo{fill:var(--disc);stroke:var(--c);stroke-width:2;transition:stroke-width .18s}a:hover .nd2 .halo,a:focus-visible .nd2 .halo{stroke-width:3.5}.nd2 .ping{fill:none;stroke:var(--c);stroke-opacity:.5;transform-box:fill-box;transform-origin:center;opacity:0}.in .nd2.is-up .ping{animation:ping 2.6s ease-out infinite}.nd2.is-soon .halo{stroke-dasharray:3 4}
.nd2 text{paint-order:stroke;stroke:var(--hero2);stroke-width:4px;stroke-linejoin:round}.nd2 .nm{font:700 15px Figtree,sans-serif;fill:var(--fg)}.nd2 .mt{font:500 12.5px 'IBM Plex Mono',ui-monospace,monospace;fill:var(--soft)}.nd2 .st{font:500 11px 'IBM Plex Mono',ui-monospace,monospace;letter-spacing:.08em;text-transform:uppercase;fill:var(--sky)}.nd2 .st.live{fill:var(--fg)}.nd2 .st.soon{fill:var(--soft)}.nd2 .st.down{fill:var(--bad)}
.orbit{display:block;width:100%;max-height:460px}.ring{fill:none;stroke:var(--blue)}.tileb{fill:var(--disc);stroke:var(--blue);stroke-width:1.5}
.spin,.spin-r,.un,.un-r{transform-box:view-box;transform-origin:center}.in .spin{animation:turn 160s linear infinite}.in .spin-r{animation:turn 110s linear infinite reverse}
.node{transform-box:fill-box;transform-origin:center}.in .spin .node{animation:turn 160s linear infinite reverse}.in .spin-r .node{animation:turn 110s linear infinite}
.kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));border:1px solid var(--blue);border-radius:18px;background:var(--surface);box-shadow:var(--lift)}.kpis>div{padding:12px 20px;min-width:0}.kpis small{display:block;font-size:12px;color:var(--soft)}.kpis b{display:block;font-size:22px;font-weight:600;font-variant-numeric:tabular-nums;white-space:nowrap}
.cells{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);gap:3px;margin-top:4px;min-height:10px}.c{height:8px;border-radius:2px;background:var(--ok)}.c.soon{background:var(--blue)}.c.chk{background:var(--soon)}.c.off{background:var(--bad)}.bar-l{display:flex;align-items:center;gap:8px;min-height:44px;font-size:13px;color:var(--soft)}
section.s{margin-top:32px}h2.t{font-size:clamp(26px,3vw,34px);line-height:1.15;font-weight:800;letter-spacing:-.02em}.hd{display:flex;align-items:center;gap:12px;margin-bottom:12px}.hd img{width:34px;height:34px;border-radius:8px}
.tabs{display:flex;flex-wrap:wrap;gap:4px;margin-bottom:12px}.tb{display:flex;align-items:center;gap:8px;min-height:44px;padding:0 14px;border:0;border-radius:12px;background:transparent;color:var(--soft);font:inherit;font-size:14px;font-weight:600;cursor:pointer}.tb:hover{color:var(--fg)}.tb[aria-selected=true]{background:var(--solid);color:var(--on-solid)}
.two{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px}.box{min-width:0;border:1px solid var(--blue);border-radius:20px;padding:20px 22px;background:var(--surface);box-shadow:var(--lift)}
.box h3{font-size:24px;font-weight:800}.box p{margin-top:8px;font-size:15px;line-height:1.5;color:var(--soft)}.steps{margin:12px 0 14px;font-size:14px}.steps li{display:flex;gap:10px;min-height:26px}.steps i{font-style:normal;color:var(--sky);font-variant-numeric:tabular-nums}
.g{--bar:var(--sky);--ln:var(--sky);--ar:rgba(111,141,223,.2);height:150px;margin-top:10px}.g svg{display:block;height:150px}.capt{font-size:13px;color:var(--soft)}.capt b{color:var(--fg);font-weight:600}
.g-bar{fill:var(--bar);transform-box:fill-box;transform-origin:bottom}.in .g-bar{animation:grow .5s ease both;animation-delay:calc(var(--i)*12ms)}.g-axis{stroke:var(--blue)}.g-wrap{position:relative}.g-none{position:absolute;inset:0 0 8px;display:grid;place-items:center;font-size:13px;font-weight:600;color:var(--soft);text-align:center}.g-rest{stroke-dasharray:6 6}.g-line{fill:none;stroke:var(--ln);stroke-width:2}.g-area{fill:var(--ar)}.g-box{fill:none;stroke:var(--blue)}.g-box.on{fill:var(--blue);stroke:var(--sky)}.g-node{fill:none;stroke:var(--sky)}.g-node.on{fill:var(--sky)}.g-link{fill:none;stroke:var(--sky);stroke-width:1.5}.g-t{font:500 10px Figtree,sans-serif;fill:var(--soft)}.g-t.inv{fill:var(--fg)}
.pick{display:grid;grid-template-columns:minmax(220px,320px) minmax(0,1fr) minmax(260px,380px);gap:12px;align-items:center}.pick>ul{display:flex;flex-direction:column;gap:6px}
.ch{display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;min-height:48px;padding:0 14px;border:1px solid var(--blue);border-radius:13px;background:transparent;color:var(--fg);font:inherit;font-size:14px;font-weight:600;text-align:left;cursor:pointer}.ch span{display:flex;align-items:center;gap:10px}.ch img{width:24px;height:24px;border-radius:50%;object-fit:contain}.ch span+span{font-size:12px;font-weight:500;color:var(--soft)}.ch[aria-pressed=true]{background:var(--solid);color:var(--on-solid);border-color:var(--solid)}.ch[aria-pressed=true] span+span{color:var(--on-solid)}
.bd{fill:var(--disc);stroke:var(--blue);stroke-width:1.5;transition:stroke .2s}.bt{fill:#FFFFFF;font:700 14px Figtree,sans-serif;text-anchor:middle}.nd.on .bd{stroke:var(--fg);stroke-width:3}
.feats{margin-top:10px;font-size:14px}.feats li{display:flex;align-items:center;gap:8px;min-height:26px}.feats li:before{content:"";width:9px;height:9px;border-radius:3px;background:var(--sky)}.feats li.soon{color:var(--soft)}.feats li.soon:before{background:none;box-shadow:inset 0 0 0 1px var(--sky)}.feats small{font-size:12px}.box .cap{margin-top:12px}
.fee{position:relative;display:flex;align-items:center;gap:20px;margin-top:12px;padding-top:0;padding-bottom:0;overflow:hidden}.fee>div{flex:1;padding:16px 0}.fee img{display:block;align-self:flex-end;height:144px;width:auto;flex:none;margin:12px -5px -2px -14px}.fee h2{font-size:20px;font-weight:800}.fee p{margin-top:4px;font-size:14px;color:var(--soft)}.fee b{font-size:40px;font-weight:600;font-variant-numeric:tabular-nums}
.tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:10px;margin-top:12px}.tile{display:flex;align-items:center;gap:10px;min-height:60px;border:1px solid var(--blue);border-radius:14px;padding:10px 12px;background:var(--surface);box-shadow:var(--lift);transition:background .2s}.tile:hover{background:var(--blue)}.tile img{width:40px;height:40px;flex:none;border-radius:50%;background:var(--disc);box-shadow:0 0 0 1px var(--blue);object-fit:cover}.tile img.pad{padding:7px;object-fit:contain}.tile>span{min-width:0}.tile b{display:block;font-size:14px;font-weight:600}
.st{display:flex;align-items:center;gap:5px;font-size:12px;color:var(--soft);white-space:nowrap;overflow:hidden}.st:before{content:"";width:7px;height:7px;flex:none;border-radius:50%;background:var(--soft)}[data-state=live] .st:before{background:var(--ok)}[data-state=down] .st:before{background:var(--bad)}[data-state=coming] .st:before,[data-state=degraded] .st:before{background:var(--soon)}
footer{margin-top:36px;padding:18px 0 16px;border-top:1px solid var(--blue)}footer a:hover{color:var(--sky)}.fbr{display:flex;flex-wrap:wrap;align-items:center;gap:6px 16px;min-height:44px}.fbr img{display:block;height:28px;width:auto}.fbr p{font-size:14px;color:var(--soft)}.fbr .pb{display:flex;align-items:center;min-height:44px;margin-left:auto}.fbr .pb img{height:36px}
.f{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:14px 24px;margin-top:10px;padding-top:12px;border-top:1px solid var(--line)}.f nav{min-width:0}.f .wide{grid-column:span 2}.f .wide ul{columns:2;column-gap:24px}.f li{break-inside:avoid}.f .lab{display:flex;align-items:center;gap:6px;min-height:28px;font-size:12px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--soft)}.f .lab .ic{width:13px;height:13px}.f .tg{display:inline-flex;align-items:center;height:18px;padding:0 7px;border:1px solid var(--line);border-radius:999px;font-size:10.5px;line-height:1}.f li a{display:flex;align-items:center;gap:7px;min-height:32px;font-size:14px;line-height:1}.f li span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.f .ic{flex:none;width:15px;height:15px;color:var(--sky)}
.fb{display:flex;flex-wrap:wrap;align-items:center;gap:0 16px;margin-top:10px;border-top:1px solid var(--line);font-size:13px;color:var(--soft)}.fb p{padding:6px 0;line-height:1.5}.fb ul{display:flex;flex-wrap:wrap;gap:0 12px}.fb li a{display:flex;align-items:center;gap:6px;min-height:44px;line-height:1}.fb .ic{width:15px;height:15px;color:var(--sky)}
#toasts{position:fixed;right:16px;top:16px;z-index:40;display:flex;flex-direction:column;gap:8px;width:min(320px,calc(100vw - 32px))}
.toast{position:relative;display:flex;flex-direction:column;padding:12px 40px 12px 16px;border-radius:14px;background:var(--solid);color:var(--on-solid);font-size:13px;font-weight:600;box-shadow:var(--toast-shadow);animation:rise .3s cubic-bezier(.2,.8,.2,1) both}.toast a,.toast span{font-weight:500}.toast button{position:absolute;top:0;right:0;width:44px;height:44px;border:0;background:none;color:inherit;font:inherit;font-size:18px;cursor:pointer}
[hidden]{display:none!important}
@media (max-width:520px){.fee{flex-wrap:wrap;column-gap:14px}.fee>div{flex:1 1 150px;min-width:150px}.fee b{flex:1 0 100%;padding:0 0 14px;font-size:32px}}.runs{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:12px 0 6px}.runs li{display:flex;align-items:center;gap:10px;min-height:52px;padding:8px 12px;border:1px solid var(--blue);border-radius:13px}.runs li:last-child:nth-child(odd){grid-column:1/-1}.runs img{width:28px;height:28px;flex:none;border-radius:50%;object-fit:contain}.runs b{display:block;font-size:14px;font-weight:600}@media (max-width:520px){.runs{grid-template-columns:minmax(0,1fr)}}
.nw{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,420px),1fr));gap:10px;margin-top:14px}.nw a{display:grid;grid-template-columns:36px minmax(0,1fr) auto;align-items:center;gap:12px;min-height:72px;padding:12px 14px;border:1px solid var(--blue);border-radius:16px;background:var(--surface);box-shadow:var(--lift);transition:border-color .2s,transform .2s}.nw a:hover{border-color:var(--sky);transform:translateY(-1px)}.nw img{width:36px;height:36px;border-radius:10px;background:var(--disc);object-fit:cover}.nw-t{min-width:0}.nw-t b{display:block;font-size:15px;font-weight:700}.nw-t span{display:block;margin-top:2px;font-size:13px;line-height:1.4;color:var(--soft)}
.chip{display:inline-flex;align-items:center;gap:6px;height:26px;padding:0 10px;border-radius:999px;font-size:12px;font-weight:600;white-space:nowrap;border:1px solid var(--blue);color:var(--soft)}.chip:before{content:"";width:7px;height:7px;border-radius:50%;background:var(--soft)}.chip[data-s=live]{color:var(--fg);border-color:var(--sky)}.chip[data-s=live]:before{background:var(--ok)}.chip[data-s=test]:before{background:none;box-shadow:inset 0 0 0 1.5px var(--sky)}.chip[data-s=build]:before,.chip[data-s=plan]:before{background:none;box-shadow:inset 0 0 0 1.5px var(--soft)}
@media (max-width:520px){.nw a{grid-template-columns:36px minmax(0,1fr)}.nw .chip{grid-column:2;justify-self:start}}
@keyframes ping{0%{transform:scale(1);opacity:.7}100%{transform:scale(1.45);opacity:0}}@keyframes grow{from{transform:scaleY(.1)}}@keyframes turn{to{transform:rotate(360deg)}}@keyframes rise{from{opacity:0;transform:translateY(-10px)}}
@media (max-width:900px){.top li span{display:none}.top .w{gap:10px}.top ul{gap:0}.top li a{padding:0 8px}}
@media (max-width:1180px){.hero .w{grid-template-columns:minmax(0,1fr)}.cmap{width:100%;max-width:926px;margin:0 auto}}
@media (max-width:1040px){.f{grid-template-columns:repeat(3,minmax(0,1fr))}.f li a,.f .lab{min-height:44px}.pick{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}.pick .orbit{grid-column:1/-1;grid-row:1;max-height:320px}}
@media (max-width:760px){.f{grid-template-columns:minmax(0,1fr)}.f .wide{grid-column:auto}.f ul,.f .wide ul{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 12px;columns:auto}.fbr .pb{margin-left:0}.cmap{aspect-ratio:360/600;max-width:460px;width:100%;margin:0 auto}.cmap-tall .nm{font-size:12px}.cmap-tall .mt{font-size:9.5px}.cmap-tall .st{font-size:9px}.cmap-wide{display:none}.cmap-tall{display:block}.w{padding:0 16px}.hero .w,.two,.pick{grid-template-columns:minmax(0,1fr)}.fee{gap:12px}.fee>div{min-width:150px}.fee img{height:103px;margin:12px -4px -1px -10px}.fee h2{font-size:18px}.pick .orbit{grid-column:auto}.kpis{grid-template-columns:repeat(2,minmax(0,1fr))}.top li span{display:none}.top li a{padding:0 8px}.top .w{flex-wrap:wrap;gap:4px 8px;padding-top:6px;padding-bottom:6px}.top nav{order:3;flex-basis:100%}.top ul{justify-content:space-between}.top li a{min-width:44px;justify-content:center}.top .cap{margin-left:auto}.fee b{font-size:28px}}
@media (max-width:520px){.top nav{flex-basis:calc(100% - 52px)}.top .thm{order:4}}
@media (prefers-reduced-motion:reduce){.spark{display:none}.nd2 .ping{opacity:.4}*,*:before,*:after{animation:none!important;transition:none!important;scroll-behavior:auto!important}}`

/** What is new across Gully Labs, each with its honest state (src/pages/hub/hubData.ts LATEST via page-content.json). */
const STATE_KEY = { Live: 'live', Beta: 'test', Testnet: 'test', Coming: 'build', 'In build': 'build', Planned: 'plan' }
export const latest = (title = 'New across Gully Labs', line = 'The newest products and features, with where each one stands today.') => `<section class="s" id="new"><div class="w"><h2 class="t">${esc(title)}</h2><p class="sub">${esc(line)}</p><ul class="nw">${(L.latest ?? []).map((n) => `<li><a href="${esc(n.href)}"${ext(n.href) ? ' target="_blank" rel="noopener noreferrer"' : ''}><img src="${esc(n.icon)}" alt="" width="36" height="36" loading="lazy"><span class="nw-t"><b>${esc(n.name)}</b><span>${esc(n.line)}</span></span><span class="chip" data-s="${STATE_KEY[n.state] ?? 'plan'}">${esc(n.state)}</span></a></li>`).join('')}</ul></div></section>`
const tile = (p, v) => `<a class="tile" data-p="${p.key}" data-state="${v.state}" href="${esc(p.href)}"${ext(p.href) ? ' target="_blank" rel="noopener noreferrer"' : ''}><img${insetIcon(p) ? ' class="pad"' : ''} src="${esc(iconOf(p))}" alt="" width="40" height="40" loading="lazy"><span><b>${esc(p.name)}</b><span class="st" data-fb="${esc(p.kind ?? p.label)}" data-u>${esc(v.value && !isTestnet(p) ? `${v.value} ${v.unit}` : p.kind ?? p.label)}</span></span></a>`
const byKey = Object.fromEntries(L.products.map((p) => [p.key, p]))
export const TILES = [byKey.core, byKey.chain, KRE8, ...L.products.filter((p) => !['core', 'chain'].includes(p.key)), ...MORE, ...TOOLS, ...L.peddle]
/** The /projects page: every Gully project and product that is not a service of the app, in groups. */
export const GROUPS = [
  { key: 'chain', title: 'Gully Chain and Gully Core', line: 'The chain, its launchpad and DEX core, the consumer app and the tools around them.', keys: ['core', 'chain', 'chainapp', 'kre8', 'multisig', 'quests', 'explorer', 'bridge', 'faucet'] },
  { key: 'pay', title: 'Payments, identity and RPC', line: 'Checkout, sign-in, one API key for every network, and ads that pay creators.', keys: ['pay', 'id', 'rpc', 'swoop'] },
  { key: 'data', title: 'Data and security', line: 'Who holds a token, whether a contract is safe, and prices on chain.', keys: ['holdermaps', 'security', 'cairn'] },
  { key: 'play', title: 'Film, games and AI', line: 'ICEKUT (film, music and games, coming soon) and Zayden, the Gully AI assistant.', keys: ['studio', 'ai'] },
  { key: 'peddle', title: 'Peddle family', line: 'Gully Labs projects for trading and DeFi, each on its own site.', keys: ['peddleswap', 'peddles'] },
]

const MAP_NODES = ['id', 'pay', 'rpc', 'holdermaps', 'security', 'studio', 'ai', 'chain', 'core', 'kre8', 'multisig'].map((k) => {
  const p = TILES.find((q) => q.key === k)
  return { key: k, name: p.name, href: p.href, icon: iconOf(p), inset: k === 'multisig' ? 8 : 0 }
})
const STAGES = Object.fromEntries(TILES.map((p) => [p.key, p.label]))

/** Only what the graphics read: the first HTML stays small. (No chain head, feed, launches or trades: those are the
    test network's, and this site carries mainnet data only.) */
function slim({ hub: h, products: p, live: l, stats: s, tracker: t }) {
  return {
    tracker: t && { rows: (t.rows ?? []).map((r) => ({ chain: r.chain, ticker: r.ticker, gapPct: r.gapPct, status: r.status, pool: { totalLiquidityUsd: r.pool?.totalLiquidityUsd } })) },
    hub: h && { gateway: h.gateway, services: h.services?.map((x) => ({ key: x.key, name: x.name, state: x.state, ms: x.ms, history: x.history?.map((y) => ({ ms: y.ms })) })) },
    products: p && { holders: { today: p.holders?.today, daily: p.holders?.daily?.map((x) => ({ maps: x.maps })) }, security: p.security && { daily: p.security.daily?.map((x) => ({ scans: x.scans })), total: p.security.total } },
    live: l && { id: l.id && { signins24h: l.id.signins24h, totals: { users: l.id.totals?.users }, dailySignins: l.id.dailySignins?.map((x) => ({ n: x.n })) }, pay: l.pay && { services: l.pay.services } },
    stats: s && { totals: { tvlUsd: s.totals?.tvlUsd, volumeAllUsd: s.totals?.volumeAllUsd }, venues: s.venues?.map((v) => ({ key: v.key, state: v.state, tvlUsd: v.tvlUsd, daily: (v.daily ?? []).slice(-30).map((d) => ({ v: d.v })) })) },
  }
}

/** The bar, the header and the footer: the landing and the product pages draw the same ones. */
export const pageTop = () => `<div class="fx" id="fx"><a href="https://x.com/Gully_Labs" target="_blank" rel="noopener noreferrer"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18.9 2H22l-6.8 7.8L23.2 22h-6.3l-4.9-6.4L6.4 22H3.3l7.3-8.3L2.9 2h6.4l4.4 5.9zm-1.1 18h1.7L7.3 3.9H5.5z"/></svg><span>Follow @Gully_Labs on X</span></a><button type="button" aria-label="Dismiss">×</button></div><header class="top"><div class="w"><a href="/" aria-label="Gully Labs home"><img class="on-dark" src="/brand/kit/logotype-reversed.svg" alt="Gully Labs" width="154" height="28"><img class="on-light" src="/brand/kit/logotype-color.svg" alt="Gully Labs" width="154" height="28"></a><nav aria-label="Main"><ul>${NAV.map(([href, label, ic]) => `<li><a href="${esc(href)}" aria-label="${esc(label)}" title="${esc(label)}"${ext(href) ? ' target="_blank" rel="noopener noreferrer"' : ''}>${icon(ic)}<span>${esc(label)}</span></a></li>`).join('')}</ul></nav><button type="button" class="thm" data-theme-toggle aria-label="Theme: System. Change theme"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg><span data-theme-word>System</span></button><a class="gid-chip" href="https://app.gullylabs.xyz" target="_blank" rel="noopener noreferrer" aria-label="Oriden: sign in" data-testid="gully-id-chip"><img src="/brand/oriden/oriden-mark-small-on-dark.svg" width="20" height="20" alt=""><span class="gid-t">Oriden</span><span class="gid-sep" aria-hidden="true"></span><span class="gid-a">Sign in</span></a>${cap('https://app.gullylabs.xyz', 'Open app', 'solid sm')}</div></header>`
/** ONE catalog for the footer on every surface (server/data/footer.json: columns, labels, icons, hrefs); the React
    pages (src/content/nav.ts) and the blog theme draw the same columns. A column with a tag (Testnet) has its heading
    as the link to that product's own site, so the tag is only ever the label of a link. */
const FOOT = JSON.parse(fs.readFileSync(new URL('./data/footer.json', import.meta.url), 'utf8'))
const footLink = (l) => `<li>${a(l.href, `${icon(l.icon)}<span>${esc(l.label)}</span>`)}</li>`
const footHead = (c) => (c.href ? `<a class="lab" id="ft-${c.id}" href="${esc(c.href)}" target="_blank" rel="noopener noreferrer">${esc(c.title)}${c.tag ? `<span class="tg">${esc(c.tag)}</span>` : ''}${icon('arrow-up-right')}</a>` : `<span class="lab" id="ft-${c.id}">${esc(c.title)}</span>`)
export const pageFoot = () => `<footer><div class="w"><div class="fbr"><img class="on-dark" src="/brand/kit/logotype-reversed.svg" alt="Gully Labs" width="154" height="28" loading="lazy"><img class="on-light" src="/brand/kit/logotype-color.svg" alt="Gully Labs" width="154" height="28" loading="lazy"><p>${esc(FOOT.brand.tagline)}</p><a class="pb" href="/" aria-label="Powered by Gully Labs"><img class="on-dark" src="/brand/kit/powered-by-clear-white.svg" alt="Powered by Gully Labs" width="105" height="36" loading="lazy"><img class="on-light" src="/brand/kit/powered-by-clear-navy.svg" alt="Powered by Gully Labs" width="105" height="36" loading="lazy"></a></div><div class="f">${FOOT.columns.map((c) => `<nav aria-labelledby="ft-${c.id}"${c.wide ? ' class="wide"' : ''} data-col="${c.id}">${footHead(c)}<ul>${c.links.map(footLink).join('')}</ul></nav>`).join('')}</div><div class="fb"><p>${esc(FOOT.brand.copy)} · ${esc(FOOT.brand.figures)}</p><nav aria-label="Legal"><ul>${FOOT.legal.map(footLink).join('')}</ul></nav></div></div></footer>`

/** The whole page. `meta`: title, description and head tags, already rendered for this path by seo.mjs. */
/** The home page counts page views like the one it replaces (Gully Analytics, cookie-free, production hosts only); the preview does not. */
const ANALYTICS = '<script defer src="https://analytics.gullylabs.xyz/script.js" data-website-id="78f29233-9f70-4c45-a440-35d1457d2207" data-domains="gullylabs.xyz,docs.gullylabs.xyz,app.gullylabs.xyz,blog.gullylabs.xyz,holdermaps.xyz,gullysecurity.xyz" data-web3="true"></script>'
export async function renderProjects(head, given = null, { preview = false } = {}) {
  // The chain picker: every mainnet the Gully Core manifest lists, in its state today (server/gully-core.mjs).
  const CHAINS = mainnets()
  const RUNS = CHAINS.filter((c) => c.status === 'live')
  const coreFact = RUNS.length ? `${RUNS.length} mainnet${RUNS.length === 1 ? '' : 's'}` : ''
  const [hubB, products, live, stats] = given ? [given.hub, given.products, given.live, given.stats] : await Promise.all([within(hub(), 250), within(hubProducts(), 250), within(hubLive(), 250), within(readStats(), 250)])
  const data = { hub: hubB, products, live, stats, stages: STAGES, facts: { core: coreFact } }
  const c = cards(data)
  const b = board(data)
  const boot = JSON.stringify({ ...slim(data), stages: STAGES, facts: data.facts }).replace(/</g, '\\u003c')
  const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${head}<link rel="preload" href="/fonts/figtree-latin-700.woff2" as="font" type="font/woff2" crossorigin><link rel="modulepreload" href="/landing/graphs.mjs"><script src="/landing/fx.js"></script><style>${CSS}${LCSS}</style>${preview ? '' : ANALYTICS}</head><body>
${pageTop()}
<main>
<section class="hero"><div class="w"><div><p class="eye">Projects by Gully Labs</p><h1>Everything else we build and run.</h1><p class="lede">Gully Core, Gully Chain, kre8, payments, identity, RPC, data and games: each runs on its own site, and each is read live below.</p><div class="cta">${cap('#groups', 'Browse the projects', 'solid')}${cap('/', 'What the app offers')}${cap('/downloads', 'Downloads')}</div></div>
<div class="cmap" data-anim><img class="cfield" src="/brand/hub/art/hero-field-kit.svg" alt="" width="1200" height="760">${constellation('wide', MAP_NODES, data)}${constellation('tall', MAP_NODES, data)}</div></div></section>
<section class="s" aria-label="Live numbers" style="margin-top:8px"><div class="w"><div class="kpis"><div><small>Value locked · PeddleSwap + Peddles</small><b data-b="tvl">${esc(b.tvl)}</b></div><div><small>All-time volume · Peddles</small><b data-b="vol">${esc(b.vol)}</b></div><div><small>Services up</small><b data-b="up">${esc(b.up)}</b></div><div><small>Mean response</small><b data-b="ms">${esc(b.ms)}</b></div></div><a class="bar-l" href="/status">${icon('activity')}<span>Every public surface, checked each minute</span></a><div class="cells" data-b="cells">${b.cells}</div></div></section>
<section class="s" id="build"><div class="w"><div class="hd"><img src="${esc(BR.core.icon.src)}" alt="" width="34" height="34" data-brand="core"><h2 class="t">Build on Gully Core</h2></div><div class="tabs" role="tablist" aria-label="What to build">${BUILD.map((t, i) => `<button type="button" class="tb" role="tab" id="t-${t.key}" aria-controls="p-${t.key}" aria-selected="${i === 0}" data-tab="${t.key}">${icon(t.icon)}${esc(t.label)}</button>`).join('')}</div><div class="two" data-anim><div class="box">${BUILD.map((t, i) => `<div role="tabpanel" id="p-${t.key}" aria-labelledby="t-${t.key}"${i ? ' hidden' : ''}><h3>${esc(t.title)}</h3><p>${esc(t.body)}</p><ol class="steps">${t.steps.map((x, n) => `<li><i>0${n + 1}</i>${esc(x)}</li>`).join('')}</ol>${cap(t.href, t.cta, 'solid')}</div>`).join('')}</div><div class="box"><span class="capt"><b>Where it runs</b> · ${RUNS.length ? `live on ${esc(coreFact)}, one fee on each` : 'the chain list could not be read right now'}</span><ul class="runs">${RUNS.map((c) => `<li data-state="live">${c.logo ? `<img src="${esc(c.logo)}" alt="" width="28" height="28" loading="lazy">` : ''}<span><b>${esc(c.name)}</b><span class="st">${esc(c.state)}</span></span></li>`).join('')}</ul>${a(gullyCore().links.site, `${icon('arrow-up-right')}<span>Open gullycore.xyz</span>`, 'bar-l')}</div></div></div></section>
<section class="s" id="chains"><div class="w"><h2 class="t" style="margin-bottom:12px">Chains</h2><div class="pick" data-anim><ul>${CHAINS.map((c, i) => `<li><button type="button" class="ch" data-chain="${c.key}" aria-pressed="${i === 0}"><span>${c.logo ? `<img src="${esc(c.logo)}" alt="" width="24" height="24" loading="lazy">` : ''}${esc(c.name)}</span><span>${esc(c.state)}</span></button></li>`).join('')}</ul>
<svg class="orbit" viewBox="0 0 460 460" role="img" aria-label="Chains orbiting Gully Core" style="max-height:400px"><circle class="ring" cx="230" cy="230" r="190"/><circle class="ring" cx="230" cy="230" r="110"/><defs><clipPath id="corec"><rect x="182" y="182" width="96" height="96" rx="26"/></clipPath></defs><rect x="182" y="182" width="96" height="96" rx="26" style="fill:var(--disc)"/><image href="${esc(BR.core.icon.src)}" x="182" y="182" width="96" height="96" clip-path="url(#corec)" data-brand="core"/><rect x="182" y="182" width="96" height="96" rx="26" class="tileb" style="fill:none"/>${['spin', 'spin-r'].map((cls, ring) => `<g class="${cls}">${CHAINS.map((c, i) => { if (i % 2 !== ring) return ''; const r = ring ? 110 : 190; const t = (i / CHAINS.length) * Math.PI * 2; return `<g class="nd${i === 0 ? ' on' : ''}" data-node="${c.key}" transform="translate(${(230 + r * Math.cos(t)).toFixed(1)} ${(230 + r * Math.sin(t)).toFixed(1)})"><g class="node"><circle class="bd" r="26"/>${c.logo ? `<image href="${esc(c.logo)}" x="-19" y="-19" width="38" height="38"/>` : `<text class="bt" y="5">${esc(c.short)}</text>`}</g></g>` }).join('')}</g>`).join('')}</svg>
<div class="box">${CHAINS.map((c, i) => `<div data-detail="${c.key}"${i ? ' hidden' : ''}><h3 style="font-size:22px">${esc(c.name)}</h3><p>${esc(c.note)}</p><ul class="feats">${c.live.map((f) => `<li>${esc(f)}</li>`).join('')}${c.planned.map((f) => `<li class="soon">${esc(f)} <small>coming</small></li>`).join('')}</ul>${c.cta ? cap(c.cta.href, c.cta.label, 'solid') : ''}</div>`).join('')}</div></div>
<div class="box fee"><img src="/brand/kit/owl/owl-presenting.png" alt="The Gully Labs owl presenting" width="96" height="144" decoding="async" loading="lazy"><div><h2>One simple fee</h2><p>Builders pay 0.30% of every trade. Nothing else.</p></div><b>0.30%</b></div></div></section>
${latest('New and coming', 'What shipped lately and what is being built, with its state today.')}
<section class="s" id="groups"><div class="w">${GROUPS.map((g) => `<div class="grp"><h2 class="t" id="g-${g.key}">${esc(g.title)}</h2><p class="gl">${esc(g.line)}</p><div class="tiles">${g.keys.map((k) => TILES.find((p) => p.key === k)).filter(Boolean).map((p) => tile(p, c[p.key])).join('')}</div></div>`).join('')}</div></section>
</main>
${pageFoot()}
<div id="toasts" role="status" aria-live="polite"></div>
<script type="application/json" id="boot">${boot}</script><script type="module" src="/landing/live.js"></script></body></html>`
  // On the preview, products open their preview pages; the home page keeps the current ones until the owner flips it.
  return preview ? page.replaceAll('href="/products/', 'href="/preview/products/') : page
}



/* ---- The home page. Owner, 2026-11-20: it promotes what the Gully Labs app offers; every other project is on /projects.
   Owner, 2026-11-28 ("why doesn't the landing market Gully Labs app features and services?"): a first-time visitor
   reads, in order: the promise and one action; what the app does for them, one card per service with its live reading;
   the tools that need no account; Zayden; the prices (read from server/plans.mjs, never typed); the product family as
   one compact row; live numbers; questions; one last action. Words: src/content/appServices.ts. ---- */
const SV = L.appServices
const planList = () => Object.values(PLANS).map((p) => ({ name: p.name, usd: p.priceUsdc }))
const usd = (n) => `$${Number(n).toLocaleString('en-US')}`
/** The pricing teaser: every figure is read from server/plans.mjs, the one place the prices live. */
export const priceCards = () => [
  { name: 'Gully Labs API', big: usd(PLANS.free.priceUsdc), unit: 'to start', line: `${PLANS.pro.name} ${usd(PLANS.pro.priceUsdc)} and ${PLANS.business.name} ${usd(PLANS.business.priceUsdc)} per ${PERIOD_DAYS} days.` },
  { name: 'Gully Analytics', big: usd(ANALYTICS_PLANS.starter.priceUsdc), unit: `per ${PERIOD_DAYS} days`, line: `After a ${ANALYTICS_TRIAL_DAYS}-day free trial. ${ANALYTICS_PLANS.growth.name} is ${usd(ANALYTICS_PLANS.growth.priceUsdc)}.` },
  { name: SECURITY.scan.name, big: usd(SECURITY.scan.priceUsd), unit: 'a scan', line: `${SECURITY.scan.freePerMonth.free} free each month on the ${PLANS.free.name} plan. The contract score is free.` },
  { name: HOLDER_DEEP.name, big: usd(HOLDER_DEEP.priceUsd), unit: 'a check', line: 'The Holder Map itself is free for any token.' },
]
const TOOL_CARD = { holders: 'holdermaps', score: 'security' }
/** Zayden's line: what it answers from, and whether the written answers are on right now. */
export const zaydenView = (ask) => {
  if (!ask) return { state: 'reading', word: STATUS_WORD.reading, line: '' }
  const line = Number(ask.indexSize) > 0 ? `${Number(ask.indexSize).toLocaleString('en-US')} passages of Gully docs to answer from` : ''
  if (!ask.configured) return { state: 'reading', word: 'Opens soon', line }
  return ask.provider && ask.provider !== 'ok' ? { state: 'reading', word: 'Answering from the docs', line } : { state: 'live', word: STATUS_WORD.live, line }
}
const FAMILY = (L.family ?? []).map((k) => TILES.find((t) => t.key === k)).filter(Boolean)
/** One product of the family row: its mark, its name and where it stands (Live, Testnet, Open beta). Compact: no figure.
    A testnet product's tile is a link to its own site (see TESTNET above). */
const famTile = (p, v) => `<a class="tile" data-state="${v?.state ?? ''}" href="${esc(p.href)}"${ext(p.href) ? ' target="_blank" rel="noopener noreferrer"' : ''}><img${insetIcon(p) ? ' class="pad"' : ''} src="${esc(iconOf(p))}" alt="" width="40" height="40" loading="lazy"><span><b>${esc(p.name)}</b><span class="st">${esc(v?.state === 'down' ? STATUS_WORD.down : p.kind ?? p.label)}</span></span></a>`
const LCSS = `.tk{margin:12px 0 4px}.tk b{font-size:20px}@media (max-width:520px){.tk{grid-template-columns:repeat(2,minmax(0,1fr))}.tk>div:nth-child(n+3){border-top:1px solid var(--blue)}}.hb{display:flex;flex-direction:column;gap:6px;min-width:0}.hb .big{display:block;font-size:44px;font-weight:600;line-height:1.1;font-variant-numeric:tabular-nums}.hb .g{height:110px}.hb .g svg{height:110px}.hb .cells{margin-top:8px}
.sub{margin-top:6px;max-width:60ch;font-size:16px;color:var(--soft)}.pst{display:flex;align-items:center;gap:8px;font-size:13px;color:var(--soft)}.pst:before{content:"";width:8px;height:8px;flex:none;border-radius:50%;background:var(--soft)}.pst[data-state=live]:before{background:var(--ok)}.pst[data-state=down]:before{background:var(--bad)}.pst[data-state=degraded]:before{background:var(--soon)}
.dl{display:inline-flex;align-items:center;gap:6px;margin:12px 0 0 16px;min-height:44px;font-size:14px;color:var(--soft)}.dl:hover{color:var(--fg)}.grp{margin-top:28px}.grp:first-child{margin-top:0}.gl{margin:4px 0 0;color:var(--soft);font-size:15px}
.three{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}.three .box h3{font-size:20px}@media (max-width:900px){.three{grid-template-columns:minmax(0,1fr)}}@media (max-width:760px){.hb .big{font-size:36px}}
.svs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin-top:14px}.sv,.tl{display:flex;flex-direction:column}.sv-h .pst{margin-top:8px}.sv-l{display:inline-flex;align-items:center;gap:8px;font-size:13px;font-weight:600;color:var(--sky)}.sv h3,.tl h3{margin-top:10px;font-size:21px;line-height:1.2}.sv .g{height:96px}.sv .g svg{height:96px}.sv .capt{margin-top:6px}.sv-a{display:flex;flex-wrap:wrap;align-items:center;margin-top:auto}.tl .pst{margin-top:10px}
.pr{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin-top:14px}.pr .box{padding:16px 18px}.pr small{display:block;font-size:13px;font-weight:600;color:var(--soft)}.pr b{display:block;margin-top:4px;font-size:32px;font-weight:700;line-height:1.1;font-variant-numeric:tabular-nums}.pr b span{font-size:14px;font-weight:500;color:var(--soft)}.pr p{font-size:14px}
.fam{grid-template-columns:repeat(auto-fit,minmax(170px,1fr))}.zq{margin-top:12px;font-size:14px}.zq li{display:flex;align-items:center;gap:8px;min-height:28px;color:var(--fg)}.zq li:before{content:"";width:9px;height:9px;flex:none;border-radius:3px;background:var(--sky)}
.faq{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-top:14px;align-items:start}.faq details{border:1px solid var(--blue);border-radius:16px;background:var(--surface);box-shadow:var(--lift)}.faq summary{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:56px;padding:8px 18px;font-size:16px;font-weight:700;cursor:pointer;list-style:none}.faq summary::-webkit-details-marker{display:none}.faq summary:after{content:"+";flex:none;font-size:20px;font-weight:500;color:var(--sky)}.faq details[open] summary:after{content:"–"}.faq p{padding:0 18px 16px;font-size:15px;line-height:1.5;color:var(--soft)}
@media (max-width:1100px){.svs{grid-template-columns:repeat(2,minmax(0,1fr))}.pr{grid-template-columns:repeat(2,minmax(0,1fr))}}@media (max-width:700px){.svs,.pr,.faq{grid-template-columns:minmax(0,1fr)}}`
export async function renderLanding(head, given = null, { preview = false } = {}) {
  const [hubB, products, live, stats, tracker] = given ? [given.hub, given.products, given.live, given.stats, given.tracker] : await Promise.all([within(hub(), 250), within(hubProducts(), 250), within(hubLive(), 250), within(readStats(), 250), within(readTracker(), 250)])
  // Zayden's reading: what the Ask service says about itself (the same answer as GET /api/ask/status).
  const ask = given ? (given.ask ?? null) : await within(import('./ask.mjs').then((m) => m.askStatus()), 250)
  const data = { hub: hubB, products, live, stats, tracker, plans: planList() }
  const tv = trackerView(tracker)
  const b = board(data)
  const c = cards(data)
  const zv = zaydenView(ask)
  const views = Object.fromEntries(SV.map((s) => [s.key, serviceView(data, s)]))
  const boot = JSON.stringify({ ...slim(data), plans: data.plans, app: SV.map(({ key, probes, chart, caption }) => ({ key, probes, chart, caption })) }).replace(/</g, '\\u003c')
  const free = PLANS.free
  const service = (t) => `<article class="box sv" id="sv-${t.key}"><div class="sv-h"><span class="sv-l">${icon(t.icon)}${esc(t.title)}</span><span class="pst" data-sv-state="${t.key}" data-state="${views[t.key].state}"><span data-sv-word="${t.key}">${esc(views[t.key].word)}</span>${t.probes.length ? ` · <span data-sv-ms="${t.key}">${esc(views[t.key].ms)}</span>` : ''}</span></div><h3>${esc(t.benefit)}</h3><p>${esc(t.body)}</p><div class="g" data-sv-chart="${t.key}">${views[t.key].chart}</div><span class="capt">${esc(t.caption)}</span><div class="sv-a">${cap(t.href, t.cta, 'solid')}${t.docs ? a(t.docs, `${icon('book-open')}<span>Docs</span>`, 'dl') : ''}</div></article>`
  const tool = (t) => {
    const v = c[TOOL_CARD[t.key]]
    return `<article class="box tl"><div class="sv-h"><span class="sv-l">${icon(t.icon)}${esc(t.stage ?? 'Free')}</span></div><h3>${esc(t.title)}</h3><p>${esc(t.body)}</p>${v ? `<div class="pst" data-tl="${TOOL_CARD[t.key]}" data-state="${v.state}"><span data-u>${esc(toolLine(v))}</span></div>` : ''}<div class="sv-a">${cap(t.href, t.cta)}</div></article>`
  }
  const Z = L.zayden
  const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${head}<link rel="preload" href="/fonts/figtree-latin-700.woff2" as="font" type="font/woff2" crossorigin><link rel="modulepreload" href="/landing/graphs.mjs"><script src="/landing/fx.js"></script><style>${CSS}${LCSS}</style>${preview ? '' : ANALYTICS}</head><body>
${pageTop()}
<main>
<section class="hero"><div class="w"><div><p class="eye">You Think It, We Ship It</p><h1>${esc(L.headline.join(' '))}</h1><p class="lede">${esc(L.lede)}</p><div class="cta">${cap('https://app.gullylabs.xyz', 'Open the app', 'solid')}${cap('#tools', 'Try it free')}</div></div>
<div class="box hb" data-anim><span class="capt">Every Gully Labs service, checked each minute · <span data-b="at">${ptTime()}</span></span><span class="big" data-b="up">${esc(b.up)}</span><span class="capt">services answering</span><div class="g" data-b="pulse">${b.pulse}</div><div class="cells" data-b="cells">${b.cells}</div><a class="bar-l" href="/status">${icon('activity')}<span>Open the status page</span></a></div></div></section>
<section class="s" id="app"><div class="w"><h2 class="t">Everything in the app</h2><p class="sub">Sign in once with a wallet or Oriden, then pick what you need.</p><div class="svs" data-anim>${SV.map(service).join('')}</div></div></section>
<section class="s" id="tools"><div class="w"><h2 class="t">Try it free, no account needed</h2><p class="sub">Open it without signing in. Read live from the chains every minute.</p><div class="two" data-anim style="margin-top:12px"><div class="box"><h3>Stock token tracker</h3><p>Every tokenised stock on Robinhood Chain, BNB Chain and Solana against its fair price: the gap, pool depth and 7 days of history for each one. The same data is a free public API and a one-line embed for your own site.</p><div class="kpis tk"><div><small>Stocks</small><b data-tk="stocks">${esc(tv.stocks)}</b></div><div><small>Off by 2%+</small><b data-tk="flagged">${esc(tv.flagged)}</b></div><div><small>Typical gap</small><b data-tk="typical">${esc(tv.typical)}</b></div><div><small>Pool liquidity</small><b data-tk="liquidity">${esc(tv.liquidity)}</b></div></div><div class="cta">${cap('/tracker', 'Open the tracker', 'solid')}${a('/widget', `${icon('code-xml')}<span>Embed a live gap card</span>`, 'dl')}</div></div><div class="box"><span class="capt"><b>Widest gaps to fair price right now, in percent</b></span><div class="pst" data-tk-state data-state="${tv.state}"><span data-tk="word">${esc(tv.word)}</span></div><div class="g" data-tk-chart>${tv.chart}</div></div></div>
<div class="three" style="margin-top:12px">${(L.tools ?? []).map(tool).join('')}</div></div></section>
<section class="s" id="zayden"><div class="w"><h2 class="t">${esc(Z.title)}</h2><div class="two" data-anim style="margin-top:12px"><div class="box"><p style="margin-top:0">${esc(Z.body)}</p><ul class="zq">${Z.asks.map((q) => `<li>${esc(q)}</li>`).join('')}</ul>${cap(Z.href, Z.cta, 'solid')}</div><div class="box"><span class="capt"><b>How it works</b></span><div class="pst" data-state="${zv.state}"><span>${esc(zv.word)}${zv.line ? ` · ${esc(zv.line)}` : ''}</span></div><div class="g">${diagrams.ai()}</div></div></div></div></section>
<section class="s" id="pricing"><div class="w"><h2 class="t">Simple prices, in USD</h2><p class="sub">Start free. Pay only for what you use, in the coin you hold.</p><div class="pr">${priceCards().map((p) => `<div class="box"><small>${esc(p.name)}</small><b>${esc(p.big)} <span>${esc(p.unit)}</span></b><p>${esc(p.line)}</p></div>`).join('')}</div><div class="cta">${cap('/pricing', 'See all prices')}</div></div></section>
<section class="s" id="family"><div class="w"><h2 class="t">The Gully family</h2><p class="sub">Products built and run by Gully Labs. Each one has its own site.</p><div class="tiles fam">${FAMILY.map((p) => famTile(p, c[p.key])).join('')}</div><a class="bar-l nwl" href="/projects">${icon('sparkles')}<span>See every project and what is new</span></a></div></section>
<section class="s" id="proof" aria-label="Live numbers"><div class="w"><h2 class="t">Running in the open</h2><p class="sub">Every number here is read from the service itself, each minute.</p><div class="kpis" style="margin-top:12px"><div><small>Services answering</small><b data-b="up2">${esc(b.up)}</b></div><div><small>Mean response</small><b data-b="ms">${esc(b.ms)}</b></div><div><small>Value locked · Peddle family</small><b data-b="tvl">${esc(b.tvl)}</b></div><div><small>Stocks tracked</small><b data-tk="stocks">${esc(tv.stocks)}</b></div></div></div></section>
<section class="s" id="faq"><div class="w"><h2 class="t">Questions</h2><div class="faq">${(L.faq ?? []).map((f) => `<details><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join('')}</div></div></section>
<section class="s" id="start"><div class="w"><h2 class="t">Start in a minute</h2><div class="three" style="margin-top:12px"><div class="box"><h3>1 · Sign in</h3><p>Use a wallet or Oriden. No form, no password.</p></div><div class="box"><h3>2 · Pick a service</h3><p>Order a chain, pin a file, add a site, create an API key or request a build.</p></div><div class="box"><h3>3 · Watch it run</h3><p>Usage, activity and orders update live in your overview, and your team sees the same.</p></div></div>
<div class="box fee"><img src="/brand/kit/owl/owl-presenting.png" alt="The Gully Labs owl presenting" width="96" height="144" decoding="async" loading="lazy"><div><h2>Start free</h2><p>The Free API plan gives you keys and ${free.perMin.toLocaleString('en-US')} requests a minute. Pro is $${PLANS.pro.priceUsdc} and Business $${PLANS.business.priceUsdc} per ${PERIOD_DAYS} days, paid in the coin you hold.</p></div><b>$0</b></div>
<div class="cta" style="margin-top:14px">${cap('https://app.gullylabs.xyz', 'Open the app', 'solid')}${cap('/services#contact', 'Talk to the team')}</div></div></section>
</main>
${pageFoot()}
<div id="toasts" role="status" aria-live="polite"></div>
<script type="application/json" id="boot">${boot}</script><script type="module" src="/landing/live.js"></script></body></html>`
  return page
}

/** The two script files, from server/ so the server and the browser run the same graph code. */
export function landingAsset(pathname) {
  // A blocking one-liner before the first paint, so a dismissed bar never shows or shifts the page (the CSP refuses inline scripts).
  if (pathname === '/landing/fx.js') return "try{if(localStorage.getItem('gl-follow-x-dismissed')==='1')document.documentElement.classList.add('fx-off')}catch(e){}" + THEME_BOOT
  const f = pathname === '/landing/graphs.mjs' ? 'landing-graphs.mjs' : pathname === '/landing/live.js' ? 'landing-live.mjs' : pathname === '/landing/product.js' ? 'product-live.mjs' : null
  if (!f) return null
  if (!assets.has(f)) assets.set(f, stripComments(fs.readFileSync(new URL(`./${f}`, import.meta.url), 'utf8')))
  return assets.get(f)
}
const assets = new Map()

/** The scripts as the browser gets them: without the comments. Only whole-line comments are removed (a line that
    starts with // or a block that starts its line with a slash and a star), so no string or template is ever touched;
    scripts/test-landing.mjs checks the stripped module draws the same as the source. */
export function stripComments(src) {
  const out = []
  let block = false
  for (const line of src.split('\n')) {
    const t = line.trim()
    if (block) {
      const end = t.indexOf('*/')
      if (end < 0) continue
      block = false
      if (t.slice(end + 2).trim()) out.push(t.slice(end + 2))
      continue
    }
    if (t.startsWith('//')) continue
    if (t.startsWith('/*')) {
      const end = t.indexOf('*/', 2)
      if (end < 0) block = true
      else if (t.slice(end + 2).trim()) out.push(t.slice(end + 2))
      continue
    }
    out.push(line)
  }
  return out.join('\n')
}

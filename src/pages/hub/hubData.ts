/* Landing "Constellation" (owner pick, 2026-10-27): the eight products, how they connect, the dated What's new and the
   pure adapters that turn the live sources into one reading per product. No React here, so scripts/test-hub-landing.mjs
   can run every adapter against fixtures (node strips the types).
   Sources: /api/hub (uptime, quests, x402, RPC gateway), /api/hub/products (Gully Chain by hour, HolderMaps, Security),
   /api/stats (venues we built) and /api/hub/live (Gully ID stats, Gully Pay status, Gully RPC status.json, indexer).
   Labels were checked live on 2026-10-27: pay.gullypay.xyz tip pages answered 525 (rolling out), merchant review is
   live (admin.gullypay.xyz, gullypay.xyz/setup), sentry.gullychain.xyz is up with the mint not open yet.
   2026-10-28: Gully Sentry's free testnet mint is open (sale/stats deployed, saleMode testnet); it has its own product
   page (/products/gully-sentry) and its numbers come through /api/hub/live (sentryNet, sentrySale, sentryChain). */
import type { HubBody } from '../../console/live'
import type { HubProducts } from '../../terminal/kit'
import { SEO_PAGES } from '../../content/seoPages.ts'
import { PRODUCT_BRANDS } from '../../data/productBrands.ts'

export type LayerKey = 'identity' | 'payments' | 'chain' | 'data' | 'play'
export type ProductKey = 'id' | 'pay' | 'chain' | 'rpc' | 'holdermaps' | 'security' | 'studio' | 'ai'
export type Status = 'live' | 'testnet' | 'beta' | 'soon' | 'docs'

export interface HubProduct {
  key: ProductKey
  name: string
  domain: string
  url: string
  /** this site's product page, /products/<page> */
  page: string
  layer: LayerKey
  status: Status
  color: string
  icon: string
  iconNote?: string
  line: string
  about: string
  live: string[]
  next: string[]
  links: [string, string][]
  /** more of this site's product pages that belong to it: [label, /products/<slug>] */
  pages?: [string, string][]
}

export const LAYERS: { key: LayerKey; n: string; name: string }[] = [
  { key: 'identity', n: '01', name: 'Identity' },
  { key: 'payments', n: '02', name: 'Payments' },
  { key: 'chain', n: '03', name: 'Chain' },
  { key: 'data', n: '04', name: 'Data & security' },
  { key: 'play', n: '05', name: 'Games & AI' },
]
export const STATUS_LABEL: Record<Status, string> = { live: 'Live', testnet: 'Testnet', beta: 'Open beta', soon: 'Coming online', docs: 'Docs answers' }

/** Each product's mark comes from the brand registry (src/data/productBrands.ts), never a path written here. */
const I = (k: keyof typeof PRODUCT_BRANDS) => PRODUCT_BRANDS[k].icon.src
export const HUB_PRODUCTS: HubProduct[] = [
  {
    key: 'id', name: 'Gully ID', domain: 'gullyid.xyz', url: 'https://gullyid.xyz', page: 'gully-id', layer: 'identity', status: 'live', color: '#00D2FF',
    icon: I('id'),
    line: 'Passwordless sign-in for any app.',
    about: 'One account for kre8, Swoop, Gully Pay and more: sign in with an email code, a wallet, Solana or a passkey over standard OpenID Connect, with per-app consent, slow visible recovery and a wallet with one address on every Gully Core EVM chain. Free up to 1,000 monthly active users.',
    live: ['Email code, wallet, Sign in with Solana and passkey sign-in', 'Gully ID wallet: one address on Base, BNB Chain, Robinhood Chain, Kinetiq Elysium and Gully Chain', 'Send, receive, swap, earn and bridge in the wallet', 'Connected apps page with one-tap revoke', 'TV sign-in with a code', 'Sign in with Gully SDK and developer console'],
    next: ['Continue with Google, Apple, X and Telegram (shown as Coming soon until their keys are set)', 'Browser extension'],
    links: [['Developers', 'https://gullyid.xyz/developers'], ['Console', 'https://gullyid.xyz/developers/console']],
  },
  {
    key: 'pay', name: 'Gully Pay', domain: 'gullypay.xyz', url: 'https://gullypay.xyz', page: 'pay', layer: 'payments', status: 'live', color: '#3479FD',
    icon: I('pay'),
    line: 'Checkout, payment links and x402 for merchants and AI agents.',
    about: 'Accept cards, Apple Pay and USDC on Base, Ethereum, BNB Chain, Solana and Gully Chain, and let AI agents pay your API over x402. On Gully Chain it settles in USDC.e.',
    live: ['Hosted checkout and payment links', 'Store plugins: WooCommerce, Magento 2, OpenCart 4, PrestaShop; Shopify connector (beta)', 'x402 facilitator, Gully Chain among its networks', 'USDC.e on Gully Chain testnet', 'Direct payouts to your own wallet (testnet)', 'Merchant review: KYB checks and Stripe Connect verification', 'Creator tip pages at pay.gullypay.xyz (rolling out)'],
    next: ['Agent Wallets', 'One-tap passkey checkout', 'Pay with any token', 'Splits and escrow', 'Tap to pay', 'Non-custodial wallet', 'iOS and Android apps'],
    links: [['Docs', 'https://gullypay.xyz/docs'], ['Merchant setup', 'https://gullypay.xyz/setup']],
  },
  {
    key: 'chain', name: 'Gully Chain', domain: 'gullychain.xyz', url: 'https://gullychain.xyz', page: 'chain', layer: 'chain', status: 'testnet', color: '#00B2FA',
    icon: I('chain'),
    line: 'The Arbitrum Orbit L3 for creators and culture.',
    about: 'An Arbitrum Orbit L3 (testnet, chain 485590): one passkey, one .gully name, sponsored gas. Launch, swap, copy trades, run quests and bridge in a minute.',
    live: ['kre8.fun app and social feed', 'Gully Social: posts, follows and profiles', 'Copy trading with your own limits', 'Quests with on-chain rewards', 'Gully launchpad and Gully Swap', 'Bridge, faucet (any wallet), explorer', 'Gully Multisig and token lists', 'Contract verification (verify.gullychain.xyz)', 'Gully Sentry: free testnet Sentry Keys and watchers', 'Gully Offerwall: funded quests any site can embed (offers.kre8.fun)'],
    next: ['Mainnet'],
    links: [['App', 'https://kre8.fun'], ['Docs', 'https://docs.gullychain.xyz'], ['Verify', 'https://verify.gullychain.xyz'], ['Sentry', 'https://sentry.gullychain.xyz'], ['Offerwall', 'https://offers.kre8.fun/'], ['Social', 'https://kre8.fun'], ['Copy trading', 'https://kre8.fun/copy']],
    pages: [['Gully Social', 'gully-social'], ['Copy Trading', 'copy-trading'], ['Gully Offerwall', 'offerwall'], ['Gully Quests', 'quests'], ['kre8.fun', 'street']],
  },
  {
    key: 'rpc', name: 'Gully RPC', domain: 'gullyrpc.xyz', url: 'https://gullyrpc.xyz', page: 'rpc', layer: 'chain', status: 'live', color: '#FF7300',
    icon: I('rpc'),
    line: 'One API key for Gully Chain, Ethereum, Base and more.',
    about: 'Multi-chain RPC with failover, live usage per key and a free tier. Gully Chain is served from Gully nodes; other chains through a partner network while Gully nodes are built.',
    live: ['API keys (open sign-up, free tier)', 'Gully Chain API: Etherscan-compatible, on the same key and plan', 'Plans per 30 days: Free 5M, Developer $42 50M, Business $169 270M weighted requests', 'Usage metering (beta)', 'Gully Chain on the gateway, keyless endpoint too'],
    next: ['Archive and trace', 'HyperEVM, X Layer, Ink, Unichain'],
    links: [['Portal', 'https://app.gullyrpc.xyz'], ['Status', 'https://gullyrpc.xyz/status']],
  },
  {
    key: 'holdermaps', name: 'HolderMaps', domain: 'holdermaps.xyz', url: 'https://holdermaps.xyz', page: 'holders', layer: 'data', status: 'live', color: '#FFD52E',
    icon: I('holdermaps'),
    line: 'Who really holds a token? Bubble maps, read live.',
    about: 'Map any token’s holders on Gully Chain, Robinhood Chain, BNB Chain, Base, HyperEVM or Solana: top wallets, linked clusters and launch health.',
    live: ['Any-token holder maps on six chains', 'Gully Chain maps', 'Replay, live updates, CSV export', 'Deep check: $9 per token'],
    next: [],
    links: [['Open a map', 'https://holdermaps.xyz']],
  },
  {
    key: 'security', name: 'Gully Security', domain: 'gullysecurity.xyz', url: 'https://gullysecurity.xyz', page: 'security', layer: 'data', status: 'live', color: '#F2B232',
    icon: I('security'),
    line: 'Review. Validate. Defend.',
    about: 'AI security scans of any smart contract on seven mainnets and Gully Chain, reports you can publish at a public link, the Gully Score and contract monitors, and human Security Reviews quoted on request. A scan is not an audit.',
    live: ['AI Security Scan', 'Publish a report at a public link', 'Gully Score and contract monitors'],
    next: ['Security Review by people: quoted on request'],
    links: [['Scan a contract', 'https://gullysecurity.xyz']],
  },
  {
    key: 'studio', name: 'Gully Studio', domain: 'gullystudio.xyz', url: 'https://gullystudio.xyz', page: 'studio', layer: 'play', status: 'live', color: '#1E8BFF',
    icon: I('studio'),
    line: '3D games to play with friends on web and phone.',
    about: 'The Gully Labs game studio: Unity 6 games with Gully ID sign-in, Gully Pay purchases, and scores, quests and prizes on Gully Chain.',
    live: ['Frog Hop (testnet)', 'Open-source Gully Game SDK', 'Developer portal and docs', 'Offerwall contracts on testnet'],
    next: ['More games'],
    links: [['Dev portal', 'https://dev.gullystudio.xyz'], ['Docs', 'https://docs.gullystudio.xyz']],
  },
  {
    key: 'ai', name: 'Gully AI', domain: 'gullyai.xyz', url: 'https://gullyai.xyz', page: 'ai', layer: 'play', status: 'docs', color: '#00F0F2',
    icon: I('ai'),
    line: 'Zayden, the Gully AI assistant. It answers from the Gully docs for now.',
    about: 'Zayden is the Gully AI assistant. Today it answers questions about every Gully product from their public docs, with sources, on gullyai.xyz, in the docs and in Telegram. Its own model is not connected yet, so there are no written answers and no model API for now.',
    live: ['Zayden on gullyai.xyz and in the docs: answers from the docs, with sources', 'Telegram chat with @GullyLabsBot'],
    next: ['Written answers from its own model', 'Gully MCP server, Gully CLI and Dev Copilot', 'Gully AI Pro plan'],
    links: [['Docs', 'https://gullyai.xyz/docs/']],
  },
]
export const productOf = (k: ProductKey) => HUB_PRODUCTS.find((p) => p.key === k) as HubProduct

/** How the products connect: 'live' in production or on testnet today, 'plan' flagged off or not built yet. */
export const EDGES: [ProductKey, ProductKey, 'live' | 'plan', string][] = [
  ['id', 'chain', 'live', 'Faucet sign-in and passkey accounts on Gully Chain'],
  ['id', 'pay', 'plan', 'Sign in with Gully on Gully Pay (built, flagged off)'],
  ['id', 'rpc', 'plan', 'Sign in with Gully on the RPC portal (built, flagged off)'],
  ['id', 'studio', 'live', 'Gully ID sign-in inside Studio games'],
  ['pay', 'chain', 'live', 'x402 and checkout settle on chain 485590 (testnet)'],
  ['pay', 'rpc', 'plan', 'Gully RPC paid plans billed through Gully Pay'],
  ['pay', 'studio', 'live', 'Gully Pay purchases in Studio games'],
  ['rpc', 'chain', 'live', 'Serves Gully Chain on the RPC gateway'],
  ['chain', 'holdermaps', 'live', 'Holder maps of Gully Chain tokens'],
  ['chain', 'security', 'live', 'Security scans of Gully Chain contracts'],
  ['chain', 'studio', 'live', 'Game scores, quests and prizes on chain'],
  ['ai', 'studio', 'plan', 'Zayden inside Gully products (model not connected yet)'],
]
export const JOURNEY: Record<'id' | 'pay' | 'chain', ProductKey[]> = { id: ['id'], pay: ['id', 'pay'], chain: ['id', 'pay', 'chain'] }

/** Map layouts: wide (desktop) and tall (phones), in SVG units. Gully Chain sits in the middle. */
export const MAP = {
  wide: { vb: [760, 560] as const, r: 30, rc: 42, at: { id: [128, 118], pay: [380, 64], rpc: [632, 118], holdermaps: [672, 330], security: [530, 488], studio: [230, 488], ai: [88, 330], chain: [380, 282] } as Record<ProductKey, [number, number]> },
  tall: { vb: [360, 580] as const, r: 24, rc: 32, at: { id: [70, 62], pay: [290, 62], rpc: [62, 236], chain: [180, 226], holdermaps: [298, 236], studio: [70, 402], security: [290, 402], ai: [180, 520] } as Record<ProductKey, [number, number]> },
}

/** One curve between two nodes, bent away from the map's centre so lines do not stack. */
export function curve(a: [number, number], b: [number, number], c: [number, number], k = 18) {
  const mx = (a[0] + b[0]) / 2
  const my = (a[1] + b[1]) / 2
  const dx = mx - c[0]
  const dy = my - c[1]
  const d = Math.hypot(dx, dy) || 1
  return `M${a[0]} ${a[1]} Q${(mx + (dx / d) * k).toFixed(1)} ${(my + (dy / d) * k).toFixed(1)} ${b[0]} ${b[1]}`
}

/** No testnet on gullylabs.xyz (owner, 2026-12-01): a feature that runs only on a test network is one labelled link
 *  ('Testnet') to its own site, with no figure; nothing else on this site names a test network.
 *  What is new across Gully Labs (owner, 2026-11-26: every surface lists the newest features and projects), each with
 *  its state today as the stack registry and the live checks read it. 'In build' = built or building, not open yet. */
export type LatestState = 'Live' | 'Beta' | 'Testnet' | 'Coming' | 'In build' | 'Planned'
export const LATEST: { key: string; name: string; line: string; state: LatestState; href: string; icon: string }[] = [
  { key: 'swoop', name: 'Swoop Ads', line: 'Ads that pay creators, paid in USDC on Base: spots, video, sponsored quests and a public market for coins, creators and briefs.', state: 'Live', href: 'https://swoopads.xyz', icon: I('swoop') },
  { key: 'pay-with-gully', name: 'Pay with Gully', line: 'One-tap checkout from a Gully ID wallet, open on Base, BNB Chain and Robinhood Chain. The buyer pays a small network fee.', state: 'Live', href: 'https://gullypay.xyz/docs/checkout/pay-with-gully', icon: I('pay') },
  { key: 'core-router', name: 'Gully Core router', line: 'Swaps at the best price it finds, live on 5 chains: Base, BNB Chain, Robinhood Chain, Anubis Network and Kinetiq Elysium. Next as its own product: RouterHouse by Gully Core.', state: 'Live', href: 'https://app.gullycore.xyz/app/swap', icon: I('core') },
  { key: 'gid', name: 'Gully ID sign-in and wallet', line: 'Email, wallet, Solana or passkey sign-in. One wallet address on Ethereum, Base, BNB Chain, Robinhood Chain and Kinetiq Elysium, with Solana balances from a linked wallet.', state: 'Live', href: 'https://gullyid.xyz', icon: I('id') },
  { key: 'cairn', name: 'Cairn price feeds', line: 'Price feeds on Kinetiq Elysium, with stock feeds read from perpetual markets. Beta: not audited, signers run by Gully Labs.', state: 'Beta', href: 'https://cairnfeeds.xyz', icon: I('cairn') },
  { key: 'chain-api', name: 'Gully Chain API', line: 'Etherscan-compatible calls on your Gully RPC key, with the same plans.', state: 'Live', href: 'https://gullyrpc.xyz/pricing/#chain-api', icon: I('rpc') },
  { key: 'pay', name: 'Gully Pay at 0.85%', line: 'Stablecoin and x402 payments cost 0.85% per payment.', state: 'Live', href: 'https://gullypay.xyz/pricing', icon: I('pay') },
  { key: 'zayden', name: 'Zayden', line: 'The Gully AI assistant. It answers from the Gully docs, with sources; its own model is not connected yet.', state: 'Beta', href: 'https://gullyai.xyz', icon: I('ai') },
  { key: 'chain-app', name: 'Gully Chain app', line: 'Open now: wallet, swap, apps, quests and your .gully name with one Gully ID.', state: 'Live', href: 'https://app.gullychain.xyz', icon: I('chain') },
  { key: 'season', name: 'Gully Season 1', line: 'Twelve weeks of quests on Gully Chain. Points and badges only: no token, no airdrop.', state: 'Live', href: 'https://app.gullychain.xyz/rewards', icon: I('chain') },
  { key: 'mirrors', name: 'kre8 coin mirrors', line: 'Every new kre8 coin gets a mirror on other chains automatically, at its own address there.', state: 'In build', href: 'https://kre8.fun', icon: I('kre8') },
  { key: 'core-solana', name: 'Gully Core on Solana', line: 'The same launch types and fees, coming to Solana. Builders can try it today.', state: 'Coming', href: 'https://docs.gullycore.xyz/solana/', icon: I('core') },
  { key: 'kre8-apps', name: 'kre8, kre8 Radio and kre8 Films apps', line: 'Phone apps for kre8, creator radio and premieres.', state: 'In build', href: 'https://kre8.fun', icon: I('kre8') },
  { key: 'studio', name: 'Gully Studio Animation', line: 'Our own AI-made shows, beside the games.', state: 'In build', href: 'https://gullystudio.xyz', icon: I('studio') },
  { key: 'multichain', name: 'Multichain launches', line: 'One kre8 coin on Gully Chain, Base, BNB Chain and Robinhood Chain at one price, rehearsed on mainnet copies first.', state: 'Planned', href: 'https://kre8.fun', icon: I('kre8') },
]
export type NewsState = 'live' | 'new' | 'testnet' | 'beta' | 'rolling out' | 'coming soon'
export const NEWS: { d: string; p: ProductKey; t: string; s: NewsState; href: string }[] = [
  { d: '2026-12-08', p: 'chain', t: 'Gully Season 1 opens in the Gully Chain app: twelve weeks of quests, points and badges only', s: 'live', href: 'https://app.gullychain.xyz/rewards' },
  { d: '2026-12-06', p: 'chain', t: 'Gully Core router live on five chains: Base, BNB Chain, Robinhood Chain, Anubis Network and Kinetiq Elysium', s: 'live', href: 'https://gullycore.xyz' },
  { d: '2026-12-05', p: 'id', t: 'Gully ID wallet on Ethereum, and Solana balances from a linked wallet', s: 'live', href: 'https://gullyid.xyz' },
  { d: '2026-12-04', p: 'chain', t: 'Cairn stock feeds on Kinetiq Elysium, read from perpetual markets (beta, not audited)', s: 'beta', href: 'https://cairnfeeds.xyz' },
  { d: '2026-12-02', p: 'pay', t: 'Pay with Gully opens on Base, BNB Chain and Robinhood Chain', s: 'live', href: 'https://gullypay.xyz/docs/checkout/pay-with-gully' },
  { d: '2026-12-01', p: 'chain', t: 'Cairn price feeds live on Kinetiq Elysium (beta, not audited, signers run by Gully Labs)', s: 'beta', href: 'https://cairnfeeds.xyz' },
  { d: '2026-11-28', p: 'chain', t: 'The Gully Chain app opens at app.gullychain.xyz', s: 'live', href: 'https://app.gullychain.xyz' },
  { d: '2026-11-28', p: 'chain', t: 'Swoop Ads takes real payments: ads paid in USDC on Base', s: 'live', href: 'https://swoopads.xyz' },
  { d: '2026-11-25', p: 'pay', t: 'Gully Pay stablecoin and x402 fee down from 1.0% to 0.85%', s: 'live', href: 'https://gullypay.xyz/pricing' },
  { d: '2026-11-25', p: 'id', t: 'Gully ID sign-in options: email, wallet, Solana and passkey, with Google, Apple, X and Telegram coming as their keys are set', s: 'live', href: 'https://gullyid.xyz' },
  { d: '2026-11-25', p: 'chain', t: 'Gully Core on Solana devnet in the shared manifest, with router quotes and wallet balances', s: 'testnet', href: 'https://docs.gullycore.xyz/solana/' },
  { d: '2026-11-25', p: 'ai', t: 'Zayden, the Gully AI assistant, answers from the docs of every Gully product', s: 'live', href: 'https://gullyai.xyz' },
  { d: '2026-11-23', p: 'rpc', t: 'Gully Chain API: Etherscan-compatible calls on your Gully RPC key', s: 'live', href: 'https://gullyrpc.xyz/docs' },
  { d: '2026-11-22', p: 'chain', t: 'Swoop Ads opens at swoopads.xyz: ads that pay creators', s: 'live', href: 'https://swoopads.xyz' },
  { d: '2026-11-09', p: 'chain', t: 'Gully Core live on five mainnets: Anubis Network, Robinhood Chain, Base, BNB Chain and Kinetiq Elysium, beside the Gully Chain testnet', s: 'live', href: 'https://gullycore.xyz' },
  { d: '2026-11-09', p: 'chain', t: 'Gully Multisig on Kinetiq Elysium, at its own address gullymultisig.xyz, with Gully ID passkeys as signers', s: 'live', href: 'https://gullymultisig.xyz' },
  { d: '2026-11-08', p: 'chain', t: 'Gully Explorer moves to gullyscan.xyz; the testnet explorer is testnet.gullyscan.xyz', s: 'live', href: 'https://testnet.gullyscan.xyz' },
  { d: '2026-11-07', p: 'chain', t: 'Gully Core release 3 on Anubis Network mainnet: 48 contracts, source-verified', s: 'live', href: 'https://gullycore.xyz' },
  { d: '2026-11-05', p: 'chain', t: 'Gully Multisig on Anubis Network: the unmodified Safe 1.4.1 contracts at the canonical addresses', s: 'live', href: 'https://gullymultisig.xyz' },
  { d: '2026-11-05', p: 'rpc', t: 'Gully RPC plans: Free, Developer and Business', s: 'live', href: 'https://gullyrpc.xyz/pricing' },
  { d: '2026-11-05', p: 'pay', t: 'Direct payouts on Gully Pay: paid to your own wallet', s: 'testnet', href: 'https://gullypay.xyz/docs/payouts' },
  { d: '2026-10-28', p: 'pay', t: 'USDC.e is the dollar on Gully Chain: checkout and x402 on Gully Chain testnet settle in USDC.e', s: 'testnet', href: 'https://gullypay.xyz' },
  { d: '2026-10-28', p: 'chain', t: 'Gully Offerwall on Gully Chain testnet: advertisers fund quests, players earn USDC or points, publishers embed the wall', s: 'testnet', href: 'https://offers.kre8.fun/' },
  { d: '2026-10-28', p: 'chain', t: 'Gully Sentry: free testnet Sentry Keys and watchers', s: 'testnet', href: 'https://sentry.gullychain.xyz/' },
  { d: '2026-10-27', p: 'id', t: 'Gully ID moves to gullyid.xyz, with a developer console', s: 'live', href: 'https://gullyid.xyz/developers' },
  { d: '2026-10-27', p: 'chain', t: 'Contract verification for Gully Chain: self-hosted Sourcify, 218 contracts verified', s: 'live', href: 'https://verify.gullychain.xyz' },
  { d: '2026-10-27', p: 'rpc', t: 'Keyless Gully Chain endpoint on the gateway: rpc.gullyrpc.xyz/gullychain/evm/485590', s: 'live', href: 'https://gullyrpc.xyz' },
  { d: '2026-10-27', p: 'pay', t: 'Merchant review: KYB application, automated checks and Stripe Connect verification', s: 'live', href: 'https://gullypay.xyz/setup' },
  { d: '2026-10-27', p: 'pay', t: 'Creator tip pages at pay.gullypay.xyz/<username>', s: 'rolling out', href: 'https://gullypay.xyz' },
  { d: '2026-10-27', p: 'chain', t: 'Sentry Node Keys site at sentry.gullychain.xyz; the free testnet mint opens soon', s: 'coming soon', href: 'https://sentry.gullychain.xyz' },
  { d: '2026-10-27', p: 'chain', t: 'Faucet drain protection: Gully ID sign-in, budgets and limits', s: 'live', href: 'https://faucet.gullychain.xyz' },
  { d: '2026-10-27', p: 'chain', t: 'Gully Chain token lists 2.0.1 (default and extended) on gullychain.xyz', s: 'live', href: 'https://gullychain.xyz/tokenlist.json' },
  { d: '2026-10-27', p: 'studio', t: 'Gully Offerwall contracts on Gully Chain testnet', s: 'testnet', href: 'https://docs.gullystudio.xyz' },
  { d: '2026-10-26', p: 'chain', t: 'Gully Quests on testnet: on-chain quests with ETH rewards', s: 'testnet', href: 'https://kre8.fun/quests' },
  { d: '2026-10-26', p: 'pay', t: 'Magento 2 and OpenCart 4 plugins, Shopify connector (beta), WooCommerce 1.1', s: 'live', href: 'https://gullypay.xyz' },
  { d: '2026-10-26', p: 'holdermaps', t: 'HolderMaps on its own domain, with Gully Chain maps', s: 'live', href: 'https://holdermaps.xyz' },
  { d: '2026-10-26', p: 'rpc', t: 'Gully RPC: open sign-up, free tier, live gateway metrics', s: 'beta', href: 'https://gullyrpc.xyz' },
  { d: '2026-10-25', p: 'rpc', t: 'Gully Chain testnet served on the Gully RPC gateway (alias gully-testnet)', s: 'live', href: 'https://gullyrpc.xyz' },
]

/* ---------------------------------------------------------------- live sources ---- */
export interface HubLive {
  generatedAt: string
  unread: string[]
  id: {
    totals: { users: number | null; passkeys: number | null; wallets: number | null; apps: number | null }
    signins24h: number | null
    appsActive30d: number | null
    hourly: { hour: string; n: number }[]
    methods30d: Record<string, number> | null
    recent: { at: string; method: string }[]
  } | null
  pay: { status: string; services: Record<string, string>; incidents: number } | null
  rpc: { features: { key: string; name: string; status: string }[]; chains: { name: string; chainId: number | null; status: string }[] } | null
  head: { block: number | null; timestamp: number | null } | null
  feed: { items: { id: string; kind: string; block: string; timestamp: string; txHash: string | null }[] } | null
  /** Gully Offerwall public stats (offers.kre8.fun/v1/stats); stablecoin (USDC) amounts as numbers */
  offers?: {
    hours: number | null
    series: { t: string; completions: number; paid: number; points: number }[]
    totals: { completions: number | null; paid: number | null; players: number | null }
    liveOffers: number | null
  } | null
  /** Gully Chain copy-trading engine health (copy.kre8.fun/health) */
  copy?: { leaders: number | null; activeCopies: number | null; block: number | null; dryRun: boolean } | null
  /** Gully Social: the newest page of posts (30) and of new accounts (50), counts and unix times only */
  social?: { count: number; more: boolean; times: number[] } | null
  people?: { count: number; more: boolean; times: number[] } | null
  /** Gully Sentry (sentry.gullychain.xyz), read server-side: the browser is refused by its CORS. Older servers omit these. */
  sentryNet?: { at: number; epoch: number | null; activeKeys: number | null; operators: number | null; heartbeats24h: number; series: { t: number; keys: number }[] } | null
  sentrySale?: { saleMode: string; totalMinted: number | null; totalBurned: number | null; maxSupply: number | null; available: number | null } | null
  sentryChain?: { verdict: string; summary: string; l3Head: number | null; newestAssertionAgeSec: number | null; checkedAt: number | null } | null
}
export type Load = 'loading' | 'ok' | 'error'
export interface Sources {
  hub: HubBody | null
  products: HubProducts | null
  live: HubLive | null
  liveState: Load
  /** /api/stats totals (venues we built) */
  stats?: { totals: { tvlUsd: number | null; volumeAllUsd: number | null; feesAllUsd: number | null }; venues?: StatsVenue[]; daily?: { t: number; v: number }[] } | null
}
export interface Row {
  v: number
  x: string
}
export interface Reading {
  /** 'up' | 'down' from the hub monitor; 'coming' for a product still coming online; 'reading' before the first answer */
  state: 'up' | 'down' | 'coming' | 'reading'
  kpi: { v: number; of?: number; label: string; short: string } | null
  /** why there is no KPI: the source is loading, offline, or has nothing yet */
  why: string | null
  /** the same in a few words for the map node label (22 characters at most) */
  note?: string
  series: { name: string; unit: string; kind: 'bars' | 'line'; rows: Row[] } | null
  extra: [string, string | number | null][]
  source: string
}

/** Which /api/hub services make up each product (uptime). */
export const SERVICE_KEYS: Record<ProductKey, string[]> = {
  id: ['gully-id'],
  pay: ['pay', 'x402'],
  chain: ['chain-site', 'street', 'explorer', 'faucet', 'bridge', 'indexer', 'rpc-public', 'safe', 'copy', 'social-api', 'docs', 'devportal', 'sentry', 'offerwall'],
  rpc: ['rpc-site', 'rpc-app', 'rpc-gateway'],
  holdermaps: ['holders'],
  security: ['security'],
  studio: ['studio', 'studio-dev', 'studio-docs'],
  ai: ['gullyai', 'ai-api'],
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const hh = (iso: string | number) => {
  const d = new Date(typeof iso === 'number' ? iso * 1000 : iso)
  return `${d.toLocaleTimeString('en-GB', { timeZone: 'America/Los_Angeles', hour: '2-digit', hour12: false }).padStart(2, '0')}:00`
}
const dd = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })

export function ago(iso: string, now = Date.now()) {
  const s = Math.max(0, (now - Date.parse(iso)) / 1000)
  if (s < 90) return 'just now'
  if (s < 3600) return `${Math.round(s / 60)} min ago`
  if (s < 86400) return `${Math.round(s / 3600)} h ago`
  return `${Math.round(s / 86400)} d ago`
}

/** Up when a monitored surface that is not still "coming" answers. Down only when the hub says every one of them is
    down (state "down", said after two missed checks in a row). A missed check or an unread hub is "reading". */
export function upState(hub: HubBody | null, key: ProductKey): Reading['state'] {
  if (!hub) return 'reading'
  const svcs = hub.services.filter((s) => SERVICE_KEYS[key].includes(s.key))
  const real = svcs.filter((s) => s.state !== 'coming')
  if (!real.length) return svcs.length ? 'coming' : 'reading'
  if (real.some((s) => s.state === 'up' || (!s.state && s.up))) return 'up'
  return real.every((s) => s.state === 'down' || (!s.state && s.up === false)) ? 'down' : 'reading'
}

function latency(hub: HubBody | null, key: string): Row[] {
  const s = hub?.services.find((x) => x.key === key)
  return (s?.history ?? []).filter((h) => num(h.ms) != null).map((h) => ({ v: h.ms as number, x: new Date(h.t).toLocaleTimeString('en-GB', { timeZone: 'America/Los_Angeles', hour: '2-digit', minute: '2-digit', hour12: false }) }))
}

/** One product's live reading. Never invents a figure: missing sources give `why`, not zeros. */
export function reading(src: Sources, key: ProductKey, now = Date.now()): Reading {
  const { hub, products: prod, live } = src
  const wait = src.liveState === 'loading' && !live
  const r: Reading = { state: upState(hub, key), kpi: null, why: null, series: null, extra: [], source: '' }
  if (key === 'id') {
    r.source = 'gullyid.xyz/v1/stats/public'
    const d = live?.id
    if (!d) r.why = wait ? 'Loading…' : 'Gully ID stats unreadable right now'
    else {
      if (num(d.signins24h) != null) r.kpi = { v: d.signins24h as number, label: 'sign-ins, last 24 h', short: 'sign-ins 24h' }
      r.series = { name: 'Gully ID sign-ins per hour (PT)', unit: 'sign-ins', kind: 'bars', rows: d.hourly.map((h) => ({ v: h.n, x: hh(h.hour) })) }
      r.extra = [['Accounts', d.totals.users], ['Passkeys', d.totals.passkeys], ['Apps signed into, 30 d', d.appsActive30d]]
    }
  } else if (key === 'pay') {
    r.source = 'gullypay.xyz/api/status'
    const p = live?.pay
    if (p) {
      const names = Object.keys(p.services)
      r.kpi = { v: names.filter((n) => p.services[n] === 'operational').length, of: names.length, label: 'services operational', short: 'services ok' }
    } else r.why = wait ? 'Loading…' : 'Gully Pay status unreadable right now'
    r.series = { name: 'gullypay.xyz response time', unit: 'ms', kind: 'line', rows: latency(hub, 'pay') }
    if (hub?.x402) r.extra.push(['x402 networks', hub.x402.networks.length], ['x402 assets', hub.x402.assets.join(' · ')])
  } else if (key === 'chain') {
    r.source = 'indexer.gullychain.xyz + /api/hub/products'
    const head = num(live?.head?.block) ?? num(hub?.chain?.head)
    if (head != null) r.kpi = { v: head, label: 'latest block, chain 485590', short: 'block' }
    else r.why = wait || !hub ? 'Loading…' : 'Indexer unreadable right now'
    if (prod?.chain) r.series = { name: 'Gully Chain transactions per hour (PT)', unit: 'txs', kind: 'bars', rows: prod.chain.hourly.map((h) => ({ v: h.txs ?? 0, x: hh(h.t) })) }
    if (hub?.quests) r.extra.push(['Quest completions, 24 h', hub.quests.completions24h], ['Active quests', hub.quests.active])
    if (live?.copy) r.extra.push(['Copy trading leaders · active copies', `${fmtNum(live.copy.leaders)} · ${fmtNum(live.copy.activeCopies)}`])
    if (prod?.activity) {
      const a = prod.activity.hourly.reduce((s, h) => ({ l: s.l + (h.launches ?? 0), t: s.t + (h.trades ?? 0), w: s.w + (h.swaps ?? 0) }), { l: 0, t: 0, w: 0 })
      r.extra.push(['Launches · trades · swaps, 24 h', `${a.l} · ${a.t} · ${a.w}`])
    }
  } else if (key === 'rpc') {
    r.source = 'gullylabs.xyz/api/hub (RPC gateway)'
    if (hub?.gateway) r.kpi = { v: hub.gateway.ok, of: hub.gateway.total, label: 'gateway networks OK', short: 'networks ok' }
    else r.why = hub ? 'Gateway unreadable right now' : 'Loading…'
    r.series = { name: 'rpc.gullyrpc.xyz response time', unit: 'ms', kind: 'line', rows: latency(hub, 'rpc-gateway') }
    if (live?.rpc) r.extra.push(['Live features', live.rpc.features.filter((f) => f.status === 'live').map((f) => f.name).join(', ') || '–'])
  } else if (key === 'holdermaps') {
    r.source = 'gullylabs.xyz/api/hub/products'
    if (prod?.holders) {
      r.kpi = { v: prod.holders.today, label: 'holder maps opened today', short: 'maps today' }
      r.series = { name: 'Holder maps opened per day', unit: 'maps', kind: 'bars', rows: prod.holders.daily.map((h) => ({ v: h.maps, x: dd(h.day) })) }
      r.extra.push(['Tokens mapped today', prod.holders.tokens])
    } else r.why = prod ? 'Map counter unreadable right now' : 'Loading…'
  } else if (key === 'security') {
    r.source = 'gullylabs.xyz/api/hub/products'
    if (prod?.security) {
      const tot = prod.security.daily.reduce((s, h) => s + h.scans, 0)
      r.kpi = { v: tot, label: `scans in the last ${prod.security.daily.length} days`, short: `scans ${prod.security.daily.length} d` }
      r.series = { name: 'Security scans per day', unit: 'scans', kind: 'bars', rows: prod.security.daily.map((h) => ({ v: h.scans, x: dd(h.day) })) }
      r.extra.push(['Published reports', prod.security.published])
    } else r.why = prod ? 'Scan counter unreadable right now' : 'Loading…'
  } else if (key === 'studio') {
    r.source = 'gullylabs.xyz/api/hub (Gully Quests)'
    if (hub?.quests) {
      const listed = hub.quests.quests.filter((q) => /frog hop/i.test(q.title))
      const last = hub.quests.recent.find((q) => q.title && /frog hop/i.test(q.title) && q.at)
      if (listed.length) r.kpi = { v: listed.reduce((s, q) => s + (q.completions || 0), 0), label: 'Frog Hop quest completions (testnet)', short: 'Frog Hop runs' }
      else if (last?.at) r.why = r.note = `Frog Hop win ${ago(last.at, now)}`
      else {
        r.why = 'No Frog Hop quest runs in the feed yet'
        r.note = 'no Frog Hop runs yet'
      }
    } else r.why = 'Loading…'
    r.series = { name: 'gullystudio.xyz response time', unit: 'ms', kind: 'line', rows: latency(hub, 'studio') }
  } else if (key === 'ai') {
    r.source = 'gullylabs.xyz/api/hub'
    const api = hub?.services.find((s) => s.key === 'ai-api')
    r.state = 'coming'
    const answering = api && (api.state === 'up' || api.up)
    r.why = answering ? 'Model answering' : 'Answers come from the docs: the model is not connected yet'
    r.note = answering ? 'Model answering' : 'answers from the docs'
    r.series = { name: 'gullyai.xyz response time', unit: 'ms', kind: 'line', rows: latency(hub, 'gullyai') }
  }
  return r
}

export function readings(src: Sources, now = Date.now()) {
  return Object.fromEntries(HUB_PRODUCTS.map((p) => [p.key, reading(src, p.key, now)])) as Record<ProductKey, Reading>
}

/** Suite-wide numbers for the hero and the status pill. */
export function suite(src: Sources) {
  const hub = src.hub
  const svcs = (hub?.services ?? []).filter((s) => s.state !== 'coming')
  const up = svcs.filter((s) => s.state === 'up' || (!s.state && s.up)).length
  const t = src.stats?.totals
  return { up: hub ? up : null, total: hub ? svcs.length : null, tvl: num(t?.tvlUsd), volumeAll: num(t?.volumeAllUsd), feesAll: num(t?.feesAllUsd) }
}

export interface LiveEvent {
  at: string
  p: ProductKey
  t: string
  kind: 'quest' | 'signin' | 'chain'
  href?: string
}
const METHOD: Record<string, string> = { passkey: 'a passkey', wallet: 'a wallet', email: 'an email code', social: 'Google / X' }
const KIND: Record<string, string> = { trade: 'Trade', launch: 'Token launch', swap: 'Swap', wrap: 'ETH wrapped', unwrap: 'ETH unwrapped', transfer: 'Transfer' }
/** The newest real events across the suite, newest first. */
export function liveEvents(src: Sources, max = 8): LiveEvent[] {
  const ev: LiveEvent[] = []
  for (const q of src.hub?.quests?.recent ?? []) if (q.at) ev.push({ at: q.at, p: 'chain', kind: 'quest', t: `Quest completed: ${q.title ?? `#${q.questId}`}` })
  for (const s of (src.live?.id?.recent ?? []).slice(0, 5)) ev.push({ at: s.at, p: 'id', kind: 'signin', t: `Gully ID sign-in with ${METHOD[s.method] ?? s.method}` })
  for (const f of (src.live?.feed?.items ?? []).slice(0, 6)) {
    const at = Number(f.timestamp)
    if (!Number.isFinite(at)) continue
    ev.push({ at: new Date(at * 1000).toISOString(), p: 'chain', kind: 'chain', t: `${KIND[f.kind] ?? f.kind} on Gully Chain, block ${f.block}`, href: f.txHash ? `https://testnet.gullyscan.xyz/tx/${f.txHash}` : undefined })
  }
  return ev.filter((e) => Number.isFinite(Date.parse(e.at))).sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, max)
}

/** What changed between two polls, for toasts: real events only, never on the first reading. */
export interface Seen {
  quest: number | null
  idAt: number | null
  feedId: string | null
  maps: number | null
}
export function seenOf(src: Sources): Seen {
  return {
    quest: num(src.hub?.quests?.completions),
    idAt: src.live?.id?.recent?.[0] ? Date.parse(src.live.id.recent[0].at) : null,
    feedId: src.live?.feed?.items?.[0]?.id ?? null,
    maps: num(src.products?.holders?.today),
  }
}
export function changes(prev: Seen | null, next: Seen, src: Sources): { title: string; text: string; icon: 'activity' | 'blocks' | 'zap' | 'check' }[] {
  if (!prev) return []
  const out: { title: string; text: string; icon: 'activity' | 'blocks' | 'zap' | 'check' }[] = []
  if (next.quest != null && prev.quest != null && next.quest > prev.quest) out.push({ title: 'Quest completed', text: `${next.quest - prev.quest} new on Gully Chain`, icon: 'check' })
  if (next.idAt && prev.idAt && next.idAt > prev.idAt) out.push({ title: 'New Gully ID sign-in', text: `With ${METHOD[src.live?.id?.recent?.[0]?.method ?? ''] ?? 'a passkey or wallet'}`, icon: 'zap' })
  if (next.feedId && prev.feedId && next.feedId !== prev.feedId) out.push({ title: 'New on Gully Chain', text: `A ${src.live?.feed?.items?.[0]?.kind ?? 'transaction'} just landed on chain 485590`, icon: 'blocks' })
  if (next.maps != null && prev.maps != null && next.maps > prev.maps) out.push({ title: 'Holder map opened', text: `${next.maps - prev.maps} new on HolderMaps today`, icon: 'activity' })
  return out
}

export const fmtNum = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? '–' : Math.round(v).toLocaleString('en-US'))
export const kpiText = (k: Reading['kpi']) => (!k ? '–' : k.of != null ? `${k.v}/${k.of}` : fmtNum(k.v))

/* ---------------------------------------------------------------- the Peddle family ----
   PeddleSwap and Peddles are Gully Labs projects (owner, 2026-11-05): trading and DeFi beside the eight
   Gully-named products. Each runs on its own site; the figures come from /api/stats (server/stats.mjs), the same
   document the venue charts read. Logos are the projects' own files in public/venues (SOURCES.json), unchanged. */
export type PeddleKey = 'peddleswap' | 'peddles'
export interface PeddleProduct {
  key: PeddleKey
  name: string
  kind: string
  domain: string
  url: string
  /** this site's page about it, /projects/<slug> */
  page: string
  status: Status
  color: string
  logo: string
  line: string
}
export const PEDDLE_FAMILY: PeddleProduct[] = [
  { key: 'peddleswap', name: 'PeddleSwap', kind: 'Official DEX', domain: 'peddleswap.xyz', url: 'https://peddleswap.xyz/', page: 'peddleswap', status: 'live', color: '#C4F44A', logo: '/venues/peddleswap.png', line: 'The official DEX of Gully Chain: swap, earn fees from liquidity, lock tokens or LP.' },
  { key: 'peddles', name: 'Peddles', kind: 'Launchpad', domain: 'peddles.xyz', url: 'https://peddles.xyz/', page: 'peddles', status: 'live', color: '#27B6FF', logo: '/venues/peddles.svg', line: 'Launch memecoins paired to tokenised stocks; holders are paid in that stock.' },
]
/** Every product the landing presents: the eight Gully-named ones and the Peddle family. */
export const PRODUCT_COUNT = HUB_PRODUCTS.length + PEDDLE_FAMILY.length
const COUNT_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen']
export const PRODUCT_COUNT_WORD = COUNT_WORDS[PRODUCT_COUNT] ?? String(PRODUCT_COUNT)
/** The landing's title and description: the '/' entry of src/content/seoPages.ts, the table the server's head tags are
    written from too (scripts/test-hub-landing.mjs checks them against PRODUCT_COUNT). */
export const LANDING_TITLE = SEO_PAGES['/'].title
export const LANDING_DESCRIPTION = SEO_PAGES['/'].description
/** The landing's headline, in the three parts the page sets it in (owner, 2026-11-20: only what the app offers). */
export const LANDING_HEADLINE: [string, string, string] = ['Chains, storage, analytics', 'and builds,', 'in one app.']
/** The landing's opening sentence, under its headline (the server's pre-render opens with it too). */
export const LANDING_LEDE = 'The Gully Labs app is where you order your own chain, pin files to IPFS, track your sites and hire the team that runs Gully Chain in production.'

/** One venue of the /api/stats document, as much of it as the family cards read. */
export interface StatsVenue {
  key: string
  state: string
  tvlUsd?: number | null
  volumeAllUsd?: number | null
  volume30dUsd?: number | null
  volume24hUsd?: number | null
  feesAllUsd?: number | null
  fees24hUsd?: number | null
  daily?: { t: number; v: number }[]
  series?: { volume?: { t: number; v: number }[]; fees?: { t: number; v: number }[]; tvl?: { t: number; v: number }[] }
}
export interface PeddleFigure {
  label: string
  v: number
}
export interface PeddleReading {
  state: 'loading' | 'ok' | 'error'
  /** Value locked, volume and fees, each only when the venue publishes it (never a zero in place of a missing figure). */
  tvl: PeddleFigure | null
  volume: PeddleFigure | null
  fees: PeddleFigure | null
  /** Up to 30 daily points for the sparkline: volume when the venue has a volume history, else value locked. */
  spark: number[]
  sparkOf: 'volume' | 'tvl' | null
  why?: string
}
const fig = (label: string, v: unknown): PeddleFigure | null => (typeof v === 'number' && Number.isFinite(v) ? { label, v } : null)

/** The family's live readings from /api/stats. No document yet: loading. A venue the server could not read: error. */
export function peddleReadings(stats: { venues?: StatsVenue[] } | null | undefined): Record<PeddleKey, PeddleReading> {
  const out = {} as Record<PeddleKey, PeddleReading>
  for (const p of PEDDLE_FAMILY) {
    const none = { tvl: null, volume: null, fees: null, spark: [], sparkOf: null }
    if (!stats) {
      out[p.key] = { state: 'loading', ...none, why: 'Reading the live figures…' }
      continue
    }
    const v = (stats.venues ?? []).find((x) => x.key === p.key)
    if (!v || v.state !== 'ok') {
      out[p.key] = { state: 'error', ...none, why: `${p.name} figures unreadable right now` }
      continue
    }
    const vol = (v.series?.volume?.length ? v.series.volume : v.daily) ?? []
    const tvl = v.series?.tvl ?? []
    const useVol = vol.filter((d) => d.v > 0).length >= 2
    const pts = (useVol ? vol : tvl).slice(-30).map((d) => d.v)
    out[p.key] = {
      state: 'ok',
      tvl: fig('value locked', v.tvlUsd),
      volume: fig('volume, all time', v.volumeAllUsd) ?? fig('volume, 30 d', v.volume30dUsd) ?? fig('volume, 24 h', v.volume24hUsd),
      fees: fig('fees, all time', v.feesAllUsd) ?? fig('fees, 24 h', v.fees24hUsd),
      spark: pts.length >= 2 ? pts : [],
      sparkOf: pts.length >= 2 ? (useVol ? 'volume' : 'tvl') : null,
    }
    const r = out[p.key]
    if (!r.tvl && !r.volume && !r.fees) r.why = `${p.name} publishes no dollar figure yet`
  }
  return out
}

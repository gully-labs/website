/* Landing v3 catalog (2026-10-26): every Gully Labs product (one page each at /products/<slug>) and every service we
   sell to other teams. Copy only: no figure is typed in here, every number on the pages is read live.
   server/seo.mjs restates each product's title and description (PRODUCT_PAGES) for crawlers; keep the two in step. */

import { GULLY_CORE } from '../content/gullyCore.generated.ts'
import { PAY_NAME, PRODUCT_BRANDS, payText, type BrandKey } from '../data/productBrands.ts'

export type Group = 'chain' | 'labs'
export type Slug = 'gully-id' | 'chain' | 'street' | 'bridge' | 'safe' | 'pay' | 'rpc' | 'holders' | 'security' | 'ai' | 'studio' | 'ipfs' | 'quests' | 'offerwall' | 'gully-social' | 'copy-trading' | 'gully-core' | 'gully-sentry'

/** A logo straight from a product's kit (web copies in public/brand/web/logos or the kit SVG), or, for a product with
    no kit of its own, the Gully Chain (or Gully Labs) kit mark with the product's name beside it. */
export type LogoDef =
  | { kind: 'kit'; webp?: string; src: string; w: number; h: number; display: number }
  | { kind: 'mark'; mark: BrandKey; label: string }

export interface Feature {
  t: string
  d: string
}
export interface ProductDef {
  slug: Slug
  name: string
  group: Group
  /** One line, the hero's promise. */
  line: string
  /** Shorter, for the logo wall. */
  short: string
  logo: LogoDef
  url: string
  urlLabel: string
  /** The hero's main button label (default "Open <urlLabel>"), and an optional second product link beside it. */
  cta?: string
  cta2?: [string, string]
  docs?: string
  /** The /api/hub surfaces that make up its live state. */
  hub: string[]
  /** Kit OG image (public/brand/web/og). */
  og: string
  category: string
  features: Feature[]
  how: [string, string][]
  faq: [string, string][]
  /** Where its prices live: read live from /api/plans ('security' | 'holders'), quoted per project, or free. */
  pricing: 'security' | 'holders' | 'free-testnet' | 'free' | 'core' | 'on-site' | 'quoted'
  /** Where it runs, when it is not simply "Runs on Gully Chain" (a product on several chains). */
  runs?: string
}

/** A product's kit logo from the brand registry (src/data/productBrands.ts), at a display height tuned per file. */
const kitLogo = (key: BrandKey, display: number, file: 'icon' | 'logo' = 'logo'): LogoDef => {
  const f = file === 'icon' ? PRODUCT_BRANDS[key].icon : PRODUCT_BRANDS[key].logo!
  return { kind: 'kit', src: f.src, w: f.w ?? 1, h: f.h ?? 1, display }
}
const LOGO = {
  // GullyChain brand kit v4 is icon-only (no wordmark file): the kit gc-icon.svg, byte-identical
  chain: kitLogo('chain', 36, 'icon'),
  core: kitLogo('core', 34),
  kre8: kitLogo('kre8', 40),
  id: kitLogo('id', 34),
  pay: kitLogo('pay', 34),
  rpc: kitLogo('rpc', 38),
  holders: kitLogo('holdermaps', 34),
  security: kitLogo('security', 30),
  ai: kitLogo('ai', 40),
  studio: kitLogo('studio', 44),
} satisfies Record<string, LogoDef>

/** The kre8 app runs on its testnet host today (kre8.fun itself is the landing). */
const STREET = 'https://testnet.kre8.fun'
/** "A, B and C" */
const andList = (xs: readonly string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`)
/* No testnet on gullylabs.xyz (owner, 2026-12-01): this site names mainnets only. The manifest reading still lists the
   test network (the product sites and the docs use it), so it is left out here. */
const MSIG_CHAINS = andList(GULLY_CORE.multisigChains.filter((n) => !/test\s?net/i.test(n)))
const CORE_WHERE = `On ${andList(GULLY_CORE.liveMainnets)} mainnet${GULLY_CORE.liveMainnets.length === 1 ? '' : 's'}.`
const MSIG_HOST = GULLY_CORE.multisigUrl.replace(/^https:\/\//, '')
const CORE_MAINNETS = GULLY_CORE.liveMainnets.length

export const PRODUCTS: ProductDef[] = [
  {
    slug: 'gully-id',
    name: 'Gully ID',
    group: 'labs',
    line: 'Passwordless sign-in for any app: passkeys, wallets and email over OpenID Connect, with per-app consent.',
    short: 'Passwordless sign-in for any app.',
    logo: LOGO.id,
    url: 'https://gullyid.xyz',
    urlLabel: 'gullyid.xyz',
    docs: 'https://gullyid.xyz/developers',
    hub: ['gully-id'],
    og: '/brand/web/og/gully-labs.jpg',
    category: 'SecurityApplication',
    features: [
      { t: 'Passkeys, wallets and email', d: 'Sign in with a passkey, a wallet (SIWE) or an email code. No passwords.' },
      { t: 'Standard OpenID Connect', d: 'Any app or website adds it like any OIDC provider, or with the Sign in with Gully SDK.' },
      { t: 'Per-app consent', d: 'People choose what each app receives; recovery is slow and visible.' },
      { t: 'Developer console', d: 'Register apps, set redirect URIs and see sign-ins at gullyid.xyz/developers/console.' },
    ],
    how: [
      ['Register your app', 'Create it in the developer console and copy the client ID.'],
      ['Add the button', 'Use the SDK or any OIDC library with gullyid.xyz as the issuer.'],
      ['Read the claims', 'Get the person’s ID and only what they agreed to share.'],
    ],
    faq: [
      ['Is it free?', 'Free up to 1,000 monthly active users; larger plans are billed through Gully Pay.'],
      ['Which Gully products use it?', 'kre8, Swoop Ads, Gully Pay and the Gully Labs app sign in with it today, and every other Gully product is moving to it.'],
      ['Google and X sign-in?', 'Coming: the provider keys are pending.'],
    ],
    pricing: 'on-site',
  },
  {
    slug: 'chain',
    name: 'Gully Chain',
    group: 'chain',
    line: 'An Arbitrum Orbit L3 for launches and trading, with Gully Core built in as its launchpad and DEX core.',
    short: 'L3 on Arbitrum. Testnet 485590 live.',
    logo: LOGO.chain,
    url: 'https://gullychain.xyz',
    urlLabel: 'gullychain.xyz',
    docs: 'https://docs.gullychain.xyz',
    hub: ['chain-site', 'rpc-public', 'explorer', 'faucet', 'indexer', 'docs', 'devportal'],
    og: '/brand/web/og/gully-chain.png',
    category: 'BlockchainNetwork',
    features: [
      { t: 'Arbitrum Orbit L3', d: 'Settles to Arbitrum. Chain id 485590 on testnet, with its own explorer, faucet and indexer.' },
      { t: 'Gully Core built in', d: 'The launchpad is part of the chain: a token and its pool in one step, graduation to Gully Swap.' },
      { t: 'Served by Gully RPC', d: 'A free public RPC, plus keyed access at rpc.gullyrpc.xyz/<project>/evm/485590.' },
      { t: 'Two bridges', d: 'The canonical Arbitrum bridge and a Hyperlane fast lane (gETH) in Gully Bridge.' },
      { t: 'Names and quests', d: '.gully names, on-chain Quests with ETH reward pools and the Arcade, all in kre8.fun.' },
      { t: 'Open data', d: 'Tokens, trades, names and quests as JSON from the indexer; every figure here comes from it.' },
    ],
    how: [
      ['Add the network', 'Chain 485590 with the public RPC or your Gully RPC key, and the explorer.'],
      ['Get test ETH', 'The faucet, or bridge from Arbitrum Sepolia through Gully Bridge.'],
      ['Launch or build', 'Launch a token on Gully Core, or deploy your contracts with the developer portal.'],
    ],
    faq: [
      ['Is Gully Chain on mainnet?', 'Not yet. The testnet (chain 485590) is live; mainnet follows the testnet programme.'],
      ['Can you launch a chain like this for us?', 'Yes. Chain launch is one of our services: the same Orbit stack, explorer, bridge and RPC, run by us.'],
      ['Where do I get an RPC key?', 'From Gully RPC: Free, Developer or Business plans at gullyrpc.xyz/pricing. The public endpoint stays free and rate-limited.'],
    ],
    pricing: 'free-testnet',
  },
  {
    slug: 'street',
    name: 'kre8.fun',
    group: 'chain',
    line: 'The Gully Chain app: a social feed, five wallets per passkey, copy trading, Quests and the launchpad.',
    short: 'Social trading app on Gully Chain.',
    logo: LOGO.kre8,
    url: STREET,
    urlLabel: 'kre8.fun',
    docs: 'https://docs.gullychain.xyz',
    hub: ['street', 'social', 'copy'],
    og: '/brand/web/og/gully-chain.png',
    category: 'FinanceApplication',
    features: [
      { t: 'Social feed', d: 'Launches, trades and swaps on Gully Chain as they happen, from the indexer.' },
      { t: 'Passkey wallets', d: 'Up to five wallets behind one passkey: no seed phrase to write down.' },
      { t: 'Copy trading', d: 'Follow a wallet and mirror its trades with your own limits.' },
      { t: 'Launchpad and swap', d: 'Gully Core launches and Gully Swap in the same app.' },
      { t: 'Quests and Arcade', d: 'On-chain quests with ETH rewards, and games scored on chain.' },
      { t: '.gully names', d: 'A readable name for your wallet, shown across the feed.' },
    ],
    how: [
      ['Sign in with a passkey', 'Your wallets are created for you, on Gully Chain testnet.'],
      ['Fund a wallet', 'Faucet or bridge, then trade, launch or follow.'],
      ['Earn on Quests', 'Complete quests to claim from their ETH reward pools.'],
    ],
    faq: [
      ['Is kre8.fun custodial?', 'No. Your passkey controls your wallets.'],
      ['Which network does it use?', 'Gully Chain testnet, chain 485590.'],
    ],
    pricing: 'free-testnet',
  },
  {
    slug: 'bridge',
    name: 'Gully Bridge',
    group: 'chain',
    line: 'Move ETH between Arbitrum Sepolia and Gully Chain: a Hyperlane fast lane (gETH) and the canonical bridge.',
    short: 'Fast lane (gETH) plus canonical.',
    logo: { kind: 'mark', mark: 'chain', label: 'Gully Bridge' },
    url: 'https://testnet-bridge.gullychain.xyz',
    urlLabel: 'testnet-bridge.gullychain.xyz',
    docs: 'https://docs.gullychain.xyz',
    hub: ['bridge'],
    og: '/brand/web/og/gully-chain.png',
    category: 'FinanceApplication',
    features: [
      { t: 'Fast lane', d: 'Hyperlane warp route: ETH locked on Arbitrum Sepolia mints gETH on Gully Chain in about a minute.' },
      { t: 'Canonical lane', d: 'The Arbitrum Orbit bridge for native ETH, with its standard withdrawal window.' },
      { t: 'Fully backed', d: 'Every gETH is backed by ETH held by the route on Arbitrum Sepolia; both figures are on this page.' },
      { t: 'Our own relayer', d: 'Messages are relayed and validated by Gully-run Hyperlane agents.' },
    ],
    how: [
      ['Pick a lane', 'Fast (gETH) for speed, Canonical for native ETH.'],
      ['Sign once', 'Your wallet sends the deposit on the source chain.'],
      ['Receive', 'gETH or ETH arrives in the same wallet on the other side.'],
    ],
    faq: [
      ['What is gETH?', 'Gully Bridged ETH: an ERC-20 on Gully Chain, minted 1:1 against ETH locked on Arbitrum Sepolia.'],
      ['Is this mainnet?', 'No. Both lanes run on testnets today.'],
    ],
    pricing: 'free-testnet',
  },
  {
    slug: 'safe',
    name: 'Gully Multisig',
    group: 'chain',
    line: `Team and treasury multisigs on ${MSIG_CHAINS}, on the Safe 1.4.1 contracts, run by Gully Labs.`,
    short: `Team and treasury multisigs on ${MSIG_CHAINS}.`,
    runs: `Runs on ${MSIG_CHAINS}`,
    logo: { kind: 'mark', mark: 'multisig', label: 'Gully Multisig' },
    url: GULLY_CORE.multisigUrl,
    urlLabel: MSIG_HOST,
    docs: 'https://docs.gullychain.xyz/multisig/',
    hub: ['safe'],
    og: '/brand/web/og/gully-chain.png',
    category: 'FinanceApplication',
    features: [
      { t: 'M-of-N signing', d: 'Any number of owners and a threshold you choose.' },
      { t: 'Team treasuries', d: 'Hold launch proceeds and protocol fees under shared control.' },
      { t: 'Where it runs', d: `${MSIG_CHAINS}: Gully runs its own Safe transaction service for each, with a chain switcher in the app.` },
      { t: 'Gully ID as a signer', d: 'A Gully ID passkey wallet can sign as one of the owners.' },
    ],
    how: [
      ['Create a multisig', 'Pick the chain, add owners and set the threshold.'],
      ['Fund it', 'Send ETH or tokens to the Safe address.'],
      ['Propose and sign', 'Owners sign until the threshold is met, then it executes.'],
    ],
    faq: [
      ['Is Gully Multisig live?', `Yes, on ${MSIG_CHAINS}. This page shows its real state, checked every minute at ${MSIG_HOST}, its only address.`],
      ['Which contracts does it use?', 'Safe 1.4.1, verified on verify.gullychain.xyz for every chain it serves. Gully Labs runs the app and the services; Safe does not.'],
    ],
    pricing: 'free',
  },
  {
    slug: 'gully-sentry',
    name: 'Gully Sentry',
    group: 'chain',
    line: 'Free testnet Sentry Keys and light watchers that check every Gully Chain assertion against their own node.',
    short: 'Watchers that check Gully Chain.',
    logo: { kind: 'mark', mark: 'chain', label: 'Gully Sentry' },
    url: 'https://sentry.gullychain.xyz/',
    urlLabel: 'sentry.gullychain.xyz',
    cta: 'Claim a free Sentry Key',
    cta2: ['Run a sentry', 'https://sentry.gullychain.xyz/run/'],
    docs: 'https://docs.gullychain.xyz/sentry/',
    hub: ['sentry'],
    og: '/brand/web/og/gully-chain.png',
    category: 'SecurityApplication',
    features: [
      { t: 'Free testnet Sentry Keys', d: 'An ERC-721 licence on Gully Chain testnet (0xa24b…30Ac). Claim one free on sentry.gullychain.xyz.' },
      { t: 'A light watcher', d: 'The gully-sentry CLI or Docker image follows its own Gully Chain node; no validator hardware.' },
      { t: 'Checks every assertion', d: 'Each Gully Chain assertion posted to Arbitrum Sepolia is compared with what your own node computed.' },
      { t: 'Signed heartbeats', d: 'Every 10 minutes the watcher signs an EIP-712 heartbeat, so the network can see who is watching.' },
      { t: 'Alarms', d: 'A mismatch between an assertion and your node raises an alarm on the watcher and on the live network page.' },
      { t: 'Open network view', d: 'Active keys, operators, heartbeats and the chain verdict are public at sentry.gullychain.xyz/network.' },
    ],
    how: [
      ['Claim a key', 'Connect a wallet on sentry.gullychain.xyz and claim a free testnet Sentry Key.'],
      ['Run a sentry', 'Start the gully-sentry CLI or Docker image with your key (sentry.gullychain.xyz/run).'],
      ['Watch the chain', 'It checks each assertion against its node and signs a heartbeat every 10 minutes.'],
    ],
    faq: [
      ['Do testnet keys have value?', 'No. Testnet Sentry Keys have no value and do not convert to mainnet keys.'],
      ['Who can claim one?', 'Anyone outside the United States and sanctioned regions. The risk and terms pages on sentry.gullychain.xyz apply.'],
      ['What does a sentry check?', 'That every Gully Chain assertion posted to Arbitrum Sepolia matches the state its own node computed.'],
    ],
    pricing: 'free-testnet',
  },
  {
    slug: 'pay',
    name: PAY_NAME,
    group: 'labs',
    line: 'x402 payments, hosted checkout and a merchant OS, settled on chain to your own wallet.',
    short: 'x402 payments and checkout.',
    logo: LOGO.pay,
    url: 'https://gullypay.xyz',
    urlLabel: 'gullypay.xyz',
    docs: 'https://gullypay.xyz/docs',
    hub: ['pay', 'x402'],
    og: '/brand/web/og/gully-pay.jpg',
    category: 'FinanceApplication',
    features: [
      { t: 'x402 facilitator', d: 'Pay-per-request for APIs and agents, Gully Chain among its networks.' },
      { t: 'Hosted checkout', d: 'Pay links and invoices; payments go straight to the merchant wallet.' },
      { t: 'Merchant OS', d: 'Stores, webhooks per step (paid, confirmed, settled) and receipts.' },
      { t: 'Gateway for every Gully product', d: payText('Every Gully product bills through Gully Pay.') },
      { t: 'Paid in stablecoins', d: 'Checkout and x402 settle in USDC on the chains your buyers already use.' },
    ],
    how: [
      ['Open a store', 'Sign up and name your store; payouts go to your own wallet.'],
      ['Share a link or add x402', 'A pay link per order, or x402 in front of an API.'],
      ['Get the webhook', 'One signed webhook per step, with receipts.'],
    ],
    faq: [
      [payText('How many payments has Gully Pay processed?'), 'None yet. Sign-up is open; this page shows the live networks and uptime instead of volume.'],
      ['Is it custodial?', 'No. Funds settle to the merchant wallet.'],
    ],
    pricing: 'on-site',
  },
  {
    slug: 'rpc',
    name: 'Gully RPC',
    group: 'labs',
    line: 'One key for every network: the node control plane and RPC gateway behind every Gully chain.',
    short: 'RPC gateway, one key for every chain.',
    logo: LOGO.rpc,
    url: 'https://gullyrpc.xyz',
    urlLabel: 'gullyrpc.xyz',
    docs: 'https://gullyrpc.xyz/docs/',
    hub: ['rpc-site', 'rpc-app', 'rpc-gateway'],
    og: '/brand/web/og/gully-rpc.jpg',
    category: 'DeveloperApplication',
    features: [
      { t: 'One URL shape', d: 'rpc.gullyrpc.xyz/<project>/evm/<chainId> for every network we serve.' },
      { t: 'Every Gully chain', d: 'Every chain Gully runs is served through Gully RPC, with the same key.' },
      { t: 'Usage per project', d: 'Requests, errors and latency per key, in the portal.' },
      { t: 'Billed through Gully Pay', d: 'Plans paid on chain; no cards on file.' },
    ],
    how: [
      ['Get a key', 'Create a project in the Gully RPC app.'],
      ['Swap the URL', 'Use your project URL in viem, ethers or wagmi.'],
      ['Watch usage', 'Requests, errors and latency per project.'],
    ],
    faq: [['Which networks are served?', 'The live list is on this page, read from the gateway itself.']],
    pricing: 'on-site',
  },
  {
    slug: 'holders',
    name: 'HolderMaps',
    group: 'labs',
    line: 'Who really holds a token: bubble maps, wallet clusters and deep checks, Gully Chain tokens included.',
    short: 'Holder bubble maps and deep checks.',
    logo: LOGO.holders,
    url: 'https://holdermaps.xyz',
    urlLabel: 'holdermaps.xyz',
    docs: 'https://docs.gullylabs.xyz/holder-map',
    hub: ['holders'],
    og: '/brand/web/og/holdermaps.jpg',
    category: 'FinanceApplication',
    features: [
      { t: 'Bubble maps', d: 'The biggest wallets as bubbles; links are shared funding and transfers.' },
      { t: 'Launch health', d: 'Bundled buys, snipers, the deployer’s record and liquidity, scored part by part.' },
      { t: 'Deep check', d: 'Funding trace and shared-funder clusters in one report.' },
      { t: 'Embed and API', d: 'A one-tag embed for launchpads and a public JSON API.' },
    ],
    how: [
      ['Paste a token', 'Any contract on a supported chain, Gully Chain included.'],
      ['Read the map', 'Clusters, insiders and the launch checks.'],
      ['Go deeper', 'Run a Deep check or set cluster alerts.'],
    ],
    faq: [['Which chains?', 'Gully Chain, Robinhood Chain, BNB Chain, Base, HyperEVM and Solana.']],
    pricing: 'holders',
  },
  {
    slug: 'security',
    name: 'Gully Security',
    group: 'labs',
    line: 'AI security scans, contract monitors and the Gully Score for any contract, Gully Chain contracts included.',
    short: 'AI scans, monitors and the Gully Score.',
    logo: LOGO.security,
    url: 'https://gullysecurity.xyz',
    urlLabel: 'gullysecurity.xyz',
    docs: 'https://docs.gullylabs.xyz/gully-security',
    hub: ['security'],
    og: '/brand/web/og/gully-security.jpg',
    category: 'SecurityApplication',
    features: [
      { t: 'AI Security Scan', d: 'A deployed contract or a repository, scanned with findings by severity, file and line.' },
      { t: 'Security Review', d: 'People read your code; quoted per project.' },
      { t: 'Monitors', d: 'Alerts on risky changes by Telegram or webhook.' },
      { t: 'Gully Score', d: 'A public 0–100 score from evidence only. Nobody can pay to change it.' },
    ],
    how: [
      ['Scan it', 'Paste an address or upload code.'],
      ['Read the report', 'Findings, the tools that ran and the limits of an automated scan.'],
      ['Monitor it', 'Turn on monitors, publish the report if you choose.'],
    ],
    faq: [['Is a scan an audit?', 'No. An automated scan is not an audit; Security Reviews are done by people and quoted per project.']],
    pricing: 'security',
  },
  {
    slug: 'ai',
    name: 'Gully AI',
    group: 'labs',
    line: 'Answers about Gully with sources and live figures; the Gully AI API opens when its GPU box is up.',
    short: 'Cited answers; API coming.',
    logo: LOGO.ai,
    url: 'https://gullyai.xyz',
    urlLabel: 'gullyai.xyz',
    docs: 'https://gullyai.xyz/docs/',
    hub: ['gullyai', 'ai-api'],
    og: '/brand/web/og/gully-ai.jpg',
    category: 'DeveloperApplication',
    features: [
      { t: 'Cited answers', d: 'Every answer names its sources and quotes live figures where they matter.' },
      { t: 'Everywhere', d: 'On the site, in the docs, in the app and in Telegram.' },
      { t: 'API (coming)', d: 'Shown as coming until the gateway answers; never as down.' },
    ],
    how: [
      ['Ask', 'Ask about any Gully product, plan or doc.'],
      ['Check the sources', 'Each answer links what it read.'],
      ['Build on it', 'The API opens with the GPU box.'],
    ],
    faq: [['Can you add AI to our product?', 'Yes. AI integration is one of our services.']],
    pricing: 'on-site',
  },
  {
    slug: 'studio',
    name: 'Gully Studio',
    group: 'labs',
    line: 'Our game studio: Unity 3D titles on Gully Chain with the Gully Game SDK, paid through Gully Pay.',
    short: 'Unity 3D games on Gully Chain.',
    logo: LOGO.studio,
    url: 'https://gullystudio.xyz',
    urlLabel: 'gullystudio.xyz',
    docs: 'https://docs.gullystudio.xyz',
    hub: ['studio', 'studio-dev', 'studio-docs'],
    og: '/brand/web/og/gully-studio.jpg',
    category: 'GameApplication',
    features: [
      { t: 'Unity 3D', d: 'Games built in Unity with the Gully Game SDK for wallets and items.' },
      { t: 'Scores on chain', d: 'Seasons and scores on the GullyArcade contract on Gully Chain.' },
      { t: 'Gully Pay inside', d: 'In-game purchases settle through Gully Pay.' },
    ],
    how: [
      ['Build in Unity', 'The Gully Game SDK for wallets, items and scores.'],
      ['Ship on Gully Chain', 'Items and scores on chain.'],
      ['Sell with Gully Pay', 'Purchases settled on chain.'],
    ],
    faq: [['Do you build games for others?', 'Yes. Game development is one of our services.']],
    pricing: 'quoted',
  },
  {
    slug: 'ipfs',
    name: 'Gully IPFS',
    group: 'labs',
    line: 'Our IPFS node and read-only gateway for Gully content: token art, metadata, NFT art and .gully sites.',
    short: 'Pinned content and a gateway.',
    logo: { kind: 'mark', mark: 'labs', label: 'Gully IPFS' },
    url: 'https://docs.gullylabs.xyz/ipfs',
    urlLabel: 'docs.gullylabs.xyz/ipfs',
    docs: 'https://docs.gullylabs.xyz/ipfs',
    hub: ['ipfs'],
    og: '/brand/web/og/gully-labs.jpg',
    category: 'DeveloperApplication',
    features: [
      { t: 'Pinned for good', d: 'Token images, metadata and NFT art pinned on our own Kubo node.' },
      { t: 'Read-only gateway', d: 'ipfs.gullylabs.xyz/ipfs/<CID> serves only what we pin.' },
      { t: '.gully sites', d: 'Point a .gully name’s contenthash at a CID.' },
    ],
    how: [
      ['We pin it', 'Gully content only.'],
      ['Link the CID', 'Our gateway or any IPFS gateway.'],
      ['Name it', 'A .gully name for a site on IPFS.'],
    ],
    faq: [['Can I pin my own files?', 'Not as a public service: the gateway serves Gully content only.']],
    pricing: 'quoted',
  },
  {
    slug: 'quests',
    name: 'Gully Quests',
    group: 'chain',
    line: 'On-chain quests on Gully Chain: tasks verified by contract, rewards paid from ETH pools.',
    short: 'On-chain quests with ETH pools.',
    logo: { kind: 'mark', mark: 'chain', label: 'Gully Quests' },
    url: `${STREET}/quests`,
    urlLabel: 'kre8.fun/quests',
    docs: 'https://docs.gullycore.xyz/',
    hub: ['street', 'indexer'],
    og: '/brand/web/og/gully-chain.png',
    category: 'GameApplication',
    features: [
      { t: 'Verified on chain', d: 'Names, holdings, launchpad trades, swaps, bridging, arcade scores and referrals.' },
      { t: 'ETH reward pools', d: 'Each quest is funded up front; claims pay from its pool.' },
      { t: 'Open registry', d: 'Anyone can read the QuestRegistry; the indexer serves stats and completions.' },
    ],
    how: [
      ['Pick a quest', 'In kre8.fun’s Quests tab.'],
      ['Do it on chain', 'The verifier checks your wallet.'],
      ['Claim', 'The reward is paid from the quest’s pool.'],
    ],
    faq: [['Can we run quests for our launch?', 'Yes. Token launch and growth campaigns are one of our services.']],
    pricing: 'free-testnet',
  },
  {
    slug: 'offerwall',
    name: 'Gully Offerwall',
    group: 'chain',
    line: 'Advertisers fund quests through Gully Pay; players complete them on Gully Chain and earn USDC or points; publishers embed the wall and earn a share.',
    short: 'Funded quests any site can embed.',
    logo: { kind: 'mark', mark: 'chain', label: 'Gully Offerwall' },
    url: 'https://offers.kre8.fun/',
    urlLabel: 'offers.kre8.fun',
    docs: 'https://docs.gullychain.xyz/offerwall/',
    hub: ['offerwall'],
    og: '/brand/web/og/gully-chain.png',
    category: 'GameApplication',
    features: [
      { t: 'Built on Gully Quests', d: 'OfferwallManager on Gully Chain testnet 485590 creates each offer as a quest in the Gully Quests QuestRegistry, verified on chain.' },
      { t: 'USDC or points', d: 'Players complete offers on Gully Chain and earn USDC or points from the advertiser’s budget.' },
      { t: 'Publishers earn a share', d: 'Any site or game embeds the wall with an iframe or offerwall.js and earns a share of every completion.' },
      { t: 'Sign in with Gully ID', d: 'Players and advertisers sign in with Gully ID (gullyid.xyz): passkey, wallet or email.' },
      { t: 'Funded through Gully Pay', d: 'Advertisers pay for campaigns through Gully Pay checkout (rolling out).' },
      { t: 'Open stats', d: 'Completions, payouts and players as public JSON at offers.kre8.fun/v1/stats; the figures on this page come from it.' },
    ],
    how: [
      ['Advertisers fund a campaign', 'Create offers in the dashboard and fund the budget through Gully Pay.'],
      ['Publishers embed the wall', 'Add a placement, then the iframe or offerwall.js on any page.'],
      ['Players complete and earn', 'Sign in with Gully ID, do the task on Gully Chain, receive USDC or points.'],
    ],
    faq: [
      ['Which contracts run it?', 'OfferwallManager 0xD6a8c4151a7ED9865a540D20BDD42073DC9c74Bf on Gully Chain testnet 485590, built on the Gully Quests QuestRegistry 0xE3E57e15A9973281A8de2B3bedd512BE8C3813Bb.'],
      ['Is it on mainnet?', 'Not yet. Gully Offerwall is live on Gully Chain testnet 485590; Gully Pay checkout for advertisers is rolling out.'],
      ['Can our game or site show it?', 'Yes. Any site can embed the wall (iframe or offerwall.js) and earn a share of completions.'],
    ],
    pricing: 'free-testnet',
  },
  {
    slug: 'gully-social',
    name: 'Gully Social',
    group: 'chain',
    line: 'The social layer of Gully Chain: posts, follows, replies and profiles tied to your wallet and .gully name, in the kre8.fun app.',
    short: 'Posts and follows tied to your wallet.',
    logo: { kind: 'mark', mark: 'chain', label: 'Gully Social' },
    url: STREET,
    urlLabel: 'kre8.fun',
    docs: 'https://docs.gullychain.xyz',
    hub: ['social-api', 'social', 'street'],
    og: '/brand/web/og/gully-chain.png',
    category: 'SocialNetworkingApplication',
    features: [
      { t: 'Your profile is your wallet', d: 'Posts, followers and points belong to your Gully Chain address and show your .gully name.' },
      { t: 'Posts, replies and likes', d: 'Write in the Home feed beside launches, trades and swaps read live from the indexer.' },
      { t: 'Follows and People', d: 'Follow traders and builders; Explore lists the newest, most followed and verified accounts.' },
      { t: 'Device keys, no pop-ups', d: 'Each browser signs with its own device key, authorised once by your wallet or passkey account.' },
      { t: 'Get verified', d: 'A verified badge for your X handle, paid in ETH or USDC.e on Gully Chain testnet and attested on chain.' },
      { t: 'Invites and share cards', d: 'Invite codes earn points; every profile, trade and quest has a share card with live figures.' },
    ],
    how: [
      ['Sign in with a passkey', 'Open kre8.fun; your wallet is your account.'],
      ['Claim a .gully name', 'Your name shows on every post, reply and follow.'],
      ['Post and follow', 'Write from Home and follow people from Explore or any profile.'],
    ],
    faq: [
      ['Where is Gully Social?', 'Inside the kre8.fun app at kre8.fun: the Home feed, Explore and your profile.'],
      ['Who owns my posts?', 'They are tied to your wallet address; nobody else can post as you without a key you authorised.'],
      ['Which network does it use?', 'Gully Chain testnet, chain 485590.'],
    ],
    pricing: 'free-testnet',
  },
  {
    slug: 'copy-trading',
    name: 'Copy Trading',
    group: 'chain',
    line: 'Follow a Gully Chain trader and mirror their trades from your own passkey wallet, with your own limits and an on-chain fee capped at 1%.',
    short: 'Mirror a trader with your own limits.',
    logo: { kind: 'mark', mark: 'chain', label: 'Copy Trading' },
    url: `${STREET}/copy`,
    urlLabel: 'kre8.fun/copy',
    docs: 'https://docs.gullychain.xyz',
    hub: ['copy', 'street'],
    og: '/brand/web/og/gully-chain.png',
    category: 'FinanceApplication',
    features: [
      { t: 'Leaderboard from the chain', d: 'Every leader’s trades, volume, realised PnL and followers come from indexed Gully Chain trades.' },
      { t: 'Your own limits', d: 'A fixed size or a share of the leader’s trade, a per-trade and a daily cap, slippage, a stop, and only-these or never-these tokens. Stop at any time.' },
      { t: 'Your wallet, a session key', d: 'Copies run from one of your passkey wallets through a scoped session key, never a custodial balance.' },
      { t: 'Fees on chain', d: 'GullyCopyFees takes the copy fee (0.5% default, 1% hard cap) and pays the leader’s share on chain.' },
      { t: 'Lead and earn', d: 'Traders who are copied see their followers and fees earned on their leader page (/me/leader).' },
    ],
    how: [
      ['Pick a leader', 'Open Copy trading in the kre8.fun app and compare leaders.'],
      ['Set your limits', 'Choose a wallet, the size per trade and the per-trade and daily caps.'],
      ['Copy runs on chain', 'The engine mirrors each new trade within your limits; your copies list every fill.'],
    ],
    faq: [
      ['Where is it?', 'In the kre8.fun app: kre8.fun/copy lists the leaders, /me/copies your copies and /me/leader your own leader stats.'],
      ['Is it custodial?', 'No. Trades run from your own wallet through a session key you can revoke.'],
      ['Which network does it use?', 'Gully Chain testnet, chain 485590.'],
    ],
    pricing: 'free-testnet',
  },
  {
    slug: 'gully-core',
    name: 'Gully Core',
    group: 'chain',
    line: 'Launch a token, run a launchpad or own a DEX on one shared core, on the chains your users already use.',
    short: `Launchpads and DEXes on one core, live on ${CORE_MAINNETS} mainnets.`,
    runs: CORE_WHERE.replace(/^On /, 'Runs on ').replace(/\.$/, ''),
    logo: LOGO.core,
    url: 'https://gullycore.xyz',
    urlLabel: 'gullycore.xyz',
    cta2: ['Launch on kre8.fun · Testnet', `${STREET}/launch`],
    docs: 'https://docs.gullycore.xyz',
    hub: ['core-site', 'core-app'],
    og: PRODUCT_BRANDS.core.og!.src,
    category: 'FinanceApplication',
    features: [
      { t: 'One-step launch', d: 'A token and its pool in a single transaction, with a fee that opens high and falls to 1%.' },
      { t: 'Your own site', d: 'Launchpads, DEXes and stock markets on the shared core, with no contracts to deploy.' },
      { t: 'Checked by HolderMaps', d: 'Every launch can be mapped and health-checked.' },
      { t: 'For outside builders', d: 'A flat 0.30% of every trade on pools you create, and nothing else.' },
      { t: 'Its lineage', d: 'Built on PancakeSwap Infinity’s audited core.' },
    ],
    how: [
      ['Pick what to build', 'A token, a launchpad, a DEX, a stock market or a vault.'],
      ['Set the rules', 'Pick a chain, your fee share and a launch preset.'],
      ['Go live', 'It trades from the first block.'],
    ],
    faq: [
      ['Who builds Gully Core?', 'Gully Labs. It is our own launchpad and DEX core, built on PancakeSwap Infinity’s audited core.'],
      ['Where is it live?', `${CORE_WHERE} The home is gullycore.xyz and the app is app.gullycore.xyz. The list comes from the Gully Core manifest, gullycore.xyz/manifest.json.`],
    ],
    pricing: 'core',
  },
]

export const productBySlug = (s: string | undefined) => PRODUCTS.find((p) => p.slug === s) ?? null

/* No testnet on gullylabs.xyz (owner, 2026-12-01: "take testnet off our production sites"). A product that runs only
   on a test network has no page here: /products/<slug> answers 301 to the product's own site (server/hosts.mjs
   movedPageUrl reads the same list from server/data/page-content.json), and every link to it on this site goes
   straight to that site, labelled Testnet. Its copy below stays for the product's own site and the docs. */
export const isTestnetOnly = (p: Pick<ProductDef, 'pricing'>) => p.pricing === 'free-testnet'
/** The products with a page on gullylabs.xyz. */
export const PUBLIC_PRODUCTS: ProductDef[] = PRODUCTS.filter((p) => !isTestnetOnly(p))
/** Where a link to a product goes: its page here, or its own site when it is testnet-only. */
export const productLink = (p: Pick<ProductDef, 'pricing' | 'slug' | 'url'>) => (isTestnetOnly(p) ? p.url : `/products/${p.slug}`)

/** The product page's section headings (src/pages/products/ProductPage.tsx), also drawn in the page the server
    sends before scripts run (scripts/build-page-content.mjs). */
export const PRODUCT_SECTIONS = { features: 'What it does', how: 'Three steps', pricing: 'Prices in USD', faq: 'Questions', links: 'Go further' }
/** What the page says about price for a product with no published price table. */
export const pricingNote = (p: Pick<ProductDef, 'pricing' | 'urlLabel'>) =>
  p.pricing === 'free-testnet'
    ? 'Free on testnet. Mainnet pricing is published when mainnet opens.'
    : p.pricing === 'free'
      ? 'Free to use. You pay only the chain’s gas.'
      : p.pricing === 'core'
        ? `Builders pay ${GULLY_CORE.builderFeePct ?? 0.3}% of every trade on the pools they create, and nothing else; the Safe can lower it per pool and never raises it above ${GULLY_CORE.builderFeeCapPct ?? 0.4}%. Gully’s own surfaces (kre8) keep their own fee schedule.`
        : p.pricing === 'quoted' ? 'Quoted per project. Tell us what you need below.' : `Plans and fees are published on ${p.urlLabel}, in USD.`
/** Every question on a product's page: its own, then the one every product answers. */
export const productFaq = (p: Pick<ProductDef, 'name' | 'faq'>): [string, string][] => [...p.faq, [`Does ${p.name} support Gully Chain?`, 'Yes. Every Gully product supports Gully Chain. Where the chain stands today is on gullychain.xyz.']]
/** The line under a product's name: where it runs. */
export const runsLine = (p: Pick<ProductDef, 'group' | 'runs'>) => p.runs ?? (p.group === 'chain' ? 'Runs on Gully Chain' : 'Supports Gully Chain')

/* ---------------------------------------------------------------- services ---- */
export type ServiceKey = 'chain' | 'contracts' | 'security' | 'apps' | 'payments' | 'infra' | 'launch' | 'ai' | 'games'
export interface ServiceDef {
  key: ServiceKey
  title: string
  desc: string
  deliverables: string[]
  timeline: string
  /** Our own product that proves it. */
  proof: Slug
}
export const SERVICES: ServiceDef[] = [
  { key: 'chain', title: 'L2/L3 chain launch', desc: 'Your own Arbitrum Orbit rollup, run by us: the stack behind Gully Chain.', deliverables: ['Orbit L2/L3 deployment', 'Explorer, faucet, indexer', 'Canonical + Hyperlane bridge', 'RPC through Gully RPC', 'Monitoring and status'], timeline: 'Testnet in 2–4 weeks · mainnet 6–10 weeks', proof: 'chain' },
  { key: 'contracts', title: 'Smart contract development', desc: 'Tokens, launchpads, DEX pools, vaults and registries, written and tested for production.', deliverables: ['Solidity + Foundry test suites', 'Gas report', 'Deployment scripts and verification', 'Internal security review'], timeline: '2–8 weeks', proof: 'quests' },
  { key: 'security', title: 'Security reviews and monitoring', desc: 'AI scans, human reviews and live monitors from Gully Security.', deliverables: ['AI Security Scan report', 'Manual Security Review', 'Monitors with Telegram/webhook alerts', 'Gully Score page'], timeline: 'Scan same day · review 1–3 weeks', proof: 'security' },
  { key: 'apps', title: 'dApp, web and mobile development', desc: 'Front ends, wallets and apps like kre8.fun: passkeys, feeds, trading.', deliverables: ['React / Next.js web app', 'iOS and Android apps', 'Passkey and wallet sign-in', 'Indexer and API'], timeline: '4–12 weeks', proof: 'street' },
  { key: 'payments', title: 'Payments integration', desc: 'Crypto checkout and x402 pay-per-request with Gully Pay.', deliverables: ['Hosted checkout or pay links', 'x402 for APIs and agents', 'Signed webhooks', 'Settlement to your wallets'], timeline: '1–3 weeks', proof: 'pay' },
  { key: 'infra', title: 'RPC and infrastructure', desc: 'Nodes, gateways and observability with Gully RPC.', deliverables: ['Dedicated or shared nodes', 'RPC gateway with keys', 'Usage metering', 'Status page and alerts'], timeline: '1–4 weeks', proof: 'rpc' },
  { key: 'launch', title: 'Token launch, quests and growth', desc: 'Launch on Gully Core, map the holders, and grow with on-chain Quests.', deliverables: ['Launch plan and contracts', 'Gully Core launch', 'Quests campaign with reward pools', 'HolderMaps health checks'], timeline: '1–4 weeks', proof: 'gully-core' },
  { key: 'ai', title: 'AI integration', desc: 'Assistants that cite their sources and read live on-chain data, like Gully AI.', deliverables: ['Retrieval over your docs', 'Live data tools', 'Chat on web and Telegram', 'Evaluation and logs'], timeline: '2–6 weeks', proof: 'ai' },
  { key: 'games', title: 'Game development', desc: 'Unity 3D games with on-chain items and scores, from Gully Studio.', deliverables: ['Unity 3D game', 'Gully Game SDK integration', 'On-chain scores and items', 'In-game payments'], timeline: '8–24 weeks', proof: 'studio' },
]

/** The service a product page offers to build "one like it" (its Start a project link and its Links section). */
export const SERVICE_FOR: Partial<Record<Slug, ServiceKey>> = { 'gully-sentry': 'security', chain: 'chain', street: 'apps', bridge: 'chain', safe: 'contracts', pay: 'payments', rpc: 'infra', holders: 'apps', security: 'security', ai: 'ai', studio: 'games', ipfs: 'infra', quests: 'launch', offerwall: 'launch', 'gully-social': 'apps', 'copy-trading': 'apps', 'gully-core': 'launch' }

export const BUDGETS = ['Under $10k', '$10k–$25k', '$25k–$50k', '$50k–$100k', '$100k+', 'Not sure yet']

/* What the Gully Labs app offers (app.gullylabs.xyz), as the landing tells it. Owner, 2026-11-20: "i want gullylabs
   landing to only promote what's in the dapp and move all projects to a projects page".

   The app's sidebar (src/pages/developers/services/nav.ts SIDEBAR) lists ten pages. Seven are services or tools a
   customer uses: Chains, IPFS, Analytics, Services (development), Keys, Billing and Team; Overview, Activity and
   Settings are the account around them. The landing promotes those seven as six cards (Billing and Team share one).
   Every other Gully product is a project and lives on /projects.

   Plain data with no imports: server/landing.mjs reads it through server/data/page-content.json (written by
   scripts/build-page-content.mjs), and scripts/test-landing.mjs checks that it matches the app's sidebar. */

export interface AppService {
  key: 'chains' | 'ipfs' | 'analytics' | 'services' | 'keys' | 'billing'
  /** The sidebar pages this card covers (services/nav.ts ids). */
  pages: string[]
  label: string
  icon: string
  title: string
  /** What it does for you, in one line: the card's heading on the landing. */
  benefit: string
  body: string
  steps: [string, string, string]
  cta: string
  /** The page of the app, or of this site, the button opens. */
  href: string
  /** Docs page, when there is one. */
  docs?: string
  /** The probes (server/hub.mjs SURFACES keys) whose response time and uptime the card's chart draws. */
  probes: string[]
  /** What the chart draws: the probes' response time, the newest chain blocks, or the plans' prices in USD. */
  chart: 'latency' | 'blocks' | 'plans'
  /** What the chart is, in words. */
  caption: string
}

export const APP_URL = 'https://app.gullylabs.xyz'

export const APP_SERVICES: AppService[] = [
  {
    key: 'chains',
    pages: ['chains'],
    label: 'Chains',
    icon: 'boxes',
    title: 'Your own chain',
    benefit: 'Launch your own chain without running a server',
    body: 'Order an Arbitrum Orbit L2 or L3 on the stack Gully Chain runs: explorer, bridge, faucet and RPC included. A person at Gully Labs sets it up, and you follow every order in the app.',
    steps: ['Tell us what you need', 'We set up the chain', 'Follow the order and go live'],
    cta: 'Order a chain',
    href: `${APP_URL}/create-chain`,
    probes: ['rpc-public', 'indexer'],
    chart: 'blocks',
    caption: 'Newest blocks on Gully Chain testnet, the chain we run on this stack',
  },
  {
    key: 'ipfs',
    pages: ['ipfs'],
    label: 'IPFS',
    icon: 'hard-drive',
    title: 'Gully IPFS',
    benefit: 'Keep your files online, on two servers',
    body: 'Pin files to IPFS with your own keys, upload from the app and serve them at ipfs.gullylabs.xyz. Every pin is held on two nodes on different servers, and you see only your own pins and usage. Early access.',
    steps: ['Create a key', 'Pin or upload a file', 'Share the gateway link'],
    cta: 'Pin a file',
    href: `${APP_URL}/#ipfs`,
    docs: 'https://docs.gullylabs.xyz/ipfs',
    probes: ['ipfs'],
    chart: 'latency',
    caption: 'Gully IPFS gateway response time',
  },
  {
    key: 'analytics',
    pages: ['analytics'],
    label: 'Analytics',
    icon: 'chart-line',
    title: 'Gully Analytics',
    benefit: 'See visits turn into wallets and transactions',
    body: 'Cookie-free analytics for your sites: page views plus wallet connects, chains and transactions, in one visit to wallet to transaction funnel. One script tag with data-web3.',
    steps: ['Add a website', 'Install the snippet', 'Read the funnel'],
    cta: 'Track a site',
    href: `${APP_URL}/#analytics`,
    docs: 'https://docs.gullylabs.xyz/analytics',
    probes: ['analytics'],
    chart: 'latency',
    caption: 'Gully Analytics response time',
  },
  {
    key: 'services',
    pages: ['services'],
    label: 'Development',
    icon: 'hammer',
    title: 'Development services',
    benefit: 'Hire the team that ships its own products',
    body: 'Chains, contracts, apps, payments, infrastructure, AI and games, built by the team that runs its own chain, payments, RPC and security products in production. Request a build or a quote from the app.',
    steps: ['Describe the project', 'Get a quote', 'We build and ship it'],
    cta: 'Request a build',
    href: `${APP_URL}/#services`,
    probes: ['gully-id', 'pay', 'rpc-site', 'security', 'holders', 'studio'],
    chart: 'latency',
    caption: 'Response time across the services we built and run, average of those answering',
  },
  {
    key: 'keys',
    pages: ['keys'],
    label: 'API keys',
    icon: 'key-round',
    title: 'Gully Labs API keys',
    benefit: 'Build on live market data with one key',
    body: 'Keys for the Gully Labs API, how much each one is used, and a quickstart to make your first call. Free to start, with Pro and Business plans when you need more.',
    steps: ['Create a key', 'Make a first call', 'Watch usage per key'],
    cta: 'Create a key',
    href: `${APP_URL}/#keys`,
    docs: 'https://docs.gullylabs.xyz/api-keys',
    probes: ['api'],
    chart: 'latency',
    caption: 'Gully Labs API response time',
  },
  {
    key: 'billing',
    pages: ['billing', 'team'],
    label: 'Billing and team',
    icon: 'users',
    title: 'Billing and team',
    benefit: 'Pay in the coin you hold and bring your team',
    body: 'Pay for a plan in the coin you choose, straight to the Gully Labs treasury, with a receipt for every payment. Invite teammates to the workspace and see who did what.',
    steps: ['Pick a plan', 'Pay in the coin you hold', 'Invite your team'],
    cta: 'See plans',
    href: `${APP_URL}/#billing`,
    probes: [],
    chart: 'plans',
    caption: 'Gully Labs API plans, price per 30 days in USD',
  },
]

/** The sidebar pages the landing leaves to the account around the services. */
export const ACCOUNT_PAGES = ['overview', 'activity', 'settings']

/* ---- The rest of the landing (owner, 2026-11-28: "why doesn't the landing market Gully Labs app features and
   services?"). A first-time visitor reads, in order: the promise, what the app does for them (APP_SERVICES above),
   what they can try with no account, Zayden, the prices, the product family, live proof, questions, one last action.
   Plain data: prices and limits are never typed here, server/landing.mjs fills them from server/plans.mjs. ---- */

export interface LandingTool {
  key: 'tracker' | 'holders' | 'score' | 'explain'
  icon: string
  title: string
  body: string
  cta: string
  href: string
  /** Where it runs today, when that is not mainnet data. */
  stage?: 'Testnet'
}

/** Tools anyone can open without signing in. The tracker has its own live card; these are the cards beside it. */
export const LANDING_TOOLS: LandingTool[] = [
  { key: 'holders', icon: 'radar', title: 'Holder Map', body: 'See who holds any token: the biggest wallets as bubbles, linked when they trade with each other, with bundled buyers and the deployer marked.', cta: 'Map a token', href: '/holders' },
  { key: 'score', icon: 'shield-check', title: 'Security scan', body: 'Check a contract before you trust it: a score from 0 to 100 built from public evidence, such as verified code, who controls it and locked liquidity.', cta: 'Check a contract', href: '/score' },
  { key: 'explain', icon: 'file-text', title: 'Explain a transaction', body: 'Paste a transaction and read what it did in plain words: who paid, what moved and what it cost, with every figure read from the chain.', cta: 'Explain a transaction', href: '/explain', stage: 'Testnet' },
]

/** Zayden, the Gully AI assistant. */
export const LANDING_ZAYDEN = {
  title: 'Ask Zayden',
  body: 'Zayden is the Gully AI assistant. Ask about any Gully product, plan or doc and get a short answer with its sources. It is on every page of the app too.',
  cta: 'Ask Zayden',
  href: '/ask',
  asks: ['What does the Free plan include?', 'How do I pin a file to IPFS?', 'How do I order my own chain?'],
}

/** The product family row: each links to the product. Keys are product keys of the landing's tiles; Swoop Ads comes from LATEST. */
export const LANDING_FAMILY = ['chain', 'core', 'kre8', 'swoop', 'pay', 'id', 'rpc']

/** Questions a first-time visitor asks. Answers hold no prices: the pricing section above the list shows them live. */
export const LANDING_FAQ: { q: string; a: string }[] = [
  { q: 'What is the Gully Labs app?', a: 'One place to order your own chain, pin files to IPFS, track your sites, create API keys and request a build from the Gully Labs team. You sign in once and every service is in the same sidebar.' },
  { q: 'Do I need an account?', a: 'Not for the free tools: the stock token tracker, Holder Map, the contract score and Explain a transaction open without signing in. The app needs a sign-in with a wallet or Gully ID. There is no form and no password.' },
  { q: 'How do I pay?', a: 'In the coin you hold, sent straight to the Gully Labs treasury, with a receipt for every payment. Plans run for 30 days and we never hold your funds.' },
  { q: 'Can I start for free?', a: 'Yes. The Free plan gives you API keys with no card and no payment. You move to a paid plan only when you need more.' },
  { q: 'Who sets up my chain?', a: 'A person at Gully Labs. You tell us what you need in the app, we set up the chain with its explorer, bridge, faucet and RPC, and you follow the order until it is live.' },
  { q: 'Is everything on this page live?', a: 'Every status and number here is read from the service itself each minute. When a reading is missing the page says so. Products that run on a test network are marked Testnet.' },
]

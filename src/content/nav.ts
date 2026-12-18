/* The site header's and footer's links (src/console/Chrome.tsx draws them, with an icon each). Plain data whose
   one import (src/data/productBrands.ts, the payment product's name behind the TENDRA_BRAND switch) itself imports
   nothing, so scripts/build-page-content.mjs can read the same lists for the page a crawler is served: the header,
   the footer and its product list are then the same links before and after scripts run. */
import { PAY_NAME } from '../data/productBrands.ts'

export interface NavLinkDef {
  label: string
  /** A page of this site, or … */
  to?: string
  /** … another site (opens in a new tab). */
  href?: string
}

export const NAV_DOCS_URL = 'https://docs.gullylabs.xyz'
export const NAV_APP_URL = 'https://app.gullylabs.xyz'
export const NAV_BLOG_URL = 'https://blog.gullylabs.xyz'

/** The header. "Contact" opens the form on the page that has one: the home page's, else the Services page's. */
export const headerNav = (_home: boolean): NavLinkDef[] => [
  { label: 'Projects', to: '/projects' },
  { label: 'Services', to: '/services' },
  { label: 'Tracker', to: '/tracker' },
  { label: 'App', href: NAV_APP_URL },
  { label: 'Docs', href: NAV_DOCS_URL },
  { label: 'Blog', href: NAV_BLOG_URL },
  { label: 'Contact', to: '/services#contact' },
]

/** Gully Labs' own pages (the Menu sheet lists them under the header's items). */
export const PAGES_NAV: NavLinkDef[] = [
  { label: 'All projects', to: '/projects' },
  { label: 'Tracker', to: '/tracker' },
  { label: 'Gully Score', to: '/score' },
  { label: 'Pricing', to: '/pricing' },
  { label: 'Gully AI', to: '/ask' },
  { label: 'Status', to: '/status' },
]

/* The footer (owner, 2026-12-08: one compact footer, no link twice). ONE catalog for every surface:
   server/data/footer.json holds the same columns for the server-drawn pages and the blog theme, and
   scripts/test-hub-nav.mjs fails when the two differ, when a label or an address repeats, or when a retired name
   comes back. `icon` is a Lucide name (server/landing-icons.mjs; src/console/Chrome.tsx maps it to the component). */
export interface FooterLinkDef extends NavLinkDef {
  icon: string
}
export interface FooterColumnDef {
  id: string
  title: string
  /** Set in two sub-columns where there is room. */
  wide?: boolean
  /** A chip beside the heading. A column with a tag links only to each product's own host, in a new tab. */
  tag?: string
  /** Where the heading itself goes (so the tag is only ever the label of a link). */
  href?: string
  links: FooterLinkDef[]
}

export const FOOTER_COLUMNS: FooterColumnDef[] = [
  {
    id: 'products',
    title: 'Products',
    wide: true,
    links: [
      { label: 'Gully Core', href: 'https://gullycore.xyz', icon: 'rocket' },
      { label: 'Gully ID', to: '/products/gully-id', icon: 'fingerprint-pattern' },
      { label: PAY_NAME, to: '/products/pay', icon: 'credit-card' },
      { label: 'Gully RPC', to: '/products/rpc', icon: 'server' },
      { label: 'HolderMaps', to: '/products/holders', icon: 'map' },
      { label: 'Gully Security', to: '/products/security', icon: 'shield-check' },
      { label: 'Gully AI', to: '/products/ai', icon: 'sparkles' },
      { label: 'Gully Multisig', to: '/products/safe', icon: 'vault' },
      { label: 'Gully Studio', to: '/products/studio', icon: 'gamepad-2' },
      { label: 'Gully IPFS', to: '/products/ipfs', icon: 'hard-drive' },
      { label: 'Swoop Ads', href: 'https://swoopads.xyz', icon: 'radar' },
      { label: 'Cairn', href: 'https://cairnfeeds.xyz', icon: 'chart-line' },
      { label: 'Stock tracker', to: '/tracker', icon: 'chart-candlestick' },
      { label: 'Gully Score', to: '/score', icon: 'gauge' },
      { label: 'PeddleSwap', href: 'https://peddleswap.xyz/', icon: 'arrow-left-right' },
      { label: 'Peddles', href: 'https://peddles.xyz/', icon: 'rocket' },
    ],
  },
  {
    id: 'chain',
    title: 'Gully Chain',
    tag: 'Testnet',
    href: 'https://gullychain.xyz',
    links: [
      { label: 'Gully Chain app', href: 'https://app.gullychain.xyz', icon: 'layout-grid' },
      { label: 'kre8', href: 'https://testnet.kre8.fun', icon: 'play' },
      { label: 'Bridge', href: 'https://testnet-bridge.gullychain.xyz', icon: 'link' },
      { label: 'Explorer', href: 'https://testnet.gullyscan.xyz', icon: 'layers' },
      { label: 'Faucet', href: 'https://faucet.gullychain.xyz', icon: 'gift' },
      { label: 'Quests', href: 'https://testnet.kre8.fun/quests', icon: 'trophy' },
      { label: 'Docs for builders', href: 'https://docs.gullychain.xyz', icon: 'code-xml' },
    ],
  },
  {
    id: 'company',
    title: 'Company',
    wide: true,
    links: [
      { label: 'Projects', to: '/projects', icon: 'boxes' },
      { label: 'Services', to: '/services', icon: 'briefcase' },
      { label: 'Pricing', to: '/pricing', icon: 'tag' },
      { label: 'Gully Labs app', href: NAV_APP_URL, icon: 'zap' },
      { label: 'Docs', href: NAV_DOCS_URL, icon: 'book-open' },
      { label: 'Blog', href: NAV_BLOG_URL, icon: 'message-circle' },
      { label: 'Status', to: '/status', icon: 'activity' },
      { label: 'Ask Zayden', to: '/ask', icon: 'sparkles' },
      { label: 'Gully ID sign-in', to: '/gully-id', icon: 'key-round' },
      { label: 'Contact', to: '/services#contact', icon: 'mail' },
    ],
  },
  {
    id: 'follow',
    title: 'Follow',
    links: [
      { label: 'X', href: 'https://x.com/Gully_Labs', icon: 'arrow-up-right' },
      { label: 'Telegram', href: 'https://t.me/GullyLabsNews', icon: 'send' },
      { label: 'GitHub', href: 'https://github.com/gully-labs', icon: 'box' },
    ],
  },
]

/** Every page: the Terms, the Privacy Policy and the index of every Gully product's (2026-11-03). */
export const FOOTER_LEGAL: NavLinkDef[] = [
  { label: 'Terms', to: '/terms' },
  { label: 'Privacy', to: '/privacy' },
  { label: 'Legal', to: '/legal' },
]

export const FOOTER_TAGLINE = 'You Think It, We Ship It. Web3 product studio and development services'
export const FOOTER_COPY = '© 2026 Gully Labs LLC'
export const FOOTER_FIGURES = 'Figures are read live from each service; a source that cannot be read says so.'

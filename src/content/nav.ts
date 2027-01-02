/* The site header's and footer's links (src/console/Chrome.tsx draws them, with an icon each). Plain data whose
   one import (src/data/productBrands.ts, the payment product's name behind the TENDRA_BRAND switch) itself imports
   nothing, so scripts/build-page-content.mjs can read the same lists for the page a crawler is served: the header,
   the footer and its product list are then the same links before and after scripts run. */
import { PAY_NAME } from '../data/productBrands.ts'
import { buildOn } from '../lib/buildSwitch.ts'
import SITE_NAV from './site-nav.json' with { type: 'json' }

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

/** The header's links, for the page a crawler is served: every row of the shared site menu (Products, Build, Company,
    Help; server/data/home-menu.json through scripts/build-site-nav.mjs). src/console/Chrome.tsx draws the menu itself. */
export const headerNav = (): NavLinkDef[] => SITE_NAV.links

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
      { label: 'Oriden', href: 'https://oriden.xyz', icon: 'fingerprint-pattern' },
      { label: PAY_NAME, href: 'https://tendrahq.xyz', icon: 'credit-card' },
      { label: 'Railhaus', href: 'https://railhaus.xyz', icon: 'server' },
      { label: 'Holder Map', href: 'https://askzayden.xyz/x/holders', icon: 'map' },
      { label: 'Gully Security', to: '/products/security', icon: 'shield-check' },
      { label: 'Zayden', href: 'https://askzayden.xyz', icon: 'sparkles' },
      { label: 'Morion Safe', href: 'https://safe.morionhq.xyz', icon: 'vault' },
      { label: 'ICEKUT', href: 'https://icekut.xyz', icon: 'gamepad-2' },
      { label: 'Morion', href: 'https://morionhq.xyz', icon: 'layers' },
      { label: 'kre8', href: 'https://kre8.fun', icon: 'play' },
      { label: 'RouterHouse', href: 'https://routerhouse.xyz', icon: 'link' },
      { label: 'Swoop Ads', href: 'https://swoopads.xyz', icon: 'radar' },
      { label: 'Cairn', href: 'https://cairnfeeds.xyz', icon: 'chart-line' },
      { label: 'PeddleSwap', href: 'https://peddleswap.xyz/', icon: 'arrow-left-right' },
      { label: 'Peddles', href: 'https://peddles.xyz/', icon: 'rocket' },
    ],
  },
  {
    id: 'tools',
    title: 'Tools',
    links: [
      { label: 'Stock tracker', to: '/tracker', icon: 'chart-candlestick' },
      { label: 'Gully Score', to: '/score', icon: 'gauge' },
      { label: 'Gully IPFS', to: '/products/ipfs', icon: 'hard-drive' },
      { label: 'Explain a transaction', to: '/explain', icon: 'sparkles' },
      { label: 'AI tools', to: '/ai-tools', icon: 'code-xml' },
      { label: 'Analytics', to: '/analytics', icon: 'chart-line' },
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
      { label: 'Ecosystem', to: '/ecosystem', icon: 'layout-grid' },
      { label: 'Partners', to: '/partners', icon: 'briefcase' },
      { label: 'Downloads', to: '/downloads', icon: 'hard-drive' },
      { label: 'Widget', to: '/widget', icon: 'box' },
      { label: 'Gully Labs app', href: NAV_APP_URL, icon: 'zap' },
      { label: 'Docs', href: NAV_DOCS_URL, icon: 'book-open' },
      { label: 'Blog', href: NAV_BLOG_URL, icon: 'message-circle' },
      { label: 'Status', to: '/status', icon: 'activity' },
      { label: 'Ask Zayden', to: '/ask', icon: 'sparkles' },
      { label: 'Oriden sign-in', to: '/oriden', icon: 'key-round' },
      { label: 'Contact', to: '/services#contact', icon: 'mail' },
    ],
  },
  {
    id: 'follow',
    title: 'Follow',
    links: [
      { label: 'X', href: 'https://x.com/Gully_Labs', icon: 'arrow-up-right' },
      { label: 'Telegram', href: 'https://t.me/GullyLabsNews', icon: 'send' },
      { label: 'Telegram chat', href: 'https://t.me/GullyLabsChat', icon: 'message-circle' },
      { label: 'Discord', href: 'https://discord.gg/nN5ZBJpZVm', icon: 'users' },
      { label: 'GitHub', href: 'https://github.com/gully-labs', icon: 'box' },
    ],
  },
]

/** The columns on this page: while "Build with us" is on (src/lib/buildSwitch.ts) it replaces Contact, like server/build-switch.mjs footerWithBuild. */
export const footerColumns = (): FooterColumnDef[] =>
  buildOn() ? FOOTER_COLUMNS.map((c) => (c.id === 'company' ? { ...c, links: [{ label: 'Build with us', to: '/build-with-us', icon: 'rocket' }, ...c.links.filter((l) => l.label !== 'Contact')] } : c)) : FOOTER_COLUMNS

/** Every page: the Terms, the Privacy Policy and the index of every Gully product's (2026-11-03). */
export const FOOTER_LEGAL: NavLinkDef[] = [
  { label: 'Terms', to: '/terms' },
  { label: 'Privacy', to: '/privacy' },
  { label: 'Legal', to: '/legal' },
]

export const FOOTER_TAGLINE = 'You Think It, We Ship It. Web3 product studio and development services'
export const FOOTER_COPY = '© 2026 Gully Labs LLC'
export const FOOTER_FIGURES = 'Figures are read live from each service; a source that cannot be read says so.'

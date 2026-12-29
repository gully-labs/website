import { AppWindow, BellRing, Bot, Boxes, ChartCandlestick, ChartNoAxesCombined, CircleDollarSign, CreditCard, Gamepad2, Gauge, HardDrive, History, KeyRound, LayoutDashboard, Network, ScanSearch, Send, Server, Settings, ShieldCheck, Users, Wrench, type LucideIcon } from 'lucide-react'
import type { ProductKey } from '../../../console/ui'

/* The Gully Labs App's pages (app.gullylabs.xyz). Owner, 2026-11-08: "clean up the dashboard and have only the
   services gullylabs offers on the app / the other projects are on the web".

   SIDEBAR       the ten pages the sidebar lists, each with a Lucide icon: Overview, Activity, Chains, IPFS, Analytics,
                 Services, Keys, Billing, Team, Settings. Nothing else is listed there: every one is a service Gully
                 Labs itself sells or runs from this account (Create a chain, Gully IPFS, Gully Analytics, development
                 services, the Gully Labs API, billing through Tendra). The other Gully products live in their own
                 apps and on gullylabs.xyz/products (PRODUCTS_URL, one link in the sidebar footer).
   REMOVED_TABS  pages this app used to have and does not any more: the Products launcher, the Tracker, Gully Score and
                 Widgets. Their hashes keep working: the app leaves for the page on the web where the feature lives now
                 (redirectFor), so no old link dies.
   MOVED_TO_SETTINGS  #telegram and #alerts open Settings at its Telegram section (settingsSectionFor). They used to
                 leave for Zayden's holder maps, where nobody can connect a chat: the bot sent people to #alerts to
                 "make a new link" and they landed on another product (owner bug, 2026-12-28).
   HANDOFF_TABS  the products on their own domains. Their hashes (#chain, #pay, #rpc, #holders, #security, #studio)
                 keep working the same way. The old hashes of the Gully Chain features that moved (#chains/launch,
                 #chain-kit, #deepcore) go to Gully Chain's app too; #ipfs is this app's own page now.
   AI_TAB        #ai (the old Zayden page): the app opens Zayden as the floating assistant drawer instead.

   server/hosts.mjs APP_TABS lists every id here plus Dashboard.tsx TABS (scripts/test-hosts.mjs checks they agree);
   scripts/test-hub-nav.mjs checks the sidebar list and the redirects. */

export type SidebarTab = 'overview' | 'activity' | 'chains' | 'ipfs' | 'analytics' | 'services' | 'keys' | 'billing' | 'team' | 'settings'

/** The ten sidebar pages, in order. The ids as one string (HUB_NAV_IDS) is written into the DOM, so a live check can
    read the list from the served bundle. */
export const SIDEBAR: { id: SidebarTab; label: string; icon: LucideIcon }[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'activity', label: 'Activity', icon: History },
  { id: 'chains', label: 'Chains', icon: Network },
  { id: 'ipfs', label: 'IPFS', icon: HardDrive },
  { id: 'analytics', label: 'Analytics', icon: ChartNoAxesCombined },
  { id: 'services', label: 'Services', icon: Wrench },
  { id: 'keys', label: 'Keys', icon: KeyRound },
  { id: 'billing', label: 'Billing', icon: CreditCard },
  { id: 'team', label: 'Team', icon: Users },
  { id: 'settings', label: 'Settings', icon: Settings },
]
export const HUB_NAV_IDS = 'overview,activity,chains,ipfs,analytics,services,keys,billing,team,settings'

/** The phone tab bar (under 1100px): four pages and "Menu". */
export const TAB_BAR_IDS: SidebarTab[] = ['overview', 'activity', 'analytics', 'billing']

/** Every other Gully project, on the web (gullylabs.xyz/projects since 2026-11-20). The one link to them this app keeps (the sidebar footer). */
export const PRODUCTS_URL = 'https://gullylabs.xyz/projects'

/** The old Zayden page id: the floating assistant opens instead (Dashboard.tsx). */
export const AI_TAB = { id: 'ai', label: 'Zayden', icon: Bot } as const

/** The pages that left this app, and where each hash goes now. `of` names the product the feature belongs to;
    `where` says what the destination is, for the report and the tests:
      page      the feature's own page on the web (gullylabs.xyz keeps the public Tracker, Gully Score and widget
                builder; the project list is gullylabs.xyz/projects)
      home      the product's home, because the feature has no page of its own on the web yet. */
export type RemovedTab = 'products' | 'tracker' | 'score' | 'widgets'
export const REMOVED_TABS: { id: RemovedTab; label: string; icon: LucideIcon; of: 'Gully Labs' | 'Zayden' | 'Gully Security'; href: string; where: 'page' | 'home' }[] = [
  { id: 'products', label: 'Products', icon: Boxes, of: 'Gully Labs', href: PRODUCTS_URL, where: 'page' },
  { id: 'tracker', label: 'Tracker', icon: ChartCandlestick, of: 'Zayden', href: 'https://gullylabs.xyz/tracker', where: 'page' },
  { id: 'score', label: 'Gully Score', icon: Gauge, of: 'Gully Security', href: 'https://gullylabs.xyz/score', where: 'page' },
  { id: 'widgets', label: 'Widgets', icon: AppWindow, of: 'Zayden', href: 'https://gullylabs.xyz/widget', where: 'page' },
]
export const isRemovedTab = (id: string): id is RemovedTab => REMOVED_TABS.some((s) => s.id === id)

/** Old pages that are a section of Settings now: the hash opens Settings there. */
export type MovedTab = 'telegram' | 'alerts'
export const MOVED_TO_SETTINGS: { id: MovedTab; label: string; icon: LucideIcon; section: 'telegram' }[] = [
  { id: 'telegram', label: 'Telegram', icon: Send, section: 'telegram' },
  { id: 'alerts', label: 'Alerts', icon: BellRing, section: 'telegram' },
]
/** The Settings section an old hash opens (#telegram, #alerts, #alerts?connect, #telegram/connect), or null. */
export const settingsSectionFor = (hash: string): 'telegram' | null => MOVED_TO_SETTINGS.find((m) => m.id === hash.replace(/^#/, '').split(/[/?&]/)[0])?.section ?? null

/** The products on their own domains, each with the app the hub opens for it. */
export type HandoffTab = 'chain' | 'pay' | 'rpc' | 'holders' | 'security' | 'studio'
export const HANDOFF_TABS: { id: HandoffTab; label: string; icon: LucideIcon; product: ProductKey; href: string }[] = [
  { id: 'chain', label: 'Morion', icon: Network, product: 'chain', href: 'https://morionhq.xyz' },
  { id: 'pay', label: 'Tendra', icon: CircleDollarSign, product: 'pay', href: 'https://tendrahq.xyz' },
  { id: 'rpc', label: 'Railhaus', icon: Server, product: 'rpc', href: 'https://app.railhaus.xyz' },
  { id: 'holders', label: 'Zayden holder maps', icon: ScanSearch, product: 'holders', href: 'https://askzayden.xyz/x/holders' },
  { id: 'security', label: 'Gully Security', icon: ShieldCheck, product: 'security', href: 'https://gullysecurity.xyz' },
  { id: 'studio', label: 'ICEKUT', icon: Gamepad2, product: 'studio', href: 'https://icekut.xyz' },
]
export const isHandoffTab = (id: string): id is HandoffTab => HANDOFF_TABS.some((s) => s.id === id)

/** Old hashes of the Gully Chain features that moved to gullychain.xyz / kre8.fun. (#chains alone is this app's
    Chains page: your chain orders.) */
export const LEGACY_CHAIN_HASHES = ['chains/launch', 'chain-kit', 'deepcore'] as const

/** One label and icon for every hash that leaves the app (the Leaving line in Dashboard.tsx). */
export function leavingFor(id: string): { label: string; href: string; icon: LucideIcon } | null {
  const r = REMOVED_TABS.find((x) => x.id === id)
  if (r) return r
  const h = HANDOFF_TABS.find((x) => x.id === id)
  return h ?? null
}

/** Where a hash sends the app: the product's own app or the page on the web, or null when the hash is a page of
    this app. The Oriden session is the product's own (one sign-in at gullyid.xyz), so the plain address is enough. */
export function redirectFor(hash: string): string | null {
  const bare = hash.replace(/^#/, '')
  const id = bare.split(/[/?&]/)[0]
  if ((LEGACY_CHAIN_HASHES as readonly string[]).includes(bare)) return HANDOFF_TABS[0].href
  return REMOVED_TABS.find((r) => r.id === id)?.href ?? HANDOFF_TABS.find((h) => h.id === id)?.href ?? null
}

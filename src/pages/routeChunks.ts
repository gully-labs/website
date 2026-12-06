/* Every lazily loaded page's chunk, in one place: LazyRoutes renders them, and prefetchPath() starts
   fetching a page's chunk when a visitor shows intent (pointer over or focus on a link to it), so the
   page is usually in the cache before the click and the route skeleton barely shows. */
import { holderInternalPath, isHolderMapsHost, isSecurityHost, securityInternalPath } from '../site-host'

export const chunks = {
  tracker: () => import('./Tracker'),
  stock: () => import('./StockPage'),
  holders: () => import('./HoldersPage'),
  holdersLanding: () => import('./HoldersLanding'),
  holdersDeep: () => import('./HoldersDeepPage'),
  embedHolders: () => import('./EmbedHolders'),
  // holdermaps.xyz's own pages (src/holdermaps): the HolderMaps landing, token page and 404.
  hmLanding: () => import('../holdermaps/HmLanding'),
  hmToken: () => import('../holdermaps/HmToken'),
  hmNotFound: () => import('../holdermaps/HmNotFound'),
  widget: () => import('./widget/WidgetPage'),
  developers: () => import('./developers/DevelopersPage'),
  services: () => import('./Services'),
  about: () => import('./About'),
  project: () => import('./ProjectDetail'),
  pricing: () => import('./Pricing'),
  products: () => import('./Products'),
  // /ask waits (at most 2.5 s) for Gully AI's status so the panel draws once, not a skeleton that then jumps.
  ask: () => Promise.all([import('./ask/AskPage'), import('../components/ask/askApi').then((m) => m.askStatusSettled())]).then(([m]) => m),
  security: () => import('./security/SecurityPage'),
  securityReports: () => import('./security/ReportPages'),
  notFound: () => import('./NotFound'),
  links: () => import('./Links'),
  admin: () => import('./admin/AdminPage'),
  pay: () => import('./pay/PayPage'),
  receipt: () => import('./pay/Receipt'),
  payLink: () => import('./pay/LinkPage'),
  // The Telegram Mini App (/tg): its own chunk, never prefetched from the site.
  tg: () => import('./tg/TgApp'),
}

type Chunk = keyof typeof chunks

/** The chunk a main-site path renders, or null for the landing (already loaded) and unknown paths. */
function chunkFor(path: string): Chunk | null {
  if (path === '/tracker') return 'tracker'
  if (/^\/tracker\/[^/]+\/[^/]+$/.test(path)) return 'stock'
  if (/^\/holders\/deep\/[^/]+$/.test(path)) return 'holdersDeep'
  if (/^\/holders\/[^/]+\/[^/]+$/.test(path)) return 'holders'
  if (path === '/holders') return 'holdersLanding'
  if (path.startsWith('/projects/')) return 'project'
  if (path === '/analytics') return 'products'
  if (path === '/security') return 'security'
  if (path.startsWith('/security/reports') || path === '/security/sample') return 'securityReports'
  const named: Record<string, Chunk> = { '/widget': 'widget', '/services': 'services', '/about': 'about', '/pricing': 'pricing', '/ask': 'ask', '/app': 'developers', '/developers': 'developers', '/links': 'links' }
  return named[path] ?? null
}

const started = new Set<Chunk>()

/** Starts loading the chunk behind a path (once); errors are left for the real navigation to handle. */
export function prefetchPath(path: string) {
  // holdermaps.xyz names the Holder Map pages by short paths (/, /<chain>/<token>, /deep/<id>).
  // gullysecurity.xyz names the Security pages by short paths (/, /reports, /reports/<id>, /sample, /terms).
  const own = isHolderMapsHost() ? holderInternalPath(path) : isSecurityHost() ? securityInternalPath(path) : path
  if (!own) return
  const p = own.replace(/\/+$/, '') || '/'
  // On holdermaps.xyz the landing and the token page are HolderMaps' own (src/holdermaps).
  const c = isHolderMapsHost() && p === '/holders' ? 'hmLanding' : isHolderMapsHost() && /^\/holders\/(?!deep\/)[^/]+\/[^/]+$/.test(p) ? 'hmToken' : chunkFor(p)
  if (!c || started.has(c)) return
  started.add(c)
  chunks[c]().catch(() => started.delete(c))
}

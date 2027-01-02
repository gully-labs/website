import { createBrowserRouter, Navigate } from 'react-router'
import { Layout } from './components/Layout'
import { docsRoutes } from './docs/routes'
import { BUILD_PATH, buildOn } from './lib/buildSwitch'
import { AboutRoute, AdminRoute, AnalyticsRoute, AskRoute, DevelopersRoute, EmbedHoldersRoute, HmLandingRoute, HmNotFoundRoute, HoldersDeepRoute, HoldersLandingRoute, HoldersRoute, LinksRoute, NotFoundRoute, PayLinkRoute, PayRoute, PricingRoute, ProjectDetailRoute, ReceiptRoute, SecurityReportRoute, SecurityReportsRoute, SecurityRoute, SecuritySampleRoute, ServicesRoute, StockRoute, TgRoute, TrackerRoute, WidgetRoute } from './pages/LazyRoutes'
import { GoTo, LocalHome, ToSite } from './pages/GoTo'
import { CheckoutRoot } from './pages/pay/CheckoutFrame'
import { RouteError } from './pages/RouteError'
import { APP_URL, isAdminHost, isAppHost, isDocsHost, isEmbedHost, isHolderMapsHost, isLocalHost, isPayHost, isSecurityHost } from './site-host'
import { installHolderMapsLinks } from './lib/holderMapsLinks'
import { installSecurityLinks } from './lib/securityLinks'
import { HolderMapsTokenPage, MainHolderPage, ToShortHolderPath } from './pages/HolderMapsRoutes'
import { MainSecurityPage, ToShortSecurityPath } from './pages/SecurityRoutes'
import { installDelegatedTracking } from './lib/track'
import { HolderMapOpened } from './lib/routeEvents'

// Gully Analytics events for pages whose own files do not send them (link clicks on /links; src/lib/track.ts).
installDelegatedTracking()
// holdermaps.xyz: links to the rest of Gully Labs leave for gullylabs.xyz directly (src/lib/holderMapsLinks.ts).
installHolderMapsLinks()
// gullysecurity.xyz: the same for Gully Security's domain (src/lib/securityLinks.ts).
installSecurityLinks()

// Old paths of the products that moved to their own domains, and the hand-off page each one opens in development.
const MOVED_PATHS = [
  ['/chains/*', 'chain'],
  ['/chains', 'chain'],
  ['/chain-kit', 'chain'],
  ['/gully-pay/*', 'pay'],
  ['/gully-pay', 'pay'],
  ['/rpc/*', 'rpc'],
  ['/rpc', 'rpc'],
  ['/studio/*', 'studio'],
  ['/studio', 'studio'],
  // The old launchpad partnership ended 2026-10-29: its pages open Gully Core now
  ['/products/deepcore', 'gully-core'],
  ['/projects/deepcore', 'gully-core'],
] as const

// Gully Pay's checkout pages (pay.gullylabs.xyz; also /pay on the main host in development).
const payChildren = [
  // An invoice anyone with its link can pay, and its printable receipt once paid.
  { path: '/pay/:id', element: <PayRoute /> },
  { path: '/pay/:id/receipt', element: <ReceiptRoute /> },
  // A reusable pay link: makes an invoice per payer, then hands over to /pay/:id.
  { path: '/pay/l/:id', element: <PayLinkRoute /> },
  // Gully Pay for merchants: a store's invoice and link checkouts (paid to the store's wallet) and receipts.
  { path: '/pay/m/:id', lazy: () => import('./pages/merchant-pay/MerchantPay').then((m) => ({ Component: m.MerchantInvoicePage })) },
  { path: '/pay/m/:id/receipt', lazy: () => import('./pages/merchant-pay/MerchantPay').then((m) => ({ Component: m.MerchantReceiptPage })) },
  { path: '/pay/m/l/:id', lazy: () => import('./pages/merchant-pay/MerchantPay').then((m) => ({ Component: m.MerchantLinkPage })) },
]

// Create a chain: on the app host, and locally on the main host too.
// They sit in the site Layout: the same header (with its nav) and footer as the landing, and the toasts.
const createChainRoutes = [
  {
    element: <Layout />,
    children: [
      { path: '/create-chain', lazy: () => import('./pages/create-chain/CreateChain').then((m) => ({ Component: m.CreateChainPage })) },
      { path: '/create-chain/orders/:id', lazy: () => import('./pages/create-chain/ChainOrder').then((m) => ({ Component: m.ChainOrderPage })) },
    ],
  },
]

const mainRoutes = [
  {
    element: <Layout />,
    children: [
      // The home page and /projects are drawn by the server (server/landing.mjs): the app's services, and every other project.
      // A client-side visit reloads the path from the server; local runs show a pointer instead of looping.
      { path: '/', element: isLocalHost() ? <LocalHome /> : <GoTo url="/" /> },
      { path: '/projects', element: <GoTo url="/projects" /> },
      // The server draws this one too, while the switch is on; off, the path is nobody's (a reload would only come back here).
      { path: BUILD_PATH, element: buildOn() ? <GoTo url={BUILD_PATH} /> : <NotFoundRoute /> },
      { path: '/projects/:slug', element: <ProjectDetailRoute /> },
      { path: '/services', element: <ServicesRoute /> },
      { path: '/about', element: <AboutRoute /> },
      { path: '/tracker', element: <TrackerRoute /> },
      { path: '/tracker/:chain/:ticker', element: <StockRoute /> },
      { path: '/holders', element: <MainHolderPage><HoldersLandingRoute /></MainHolderPage> },
      { path: '/holders/deep/:id', element: <MainHolderPage><HoldersDeepRoute /></MainHolderPage> },
      { path: '/holders/:chain/:token', element: <MainHolderPage><HolderMapOpened from="holders-page"><HoldersRoute /></HolderMapOpened></MainHolderPage> },
      { path: '/widget', element: <WidgetRoute /> },
      { path: '/pricing', element: <PricingRoute /> },
      { path: '/analytics', element: <AnalyticsRoute /> },
      // Products on their own domains (server/hosts.mjs movedPageUrl): in production the server answers these paths
      // with a 301 to the product's domain first; here (development) they open the product's hand-off page.
      ...MOVED_PATHS.map(([path, key]) => ({ path, element: <Navigate to={`/products/${key}`} replace /> })),
      { path: '/ask', element: <AskRoute /> },
      // The six products (lab console): the list and one compact page each; each links out to its own domain.
      // The product list moved to /projects (owner, 2026-11-20); the server answers /products with a 301 first.
      { path: '/products', element: <GoTo url="/projects" /> },
      { path: '/products/:key', lazy: () => import('./pages/products/ProductPage').then((m) => ({ Component: m.ProductPage })) },
      // Our own projects with live numbers, what the code integrates with, and the partner programme on Zayden's site.
      { path: '/ecosystem', lazy: () => import('./pages/Ecosystem').then((m) => ({ Component: m.Ecosystem })) },
      { path: '/oriden', lazy: () => import('./pages/GullyId').then((m) => ({ Component: m.GullyId })) },
      // The server answers both with a 301 first (server/hosts.mjs movedPageUrl); these are for clicks inside the app.
      { path: '/partners', element: <GoTo url="https://askzayden.xyz/partners" /> },
      { path: '/contact', element: <Navigate to="/services#contact" replace /> },
      // Gully Security: the product page, the published reports and one report (noindex unless its owner opts in).
      // Once gullysecurity.xyz is Security's home (SECURITY_PRIMARY), MainSecurityPage leaves for it.
      { path: '/security', element: <MainSecurityPage><SecurityRoute /></MainSecurityPage> },
      { path: '/security/reports', element: <MainSecurityPage><SecurityReportsRoute /></MainSecurityPage> },
      { path: '/security/reports/:id', element: <MainSecurityPage><SecurityReportRoute /></MainSecurityPage> },
      // A sample report on a fictional contract, and the scan terms (also at /security/terms).
      { path: '/security/sample', element: <MainSecurityPage><SecuritySampleRoute /></MainSecurityPage> },
      { path: '/security/terms', element: <MainSecurityPage><Navigate to="/legal/scan-terms" replace /></MainSecurityPage> },
      // Public status: every check, 24 h of uptime and the incident history (GET /api/status).
      // It waits (at most 2.5 s) for the first answer so the board and the chart draw once, at their final size (CLS).
      { path: '/status', lazy: () => Promise.all([import('./pages/Status'), import('./lib/status').then((m) => m.statusSettled())]).then(([m]) => ({ Component: m.StatusPage })) },
      // The link hub for bios and KOL posts.
      { path: '/links', element: <LinksRoute /> },
      // The Gully Score (src/pages/score): the public index and one page per contract.
      { path: '/score', lazy: () => import('./pages/score/ScoreIndex').then((m) => ({ Component: m.ScoreIndex })) },
      { path: '/score/:chain/:address', lazy: () => import('./pages/score/ScorePage').then((m) => ({ Component: m.ScorePage })) },
      // The Gully Pay merchant terms (the checkout's footer links here).
      { path: '/legal/merchant-terms', lazy: () => import('./pages/legal/MerchantTerms').then((m) => ({ Component: m.MerchantTermsPage })) },
      { path: '/legal/scan-terms', lazy: () => import('./pages/legal/ScanTerms').then((m) => ({ Component: m.ScanTermsPage })) },
      // The policies at their canonical short addresses (2026-11-03); the old /legal/terms and /legal/privacy 301 here.
      { path: '/terms', lazy: () => import('./pages/legal/Terms').then((m) => ({ Component: m.TermsPage })) },
      { path: '/privacy', lazy: () => import('./pages/legal/Privacy').then((m) => ({ Component: m.PrivacyPage })) },
      // Every Gully product's Terms and Privacy Policy.
      { path: '/legal', lazy: () => import('./pages/legal/LegalIndex').then((m) => ({ Component: m.LegalIndexPage })) },
      { path: '/legal/terms', element: <Navigate to="/terms" replace /> },
      { path: '/legal/privacy', element: <Navigate to="/privacy" replace /> },
      { path: '/gully-pay/merchant-terms', element: <Navigate to="/legal/merchant-terms" replace /> },
      // A path no page owns: a branded 404 with ways back (the server answers it with status 404).
      { path: '*', element: <NotFoundRoute /> },
    ],
  },
  // The admin dashboard lives on its own host. Locally it is also at /admin; anywhere else the server answers /admin
  // before the app loads, so a client-side visit reloads the path from the server (no admin address in this bundle).
  { path: '/admin', element: isLocalHost() ? <AdminRoute /> : <GoTo url="/admin" /> },
  // The Gully Labs App lives on app.gullylabs.xyz, full screen with its own sidebar. Locally it is at /app
  // and, under its old name, /developers; anywhere else both leave for the app (the server 301s first).
  { path: '/app', element: isLocalHost() ? <DevelopersRoute /> : <GoTo url={APP_URL} /> },
  { path: '/developers', element: isLocalHost() ? <DevelopersRoute /> : <GoTo url={APP_URL} /> },
  // Create a chain: the app host's page (the server sends other hosts there); locally it is here too.
  ...(isLocalHost() ? createChainRoutes : []),
  // The Telegram Mini App (opened from @GullyLabsBot): full screen in Telegram's own chrome, no site header or footer.
  { path: '/tg', element: <TgRoute /> },
  // The embeddable Holder Map (widget.js data-gully-widget="holders"): framed by other sites, no site chrome.
  { path: '/embed/holders/:chain/:token', element: <HolderMapOpened from="embed"><EmbedHoldersRoute /></HolderMapOpened> },
  // Gully Pay's standalone checkout (src/pages/pay/CheckoutFrame): its own layout, no site header, nav or
  // footer. Never linked from the site, never indexed; whoever holds the link pays here.
  { element: <CheckoutRoot />, children: payChildren },
  // Development only: the docs site under /docs on the main host. In production it lives on its own host.
  { path: '/docs', children: docsRoutes },
]

// On the admin host every path is the dashboard; it has its own chrome (no site header or footer).
const adminRoutes = [{ path: '*', element: <AdminRoute /> }]

// On the app host the dashboard is the home page; every other page
// belongs to the main site, so it leaves for it with the same path.
// The app is full-screen: it draws its own sidebar and header, so no site Layout here.
const appRoutes = [
  { path: '/', element: <DevelopersRoute /> },
  ...createChainRoutes,
  { path: '*', element: <ToSite /> },
]

// pay. and embed. are single-purpose hosts (server/hosts.mjs sends everything else to the main site): only their own pages load here.
const payRoutes = [{ element: <CheckoutRoot />, children: payChildren }, { path: '*', element: <ToSite /> }]
const embedRoutes = [{ path: '/embed/holders/:chain/:token', element: <HolderMapOpened from="embed"><EmbedHoldersRoute /></HolderMapOpened> }, { path: '*', element: <ToSite /> }]

// holdermaps.xyz (server/hosts.mjs): the Holder Map at the root with short paths, in the site's own layout. Its header
// and footer link the rest of Gully Labs, which lives on gullylabs.xyz (ToSite, and src/lib/holderMapsLinks.ts).
const holderMapsRoutes = [
  {
    element: <Layout />,
    children: [
      { path: '/', element: <HmLandingRoute /> },
      { path: '/deep/:id', element: <HoldersDeepRoute /> },
      { path: '/:chain/:token', element: <HolderMapsTokenPage /> },
      { path: '/holders/*', element: <ToShortHolderPath /> },
      { path: '/holders', element: <ToShortHolderPath /> },
      // HolderMaps' own Terms and Privacy Policy (2026-11-03), in its kit.
      { path: '/terms', lazy: () => import('./holdermaps/HmLegal').then((m) => ({ Component: m.HmTermsPage })) },
      { path: '/privacy', lazy: () => import('./holdermaps/HmLegal').then((m) => ({ Component: m.HmPrivacyPage })) },
      // The server 301s every gullylabs.xyz page to gullylabs.xyz, so a path that reaches the app here is a 404.
      { path: '*', element: <HmNotFoundRoute /> },
    ],
  },
]

// gullysecurity.xyz (server/hosts.mjs): Gully Security at the root with short paths, in the site's own layout. Its
// header and footer link the rest of Gully Labs, which lives on gullylabs.xyz (ToSite, and src/lib/securityLinks.ts).
const securityRoutes = [
  {
    element: <Layout />,
    children: [
      { path: '/', element: <SecurityRoute /> },
      { path: '/reports', element: <SecurityReportsRoute /> },
      { path: '/reports/:id', element: <SecurityReportRoute /> },
      { path: '/sample', element: <SecuritySampleRoute /> },
      { path: '/terms', lazy: () => import('./pages/legal/ScanTerms').then((m) => ({ Component: m.ScanTermsPage })) },
      { path: '/security/*', element: <ToShortSecurityPath /> },
      { path: '/security', element: <ToShortSecurityPath /> },
      { path: '*', element: <ToSite /> },
    ],
  },
]

const routes = isHolderMapsHost() ? holderMapsRoutes : isSecurityHost() ? securityRoutes : isPayHost() ? payRoutes : isEmbedHost() ? embedRoutes : isAdminHost() ? adminRoutes : isDocsHost() ? docsRoutes : isAppHost() ? appRoutes : mainRoutes

// One error boundary over every host's routes: a page left open across a deploy reloads onto the new
// build instead of showing React Router's default error screen.
export const router = createBrowserRouter([{ errorElement: <RouteError />, children: routes }])

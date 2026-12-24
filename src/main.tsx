import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router'
import { MotionConfig } from 'motion/react'
import '@fontsource/barlow-condensed/700.css'
import '@fontsource/barlow-condensed/800.css'
import '@fontsource/hanken-grotesk/400.css'
import '@fontsource/hanken-grotesk/500.css'
import '@fontsource/hanken-grotesk/600.css'
import '@fontsource/ibm-plex-mono/400.css'
import '@fontsource/ibm-plex-mono/500.css'
import '@fontsource/poppins/500.css'
import '@fontsource/poppins/600.css'
import '@fontsource/poppins/700.css'
import './index.css'
import { ToastRoot } from './components/ui/ToastRoot'
import { applyDocumentBrand } from './brand/products'
import { isAdminHost, isAppHost, isDocsHost, isEmbedHost, isHolderMapsHost, isPayHost, isSecurityHost } from './site-host'
import { installExternalLinks } from './lib/externalLinks'
import { reloadForNewBuild } from './lib/staleBuild'
import { initPwa } from './pwa/pwa'
import { router } from './router'

// Vite reports a code file that failed to load (usually: deleted by a deploy while this page was open).
window.addEventListener('vite:preloadError', (e) => {
  if (reloadForNewBuild()) e.preventDefault()
})

// holdermaps.xyz is HolderMaps' own app: the whole page takes its kit palette (src/index.css [data-product-brand]).
// Everything else that is Gully Labs' own wears the parent kit; Gully Security and the checkouts keep their own look.
applyDocumentBrand(isHolderMapsHost() ? 'holdermaps' : isSecurityHost() || isPayHost() || isEmbedHost() ? null : 'gullylabs')
// The main site (gullylabs.xyz) also takes Light / Dark / System (src/index.css html.gl-main; /landing/fx.js applies a saved
// choice before the first paint). Gully Security and the app share the same tokens (2026-12-19), and so do the docs (2026-12-24); admin keeps the navy theme.
// HolderMaps has its own light palette in src/holdermaps/hm.css.
if (!isHolderMapsHost() && !isPayHost() && !isEmbedHost() && !isAdminHost()) document.documentElement.classList.add('gl-main')

// The Gully Labs App and the docs (/app and /docs on localhost) are on the shared kit's shell (src/pages/developers/hub.css, public/gully-v2).
if (isAppHost() ? !location.pathname.startsWith('/create-chain') : isDocsHost() || /^\/((app|developers)\/?$|docs(\/|$))/.test(location.pathname)) document.documentElement.classList.add('gl-hub')

// Owner rule: every link to another origin opens in a new tab (src/lib/externalLinks.ts), on every host.
installExternalLinks()

// The service worker, the install prompt and update detection (src/pwa/pwa.ts).
initPwa()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* Every motion component follows the OS reduced-motion setting: transforms dropped, opacity kept. */}
    <MotionConfig reducedMotion="user">
      <RouterProvider router={router} />
      {/* One toast host for every host's app (site, developers, admin, docs). */}
      <ToastRoot />
    </MotionConfig>
  </StrictMode>,
)

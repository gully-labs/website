import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { readStats } from './server/stats.mjs'
import { handlePeddlesOnchain } from './server/peddles.mjs'
import { readGapIndex, readHistory, readMovers, readTracker } from './server/tracker.mjs'
import { handleGas } from './server/gas.mjs'
import { shapeMovers } from './server/movers.mjs'
import { handleAdmin } from './server/admin.mjs'
import { handleDeveloper } from './server/developer.mjs'
import { handlePay } from './server/invoices.mjs'
import { handleSecurityPublic } from './server/security-routes.mjs'
import { handleChains } from './server/chains-waitlist.mjs'
import { publicPlans } from './server/plans.mjs'
import { alertChannels } from './server/telegram.mjs'
import { geoFor } from './server/geo.mjs'
import { handleAsk } from './server/ask.mjs'
import { handleDeepcoreLaunches } from './server/deepcore.mjs'
import { handleSolana } from './server/solana-routes.mjs'
import { handleHolders } from './server/holders.mjs'
import { handleEcosystem } from './server/ecosystem.mjs'
import { tendraSource } from './server/tendra-brand.mjs'
import { buildPrecacheList, generateSw, versionStamp } from './server/pwa-build.mjs'

// The service worker (server/pwa.mjs holds its rules): emitted as dist/sw.js with the app shell's precache list and a
// version stamp. Runs after Vite's own html step so index.html is final.
function pwaServiceWorker(): Plugin {
  return {
    name: 'pwa-service-worker',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const precache = buildPrecacheList(bundle as Record<string, unknown>)
      const html = bundle['index.html']
      const indexHtml = html && html.type === 'asset' ? String(html.source) : ''
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: generateSw({ precache, version: versionStamp(precache, indexHtml) }) })
    },
  }
}

// Gully Pay is named Tendra (owner, 2026-12-18): with VITE_TENDRA_BRAND on, the copy of every page but the legal texts
// says so (server/tendra-brand.mjs; the server-drawn pages read TENDRA_BRAND).
function tendraCopy(): Plugin {
  return {
    name: 'tendra-copy',
    enforce: 'pre',
    transform(code, id) {
      const out = tendraSource(code, id)
      return out === null ? null : { code: out, map: null }
    },
  }
}

// The app's mono face (IBM Plex Mono, @fontsource, hashed file names) is fetched with the page: when it arrived after the
// first draw, every small mono label changed height by a pixel and moved the boxes under it (CLS, 2026-12-06).
// Figtree is preloaded in index.html itself (fixed public paths).
const PRELOAD_FONTS = [/^assets\/ibm-plex-mono-latin-400-normal-[\w-]+\.woff2$/, /^assets\/ibm-plex-mono-latin-500-normal-[\w-]+\.woff2$/]
function preloadFonts(): Plugin {
  return {
    name: 'preload-fonts',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        const files = Object.keys(ctx.bundle ?? {}).filter((f) => PRELOAD_FONTS.some((re) => re.test(f)))
        const links = files.map((f) => `<link rel="preload" href="/${f}" as="font" type="font/woff2" crossorigin>`).join('')
        return links ? html.replace('</head>', `${links}</head>`) : html
      },
    },
  }
}

// In dev there is no serverless runtime, so answer /api/contact locally.
function mockContactApi(): Plugin {
  return {
    name: 'mock-contact-api',
    configureServer(server) {
      server.middlewares.use('/api/contact', (req, res) => {
        let body = ''
        req.on('data', (chunk) => (body += chunk))
        req.on('end', () => {
          console.log('[dev] /api/contact', body)
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify({ ok: true }))
        })
      })
    },
  }
}

// In dev the same aggregator the production server runs answers /api/stats.
function statsApi(): Plugin {
  return {
    name: 'stats-api',
    configureServer(server) {
      server.middlewares.use('/api/stats', (_req, res) => {
        readStats().then(
          (body) => {
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify(body))
          },
          (err) => {
            res.statusCode = 502
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify({ error: String(err?.message ?? err) }))
          },
        )
      })
    },
  }
}

// In dev the tracker answers from the same module the production server runs.
function trackerApi(): Plugin {
  return {
    name: 'tracker-api',
    configureServer(server) {
      server.middlewares.use('/api/tracker/history', (req, res) => {
        const q = new URL(req.url ?? '', 'http://x').searchParams
        const chain = q.get('chain') ?? 'robinhood'
        const ticker = q.get('ticker') ?? ''
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify({ chain, ticker: ticker.toUpperCase(), points: readHistory(chain, ticker) }))
      })
      server.middlewares.use('/api/tracker/gap-index', (_req, res) => {
        res.setHeader('Content-Type', 'application/json')
        readGapIndex().then(
          (body) => res.end(JSON.stringify(body)),
          (err: unknown) => {
            res.statusCode = 502
            res.end(JSON.stringify({ error: String(err) }))
          },
        )
      })
      server.middlewares.use('/api/pay/gas', (req, res) => void handleGas(req, res))
      server.middlewares.use('/api/tracker/movers', (req, res) => {
        const q = new URL(req.url ?? '', 'http://x').searchParams
        const window = q.get('window') ?? '24h'
        res.setHeader('Content-Type', 'application/json')
        readMovers(window).then(
          (full) => res.end(JSON.stringify(shapeMovers(full, { limit: Number(q.get('limit') ?? 10), chain: q.get('chain'), ticker: q.get('ticker')?.toUpperCase() ?? null }))),
          (err: unknown) => {
            res.statusCode = 502
            res.end(JSON.stringify({ error: String(err) }))
          },
        )
      })
      server.middlewares.use('/api/tracker', (req, res, next) => {
        if ((req.url ?? '/').replace(/\?.*$/, '') !== '/') return next()
        readTracker().then(
          (body) => {
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify(body))
          },
          (err: unknown) => {
            res.statusCode = 502
            res.end(JSON.stringify({ error: String(err) }))
          },
        )
      })
    },
  }
}

// In dev the admin and developer APIs answer from the same modules the production server runs.
function serverModules(): Plugin {
  return {
    name: 'server-modules',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = new URL(req.url ?? '/', 'http://localhost')
        if (url.pathname === '/api/peddles/onchain') {
          res.setHeader('Content-Type', 'application/json')
          handlePeddlesOnchain().then((b: unknown) => res.end(JSON.stringify(b)), next)
          return
        }
        if (url.pathname === '/api/plans') {
          res.setHeader('Content-Type', 'application/json')
          return res.end(JSON.stringify(publicPlans()))
        }
        if (url.pathname === '/api/alerts/channels') {
          res.setHeader('Content-Type', 'application/json')
          alertChannels().then((c) => res.end(JSON.stringify(c)), next)
          return
        }
        if (url.pathname === '/api/geo') {
          res.setHeader('Content-Type', 'application/json')
          res.setHeader('Cache-Control', 'private, no-store')
          return res.end(JSON.stringify(geoFor(req, true)))
        }
        if (url.pathname.startsWith('/api/holders/')) {
          handleHolders(req, res, url, null).then((done: boolean) => done || next(), next)
          return
        }
        if (url.pathname.startsWith('/api/solana/')) {
          handleSolana(req, res, url, geoFor(req, true)).then((done: boolean) => done || next(), next)
          return
        }
        const handler = url.pathname === '/api/ask' || url.pathname === '/api/ask/status' || url.pathname === '/api/ask/knowledge' || url.pathname === '/api/ask/feedback' ? handleAsk : url.pathname === '/api/deepcore/launches' ? handleDeepcoreLaunches : url.pathname === '/api/ecosystem' || url.pathname.startsWith('/api/ecosystem/') ? handleEcosystem : url.pathname.startsWith('/api/admin/') ? handleAdmin : url.pathname.startsWith('/api/developer/') ? handleDeveloper : url.pathname.startsWith('/api/pay/') ? handlePay : url.pathname.startsWith('/api/security/') ? handleSecurityPublic : url.pathname.startsWith('/api/chains/') ? handleChains : null
        if (!handler) return next()
        handler(req, res, url).then((done) => {
          if (done) return
          res.statusCode = 404
          res.setHeader('Content-Type', 'application/json')
          res.end('{"error":"not found"}')
        }, next)
      })
    },
  }
}

export default defineConfig({
  plugins: [tendraCopy(), react(), tailwindcss(), mockContactApi(), statsApi(), trackerApi(), serverModules(), preloadFonts(), pwaServiceWorker()],
})

// /oriden (was /gully-id, 301 since 2026-12-30): the official cross-link from gullylabs.xyz to gullyid.xyz (Safe Browsing review, 2026-10-31).
//
//   npm run test:gully-id-page     (no build, no server, no network)
//
// Checks: the page renders the kit lockup (byte-identical to the Oriden brand kit v1 file), says Gully Labs operates
// gullyid.xyz and that it never asks for a seed phrase or private key, links gullyid.xyz and its /about /privacy /terms
// /security pages in a new tab; it has its own head tags and is in the sitemap; the footer links it.

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { registerHooks } from 'node:module'
import { makeChecker } from './test-helpers.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const t = makeChecker()
const check = t.check

// .tsx pages: JSX compiled with the TypeScript compiler (a devDependency) on load; plain .ts uses Node's type stripping
const ts = (await import('typescript')).default
registerHooks({
  load(url, ctx, next) {
    if (!url.endsWith('.tsx')) return next(url, ctx)
    const src = fs.readFileSync(fileURLToPath(url), 'utf8')
    return { format: 'module', source: ts.transpileModule(src, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText, shortCircuit: true }
  },
  resolve(spec, ctx, next) {
    try {
      return next(spec, ctx)
    } catch (e) {
      if (spec.startsWith('.') && !path.extname(spec)) {
        try {
          return next(`${spec}.ts`, ctx)
        } catch {
          return next(`${spec}.tsx`, ctx)
        }
      }
      throw e
    }
  },
})

// the Oriden kit, logo/oriden-lockup-horizontal-on-dark.svg
const KIT_LOCKUP_SHA256 = '98ec4ba14e68ea3c4872956d603a70d40058997c1c248c208ccd69d0a0706861'
const lockup = fs.readFileSync(path.join(root, 'public/brand/oriden/oriden-lockup-horizontal-on-dark.svg'))
check('the lockup is the kit file, byte-identical', crypto.createHash('sha256').update(lockup).digest('hex') === KIT_LOCKUP_SHA256)

try {
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { createElement } = await import('react')
  const { GullyId } = await import('../src/pages/GullyId.tsx')
  const html = renderToStaticMarkup(createElement(GullyId))
  check('shows the kit lockup as an image', html.includes('src="/brand/oriden/oriden-lockup-horizontal-on-dark.svg"') && html.includes('alt="Oriden"'))
  check('says Gully Labs operates oriden.xyz', /built and operated by Gully Labs/.test(html) && html.includes('oriden.xyz'))
  check('says it never asks for a seed phrase or private key', html.includes('never asks for your seed phrase, recovery phrase or private key'))
  for (const u of ['https://oriden.xyz', 'https://oriden.xyz/about', 'https://oriden.xyz/privacy', 'https://oriden.xyz/terms', 'https://oriden.xyz/security'])
    check(`links ${u} in a new tab`, new RegExp(`href="${u.replace(/[.]/g, '\.')}" target="_blank" rel="noopener noreferrer"`).test(html))
  check('names the contact', html.includes('mailto:team@gullylabs.xyz'))
} catch (e) {
  check(`renders (${e?.stack ?? e})`, false)
}

const { pageMeta, sitemapFor } = await import('../server/seo.mjs')
const m = pageMeta('gullylabs.xyz', '/oriden')
check('/oriden has its own head tags', m.found && m.canonical === 'https://gullylabs.xyz/oriden' && /Oriden/.test(m.title) && m.description.length > 60, JSON.stringify(m).slice(0, 200))
check('/oriden is in the sitemap', sitemapFor('gullylabs.xyz').includes('<loc>https://gullylabs.xyz/oriden</loc>'))
check('the router has the page', fs.readFileSync(path.join(root, 'src/router.tsx'), 'utf8').includes("path: '/oriden'"))
check('the footer links it (site footer + the hub footer)', /<Link to="\/oriden"/.test(fs.readFileSync(path.join(root, 'src/components/Footer.tsx'), 'utf8')) && /'Oriden sign-in': KeyRound/.test(fs.readFileSync(path.join(root, 'src/console/Chrome.tsx'), 'utf8')))

console.log(`\n${t.passed} passed, ${t.failed} failed`)
process.exit(t.failed ? 1 : 0)

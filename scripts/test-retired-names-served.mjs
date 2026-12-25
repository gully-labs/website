// Blocking: no page of gullylabs.xyz shows a retired product, an old product name or an old domain, in the HTML the server sends or
// in the page the browser draws. Found live on 2026-12-25: "Holder Map" on /status, /pricing and /ecosystem and "Open gullyid.xyz"
// on the Oriden page. The older checks read a few product lists for the exact word "HolderMaps", never the pages.
//   npm run build && node --test --test-force-exit scripts/test-retired-names-served.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test, { after } from 'node:test'
import { launch } from './design/launch.mjs'
import { findRetired, retiredRules } from './lib/retired-names.mjs'
import { zaydenMovedUrl } from '../server/hosts.mjs'
import { isLegalPath, tendraText } from '../server/tendra-brand.mjs'

const ROOT = path.resolve(import.meta.dirname, '..')
// Legal texts keep the names they were agreed under until counsel renames them (server/tendra-brand.mjs).
const skipPage = isLegalPath
// /holders is a 301 to Zayden on the live host (server/hosts.mjs, scripts/test-holdermaps-retired.mjs); localhost still draws it.
const movesToZayden = (p) => zaydenMovedUrl(p, false) !== null
// Sign-in itself stays on gullyid.xyz (passkeys are tied to it), so the page that tells people how to spot a fake sign-in names the
// address they see in the address bar. This one sentence, nothing else.
const ALLOWED = { '/gully-id': 'The sign-in window opens on gullyid.xyz, the address your passkeys are tied to' }

test('the rules come from the registry and match names the way people write them', () => {
  const rules = retiredRules()
  for (const n of ['HolderMaps', 'Gully Studio', 'Gully Pay', 'Gully ID', 'Gully RPC', 'gullyid.xyz', 'gullychain.xyz', 'holdermaps.xyz']) assert.ok(rules.some((r) => r.old === n), n)
  const hit = (text, line, href) => findRetired([{ text, line, href }], rules).length
  for (const bad of ['Holder Map: BNB Chain stock tokens', 'Launchpads on the Holder Map', 'HolderMaps', 'holder maps', 'Open gullyid.xyz', 'app.gullyrpc.xyz', 'Every Gully chain', 'the payment RPCs, Zayden, the security scan engine, contract monitors and the Holder Map sources']) assert.equal(hit(bad), 1, bad)
  for (const good of ['Zayden holder map: Solana', 'Gully Labs', 'Gully Core', 'Oriden', 'top holders', 'oriden.xyz']) assert.equal(hit(good), 0, good)
  assert.equal(hit('Holder Map', 'Holder Map', 'https://askzayden.xyz/x/holders'), 0, 'a link to its new home')
  assert.equal(hit('Holder Map', 'Holder Map', 'https://gullylabs.xyz/holders'), 1, 'a link to its old home')
})

const built = fs.existsSync(path.join(ROOT, 'dist/index.html'))
let env = null
after(async () => {
  await env?.browser.close()
  if (built) setTimeout(() => process.exit(), 200).unref()
})
/** In the browser: every text of a document with the line and link around it, the title and the descriptions. */
const read = (html) => {
  const doc = html ? new DOMParser().parseFromString(html, 'text/html') : document
  const out = [doc.title, ...[...doc.querySelectorAll('meta[name="description"], meta[property="og:title"], meta[property="og:description"]')].map((m) => m.content)].map((text) => ({ text, line: text, href: '' }))
  const walk = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const e = n.parentElement
    if (!n.data.trim() || e.closest('script, style, noscript, template')) continue
    const line = e.closest('a, button, p, li, h1, h2, h3, h4, td, th, dt, dd, summary, label, figcaption') ?? e
    out.push({ text: n.data, line: line.textContent, href: e.closest('a')?.getAttribute('href') ?? '' })
  }
  return out
}

test('every page of the sitemap, as sent and as drawn', { skip: !built && 'dist/ is missing: npm run build' }, async () => {
  const { bootServer } = await import('./e2e-harness.mjs')
  const { base } = await bootServer({ port: Number(process.env.TEST_PORT) || 8791 })
  env = { browser: await launch() }
  const { sitemapFor } = await import('../server/seo.mjs')
  const all = [...sitemapFor('gullylabs.xyz').matchAll(/<loc>https:\/\/gullylabs\.xyz([^<]*)<\/loc>/g)].map((m) => m[1] || '/')
  // the stock pages are one template: two of them stand for the rest
  const stock = all.filter((p) => /^\/tracker\/.+\/.+/.test(p))
  const pages = [...new Set([...all.filter((p) => !stock.includes(p)), ...stock.slice(0, 2), '/status', '/pricing', '/ecosystem', '/gully-id'])].filter((p) => !skipPage(p) && !movesToZayden(p))
  assert.ok(pages.length > 25, `${pages.length} pages`)
  const ctx = await env.browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  await ctx.route((u) => u.origin !== new URL(base).origin, (r) => r.abort())
  const bad = []
  for (const p of pages) {
    const page = await ctx.newPage()
    const res = await page.goto(base + p, { waitUntil: 'load' })
    const sent = await res.text()
    await page.waitForTimeout(1500)
    // production builds with VITE_TENDRA_BRAND on and runs with TENDRA_BRAND on; this build has both off (scripts/test-tendra-brand.mjs
    // owns that switch), so the payment product reads here as it does live
    const live = (items) => items.map((i) => ({ ...i, text: tendraText(i.text), line: tendraText(i.line) })).filter((i) => !(ALLOWED[p] && i.line.replace(/\s+/g, ' ').includes(ALLOWED[p])))
    for (const [how, html] of [['sent', sent], ['drawn', null]]) for (const f of findRetired(live(await page.evaluate(read, html)))) bad.push(`${p} (${how}): ${f}`)
    await page.close()
  }
  assert.deepEqual(bad, [], `\n${bad.join('\n')}`)
})

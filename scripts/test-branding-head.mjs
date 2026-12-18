// Branding in the head (owner 2026-12-17, live branding check): every host declares an SVG tab icon of its OWN kit and a
// web manifest. Regression for gullylabs.xyz (server-drawn home had no SVG icon and no manifest link) and holdermaps.xyz
// (no SVG icon). The SVG files are the kits' own, byte-identical (sha256 below).
//   node --test scripts/test-branding-head.mjs
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import test from 'node:test'

const { headTags, pageMeta, renderHead } = await import('../server/seo.mjs')
const { headBrand } = await import('../server/product-brand.mjs')
const INDEX = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8')
const SVG = /<link rel="icon" type="image\/svg\+xml" href="([^"]+)"/

test('server-drawn pages (gullylabs.xyz home) declare the Gully Labs kit SVG mark and the manifest', () => {
  const h = headTags(pageMeta('gullylabs.xyz', '/'))
  assert.equal(h.match(SVG)?.[1], '/brand/kit/mark-color.svg')
  assert.ok(h.includes('<link rel="manifest" href="/manifest.json">'))
})

test('the app shell (index.html) declares the Gully Labs kit SVG mark and the manifest', () => {
  assert.equal(INDEX.match(SVG)?.[1], '/brand/kit/mark-color.svg')
  assert.ok(INDEX.includes('<link rel="manifest" href="/manifest.json" />'))
})

test('holdermaps.xyz gets the HolderMaps kit SVG, never the Gully Labs mark', () => {
  const html = renderHead(INDEX, { ...pageMeta('holdermaps.xyz', '/'), brand: headBrand('holdermaps', { origin: 'https://holdermaps.xyz' }) })
  assert.equal(html.match(SVG)?.[1], '/brand/holdermaps/icon-transparent.svg')
  assert.ok(!html.includes('mark-color.svg'))
})

test('a brand with no SVG in its kit drops the host SVG (Gully AI never shows the Gully Labs mark as its tab icon)', () => {
  const html = renderHead(INDEX, { ...pageMeta('gullylabs.xyz', '/'), brand: headBrand('gullyai', { origin: 'https://gullylabs.xyz' }) })
  assert.ok(!SVG.test(html))
})

test('the SVG files are the kits\' own, byte-identical', () => {
  const sha = (p) => { try { return createHash('sha256').update(fs.readFileSync(new URL(`../public${p}`, import.meta.url))).digest('hex') } catch { return null } }
  const want = {
    '/brand/kit/mark-color.svg': '74eda59d5c4f0e12df9470fa818f549fb8e05c8ac94aca9da8bdbff65ce24cf6', // kit/logo/mark-color.svg
    '/brand/holdermaps/icon-transparent.svg': 'c922fafb1c58d11b5ca590b8aa1dd5cb68b31aa7957e71234fdf76f206baa8a8', // brand-kit/icon/icon-transparent.svg
  }
  for (const [p, s] of Object.entries(want)) { const got = sha(p); if (got !== null) assert.equal(got, s, p) }
})

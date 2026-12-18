// gullylabs.xyz home (the Board, owner pick 2026-12-18): the product list matches the Gully registry, names are current,
// every mark is an official file with its recorded hash, and the page renders with the board document inlined.
import './_retired-env.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import crypto from 'node:crypto'
import { renderCorporate } from '../server/corporate.mjs'

const read = (p) => JSON.parse(fs.readFileSync(new URL(p, import.meta.url), 'utf8'))
const list = read('../server/data/labs-products.json')
const registry = read('../server/data/registry-products.json')

test('the product list is the registry: every registry product is shown or excluded with a reason, nothing else is added', () => {
  const shown = new Set(list.products.map((p) => p.registry).filter(Boolean))
  const missing = registry.products.filter((r) => !shown.has(r.id) && !list.excluded[r.id]).map((r) => r.id)
  assert.deepEqual(missing, [], `registry products not on the page and not excluded: ${missing.join(', ')}`)
  const unknown = list.products.filter((p) => p.registry && !registry.products.some((r) => r.id === p.registry)).map((p) => p.id)
  assert.deepEqual(unknown, [], `page products not in the registry: ${unknown.join(', ')}`)
  const extras = list.products.filter((p) => !p.registry).map((p) => p.id)
  assert.deepEqual(extras.filter((id) => !list.extra[id]), [], 'a product outside the registry needs a reason in `extra`')
  for (const id of Object.keys(list.excluded)) assert.ok(!shown.has(id), `${id} is both excluded and shown`)
  assert.ok(list.products.some((p) => p.id === 'peddleswap') && list.products.some((p) => p.id === 'peddles'), 'PeddleSwap and Peddles are Gully Labs products')
})

test('current names: a registry rename wins, retired names never appear', () => {
  for (const p of list.products) {
    const r = registry.products.find((x) => x.id === p.registry)
    if (r?.rename) assert.equal(p.name, r.rename, `${r.id} is renamed ${r.rename}`)
  }
  const text = JSON.stringify(list.products.map((p) => [p.name, p.line]))
  assert.ok(!/Gully ID|Gully AI|Gully Chain/.test(text), text)
})

test('every mark is an official file listed in SHA256SUMS with a matching hash', () => {
  const sums = Object.fromEntries(fs.readFileSync(new URL('../public/corp/SHA256SUMS', import.meta.url), 'utf8').trim().split('\n').map((l) => { const [h, f] = l.split(/\s+\*?/); return [f, h] }))
  for (const p of list.products) for (const f of new Set([p.mark.dark, p.mark.light])) {
    const buf = fs.readFileSync(new URL(`../public/corp/marks/${f}`, import.meta.url))
    assert.equal(crypto.createHash('sha256').update(buf).digest('hex'), sums[f], `${p.id}: ${f}`)
  }
})

test('the page: dark by default, Follow on X first, Open app to app.gullylabs.xyz, board inlined as JSON, no inline script', async () => {
  const doc = { generatedAt: '2026-12-18T04:01:00Z', products: [], totals: [], events: [], issues: [] }
  const html = await renderCorporate('<title>t</title>', { doc, analytics: false })
  assert.match(html, /<html lang="en" data-theme="dark">/)
  assert.ok(html.indexOf('https://x.com/Gully_Labs') < html.indexOf('https://app.gullylabs.xyz/'))
  assert.match(html, /<script type="application\/json" id="labs-boot">/)
  const inline = [...html.matchAll(/<script(?![^>]*\bsrc=)(?![^>]*application\/(ld\+)?json)[^>]*>/g)]
  assert.deepEqual(inline.map((m) => m[0]), [], 'the CSP allows no inline scripts')
  assert.ok(!/Gully ID|Gully AI/.test(html))
})

test('owner review 2026-12-18: no word styled as a figure, toasts only for fresh events and never over content, sparse charts as a line', () => {
  const js = fs.readFileSync(new URL('../public/corp/board.js', import.meta.url), 'utf8')
  const css = fs.readFileSync(new URL('../public/corp/board.css', import.meta.url), 'utf8')
  assert.ok(!/'Checking'/.test(js), 'held figures show a dash and a chip, not the word Checking')
  assert.match(js, /Held · reconciling/)
  assert.match(js, /FRESH_MS = 10 \* 60_000/)
  assert.match(js, /\.filter\(\(e\) => Date\.now\(\) - Date\.parse\(e\.at\) <= FRESH_MS\)/)
  assert.match(css, /\.toasts\{display:none\}/, 'no fixed toast stack over the content')
  assert.match(js, /function sparse\(/)
  assert.match(css, /\.wall \.card \.ft\{margin-top:auto\}/, 'equal card heights per row')
})

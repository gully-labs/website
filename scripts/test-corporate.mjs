// gullylabs.xyz home (the Board, owner pick 2026-12-18): the product list matches the Gully registry, names are current,
// every mark is an official file with its recorded hash, and the page renders with the board document inlined.
import './_retired-env.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import crypto from 'node:crypto'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { renderCorporate } from '../server/corporate.mjs'

const read = (p) => JSON.parse(fs.readFileSync(new URL(p, import.meta.url), 'utf8'))
const list = read('../server/data/labs-products.json')
const registry = read('../server/data/registry-products.json')
const retired = read('../server/data/retired-marks.json')
const sources = read('../server/data/marks-sources.json')
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex')
const sums = Object.fromEntries(fs.readFileSync(new URL('../public/corp/SHA256SUMS', import.meta.url), 'utf8').trim().split('\n').map((l) => { const [h, f] = l.split(/\s+\*?/); return [f, h] }))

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

test('names and status are the registry\'s: a rename shows the new name ("Old → New" while renaming), retired names never appear', () => {
  for (const p of list.products) {
    const r = registry.products.find((x) => x.id === p.registry)
    if (!r) continue
    if (r.rename) {
      assert.equal(p.name, r.rename, `${r.id} is renamed ${r.rename}`)
      assert.ok(['renaming', 'launching'].includes(p.status), `${p.id}: a rename in progress is Renaming or Launching, not ${p.status}`)
      if (p.was) assert.equal(p.was, r.name, `${p.id}: was = the registry name`)
      assert.ok(p.was || p.status === 'launching', `${p.id}: a renaming product shows "${r.name} → ${r.rename}"`)
      assert.ok(p.probe && new URL(p.href).hostname.endsWith(r.renameDomain), `${p.id}: linked at ${r.renameDomain} once it answers (probe)`)
    } else {
      assert.equal(p.name, r.name, `${p.id}: the registry calls it ${r.name}`)
      assert.ok(!p.was && !['renaming'].includes(p.status), `${p.id}: no rename in the registry`)
    }
  }
  const text = JSON.stringify(list.products.map((p) => [p.name, p.line]))
  assert.ok(!/Gully ID|Gully AI|Gully Chain|Gully Multisig|Gully Pay/.test(text), text)
  const groups = new Set(['trade', 'pay', 'identity', 'ai', 'chain', 'data', 'creators'])
  for (const p of list.products) assert.ok(groups.has(p.group), `${p.id}: group ${p.group}`)
  for (const p of list.products) assert.ok(['live', 'launching', 'renaming', 'soon'].includes(p.status), `${p.id}: status ${p.status}`)
})

test('no retired mark: nothing under public/corp and no product mark matches a retired kit file; the Labs mark is only Gully Labs', () => {
  const flipped = !registry.products.find((r) => r.id === 'gully-pay')?.rename
  const bad = new Map()
  for (const g of retired.groups) if (!g.after || (g.id === 'gully-pay' && flipped)) for (const h of g.shas) bad.set(h, g.id)
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : /\.(svg|png|webp|jpe?g|gif|ico)$/i.test(e.name) ? [path.join(d, e.name)] : []))
  const hits = walk(fileURLToPath(new URL('../public/corp', import.meta.url))).map((f) => [f, bad.get(sha(fs.readFileSync(f)))]).filter(([, g]) => g)
  assert.deepEqual(hits, [], 'retired marks served by the Board')
  const labs = new Set(Object.entries(sums).filter(([f]) => f.startsWith('labs-')).map(([, h]) => h))
  for (const p of list.products) for (const f of [p.mark.dark, p.mark.light]) assert.ok(!labs.has(sums[f]), `${p.id} shows the Gully Labs mark (${f}): every product shows its own`)
  // the retired check works: the old Gully Multisig and Gully ID kits are in it
  for (const id of ['gully-id', 'gully-ai', 'gully-chain', 'gully-multisig', 'gully-pay', 'kre8-yellow']) assert.ok(retired.groups.find((g) => g.id === id)?.shas.length > 0, id)
})

test('every mark is its product\'s current kit file, byte for byte (kit roots reachable from this machine)', () => {
  const repo = fileURLToPath(new URL('..', import.meta.url))
  const projects = path.resolve(repo, '..')
  const ROOT = { GRAPHICS: path.resolve(projects, '..', 'GRAPHICS'), PROTOCOL: path.join(projects, 'gully-protocol') }
  let checked = 0, skipped = 0
  for (const f of Object.keys(sums)) {
    if (f.startsWith('chain-')) continue // chain marks: public/chains/SOURCES.json
    const s = sources.files[f]
    assert.ok(s, `${f}: no source in server/data/marks-sources.json`)
    let buf = null
    if (ROOT[s.root] && fs.existsSync(ROOT[s.root])) buf = fs.readFileSync(path.join(ROOT[s.root], s.path))
    else if (s.root.startsWith('repo:') && fs.existsSync(path.join(projects, s.root.slice(5), '.git'))) buf = execFileSync('git', ['-C', path.join(projects, s.root.slice(5)), 'show', `origin/main:${s.path}`], { maxBuffer: 1 << 26 })
    if (!buf) { skipped++; continue }
    assert.equal(sha(buf), sums[f], `${f} differs from ${s.root} ${s.path}`)
    checked++
  }
  for (const p of list.products) for (const f of [p.mark.dark, p.mark.light]) assert.ok(sources.files[f], `${p.id}: ${f} has a recorded kit source`)
  if (process.env.CORP_KITS_REQUIRED) assert.equal(skipped, 0)
  console.log(`marks vs kits: ${checked} checked, ${skipped} skipped (root not reachable here)`)
})

test('every mark is an official file listed in SHA256SUMS with a matching hash', () => {
  for (const p of list.products) for (const f of new Set([p.mark.dark, p.mark.light])) {
    const buf = fs.readFileSync(new URL(`../public/corp/marks/${f}`, import.meta.url))
    assert.equal(sha(buf), sums[f], `${p.id}: ${f}`)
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

test('owner review 2026-12-18 (2): one product visual in the hero (no chip wall), orbit nodes are labelled links, tape in one font, live slot a card', async () => {
  const html = await renderCorporate('<title>t</title>', { doc: { generatedAt: '2026-12-18T04:01:00Z', products: [], totals: [], events: [], issues: [] }, analytics: false })
  const hero = html.slice(html.indexOf('<div class="hero"'), html.indexOf('<div class="tape"'))
  assert.ok(!/data-prodrow/.test(hero), 'no product chip wall in the hero')
  assert.match(hero, /<nav class="net" data-net aria-label="Our products">/, 'the orbit is reachable (not aria-hidden)')
  assert.match(html, /<div class="plist" data-more>/, 'every product, grouped, below the hero')
  const js = fs.readFileSync(new URL('../public/corp/board.js', import.meta.url), 'utf8')
  assert.match(js, /<a \$\{a\} href=/, 'orbit nodes are links')
  assert.match(js, /class="lbl/, 'orbit nodes carry a visible label on hover/focus')
  assert.ok(!/class="mono">\$\{ago/.test(js), 'tape times are in the body font')
  assert.ok(!/class="idle"/.test(js), 'the live slot is never a dashed placeholder')
  assert.ok(!/a token/.test(js))
  const css = fs.readFileSync(new URL('../public/corp/board.css', import.meta.url), 'utf8')
  assert.match(css, /a\.node:focus-visible \.lbl\{opacity:1/)
})

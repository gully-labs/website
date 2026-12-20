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
    // A name or domain the owner gave before the registry has it (labs-products.json `pending`, with its plan): Railhaus
    // (renaming from Gully RPC), ICEKUT (replaces Gully Studio), Tendra on tendrahq.xyz.
    const pend = list.pending?.[r.id]
    if (pend) assert.ok(pend.owner && pend.plan, `${r.id}: a pending name needs the owner date and the plan`)
    if (pend?.kind === 'rename') {
      assert.equal(p.name, pend.name); assert.equal(p.was, r.name); assert.equal(p.status, 'renaming'); assert.ok(p.fallback, `${p.id}: links its live host until the new one answers`)
      continue
    }
    if (pend?.kind === 'replaces') { assert.equal(p.name, pend.name); assert.ok(!p.was, `${p.id} is its own brand, not "${r.name} → ${pend.name}"`); continue }
    // stack sync (owner 2026-12-18): the chip says what the registry says (registry live | launching | soon)
    assert.equal(p.status, r.status === 'live' && p.status === 'renaming' ? 'renaming' : r.status, `${p.id}: the registry calls it ${r.status}, the page says ${p.status}`)
    if (r.rename && r.status === 'live' && r.name === r.rename) {
      // a finished rename: the new name, no "was", the new host linked once it answers (else the old live host)
      assert.equal(p.name, r.rename, `${r.id} is ${r.rename}`)
      assert.ok(!p.was, `${p.id}: the rename is done, no "was ${r.name}"`)
      assert.ok(!p.probe || p.fallback, `${p.id}: a probed host needs its old live host as fallback`)
    } else if (r.rename) {
      assert.equal(p.name, r.rename, `${r.id} is renamed ${r.rename}`)
      assert.ok(['renaming', 'launching'].includes(p.status), `${p.id}: a rename in progress is Renaming or Launching, not ${p.status}`)
      if (p.was) assert.equal(p.was, r.name, `${p.id}: was = the registry name`)
      assert.ok(p.was || p.status === 'launching', `${p.id}: a renaming product shows "${r.name} → ${r.rename}"`)
      const dom = pend?.kind === 'domain' ? pend.domain : r.renameDomain
      assert.ok(p.probe && new URL(p.href).hostname.endsWith(dom), `${p.id}: linked at ${dom} once it answers (probe)`)
    } else {
      assert.equal(p.name, r.name, `${p.id}: the registry calls it ${r.name}`)
      assert.ok(!p.was && !['renaming'].includes(p.status), `${p.id}: no rename in the registry`)
    }
  }
  const text = JSON.stringify(list.products.map((p) => [p.name, p.line]))
  assert.ok(!/Gully ID|Gully AI|Gully Chain|Gully Multisig|Gully Pay/.test(text), text)
  const groups = new Set(['trade', 'pay', 'identity', 'ai', 'chain', 'data', 'creators', 'more'])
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
  const ROOT = { GRAPHICS: path.resolve(projects, '..', 'GRAPHICS'), DESKTOP: path.resolve(projects, '..'), PROTOCOL: path.join(projects, 'gully-protocol') }
  let checked = 0, skipped = 0
  for (const f of Object.keys(sums)) {
    if (f.startsWith('chain-')) continue // chain marks: public/chains/SOURCES.json
    const s = sources.files[f]
    assert.ok(s, `${f}: no source in server/data/marks-sources.json`)
    let buf = null
    if (ROOT[s.root] && fs.existsSync(path.join(ROOT[s.root], s.path.split('/')[0]))) buf = fs.readFileSync(path.join(ROOT[s.root], s.path))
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
  assert.match(html, /<script type="application\/json" id="labs-boot">/)
  const inline = [...html.matchAll(/<script(?![^>]*\bsrc=)(?![^>]*application\/(ld\+)?json)[^>]*>/g)]
  assert.deepEqual(inline.map((m) => m[0]), [], 'the CSP allows no inline scripts')
  assert.ok(!/Gully ID|Gully AI/.test(html))
  const js = fs.readFileSync(new URL('../public/corp/shelf.js', import.meta.url), 'utf8')
  assert.ok(js.indexOf("X_URL = 'https://x.com/Gully_Labs'") >= 0 && /APP_URL = 'https:\/\/app\.gullylabs\.xyz\/'/.test(js))
})

test('owner 2026-12-20 (hub, hybrid A+B): every product the registry lists as active has a card on the shelf, each once', async () => {
  const home = list.products.filter((p) => p.home).map((p) => p.name)
  assert.deepEqual(home, ['RouterHouse', 'Gully Core', 'PeddleSwap', 'Peddles', 'Tendra', 'Oriden', 'Zayden', 'Morion', 'Morion Safe', 'Railhaus', 'Cairn', 'HolderMaps', 'Gully Security', 'kre8', 'Swoop Ads', 'ICEKUT'])
  const active = registry.products.filter((r) => ['live', 'launching', 'soon'].includes(r.status) && !list.excluded[r.id]).map((r) => r.id)
  for (const id of active) assert.ok(list.products.some((p) => p.registry === id && p.home), `${id}: active in the registry but no card`)
  const g = Object.fromEntries(list.products.filter((p) => p.home).map((p) => [p.id, p.group]))
  assert.deepEqual([g.routerhouse, g.gullycore, g.peddleswap, g.peddles, g.gullypay, g.oriden, g.zayden, g.morion, g.morionsafe, g.gullyrpc, g.cairn, g.holdermaps, g.gullysecurity, g.kre8, g.swoop, g.icekut], ['trade', 'trade', 'trade', 'trade', 'pay', 'identity', 'ai', 'chain', 'chain', 'chain', 'data', 'data', 'data', 'creators', 'creators', 'creators'])
  assert.equal(list.products.find((p) => p.id === 'morionsafe').part, 'morion', 'Morion Safe sits under Morion in the Products menu')
  assert.ok(!list.products.some((p) => p.name === 'Gully Studio'), 'Gully Studio is replaced by ICEKUT')
  // Tendra is drawn with the Tendra kit (the old Gully Pay cube is gone); Railhaus with its frozen kit's app icon (live since 2026-12-18)
  assert.deepEqual(list.products.find((p) => p.id === 'gullypay').mark, { dark: 'tendra/logo/mark-metal.svg', light: 'tendra/logo/mark-ink.svg' })
  assert.equal(list.products.find((p) => p.id === 'gullyrpc').mark.dark, 'railhaus-app-icon.svg')
  assert.ok(!fs.existsSync(new URL('../public/corp/marks/gullypay-mark.svg', import.meta.url)))
  const html = await renderCorporate('<title>t</title>', { doc: { generatedAt: '2026-12-18T04:01:00Z', products: [], totals: [], events: [], issues: [] }, analytics: false })
  assert.match(html, /Sixteen products in seven groups\./)
  const plain = html.slice(html.indexOf('<ul class="plain">'), html.indexOf('</ul>', html.indexOf('<ul class="plain">')))
  assert.equal((plain.match(/<li>/g) || []).length, 16)
})

test('owner pick 2026-12-18 (Shelf): fixed 16:9 stage scaled to fit, phones stacked; honest charts and live events', () => {
  const stage = fs.readFileSync(new URL('../public/corp/stage.js', import.meta.url), 'utf8')
  assert.match(stage, /const W = 1536, H = 864/)
  assert.match(stage, /Math\.min\(vw \/ W, vh \/ H\)/)
  assert.match(stage, /vw < 768 \|\| vh > vw \|\| s < MIN/)
  const css = fs.readFileSync(new URL('../public/corp/shelf.css', import.meta.url), 'utf8')
  assert.match(css, /html\.fit \.stage\{position:fixed;[^}]*width:1536px;height:864px;transform:scale\(var\(--s,1\)\)/)
  assert.match(css, /prefers-reduced-motion:reduce/)
  const js = fs.readFileSync(new URL('../public/corp/shelf.js', import.meta.url), 'utf8')
  assert.match(js, /timeZone: 'America\/Los_Angeles'/, 'chart times in PT')
  assert.match(js, /FRESH_MS = 10 \* 60_000/, 'only events of the last 10 minutes animate in')
  assert.match(js, /if \(rg\.held\) return `<div class="empty held"/, 'a held figure never draws a chart')
  // owner 2026-12-20 (no AI text, no internal data, no over-explaining): Live + time only, no Held chip, no coverage sentence
  assert.doesNotMatch(js, /checked against chain|figures? held|Being checked|adds up|not counted yet|'Held'\)/)
  assert.ok(!/Math\.random/.test(js), 'no made-up points')
  assert.ok(!/a token/.test(js))
  assert.match(js, /s === 'paused' && p\.lastUpdate \? `Paused · last update/, 'Cairn shows Paused with its age, never Live, while its feeds are stale')
  assert.ok(!/class="toasts/.test(js), 'no floating toast stack over the content: live events show in the feed')
})

// Site audit 2026-12-19: tooltips showed raw checks ("30 d total (5210 c) = sum of daily…", API addresses), amber text was
// 4.2:1 on white, and the tooltip box was an unnamed role=tooltip.
test('tooltips are plain words, light amber text reads, the tooltip box is not announced empty', () => {
  const js = fs.readFileSync(new URL('../public/corp/shelf.js', import.meta.url), 'utf8')
  assert.doesNotMatch(js, /esc\(f\.check\)/)
  assert.doesNotMatch(js, /setAttribute\('role', 'tooltip'\)/)
  const css = fs.readFileSync(new URL('../public/corp/shelf.css', import.meta.url), 'utf8')
  const lum = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0)
  const light = [...css.matchAll(/--warn:(#[0-9A-F]{6});--bad:#B8321F/g)].map((m) => m[1])
  assert.equal(light.length, 2)
  for (const c of light) assert.ok(1.05 / (lum(c) + 0.05) >= 4.8, `${c} on white`)
  assert.match(fs.readFileSync(new URL('../src/components/live/gl-labs.css', import.meta.url), 'utf8'), /data-theme=light\] \.gl-live \{ --gl-ink: #0E1C38/)
})

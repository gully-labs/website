// The blog theme sits on the Gully Labs 2026-11 kit: SVGs are kit files byte for byte, the derived files are the same
// bytes the website serves, nothing of the old brand is left, and every asset the theme names exists
// (npm run test:blog-theme).
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { renderFooter } from './build-blog-footer.mjs'
import { blogProducts, renderProducts } from './build-blog-nav.mjs'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const THEME = path.join(ROOT, 'ghost/theme/gully')
const BRAND = path.join(THEME, 'assets/brand')
const KIT = path.join(ROOT, 'brand/gully-labs-kit-2026-11')
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]))
const lock = new Map(fs.readFileSync(`${KIT}.sha256`, 'utf8').trim().split('\n').map((l) => [l.slice(66).trim(), l.slice(0, 64)]))
const FOOTER = JSON.parse(fs.readFileSync(path.join(ROOT, 'ghost/footer-data.json'), 'utf8'))
const read = (f) => fs.readFileSync(path.join(THEME, f), 'utf8')
const text = walk(THEME).filter((f) => /\.(hbs|css|js|json|webmanifest)$/.test(f) && !f.includes(`${path.sep}lib${path.sep}`))

test('every theme SVG is a kit file, byte for byte', () => {
  const hashes = new Set(lock.values())
  const svgs = walk(BRAND).filter((f) => f.endsWith('.svg'))
  assert.equal(svgs.length, 4) // logotype reversed (dark) and colour (light), mark reversed, the Powered by badge
  for (const f of svgs) assert.ok(hashes.has(sha(f)), f)
})

test('every derived file is the file the website serves from public/brand/kit', () => {
  const site = new Map(walk(path.join(ROOT, 'public/brand/kit')).map((f) => [path.basename(f), sha(f)]))
  const derived = walk(BRAND).filter((f) => /\.(png|ico|webp)$/.test(f))
  assert.equal(derived.length, 13)
  for (const f of derived) assert.equal(sha(f), site.get(path.basename(f)), f)
})

test('nothing of the old brand is left', () => {
  const old = /#(06050d|0b0a16|00d2ff|248bff|7b3bff|c02cff|a3a8c3)\b|poppins|mascot-[12]-|gully-labs-(logo|icon|wordmark)|powered-by-gully-labs|og-image-1200x630/i
  for (const f of text) assert.ok(!old.test(fs.readFileSync(f, 'utf8')), `${path.relative(THEME, f)}: ${(fs.readFileSync(f, 'utf8').match(old) || [])[0]}`)
})

test('the head carries the kit navy, the share card and the kit icons', () => {
  const head = read('default.hbs')
  assert.match(head, /name="theme-color" content="#06080D"/)
  assert.match(read('error.hbs'), /name="theme-color" content="#06080D"/)
  assert.equal([...head.matchAll(/brand\/social\/og-default-1200x630\.png/g)].length, 4)
  const manifest = JSON.parse(read('assets/brand/site.webmanifest'))
  assert.equal(manifest.theme_color, '#06080D')
  for (const i of manifest.icons) assert.ok(fs.existsSync(path.join(THEME, i.src)), i.src)
  const css = read('assets/css/screen.css')
  for (const c of ['#0e1c38', '#3754a0', '#6f8ddf', '#f1f3f8']) assert.ok(css.includes(c), c)
})

test('the footer has the new badge and the tagline', () => {
  assert.match(read('partials/brand/badge.hbs'), /brand\/badges\/powered-by-clear-white\.svg/)
  assert.match(read('partials/footer.hbs'), /You Think It, We Ship It/)
})

test('every {{asset}} path exists', () => {
  for (const f of text.filter((x) => x.endsWith('.hbs'))) {
    for (const [, a] of fs.readFileSync(f, 'utf8').matchAll(/\{\{asset "([^"]+)"\}\}/g)) {
      assert.ok(fs.existsSync(path.join(THEME, 'assets', a)), `${path.relative(THEME, f)}: ${a}`)
    }
  }
})

test('only kit colours: no gold, no cyan, no hex outside the kit set', () => {
  // The kit colours plus the B · Ink dark surfaces (owner 2026-12-21, public/gully-v2/tokens.css) and light-theme steps of the website's server/gl-tokens.mjs (stale audit 2026-12-20).
  const kit = new Set(['#0e1c38', '#3754a0', '#6f8ddf', '#f1f3f8', '#c9d2e8', '#d6dce8', '#06080d', '#040509', '#0c0f16', '#171c28', '#1e2431', '#2a3142', '#3a4358', '#ffffff', '#33415f', '#46557a', '#e4e9f4'])
  for (const f of text.filter((x) => !x.includes('reframe'))) {
    const src = fs.readFileSync(f, 'utf8')
    for (const h of src.match(/#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b/g) || []) assert.ok(kit.has(h.toLowerCase()), `${path.relative(THEME, f)}: ${h}`)
    assert.ok(!/\bgold\b|e8c060|00f7fc|cyan/i.test(src.replace(/--gl-cyan-unused/, '')), `${path.relative(THEME, f)} names gold or cyan`)
  }
})

test('no old .gl-btn classes: the old Code injection styles them gold', () => {
  for (const f of text) assert.ok(!/\bgl-btn\b/.test(fs.readFileSync(f, 'utf8')), path.relative(THEME, f))
})

test('every menu icon exists and every nav entry has one', () => {
  for (const f of text.filter((x) => x.endsWith('.hbs'))) {
    const src = fs.readFileSync(f, 'utf8')
    for (const [, i] of src.matchAll(/\{\{> "icons\/([a-z0-9-]+)"/g)) assert.ok(fs.existsSync(path.join(THEME, `partials/icons/${i}.hbs`)), `${path.relative(THEME, f)}: ${i}`)
    for (const [, i] of src.matchAll(/icon="([a-z0-9-]+)"/g)) assert.ok(fs.existsSync(path.join(THEME, `partials/icons/${i}.hbs`)), `${path.relative(THEME, f)}: ${i}`)
    for (const m of src.matchAll(/\{\{> "nav-entry"[^}]*\}\}/g)) assert.match(m[0], /icon="/, `${path.relative(THEME, f)}: ${m[0].slice(0, 80)}`)
  }
})

test('the Products menu is the registry list: generated, current names only, every active product once', () => {
  assert.equal(read('partials/links/products.hbs'), renderProducts(), 'run node scripts/build-blog-nav.mjs')
  const reg = JSON.parse(fs.readFileSync(path.join(ROOT, 'server/data/registry-products.json'), 'utf8'))
  const menu = [...read('partials/links/products.hbs').matchAll(/href="([^"]+)" icon="([^"]+)" label="([^"]+)"/g)].map((m) => [m[3], m[1], m[2]])
  assert.deepEqual(menu.map(([n, u]) => [n, u]), blogProducts().map((p) => [p.label, p.href]))
  for (const [n] of menu) assert.ok(reg.products.some((p) => p.name === n && p.status !== 'retired'), `${n}: not an active registry name`)
  for (const [n, , icon] of menu) assert.ok(fs.existsSync(path.join(THEME, `partials/icons/${icon}.hbs`)), `${n}: icon ${icon}`)
  assert.ok(!/PeddleQuest|Gully Offerwall|Gully Social|Copy Trading|Gully Sentry/.test(read('partials/links/products.hbs')), 'retired names are not in the menu')
})

test('the blog footer is the shared footer data: generated from the pinned copy, the pinned copy equals the website file', () => {
  assert.equal(read('partials/footer.hbs'), renderFooter(FOOTER), 'run node scripts/build-blog-footer.mjs')
  const SHOWN = { ...FOOTER, columns: FOOTER.columns.map((c) => (c.id === 'products' ? { ...c, links: blogProducts().map((x) => ({ label: x.label, href: x.href, icon: x.icon })) } : c)) }
  assert.match(fs.readFileSync(path.join(ROOT, 'ghost/footer-data.pin'), 'utf8'), /^[0-9a-f]{7,40}\s*$/)
  const site = path.join(ROOT, 'server/data/footer.json')
  if (fs.existsSync(site)) assert.deepEqual(FOOTER, JSON.parse(fs.readFileSync(site, 'utf8')), 'ghost/footer-data.json is behind server/data/footer.json: re-pin')
  // One compact footer (owner, 2026-12-08): four columns at most, the long ones set in two sub-columns of eight rows.
  assert.ok(FOOTER.columns.length <= 4, `${FOOTER.columns.length} columns`)
  for (const c of SHOWN.columns) assert.ok(c.links.length <= (c.wide ? 16 : 8), `${c.title} has ${c.links.length} rows`)
  const html = read('partials/footer.hbs')
  const all = [...SHOWN.columns.flatMap((c) => c.links), ...SHOWN.legal]
  for (const l of all) assert.ok(html.includes(`label="${l.label}"`) || html.includes(`>${l.label}</a>`), l.label)
  // No link twice, no retired name, and a tagged column (Testnet) links only to other hosts, its heading being the link.
  const heads = FOOTER.columns.filter((c) => c.href).map((c) => ({ label: c.title, href: c.href }))
  const norm = (h) => h.replace(/\/$/, '')
  assert.equal(new Set([...all, ...heads].map((l) => l.label)).size, all.length + heads.length, 'a footer label repeats')
  assert.equal(new Set([...all, ...heads].map((l) => norm(l.href))).size, all.length + heads.length, 'a footer address repeats')
  assert.ok(!/PeddleQuest|peddlequest|Gully Offerwall|Gully Social|Copy Trading/.test(JSON.stringify(FOOTER) + html), 'a retired name is in the footer')
  assert.equal(FOOTER.peddle, undefined, 'the Peddle family is part of Products, not a group of its own')
  for (const c of FOOTER.columns.filter((x) => x.tag)) {
    assert.match(c.href, /^https:\/\//, `${c.title}: the heading links the product's own site`)
    for (const l of c.links) assert.match(l.href, /^https:\/\//, `${l.label}: a link in a ${c.tag} column goes to its own host`)
    assert.ok(html.includes(`<a href="${c.href}" target="_blank" rel="noopener noreferrer">${c.title} <span class="gl-badge">${c.tag}</span>`), `${c.title}: heading link with the ${c.tag} chip`)
  }
  assert.ok(!/· Testnet/.test(html), 'no Testnet tail on single links')
  assert.ok(!/products\/gully-core/.test(html), 'Gully Core must follow the data (gullycore.xyz)')
})

// Regression test, stale audit 2026-12-20 rows 9-10 (gully-protocol design/stale-audit-2026-12-20/REPORT.md):
//  9  blog.gullylabs.xyz was the old navy owl blog whose menu named 7 retired products;
// 10  docs.gullylabs.xyz/ was the old stock-tracker docs home, with no theme toggle.
// Both now follow the Gully registry (server/data/registry-products.json) in the A · Board look, dark by default with a
// visible Dark -> Light -> System toggle and no flash. node --test scripts/test-stale-blog-docs.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { docsMap } from '../server/docs-home.mjs'
import { renderDocsHomeV2 as renderDocsHome, renderUiKitGuide } from '../server/docs-v2.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const THEME = path.join(ROOT, 'ghost/theme/gully')
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8')
const reg = JSON.parse(read('server/data/registry-products.json'))
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]))
// Old names (registry domainRules.oldNames) and the names of retired products: none may be shown.
const OLD = [...Object.keys(reg.oldNames ?? {}), ...reg.products.filter((p) => p.status === 'retired').map((p) => p.name)]
const oldRe = new RegExp(`\\b(${[...new Set(OLD)].map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\b`)

test('the registry copy carries old names, docs hosts and status', () => {
  assert.ok(OLD.includes('Gully Pay') && OLD.includes('Gully Chain') && OLD.includes('Gully Studio'), 'oldNames vendored')
  assert.ok(reg.products.some((p) => p.docs), 'docs hosts vendored')
})

test('blog: no retired or old product name anywhere a reader sees it (header, menus, sheet, footer, pages)', () => {
  for (const f of walk(THEME).filter((x) => /\.(hbs|js|css|json)$/.test(x) && !x.includes(`${path.sep}lib${path.sep}`))) {
    const m = fs.readFileSync(f, 'utf8').match(oldRe)
    assert.ok(!m, `${path.relative(THEME, f)} names "${m?.[0]}"`)
  }
})

test('blog: dark by default, theme script before the first paint, visible toggle in the header', () => {
  const head = read('ghost/theme/gully/default.hbs')
  assert.match(head, /<html[^>]*data-theme="dark"/)
  const js = head.indexOf('js/theme.js'), css = head.indexOf('css/screen.css')
  assert.ok(js > 0 && js < css && !/js\/theme\.js"\}\}"\s+(defer|async)/.test(head), 'theme.js loads blocking, before the stylesheet')
  assert.match(read('ghost/theme/gully/partials/header.hbs'), /data-gl-theme-toggle/)
  const t = read('ghost/theme/gully/assets/js/theme.js')
  assert.match(t, /'gl-theme'/)
  assert.match(t, /'dark' \? 'light' : c === 'light' \? 'system' : 'dark'/, 'Dark -> Light -> System')
  assert.match(read('ghost/theme/gully/assets/css/screen.css'), /:root\[data-theme=light\]/)
  assert.ok(!/owl-laptop/.test(read('ghost/theme/gully/partials/empty-state.hbs')), 'the old owl empty state is gone')
})

test('docs home: every registry product with its own docs host, its status, nothing retired, no tracker copy', () => {
  const html = renderDocsHome('<title>Gully Labs docs</title>', { analytics: false })
  const want = reg.products.filter((p) => p.docs && p.status !== 'retired' && p.id !== 'gully-labs')
  assert.ok(want.length >= 10, `registry products with docs: ${want.length}`)
  const shown = [...html.matchAll(/data-product="([a-z0-9-]+)"/g)].map((m) => m[1])
  assert.deepEqual([...shown].sort(), want.map((p) => p.id).sort())
  for (const p of want) {
    assert.ok(html.includes(`href="${p.docs}/"`), `${p.name}: docs link`)
    assert.ok(html.includes(`>${p.name}<`), `${p.name}: registry name`)
  }
  for (const p of docsMap().withDocs) assert.ok(html.includes(`data-status="${p.status}"`), `${p.name}: status chip`)
  assert.ok(!oldRe.test(html.replace(/https?:\/\/[^"\s]+/g, '')), `old name: ${html.match(oldRe)?.[0]}`)
  // a product's own registry note is its fact (Peddles pairs coins to tokenised stocks), not tracker copy
  // (the page search's data lists the headings of our own docs pages, the tracker method's among them)
  const own = want.reduce((h, p) => (p.statusNote ? h.replaceAll(`title="${p.statusNote}"`, '').replaceAll(`>${p.statusNote}<`, '><') : h), html.replace(/<script type="application\/json"[\s\S]*?<\/script>/g, ''))
  assert.equal(own.match(/.{0,60}(?:stock tracker|tokeni[sz]ed stock|fair price|chainlink|priced two ways).{0,40}/i)?.[0], undefined, 'stock-tracker copy on the docs home')
})

test('docs home: dark by default, toggle, theme boot before paint, routed on the docs host', () => {
  const html = renderDocsHome('', { analytics: false })
  assert.match(html, /<html lang="en" data-theme="dark">/)
  assert.match(html, /data-theme-toggle/)
  assert.ok(html.indexOf('/gully-v3/theme-boot.js') < html.indexOf('/gully-v3/tokens.css'), 'theme boot before the stylesheet')
  assert.ok(!/<script>(?!<)/.test(html), 'no inline script (the CSP refuses it)')
  assert.match(read('public/gully-v3/tokens.css'), /\[data-theme="?light"?\]/, 'light theme tokens')
  assert.match(read('public/gully-v3/theme-boot.js'), /system/, 'System follows the device')
  assert.match(read('server/server.mjs'), /url\.pathname === '\/' && host\.startsWith\('docs\.'\)[\s\S]{0,200}renderDocsHome/)
})

test('docs UI kit guide (v2): real data only, no preview figures, every snippet points at files that ship', () => {
  const html = renderUiKitGuide('', { analytics: false })
  assert.match(html, /Version 3\.\d+\.\d+</, 'the version of the files the guide links')
  assert.ok(!/Preview data|Sign-ups today/.test(html), 'no preview data')
  for (const m of html.matchAll(/\/gully-v3\/([\w./-]+\.(?:css|js))/g)) assert.ok(fs.existsSync(new URL(`../public/gully-v3/${m[1]}`, import.meta.url)), `${m[1]} ships`)
  assert.match(html, /<html lang="en" data-theme="dark">/)
  assert.ok(!/<script>(?!<)/.test(html), 'no inline script')
  assert.match(read('server/server.mjs'), /url\.pathname === '\/ui-kit' && host\.startsWith\('docs\.'\)/)
})

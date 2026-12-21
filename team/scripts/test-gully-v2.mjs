// Gully Labs Design System v2 in the team portal (owner approval 2026-12-21). Blocking with every other team test.
//   - drift: team/web/gully-v2 is byte-identical to the package's SHA256SUMS (scripts/fixtures/gully-v2.SHA256SUMS, a
//     copy of gully-ops sites/_shared/gully-v2/SHA256SUMS), names the package version, and holds no extra file
//   - the pages load the package the v2 way: theme before first paint, tokens + parts, icons, the runtime
//   - the portal's own CSS uses v2 tokens only (no raw colour, radius or font; the full v2-system check runs in the
//     website deploy over scripts/design/v2-surfaces.json)
// Resync (never edit the copy): in a gully-ops checkout `node sites/_shared/gully-v2/tools/sync.mjs <repo>/team/web/gully-v2
// --runtime`, then copy that package's SHA256SUMS over scripts/fixtures/gully-v2.SHA256SUMS in the same commit.
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'

const WEB = new URL('../web/', import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1')
const COPY = path.join(WEB, 'gully-v2')
const SUMS = new URL('./fixtures/gully-v2.SHA256SUMS', import.meta.url)
const read = (f) => fs.readFileSync(path.join(WEB, f), 'utf8')
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')
const RUNTIME_ONLY = /^(tools\/|README\.md$|package\.json$)/
const walk = (d, base = d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name), base) : [path.relative(base, path.join(d, e.name)).split(path.sep).join('/')]))

test('team/web/gully-v2 is byte-identical to the v2 package (drift check)', () => {
  const want = fs.readFileSync(SUMS, 'utf8').trim().split('\n').map((l) => l.trim().split(/\s+/)).filter(([, r]) => !RUNTIME_ONLY.test(r))
  assert.ok(want.length > 20, 'the SHA256SUMS fixture lists the package files')
  const bad = []
  for (const [h, r] of want) {
    const f = path.join(COPY, r)
    if (!fs.existsSync(f)) bad.push(`missing ${r}`)
    else if (sha(f) !== h) bad.push(`changed ${r}`)
  }
  assert.deepEqual(bad, [], 'the copy differs from the package: resync with tools/sync.mjs, never edit it by hand')
  const listed = new Set([...want.map(([, r]) => r), 'SOURCE.txt'])
  assert.deepEqual(walk(COPY).filter((r) => !listed.has(r)), [], 'no file in the copy that the package does not have')
  const src = fs.readFileSync(path.join(COPY, 'SOURCE.txt'), 'utf8')
  const version = /GL = \{ version: "([\d.]+)"/.exec(fs.readFileSync(path.join(COPY, 'gl.js'), 'utf8'))?.[1]
  assert.ok(version, 'gl.js names its version')
  assert.match(src, new RegExp(`version ${version.replace(/\./g, '\\.')}\\b`), 'SOURCE.txt names the same version as gl.js')
  assert.match(src, /runtime only/, 'a served copy is the runtime set')
})

test('portal pages load v2: theme before first paint, tokens and parts, icons, runtime', () => {
  for (const page of ['index.html', 'signin.html']) {
    const html = read(page)
    const at = (s) => html.indexOf(s)
    assert.ok(at('/boot.js') > 0 && at('/boot.js') < at('/gully-v2/theme-boot.js'), `${page}: the old theme key moves over before the v2 theme boot`)
    assert.ok(at('/gully-v2/theme-boot.js') < at('/app.css'), `${page}: theme set before any stylesheet`)
    assert.ok(at('/gully-v2/assets/vendor/lucide-icons.js') > 0 && at('/gully-v2/gl.js') > at('/gully-v2/assets/vendor/lucide-icons.js'), `${page}: Lucide subset, then gl.js`)
    assert.doesNotMatch(html, /<script>|style="/, `${page}: no inline script or style (CSP)`)
    for (const m of html.matchAll(/\/gully-v2\/([\w./-]+)/g)) assert.ok(fs.existsSync(path.join(COPY, m[1])), `${page}: ${m[1]} ships in the copy`)
  }
  const css = read('app.css')
  assert.match(css, /@import url\('\/gully-v2\/tokens\.css'\) layer\(v2\);/)
  assert.match(css, /@import url\('\/gully-v2\/gl\.css'\) layer\(v2\);/)
  const boot = read('boot.js')
  assert.match(boot, /team-theme/, 'a theme chosen before v2 still works')
  assert.match(boot, /gl-theme/)
  const js = read('app.js')
  for (const part of ['GL.phoneNav', 'GL.palette', 'GL.themeToggle', 'GL.toast', 'GL.bars', 'GL.roll']) assert.ok(js.includes(part), `app.js uses ${part}`)
  assert.doesNotMatch(js, /gully-live-ui|uPlot\.esm/, 'the old toast kit and the old uPlot copy are not used')
})

test('portal CSS uses v2 tokens only: no raw colour, no @font-face, no unknown variable', () => {
  const tokens = fs.readFileSync(path.join(COPY, 'tokens.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  const names = new Set([...tokens.matchAll(/--([a-z0-9-]+)\s*:/g)].map((m) => m[1]))
  const css = read('app.css').replace(/\/\*[\s\S]*?\*\//g, '')
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/, 'no raw colour in app.css')
  assert.doesNotMatch(css, /@font-face/, 'fonts come from the package')
  const local = new Set([...css.matchAll(/--([a-z0-9-]+)\s*:/g)].map((m) => m[1]))
  const unknown = [...css.matchAll(/var\(--([a-z0-9-]+)\s*([,)])/g)].filter(([, n, sep]) => sep === ')' && !names.has(n) && !local.has(n)).map(([, n]) => n)
  assert.deepEqual([...new Set(unknown)], [], 'every var() is a v2 token')
  for (const f of ['app.js', 'index.html', 'signin.html']) assert.doesNotMatch(read(f), /var\(--(muted|surface-2|bg-2|r-m|r-l|gl-series-\d)\)/, `${f}: no pre-v2 token names`)
})

// The team portal wears the ONE Gully Labs app shell (Design System v2). These tests fail when the portal's copy of the
// shell drifts from the package, when a page stops loading it in the right order, or when the portal's own CSS or
// script goes back to a frame or a colour of its own.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { checkCopy } from '../web/gully-shell/tools/shell-uniform.mjs'

const WEB = fileURLToPath(new URL('../web/', import.meta.url))
const read = (f) => fs.readFileSync(WEB + f, 'utf8')

test('the copy of the shell is the package, byte for byte', () => {
  assert.deepEqual(checkCopy(WEB + 'gully-shell'), [])
})

test('every page loads the kit tokens first, its own CSS next, the shell last', () => {
  for (const f of ['index.html', 'signin.html', 'apply.html', 'tg.html']) {
    const h = read(f)
    const t = h.indexOf('/gully-shell/tokens.css'), a = h.indexOf('href="/app.css"'), s = h.indexOf('/gully-shell/shell.css')
    assert.ok(t > 0 && a > t && s > a, `${f}: tokens.css, then app.css, then shell.css`)
    assert.ok(h.indexOf('/boot.js') < t, `${f}: the theme is set before the first stylesheet`)
    assert.ok(!/figtree/i.test(h), `${f}: no font of the old frame`)
  }
})

test('the portal holds no colour of its own: every colour is a kit token', () => {
  for (const f of ['app.css', 'apply.css', 'chat.css', 'join.css', 'signin.css']) {
    const css = read(f).replace(/\/\*[\s\S]*?\*\//g, '')
    assert.deepEqual(css.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(/g) ?? [], [], `${f}: raw colours`)
    assert.ok(!/@font-face/.test(css), `${f}: fonts come from the kit`)
  }
  // the portal's white boxes (QR code, site marks, print) use the kit's disc, never the navy plate
  const css = read('app.css')
  for (const sel of ['.qrbox', '.smark']) assert.match(css.match(new RegExp(`\\${sel} \\{[^}]*\\}`))?.[0] ?? '', /var\(--disc\)/, sel)
})

test('the frame is the kit shell: no part of the old rail, top bar or tab bar is left', () => {
  const js = read('app.js'), css = read('app.css')
  for (const old of ['class="rail"', 'class="tabbar"', 'class="top"', 'class="head"', 'class="tabs"', 'data-railmini', 'team-rail', 'gl-actions.js']) assert.ok(!js.includes(old), `app.js still has ${old}`)
  for (const old of ['.rail', '.tabbar', '.fly ', '.gb ', '[data-rail']) assert.ok(!css.includes(old), `app.css still styles ${old}`)
  for (const part of ['gls-app', 'gls-side', 'gls-brand', 'gls-nav', 'gls-top', 'gls-page', 'gls-page-h', 'gls-ptabs', 'gls-sheet', 'gls-vtabs']) assert.ok(js.includes(part), `app.js draws ${part}`)
  // the brand in the side menu is the kit's own file (the gate checks its bytes as served)
  assert.match(js, /class="gls-brand"[^`]*\$\{KIT\}\/logotype-reversed\.svg/)
  assert.ok(!read('apply.js').includes('gl-actions.js'), 'apply.js uses the kit toast')
})

test('what is hidden stays hidden: no display rule of the portal can bring back the rows behind "Show more"', () => {
  assert.match(read('app.css'), /\[hidden\] \{ display: none !important; \}/)
})

test('the empty-state owl is the small official file, in the image and served', () => {
  const root = fileURLToPath(new URL('../../', import.meta.url))
  assert.match(read('app.js'), /src="\/brand\/owl\/owl-thumbs-up-800\.webp"/)
  assert.ok(fs.existsSync(root + 'public/brand/kit/owl/owl-thumbs-up-800.webp'))
})

test('the server serves the shell files, signed out too', () => {
  assert.match(fs.readFileSync(fileURLToPath(new URL('../server/app.mjs', import.meta.url)), 'utf8'), /p\.startsWith\('\/gully-shell\/'\)/)
  for (const f of ['tokens.css', 'shell.css', 'assets/fonts/inter-latin-wght-normal.woff2', 'assets/kit/logotype-reversed.svg', 'assets/kit/owl-thumbs-up.png']) assert.ok(fs.existsSync(WEB + 'gully-shell/' + f), f)
})

// Release ad001983 went back because of this: a line that is only a link was 16 px high on phones, and the fit check
// only opens the live page. The same rule here, before a release starts.
test('public pages: a line that is only a link is a full finger target', () => {
  const web = new URL('../web/', import.meta.url)
  assert.match(fs.readFileSync(new URL('app.css', web), 'utf8'), /\.tapline \{[^}]*min-height: 44px/)
  for (const f of ['signin.html', 'apply.html']) {
    const html = fs.readFileSync(new URL(f, web), 'utf8')
    for (const [, attrs] of html.matchAll(/<p class="hint">\s*<a([^>]*)>[^<]*<\/a>\s*<\/p>/g)) assert.match(attrs, /class="tapline"/, `${f}: ${attrs}`)
  }
})

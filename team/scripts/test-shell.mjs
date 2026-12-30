// The team portal wears the ONE Gully Labs app shell (Gully V3, Blocks; before 2026-12-29 Design System v2). These tests fail when the portal's copy of the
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
    const t = h.indexOf('/gully-shell/tokens.css'), a = h.indexOf('href="/app.css?v='), s = h.indexOf('/gully-shell/shell.css')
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
  // (V3: the mark alone, since the rail is 72 px wide; the word "Team" sits in the top bar)
  assert.match(js, /class="gls-brand"[^`]*\$\{KIT\}\/mark-reversed\.svg[^`]*\$\{KIT\}\/mark-color\.svg/)
  assert.ok(!/class="gls-brand"[^`]*logotype-/.test(js), 'no logotype in the 72 px rail')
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
  for (const f of ['tokens.css', 'shell.css', 'assets/fonts/inter-latin-wght-normal.woff2', 'assets/kit/logotype-reversed.svg', 'assets/kit/mark-reversed.svg', 'assets/kit/mark-color.svg', 'assets/kit/owl-thumbs-up.png']) assert.ok(fs.existsSync(WEB + 'gully-shell/' + f), f)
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

/* ------------------------------------------------------------- Gully V3 (Blocks), owner 2026-12-29 --- */
const shellVersion = () => JSON.parse(read('gully-shell/shell.json')).version

test('V3: the copy is the Gully V3 package and names the kit commit it came from', () => {
  assert.match(shellVersion(), /^3\./)
  assert.match(read('gully-shell/SOURCE.txt'), /Gully V3 \(Blocks\), version 3\.[\s\S]*sites\/_shared\/gully-v3 at [0-9a-f]{7,}/)
})

// The shell files are cached for an hour. A release that changes markup and shell together must not meet an old cached
// sheet, so every page asks for the shell by its version.
test('V3: every page asks for the shell, the tokens and its own CSS by the shell version', () => {
  const v = shellVersion()
  const pages = ['index.html', 'signin.html', 'apply.html', 'tg.html', 'go.html'].map((p) => [p, read(p)])
  pages.push(['server/join.mjs', fs.readFileSync(fileURLToPath(new URL('../server/join.mjs', import.meta.url)), 'utf8')])
  for (const [p, h] of pages) {
    const links = [...h.matchAll(/href="(\/(?:gully-shell\/(?:tokens|shell)|app)\.css)([^"]*)"/g)]
    assert.ok(links.length >= 2, `${p}: links the shell`)
    for (const [, file, q] of links) assert.equal(q, `?v=${v}`, `${p}: ${file} carries ?v=${v}`)
  }
  assert.match(read('index.html'), new RegExp(`src="/app\\.js\\?v=${v.replaceAll('.', '\\.')}"`))
})

test('V3: the rail names every icon (it is shut until hover or focus), and the top bar says which tool this is', () => {
  const js = read('app.js')
  assert.match(js, /const navLink = [\s\S]{0,400}aria-label="\$\{label\}[\s\S]{0,80}title="\$\{label\}"/)
  assert.match(js, /<b class="gls-tool">Team<\/b>/)
  assert.match(js, /aria-label="Search pages"/)
})

test('V3: Today opens with one figure and one action, tiles to press, and its real chart; every figure is from /api/home', async () => {
  const js = read('app.js')
  const home = js.slice(js.indexOf('async function pageHome()'), js.indexOf("the team's Telegram group"))
  assert.match(home, /class="gls-head-block t-lead"/)
  assert.match(home, /class="gls-lv" data-count="\$\{lead\[0\]\}"/)
  assert.match(home, /class="gls-press-grid t-press"/)
  assert.match(home, /chart\('c-week'/)
  assert.match(home, /panels\('today', \[/)
  // the lead figure is one of three real counts, never a literal
  assert.match(home, /const lead = d\.total \? \(left \? \[left, [^\]]*\] : \[d\.done, [^\]]*\]\) : \[open, /)
  // a tile is offered only when the member's role opens that page
  for (const area of ['manage', 'share', 'claims', 'messages', 'listings', 'learn']) assert.match(home, new RegExp(`state\\.areas\\.${area} `), area)
  // every icon the kit draws here is in the icon file the browser loads
  const { ICONS } = await import(new URL('../web/vendor/lucide.js', import.meta.url))
  for (const [, name] of home.matchAll(/gi\('([a-z0-9-]+)'/g)) assert.ok(ICONS[name], `icon ${name}`)
})

test('V3: Today fits one phone view: panels behind one bar, the page itself does not scroll, each panel is a tab panel', () => {
  const js = read('app.js'), css = read('app.css')
  assert.match(js, /role="tablist"[^`]*data-pv-id=/)
  assert.match(js, /role="tabpanel" aria-labelledby="pvt-/)
  assert.match(css, /@media \(max-width: 767px\) \{\s*html:has\(\.gls-page \.pv\), html:has\(\.gls-page \.pv\) body \{ height: 100%; overflow: hidden;/)
  assert.match(css, /\.pv\.on \{[^}]*overflow-y: auto/)
  assert.match(css, /^\.pv \{ display: contents; \}$/m, 'from 768 px every panel shows')
  assert.match(css, /^\.gls-vtabs\.pv-tabs \{ display: none; \}$/m, 'and the bar is gone')
})

test('V3: tables have two row heights, Blocks by default, one remembered switch with pressed state', () => {
  const js = read('app.js'), css = read('app.css')
  assert.match(css, /\.scroll > table td \{ height: var\(--row, 56px\)/)
  assert.match(css, /:root\[data-density='tight'\] \.scroll > table \{ --row: 44px; \}/)
  assert.match(js, /localStorage\.getItem\('team-density'\) === 'tight' \? 'tight' : 'blocks'/)
  assert.match(js, /data-dens="blocks" aria-pressed=[\s\S]{0,120}data-dens="tight" aria-pressed=/)
  assert.match(css, /\.dens-row \.gls-seg button \{[^}]*min-height: 44px/)
})

test('V3: a one-line toast is the pill; one with a title keeps the card', () => {
  assert.match(read('kit.js'), /t\.className = title \? 'gls-toast' : 'gls-toast gls-pill'/)
  assert.match(read('gully-shell/shell.css'), /\.gls-toast\.gls-pill/)
})

test('V3: Tasks, Weekly and Pay (Points, Me) fit one phone view too: a list panel or panels behind one bar', () => {
  const js = read('app.js')
  const fn = (name, next) => js.slice(js.indexOf(`async function ${name}(`), js.indexOf(next))
  assert.equal((fn('pageTasks', "document.addEventListener('click', (e) => {\n  const t = e.target.closest('[data-task]')").match(/\$\{pvList\(/g) ?? []).length, 2, 'both Tasks views')
  for (const [name, next, id, n] of [['pageWeek', 'function workCard(', 'week', 4], ['pagePoints', 'async function pageMe(', 'points', 4], ['pageMe', 'async function signWallet(', 'me', 4]]) {
    const body = fn(name, next)
    assert.match(body, new RegExp(`pvBar\\('${id}', `), `${name}: the bar`)
    assert.equal((body.match(new RegExp(`\\$\\{pv\\('${id}', '`, 'g')) ?? []).length, n, `${name}: ${n} panels`)
  }
})

// Reader finding 2026-12-29: only some files carried a version, the rest were cached 5 minutes across a release.
test("V3: the portal's own scripts and styles are checked with the server on every use (no-cache, ETag, 304)", () => {
  const src = fs.readFileSync(fileURLToPath(new URL('../server/app.mjs', import.meta.url)), 'utf8')
  assert.match(src, /if \(req\.headers\['if-none-match'\] === etag\) return res\.writeHead\(304/)
  assert.match(src, /kit\\\.js\|chat\\\.js\|chat\\\.css[^\n]*return file\(res, WEB, p\.slice\(1\), '', req\)/)
})

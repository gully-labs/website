// Gully Labs dark surfaces are "B · Ink" on every surface of this repo (owner 2026-12-21, "B · Ink go the entire stack";
// preview gully-protocol design/gullylabs-colours-2026-12-21). Run: node --test scripts/test-ink-dark.mjs
// Fails when: any Gully Labs surface still carries a value of the old navy dark set; the v2 token file's dark set is not
// the approved one; the light theme or a kit colour changed; a theme-color or manifest colour is not the Ink ground.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1')), '..')
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8')
// the navy dark set the site wore until 2026-12-21 (v2 tokens and the older steps of src/index.css, shelf.css, team/web)
const OLD = ['081329', '060F22', '0E1A34', '13203D', '18284A', '273248', '33405C', '16264A', '040A18', '0B1834', '0B1730', '13233F', '14223F', '13254A', '1A2C4D', '22345A', '1B2C55', '2F4470', '33405A', '3F5789']
// the same navies written as rgb()/rgba() (the header glass was rgba(11,23,48,.88) and rgba(8,19,41,.88))
const OLD_RGB = OLD.map((h) => [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)).join(', ?'))
const OLD_RE = new RegExp(`#(?:${OLD.join('|')})\\b|rgba?\\( ?(?:${OLD_RGB.join('|')})\\b`, 'gi')
// every folder a Gully Labs page, app, e-mail, share image or theme is drawn from; tests, design references and history are not surfaces
const SURFACES = ['src', 'server', 'public/corp', 'public/gully-v2', 'team/web', 'team/server', 'ghost/theme/gully', 'index.html']
const TEXT = /\.(css|mjs|js|ts|tsx|html|hbs|json|webmanifest|svg|txt)$/
// server/badges.mjs is the badge palette: kit badge files and their colours are not page colours (unchanged by the choice)
const SKIP = /(^|\/)(node_modules|fixtures|dist)\/|^server\/badges\.mjs$|\.zip$/
function walk(rel) {
  const abs = path.join(ROOT, rel)
  if (!fs.existsSync(abs)) return []
  if (fs.statSync(abs).isFile()) return [rel]
  return fs.readdirSync(abs).flatMap((n) => walk(`${rel}/${n}`))
}

test('no Gully Labs surface carries an old navy dark value', () => {
  const hits = []
  for (const f of SURFACES.flatMap(walk)) {
    if (SKIP.test(f) || !TEXT.test(f)) continue
    for (const m of read(f).match(OLD_RE) ?? []) hits.push(`${f}: ${m}`)
  }
  assert.deepEqual(hits, [])
})

test('v2 tokens: the dark set is B · Ink, exactly as approved', () => {
  const css = read('public/gully-v2/tokens.css')
  const dark = css.slice(css.indexOf(':root {'), css.indexOf(':root[data-theme="light"]'))
  const want = { bg: '#06080D', sunk: '#040509', surface: '#0C0F16', raised: '#11151E', hover: '#171C28', line: '#1E2431', 'line-2': '#2A3142', ink: '#FFFFFF', 'ink-2': '#C9D2E8', 'ink-3': '#9CA6BC', accent: '#6F8DDF', 'on-accent': '#06080D', 'on-status': '#06080D', 'accent-wash': '#121A2E', plate: '#0E1C38' }
  for (const [k, v] of Object.entries(want)) assert.match(dark, new RegExp(`--${k}: ${v};`), `--${k} is not ${v}`)
  assert.match(css, /B · Ink/)
})

test('the light theme and the four kit colours did not change', () => {
  const css = read('public/gully-v2/tokens.css')
  const light = css.slice(css.indexOf(':root[data-theme="light"]'))
  assert.match(light, /--bg: #F1F3F8; --sunk: #E9EDF5; --surface: #FFFFFF; --raised: #EEF1F8; --hover: #E4E9F4; --line: #D3DAEA; --line-2: #BCC6DD;/)
  assert.match(light, /--ink: #0E1C38; --ink-2: #33415F; --ink-3: #46557A;/)
  assert.match(css, /--kit-navy: #0E1C38; --kit-blue: #3754A0; --kit-sky: #6F8DDF; --kit-soft: #C9D2E8;/)
})

test('every dark text and background pair of the v2 tokens is AA', () => {
  const css = read('public/gully-v2/tokens.css')
  const dark = css.slice(css.indexOf(':root {'), css.indexOf(':root[data-theme="light"]'))
  const tok = Object.fromEntries([...dark.matchAll(/--([a-z0-9-]+): (#[0-9A-Fa-f]{6});/g)].map((m) => [m[1], m[2]]))
  const lum = (h) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] }
  const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05)
  const low = []
  for (const bg of ['bg', 'sunk', 'surface', 'raised', 'hover', 'accent-wash']) for (const fg of ['ink', 'ink-2', 'ink-3', 'accent', 'accent-ink', 'good', 'warn', 'bad']) if (ratio(tok[fg], tok[bg]) < 4.5) low.push(`${fg} on ${bg}`)
  for (const s of ['good', 'warn', 'bad']) { if (ratio(tok[s], tok[`${s}-wash`]) < 4.5) low.push(`${s} on its wash`); if (ratio(tok['on-status'], tok[s]) < 4.5) low.push(`on-status on ${s}`) }
  if (ratio(tok['on-accent'], tok.accent) < 4.5) low.push('on-accent on accent')
  for (const c of ['c1', 'c2', 'c3', 'c4', 'c5']) if (ratio(tok[c], tok.surface) < 3) low.push(`series ${c} on surface`)
  for (const bg of ['bg', 'surface', 'raised', 'hover']) if (ratio(tok.accent, tok[bg]) < 3) low.push(`focus ring on ${bg}`)
  assert.deepEqual(low, [])
})

test('theme-color and manifest colours are the Ink ground', () => {
  for (const f of ['index.html', 'team/web/index.html', 'team/web/signin.html', 'team/web/tg.html', 'server/docs-home.mjs', 'ghost/theme/gully/default.hbs', 'ghost/theme/gully/error.hbs']) {
    assert.match(read(f), /name="theme-color" content="#06080D"/, f)
  }
  const m = JSON.parse(read('ghost/theme/gully/assets/brand/site.webmanifest'))
  assert.deepEqual([m.background_color, m.theme_color], ['#06080D', '#06080D'])
})

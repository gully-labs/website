#!/usr/bin/env node
// shell-uniform: every Gully Labs app wears the ONE app shell of this package. BLOCKING in the deploy of every app that
// carries a copy (team portal, Gully Command Center, admin, docs). Two parts, both must pass:
//
//   copy     the app's copy of the shell files is this package, byte for byte (SOURCE.txt names the version, every
//            file matches SHA256SUMS; with --source <gully-v2 dir> the copy is also compared with the package itself).
//   measure  a real browser opens the app's signed-in screens, dark and light, and reads the shell as drawn: ground,
//            type, sidebar width, brand file (sha256 of the bytes served), nav row, active row, top bar, page title,
//            button, card, tab. Every value must equal shell.json (built from tokens.css + gl.css).
//
// It has no dependency but Node and, for `measure`, a Playwright the caller already has. It is one file so a copy can
// run it. Usage:
//   node shell-uniform.mjs copy <copy dir> [--source <gully-v2 dir>]
//   node shell-uniform.mjs measure --spec <shell.json> --url <url> [--url <url> ...]
//        [--selectors <json file>]   the app's own content selectors, e.g. {"button":".btn","card":".card"} (and, only for an
//                                    audit of an app not yet on the shell, its old shell selectors)
//        [--theme-key <localStorage key>]   how the app remembers the theme (default gl-theme); set before load
//        [--init <js file>]  a script run before each page loads (sign-in seed for a test server)
//        [--cookie name=value] [--wait <selector>] [--width 1440] [--themes dark,light]
//        [--report <json file>] [--audit]   --audit prints the table and exits 0 (measuring an app before its fix)
//   Playwright: PLAYWRIGHT=<path or package name of playwright> (default "playwright").
// Exit 0 = uniform, 1 = findings (one FAIL line each), 2 = could not run.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { pathToFileURL } from 'node:url'

/* The files an app that keeps its own CSS copies ("shell only" copy; tools/sync.mjs --shell). */
export const SHELL_FILES = /^(tokens\.css|shell\.css|shell\.json|theme-boot\.js|SHA256SUMS|tools\/shell-uniform\.mjs|assets\/fonts\/.+|assets\/kit\/(logotype|mark)-(color|reversed)\.svg|assets\/kit\/owl-thumbs-up\.png)$/

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex')
const sums = (file) => fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => l.split(/\s+/)).filter((x) => x.length === 2)

/** Findings for an app's copy of the shell. */
export function checkCopy(copy, source = null) {
  const F = []
  const need = (r) => fs.existsSync(path.join(copy, r))
  for (const r of ['SOURCE.txt', 'SHA256SUMS', 'shell.json', 'shell.css', 'tokens.css']) if (!need(r)) F.push(`missing ${r}`)
  if (F.length) return F
  const spec = JSON.parse(fs.readFileSync(path.join(copy, 'shell.json'), 'utf8'))
  const src = fs.readFileSync(path.join(copy, 'SOURCE.txt'), 'utf8')
  if (!src.includes(`version ${spec.version}`)) F.push(`SOURCE.txt does not name version ${spec.version}`)
  const shellOnly = src.includes('shell only'), runtime = src.includes('runtime only')
  const want = sums(path.join(copy, 'SHA256SUMS')).filter(([, r]) => r !== 'SHA256SUMS' && (shellOnly ? SHELL_FILES.test(r) : !(runtime && /^(tools\/|README\.md$|package\.json$)/.test(r))))
  if (!want.some(([, r]) => r === 'shell.css')) F.push('SHA256SUMS does not list shell.css (a copy older than 2.2.0)')
  for (const [h, r] of want) {
    const f = path.join(copy, r)
    if (!fs.existsSync(f)) F.push(`missing ${r}`)
    else if (sha256(fs.readFileSync(f)) !== h) F.push(`changed ${r}`)
  }
  if (source) {
    const a = fs.readFileSync(path.join(copy, 'SHA256SUMS'), 'utf8'), b = fs.readFileSync(path.join(source, 'SHA256SUMS'), 'utf8')
    if (a !== b) F.push(`behind the package: SHA256SUMS differs from ${source} (sync again)`)
  }
  return F
}

/* Runs in the page. For each part: the first element that is drawn, and the values the eye sees. */
export const PROBE = `async (selectors) => {
  const out = {}
  const first = (sel) => [...document.querySelectorAll(sel)].find((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden' })
  const fam = (v) => v.split(',')[0].replace(/["']/g, '').trim()
  const rgb = (v) => { const m = String(v).match(/rgba?\\(([^)]+)\\)/); if (!m) return v; const p = m[1].split(/[\\s,\\/]+/).filter(Boolean); return p.length > 3 && Number(p[3]) === 0 ? 'transparent' : 'rgb(' + p.slice(0, 3).map((x) => Math.round(Number(x))).join(', ') + ')' }
  const px = (n) => (Math.round(n * 10) / 10) + 'px'
  for (const [part, sel] of Object.entries(selectors)) {
    const e = sel && first(sel)
    if (!e) { out[part] = null; continue }
    const cs = getComputedStyle(e), r = e.getBoundingClientRect(), m = {}
    m['background-color'] = rgb(cs.backgroundColor); m.color = rgb(cs.color)
    m['font-family'] = fam(cs.fontFamily); m['font-size'] = cs.fontSize; m['font-weight'] = cs.fontWeight
    m['letter-spacing'] = cs.letterSpacing === 'normal' ? '0px' : px(parseFloat(cs.letterSpacing))
    m['border-top-left-radius'] = cs.borderTopLeftRadius
    m['border-top-color'] = parseFloat(cs.borderTopWidth) ? rgb(cs.borderTopColor) : 'none'
    m['border-right-color'] = parseFloat(cs.borderRightWidth) ? rgb(cs.borderRightColor) : 'none'
    m['border-bottom-color'] = parseFloat(cs.borderBottomWidth) ? rgb(cs.borderBottomColor) : 'none'
    m['box-shadow-colour'] = cs.boxShadow === 'none' ? 'none' : rgb(cs.boxShadow)
    m.width = px(r.width); m.height = px(r.height); m['min-height'] = px(r.height)
    if (e.tagName === 'IMG') {
      m.src = e.currentSrc || e.src
      try { const b = await (await fetch(m.src, { cache: 'no-store' })).arrayBuffer(); const d = await crypto.subtle.digest('SHA-256', b); m.sha256 = [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, '0')).join('') } catch (err) { m.sha256 = 'not read' }
    }
    out[part] = m
  }
  return out
}`

/** Findings: measured values of one screen in one theme against shell.json. */
export function compare(measured, spec, theme, where = '') {
  const F = []
  for (const [part, want] of Object.entries(spec[theme])) {
    const got = measured[part]
    if (!got) { if (spec.required.includes(part)) F.push({ where, theme, part, prop: '-', want: 'present', got: 'missing' }); continue }
    for (const [prop, v] of Object.entries(want)) if (String(got[prop]) !== String(v)) F.push({ where, theme, part, prop: prop === 'min-height' ? 'height' : prop, want: v, got: got[prop] ?? 'not read' })
  }
  return F
}

/** One row per part and property: approved value and what each theme drew. For the audit table. */
export function table(measured, spec, theme) {
  const rows = []
  for (const [part, want] of Object.entries(spec[theme])) for (const [prop, v] of Object.entries(want)) {
    const got = measured[part] ? String(measured[part][prop] ?? 'not read') : 'missing'
    rows.push({ part, prop: prop === 'min-height' ? 'height' : prop, want: String(v), got, ok: got === String(v) })
  }
  return rows
}

export async function measure({ playwright, spec, urls, selectors = {}, themeKey = 'gl-theme', init = null, cookies = [], wait = null, width = 1440, themes = ['dark', 'light'], height = 900 }) {
  const sel = { ...spec.selectors, ...selectors }
  const browser = await playwright.chromium.launch()
  const results = []
  try {
    for (const theme of themes) {
      const ctx = await browser.newContext({ viewport: { width, height }, colorScheme: theme, reducedMotion: 'reduce' })
      if (cookies.length) await ctx.addCookies(cookies)
      await ctx.addInitScript(([k, t]) => { try { localStorage.setItem(k, t) } catch (e) {} }, [themeKey, theme])
      if (init) await ctx.addInitScript({ content: init })
      for (const url of urls) {
        const page = await ctx.newPage()
        await page.goto(url, { waitUntil: 'load', timeout: 45000 })
        await page.waitForSelector(wait || sel.side || 'body', { timeout: 20000 }).catch(() => {})
        // a headless page draws with its pointer at 0,0, over the rail, which opens under it: move it off once the page is
        // there (a move made before the load is forgotten by some builds) and measure the shell at rest
        await page.mouse.move(width - 40, Math.round(height / 2))
        await page.mouse.move(width - 41, Math.round(height / 2))
        await page.evaluate(() => document.fonts && document.fonts.ready).catch(() => {})
        await page.waitForTimeout(700)
        const drawn = await page.evaluate(() => document.documentElement.dataset.theme || 'dark')
        const m = await page.evaluate(`(${PROBE})(${JSON.stringify(sel)})`)
        // and it opens under the pointer, to the width of the spec (a rail that never opens hides every name)
        let open = null, kb = null
        if (spec.open && sel.side && await page.$(sel.side)) {
          const box = await page.locator(sel.side).first().boundingBox()
          await page.mouse.move((box?.x ?? 0) + 30, Math.round(height / 2))
          await page.waitForTimeout(700)
          open = await page.locator(sel.side).first().boundingBox()
          // the keyboard opens it too: pointer away, focus on its first link as Tab gives it
          await page.mouse.move(width - 40, Math.round(height / 2))
          await page.waitForTimeout(500)
          await page.evaluate((s) => document.querySelector(s)?.querySelector('a[href], button')?.focus({ focusVisible: true }), sel.side)
          await page.waitForTimeout(700)
          kb = await page.locator(sel.side).first().boundingBox()
        }
        results.push({ url, theme, drawn, measured: m, open: open && `${Math.round(open.width)}px`, openKeyboard: kb && `${Math.round(kb.width)}px` })
        await page.close()
      }
      await ctx.close()
    }
  } finally { await browser.close() }
  return results
}

async function main() {
  const args = process.argv.slice(2), cmd = args.shift()
  const many = (k) => { const out = []; for (let i = args.indexOf(`--${k}`); i >= 0; i = args.indexOf(`--${k}`)) { out.push(args[i + 1]); args.splice(i, 2) } return out }
  const one = (k) => many(k)[0] ?? null
  const flag = (k) => { const i = args.indexOf(`--${k}`); if (i < 0) return false; args.splice(i, 1); return true }
  if (cmd === 'copy') {
    const source = one('source'), copy = args[0]
    if (!copy) { console.error('usage: shell-uniform.mjs copy <copy dir> [--source <gully-v2 dir>]'); process.exit(2) }
    const F = checkCopy(copy, source)
    for (const f of F) console.log(`FAIL shell-uniform copy ${f}`)
    console.log(`SHELL-UNIFORM copy: ${F.length ? 'FAIL' : 'PASS'} (${copy}${source ? ', against ' + source : ''})`)
    process.exit(F.length ? 1 : 0)
  }
  if (cmd === 'measure') {
    const specFile = one('spec'), urls = many('url'), selFile = one('selectors'), initFile = one('init'), report = one('report'), audit = flag('audit')
    if (!specFile || !urls.length) { console.error('usage: shell-uniform.mjs measure --spec shell.json --url <url> ...'); process.exit(2) }
    const spec = JSON.parse(fs.readFileSync(specFile, 'utf8'))
    let playwright
    try { const p = process.env.PLAYWRIGHT || 'playwright'; const mod = await import(/^[./]|^[A-Za-z]:/.test(p) ? pathToFileURL(path.resolve(p)).href : p); playwright = mod.chromium ? mod : mod.default } catch (e) { console.error(`shell-uniform: Playwright not found (${e.message}); set PLAYWRIGHT`); process.exit(2) }
    const cookies = many('cookie').map((c) => { const [name, ...v] = c.split('='); return { name, value: v.join('='), url: urls[0] } })
    const results = await measure({ playwright, spec, urls, selectors: selFile ? JSON.parse(fs.readFileSync(selFile, 'utf8')) : {}, themeKey: one('theme-key') || 'gl-theme', init: initFile ? fs.readFileSync(initFile, 'utf8') : null, cookies, wait: one('wait'), width: Number(one('width') || 1440), themes: (one('themes') || 'dark,light').split(',') })
    const F = []
    for (const r of results) {
      if (r.drawn !== r.theme) F.push({ where: r.url, theme: r.theme, part: 'theme', prop: 'data-theme', want: r.theme, got: r.drawn })
      if (spec.open && r.open !== spec.open.width) F.push({ where: r.url, theme: r.theme, part: 'side', prop: 'width when open', want: spec.open.width, got: r.open ?? 'not read' })
      if (spec.open && r.openKeyboard !== spec.open.width) F.push({ where: r.url, theme: r.theme, part: 'side', prop: 'width with keyboard focus', want: spec.open.width, got: r.openKeyboard ?? 'not read' })
      F.push(...compare(r.measured, spec, r.theme, r.url))
      if (audit) { console.log(`\n${r.url} (${r.theme})`); for (const t of table(r.measured, spec, r.theme)) console.log(`${t.ok ? 'ok  ' : 'DIFF'} ${t.part}.${t.prop}: approved ${t.want}, drawn ${t.got}`) }
    }
    if (report) fs.writeFileSync(report, JSON.stringify({ version: spec.version, results, findings: F }, null, 1))
    if (!audit) for (const f of F) console.log(`FAIL shell-uniform ${f.where} ${f.theme} ${f.part}.${f.prop}: approved ${f.want}, drawn ${f.got}`)
    console.log(`SHELL-UNIFORM measure: ${F.length ? 'FAIL' : 'PASS'} (${results.length} screens, ${F.length} differences, shell ${spec.version})`)
    process.exit(F.length && !audit ? 1 : 0)
  }
  console.error('usage: shell-uniform.mjs copy|measure ...'); process.exit(2)
}
if (process.argv[1] && /shell-uniform\.mjs$/.test(process.argv[1])) main()

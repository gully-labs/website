// Text always fits its box (owner 2026-12-23: a visitor, not us, found cut-off button text). Blocking:
//   node --test scripts/test-text-fits.mjs
// The home page and the server-drawn pages at nine window sizes, dark and light: no sideways scroll, no control narrower
// than its text, no text cut by its box. It failed on 2026-12-23 at 360, 390 (the product switch), 1024 (a closed menu made
// the page 51 px wider) and 1280 to 1920 (chart sources and Zayden's price ended in dots).
import './_retired-env.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { launch } from './design/launch.mjs'
import { startNavHarness } from './design/nav-harness.mjs'
import { WIDTHS, textFits } from './design/text-fits.mjs'
import { factRow } from '../server/fact-view.mjs'

const LONGEST = {
  oriden: factRow({ facts: [{ v: '9', l: 'ways to sign in', viz: 'words', data: ['Google', 'Apple', 'X', 'Facebook', 'Telegram', 'Email', 'Wallet', 'Solana', 'Passkey'] }] }),
  routerhouse: factRow({ facts: [{ v: '12', l: 'exchanges connected', viz: 'marks', data: Array.from({ length: 12 }, () => ({ n: 'Uniswap', src: '/venues/routed/uniswap.svg' })) }, { v: '12', l: 'chains' }] }),
  gullycore: factRow({ facts: [{ v: '$999.99M', l: 'volume, 30 d', viz: 'line', data: [1, 3, 2, 5], unit: 'usd' }, { v: '12', l: 'exchanges connected' }] }),
}

test('every text fits at nine window sizes, dark and light', async (t) => {
  let browser
  try { browser = await launch() } catch { return t.skip('Chromium is not installed here (the deploy gate runs it on the box)') }
  const h = await startNavHarness(), faults = []
  try {
    for (const theme of ['dark', 'light']) for (const p of ['/', '/projects', '/downloads', '/explain', '/ai-tools']) {
      const page = await browser.newPage({ reducedMotion: 'reduce' })
      await page.addInitScript((m) => localStorage.setItem('gl-theme', m), theme)
      await page.goto(h.base + p, { waitUntil: 'load' }); await page.waitForTimeout(400)
      // the longest rows a card can show: every way to sign in open, twelve exchanges, money back with a second fact
      if (p === '/') await page.evaluate((rows) => { for (const [id, html] of Object.entries(rows)) document.querySelector(`[data-k="${id}"]`).innerHTML = html }, LONGEST)
      for (const [width, height] of WIDTHS) {
        await page.setViewportSize({ width, height }); await page.waitForTimeout(120)
        for (const f of await page.evaluate(textFits)) faults.push(`${p} ${theme} ${width}: ${f}`)
        // a choice of the product switch that is out of sight cannot be picked: every one is whole in the window
        if (p === '/') for (const n of await page.evaluate(() => [...document.querySelectorAll('[data-pf] button')].filter((e) => { const r = e.getBoundingClientRect(); return r.left < -1 || r.right > innerWidth + 1 }).map((e) => e.textContent.trim()))) faults.push(`${p} ${theme} ${width}: "${n}" of the product switch is out of sight`)
      }
      await page.close()
    }
  } finally { await browser.close(); await h.close() }
  assert.deepEqual(faults, [])
})

test('a counted figure under reduced motion is the real figure, not the 0 it starts from', () => {
  // /about showed "$0.00" value locked and volume to everyone with reduced motion on
  assert.match(fs.readFileSync(new URL('../src/hooks/useCountUp.ts', import.meta.url), 'utf8'), /return prefersReducedMotion\(\) \? target : value/)
})

test('the Ask box never says "try again later" when its writing service is down: it names the place that answers', () => {
  const src = fs.readFileSync(new URL('../src/components/ask/AskPanel.tsx', import.meta.url), 'utf8')
  assert.ok(!/try again later|We're on it/i.test(src))
  assert.equal((src.match(/<DownNotice \/>/g) ?? []).length, 2)
  assert.match(src, /https:\/\/askzayden\.xyz\/chat/)
})

test('light theme: the grey of a thin-pool gap follows the theme (the fixed grey was 2.8:1 on the light page)', () => {
  const src = fs.readFileSync(new URL('../src/lib/tracker.ts', import.meta.url), 'utf8')
  assert.match(src.slice(src.indexOf('export function gapColor')).slice(0, 400), /'thin'\) return 'var\(--color-faint\)'/)
})

test('no page links to kre8.fun/launch: it answers 404 until coin launches open', () => {
  for (const f of ['../src/terminal/catalog.ts', '../server/data/page-content.json']) assert.ok(!/kre8\.fun\/launch|STREET\}\/launch/.test(fs.readFileSync(new URL(f, import.meta.url), 'utf8')), f)
})

test('docs header: no site links or Zayden button beside the logo (the DOCS mark lay under them at 768); the kit header', () => {
  const src = fs.readFileSync(new URL('../src/docs/DocsLayout.tsx', import.meta.url), 'utf8')
  const head = src.match(/<header[\s\S]*?<\/header>/)[0]
  assert.match(head, /gls-top/)
  assert.ok(!/AskLauncher|\/tracker/.test(head))
})

test('tracker: the four figures of the picked stock sit two across until the card has room for "LIQUIDITY" (cut at 768 and 1280)', () => {
  const src = fs.readFileSync(new URL('../src/pages/Tracker.tsx', import.meta.url), 'utf8')
  assert.match(src, /<div className="@container">\s*<dl className="[^"]*\bgrid-cols-2\b[^"]*@min-\[440px\]:grid-cols-4/)
  assert.ok(!/<dl className="[^"]*(?<![:\w-])grid-cols-4/.test(src))
})

test('the deploy gate runs the text-fit check on every gated screen', () => {
  const src = fs.readFileSync(new URL('./design/gl-gate.mjs', import.meta.url), 'utf8')
  assert.match(src, /page\.evaluate\(textFits\)\) findings\.push\(\{ at, rule: 'text-fit'/)
})

test('status: the headline sits under the ring on a phone ("OPERATIONAL" was cut at 390 beside it, found by the gate rule on the branch build)', () => {
  const src = fs.readFileSync(new URL('../src/components/status/StatusBoard.tsx', import.meta.url), 'utf8')
  assert.match(src, /<div className="flex min-w-0 flex-\[1_1_240px\] flex-col gap-2">\s*<span className="[^"]*text-\[32px\]/)
})

test('tracker movers: the card is wide enough for its longest caption ("Robinhood · gap -0.78%" ended in dots at 212 px in the box browser)', () => {
  const src = fs.readFileSync(new URL('../src/components/tracker/TopMovers.tsx', import.meta.url), 'utf8')
  const widths = [...src.matchAll(/w-\[(\d+)px\] (?:flex-col|flex-none)/g)].map((m) => Number(m[1]))
  assert.equal(widths.length, 2, 'the card and its loading placeholder')
  // room for the caption = card - 2 px border - 24 px padding - 30 px logo - 10 px gap; 24 characters at 7 px
  for (const w of widths) assert.ok(w - 66 >= 24 * 7, `${w} px`)
})

// Owner report 2026-12-22, "gullylabs navigation is broken": every menu fits its window, by mouse, keyboard and touch, at
// 1440x860, 1366x768, 1280x720, 768 and 390 (rules in scripts/design/menu-fit.mjs). Red on the site as it was that day.
import './_retired-env.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { menuFit } from './design/menu-fit.mjs'
import { launch } from './design/launch.mjs'
import { startNavHarness } from './design/nav-harness.mjs'

test('every menu fits: nothing cut off, no holes, sign-up in the header and on top of the phone menu', { timeout: 600_000 }, async (t) => {
  let browser
  try { browser = await launch() } catch { return t.skip('no Chromium here (the deploy gate runs it on the box)') }
  const h = await startNavHarness()
  try { for (const home of ['/', '/downloads']) assert.deepEqual(await menuFit(browser, h.base, { home, shots: home === '/' ? process.env.SHOTS : null }), [], home) } finally { await browser.close(); await h.close() }
})

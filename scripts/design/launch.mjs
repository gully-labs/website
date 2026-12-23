// A Chromium for the design checks: the Playwright image on the box, or the installed Chrome on a laptop without one.
// PLAYWRIGHT_MODULE names another copy of playwright(-core).
import { pathToFileURL } from 'node:url'
export async function launch() {
  let pw
  for (const m of [process.env.PLAYWRIGHT_MODULE && pathToFileURL(process.env.PLAYWRIGHT_MODULE).href, 'playwright', 'playwright-core'].filter(Boolean)) { try { pw = await import(m); break } catch { /* the next one */ } }
  if (!pw) throw new Error('playwright is not installed')
  const { chromium } = pw.default?.chromium ? pw.default : pw
  try { return await chromium.launch() } catch { return chromium.launch({ channel: 'chrome' }) }
}

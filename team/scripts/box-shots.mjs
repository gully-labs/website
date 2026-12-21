// Screenshots and home-page text for the listing packs, taken on our own box when the build laptop's network cannot
// open a host (it filters some of our names by TLS). Reads the plan build-listing-packs.mjs --plan prints.
//   docker run --rm --name gullylabs-team-listing-shots --memory 2g --cpus 2 -e PLAYWRIGHT_MODULE=... -v <dir>:/out <playwright image> node /out/box-shots.mjs /out/plan.json /out
// Writes <out>/<product>__screenshot-<w>x<h>[-app|-docs].png and <out>/copy.json. Read-only: it opens public pages.
import fs from 'node:fs'
import path from 'node:path'
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const plan = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))
const out = process.argv[3]
const browser = await chromium.launch()
const copy = {}
for (const p of plan) {
  for (const size of p.sizes) {
    const [w, h] = size.split('x').map(Number)
    for (const [which, url] of Object.entries(p.pages)) {
      if (!url) continue
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: 'dark', deviceScaleFactor: 1 })
      const page = await ctx.newPage()
      try {
        const res = await page.goto(url, { waitUntil: 'networkidle', timeout: 30_000 }).catch(() => page.goto(url, { waitUntil: 'load', timeout: 30_000 }))
        if (!res || res.status() !== 200) throw new Error(`answered ${res?.status()}`)
        await page.waitForTimeout(1500)
        await page.screenshot({ type: 'png', path: path.join(out, `${p.id}__screenshot-${w}x${h}${which === 'home' ? '' : `-${which}`}.png`) })
        if (which === 'home' && !copy[p.id]) copy[p.id] = { at: new Date().toISOString(), url, title: await page.title(), description: await page.evaluate(() => document.querySelector('meta[name="description"]')?.content || document.querySelector('meta[property="og:description"]')?.content || '') }
        console.log('ok', p.id, size, which)
      } catch (e) {
        console.log('FAILED', p.id, size, which, String(e.message).split('\n')[0])
      }
      await ctx.close()
    }
  }
}
fs.writeFileSync(path.join(out, 'copy.json'), JSON.stringify(copy, null, 1))
await browser.close()

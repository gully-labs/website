// Takes the pictures of the Learn guides from the running portal (server/learn.mjs has the words and where to look).
// The portal runs inside this script on made-up data: nobody's name, no real account, and no request leaves the machine.
//   node team/scripts/learn-shots.mjs [--only share] [--check]
//   PLAYWRIGHT_MODULE=<path to playwright or playwright-core>, CHROMIUM_PATH=<browser> when they are not installed here
// Writes team/web/learn/<guide>-<step>-<dark|light>.webp and shots.json (the place of the ring, in per cent).
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createApp } from '../server/app.mjs'
import * as c from '../server/core.mjs'
import { all, one, openDb, run } from '../server/db.mjs'
import { LESSONS } from '../server/learn.mjs'
import { seedCatalog } from '../server/listings.mjs'
import { seed } from './seed-design.mjs'

const mod = process.env.PLAYWRIGHT_MODULE
const { chromium } = await import(mod ? (path.isAbsolute(mod) ? pathToFileURL(mod).href : mod) : 'playwright')
const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : null
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '../web/learn')
const VIEW = { width: 480, height: 360 }
fs.mkdirSync(OUT, { recursive: true })

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'learn-'))
const NAMES = { 'Maya Okafor': 'Team lead', 'Jonas Weber': 'Employee', 'Priya Nair': 'Employee 2', 'Tomas Lind': 'SEO', 'Lena Park': 'Ambassador', 'Diego Ramos': 'Ambassador 2', 'Sam Cole': 'New member' }
;(await seed(dir, Date.now(), NAMES)).close?.()
const db = openDb(path.join(dir, 'team.sqlite'))
const now = Date.now()
seedCatalog(db, now)
const owner = one(db, "select * from members where role = 'owner'")
const fresh = c.invite(db, now - 60_000, owner, { email: 'new@example.com', name: 'New member', role: 'ambassador' })
c.memberForSignIn(db, now - 50_000, { sub: 'learn-new', email: 'new@example.com', emailVerified: true, name: 'New member' })
run(db, 'update members set tour_done_at = ?', now)
run(db, "update members set tg_username = 'your_name' where tg_user_id is not null")
const TOKEN = '1234567890:learn-pictures-only-this-is-not-a-real-token'
// no request leaves: marks, checks and Telegram all get "no answer"
const app = createApp({ TEAM_DEV_LOGIN: '1', DATA_DIR: dir, TEAM_BASE_URL: 'https://team.gullylabs.xyz', TEAM_HASH_SALT: 'learn', TEAM_TG_BOT_TOKEN: TOKEN }, { db, fetchImpl: async () => ({ ok: false, status: 503, headers: { get: () => null }, json: async () => ({}), text: async () => '' }) })
await new Promise((ok) => app.server.listen(0, '127.0.0.1', ok))
const BASE = `http://127.0.0.1:${app.server.address().port}`
const AS = { amb: 'lena@example.com', staff: 'jonas@example.com', linked: 'jonas@example.com', new: 'new@example.com' }

const file = path.join(OUT, 'shots.json')
const shots = only && fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')).shots : {}
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})
const bad = []
const conv = await (await browser.newContext()).newPage()
const webp = async (png) => Buffer.from(await conv.evaluate(async (b64) => {
  const im = new Image()
  im.src = `data:image/png;base64,${b64}`
  await im.decode()
  const cv = document.createElement('canvas')
  cv.width = im.width
  cv.height = im.height
  cv.getContext('2d').drawImage(im, 0, 0)
  return cv.toDataURL('image/webp', 0.82).split(',')[1]
}, png.toString('base64')), 'base64')

for (const theme of ['dark', 'light']) {
  for (const l of LESSONS) {
    if (only && l.id !== only) continue
    for (const [i, s] of l.steps.entries()) {
      const key = `${l.id}-${i + 1}`
      const ctx = await browser.newContext({ viewport: VIEW, deviceScaleFactor: 2, reducedMotion: 'reduce' })
      await ctx.addInitScript((t) => localStorage.setItem('team-theme', t), theme)
      const page = await ctx.newPage()
      try {
        if (s.as) await page.goto(`${BASE}/auth/dev?as=${encodeURIComponent(AS[s.as])}`)
        await page.goto(BASE + s.path, { waitUntil: 'load' })
        if (s.as && s.path !== '/tg') await page.waitForSelector('main h1', { timeout: 15_000 })
        await page.waitForFunction(() => !document.querySelector('.skel'))
        await page.waitForTimeout(500)
        if (s.click) await page.locator(s.click).first().click()
        if (s.take === 'post') await page.locator('main .item.take', { hasText: /post|answer/i }).first().locator('[data-task]').click()
        if (s.click || s.take) await page.waitForSelector('dialog[open]')
        if (s.step) await page.locator(`dialog [data-kgo="${s.step}"]`).click()
        if (s.type) {
          await page.fill(s.type[0], s.type[1])
          await page.locator('.cmp button[type=submit]').click()
        }
        await page.waitForTimeout(400)
        const el = page.locator(s.at).first()
        // the part it talks about in the middle, clear of the bars at the top and bottom
        await el.evaluate((e) => {
          document.activeElement?.blur()
          const fits = e.getBoundingClientRect().height < innerHeight * 0.6
          e.scrollIntoView({ block: fits ? 'center' : 'start', behavior: 'instant' })
          if (!fits) scrollBy({ top: -72, behavior: 'instant' })
        })
        await page.waitForTimeout(250)
        const b = await el.boundingBox()
        if (!b) throw new Error('not on screen')
        const x0 = Math.max(2, b.x - 4)
        const y0 = Math.max(2, b.y - 4)
        const x1 = Math.min(VIEW.width - 2, b.x + b.width + 4)
        const bar = (await page.locator('dialog[open]').count()) ? null : await page.locator('.gls-ptabs').boundingBox().catch(() => null)
        const y1 = Math.min((bar?.y ?? VIEW.height) - 4, b.y + b.height + 4)
        if (x1 - x0 < 12 || y1 - y0 < 12) throw new Error('out of the picture')
        const box = [x0 / VIEW.width, y0 / VIEW.height, (x1 - x0) / VIEW.width, (y1 - y0) / VIEW.height].map((v) => Math.round(v * 1000) / 10)
        if (theme === 'dark') shots[key] = { w: VIEW.width * 2, h: VIEW.height * 2, box }
        else if (box.some((v, k) => Math.abs(v - shots[key].box[k]) > 1.5)) throw new Error(`the ring sits elsewhere in light: ${box} and ${shots[key].box}`)
        fs.writeFileSync(path.join(OUT, `${key}-${theme}.webp`), await webp(await page.screenshot({ type: 'png' })))
      } catch (e) {
        bad.push(`${key} ${theme}: ${e.message.split('\n')[0]}`)
      }
      await ctx.close()
    }
  }
}
await browser.close()
fs.writeFileSync(file, `${JSON.stringify({ about: 'Written by team/scripts/learn-shots.mjs. box = left, top, width, height of the ring in per cent of the picture.', shots }, null, 1)}\n`)
app.server.close()
app.chat?.stop?.()
for (const x of bad) console.error('  ' + x)
console.log(`${Object.keys(shots).length} steps, ${bad.length} problems`)
process.exit(bad.length ? 1 : 0)

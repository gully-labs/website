// Builds the bot's animations (team/data/tg-clips/*.mp4) from the portal's own screens: element pictures of a seeded
// local portal, set on a plain kit stage and moved with a tap marker. Sample rows carry the word "Example".
// The greeting's clip (home) has no sample rows (owner 2026-12-29): it shows the official marks of the products people work on.
// --only home builds that one alone.
//   node team/scripts/build-tg-clips.mjs --base http://127.0.0.1:8787 --out team/data/tg-clips   (needs ffmpeg, Playwright)
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const arg = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d)
const BASE = arg('--base'), OUT = arg('--out', 'team/data/tg-clips')
fs.mkdirSync(OUT, { recursive: true })
const W = 640, H = 300, FPS = 25, SEC = 4
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: 'dark' })
await ctx.addInitScript(() => localStorage.setItem('team-theme', 'dark'))
const p = await ctx.newPage()
const at = async (path, sel) => {
  await p.goto(BASE + path)
  await p.waitForLoadState('networkidle').catch(() => {})
  await p.waitForTimeout(1200)
  const e = p.locator(sel).first()
  await e.waitFor({ timeout: 15_000 })
  return e
}
// a picture of one element, and where the thing to tap sits in it
const grab = async (e, tap) => {
  await e.scrollIntoViewIfNeeded()
  await p.addStyleTag({ content: '.gls-tabs,.gls-top,.gls-tabbar,header,nav{visibility:hidden!important}' })
  await p.waitForTimeout(300)
  const b = await e.boundingBox()
  const t = tap ? await e.locator(tap).first().boundingBox() : null
  const png = await e.screenshot({ animations: 'disabled' })
  return { src: `data:image/png;base64,${png.toString('base64')}`, w: b.width, h: b.height, tap: t ? [t.x - b.x + t.width / 2, t.y - b.y + t.height / 2] : null }
}
const shots = {}
shots['tutorial-1'] = await grab(await at('/tg', '#tg [data-signin-options]'), '[data-signin-option=gullyid]')
await p.goto(`${BASE}/auth/dev?as=diego@example.com`)
const me = await (await p.request.get(`${BASE}/api/me`)).json()
await p.request.post(`${BASE}/api/me/onboarding`, { data: { tour: true }, headers: { 'x-csrf': me.csrf } }) // no first-visit tour over the pictures
shots['tutorial-2'] = await grab(await at('/', '.next'), '.btn[data-take], .btn.pri')
{
  await p.goto(`${BASE}/`)
  await p.waitForTimeout(1200)
  const id = (await (await p.request.get(`${BASE}/api/tasks?scope=open`)).json())
  const t = (id.tasks ?? id).find((x) => x.template === 'team_task' || x.routine) ?? (id.tasks ?? id)[0]
  await p.request.post(`${BASE}/api/tasks/${t.id}/assign`, { data: { assigneeId: me.member?.id ?? me.id }, headers: { 'x-csrf': me.csrf } })
  const dlg = await at(`/tasks/${t.id}`, 'dialog[open]')
  shots['tutorial-3'] = await grab(dlg.locator('.tosend').first(), 'input, textarea')
}
shots['tutorial-4'] = await grab(await at('/me', '#wallet'), '.chip') // the signed payout wallet: no amount is ever shown as an example

// one tile per product of the registry; two products with the same mark are one tile
const marks = [...new Map(me.products.filter((x) => x.id !== 'gullylabs').map((x) => [x.mark, x])).values()].slice(0, 12)
const wall = marks.map((x) => `<span class="mk"><img src="${x.mark}" alt=""></span>`).join('')
const ONLY = arg('--only')
const T = {
  home: ['Gully Labs team', 'Small jobs on real products, checked by people.', false],
  'tutorial-1': ['Link your account', 'Sign in once with Oriden.', false],
  'tutorial-2': ['Take a task', 'Read it, then press Take it.', true],
  'tutorial-3': ['Send proof', 'A person checks it.', true],
  'tutorial-4': ['Get paid on Monday', 'USDC on Base, to your own wallet.', true],
}
const stage = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 2 })
for (const [name, [title, line, example]] of Object.entries(T)) {
  if (ONLY && ONLY !== name) continue
  const home = name === 'home'
  const s = home ? { w: 316, h: H - 40, src: '', tap: null } : shots[name]
  const inset = name === 'tutorial-1' || name === 'tutorial-3' ? 16 : 0
  const cw = 316 - inset * 2, k = cw / s.w, h = s.h * k, view = H - 40
  const tapY = s.tap ? s.tap[1] * k : h / 2
  const pan = Math.max(0, Math.min(h - view, tapY - view / 2))
  await stage.goto(BASE + '/signin')
  await stage.setContent(`<!doctype html><base href="${BASE}/"><html data-theme="dark"><link rel="stylesheet" href="/gully-shell/tokens.css"><link rel="stylesheet" href="/app.css"><style>
  body{margin:0;background:#06080D;color:#fff;overflow:hidden;width:${W}px;height:${H}px;display:block}
  .l{position:absolute;left:28px;top:0;bottom:0;width:236px;display:grid;align-content:center;gap:10px}
  .l img{height:26px;width:auto;justify-self:start;margin-bottom:8px}.l b{font-size:25px;line-height:1.18;letter-spacing:-.02em}.l span{color:#A9B4C6;font-size:16px;line-height:1.35}
  .r{position:absolute;right:24px;top:20px;width:316px;height:${view}px;overflow:hidden;border-radius:12px;border:1px solid #232B3A;background:#0B0F17}
  .r img{position:absolute;left:${inset}px;width:${cw}px;top:0}.tap{position:absolute;width:34px;height:34px;margin:-17px;border-radius:50%;border:2.5px solid #fff;background:rgba(255,255,255,.18);opacity:0}
  .wall{position:absolute;inset:0;display:grid;grid-template-columns:repeat(4,1fr);gap:10px;padding:16px;align-content:center}.mk{display:grid;place-items:center;height:64px;border-radius:12px;background:#11151E;border:1px solid #232B3A}.r .mk img{position:static;width:34px;height:34px;object-fit:contain}
  .ex{position:absolute;right:32px;bottom:28px;font-size:12px;padding:3px 8px;border-radius:6px;background:#06080D;border:1px solid #232B3A;color:#A9B4C6}</style>
  <div class="l"><img src="/brand/marks/labs-logotype-reversed.svg"><b>${title}</b><span>${line}</span></div>
  <div class="r">${home ? `<div class="wall">${wall}</div><img id="s" alt="" hidden><i class="tap" id="t" hidden></i>` : `<img id="s" src="${s.src}"><i class="tap" id="t"></i>`}</div>${example ? '<span class="ex">Example</span>' : ''}`)
  await stage.waitForLoadState('networkidle').catch(() => {})
  await stage.evaluate(() => document.fonts.ready)
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clip-'))
  const N = FPS * SEC
  for (let i = 0; i < N; i++) {
    await stage.evaluate(([f, pan, view, h, cw, tx, ty]) => {
      const ease = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x))
      const go = ease((f - 0.15) / 0.3) * (1 - ease((f - 0.88) / 0.12))
      const y0 = h < view ? (view - h) / 2 : 0
      const y = y0 - pan * go
      document.getElementById('s').style.top = `${y}px`
      const t = document.getElementById('t'), a = ease((f - 0.42) / 0.1) * (1 - ease((f - 0.74) / 0.1)), press = f > 0.56 && f < 0.64 ? 0.72 : 1
      t.style.left = `${tx + (1 - ease((f - 0.42) / 0.12)) * 60}px`
      t.style.top = `${ty + y + (1 - ease((f - 0.42) / 0.12)) * 40}px`
      t.style.opacity = a
      t.style.transform = `scale(${press})`
      // the wall: one product after the other steps forward, and the loop closes where it began
      const mk = [...document.querySelectorAll('.mk')]
      mk.forEach((m, i) => {
        const d = Math.abs(((f * mk.length - i + mk.length * 1.5) % mk.length) - mk.length / 2)
        const on = ease(1 - d / 1.4)
        m.style.borderColor = on > 0.02 ? `color-mix(in srgb, #6F8DDF ${Math.round(on * 100)}%, #232B3A)` : ''
        m.firstElementChild.style.transform = `scale(${1 + on * 0.22})`
      })
    }, [i / N, pan, view, h, cw, inset + (s.tap ? s.tap[0] * k : cw / 2), s.tap ? tapY : Math.min(h, view) / 2])
    await stage.screenshot({ path: path.join(dir, `${String(i).padStart(4, '0')}.png`) })
  }
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', path.join(dir, '%04d.png'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '24', '-preset', 'slow', '-movflags', '+faststart', '-an', path.join(OUT, `${name}.mp4`)])
  fs.rmSync(dir, { recursive: true, force: true })
  console.log(name, fs.statSync(path.join(OUT, `${name}.mp4`)).size)
}
await browser.close()

// Messages journey for the team portal (blocking in deploy-team.sh), in the Playwright CI image against a candidate
// seeded by scripts/seed-design.mjs. Two people in two browsers: Maya at 1440 (dark), Jonas on a phone at 390 (light).
//   write, see it live, unread clears; answer, edit, delete; name someone from the keyboard; recovery words are refused;
//   text is never HTML; a dropped connection loses and doubles nothing; the same without a stream (polling);
//   an announcement on Today until read; a comment on a task; Jonas away: exactly one Telegram alert, without the words;
//   a removed member's open page is signed out at once; the composer stays above the tabs and above the phone keyboard;
//   a Telegram button opens its page through /tg. No page errors, failed requests or sideways scroll on any step.
//   node chat-journey.mjs --base http://host:port --out /out
import fs from 'node:fs'
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const arg = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d)
const BASE = arg('--base')
const OUT = arg('--out', '/out')
fs.mkdirSync(OUT, { recursive: true })
const fails = []
let step = 'start'
const bad = (m) => fails.push(`${step}: ${m}`)
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})
async function person(email, name, { width, height, theme, phone }) {
  const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: !!phone, isMobile: !!phone })
  await ctx.addInitScript((t) => localStorage.setItem('team-theme', t), theme)
  const page = await ctx.newPage()
  page.on('load', () => page.mouse.move((page.viewportSize()?.width ?? 1440) - 4, 300).catch(() => {})) // off the icon rail: a page draws with its pointer at 0,0, over it
  const p = { ctx, page, name, quiet: false }
  page.on('pageerror', (e) => bad(`${name}: page error ${e.message}`))
  page.on('console', (m) => m.type() === 'error' && !p.quiet && bad(`${name}: console ${m.text()}`))
  page.on('requestfailed', (r) => !p.quiet && bad(`${name}: request failed ${r.url()} ${r.failure()?.errorText}`))
  page.on('response', (r) => r.status() >= 500 && bad(`${name}: ${r.status()} ${r.url()}`))
  await page.goto(`${BASE}/auth/dev?as=${encodeURIComponent(email)}&to=/terms`)
  await page.waitForSelector('main h1')
  const me = await (await page.request.get(`${BASE}/api/me`)).json()
  p.id = me.member.id
  p.post = (path, data) => page.request.post(BASE + path, { data, headers: { 'x-csrf': me.csrf } })
  p.get = async (path) => (await page.request.get(BASE + path)).json()
  await p.post('/api/me/onboarding', { tour: true })
  p.open = async (path) => {
    await page.goto(BASE + path, { waitUntil: 'load' })
    await page.waitForFunction(() => document.querySelector('main h1') && !document.querySelector('.skel'))
  }
  p.shot = (n) => page.screenshot({ path: `${OUT}/chat-${n}.jpg`, type: 'jpeg', quality: 75 })
  p.sideways = async () => {
    const w = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    if (w > 1) bad(`${name}: sideways scroll ${w}px`)
  }
  p.type = async (text) => {
    await page.fill('[data-cmp] textarea', text)
    await page.waitForTimeout(350)
  }
  p.say = async (text) => {
    await p.type(text)
    await page.click('[data-send]')
  }
  p.sees = (text, ms = 6000) => page.locator('.cv .mt', { hasText: text }).last().waitFor({ timeout: ms }).then(() => true, () => (bad(`${name} does not see "${text}"`), false))
  p.times = (text) => page.locator('.cv .mt', { hasText: text }).count()
  return p
}
const streaming = (p) => p.page.waitForTimeout(3200) // the stream opens 2.5 s after the page

try {
  const maya = await person('maya@example.com', 'Maya', { width: 1440, height: 900, theme: 'dark' })
  const jonas = await person('jonas@example.com', 'Jonas', { width: 390, height: 844, theme: 'light', phone: true })

  step = 'open a conversation'
  await maya.open('/messages')
  await maya.page.locator('[data-dm]', { hasText: 'Jonas' }).click()
  await maya.page.waitForSelector('.cv textarea')
  const room = new URL(maya.page.url()).pathname
  await maya.say('Morning Jonas')
  await maya.sees('Morning Jonas')

  step = 'live, with the unread mark'
  await jonas.open('/')
  await streaming(jonas)
  if (!(await jonas.page.locator('.chatlink .cnt').count())) bad('Jonas has no unread mark in the top bar')
  await maya.say('Are you free at ten?')
  await jonas.page.locator('.gls-toast', { hasText: 'Are you free at ten?' }).waitFor({ timeout: 6000 }).catch(() => bad('no notice on another page'))
  const before = (await jonas.get('/api/chat')).rooms.find((r) => `/messages/${r.id}` === room)
  if (before?.unread !== 2) bad(`unread is ${before?.unread}, expected 2`)
  await jonas.open(room)
  await jonas.sees('Are you free at ten?')
  if (!(await jonas.page.locator('.day.new').count())) bad('no line where the new messages start')
  await jonas.shot('phone-conversation')
  await jonas.page.waitForTimeout(1200)
  if ((await jonas.get('/api/chat')).rooms.find((r) => `/messages/${r.id}` === room).unread !== 0) bad('unread did not clear after reading')
  await streaming(jonas)
  await maya.say('No rush')
  if (await jonas.sees('No rush')) {
    const said = await jonas.page.textContent('[data-said]')
    if (said !== 'Maya Okafor: No rush') bad(`a screen reader is not told (${said})`)
  }
  await jonas.say('Ten works')
  await maya.sees('Ten works')
  await jonas.sideways()

  step = 'phone composer'
  const fit = () => jonas.page.evaluate(() => {
    const c = document.querySelector('.cmp').getBoundingClientRect()
    const t = document.querySelector('.gls-ptabs')
    const tb = t && getComputedStyle(t).display !== 'none' ? t.getBoundingClientRect().top : innerHeight
    return { bottom: Math.round(c.bottom), top: Math.round(c.top), tabs: Math.round(tb), h: innerHeight }
  })
  await jonas.page.evaluate(() => document.activeElement.blur())
  let f = await fit()
  if (f.bottom > f.tabs + 1 || f.top < 0) bad(`the composer is under the tabs (${JSON.stringify(f)})`)
  await jonas.page.focus('.cv textarea')
  await jonas.page.setViewportSize({ width: 390, height: 470 }) // the keyboard open: the page is that much shorter
  await jonas.page.waitForTimeout(400)
  f = await fit()
  if (f.bottom > f.h + 1 || f.tabs !== f.h) bad(`the keyboard covers the composer (${JSON.stringify(f)})`)
  await jonas.shot('phone-keyboard')
  await jonas.page.setViewportSize({ width: 390, height: 844 })
  await jonas.page.evaluate(() => document.activeElement.blur())

  step = 'answer, edit, delete'
  const act = async (p, text, which) => {
    const row = p.page.locator('.msg', { hasText: text }).last()
    await row.hover()
    await row.locator('[data-mo]').click()
    await row.locator(`[data-act=${which}]`).click()
    return row
  }
  await act(maya, 'Ten works', 'reply')
  await maya.say('Good, see you there')
  await jonas.sees('Good, see you there')
  if (!(await jonas.page.locator('.msg', { hasText: 'see you there' }).last().locator('.q', { hasText: 'Ten works' }).count())) bad('the answer does not show what it answers')
  await act(maya, 'No rush', 'edit')
  await maya.say('No hurry')
  await jonas.sees('No hurry')
  if (!/\(edited\)/.test(await jonas.page.locator('.mt', { hasText: 'No hurry' }).textContent())) bad('an edit is not marked')
  const row = await act(maya, 'Morning Jonas', 'delete')
  await row.locator('[data-act=delete]').click()
  await jonas.page.locator('.mt.gone').waitFor({ timeout: 6000 }).catch(() => bad('a deleted message is not marked'))
  if (await jonas.times('Morning Jonas')) bad('a deleted message is still on screen')
  if (await jonas.page.locator('.msg', { hasText: 'No hurry' }).locator('[data-mo]').count()) {
    await jonas.page.locator('.msg', { hasText: 'No hurry' }).locator('[data-mo]').click()
    if (await jonas.page.locator('[data-act=edit], [data-act=delete]').count()) bad('Jonas is offered to change a message that is not his')
  }

  step = 'plain text only'
  await maya.say('<img src=x onerror="document.title=1"> https://gullylabs.xyz')
  await jonas.sees('<img src=x')
  if (await jonas.page.locator('.cv .mt img').count()) bad('a message became HTML')
  const href = await jonas.page.locator('.cv .mt a').last().getAttribute('href')
  if (href !== 'https://gullylabs.xyz/') bad(`the link is ${href}`)

  step = 'recovery words'
  maya.quiet = true // the refusal by the server is an expected 422
  const words = 'abandon ability able about above absent absorb abstract absurd abuse access accident'
  await maya.type(words)
  await maya.page.locator('[data-warn]:not([hidden])').waitFor({ timeout: 5000 }).catch(() => bad('no warning in the composer'))
  if (!(await maya.page.isDisabled('[data-send]'))) bad('Send still works with recovery words in the box')
  await maya.shot('refused')
  const r = await maya.post(`/api/chat${room.replace('/messages', '/rooms')}/send`, { text: words, nonce: 'journey-nonce-1' })
  if (r.status() !== 422) bad(`the server took recovery words (${r.status()})`)
  await maya.type('')
  if (await maya.page.isDisabled('[data-send]')) bad('Send stays off after the words are gone')
  maya.quiet = false

  step = 'name someone in the Team room'
  await maya.open('/messages/1')
  await streaming(maya)
  await maya.page.locator('.cv textarea').pressSequentially('Thanks @jon')
  await maya.page.locator('[data-ats]:not([hidden]) li', { hasText: 'Jonas' }).waitFor({ timeout: 3000 }).catch(() => bad('no list of people after @'))
  await maya.shot('mention')
  await maya.page.keyboard.press('Enter')
  await maya.page.keyboard.type('for the list')
  await maya.page.keyboard.press('Enter')
  await maya.sees('for the list')
  await jonas.open('/messages/1')
  await jonas.sees('for the list')
  if (!(await jonas.page.locator('.at.you', { hasText: '@Jonas Weber' }).count())) bad('his name is not marked for Jonas')
  await streaming(jonas)

  step = 'connection lost and back'
  jonas.quiet = true
  await jonas.ctx.setOffline(true)
  await maya.say('While you were away 1')
  await maya.say('While you were away 2')
  await jonas.page.waitForTimeout(1500)
  await jonas.ctx.setOffline(false)
  await jonas.sees('While you were away 2', 70_000)
  for (const n of [1, 2]) if ((await jonas.times(`While you were away ${n}`)) !== 1) bad(`message ${n} is there ${await jonas.times(`While you were away ${n}`)} times`)

  step = 'without a stream'
  await jonas.page.route('**/api/chat/stream*', (x) => x.abort())
  await jonas.open('/messages/1')
  await streaming(jonas)
  await maya.say('Over the slow way')
  await jonas.sees('Over the slow way', 25_000)
  if ((await jonas.times('Over the slow way')) !== 1) bad('doubled by polling')
  await jonas.page.unroute('**/api/chat/stream*')
  jonas.quiet = false

  step = 'announcement'
  await maya.open('/announcements')
  await maya.page.click('[data-writenews]')
  await maya.page.fill('#nw [name=title]', 'Office closed on Friday')
  await maya.page.fill('#nw [name=text]', 'Back on Monday.')
  await maya.page.click('[data-do=news]')
  await maya.page.locator('.news', { hasText: 'Office closed on Friday' }).waitFor({ timeout: 6000 })
  await jonas.open('/')
  await jonas.page.locator('[data-homenews]', { hasText: 'Office closed on Friday' }).waitFor({ timeout: 6000 }).catch(() => bad('not at the top of Today'))
  await jonas.shot('phone-today-news')
  await jonas.sideways()
  await jonas.page.locator('[data-homenews] [data-gotit]').click()
  await jonas.page.waitForTimeout(600)
  if (await jonas.page.locator('[data-homenews]', { hasText: 'Office closed on Friday' }).count()) bad('still on Today after Got it')
  await maya.open('/announcements')
  const rd = maya.page.locator('.news', { hasText: 'Office closed on Friday' })
  if (!/Read by 1 of/.test(await rd.locator('summary').textContent())) bad('the writer does not see who has read it')
  await rd.locator('summary').click()
  await maya.shot('announcement-readers')
  if (await jonas.get('/api/announcements').then((d) => d.list.some((a) => a.readers))) bad('someone other than the writer sees who has read it')

  step = 'comment on a task'
  const task = (await jonas.get('/api/tasks')).find((t) => t.status === 'open')
  await maya.open(`/tasks/${task.id}`)
  const dlg = maya.page.locator('dialog[open]')
  await dlg.locator('[data-cmp] textarea').waitFor({ timeout: 8000 })
  await dlg.locator('[data-cmp] textarea').fill('Use the short text for this one')
  await maya.page.waitForTimeout(350)
  await dlg.locator('[data-send]').click()
  await dlg.locator('.mt', { hasText: 'Use the short text' }).waitFor({ timeout: 6000 })
  await maya.shot('task-comment')
  await jonas.open('/messages')
  await jonas.page.locator('.rm', { hasText: task.title }).first().click()
  await jonas.page.locator('dialog[open] .mt', { hasText: 'Use the short text' }).waitFor({ timeout: 8000 }).catch(() => bad('Jonas does not find the comment from Messages'))
  await jonas.shot('phone-task-comment')
  await jonas.sideways()

  step = 'opened from Telegram'
  await jonas.open('/terms')
  await jonas.page.goto(`${BASE}/tg?to=${encodeURIComponent(room)}`)
  await jonas.page.waitForURL(`${BASE}${room}`, { timeout: 8000 }).catch(() => bad(`/tg did not open ${room}`))
  await jonas.page.waitForSelector('.cv textarea', { timeout: 8000 }).catch(() => bad('no conversation after /tg'))
  await jonas.page.goto(`${BASE}/tg?to=${encodeURIComponent('https://example.com/')}`)
  await jonas.page.waitForTimeout(800)
  if (!jonas.page.url().startsWith(BASE)) bad('/tg left the portal')

  step = 'away: one Telegram alert'
  const alerts = async () => (await jonas.get('/api/tg')).recent.filter((a) => a.kind === 'chat_dm')
  await jonas.page.close()
  const had = (await alerts()).length
  await maya.open(room)
  await maya.say('Still here a moment ago')
  await maya.sees('Still here a moment ago')
  if ((await alerts()).length !== had) bad('a Telegram alert although he was active in the app')
  await maya.page.waitForTimeout(125_000)
  await maya.say('Are you still around?')
  await maya.say('Call me when you are back')
  await maya.sees('Call me when you are back')
  const now = await alerts()
  if (now.length !== had + 1) bad(`${now.length - had} Telegram alerts for two messages, expected 1`)
  if (now[0]?.text !== 'Maya Okafor sent you a message.' || now[0]?.link !== room) bad(`the alert says ${JSON.stringify(now[0])}`)
  if (!/Last seen/.test(await maya.page.locator('.cv-h .s').textContent())) bad('no "Last seen" for someone away')

  step = 'removed while the page is open'
  const diego = await person('diego@example.com', 'Diego', { width: 1024, height: 768, theme: 'dark' })
  const owner = await person('owner@gullylabs.xyz', 'Owner', { width: 1440, height: 900, theme: 'dark' })
  await diego.open('/messages/1')
  await streaming(diego)
  diego.quiet = true
  const gone = await owner.post(`/api/people/${diego.id}/remove`, {})
  if (!gone.ok()) bad(`remove answered ${gone.status()}`)
  await diego.page.waitForURL(/\/signin/, { timeout: 8000 }).catch(() => bad('his open page was not signed out'))
  if ((await diego.page.request.get(`${BASE}/api/chat/rooms/1`)).status() !== 401) bad('he can still read')
  if ((await owner.page.request.get(`${BASE}/api/chat${room.replace('/messages', '/rooms')}`)).status() !== 404) bad('the owner can open a conversation of two other people')
} catch (e) {
  bad(e.message.split('\n')[0])
  for (const [i, c] of browser.contexts().entries()) for (const p of c.pages()) await p.screenshot({ path: `${OUT}/chat-error-${i}.jpg`, type: 'jpeg' }).catch(() => {})
}
await browser.close()
const uniq = [...new Set(fails)]
if (uniq.length) {
  console.log(uniq.slice(0, 60).join('\n'))
  console.log(`chat journey: ${uniq.length} problems`)
  process.exit(1)
}
console.log('chat journey: two people, 390 and 1440, 0 problems')

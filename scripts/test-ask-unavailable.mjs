// /ask while its writing service is down: the page says so first, promises nothing, and points to the place that answers.
// (Coordinator 2026-12-25: the greeting still said "I answer ..." above a notice that it could not.)
//   npm run build && node scripts/test-ask-unavailable.mjs
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { THEME_BOOT } from '../server/gl-tokens.mjs'

const DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist')
if (!fs.existsSync(path.join(DIST, 'index.html'))) { console.error('dist/ is missing: run npm run build first'); process.exit(1) }
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.json': 'application/json', '.html': 'text/html; charset=utf-8' }
let provider = 'ok'
const asked = [] // what reached this site's own server
const server = http.createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  if (p === '/api/ask' && req.method === 'POST') {
    let b = ''
    req.on('data', (c) => (b += c))
    req.on('end', () => {
      asked.push(JSON.parse(b))
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ id: 'a_1', answer: 'These are the closest passages from our docs, not a written answer:\n\n[1] Alerts: PASSAGE', citations: [{ n: 1, title: 'Alerts', url: 'https://docs.gullylabs.xyz/plans-alerts', source: 'Docs' }], live: [], cards: [], actions: [], usedTools: [], model: null, degraded: 'docs' }))
    })
    return
  }
  if (p.startsWith('/api/')) { res.writeHead(503, { 'Content-Type': 'application/json' }); return res.end('{"error":"test"}') }
  let f = path.join(DIST, path.normalize(p))
  if (!f.startsWith(DIST) || !fs.existsSync(f) || !fs.statSync(f).isFile()) f = path.join(DIST, 'index.html')
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] ?? 'application/octet-stream' })
  // the real server puts the theme script in the head
  res.end(f.endsWith('index.html') ? fs.readFileSync(f, 'utf8').replace('<head>', `<head><script>${THEME_BOOT}</script>`) : fs.readFileSync(f))
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const base = `http://127.0.0.1:${server.address().port}`
const browser = await chromium.launch()
/** Zayden's service, played here: `reply` answers /v1/ask. Returns what the browser sent it. */
async function service(page, reply) {
  const sent = []
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }
  await page.route('https://api.askzayden.xyz/**', async (route) => {
    const u = new URL(route.request().url())
    if (u.pathname === '/v1/status') return provider === 'gone' ? route.abort() : route.fulfill({ headers: cors, json: { state: provider === 'ok' ? 'up' : 'down', ask: { ready: true, chunks: 1671, builtAt: '2026-12-24T14:57:31.841Z' }, free: { noAccountTotal: 3, accountPerDay: 20 } } })
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    sent.push({ body: route.request().postDataJSON(), headers: route.request().headers() })
    return reply(route, cors)
  })
  return sent
}
let failed = 0
const check = (name, ok, note = '') => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !note ? '' : `: ${note}`}`) }
const shots = process.env.SHOTS
if (shots) fs.mkdirSync(shots, { recursive: true })
try {
  for (const [width, height] of [[390, 844], [768, 1024], [1440, 900], [1920, 1080]]) for (const theme of ['dark', 'light']) {
    provider = 'unavailable'
    const page = await browser.newPage({ viewport: { width, height }, colorScheme: theme, reducedMotion: 'reduce' })
    await page.addInitScript((t) => localStorage.setItem('gl-theme', t), theme)
    await service(page, (r) => r.abort())
    await page.goto(`${base}/ask`)
    const note = page.getByTestId('ask-unavailable')
    await note.first().waitFor({ timeout: 15000 })
    const at = `${width} ${theme}`
    const text = (await note.first().innerText()).replace(/\s+/g, ' ')
    check(`${at}: says plainly that it cannot answer`, /cannot answer/i.test(text), text)
    check(`${at}: links to the chat that answers`, (await note.first().locator('a[href="https://askzayden.xyz/chat"]').count()) === 1)
    check(`${at}: says it once`, (await note.count()) === 1, `${await note.count()} notices`)
    check(`${at}: no greeting that promises answers`, (await page.getByText('I answer from our public docs').count()) === 0)
    const [n, s, box] = [await note.first().boundingBox(), await page.getByRole('group', { name: /./ }).first().boundingBox(), await page.locator('textarea').first().boundingBox()]
    check(`${at}: the notice stands above the suggestions and the box`, n && s && box && n.y < s.y && n.y < box.y, JSON.stringify({ n: n?.y, s: s?.y, box: box?.y }))
    check(`${at}: the notice is on the first screen`, n && n.y + n.height <= height, `${n && Math.round(n.y + n.height)} of ${height}`)
    // Zayden's own block is dark in both themes (its kit); the site header follows the visitor's choice.
    const ink = await page.locator('header button, header a').last().evaluate((e) => getComputedStyle(e.closest('header')).color.match(/\d+/g).slice(0, 3).reduce((x, y) => x + Number(y), 0) / 3)
    check(`${at}: the site header is drawn in the ${theme} theme`, theme === 'dark' ? ink > 128 : ink < 128, `text brightness ${Math.round(ink)}`)
    if (shots) await page.screenshot({ path: path.join(shots, `ask-down-${width}-${theme}.png`) })
    await page.close()
  }
  // The service cannot be reached at all (no reply to its status): "not connected", at phone and desktop, dark and light.
  for (const [width, height] of [[390, 844], [1440, 900]]) for (const theme of ['dark', 'light']) {
    provider = 'gone'
    const pg = await browser.newPage({ viewport: { width, height }, colorScheme: theme, reducedMotion: 'reduce' })
    await pg.addInitScript((t) => localStorage.setItem('gl-theme', t), theme)
    await service(pg, (r) => r.abort())
    await pg.goto(`${base}/ask`)
    const note = pg.getByTestId('ask-unavailable')
    await note.first().waitFor({ timeout: 15000 })
    const text = (await note.first().innerText()).replace(/\s+/g, ' ')
    check(`${width} ${theme}: unreachable service says "not connected", once, with the link`, /not connected/i.test(text) && (await note.count()) === 1 && (await note.first().locator('a[href="https://askzayden.xyz/chat"]').count()) === 1, text)
    check(`${width} ${theme}: unreachable service: no greeting that promises answers, the box still works`, (await pg.getByText('I answer from our public docs').count()) === 0 && (await pg.locator('textarea').isEnabled()))
    if (shots) await pg.screenshot({ path: path.join(shots, `ask-offline-${width}-${theme}.png`) })
    await pg.close()
  }
  provider = 'ok'
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  await service(page, (r) => r.abort())
  await page.goto(`${base}/ask`)
  await page.getByText('I answer from our public docs').waitFor({ timeout: 15000 })
  check('when the service answers: the greeting is back and there is no notice', (await page.getByTestId('ask-unavailable').count()) === 0)
  await page.close()

  // One question, each way the service can reply.
  const ask = async (name, reply, q = 'How do gap alerts work?') => {
    asked.length = 0
    const pg = await browser.newPage({ viewport: { width: 390, height: 844 } })
    const sent = await service(pg, reply)
    await pg.goto(`${base}/ask`)
    await pg.getByText('I answer from our public docs').waitFor({ timeout: 15000 })
    await pg.locator('textarea').fill(q)
    await pg.getByRole('button', { name: 'Ask', exact: true }).click()
    const art = pg.locator('article').last()
    await art.locator('text=/WRITTEN|PASSAGE|private key or recovery/').first().waitFor({ timeout: 15000 }).catch(() => {})
    const text = (await art.innerText()).replace(/\s+/g, ' ')
    if (shots) await pg.screenshot({ path: path.join(shots, `ask-${name}.png`), fullPage: true })
    const off = await art.locator('p').first().evaluate((el) => { const b = el.getBoundingClientRect(); return b.left < 0 || b.right > innerWidth || el.scrollWidth > el.clientWidth + 1 })
    const link = await art.locator('a[href="https://askzayden.xyz/chat"]').count()
    // Design gate, release 20261225T201444Z: a source line was cut at 390 and the source numbers in the sentence counted as small buttons.
    const cut = await art.locator('ol a span:not(.sr-only)').evaluateAll((els) => els.filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent.slice(0, 40)))
    const chips = await art.locator('p a[title]').evaluateAll((els) => els.map((el) => getComputedStyle(el).display))
    await pg.close()
    return { text, sent, off, link, cut, chips, local: [...asked] }
  }
  const ok = await ask('answer', (r, headers) => r.fulfill({ headers, json: { mode: 'answer', state: 'up', answer: 'WRITTEN answer [1]', citations: [{ n: 1, title: 'Plans', section: 'Alerts', url: 'https://docs.gullylabs.xyz/plans-alerts/a-long-page-name-that-does-not-fit-on-one-line-of-a-phone', product: 'Holder Map and Gully Labs services' }] } }))
  check('service answers at 390: no source line is cut, and a source number in the sentence is a word of it (the 44 px row is under the answer)', ok.cut.length === 0 && ok.chips.length >= 1 && ok.chips.every((d) => d === 'inline'), JSON.stringify([ok.cut, ok.chips]))
  check('service answers: its answer and source are shown', /WRITTEN answer/.test(ok.text) && /docs\.gullylabs\.xyz\/plans-alerts/.test(ok.text), ok.text)
  check('service answers: this site is not asked, so nobody else gets the question', ok.sent.length === 1 && ok.local.length === 0)
  check('service answers: a browser id goes along, no sign-in and no cookie', /^[\w-]{16,64}$/.test(ok.sent[0]?.headers['x-zayden-device'] ?? '') && !ok.sent[0]?.headers.authorization && !ok.sent[0]?.headers.cookie)
  const cases = {
    refused: [(r, headers) => r.fulfill({ status: 403, headers, json: { error: { code: 'origin_not_allowed' } } }), /cannot answer here right now/],
    blocked: [(r) => r.abort(), /not connected right now/],
    error: [(r, headers) => r.fulfill({ status: 502, headers, body: 'bad gateway' }), /cannot answer here right now/],
    limited: [(r, headers) => r.fulfill({ status: 429, headers, json: { error: { code: 'rate_limited' } } }), /very busy right now/],
    down: [(r, headers) => r.fulfill({ headers, json: { mode: 'retrieval_only', state: 'down', answer: 'x', citations: [] } }), /cannot answer here right now/],
    signin: [(r, headers) => r.fulfill({ headers, json: { mode: 'retrieval_only', state: 'signin_required', answer: 'x', citations: [] } }), /used your 3 free answers\. Sign in on askzayden\.xyz.*up to 20 a day/],
  }
  for (const [name, [reply, words]] of Object.entries(cases)) {
    const x = await ask(name, reply)
    check(`${name}: says why, links to askzayden.xyz and shows docs passages`, words.test(x.text) && x.link >= 1 && /PASSAGE/.test(x.text), x.text)
    check(`${name}: the passages are asked for with docsOnly, no model`, x.local.length === 1 && x.local[0].docsOnly === true, JSON.stringify(x.local))
  }
  // The limit: the service counts; the chat shows what is left, then the sign-in step. Numbers come from its status.
  let n = 0
  const pg = await browser.newPage({ viewport: { width: 390, height: 844 } })
  asked.length = 0
  await service(pg, (r, headers) => (++n <= 3
    ? r.fulfill({ headers, json: { mode: 'answer', answer: `WRITTEN ${n}`, citations: [], quota: { kind: 'signed_out', period: 'total', used: n, limit: 3, left: 3 - n, signin: n === 3 } } })
    : r.fulfill({ headers, json: { mode: 'retrieval_only', state: 'signin_required', answer: 'x', citations: [], quota: { kind: 'signed_out', left: 0, signin: true } } })))
  await pg.goto(`${base}/ask`)
  await pg.getByText('I answer from our public docs').waitFor({ timeout: 15000 })
  const seen = []
  for (let i = 1; i <= 4; i++) {
    await pg.locator('textarea').fill(`Question ${i}?`)
    await pg.locator('textarea').press('Enter') // keyboard only
    const art = pg.locator('article').nth(i - 1)
    await art.locator('text=/WRITTEN|PASSAGE/').first().waitFor({ timeout: 15000 })
    seen.push((await art.innerText()).replace(/\s+/g, ' '))
  }
  check('limit: answers 1 and 2 say how many free answers are left', /2 free answers left here/.test(seen[0]) && /1 free answer left here/.test(seen[1]) && /you get 20 a day/.test(seen[0]), seen.slice(0, 2).join(' | '))
  check('limit: answer 3 says it was the last free one', /WRITTEN 3/.test(seen[2]) && /last free answer here/.test(seen[2]), seen[2])
  check('limit: question 4 gets no written answer: the sign-in step and docs passages', /used your 3 free answers/.test(seen[3]) && /PASSAGE/.test(seen[3]) && !/WRITTEN/.test(seen[3]), seen[3])
  check('limit: only question 4 reached this site (docsOnly)', asked.length === 1 && asked[0].docsOnly === true, JSON.stringify(asked))
  check('limit: the box is still usable and keeps the keyboard', await pg.locator('textarea').evaluate((el) => !el.disabled && document.activeElement === el))
  if (shots) await pg.screenshot({ path: path.join(shots, 'ask-limit.png'), fullPage: true })
  await pg.close()

  const key = await ask('key', (r) => r.abort(), `my private key is ${'ab'.repeat(32)}`)
  check('a private key never leaves the browser', key.sent.length === 0 && key.local.length === 0 && /private key or recovery phrase/.test(key.text), key.text)
  check('a long question without spaces stays on the screen at 390', !key.off)
  const mail = await ask('mail', (r, headers) => r.fulfill({ headers, json: { mode: 'answer', answer: 'WRITTEN', citations: [] } }), 'write to jane.doe@example.com please')
  check('an email address is masked before it is sent', mail.sent.length === 1 && !/jane\.doe@example\.com/.test(JSON.stringify(mail.sent[0].body)), JSON.stringify(mail.sent[0]?.body))
} finally { await browser.close(); server.close() }
console.log(failed ? `${failed} failed` : 'all passed')
process.exit(failed ? 1 : 0)

// Pay journey gate for the team portal (blocking in deploy-team.sh). A real browser with a stand-in wallet, on the seeded
// journey candidate whose Base is scripts/fake-base.mjs (recorded contract code, simulated transfers): no real chain, no
// real money, test keys only.
//   390 dark    the owner registers another paying wallet by signature -> the run built for the old one is blocked and is
//               built again -> a wrong account is refused -> "no" in the wallet sends nothing -> pays: an exact approval,
//               one transaction -> Paid, with the transaction, and the allowance back to 0
//   1440 light  the owner sets a weekly amount -> the person sees it, adds a wallet by signature -> the owner builds and
//               pays -> the person sees Paid
// Also: no page or console errors, no failed requests, no sideways scroll. Shots: <out>/pay-<run>-<step>.jpg
//   node pay-journey.mjs --base http://host:port --rpc http://host:8796 --src /src --out /out
import fs from 'node:fs'
import { pathToFileURL } from 'node:url'
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const arg = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d)
const BASE = arg('--base'), RPC = arg('--rpc'), OUT = arg('--out', '/out'), SRC = arg('--src', '/src')
fs.mkdirSync(OUT, { recursive: true })
const { addressOfKeyForTest, signPersonalForTest } = await import(pathToFileURL(`${SRC}/team/server/vendor/evm-sig.mjs`).href)
const rpc = async (method, params) => {
  const r = await (await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })).json()
  if (r.error) throw new Error(r.error.message)
  return r.result
}
const fake = (...a) => rpc('fake_do', a)
// public anvil keys, never funded
const BOSS = '0x8b3a350cf5c34c9194ca85829a2df0ec3153be0318b5e2d3348e872092edffba', OTHER = '0x92db14e403b83dfe3df233f83dfa3a0d7096f21ca9b0d6d6b8d88b2b4ec1564e', JONAS = '0x4bbbf85ce3377467afe5d46f804f221813b2bb87f24d81f60f1fcdbf7cbf4356'
const boss = addressOfKeyForTest(BOSS)
const fails = []
const need = (ok, what) => { if (!ok) throw new Error(what) }
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})

/** One signed-in browser with a wallet that holds `key`. */
async function person(run, email, key, width, theme) {
  const ctx = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 }, colorScheme: theme })
  await ctx.addInitScript((t) => localStorage.setItem('team-theme', t), theme)
  const w = { key, chain: '0x1', no: false, sent: [] }
  await ctx.exposeFunction('__wallet', async (method, params = []) => {
    const me = addressOfKeyForTest(w.key)
    try {
      if (method === 'eth_requestAccounts' || method === 'eth_accounts') return { out: [me] }
      if (method === 'eth_chainId') return { out: w.chain }
      if (method === 'wallet_switchEthereumChain') return (w.chain = params[0].chainId), { out: null }
      if (method === 'personal_sign') return { out: signPersonalForTest(params[0], w.key) }
      if (method === 'eth_sendTransaction') {
        if (w.no) return (w.no = false), { err: { code: 4001, message: 'User rejected the request.' } }
        w.sent.push(params[0])
        const h = await fake('send', { from: params[0].from, to: params[0].to, data: params[0].data })
        await fake('advance', 4)
        return { out: h }
      }
      return { err: { code: -32601, message: method } }
    } catch (e) {
      return { err: { code: -32000, message: e.message } }
    }
  })
  await ctx.addInitScript(() => {
    window.ethereum = { request: async ({ method, params }) => { const r = await window.__wallet(method, params); if (r.err) throw Object.assign(new Error(r.err.message), { code: r.err.code }); return r.out } }
  })
  const page = await ctx.newPage()
  page.on('load', () => page.mouse.move((page.viewportSize()?.width ?? 1440) - 4, 300).catch(() => {})) // off the icon rail: a page draws with its pointer at 0,0, over it
  const o = { w, page, step: 'start' }
  const where = () => `${run} ${email.split('@')[0]} ${o.step}`
  page.on('pageerror', (e) => fails.push(`${where()}: page error ${e.message}`))
  page.on('console', (m) => m.type() === 'error' && !/status of 4\d\d/.test(m.text()) && fails.push(`${where()}: console ${m.text()}`))
  page.on('requestfailed', (r) => r.failure()?.errorText !== 'net::ERR_ABORTED' && fails.push(`${where()}: request failed ${r.url()}`))
  page.on('response', (r) => r.status() >= 500 && fails.push(`${where()}: ${r.status()} ${r.url()}`))
  o.open = async (to) => {
    await page.goto(`${BASE}/auth/dev?as=${encodeURIComponent(email)}&to=${encodeURIComponent(to)}`)
    await page.locator('main h1').first().waitFor({ timeout: 15_000 })
    await page.waitForTimeout(400)
  }
  o.see = (sel, text) => page.locator(sel, text ? { hasText: text } : {}).first().waitFor({ timeout: 25_000 }).catch(() => { throw new Error(`does not show ${text ?? sel}`) })
  o.shot = async (name) => {
    const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    if (over > 1) fails.push(`${where()}: sideways scroll ${over}px`)
    await page.screenshot({ path: `${OUT}/pay-${run}-${name}.jpg`, type: 'jpeg', quality: 72, fullPage: true })
  }
  return o
}
const go = async (run, fn) => {
  const at = { o: null }
  try {
    await fn(at)
    console.log(`pay ${run}: ok`)
  } catch (e) {
    fails.push(`${run} at "${at.o?.step}": ${e.message.split('\n')[0]}`)
    await at.o?.page.screenshot({ path: `${OUT}/pay-${run}-FAIL.jpg`, type: 'jpeg', quality: 72, fullPage: true }).catch(() => {})
  }
}
const cents = (t) => Math.round(Number(String(t).replace(/[^\d.]/g, '')) * 100)

await fake('fund', boss, { usdc: '1000000000n' })
await go('390-dark', async (at) => {
  const o = (at.o = await person('390-dark', 'owner@gullylabs.xyz', BOSS, 390, 'dark'))
  const p = o.page
  o.step = 'register the paying wallet'
  await o.open('/payouts')
  await o.shot('1-run')
  await p.locator('[data-payer]').first().click()
  await o.see('.gls-toast', 'Registered')
  o.step = 'the old run is blocked'
  await o.see('.note.bad', 'another paying wallet')
  need((await p.locator('[data-pay]').count()) === 0, 'a run for another paying wallet can still be paid')
  await o.shot('2-blocked')
  await p.locator('#run [data-build]').click()
  o.step = 'the run is built again'
  await o.see('[data-pay]')
  const total = cents(await p.locator('.pr-sum .mono').textContent())
  const wallets = await p.locator('.pr-line code').allTextContents()
  need(total > 0 && wallets.length > 0, 'the run is empty')
  await o.shot('3-built')
  o.step = 'a wrong account is refused'
  o.w.key = OTHER
  await p.locator('[data-pay]').click()
  await p.locator('[data-paygo]').click()
  await o.see('.gls-toast', 'Switch it to')
  need(o.w.sent.length === 0, 'a wrong account was asked to send')
  o.w.key = BOSS
  o.step = 'no in the wallet'
  o.w.no = true
  await o.see('[data-pay]')
  await p.locator('[data-pay]').click()
  await o.shot('4-review')
  await p.locator('[data-paygo]').click()
  await o.see('.gls-toast', 'Nothing was sent')
  need(o.w.sent.length === 0, 'something was sent after a no')
  o.step = 'pay'
  await o.see('[data-pay]')
  await p.locator('[data-pay]').click()
  await p.locator('[data-paygo]').click()
  await o.see('.pr-line .chip', 'Paid')
  need(o.w.sent.length === 2, `${o.w.sent.length} prompts instead of 2`)
  need(o.w.sent.every((t) => t.from.toLowerCase() === boss.toLowerCase()), 'a transaction is not from the registered wallet')
  let sum = 0n
  for (const w of wallets) sum += BigInt(await fake('usdcOf', w))
  need(sum === BigInt(total) * 10_000n, `the people received ${sum}, the run says ${total} cents`)
  need(BigInt(await fake('allowance', boss)) === 0n, 'an allowance is left')
  await o.shot('5-paid')
})

await go('1440-light', async (at) => {
  const o = (at.o = await person('1440-light', 'owner@gullylabs.xyz', BOSS, 1440, 'light'))
  const p = o.page
  o.step = 'set a weekly amount'
  await o.open('/payouts')
  await p.locator('a.item', { hasText: 'Jonas Weber' }).click()
  await o.see('#wpf')
  const today = await p.locator('#wpf [name=startDay]').inputValue()
  await p.locator('#wpf [name=weeklyUsd]').fill('70')
  await p.locator('#wpf [name=startDay]').fill(new Date(Date.parse(`${today}T12:00:00Z`) - 14 * 86_400_000).toISOString().slice(0, 10))
  await p.locator('[data-planset]').click()
  await o.see('#weekly .chip.good', '$70.00 a week')
  await o.shot('1-amount')
  const m = (at.o = await person('1440-light', 'jonas@example.com', JONAS, 1440, 'light'))
  m.step = 'the person adds a wallet'
  await m.open('/me')
  await m.see('#mypay', '$70.00 a week')
  await m.see('#mypay .note', 'Add your payout wallet')
  await m.page.locator('[data-wconnect]').click()
  await m.see('#wallet .chip.good', 'Signed by you')
  await m.shot('2-wallet')
  at.o = o
  o.step = 'build and pay'
  await o.open('/payouts')
  await p.locator('#run [data-build]').click()
  await o.see('[data-pay]')
  await o.see('.pr-line', 'Jonas Weber')
  const total = cents(await p.locator('.pr-sum .mono').textContent())
  await p.locator('[data-pay]').click()
  await p.locator('[data-paygo]').click()
  for (let i = 0; i < 60 && BigInt(await fake('usdcOf', addressOfKeyForTest(JONAS))) === 0n; i++) await p.waitForTimeout(500)
  need(BigInt(await fake('usdcOf', addressOfKeyForTest(JONAS))) === BigInt(total) * 10_000n, 'Jonas did not receive the amount of the run')
  await o.see('.pr-line .chip', 'Paid')
  await o.open('/payouts')
  await o.see('main', 'Nothing to pay today')
  await o.shot('3-after')
  at.o = m
  m.step = 'the person sees it paid'
  await m.open('/me')
  await m.see('td .chip.good', 'Paid')
  await m.see('td a[href^="https://basescan.org/tx/0x"]')
  await m.shot('4-paid')
})
await browser.close()
for (const f of [...new Set(fails)]) console.log(`  ${f}`)
console.log(`pay journey gate: 2 runs, ${new Set(fails).size} problems`)
process.exit(fails.length ? 1 : 0)

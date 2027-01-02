// The two real checkouts in a real browser: after a wallet sent, an anything but a checked no never offers Pay again.
// The wallet button and the server are stand-ins; nothing is signed or sent.
import assert from 'node:assert/strict'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
let vite, browser, base
before(async () => {
  const evm = { name: 'evm-wallet', enforce: 'pre', resolveId: (id) => (/\/PayWallet$/.test(id) ? path.join(ROOT, 'scripts/fixtures/evm-pay-wallet.tsx') : null) }
  vite = await createServer({ root: ROOT, configFile: false, logLevel: 'error', plugins: [evm, react(), tailwindcss()], server: { port: 0, host: '127.0.0.1', watch: null }, optimizeDeps: { entries: ['scripts/fixtures/pay-unclear.html'] } })
  await vite.listen()
  base = `http://127.0.0.1:${vite.httpServer.address().port}`
  browser = await chromium.launch()
})
after(async () => {
  await browser?.close()
  await vite?.close()
})

for (const card of ['plan', 'invoice']) {
  test(`${card}: no connection, 429, 5xx and ten minutes of waiting never open Pay again; a clear no does`, async () => {
    const page = await browser.newPage()
    let answer = [202, { error: 'Base does not know this transaction yet.' }]
    const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
    await page.clock.install()
    await page.route((u) => u.origin !== base, (r) => r.abort())
    await page.route('**/api/**', (r) => json(r, { error: 'not here' }, 404))
    await page.route('**/api/pay/inv1/quote', async (r) => json(r, { quote: await page.evaluate(() => window.quote) }))
    let asked = 0
    await page.route('**/api/pay/inv1/verify', (r) => {
      asked++
      return answer === 'down' ? r.abort() : json(r, answer[1], answer[0])
    })
    await page.goto(`${base}/scripts/fixtures/pay-unclear.html?${card}`)
    const pass = async (s) => {
      for (let i = 0; i < s; i++) {
        await page.clock.runFor(1_000)
        await page.waitForTimeout(25)
      }
    }
    const text = () => page.locator('#root').innerText()
    const until = async (re, s = 40) => {
      for (let i = 0; i < s && !re.test(await text()); i++) await pass(1)
      assert.match(await text(), re)
    }
    const pay = page.getByRole('button', { name: 'Pay by EVM wallet' })
    await page.getByRole('button', { name: /^Pay with (a )?wallet$/ }).click()
    await pay.click()
    for (const a of ['down', [429, { error: 'Too many payment checks.' }], [502, { error: 'Base could not be read just now.' }], [409, { error: 'This transaction is being checked already.' }], 'down', [404, { error: 'No such quote for this invoice. Get a new quote.' }], [409, { error: 'This invoice is paid already.' }], [401, { error: 'Sign in first.' }], [422, { error: 'This payment was mined after its quote ran out. Write to team@gullylabs.xyz with the hash.' }]]) {
      answer = a
      const before = asked
      await pass(14)
      assert.ok(asked > before, String(a))
      assert.ok(await pay.isDisabled(), String(a))
      if ([401, 404].includes(a[0])) assert.match(await text(), /may be paid already\. Do not pay again/)
      if (a[0] === 401 && card === 'plan') assert.ok(await page.getByRole('link', { name: /^Sign in/ }).isVisible())
      assert.doesNotMatch(await text(), /Get a new quote\./)
    }
    answer = [502, { error: 'Base could not be read just now.' }]
    await pass(620)
    assert.match(await text(), /We could not confirm it yet\. Do not pay again\. Write to team@gullylabs\.xyz with this hash: 0xa{64}/)
    assert.ok(await pay.isDisabled())
    answer = [422, { error: 'This transaction failed on Base, so nothing was paid.' }]
    await until(/failed on Base/, 70)
    assert.ok(await pay.isEnabled())
    assert.equal(await page.evaluate(() => window.asked), 1)
    await page.close()
  })
}

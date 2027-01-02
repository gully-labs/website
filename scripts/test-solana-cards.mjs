// The real Solana cards in a real browser: what the person can press after the wallet, a node or this site gave a bad answer.
// Solana, RouterHouse and the wallet are stand-ins; the order is a recorded RouterHouse order. Nothing is signed or sent.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { b58encode } from '../src/components/solana/tx.ts'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const order = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/fixtures/routerhouse-solana-orders.json'), 'utf8')).good.find((x) => x.name === 'hop')
const TOKEN = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'
let vite, browser, base
before(async () => {
  // the EVM wallet button (wagmi, RainbowKit) is a stand-in: one press hands over a hash, as the real one does after the wallet sent
  const evm = { name: 'evm-wallet', enforce: 'pre', resolveId: (id) => (/\/PayWallet$/.test(id) ? path.join(ROOT, 'scripts/fixtures/evm-pay-wallet.tsx') : null) }
  vite = await createServer({ root: ROOT, configFile: false, logLevel: 'error', plugins: [evm, react(), tailwindcss()], server: { port: 0, host: '127.0.0.1', watch: null }, optimizeDeps: { entries: ['scripts/fixtures/solana-cards.html'] } })
  await vite.listen()
  base = `http://127.0.0.1:${vite.httpServer.address().port}`
  browser = await chromium.launch()
})
after(async () => {
  await browser?.close()
  await vite?.close()
})

/** A page with one card, a chain at c.height and answers the test can change. */
async function open(does, { card = 'swap', plan = null, quote = {}, order: orderOver = {}, expert = false, context = null, evm = false } = {}) {
  const page = await (context ?? browser).newPage()
  const c = { height: 1000, status: null, send: { result: 'x' }, sendHttp: 200, sends: 0, orders: [], quote, orderOver, verify: [202, { error: 'Solana does not know this transaction yet.' }], verified: 0, found: [], invoice: 'open' }
  if (!context?.clocked) await page.clock.install() // one clock for all tabs of a context
  if (context) context.clocked = true
  await page.addInitScript(
    ([d, payer, mint, ex]) => {
      Object.assign(window, { does: d, payer, mint })
      localStorage.setItem('gully-swap-settings-v1', JSON.stringify({ auto: true, bps: 50, expert: ex }))
    },
    [does, order.ask.taker, order.ask.outputMint, expert],
  )
  const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) })
  await page.route((u) => u.origin !== base, (r) => r.abort())
  await page.route('**/api/**', (r) => json(r, { error: 'not here' }, 404))
  await page.route('**/api/solana/pay/find*', (r) => c.forgot ? json(r, { error: 'No such Solana quote.' }, 404) : json(r, { signatures: c.found.map((signature) => ({ signature })) }))
  await page.route('**/api/pay/inv1', (r) => json(r, { invoice: { id: 'inv1', status: c.invoice } }))
  await page.route('**/api/pay/inv1/quote', async (r) => json(r, { quote: await page.evaluate(() => window.quote) }))
  await page.route(/\/api\/(pay\/inv1|developer\/checkout)\/verify$/, (r) => {
    c.verified++
    const v = c.byHash?.[r.request().postDataJSON().txHash] ?? c.verify
    return v === 'down' ? r.abort() : json(r, v[1], v[0])
  })
  await page.route('**/api/solana/rpc', (r) => {
    const { method, params } = r.request().postDataJSON()
    const fin = params.at(-1)?.commitment === 'finalized' ? 32 : 0
    const at = { slot: c.height + 1000 - fin }
    const ok = (result) => json(r, { jsonrpc: '2.0', id: 1, result })
    if (method === 'getLatestBlockhash') return ok({ context: at, value: { blockhash: TOKEN, lastValidBlockHeight: c.height + 150 - fin } })
    if (method === 'getSignatureStatuses') return ok({ context: at, value: [c.status] })
    if (method === 'getBalance') return ok({ context: at, value: 5_000_000_000 })
    if (method === 'getAccountInfo') return ok({ context: at, value: { owner: TOKEN, data: { parsed: { type: 'mint', info: { decimals: 5 } } } } })
    if (method === 'getTokenAccountsByOwner') return ok({ context: at, value: params[1].mint === order.ask.inputMint ? [{ pubkey: TOKEN, account: { data: { parsed: { info: { tokenAmount: { amount: '1000000000' } } } } } }] : [] })
    if (method === 'simulateTransaction') return ok({ context: at, value: { err: null } })
    c.sends++
    return json(r, { jsonrpc: '2.0', id: 1, ...c.send }, c.sendHttp)
  })
  const rh = (r, over) => {
    const amount = new URL(r.request().url()).searchParams.get('amount')
    const out = String((BigInt(order.ask.minOutAmount) * BigInt(amount)) / BigInt(order.ask.amount))
    return json(r, { inAmount: amount, outAmount: out, minOutAmount: out, priceImpactBps: 1, gullyFee: order.ask.routerFee, platformFee: null, ...over })
  }
  await page.route('https://api.routerhouse.xyz/v1/quote*', (r) => rh(r, c.quote))
  await page.route('https://api.routerhouse.xyz/v1/order*', (r) => {
    c.orders.push(new URL(r.request().url()).searchParams.get('amount'))
    return rh(r, { transaction: order.transaction, ...c.orderOver })
  })
  await page.goto(`${base}/scripts/fixtures/solana-cards.html?card=${card}${evm ? '&evm=1' : ''}${plan ? `&plan=${plan}` : ''}`)
  /** lets `s` seconds pass on the page, with real moments for the answers */
  const pass = async (s) => {
    for (let i = 0; i < s * 2; i++) {
      await page.clock.runFor(500)
      await page.waitForTimeout(15)
    }
  }
  const text = () => page.locator('#root').innerText()
  const until = async (re, s = 40) => {
    for (let i = 0; i < s; i++) {
      if (re.test(await text())) return
      await pass(1)
    }
    assert.match(await text(), re)
  }
  const asked = () => page.evaluate(() => window.asked)
  return { page, c, pass, text, until, asked }
}

const review = (p) => p.page.getByRole('button', { name: 'Review buy' })
const confirm = (p) => p.page.locator('section').getByRole('button', { name: /Confirm buy|Sent|Answer in|Check your wallet|Confirm in|Building|Testing|Price impact/ })
async function toReview(p) {
  await p.page.getByRole('button', { name: 'Test wallet' }).click()
  await p.page.locator('input[inputmode=decimal]').first().fill('100')
  await p.pass(2)
  await review(p).click({ timeout: 10_000 })
}

test('swap: node 1 took it and node 2 says "Blockhash not found": it is looked for, not offered again', async () => {
  const p = await open({ kind: 'sign' })
  p.c.send = { error: { code: -32002, message: 'Transaction simulation failed: Blockhash not found' } }
  await toReview(p)
  await confirm(p).click()
  await p.until(/Sent ·/)
  assert.equal(p.c.sends, 1)
  assert.ok(await confirm(p).isDisabled())
  await p.pass(20)
  assert.ok(await confirm(p).isDisabled())
  p.c.status = { confirmationStatus: 'confirmed', err: null }
  await p.until(/Swap confirmed/)
  assert.deepEqual([await p.asked(), p.c.orders.length], [1, 1])
  await p.page.close()
})

test('swap: a wallet that sends by itself and fails: check your wallet first, and nothing to press until the order has run out', async () => {
  const p = await open({ kind: 'send', fail: { message: 'Blockhash not found' } })
  await toReview(p)
  await confirm(p).click()
  await p.until(/Check your wallet first\. You can swap here again/)
  assert.doesNotMatch(await p.text(), /Nothing was sent|Nothing was swapped/)
  await p.pass(30)
  assert.ok(await confirm(p).isDisabled())
  // leaving the card and coming back does not free it
  const leave = p.page.getByRole('button', { name: 'Leave or return' })
  await leave.click()
  await leave.click()
  await p.until(/Check your wallet first\. You can swap here again/)
  p.c.height += 214 // one block short of the end
  await p.pass(8)
  assert.match(await p.text(), /Check your wallet first\. You can swap here again/)
  p.c.height += 1
  await p.until(/This order has run out\. Your wallet did not say/)
  assert.equal(await p.asked(), 1)
  await p.page.close()
})

test('swap: declined, and refused by this site (429), are not sent: free at once', async () => {
  const no = await open({ kind: 'send', fail: { message: 'User rejected the request.', code: 4001 } })
  await toReview(no)
  await confirm(no).click()
  await no.until(/declined\. Nothing was sent/)
  assert.ok(await confirm(no).isEnabled())
  await no.page.close()
  const busy = await open({ kind: 'sign' })
  Object.assign(busy.c, { sendHttp: 429, send: { error: { code: 429, message: 'Too many requests from this address. Wait a minute.' } } })
  await toReview(busy)
  await confirm(busy).click()
  await busy.until(/so nothing was sent/)
  assert.ok(await confirm(busy).isEnabled())
  await busy.page.close()
})

test('swap: a signed order that reached no block runs out, and only then can it be tried again', async () => {
  const p = await open({ kind: 'sign' })
  await toReview(p)
  await confirm(p).click()
  await p.until(/Sent ·/)
  await p.pass(100)
  assert.match(await p.text(), /Sent ·/)
  p.c.height += 400
  await p.until(/never reached a block and has run out/)
  await p.page.close()
})

test('swap: 100 changed to 1 and Buy pressed at once never orders 100', async () => {
  const p = await open({ kind: 'sign' }, { expert: true })
  await p.page.getByRole('button', { name: 'Test wallet' }).click()
  const amount = p.page.locator('input[inputmode=decimal]').first()
  await amount.fill('100')
  await p.pass(2)
  const buy = p.page.getByRole('button', { name: 'Buy', exact: true })
  await buy.waitFor({ timeout: 10_000 })
  assert.ok(await buy.isEnabled())
  await amount.fill('1')
  assert.equal(await buy.count(), 0, 'no Buy while the quote is for 100')
  await p.page.getByRole('button', { name: /Fetching best price/ }).click({ force: true })
  await p.page.waitForTimeout(100)
  assert.deepEqual(p.c.orders, [])
  await p.pass(2)
  await buy.click()
  await p.pass(1)
  assert.deepEqual(p.c.orders, ['1000000'])
  assert.equal(await p.asked(), 0, 'the recorded order sells 100, so the reader refuses it for 1')
  await p.page.close()
})

test('swap: over 15 % price impact stops in the open review, and when only the order says so', async () => {
  const p = await open({ kind: 'sign' })
  await toReview(p)
  p.c.quote = { priceImpactBps: 2000 }
  await p.page.locator('input[inputmode=decimal]').first().fill('101')
  await p.pass(2)
  assert.match(await p.text(), /over the 15% limit/)
  assert.ok(await confirm(p).isDisabled())
  await p.page.close()
  const late = await open({ kind: 'sign' }, { order: { priceImpactBps: 2000 } })
  await toReview(late)
  await confirm(late).click()
  await late.until(/Nothing was sent to your wallet\. Price impact is 20\.00%/)
  assert.equal(await late.asked(), 0)
  await late.page.close()
})

test('swap: an unknown price impact is said as unknown; the accounts the order opens are named', async () => {
  const p = await open({ kind: 'send', open: true }, { quote: { priceImpactBps: null } })
  await toReview(p)
  assert.match(await p.text(), /Price impact\s+unknown/)
  await confirm(p).click()
  await p.until(/Confirm in your wallet: at least .* TESTx\. Network fee 0\.0000052 SOL\. Opens an account for TESTx: deposit about/)
  await p.page.close()
})

const back = async (p) => {
  const leave = p.page.getByRole('button', { name: 'Leave or return' })
  await leave.click()
  await leave.click()
}

test('swap: leaving while the wallet is still asking, and coming back, asks no second time', async () => {
  const p = await open({ kind: 'send', open: true })
  await toReview(p)
  await confirm(p).click()
  await p.until(/Confirm in your wallet: at least/)
  await back(p)
  await p.until(/earlier order: buy TESTx[^]*Your wallet is still asking about this order/)
  await p.page.getByRole('button', { name: 'Test wallet' }).click()
  await p.pass(2)
  const shut = async () => {
    assert.ok(await p.page.locator('input[inputmode=decimal]').first().isDisabled())
    const swapButtons = p.page.getByRole('button', { name: /Review|Confirm|^Buy|Answer in|Sent|Fetching/ })
    assert.ok((await swapButtons.count()) > 0)
    for (const x of await swapButtons.all()) assert.ok(await x.isDisabled(), await x.innerText())
  }
  await shut()
  p.c.height += 5000 // however long it takes
  await p.pass(10)
  await shut()
  await p.page.evaluate(() => window.answerNow())
  await p.until(/Sent ·/)
  await shut()
  p.c.status = { confirmationStatus: 'confirmed', err: null }
  await p.until(/Swap confirmed/)
  assert.deepEqual([await p.asked(), p.c.orders.length], [1, 1])
  await p.page.close()
})

test('swap: declined after leaving and coming back: free', async () => {
  const p = await open({ kind: 'send', open: true })
  await toReview(p)
  await confirm(p).click()
  await p.until(/Confirm in your wallet: at least/)
  await back(p)
  await p.until(/Your wallet is still asking/)
  await p.page.evaluate(() => {
    window.does.fail = { message: 'User rejected the request.', code: 4001 }
    window.answerNow()
  })
  await p.until(/declined\. Nothing was sent/)
  await toReview(p)
  assert.ok(await confirm(p).isEnabled())
  await p.page.close()
})

test('swap: a reload does not forget an order, and a second tab cannot ask for another', async () => {
  const context = await browser.newContext()
  const p = await open({ kind: 'send', open: true }, { context })
  const two = await open({ kind: 'send' }, { context })
  await toReview(two) // ready to confirm before the first tab asks
  await toReview(p)
  await confirm(p).click()
  await p.until(/Confirm in your wallet: at least/)
  await confirm(two).click({ timeout: 2_000 }).catch(() => {}) // disabled by then, or refused
  await two.until(/Your wallet is still asking about this order/)
  assert.equal(await two.asked(), 0)
  await p.page.reload() // the prompt is gone and nobody knows what was answered
  await p.until(/Check your wallet first\. You can swap here again/)
  await two.until(/Check your wallet first\. You can swap here again/)
  p.c.height += 400
  await p.until(/This order has run out\. Your wallet did not say/)
  two.c.height += 400
  await two.until(/This order has run out\. Your wallet did not say/)
  assert.deepEqual([await p.asked(), await two.asked()], [0, 0]) // the count began again with the reload
  await context.close()
})

const OWN = b58encode(Uint8Array.from({ length: 64 }, (_, i) => i + 1))
for (const card of ['plan', 'invoice']) {
  const pay = (p) => p.page.getByRole('button', { name: /^Pay 0\.01 SOL$|Confirm in your wallet|Preparing/ }).first()
  const toPay = async (does) => {
    const p = await open(does, { card })
    await p.page.getByRole('button', { name: /^Pay with (a )?wallet$/ }).click()
    await p.page.getByRole('button', { name: 'Test wallet' }).click()
    await pay(p).click()
    await p.pass(1)
    return p
  }

  test(`${card}: no connection, 429 and 5xx from the check are not a no: it keeps asking and Pay stays closed`, async () => {
    const p = await toPay({ kind: 'sign' })
    for (const v of ['down', [429, { error: 'Too many checks.' }], [502, { error: 'Solana could not be read just now.' }], [409, { error: 'This transaction is being checked already.' }]]) {
      p.c.verify = v
      const before = p.c.verified
      await p.pass(14)
      assert.ok(p.c.verified > before, String(v))
      assert.ok(await pay(p).isDisabled(), String(v))
      assert.match(await p.text(), /Checking every few seconds/)
    }
    p.c.verify = [200, { invoice: { id: 'inv1', status: 'paid' }, payment: {} }]
    await p.until(/PAID IN FULL/)
    assert.deepEqual([await p.asked(), p.c.sends], [1, 1])
    await p.page.close()
  })

  test(`${card}: failed on chain or the wrong payment ends the wait`, async () => {
    const p = await toPay({ kind: 'sign' })
    p.c.verify = [422, { error: 'This transaction failed on Solana, so nothing was paid.' }]
    await p.until(/failed on Solana, so nothing was paid/)
    assert.ok(await pay(p).isEnabled())
    await p.page.close()
  })

  test(`${card}: the wait ends when the transaction can no longer get into a block, not after ten minutes`, async () => {
    const p = await toPay({ kind: 'sign' })
    await p.pass(20)
    assert.ok(await pay(p).isDisabled())
    p.c.height += 400
    await p.until(/never reached a block on Solana and has run out/)
    assert.ok(await pay(p).isEnabled())
    await p.page.close()
  })

  test(`${card}: a wallet that sends by itself and gives no signature: Pay is held while the payment is looked for, then it is found`, async () => {
    const p = await toPay({ kind: 'send', fail: { message: 'Blockhash not found' } })
    await p.until(/Check your wallet first/)
    await p.pass(20)
    assert.ok(await pay(p).isDisabled())
    p.c.verify = [200, { invoice: { id: 'inv1', status: 'paid' }, payment: {} }]
    p.c.found = [OWN]
    await p.until(/PAID IN FULL/)
    assert.equal(await p.asked(), 1)
    await p.page.close()
  })

  test(`${card}: nothing found by the time it has run out: said so, and only then Pay opens`, async () => {
    const p = await toPay({ kind: 'send', fail: { message: 'Internal error' } })
    await p.until(/Check your wallet first/)
    p.c.height += 400
    await p.until(/No payment has arrived and the order has run out/)
    assert.ok(await pay(p).isEnabled())
    await p.page.close()
  })

  test(`${card}: declined by the person: nothing was sent, Pay is free at once`, async () => {
    const p = await toPay({ kind: 'send', fail: { message: 'User rejected the request.', code: 4001 } })
    await p.until(/declined\. Nothing was sent/)
    assert.ok(await pay(p).isEnabled())
    await p.page.close()
  })

  test(`${card}: paid already, after an answer got lost: never a second Pay`, async () => {
    const p = await toPay({ kind: 'sign' })
    p.c.verify = 'down'
    await p.pass(7)
    p.c.invoice = 'paid'
    p.c.verify = [409, { error: 'This invoice is paid already.' }]
    await p.until(card === 'invoice' ? /PAID IN FULL/ : /This may be paid already[^]*Do not pay again/)
    if (card === 'plan') assert.ok(await pay(p).isDisabled())
    await p.page.close()
  })

  test(`${card}: leaving or reloading while the wallet is still asking, and a second tab, ask no second time`, async () => {
    const context = await browser.newContext()
    const p = await open({ kind: 'send', open: true }, { card, context })
    const two = await open({ kind: 'send' }, { card, context })
    for (const x of [two, p]) {
      await x.page.getByRole('button', { name: /^Pay with (a )?wallet$/ }).click()
      await x.page.getByRole('button', { name: 'Test wallet' }).click()
    }
    const shut = async (x) => assert.ok((await pay(x).count()) === 0 || (await pay(x).isDisabled()))
    await pay(p).click()
    await p.until(/Your wallet is still asking about this payment/)
    await two.until(/Your wallet is still asking about this payment/)
    await shut(two)
    await back(p)
    await p.until(/Your wallet is still asking about this payment/)
    p.c.height += 5000
    await p.pass(10)
    await shut(p)
    assert.equal(await p.asked(), 1)
    await p.page.reload()
    await p.until(/Check your wallet first/)
    await two.until(/Check your wallet first/)
    await shut(p)
    await shut(two)
    for (const x of [p, two]) {
      x.c.verify = [200, { invoice: { id: 'inv1', status: 'paid' }, payment: {} }]
      x.c.found = [OWN]
    }
    await p.until(/PAID IN FULL/)
    await two.until(/PAID IN FULL|No payment has arrived|paid in another tab/)
    assert.deepEqual([await p.asked(), await two.asked()], [0, 0]) // the count began again with the reload
    await context.close()
  })

  /* The other chains: a payment there has no last block, so nothing but a clear answer opens Pay again. */
  const evmPay = (p) => p.page.getByRole('button', { name: 'Pay by EVM wallet' })
  const toEvm = async (more = {}) => {
    const p = await open({ kind: 'send' }, { card, evm: true, ...more })
    p.c.verify = [202, { error: 'Base does not know this transaction yet.', pending: true, confirmations: 0, needed: 10 }]
    await p.page.getByRole('button', { name: /^Pay with (a )?wallet$/ }).click()
    await evmPay(p).click()
    await p.until(/Checking every few seconds/)
    return p
  }
  const pasted = '0x' + 'b'.repeat(64)
  const paste = async (p) => {
    const field = p.page.getByPlaceholder('0x…')
    if (!(await field.isVisible())) await p.page.getByText(/Paid from another wallet/).click()
    await field.fill(pasted)
    await p.page.getByRole('button', { name: 'Check payment' }).click()
  }

  test(`${card}: another chain, unclear for more than ten minutes: do not pay again, also after a reload, until it is paid`, async () => {
    const p = await toEvm()
    for (const v of [p.c.verify, 'down', [502, { error: 'Base could not be read just now.' }], [429, { error: 'Too many payment checks.' }]]) {
      p.c.verify = v
      await p.page.clock.fastForward(11 * 60_000)
      await p.until(/We are still checking\. Do not pay again[^]*team@gullylabs\.xyz[^]*0xa{64}/)
      assert.ok(await evmPay(p).isDisabled(), String(v))
    }
    assert.equal(await p.page.getByRole('button', { name: 'I did not pay' }).count(), 0) // an unreadable chain is not "never seen"
    await p.page.reload()
    await p.until(/We are still checking\. Do not pay again/)
    assert.ok(await evmPay(p).isDisabled())
    p.c.verify = [200, { invoice: { id: 'inv1', status: 'paid' }, payment: {} }]
    await p.until(/PAID IN FULL/, 130)
    assert.equal(await p.asked(), 0) // the count began again with the reload
    await p.page.close()
  })

  test(`${card}: another chain: the wallet replaced the payment, and the new hash is taken while Pay stays closed`, async () => {
    const p = await toEvm()
    await p.page.clock.fastForward(11 * 60_000)
    await p.until(/Do not pay again/)
    const first = p.c.verify
    p.c.byHash = { [pasted]: [422, { error: 'This transaction sent the payment to another address.' }] }
    await paste(p)
    await p.until(/The hash you pasted: This transaction sent the payment to another address/)
    assert.ok(await evmPay(p).isDisabled())
    assert.deepEqual(p.c.verify, first)
    p.c.byHash = { [pasted]: [200, { invoice: { id: 'inv1', status: 'paid' }, payment: {} }] }
    await paste(p)
    await p.until(/PAID IN FULL/)
    assert.equal(await p.asked(), 1)
    await p.page.close()
  })

  test(`${card}: another chain: only a deliberate "I did not pay" opens Pay for a payment no node knows`, async () => {
    const p = await toEvm()
    await p.page.clock.fastForward(11 * 60_000)
    await p.until(/Do not pay again/)
    await p.page.getByRole('button', { name: 'I did not pay' }).click()
    assert.ok(await evmPay(p).isDisabled())
    await p.page.getByRole('button', { name: 'Yes, nothing was paid' }).click()
    await p.pass(2)
    assert.ok(await evmPay(p).isEnabled())
    assert.doesNotMatch(await p.text(), /Do not pay again/)
    await p.page.reload()
    await p.pass(3)
    assert.doesNotMatch(await p.text(), /Do not pay again|Checking every/)
    await p.page.close()
  })

  test(`${card}: another chain: the money came too late for its quote: said so, and Pay stays closed`, async () => {
    const p = await toEvm()
    p.c.verify = [422, { error: 'This payment was mined after its quote ran out. Write to team@gullylabs.xyz with the hash.' }]
    await p.until(/mined after its quote ran out/)
    assert.ok(await evmPay(p).isDisabled())
    await p.page.close()
  })

  test(`${card}: another chain: the answer "paid" got lost, and then the quote is unknown, closed or the person is signed out: Pay stays closed`, async () => {
    const p = await toEvm()
    for (const a of [[404, { error: 'No such quote for this invoice. Get a new quote.' }], [409, { error: 'This checkout has been paid already.' }], [401, { error: 'Sign in first.' }]]) {
      p.c.verify = 'down'
      await p.pass(125)
      const before = p.c.verified
      p.c.verify = a
      await p.pass(125)
      assert.ok(p.c.verified > before, String(a))
      assert.ok(await evmPay(p).isDisabled(), String(a))
      assert.match(await p.text(), /may be paid already[^]*Do not pay again[^]*team@gullylabs\.xyz[^]*0xa{64}/)
      assert.doesNotMatch(await p.text(), /Get a new quote\./)
    }
    assert.ok(await p.page.getByRole('link', { name: /^Sign in/ }).isVisible())
    await p.page.reload()
    await p.until(/Do not pay again/)
    assert.ok(await evmPay(p).isDisabled())
    p.c.verify = [200, { invoice: { id: 'inv1', status: 'paid' }, payment: {} }]
    await p.until(/PAID IN FULL/, 130) // asked every two minutes by now
    await p.page.close()
  })

  const unclearEvm = async (more = {}) => {
    const p = await open({ kind: 'send', fail: { message: 'transaction rejected: connection lost' } }, { card, evm: true, ...more })
    await p.page.getByRole('button', { name: /^Pay with (a )?wallet$/ }).click()
    await evmPay(p).click()
    await p.until(/may have been sent\. Do not pay again/)
    return p
  }

  test(`${card}: another chain: the wallet gave an unclear error: it may have been sent, also an hour and a reload later`, async () => {
    const p = await unclearEvm()
    await p.page.clock.fastForward(60 * 60_000)
    p.c.height += 5000
    await p.pass(8)
    assert.ok(await evmPay(p).isDisabled())
    await p.page.reload()
    await p.until(/may have been sent\. Do not pay again[^]*team@gullylabs\.xyz/)
    assert.ok(await evmPay(p).isDisabled())
    // a wrong hash says nothing about the payment; the right one ends it
    p.c.byHash = { [pasted]: [422, { error: 'This transaction sent the payment to another address.' }] }
    await paste(p)
    await p.until(/The hash you gave is not this payment/)
    assert.ok(await evmPay(p).isDisabled())
    p.c.byHash = { [pasted]: [200, { invoice: { id: 'inv1', status: 'paid' }, payment: {} }] }
    await paste(p)
    await p.until(/PAID IN FULL/)
    await p.page.close()
  })

  test(`${card}: another chain: a given hash that turns out wrong later does not open Pay either`, async () => {
    const p = await unclearEvm()
    p.c.byHash = { [pasted]: [202, { error: 'Waiting for confirmations: 1 of 10.', pending: true, confirmations: 1, needed: 10 }] }
    await paste(p)
    await p.until(/Waiting for confirmations: 1 of 10/)
    p.c.byHash = { [pasted]: [422, { error: 'This transaction failed on Base, so nothing was paid.' }] }
    await p.until(/The hash you gave is not this payment[^]*failed on Base/)
    assert.ok(await evmPay(p).isDisabled())
    await p.page.close()
  })

  test(`${card}: another chain: no hash at all: "I did not pay" opens Pay, here and in a second tab`, async () => {
    const context = await browser.newContext()
    const p = await unclearEvm({ context })
    const two = await open({ kind: 'send' }, { card, context, evm: true })
    await two.until(/may have been sent\. Do not pay again/)
    assert.ok(await evmPay(two).isDisabled())
    await p.page.getByRole('button', { name: 'I did not pay' }).click()
    await p.page.getByRole('button', { name: 'Yes, nothing was paid' }).click()
    await p.pass(2)
    await two.pass(7)
    for (const x of [p, two]) {
      assert.ok(await evmPay(x).isEnabled())
      assert.doesNotMatch(await x.text(), /Do not pay again|run out/)
    }
    await context.close()
  })

  test(`${card}: another chain: declined by the person: nothing was sent, Pay is free at once`, async () => {
    const p = await open({ kind: 'send', fail: { message: 'User rejected the request.', code: 4001 } }, { card, evm: true })
    await p.page.getByRole('button', { name: /^Pay with (a )?wallet$/ }).click()
    await evmPay(p).click()
    await p.until(/declined\. Nothing was sent/)
    assert.ok(await evmPay(p).isEnabled())
    await p.page.close()
  })

  test(`${card}: Solana: the server no longer knows the quote: said so, and only the person opens Pay`, async () => {
    const p = await toPay({ kind: 'send', fail: { message: 'Internal error' } })
    p.c.forgot = true
    p.c.height += 400
    await p.until(/may have been sent\. Do not pay again/)
    await p.pass(20)
    assert.ok(await pay(p).isDisabled())
    await p.page.getByRole('button', { name: 'I did not pay' }).click()
    await p.page.getByRole('button', { name: 'Yes, nothing was paid' }).click()
    await p.pass(2)
    assert.ok(await pay(p).isEnabled())
    await p.page.close()
  })

  test(`${card}: a payment already sent is followed after a reload`, async () => {
    const p = await toPay({ kind: 'sign' })
    await p.until(/Checking every few seconds/)
    await p.page.reload()
    await p.until(/Checking every few seconds/)
    p.c.height += 400
    await p.until(/never reached a block on Solana and has run out/)
    assert.equal(await p.asked(), 0)
    await p.page.close()
  })
}

for (const card of ['plan', 'invoice']) {
  const typed = async (p, h) => {
    const field = p.page.getByPlaceholder('0x…')
    if (!(await field.isVisible())) await p.page.getByText(/Paid from another wallet/).click()
    await field.fill(h)
    await p.page.getByRole('button', { name: 'Check payment' }).click()
  }
  test(`${card}: a mistyped hash can be corrected after a minute, and Pay opened again`, async () => {
    const p = await open({ kind: 'send' }, { card, evm: true })
    const wrong = '0x' + 'c'.repeat(64)
    const right = '0x' + 'd'.repeat(64)
    p.c.byHash = { [right]: [200, { invoice: { id: 'inv1', status: 'paid' }, payment: {} }] }
    await typed(p, wrong)
    await p.until(/Checking every few seconds/)
    await p.until(/compare it with your wallet/, 90)
    assert.ok(await p.page.getByRole('button', { name: 'I did not pay' }).isVisible())
    await typed(p, right)
    await p.until(/PAID IN FULL/)
    await p.page.close()
  })
  test(`${card}: a payment through a contract nobody can read: not called arrived, Pay stays closed`, async () => {
    const p = await open({ kind: 'send' }, { card, evm: true })
    p.c.verify = [422, { error: 'This transaction went through a contract, so this check cannot tell whether the ETH arrived. Do not pay again. Write to team@gullylabs.xyz with the hash.' }]
    await typed(p, '0x' + 'e'.repeat(64))
    await p.until(/We are still checking\. Do not pay again/)
    assert.doesNotMatch(await p.text(), /Your payment arrived/)
    await p.page.close()
  })
}

for (const store of [false, true]) {
  const name = store ? 'store invoice page' : 'invoice page'
  const at = store ? '/pay/m/inv1' : '/pay/inv1'
  const api = store ? '/api/pay/m/i/inv1' : '/api/pay/inv1'
  const merchant = { id: 'shop', name: 'Test shop', displayName: 'Test shop', accent: null, logo: null, website: null, supportEmail: null }
  /** The page on its own invoice, which the test may close, and a payment the wallet sent and nobody can confirm. */
  const paying = async () => {
    const context = await browser.newContext()
    const inv = { status: 'open', checkout: { enabled: true, treasury: null } }
    const p = await open({ kind: 'send' }, { card: 'plan', evm: true, context })
    const q = await p.page.evaluate(() => window.quote)
    const asset = { ...q.asset, name: 'Ether', feeSplit: false, feed: { address: '0x1111111111111111111111111111111111111111', description: 'ETH / USD' } }
    const link = { id: 'link1', title: 'Test', description: null, amount: { type: 'fixed', usd: '1.00', usdCents: '100' }, assets: [asset], state: 'active', stateText: null, expiresAt: null, merchant, nonCustodial: '', checkout: { enabled: true, treasury: null } }
    const invoice = () => ({ id: 'inv1', number: 'T-1', title: 'Test', note: null, usd: '1.00', usdCents: '100', createdAt: q.createdAt, expiresAt: q.createdAt, paidAt: null, cancelledAt: q.createdAt, payment: null, linkId: 'link1', assets: [asset], items: [], recipients: {}, customer: null, dueAt: null, overdue: false, merchant, nonCustodial: '', ...inv })
    const say = (r, v) => r.fulfill({ status: v[0], contentType: 'application/json', body: typeof v[1] === 'string' ? v[1] : JSON.stringify(v[1]) })
    await p.page.route(`**${api}`, (r) => say(r, [200, { invoice: invoice(), viewer: null }]))
    await p.page.route(`**${api}/quote`, (r) => say(r, [200, { quote: { ...q, asset } }]))
    await p.page.route(`**${api}/verify`, (r) => (p.c.verified++, say(r, p.c.verify === 'paid' ? [200, { invoice: { ...invoice(), status: 'paid', paidAt: q.createdAt } }] : p.c.verify)))
    await p.page.route(store ? '**/api/pay/m/l/link1' : '**/api/pay/l/link1', (r) => say(r, [200, { link, viewer: null }]))
    p.c.verify = [202, { error: 'Base does not know this transaction yet.' }]
    const go = (to) => p.page.goto(`${base}/scripts/fixtures/solana-cards.html?evm=1&card=${to}`)
    await go(at)
    await p.page.getByTestId('pay-with-wallet').click()
    await p.page.getByRole('button', { name: 'Pay by EVM wallet' }).click()
    await p.until(/Checking every few seconds/)
    return { p, inv, go, context, link }
  }

  for (const [what, over] of [
    ['expired', { status: 'expired' }],
    ['cancelled', { status: 'cancelled' }],
    ['closed', { checkout: { enabled: false, treasury: null, reason: 'closed' } }],
    ...(store ? [['paused', { checkout: { enabled: false, paused: true, treasury: null } }]] : []),
  ])
    test(`${name}: ${what} while a payment is not confirmed: it is followed on, and nothing sends the person to a second one`, async () => {
      const { p, inv, go, context } = await paying()
      Object.assign(inv, over, what === 'closed' ? { assets: [] } : {})
      await go(at)
      await p.until(/Your payment is still being checked here\. Do not pay again/)
      p.c.verified = 0
      await p.pass(8)
      assert.ok(p.c.verified > 0)
      assert.doesNotMatch(await p.text(), /without a payment|Open the payment link again|Ask for a new one|isn't available|is paused|cannot be paid/)
      assert.ok(await p.page.getByRole('button', { name: 'Pay by EVM wallet' }).isDisabled())
      p.c.verify = 'paid'
      await p.until(/Payment received/)
      await context.close()
    })

  test(`${name}: expired: the normal words are back once the person says nothing was paid`, async () => {
    const { p, inv, go, context } = await paying()
    inv.status = 'expired'
    await go(at)
    await p.until(/still being checked here/)
    await p.page.clock.fastForward(11 * 60_000)
    await p.until(/I did not pay/)
    assert.doesNotMatch(await p.text(), /without a payment/)
    await p.page.getByRole('button', { name: 'I did not pay' }).click()
    await p.page.getByRole('button', { name: 'Yes, nothing was paid' }).click()
    await p.until(/This invoice expired on/)
    await context.close()
  })

  test(`${name}: back on its pay link with that payment open: a warning with a way to it, and Continue still works`, async () => {
    const { p, go, context, link } = await paying()
    const to = store ? '/pay/m/l/link1' : '/pay/l/link1'
    await go(to)
    await p.until(/You have a payment from this link that is still being checked/)
    assert.ok(await p.page.getByTestId('link-continue').isEnabled())
    link.state = 'used-up' // also where the link takes no more payments
    await go(to)
    await p.until(/You have a payment from this link that is still being checked/)
    await p.page.getByRole('link', { name: 'See that payment' }).click()
    await p.until(/Checking every few seconds/)
    p.c.verify = 'paid'
    await p.until(/Payment received/)
    link.state = 'active'
    await go(to)
    await p.until(/Continue to payment/)
    assert.doesNotMatch(await p.text(), /still being checked/)
    await context.close()
  })

  test(`${name}: an "OK" nobody can read, or without the payment in it, is not "paid"`, async () => {
    const { p, context } = await paying()
    for (const body of ['<html>', 'null', '{}', { invoice: { id: 'inv1', status: 'open' } }]) {
      p.c.verify = [200, body]
      p.c.verified = 0
      await p.pass(14)
      assert.ok(p.c.verified > 0)
      assert.match(await p.text(), /The payment could not be checked just now/)
      assert.ok(await p.page.getByRole('button', { name: 'Pay by EVM wallet' }).isDisabled())
    }
    p.c.verify = 'paid'
    await p.until(/Payment received/)
    await context.close()
  })
}

test('plan: an "OK" without the payment in it is not "paid"', async () => {
  const p = await open({ kind: 'send' }, { card: 'plan', evm: true })
  await p.page.getByRole('button', { name: /^Pay with (a )?wallet$/ }).click()
  await p.page.getByRole('button', { name: 'Pay by EVM wallet' }).click()
  p.c.verify = [200, {}]
  await p.pass(8)
  assert.doesNotMatch(await p.text(), /PAID IN FULL/)
  assert.ok(await p.page.getByRole('button', { name: 'Pay by EVM wallet' }).isDisabled())
  p.c.verify = [200, { payment: {} }]
  await p.until(/PAID IN FULL/)
  await p.page.close()
})

test('plan: an hour of waiting stays under the 60 questions the site takes', async () => {
  const p = await open({ kind: 'send' }, { card: 'plan', evm: true })
  await p.page.getByRole('button', { name: /^Pay with (a )?wallet$/ }).click()
  await p.page.getByRole('button', { name: 'Pay by EVM wallet' }).click()
  await p.until(/Checking every few seconds/)
  for (let i = 0; i < 360; i++) {
    await p.page.clock.runFor(10_000)
    await p.page.waitForTimeout(10)
  }
  assert.ok(p.c.verified >= 30 && p.c.verified <= 59, String(p.c.verified))
  await p.page.close()
})

test('plan: signed out while a payment is checked: the console goes away, and after signing in the payment is still followed', async () => {
  const p = await open({ kind: 'send' }, { card: 'console', evm: true })
  const pay = () => p.page.getByRole('button', { name: 'Pay by EVM wallet' })
  await p.page.getByRole('button', { name: /^Pay with (a )?wallet$/ }).click()
  await pay().click()
  await p.until(/Checking every few seconds/)
  p.c.verify = [401, { error: 'Not signed in.' }]
  await p.until(/SIGNED OUT/)
  p.c.verify = [202, { error: 'Base does not know this transaction yet.' }]
  await p.page.getByRole('button', { name: 'Sign in' }).click()
  await p.until(/Checking every/)
  assert.ok(await pay().isDisabled())
  p.c.verify = [200, { payment: {} }]
  await p.until(/PAID IN FULL/)
  assert.equal(await p.asked(), 1)
  await p.page.close()
})

test('plan: an unclear payment for one plan does not shut another plan', async () => {
  const context = await browser.newContext()
  const pro = await open({ kind: 'send', fail: { message: 'timeout' } }, { card: 'plan', context, evm: true })
  await pro.page.getByRole('button', { name: /^Pay with (a )?wallet$/ }).click()
  await pro.page.getByRole('button', { name: 'Pay by EVM wallet' }).click()
  await pro.until(/Do not pay again/)
  const team = await open({ kind: 'send' }, { card: 'plan', context, evm: true, plan: 'team' })
  await team.page.getByRole('button', { name: /^Pay with (a )?wallet$/ }).click()
  assert.ok(await team.page.getByRole('button', { name: 'Pay by EVM wallet' }).isEnabled())
  await context.close()
})

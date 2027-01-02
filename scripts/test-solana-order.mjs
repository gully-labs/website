// The check of a RouterHouse Solana order before the wallet opens (src/components/swap/solanaOrder.ts; node strips the types).
// The orders are RouterHouse's own set: real recorded orders, and the same orders with one thing changed. None was signed or sent.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { test } from 'node:test'
import { MAX_ROUTER_FEE_BPS, readSolanaOrder, SOLANA_DEXES } from '../src/components/swap/solanaOrder.ts'
import { failedWords } from '../src/components/solana/rpc.ts'
import { rhQuery } from '../src/components/swap/routerhouse.ts'

const at = (p) => new URL(p, import.meta.url)
const sha = (p) => createHash('sha256').update(fs.readFileSync(at(p))).digest('hex')
const { good, bad } = JSON.parse(fs.readFileSync(at('./fixtures/routerhouse-solana-orders.json'), 'utf8'))
const DEC = { So11111111111111111111111111111111111111112: 9, EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: 6, DpyVL7crxmDAgKuCZ6heGVkPzGAWyx7fkRDRrASadeep: 6 }
const ask = (a) => ({ taker: a.taker, inputMint: a.inputMint, outputMint: a.outputMint, amount: a.amount, shownMin: a.minOutAmount, decimals: a.decimals ?? { input: DEC[a.inputMint] ?? 6, output: DEC[a.outputMint] ?? 6 } })
const answer = (x, over = {}) => ({ inAmount: x.ask.amount, outAmount: x.ask.minOutAmount, minOutAmount: x.ask.minOutAmount, gullyFee: x.ask.routerFee, platformFee: null, transaction: x.transaction, ...over })
const plain = good.filter((x) => !x.ask.siteFee)
const order = good.find((x) => x.name === 'usdc-sol')

test("RouterHouse's reader and its orders are the files RouterHouse reviewed", () => {
  assert.equal(sha('../src/components/swap/vendor/routerhouse-solana-check.mjs'), 'ea2786e6645359cd1e464db1ffc7267ca8bd337b6a367683c493a6e902aa6871')
  assert.equal(bad.length, 75)
})

test('honest orders of every venue pass', async () => {
  assert.ok(plain.length === 12)
  for (const x of plain) assert.equal((await readSolanaOrder(answer(x), ask(x.ask))).transaction, x.transaction, x.name)
})

test('an order with a fee for a site is never signed here: this page asks for none', async () => {
  for (const x of good.filter((g) => g.ask.siteFee)) {
    await assert.rejects(readSolanaOrder(answer(x), ask(x.ask)), /Nothing was sent/, x.name)
    await assert.rejects(readSolanaOrder(answer(x, { platformFee: x.ask.siteFee }), ask(x.ask)), /did not ask for/, x.name)
  }
})

test('every changed order is refused', async () => {
  for (const x of bad) {
    // next to a page that names a site's fee, a missing one is wrong; this page never names one, so for it the order is honest
    if (x.name === 'the site fee was dropped') continue
    await assert.rejects(readSolanaOrder(answer(x), ask(x.ask)), /Nothing was sent/, x.name)
  }
})

test('the words of the answer are held to the screen', async () => {
  const q = ask(order.ask)
  const no = (over, why, asked = q) => assert.rejects(readSolanaOrder(answer(order, over), asked), why)
  await no({ transaction: null }, /could not build/)
  await no({ minOutAmount: undefined }, /no minimum/)
  await no({ minOutAmount: '0' }, /no minimum/)
  await no({}, /less than shown/, { ...q, shownMin: String((BigInt(q.shownMin) * 1006n) / 1000n) })
  await no({ gullyFee: { ...order.ask.routerFee, feeBps: undefined } }, /0\.15 %/)
  await no({ gullyFee: { ...order.ask.routerFee, feeBps: MAX_ROUTER_FEE_BPS + 1 } }, /0\.15 %/)
  await no({}, /Nothing was sent/, { ...q, amount: String(BigInt(q.amount) - 1n) })
  await no({}, /Nothing was sent/, { ...q, taker: '11111111111111111111111111111112' })
  // a price that moved a little goes on, with its own minimum for the screen
  const r = await readSolanaOrder(answer(order), { ...q, shownMin: String((BigInt(q.shownMin) * 1003n) / 1000n) })
  assert.equal(r.minOut, BigInt(order.ask.minOutAmount))
})

test('only venues the reader knows are asked for; the card reads the order and runs it before the wallet', () => {
  assert.match(SOLANA_DEXES, /Raydium CLMM/)
  const q = rhQuery({ chainId: 'solana', inputToken: 'a', outputToken: 'b', amount: '1', dexes: SOLANA_DEXES })
  assert.equal(q.get('dexes'), SOLANA_DEXES)
  const card = fs.readFileSync(at('../src/components/swap/SolanaSwap.tsx'), 'utf8')
  const steps = ['await rhOrder(', 'await readSolanaOrder(', 'await testRun(', 'await signAndSend('].map((s) => card.indexOf(s))
  assert.ok(steps.every((v) => v > 0) && steps.every((v, i) => !i || v > steps[i - 1]), String(steps))
  assert.ok(card.includes('fromBase64(order.transaction)'), 'the wallet gets the bytes that were read')
})

test('a failed test run is said in the words of its cause', () => {
  assert.match(failedWords({ InstructionError: [3, { Custom: 1 }] }), /not hold enough/)
  assert.match(failedWords('AccountNotFound'), /not hold enough/)
  assert.match(failedWords({ InstructionError: [3, { Custom: 17 }] }), /frozen/)
  assert.match(failedWords({ InstructionError: [4, { Custom: 6022 }] }), /price may have moved/)
})

// The check of a RouterHouse Solana order before the wallet opens (src/components/swap/solanaOrder.ts; node strips the types).
// The orders are RouterHouse's own set: real recorded orders, and the same orders with one thing changed. None was signed or sent.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { test } from 'node:test'
import { MAX_ROUTER_FEE_BPS, readSolanaOrder, refusedWords, SOLANA_DEXES } from '../src/components/swap/solanaOrder.ts'
import { b58encode } from '../src/components/solana/tx.ts'
import { failedWords, maybeSent, sendSigned } from '../src/components/solana/rpc.ts'
import { fmtLeast, mintFacts, SAME, sameScale, shownPerToken, toRawAmount, toShown } from '../src/components/swap/shownAmount.ts'
import { rhMessage, rhQuery } from '../src/components/swap/routerhouse.ts'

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
  await no({ gullyFee: { ...order.ask.routerFee, feeBps: undefined } }, /0\.15 %/)
  await no({ gullyFee: { ...order.ask.routerFee, feeBps: MAX_ROUTER_FEE_BPS + 1 } }, /0\.15 %/)
  await no({}, /Nothing was sent/, { ...q, amount: String(BigInt(q.amount) - 1n) })
  await no({}, /Nothing was sent/, { ...q, taker: '11111111111111111111111111111112' })
  // RouterHouse answers a price it will not trade with an amount and a transaction: its own no counts
  await no({ fairPrice: { verdict: 'refuse', text: 'This token trades 9 % over its fair price.' } }, /will not trade this.*9 % over/)
  await no({ tradable: false }, /will not trade this/)
  for (const verdict of ['ok', 'warn', undefined]) assert.equal(refusedWords({ fairPrice: { verdict } }), null)
  // one unit under the minimum on the screen is said, so the card can ask again; the same or more is not
  const at = (d) => readSolanaOrder(answer(order), { ...q, shownMin: String(BigInt(q.shownMin) + d) })
  assert.deepEqual(await Promise.all([1n, 0n, -1n].map(async (d) => (await at(d)).lower)), [true, false, false])
  const r = await at(1n)
  assert.equal(r.minOut, BigInt(order.ask.minOutAmount))
  assert.ok(r.networkLamports >= 5000n && r.networkLamports <= 5_005_000n, String(r.networkLamports))
  assert.equal(typeof r.opensAccount, 'boolean')
})

const mint = (state, over = {}) => ({ owner: 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb', data: { parsed: { type: 'mint', info: { decimals: 8, extensions: state ? [{ extension: 'scaledUiAmountConfig', state }] : [] } } }, ...over })

test('a stock wallets show as x10: one typed is a tenth of a token, all is all', () => {
  const due = { multiplier: '1.0', newMultiplier: '10.0', newMultiplierEffectiveTimestamp: 1763337300 }
  const ten = mintFacts(mint(due), 1798848000).scale // NFLXx as it was on 2027-01-01
  const bal = 100_000_000n // one token on chain
  assert.equal(shownPerToken(ten), 10)
  assert.equal(toShown(bal, ten), 1_000_000_000n) // the wallet shows 10
  assert.equal(toRawAmount(100_000_000n, ten, bal), 10_000_000n) // "sell 1" of 10 sells a tenth, not all
  assert.equal(toRawAmount(1_000_000_000n, ten, bal), bal) // Max
  assert.equal(shownPerToken(mintFacts(mint(due), 1763337299).scale), null) // before the split
  assert.ok(!sameScale(mintFacts(mint(due), 1763337299).scale, ten))
})

test('a multiplier under one, one with many digits, and balances that do not divide: never more than typed or held', () => {
  const half = mintFacts(mint({ multiplier: '0.5111362527152737', newMultiplier: '0.5111362527152737', newMultiplierEffectiveTimestamp: 0 }), 1).scale
  for (const held of [1n, 3n, 99_999_999n, 123_456_789_012n]) {
    assert.equal(toRawAmount(toShown(held, half), half, held), held)
    for (const typed of [1n, 7n, 50_000_001n]) {
      const raw = toRawAmount(typed, half, held)
      assert.ok(raw === held || toShown(raw, half) <= typed)
    }
  }
  assert.equal(shownPerToken(mintFacts(mint({ multiplier: '1.001117043409694' })).scale), null) // NVDAx: under 1 %, no note
})

test('a token whose shown amount cannot be told is not traded; ordinary ones are one to one', () => {
  assert.deepEqual(mintFacts(mint(null)), { dec: 8, scale: SAME })
  assert.deepEqual(mintFacts(mint(null, { owner: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA' })), { dec: 8, scale: SAME })
  const ext = (extension) => ({ ...mint(null), data: { parsed: { type: 'mint', info: { decimals: 8, extensions: [{ extension }] } } } })
  for (const bad of [null, undefined, {}, mint(null, { owner: '11111111111111111111111111111111' }), ext('interestBearingConfig'), ext('unparseableExtension'), ext('scaledUiAmountConfig'), mint({ multiplier: '0' }), mint({ multiplier: '-1' }), mint({ multiplier: 'NaN' }), mint({ multiplier: '1e3' }), { ...mint(null), data: { parsed: { type: 'account', info: { decimals: 8 } } } }]) assert.equal(mintFacts(bad), null, JSON.stringify(bad))
})

test('a minimum is cut, never rounded up', () => {
  assert.equal(fmtLeast('1234.99999'), '1,234.9999')
  assert.equal(fmtLeast('0.0229999'), '0.022999')
  assert.equal(fmtLeast('0.00000009'), '0.00000009')
  assert.equal(fmtLeast('5'), '5')
})

test('a busy RouterHouse is said as busy; a lost answer after signing counts as sent', () => {
  for (const c of ['SOLANA_UNAVAILABLE', 'SOLANA_READ_BUDGET', 'SOLANA_TOO_FAST']) assert.match(rhMessage(503, { error: { code: c } }).message, /busy.*try again in a few seconds/i, c)
  for (const m of ['Solana could not be reached through this site just now.', 'Solana RPC answered 502.', 'This transaction has already been processed']) assert.ok(maybeSent(new Error(m)), m)
  for (const m of ['Transaction simulation failed: custom program error', 'Too many requests from this address. Wait a minute.', 'Blockhash not found']) assert.ok(!maybeSent(new Error(m)), m)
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

test('a signed payment whose answer is lost gives its own signature to look for; a clear no is an error', async () => {
  const signed = Uint8Array.from({ length: 200 }, (_, i) => (i === 0 ? 1 : i))
  const own = b58encode(signed.slice(1, 65))
  const real = globalThis.fetch
  const answer = (status, body) => () => Promise.resolve(new Response(body, { status }))
  try {
    for (const lost of [() => Promise.reject(new TypeError('offline')), answer(502, JSON.stringify({ error: { message: 'Solana could not be reached just now.' } })), answer(504, '<html>')]) {
      globalThis.fetch = lost
      assert.equal(await sendSigned(signed), own)
    }
    globalThis.fetch = answer(200, JSON.stringify({ result: 'sig' }))
    assert.equal(await sendSigned(signed), 'sig')
    globalThis.fetch = answer(200, JSON.stringify({ error: { message: 'Transaction simulation failed: insufficient funds' } }))
    await assert.rejects(sendSigned(signed), /insufficient funds/)
  } finally {
    globalThis.fetch = real
  }
  for (const f of ['solana/SolanaPayWallet.tsx', 'swap/SolanaSwap.tsx']) assert.match(fs.readFileSync(at(`../src/components/${f}`), 'utf8'), /, sendSigned\)/, f)
})

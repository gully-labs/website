// What counts as "not sent" once a wallet was asked, and when an order has run out (src/components/solana/send.ts). No network.
import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { askWallet, declined, follow, NotSent } from '../src/components/solana/send.ts'
import { b58encode } from '../src/components/solana/tx.ts'
import { pauseMs, verdict } from '../src/components/solana/payWait.ts'
import { askEvm, contractWallet } from '../src/components/pay/sendEvm.ts'
import { askOnce, openOrder, watchOrder } from '../src/components/solana/hold.ts'
import { impactPct } from '../src/components/swap/routerhouse.ts'

const real = globalThis.fetch
afterEach(() => void (globalThis.fetch = real))
const signed = Uint8Array.from({ length: 200 }, (_, i) => (i === 0 ? 1 : i))
const own = b58encode(signed.slice(1, 65))
const reply = (status, body) => () => Promise.resolve(new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }))
const signs = { features: { 'solana:signTransaction': { signTransaction: async () => [{ signedTransaction: signed }] } } }
const sends = (f) => ({ features: { 'solana:signAndSendTransaction': { signAndSendTransaction: f } } })
const fails = (e) => sends(() => Promise.reject(e))

test('a signed order is looked for by its own signature, whatever the nodes answered', async () => {
  const answers = {
    offline: () => Promise.reject(new TypeError('offline')),
    'no node': reply(502, { error: { message: 'Solana could not be reached just now.' } }),
    'not JSON': reply(504, '<html>'),
    'node 1 took it, node 2 knows the block no more': reply(200, { error: { message: 'Transaction simulation failed: Blockhash not found' } }),
    'a failed preflight': reply(200, { error: { message: 'Transaction simulation failed: insufficient funds' } }),
    sent: reply(200, { result: own }),
  }
  for (const [name, f] of Object.entries(answers)) {
    globalThis.fetch = f
    assert.equal(await askWallet(signs, {}, signed), own, name)
  }
  globalThis.fetch = reply(429, { error: { code: 429, message: 'Too many requests from this address. Wait a minute.' } })
  await assert.rejects(askWallet(signs, {}, signed), (e) => e instanceof NotSent && /nothing was sent/.test(e.message))
})

test('a wallet that sends by itself: only a clear decline by the person means not sent', async () => {
  for (const e of [Object.assign(new Error('x'), { code: 4001 }), new Error('User rejected the request.'), new Error('Approval Denied'), new Error('The request was declined by the user')]) {
    assert.ok(declined(e), e.message)
    await assert.rejects(askWallet(fails(e), {}, signed), (x) => x instanceof NotSent && /declined/.test(x.message))
  }
  for (const m of ['Blockhash not found', 'Transaction rejected', 'Request was cancelled: timeout', 'User account 5tz rejected by program', 'Access denied', 'Internal error', ''])
    assert.equal(await askWallet(fails(new Error(m)), {}, signed), null, m)
  assert.equal(await askWallet(sends(async () => []), {}, signed), null, 'no answer in it')
  assert.equal(await askWallet(sends(async () => [{ signature: new Uint8Array(3) }]), {}, signed), null, 'not a signature')
  assert.equal(await askWallet(sends(async () => [{ signature: signed.slice(1, 65) }]), {}, signed), own)
  await assert.rejects(askWallet({ features: {} }, {}, signed), NotSent)
})

/** A chain at `height`; the finalized one is 32 behind; `s` = what it knows of the order. */
const chain = (c) => async (_, init) => {
  const { method, params } = JSON.parse(init.body)
  if (c.down) throw new TypeError('offline')
  const fin = params.at(-1)?.commitment === 'finalized'
  const body = method === 'getLatestBlockhash' ? { context: { slot: c.height + 1000 - (fin ? 32 : 0) }, value: { blockhash: 'x', lastValidBlockHeight: c.height + 150 - (fin ? 32 : 0) } } : { context: { slot: c.statusSlot ?? c.height + 1000 }, value: [c.s ?? null] }
  return new Response(JSON.stringify({ result: body }))
}

test('an order ends when it is in a block, or when the chain is past its last one', async () => {
  const c = { height: 1000 }
  globalThis.fetch = chain(c)
  const f = follow(own)
  const k = async () => (await f()).k
  assert.equal(await k(), 'waiting')
  c.height = 1213 // the finalized chain stands at its last possible block
  c.height += 1
  assert.equal(await k(), 'waiting')
  c.height += 1
  c.statusSlot = 5
  assert.equal(await k(), 'waiting', 'a node that lags behind cannot say it is over')
  delete c.statusSlot
  c.down = true
  assert.equal(await k(), 'waiting', 'no answer is no answer')
  c.down = false
  c.s = { confirmationStatus: 'processed', err: { x: 1 } }
  assert.deepEqual(await f(), { k: 'waiting', seen: true }, 'not final yet, failed or not')
  c.s = { confirmationStatus: 'confirmed', err: { x: 1 } }
  assert.equal(await k(), 'failed')
  c.s = { confirmationStatus: 'confirmed', err: null }
  assert.equal(await k(), 'landed')
  c.s = null
  assert.equal(await k(), 'gone')
})

test('without a signature an order ends only by running out', async () => {
  const c = { height: 1000, s: { confirmationStatus: 'finalized', err: null } }
  globalThis.fetch = chain(c)
  const f = follow(null)
  assert.equal((await f()).k, 'waiting')
  c.height = 1214
  assert.equal((await f()).k, 'waiting')
  c.height = 1215
  assert.equal((await f()).k, 'gone')
})

test('a price impact nobody gave is unknown, not zero', () => {
  for (const o of [{}, { priceImpactBps: null }, { priceImpactBps: '', priceImpactPct: null }]) assert.equal(impactPct(o), null)
  assert.equal(impactPct({ priceImpactBps: 0 }), 0)
  assert.equal(impactPct({ priceImpactBps: 150 }), 1.5)
})

test('only paid, failed or the wrong payment ends the wait for a payment', () => {
  const v = (status, error = '') => verdict({ ok: status < 300 && status > 0, status, error })
  assert.equal(v(200), 'paid')
  for (const x of [202, 0, 429, 500, 502, 503, 504, 408]) assert.equal(v(x), 'wait', String(x))
  assert.equal(v(409, 'This transaction is being checked already.'), 'wait')
  assert.equal(v(409, 'This invoice is paid already.'), 'held')
  for (const x of [401, 404]) assert.equal(v(x), 'held', String(x))
  assert.equal(v(422, 'Too late. Write to team@gullylabs.xyz with the hash.'), 'held')
  for (const x of [400, 422]) assert.equal(v(x), 'ended', String(x))
})

test('an EVM wallet: only a clear no, or an error from before the prompt, is "not sent"', async () => {
  const err = (name, message, more = {}) => Object.assign(new Error(message), { name, ...more })
  const ask = (e) => askEvm(() => Promise.reject(e))
  const hash = '0x' + 'a'.repeat(64)
  assert.equal(await askEvm(async () => hash), hash)
  assert.equal(await askEvm(async () => undefined), null)
  for (const e of [err('Error', 'x', { code: 4001 }), err('TransactionExecutionError', 'x', { cause: err('UserRejectedRequestError', 'y') }), err('ChainMismatchError', 'x'), err('ConnectorNotConnectedError', 'x')]) await assert.rejects(ask(e), NotSent, e.name)
  for (const m of ['transaction rejected by the node', 'Request cancelled: connection lost', 'replacement denied', 'insufficient funds', 'timeout']) assert.equal(await ask(err('TransactionExecutionError', m, { cause: err('InternalRpcError', m, { code: -32603 }) })), null, m)
})

test('an order is written down before the wallet is asked; only "not sent" lets another one be asked', async () => {
  let answer
  const first = askOnce('t', 1, () => new Promise((ok) => (answer = ok)))
  await new Promise((ok) => setTimeout(ok, 5))
  assert.equal(openOrder('t').s, 'asking')
  const never = () => assert.fail('asked twice')
  assert.equal(await askOnce('t', 2, never), null)
  answer(own)
  assert.deepEqual([(await first).sig, openOrder('t').s], [own, 'open'])
  assert.equal(await askOnce('t', 2, never), null)
  globalThis.fetch = chain({ height: 1, s: { confirmationStatus: 'confirmed', err: null } })
  assert.equal((await watchOrder('t', () => true, () => {})).s, 'landed')
  assert.equal(openOrder('t'), null)
  await assert.rejects(askOnce('t', 3, () => Promise.reject(new NotSent('no'))), NotSent)
  assert.equal(openOrder('t'), null)
  assert.equal((await askOnce('t', 4, () => Promise.reject(new Error('?')))).sig, null)
  assert.equal(await askOnce('t', 5, never), null)
})

test('a contract wallet is told from an ordinary one, also from one that lends itself code', () => {
  assert.deepEqual([undefined, null, '0x', '0xef0100' + '1'.repeat(40), '0x6080604052'].map(contractWallet), [false, false, false, false, true])
})

test('an hour of asking about one payment stays under 60 questions', () => {
  let t = 0
  let n = 0
  for (; t < 3_600_000; n++) t += pauseMs(t, t >= 600_000, false)
  assert.ok(n > 30 && n < 60, String(n))
  assert.equal(pauseMs(90_000, false, true), 6_000)
})

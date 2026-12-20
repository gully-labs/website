// Fork test of the stock-page swap through RouterHouse (owner 2026-12-20: RouterHouse only). Needs an anvil fork of the
// chain at ANVIL (default http://127.0.0.1:18555) and the live API. For each chain/token it: funds a fresh taker on the
// fork, asks the live /v1/order exactly as the swap card does (Gully Labs fee 30 bps to the Gully Labs Safe), runs the
// card's pre-wallet check, sends the transaction on the fork, and checks the result: tokens received >= minOut, the
// Safe received the Gully Labs fee, then the sell back (exact approval, nothing approved after).
//   docker run -d --rm --network host ghcr.io/foundry-rs/foundry:v1.8.1 "anvil --fork-url <rpc> --host 127.0.0.1 --port 18555"
//   CHAIN=4663 TOKEN=0x... node --experimental-strip-types scripts/fork-routerhouse-swap.mjs
import assert from 'node:assert/strict'
import { checkEvmOrder, feeFrom, NATIVE, RH_API, RH_ROUTER, rhQuery } from '../src/components/swap/routerhouse.ts'

const ANVIL = process.env.ANVIL ?? 'http://127.0.0.1:18555'
const CHAIN = Number(process.env.CHAIN ?? 4663)
const TOKEN = process.env.TOKEN ?? '0xd0601CE157Db5bdC3162BbaC2a2C8aF5320D9EEC'
const SAFE = '0xCaf7C1ce6F234bED687264cBE6210a4ab5c12fd6'
// RouterHouse simulates every order against the REAL chain, so the buyer must hold the coin there and the seller the
// token (the fork then runs the same transaction). BUYER: an address with a little of the native coin; the seller is
// found from recent Transfer logs (an EOA holding the token) unless SELLER is set.
const TAKER = process.env.BUYER ?? '0xaa8d13774647880197cb8475af1dcc102d71e465'
const IN = BigInt(process.env.AMOUNT ?? '500000000000000') // 0.0005 of the native coin
const fee = feeFrom('30', SAFE)

let id = 0
async function rpc(method, params = []) {
  const r = await fetch(ANVIL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) })
  const j = await r.json()
  if (j.error) throw new Error(`${method}: ${j.error.message}`)
  return j.result
}
const hex = (n) => '0x' + BigInt(n).toString(16)
const balOf = async (token, who) => (token === NATIVE ? BigInt(await rpc('eth_getBalance', [who, 'latest'])) : BigInt(await rpc('eth_call', [{ to: token, data: '0x70a08231' + who.slice(2).toLowerCase().padStart(64, '0') }, 'latest'])))
const allowance = async (token, owner, spender) => BigInt(await rpc('eth_call', [{ to: token, data: '0xdd62ed3e' + owner.slice(2).toLowerCase().padStart(64, '0') + spender.slice(2).toLowerCase().padStart(64, '0') }, 'latest']))
async function send(tx, from = TAKER) {
  const hash = await rpc('eth_sendTransaction', [{ from, to: tx.to, data: tx.data, value: hex(tx.value ?? 0), gas: hex(3_000_000) }])
  let rc = null
  for (let i = 0; i < 30 && !rc; i++) {
    rc = await rpc('eth_getTransactionReceipt', [hash])
    if (!rc) await new Promise((ok) => setTimeout(ok, 500))
  }
  assert.equal(rc?.status, '0x1', `tx ${hash} reverted`)
  return rc
}
async function order(p) {
  // checkFunds=false: the taker's balance exists only on the fork, RouterHouse reads the real chain.
  const { batch, ...rest } = p
  const q = rhQuery(rest, fee)
  q.set('checkFunds', 'false')
  if (batch) q.set('batch', 'true')
  // VENUES: pin the venue on a fork whose hardfork cannot run every venue (anvil's Robinhood fork runs as shanghai,
  // which has no transient storage; Ramses CL needs it, so it reverts on the fork only).
  if (process.env.VENUES) q.set('venues', process.env.VENUES)
  const r = await fetch(`${RH_API}/v1/order?${q}`)
  const j = await r.json()
  assert.ok(r.ok && !j.error, `order refused: ${JSON.stringify(j.error ?? j).slice(0, 300)}`)
  return j
}

const chainId = Number(await rpc('eth_chainId'))
assert.equal(chainId, CHAIN, 'the fork is of the expected chain')
await rpc('anvil_impersonateAccount', [TAKER])
// Gas only on the fork (the real balance already covers the swap: RouterHouse simulated it).
await rpc('anvil_setBalance', [TAKER, hex(BigInt(await rpc('eth_getBalance', [TAKER, 'latest'])) + 10n ** 17n)])

// Buy
const buy = { chainId: CHAIN, inputToken: NATIVE, outputToken: TOKEN, amount: IN.toString(), taker: TAKER }
const ob = await order(buy)
assert.equal(checkEvmOrder(ob, buy), null, 'the buy passes the card check')
assert.equal(ob.platformFee?.supported, true, 'the Gully Labs fee is accepted on this chain')
assert.equal(ob.platformFee?.recipient?.toLowerCase(), SAFE.toLowerCase(), 'the Gully Labs fee goes to the Gully Labs Safe')
console.log(`buy: ${ob.inAmount} wei for >= ${ob.minOutAmount} (route ${ob.route?.venue}, fair price ${ob.fairPrice?.verdict ?? 'n/a'}: ${ob.fairPrice?.text ?? ''})`)
const safe0 = await balOf(NATIVE, SAFE)
const tok0 = await balOf(TOKEN, TAKER)
await send(ob.transaction)
const got = (await balOf(TOKEN, TAKER)) - tok0
const safeGot = (await balOf(NATIVE, SAFE)) - safe0
console.log(`buy on fork: received ${got}, Safe +${safeGot} wei (quoted fee ${ob.platformFee.amount})`)
assert.ok(got >= BigInt(ob.minOutAmount), 'received at least the minimum')
assert.ok(safeGot === BigInt(ob.platformFee.amount) || safeGot > 0n, 'the Safe received the Gully Labs fee')

// Sell back, from a real holder of the token (impersonated on the fork)
async function findHolder() {
  if (process.env.SELLER) return process.env.SELLER
  const head = BigInt(await rpc('eth_blockNumber'))
  const topic = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'
  const step = BigInt(process.env.LOG_CHUNK ?? 5_000)
  for (let to = head, i = 0; i < Number(process.env.LOG_STEPS ?? 40) && to > 0n; i++, to -= step) {
    const logs = await rpc('eth_getLogs', [{ address: TOKEN, topics: [topic], fromBlock: hex(to > step ? to - step + 1n : 0n), toBlock: hex(to) }]).catch(() => [])
    for (const l of logs.reverse()) {
      const who = '0x' + l.topics[2].slice(26)
      if (who.toLowerCase() === TAKER.toLowerCase() || (await rpc('eth_getCode', [who, 'latest'])) !== '0x') continue
      const b = await balOf(TOKEN, who)
      if (b > 0n && (await balOf(NATIVE, who)) > 0n) return who
    }
  }
  return null
}
const seller = await findHolder()
if (!seller) {
  console.log(`no EOA holder of ${TOKEN} found in recent logs: sell not fork-tested`)
  console.log(`FORK OK (buy only) chain ${CHAIN} token ${TOKEN}`)
  process.exit(0)
}
await rpc('anvil_impersonateAccount', [seller])
await rpc('anvil_setBalance', [seller, hex(10n ** 18n)])
const sellAmt = (await balOf(TOKEN, seller)) / 2n
const sell = { chainId: CHAIN, inputToken: TOKEN, outputToken: NATIVE, amount: sellAmt.toString(), taker: seller }
let os = await order(sell)
assert.equal(checkEvmOrder(os, sell), null, 'the sell passes the card check')
assert.equal(os.transaction, null, 'a sell first asks for the approval')
for (const a of os.approvals) await send(a.transaction, seller)
assert.equal(await allowance(TOKEN, seller, RH_ROUTER), sellAmt, 'the approval is for the exact amount')
// RouterHouse simulates against the real chain, where this approval does not exist; batch=true has it simulate the
// approval and the swap together and returns both calls (the swap is the call to the router).
os = await order({ ...sell, batch: true })
const swapCall = (os.batch?.calls ?? []).find((c) => c.to?.toLowerCase() === RH_ROUTER)
assert.ok(swapCall, `the batch has the swap call: ${JSON.stringify(os.batch ?? os).slice(0, 300)}`)
os.transaction = { ...swapCall, value: swapCall.value ?? '0' }
assert.equal(checkEvmOrder({ ...os, approvals: [] }, sell), null)
const eth0 = await balOf(NATIVE, seller)
const rc = await send(os.transaction, seller)
const gas = BigInt(rc.gasUsed) * BigInt(rc.effectiveGasPrice)
const ethGot = (await balOf(NATIVE, seller)) - eth0 + gas
console.log(`sell on fork: ${sellAmt} for ${ethGot} wei (min ${os.minOutAmount})`)
assert.ok(ethGot >= BigInt(os.minOutAmount), 'received at least the minimum')
assert.equal(await allowance(TOKEN, seller, RH_ROUTER), 0n, 'nothing stays approved after the swap')
console.log(`FORK OK chain ${CHAIN} token ${TOKEN}`)

// Reads a Safe execution back from Base and says which payout lines it paid (owner "2 yes", 2026-12-21).
// The portal never sends: after the owner's Safe executes a pay run, the transaction is read from chain and every line is
// matched to a call the Marketing Safe made in it. Nothing is marked paid from a pasted claim alone:
//   - the receipt succeeded and the Marketing Safe emitted ExecutionSuccess in it (and no ExecutionFailure);
//   - the transaction input is decoded down to the Safe's own calls: execTransaction (also nested, when the Master Safe
//     executes the Marketing Safe's transaction) and MultiSend batches (the Transaction Builder's delegatecall);
//   - a token line needs the transfer(wallet, amount) call AND the token's Transfer log from the Safe in the receipt;
//   - a native ETH line needs a plain call from the Safe to the wallet with exactly that value.
import { keccak256Hex } from './vendor/evm-sig.mjs'
import { onBase, rpc } from './chain.mjs'

const sel = (sig) => keccak256Hex(new TextEncoder().encode(sig)).slice(0, 10)
const topic = (sig) => keccak256Hex(new TextEncoder().encode(sig))
export const SEL = {
  execTransaction: sel('execTransaction(address,uint256,bytes,uint8,uint256,uint256,uint256,address,address,bytes)'),
  multiSend: sel('multiSend(bytes)'),
  transfer: sel('transfer(address,uint256)'),
}
export const TOPIC = {
  success: topic('ExecutionSuccess(bytes32,uint256)'),
  failure: topic('ExecutionFailure(bytes32,uint256)'),
  transfer: topic('Transfer(address,address,uint256)'),
}
const lc = (a) => String(a ?? '').toLowerCase()
const strip = (h) => lc(h).replace(/^0x/, '')
const wordAt = (hex, i) => hex.slice(i * 64, i * 64 + 64)
const addrOf = (w) => '0x' + w.slice(24)
const big = (w) => BigInt('0x' + (w || '0'))

/** execTransaction calldata -> { to, value, data, operation } (hex without the selector is `body`). */
export function decodeExec(data) {
  const body = strip(data).slice(8)
  const to = addrOf(wordAt(body, 0))
  const value = big(wordAt(body, 1))
  const off = Number(big(wordAt(body, 2))) * 2
  const len = Number(big(body.slice(off, off + 64))) * 2
  const inner = '0x' + body.slice(off + 64, off + 64 + len)
  const operation = Number(big(wordAt(body, 3)))
  return { to, value, data: inner, operation }
}
/** multiSend(bytes) calldata -> [{ operation, to, value, data }] (the packed encoding of Safe's MultiSend). */
export function decodeMultiSend(data) {
  const body = strip(data).slice(8)
  const off = Number(big(wordAt(body, 0))) * 2
  const len = Number(big(body.slice(off, off + 64))) * 2
  const packed = body.slice(off + 64, off + 64 + len)
  const out = []
  for (let i = 0; i < packed.length; ) {
    const operation = parseInt(packed.slice(i, i + 2), 16)
    const to = '0x' + packed.slice(i + 2, i + 42)
    const value = big(packed.slice(i + 42, i + 106))
    const dlen = Number(big(packed.slice(i + 106, i + 170))) * 2
    out.push({ operation, to, value, data: '0x' + packed.slice(i + 170, i + 170 + dlen) })
    i += 170 + dlen
  }
  return out
}
const isSel = (data, s) => lc(data).startsWith(s)

/**
 * Every call made in a transaction, as { from, to, value, data }, unwrapping Safe executions and MultiSend batches.
 * `from` is the account that makes the call (for a Safe's call: the Safe). Depth-limited; anything that does not decode
 * stays a plain call (it can then match nothing).
 */
export function callsOf({ from, to, value = 0n, data = '0x' }, depth = 0) {
  const here = { from: lc(from), to: lc(to), value: BigInt(value), data: lc(data || '0x') }
  if (depth > 6) return [here]
  try {
    if (isSel(data, SEL.execTransaction)) {
      const ex = decodeExec(data)
      // the Safe at `to` runs the inner call; a delegatecall to MultiSend runs each packed call as the Safe
      if (ex.operation === 1 && isSel(ex.data, SEL.multiSend)) return decodeMultiSend(ex.data).flatMap((c) => (c.operation === 0 ? callsOf({ from: to, to: c.to, value: c.value, data: c.data }, depth + 1) : []))
      if (ex.operation === 0) return callsOf({ from: to, to: ex.to, value: ex.value, data: ex.data }, depth + 1)
      return []
    }
  } catch {
    /* not decodable: kept as a plain call below */
  }
  return [here]
}

/**
 * Reads one transaction on Base and returns what the Safe did in it.
 * -> { ok, txHash, block, ts, calls: [{to, value, data}], transfers: [{token, to, units}] } | { ok: false, why }
 */
export async function readExecution({ txHash, safe, rpcUrl = process.env.TEAM_BASE_RPC, fetchImpl = fetch }) {
  if (!/^0x[0-9a-fA-F]{64}$/.test(String(txHash ?? ''))) return { ok: false, why: 'That is not a transaction hash (0x and 64 characters).' }
  try {
    await onBase(rpcUrl, fetchImpl)
    const [tx, rc] = await Promise.all([rpc(rpcUrl, fetchImpl, 'eth_getTransactionByHash', [txHash]), rpc(rpcUrl, fetchImpl, 'eth_getTransactionReceipt', [txHash])])
    if (!tx || !rc) return { ok: false, why: 'Base does not show this transaction yet. Wait for it to be included, then try again.' }
    if (rc.status !== '0x1') return { ok: false, why: 'This transaction failed on Base. Nothing was paid by it.' }
    const mine = (rc.logs ?? []).filter((l) => lc(l.address) === lc(safe) && !l.removed)
    if (mine.some((l) => lc(l.topics?.[0]) === TOPIC.failure)) return { ok: false, why: 'The Marketing Safe reported this execution as failed. Nothing was paid by it.' }
    if (!mine.some((l) => lc(l.topics?.[0]) === TOPIC.success)) return { ok: false, why: 'This transaction is not an execution of the Marketing Safe.' }
    const calls = callsOf({ from: tx.from, to: tx.to, value: BigInt(tx.value ?? 0), data: tx.input ?? tx.data ?? '0x' })
      .filter((c) => c.from === lc(safe))
      .map(({ to, value, data }) => ({ to, value, data }))
    const transfers = (rc.logs ?? [])
      .filter((l) => !l.removed && lc(l.topics?.[0]) === TOPIC.transfer && l.topics.length === 3 && lc('0x' + l.topics[1].slice(26)) === lc(safe))
      .map((l) => ({ token: lc(l.address), to: lc('0x' + l.topics[2].slice(26)), units: BigInt(l.data).toString() }))
    const blk = await rpc(rpcUrl, fetchImpl, 'eth_getBlockByNumber', [rc.blockNumber, false])
    return { ok: true, txHash: lc(txHash), block: Number(rc.blockNumber), ts: Number(blk.timestamp) * 1000, calls, transfers }
  } catch (e) {
    return { ok: false, why: e.why ?? 'Base could not be read right now. Try again in a minute.' }
  }
}

/**
 * Which `lines` ({ id, asset, token, wallet, units }) the execution paid. Each call and each Transfer log is used once.
 * -> [line id]
 */
export function matchLines(lines, exec) {
  const calls = exec.calls.map((c) => ({ ...c, used: false }))
  const logs = exec.transfers.map((t) => ({ ...t, used: false }))
  const paid = []
  for (const l of lines) {
    const units = BigInt(l.units)
    if (!l.token) {
      const c = calls.find((c) => !c.used && c.to === lc(l.wallet) && c.value === units && (c.data === '0x' || c.data === ''))
      if (c) (c.used = true), paid.push(l.id)
      continue
    }
    const want = SEL.transfer + strip(l.wallet).padStart(64, '0') + units.toString(16).padStart(64, '0')
    const c = calls.find((c) => !c.used && c.to === lc(l.token) && c.value === 0n && c.data === want)
    const g = logs.find((g) => !g.used && g.token === lc(l.token) && g.to === lc(l.wallet) && g.units === units.toString())
    if (c && g) (c.used = true), (g.used = true), paid.push(l.id)
  }
  return paid
}

/** Every ExecutionSuccess of the Safe from `fromBlock`: [{ txHash, block }]. */
export async function safeExecutions({ safe, fromBlock, rpcUrl = process.env.TEAM_BASE_RPC, fetchImpl = fetch, chunk = 9_000 }) {
  try {
    await onBase(rpcUrl, fetchImpl)
    const latest = Number(await rpc(rpcUrl, fetchImpl, 'eth_blockNumber', []))
    const out = []
    for (let a = Number(fromBlock); a <= latest; a += chunk) {
      const b = Math.min(latest, a + chunk - 1)
      const logs = await rpc(rpcUrl, fetchImpl, 'eth_getLogs', [{ address: safe, fromBlock: '0x' + a.toString(16), toBlock: '0x' + b.toString(16), topics: [TOPIC.success] }])
      for (const l of logs ?? []) if (!l.removed) out.push({ txHash: lc(l.transactionHash), block: Number(l.blockNumber) })
    }
    return { ok: true, executions: out, toBlock: latest }
  } catch (e) {
    return { ok: false, why: e.why ?? 'Base could not be read right now. Try again in a minute.' }
  }
}

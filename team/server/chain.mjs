// Chain is the source of truth for a payout: it is "paid" only when Base shows the USDC transfer.
// Reads one transaction receipt over JSON-RPC (TEAM_BASE_RPC, served through Railhaus) and looks for the ERC-20
// Transfer log of Base USDC from the Gully Labs marketing Safe to the member's wallet for the exact amount.
export const BASE_CHAIN_ID = 8453
export const BASE_USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' // Circle's native USDC on Base, 6 decimals
const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'
const topicAddr = (a) => '0x' + '0'.repeat(24) + String(a).slice(2).toLowerCase()

/** cents (USD) -> USDC base units (6 decimals). */
export const usdcUnits = (cents) => BigInt(cents) * 10_000n


/* Reads for the payout switch, the run summary and the ledger (all read-only JSON-RPC, TEAM_BASE_RPC). */
export async function rpc(rpcUrl, fetchImpl, method, params) {
  const r = await fetchImpl(rpcUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(15_000) })
  if (!r.ok) throw new Error(`rpc ${r.status}`)
  const j = await r.json()
  if (j.error) throw new Error('rpc error')
  return j.result
}
// Retired domains are never used (owner 2026-12-20, "retire all old domains"): Railhaus is rpc.railhaus.xyz.
export const RETIRED_RPC_HOSTS = /(^|\.)(gullyrpc\.xyz|gullychain\.xyz)$/i
export const BASE_RPC_DEFAULT = 'https://rpc.railhaus.xyz/gully-internal/evm/8453'
const retired = (u) => {
  try {
    return RETIRED_RPC_HOSTS.test(new URL(u).hostname)
  } catch {
    return true
  }
}
export async function onBase(rpcUrl, fetchImpl) {
  if (!rpcUrl) throw Object.assign(new Error('no rpc'), { why: 'The Base connection is not set up on the server.' })
  if (retired(rpcUrl)) throw Object.assign(new Error('retired rpc host'), { why: 'The Base connection points at a retired domain. Use rpc.railhaus.xyz.' })
  if (Number(await rpc(rpcUrl, fetchImpl, 'eth_chainId', [])) !== BASE_CHAIN_ID) throw Object.assign(new Error('chain'), { why: 'The server is not reading Base.' })
}
const word = (a) => String(a).toLowerCase().replace(/^0x/, '').padStart(64, '0')

/** Is there a Safe at `address`? -> { ok, code, owners, ownerList, threshold } (owners = getOwners() length) | { ok: false, why }. */
export async function readSafe({ address, rpcUrl = process.env.TEAM_BASE_RPC, fetchImpl = fetch }) {
  try {
    await onBase(rpcUrl, fetchImpl)
    const code = await rpc(rpcUrl, fetchImpl, 'eth_getCode', [address, 'latest'])
    if (!(typeof code === 'string' && code.length > 2)) return { ok: true, code: false, owners: 0, ownerList: [], threshold: 0 }
    const out = await rpc(rpcUrl, fetchImpl, 'eth_call', [{ to: address, data: '0xa0e67e2b' }, 'latest']).catch(() => '0x')
    const owners = out && out.length >= 130 ? Number(BigInt('0x' + out.slice(66, 130))) : 0
    // getOwners() returns (offset, length, address...): each owner is the low 20 bytes of its word
    const ownerList = []
    for (let i = 0; i < Math.min(owners, 50); i++) {
      const w = out.slice(130 + i * 64, 194 + i * 64)
      if (w.length === 64) ownerList.push('0x' + w.slice(24))
    }
    const th = await rpc(rpcUrl, fetchImpl, 'eth_call', [{ to: address, data: '0xe75235b8' }, 'latest']).catch(() => '0x')
    const threshold = th && th.length > 2 ? Number(BigInt(th)) : 0
    return { ok: true, code: true, owners, ownerList, threshold }
  } catch (e) {
    return { ok: false, why: e.why ?? 'Base could not be read right now. Try again in a minute.' }
  }
}
/** USDC balance of `address` in base units (string) | null when Base cannot be read. */
export async function usdcBalance({ address, rpcUrl = process.env.TEAM_BASE_RPC, fetchImpl = fetch }) {
  try {
    await onBase(rpcUrl, fetchImpl)
    return BigInt(await rpc(rpcUrl, fetchImpl, 'eth_call', [{ to: BASE_USDC, data: '0x70a08231' + word(address) }, 'latest'])).toString()
  } catch {
    return null
  }
}
/** Checks the USDC constant on Base: 6 decimals and symbol USDC. -> { ok, decimals, symbol } */
export async function checkUsdc({ rpcUrl = process.env.TEAM_BASE_RPC, fetchImpl = fetch }) {
  try {
    await onBase(rpcUrl, fetchImpl)
    const decimals = Number(BigInt(await rpc(rpcUrl, fetchImpl, 'eth_call', [{ to: BASE_USDC, data: '0x313ce567' }, 'latest'])))
    const raw = await rpc(rpcUrl, fetchImpl, 'eth_call', [{ to: BASE_USDC, data: '0x95d89b41' }, 'latest'])
    const len = Number(BigInt('0x' + raw.slice(66, 130)))
    const symbol = Buffer.from(raw.slice(130, 130 + len * 2), 'hex').toString('utf8')
    return { ok: decimals === 6 && symbol === 'USDC', decimals, symbol }
  } catch (e) {
    return { ok: false, why: e.why ?? 'Base could not be read.' }
  }
}
/**
 * Every USDC Transfer out of `safe` from fromBlock to the latest block, in chunks.
 * -> { ok, transfers: [{ txHash, logIndex, block, ts, to, units }], toBlock } | { ok: false, why }
 */
export async function safeUsdcTransfers({ safe, fromBlock, rpcUrl = process.env.TEAM_BASE_RPC, fetchImpl = fetch, chunk = 9_000 }) {
  try {
    await onBase(rpcUrl, fetchImpl)
    const latest = Number(await rpc(rpcUrl, fetchImpl, 'eth_blockNumber', []))
    const out = []
    const times = new Map()
    for (let a = Number(fromBlock); a <= latest; a += chunk) {
      const b = Math.min(latest, a + chunk - 1)
      const logs = await rpc(rpcUrl, fetchImpl, 'eth_getLogs', [{ address: BASE_USDC, fromBlock: '0x' + a.toString(16), toBlock: '0x' + b.toString(16), topics: [TRANSFER, topicAddr(safe)] }])
      for (const l of logs ?? []) {
        if (l.removed) continue
        const block = Number(l.blockNumber)
        if (!times.has(block)) times.set(block, Number((await rpc(rpcUrl, fetchImpl, 'eth_getBlockByNumber', [l.blockNumber, false])).timestamp) * 1000)
        out.push({ txHash: l.transactionHash, logIndex: Number(l.logIndex), block, ts: times.get(block), to: '0x' + l.topics[2].slice(26), units: BigInt(l.data).toString() })
      }
    }
    return { ok: true, transfers: out, toBlock: latest }
  } catch (e) {
    return { ok: false, why: e.why ?? 'Base could not be read right now. Try again in a minute.' }
  }
}
export async function baseBlockNumber({ rpcUrl = process.env.TEAM_BASE_RPC, fetchImpl = fetch }) {
  await onBase(rpcUrl, fetchImpl)
  return Number(await rpc(rpcUrl, fetchImpl, 'eth_blockNumber', []))
}

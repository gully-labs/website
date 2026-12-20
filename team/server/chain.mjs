// Chain is the source of truth for a payout: it is "paid" only when Base shows the USDC transfer.
// Reads one transaction receipt over JSON-RPC (TEAM_BASE_RPC, served through Railhaus) and looks for the ERC-20
// Transfer log of Base USDC from the Gully Labs marketing Safe to the member's wallet for the exact amount.
export const BASE_CHAIN_ID = 8453
export const BASE_USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' // Circle's native USDC on Base, 6 decimals
const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'
const topicAddr = (a) => '0x' + '0'.repeat(24) + String(a).slice(2).toLowerCase()

/** -> { ok: true, contract: boolean } | { ok: false, why }. Is there contract code (a created Safe) at `address` on Base? */
export async function baseHasCode({ address, rpcUrl = process.env.TEAM_BASE_RPC, fetchImpl = fetch }) {
  if (!rpcUrl) return { ok: false, why: 'The Base connection is not set up on the server, so the Safe cannot be checked.' }
  try {
    const call = async (method, params) => {
      const r = await fetchImpl(rpcUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(10_000) })
      if (!r.ok) throw new Error(`rpc ${r.status}`)
      const j = await r.json()
      if (j.error) throw new Error('rpc error')
      return j.result
    }
    if (Number(await call('eth_chainId', [])) !== BASE_CHAIN_ID) return { ok: false, why: 'The server is not reading Base.' }
    const code = await call('eth_getCode', [address, 'latest'])
    return { ok: true, contract: typeof code === 'string' && code.length > 2 && code !== '0x' }
  } catch {
    return { ok: false, why: 'Base could not be read right now. Try again in a minute.' }
  }
}

/** cents (USD) -> USDC base units (6 decimals). */
export const usdcUnits = (cents) => BigInt(cents) * 10_000n

/**
 * -> { ok: true } | { ok: false, why }. `why` is a plain sentence for the owner.
 * fetchImpl and rpcUrl are injectable for tests.
 */
export async function verifyUsdcPayout({ txHash, safe, wallet, cents, rpcUrl = process.env.TEAM_BASE_RPC, fetchImpl = fetch }) {
  if (!rpcUrl) return { ok: false, why: 'The Base connection is not set up on the server, so the payment cannot be checked yet.' }
  const call = async (method, params) => {
    const r = await fetchImpl(rpcUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(10_000) })
    if (!r.ok) throw new Error(`rpc ${r.status}`)
    const j = await r.json()
    if (j.error) throw new Error('rpc error')
    return j.result
  }
  let chainId
  let rc
  try {
    chainId = await call('eth_chainId', [])
    rc = await call('eth_getTransactionReceipt', [txHash])
  } catch {
    return { ok: false, why: 'Base could not be read right now. Try again in a minute.' }
  }
  if (Number(chainId) !== BASE_CHAIN_ID) return { ok: false, why: 'The server is not reading Base.' }
  if (!rc) return { ok: false, why: 'Base does not have that transaction (yet).' }
  if (rc.status !== '0x1') return { ok: false, why: 'That transaction failed on Base.' }
  const want = usdcUnits(cents)
  const hit = (rc.logs ?? []).some((l) => String(l.address).toLowerCase() === BASE_USDC.toLowerCase() && l.topics?.[0] === TRANSFER && l.topics[1]?.toLowerCase() === topicAddr(safe) && l.topics[2]?.toLowerCase() === topicAddr(wallet) && BigInt(l.data) === want)
  return hit ? { ok: true } : { ok: false, why: 'That transaction does not show this USDC payment from the marketing Safe to the member on Base.' }
}

/* One real reading of a chain: how full each of its last 40 blocks was, and the median tip paid in each (eth_feeHistory).
   Pure parts, tested in scripts/test-hub-v3.mjs. */
export type BlockHistory = { block: number; full: number[]; tip: number[] | null; fee: number | null }

export const BLOCKS = 40
const URLS = ['https://rpc.railhaus.xyz/gullychain/evm/8453', 'https://mainnet.base.org']
const num = (x: unknown) => Number(BigInt(String(x))) / 1e9

/** The RPC's answer as figures; throws when it is not a block history (nothing is filled in). */
export function feeHistory(r: { gasUsedRatio?: number[]; baseFeePerGas?: string[]; reward?: string[][]; oldestBlock?: string } | null): BlockHistory {
  const full = (r?.gasUsedRatio ?? []).map((x) => Number(x) * 100)
  if (!r || full.length < 2 || full.some((v) => !Number.isFinite(v))) throw new Error('no block history')
  const base = r.baseFeePerGas ?? []
  const tip = Array.isArray(r.reward) && r.reward.length === full.length ? r.reward.map((x) => num(x[0])) : null
  return { block: Number(BigInt(String(r.oldestBlock))) + full.length - 1, full, tip, fee: base.length >= full.length ? num(base[full.length - 1]) : null }
}

export const gwei = (g: number | null) => (g === null ? 'not read' : `${g >= 10 ? g.toFixed(0) : g >= 1 ? g.toFixed(2) : g >= 0.0001 ? g.toFixed(4) : 'under 0.0001'} gwei`)

/** Base, from Railhaus first and the chain's own public endpoint when that does not answer. `after` = the newest block the
    last read had: Base makes a block every 2 s, so a node with nothing newer is stuck and counts as not answering. */
export async function readBase(after = 0): Promise<BlockHistory> {
  let last: unknown
  for (const url of URLS) {
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_feeHistory', params: [`0x${BLOCKS.toString(16)}`, 'latest', [50]] }), signal: AbortSignal.timeout(6000) })
      if (!r.ok) throw new Error(`answered ${r.status}`)
      const h = feeHistory((await r.json()).result)
      if (h.block <= after) throw new Error(`no block after ${after}`)
      return h
    } catch (e) {
      last = e
    }
  }
  throw last
}

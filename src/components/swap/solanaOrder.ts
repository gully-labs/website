/* A RouterHouse Solana order, read from its bytes before a wallet sees it. What the answer says is not enough: the
   transaction itself must sell exactly this amount of this coin, pay this wallet at least the minimum, and pay nobody but
   RouterHouse's own fee account, at no more than its rate. What cannot be read is refused.
   The reader is RouterHouse's own file, unchanged: vendor/routerhouse-solana-check.mjs (routerhouse-sdk
   tools/solana-check-file.mjs). scripts/test-solana-order.mjs holds its hash and runs RouterHouse's changed orders. */
import type { RhAnswer } from './routerhouse'
import { checkSolanaOrder, SOLANA_CHECKED_VENUES, type SolanaFee } from './vendor/routerhouse-solana-check.mjs'

/** The venues the reader knows, for the quote's `dexes`: a route it could only refuse is never asked for. */
export const SOLANA_DEXES = SOLANA_CHECKED_VENUES.join(',')
/** The router fee this site tells people (routerhouse.ts feeText): 0.15 %. An order may not take more. */
export const MAX_ROUTER_FEE_BPS = 15

export interface SolanaAsk {
  taker: string
  inputMint: string
  outputMint: string
  /** raw units of the coin sold */
  amount: string
  /** the minimum on the screen, in raw units */
  shownMin: string
  /** read from Solana through this site, never from the order */
  decimals: { input: number; output: number }
}

/** The order's transaction and the least it pays, or the reason it may not be signed (thrown, in plain words). */
export async function readSolanaOrder(o: RhAnswer, ask: SolanaAsk): Promise<{ transaction: string; minOut: bigint }> {
  const no = (why: string) => new Error(`Nothing was sent to your wallet. ${why}`)
  const tx = o.transaction
  if (typeof tx !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(tx)) throw no('RouterHouse could not build the swap just now.')
  const least = String(o.minOutAmount ?? o.otherAmountThreshold ?? '')
  if (!/^[1-9]\d*$/.test(least)) throw no('The order has no minimum you are sure to get.')
  // The price may move between the quote and the order: half a percent at most under what the screen says.
  if (BigInt(least) * 1000n < BigInt(ask.shownMin) * 995n) throw no('The price moved and you would get less than shown. Look at the new quote.')
  if (o.platformFee) throw no('The order carries a fee this page did not ask for.')
  const fee = o.gullyFee?.status === 'charged' ? o.gullyFee : null
  if (fee && !(Number.isInteger(fee.feeBps) && fee.feeBps! >= 0 && fee.feeBps! <= MAX_ROUTER_FEE_BPS)) throw no('The router fee is not the 0.15 % we show.')
  let bytes: Uint8Array
  try {
    bytes = Uint8Array.from(atob(tx), (c) => c.charCodeAt(0))
  } catch {
    throw no('The transaction could not be read.')
  }
  const r = await checkSolanaOrder(bytes, { taker: ask.taker, inputMint: ask.inputMint, outputMint: ask.outputMint, amount: ask.amount, minOutAmount: least, routerFee: fee as SolanaFee | null, siteFee: null, decimals: ask.decimals })
  if (!r.ok) throw no(r.problems[0] ?? 'The transaction could not be read.')
  return { transaction: tx, minOut: BigInt(least) }
}

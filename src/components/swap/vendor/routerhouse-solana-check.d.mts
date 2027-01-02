// Types of routerhouse-solana-check.mjs: the parts this site uses.
export interface SolanaFee { amount: string; feeBps: number; mode?: string; mint?: string; paidAs?: string }
export interface SolanaCheck {
  ok: boolean
  /** why it was refused, in plain words; empty when ok */
  problems: string[]
  getsAtLeast: bigint
  /** the network fee of the transaction, priority fee included, in lamports */
  networkLamports: bigint
  /** coins it opens an account for; each account holds a deposit of the wallet */
  opens: string[]
}
export const SOLANA_CHECKED_VENUES: readonly string[]
export function checkSolanaOrder(
  tx: Uint8Array,
  ask: { taker: string; inputMint: string; outputMint: string; amount: string; minOutAmount: string; routerFee: SolanaFee | null; siteFee: null; decimals: { input: number; output: number } },
): Promise<SolanaCheck>

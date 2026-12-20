/* Stock-page swap settings. Every swap is routed by RouterHouse (owner 2026-12-20; LI.FI and Jupiter removed); the
   fee settings live in routerhouse.ts (VITE_ROUTERHOUSE_FEE_BPS, VITE_ROUTERHOUSE_FEE_RECIPIENT). */
import { feeText as rhFeeText } from './routerhouse'

/** Chain ids RouterHouse serves for the EVM chains the tracker follows. */
export const SWAP_CHAIN_ID: Record<string, number> = { robinhood: 4663, bsc: 56 }
export const NATIVE_SYMBOL: Record<string, string> = { robinhood: 'ETH', bsc: 'BNB' }

/** The fee sentence for Robinhood Chain and BNB Chain swaps. */
export const feeText = () => rhFeeText(false)
/** The fee sentence for Solana swaps (no Gully Labs fee until Gully Labs has its own Solana fee account). */
export const solanaFeeText = () => rhFeeText(true)

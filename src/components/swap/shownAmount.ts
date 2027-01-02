/* The amount a wallet shows. A Token-2022 coin can carry a multiplier (scaled UI amount, used by every xStock): wallets show
   raw amount x multiplier, while swaps and balances on chain count the raw amount. Read on 2027-01-01: NFLXx x10, SNDKx x8,
   AZNx x0.51. A card in raw amounts sells ten when somebody types one. So every amount of the stock on the card is the
   wallet's, and it becomes raw only here. Whole numbers throughout, rounded down: never more sold, never more promised.
   Pure, no React: tested by scripts/test-solana-order.mjs. */

/** raw x n / d = shown, both in the coin's smallest unit */
export interface Scale {
  n: bigint
  d: bigint
}
export const SAME: Scale = { n: 1n, d: 1n }
const TOKEN = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'
const TOKEN_2022 = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'

interface Ext {
  extension?: string
  state?: { multiplier?: unknown; newMultiplier?: unknown; newMultiplierEffectiveTimestamp?: unknown }
}
export interface MintAccount {
  owner?: string
  data?: { parsed?: { type?: string; info?: { decimals?: number; extensions?: Ext[] } } }
}

/** A coin's decimals and scale from its account (jsonParsed), or null when they cannot be told: then nothing is traded. */
export function mintFacts(a: MintAccount | null | undefined, nowSec = Date.now() / 1000): { dec: number; scale: Scale } | null {
  const i = a?.data?.parsed?.info
  const dec = i?.decimals
  if (!i || a?.data?.parsed?.type !== 'mint' || !Number.isInteger(dec) || dec! < 0 || dec! > 18) return null
  if (a.owner === TOKEN) return { dec: dec!, scale: SAME }
  if (a.owner !== TOKEN_2022) return null
  const ext = i.extensions ?? []
  // both change what wallets show in a way not read here, or hide that something does
  if (ext.some((e) => e.extension === 'interestBearingConfig' || e.extension === 'unparseableExtension')) return null
  const s = ext.find((e) => e.extension === 'scaledUiAmountConfig')
  if (!s) return { dec: dec!, scale: SAME }
  const at = Number(s.state?.newMultiplierEffectiveTimestamp ?? 0)
  const m = /^(\d{1,12})(?:\.(\d{1,30}))?$/.exec(String((at && at <= nowSec ? s.state?.newMultiplier : s.state?.multiplier) ?? ''))
  if (!m) return null
  const n = BigInt(m[1] + (m[2] ?? ''))
  return n > 0n ? { dec: dec!, scale: { n, d: 10n ** BigInt(m[2]?.length ?? 0) } } : null
}

export const toShown = (raw: bigint, s: Scale) => (raw * s.n) / s.d
/** What was typed, as the raw amount to sell. The whole balance typed = the whole balance, to the last unit. */
export const toRawAmount = (shown: bigint, s: Scale, balance: bigint | null = null) => (balance !== null && shown === toShown(balance, s) ? balance : (shown * s.d) / s.n)
export const sameScale = (a: Scale, b: Scale) => a.n * b.d === b.n * a.d
/** How many the wallet shows for one token on chain, when that is more than 1 % from one; else null. */
export function shownPerToken(s: Scale): number | null {
  const x = Number((s.n * 1_000_000n) / s.d) / 1_000_000
  return Math.abs(x - 1) > 0.01 ? x : null
}

/** An amount for people, cut and never rounded up: for a minimum. */
export function fmtLeast(s: string): string {
  const [i, f = ''] = s.split('.')
  const cut = f.slice(0, i === '0' ? 6 : 4).replace(/0+$/, '')
  if (i === '0' && !cut && /[1-9]/.test(f)) return s
  return `${BigInt(i || '0').toLocaleString('en-US')}${cut ? `.${cut}` : ''}`
}

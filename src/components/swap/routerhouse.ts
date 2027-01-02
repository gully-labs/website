/* RouterHouse for the stock-page swaps (owner 2026-12-20: every swap goes through RouterHouse only; LI.FI and Jupiter
   are gone). The browser asks api.routerhouse.xyz directly (public, CORS open, rate limit per visitor IP):
     GET /v1/quote  a quote with no wallet (route, venues, fees, the fair-price verdict for stock tokens)
     GET /v1/order  the same with the taker: exact-amount approvals[] and a simulated, unsigned transaction
   RouterHouse checks a stock token against its reference price (Cairn perp-implied while the market is closed) and
   refuses to build an order outside the band (FAIR_PRICE_REFUSED). The wallet signs; nobody else holds a key.

   Fees, build-time (never typed per page):
     VITE_ROUTERHOUSE_FEE_BPS        the Gully Labs fee in bps on EVM chains (1..100); unset or 0 = none
     VITE_ROUTERHOUSE_FEE_RECIPIENT  the Gully Labs treasury Safe that receives it (must be set with the bps)
   RouterHouse's own router fee (0.15 % at outside venues) goes to RouterHouse. Solana: no Gully Labs fee until Gully
   Labs has its own Solana fee account (owner 2026-12-20). */

export const RH_API = 'https://api.routerhouse.xyz'
/** RouterHouse router v2, the only contract an EVM order may call or an approval may name as spender. */
export const RH_ROUTER = '0xcadd4bcb372a721f71244908c0a1db9f490c5263'
export const NATIVE = '0x0000000000000000000000000000000000000000'
export const SOL_MINT = 'So11111111111111111111111111111111111111112'
export const USDC_SOLANA = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'

// In the browser Vite replaces import.meta.env; under node (the tests) it is undefined.
const env = (import.meta.env ?? {}) as Record<string, string | undefined>

export type GlFee = { bps: number; recipient: string } | null
/** The Gully Labs fee on EVM chains, or null for none. Needs both a bps of 1..100 and a 0x recipient. */
export function feeFrom(bpsText: string | undefined, recipientText: string | undefined): GlFee {
  const bps = Number(bpsText?.trim() || '')
  const recipient = recipientText?.trim() || ''
  return Number.isInteger(bps) && bps >= 1 && bps <= 100 && /^0x[0-9a-fA-F]{40}$/.test(recipient) ? { bps, recipient } : null
}
export const GL_FEE: GlFee = feeFrom(env.VITE_ROUTERHOUSE_FEE_BPS, env.VITE_ROUTERHOUSE_FEE_RECIPIENT)

export const feeText = (solana: boolean, fee: GlFee = GL_FEE) =>
  solana || !fee
    ? 'RouterHouse takes its router fee (0.15 % at outside exchanges); Gully Labs adds no fee.'
    : `RouterHouse takes its router fee (0.15 % at outside exchanges) and Gully Labs adds ${+(fee.bps / 100).toFixed(2)} %, both shown in the quote before you confirm.`

export type RhChain = number | 'solana'

export interface RhParams {
  chainId: RhChain
  inputToken: string
  outputToken: string
  /** raw units of the input token */
  amount: string
  slippageBps?: number | null
  taker?: string
  /** Solana: the venues a route may use, comma separated */
  dexes?: string
}

/** The query RouterHouse gets. Exported for the tests: the fee goes only to the Gully Labs Safe, only on EVM. */
export function rhQuery(p: RhParams, fee: GlFee = GL_FEE): URLSearchParams {
  const q = new URLSearchParams({ chainId: String(p.chainId), inputToken: p.inputToken, outputToken: p.outputToken, amount: p.amount })
  q.set('slippageBps', p.slippageBps ? String(p.slippageBps) : 'auto')
  if (p.chainId !== 'solana' && fee) {
    q.set('platformFeeBps', String(fee.bps))
    q.set('integrator', fee.recipient)
  }
  if (p.dexes) q.set('dexes', p.dexes)
  if (p.taker) {
    q.set('taker', p.taker)
    q.set('checkFunds', 'true')
  }
  return q
}

export type FairPrice = { verdict?: string; code?: string; text?: string; deviationBps?: number; reference?: { label?: string } }
export type RhTx = { to: string; data: string; value?: string; chainId?: number }
export interface RhAnswer {
  inAmount: string
  outAmount: string
  minOutAmount?: string
  otherAmountThreshold?: string
  slippageBps?: number
  priceImpactBps?: number | string
  priceImpactPct?: string
  route?: { venue?: string; legs?: { venue?: string; shareBps?: number }[] }
  routePlan?: { venue?: string }[]
  venues?: { venue: string; name?: string; chosen?: boolean; outAmount?: string }[]
  routerFee?: { bps?: number; amount?: string }
  gullyFee?: { status?: string; feeBps?: number; amount?: string; mode?: string; mint?: string; paidAs?: string }
  platformFee?: { supported?: boolean; bps?: number; amount?: string; recipient?: string } | null
  fairPrice?: FairPrice
  tradable?: boolean
  tradableReason?: string | null
  expiresAt?: number
  approvals?: { kind: string; token: string; spender: string; amount: string; transaction: RhTx }[]
  /** EVM: the call to sign; Solana: a base64 versioned transaction */
  transaction?: RhTx | string | null
  lastValidBlockHeight?: number
  issues?: Record<string, { text?: string }> | null
  code?: string
  error?: { code?: string; message?: string }
}

export class RhError extends Error {
  code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

/** Plain words for the answers a visitor can get. */
export function rhMessage(status: number, body: { error?: { code?: string; message?: string } } | null): RhError {
  const code = body?.error?.code ?? `HTTP_${status}`
  if (status === 429) return new RhError('RATE_LIMITED', 'RouterHouse is busy for a moment. Try again in a few seconds.')
  // Solana's answer is often this one: nothing is wrong with the swap, so say busy and not the reason inside RouterHouse
  if (/^SOLANA_(UNAVAILABLE|READ_BUDGET|TOO_FAST)$|^BUSY$|^HTTP_5/.test(code)) return new RhError('BUSY', 'RouterHouse is busy and gave no price. Nothing is wrong with your swap: try again in a few seconds.')
  if (code === 'FAIR_PRICE_REFUSED') return new RhError(code, `RouterHouse will not trade this right now: ${body?.error?.message ?? 'the price is too far from the stock’s reference price.'}`)
  if (code === 'NO_ROUTE' || code === 'NO_LIQUIDITY') return new RhError(code, 'No route for this amount right now. Try a smaller amount.')
  return new RhError(code, body?.error?.message ? String(body.error.message).slice(0, 240) : `RouterHouse could not answer just now (${status}).`)
}

async function call(path: '/v1/quote' | '/v1/order', p: RhParams, signal?: AbortSignal): Promise<RhAnswer> {
  const r = await fetch(`${RH_API}${path}?${rhQuery(p)}`, { cache: 'no-store', signal })
  const j = (await r.json().catch(() => null)) as RhAnswer | null
  if (!r.ok || !j || j.error) throw rhMessage(r.status, j)
  if (!/^\d+$/.test(String(j.outAmount ?? ''))) throw new RhError('UNREADABLE', 'RouterHouse’s answer could not be read just now.')
  return j
}
export const rhQuote = (p: RhParams, signal?: AbortSignal) => call('/v1/quote', p, signal)
export const rhOrder = (p: RhParams, signal?: AbortSignal) => call('/v1/order', p, signal)

/**
 * The EVM order may only call the RouterHouse router, and each approval must be an exact-amount approve of the token
 * sold to that router. Anything else is refused before the wallet is asked (a changed API or a bad answer).
 */
export function checkEvmOrder(o: RhAnswer, p: RhParams): string | null {
  for (const a of o.approvals ?? []) {
    if (a.spender?.toLowerCase() !== RH_ROUTER) return 'The approval names a contract that is not the RouterHouse router.'
    if (a.token?.toLowerCase() !== p.inputToken.toLowerCase() || a.transaction?.to?.toLowerCase() !== p.inputToken.toLowerCase()) return 'The approval is for another token.'
    if (a.amount !== p.amount) return 'The approval is not for the exact amount.'
    if (!/^0x095ea7b3/i.test(a.transaction?.data ?? '')) return 'The approval is not a plain approve.'
  }
  const t = o.transaction
  if (t && typeof t === 'object') {
    if (t.to?.toLowerCase() !== RH_ROUTER) return 'The transaction does not call the RouterHouse router.'
    const v = BigInt(t.value ?? '0')
    if (p.inputToken.toLowerCase() === NATIVE ? v !== BigInt(p.amount) : v !== 0n) return 'The transaction sends a different amount than the quote.'
  }
  return null
}

/** Venue names for the route line: "Ramses CL" or "Uniswap v3 60 % · Ramses CL 40 %". */
export function routeText(o: RhAnswer): string {
  const names = new Map((o.venues ?? []).map((v) => [v.venue, v.name ?? v.venue]))
  const legs = o.route?.legs ?? []
  if (legs.length > 1) return legs.map((l) => `${names.get(l.venue ?? '') ?? l.venue} ${Math.round((l.shareBps ?? 0) / 100)} %`).join(' · ')
  if (legs[0]?.venue) return names.get(legs[0].venue) ?? legs[0].venue
  const plan = o.routePlan ?? []
  return plan.map((x) => x.venue).filter(Boolean).join(' → ') || (o.route?.venue ? (names.get(o.route.venue) ?? o.route.venue) : 'direct')
}

/** Price impact in percent (EVM answers bps, Solana a fraction string and bps). */
export const impactPct = (o: RhAnswer): number | null => {
  const num = (v: unknown) => (v === null || v === undefined || v === '' ? NaN : Number(v)) // an empty answer is not 0 %
  const b = num(o.priceImpactBps)
  if (Number.isFinite(b)) return b / 100
  const f = num(o.priceImpactPct)
  return Number.isFinite(f) ? f * 100 : null
}

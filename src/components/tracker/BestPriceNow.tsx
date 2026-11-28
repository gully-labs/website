import { useEffect, useState } from 'react'
import type { TrackerRow } from '../../lib/tracker'

/* "Best price now" on a stock page: the Gully stock router's quote for a $100 buy (Gully Core API,
   GET /v1/chains/<id>/stocks/quote). It compares every venue the router knows on the chain, splits when
   that pays, and judges the price the buyer would pay (router fee included) against the fair price, the
   same Chainlink reference the tracker uses. QUOTE ONLY: the swap below stays the way to trade until
   routing tokenized stocks is approved (router audit + legal review). EVM chains only; nothing shows on
   Solana or when the API does not answer. */

const API = 'https://app.gullycore.xyz'
export const ROUTER_CHAIN: Readonly<Record<string, number>> = { robinhood: 4663, bsc: 56 }

interface RouteQuote {
  readonly route: { readonly venueName: string; readonly kind: 'single' | 'split' }
  readonly effectiveUsd: number | null
  readonly fair: { readonly usd: number | null; readonly basis: 'live' | 'last-close' | 'demo' | null }
  readonly gapBps: number | null
  readonly guard: { readonly verdict: 'ok' | 'warn' | 'refuse'; readonly text: string }
  readonly fee: { readonly bps: number; readonly gullyCore: boolean }
  readonly venues: readonly unknown[]
}

type State = { k: 'loading' } | { k: 'none' } | { k: 'ok'; q: RouteQuote }

export function bestPriceLine(q: RouteQuote): string {
  const usd = q.effectiveUsd === null ? '—' : `$${q.effectiveUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  const gap = q.gapBps === null ? '' : `, ${q.gapBps >= 0 ? '+' : '−'}${(Math.abs(q.gapBps) / 100).toFixed(2)}% vs ${q.fair.basis === 'last-close' ? 'last close' : 'fair'}`
  const fee = q.fee.gullyCore ? 'no router fee' : `router fee ${(q.fee.bps / 100).toFixed(2)}% included`
  return `${q.route.venueName}${q.route.kind === 'split' ? ' (split)' : ''} at ${usd}${gap} · ${fee}`
}

export function BestPriceNow({ row }: { row: TrackerRow }) {
  const chainId = ROUTER_CHAIN[row.chain]
  const [s, setS] = useState<State>({ k: 'loading' })
  useEffect(() => {
    if (chainId === undefined) return
    let live = true
    const ctl = new AbortController()
    const t = setTimeout(() => ctl.abort(), 12_000)
    fetch(`${API}/v1/chains/${chainId}/stocks/quote?token=${row.token}&side=buy&amountUsd=100`, { signal: ctl.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((q: RouteQuote) => live && setS({ k: 'ok', q }))
      .catch(() => live && setS({ k: 'none' }))
      .finally(() => clearTimeout(t))
    return () => {
      live = false
      ctl.abort()
    }
  }, [chainId, row.token])
  if (chainId === undefined || s.k === 'none') return null
  return (
    <p className="m-0 rounded-input border border-line-strong bg-surface-deep px-4 py-3 text-[14px] leading-[1.55] text-ink-2" role="status" aria-live="polite" data-best-price>
      <span className="font-mono text-[11px] uppercase tracking-wide text-faint">Best price now · $100 buy</span>
      <br />
      {s.k === 'loading' ? (
        <span className="text-faint">Asking the Gully stock router…</span>
      ) : (
        <>
          <b className="text-ink">{bestPriceLine(s.q)}</b>
          {s.q.guard.verdict !== 'ok' ? <span className="block text-[13px]">{s.q.guard.text}</span> : null}
          <span className="block text-[12px] text-faint">Quote only, from the Gully stock router. Trade with the swap below.</span>
        </>
      )}
    </p>
  )
}

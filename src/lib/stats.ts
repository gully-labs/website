/* The /api/stats document (server/stats.mjs), typed, plus the formatting every surface
   shares. A figure is a number or `null` (not published / not measurable); a venue is
   `ok` or `error`. Nothing here invents a value for a missing one. */
import { TZ } from './time'
import { projects } from '../content/projects'

export interface Point {
  t: number
  v: number
}

/** Where one daily series came from: the venue's own API, or DefiLlama as the documented fallback. */
export interface SeriesSource {
  name: string
  url: string | null
  fallback: boolean
}

export type Metric = 'tvl' | 'volume' | 'fees'
export type VenueSeries = Record<Metric, Point[]>

export interface VenueOk {
  key: string
  state: 'ok'
  volumeAllUsd: number | null
  /** When the venue's all-time count starts (ISO), so "all-time" is never read as "since genesis". */
  volumeAllSince: string | null
  volume30dUsd?: number | null
  volume24hUsd: number | null
  tvlUsd: number | null
  fees24hUsd: number | null
  feesAllUsd?: number | null
  feesNative?: { symbol: string; amount: number } | null
  /** Launchpad venues only: dollars held in their locks (launch LP locked forever, timed locks, vesting). */
  lockedUsd?: number | null
  /** Daily volume, kept for older readers: the same points as `series.volume`. */
  daily: Point[]
  /** Daily volume, fees and value locked (USD). Absent on a server older than the series; [] = nobody publishes it. */
  series?: VenueSeries
  sources?: Record<Metric, SeriesSource | null>
  /** ISO time of the last day with non-zero volume that the sources know of, or null. */
  lastActivity?: string | null
  counts: Record<string, number | null | undefined>
  notes: string[]
  source: { url: string; readAt: string }
  /** Where the daily series and figures come from, one line, for the venue chip's hover ("on chain · Base, …"). */
  sourceNote?: string
  /** A venue with no trading at all (PeddleQuest): no bars, and the legend says why. */
  noVolume?: boolean
  /** A testnet venue (Gully Chain): figures in test ETH only, every USD field null, nothing in the totals. */
  testnet?: boolean
  noUsd?: boolean
  /** Testnet value (all value bridged in, counted once; DeFi a part of it) and USD volume from the shared GET /stats/chain, null when not available. Never in the totals. */
  chainTvl?: { totalUsd: number; defiUsd: number | null; bridgedUsd: number | null; volume24hUsd?: number | null; volume7dUsd?: number | null; volumeAllUsd?: number | null; txs24h?: number | null; updatedAt: string | null } | null
  native?: { symbol: string; testnet: boolean; volume24h: number; volumeAll: number; liquidity: number; mcap: number; daily: Point[]; /** the same figures in USD at the indexer's ETH/USD (Thin coins left out of liquidity and market cap); null without a rate */ usd?: { rate: number; volume24h: number; volumeAll: number; liquidity: number; mcap: number; thin: number } | null }
  volume7dUsd?: number | null
  /** Venues read straight from their contracts (server/peddles.mjs). `live` once every chain is scanned to head. */
  onchain?: OnchainSummary
}

export interface OnchainSummary {
  live: boolean
  /** Share of the history scanned, 0 to 1, averaged over the chains. */
  progress: number
  label: string
  readAt: string
  divergence?: string | null
  chains: { chainId: number; name: string; caughtUp: boolean; progress: number }[]
}

export interface VenueError {
  key: string
  state: 'error'
  error: string
}

export type Venue = VenueOk | VenueError

export type Figure = 'volumeAllUsd' | 'volume24hUsd' | 'tvlUsd' | 'fees24hUsd' | 'feesAllUsd'

export interface Stats {
  generatedAt: string
  totals: {
    volumeAllUsd: number | null
    volume24hUsd: number | null
    tvlUsd: number | null
    fees24hUsd: number | null
    feesAllUsd: number | null
    covers: Record<Figure, string[]>
    unread: string[]
  }
  daily: Point[]
  lastActivity?: string | null
  venues: Venue[]
}

export async function fetchStats(signal?: AbortSignal): Promise<Stats> {
  const res = await fetch('/api/stats', { headers: { accept: 'application/json' }, signal })
  if (!res.ok) throw new Error(`stats ${res.status}`)
  return (await res.json()) as Stats
}

export function fmtUsd(v: number | null | undefined): string {
  if (v === null || v === undefined) return '—'
  const a = Math.abs(v)
  if (a >= 1e9) return `$${(v / 1e9).toFixed(2)}B`
  if (a >= 1e6) return `$${(v / 1e6).toFixed(1)}M`
  if (a >= 1e4) return `$${(v / 1e3).toFixed(1)}K`
  if (a >= 1e3) return `$${v.toLocaleString('en-US', { maximumFractionDigits: 0 })}`
  return `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

export const fmtTime = (iso: string) =>
  `${new Date(iso).toLocaleTimeString('en-US', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false })} PT`

export const fmtDay = (t: number) => new Date(t * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: TZ })

export const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })

/** An amount in a venue's own coin ("0.0144 ETH", "12.5 test ETH"); never a dollar figure. */
export function fmtNative(v: number | null | undefined, symbol: string, testnet = false): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—'
  const digits = v >= 100 ? 0 : v >= 1 ? 2 : v >= 0.01 ? 4 : 6
  return `${v.toLocaleString('en-US', { maximumFractionDigits: digits })} ${testnet ? 'test ' : ''}${symbol}`
}

/** A testnet venue's volume as USD (owner money rule), else "unpriced" with the native amount; never a bare coin amount. */
export function fmtNativeUsd(v: number | null | undefined, usdOf: number | null | undefined, native: string): string {
  if (usdOf === null || usdOf === undefined || !Number.isFinite(usdOf)) return v === null || v === undefined ? '—' : `unpriced · ${native}`
  return fmtUsd(usdOf)
}

/** A venue's display name from its stats key. */
export const nameOf = (key: string) => projects.find((p) => p.key === key)?.name ?? key

/** The host part of a source URL, for provenance lines. */
export const sourceHost = (url: string) => url.replace(/^https:\/\//, '').split(' ')[0].replace(/\/$/, '')

export interface FigureLine {
  label: string
  value: string
  /** `null` figure: the venue does not publish it. */
  missing?: boolean
}

/** The two figures a project page leads with, chosen per venue by what it publishes. */
export function metricsOf(v: Venue | undefined): [FigureLine, FigureLine] {
  if (!v) return [{ label: 'READING', value: '…' }, { label: '', value: '' }]
  if (v.state === 'error') return [{ label: 'STATUS', value: 'Unreadable', missing: true }, { label: 'SOURCE', value: 'its own API' }]
  const usd = (label: string, n: number | null | undefined): FigureLine => ({ label, value: fmtUsd(n), missing: n === null || n === undefined })
  switch (v.key) {
    case 'peddles':
      return [usd('VOLUME ALL-TIME', v.volumeAllUsd), usd('FEES ALL-TIME', v.feesAllUsd)]
    case 'peddlequest':
      return [usd('ESCROWED (TVL)', v.tvlUsd), usd('FEES ALL-TIME', v.feesAllUsd)]
    case 'gullychain':
      return [
        { label: 'LAUNCHES', value: v.counts.launches === null || v.counts.launches === undefined ? '—' : String(v.counts.launches), missing: v.counts.launches === null || v.counts.launches === undefined },
        { label: 'VOLUME 24H', value: v.native ? fmtNativeUsd(v.native.volume24h, v.native.usd?.volume24h, fmtNative(v.native.volume24h, v.native.symbol, v.native.testnet)) : '—', missing: !v.native },
      ]
    default:
      return [usd('TVL', v.tvlUsd), usd('VOLUME ALL-TIME', v.volumeAllUsd)]
  }
}

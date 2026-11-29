import { projects } from '../content/projects'
import { fmtNative, fmtNativeUsd, fmtUsd, type Stats } from '../lib/stats'
import { MiniSpark } from './charts/MiniSpark'
import { BlinkDot } from './ui'
import { NewTabMark } from './LayoutLinks'
import { newTab } from './LayoutNav'

/** The hero's live panel: one row per venue with its own lockup, all-time volume, 24h volume
    and the shape of its last two weeks, redrawing on a loop. */
export function VenueTicker({ data, state }: { data: Stats | null; state: 'loading' | 'error' | 'ok' }) {
  return (
    <div className="flex flex-col overflow-hidden rounded-card border border-line bg-surface" aria-label="Venues, live">
      <div className="flex items-center justify-between border-b border-line px-5 py-[14px] font-mono text-[12px] tracking-[1px] text-dim">
        <span>VENUES · VOLUME ALL-TIME</span>
        <span className="flex items-center gap-2 text-green">
          <BlinkDot color="green" />
          LIVE
        </span>
      </div>
      {projects.map((p, i) => {
        const v = data?.venues.find((x) => x.key === p.key)
        const ok = v?.state === 'ok' ? v : null
        // A testnet venue (Gully Chain) publishes test-ETH figures only: shown in its own coin, never as dollars.
        const series = ok ? (ok.daily.length ? ok.daily : (ok.native?.daily ?? [])).slice(-14).map((d) => d.v) : []
        const all = state !== 'ok' ? (state === 'loading' ? '…' : '—') : ok ? (ok.noUsd && ok.chainTvl?.volumeAllUsd != null ? fmtUsd(ok.chainTvl.volumeAllUsd) : ok.native && ok.noUsd ? fmtNativeUsd(ok.native.volumeAll, ok.native.usd?.volumeAll, fmtNative(ok.native.volumeAll, ok.native.symbol, ok.native.testnet)) : fmtUsd(ok.volumeAllUsd ?? ok.volume30dUsd ?? null)) : '—'
        const sub =
          state === 'loading'
            ? 'reading'
            : state === 'error' || !ok
              ? 'unreadable'
              : ok.noUsd && ok.chainTvl && ok.chainTvl.volume24hUsd != null
                ? `Total value ${fmtUsd(ok.chainTvl.totalUsd)} · 24h ${fmtUsd(ok.chainTvl.volume24hUsd)} · ${ok.counts.launches ?? 0} launches`
              : ok.native && ok.noUsd
                ? `${ok.chainTvl ? `TVL ${fmtUsd(ok.chainTvl.totalUsd)} · ` : ''}24h ${fmtNativeUsd(ok.native.volume24h, ok.native.usd?.volume24h, fmtNative(ok.native.volume24h, ok.native.symbol, ok.native.testnet))} · ${ok.counts.launches ?? 0} launches`
              : ok.volumeAllUsd !== null
                ? `24h ${fmtUsd(ok.volume24hUsd)}`
                : ok.volume30dUsd !== null && ok.volume30dUsd !== undefined
                  ? `30 days · 24h ${fmtUsd(ok.volume24hUsd)}`
                  : ok.volume24hUsd !== null
                    ? `24h ${fmtUsd(ok.volume24hUsd)} · all-time not published`
                    : 'not published'
        const bad = sub === 'unreadable'
        return (
          <a
            key={p.key}
            href={p.url}
            {...newTab}
            className="gl-row-sweep relative grid grid-cols-[96px_1fr_84px_auto] items-center gap-[14px] border-b border-line px-5 py-3 text-ink transition-colors last:border-b-0 hover:bg-surface-hover hover:text-ink"
            style={{ animation: `gl-rise .5s ${0.25 + i * 0.06}s ease both`, ['--sweep-delay' as string]: `${i * 1.2}s` }}
          >
            <span className="flex h-11 w-24 items-center justify-center overflow-hidden rounded-[8px] border-b-2 border-line" style={{ background: p.bg, borderBottomColor: p.accent }}>
              <img src={p.logo} alt={p.name} className="block size-full" style={{ objectFit: p.fit, padding: p.fit === 'contain' ? '6px 10px' : 0 }} />
            </span>
            <span className="min-w-0">
              <span className="flex items-center gap-1 text-[14px]">
                {p.name}
                <NewTabMark size={12} />
              </span>
              <span className="mt-[2px] block font-mono text-[11px] text-faint">{p.tag}</span>
            </span>
            <span className="h-7 w-[84px]">
              {series.length > 1 ? (
                <MiniSpark data={series} label={`${p.name} daily volume`} color={p.accent} delay={0.2 + i * 0.9} height={28} loop interactive={false} />
              ) : (
                <span className="block pt-2 text-right font-mono text-[11px] text-faint">{state === 'ok' && ok ? (ok.noVolume ? 'no volume' : 'no daily figures yet') : ''}</span>
              )}
            </span>
            <span className="text-right">
              <span className="block font-mono text-[15px]">{all}</span>
              <span className={`block font-mono text-[11px] ${bad ? 'text-error' : 'text-faint'}`}>{sub}</span>
            </span>
          </a>
        )
      })}
    </div>
  )
}

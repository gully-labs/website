import { BookOpen, Globe, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { AnimatedNumber } from '../../../components/charts/AnimatedNumber'
import { NF, type NumberFormat } from '../../../components/charts/number-formats'
import { LiveStat, type LiveUnit } from '../../../components/live/GlLive'
import { StatusPill as KitPill, type PillTone } from '../../../components/ui/StatusPill'
import { ExtLink } from '../ExtLink'
import { pillSm } from '../styles'

/* The compact header every service page opens with: icon, name, one line on what it is, a live status
   pill, "Docs ↗" and "Public page ↗" (new tabs), and a band of live KPI tiles. A tile whose figure could
   not be read shows its `unknown` text ("not tracked yet", "unreadable"), never 0. */

export type Status = { tone: 'live' | 'down' | 'checking' | 'idle'; text: string }

export type Tile = {
  label: string
  value: number | null | undefined
  format?: NumberFormat
  prefix?: string
  suffix?: string
  /** Shown instead of the number while it is unknown. */
  unknown?: string
  note?: ReactNode
  tone?: string
  /** A hover/focus explanation, e.g. why a total is partial. */
  title?: string
}

/* One status pill everywhere (G51): the header's status is the kit's StatusPill (components/ui), tinted by tone. */
const PILL_TONE: Record<Status['tone'], PillTone> = { live: 'live', down: 'error', checking: 'neutral', idle: 'warn' }

export function StatusPill({ s }: { s: Status }) {
  return (
    <span data-testid="service-status" data-tone={s.tone} className="inline-flex">
      <KitPill tone={PILL_TONE[s.tone]} dot>
        {s.text}
      </KitPill>
    </span>
  )
}

/** The gl-stat unit for a tile, or null when the tile needs a format gl-stat does not print (a tone, a % suffix, a
    fixed number of decimals on a plain count): those keep the site's own count-up. */
function liveUnit(t: Tile): string | null {
  if (t.tone || (t.prefix && t.prefix !== '$')) return null
  if (t.prefix === '$') return t.suffix ? null : 'usd'
  if (!t.suffix) return t.format && t.format !== NF.int ? null : 'plain'
  if (t.suffix === '%') return 'percent' // a plain share or rate (0.3%, 92.3%), Live UI 1.0.4
  return t.suffix === ' GB' || t.suffix === ' ms' ? t.suffix.trim() : null
}

/** Tile labels were written in capitals; the kit writes sentence case. Short all-caps names (IPFS, USD, 429) stay. */
export const sentence = (l: string) =>
  /[a-z]/.test(l)
    ? l
    : l
        .split(' ')
        .map((w, i) => (KEEP.test(w) ? w : i ? w.toLowerCase() : w.charAt(0) + w.slice(1).toLowerCase()))
        .join(' ')
const KEEP = /^(API|APIS|IPFS|CID|CIDS|USD|USDC|USDT|ETH|BNB|HYPE|GB|MB|TB|URL|DNS|SLA|ID|L2|L3|[\W\d].*)$/

export function KpiTile({ t, i }: { t: Tile; i: number }) {
  const known = typeof t.value === 'number' && Number.isFinite(t.value)
  return (
    <div className="group relative flex min-w-0 flex-col gap-2 bg-surface p-4 shadow-[1px_0_0_var(--color-line),0_1px_0_var(--color-line)]" style={{ animation: `gl-rise .4s ${i * 0.04}s ease both` }} data-tile={t.label} title={t.title} tabIndex={t.title ? 0 : undefined}>
      <span className="text-[12px] [overflow-wrap:anywhere] text-faint">{sentence(t.label)}</span>
      {known && liveUnit(t) !== null ? (
        // Gully Live UI: the number counts up in the kit's live stat (units it prints itself: $, %, GB, ms, plain).
        <LiveStat bare small value={t.value as number} unit={liveUnit(t) as LiveUnit} />
      ) : known ? (
        <AnimatedNumber className="font-mono text-[22px] leading-none font-semibold tracking-[-0.02em]" style={{ color: t.tone }} value={t.value} format={t.format ?? NF.int} prefix={t.prefix} suffix={t.suffix} countUp />
      ) : (
        <span className="flex h-[26px] items-center text-[13px] text-faint">{t.unknown ?? 'not tracked yet'}</span>
      )}
      {t.note && <span className="text-[12px] [overflow-wrap:anywhere] text-muted">{t.note}</span>}
      <span aria-hidden className="absolute inset-x-0 bottom-0 h-[2px] origin-left scale-x-0 bg-gold transition-transform duration-300 group-hover:scale-x-100" />
    </div>
  )
}

/** The one page header of every app page: the kit's page title (gls-page-h, 30 px, the page's own icon or a `logo`), one
    line, a status chip, Docs / Public page links and an optional band of live KPI tiles. `eyebrow` is a quiet line over
    the title, `accent` a coloured top edge (a store's own brand colour), `children` extra chips after the status. */
export function ServiceHeader({ icon: Icon, logo, title, eyebrow, desc, status, tiles, docs, page, actions, accent, children }: { icon: LucideIcon; logo?: ReactNode; title: string; eyebrow?: string; desc?: ReactNode; status?: Status; tiles?: Tile[]; docs?: string; page?: { href: string; label?: string }; actions?: ReactNode; accent?: string | null; children?: ReactNode }) {
  return (
    <header className="flex min-w-0 flex-col gap-5" data-testid="service-header" style={accent ? { borderTop: `3px solid ${accent}`, paddingTop: 16 } : undefined}>
      <div className="flex flex-wrap items-end gap-x-6 gap-y-4">
        <div className="gls-page-h min-w-0 flex-[1_1_320px]">
          {eyebrow && <span className="w-full text-[13px] text-faint">{eyebrow}</span>}
          <h1 className="m-0">
            {logo ?? <Icon className="gls-i" aria-hidden />}
            {title}
          </h1>
          {(status || children) && (
            <span className="flex min-h-10 flex-wrap items-center gap-x-3 gap-y-1">
              {status && <StatusPill s={status} />}
              {children}
            </span>
          )}
          {desc && <p className="m-0">{desc}</p>}
        </div>
        {(docs || page || actions) && (
          <nav aria-label={`${title} links`} className="flex flex-wrap items-center gap-2">
            {actions}
            {docs && (
              <ExtLink href={docs} arrow={false} className={pillSm}>
                <BookOpen size={16} aria-hidden /> Docs
              </ExtLink>
            )}
            {page && (
              <ExtLink href={page.href} arrow={false} className={pillSm}>
                <Globe size={16} aria-hidden /> {page.label ?? 'Public page'}
              </ExtLink>
            )}
          </nav>
        )}
      </div>
      {tiles && tiles.length > 0 && (
        <div className="gls-pane grid grid-cols-2 overflow-hidden rounded-card border border-line bg-surface min-[700px]:grid-cols-[repeat(auto-fit,minmax(160px,1fr))]" aria-label={`${title}, live figures`} role="group">
          {tiles.map((t, i) => (
            <KpiTile key={t.label} t={t} i={i} />
          ))}
        </div>
      )}
    </header>
  )
}

/** A titled panel for a service page's body. */
export function Section({ title, sub, children, className = '', aside }: { title: string; sub?: string; children: ReactNode; className?: string; aside?: ReactNode }) {
  return (
    <section className={`gls-pane flex min-w-0 flex-col gap-4 rounded-card border border-line bg-surface p-4 ${className}`} aria-label={title}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <span className="flex min-w-0 flex-col gap-[2px]">
          <h2 className="m-0 text-[15px] leading-tight font-semibold text-ink">{title}</h2>
          {sub && <span className="text-[12px] text-faint">{sub}</span>}
        </span>
        {aside}
      </div>
      {children}
    </section>
  )
}

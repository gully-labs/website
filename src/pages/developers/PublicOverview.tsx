import { ArrowUpRight, Fingerprint, LayoutDashboard, Map as MapIcon, ShieldCheck, type LucideIcon } from 'lucide-react'
import { LiveChart, LiveStat, type LivePoint, type LiveUnit } from '../../components/live/GlLive'
import { hubState, type HubBody } from '../../console/live'
import { SITE_URL } from '../../site-host'
import type { HubProducts } from '../../terminal/kit'
import type { HubLive } from '../hub/hubData'
import { ExtLink } from './ExtLink'
import { usePoll } from './poll'
import { mono, panel, panelTitle } from './styles'
import { Lit } from './kit'
import { BaseNow, LeadBlock } from './Blocks'
import { ReadAgo } from './ReadAgo'

/* The public Overview of the Gully Labs App (owner, 2026-11-09: every Gully app is public by default; read views work
   signed out, the wallet or Oriden is asked at the action). Signed out, app.gullylabs.xyz shows what is public about
   the services Gully Labs runs, read from the same public endpoints the landing uses and nothing else:
     /api/hub           every Gully surface probed each minute (state, response time)
     /api/hub/products  holder maps opened per day, security scans per day
     /api/hub/live      Oriden sign-ins per hour (public stats)
   No account data: Keys, Billing, Team, Settings and every /api/developer/* read stay behind sign-in (Dashboard.tsx).
   Live UI: gl-stat tiles that count up and gl-chart bars that never draw an empty frame (GlLive.tsx). */

const hourMs = (t: string | number) => (typeof t === 'number' ? (t < 1e12 ? t * 1000 : t) : Date.parse(t))
const fmt = (n: number) => n.toLocaleString('en-US')
const DOT: Record<ReturnType<typeof hubState>, string> = { up: 'bg-green', down: 'bg-error', coming: 'bg-faint', reading: 'bg-line-strong' }
const WORD: Record<ReturnType<typeof hubState>, string> = { up: 'answering', down: 'not answering', coming: 'not open yet', reading: 'reading' }

/** The services Gully Labs itself runs, in the hub's order (group "labs"), one row each with its live state. */
function Services({ hub }: { hub: HubBody | null }) {
  const rows = (hub?.services ?? []).filter((s) => s.group === 'labs')
  return (
    <section className={panel} aria-labelledby="pub-services">
      <div className="flex items-center justify-between gap-3">
        <h2 id="pub-services" className={panelTitle}>
          Gully Labs services
        </h2>
        <ExtLink href={`${SITE_URL}/status`} className={`${mono} inline-flex min-h-11 items-center gap-1 text-faint hover:text-ink`}>
          All of them
        </ExtLink>
      </div>
      {!hub && <p className={`m-0 ${mono}`}>Reading the live status…</p>}
      {hub && (
        <ul className="m-0 grid list-none gap-1 p-0 sm:grid-cols-2" data-testid="public-services">
          {rows.map((s) => {
            const st = hubState(s)
            return (
              <li key={s.key} className="m-0">
                <a href={s.url} target="_blank" rel="noopener noreferrer" className="flex min-h-11 items-center gap-3 rounded-[10px] px-2 text-[14px] text-ink hover:bg-surface-hover">
                  <span className={`inline-block h-[8px] w-[8px] shrink-0 rounded-full ${DOT[st]}`} aria-hidden />
                  <span className="min-w-0 flex-1 truncate">{s.name}</span>
                  <span className={`${mono} shrink-0`}>{st === 'up' && typeof s.ms === 'number' ? `${fmt(s.ms)} ms` : st === 'coming' ? (s.stage ?? 'Soon') : WORD[st]}</span>
                  <ArrowUpRight size={14} className="shrink-0 text-faint" aria-hidden />
                  <span className="sr-only">(opens in a new tab)</span>
                </a>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

function Tile({ icon: Icon, label, value, note, spark, loading, unit = 'plain' }: { icon: LucideIcon; label: string; value: number | null; note: string; spark?: number[]; loading: boolean; unit?: LiveUnit }) {
  return (
    <Lit value={value} className={`${panel} gap-2`}>
      <span className="flex items-center gap-2 text-[13px] font-medium text-muted">
        <Icon size={16} className="text-gold" aria-hidden /> {label}
      </span>
      <LiveStat value={value} unit={unit} spark={spark} live loading={loading} bare />
      <span className="text-[12px] leading-[1.4] text-faint">{note}</span>
    </Lit>
  )
}

export function PublicOverview() {
  const hub = usePoll<HubBody>('/api/hub', 60_000)
  const prod = usePoll<HubProducts>('/api/hub/products', 60_000)
  const live = usePoll<HubLive>('/api/hub/live', 60_000)
  const svcs = (hub.data?.services ?? []).filter((s) => s.state !== 'coming')
  // only what was really asked counts: a service still being read is neither up nor down
  const asked = svcs.filter((s) => ['up', 'down'].includes(hubState(s)))
  const unread = svcs.length - asked.length
  // the page's main figure is never an old one: no answer now = "Not connected", none of the services read = the same
  const out = !!(hub.error || hub.timedOut) || (!!hub.data && !asked.length)
  const up = !out && asked.length ? asked.filter((s) => hubState(s) === 'up').length : null
  const signins: LivePoint[] = (live.data?.id?.hourly ?? []).map((h) => [hourMs(h.hour), h.n] as LivePoint).filter(([t]) => Number.isFinite(t))
  const maps = prod.data?.holders ?? null
  const mapsDaily: LivePoint[] = (maps?.daily ?? []).map((d) => [Date.parse(d.day), d.maps] as LivePoint).filter(([t]) => Number.isFinite(t))
  const scans = prod.data?.security ?? null
  const loading = { prod: !prod.data && !prod.error && !prod.timedOut, live: !live.data && !live.error && !live.timedOut }
  return (
    <div className="flex min-w-0 flex-col gap-5" data-testid="public-overview">
      <div className="hub-lead">
        <LeadBlock
          testId="overview-lead"
          icon={LayoutDashboard}
          title="What is running right now"
          line="Sign in for your own keys, usage, billing and team."
          value={up}
          words={out ? 'Not connected' : null}
          label={out && hub.data && !hub.error ? 'No service has been read yet. They are asked again each minute.' : out ? 'The live status did not answer. It is asked again by itself.' : asked.length ? `of ${asked.length} Gully services answering${unread ? `, ${unread} not read yet` : ', checked each minute'}` : 'the live status'}
        >
          {null}
        </LeadBlock>
        <BaseNow />
      </div>
      <ReadAgo
        times={[hub.data?.generatedAt, prod.data?.generatedAt, live.data?.generatedAt]}
        failed={!!(hub.error || hub.timedOut || prod.error || prod.timedOut || live.error || live.timedOut) || (live.data?.unread?.includes('id') ? 'Oriden' : false)}
      />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" data-testid="public-kpis">
        <Tile icon={Fingerprint} label="Oriden sign-ins" value={live.data?.id?.signins24h ?? null} note={live.data?.id ? 'last 24 hours, every app' : live.error ? 'Oriden stats unreadable right now' : 'Reading…'} spark={(live.data?.id?.hourly ?? []).slice(-12).map((h) => h.n)} loading={loading.live} />
        <Tile icon={MapIcon} label="Holder maps today" value={maps ? maps.today : null} note={maps ? `${fmt(maps.tokens)} tokens mapped today` : prod.error ? 'Map counter unreadable right now' : 'Reading…'} spark={maps?.daily.slice(-12).map((d) => d.maps)} loading={loading.prod} />
        <Tile icon={ShieldCheck} label={scans ? `Security scans, ${scans.daily.length} days` : 'Security scans'} value={scans ? scans.daily.reduce((s, d) => s + d.scans, 0) : null} note={scans ? `${fmt(scans.published)} published reports` : prod.error ? 'Scan counter unreadable right now' : 'Reading…'} spark={scans?.daily.some((d) => d.scans > 0) ? scans.daily.slice(-12).map((d) => d.scans) : undefined} loading={loading.prod} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <section className={panel} aria-labelledby="pub-maps">
          <h2 id="pub-maps" className={panelTitle}>
            Holder maps opened per day
          </h2>
          <LiveChart series={mapsDaily} kind="bars" unit="plain" height={160} empty={prod.error ? 'The map counter did not answer' : 'No maps opened yet'} loading={loading.prod} label="Holder maps opened per day" />
          <span className={mono}>Zayden holder map counter</span>
        </section>
        <section className={panel} aria-labelledby="pub-id">
          <h2 id="pub-id" className={panelTitle}>
            Oriden sign-ins per hour
          </h2>
          <LiveChart series={signins} kind="bars" unit="plain" height={160} empty={live.error ? 'Oriden stats did not answer' : 'No sign-ins in the last 24 hours'} loading={loading.live} label="Oriden sign-ins per hour, last 24 hours (Pacific time)" />
          <span className={mono}>Oriden public stats · hours in PT</span>
        </section>
      </div>
      <Services hub={hub.data} />
      <p className="m-0 text-[13px] leading-[1.5] text-muted">
        The other Gully products live in their own apps:{' '}
        <ExtLink href={`${SITE_URL}/products`} arrow={false} className="text-ink underline underline-offset-2 hover:text-gold">
          every product
        </ExtLink>
        .
      </p>
    </div>
  )
}

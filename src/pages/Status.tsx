import { BookOpen, FileJson } from 'lucide-react'
import { useEffect } from 'react'
import { NewTabMark } from '../components/LayoutLinks'
import { newTab } from '../components/LayoutNav'
import { Seo } from '../components/Seo'
import { StatusBoard, StatusGroupsChart } from '../components/status/StatusBoard'
import { eyebrow } from '../components/ui'
import { ChainChip } from '../components/ProjectRows'
import { FALLBACK_CHAINS } from '../content/ecosystem'
import { track } from '../lib/track'
import { DOCS_URL } from '../site-host'

/* /status: the public, live status of the Gully Labs stack (GET /api/status, server/status.mjs). Every figure is
   read from the server's own checks; nothing here is typed in. */

const rise = (i: number) => ({ animation: `gl-rise .55s ${i * 0.07}s ease both` })

export function StatusPage() {
  useEffect(() => {
    track('status-view', { from: document.referrer ? 'link' : 'direct' })
  }, [])
  return (
    <>
      <Seo page="/status" />
      {/* A compact hero (D4-14): the live board starts within the first screen, as on /chains. */}
      <section className="relative overflow-hidden px-page pt-10 pb-8 max-[599px]:pt-8">
        <div aria-hidden className="pointer-events-none absolute -top-40 right-[-10%] size-[620px] animate-glow rounded-full bg-[radial-gradient(circle,rgba(111,141,223,.14),transparent_62%)]" />
        <div className="relative grid items-start gap-6 min-[1180px]:grid-cols-[minmax(0,1fr)_minmax(360px,520px)] min-[1800px]:grid-cols-[minmax(0,860px)_minmax(0,1fr)]">
        <div className="flex max-w-[860px] flex-col gap-4">
          <span className={eyebrow} style={rise(0)}>
            STATUS
          </span>
          <h1 className="m-0 font-display text-h2 font-extrabold uppercase" style={rise(1)}>
            System <span className="text-gold">status</span>
          </h1>
          <p className="m-0 max-w-[680px] text-[16px] leading-[1.6] text-muted" style={rise(2)}>
            Every part of the stack we can check from our own server, checked once a minute: the API, how fresh the tracker is on each chain, the launch poller, the Telegram bot, the payment RPCs, Zayden, the security scan engine, contract monitors and the sources of the Zayden holder map. Not configured means the
            feature is switched off on this server, not broken.
          </p>
          <div className="flex flex-wrap gap-2" style={rise(3)} aria-label="Chains the Zayden holder map covers">
            {FALLBACK_CHAINS.map((c) => (
              <ChainChip key={c.key} chain={c.key} name={c.name} />
            ))}
          </div>
          <div className="flex flex-wrap gap-3" style={rise(3)}>
            <a href={`${DOCS_URL}/status`} {...newTab} className="inline-flex min-h-11 items-center gap-2 rounded-btn border border-line-strong px-4 text-[14px] text-ink transition-colors hover:border-gold">
              <BookOpen aria-hidden size={16} strokeWidth={1.75} className="text-gold" /> What each check means <NewTabMark size={13} />
            </a>
            <a href="/api/status" {...newTab} className="inline-flex min-h-11 items-center gap-2 rounded-btn border border-line-strong px-4 text-[14px] text-ink transition-colors hover:border-gold">
              <FileJson aria-hidden size={16} strokeWidth={1.75} className="text-gold" /> GET /api/status <NewTabMark size={13} />
            </a>
          </div>
        </div>
        <div className="max-[1179px]:hidden" style={rise(2)}>
          <StatusGroupsChart />
        </div>
        </div>
      </section>
      <section className="px-page pb-24" aria-label="Live status">
        <StatusBoard />
      </section>
    </>
  )
}

import { ArrowUpRight, ChartColumn, Database, Fuel, RefreshCw, WifiOff, type LucideIcon } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { TZ } from '../../lib/time'
import { gwei, readBase, type BlockHistory } from './chainNow'

/* Gully V3 "Blocks" parts for the app's own pages (owner pick 2026-12-29): the lead block, tiles to press and the live
   Base card. Markup and classes are the kit's (gully-ops sites/_shared/gully-v3 README, "Blocks parts"). */

/** The page's one figure and its one action, on kit blue. `value` null = still reading; `words` = what to say instead of a figure. */
export function LeadBlock({ icon: Icon, title, line, value, words, label, children, testId }: { icon: LucideIcon; title: string; line: ReactNode; value: number | null; words?: string | null; label: string; children: ReactNode; testId?: string }) {
  return (
    <section className="gls-head-block" data-testid={testId}>
      <h1>
        <Icon className="gls-i" aria-hidden />
        {title}
      </h1>
      <p className="m-0">{line}</p>
      <div className={`gls-lv ${words || value === null ? 'gls-words' : ''}`} data-lead>
        {words ?? (value === null ? 'Reading' : value.toLocaleString('en-US'))}
      </div>
      <div className="gls-ll">{label}</div>
      {children}
    </section>
  )
}

export function PressTile({ icon: Icon, label, sub, href, onClick, id }: { icon: LucideIcon; label: string; sub: string; href?: string; onClick?: () => void; id?: string }) {
  const inner = (
    <>
      <Icon className="gls-i" aria-hidden />
      <span>
        {label}
        <small>{sub}</small>
      </span>
      <ArrowUpRight className="gls-i gls-go" aria-hidden />
    </>
  )
  return href ? (
    <a className="gls-press" href={href} target="_blank" rel="noopener noreferrer" data-service-card={id}>
      {inner}
    </a>
  ) : (
    <button type="button" className="gls-press" onClick={onClick} data-service-card={id}>
      {inner}
    </button>
  )
}

const at = (ms: number) => `${new Date(ms).toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit', second: '2-digit' })} PT`

/** "Base right now": read when the page opens and every 15 s while it is in front. Two failed reads take the line away: an
    old line is never shown as Live. */
export function BaseNow({ read = readBase }: { read?: (after?: number) => Promise<BlockHistory> }) {
  const [d, setD] = useState<{ h: BlockHistory; at: number } | null>(null)
  const [down, setDown] = useState(false)
  const [tip, setTip] = useState<number | null>(null)
  const fails = useRef(0)
  const head = useRef(0)
  const busy = useRef(false)
  const last = useRef(0)
  const wrap = useRef<HTMLDivElement>(null)
  const tick = useCallback(async () => {
    if (busy.current) return
    busy.current = true
    last.current = Date.now()
    try {
      // offline is a read that failed, not a read to skip: the old line must not stay "Live"
      if (!navigator.onLine) throw new Error('offline')
      const h = await read(head.current)
      head.current = h.block
      fails.current = 0
      setD({ h, at: Date.now() })
      setDown(false)
    } catch {
      fails.current++
      if (fails.current > 1) setD(null)
      setDown((was) => was || fails.current > 1)
    } finally {
      busy.current = false
    }
  }, [read])
  useEffect(() => {
    let first = window.setTimeout(async () => {
      await tick()
      // a first read that failed is asked once more at once, so the card never waits 15 s to say so
      if (fails.current) first = window.setTimeout(() => void tick(), 1500)
    }, 0)
    const id = window.setInterval(() => {
      if (!document.hidden) void tick()
    }, 15_000)
    // back in front, or back online: read at once (not twice within 5 s: a chain needs time for a newer block)
    const back = () => {
      if (document.hidden || Date.now() - last.current < 5000) return
      // away for longer than two reads: the old line goes until the new one is here
      if (Date.now() - last.current > 30_000) setD(null)
      void tick()
    }
    document.addEventListener('visibilitychange', back)
    window.addEventListener('online', back)
    return () => {
      window.clearTimeout(first)
      window.clearInterval(id)
      document.removeEventListener('visibilitychange', back)
      window.removeEventListener('online', back)
    }
  }, [tick])

  const h = d?.h ?? null
  const n = h?.full.length ?? 0
  const max = h ? Math.max(5, ...h.full) * 1.08 : 1
  const x = (i: number) => (i / (n - 1)) * 100
  const y = (v: number) => 100 - (v / max) * 100
  const line = h ? h.full.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(2)} ${y(v).toFixed(2)}`).join('') : ''
  const newest = h ? h.full[n - 1] : null
  const top = h?.tip ? Math.max(...h.tip) : 0
  const move = (e: PointerEvent) => {
    const b = wrap.current?.getBoundingClientRect()
    if (b && h) setTip(Math.max(0, Math.min(n - 1, Math.round(((e.clientX - b.left) / b.width) * (n - 1)))))
  }
  const keys = (e: KeyboardEvent) => {
    const s = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0
    if (!s || !h) return
    e.preventDefault()
    setTip((t) => Math.max(0, Math.min(n - 1, (t ?? n - 1) + (t === null ? 0 : s))))
  }
  return (
    <section className="gls-pane hub-now" aria-label="Base right now" data-testid="base-now" data-state={h ? 'live' : down ? 'down' : 'reading'} data-live>
      <div className="gls-pane-h">
        <img src="/gully-v3/assets/chains/base.svg" alt="" width={20} height={20} className="gls-cmark" />
        <h2>Base right now</h2>
        <span className="gls-sp" />
        <span className={`gls-livedot ${h ? 'gls-ok' : down ? 'gls-bad' : ''}`}>
          <i />
          <span>{h ? 'Live' : down ? 'Not connected' : 'Reading'}</span>
        </span>
      </div>
      <div className="gls-pane-b">
        <div className="gls-cnow">
          <span className="gls-cv">{newest === null ? '–' : newest.toFixed(newest < 10 ? 1 : 0)}</span>
          <span className="gls-cu">% full, newest block</span>
          {h && (
            <span className="gls-cd">
              <Fuel className="gls-i" aria-hidden />
              Fee {gwei(h.fee)}
            </span>
          )}
        </div>
        <div ref={wrap} className="gls-cwrap" tabIndex={0} role="img" onPointerMove={move} onPointerLeave={() => setTip(null)} onBlur={() => setTip(null)} onKeyDown={keys} aria-label={h && newest !== null ? `How full each of the last ${n} blocks on Base was. Newest ${newest.toFixed(0)}%, lowest ${Math.min(...h.full).toFixed(0)}%, highest ${Math.max(...h.full).toFixed(0)}%.` : 'How full each block on Base was: not read yet'}>
          {h && newest !== null && (
            <>
              <svg className="gls-cline gls-drawin" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                <path className="gls-area" d={`${line}L100 100L0 100Z`} />
                <path className="gls-ln" d={line} />
              </svg>
              <i className="gls-cdot" style={{ top: `${y(newest)}%` }} />
              {tip !== null && (
                <div className="gls-ctip" aria-live="polite" data-side={tip > n / 2 ? 'l' : 'r'} style={{ left: `${x(tip)}%` }}>
                  Block {(h.block - n + 1 + tip).toLocaleString('en-US')}, {h.full[tip].toFixed(0)}% full
                </div>
              )}
            </>
          )}
          {!h && (
            <div className="gls-cerr" role="status">
              {down ? (
                <>
                  <WifiOff className="gls-i" aria-hidden /> Base did not answer
                  <button type="button" className="gls-btn" onClick={() => void tick()}>
                    <RefreshCw className="gls-i gls-s16" aria-hidden /> Try again
                  </button>
                </>
              ) : (
                <span>Reading Base</span>
              )}
            </div>
          )}
        </div>
        <div className="gls-csub">
          <div className="gls-sl">
            <ChartColumn className="gls-i" aria-hidden />
            {h ? (h.tip ? `Median tip in each block, highest ${gwei(top)}` : 'Tips not read') : 'Median tip in each block'}
          </div>
          <svg viewBox={`0 0 ${Math.max(n, 1) * 10} 30`} preserveAspectRatio="none" aria-hidden="true">
            {h?.tip?.map((v, i) => {
              const t = top ? Math.max(1.5, (v / top) * 30) : 1.5
              return <rect key={i} x={i * 10 + 1} y={30 - t} width={8} height={t} rx={1.5} />
            })}
          </svg>
        </div>
        <div className="gls-src">
          <Database className="gls-i" aria-hidden />
          {d && h ? `Base, block ${h.block.toLocaleString('en-US')}, read ${at(d.at)}` : 'Not read'}
        </div>
      </div>
    </section>
  )
}


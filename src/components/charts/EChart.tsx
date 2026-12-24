import { useEffect, useRef, useState } from 'react'
import type { EChartsCoreOption, EChartsType } from 'echarts/core'
import { loadECharts, motionFor, useReducedMotion, type ChartEvent } from './chart-utils'
import { ghostVariantOf, optionIsEmpty } from './chartData'
import { ChartError, ChartSkeleton, type SkeletonVariant } from './ChartSkeleton'
import { ChartEmpty } from './GhostChart'
import { hasLiveArea, liveDefaults, liveMarkers } from './liveMotion'
import { useInView } from './useMiniChart'
import { C, CHART_THEME_EVENT } from './chartTheme'

/* The one wrapper every chart on the site goes through. ECharts loads on demand (its own chunk),
   so the page paints first and the chart's box holds its size with a skeleton meanwhile. The
   chart follows its box (ResizeObserver), takes the brand theme (echarts-setup.ts), and is disposed
   on unmount. Data refreshes merge into the live instance, so bars, lines and arcs animate to their
   new values instead of redrawing. The first draw waits until the box scrolls into view, so the
   entry animation (bars growing, lines drawing, rings sweeping) plays where it can be seen rather
   than off-screen while the page loads. Under prefers-reduced-motion the animation is not switched off
   but made gentle (motionFor: ~150 ms, linear, no stagger), so a change still reads as a change.
   Live mode (`live`, on by default; CHART-KIT-LIVE.md): line charts get a pulsing "now" marker on the
   newest point of each plain line, an area fill that slowly breathes (CSS), a glide to new data (700 ms)
   and bars a gentle staggered grow-in. No per-frame JS, and every loop pauses while the chart is off
   screen. Under reduced motion the pulse and breathing stay, slower and smaller.
   If ECharts itself cannot load, or the caller says its data failed (`error`), the box shows
   "Couldn't load" with a retry button in place of the chart.
   Nothing real to draw (every series under 2 real points, or every value null/unknown; chartData.ts
   has the exact rule) shows the ghosted placeholder (ChartEmpty) with `emptyLabel` instead, so an
   unknown is never drawn as a flat zero. `empty` forces it on or off. */

export interface EChartProps {
  /** A plain ECharts option (loosely typed here: the charts build them as object literals). */
  option: object
  /** Box height; the skeleton takes the same size so nothing shifts when the chart arrives. */
  height: number | string
  /** Accessible summary of what the chart shows; the page's tables are the full alternative. */
  label: string
  /** SVG is crisper for small charts; canvas for many points. */
  renderer?: 'svg' | 'canvas'
  /** Components replaced (not merged) on update; series are matched by id so they animate. */
  replaceMerge?: string[]
  onEvents?: Record<string, (p: ChartEvent) => void>
  /** Arrow keys (and Home/End) step the tooltip through this many points of series `seriesIndex`. */
  steps?: { count: number; seriesIndex?: number }
  /** Receives the live instance (null once disposed), for charts driven from outside. */
  onChart?: (c: EChartsType | null) => void
  /** Shape of the loading placeholder. */
  skeleton?: SkeletonVariant
  /** The chart's data could not be read: shows the message (or a default) with `onRetry`. */
  error?: boolean | string
  onRetry?: () => void
  /** Live mode (default on): "now" marker, breathing area, glide to new data, staggered bars. false for a still chart. */
  live?: boolean
  /** 'auto' (default): ghost the chart when its option has nothing real to draw. true/false force it. */
  empty?: boolean | 'auto'
  /** The ghost's label, e.g. "Your payments will draw here". */
  emptyLabel?: string
  className?: string
  children?: React.ReactNode
}

interface Mark {
  key: string
  x: number
  y: number
  color: string
}
const sameMarks = (a: Mark[], b: Mark[]) => a.length === b.length && a.every((m, i) => m.key === b[i].key && m.color === b[i].color && Math.abs(m.x - b[i].x) < 0.5 && Math.abs(m.y - b[i].y) < 0.5)

export function EChart({ option, height, label, renderer = 'svg', replaceMerge = ['series'], onEvents, steps, onChart, skeleton = 'bars', live = true, error, onRetry, empty = 'auto', emptyLabel, className = '', children }: EChartProps) {
  const isEmpty = empty === 'auto' ? optionIsEmpty(option) : empty
  const el = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const [seen, setSeen] = useState(() => typeof IntersectionObserver === 'undefined')
  const chart = useRef<EChartsType | null>(null)
  const [lib, setLib] = useState<Awaited<ReturnType<typeof loadECharts>> | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  // Dark to light with the chart on the page: a new instance, on the colours as they are now.
  const [ground, setGround] = useState(0)
  useEffect(() => {
    const on = () => setGround((n) => n + 1)
    window.addEventListener(CHART_THEME_EVENT, on)
    return () => window.removeEventListener(CHART_THEME_EVENT, on)
  }, [])
  const reduced = useReducedMotion()
  const [, inView] = useInView(box)
  const [marks, setMarks] = useState<Mark[]>([])
  const events = useRef(onEvents)
  const notify = useRef(onChart)
  const step = useRef(-1)
  useEffect(() => {
    events.current = onEvents
    notify.current = onChart
  })

  useEffect(() => {
    let alive = true
    loadECharts().then(
      (m) => alive && setLib(m),
      () => alive && setFailed(true),
    )
    return () => {
      alive = false
    }
  }, [attempt])

  // Draw as soon as any of the box is on screen (a chart peeking in at the bottom must not say "Loading" for ever); after that it stays drawn and live.
  useEffect(() => {
    const node = box.current
    if (seen || !node) return
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && setSeen(true), { threshold: 0.01 })
    io.observe(node)
    return () => io.disconnect()
  }, [seen])

  // One instance per mount (and per renderer), resized with its box, disposed on the way out.
  useEffect(() => {
    const node = el.current
    if (!lib || !node) return
    const c = lib.echarts.init(node, lib.THEME_NAME, { renderer })
    chart.current = c
    const names = ['click', 'mouseover', 'mouseout', 'globalout', 'highlight', 'downplay', 'updateAxisPointer']
    for (const n of names) c.on(n, (p: ChartEvent) => events.current?.[n]?.(p))
    // ResizeObserver fires once as soon as it observes; resizing then would finish the entry animation
    // instantly. Resize only when the box really changed size.
    let size = `${node.clientWidth}x${node.clientHeight}`
    const ro = new ResizeObserver(() => {
      const next = `${node.clientWidth}x${node.clientHeight}`
      if (next === size) return
      size = next
      // A box collapsed to 0 (a hidden tab, a closing panel) has nothing to draw: resizing ECharts to 0
      // leaves zero-size canvases that throw on the next paint.
      if (!node.clientWidth || !node.clientHeight) return
      try {
        c.resize()
      } catch {
        /* the chart is being torn down */
      }
    })
    ro.observe(node)
    notify.current?.(c)
    return () => {
      ro.disconnect()
      notify.current?.(null)
      // ECharts can throw while disposing a chart whose canvas has collapsed to 0×0 (drawImage on a
      // zero-size layer, e.g. the Holder Map's live-trail layer). The instance is gone either way; a throw
      // here must never reach React's error boundary and take the whole page down.
      try {
        c.dispose()
      } catch {
        /* already torn down */
      }
      chart.current = null
    }
  }, [lib, renderer, ground])

  // The "now" marker: an HTML dot over the newest point of each plain line, placed from the chart's own
  // axes right after each update (so it glides with the line) and after a resize. Pure CSS pulse.
  const syncMarks = () => {
    const c = chart.current
    if (!live || !c || isEmpty) return setMarks((m) => (m.length ? [] : m))
    const next: Mark[] = []
    for (const s of liveMarkers(option)) {
      try {
        const [x, y] = c.convertToPixel({ seriesIndex: s.seriesIndex }, s.point as never) as unknown as number[]
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue
        const style = (c as never as { getModel: () => { getSeriesByIndex: (i: number) => { getData: () => { getVisual: (k: string) => unknown } } } }).getModel().getSeriesByIndex(s.seriesIndex).getData().getVisual('style') as { stroke?: string } | undefined
        next.push({ key: String(s.seriesIndex), x, y, color: s.color ?? (typeof style?.stroke === 'string' ? style.stroke : C.gold) })
      } catch {
        /* not a cartesian chart, or not laid out yet */
      }
    }
    setMarks((m) => (sameMarks(m, next) ? m : next))
  }
  const syncRef = useRef(syncMarks)
  useEffect(() => {
    syncRef.current = syncMarks
  })
  useEffect(() => {
    const c = chart.current
    if (!c) return
    const f = () => syncRef.current()
    c.on('finished', f)
    return () => {
      c.off('finished', f)
    }
  }, [lib, renderer, ground])

  // Every new option merges into the live chart: an update animates from the old values.
  useEffect(() => {
    const c = chart.current
    if (!c || !seen || isEmpty) return
    c.setOption(motionFor((live ? liveDefaults(option) : option) as EChartsCoreOption, reduced), { replaceMerge, lazyUpdate: false })
    syncMarks()
    // replaceMerge is a stable literal per call site
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [option, reduced, lib, renderer, ground, seen, isEmpty, live])

  const onKeyDown = (e: React.KeyboardEvent) => {
    const c = chart.current
    if (!c || !steps || !steps.count || isEmpty) return
    const seriesIndex = steps.seriesIndex ?? 0
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft' || e.key === 'Home' || e.key === 'End') {
      e.preventDefault()
      const cur = step.current
      const last = steps.count - 1
      step.current = e.key === 'Home' ? 0 : e.key === 'End' ? last : e.key === 'ArrowRight' ? (cur < 0 ? 0 : Math.min(last, cur + 1)) : cur < 0 ? last : Math.max(0, cur - 1)
      c.dispatchAction({ type: 'downplay', seriesIndex })
      c.dispatchAction({ type: 'highlight', seriesIndex, dataIndex: step.current })
      c.dispatchAction({ type: 'showTip', seriesIndex, dataIndex: step.current })
    } else if (e.key === 'Escape') {
      step.current = -1
      c.dispatchAction({ type: 'downplay', seriesIndex })
      c.dispatchAction({ type: 'hideTip' })
    }
  }

  const broken = failed || !!error
  return (
    <div ref={box} className={`relative w-full ${className}`} style={{ height }} data-live={live ? (inView ? 'on' : 'paused') : undefined} data-live-area={live && !isEmpty && renderer === 'svg' && hasLiveArea(option) ? '' : undefined}>
      <div
        ref={el}
        className={`absolute inset-0 rounded-input outline-offset-4 transition-opacity duration-300 ${lib && seen && !error && !isEmpty ? 'opacity-100' : 'opacity-0'}`}
        role="img"
        data-chart=""
        aria-label={label}
        aria-hidden={error || isEmpty ? true : undefined}
        tabIndex={steps && !error && !isEmpty ? 0 : undefined}
        onKeyDown={steps ? onKeyDown : undefined}
        onBlur={() => {
          step.current = -1
          const c = chart.current
          if (!c) return
          c.dispatchAction({ type: 'hideTip' })
          if (steps) c.dispatchAction({ type: 'downplay', seriesIndex: steps.seriesIndex ?? 0 })
        }}
      />
      {(!lib || !seen) && !broken && !isEmpty && <ChartSkeleton variant={skeleton} />}
      {isEmpty && !broken && <ChartEmpty label={emptyLabel} variant={ghostVariantOf(option)} />}
      {broken && (
        <ChartError
          message={typeof error === 'string' ? error : failed ? "Couldn't load the chart." : undefined}
          onRetry={
            failed
              ? () => {
                  setFailed(false)
                  setAttempt((a) => a + 1)
                }
              : onRetry
          }
        />
      )}
      {live &&
        !broken &&
        !isEmpty &&
        marks.map((m) => (
          <span key={m.key} aria-hidden className="gl-live-mark" style={{ left: m.x, top: m.y }}>
            <i className="absolute -m-[3px] block size-[6px] rounded-full" style={{ background: m.color, boxShadow: `0 0 6px ${m.color}` }} />
            <i className="gl-live-ring absolute -m-[3px] block size-[6px] rounded-full border" style={{ borderColor: m.color }} />
          </span>
        ))}
      {!broken && !isEmpty && children}
    </div>
  )
}

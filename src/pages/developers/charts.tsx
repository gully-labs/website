import { useMemo, type ReactNode } from 'react'
import { C, ringPreset, sparklinePreset } from '../../components/charts/chartPresets'
import { EChart } from '../../components/charts/EChart'
import { QuietEmpty } from './kit'

/* The Overview's small charts on the shared ECharts kit (src/components/charts; ECharts loads lazily in its
   own chunk, the box keeps its size with a skeleton meanwhile, and reduced motion is handled by the kit):
   a sparkline with a pulsing live dot, two concentric progress rings and a thin meter. They draw only the numbers they
   are given: no smoothing, no sample data. With no data there is no curve at all: the kit's quiet empty state says what
   will be counted. */

export interface BarSeries {
  id: string
  name: string
  color: string
}

export interface BarColumn {
  /** Short label for the axis, long one for the tooltip. */
  label: string
  long: string
  /** Requests per series id. */
  values: Record<string, number>
  total: number
  /** 429 answers in the bucket (already inside `total`); undefined when the server does not say. */
  limited?: number
}

const fmt = (n: number) => n.toLocaleString('en-US')

/** A small trend line with a live dot on the newest point. Fewer than two values draws nothing. */
export function Spark({ values, color, w = 80, h = 28, label }: { values: number[]; color: string; w?: number; h?: number; label?: string }) {
  const option = useMemo(() => sparklinePreset({ data: values, color, area: true, pulse: true, fmt }), [values, color])
  if (values.length < 2) return <span aria-hidden className="inline-block" style={{ width: w, height: h }} />
  return (
    <span className="block shrink-0" style={{ width: w }}>
      <EChart option={option} height={h} skeleton="line" label={label ?? `Trend: ${values.map(fmt).join(', ')}`} />
    </span>
  )
}

/** Two concentric progress rings (0–100 each); they sweep in from zero and glide on refresh. A null ring is
    drawn as its empty track only (unknown, never 0). */
export function DoubleRing({ outer, inner, size = 132, children, label }: { outer: number | null; inner: number | null; size?: number; children: ReactNode; label: string }) {
  const option = useMemo(() => {
    const ring = (id: string, v: number | null, color: string, radius: [string, string]) => {
      const pct = v === null ? 0 : Math.max(0, Math.min(100, v))
      return {
        id,
        ...ringPreset({ radius, padAngle: 0 }),
        emphasis: { disabled: true },
        silent: true,
        itemStyle: { borderRadius: 6 },
        data: [
          { name: 'used', value: pct, itemStyle: { color: v === null ? C.grid : color } },
          { name: 'left', value: 100 - pct, itemStyle: { color: C.grid } },
        ],
      }
    }
    return { tooltip: { show: false }, series: [ring('outer', outer, C.gold, ['74%', '94%']), ring('inner', inner, '#6F8DDF', ['50%', '66%'])] }
  }, [outer, inner])
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <EChart option={option} height={size} skeleton="ring" label={label}>
        <span className="pointer-events-none absolute inset-0 grid place-items-center text-center">{children}</span>
      </EChart>
    </div>
  )
}

/** A thin horizontal meter that fills from zero and glides to new values. */
export function Meter({ value, max, label, tone }: { value: number; max: number; label: string; tone?: string }) {
  const pct = Math.min(100, (value / Math.max(1, max)) * 100)
  const color = tone ?? (pct >= 100 ? C.error : C.gold)
  const option = useMemo(
    () => ({
      grid: { left: 0, right: 0, top: 0, bottom: 0 },
      xAxis: { type: 'value', show: false, max: 100 },
      yAxis: { type: 'category', show: false, data: [''] },
      tooltip: { show: false },
      series: [{ id: 'm', type: 'bar', data: [pct], barWidth: '100%', showBackground: true, backgroundStyle: { color: C.grid, borderRadius: 4 }, itemStyle: { color, borderRadius: 4 }, animationDuration: 600, animationEasing: 'cubicOut', animationDurationUpdate: 600, silent: true }],
    }),
    [pct, color],
  )
  return (
    <span className="block h-2 overflow-hidden rounded-[4px]" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={value}>
      <EChart option={option} height={8} skeleton="line" label={label} />
    </span>
  )
}

/* ---------------------------------------------------- nothing to draw yet --- */

/** A KPI with nothing to draw yet: a plain dashed base line, no curve (there is no data to have a shape). */
export function GhostSpark({ w = 80, h = 28 }: { color?: string; w?: number; h?: number }) {
  return (
    <span className="flex shrink-0 items-end" style={{ width: w, height: h }} data-ghost title="No data yet">
      <span className="mb-1 block w-full border-t border-dashed border-line-strong" aria-hidden />
    </span>
  )
}

/** A chart with nothing to draw yet: the kit's quiet empty state (kit.tsx), with what will be counted and the next step. */
export function GhostCurves({ height, title, children }: { height: number; title: string; children?: ReactNode }) {
  return (
    <QuietEmpty title={title} minHeight={height}>
      {children}
    </QuietEmpty>
  )
}

import { Check, ChevronDown, Info, Loader2, RefreshCw, X } from 'lucide-react'
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'

/* Shared building blocks that keep every app page compact (owner, 2026-10-18: "make all app pages more
   compact and everything visible ... steppers and all menus need icons even sub menus"):

   - useSubTab + SubTabs: real tabs that show one section at a time. Deep-linkable as #<page>/<sub>
     (e.g. #merchant/links), the last one remembered per page, the bar sticky under the app header, every tab
     with an icon and an optional count badge.
   - Stepper: a horizontal setup stepper. Done steps get an animated check, only the current step's form is
     shown (the caller renders it as children), and once every step is done it folds into a thin progress
     bar that can be reopened.
   - InfoTip: a one-line summary with an (i) popover for the long explanation. */

const ICON = 15

/* ------------------------------------------------------------------ sub-tabs --- */

export type SubTabItem<T extends string> = { id: T; label: string; icon: ReactNode; count?: number | null; dot?: boolean; /** A quota indicator (used of allowed): shown even at 0. */ keepZero?: boolean }

/** The kit's tabs (gls-vtabs), sticky under the app header (48px). Arrow keys move between tabs; on a phone the row scrolls sideways
    inside itself, never the page. */
export function SubTabs<T extends string>({ items, value, onChange, label, idBase }: { items: SubTabItem<T>[]; value: T; onChange: (t: T) => void; label: string; idBase: string }) {
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === ' ') {
      e.preventDefault()
      return (e.target as HTMLElement).click()
    }
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return
    e.preventDefault()
    const i = items.findIndex((t) => t.id === value)
    const n = items.length
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : (i + (e.key === 'ArrowLeft' ? -1 : 1) + n) % n
    onChange(items[next].id)
    ;(e.currentTarget.querySelector(`[data-sub="${items[next].id}"]`) as HTMLElement | null)?.focus()
  }
  const page = PAGE_OF[idBase] ?? idBase
  return (
    <div className="sticky top-12 z-20 bg-bg print:static" data-testid="sub-tabs">
      <div role="tablist" aria-label={label} onKeyDown={onKey} className="gls-vtabs">
        {items.map((t) => {
          const on = t.id === value
          return (
            <a
              key={t.id}
              href={`#${page}/${t.id}`}
              role="tab"
              id={`${idBase}-tab-${t.id}`}
              aria-selected={on}
              aria-controls={`${idBase}-panel`}
              tabIndex={on ? 0 : -1}
              data-sub={t.id}
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
                e.preventDefault()
                onChange(t.id)
              }}
              className={on ? 'gls-on' : ''}
            >
              <span className={`shrink-0 ${on ? 'text-gold' : ''}`}>{t.icon}</span>
              {t.label}
              {t.count !== undefined && t.count !== null && (t.count !== 0 || t.keepZero) && <span className={`rounded-full px-[7px] font-mono text-[11px] leading-[20px] ${on ? 'bg-[var(--color-wash)] text-gold' : 'bg-surface-deep text-faint'}`}>{t.count}</span>}
              {t.dot && <span className="size-[6px] rounded-btn bg-gold" aria-label="needs attention" />}
            </a>
          )
        })}
      </div>
    </div>
  )
}

/** The page a tab bar belongs to, where its id is not the page's hash. */
const PAGE_OF: Record<string, string> = { ov: 'overview', 'ga-sub': 'analytics', sec: 'scans' }

/** The panel a SubTabs bar controls (fades in on each switch). */
export function SubPanel({ idBase, value, children }: { idBase: string; value: string; children: ReactNode }) {
  return (
    <div key={value} id={`${idBase}-panel`} role="tabpanel" aria-labelledby={`${idBase}-tab-${value}`} className="flex min-w-0 flex-col gap-4" style={{ animation: 'gl-fade .25s ease both' }} data-sub-panel={value}>
      {children}
    </div>
  )
}

/* ------------------------------------------------------------------- stepper --- */

export type Step = { id: string; label: string; icon?: ReactNode; done: boolean; note?: string }

/** A horizontal stepper. `current` is the first step not done unless the user picked another. Children render
    the current step's form; `children(stepId)`. When every step is done it folds into a thin bar. */
/** `startFolded`: open as the thin bar (progress, the next step, Continue) even while steps are left, so a
    setup flow never pushes the page below the fold; Continue opens the current step's form. */
export function Stepper({ title, steps, children, testId = 'stepper', foldWhenDone = true, startFolded = false }: { title: string; steps: Step[]; children?: (id: string) => ReactNode; testId?: string; foldWhenDone?: boolean; startFolded?: boolean }) {
  const firstOpen = steps.find((s) => !s.done)?.id ?? null
  const [picked, setPicked] = useState<string | null>(null)
  const [unfolded, setUnfolded] = useState(false)
  const current = picked && steps.some((s) => s.id === picked) ? picked : firstOpen
  const done = steps.filter((s) => s.done).length
  const all = done === steps.length
  const id = useId()
  // A step finishing moves the stepper on (unless the user is looking at another step on purpose).
  const prevOpen = useRef(firstOpen)
  useEffect(() => {
    if (prevOpen.current !== firstOpen) setPicked(null)
    prevOpen.current = firstOpen
  }, [firstOpen])

  const next = steps.find((s) => !s.done) ?? null
  if (!all && startFolded && !unfolded)
    return (
      <section aria-label={title} className="gls-pane flex min-h-11 flex-wrap items-center gap-x-4 gap-y-2 rounded-[12px] border border-line bg-surface px-4 py-2" data-testid={testId} data-folded style={{ animation: 'gl-fade .3s ease both' }}>
        <span className="text-[13px] font-semibold text-ink">{title}</span>
        <span className="text-[12px] tabular-nums text-faint">
          {done} of {steps.length}
        </span>
        <span className="h-[4px] min-w-[60px] flex-[1_1_80px] overflow-hidden rounded-full bg-surface-deep" role="progressbar" aria-label={`${title} progress`} aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={done}>
          <span className="block h-full origin-left rounded-btn bg-gold transition-[width] duration-700" style={{ width: `${(done / steps.length) * 100}%`, animation: 'gl-grow-x .7s cubic-bezier(.2,.8,.2,1) both' }} />
        </span>
        {next && (
          <span className="min-w-0 truncate text-[12px] text-dim" data-testid={`${testId}-next`}>
            Next: <b className="font-medium text-ink">{next.label}</b>
          </span>
        )}
        <button type="button" onClick={() => setUnfolded(true)} className="gls-btn gls-primary inline-flex min-h-11 items-center gap-1 rounded-btn bg-gold px-3 text-[13px] font-semibold text-bg transition-colors hover:bg-gold-hover" aria-expanded={false} data-testid={`${testId}-continue`}>
          Continue <ChevronDown size={13} aria-hidden />
        </button>
      </section>
    )
  if (all && foldWhenDone && !unfolded)
    return (
      <section aria-label={title} className="gls-pane flex min-h-9 items-center gap-3 rounded-[12px] border border-line bg-surface px-4 py-1" data-testid={testId} data-folded style={{ animation: 'gl-fade .3s ease both' }}>
        <span className="grid size-5 shrink-0 place-items-center rounded-full bg-green text-bg" aria-hidden>
          <Check size={12} strokeWidth={3} />
        </span>
        <span className="text-[13px] font-medium text-ink">{title}</span>
        <span className="text-[12px] tabular-nums text-faint">
          {done} of {steps.length} done
        </span>
        <span className="h-[3px] min-w-[40px] flex-1 overflow-hidden rounded-full bg-surface-deep" role="progressbar" aria-label={`${title} progress`} aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={done}>
          <span className="block h-full w-full origin-left rounded-full bg-green" style={{ animation: 'gl-grow-x .6s cubic-bezier(.2,.8,.2,1) both' }} />
        </span>
        <button type="button" onClick={() => setUnfolded(true)} className="inline-flex min-h-11 items-center gap-1 rounded-full px-2 text-[12px] text-muted hover:text-ink" aria-expanded={false}>
          Steps <ChevronDown size={13} aria-hidden />
        </button>
      </section>
    )

  return (
    <section aria-labelledby={`${id}-t`} className="gls-pane flex min-w-0 flex-col gap-4 rounded-card border border-line bg-surface p-4" data-testid={testId} style={{ animation: 'gl-fade .3s ease both' }}>
      <div className="flex items-center gap-2">
        <h2 id={`${id}-t`} className="m-0 text-[14px] font-semibold text-ink">
          {title}
        </h2>
        <span className="text-[12px] tabular-nums text-faint">
          {done} of {steps.length}
        </span>
        {(all || startFolded) && (
          <button type="button" onClick={() => setUnfolded(false)} className="ml-auto inline-flex min-h-11 items-center gap-1 rounded-full px-2 text-[12px] text-muted hover:text-ink" aria-expanded>
            Fold <ChevronDown size={13} className="rotate-180" aria-hidden />
          </button>
        )}
      </div>
      <ol className="m-0 flex list-none items-start p-0" data-testid={`${testId}-steps`}>
        {steps.map((s, i) => {
          const on = s.id === current
          return (
            <li key={s.id} className="flex min-w-0 flex-1 items-start" data-step={s.id} data-state={s.done ? 'done' : on ? 'current' : 'todo'}>
              <button type="button" onClick={() => setPicked(s.id)} aria-current={on ? 'step' : undefined} className="group flex min-h-11 min-w-0 flex-1 flex-col items-center gap-[6px] rounded-[10px] px-1 py-1 text-center">
                <span className="flex w-full items-center">
                  <span className={`h-[2px] flex-1 rounded-full ${i === 0 ? 'opacity-0' : steps[i - 1].done ? 'bg-gold' : 'bg-line-strong'}`} aria-hidden />
                  <span className={`relative grid size-7 shrink-0 place-items-center rounded-full border font-mono text-[12px] transition-colors ${s.done ? 'border-gold bg-gold text-bg' : on ? 'border-gold text-gold shadow-[0_0_0_4px_var(--color-wash,transparent)]' : 'border-line-strong text-faint group-hover:border-line-hover'}`}>
                    {s.done ? <Check key="c" size={14} strokeWidth={3} style={{ animation: 'gl-check-pop .45s cubic-bezier(.2,1.4,.4,1) both' }} aria-hidden /> : (s.icon ?? i + 1)}
                  </span>
                  <span className={`h-[2px] flex-1 rounded-full ${i === steps.length - 1 ? 'opacity-0' : s.done ? 'bg-gold' : 'bg-line-strong'}`} aria-hidden />
                </span>
                <span className={`max-w-full truncate text-[12px] leading-tight ${on ? 'max-[600px]:whitespace-normal' : 'max-[600px]:hidden'} ${on ? 'font-semibold text-ink' : s.done ? 'text-muted' : 'text-dim'}`}>
                  {s.label}
                  <span className="sr-only"> · {s.done ? 'done' : on ? 'current step' : 'to do'}</span>
                </span>
              </button>
            </li>
          )
        })}
      </ol>
      {current && children && (
        <div key={current} className="flex min-w-0 flex-col gap-2 border-t border-line pt-3" style={{ animation: 'gl-fade .25s ease both' }} data-testid={`${testId}-body`}>
          {children(current)}
        </div>
      )}
    </section>
  )
}

/** A read-only progress tracker (a transaction going Sent, Mined, Verified; a scan going queued, running, done):
    the same circles, connectors and check-pop as the Stepper, but driven by the caller's state instead of the
    user's clicks. `state` per step: done, active (spinner), failed or todo; `after` is extra content beside the
    label (a link to the transaction). SafeDeploy and the Security flows use it, so there is one stepper look. */
export type ProgressStep = { id: string; label: string; state: 'done' | 'active' | 'failed' | 'todo'; after?: ReactNode; /** Shown in the circle while the step is still to do (the number otherwise). */ icon?: ReactNode; /** A step that does not apply this time: struck through, with `after` as the reason. */ skipped?: boolean }
export function ProgressSteps({ steps, label, testId = 'progress-steps' }: { steps: ProgressStep[]; label: string; testId?: string }) {
  // More than three steps do not fit a phone with their names: the circles stay, the current step is named under them.
  const long = steps.length > 3
  const at = Math.max(0, steps.findIndex((s) => s.state === 'active' || s.state === 'failed'))
  const now = steps.every((s) => s.state === 'done') ? steps.length - 1 : at
  return (
    <>
    <ol className="m-0 flex list-none items-stretch gap-0 p-0" aria-label={label} data-testid={testId}>
      {steps.map((s, i) => {
        const done = s.state === 'done'
        const active = s.state === 'active'
        const failed = s.state === 'failed'
        return (
          <li key={s.id} className={`flex min-w-0 flex-1 items-center gap-2 ${long ? 'max-[600px]:gap-1 max-[600px]:last:flex-none' : ''}`} aria-current={active ? 'step' : undefined} data-step={s.id} data-state={s.state}>
            <span className="relative flex size-7 shrink-0 items-center justify-center">
              {active && <span aria-hidden className="absolute inset-0 rounded-full border border-gold-line animate-[gl-pulse-ring_1.6s_ease-out_infinite]" />}
              <span className={`grid size-7 place-items-center rounded-full border text-bg transition-colors duration-500 ${done ? 'border-success-line bg-green' : failed ? 'border-error-line bg-error' : active ? 'border-gold bg-gold' : 'border-line-strong bg-transparent'}`}>
                {done ? <Check size={14} aria-hidden style={{ animation: 'gl-check-pop .45s cubic-bezier(.2,1.4,.4,1) both' }} /> : failed ? <X size={14} aria-hidden /> : active ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <span className="text-[12px] text-faint tabular-nums">{s.icon ?? i + 1}</span>}
              </span>
            </span>
            <span className={`min-w-0 truncate text-[13px] ${done || active ? 'text-ink' : failed ? 'text-error' : 'text-faint'} ${s.skipped ? 'line-through' : ''} ${long ? 'max-[600px]:sr-only' : ''}`}>
              {s.label}
              <span className="sr-only"> · {done ? 'done' : failed ? 'failed' : active ? 'current step' : 'to do'}</span>
              {s.after}
            </span>
            {i < steps.length - 1 && (
              <span aria-hidden className="mx-1 h-px min-w-3 flex-1 overflow-hidden bg-line">
                <span className={`block h-full origin-left bg-green transition-transform duration-700 ${done ? 'scale-x-100' : 'scale-x-0'}`} />
              </span>
            )}
          </li>
        )
      })}
    </ol>
    {long && (
      <p className="m-0 mt-2 hidden text-[13px] text-ink max-[600px]:block" aria-hidden>
        <span className="text-faint tabular-nums">
          {now + 1} of {steps.length}
        </span>{' '}
        {steps[now].label}
      </p>
    )}
    </>
  )
}

/* ------------------------------------------------------------------- info tip --- */

/** A one-line summary with an (i) button: the long explanation opens in a small popover (click, Escape closes). */
export function InfoTip({ summary, children, className = '' }: { summary: ReactNode; children: ReactNode; className?: string }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLSpanElement>(null)
  const id = useId()
  useEffect(() => {
    if (!open) return
    const out = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false)
    const esc = (e: globalThis.KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', out)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('mousedown', out)
      document.removeEventListener('keydown', esc)
    }
  }, [open])
  return (
    <span ref={box} className={`relative flex min-w-0 items-center gap-1 text-[12px] text-dim ${className}`} data-testid="info-tip">
      <span className="min-w-0 line-clamp-2 [overflow-wrap:anywhere]">{summary}</span>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls={id} aria-label="More about this" className="-my-[10px] -mr-2 inline-flex size-11 shrink-0 items-center justify-center rounded-full text-faint transition-colors hover:text-gold">
        <Info size={ICON} aria-hidden />
      </button>
      {open && (
        <span id={id} role="note" className="absolute top-full left-0 z-30 mt-1 block w-[min(420px,calc(100vw-32px))] rounded-[12px] border border-line-strong bg-surface-deep p-3 text-[12px] leading-[1.55] whitespace-normal text-ink-2 shadow-[var(--shadow-sheet,0_12px_32px_rgba(0,0,0,.5))]" style={{ animation: 'gl-fade .15s ease both' }}>
          {children}
        </span>
      )}
    </span>
  )
}

/* ---------------------------------------------------------------- KPI strip --- */

/** One row of four small KPI tiles (two a row on a phone). Use AnimatedNumber for the values. */
export function KpiRow({ children, label }: { children: ReactNode; label: string }) {
  return (
    <section aria-label={label} className="@container">
      <div className="grid grid-cols-2 gap-3 @min-[640px]:grid-cols-4">{children}</div>
    </section>
  )
}

export function KpiTile({ label, icon, children, note, i = 0 }: { label: string; icon?: ReactNode; children: ReactNode; note?: ReactNode; i?: number }) {
  return (
    <div className="gls-pane flex min-w-0 flex-col gap-2 rounded-[12px] border border-line bg-surface p-4" style={{ animation: `gl-rise .45s ${i * 0.05}s cubic-bezier(.2,.8,.2,1) both` }} data-tile={label}>
      <span className="flex items-center gap-[6px] text-[12px] text-dim">
        {icon && <span className="shrink-0 text-gold">{icon}</span>}
        <span className="min-w-0 [overflow-wrap:anywhere]">{label}</span>
      </span>
      <span className="font-mono text-[22px] leading-none font-semibold tracking-[-0.02em] text-ink">{children}</span>
      {note && <span className="text-[12px] [overflow-wrap:anywhere] text-faint">{note}</span>}
    </div>
  )
}

/* ------------------------------------------------------------ refresh / unknown --- */

/** "couldn't refresh · retry" beside a section whose last refresh failed (its last good data stays shown). */
export function RefreshChip({ error, onRetry, className = '' }: { error: string | null; onRetry: () => void; className?: string }) {
  if (!error) return null
  return (
    <button type="button" onClick={onRetry} title={`The last refresh failed: ${error}. Retrying on its own; press to retry now.`} className={`inline-flex min-h-7 relative after:absolute after:inset-x-0 after:-inset-y-[8px] items-center gap-[6px] rounded-full border border-error/40 bg-error/10 px-[10px] text-[12px] text-error transition-colors hover:border-error ${className}`} data-testid="refresh-chip" style={{ animation: 'gl-fade .2s ease both' }}>
      <RefreshCw size={12} aria-hidden /> Could not refresh. Retry
    </button>
  )
}

/** The value of something we cannot read right now: a dash with a tooltip, never a 0. */
export function Unknown({ why = 'not available right now', className = '' }: { why?: string; className?: string }) {
  return (
    <span className={`text-faint ${className}`} title={why} aria-label={why} data-unknown>
      —
    </span>
  )
}

import { AlertTriangle } from 'lucide-react'
import type { ReactNode } from 'react'
import { QuietEmpty } from './kit'

/* Small components shared by the dashboard's panels (Dashboard, Billing, Alerts); class strings are in styles.ts. */

export function ErrorLine({ children, onRetry }: { children: ReactNode; onRetry?: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-input border border-error-line bg-error/10 px-4 py-3 text-[14px] text-error" role="alert">
      <AlertTriangle size={16} aria-hidden />
      <span className="min-w-0 flex-1">{children}</span>
      {onRetry && (
        <button type="button" onClick={onRetry} className="-my-2 inline-flex min-h-11 items-center px-2 text-[13px] font-medium text-ink-2 underline underline-offset-4 hover:text-ink">
          Retry
        </button>
      )}
    </div>
  )
}

export function Skeleton({ h = 20, w = '100%' }: { h?: number; w?: number | string }) {
  return <span aria-hidden className="block animate-shimmer rounded-[4px] bg-[linear-gradient(90deg,var(--color-surface-hover)_0%,var(--color-line-strong)_50%,var(--color-surface-hover)_100%)] bg-[length:200%_100%]" style={{ height: h, width: w }} />
}

/** A one-line empty list (no pay link yet, no delivery yet): the icon and the line, nothing moving. */
export function EmptyLine({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <p className="m-0 flex items-center gap-3 rounded-input border border-dashed border-line-strong px-3 py-3 text-[13px] text-muted" data-empty>
      <span className="grid size-7 shrink-0 place-items-center text-gold">{icon}</span>
      <span className="min-w-0">{children}</span>
    </p>
  )
}

/** An empty list with a next step: the kit owl on its plate, a title, a line of text and the action. */
export function Empty({ title, children, action }: { icon?: ReactNode; title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <QuietEmpty title={title} testId="empty">
      <span>{children}</span>
      {action && <span className="mt-1 flex flex-wrap gap-2">{action}</span>}
    </QuietEmpty>
  )
}

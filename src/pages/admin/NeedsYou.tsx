import { ArrowRight, CircleAlert, CircleCheck } from 'lucide-react'

export interface Need {
  id: string
  title: string
  detail: string
  href: string
  action: string
}

/** What only the owner can do, each with the page where it is done (server/owner-needs.mjs). First on the Overview. */
export function NeedsYou({ items }: { items?: Need[] }) {
  return (
    <section aria-labelledby="needs-you" className="flex min-w-0 flex-col gap-3 rounded-card border border-line bg-surface p-6">
      <h2 id="needs-you" className="m-0 font-display text-[22px] font-bold uppercase">Needs you</h2>
      {!items ? (
        <p className="m-0 text-[14px] text-muted">Not read.</p>
      ) : items.length === 0 ? (
        <p className="m-0 flex items-center gap-2 text-[14px] text-muted"><CircleCheck size={16} aria-hidden className="shrink-0 text-green" /> Nothing right now.</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {items.map((n) => (
            <li key={n.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-input border border-line px-4 py-3">
              <CircleAlert size={18} aria-hidden className="shrink-0 text-gold" />
              <span className="flex min-w-0 flex-1 basis-[200px] flex-col gap-0.5">
                <span className="text-[14px] font-semibold">{n.title}</span>
                <span className="text-[13px] text-muted">{n.detail}</span>
              </span>
              <a href={n.href} className="inline-flex min-h-11 items-center gap-2 rounded-btn border border-line-strong px-4 text-[13px] font-semibold text-ink no-underline">
                {n.action} <ArrowRight size={16} aria-hidden />
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

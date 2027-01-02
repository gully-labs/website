import { Loader2 } from 'lucide-react'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { Link } from 'react-router'
import { noteLinkOrder, onOrders, openLinkOrder, readOrder } from '../solana/hold'

/* A payment that is not over belongs on the page whatever became of its invoice: the server still books one that was sent in
   time, and "expired without a payment" would send the person to pay a second time. */

/** Whether this browser has a payment for `key` that is not over. `reread`: another tab saw it arrive, so read the invoice again. */
export function useFollowed(key: string, paid: boolean, reread: () => void, link?: { id: string; path: string } | null): boolean {
  const s = useSyncExternalStore(onOrders, () => readOrder(key)?.s ?? null)
  const open = s === 'asking' || s === 'open'
  const [was, setWas] = useState(open)
  if (open && !was) setWas(true)
  const landed = was && s === 'landed'
  const again = landed && !paid
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => void (again && reread()), [again])
  const linkId = link?.id
  const path = link?.path
  useEffect(() => {
    if (open && linkId && path) noteLinkOrder(linkId, key, path)
  }, [open, linkId, path, key])
  return !paid && (open || landed)
}

/** Above the checkout of an invoice that can no longer be paid, while a payment for it is not over. */
export function StillFollowed({ state }: { state: string }) {
  return (
    <p className="m-0 flex items-start gap-2 rounded-input border border-gold-line bg-bg px-4 py-3 text-[14px] leading-[1.6] text-ink" role="status" data-testid="still-followed">
      <Loader2 size={15} className="mt-[4px] shrink-0 animate-spin text-gold" aria-hidden /> <span>{state} Your payment is still being checked here. Do not pay again.</span>
    </p>
  )
}

/** On a pay link: a payment made from it earlier is not over. A warning only, because a link may be paid twice on purpose. */
export function LinkStillPaying({ link }: { link: string }) {
  const path = useSyncExternalStore(onOrders, () => openLinkOrder(link))
  if (!path) return null
  return (
    <p className="m-0 rounded-input border border-gold-line bg-bg px-4 py-3 text-[14px] leading-[1.6] text-ink" role="status" data-testid="link-still-paying">
      You have a payment from this link that is still being checked. A new one would be a second payment.{' '}
      <Link to={path} className="inline-flex min-h-11 items-center text-gold underline underline-offset-4">
        See that payment
      </Link>
    </p>
  )
}

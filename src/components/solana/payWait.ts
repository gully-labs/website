/* Waiting for a payment, shared by the two checkouts (pay/QuotePay.tsx and pages/pay/Checkout.tsx): what an answer of the
   verify endpoint means, and how a payment is looked for when the wallet gave no signature. While either is undecided nobody
   is offered the Pay button. No React here: tested by scripts/test-solana-send.mjs. */

import { closeOrder, nap, openOrder, prompting, readOrder, signOrder, type Order } from './hold.ts'
import { follow } from './send.ts'

/** paid. wait: not known yet, ask again. already: this payment or checkout is closed, paying again would be a second payment. ended: checked, and it is not this payment. */
export function verdict(r: { ok: boolean; status: number; error?: string }): 'paid' | 'wait' | 'already' | 'ended' {
  if (r.ok) return r.status === 202 ? 'wait' : 'paid'
  if (r.status === 409) return /being checked/i.test(r.error ?? '') ? 'wait' : 'already'
  // failed on chain or the wrong payment (422), not a transaction (400), no such checkout (404)
  return [400, 404, 422].includes(r.status) ? 'ended' : 'wait'
}

/** The money arrived but does not fit this quote (too late, too little): the answer says to write to us or to the store. Paying again would be a second payment. */
export const arrived = (said: string) => /write to team@|contact the store/i.test(said)

/** On a chain other than Solana a payment has no last block, so the wait has no end; after this long it is asked for less often. */
export const SLOW_MS = 10 * 60_000
/** Said by the server when no node has seen the transaction (an unreadable chain says something else). */
export const unknown = (said: string) => /does not know/i.test(said)
export const SLOW = 'We are still checking this payment. Do not pay again: it can still arrive. You can come back to this page later. If your wallet replaced it with a new transaction, paste the new hash here.'

export const ASKING = 'Your wallet is still asking about this payment. Confirm or decline it there; until then you cannot pay here again. If your wallet shows no request, reload this page.'
export const LOOKING = 'Your wallet gave no clear answer, so this payment may have been sent. Check your wallet first. This page is looking for it on Solana; you can pay here again once the order has run out, in about a minute and a half.'
export const NOT_FOUND = 'No payment has arrived and the order has run out. Your wallet did not say whether it was sent: look at its activity before you pay again.'
export const RAN_OUT = 'This transaction never reached a block on Solana and has run out, so nothing was paid. You can pay again.'
export const FAILED = 'This transaction failed on Solana, so nothing was paid.'

/** The newest payment that carries this quote's reference key, null for none, undefined when it could not be read. */
async function find(quoteId: string): Promise<string | null | undefined> {
  try {
    const r = await fetch(`/api/solana/pay/find?quote=${encodeURIComponent(quoteId)}`, { cache: 'no-store' })
    const list = r.ok ? ((await r.json()) as { signatures?: { signature: string }[] }).signatures : null
    return Array.isArray(list) ? (list[0]?.signature ?? null) : undefined
  } catch {
    return undefined
  }
}

/** Waits for the order kept under `key`: until its signature is known (from the wallet, or found by the quote's reference key), or it is over. Null: the caller left. */
export async function awaitPayment<Q extends { id: string }>(key: string, live: () => boolean, say: (asking: boolean) => void): Promise<Order<Q> | null> {
  let o = openOrder<Q>(key)
  if (!o) return null
  const hasReference = !!(o.about as { reference?: string | null }).reference
  let fate: ReturnType<typeof follow> | null = null
  for (;;) {
    const now = readOrder<Q>(key)
    if (now?.id === o.id) o = now
    if (o.sig || (o.s !== 'asking' && o.s !== 'open')) return o
    const asking = o.s === 'asking' && (await prompting(key, o.id))
    if (!live()) return null
    say(asking)
    const over = !asking && (await (fate ??= follow(null))()).k === 'gone'
    const sig = hasReference ? await find(o.about.id) : null
    if (!live()) return null
    const late = readOrder<Q>(key)
    if (late?.id === o.id && (late.s !== o.s || late.sig)) continue // the wallet answered while we looked
    if (sig) {
      signOrder(key, o.id, sig)
      return { ...o, s: 'open', sig }
    }
    if (over && sig === null) {
      closeOrder(key, o.id, 'gone')
      return { ...o, s: 'gone' }
    }
    await nap(5_000)
    if (!live()) return null
  }
}

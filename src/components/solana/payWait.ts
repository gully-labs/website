/* Waiting for a payment, shared by the two checkouts (pay/QuotePay.tsx and pages/pay/Checkout.tsx): what an answer of the
   verify endpoint means, and how a payment is looked for when the wallet gave no signature. While either is undecided nobody
   is offered the Pay button. No React here: tested by scripts/test-solana-send.mjs. */

import { follow } from './send.ts'

/** paid. wait: not known yet, ask again. already: this payment or checkout is closed, paying again would be a second payment. ended: checked, and it is not this payment. */
export function verdict(r: { ok: boolean; status: number; error?: string }): 'paid' | 'wait' | 'already' | 'ended' {
  if (r.ok) return r.status === 202 ? 'wait' : 'paid'
  if (r.status === 409) return /being checked/i.test(r.error ?? '') ? 'wait' : 'already'
  // failed on chain or the wrong payment (422), not a transaction (400), no such checkout (404)
  return [400, 404, 422].includes(r.status) ? 'ended' : 'wait'
}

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

/** Looks for a payment the wallet may have sent. Its signature, or null once the order has run out and a good look found none. */
export async function lookForPayment(quoteId: string, hasReference: boolean, live: () => boolean): Promise<string | null> {
  const fate = follow(null)
  for (;;) {
    const over = (await fate()).k === 'gone'
    const sig = hasReference ? await find(quoteId) : null
    if (sig || !live() || (over && sig === null)) return sig ?? null
    await new Promise((ok) => setTimeout(ok, 5_000))
  }
}

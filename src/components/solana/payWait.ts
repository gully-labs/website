/* Waiting for a payment, shared by the two checkouts through pay/usePayment.ts: what an answer of the verify endpoint means, and
   how a payment is looked for when the wallet gave no hash. While either is undecided nobody is offered the Pay button. No React
   here: tested by scripts/test-solana-send.mjs. */

import { isSolanaChain } from './constants.ts'
import { closeOrder, nap, openOrder, prompting, readOrder, signOrder, type Order } from './hold.ts'
import { follow } from './send.ts'

type Answer = { ok: boolean; status: number; error?: string }

/** The money arrived but does not fit this quote (too late, too little): the answer says to write to us or to the store. Paying again would be a second payment. */
export const arrived = (said: string) => /write to team@|contact the store/i.test(said)

/** paid. wait: not known yet, ask again. held: it may be paid already (signed out, a quote or checkout the server calls closed or
    no longer knows), or the money arrived and does not fit: ask on, offer no second payment. ended: checked, and it is not this payment. */
export function verdict(r: Answer): 'paid' | 'wait' | 'held' | 'ended' {
  if (r.ok) return r.status === 202 ? 'wait' : 'paid'
  const said = r.error ?? ''
  if (r.status === 409) return /being checked/i.test(said) ? 'wait' : 'held'
  if (r.status === 401 || r.status === 404) return 'held'
  // failed on chain or the wrong payment (422), not a transaction (400)
  if (r.status === 422) return arrived(said) ? 'held' : 'ended'
  return r.status === 400 ? 'ended' : 'wait'
}

/** "OK" counts as paid only when the answer says what was paid. One that cannot be read, or says something else, is no answer. */
export const saysPaid = (data: unknown): boolean => {
  const d = data as { invoice?: { status?: string } | null; payment?: unknown } | null
  return d?.invoice ? d.invoice.status === 'paid' : !!d?.payment
}

/** What the page says for a payment that is held. The server's own words only when they say where the money is: "start a new one" would ask for a second payment. */
export const heldWords = (r: Answer) =>
  r.status === 422 ? (r.error ?? '') : r.status === 401 ? 'You are signed out, and this may be paid already. Sign in again; this page goes on checking by itself.' : 'This may be paid already.'

/** On a chain other than Solana a payment has no last block, so the wait has no end; after this long it is asked for less often. */
export const SLOW_MS = 10 * 60_000
/** How long until a payment is asked about again. The site takes 60 questions an hour for a plan, and a slow payment must not use
    them up: 10 in the first minute, 18 until ten minutes, then 30 an hour. On Solana the wait ends by itself after two minutes. */
export const pauseMs = (waited: number, slow: boolean, solana: boolean) => (slow ? 120_000 : solana || waited < 60_000 ? 6_000 : 30_000)
/** Said by the server when no node has seen the transaction (an unreadable chain says something else). */
export const unknown = (said: string) => /does not know/i.test(said)

export const ASKING = 'Your wallet is still asking about this payment. Confirm or decline it there; until then you cannot pay here again. If your wallet shows no request, reload this page.'
export const LOOKING = 'Your wallet gave no clear answer, so this payment may have been sent. Check your wallet first. This page is looking for it on Solana; you can pay here again once the order has run out, in about a minute and a half.'
/** No way to look for it from here: another chain, or a quote the server no longer knows. */
export const UNSURE = 'Your wallet gave no clear answer, so this payment may have been sent. Do not pay again. Look at the activity in your wallet: if the payment is there, paste its transaction hash here.'
export const NOT_FOUND = 'No payment has arrived and the order has run out. Your wallet did not say whether it was sent: look at its activity before you pay again.'
export const RAN_OUT = 'This transaction never reached a block on Solana and has run out, so nothing was paid. You can pay again.'
export const FAILED = 'This transaction failed on Solana, so nothing was paid.'

/** The newest payment that carries this quote's reference key, null for none, undefined when it could not be read, false when the server no longer knows the quote. */
async function find(quoteId: string): Promise<string | null | undefined | false> {
  try {
    const r = await fetch(`/api/solana/pay/find?quote=${encodeURIComponent(quoteId)}`, { cache: 'no-store' })
    if (r.status === 404) return false
    const list = r.ok ? ((await r.json()) as { signatures?: { signature: string }[] }).signatures : null
    return Array.isArray(list) ? (list[0]?.signature ?? null) : undefined
  } catch {
    return undefined
  }
}

/** Waits for the order kept under `key`: until its hash is known (from the wallet, found by the quote's reference key, or given by
    the person), or it is over. `say(asking, unsure)`: unsure = it does not end by itself. Null: the caller left. */
export async function awaitPayment<Q extends { id: string; chainId?: number }>(key: string, live: () => boolean, say: (asking: boolean, unsure: boolean) => void): Promise<Order<Q> | null> {
  let o = openOrder<Q>(key)
  if (!o) return null
  const solana = isSolanaChain(o.about.chainId)
  const hasReference = solana && !!(o.about as { reference?: string | null }).reference
  let unsure = !solana
  let fate: ReturnType<typeof follow> | null = null
  for (;;) {
    const now = readOrder<Q>(key)
    if (now?.id === o.id) o = now
    if (o.sig || (o.s !== 'asking' && o.s !== 'open')) return o
    const asking = o.s === 'asking' && (await prompting(key, o.id))
    if (!live()) return null
    say(asking, unsure)
    const over = solana && !asking && (await (fate ??= follow(null))()).k === 'gone'
    const sig = hasReference ? await find(o.about.id) : null
    if (!live()) return null
    const late = readOrder<Q>(key)
    if (late?.id === o.id && (late.s !== o.s || late.sig)) continue // the wallet answered while we looked
    if (sig) {
      signOrder(key, o.id, sig)
      return { ...o, s: 'open', sig }
    }
    unsure = !solana || sig === false
    if (over && sig === null) {
      closeOrder(key, o.id, 'gone')
      return { ...o, s: 'gone' }
    }
    if (!asking) say(false, unsure)
    await nap(5_000)
    if (!live()) return null
  }
}

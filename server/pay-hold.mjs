// One payment at a time for one invoice or plan. While a submitted transaction has no clear answer yet, no quote is given for
// the same invoice, or the same account and plan, in any browser: paying again would be a second payment. In memory, so a
// restart forgets it; the page that asked its wallet keeps its own hold (src/components/pay/usePayment.ts).
//
// A transaction a node has seen holds for 30 minutes after it was last asked about. One no node has seen holds for 30 minutes
// from the first time, once a day: a made-up hash cannot keep an invoice shut.

export const HOLD_MS = 30 * 60_000
const DAY_MS = 86_400_000
const MAX = 5_000

const held = new Map() // what is paid for -> { hash, last, seen, unseenSince }
let on = true
/** Test hook: tests that ask for quotes after an unclear answer on purpose. */
export const setPayHoldForTest = (v) => {
  on = v
  held.clear()
}

/** What a quote pays for. Null: nothing to hold. */
export const holdKey = ({ kind, invoiceId = null, address = null, plan = null }) => (invoiceId ? `i:${invoiceId}` : address ? `p:${kind}:${address}:${plan}` : null)

const alive = (h, now) => (h.seen ? now - h.last < HOLD_MS : now - h.unseenSince < HOLD_MS)

/** After every check of a transaction against a quote: `r` is its answer. */
export function notePayHold(quote, txHash, r, now = Date.now()) {
  const key = quote && holdKey(quote)
  if (!key) return
  const was = held.get(key)
  if (!r.pending && !r.unclear && !(r.status >= 500)) {
    // a clear answer about the transaction that holds it; an answer about another one says nothing
    if (r.ok || (was?.hash === txHash && (r.status === 422 || r.status === 400))) {
      if (was) held.set(key, { ...was, hash: null })
    }
    return
  }
  const seen = (was?.hash === txHash && was.seen) || Number(r.confirmations) > 0
  // another hash does not take over from one a node has seen
  if (was?.hash && was.hash !== txHash && was.seen && !seen && alive(was, now)) return
  if (held.size >= MAX) for (const [k, h] of held) if (held.size >= MAX || now - h.last > DAY_MS) held.delete(k)
  held.set(key, { hash: txHash, last: now, seen, unseenSince: was && now - was.unseenSince < DAY_MS ? was.unseenSince : now })
}

/** The refusal for a new or a still open quote while a payment for the same thing is being checked; null when none is. */
export function payHeld(what, now = Date.now()) {
  const key = on ? holdKey(what) : null
  const h = key ? held.get(key) : null
  if (!h?.hash || !alive(h, now)) return null
  return { ok: false, status: 409, error: 'A payment for this is being checked. Do not pay again. If it does not arrive, you can pay here again within half an hour.' }
}

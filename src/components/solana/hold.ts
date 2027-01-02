/* One order at a time. An order is written down BEFORE the wallet is asked and stays open until the chain says what became
   of it, so a second one cannot be asked for meanwhile: not from another card, after leaving and coming back, after a
   reload, or from a second tab. Kept in this browser (localStorage; in memory where that is off); the prompt itself is
   held with a browser lock, which ends by itself when its tab closes. No React here: tested by
   scripts/test-solana-send.mjs and, in the real cards, scripts/test-solana-cards.mjs. */

import { follow, NotSent } from './send.ts'

/** asking: the wallet's prompt is open. open: it may have been sent (sig null: the wallet gave no signature). The rest is over; none: not sent. */
export type Order<T> = { id: string; s: 'asking' | 'open' | 'landed' | 'failed' | 'gone' | 'none'; sig: string | null; about: T }

const memory = new Map<string, string>()
/** Prompts of this page. */
const prompts = new Set<string>()
/** Who waits for the next step; woken when an order here or in another tab changes. */
const naps = new Set<() => void>()
const wake = () => [...naps].forEach((f) => f())
globalThis.window?.addEventListener('storage', wake)
export const nap = (ms: number) =>
  new Promise<void>((ok) => {
    const done = () => {
      naps.delete(done)
      clearTimeout(t)
      ok()
    }
    const t = setTimeout(done, ms)
    naps.add(done)
  })

const name = (key: string) => `gully-solana-order:${key}`
const isOpen = (o: Order<unknown>) => o.s === 'asking' || o.s === 'open'

export function readOrder<T>(key: string): Order<T> | null {
  let raw: string | null = null
  try {
    raw = localStorage.getItem(name(key))
  } catch {
    /* storage is off */
  }
  try {
    const o = JSON.parse(raw ?? memory.get(key) ?? 'null') as Order<T> | null
    return o && typeof o.id === 'string' ? o : null
  } catch {
    return null
  }
}
function write(key: string, o: Order<unknown>) {
  const raw = JSON.stringify(o)
  memory.set(key, raw)
  try {
    localStorage.removeItem(name(key)) // if the next line fails, an older order must not be read instead of memory
    localStorage.setItem(name(key), raw)
  } catch {
    /* this page only */
  }
  wake()
}

/** The order that is still open, if any. */
export function openOrder<T>(key: string): Order<T> | null {
  const o = readOrder<T>(key)
  return o && isOpen(o) ? o : null
}

/** Asks the wallet, unless an order is open already (then null, and nothing is asked). Throws NotSent when nothing was sent. */
export async function askOnce<T>(key: string, about: T, ask: () => Promise<string | null>): Promise<Order<T> | null> {
  const go = async (): Promise<Order<T> | null> => {
    if (openOrder(key)) return null
    const o: Order<T> = { id: `${Date.now()}-${Math.random()}`, s: 'asking', sig: null, about }
    write(key, o)
    prompts.add(o.id)
    try {
      const sig = await ask().catch((e) => {
        if (e instanceof NotSent) throw e
        return null // any other error says nothing about whether it was sent
      })
      const asked: Order<T> = { ...o, s: 'open', sig }
      write(key, asked)
      return asked
    } catch (e) {
      write(key, { ...o, s: 'none' })
      throw e
    } finally {
      prompts.delete(o.id)
    }
  }
  const locks = globalThis.navigator?.locks
  return locks ? locks.request(name(key), { ifAvailable: true }, (lock) => (lock ? go() : null)) : go()
}

/** Is the prompt still open, here or in another tab? */
export async function prompting(key: string, id: string): Promise<boolean> {
  if (prompts.has(id)) return true
  const held = await globalThis.navigator?.locks?.query().catch(() => null)
  return !!held?.held?.some((l) => l.name === name(key))
}

/** The caller knows how it ended. */
export function closeOrder(key: string, id: string, s: 'landed' | 'failed' | 'gone') {
  const o = readOrder(key)
  if (o?.id === id) write(key, { ...o, s })
}

/** The signature of an order the wallet named none for, found on chain. */
export function signOrder(key: string, id: string, sig: string) {
  const o = readOrder(key)
  if (o?.id === id && isOpen(o)) write(key, { ...o, s: 'open', sig })
}

/** A payment another wallet has sent already (its hash is known): kept the same way. Null: an order is open, and it stays. */
export function sentOrder(key: string, about: unknown, sig: string): string | null {
  if (openOrder(key)) return null
  const id = `${Date.now()}-${Math.random()}`
  write(key, { id, s: 'open', sig, about })
  return id
}

/** When the order was written down. */
export const orderTime = (id: string) => Number.parseInt(id, 10)

/** Follows the open order to its end and returns it; null when there is none or the caller left. `say` hears every step. */
export async function watchOrder<T>(key: string, live: () => boolean, say: (o: Order<T>, seen: boolean) => void): Promise<Order<T> | null> {
  let o = openOrder<T>(key)
  if (!o) return null
  let fate: { sig: string | null; ask: ReturnType<typeof follow> } | null = null
  for (;;) {
    const now = readOrder<T>(key)
    if (now?.id === o.id) o = now // else it was wiped: go on with what is known
    if (!isOpen(o)) return o
    if (o.s === 'asking' && (await prompting(key, o.id))) {
      if (!live()) return null
      say(o, false)
    } else {
      // the wallet answered, or the page that asked it is gone
      if (!fate || fate.sig !== o.sig) fate = { sig: o.sig, ask: follow(o.sig) }
      const f = await fate.ask()
      if (!live()) return null
      if (f.k !== 'waiting') {
        const late = readOrder<T>(key)
        if (late?.id === o.id && late.sig !== o.sig) continue // the signature came in while we looked
        closeOrder(key, o.id, f.k)
        return { ...o, s: f.k }
      }
      say({ ...o, s: 'open' }, f.seen)
    }
    await nap(3_000)
    if (!live()) return null
  }
}

// A started sign-in (Oriden, or X on the ambassador form) lives in the browser that started it, never in a list here: a list with
// a limit let anybody push other people's out by starting enough of his own (read 2027-01-01, F2). Same design as the admin
// sign-in, server/admin-gully-id.mjs. The cookie value holds what the callback needs, signed with a key of this instance only.
//   bound to the browser  the callback needs the cookie AND the state of the same sign-in; a cookie made by another instance or
//                         before a restart opens nothing
//   one use               a state that came back is remembered for 10 minutes: USED_MAX of them, and USED_MAX of those that got
//                         in, kept apart so that refused callbacks cannot push them out
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

export const TX_TTL_MS = 10 * 60_000
const TX_MAX = 3800 // a browser drops a cookie above 4096 bytes
const USED_MAX = 1000

const same = (a, b) => {
  const x = Buffer.from(String(a))
  const y = Buffer.from(String(b))
  return x.length === y.length && timingSafeEqual(x, y)
}

export class SignInCookie {
  #key = randomBytes(32)
  #came = new Map() // state -> time it came back, whatever the answer
  #gotIn = new Map() // state -> time it got in

  constructor(now = Date.now) {
    this.now = now
  }
  #mac(body) {
    return createHmac('sha256', this.#key).update(body).digest('base64url')
  }
  #open(tx) {
    if (typeof tx !== 'string' || tx.length > TX_MAX) return null
    const [body, mac, more] = tx.split('.')
    if (!body || !mac || more !== undefined || !same(mac, this.#mac(body))) return null
    try {
      return JSON.parse(Buffer.from(body, 'base64url').toString('utf8'))
    } catch {
      return null
    }
  }
  #live(e) {
    return !!e && this.now() - e.t <= TX_TTL_MS && !this.#came.has(e.state) && !this.#gotIn.has(e.state)
  }
  #remember(list, state) {
    const t = this.now()
    for (const [k, at] of list) {
      if (t - at <= TX_TTL_MS && list.size < USED_MAX) break
      list.delete(k) // oldest first
    }
    list.set(state, t)
  }
  /** entry: { state, verifier, redirectUri, ... } -> the cookie value */
  seal(entry) {
    const body = Buffer.from(JSON.stringify({ ...entry, t: this.now() })).toString('base64url')
    return `${body}.${this.#mac(body)}`
  }
  /** At the callback: -> { entry, late }. entry = the sign-in, used up by this call; null = not this browser's, used already or too old (late). */
  take(state, tx) {
    const e = this.#open(tx)
    if (!e || !same(e.state, state)) return { entry: null, late: false }
    if (this.now() - e.t > TX_TTL_MS) return { entry: null, late: true }
    if (!this.#live(e)) return { entry: null, late: false }
    this.#remember(this.#came, e.state)
    return { entry: e, late: false }
  }
  gotIn(state) {
    this.#remember(this.#gotIn, state)
  }
  /** does this cookie still hold a sign-in that can be finished? Then it is left alone (a newer tab, or a made-up callback). */
  holds(tx) {
    return this.#live(this.#open(tx))
  }
}

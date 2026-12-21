// GET /internal/stats: the Gully Labs business feed (container gullylabs-feed on the gully box edge network) reads
// the team portal's daily numbers for the owner's private Command Center. Schema gullylabs.stats/1, 30 Pacific days,
// counts and USD sums only: never a member, email, wallet or tx hash.
// Not public: anything that came through the public edge carries CF-Connecting-IP (Caddy's gully_sec sets it on every
// request) or another proxy header and gets a bare 404; the socket address must also be loopback or private.
//   points      points earned per day (kinds signup, post, listing: the same "earned" rows the daily caps use)
//   signups     referred sign-ups products reported per day (team.signups rows, pending + verified; rejected left out)
//   payouts     payout lines paid per day, only those matched to a USDC transfer read from Base (chain_transfers)
//   payoutsUsd  the dollars of those lines
import crypto from 'node:crypto'
import { all } from './db.mjs'

const TZ = 'America/Los_Angeles'
const DAYS = 30
const DAY = 86_400_000
const PROXY_HEADERS = ['cf-connecting-ip', 'cf-ray', 'x-real-ip', 'forwarded', 'x-forwarded-for']
const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' })
export const pacificDay = (t) => fmt.format(new Date(t))

/** Loopback / RFC 1918 / ::1 / fc00::/7, including ::ffff:-mapped IPv4. */
export function isPrivateAddress(addr) {
  let a = String(addr ?? '').trim().toLowerCase()
  if (!a) return false
  if (a.startsWith('::ffff:')) a = a.slice(7)
  if (a === '::1') return true
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(a)
  if (v4) {
    const [x, y] = [Number(v4[1]), Number(v4[2])]
    if (v4.slice(1).some((n) => Number(n) > 255)) return false
    return x === 127 || x === 10 || (x === 172 && y >= 16 && y <= 31) || (x === 192 && y === 168)
  }
  return /^f[cd][0-9a-f]{0,2}:/.test(a)
}

export function isInternalRequest(req) {
  for (const h of PROXY_HEADERS) if (req.headers[h] !== undefined) return false
  return isPrivateAddress(req.socket?.remoteAddress)
}

const hashId = (s) => crypto.createHash('sha256').update(String(s)).digest('hex').slice(0, 16)
const usd2 = (n) => Math.round(n * 100) / 100

/** The answer body. Throws when the database cannot be read (the route answers 503). */
export function teamStats(db, t) {
  const today = pacificDay(t)
  const [Y, M, D] = today.split('-').map(Number)
  const days = Array.from({ length: DAYS }, (_, i) => new Date(Date.UTC(Y, M - 1, D - (DAYS - 1 - i))).toISOString().slice(0, 10))
  const since = t - (DAYS + 2) * DAY
  const bucket = (rows, val) => {
    const m = new Map(days.map((d) => [d, 0]))
    for (const r of rows) {
      const k = pacificDay(r.ts)
      if (m.has(k)) m.set(k, m.get(k) + val(r))
    }
    return m
  }
  const count = (m) => { const rows = days.map((d) => ({ day: d, value: m.get(d) })); return { unit: 'count', today: rows.at(-1).value, days: rows } }
  const money = (m) => { const rows = days.map((d) => ({ day: d, value: usd2(m.get(d)) })); return { unit: 'usd', today: rows.at(-1).value, days: rows } }

  const points = bucket(all(db, "select ts, points from points where kind in ('signup','post','listing') and points > 0 and ts > ?", since), (r) => Number(r.points))
  const signups = bucket(all(db, "select ts from signups where status <> 'rejected' and ts > ?", since), () => 1)
  // Really sent: paid lines that the ledger matched to a USDC transfer out of the Safe.
  const paid = all(db, "select p.id, p.cents, p.paid_at as ts from payouts p where p.status = 'paid' and p.paid_at > ? and exists (select 1 from chain_transfers c where c.payout_id = p.id) order by p.paid_at, p.id", since)
  const payouts = bucket(paid, () => 1)
  const payoutsUsd = bucket(paid, (r) => Number(r.cents) / 100)

  const events = paid.slice(-50).map((r) => {
    const amountUsd = usd2(Number(r.cents) / 100)
    return { id: `team-payout-${hashId(`payout:${r.id}`)}`, at: new Date(Number(r.ts)).toISOString(), kind: 'payout', text: `Team payout $${amountUsd.toFixed(2)}`, amountUsd }
  })

  return {
    schema: 'gullylabs.stats/1',
    product: 'team',
    tz: TZ,
    asOf: new Date(t).toISOString(),
    metrics: { points: count(points), signups: count(signups), payouts: count(payouts), payoutsUsd: money(payoutsUsd) },
    events,
  }
}

/** 60 s in-memory cache around teamStats. */
export function createStatsCache(db, now = Date.now, ttlMs = 60_000) {
  let cache = null
  return () => {
    const t = now()
    if (!cache || t - cache.at >= ttlMs) cache = { at: t, body: teamStats(db, t) }
    return cache.body
  }
}

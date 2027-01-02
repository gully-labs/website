// The free times of /build-with-us. Pure: the owner's hours (Los Angeles wall clock), the booked calls and the clock in, instants out.
// A wall-clock time is turned into an instant through Intl, so a summer-time change neither moves nor doubles a slot, and the hour
// that does not exist on the spring day is never offered.
import { dayLA, minuteOfDayLA } from './time-la.mjs'

export const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
export const DEFAULTS = Object.freeze({ hours: { sun: null, mon: null, tue: null, wed: null, thu: null, fri: null, sat: null }, minutes: 30, buffer: 15, notice: 24, ahead: 21, perDay: 4, off: [], link: '' })
const MIN = 60_000
const HOUR = 60 * MIN

/** The instant of a Los Angeles wall-clock minute, or null when that day skips it. */
export function instantOf(day, minute) {
  const key = `${day} ${minute}`
  if (!known.has(key)) {
    if (known.size >= 20_000) known.clear()
    known.set(key, findInstant(day, minute))
  }
  return known.get(key)
}
// The answer for a day and a minute never changes, and anyone with a private link can ask for the list: it is worked out once.
const known = new Map()
function findInstant(day, minute) {
  const utc = Date.parse(`${day}T00:00:00Z`) + minute * MIN
  for (const h of [7, 8]) { const t = utc + h * HOUR; if (dayLA(t) === day && minuteOfDayLA(t) === minute) return t }
  return null
}
export const addDays = (day, n) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 24 * HOUR).toISOString().slice(0, 10)
const weekday = (day) => DAYS[new Date(`${day}T12:00:00Z`).getUTCDay()]
export const hoursSet = (s) => DAYS.some((d) => s.hours[d])

/** The starts the owner's hours allow, oldest first, booked or not. The long part: work it out before taking any lock. */
export function openSlots(s, now) {
  const out = []
  const first = now + s.notice * HOUR
  for (let i = 0, day = dayLA(now); i <= s.ahead; i++, day = addDays(day, 1)) {
    const w = s.hours[weekday(day)]
    if (!w || s.off.includes(day)) continue
    for (let m = w[0]; m + s.minutes <= w[1]; m += s.minutes) {
      const t = instantOf(day, m)
      if (t !== null && t >= first) out.push(t)
    }
  }
  return out
}
/** Of those, what the booked calls leave. `busy`: [{ start, end }]. */
export function notTaken(s, open, busy) {
  const len = s.minutes * MIN, gap = s.buffer * MIN, n = {}
  for (const b of busy) { const d = dayLA(b.start); n[d] = (n[d] ?? 0) + 1 }
  const full = Object.keys(n).filter((d) => n[d] >= s.perDay)
  return open.filter((t) => busy.every((b) => t >= b.end + gap || t + len + gap <= b.start) && !(full.length && full.includes(dayLA(t))))
}
export const freeSlots = (s, busy, now) => notTaken(s, openSlots(s, now), busy)

const time = (v) => { const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(v ?? '')); return m ? Number(m[1]) * 60 + Number(m[2]) : null }
export const clock = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
const whole = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi

/** What the owner's form sent -> { settings } or { error } in words. Hours come as { mon: ['10:00', '16:00'] | null }. */
export function readSettings(b) {
  const hours = {}
  for (const d of DAYS) {
    const w = b?.hours?.[d]
    if (!w) { hours[d] = null; continue }
    const from = time(w[0]), to = time(w[1])
    if (from === null || to === null || to <= from) return { error: 'Each open day needs a start time and a later end time.' }
    hours[d] = [from, to]
  }
  if (![15, 20, 30, 45, 60].includes(b?.minutes)) return { error: 'A call is 15, 20, 30, 45 or 60 minutes.' }
  if (!whole(b.buffer, 0, 120)) return { error: 'The pause between calls is 0 to 120 minutes.' }
  if (!whole(b.notice, 1, 168)) return { error: 'The notice is 1 to 168 hours.' }
  if (!whole(b.ahead, 1, 60)) return { error: 'Calls can be booked 1 to 60 days ahead.' }
  if (!whole(b.perDay, 1, 20)) return { error: 'Calls per day: 1 to 20.' }
  const off = [...new Set(Array.isArray(b.off) ? b.off : [])]
  if (off.length > 60 || off.some((d) => !/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(`${d}T12:00:00Z`)))) return { error: 'A day off is a date, like 2027-01-18.' }
  const link = String(b.link ?? '').trim()
  if (link) {
    let u = null
    try { u = new URL(link) } catch { /* said below */ }
    if (!u || u.protocol !== 'https:' || u.username || u.password || link.length > 300 || /[\s<>"]/.test(link)) return { error: 'The meeting link must be a full https:// address.' }
  }
  return { settings: { hours, minutes: b.minutes, buffer: b.buffer, notice: b.notice, ahead: b.ahead, perDay: b.perDay, off: off.sort(), link } }
}

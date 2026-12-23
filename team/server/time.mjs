// Pacific time, in one place: days, weekdays and "this day at 5 PM" as an instant, right on both daylight-saving
// changes. Every routine, week and streak uses these; the server itself stays on UTC.
export const TZ = 'America/Los_Angeles'
export const DAY = 86_400_000
const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ })
const minuteFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

/** The Pacific calendar day of an instant: 2026-12-22. */
export const laDay = (ts) => dayFmt.format(new Date(ts))
/** Calendar arithmetic on a day string (no clock involved, so a 23 or 25 hour day changes nothing). */
export const addDays = (day, n) => new Date(Date.parse(`${day}T12:00:00Z`) + n * DAY).toISOString().slice(0, 10)
/** Monday = 1 ... Sunday = 7. */
export const weekday = (day) => ((new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7) + 1
/** Days since 1970 for a day string: the counter the rotation runs on. */
export const dayNo = (day) => Math.round(Date.parse(`${day}T00:00:00Z`) / DAY)
/** The Monday of the week a day is in. */
export const mondayOf = (day) => addDays(day, 1 - weekday(day))

/**
 * The instant a Pacific day reaches a clock time ("17:00"). In the hour that happens twice (November) the first one
 * counts; a time that is skipped (March, 2 to 3 AM) is the same moment on the new clock.
 */
export function pacificAt(day, hm) {
  const want = `${day}, ${hm}`
  for (const h of [7, 8]) {
    const t = Date.parse(`${day}T${hm}:00Z`) + h * 3_600_000
    if (minuteFmt.format(new Date(t)) === want) return t
  }
  return Date.parse(`${day}T${hm}:00Z`) + 8 * 3_600_000
}
export const startOfDay = (day) => pacificAt(day, '00:00')

const age = (s: number) => {
  const [n, u] = s < 60 ? [s, 'second'] : s < 3600 ? [Math.floor(s / 60), 'minute'] : [Math.floor(s / 3600), 'hour']
  return `${n} ${u}${n === 1 ? '' : 's'} ago`
}

const MAX_AGE = 300_000
const oldest = (times: (string | null | undefined)[]) => Math.min(...times.map((t) => (t ? Date.parse(t) : NaN)).filter(Number.isFinite))
/** What the line says: the age of the oldest reading on the page, or "Not connected" with that age when a read failed. `failed`
    as a name = that one source did not answer: the server keeps its last figures under a new time, so no age is said. */
export function readLine(times: (string | null | undefined)[], failed: boolean | string, now: number): string {
  if (typeof failed === 'string') return `${failed} did not answer`
  const at = oldest(times)
  const old = Number.isFinite(at) ? age(Math.max(0, Math.round((now - at) / 1000))) : null
  if (failed) return old ? `Not connected. Last read ${old}` : 'Not connected'
  return old ? `Read ${old}` : 'Reading'
}

/** The dot is on only for a reading that is there, answered, and is not older than five minutes. */
export const isLive = (times: (string | null | undefined)[], failed: boolean | string, now: number): boolean => !failed && Number.isFinite(oldest(times)) && now - oldest(times) <= MAX_AGE

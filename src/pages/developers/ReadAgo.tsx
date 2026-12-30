import { useEffect, useState } from 'react'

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

/** "Read 12 seconds ago", counted every second from the readings' own times (Gully V3 3.1.0, GL.readAgo). The dot goes out
    when a read fails, and when the reading is older than five minutes. */
export function ReadAgo({ times, failed }: { times: (string | null | undefined)[]; failed: boolean | string }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [])
  const text = readLine(times, failed, now)
  const live = !failed && now - oldest(times) <= MAX_AGE
  return (
    <p className="m-0 text-[13px] tabular-nums" data-testid="read-ago" data-mask>
      <span className={`gls-livedot ${live ? 'gls-ok' : text === 'Reading' ? '' : 'gls-out'}`}>
        <i />
        <span>{text}</span>
      </span>
    </p>
  )
}

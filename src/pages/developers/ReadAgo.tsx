import { useEffect, useState } from 'react'

const age = (s: number) => {
  const [n, u] = s < 60 ? [s, 'second'] : s < 3600 ? [Math.floor(s / 60), 'minute'] : [Math.floor(s / 3600), 'hour']
  return `${n} ${u}${n === 1 ? '' : 's'} ago`
}

/** What the line says: the age of the oldest reading on the page, or "Not connected" with that age when a read failed. */
export function readLine(times: (string | null | undefined)[], failed: boolean, now: number): string {
  const ms = times.map((t) => (t ? Date.parse(t) : NaN)).filter(Number.isFinite)
  const old = ms.length ? age(Math.max(0, Math.round((now - Math.min(...ms)) / 1000))) : null
  if (failed) return old ? `Not connected. Last read ${old}` : 'Not connected'
  return old ? `Read ${old}` : 'Reading'
}

/** "Read 12 seconds ago", counted every second from the readings' own times (Gully V3 3.1.0, GL.readAgo). The dot goes out
    when a read fails. */
export function ReadAgo({ times, failed }: { times: (string | null | undefined)[]; failed: boolean }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [])
  const text = readLine(times, failed, now)
  return (
    <p className="m-0 text-[13px] tabular-nums" data-testid="read-ago" data-mask>
      <span className={`gls-livedot ${failed ? 'gls-out' : text === 'Reading' ? '' : 'gls-ok'}`}>
        <i />
        <span>{text}</span>
      </span>
    </p>
  )
}

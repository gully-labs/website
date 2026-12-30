import { useEffect, useState } from 'react'
import { isLive, readLine } from './readLine'

/** "Read 12 seconds ago", counted every second from the readings' own times (Gully V3 3.1.0, GL.readAgo). The dot goes out
    when a read fails, and when the reading is older than five minutes. */
export function ReadAgo({ times, failed }: { times: (string | null | undefined)[]; failed: boolean | string }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [])
  const text = readLine(times, failed, now)
  const live = isLive(times, failed, now)
  return (
    <p className="m-0 text-[13px] tabular-nums" data-testid="read-ago" data-mask>
      <span className={`gls-livedot ${live ? 'gls-ok' : text === 'Reading' ? '' : 'gls-out'}`}>
        <i />
        <span>{text}</span>
      </span>
    </p>
  )
}

import { useEffect, useRef } from 'react'

/* The project tape under the site header: the same markup, styles and script as the server-drawn pages
   (server/tape.mjs, public/corp/tape.js, public/corp/tape.css). React only holds its fixed-height place. */
interface Mounted {
  destroy: () => void
}
declare global {
  interface Window {
    GullyTape?: { mount: (el: HTMLElement) => Mounted }
  }
}

let script: Promise<void> | null = null
const loadTape = () =>
  (script ??= new Promise<void>((done, fail) => {
    if (window.GullyTape) return done()
    const el = document.createElement('script')
    el.src = '/corp/tape.js'
    el.onload = () => done()
    el.onerror = () => {
      script = null
      fail(new Error('tape.js'))
    }
    document.head.appendChild(el)
  }))

export function SiteTape() {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let mounted: Mounted | undefined
    let gone = false
    loadTape()
      .then(() => {
        if (!gone && ref.current) mounted = window.GullyTape?.mount(ref.current)
      })
      .catch(() => undefined)
    return () => {
      gone = true
      mounted?.destroy()
    }
  }, [])
  // The inline height holds the place before the stylesheet arrives, so the page under it never moves.
  return (
    <>
      <link rel="stylesheet" href="/corp/tape.css" />
      <div ref={ref} className="gtape" data-tape data-tape-react data-tape-frame="lc" style={{ height: 53 }} />
    </>
  )
}

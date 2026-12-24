import { useEffect } from 'react'
import { DocLink } from '../DocPage'

export function NotFound() {
  useEffect(() => {
    document.title = 'Page not found · Gully Labs Docs'
  }, [])
  return (
    <div className="flex max-w-[640px] flex-col gap-4" style={{ animation: 'gl-rise .45s ease both' }}>
      <header className="gls-page-h">
        <h1 className="m-0">No page here</h1>
      </header>
      <p className="m-0 text-[15px] leading-[1.6] text-muted">
        This docs page does not exist. Try the <DocLink to="">overview</DocLink> or the <DocLink to="api">API reference</DocLink>.
      </p>
    </div>
  )
}

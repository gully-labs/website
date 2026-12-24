import { X } from 'lucide-react'
import { useEffect, useRef, useSyncExternalStore, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'
import { KitLogo } from '../pages/developers/kit'

/* The shell parts the app (pages/developers/AppShell.tsx) and the docs (docs/DocsLayout.tsx) share. */

/** Below this width the kit's shell has phone tabs and a full-screen menu instead of the sidebar. */
export const NARROW = '(max-width: 1099.98px)'

/** A media query as React state. */
export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(query)
      m.addEventListener('change', cb)
      return () => m.removeEventListener('change', cb)
    },
    () => window.matchMedia(query).matches,
    () => false,
  )
}

/** The full-screen menu under 1100 px. Escape closes it, Tab stays inside, the focus goes back where it was. */
export function Sheet({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const prev = document.activeElement as HTMLElement | null
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const id = requestAnimationFrame(() => panel.current?.querySelector<HTMLElement>('[aria-current="page"], a, button')?.focus())
    return () => {
      cancelAnimationFrame(id)
      document.body.style.overflow = overflow
      if (prev?.isConnected && prev !== document.body) prev.focus()
      if (document.activeElement !== prev) document.querySelector<HTMLElement>('[data-focus-fallback]')?.focus({ preventScroll: true })
    }
  }, [open])
  // Escape closes it wherever the focus is: a tap on an empty spot leaves the focus outside the panel.
  useEffect(() => {
    if (!open) return
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      e.preventDefault()
      onClose()
    }
    document.addEventListener('keydown', esc)
    return () => document.removeEventListener('keydown', esc)
  }, [open, onClose])
  if (!open) return null
  const onKey = (e: ReactKeyboardEvent) => {
    if (e.key !== 'Tab') return
    const f = [...(panel.current?.querySelectorAll<HTMLElement>('a[href], button:not([disabled])') ?? [])]
    if (!f.length) return
    const first = f[0]
    const last = f[f.length - 1]
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault()
      first.focus()
    }
  }
  return (
    <div ref={panel} className="gls-sheet print:hidden" role="dialog" aria-modal="true" aria-label="Menu" data-testid="app-sheet" onKeyDown={onKey}>
      <div className="gls-sh">
        <KitLogo part="mark" width={25} height={24} />
        <b className="text-[15px]">Menu</b>
        <span className="flex-1" />
        <button type="button" onClick={onClose} className="gls-btn gls-icon gls-ghost" aria-label="Close menu">
          <X className="gls-i" aria-hidden />
        </button>
      </div>
      <div className="gls-sb">{children}</div>
    </div>
  )
}

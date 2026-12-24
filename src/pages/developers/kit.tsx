import { Monitor, Moon, Sun } from 'lucide-react'
import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { applyTheme, themeMode, watchTheme, type ThemeMode } from './hubKit'

/* The kit's warm parts as React (gully-ops sites/_shared/gully-v2 gl.js: theme toggle, cheer, mark3d, lit). Same markup
   and classes, so the shared stylesheet draws them. They run on real events only: a key that was made, a payment that
   confirmed, a figure that changed. */

const KIT = '/gully-v2/assets/kit/'

export function KitLogo({ part, height, width }: { part: 'logotype' | 'mark'; height: number; width: number }) {
  return (
    <>
      <img src={`${KIT}${part}-reversed.svg`} alt={part === 'logotype' ? 'Gully Labs' : ''} className="gls-logo-d" width={width} height={height} data-brand="kit" />
      <img src={`${KIT}${part}-color.svg`} alt={part === 'logotype' ? 'Gully Labs' : ''} className="gls-logo-l" width={width} height={height} data-brand="kit" />
    </>
  )
}

const MODES: { id: ThemeMode; label: string; icon: typeof Sun }[] = [
  { id: 'dark', label: 'Dark', icon: Moon },
  { id: 'light', label: 'Light', icon: Sun },
  { id: 'system', label: 'System', icon: Monitor },
]
export function ThemeSeg({ words = false }: { words?: boolean }) {
  const [mode, setMode] = useState(themeMode)
  useEffect(() => watchTheme(() => setMode(themeMode())), [])
  return (
    <div className="gls-seg" role="group" aria-label="Theme">
      {MODES.map((m) => (
        <button
          key={m.id}
          type="button"
          title={m.label}
          aria-pressed={mode === m.id}
          onClick={() => {
            applyTheme(m.id)
            setMode(m.id)
          }}
        >
          <m.icon className="gls-i" aria-hidden />
          <span className={words ? '' : 'gls-sr'}>{m.label}</span>
        </button>
      ))}
    </div>
  )
}

/** The Gully Labs mark turned in 3D: the kit file stacked on itself. Follows the pointer; still when motion is reduced. */
export function Mark3d() {
  const box = useRef<HTMLDivElement>(null)
  const [held, setHeld] = useState(false)
  const n = 7
  const move = (e: PointerEvent) => {
    const r = box.current?.getBoundingClientRect()
    const t = box.current?.firstElementChild as HTMLElement | null
    if (!r || !t || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    setHeld(true)
    t.style.setProperty('--ry', `${((e.clientX - r.left) / r.width - 0.5) * 56}deg`)
    t.style.setProperty('--rx', `${(0.5 - (e.clientY - r.top) / r.height) * 40}deg`)
  }
  return (
    <div ref={box} className={`gls-mark3d ${held ? 'gls-held' : ''}`} onPointerMove={move} onPointerLeave={() => setHeld(false)} aria-hidden data-testid="mark3d">
      <div className="gls-turn">
        {Array.from({ length: n }, (_, k) =>
          ['reversed', 'color'].map((c) => <img key={`${k}${c}`} src={`${KIT}mark-${c}.svg`} alt="" className={`${c === 'reversed' ? 'gls-logo-d' : 'gls-logo-l'} ${k < n - 1 ? 'gls-dp' : ''}`} style={{ transform: `translateZ(${(k - n + 1) * 3}px)` }} />),
        )}
      </div>
    </div>
  )
}

/** The kit's celebration, for something the account just did for real. Escape, a click outside and both buttons close it. */
export function Cheer({ title, text, action, onAction, onClose }: { title: string; text?: string; action?: string; onAction?: () => void; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  })
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null
    const all = () => [...(box.current?.querySelectorAll('button') ?? [])]
    all().at(-1)?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        return close.current()
      }
      if (e.key !== 'Tab') return
      e.preventDefault()
      const f = all()
      f[(f.indexOf(document.activeElement as HTMLButtonElement) + (e.shiftKey ? f.length - 1 : 1)) % f.length]?.focus()
    }
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('keydown', onKey, true)
      back?.focus?.()
    }
  }, [])
  return createPortal(
    <div className="gls-scrim" style={{ zIndex: 110 }} role="dialog" aria-modal="true" aria-label={title} data-testid="cheer" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} className="gls-modal">
        <div className="gls-cheer">
          <div className="gls-stage">
            <svg viewBox="0 0 148 148" aria-hidden="true">
              <circle cx="74" cy="74" r="70" />
            </svg>
            <img src="/brand/kit/owl/owl-thumbs-up-400.webp" alt="" width={116} height={116} />
            {[0, 45, 90, 135, 180, 225, 270, 315].map((d) => (
              <i key={d} style={{ rotate: `${d}deg` }} />
            ))}
          </div>
          <h2 className="m-0 font-semibold">{title}</h2>
          {text && <p className="m-0">{text}</p>}
        </div>
        <div className="gls-mf">
          <button type="button" className={`gls-btn ${action ? 'gls-ghost' : 'gls-primary'}`} onClick={onClose}>
            {action ? 'Close' : 'Done'}
          </button>
          {action && (
            <button
              type="button"
              className="gls-btn gls-primary"
              onClick={() => {
                onClose()
                onAction?.()
              }}
            >
              {action}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}

/** Lights a block once when the figure in it changes after the first read (never on the first draw). */
export function Lit({ value, children, className = '' }: { value: unknown; children: ReactNode; className?: string }) {
  const el = useRef<HTMLDivElement>(null)
  const was = useRef<unknown>(undefined)
  useEffect(() => {
    if (value === null || value === undefined) return
    const first = was.current === undefined
    const same = was.current === value
    was.current = value
    if (first || same || !el.current) return
    const n = el.current
    n.classList.remove('gls-lit')
    void n.offsetWidth
    n.classList.add('gls-lit')
  }, [value])
  return (
    <div ref={el} className={className} onAnimationEnd={(e) => e.animationName === 'gls-lit' && el.current?.classList.remove('gls-lit')}>
      {children}
    </div>
  )
}

/** Nothing to show yet: the kit owl, one line and the next step. No curve is drawn, because there is no data. */
export function QuietEmpty({ title, children, small = false, owl = 'laptop', testId = 'ghost-chart', minHeight }: { title: string; children?: ReactNode; small?: boolean; owl?: 'laptop' | 'tablet' | 'notebook'; testId?: string; minHeight?: number }) {
  return (
    <div className={`hub-empty ${small ? 'hub-small' : ''}`} style={minHeight ? { minHeight } : undefined} data-testid={testId} data-empty>
      <span className="hub-owl" aria-hidden>
        <img src={`/brand/kit/owl/owl-${owl}-400.webp`} alt="" decoding="async" />
      </span>
      <span className="hub-say">
        <b>{title}</b>
        {children}
      </span>
    </div>
  )
}

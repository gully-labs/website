import { Search, Sparkles, type LucideIcon } from 'lucide-react'
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { askStatusNow } from '../components/ask/askApi'
import { openAsk } from '../components/ask/openAsk'
import SITE_NAV from '../content/site-nav.json'

/* The one search of the app and the docs (UX audit Dec 24, L33): Ctrl K, "/" or the Search button. It lists this site's
   pages, every Gully Labs product and, always last, Ask Zayden. The site's own pages do the same with the All panel
   (public/corp/gnav.js) and the docs home with the kit's palette. Styles: .hub-find in pages/developers/hub.css. */

export type Found = { id: string; label: string; hint: string; icon?: LucideIcon; mark?: string; run: () => void; always?: boolean; /** more words it is found by */ words?: string }

const out = (href: string) => () => void window.open(href, '_blank', 'noopener,noreferrer')

/** Every product with a site of its own, in the menu's order. */
export const productEntries = (): Found[] => SITE_NAV.products.map((p) => ({ id: `p-${p.id}`, label: p.name, hint: p.host, mark: p.mark, run: out(p.href) }))

const askReady = () => {
  const s = askStatusNow()
  return s !== 'loading' && !!s?.configured
}
/** Zayden is one row of the search, whatever is typed; where it is not switched on, the row opens its page. */
const askEntry: Found = { id: 'ask-zayden', label: 'Ask Zayden', hint: 'Ask a question', icon: Sparkles, always: true, run: () => (askReady() ? openAsk() : out('https://gullylabs.xyz/ask')()) }

/** Opens on Ctrl K (Cmd K) from anywhere, and on "/" outside a field. */
export function useFinder(): [boolean, (v: boolean) => void] {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        return setOpen(true)
      }
      const t = e.target as HTMLElement | null
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || t?.closest('input, textarea, select, [contenteditable], [role="dialog"]')) return
      e.preventDefault()
      setOpen(true)
    }
    document.addEventListener('keydown', on)
    return () => document.removeEventListener('keydown', on)
  }, [])
  return [open, setOpen]
}

/** Find a page, a product or an action by name. Arrow keys, Enter, Escape. */
export function Finder({ entries, onClose, onSearch }: { entries: Found[]; onClose: () => void; /** after typing stops */ onSearch?: (q: string, results: number) => void }) {
  const [q, setQ] = useState('')
  const [at, setAt] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLUListElement>(null)
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null
    input.current?.focus()
    return () => back?.focus?.()
  }, [])
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const found = entries.filter((e) => words.every((w) => `${e.label} ${e.hint} ${e.words ?? ''}`.toLowerCase().includes(w)))
  const hits = [...found, askEntry]
  const i = Math.min(at, hits.length - 1)
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [i])
  const typed = q.trim()
  const said = useRef(onSearch)
  useEffect(() => {
    said.current = onSearch
  })
  useEffect(() => {
    if (typed.length < 2) return
    const t = setTimeout(() => said.current?.(typed, found.length), 800)
    return () => clearTimeout(t)
  }, [typed, found.length])
  const pick = (f: Found) => {
    onClose()
    f.run()
  }
  const onKey = (e: ReactKeyboardEvent) => {
    if (e.key === 'Escape') return onClose()
    if (e.key === 'Tab') return e.preventDefault()
    if (e.key === 'Enter') {
      e.preventDefault()
      return pick(hits[i])
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    setAt((i + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % hits.length)
  }
  return createPortal(
    <div className="gls-scrim" style={{ zIndex: 100 }} onClick={(e) => e.target === e.currentTarget && onClose()} onKeyDown={onKey}>
      <div className="hub-find" role="dialog" aria-modal="true" aria-label="Search" data-testid="finder">
        <label>
          <Search className="gls-i" aria-hidden />
          <input
            ref={input}
            type="text"
            value={q}
            placeholder="Search products and pages"
            aria-label="Search products and pages"
            role="combobox"
            aria-expanded="true"
            aria-controls="hub-find-list"
            aria-activedescendant={`hub-find-${hits[i].id}`}
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => {
              setQ(e.target.value)
              setAt(0)
            }}
          />
          <kbd className="gls-kbd">Esc</kbd>
        </label>
        <ul ref={list} id="hub-find-list" role="listbox" aria-label="Results">
          {hits.map((f, n) => (
            <li key={f.id} id={`hub-find-${f.id}`} role="option" aria-selected={n === i} className={f.always ? 'hub-always' : ''} data-ask={f.always || undefined} onMouseMove={() => n !== i && setAt(n)} onClick={() => pick(f)}>
              {f.mark ? (
                <span className="gls-mark gls-sm">
                  <img src={f.mark} alt="" width={16} height={16} />
                </span>
              ) : (
                f.icon && <f.icon className="gls-i" aria-hidden />
              )}
              {f.label}
              <small>{!found.length && f.always ? 'Nothing here by that name' : f.hint}</small>
            </li>
          ))}
        </ul>
      </div>
    </div>,
    document.body,
  )
}

import { Activity, ArrowUpRight, BookOpen, Boxes, Building2, Check, ChevronRight, ChevronsUpDown, Copy, CreditCard, History, House, LogOut, Mail, Menu as MenuIcon, Plus, Search, ShieldCheck, UserRound, Users, X, type LucideIcon } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { AskLauncher } from '../../components/ask/AskLauncher'
import { PwaCards } from '../../components/pwa/PwaCards'
import { copyWithToast } from '../../components/ui/toast'
import { StatusPill as KitPill, type PillTone } from '../../components/ui/StatusPill'
import { DOCS_URL, SITE_URL } from '../../site-host'
import { daysLeft, shortAddress, type Account, type Role } from './api'
import { AppFooter } from './AppFooter'
import { Avatar } from './Avatar'
import { ExtLink } from './ExtLink'
import { KitLogo, ThemeSeg } from './kit'
import { Menu, menuItem } from './Menu'
import { declinedInvites, restoreFocus, usePortal } from './portal'
import { healthOfStatus, useAppStatus, type Health } from './services/health'
import { HUB_NAV_IDS, PRODUCTS_URL, TAB_BAR_IDS } from './services/nav'
import { StatusDialog } from './services/StatusDialog'

/* The developer hub's frame (app.gullylabs.xyz) in the shared Gully Labs shell: the same markup and classes as docs, admin
   and the Team app (gully-ops sites/_shared/gully-v2 README "One app shell"; public/gully-v2/shell.css draws it, the
   deploy's shell-uniform gate measures it).

   Sidebar (from 1100 px), top to bottom: the logotype, the workspace switcher, search ("/"), the ten pages
   (services/nav.ts SIDEBAR) in 44 px rows, then Docs, All Gully projects, Dark / Light / System and the live status.
   Header: where you are (it appears once the page title has scrolled away), the plan (opens Billing) and the wallet menu.
   Under 1100 px: four tabs and Menu, a full-screen sheet with every page, the workspaces and the same foot.
   Zayden is the floating assistant at the bottom right of every page (Ctrl+K). */

/** One sidebar page; `href` leaves the app (or signs in first), `count` is a real count. */
export type NavItem<T extends string> = { id: T; label: string; icon: LucideIcon; count?: number; href?: string }

const ICON = 16
const NARROW = '(max-width: 1099.98px)'

/** A media query as React state. */
function useMedia(query: string): boolean {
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

const roleTone = (r: Role): PillTone => (r === 'owner' || r === 'admin' ? 'warn' : 'neutral')

/* ------------------------------------------------------------------ status --- */

/** The API's state from the public status (GET /api/status on gullylabs.xyz, at least every minute); the box opens the
    Status dialog, which links to the full page at https://gullylabs.xyz/status. */
const healthText: Record<Health, string> = { checking: 'Checking', up: 'API online', down: 'API unreachable' }

function StatusBox({ onOpen }: { onOpen: () => void }) {
  const s = useAppStatus(60_000)
  const health = healthOfStatus(s)
  const api = s.body?.components.find((c) => c.id === 'api') ?? null
  return (
    <button type="button" className="gls-sys hub-status" onClick={onOpen} data-testid="status-link" data-health={health} aria-label={`Status: ${healthText[health]}`}>
      <b data-health={health}>
        <span className={`gls-dot ${health === 'up' ? 'gls-live' : ''}`} aria-hidden />
        {healthText[health]}
      </b>
      <span>
        Up, last 24 hours <i>{api?.uptime24h == null ? 'not read' : `${api.uptime24h.toFixed(api.uptime24h >= 99.95 ? 0 : 1)}%`}</i>
      </span>
      <span>
        Answer time <i>{api?.latencyMs == null ? 'not read' : `${api.latencyMs} ms`}</i>
      </span>
    </button>
  )
}

/* --------------------------------------------------------- workspace switch --- */

const wsName = (n: string) => (/^0x[0-9a-fA-F]{40}$/.test(n) ? shortAddress(n) : n)

function WorkspaceSwitcher({ onTeam }: { onTeam: () => void }) {
  const { me, role, switchTo } = usePortal()
  if (!me) return null
  const active = me.active
  return (
    <Menu
      label={`Workspace: ${active.name}, you are ${role}. Switch workspace`}
      testId="workspace-switcher"
      align="left"
      width={300}
      buttonClass="hub-ws"
      button={
        <>
          <Building2 className="gls-i gls-s16 text-gold" aria-hidden />
          <span className="min-w-0 flex-1 truncate" title={`${active.name} · ${role}`}>
            {wsName(active.name)}
          </span>
          <span className="sr-only">{role}</span>
          <ChevronsUpDown className="gls-i gls-s16 text-faint" aria-hidden />
        </>
      }
    >
      {(close) => (
        <>
          <span className="px-3 pt-2 pb-1 text-[12px] text-faint">Workspaces</span>
          {me.workspaces.map((w) => (
            <button
              key={w.id}
              role="menuitem"
              type="button"
              className={menuItem}
              data-workspace={w.id}
              onClick={async () => {
                close()
                if (w.id !== active.id) await switchTo(w.id)
              }}
            >
              {w.id === me.address ? <UserRound size={ICON} aria-hidden /> : <Building2 size={ICON} aria-hidden />}
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate">{wsName(w.name)}</span>
                <span className="text-[12px] text-faint">{w.id === me.address ? 'yours' : `owner ${shortAddress(w.owner)}`}</span>
              </span>
              <KitPill tone={roleTone(w.role)}>{w.role}</KitPill>
              {w.id === active.id ? <Check size={ICON} className="text-gold" aria-label="active" /> : <span className="w-4" aria-hidden />}
            </button>
          ))}
          <span className="my-1 h-px bg-line" aria-hidden />
          <button
            role="menuitem"
            type="button"
            className={menuItem}
            onClick={() => {
              close()
              onTeam()
            }}
          >
            <Users size={ICON} aria-hidden /> Team and invites
          </button>
        </>
      )}
    </Menu>
  )
}

/** The workspaces as a plain list (inside the phone menu, where a nested dropdown would be clipped). */
function WorkspaceList({ onDone }: { onDone: () => void }) {
  const { me, switchTo } = usePortal()
  if (!me) return null
  return (
    <div className="flex flex-col gap-2 pb-4" role="group" aria-label="Workspaces">
      <span className="text-[12px] text-faint">Workspace</span>
      {me.workspaces.map((w) => {
        const on = w.id === me.active.id
        return (
          <button
            key={w.id}
            type="button"
            aria-pressed={on}
            data-workspace={w.id}
            className="hub-ws"
            onClick={async () => {
              if (!on) await switchTo(w.id)
              onDone()
            }}
          >
            {w.id === me.address ? <UserRound className="gls-i gls-s16" aria-hidden /> : <Building2 className="gls-i gls-s16" aria-hidden />}
            <span className="min-w-0 flex-1 truncate">{wsName(w.name)}</span>
            <KitPill tone={roleTone(w.role)}>{w.role}</KitPill>
            {on && <Check className="gls-i gls-s16 text-gold" aria-label="active" />}
          </button>
        )
      })}
    </div>
  )
}

/* -------------------------------------------------------------- wallet menu --- */

export type WalletGo = { profile: () => void; team: () => void; activity: () => void; sessions: () => void; invites: () => void }

function WalletMenu({ onSignOut, go }: { onSignOut: () => void; go: WalletGo }) {
  const { me, user } = usePortal()
  const address = me?.address ?? user
  const pending = (me?.pendingInvites ?? []).filter((i) => !declinedInvites()[i.id]).length
  const label = me?.profile.displayName ?? me?.profile.ens ?? shortAddress(address)
  const item = (icon: ReactNode, text: string, onClick: () => void, extra = '') => ({ icon, text, onClick, extra })
  return (
    <Menu
      label={`Wallet ${address}${pending ? `, ${pending} invite${pending === 1 ? '' : 's'} waiting` : ''}`}
      testId="wallet-menu"
      width={260}
      align="right"
      buttonClass="gls-who relative after:absolute after:inset-x-0 after:-inset-y-1"
      button={
        <>
          <Avatar address={address} src={me?.profile.avatar} size={28} />
          <span className="max-w-[140px] truncate max-[420px]:hidden">{label}</span>
          {pending > 0 && <span className="absolute -top-[2px] -right-[2px] size-[10px] rounded-full border-2 border-bg bg-gold" aria-hidden data-testid="invite-dot" />}
        </>
      }
    >
      {(close) => (
        <>
          <span className="px-3 pt-2 font-mono text-[12px] break-all text-faint">{address}</span>
          <span className="px-3 pb-2 text-[12px] text-faint">{me?.profile.ens ? `${me.profile.ens} · ` : ''}signed in with this wallet</span>
          {[
            ...(pending ? [item(<Mail size={ICON} aria-hidden />, `${pending} invite${pending === 1 ? '' : 's'} waiting`, go.invites, 'text-gold')] : []),
            item(<UserRound size={ICON} aria-hidden />, 'Profile', go.profile),
            item(<Users size={ICON} aria-hidden />, 'Team', go.team),
            item(<History size={ICON} aria-hidden />, 'Activity', go.activity),
            item(<ShieldCheck size={ICON} aria-hidden />, 'Sessions', go.sessions),
            item(<Copy size={ICON} aria-hidden />, 'Copy address', () => void copyWithToast(address, 'Address')),
          ].map((x) => (
            <button
              key={x.text}
              role="menuitem"
              type="button"
              className={`${menuItem} ${x.extra}`}
              onClick={() => {
                close()
                x.onClick()
              }}
            >
              {x.icon} {x.text}
            </button>
          ))}
          <span className="my-1 h-px bg-line" aria-hidden />
          <button
            role="menuitem"
            type="button"
            className={`${menuItem} hover:!text-error`}
            onClick={() => {
              close()
              onSignOut()
            }}
          >
            <LogOut size={ICON} aria-hidden /> Sign out
          </button>
        </>
      )}
    </Menu>
  )
}

function PlanPill({ account, onOpen }: { account: Account; onOpen: () => void }) {
  const left = daysLeft(account.plan.expiresAt)
  const soon = left !== null && left <= 7
  return (
    <button type="button" onClick={onOpen} className={`gls-chip relative after:absolute after:inset-x-0 after:-inset-y-[10px] ${soon ? 'gls-warn' : ''}`} title={account.plan.expiresAt ? `Runs until ${new Date(account.plan.expiresAt).toLocaleString()}. Open Billing` : 'Open Billing'} data-testid="plan-pill">
      <CreditCard className="gls-i" aria-hidden />
      <span>{account.plan.name} plan</span>
      {left !== null && <span className="max-[520px]:hidden">{left === 0 ? 'ends today' : `${left} day${left === 1 ? '' : 's'} left`}</span>}
    </button>
  )
}

/* ------------------------------------------------------------------- items --- */

/** The pages after which the kit leaves a gap: the workspace, its services, its account. */
const GAP_BEFORE = new Set(['chains', 'keys'])

function NavLinks<T extends string>({ items, current, go }: { items: NavItem<T>[]; current: T | null; go: (t: T) => void }) {
  return (
    <>
      {items.map((t) => {
        const on = current === t.id
        return (
          <a
            key={t.id}
            href={t.href ?? `#${t.id}`}
            id={`nav-${t.id.replace(/\W+/g, '-')}`}
            aria-current={on ? 'page' : undefined}
            onClick={(e) => {
              if (t.href || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
              e.preventDefault()
              go(t.id)
            }}
            className={`${on ? 'gls-on' : ''} ${GAP_BEFORE.has(t.id) ? 'gls-gap' : ''}`}
          >
            <t.icon className="gls-i" aria-hidden />
            <span>{t.label}</span>
            {t.count ? <span className="gls-cnt">{t.count}</span> : null}
          </a>
        )
      })}
    </>
  )
}

/** Docs and every other Gully project: on the web, a new tab. */
function OutLinks() {
  return (
    <>
      <ExtLink href={`${DOCS_URL}/api`} arrow={false} data-testid="docs-link">
        <BookOpen className="gls-i" aria-hidden />
        <span>Docs</span>
        <ArrowUpRight className="gls-i gls-ext" aria-hidden />
      </ExtLink>
      <ExtLink href={PRODUCTS_URL} arrow={false} data-testid="products-link">
        <Boxes className="gls-i" aria-hidden />
        <span>All Gully projects</span>
        <ArrowUpRight className="gls-i gls-ext" aria-hidden />
      </ExtLink>
    </>
  )
}

/* ------------------------------------------------------------------ search --- */

type Found = { id: string; label: string; hint: string; icon: LucideIcon; run: () => void }

/** Find a page or an action by name: "/" or the search box. Arrow keys, Enter, Escape. */
function Finder({ entries, onClose }: { entries: Found[]; onClose: () => void }) {
  const [q, setQ] = useState('')
  const [at, setAt] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null
    input.current?.focus()
    return () => back?.focus?.()
  }, [])
  const hits = entries.filter((e) => `${e.label} ${e.hint}`.toLowerCase().includes(q.trim().toLowerCase()))
  const i = Math.min(at, Math.max(0, hits.length - 1))
  const pick = (f: Found) => {
    onClose()
    f.run()
  }
  const onKey = (e: ReactKeyboardEvent) => {
    if (e.key === 'Escape') return onClose()
    if (e.key === 'Tab') return e.preventDefault()
    if (e.key === 'Enter' && hits[i]) {
      e.preventDefault()
      return pick(hits[i])
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    setAt((i + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % Math.max(1, hits.length))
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
            placeholder="Search pages and actions"
            aria-label="Search pages and actions"
            role="combobox"
            aria-expanded="true"
            aria-controls="hub-find-list"
            aria-activedescendant={hits[i] ? `hub-find-${hits[i].id}` : undefined}
            onChange={(e) => {
              setQ(e.target.value)
              setAt(0)
            }}
          />
          <kbd className="gls-kbd">Esc</kbd>
        </label>
        <ul id="hub-find-list" role="listbox" aria-label="Results">
          {hits.map((f, n) => (
            <li key={f.id} id={`hub-find-${f.id}`} role="option" aria-selected={n === i} onMouseMove={() => n !== i && setAt(n)} onClick={() => pick(f)}>
              <f.icon className="gls-i" aria-hidden />
              {f.label}
              <small>{f.hint}</small>
            </li>
          ))}
          {!hits.length && <li aria-disabled="true">Nothing by that name here.</li>}
        </ul>
      </div>
    </div>,
    document.body,
  )
}

/* -------------------------------------------------------------- phone menu --- */

function Sheet({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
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
      restoreFocus(prev)
    }
  }, [open])
  if (!open) return null
  const onKey = (e: ReactKeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      return onClose()
    }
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

/* ------------------------------------------------------------------- frame --- */

/** The kit's shell around a page (README "One app shell"): the sidebar from 1100 px, the header, and five phone tabs with
    a full-screen menu under that. Signed in and signed out draw the same frame; `side`, `right` and `extra` differ. */
export function Frame<T extends string>({
  items,
  current,
  go,
  tabs,
  crumb,
  side,
  right,
  sheetTop,
  find = [],
  children,
}: {
  items: NavItem<T>[]
  current: T | null
  go: (t: T) => void
  tabs: T[]
  crumb: string
  side?: ReactNode
  right: ReactNode
  sheetTop?: (close: () => void) => ReactNode
  find?: Found[]
  children: ReactNode
}) {
  const narrow = useMedia(NARROW)
  const [sheetWanted, setSheet] = useState(false)
  // The sheet exists only in the narrow layout: widening the window closes it.
  const sheet = sheetWanted && narrow
  const [statusOpen, setStatusOpen] = useState(false)
  const [finding, setFinding] = useState(false)
  const [stuck, setStuck] = useState(false)
  useEffect(() => {
    const on = () => setStuck(window.scrollY > 56)
    on()
    window.addEventListener('scroll', on, { passive: true })
    return () => window.removeEventListener('scroll', on)
  }, [])
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || t?.closest('input, textarea, select, [contenteditable], [role="dialog"]')) return
      e.preventDefault()
      setFinding(true)
    }
    document.addEventListener('keydown', on)
    return () => document.removeEventListener('keydown', on)
  }, [])
  const pick = useCallback(
    (t: T) => {
      setSheet(false)
      go(t)
    },
    [go],
  )
  const status = () => {
    setSheet(false)
    setStatusOpen(true)
  }
  const out = (href: string) => () => void window.open(href, '_blank', 'noopener,noreferrer')
  const entries: Found[] = [
    ...items.map((t) => ({ id: t.id, label: t.label, hint: 'Page', icon: t.icon, run: () => (t.href ? window.location.assign(t.href) : pick(t.id)) })),
    ...find,
    { id: 'x-status', label: 'Status', hint: 'What is up right now', icon: Activity, run: status },
    { id: 'x-docs', label: 'Docs', hint: 'New tab', icon: BookOpen, run: out(`${DOCS_URL}/api`) },
    { id: 'x-projects', label: 'All Gully projects', hint: 'New tab', icon: Boxes, run: out(PRODUCTS_URL) },
  ]
  const phoneTabs = tabs.map((id) => items.find((i) => i.id === id)).filter((x): x is NavItem<T> => !!x)
  const inMore = current !== null && !phoneTabs.some((t) => t.id === current)

  return (
    <div className="gls-app" data-testid="app-shell" data-sidebar={narrow ? 'sheet' : 'open'}>
      <aside aria-label="App" className="gls-side print:hidden" data-testid="app-sidebar">
        <a className="gls-brand" href={SITE_URL} target="_blank" rel="noopener noreferrer" aria-label="Gully Labs (opens in a new tab)" data-testid="home-link">
          <KitLogo part="logotype" width={133} height={24} />
        </a>
        <div className="gls-surface">Developer hub</div>
        {side}
        <button type="button" className="gls-search" onClick={() => setFinding(true)} data-testid="search-button">
          <Search className="gls-i gls-s16" aria-hidden />
          Search
          <kbd className="gls-kbd">/</kbd>
        </button>
        {!narrow && (
          <nav className="gls-nav" aria-label="App pages" data-testid="app-nav" data-nav-ids={HUB_NAV_IDS}>
            <NavLinks items={items} current={current} go={go} />
          </nav>
        )}
        <div className="gls-side-foot" data-testid="sidebar-footer">
          <nav className="gls-nav" aria-label="More">
            <OutLinks />
          </nav>
          <div className="gls-tgl">
            <ThemeSeg />
          </div>
          {!narrow && <StatusBox onOpen={status} />}
        </div>
      </aside>

      <div className="gls-main">
        <header className={`gls-top print:hidden ${stuck ? 'gls-stuck' : ''}`}>
          <a className="gls-phone-only gls-brand-sm min-h-11" href={SITE_URL} target="_blank" rel="noopener noreferrer" aria-label="Gully Labs (opens in a new tab)" data-testid="home-link-header">
            <KitLogo part="mark" width={25} height={24} />
            <b className="max-[359px]:hidden">Developer hub</b>
          </a>
          <nav aria-label="Breadcrumb" className="gls-crumb gls-desk-only" data-testid="breadcrumb">
            <House className="gls-i gls-s16" aria-hidden />
            Developer hub
            <ChevronRight className="gls-i gls-s16" aria-hidden />
            <b aria-current="page">{crumb}</b>
          </nav>
          <span className="gls-sp" />
          {right}
        </header>
        {children}
        {/* The app's footer (AppFooter.tsx, shared with the signed-out page): Terms, Privacy, Legal and the "Powered by Gully Labs" badge (owner rule 2026-10-26). */}
        <AppFooter />
      </div>

      {narrow && (
        <nav className="gls-ptabs print:hidden" aria-label="App sections" data-testid="tab-bar">
          {phoneTabs.map((t) => (
            <a
              key={t.id}
              href={t.href ?? `#${t.id}`}
              aria-current={current === t.id ? 'page' : undefined}
              className={current === t.id ? 'gls-on' : ''}
              onClick={(e) => {
                if (t.href || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
                e.preventDefault()
                pick(t.id)
              }}
            >
              <t.icon className="gls-i" aria-hidden />
              <span>{t.label}</span>
            </a>
          ))}
          <button type="button" onClick={() => setSheet(true)} aria-haspopup="dialog" aria-expanded={sheet} className={inMore ? 'gls-on' : ''} data-testid="tab-more">
            <MenuIcon className="gls-i" aria-hidden />
            <span>Menu</span>
          </button>
        </nav>
      )}

      {/* Zayden everywhere in the app: the floating assistant button (bottom right, opens the drawer) and Ctrl+K. */}
      <div className={`pointer-events-none fixed right-5 z-40 max-[600px]:right-4 print:hidden ${narrow ? 'bottom-[calc(76px+env(safe-area-inset-bottom))]' : 'bottom-5'}`} data-testid="corner-dock">
        <AskLauncher variant="floating" />
      </div>

      <PwaCards kind="app" lift={narrow} />
      <StatusDialog open={statusOpen} onClose={() => setStatusOpen(false)} />
      {finding && <Finder entries={entries} onClose={() => setFinding(false)} />}

      <Sheet open={sheet} onClose={() => setSheet(false)}>
        {sheetTop?.(() => setSheet(false))}
        <nav aria-label="App pages" className="gls-nav">
          <NavLinks items={items} current={current} go={pick} />
        </nav>
        <nav aria-label="More" className="gls-nav mt-2">
          <OutLinks />
        </nav>
        <div className="mt-4 flex justify-center">
          <ThemeSeg words />
        </div>
        <div className="mt-4">
          <StatusBox onOpen={status} />
        </div>
      </Sheet>
    </div>
  )
}

/* ------------------------------------------------------------------- shell --- */

export function AppShell<T extends string>({
  items,
  current,
  go,
  account,
  pageLabel,
  wallet,
  onSignOut,
  onPlan,
  onNewKey,
  children,
}: {
  items: NavItem<T>[]
  current: T
  go: (t: T) => void
  account: Account
  pageLabel: string
  wallet: WalletGo
  onSignOut: () => void
  onPlan: () => void
  onNewKey: () => void
  children: ReactNode
}) {
  return (
    <Frame
      items={items}
      current={current}
      go={go}
      tabs={TAB_BAR_IDS as unknown as T[]}
      crumb={pageLabel}
      side={<WorkspaceSwitcher onTeam={wallet.team} />}
      sheetTop={(close) => <WorkspaceList onDone={close} />}
      find={[
        { id: 'x-key', label: 'Create a key', hint: 'Keys', icon: Plus, run: onNewKey },
        { id: 'x-profile', label: 'Profile', hint: 'Settings', icon: UserRound, run: wallet.profile },
        { id: 'x-sessions', label: 'Sessions', hint: 'Settings', icon: ShieldCheck, run: wallet.sessions },
      ]}
      right={
        <>
          <PlanPill account={account} onOpen={onPlan} />
          <WalletMenu onSignOut={onSignOut} go={wallet} />
        </>
      }
    >
      {children}
    </Frame>
  )
}

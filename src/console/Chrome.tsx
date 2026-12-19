/* Site header and footer in the lab-console language: one line from 1024 to 1920 px (labels beside the icons from
   1280; below that each icon carries a tooltip and a name), a Menu sheet below 1024, Lucide icon on every item, live
   pill, pill buttons. The footer is ONE compact block (owner, 2026-12-08): brand line and the kit badge, the
   catalog's columns (src/content/nav.ts FOOTER_COLUMNS, the same data as server/data/footer.json), one legal line. */
import { track } from '../lib/track'
import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { Activity, ArrowLeftRight, ArrowRight, ArrowUpRight, BookOpen, Box, Boxes, Briefcase, ChartCandlestick, ChartLine, CodeXml, CreditCard, FileText, FingerprintPattern, Gamepad2, Gauge, Gift, HardDrive, KeyRound, Layers, LayoutGrid, Link as LinkIcon, Lock, Mail, Map as MapIcon, Menu, MessageCircle, Play, Radar, Rocket, Scale, Send, Server, ShieldCheck, Sparkles, Tag, Trophy, type LucideProps, Vault, X, Zap } from 'lucide-react'
import type { ComponentType } from 'react'
import { APP_URL } from '../site-host'
import { FOOTER_COLUMNS, FOOTER_COPY, FOOTER_FIGURES, FOOTER_LEGAL, FOOTER_TAGLINE, headerNav, PAGES_NAV, type FooterColumnDef, type NavLinkDef } from '../content/nav'
import { ic, LivePill } from './ui'
import { ThemeToggle } from '../components/ThemeToggle'

type Icon = ComponentType<LucideProps>
interface Item {
  label: string
  icon: Icon
  to?: string
  href?: string
}

function NavLink({ it, className, onClick, tip }: { it: Item; className?: string; onClick?: () => void; tip?: boolean }) {
  const { pathname, hash } = useLocation()
  const body = (
    <>
      {ic(it.icon)}
      <span className="lbl">{it.label}</span>
    </>
  )
  // The header hides its labels below 1280 px: each icon then still says what it is (a tooltip and a name).
  const named = tip ? { title: it.label, 'aria-label': it.label } : {}
  if (it.href)
    return (
      <a className={className} href={it.href} target="_blank" rel="noopener noreferrer" onClick={onClick} {...named}>
        {body}
      </a>
    )
  const [path, h] = (it.to ?? '/').split('#')
  const current = path === pathname && (!h || `#${h}` === hash) && !(path === '/' && !h)
  return (
    <Link className={className} to={it.to ?? '/'} aria-current={current ? 'page' : undefined} onClick={onClick} {...named}>
      {body}
    </Link>
  )
}

/* The links themselves live in src/content/nav.ts (the server's pre-render reads the same lists); this file gives
   each one its icon, by label (a label not listed here gets the grid icon). */
const NAV_ICON = {
  Projects: LayoutGrid,
  Services: Briefcase,
  Live: ChartLine,
  Docs: BookOpen,
  Blog: MessageCircle,
  Contact: Mail,
  'All projects': LayoutGrid,
  Tracker: ChartCandlestick,
  'Gully Score': Gauge,
  Pricing: Tag,
  'Gully AI': Sparkles,
  Status: Activity,
  App: Zap,
  'Oriden sign-in': KeyRound,
  Terms: FileText,
  Privacy: Lock,
  Legal: Scale,
} satisfies Record<string, Icon>
const withIcons = (defs: NavLinkDef[]): Item[] => defs.map((d) => ({ ...d, icon: NAV_ICON[d.label as keyof typeof NAV_ICON] ?? LayoutGrid }))
const headerItems = (home: boolean): Item[] => withIcons(headerNav(home))

/* The footer catalog names its icons the way server/landing-icons.mjs does (Lucide's own names): the server-drawn
   pages and the blog draw the same ones. scripts/test-nav-icons.mjs fails when a catalog icon has no entry here. */
export const FOOTER_ICON: Record<string, Icon> = {
  activity: Activity,
  'arrow-left-right': ArrowLeftRight,
  'arrow-up-right': ArrowUpRight,
  'book-open': BookOpen,
  box: Box,
  boxes: Boxes,
  briefcase: Briefcase,
  'chart-candlestick': ChartCandlestick,
  'chart-line': ChartLine,
  'code-xml': CodeXml,
  'credit-card': CreditCard,
  'fingerprint-pattern': FingerprintPattern,
  'gamepad-2': Gamepad2,
  gauge: Gauge,
  gift: Gift,
  'hard-drive': HardDrive,
  'key-round': KeyRound,
  layers: Layers,
  'layout-grid': LayoutGrid,
  link: LinkIcon,
  mail: Mail,
  map: MapIcon,
  'message-circle': MessageCircle,
  play: Play,
  radar: Radar,
  rocket: Rocket,
  send: Send,
  server: Server,
  'shield-check': ShieldCheck,
  sparkles: Sparkles,
  tag: Tag,
  trophy: Trophy,
  vault: Vault,
  zap: Zap,
}
const colItems = (c: FooterColumnDef): Item[] => c.links.map((l) => ({ label: l.label, to: l.to, href: l.href, icon: FOOTER_ICON[l.icon] ?? LayoutGrid }))
const target = (it: { to?: string; href?: string }) => it.to ?? it.href ?? ''
/** A column's heading: plain, or (a column with a tag) the link to that product's own site with the tag as a chip. */
function ColumnHead({ c, id, onClick }: { c: FooterColumnDef; id: string; onClick?: () => void }) {
  if (!c.href)
    return (
      <p className="lab" id={id}>
        {c.title}
      </p>
    )
  return (
    <p className="lab" id={id}>
      <a href={c.href} target="_blank" rel="noopener noreferrer" onClick={onClick}>
        {c.title}
        {c.tag && <span className="ftag">{c.tag}</span>}
        {ic(ArrowUpRight)}
      </a>
    </p>
  )
}

export function ConsoleHeader() {
  const { pathname } = useLocation()
  const home = pathname === '/'
  // The sheet belongs to the page it was opened on: navigating closes it.
  const [openOn, setOpenOn] = useState<string | null>(null)
  const open = openOn === pathname
  const setOpen = (v: boolean) => setOpenOn(v ? pathname : null)
  useEffect(() => {
    if (!open) return
    const k = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('keydown', k)
    return () => document.removeEventListener('keydown', k)
  }, [open])
  const items = headerItems(home)
  return (
    <>
    <header className="nav">
      <div className="wrap">
        <Link className="brand" to="/" aria-label="Gully Labs home" data-brand="kit">
          <img className="gl-on-dark" src="/brand/kit/logotype-reversed.svg" width={176} height={32} alt="Gully Labs" />
          <img className="gl-on-light" src="/brand/kit/logotype-color.svg" width={176} height={32} alt="" aria-hidden="true" />
        </Link>
        <nav aria-label="Main">
          <ul>
            {items.map((it) => (
              <li key={it.label}>
                <NavLink it={it} tip />
              </li>
            ))}
          </ul>
        </nav>
        <div className="navr">
          <LivePill />
          <ThemeToggle className="gid-chip" />
          {/* The shared Gully ID entry. Sign-in runs in the app (the only host with the SDK and the session), so this is a link. */}
          <a className="gid-chip" href={APP_URL} target="_blank" rel="noopener noreferrer" aria-label="Oriden: sign in" title="Oriden: sign in" data-testid="gully-id-chip" onClick={() => track('gully-id-chip', { from: 'header' })}>
            <img src="/brand/oriden/oriden-mark-small-on-dark.svg" width={20} height={20} alt="" />
            <span className="gid-t">Oriden</span>
            <span className="gid-sep" aria-hidden="true" />
            <span className="gid-a">Sign in</span>
          </a>
          <a className="btn sec sm" href={APP_URL} target="_blank" rel="noopener noreferrer" aria-label="Launch app" title="Launch app" onClick={() => track('launch-app', { from: 'header' })}>
            {ic(Zap)}
            <span className="lbl">Launch app</span>
          </a>
          <Link className="btn pri sm" to={home ? '/#contact' : '/services#contact'} aria-label="Start a project" title="Start a project">
            <span className="lbl">Start a project</span>
            {ic(ArrowRight)}
          </Link>
          <button type="button" className="btn ter sm menu-btn" aria-expanded={open} aria-controls="lc-sheet" aria-label={open ? 'Close menu' : 'Open menu'} onClick={() => setOpen(!open)}>
            {ic(open ? X : Menu)}
          </button>
        </div>
      </div>
    </header>
      {open && <ConsoleSheet home={home} close={() => setOpen(false)} />}
    </>
  )
}

/** The Menu sheet below 1024 px: the header's items and Gully Labs' pages, then the footer catalog's product columns
    (each address once: a page already listed above is not repeated). */
export function ConsoleSheet({ home, close }: { home: boolean; close: () => void }) {
  const top = [...headerItems(home), ...withIcons(PAGES_NAV)].filter((it, i, all) => all.findIndex((x) => target(x) === target(it)) === i)
  const seen = new Set(top.map(target))
  return (
    <div id="lc-sheet" className="sheet">
      <div className="wrap">
        <ul className="sheet-list">
          {top.map((it) => (
            <li key={`${it.label}${target(it)}`}>
              <NavLink it={it} onClick={close} />
            </li>
          ))}
        </ul>
        {FOOTER_COLUMNS.filter((c) => c.id === 'products' || c.tag).map((c) => (
          <div key={c.id}>
            <ColumnHead c={c} id={`lc-sheet-${c.id}`} onClick={close} />
            <ul className="sheet-list" aria-labelledby={`lc-sheet-${c.id}`}>
              {colItems(c)
                .filter((it) => !seen.has(target(it)))
                .map((it) => (
                  <li key={it.label}>
                    <NavLink it={it} onClick={close} />
                  </li>
                ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  )
}

export function ConsoleFooter() {
  const legal = withIcons(FOOTER_LEGAL)
  return (
    <footer>
      <div className="wrap">
        <div className="fbrand">
          <img className="gl-on-dark" src="/brand/kit/wordmark-reversed.svg" width={122} height={22} alt="Gully Labs, Web3 and DeFi development" loading="lazy" />
          <img className="gl-on-light" src="/brand/kit/wordmark-color.svg" width={122} height={22} alt="" aria-hidden="true" loading="lazy" />
          <span className="tagline">{FOOTER_TAGLINE}</span>
          <a className="gt-badge" href="/" aria-label="Powered by Gully Labs">
            <img className="gl-on-dark" src="/brand/kit/powered-by-clear-white.svg" width={105} height={36} alt="Powered by Gully Labs" loading="lazy" />
            <img className="gl-on-light" src="/brand/kit/powered-by-clear-navy.svg" width={105} height={36} alt="" aria-hidden="true" loading="lazy" />
          </a>
        </div>
        <div className="fcols" data-testid="footer-columns">
          {FOOTER_COLUMNS.map((c) => (
            <nav key={c.id} aria-labelledby={`lc-foot-${c.id}`} className={`fcol${c.wide ? ' wide' : ''}`} data-col={c.id}>
              <ColumnHead c={c} id={`lc-foot-${c.id}`} />
              <ul>
                {colItems(c).map((it) => (
                  <li key={it.label}>
                    <NavLink it={it} />
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>
        {/* The last line keeps its right end free: the corner dock (Back to top, Ask Zayden) rests there at the end of
            the page, so it never covers a link (src/components/Layout.tsx). */}
        <div className="fend">
          <p className="copy2">
            {FOOTER_COPY} <span className="fnote">{FOOTER_FIGURES}</span>
          </p>
          <nav aria-label="Legal" className="legal" data-testid="footer-legal">
            <ul>
              {legal.map((it) => (
                <li key={it.label}>
                  <NavLink it={it} />
                </li>
              ))}
            </ul>
          </nav>
        </div>
      </div>
    </footer>
  )
}

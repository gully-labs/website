/* Site header and footer in the lab-console language. The header is the shared site navigation (see ConsoleHeader):
   menus from 1024 px, one full-screen sheet below, an icon on every item. The footer is ONE compact block (owner, 2026-12-08): brand line and the kit badge, the
   catalog's columns (src/content/nav.ts FOOTER_COLUMNS, the same data as server/data/footer.json), one legal line. */
import { track } from '../lib/track'
import { useEffect } from 'react'
import { Link, useLocation } from 'react-router'
import { Activity, ArrowLeftRight, ArrowUpRight, BookOpen, Box, Boxes, Briefcase, ChartCandlestick, ChartLine, CodeXml, CreditCard, FileText, FingerprintPattern, Gamepad2, Gauge, Gift, HardDrive, KeyRound, Layers, LayoutGrid, Link as LinkIcon, Lock, Mail, Map as MapIcon, MessageCircle, Play, Radar, Rocket, Scale, Send, Server, ShieldCheck, Sparkles, Tag, Trophy, type LucideProps, Vault, Zap, Users } from 'lucide-react'
import type { ComponentType } from 'react'
import { footerColumns, FOOTER_COPY, FOOTER_FIGURES, FOOTER_LEGAL, FOOTER_TAGLINE, type FooterColumnDef, type NavLinkDef } from '../content/nav'
import SITE_NAV from '../content/site-nav.json'
import { ic } from './ui'
import { buildOn } from '../lib/buildSwitch'
import { ThemeToggle } from '../components/ThemeToggle'
import { askStatusNow } from '../components/ask/askApi'
import { openAsk } from '../components/ask/openAsk'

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
  'Zayden': Sparkles,
  Status: Activity,
  App: Zap,
  'Oriden sign-in': KeyRound,
  Terms: FileText,
  Privacy: Lock,
  Legal: Scale,
} satisfies Record<string, Icon>
const withIcons = (defs: NavLinkDef[]): Item[] => defs.map((d) => ({ ...d, icon: NAV_ICON[d.label as keyof typeof NAV_ICON] ?? LayoutGrid }))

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
  users: Users,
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

/* The header (owner 2026-12-21, "all menus are too big or too long"): the shared site navigation, the same markup,
   styles and script as the server-drawn pages (server/site-nav.mjs -> src/content/site-nav.json, /corp/gnav.css,
   /corp/gnav.js): Products, Build, Company, Help and All, search, the theme button and ONE action. Below 1024 px the
   menus become one full-screen sheet with search on top and collapsed groups. Ctrl K opens the search here as on every other page, with Ask Zayden as one of its rows. */
// While "Build with us" is on, its menu rows take the place of two others (the pairs come with the generated menu).
const menuNow = (h: string) => (buildOn() ? (SITE_NAV.build as string[][]).reduce((t, [off, on]) => t.replaceAll(off, on), h) : h)
const html = (h: string) => ({ dangerouslySetInnerHTML: { __html: menuNow(h) } })
interface GLNavApi { destroy: () => void }
declare global {
  interface Window { GLNav?: { init: (o: { onAsk?: () => boolean }) => GLNavApi } }
}
let navScript: Promise<void> | null = null
const loadNav = () =>
  (navScript ??= new Promise<void>((done, fail) => {
    if (window.GLNav) return done()
    const el = document.createElement('script')
    el.src = '/corp/gnav.js'
    el.onload = () => done()
    el.onerror = () => { navScript = null; fail(new Error('gnav.js')) }
    document.head.appendChild(el)
  }))

/** The search's Ask Zayden row opens the panel of this page; where Zayden is not switched on it goes to /ask. */
const askHere = () => {
  const s = askStatusNow()
  if (s === 'loading' || !s?.configured) return false
  openAsk()
  return true
}

export function ConsoleHeader() {
  const { pathname } = useLocation()
  useEffect(() => {
    let api: GLNavApi | null = null
    let gone = false
    loadNav().then(() => { if (!gone && window.GLNav) api = window.GLNav.init({ onAsk: askHere }) }).catch(() => {})
    return () => { gone = true; api?.destroy() }
    // a new page: the sheet closes and the current page's row is marked again
  }, [pathname])
  return (
    <div className="gn-frame" data-gn-frame="lc">
      <span className="gn-c" {...html(SITE_NAV.sprite)} />
      <header className="nav gn-top">
        <div className="wrap gn-wrap">
          <Link className="brand" to="/" aria-label="Gully Labs home" data-brand="kit">
            <img className="gl-on-dark" src="/brand/kit/logotype-reversed.svg" width={146} height={26} alt="Gully Labs" />
            <img className="gl-on-light" src="/brand/kit/logotype-color.svg" width={146} height={26} alt="" aria-hidden="true" />
          </Link>
          <span className="gn-c" {...html(SITE_NAV.nav)} />
          <div className="navr">
            <span className="gn-c" {...html(SITE_NAV.search)} />
            <ThemeToggle className="gn-btn gn-theme" iconOnly />
            <span className="gn-c" onClick={() => track('launch-app', { from: 'header' })} {...html(SITE_NAV.account)} />
            <span className="gn-c" {...html(SITE_NAV.burger)} />
          </div>
        </div>
      </header>
      <span className="gn-c" {...html(SITE_NAV.drawer)} />
    </div>
  )
}

export function ConsoleFooter() {
  const legal = withIcons(FOOTER_LEGAL)
  return (
    <footer>
      <div className="wrap">
        <div className="fbrand">
          <img className="gl-on-dark" src="/brand/kit/logotype-reversed.svg" width={146} height={26} alt="Gully Labs" loading="lazy" />
          <img className="gl-on-light" src="/brand/kit/logotype-color.svg" width={146} height={26} alt="" aria-hidden="true" loading="lazy" />
          <span className="tagline">{FOOTER_TAGLINE}</span>
          <a className="gt-badge" href="/" aria-label="Powered by Gully Labs">
            <img className="gl-on-dark" src="/brand/kit/powered-by-clear-white.svg" width={105} height={36} alt="Powered by Gully Labs" loading="lazy" />
            <img className="gl-on-light" src="/brand/kit/powered-by-clear-navy.svg" width={105} height={36} alt="" aria-hidden="true" loading="lazy" />
          </a>
        </div>
        <div className="fcols" data-testid="footer-columns">
          {footerColumns().map((c) => (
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

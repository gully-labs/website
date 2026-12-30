import { Activity, ArrowLeftRight, ArrowUpRight, Bell, BookOpen, Boxes, ChartLine, ChevronRight, Code, Download, ExternalLink, FileText, Gauge, HardDrive, KeyRound, Layers, LifeBuoy, Lock, Mail, Map as MapIcon, Megaphone, Menu as MenuIcon, MessageCircle, Package, Rocket, Scale, Search, Send, ShieldCheck, Sparkles, Users, Zap, type LucideIcon } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Link, Outlet, ScrollRestoration, useLocation, useNavigate, useResolvedPath } from 'react-router'
import NAV from '../../server/data/docs-nav.json'
import SITE_NAV from '../content/site-nav.json'
import { AskLauncher } from '../components/ask/AskLauncher'
import { GullySpot } from '../components/GullySpot'
import { newTab } from '../components/LayoutNav'
import { PoweredByBadge } from '../components/PoweredByBadge'
import { track } from '../lib/track'
import { ensureHubKit } from '../pages/developers/hubKit'
import { KitLogo, ThemeSeg } from '../pages/developers/kit'
import '../pages/developers/hub.css'
import { Finder, productEntries, useFinder, type Found } from '../shell/Finder'
import { NARROW, Sheet, useMedia } from '../shell/Sheet'
import { DOC_KEYWORDS, DocsBase, SITE, type DocSlug } from './nav'

/* The docs in the one Gully Labs shell (UX audit Dec 24, L19): the same markup, classes and menu as the docs home, which
   the server draws (server/docs-v2.mjs), and as the app (pages/developers/AppShell.tsx). public/gully-v3/shell.css draws
   it. The menu is one list, server/data/docs-nav.json; the product docs come from the Gully registry (site-nav.json). */
ensureHubKit()

const ICONS: Record<string, LucideIcon> = { activity: Activity, 'arrow-left-right': ArrowLeftRight, bell: Bell, 'book-open': BookOpen, boxes: Boxes, 'chart-line': ChartLine, code: Code, download: Download, 'file-text': FileText, gauge: Gauge, 'hard-drive': HardDrive, 'key-round': KeyRound, layers: Layers, 'life-buoy': LifeBuoy, map: MapIcon, megaphone: Megaphone, 'message-circle': MessageCircle, package: Package, rocket: Rocket, send: Send, 'shield-check': ShieldCheck, sparkles: Sparkles, users: Users, zap: Zap }
const Icon = ({ name, className = '' }: { name: string; className?: string }) => {
  const I = ICONS[name] ?? FileText
  return <I className={`gls-i ${className}`} aria-hidden />
}

type Page = { slug: string; label: string; icon: string; server?: boolean; hidden?: boolean }
const GROUPS = NAV.groups as { title: string; icon: string; pages: Page[] }[]
const PAGES: (Page & { group: string })[] = [{ ...NAV.start, server: true, group: 'Docs' }, ...GROUPS.flatMap((g) => g.pages.map((p) => ({ ...p, group: g.title })))]

/** A page of these docs. The docs home and the UI kit guide are drawn by the server: a normal page load. */
function PageLink({ page, base, current, onPick }: { page: Page; base: string; current: string; onPick?: () => void }) {
  const on = page.slug === current
  const props = { className: on ? 'gls-on' : '', 'aria-current': on ? ('page' as const) : undefined, title: page.label, 'aria-label': page.label, onClick: onPick }
  const body = (
    <>
      <Icon name={page.icon} />
      <span>{page.label}</span>
    </>
  )
  const href = `${base}/${page.slug}`
  return page.server ? (
    <a href={href} {...props}>
      {body}
    </a>
  ) : (
    <Link to={href} {...props}>
      {body}
    </Link>
  )
}

function OutLink({ label, icon, mark, href }: { label: string; icon?: string; mark?: string; href: string }) {
  return (
    <a href={href} title={label} aria-label={`${label} (opens in a new tab)`} {...newTab}>
      {mark ? (
        <span className="gls-mark gls-sm">
          <img src={mark} alt="" />
        </span>
      ) : (
        <Icon name={icon ?? 'file-text'} />
      )}
      <span>{label}</span>
      <ExternalLink className="gls-i gls-ext" aria-hidden />
    </a>
  )
}

/** One group of the menu: closed until it is asked for, open on the page it holds. */
function Group({ id, title, icon, open, children }: { id: string; title: string; icon: string; open: boolean; children: ReactNode }) {
  const [wanted, setWanted] = useState<boolean | null>(null)
  const shown = wanted ?? open
  return (
    <>
      <button type="button" className="gls-g" title={title} aria-label={title} aria-expanded={shown} aria-controls={id} onClick={() => setWanted(!shown)}>
        <Icon name={icon} />
        <span>{title}</span>
        <ChevronRight className="gls-i gls-chev gls-s16" aria-hidden />
      </button>
      <div className="gls-sub" id={id} inert={!shown}>
        <div>{children}</div>
      </div>
    </>
  )
}

function DocsMenu({ base, current, prefix, onPick }: { base: string; current: string; prefix: string; onPick?: () => void }) {
  return (
    <nav className="gls-nav" aria-label="Docs">
      <PageLink page={{ ...NAV.start, server: true }} base={base} current={current} onPick={onPick} />
      {GROUPS.map((g, i) => (
        <Group key={`${g.title}-${g.pages.some((p) => p.slug === current)}`} id={`${prefix}-${i}`} title={g.title} icon={g.icon} open={g.pages.some((p) => p.slug === current)}>
          {g.pages
            .filter((p) => !p.hidden || p.slug === current)
            .map((p) => (
              <PageLink key={p.slug} page={p} base={base} current={current} onPick={onPick} />
            ))}
        </Group>
      ))}
      <Group id={`${prefix}-p`} title={NAV.products.title} icon={NAV.products.icon} open={false}>
        {SITE_NAV.docs.map((p) => (
          <OutLink key={p.id} label={p.name} mark={p.mark} href={p.href} />
        ))}
      </Group>
      {NAV.end.map((l) => (
        <OutLink key={l.href} {...l} />
      ))}
    </nav>
  )
}

const HelpNav = () => (
  <nav className="gls-nav" aria-label="Help">
    {NAV.foot.map((l) => (
      <OutLink key={l.href} {...l} />
    ))}
  </nav>
)

/** The foot of every docs page, the same links as on the docs home. */
function DocsFooter() {
  const links: { label: string; href: string; icon: LucideIcon }[] = [
    { label: 'team@gullylabs.xyz', href: 'mailto:team@gullylabs.xyz', icon: Mail },
    { label: 'All projects', href: `${SITE}/projects`, icon: Boxes },
    { label: 'Report a problem', href: 'mailto:team@gullylabs.xyz?subject=Problem%20on%20docs.gullylabs.xyz', icon: MessageCircle },
    { label: 'Terms', href: `${SITE}/terms`, icon: FileText },
    { label: 'Privacy', href: `${SITE}/privacy`, icon: Lock },
    { label: 'Legal', href: `${SITE}/legal`, icon: Scale },
  ]
  return (
    <footer className="hub-docfoot print:hidden">
      <KitLogo part="mark" width={21} height={20} />
      <span>© 2026 Gully Labs</span>
      <nav aria-label="Gully Labs">
        {links.map((l) => (
          <a key={l.href} href={l.href} {...(l.href.startsWith('http') ? newTab : {})}>
            <l.icon className="gls-i gls-s16" aria-hidden />
            {l.label}
          </a>
        ))}
      </nav>
      <PoweredByBadge />
    </footer>
  )
}

export function DocsLayout() {
  const home = useResolvedPath('.').pathname.replace(/\/+$/, '')
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const current = pathname.replace(/\/+$/, '').slice(home.length + 1)
  const page = PAGES.find((p) => p.slug === current)
  const narrow = useMedia(NARROW)
  const [sheetWanted, setSheet] = useState(false)
  const sheet = sheetWanted && narrow
  const [finding, setFinding] = useFinder()
  const [stuck, setStuck] = useState(false)
  useEffect(() => {
    const on = () => setStuck(window.scrollY > 56)
    on()
    window.addEventListener('scroll', on, { passive: true })
    return () => window.removeEventListener('scroll', on)
  }, [])

  const entries: Found[] = [
    ...PAGES.filter((p) => !p.hidden).map((p) => ({
      id: `d-${p.slug || 'home'}`,
      label: p.label,
      hint: p.group,
      icon: ICONS[p.icon],
      words: DOC_KEYWORDS[p.slug as DocSlug]?.join(' '),
      run: () => {
        track('docs-search-open', { slug: p.slug || 'overview' })
        if (p.server) window.location.assign(`${home}/${p.slug}`)
        else navigate(`${home}/${p.slug}`)
      },
    })),
    ...SITE_NAV.docs.map((p) => ({ id: `pd-${p.id}`, label: `${p.name} docs`, hint: p.href.replace(/^https:\/\/|\/$/g, ''), mark: p.mark, run: () => void window.open(p.href, '_blank', 'noopener,noreferrer') })),
    ...productEntries(),
  ]
  const tab = (slug: string, label: string, I: LucideIcon) => (
    <a href={`${home}/${slug}`} className={current === slug ? 'gls-on' : ''} aria-current={current === slug ? 'page' : undefined}>
      <I className="gls-i" aria-hidden />
      <span>{label}</span>
    </a>
  )

  return (
    <DocsBase.Provider value={home || '/'}>
      <ScrollRestoration />
      <a href="#docs-main" className="absolute top-2 left-2 z-50 inline-flex min-h-11 -translate-y-20 items-center rounded-sm bg-gold px-3 text-[14px] font-semibold text-bg focus:translate-y-0">
        Skip to content
      </a>
      <div className="gls-app" data-testid="docs-shell">
        <aside aria-label="Docs menu" className="gls-side print:hidden">
          <a className="gls-brand" href={`${SITE}/`} {...newTab} aria-label="Gully Labs home">
            <KitLogo part="mark" width={29} height={28} />
          </a>
          <div className="gls-surface">Docs</div>
          <button type="button" className="gls-search" onClick={() => setFinding(true)} aria-label="Search" title="Search (Ctrl K)" data-testid="search-button">
            <Search className="gls-i" aria-hidden />
            <span>Search</span>
            <kbd className="gls-kbd">Ctrl K</kbd>
          </button>
          {!narrow && <DocsMenu base={home} current={current} prefix="dg" />}
          <div className="gls-side-foot">
            <HelpNav />
            <div className="gls-tgl">
              <ThemeSeg />
            </div>
          </div>
        </aside>

        <div className="gls-main">
          <header className={`gls-top print:hidden ${stuck ? 'gls-stuck' : ''}`}>
            <a className="gls-phone-only gls-brand-sm min-h-11" href={`${home}/`} aria-label="Docs home">
              <KitLogo part="mark" width={25} height={24} />
              <b>Docs</b>
            </a>
            <nav aria-label="Breadcrumb" className="gls-crumb gls-desk-only">
              <b className="gls-tool">Docs</b>
              <ChevronRight className="gls-i gls-s16" aria-hidden />
              <span aria-current="page">{page?.label ?? 'Not found'}</span>
            </nav>
            <span className="gls-sp" />
            <button type="button" className="gls-btn gls-icon gls-ghost gls-phone-only" onClick={() => setFinding(true)} aria-label="Search">
              <Search className="gls-i" aria-hidden />
            </button>
            <a className="gls-btn gls-primary gls-desk-only" href="https://app.gullylabs.xyz/" {...newTab}>
              <ArrowUpRight className="gls-i gls-s16" aria-hidden />
              Open app
            </a>
          </header>
          <main id="docs-main" className="gls-page hub-docs">
            <Outlet />
            <GullySpot unit="text" scope="docs" />
          </main>
          <DocsFooter />
        </div>

        {narrow && (
          <nav className="gls-ptabs print:hidden" aria-label="Docs sections" data-testid="tab-bar">
            {tab('', 'Start', Rocket)}
            {tab('ui-kit', 'UI kit', Boxes)}
            <a href="https://status.gullylabs.xyz/" {...newTab}>
              <Activity className="gls-i" aria-hidden />
              <span>Status</span>
            </a>
            <button type="button" onClick={() => setSheet(true)} aria-haspopup="dialog" aria-expanded={sheet} className={current && current !== 'ui-kit' ? 'gls-on' : ''} data-testid="tab-more">
              <MenuIcon className="gls-i" aria-hidden />
              <span>More</span>
            </button>
          </nav>
        )}
        <div className={`pointer-events-none fixed right-5 z-40 max-[600px]:right-4 print:hidden ${narrow ? 'bottom-[calc(92px+env(safe-area-inset-bottom))]' : 'bottom-5'}`}>
          <AskLauncher variant="floating" />
        </div>
        {finding && <Finder entries={entries} onClose={() => setFinding(false)} onSearch={(q, results) => track('docs-search', { q, results })} />}
        <Sheet open={sheet} onClose={() => setSheet(false)}>
          <DocsMenu base={home} current={current} prefix="ds" onPick={() => setSheet(false)} />
          <div className="mt-2">
            <HelpNav />
          </div>
          <div className="mt-4 flex justify-center">
            <ThemeSeg words />
          </div>
        </Sheet>
      </div>
    </DocsBase.Provider>
  )
}

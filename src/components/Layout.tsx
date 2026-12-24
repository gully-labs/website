import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { Outlet, useLocation, useNavigationType, useSearchParams } from 'react-router'
import type { ServiceType } from '../content/services'
import { ContactContext } from './ContactContext'
import { emptyForm, type ContactForm } from './contactForm'
import { ConsoleFooter, ConsoleHeader } from '../console/Chrome'
import { HmFooter, HmHeader } from '../holdermaps/HmChrome'
import { isAppHost, isHolderMapsHost, isSecurityHost } from '../site-host'
import { LiveProvider } from '../console/live'
import { ConsoleToasts } from '../console/ui'
import '../console/console.css'
import { scrollBehavior } from './LayoutNav'
import { BackToTop } from './LayoutScroll'
import { AskLauncher } from './ask/AskLauncher'
import { PwaCards } from './pwa/PwaCards'
import { FollowBar } from './FollowBar'
import { SiteTape } from './SiteTape'
import { scrollToAnchorWhenReady } from '../lib/anchors'
import { prefetchPath } from '../pages/routeChunks'

// The contact modal (and the animation library it uses) loads the first time it is opened, so the
// landing never downloads it.
const ContactModal = lazy(() => import('./ContactModal').then((m) => ({ default: m.ContactModal })))

/** Scrolls to the top on page change, or to #hash (src/lib/anchors.ts: just under the sticky header, held
    there while the layout settles): smoothly, unless the visitor asked for reduced motion. */
function useScrollOnNavigate() {
  const location = useLocation()
  const navType = useNavigationType()

  useEffect(() => {
    if (navType === 'POP' && !location.hash) return
    const id = location.hash.slice(1)
    let stop = () => {}
    const timer = setTimeout(() => {
      if (id) stop = scrollToAnchorWhenReady(id, scrollBehavior())
      else window.scrollTo({ top: 0, behavior: 'instant' })
    }, 20)
    return () => {
      clearTimeout(timer)
      stop()
    }
  }, [location.key, location.hash, navType])
}

/** Starts loading a page's chunk as soon as a visitor shows intent: pointer over, focus on, or a touch
    on any same-site link. By the click the chunk is usually cached, so the route skeleton barely shows. */
function usePrefetchOnIntent() {
  useEffect(() => {
    const onIntent = (e: Event) => {
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
      if (!a || a.target === '_blank') return
      const url = new URL(a.href, window.location.href)
      if (url.origin === window.location.origin) prefetchPath(url.pathname)
    }
    document.addEventListener('pointerover', onIntent, { passive: true })
    document.addEventListener('focusin', onIntent)
    document.addEventListener('touchstart', onIntent, { passive: true })
    return () => {
      document.removeEventListener('pointerover', onIntent)
      document.removeEventListener('focusin', onIntent)
      document.removeEventListener('touchstart', onIntent)
    }
  }, [])
}

export function Layout() {
  const { pathname } = useLocation()
  const [searchParams, setSearchParams] = useSearchParams()
  useScrollOnNavigate()
  usePrefetchOnIntent()

  // The modal can also be opened with ?contact=1.
  const [open, setOpen] = useState(() => searchParams.get('contact') === '1')
  // Mounted from the first open onwards, so its close animation can still play.
  const [everOpened, setEverOpened] = useState(open)
  const [form, setForm] = useState<ContactForm>(emptyForm)
  const [sent, setSent] = useState(false)

  const openContact = useCallback(
    (preselect?: ServiceType) => {
      if (sent) setForm(emptyForm)
      if (preselect) setForm((f) => ({ ...(sent ? emptyForm : f), types: [preselect] }))
      setSent(false)
      setEverOpened(true)
      setOpen(true)
    },
    [sent],
  )

  const closeContact = useCallback(() => {
    setOpen(false)
    if (searchParams.has('contact')) {
      searchParams.delete('contact')
      setSearchParams(searchParams, { replace: true })
    }
  }, [searchParams, setSearchParams])

  const api = useMemo(() => ({ openContact }), [openContact])
  const hm = isHolderMapsHost()
  // gullylabs.xyz only: the app (its /create-chain sits in this layout) and gullysecurity.xyz are their own surfaces.
  const tape = !hm && !isAppHost() && !isSecurityHost()

  return (
    <ContactContext.Provider value={api}>
      <LiveProvider>
        {/* holdermaps.xyz wears the HolderMaps kit: its own header, footer and colours (src/holdermaps). */}
        <div className={`lc ${hm ? 'hm ' : ''}min-h-screen overflow-x-clip bg-bg font-sans text-ink [container-type:inline-size]`}>
          <a
            href="#main"
            className="sr-only z-60 rounded-btn bg-gold px-4 py-2 text-bg focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
          >
            Skip to content
          </a>
          <FollowBar />
          {hm ? <HmHeader /> : <ConsoleHeader />}
          {tape && <SiteTape />}
          {/* min-h-screen: the footer starts below the first screen, so a page that draws its content late never moves a
              footer that was in view (CLS, 2026-12-06). */}
          <main id="main" key={pathname} tabIndex={-1} className="min-h-screen animate-[gl-fade_.25s_ease-out_both] outline-none">
            <Outlet />
          </main>
          {hm ? (
            <HmFooter />
          ) : (
            <div className="lcp">
              <ConsoleFooter />
            </div>
          )}
          <ConsoleToasts />
          {/* The bottom-right dock: Back to top, then Ask Zayden (also a row of the Ctrl K search), with the install card above them.
              Sticky, not fixed (owner, 2026-12-08: it covered the footer's links): it rides 16 px above the bottom of
              the window and, at the end of the page, comes to rest in the free right end of the footer's last line
              (the -60 px margin: 44 px of buttons + the footer's 16 px of padding; .lcp footer .fend keeps that space
              clear). HolderMaps' footer keeps no such space, so there the dock rests in its own row under the footer.
              On /ask the chat is the page, so only the search row stays. */}
          <div className={`pointer-events-none sticky bottom-4 z-40 mr-5 mb-4 ml-auto flex h-11 w-fit items-center gap-2 max-[600px]:mr-4 print:hidden ${hm ? 'mt-4' : '-mt-[60px]'}`} data-testid="corner-dock">
            <PwaCards kind="site" docked />
            <BackToTop />
            <AskLauncher variant="floating" hideButton={pathname === '/ask' || pathname === '/'} />
          </div>
          {everOpened && (
            <Suspense fallback={null}>
              <ContactModal open={open} onClose={closeContact} form={form} setForm={setForm} sent={sent} setSent={setSent} />
            </Suspense>
          )}
        </div>
      </LiveProvider>
    </ContactContext.Provider>
  )
}

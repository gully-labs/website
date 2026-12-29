import { AlertTriangle, Loader2, LogIn, Wallet } from 'lucide-react'
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { SITE_URL } from '../../site-host'
import { api, ROLE_REFUSED, SESSION_ENDED, type Account, type Me, type WorkspaceRef } from './api'
import { ExtLink } from './ExtLink'
import { toastError, toastInfo, toastSuccess } from '../../components/ui/toast'
import { Dashboard } from './Dashboard'
import { InviteLanding } from './Invite'
import { APP_DESCRIPTION, APP_TITLE, inviteTokenFromHash, PortalContext, restoreFocusSoon, type Portal } from './portal'
import { pillGold, pillLine } from './styles'
import { Frame, type NavItem } from './AppShell'
import { settingsSectionFor, SIDEBAR, TAB_BAR_IDS, type SidebarTab } from './services/nav'
import { ensureHubKit } from './hubKit'
import './hub.css'
import { GullyIdButton, OridenCreateButton, gullyIdAccessToken, gullyIdRedirectToken, isGullyIdReturn } from './gullyId'
import { PublicOverview } from './PublicOverview'
import { Mark3d } from './kit'

/* The Gully Labs App, the app dashboard (app.gullylabs.xyz; /app and /developers on localhost). Signed out: the public
   Overview (PublicOverview.tsx: live status and charts of the services Gully Labs runs, no account data; owner
   2026-11-09, public by default) beside one sign-in card with "Sign in with Oriden" and "Connect wallet". Wallet sign-in is Sign-In with Ethereum: the
   wallet signs a message (no transaction, no gas) and the server sets an HttpOnly session cookie. Oriden signs in
   on gullyid.xyz in a popup and the account is the Oriden's wallet (gullyId.ts, server/gully-id.mjs). The wallet libraries
   load only when that button is pressed; the signed-in dashboard itself never needs them. */

ensureHubKit()

/** Signed out, the sidebar lists the same ten pages; picking one asks to sign in and opens it after. */
const PUBLIC_ITEMS: NavItem<SidebarTab>[] = SIDEBAR.map((s) => ({ id: s.id, label: s.label, icon: s.icon }))

const loadWallet = () => import('./WalletSignIn')
const WalletSignIn = lazy(loadWallet)

type Session = { state: 'loading' } | { state: 'out'; gullyId?: boolean } | { state: 'blocked'; message: string } | { state: 'error'; message: string } | { state: 'in'; account: Account; me: Me | null }

/** The workspace's account (/account) and who is signed in (/me, portal v2) together. */
async function readSession(): Promise<Session> {
  // Signed out: stop here, so /account and /me never answer 401 into the console.
  const probe = await api<{ signedIn: boolean; gullyId?: { enabled: boolean } }>('/api/developer/session')
  // GULLY_ID_SIGNIN=off on the server hides the Oriden option (the flag is in the session probe).
  if (probe.ok && !probe.data.signedIn) return { state: 'out', gullyId: probe.data.gullyId?.enabled !== false }
  return Promise.all([api<Account>('/api/developer/account'), api<Me>('/api/developer/me')]).then(([r, m]) => {
    if (r.ok) return { state: 'in', account: r.data, me: m.ok ? m.data : null }
    if (r.status === 401) return { state: 'out' }
    if (r.status === 403) return { state: 'blocked', message: r.error }
    return { state: 'error', message: r.error }
  })
}

/** Where the person was going (the page's query and hash) while Oriden signs them in on its own page: a blocked popup makes
    that a full redirect, which comes back without the hash, and "Connect Telegram" would open the Overview instead. */
const AFTER_SIGN_IN = 'gully:after-sign-in'
function keepPlace(on: boolean) {
  try {
    if (on) sessionStorage.setItem(AFTER_SIGN_IN, window.location.search + window.location.hash)
    else sessionStorage.removeItem(AFTER_SIGN_IN)
  } catch {
    /* private mode: they land on the Overview */
  }
}
function returnToPlace() {
  try {
    const to = sessionStorage.getItem(AFTER_SIGN_IN)
    if (to && /^(\?[^#]*)?(#.*)?$/.test(to)) history.replaceState(null, '', window.location.pathname + to)
  } catch {
    /* private mode */
  }
  keepPlace(false)
}

/** The sign-in card: Oriden first, a wallet under it. It sits beside the public Overview (SignedOutHome). */
function SignedOut({ connect, busy, gully, gullyBusy, gullyOn = true }: { connect: () => void; busy: boolean; gully: (create?: boolean) => void; gullyBusy: boolean; gullyOn?: boolean }) {
  const link = 'text-muted underline underline-offset-2 hover:text-gold'
  // "Create account" on gullylabs.xyz opens ?new=1, "Sign in" opens ?signin=1 (server/data/home-menu.json account).
  // The first opens Oriden's create step, the second its sign-in page.
  const [isNew, setIsNew] = useState(() => new URLSearchParams(window.location.search).has('new'))
  // The bot, the docs and "Alert me" links open #telegram or #alerts: say what comes after signing in.
  const [toTelegram] = useState(() => settingsSectionFor(window.location.hash) === 'telegram' || window.location.hash === '#settings/telegram')
  return (
    <section className="flex justify-center" data-testid="signed-out" aria-label={isNew ? 'Create account' : 'Sign in'}>
      <div className="gls-pane flex w-full flex-col items-center gap-3 p-6">
        <Mark3d />
        <h2 className="m-0 text-[22px] leading-[1.2] font-semibold tracking-[-0.02em] text-ink">{isNew ? 'Create your account' : 'Sign in'}</h2>
        {toTelegram && (
          <p className="m-0 text-center text-[14px] leading-[1.45] text-muted" data-testid="signin-why">
            Then you connect Telegram: one link, one press on Start.
          </p>
        )}
        {isNew && !toTelegram && (
          <p className="m-0 text-center text-[14px] leading-[1.45] text-muted" data-testid="signup-how">
            Free. Oriden opens on “Create your account”, then you land back here signed in.
          </p>
        )}
        {gullyOn &&
          (isNew ? (
            <OridenCreateButton onClick={() => gully(true)} busy={gullyBusy} disabled={busy} className={`${pillGold} min-h-12 w-full text-[15px] disabled:opacity-70`} />
          ) : (
            <GullyIdButton onClick={() => gully()} busy={gullyBusy} disabled={busy} />
          ))}
        {gullyOn && gullyBusy && (
          <p className="m-0 text-center text-[12px] text-faint" role="status">
            Waiting for Oriden…
          </p>
        )}
        <button type="button" onClick={connect} disabled={busy} data-focus-fallback data-testid="connect-wallet" className={`${gullyOn ? pillLine : pillGold} min-h-11 w-full text-[15px] disabled:opacity-70`}>
          {busy ? <Loader2 size={18} className="animate-spin" aria-hidden /> : <Wallet size={18} aria-hidden />}
          {busy ? 'Opening wallets…' : 'Connect wallet'}
        </button>
        <button type="button" className={`${link} min-h-11 cursor-pointer border-0 bg-transparent px-2 text-[14px]`} data-testid="signin-switch" onClick={() => setIsNew(!isNew)}>
          {isNew ? 'Have an account? Sign in' : 'New here? Create account'}
        </button>
        <p className="m-0 text-center text-[12px] leading-[1.4] text-faint" data-testid="signin-terms">
          By continuing you agree to the{' '}
          <ExtLink href={`${SITE_URL}/terms`} arrow={false} className={link}>
            Terms
          </ExtLink>{' '}
          and{' '}
          <ExtLink href={`${SITE_URL}/privacy`} arrow={false} className={link}>
            Privacy Policy
          </ExtLink>
          .
        </p>
      </div>
    </section>
  )
}

export function DevelopersPage() {
  // The kit's class belongs to this app only: another page of this bundle (/create-chain) wears the site's own look.
  useLayoutEffect(() => {
    ensureHubKit()
    return () => document.documentElement.classList.remove('gl-hub')
  }, [])
  const [session, setSession] = useState<Session>({ state: 'loading' })
  const [wallet, setWallet] = useState({ mounted: false, trigger: 0, signedOut: 0 })
  const [busy, setBusy] = useState(false)
  // Busy from the first render when this load is Oriden's redirect back (finished in the effect below).
  const [gullyBusy, setGullyBusy] = useState(() => isGullyIdReturn(window.location.search))
  const [error, setError] = useState<string | null>(null)

  // Sign-in errors are toasts: the card stays the same size.
  useEffect(() => {
    if (error) toastError('Could not sign in', { detail: error, id: 'sign-in' })
  }, [error])
  const loadAccount = useCallback(() => readSession().then(setSession), [])
  const [invite, setInvite] = useState(inviteTokenFromHash)
  useEffect(() => {
    const on = () => setInvite(inviteTokenFromHash())
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  // A write refused for the role (403 forbidden-role): one toast, whichever tab asked.
  useEffect(() => {
    const refused = (e: Event) => toastError("Your role can't do that", { detail: (e as CustomEvent<string>).detail, id: 'forbidden-role' })
    window.addEventListener(ROLE_REFUSED, refused)
    return () => window.removeEventListener(ROLE_REFUSED, refused)
  }, [])
  // A signed-in request answered 401 (the session ended elsewhere): show the sign-in screen, once.
  useEffect(() => {
    const ended = () =>
      setSession((s) => {
        if (s.state !== 'in') return s
        toastInfo('Your session ended', { detail: 'Sign in again with your wallet to continue.', id: 'session-ended' })
        return { state: 'out' }
      })
    window.addEventListener(SESSION_ENDED, ended)
    return () => window.removeEventListener(SESSION_ENDED, ended)
  }, [])
  useEffect(() => {
    readSession().then(setSession)
  }, [])

  // Sign in with Oriden: the token from gullyid.xyz is exchanged once for our own session cookie.
  const gullyExchange = useCallback(
    async (token: string) => {
      const r = await api<{ address: string }>('/api/developer/gully', { method: 'POST', body: { accessToken: token } })
      if (!r.ok) return setError(r.error)
      setError(null)
      await loadAccount()
      restoreFocusSoon()
    },
    [loadAccount],
  )
  const gully = async (create = false) => {
    setError(null)
    setGullyBusy(true)
    keepPlace(true)
    try {
      await gullyExchange(await gullyIdAccessToken(create))
      keepPlace(false)
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'Oriden sign-in failed. Try again.')
    } finally {
      setGullyBusy(false)
    }
  }
  // A blocked popup makes the SDK fall back to a full-page redirect: finish it when Oriden sends the browser back.
  useEffect(() => {
    if (!isGullyIdReturn(window.location.search)) return
    gullyIdRedirectToken()
      .then((t) => {
        returnToPlace()
        return t ? gullyExchange(t) : undefined
      })
      .catch((e) => setError(e instanceof Error && e.message ? e.message : 'Oriden sign-in failed. Try again.'))
      .finally(() => setGullyBusy(false))
  }, [gullyExchange])

  const connect = () => {
    setError(null)
    setBusy(true)
    loadWallet().then(
      () => setWallet((w) => ({ ...w, mounted: true, trigger: w.trigger + 1 })),
      () => {
        setBusy(false)
        setError('The wallet module could not be loaded. Check your connection and try again.')
      },
    )
  }
  // The modal opens once the chunk has mounted; the button stops spinning shortly after.
  useEffect(() => {
    if (!wallet.trigger) return
    const id = setTimeout(() => setBusy(false), 400)
    return () => clearTimeout(id)
  }, [wallet.trigger])

  // The app's title and description (signed in, the Dashboard names the page in the title instead).
  useEffect(() => {
    if (session.state !== 'in') document.title = APP_TITLE
    document.querySelector<HTMLMetaElement>('meta[name="description"]')?.setAttribute('content', APP_DESCRIPTION)
  }, [session.state])

  const me = session.state === 'in' ? session.me : null
  // Without /me the role is unknown and every write stays disabled: ask again with backoff (5 s, 10 s … 60 s).
  const signedIn = session.state === 'in'
  useEffect(() => {
    if (!signedIn || me) return
    let alive = true
    let wait = 5_000
    let t = 0
    const again = () => {
      t = window.setTimeout(async () => {
        const r = await api<Me>('/api/developer/me')
        if (!alive) return
        if (r.ok) setSession((s) => (s.state === 'in' ? { ...s, me: r.data } : s))
        else {
          wait = Math.min(wait * 2, 60_000)
          again()
        }
      }, wait)
    }
    again()
    return () => {
      alive = false
      clearTimeout(t)
    }
  }, [signedIn, me])
  const portal: Portal = useMemo(
    () => ({
      me,
      user: me?.address ?? (session.state === 'in' ? session.account.address : ''),
      role: me?.active.role ?? 'viewer',
      roleKnown: !!me,
      reloadMe: () =>
        api<Me>('/api/developer/me').then((r) => {
          if (r.ok) setSession((s) => (s.state === 'in' ? { ...s, me: r.data } : s))
        }),
      refreshAll: () => readSession().then(setSession),
      switchTo: async (id: string) => {
        const r = await api<{ active: WorkspaceRef }>('/api/developer/workspace/switch', { method: 'POST', body: { id } })
        if (!r.ok) {
          toastError('Could not switch workspace', { detail: r.error })
          return false
        }
        await readSession().then(setSession)
        toastSuccess(`Switched to ${r.data.active.name}`, { detail: `You are ${r.data.active.role} here.`, id: 'workspace-switch' })
        return true
      },
    }),
    [me, session],
  )

  const signOut = async () => {
    await api('/api/developer/logout', { method: 'POST' })
    setWallet((w) => ({ ...w, signedOut: w.signedOut + 1 }))
    setSession({ state: 'out' })
    // The wallet menu that started this is gone: focus lands on Connect wallet.
    restoreFocusSoon()
  }

  // Signed out: a page that needs an account asks to sign in, and is the page that opens after (its hash is kept).
  const card = useRef<HTMLDivElement>(null)
  const askSignIn = (t: SidebarTab | null) => {
    if (t) history.replaceState(null, '', t === 'overview' ? window.location.pathname + window.location.search : `#${t}`)
    if (t === 'overview') return window.scrollTo({ top: 0, behavior: 'smooth' })
    const n = card.current
    if (!n) return
    n.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
    const pane = n.querySelector('.gls-pane')
    pane?.classList.remove('gls-lit')
    void n.offsetWidth
    pane?.classList.add('gls-lit')
    n.querySelector<HTMLElement>('button')?.focus({ preventScroll: true })
    if (t) toastInfo(`Sign in to open ${SIDEBAR.find((x) => x.id === t)?.label ?? 'this page'}`, { detail: 'It opens as soon as you are in.', id: 'sign-in-first' })
  }

  return (
    <div className="contents">
      {session.state !== 'in' && (
        <Frame
          items={PUBLIC_ITEMS}
          current={session.state === 'out' && !invite ? 'overview' : null}
          go={askSignIn}
          tabs={TAB_BAR_IDS}
          crumb="Overview"
          right={
            session.state === 'out' && !invite ? (
              <button type="button" className="gls-btn gls-primary" onClick={() => askSignIn(null)} data-testid="header-sign-in">
                <LogIn className="gls-i gls-s16" aria-hidden /> Sign in
              </button>
            ) : null
          }
        >
          {session.state === 'loading' && (
            <main className="gls-page min-h-[60vh] flex-1 place-content-center">
              <span className="inline-flex items-center gap-2 text-[13px] text-faint" role="status">
                <Loader2 size={16} className="animate-spin" aria-hidden /> Checking your session
              </span>
            </main>
          )}
          {session.state === 'out' &&
            (invite ? (
              <main className="gls-page min-h-[60vh] flex-1 place-content-center">
                <InviteLanding token={invite} signedIn={false} connect={connect} connecting={busy} onDone={() => setInvite(null)} />
              </main>
            ) : (
              <main className="gls-page w-full max-w-[1480px] flex-1 grid-cols-[minmax(0,1fr)] min-[1000px]:grid-cols-[minmax(0,1fr)_340px]" data-testid="signed-out-home" aria-label="Gully Labs developer hub, signed out">
                <PublicOverview />
                <div ref={card} className="order-first min-[1000px]:order-last min-[1000px]:sticky min-[1000px]:top-16 min-[1000px]:self-start">
                  <SignedOut connect={connect} busy={busy} gully={gully} gullyBusy={gullyBusy} gullyOn={session.gullyId !== false} />
                </div>
              </main>
            ))}
          {(session.state === 'error' || session.state === 'blocked') && (
            <main className="gls-page min-h-[60vh] flex-1 place-content-center">
              <div className="gls-pane flex max-w-[560px] flex-col items-start gap-4 p-6">
                <p className="m-0 flex items-start gap-3 text-[15px] leading-[1.55] text-error" role="alert">
                  <AlertTriangle size={20} className="mt-[3px] shrink-0" aria-hidden />
                  {session.state === 'blocked' ? session.message : `The dashboard could not be loaded: ${session.message}`}
                </p>
                {session.state === 'error' && (
                  <button type="button" onClick={loadAccount} className={pillGold}>
                    Try again
                  </button>
                )}
                {session.state === 'blocked' && (
                  <button type="button" onClick={signOut} className={pillLine}>
                    Sign out
                  </button>
                )}
              </div>
            </main>
          )}
        </Frame>
      )}
      {session.state === 'in' && (
        <PortalContext.Provider value={portal}>
          <Dashboard account={session.account} reload={loadAccount} onSignOut={signOut} />
        </PortalContext.Provider>
      )}

      {wallet.mounted && (
        <Suspense fallback={null}>
          <WalletSignIn
            trigger={wallet.trigger}
            signedOut={wallet.signedOut}
            onSignedIn={() => {
              setError(null)
              loadAccount().then(() => restoreFocusSoon())
            }}
            onClose={() => {
              // The wallet modal was dismissed: focus goes back to Connect wallet (P1-7).
              setBusy(false)
              restoreFocusSoon()
            }}
            onError={setError}
          />
        </Suspense>
      )}
    </div>
  )
}

import { createElement, type ReactElement } from 'react'
import { PRODUCT_BRANDS } from '../../data/productBrands'

/* Sign in with Oriden on the Gully Labs App, next to Connect wallet. The Oriden SDK (https://gullyid.xyz/sdk/v1.js,
   latest 1.x; /sdk.js while gully-id #50 is not live) loads only when the button is pressed; it runs the sign-in in a popup on gullyid.xyz (client gully-labs,
   gully-ops gully/gully-id/clients.json) and we post ONLY its access token to /api/developer/gully, which signs the
   browser in as the Oriden's main wallet (server/gully-id.mjs).
   Written without JSX so scripts/test-gully-id.mjs can render the button under plain Node. */

/** Protocol address: the issuer and the SDK host stay on gullyid.xyz (tokens name it). Links for people use ORIDEN_URL. */
export const GULLY_ID_URL = 'https://gullyid.xyz'
export const ORIDEN_URL = 'https://oriden.xyz'
export const GULLY_ID_CLIENT_ID = 'gully-labs'
/** SDK channel (gully-id spec: /sdk/v1.js), then the legacy URL. */
export const GULLY_ID_SDK_PATHS = ['/sdk/v1.js', '/sdk.js']
/** Create account: the first version with signIn({ create: true }) (gully-id #350). Where it is not served yet the paths
    above load, which open the sign-in page: it has the create button too. */
export const GULLY_ID_CREATE_SDK_PATHS = ['/sdk/v1.17.0.js', ...GULLY_ID_SDK_PATHS]
/** The official buttons, byte-identical to the Oriden kit: white on the dark theme, purple on the light one. `?v=` = the
    file's hash, so a new kit is seen at once. */
export const GULLY_ID_BUTTON_SRC = { dark: '/brand/oriden/sign-in-with-oriden-light-m.svg?v=5f133615fff4', light: '/brand/oriden/sign-in-with-oriden-dark-m.svg?v=78ad706d206f' }

type GullyClient = {
  signIn(o?: { mode?: 'popup' | 'redirect' | 'passkey'; create?: boolean }): Promise<{ accessToken: string }>
  handleRedirect(): Promise<{ accessToken: string } | null>
}
type GullySdk = { init(o: { clientId: string; issuer?: string }): GullyClient; version?: string }

const clients: { signIn?: Promise<GullyClient>; create?: Promise<GullyClient> } = {}

/** signIn({ create: true }) came with 1.17.0. */
export const hasCreate = (version = '') => Number(version.split('.')[0]) > 1 || Number(version.split('.')[1]) >= 17

function gullyClient(create = false): Promise<GullyClient> {
  const kind = create ? 'create' : 'signIn'
  const known = clients[kind]
  if (known) return known
  const made = new Promise<GullyClient>((resolve, reject) => {
    const w = window as unknown as { GullyID?: GullySdk }
    const ready = () => (w.GullyID ? resolve(w.GullyID.init({ clientId: GULLY_ID_CLIENT_ID, issuer: GULLY_ID_URL })) : reject(new Error('Oriden did not load. Try again.')))
    // Someone pressed Sign in first, then Create account: the older SDK on the page does not know `create`, so it makes room.
    if (create && w.GullyID && !hasCreate(w.GullyID.version)) delete w.GullyID
    if (w.GullyID) return ready()
    // The stable 1.x channel first, then the legacy /sdk.js (1.2.0).
    const load = (paths: string[]) => {
      const s = document.createElement('script')
      s.src = `${GULLY_ID_URL}${paths[0]}`
      s.async = true
      s.onload = ready
      s.onerror = () => (paths.length > 1 ? load(paths.slice(1)) : reject(new Error('Oriden is unreachable right now. Try again, or connect a wallet.')))
      document.head.appendChild(s)
    }
    load(create ? GULLY_ID_CREATE_SDK_PATHS : GULLY_ID_SDK_PATHS)
  }).catch((e) => {
    delete clients[kind]
    throw e
  })
  clients[kind] = made
  return made
}

/** Popup sign-in on gullyid.xyz; resolves the access token (only this goes to our server). `create` opens Oriden on its
    "Create your account" step instead of the sign-in page. */
export async function gullyIdAccessToken(create = false): Promise<string> {
  const c = await gullyClient(create)
  const s = await c.signIn(create ? { mode: 'popup', create: true } : { mode: 'popup' })
  if (!s?.accessToken) throw new Error('Oriden sign-in was cancelled.')
  return s.accessToken
}

/** True when this page load is Oriden's redirect back (the SDK falls back to redirect mode when a popup is blocked). */
export const isGullyIdReturn = (search: string) => /[?&]code=/.test(search) && /[?&]state=/.test(search)

/** Finishes a redirect-mode sign-in (no-op without one); resolves the access token or null. */
export async function gullyIdRedirectToken(): Promise<string | null> {
  const c = await gullyClient()
  const s = await c.handleRedirect()
  return s?.accessToken ?? null
}

/** The official "Sign in with Oriden" button (kit SVG, label inside the image; dark variant on the dark app). */
export function GullyIdButton({ onClick, busy = false, disabled = false }: { onClick: () => void; busy?: boolean; disabled?: boolean }): ReactElement {
  return createElement(
    'button',
    {
      type: 'button',
      onClick,
      disabled: busy || disabled,
      'aria-label': 'Sign in with Oriden',
      'aria-busy': busy || undefined,
      'data-testid': 'gully-id-signin',
      className: 'inline-flex min-h-12 w-full cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 transition-opacity focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#00F7FC] disabled:cursor-default',
      style: busy ? { opacity: 0.6 } : undefined,
    },
    ...(['dark', 'light'] as const).map((t) => createElement('img', { key: t, src: GULLY_ID_BUTTON_SRC[t], width: 216, height: 56, alt: 'Sign in with Oriden', draggable: false, className: `gl-on-${t} block h-14 w-auto` })),
  )
}

/** "Create account": the app's own main button with the official Oriden mark. The kit has no "create" button, and its
    "Sign in with Oriden" one would say the wrong thing here. */
export function OridenCreateButton({ onClick, busy = false, disabled = false, className = '' }: { onClick: () => void; busy?: boolean; disabled?: boolean; className?: string }): ReactElement {
  return createElement(
    'button',
    { type: 'button', onClick, disabled: busy || disabled, 'aria-busy': busy || undefined, 'data-testid': 'oriden-create', className },
    createElement('img', { src: PRODUCT_BRANDS.id.icon.src, width: 20, height: 20, alt: '', draggable: false }),
    'Create account with Oriden',
  )
}

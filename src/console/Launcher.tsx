/* The compact launcher (compact refresh, 2026-10-26), shared by the landing, /products and the Gully Labs App:
   - LaunchGrid: one small card per Gully product (icon, one line, live status dot, opens the product in a new tab);
   - HubBoard:   the live board in one card (Gully Chain head, surfaces up, Gully Quests, status page, the networks
                 Gully Pay settles on and Railhaus serves), every figure from GET /api/hub or the chain RPC;
   - WhatsNew:   what shipped since the hub update, each row with its live state where the hub checks it.
   A state is read from /api/hub (server/hub.mjs). "coming" is a surface still being set up that has not answered
   200 yet; nothing is shown as up that was not checked, and no figure is typed in. */
import { TZ } from '../lib/time'
import type { ComponentType, ReactNode } from 'react'
import { Activity, ArrowUpRight, Bot, CircleDollarSign, Gamepad2, HardDrive, Rocket, ScanSearch, Server, ShieldCheck, Vault, type LucideProps } from 'lucide-react'
import './console.css'
import { C, fmtInt } from './charts'
import { hubState, LiveProvider, useLive, type HubBody } from './live'
import { Count, ic, Spark } from './ui'

type Icon = ComponentType<LucideProps>
type State = 'up' | 'down' | 'coming' | 'reading'

export interface LaunchItem {
  key: string
  name: string
  url: string
  icon: Icon
  line: string
  /** The /api/hub surfaces that make up its state: up when one answers, coming when all are still being set up. */
  hub: string[]
}

/** Every Gully product, one card each, in the order a newcomer meets them. */
export const LAUNCH: LaunchItem[] = [
  { key: 'street', name: 'kre8.fun', url: 'https://kre8.fun', icon: Rocket, line: 'The creator app. Coming soon.', hub: ['street'] },
  { key: 'safe', name: 'Gully Multisig', url: 'https://gullymultisig.xyz', icon: Vault, line: 'Multisig wallets on Anubis and Kinetiq Elysium.', hub: ['safe'] },
  { key: 'pay', name: 'Gully Pay', url: 'https://tendrahq.xyz', icon: CircleDollarSign, line: 'Open sign-up, hosted checkout, x402 on five chains.', hub: ['pay', 'x402'] },
  { key: 'rpc', name: 'Railhaus', url: 'https://railhaus.xyz', icon: Server, line: 'One key for every network.', hub: ['rpc-site', 'rpc-gateway'] },
  { key: 'holders', name: 'HolderMaps', url: 'https://holdermaps.xyz', icon: ScanSearch, line: 'Who holds a token: bubble maps and deep checks.', hub: ['holders'] },
  { key: 'security', name: 'Gully Security', url: 'https://gullysecurity.xyz', icon: ShieldCheck, line: 'AI contract scans, monitors and reports.', hub: ['security'] },
  { key: 'ai', name: 'Zayden', url: 'https://askzayden.xyz', icon: Bot, line: 'Answers from public docs, with sources.', hub: ['gullyai'] },
  { key: 'studio', name: 'ICEKUT', url: 'https://icekut.xyz', icon: Gamepad2, line: 'Film, music and games from one studio. Coming soon.', hub: ['studio'] },
  { key: 'ipfs', name: 'Gully IPFS', url: 'https://docs.gullylabs.xyz/ipfs', icon: HardDrive, line: 'Token art, metadata and .gully sites, pinned for good.', hub: ['ipfs'] },
  { key: 'status', name: 'Status', url: 'https://status.gullylabs.xyz', icon: Activity, line: 'Every Gully service, checked each minute.', hub: ['status'] },
]

/** The combined state of some hub surfaces. */
export function stateOf(hub: HubBody | null, keys: string[]): State {
  if (!hub) return 'reading'
  const st = keys.map((k) => hubState(hub.services.find((s) => s.key === k)))
  if (st.includes('up')) return 'up'
  if (st.every((s) => s === 'coming')) return 'coming'
  if (st.every((s) => s === 'reading')) return 'reading'
  return st.includes('down') ? 'down' : 'coming'
}
const WORD: Record<State, string> = { up: 'live', down: 'down', coming: 'coming', reading: 'checking' }

/** A status dot with its word (the word is visually small, never colour alone). */
export function Dot({ s }: { s: State }) {
  return (
    <span className={`lxs ${s}`}>
      <i aria-hidden />
      {WORD[s]}
    </span>
  )
}

/** One compact card per product. `cols` caps the columns (the app's narrower main area uses 3). */
export function LaunchGrid({ items = LAUNCH, cols = 4 }: { items?: LaunchItem[]; cols?: 3 | 4 }) {
  const { hub } = useLive()
  return (
    <ul className={`lxg c${cols}`} data-testid="launch-grid">
      {items.map((p) => {
        const s = stateOf(hub, p.hub)
        return (
          <li key={p.key}>
            <a className="lx card" href={p.url} target="_blank" rel="noopener noreferrer" data-launch={p.key} data-state={s} aria-label={`${p.name}, ${WORD[s]}: ${p.line} (opens in a new tab)`}>
              <span className="lxi">{ic(p.icon)}</span>
              <span className="lxt">
                <b>{p.name}</b>
                <span>{p.line}</span>
              </span>
              <Dot s={s} />
              <span className="lxgo">{ic(ArrowUpRight)}</span>
            </a>
          </li>
        )
      })}
    </ul>
  )
}

const NET: Record<string, string> = { 'gully-testnet': 'Gully Chain', 'gully-chain-testnet': 'Gully Chain', 'gully-chain': 'Gully Chain', ethereum: 'Ethereum', base: 'Base', 'base-sepolia': 'Base Sepolia', bsc: 'BNB Chain', solana: 'Solana', arbitrum: 'Arbitrum', robinhood: 'Robinhood' }

/** The mean response time of every answering surface, per minute of the last hour (one point a minute). */
function meanMs(hub: HubBody | null): (number | null)[] {
  if (!hub) return []
  const n = Math.max(0, ...hub.services.map((s) => s.history.length))
  return Array.from({ length: n }, (_, i) => {
    const v = hub.services.map((s) => s.history[s.history.length - n + i]?.ms).filter((x): x is number => typeof x === 'number')
    return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null
  })
}

function Cell({ label, value, fmt, sub, spark, color }: { label: string; value: number | null | undefined; fmt?: (v: number) => string; sub: ReactNode; spark: (number | null)[]; color: string }) {
  return (
    <div className="hbc">
      <span className="lab">{label}</span>
      <Count as="b" value={value} fmt={fmt} />
      <span className="hbs">{sub}</span>
      {spark.filter((v) => v != null).length > 1 ? (
        <Spark values={spark} color={color} h={26} />
      ) : (
        <span className="spkwait" style={{ height: 26 }}>
          <i />
          collecting readings
        </span>
      )}
    </div>
  )
}

/** The live board: Gully Chain, every surface, Gully Quests and the status page in one row, then the networks. */
export function HubBoard() {
  const live = useLive()
  const { hub } = live
  const svc = hub?.services ?? []
  const counted = svc.filter((s) => hubState(s) !== 'coming')
  const up = hub ? counted.filter((s) => s.up).length : null
  const coming = svc.filter((s) => hubState(s) === 'coming').length
  const sp = hub?.statusPage ?? null
  const x = hub?.x402 ?? null
  const g = hub?.gateway ?? null
  const gNets = g ? [...g.networks].sort((a, b) => Number(b.chainId === 485590) - Number(a.chainId === 485590)) : []
  return (
    <div className="hb card" data-testid="hub-board">
      <div className="ch">
        <span className="lab cy">{ic(Activity)}Live board</span>
        <span className="r">{hub ? `checked ${new Date(hub.generatedAt).toLocaleTimeString('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' })} · each minute` : 'checking…'}</span>
      </div>
      <div className="hbg">
        <Cell label="Surfaces up" value={up} fmt={(v) => `${fmtInt(v)}/${counted.length}`} sub={hub ? `${coming ? `${coming} coming · ` : ''}mean response, last hour` : 'checking every surface'} spark={meanMs(hub)} color={C.s[1]} />
        <Cell label="Status page" value={sp ? sp.up : null} fmt={(v) => `${v}/${sp?.total ?? 0}`} sub={sp ? (sp.overall === 'ok' || !sp.overall ? 'all operational' : sp.overall === 'warn' ? 'degraded' : 'outage') : hub ? 'status page unreadable' : 'reading'} spark={live.rpcMs} color={C.s[3]} />
      </div>
      <div className="hbn">
        <span className="lab">Gully Pay x402</span>
        <ul className="chips">{x ? x.networks.map((n) => <li key={n.id} className={`chip${/gully/.test(n.id) ? ' gc' : ''}`}>{NET[n.id] ?? n.name}</li>) : <li className="chip dim">{hub ? 'unreadable' : 'reading…'}</li>}</ul>
      </div>
      <div className="hbn">
        <span className="lab">Railhaus</span>
        <ul className="chips">{g ? gNets.map((n) => <li key={n.alias} className={`chip${n.chainId === 485590 ? ' gc' : ''}${n.state === 'OK' ? '' : ' bad'}`}>{NET[n.alias] ?? n.alias}</li>) : <li className="chip dim">{hub ? 'unreadable' : 'reading…'}</li>}</ul>
      </div>
    </div>
  )
}

interface NewItem {
  product: string
  text: string
  url: string
  /** A hub surface whose live state the row shows; otherwise the fixed tag. */
  hub?: string[]
  tag?: 'in progress' | 'coming'
}

/** What shipped since the hub update (2026-10-26). Rows the hub checks show their live state. */
export function whatsNew(): NewItem[] {
  return [
    { product: 'Gully Multisig', text: 'Multisig wallets on Anubis and Kinetiq Elysium', url: 'https://gullymultisig.xyz', hub: ['safe'] },
    { product: 'Gully Pay', text: 'Open sign-up and hosted checkout; x402 on Base, Ethereum, BNB Chain and Solana', url: 'https://tendrahq.xyz', hub: ['pay', 'x402'] },
    { product: 'Gully Pay', text: 'Mobile apps', url: 'https://tendrahq.xyz', tag: 'in progress' },
    { product: 'HolderMaps', text: 'Standalone app with the new design', url: 'https://holdermaps.xyz', hub: ['holders'] },
    { product: 'Zayden', text: 'Answers from public docs, with sources, on askzayden.xyz', url: 'https://askzayden.xyz', hub: ['gullyai'] },
    { product: 'ICEKUT', text: 'Film, music and games from one studio: first title in development', url: 'https://icekut.xyz', tag: 'coming' },
  ]
}

export function WhatsNew() {
  const { hub } = useLive()
  return (
    <div className="wn card" data-testid="whats-new">
      <div className="ch">
        <span className="lab cy">New since the last update</span>
      </div>
      <ul>
        {whatsNew().map((n) => (
          <li key={n.text}>
            <a href={n.url} target="_blank" rel="noopener noreferrer">
              <b>{n.product}</b>
              <span>{n.text}</span>
              {n.hub ? <Dot s={stateOf(hub, n.hub)} /> : <span className="lxs coming">{n.tag}</span>}
            </a>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** The Gully Labs App's launcher: the grid and the live board, with its own live provider (the app has no site Layout). */
export function AppLauncher({ cols = 3 }: { cols?: 3 | 4 }) {
  return (
    <LiveProvider>
      <div className="lc lxapp">
        <LaunchGrid cols={cols} />
        <HubBoard />
      </div>
    </LiveProvider>
  )
}

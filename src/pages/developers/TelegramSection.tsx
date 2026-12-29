import { BellPlus, BellRing, ExternalLink, Link2Off, Loader2, Megaphone, Pause, Play, Send, Trash2, Users } from 'lucide-react'
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { TZ } from '../../lib/time'
import { track } from '../../lib/track'
import { Segmented } from '../../components/ui/Segmented'
import { StatusPill } from '../../components/ui/StatusPill'
import { toastError, toastSuccess } from '../../components/ui/toast'
import { QrCode } from '../pay/QrCode'
import { ago, api, type AlertsView, type GapAlert, type GapDirection, type TelegramInfo, type TelegramLink } from './api'
import { CopyButton } from './Dialog'
import { ExtLink } from './ExtLink'
import { alertName, alertRule, alertState, CHAIN_NAMES, useAlertActions, useAlertsView } from './helpers'
import { EmptyLine, ErrorLine, Skeleton } from './parts'
import { usePoll } from './poll'
import { useWrite } from './portal'
import { Can } from './RoleGate'
import { AlertFires } from './tabcharts'
import { input, mono, panel, panelTitle, pillGold, pillLine, pillSm, rise } from './styles'
import { RefreshChip } from './ui'

/* Settings, Telegram (#settings/telegram; #telegram and #alerts open it, services/nav.ts settingsSectionFor). The one place
   that connects a Telegram chat to this account, and the one the bot, the Mini App and the docs name:
   - Connect: a one-time link from POST /api/developer/telegram/connect; the card turns to Connected by itself.
   - Connected: which chat, a test message, news on or off, disconnect.
   - Alerts: what that chat receives (create, test, pause, delete) and the deliveries of the last 30 days. An "Alert me"
     link (?alert=<chain>:<TICKER>&pct=&dir= or ?alert=holders:<chain>:<token>) opens the form filled in; nothing is set
     until it is saved.
   scripts/test-hub-nav.mjs holds every link in the bot, the site and the docs to a page this app has. */

type Account = TelegramInfo & { announcements?: boolean | null }

/** What an "Alert me" link asks for, from ?alert=, &pct= and &dir=. */
type Prefill = { kind: 'gap'; target: string; pct: string | null; dir: GapDirection | null } | { kind: 'holders'; chain: string; token: string }
function prefillFrom(search: string): Prefill | null {
  const q = new URLSearchParams(search)
  const a = q.get('alert')
  if (!a) return null
  const h = a.match(/^holders:([a-z0-9]{2,20}):([A-Za-z0-9]{1,64})$/)
  if (h) return { kind: 'holders', chain: h[1], token: h[2] }
  const g = a.match(/^([a-z0-9]{2,20}):([A-Za-z0-9.]{1,12})$/)
  if (!g) return null
  const pct = Number(q.get('pct'))
  const dir = q.get('dir')
  return { kind: 'gap', target: `${g[1]}:${g[2].toUpperCase()}`, pct: pct >= 0.1 && pct <= 100 ? String(pct) : null, dir: dir === 'above' || dir === 'below' || dir === 'both' ? dir : null }
}
/** The link did its job: a reload must not open the form again. */
function clearPrefill() {
  const u = new URL(window.location.href)
  for (const k of ['alert', 'pct', 'dir']) u.searchParams.delete(k)
  history.replaceState(null, '', u.pathname + u.search + u.hash)
}

const field = 'flex min-w-0 flex-col gap-1 text-[13px] text-ink-2'
const box = `${input} text-[14px]`

function Head({ icon, id, title, sub, right }: { icon: ReactNode; id: string; title: string; sub: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-3">
        {icon}
        <div className="flex min-w-0 flex-col gap-[2px]">
          <h2 id={id} className={panelTitle}>
            {title}
          </h2>
          <span className={`${mono} [overflow-wrap:anywhere]`}>{sub}</span>
        </div>
      </div>
      {right}
    </div>
  )
}

export function TelegramSection() {
  const tg = usePoll<Account>('/api/developer/telegram', 60_000)
  const alerts = useAlertsView()
  const [prefill, setPrefill] = useState(() => prefillFrom(window.location.search))
  const err = tg.data ? null : (tg.error ?? (tg.timedOut ? 'no answer in time' : null))
  const done = () => {
    clearPrefill()
    setPrefill(null)
  }
  if (err) return <ErrorLine onRetry={() => void tg.reload()}>Telegram settings could not be read: {err}</ErrorLine>
  if (!tg.data) return <Skeleton h={180} />
  return (
    <>
      <ConnectCard info={tg.data} reload={tg.reload} refreshErr={tg.error} waitingFor={prefill} />
      <AlertsCard info={tg.data} view={alerts.view} err={alerts.err} refreshErr={alerts.refreshErr} load={alerts.load} prefill={prefill} onPrefillDone={done} />
    </>
  )
}

/* ---------------------------------------------------------------- connect --- */

function ConnectCard({ info, reload, refreshErr, waitingFor }: { info: Account; reload: () => Promise<unknown>; refreshErr: string | null; waitingFor: Prefill | null }) {
  const [link, setLink] = useState<TelegramLink | null>(null)
  const [busy, setBusy] = useState<'connect' | 'test' | 'unlink' | 'news' | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const chat = info.enabled ? info.linked : null
  const live = !!link && !chat && Date.parse(link.expiresAt) > now

  // A link we opened landed: say so once, and let the link go.
  const linkedAt = chat?.linkedAt ?? null
  const chatTitle = chat?.chatTitle
  const [waiting, setWaiting] = useState(false)
  useEffect(() => {
    if (!linkedAt || !waiting) return
    toastSuccess('Telegram connected', { detail: chatTitle, id: `telegram:${linkedAt}` })
    setWaiting(false)
    setLink(null)
  }, [linkedAt, waiting, chatTitle])

  // While a link is open, look for the chat every four seconds: the card turns to Connected by itself.
  useEffect(() => {
    if (!live) return
    const id = setInterval(() => {
      setNow(Date.now())
      void reload()
    }, 4_000)
    return () => clearInterval(id)
  }, [live, reload])

  const call = async <T,>(what: NonNullable<typeof busy>, body?: unknown) => {
    setBusy(what)
    setErr(null)
    const r = await api<T>(`/api/developer/telegram/${what === 'news' ? 'announcements' : what}`, { method: 'POST', body })
    setBusy(null)
    if (!r.ok) setErr(r.error)
    return r
  }
  const connect = async () => {
    const r = await call<TelegramLink>('connect')
    if (!r.ok) return
    track('telegram-connect', { from: waitingFor ? 'alert-link' : 'settings' })
    setNow(Date.now())
    setLink(r.data)
    setWaiting(true)
  }
  const test = async () => {
    const r = await call('test')
    if (r.ok) toastSuccess('Test message sent', { detail: chatTitle })
  }
  const unlink = async () => {
    if (!window.confirm('Disconnect this Telegram chat? Your alerts stop arriving there until you connect again.')) return
    const r = await call('unlink')
    if (!r.ok) return
    toastSuccess('Telegram disconnected')
    void reload()
  }
  const news = async () => {
    const r = await call<{ announcements: boolean }>('news', { on: !info.announcements })
    if (!r.ok) return
    toastSuccess(r.data.announcements ? 'News on' : 'News off', { detail: 'Your alerts arrive either way.' })
    void reload()
  }

  const bot = info.bot ? `@${info.bot}` : 'the bot'
  const until = link ? new Date(link.expiresAt).toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' }) : ''
  const sub = !info.enabled
    ? 'The bot is not set up on this server.'
    : chat
      ? `${chat.chatTitle} · ${chat.chatType === 'private' ? 'private chat' : 'group'} · connected ${ago(chat.linkedAt)}`
      : live
        ? `Waiting for you to press Start in ${bot}`
        : link
          ? 'That link ran out. Make a new one.'
          : `Get your alerts from ${bot}, in a chat or a group`

  return (
    <section id="settings-telegram" className={`${panel} scroll-mt-4`} style={rise(0)} aria-labelledby="telegram-title" data-testid="telegram-card" data-state={!info.enabled ? 'off' : chat ? 'connected' : live ? 'waiting' : 'none'}>
      <Head
        id="telegram-title"
        icon={<img src="/brand/telegram/avatar-640.png" width={40} height={40} alt="" className="size-10 shrink-0 rounded-full" />}
        title={chat ? 'Telegram connected' : 'Connect Telegram'}
        sub={sub}
        right={
          <span className="flex items-center gap-2">
            <RefreshChip error={refreshErr} onRetry={() => void reload()} />
            <StatusPill tone={chat ? 'live' : 'neutral'} dot>
              {chat ? 'Connected' : live ? 'Waiting' : info.enabled ? 'Not connected' : 'Unavailable'}
            </StatusPill>
          </span>
        }
      />

      {info.enabled && !chat && !live && (
        <div className="flex flex-wrap items-center gap-3">
          <Can cat="telegram" what="connect Telegram">
            <button type="button" onClick={connect} disabled={busy === 'connect'} className={pillGold} data-testid="telegram-connect">
              {busy === 'connect' ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <Send size={16} aria-hidden />}
              {link ? 'Make a new link' : 'Connect Telegram'}
            </button>
          </Can>
          <span className="text-[13px] text-muted">You press Start in Telegram, and this page does the rest.</span>
        </div>
      )}

      {live && link && (
        <div className="flex flex-wrap items-center gap-4" data-testid="telegram-link">
          <div className="hidden shrink-0 rounded-[12px] bg-white p-2 min-[700px]:block">
            <QrCode value={link.link} size={128} label={`Opens ${bot} on your phone`} />
          </div>
          <div className="flex min-w-0 flex-[1_1_260px] flex-col gap-3">
            <ol className="m-0 flex list-decimal flex-col gap-1 pl-5 text-[14px] text-ink-2">
              <li>
                Open {bot}
                <span className="hidden min-[700px]:inline"> here, or scan the code with your phone</span>.
              </li>
              <li>Press Start.</li>
            </ol>
            <div className="flex flex-wrap gap-2">
              <ExtLink href={link.link} className={pillGold} arrow={false}>
                <ExternalLink size={16} aria-hidden /> Open {bot}
              </ExtLink>
              <ExtLink href={link.groupLink} className={pillLine} arrow={false}>
                <Users size={16} aria-hidden /> Add to a group
              </ExtLink>
            </div>
            <span className={mono} role="status">
              <Loader2 size={12} className="mr-1 inline animate-spin align-[-2px] motion-reduce:animate-none" aria-hidden />
              Works once, until {until} PT.
            </span>
          </div>
        </div>
      )}

      {chat && (
        <div className="flex flex-wrap items-center gap-2">
          <Can cat="telegram" what="send a test message">
            <button type="button" onClick={test} disabled={!!busy} className={pillSm} data-testid="telegram-test">
              <Send size={14} aria-hidden /> {busy === 'test' ? 'Sending…' : 'Send a test'}
            </button>
          </Can>
          {info.announcements !== null && info.announcements !== undefined && (
            <Can cat="telegram" what="change Telegram settings">
              <button type="button" role="switch" aria-checked={info.announcements} onClick={news} disabled={!!busy} className={pillSm} data-testid="telegram-news">
                <Megaphone size={14} aria-hidden /> Gully Labs news: {info.announcements ? 'on' : 'off'}
              </button>
            </Can>
          )}
          <Can cat="telegram" what="disconnect Telegram" hide>
            <button type="button" onClick={unlink} disabled={!!busy} className={`${pillSm} hover:!border-error hover:!text-error`} data-testid="telegram-unlink">
              <Link2Off size={14} aria-hidden /> Disconnect
            </button>
          </Can>
        </div>
      )}
      {err && <ErrorLine>{err}</ErrorLine>}
    </section>
  )
}

/* ----------------------------------------------------------------- alerts --- */

function AlertsCard({ info, view, err, refreshErr, load, prefill, onPrefillDone }: { info: Account; view: AlertsView | null; err: string | null; refreshErr: string | null; load: () => Promise<unknown>; prefill: Prefill | null; onPrefillDone: () => void }) {
  const { act, busy, secret, setSecret } = useAlertActions(load)
  const canEdit = useWrite('alerts', 'change alerts').ok
  const [opened, setOpened] = useState(false)
  const linked = info.enabled && !!info.linked
  const full = !!view && view.limits.used >= view.limits.max
  const open = !full && canEdit && (opened || (linked && !!prefill))
  const close = () => {
    setOpened(false)
    onPrefillDone()
  }
  const wanted = prefill ? (prefill.kind === 'gap' ? prefill.target.split(':')[1] : 'holder') : null

  return (
    <section id="settings-alerts" className={`${panel} scroll-mt-4`} style={rise(1)} aria-labelledby="alerts-title" data-testid="alerts-card">
      <Head
        id="alerts-title"
        icon={<BellRing size={18} className="shrink-0 text-gold" aria-hidden />}
        title="Alerts"
        sub={view ? `${view.limits.used} of ${view.limits.max} on ${view.limits.planName} · checked every five minutes` : 'Stock gaps and holder moves'}
        right={
          <span className="flex items-center gap-2">
            <RefreshChip error={refreshErr} onRetry={() => void load()} />
            {!open && view && (
              <Can cat="alerts" what="create alerts">
                <button type="button" onClick={() => setOpened(true)} disabled={full} title={full ? 'Your plan’s alerts are all in use' : undefined} className={pillSm} data-testid="alert-new">
                  <BellPlus size={14} aria-hidden /> New alert
                </button>
              </Can>
            )}
          </span>
        }
      />
      {err ? (
        <ErrorLine onRetry={() => void load()}>Your alerts could not be read: {err}</ErrorLine>
      ) : !view ? (
        <Skeleton h={90} />
      ) : (
        <>
          {!linked && wanted && !open && (
            <p className="m-0 text-[14px] text-ink-2" role="status" data-testid="alert-waiting">
              Connect Telegram above and your {wanted} alert opens here, filled in.
            </p>
          )}
          {full && prefill && <p className="m-0 text-[14px] text-ink-2">Your plan’s alerts are all in use. Delete one to add this one.</p>}
          {open && <NewAlert view={view} linked={linked} prefill={prefill} onClose={close} onCreated={(s) => (close(), setSecret(s ? { title: 'Webhook signing secret', secret: s } : null), void load())} />}
          {secret && (
            <div className="flex flex-wrap items-center gap-3 rounded-[12px] border border-gold-line p-3" role="status" data-testid="webhook-secret">
              <span className="flex min-w-0 flex-[1_1_240px] flex-col gap-1">
                <b className="text-[13px] font-semibold">{secret.title}. Copy it now: it is shown once.</b>
                <code className="font-mono text-[12px] break-all text-ink-2">{secret.secret}</code>
              </span>
              <CopyButton text={secret.secret} what="Signing secret" />
              <button type="button" onClick={() => setSecret(null)} className={pillSm}>
                I saved it
              </button>
            </div>
          )}
          {!view.alerts.length && !open ? (
            <EmptyLine icon={<BellRing size={16} aria-hidden />}>{linked ? 'No alerts yet. New alert watches a stock token’s gap for you.' : 'No alerts yet. Connect Telegram above, or add one for a webhook.'}</EmptyLine>
          ) : (
            <ul className="m-0 flex list-none flex-col p-0" data-testid="alert-list">
              {view.alerts.map((a) => (
                <AlertRow key={a.id} a={a} act={act} busy={busy} canEdit={canEdit} />
              ))}
            </ul>
          )}
          {view.alerts.some((a) => a.deliveries.length > 0) && <AlertFires alerts={view.alerts} nameOf={alertName} />}
        </>
      )}
    </section>
  )
}

function AlertRow({ a, act, busy, canEdit }: { a: GapAlert; act: (a: GapAlert, op: string) => void; busy: string | null; canEdit: boolean }) {
  const st = alertState(a)
  const sends = !!(a.telegram?.linked || a.webhook)
  const retired = a.condition.type === 'deepcore-launch'
  const on = a.enabled && !a.mutedUntil
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line py-2 first:border-t-0" data-alert={a.id}>
      <span className="flex min-w-0 flex-[1_1_220px] flex-col">
        <b className="truncate text-[14px] font-semibold">{alertName(a)}</b>
        <span className="text-[12px] text-dim">
          {alertRule(a)} · {st.t}
          {!sends && ' · no chat connected'}
        </span>
      </span>
      {canEdit && (
        <span className="flex flex-wrap gap-2">
          {!retired && (
            <>
              <button type="button" className={pillSm} disabled={!!busy || !sends} onClick={() => act(a, 'test')}>
                <Send size={13} aria-hidden /> {busy === `${a.id}:test` ? 'Sending…' : 'Test'}
              </button>
              <button type="button" className={pillSm} disabled={!!busy} onClick={() => act(a, on ? 'pause' : 'resume')}>
                {on ? <Pause size={13} aria-hidden /> : <Play size={13} aria-hidden />} {on ? 'Pause' : 'Resume'}
              </button>
            </>
          )}
          <button type="button" className={`${pillSm} hover:!border-error hover:!text-error`} disabled={!!busy} onClick={() => act(a, 'delete')} aria-label={`Delete ${alertName(a)}`}>
            <Trash2 size={13} aria-hidden /> Delete
          </button>
        </span>
      )}
    </li>
  )
}

const DIRS = [
  { id: 'above', label: 'Above fair' },
  { id: 'below', label: 'Below fair' },
  { id: 'both', label: 'Either way' },
] as const
const METRICS = [
  { id: 'cluster', label: 'Largest cluster' },
  { id: 'top10', label: 'Top 10 wallets' },
  { id: 'deployer', label: 'Deployer sells' },
] as const

function NewAlert({ view, linked, prefill, onClose, onCreated }: { view: AlertsView; linked: boolean; prefill: Prefill | null; onClose: () => void; onCreated: (secret: string | null) => void }) {
  const holders = prefill?.kind === 'holders' ? prefill : null
  const gap = prefill?.kind === 'gap' ? prefill : null
  const known = gap && view.stocks.some((s) => `${s.chain}:${s.ticker}` === gap.target)
  const [target, setTarget] = useState(known ? gap.target : 'any')
  const [pct, setPct] = useState(gap?.pct ?? String(view.limits.flagPct))
  const [dir, setDir] = useState<GapDirection>(gap?.dir ?? 'both')
  const [metric, setMetric] = useState<(typeof METRICS)[number]['id']>('cluster')
  const [share, setShare] = useState('20')
  const [hook, setHook] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const byChain = useMemo(() => {
    const m: Record<string, AlertsView['stocks']> = {}
    for (const s of view.stocks) (m[s.chain] ??= []).push(s)
    return Object.entries(m)
  }, [view.stocks])
  const holdersOff = holders && view.kinds?.find((k) => k.id === 'holders')?.available === false

  const save = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setErr(null)
    const [chain, ticker] = target === 'any' ? [] : target.split(':')
    const webhookUrl = hook.trim() || undefined
    const body = holders
      ? { telegram: linked || undefined, webhookUrl, condition: { type: 'holders', chain: holders.chain, token: holders.token, metric, above: metric === 'deployer' ? null : Number(share), sellPct: metric === 'deployer' ? Number(share) : null } }
      : { telegram: linked || undefined, webhookUrl, chain, ticker, condition: { type: 'gap', pct: Number(pct), direction: dir } }
    const r = await api<{ secret: string | null }>('/api/developer/alerts', { method: 'POST', body })
    setBusy(false)
    if (!r.ok) {
      setErr(r.error)
      return toastError('Alert not created', { detail: r.error, id: 'alert-new' })
    }
    track('alert-created', { kind: holders ? 'holders' : 'gap', channel: webhookUrl ? (linked ? 'telegram+webhook' : 'webhook') : 'telegram' })
    toastSuccess('Alert created', { detail: `${holders ? 'Holder' : (ticker ?? 'Any-stock')} alert, sent to ${linked ? 'Telegram' : 'your webhook'}.`, id: 'alert-new' })
    onCreated(r.data.secret)
  }

  return (
    <form onSubmit={save} className="flex flex-col gap-3 rounded-[12px] border border-line bg-surface-deep p-3" aria-label="New alert" data-testid="alert-form">
      {holders ? (
        <>
          <span className="flex min-w-0 items-center gap-2 text-[13px] text-ink-2">
            Token <span className="min-w-0 truncate font-mono text-[12px] text-ink">{holders.token}</span>
            <CopyButton text={holders.token} what="Token" />
          </span>
          <div className="flex flex-wrap items-end gap-3">
            <span className={field}>
              Watch
              <Segmented value={metric} options={METRICS} onChange={setMetric} label="What to watch" className="flex-wrap" />
            </span>
            <label className={`${field} w-[150px]`}>
              {metric === 'deployer' ? 'Sells at least, %' : 'Holds at least, %'}
              <input className={box} type="number" inputMode="decimal" min={1} max={100} step={0.1} required value={share} onChange={(e) => setShare(e.target.value)} name="share" />
            </label>
          </div>
          {holdersOff && <p className="m-0 text-[13px] text-muted">Holder alerts come with the Pro plan.</p>}
        </>
      ) : (
        <div className="flex flex-wrap items-end gap-3">
          <label className={`${field} flex-[1_1_220px]`}>
            Stock token
            <select className={box} value={target} onChange={(e) => setTarget(e.target.value)} name="target">
              <option value="any">Any stock we follow</option>
              {byChain.map(([chain, stocks]) => (
                <optgroup key={chain} label={CHAIN_NAMES[chain] ?? (chain === 'solana' ? 'Solana' : chain)}>
                  {stocks.map((s) => (
                    <option key={`${s.chain}:${s.ticker}`} value={`${s.chain}:${s.ticker}`}>
                      {s.ticker} · {s.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          <label className={`${field} w-[120px]`}>
            Gap at least, %
            <input className={box} type="number" inputMode="decimal" min={0.1} max={100} step={0.1} required value={pct} onChange={(e) => setPct(e.target.value)} name="pct" />
          </label>
          <span className={field}>
            On chain price is
            <Segmented value={dir} options={DIRS} onChange={setDir} label="Direction" />
          </span>
        </div>
      )}
      <label className={field}>
        <span>
          Webhook address <span className="text-faint">{linked ? 'optional, for your own server' : 'needed while no Telegram chat is connected'}</span>
        </span>
        <input className={box} type="url" value={hook} onChange={(e) => setHook(e.target.value)} placeholder="https://" required={!linked} spellCheck={false} name="webhook" />
      </label>
      {gap && !known && <p className="m-0 text-[13px] text-muted">We do not follow that stock token, so pick one from the list.</p>}
      {err && <ErrorLine>{err}</ErrorLine>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-[12px] text-faint">One message per alert every {view.limits.cooldownMinutes} minutes at most.</span>
        <span className="flex gap-2">
          <button type="button" onClick={onClose} className={pillLine}>
            Cancel
          </button>
          <button type="submit" disabled={busy || !!holdersOff} className={pillGold}>
            {busy ? 'Creating…' : 'Create alert'}
          </button>
        </span>
      </div>
    </form>
  )
}

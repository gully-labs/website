import { CalendarClock, CalendarDays, CalendarX, Check, CircleAlert, Clock, Copy, History, Inbox, Link2, Mail, MessageCircle, Plus, Save, Send, Settings2, StickyNote, Trash2, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { C } from '../../components/charts/chartPresets'
import { toastError, toastSuccess } from '../../components/ui/toast'
import { dateTimePT, dayPT, timePT } from '../../lib/time'
import { LiveDayBars } from './DailyChart'
import { DownloadCsv } from './DownloadCsv'
import { adminCall } from './payAdmin'
import { chip, ctl, field44, goldCtl, pillCls } from './ui'

/* Admin: project requests from gullylabs.xyz/build-with-us (server/build-desk.mjs). A board of five columns, one open request beside or
   under it, the free times of the calls, requests per day. Needs an Oriden session: the server refuses the admin token here. Read again
   every 30 s. Every change answers with the whole board, so the screen always shows what is saved. Loaded on demand. */

type Stage = 'new' | 'talked' | 'quoted' | 'won' | 'lost'
interface Lead {
  id: string
  stage: Stage
  createdAt: number
  updatedAt: number
  deleteOn: string
  what: string[]
  chains: string[]
  state: string
  budget: string
  timing: string
  flagged: boolean
  details: string
  name: string
  contactKind: 'email' | 'telegram' | 'discord'
  contact: string
  email: string
  nextStep: string
  nextAt: string
  call: { id: string; start: number; end: number; past: boolean } | null
  history: { at: number; kind: string; text: string }[]
}
type Hours = Record<string, [string, string] | null>
interface Settings {
  hours: Hours
  minutes: number
  buffer: number
  notice: number
  ahead: number
  perDay: number
  off: string[]
  link: string
}
interface Board {
  asOf: number
  stages: Record<Stage, string>
  leads: Lead[]
  days: { day: string; requests: number }[]
  counts: { requests: { new: number; open: number; last7d: number }; calls: { today: number; next7d: number } }
  settings: Settings
  free: { count: number; next: number | null }
  mail: boolean
  keepDays: number
}

const card = 'flex min-w-0 flex-col gap-4 rounded-card border border-line bg-surface p-6 max-[600px]:p-4'
const h2 = 'm-0 font-display text-[22px] font-bold uppercase'
const label = 'flex min-w-0 flex-col gap-1 text-[13px] text-muted'
const STAGES: Stage[] = ['new', 'talked', 'quoted', 'won', 'lost']
const DAYS: [string, string][] = [['mon', 'Monday'], ['tue', 'Tuesday'], ['wed', 'Wednesday'], ['thu', 'Thursday'], ['fri', 'Friday'], ['sat', 'Saturday'], ['sun', 'Sunday']]
const ContactIcon = { email: Mail, telegram: Send, discord: MessageCircle }

function Card({ l, asOf, open, onOpen }: { l: Lead; asOf: Board['asOf']; open: boolean; onOpen: () => void }) {
  const late = l.nextAt && l.nextAt < dayPT(asOf) && l.stage !== 'won' && l.stage !== 'lost'
  return (
    <button type="button" onClick={onOpen} aria-pressed={open} data-testid="request-card" className={`flex w-full min-w-0 flex-col gap-2 rounded-input border bg-bg px-3 py-3 text-left transition-colors hover:border-gold ${open ? 'border-gold' : 'border-line'}`}>
      <span className="text-[14px] font-semibold text-ink">{l.what.join(', ')}</span>
      <span className="truncate text-[13px] text-ink-2">{l.name || l.contact}</span>
      <span className="text-[13px] text-muted">{l.budget}</span>
      {l.flagged && <span className="flex items-center gap-2 text-[13px] text-error"><CircleAlert size={16} aria-hidden className="shrink-0" /> May be spam</span>}
      {l.call && (
        <span className="flex items-center gap-2 text-[13px] text-gold">
          <CalendarClock size={16} aria-hidden className="shrink-0" /> {dateTimePT(l.call.start)}
        </span>
      )}
      {(l.nextStep || l.nextAt) && (
        <span className={`flex items-start gap-2 text-[13px] ${late ? 'text-error' : 'text-muted'}`}>
          <Clock size={16} aria-hidden className="mt-0.5 shrink-0" />
          <span className="min-w-0 break-words">{l.nextStep} <span className="whitespace-nowrap">{l.nextAt}{late ? ' (late)' : ''}</span></span>
        </span>
      )}
    </button>
  )
}

function Detail({ token, l, b, act, onClose }: { token: string; l: Lead; b: Board; act: (path: string, body: unknown, done: string) => Promise<boolean>; onClose: () => void }) {
  const [note, setNote] = useState('')
  const [step, setStep] = useState(l.nextStep)
  const [date, setDate] = useState(l.nextAt)
  const [sure, setSure] = useState<'' | 'cancel' | 'delete'>('')
  const Icon = ContactIcon[l.contactKind]
  const href = l.contactKind === 'email' ? `mailto:${l.contact}` : l.contactKind === 'telegram' ? `https://t.me/${l.contact.slice(1)}` : null
  const copy = () => navigator.clipboard.writeText(l.contact).then(() => toastSuccess('Copied', { detail: l.contact }), () => toastError('Copy did not work'))
  const at = `/api/admin/build/lead/${l.id}`
  return (
    <section id="request-card" className={`${card} scroll-mt-[150px]`} aria-labelledby="request-open" data-testid="request-open">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="request-open" className="m-0 text-[20px] font-bold break-words">{l.name || 'No name'}</h2>
          <p className="m-0 text-[13px] text-muted">Sent {dateTimePT(l.createdAt)}. Deleted on {l.deleteOn} if nothing changes.</p>
          {l.flagged && <p className="m-0 mt-1 flex items-start gap-2 text-[13px] text-error"><CircleAlert size={16} aria-hidden className="mt-0.5 shrink-0" /> May be spam: a hidden field was filled. A password manager can do that too.</p>}
        </div>
        <button type="button" className={ctl} onClick={onClose}><X size={16} aria-hidden /> Close</button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {href ? (
          <a className={`${goldCtl} min-w-0 no-underline`} href={href} target={l.contactKind === 'email' ? undefined : '_blank'} rel="noopener noreferrer"><Icon size={16} aria-hidden className="shrink-0" /> <span className="min-w-0 break-all">{l.contact}</span></a>
        ) : (
          <span className="inline-flex min-h-11 items-center gap-2 text-[14px]"><Icon size={16} aria-hidden /> {l.contact} on Discord</span>
        )}
        <button type="button" className={ctl} onClick={() => void copy()}><Copy size={16} aria-hidden /> Copy</button>
        {l.email && l.email !== l.contact && <a className={`${ctl} no-underline`} href={`mailto:${l.email}`}><Mail size={16} aria-hidden /> {l.email}</a>}
      </div>
      <fieldset className="m-0 border-0 p-0">
        <legend className="mb-1 text-[13px] text-muted">Column</legend>
        <div className="flex flex-wrap gap-2">
          {STAGES.map((s) => (
            <button key={s} type="button" aria-pressed={l.stage === s} className={chip(l.stage === s)} onClick={() => l.stage !== s && void act(at, { stage: s }, `Moved to ${b.stages[s]}`)}>
              {l.stage === s && <Check size={16} aria-hidden />} {b.stages[s]}
            </button>
          ))}
        </div>
      </fieldset>
      <dl className="m-0 grid grid-cols-[110px_minmax(0,1fr)] gap-x-3 gap-y-2 text-[14px]">
        {([['To build', l.what.join(', ')], ['Chain', l.chains.join(', ')], ['Has today', l.state], ['Budget', l.budget], ['When', l.timing]] as const).map(([k, v]) => (
          <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className="m-0 text-ink-2">{v}</dd></div>
        ))}
      </dl>
      {/* plain text on purpose: an address somebody sent us is never a link here */}
      {l.details ? <p className="m-0 max-h-[300px] overflow-y-auto rounded-input border border-line bg-bg p-3 text-[14px] leading-[1.55] break-words whitespace-pre-wrap text-ink-2">{l.details}</p> : <p className="m-0 text-[13px] text-muted">No details written.</p>}

      {l.call && (
        <div className="flex flex-wrap items-center gap-2 rounded-input border border-line px-3 py-2">
          <span className="flex min-w-0 flex-1 basis-[200px] items-center gap-2 text-[14px]"><CalendarClock size={16} aria-hidden className="shrink-0 text-gold" /> {l.call.past ? 'Call was' : 'Call'} {dateTimePT(l.call.start)}</span>
          <DownloadCsv token={token} path={`/api/admin/build/calls.ics?id=${l.call.id}`} filename="gully-labs-call.ics" label="Calendar file" />
          {!l.call.past && <button type="button" className={ctl} onClick={() => setSure('cancel')}><CalendarX size={16} aria-hidden /> Cancel call</button>}
        </div>
      )}
      <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void act(at, { nextStep: step, nextAt: date }, 'Next step saved') }}>
        <label className={`${label} flex-1 basis-[200px]`}>Next step<input className={field44} value={step} maxLength={200} onChange={(e) => setStep(e.target.value)} /></label>
        <label className={label}>Date<input type="date" className={field44} value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <button type="submit" className={ctl} disabled={step === l.nextStep && date === l.nextAt}><Save size={16} aria-hidden /> Save</button>
      </form>
      <form className="flex flex-col gap-2" onSubmit={async (e) => { e.preventDefault(); if (note.trim() && (await act(at, { note }, 'Note added'))) setNote('') }}>
        <label className={label}>Note<textarea className={`${field44} py-2`} rows={3} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} /></label>
        <button type="submit" className={`${ctl} self-start`} disabled={!note.trim()}><StickyNote size={16} aria-hidden /> Add note</button>
      </form>
      <div>
        <h3 className="m-0 mb-2 flex items-center gap-2 text-[14px] font-semibold"><History size={16} aria-hidden /> History</h3>
        <ol className="m-0 flex list-none flex-col gap-2 p-0">
          {l.history.map((h, i) => (
            <li key={`${h.at}-${i}`} className="grid grid-cols-[130px_minmax(0,1fr)] gap-3 text-[13px] max-[600px]:grid-cols-1 max-[600px]:gap-0">
              <span className="text-faint">{dateTimePT(h.at)}</span>
              <span className={`break-words whitespace-pre-wrap ${h.kind === 'mail' ? 'text-error' : 'text-ink-2'}`}>{h.text}</span>
            </li>
          ))}
        </ol>
      </div>
      {sure ? (
        <div role="alertdialog" aria-label={sure === 'delete' ? 'Delete this request?' : 'Cancel this call?'} className="flex flex-wrap items-center gap-2 rounded-input border border-error px-3 py-3">
          <span className="min-w-0 flex-1 basis-[220px] text-[14px]">{sure === 'delete' ? 'Delete this request, its notes and history? This cannot be undone.' : l.email && b.mail ? 'Cancel this call? We email them. If that email does not go out, the history below says so.' : 'Cancel this call? They get no email, so write to them yourself.'}</span>
          <button type="button" autoFocus className={`${ctl} text-error`} onClick={async () => { if (await act(`${at}/${sure}`, {}, sure === 'delete' ? 'Request deleted' : 'Call cancelled')) setSure('') }}><Check size={16} aria-hidden /> {sure === 'delete' ? 'Delete it' : 'Cancel the call'}</button>
          <button type="button" className={ctl} onClick={() => setSure('')}><X size={16} aria-hidden /> No</button>
        </div>
      ) : (
        <button type="button" className={`${ctl} self-start text-error`} onClick={() => setSure('delete')}><Trash2 size={16} aria-hidden /> Delete request</button>
      )}
    </section>
  )
}

function Times({ b, act }: { b: Board; act: (path: string, body: unknown, done: string) => Promise<boolean> }) {
  const [s, setS] = useState<Settings>(b.settings)
  const [off, setOff] = useState('')
  const set = (p: Partial<Settings>) => setS((x) => ({ ...x, ...p }))
  const num = (k: 'buffer' | 'notice' | 'ahead' | 'perDay', text: string, unit: string) => (
    <label className={label}>{text}
      <span className="flex items-center gap-2"><input type="number" inputMode="numeric" className={`${field44} w-[90px]`} value={Number.isNaN(s[k]) ? '' : s[k]} onChange={(e) => set({ [k]: e.target.valueAsNumber })} /> {unit}</span>
    </label>
  )
  return (
    <form className={card} aria-labelledby="call-times" onSubmit={(e) => { e.preventDefault(); void act('/api/admin/build/settings', s, 'Call times saved') }}>
      <div>
        <h2 id="call-times" className={h2}>Call times</h2>
        <p className="m-0 text-[13px] text-muted">In Pacific time. {b.free.count ? `${b.free.count} free times now, the next one ${dateTimePT(b.free.next!)}.` : 'No free time right now, so nobody can book.'}</p>
      </div>
      <label className={label}>Meeting link
        <span className="flex items-center gap-2"><Link2 size={16} aria-hidden className="shrink-0" /><input type="url" inputMode="url" className={`${field44} min-w-0 flex-1`} placeholder="https://" maxLength={300} value={s.link} onChange={(e) => set({ link: e.target.value })} /></span>
      </label>
      <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
        <legend className="mb-1 text-[13px] text-muted">Open days</legend>
        {DAYS.map(([d, name]) => {
          const w = s.hours[d]
          const put = (v: [string, string] | null) => set({ hours: { ...s.hours, [d]: v } })
          return (
            <div key={d} className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <label className="inline-flex min-h-11 w-[130px] cursor-pointer items-center gap-3 text-[14px]"><input type="checkbox" className="size-5 accent-[var(--color-gold)]" checked={!!w} onChange={(e) => put(e.target.checked ? ['10:00', '16:00'] : null)} /> {name}</label>
              {w ? (
                <span className="flex items-center gap-2 text-[13px] text-muted">
                  <input type="time" step={900} aria-label={`${name}, from`} className={field44} value={w[0]} onChange={(e) => put([e.target.value, w[1]])} /> to
                  <input type="time" step={900} aria-label={`${name}, to`} className={field44} value={w[1]} onChange={(e) => put([w[0], e.target.value])} />
                </span>
              ) : (
                <span className="text-[13px] text-muted">Closed</span>
              )}
            </div>
          )
        })}
      </fieldset>
      <div className="flex flex-wrap gap-x-5 gap-y-3">
        <label className={label}>Length of a call
          <select className={field44} value={s.minutes} onChange={(e) => set({ minutes: Number(e.target.value) })}>{[15, 20, 30, 45, 60].map((m) => <option key={m} value={m}>{m} minutes</option>)}</select>
        </label>
        {num('buffer', 'Pause between calls', 'minutes')}
        {num('notice', 'Earliest booking', 'hours ahead')}
        {num('ahead', 'Latest booking', 'days ahead')}
        {num('perDay', 'At most', 'calls a day')}
      </div>
      <div className="flex flex-col gap-2">
        <span className="flex flex-wrap items-end gap-2">
          <label className={label}>Day off<input type="date" className={field44} value={off} onChange={(e) => setOff(e.target.value)} /></label>
          <button type="button" className={ctl} disabled={!off || s.off.includes(off)} onClick={() => { set({ off: [...s.off, off].sort() }); setOff('') }}><Plus size={16} aria-hidden /> Add day off</button>
        </span>
        {s.off.length > 0 && <span className="flex flex-wrap gap-2">{s.off.map((d) => <button key={d} type="button" className={ctl} aria-label={`Remove day off ${d}`} onClick={() => set({ off: s.off.filter((x) => x !== d) })}>{d} <X size={16} aria-hidden /></button>)}</span>}
      </div>
      <button type="submit" className={`${goldCtl} self-start`}><Save size={16} aria-hidden /> Save call times</button>
    </form>
  )
}

export default function ProjectsAdmin({ token }: { token: string }) {
  const [b, setB] = useState<Board | null>(null)
  const [err, setErr] = useState('')
  const [open, setOpen] = useState('')
  const [tab, setTab] = useState<Stage>('new')
  const [view, setView] = useState<'board' | 'times'>('board')
  const load = useCallback(() => adminCall<Board>(token, '/api/admin/build').then((r) => {
    if (!r.ok) return setErr(r.error)
    setErr('')
    setB((was) => {
      const known = new Set(was?.leads.map((l) => l.id))
      const fresh = was ? r.data.leads.filter((l) => !known.has(l.id)).length : 0
      if (fresh) toastSuccess(fresh === 1 ? 'A new project request' : `${fresh} new project requests`)
      return r.data
    })
  }), [token])
  useEffect(() => {
    void load()
    const id = setInterval(() => { if (!document.hidden) void load() }, 30_000)
    return () => clearInterval(id)
  }, [load])
  const act = useCallback(async (path: string, body: unknown, done: string) => {
    const r = await adminCall<Board>(token, path, body)
    if (!r.ok) { toastError('Not saved', { detail: r.error }); return false }
    setB(r.data)
    toastSuccess(done)
    return true
  }, [token])
  // an opened request comes into view: on a phone it sits below the board
  const openLead = (id: string) => {
    setOpen(id)
    if (id) requestAnimationFrame(() => requestAnimationFrame(() => document.getElementById('request-card')?.scrollIntoView({ block: 'start' })))
  }
  const by = useMemo(() => Object.fromEntries(STAGES.map((s) => [s, (b?.leads ?? []).filter((l) => l.stage === s)])) as Record<Stage, Lead[]>, [b])
  const calls = useMemo(() => (b?.leads ?? []).filter((l) => l.call && !l.call.past).sort((x, y) => x.call!.start - y.call!.start), [b])

  if (!b)
    return (
      <section className={card}>
        <h2 className={h2}>Project requests</h2>
        {err ? (
          <p role="alert" className="m-0 flex items-start gap-2 text-[14px] text-ink-2"><CircleAlert size={18} aria-hidden className="mt-0.5 shrink-0 text-error" /> {err}</p>
        ) : (
          <div className="grid grid-cols-5 gap-3 max-[860px]:grid-cols-1" aria-busy="true">{STAGES.map((s) => <span key={s} className="h-[140px] animate-pulse rounded-input bg-bg motion-reduce:animate-none" />)}<span className="sr-only" role="status">Loading</span></div>
        )}
      </section>
    )
  const lead = b.leads.find((l) => l.id === open)
  const today = calls.filter((l) => dayPT(l.call!.start) === dayPT(b.asOf))
  return (
    <>
      <section className={card} aria-labelledby="projects-h">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="projects-h" className={h2}>Project requests</h2>
            <p className="m-0 text-[13px] text-muted" role="status">{err ? `Not refreshed: ${err}` : `From gullylabs.xyz/build-with-us. Read ${timePT(b.asOf)}.`}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" aria-pressed={view === 'board'} className={chip(view === 'board')} onClick={() => setView('board')}><Inbox size={16} aria-hidden /> Board</button>
            <button type="button" aria-pressed={view === 'times'} className={chip(view === 'times')} onClick={() => setView('times')}><Settings2 size={16} aria-hidden /> Call times</button>
            <DownloadCsv token={token} path="/api/admin/build/export.csv" filename="project-requests.csv" />
          </div>
        </div>
        <ul className="m-0 flex list-none flex-wrap items-center gap-2 p-0">
          {([[b.counts.requests.new, 'new'], [b.counts.requests.open, 'open'], [b.counts.calls.today, b.counts.calls.today === 1 ? 'call today' : 'calls today'], [b.counts.calls.next7d, b.counts.calls.next7d === 1 ? 'call in 7 days' : 'calls in 7 days']] as const).map(([n, t]) => <li key={t} className={pillCls('border-line-strong text-ink-2')}><b className="text-ink">{n}</b> {t}</li>)}
          {!b.mail && <li><a href="#integrations" className={`${pillCls('border-error text-error')} min-h-11! no-underline`}><CircleAlert size={14} aria-hidden /> Email is not set up</a></li>}
        </ul>
        {view === 'board' && (b.leads.length ? (
          <>
            <div className="hidden flex-wrap gap-2 max-[1099px]:flex" role="group" aria-label="Column">
              {STAGES.map((s) => <button key={s} type="button" aria-pressed={tab === s} className={chip(tab === s)} onClick={() => setTab(s)}>{b.stages[s]} {by[s].length}</button>)}
            </div>
            <div className="grid grid-cols-5 items-start gap-3 max-[1099px]:grid-cols-1">
              {STAGES.map((s) => (
                <section key={s} aria-label={b.stages[s]} className={`flex min-w-0 flex-col gap-2 ${tab === s ? '' : 'max-[1099px]:hidden'}`}>
                  <h3 className="m-0 flex items-center justify-between text-[14px] font-semibold max-[1099px]:hidden">{b.stages[s]} <span className="text-faint">{by[s].length}</span></h3>
                  {by[s].length ? <div className="flex max-h-[560px] flex-col gap-2 overflow-y-auto">{by[s].map((l) => <Card key={l.id} l={l} asOf={b.asOf} open={open === l.id} onOpen={() => openLead(open === l.id ? '' : l.id)} />)}</div> : <p className="m-0 rounded-input border border-dashed border-line px-3 py-4 text-[13px] text-muted">None</p>}
                </section>
              ))}
            </div>
          </>
        ) : (
          <p className="m-0 flex items-center gap-2 text-[14px] text-muted"><Inbox size={18} aria-hidden /> No requests yet. They appear here the moment someone sends one.</p>
        ))}
      </section>
      {view === 'times' ? <Times key={b.settings.link + JSON.stringify(b.settings.hours)} b={b} act={act} /> : (
        <>
          {lead && <Detail token={token} key={lead.id + lead.nextStep + lead.nextAt} l={lead} b={b} act={act} onClose={() => setOpen('')} />}
          <div className="grid grid-cols-2 items-start gap-5 max-[1099px]:grid-cols-1">
            <section className={card} aria-labelledby="calls-h">
              <h2 id="calls-h" className={h2}>Calls</h2>
              {calls.length ? (
                <ul className="m-0 flex list-none flex-col gap-2 p-0">
                  {calls.slice(0, 8).map((l) => (
                    <li key={l.id}><button type="button" className={`${ctl} w-full justify-between text-left`} onClick={() => openLead(l.id)}><span className="flex min-w-0 items-center gap-2"><CalendarDays size={16} aria-hidden className={`shrink-0 ${today.includes(l) ? 'text-gold' : ''}`} /> <span className="truncate">{dateTimePT(l.call!.start)}</span></span><span className="truncate text-muted">{l.name || l.contact}</span></button></li>
                  ))}
                </ul>
              ) : <p className="m-0 text-[14px] text-muted">{b.free.count ? 'No call booked.' : 'No call booked, and no free time is open. Set your call times.'}</p>}
              {calls.length > 0 && <p className="m-0 flex items-start gap-2 text-[13px] text-muted"><CircleAlert size={16} aria-hidden className="mt-0.5 shrink-0" /> Cancel open calls before this page is switched off. While it is off you do not see them here and no reminder goes out.</p>}
              {b.settings.link ? <a href={b.settings.link} target="_blank" rel="noopener noreferrer" className={`${ctl} self-start no-underline`}><Link2 size={16} aria-hidden /> Open the meeting link</a> : <button type="button" className={`${ctl} self-start`} onClick={() => setView('times')}><Link2 size={16} aria-hidden /> Add a meeting link</button>}
            </section>
            <section className={card} aria-labelledby="perday-h">
              <h2 id="perday-h" className={h2}>Requests per day</h2>
              <LiveDayBars days={b.days} series={[{ key: 'requests', label: 'Requests', color: C.gold }]} height={160} unit="requests" empty="Requests will draw here." />
            </section>
          </div>
        </>
      )}
    </>
  )
}

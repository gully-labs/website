import { useCallback, useEffect, useState } from 'react'
import { Ban, Check, DoorOpen, ExternalLink, Eye, Flag, RefreshCw, ShieldAlert, ShieldCheck, Undo2, UserRoundCheck, Wrench, X } from 'lucide-react'
import { toastError, toastSuccess } from '../../components/ui/toast'
import { TZ } from '../../lib/time'
import { adminCall } from './payAdmin'

/* Admin: the public chat t.me/GullyLabsChat (server/public-chat/own.mjs). Which bot guards it, what is missing before
   @GullyLabsBot can, requests that wait for a person, reports, questions without an answer and what the bot did. While it
   only watches, the list shows what it would have done. User ids, reasons and times only: no names, no messages. */

interface Line {
  at: string
  what: string
}
interface View {
  bot: string
  other: string
  guard: string
  acting: boolean
  since: string | null
  link: string | null
  rights: { ok: boolean; why: string | null; extra: string[]; at: string } | null
  held: { uid: string; at: string; reasons: string[] }[]
  reports: { at: string; link: string }[]
  unanswered: { at: string; link: string }[]
  counts: Record<string, number>
  numbers: { new7d: number; new30d: number }
  log: Line[]
  watch: { since: string; n: Record<string, number>; last: Line[] } | null
  setup: { dry: boolean; at: string; steps: { what: string; action: string; why?: string }[] } | null
}

const card = 'flex min-w-0 flex-col gap-4 rounded-card border border-line bg-surface p-6 max-[600px]:p-4'
const h2 = 'm-0 font-display text-[22px] font-bold uppercase'
const h3 = 'm-0 text-[14px] font-semibold'
const small = 'font-mono text-[12px] text-faint'
const btn = 'inline-flex min-h-11 items-center gap-2 rounded-btn border border-line-strong px-3 text-[13px] text-ink-2 hover:border-ink disabled:opacity-50'
const danger = 'inline-flex min-h-11 items-center gap-2 rounded-btn border border-line-strong px-3 text-[13px] text-ink-2 hover:border-error hover:text-error disabled:opacity-50'
const when = (iso: string) => new Date(iso).toLocaleString('en-US', { timeZone: TZ, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
const REASON: Record<string, string> = { 'new-account': 'very new account', 'spam-bio': 'spam words in the bio', fast: 'tapped faster than a person', 'admin-name': 'same name as an admin' }
/* Telegram's own words for what was only written down while watching */
const WOULD: Record<string, string> = { deleteMessage: 'Delete a message', restrictChatMember: 'Limit a member', banChatMember: 'Ban an account', approveChatJoinRequest: 'Let somebody in', declineChatJoinRequest: 'Decline a request', 'message to a person': 'Write to one person about the check', sendMessage: 'Write in the chat', sendAnimation: 'Write in the chat', unpinChatMessage: 'Unpin a news post', pinChatMessage: 'Pin the welcome' }

export function PublicChatAdmin({ token }: { token: string }) {
  const [v, setV] = useState<View | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [ready, setReady] = useState<{ ready: boolean; blockers: string[]; extra: string[] } | null>(null)
  const load = useCallback(() => {
    adminCall<View>(token, '/api/admin/public-chat').then((r) => (r.ok ? (setV(r.data), setErr(null)) : setErr(r.error)))
  }, [token])
  useEffect(() => {
    load()
    const id = setInterval(load, 30_000)
    return () => clearInterval(id)
  }, [load])
  const run = async <T,>(key: string, path: string, body: unknown, ok: string | null, then?: (d: T) => void) => {
    setBusy(key)
    const r = await adminCall<T>(token, `/api/admin/public-chat/${path}`, body)
    setBusy(null)
    if (r.ok) {
      if (ok) toastSuccess(ok)
      then?.(r.data)
    } else toastError('Not done', { detail: r.error })
    load()
  }
  const decide = (uid: string, action: 'approve' | 'decline' | 'ban') => {
    if (action === 'ban' && !window.confirm('Decline this request and ban the account from the chat?')) return
    void run(`${action}:${uid}`, 'decide', { uid, action }, { approve: 'Let in', decline: 'Declined', ban: 'Declined and banned' }[action])
  }
  const mine = v?.guard === v?.bot
  const list = v ? (mine ? v.log : (v.watch?.last ?? [])) : []

  return (
    <section className={card} aria-labelledby="admin-public-chat">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="admin-public-chat" className={h2}>
          Gully Labs chat
        </h2>
        {v && (
          <div className="flex flex-wrap gap-2">
            {v.link && (
              <a href={v.link} target="_blank" rel="noopener noreferrer" className={btn}>
                <ExternalLink size={16} aria-hidden /> Open the chat
              </a>
            )}
            <a href={`https://t.me/${v.bot}?start=newportal`} target="_blank" rel="noopener noreferrer" className={btn}>
              <DoorOpen size={16} aria-hidden /> Portal for a private group
            </a>
          </div>
        )}
      </div>
      {err && <p className="m-0 text-[13px] text-error">{err}</p>}
      {!v && !err && <span className={small}>Loading…</span>}
      {v && (
        <>
          <div className="flex items-start gap-3" role="status">
            {mine && !v.acting ? <ShieldAlert size={24} aria-hidden className="mt-0.5 shrink-0 text-error" /> : <ShieldCheck size={24} aria-hidden className={`mt-0.5 shrink-0 ${mine ? 'text-green' : 'text-faint'}`} />}
            <div className="min-w-0">
              <p className="m-0 text-[15px] font-semibold">{mine ? (v.acting ? `@${v.bot} guards the chat` : `@${v.bot} cannot guard right now`) : `@${v.other} guards the chat, @${v.bot} watches`}</p>
              <p className="m-0 text-[13px] text-muted">
                {mine
                  ? v.acting
                    ? `@${v.other} stands by and takes over if @${v.bot} loses its admin rights.`
                    : (v.rights?.why ?? 'It starts again in about two minutes.')
                  : `@${v.bot} writes down what it would do and changes nothing.`}
              </p>
              {v.rights && (
                <p className={`m-0 ${small}`}>
                  {v.rights.ok ? 'All four rights are there' : v.rights.why} · read {when(v.rights.at)} PT
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {!mine && (
              <button type="button" className={btn} disabled={busy !== null} onClick={() => run('ready', 'ready', {}, null, setReady)}>
                <RefreshCw size={16} aria-hidden /> Check if it can take over
              </button>
            )}
            {mine && (
              <>
                <button type="button" className={btn} disabled={busy !== null} onClick={() => run('dry', 'setup', { dry: true }, 'Checked. Nothing was changed')}>
                  <Eye size={16} aria-hidden /> Check the set-up
                </button>
                <button type="button" className={btn} disabled={busy !== null} onClick={() => window.confirm('Put the welcome, the description and the menu right in the chat now?') && run('apply', 'setup', { dry: false }, 'Set-up done')}>
                  <Wrench size={16} aria-hidden /> Repair the set-up
                </button>
                <button type="button" className={danger} disabled={busy !== null} onClick={() => window.confirm(`Give the chat back to @${v.other}? It guards within a minute.`) && run('back', 'back', {}, `@${v.other} guards within a minute`)}>
                  <Undo2 size={16} aria-hidden /> Give the chat back
                </button>
              </>
            )}
          </div>
          {ready && !mine && (
            <p className="m-0 text-[13px]" role="status">
              {ready.ready ? `Ready: @${v.bot} has what it needs.` : `Not ready: ${ready.blockers.join('. ')}`}
              {ready.extra.length > 0 && ` It does not need: ${ready.extra.join(', ')}.`}
            </p>
          )}
          {mine && v.setup && (
            <ul className="m-0 flex list-none flex-col gap-1 p-0 text-[13px] text-muted">
              {v.setup.steps
                .filter((s) => s.action !== 'keep')
                .map((s) => (
                  <li key={s.what} className={`first-letter:uppercase ${s.action === 'failed' ? 'text-error' : ''}`}>
                    {s.what}: {s.why ?? s.action}
                  </li>
                ))}
            </ul>
          )}

          {mine && (
            <div className="flex flex-col gap-2">
              <h3 className={h3}>
                <UserRoundCheck size={16} aria-hidden className="mr-2 inline align-[-3px]" />
                Requests waiting for you
              </h3>
              {!v.held.length && <p className="m-0 text-[13px] text-muted">None.</p>}
              {v.held.map((h) => (
                <div key={h.uid} className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2 last:border-b-0">
                  <span className="text-[13px]">
                    User {h.uid}: {h.reasons.map((r) => REASON[r] ?? r).join(', ')} <span className={small}>{when(h.at)} PT</span>
                  </span>
                  <span className="inline-flex flex-wrap gap-2">
                    <button type="button" className={btn} disabled={busy !== null} onClick={() => decide(h.uid, 'approve')}>
                      <Check size={16} aria-hidden /> Let in
                    </button>
                    <button type="button" className={btn} disabled={busy !== null} onClick={() => decide(h.uid, 'decline')}>
                      <X size={16} aria-hidden /> Decline
                    </button>
                    <button type="button" className={danger} disabled={busy !== null} onClick={() => decide(h.uid, 'ban')}>
                      <Ban size={16} aria-hidden /> Decline and ban
                    </button>
                  </span>
                </div>
              ))}
            </div>
          )}
          {mine && (v.reports.length > 0 || v.unanswered.length > 0) && (
            <div className="flex flex-col gap-2">
              <h3 className={h3}>
                <Flag size={16} aria-hidden className="mr-2 inline align-[-3px]" />
                Reported, or no answer for 4 hours
              </h3>
              <ul className="m-0 flex list-none flex-col gap-1 p-0 text-[13px]">
                {[...v.reports.map((r) => ({ ...r, w: 'Reported' })), ...v.unanswered.map((r) => ({ ...r, w: 'Question' }))].slice(0, 12).map((r) => (
                  <li key={`${r.w}${r.at}${r.link}`}>
                    {r.w}{' '}
                    <a href={r.link} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center underline">
                      open the message
                    </a>{' '}
                    <span className={small}>{when(r.at)} PT</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="flex flex-col gap-2">
            <h3 className={h3}>
              <Eye size={16} aria-hidden className="mr-2 inline align-[-3px]" />
              {mine ? 'What it did' : 'What it would have done'}
            </h3>
            {!list.length && <p className="m-0 text-[13px] text-muted">{mine ? 'Nothing yet.' : 'Nothing yet. It needs to be an admin of the chat to see what happens there.'}</p>}
            <ul className="m-0 flex list-none flex-col gap-1 p-0 text-[13px]">
              {list.slice(0, 12).map((l, i) => (
                <li key={`${l.at}${i}`}>
                  <span className={small}>{when(l.at)} PT</span> {WOULD[l.what] ?? l.what}
                </li>
              ))}
            </ul>
            {mine && (
              <span className={small}>
                {v.numbers.new7d} new members in 7 days · {v.counts.approved ?? 0} let in · {v.counts.declined ?? 0} declined · {v.counts.removed ?? 0} messages removed
              </span>
            )}
          </div>
        </>
      )}
    </section>
  )
}

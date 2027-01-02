// The emails of /build-with-us: plain text through Resend, and the calendar file (.ics) of a call.
//   RESEND_API_KEY   admin > Integrations > Email (a file in the integrations folder, mode 0400), or the server's environment
//   MAIL_FROM        the sender, default "Gully Labs <team@gullylabs.xyz>" (gullylabs.xyz must be verified in Resend)
// An email never holds a word the visitor typed: anyone can enter a stranger's address, so the text is ours alone.
import fs from 'node:fs'
import path from 'node:path'
import { integrationsDir } from './ai-settings.mjs'

const saved = (name) => { try { return fs.readFileSync(path.join(integrationsDir(), name), 'utf8').trim() } catch { return '' } }
const setting = (name) => saved(name) || String(process.env[name] ?? '').trim()
export const mailReady = () => !!setting('RESEND_API_KEY')
const from = () => setting('MAIL_FROM') || 'Gully Labs <team@gullylabs.xyz>'

export const TEAM = 'team@gullylabs.xyz'
let fetchImpl = (...a) => fetch(...a)
export const setMailFetch = (f) => (fetchImpl = f ?? ((...a) => fetch(...a)))

/** -> 'sent' | 'retry' | 'failed'. `key` makes a repeated send of the same email one email (Resend keeps it 24 h). */
export async function sendMail({ to, subject, text, ics, key }) {
  try {
    const r = await fetchImpl('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${setting('RESEND_API_KEY')}`, 'content-type': 'application/json', 'idempotency-key': key },
      body: JSON.stringify({ from: from(), to: [to], reply_to: TEAM, subject, text, ...(ics ? { attachments: [{ filename: 'gully-labs-call.ics', content: Buffer.from(ics.text).toString('base64'), content_type: `text/calendar; charset=utf-8; method=${ics.method}` }] } : {}) }),
      redirect: 'error', signal: AbortSignal.timeout(10_000),
    })
    if (r.ok) return 'sent'
    return r.status === 429 || r.status >= 500 || r.status === 409 ? 'retry' : 'failed'
  } catch {
    return 'retry'
  }
}

/* ---- the calendar file (RFC 5545) */
const stamp = (t) => new Date(t).toISOString().replace(/[-:]|\.\d{3}/g, '')
const text = (s) => String(s).replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1')
/** Lines are at most 75 octets; a longer one goes on in the next line after a space. Never cuts inside a character. */
function fold(line) {
  const out = []
  let cur = '', n = 0
  for (const ch of line) {
    const b = Buffer.byteLength(ch)
    if (n + b > (out.length ? 74 : 75)) { out.push(cur); cur = ''; n = 0 }
    cur += ch
    n += b
  }
  return [...out, cur].join('\r\n ')
}
/** `to`: the visitor's email, left out of the file the owner downloads. method: REQUEST (new or moved) or CANCEL.
    Never the private link: a calendar is shared with colleagues and assistants, and that link can delete the request. */
export function icsOf({ call, link, to, now, cancelled = false }) {
  const method = cancelled ? 'CANCEL' : to ? 'REQUEST' : 'PUBLISH'
  const notes = [link && !cancelled ? `Join: ${link}` : '', cancelled ? '' : 'To move or cancel, open your private link or write to ' + TEAM].filter(Boolean).join('\n')
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Gully Labs//Build with us//EN', 'CALSCALE:GREGORIAN', `METHOD:${method}`, 'BEGIN:VEVENT',
    `UID:${call.id}@gullylabs.xyz`, `SEQUENCE:${call.seq}`, `DTSTAMP:${stamp(now)}`, `DTSTART:${stamp(call.start_at)}`, `DTEND:${stamp(call.end_at)}`,
    'SUMMARY:Call with Gully Labs', `ORGANIZER;CN=Gully Labs:mailto:${TEAM}`, ...(to ? [`ATTENDEE;ROLE=REQ-PARTICIPANT;PARTSTAT=ACCEPTED:mailto:${to}`] : []),
    `STATUS:${cancelled ? 'CANCELLED' : 'CONFIRMED'}`, ...(link && !cancelled ? [`LOCATION:${text(link)}`] : []), ...(notes ? [`DESCRIPTION:${text(notes)}`] : []),
    ...(cancelled ? [] : ['BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Call with Gully Labs', 'TRIGGER:-PT15M', 'END:VALARM']),
    'END:VEVENT', 'END:VCALENDAR',
  ]
  return { method, text: lines.map(fold).join('\r\n') + '\r\n' }
}

export const whenPT = (t) => `${new Date(t).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })} Pacific time`
const sign = '\n\nGully Labs\nteam@gullylabs.xyz'
/** kind -> { subject, text }. `manage` is the visitor's private link. */
export function words(kind, { call, link, manage, minutes }) {
  const join = link ? `Join here: ${link}` : 'We send you the link to join before the call.'
  const at = call ? whenPT(call.start_at) : ''
  const t = {
    saved: ['We have your project request', `Hi,\n\nYour project request reached us and a person on the team will read it.\n\nYou can pick a time for a call, or delete your request, here:\n${manage}\n\nThis link is private, so please do not share it. If you did not send a request, delete it with the same link.`],
    booked: [`Your call with Gully Labs: ${at}`, `Hi,\n\nYour ${minutes} minute call is booked for ${at}.\n${join}\n\nThe calendar file is attached and shows the call in your own time zone.\n\nTo move or cancel it:\n${manage}`],
    moved: [`Your call moved to ${at}`, `Hi,\n\nYour call is now on ${at}.\n${join}\n\nThe attached file updates your calendar.\n\nTo move or cancel it:\n${manage}`],
    cancelled: ['Your call with Gully Labs is cancelled', `Hi,\n\nThe call on ${at} is cancelled. The attached file takes it out of your calendar.\n\nTo pick another time:\n${manage}`],
    reminder: [`Reminder: your call with Gully Labs, ${at}`, `Hi,\n\nA reminder of our call on ${at}.\n${join}\n\nIf it no longer suits you, move or cancel it here:\n${manage}`],
  }[kind]
  return { subject: t[0], text: t[1] + sign }
}

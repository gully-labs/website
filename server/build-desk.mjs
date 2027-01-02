// "Build with us": the brief form, the booking and the requests board behind it. Everything here answers only while BUILD_WITH_US is on.
//
// Public (the page public/corp/build-with-us.js; JSON in, JSON out, no cookie, no CORS):
//   GET  /api/build/start              { form } a signed, timed form token
//   POST /api/build/request            the brief -> saved first -> { r } the sender's private token
//   POST /api/build/mine   { r }       what the private link may see: what was asked, the call. Never the contact details
//   POST /api/build/times  { r }       the free times
//   POST /api/build/call   { r, start, email? }   book, or move the booked call
//   POST /api/build/cancel { r }       cancel the call
//   POST /api/build/ics    { r }       the calendar file
//   POST /api/build/forget { r }       delete the request and everything kept with it
// Owner (admin.mjs has checked the admin; here an Oriden session is needed too, the break-glass token may not read people's data):
//   GET  /api/admin/build              the board, the settings, the counts
//   GET  /api/admin/build/export.csv   every request
//   GET  /api/admin/build/calls.ics?id= one call as a calendar file
//   POST /api/admin/build/lead/:id     { stage?, nextStep?, nextAt?, note? }
//   POST /api/admin/build/lead/:id/cancel | /delete
//   POST /api/admin/build/settings     free times, meeting link
// Gully Command Center:
//   GET  /api/cc/build                 Bearer BUILD_CC_TOKEN (admin > Integrations). Counts only.
//
// Kept: what the form asks, and nothing else. No IP address, no browser, no referrer. A request is deleted KEEP_DAYS after the last
// thing that happened on it. For the email limits a keyed hash of the address is kept for seven days. Log lines carry no personal data.
// With the switch off the deletion after KEEP_DAYS and POST /api/build/forget go on for as long as the file exists.
import crypto from 'node:crypto'
import { adminSessionOf } from './admin-auth.mjs'
import { integrationsDir } from './ai-settings.mjs'
import { all, buildKept, getSetting, linkKey, newId, one, putSetting, run, tx } from './build-store.mjs'
import { DAYS, DEFAULTS, addDays, clock, freeSlots, hoursSet, notTaken, openSlots, readSettings } from './build-slots.mjs'
import { icsOf, mailReady, sendMail, whenPT, words } from './build-mail.mjs'
import { BUILD_PATH, buildOn } from './build-switch.mjs'
import { bearer, clientIp, json, rateKey, readJson } from './http.mjs'
import { notifyIntake, sendCsv, toCsv } from './intake-notify.mjs'
import { RateLimit } from './integrations-guard.mjs'
import { dayLA, dayStartLA, lastDaysLA, nextDayStartLA } from './time-la.mjs'
import fs from 'node:fs'
import path from 'node:path'

const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR
export const KEEP_DAYS = 365

/* ---- the questions. The page draws these lists, the server accepts nothing else. */
export const WHAT = { dapp: 'dApp or web app', token: 'Token or launch', dex: 'DEX or swap', payments: 'Payments', wallet: 'Wallet or sign-in', ai: 'AI assistant', bot: 'Telegram or Discord bot', chain: 'Chain or RPC', design: 'Design', other: 'Something else' }
export const CHAINS = { base: 'Base', bnb: 'BNB Chain', robinhood: 'Robinhood Chain', ethereum: 'Ethereum', arbitrum: 'Arbitrum', solana: 'Solana', own: 'My own chain', unsure: 'Not sure yet' }
export const STATE = { idea: 'An idea', design: 'A design or a spec', code: 'Some code', live: 'A live product' }
export const BUDGET = { u10: 'Under $10k', u25: '$10k to $25k', u50: '$25k to $50k', u100: '$50k to $100k', o100: 'Over $100k', unsure: 'Not sure yet' }
export const TIMING = { now: 'As soon as possible', month: 'Within a month', quarter: 'In one to three months', later: 'Later this year', unsure: 'No date yet' }
export const STAGES = { new: 'New', talked: 'Talked', quoted: 'Quote sent', won: 'Won', lost: 'Lost' }

let clockNow = Date.now
let minFormMs = 4000
export const setBuildForTest = (o = {}) => { clockNow = o.now ?? Date.now; minFormMs = o.minFormMs ?? 4000; stopBuild(); for (const l of Object.values(limits)) l.hits.clear() }

const limits = { ask: new RateLimit(3, HOUR), askAll: new RateLimit(60, HOUR), use: new RateLimit(60, 10 * MIN), address: new RateLimit(3, DAY), cc: new RateLimit(60, MIN) }
const settings = () => ({ ...DEFAULTS, ...(getSetting('desk') ?? {}) })

/* ---- words in */
const EMAIL = /^[A-Za-z0-9._%+-]{1,64}@(?:[A-Za-z0-9-]{1,63}\.)+[A-Za-z]{2,24}$/
const CONTACT = { email: EMAIL, telegram: /^@?[A-Za-z][A-Za-z0-9_]{4,31}$/, discord: /^(?:[a-z0-9_.]{2,32}|[^@#:`\n]{2,32}#\d{4})$/i }
const line = (v, n) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2066-\u2069]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n) : '')
const block = (v, n) => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2066-\u2069]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, n) : '')
const has = (o, k) => typeof k === 'string' && Object.hasOwn(o, k)
const picks = (o, v, max) => { const l = Array.isArray(v) ? [...new Set(v)] : []; return l.length >= 1 && l.length <= max && l.every((k) => has(o, k)) ? l : null }

/** The brief as sent -> { lead } or { error, step }: `step` is the question to go back to. */
export function readBrief(b) {
  const what = picks(WHAT, b?.what, 4)
  if (!what) return { step: 'what', error: 'Pick one to four things you want built.' }
  const chains = picks(CHAINS, b.chains, 8)
  if (!chains) return { step: 'chains', error: 'Pick a chain, or "Not sure yet".' }
  if (!has(STATE, b.state)) return { step: 'state', error: 'Pick what you have today.' }
  if (!has(BUDGET, b.budget)) return { step: 'budget', error: 'Pick a budget, or "Not sure yet".' }
  if (!has(TIMING, b.timing)) return { step: 'timing', error: 'Pick when you need it.' }
  const kind = has(CONTACT, b.contactKind) ? b.contactKind : null
  let contact = line(b.contact, 254)
  if (!kind || !CONTACT[kind].test(contact)) return { step: 'contact', error: { email: 'That email address does not look right.', telegram: 'A Telegram name has 5 to 32 letters, numbers or _.', discord: 'That Discord name does not look right.' }[kind] ?? 'Pick how we reach you.' }
  if (b.consent !== true) return { step: 'contact', error: 'Please tick the box so we may keep your request and answer it.' }
  if (kind === 'telegram') contact = '@' + contact.replace(/^@/, '')
  return { lead: { what, chains, state: b.state, budget: b.budget, timing: b.timing, details: block(b.details, 4000), name: line(b.name, 80), kind, contact, email: kind === 'email' ? contact : '' } }
}

/* ---- tokens */
const mac = (s) => crypto.createHmac('sha256', linkKey()).update(s).digest('base64url')
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y) }
const formToken = () => { const s = `${clockNow().toString(36)}.${crypto.randomBytes(12).toString('base64url')}`; return `${s}.${mac('form:' + s)}` }
function readForm(t) {
  const m = /^([a-z0-9]{6,12})\.([A-Za-z0-9_-]{16})\.([A-Za-z0-9_-]{43})$/.exec(String(t ?? ''))
  if (!m || !same(m[3], mac(`form:${m[1]}.${m[2]}`))) return null
  return { id: m[2], age: clockNow() - parseInt(m[1], 36) }
}
/** The sender's private token: the request's id and its signature. It is in the link after #, so it reaches no log and no referrer. */
export const privateToken = (id) => `${id}.${mac('lead:' + id)}`
const manageLink = (id) => `https://gullylabs.xyz${BUILD_PATH}#r=${privateToken(id)}`
function leadOf(r) {
  const m = /^([A-Za-z0-9_-]{12})\.([A-Za-z0-9_-]{43})$/.exec(String(r ?? ''))
  return m && same(m[2], mac('lead:' + m[1])) ? one('select * from leads where id = ?', m[1]) ?? null : null
}

/* ---- calls */
const callOf = (leadId) => one("select * from calls where lead_id = ? and state = 'booked'", leadId)
const busy = (now, exceptLead = '') => all("select start_at start, end_at end from calls where state = 'booked' and end_at > ? and lead_id != ?", now - DAY, exceptLead)
const timesFor = (lead, now) => freeSlots(settings(), busy(now, lead.id), now).filter((t) => t !== callOf(lead.id)?.start_at)
const event = (id, kind, text, now) => { run('insert into events (lead_id, at, kind, text) values (?, ?, ?, ?)', id, now, kind, text); run('update leads set updated_at = ? where id = ?', now, id) }

/* ---- how many emails may go out. Anyone can type a stranger's address, so every kind counts, in the database: a restart, a second
   container or a full limiter forgets nothing. [what a visitor's own clicks may use, with what we start: reminders, a cancel by us] */
export const MAIL_MAX = { requestDay: [4, 6], request: [10, 12], addressDay: [4, 6], addressWeek: [10, 12], allDay: [150, 200] }
/** The mailbox behind an address, for counting only: a "+tag" and, at Gmail, dots and the second domain all reach the same person. */
export function mailbox(address) {
  const [name, domain] = address.toLowerCase().split('@'), plain = name.split('+')[0] || name
  return ['gmail.com', 'googlemail.com'].includes(domain) ? `${plain.replaceAll('.', '')}@gmail.com` : `${plain}@${domain}`
}
const mailsToday = (now) => Number(one('select count(*) n from mail_log where at > ?', now - DAY).n)
function mayMail(lead, ours, now) {
  const i = ours ? 1 : 0, n = (sql, ...a) => Number(one(sql, ...a).n), who = mac('mail:' + mailbox(lead.email))
  if (n('select count(*) n from mails where lead_id = ? and created_at > ?', lead.id, now - DAY) >= MAIL_MAX.requestDay[i]
    || n('select count(*) n from mails where lead_id = ?', lead.id) >= MAIL_MAX.request[i]
    || n('select count(*) n from mail_log where who = ? and at > ?', who, now - DAY) >= MAIL_MAX.addressDay[i]
    || n('select count(*) n from mail_log where who = ? and at > ?', who, now - 7 * DAY) >= MAIL_MAX.addressWeek[i]
    || mailsToday(now) >= MAIL_MAX.allDay[i]) return false
  run('insert into mail_log (who, at) values (?, ?)', who, now)
  return true
}
const notMailed = (id, kind, why, now) => run("insert into events (lead_id, at, kind, text) values (?, ?, 'mail', ?)", id, now, `The ${kind} email did not go out${why}`)
/** Always inside the write transaction of what it reports, so two at once cannot both take the last place. */
function queue(lead, kind, call, now, { wait = 0, ours = false } = {}) {
  if (!lead.email || !mailReady()) return
  if (!mayMail(lead, ours, now)) return void notMailed(lead.id, kind, ': the limit for emails is reached', now)
  run('insert into mails (id, lead_id, call_id, kind, seq, created_at, next_at) values (?, ?, ?, ?, ?, ?, ?)', newId(), lead.id, call?.id ?? '', kind, call?.seq ?? 0, now, now + wait)
}

/** What the private link shows: no name, no contact detail, so a link that leaks tells nobody who sent it. */
function mine(lead, now) {
  const s = settings(), c = callOf(lead.id)
  const call = c && c.end_at > now ? { start: c.start_at, end: c.end_at, link: s.link || null } : null
  // the page says "on its way by email" only when it is
  const mailed = !!call && !!one("select 1 from mails where call_id = ? and seq = ? and kind in ('booked','moved') and status not in ('failed','skipped')", c.id, c.seq)
  return { mailed, what: JSON.parse(lead.what).map((k) => WHAT[k]), sentAt: lead.created_at, call, minutes: s.minutes, times: hoursSet(s), email: !!lead.email && mailReady(), canEmail: mailReady() }
}

const CHANGES_A_DAY = 8
function book(lead, start, email, now) {
  // the owner's times are worked out before the write lock; under it only the booked calls are read and this one time compared
  const s = settings(), open = openSlots(s, now)
  const taken = () => ({ taken: true, times: notTaken(s, open, busy(now, lead.id)).filter((t) => t !== callOf(lead.id)?.start_at) })
  const r = !open.includes(start) ? { taken: true } : tx(() => {
    if (!notTaken(s, [start], busy(now, lead.id)).length) return { taken: true }
    const end = start + s.minutes * MIN
    const old = callOf(lead.id)
    const live = old && old.start_at > now ? old : null
    if (old && !live) run("update calls set state = 'cancelled' where id = ? and end_at <= ?", old.id, now)
    if (old && !live && old.end_at > now) return { taken: true } // the call is running: not the moment to move it
    if (live?.start_at === start) return { call: live, same: true }
    // every change tells the owner's chat too
    if (Number(one("select count(*) n from events where lead_id = ? and kind = 'call' and at > ?", lead.id, now - DAY).n) >= CHANGES_A_DAY) return { often: true }
    const call = live ? { ...live, start_at: start, end_at: end, seq: live.seq + 1 } : { id: newId(), start_at: start, end_at: end, seq: 0 }
    if (live) run('update calls set start_at = ?, end_at = ?, seq = ?, set_at = ?, reminded = 0 where id = ?', start, end, call.seq, now, call.id)
    else run('insert into calls (id, lead_id, start_at, end_at, set_at) values (?, ?, ?, ?, ?)', call.id, lead.id, start, end, now)
    if (email && !lead.email) { run('update leads set email = ? where id = ?', email, lead.id); lead.email = email }
    event(lead.id, 'call', `${live ? 'Call moved to' : 'Call booked:'} ${whenPT(start)}`, now)
    queue(lead, live ? 'moved' : 'booked', call, now)
    return { call, moved: !!live }
  })
  return r.taken ? taken() : r
}
function cancel(lead, by, now) {
  return tx(() => {
    const c = callOf(lead.id)
    if (!c || c.end_at <= now) return null
    run("update calls set state = 'cancelled', seq = seq + 1, set_at = ? where id = ?", now, c.id)
    event(lead.id, 'call', `Call on ${whenPT(c.start_at)} cancelled by ${by}`, now)
    queue(lead, 'cancelled', { ...c, seq: c.seq + 1 }, now, { ours: by !== 'the sender' })
    return c
  })
}

/** To the owner's alert chat: what happened, never who. The name and the contact stay in the admin. */
const tell = (title, fields = []) => void notifyIntake({ kind: 'build', title, fields })

/* ---- email: queued in the same transaction as what it reports, sent after it, tried again up to five times */
const WAITS = [1, 5, 15, 60, 180]
let sending = false
export async function sendDue() {
  if (sending || !buildOn()) return 0
  sending = true
  let n = 0
  try {
    const now = clockNow()
    // one left in "sending" by a container that stopped is taken up again; the idempotency key keeps it one email
    run("update mails set status = 'queued' where status = 'sending' and next_at < ?", now - 10 * MIN)
    for (const m of all("select * from mails where status = 'queued' and next_at <= ? order by next_at limit 20", now)) {
      if (!run("update mails set status = 'sending', next_at = ? where id = ? and status = 'queued'", now, m.id).changes) continue
      const lead = one('select * from leads where id = ?', m.lead_id)
      if (!lead) continue // deleted in between: its emails went with it
      const call = m.call_id ? one('select * from calls where id = ?', m.call_id) : null
      // only what is still true is sent
      const stale = m.kind === 'saved' ? !!callOf(lead.id) : !call || call.seq !== m.seq || (m.kind !== 'cancelled' && call.start_at <= now)
      if (stale || !lead.email || !mailReady()) { run("update mails set status = 'skipped' where id = ?", m.id); continue }
      const link = settings().link, manage = manageLink(lead.id)
      const ics = m.kind === 'saved' || m.kind === 'reminder' ? null : icsOf({ call, link, to: lead.email, now, cancelled: m.kind === 'cancelled' })
      const got = await sendMail({ to: lead.email, ...words(m.kind, { call, link, manage, minutes: call ? Math.round((call.end_at - call.start_at) / MIN) : 0 }), ics, key: `build-${m.id}` })
      if (got === 'sent') { n++; run("update mails set status = 'sent' where id = ?", m.id) }
      else if (got === 'retry' && m.tries + 1 < WAITS.length) run("update mails set status = 'queued', tries = tries + 1, next_at = ? where id = ?", now + WAITS[m.tries] * MIN, m.id)
      else { run("update mails set status = 'failed' where id = ?", m.id); if (one('select 1 from leads where id = ?', lead.id)) notMailed(lead.id, m.kind, '', now) }
    }
  } catch (e) {
    console.error('build mail:', String(e?.code ?? 'failed'))
  } finally {
    sending = false
  }
  return n
}
/** The day before; a call booked inside that day gets it one hour before. Each call once. */
export function queueReminders(now = clockNow()) {
  if (!mailReady()) return 0
  let n = 0
  for (const c of all("select * from calls where state = 'booked' and reminded = 0 and start_at > ? and start_at <= ?", now, now + DAY)) {
    const early = c.start_at - c.set_at > DAY + 2 * HOUR
    if (!early && c.start_at - now > HOUR) continue
    tx(() => {
      if (!run('update calls set reminded = 1 where id = ? and reminded = 0', c.id).changes) return
      queue(one('select * from leads where id = ?', c.lead_id), 'reminder', c, now, { ours: true })
      n++
    })
  }
  return n
}
/** A request goes KEEP_DAYS after its last change. */
export const purge = (now = clockNow()) => run("delete from leads where updated_at < ? and id not in (select lead_id from calls where state = 'booked' and end_at > ?)", now - KEEP_DAYS * DAY, now).changes
let timer = null
export const stopBuild = () => { clearInterval(timer); timer = null }
export function startBuild() {
  if (timer) return
  const pass = () => { try { if (buildKept()) { purge(); run('delete from mail_log where at < ?', clockNow() - 7 * DAY) } if (buildOn()) queueReminders() } catch (e) { console.error('build loop:', String(e?.code ?? 'failed')) } void sendDue() }
  pass()
  timer = setInterval(pass, MIN)
  timer.unref?.()
}

/* ---- the public API */
const TRY_MAIL = 'Please write to team@gullylabs.xyz instead.'
const gone = (res) => json(res, 404, { code: 'gone', error: 'This link does not open a request. It may have been deleted.' })

export async function handleBuild(req, res, url) {
  const p = url.pathname
  if (!p.startsWith('/api/build/')) return false
  const act = p.slice('/api/build/'.length)
  // switched off: nothing but the deletion people were promised, while there is something to delete
  if (!buildOn() && !(act === 'forget' && buildKept())) return false
  const who = rateKey(clientIp(req)), now = clockNow()
  if (act === 'start') {
    if (req.method !== 'GET') return json(res, 405, { error: 'GET only' }, { Allow: 'GET' }), true
    return json(res, 200, { form: formToken() }), true
  }
  if (!['request', 'mine', 'times', 'call', 'cancel', 'ics', 'forget'].includes(act)) return false
  if (req.method !== 'POST') return json(res, 405, { error: 'POST only' }, { Allow: 'POST' }), true
  // JSON only: another site cannot make a browser send it here without asking first
  if (!/^application\/json\b/i.test(String(req.headers['content-type'] ?? ''))) return json(res, 415, { error: 'Send JSON.' }), true
  if (!limits.use.take(who)) return json(res, 429, { error: 'Too many tries. Wait ten minutes.' }), true
  const b = await readJson(req, 20_000)
  if (!b || typeof b !== 'object') return json(res, 400, { error: 'Send JSON.' }), true
  try {
    if (act === 'request') return await request(res, b, who, now), true
    const lead = leadOf(b.r)
    if (!lead) return gone(res), true
    if (act === 'mine') return json(res, 200, mine(lead, now)), true
    if (act === 'times') return json(res, 200, { minutes: settings().minutes, times: timesFor(lead, now).slice(0, 400) }), true
    if (act === 'call') {
      const email = lead.email ? '' : line(b.email, 254)
      if (email && !EMAIL.test(email)) return json(res, 400, { error: 'That email address does not look right.' }), true
      if (email && !limits.address.take(mailbox(email))) return json(res, 429, { error: 'This address has had several requests today. Try again tomorrow.' }), true
      const r = book(lead, b.start, email, now)
      if (r.taken) return json(res, 409, { code: 'taken', error: 'That time has just gone. Pick another one.', times: r.times.slice(0, 400) }), true
      if (r.often) return json(res, 429, { error: `You have changed this call many times today. ${TRY_MAIL}` }), true
      if (!r.same) { tell(`${r.moved ? 'Project call moved to' : 'Project call booked:'} ${whenPT(r.call.start_at)}`); void sendDue() }
      return json(res, 200, mine(leadOf(b.r), now)), true
    }
    if (act === 'cancel') {
      const c = cancel(lead, 'the sender', now)
      if (c) { tell(`Project call cancelled: ${whenPT(c.start_at)}`); void sendDue() }
      return json(res, 200, mine(lead, now)), true
    }
    if (act === 'ics') {
      const c = callOf(lead.id)
      if (!c) return json(res, 404, { error: 'There is no booked call.' }), true
      return ics(res, icsOf({ call: c, link: settings().link, now }).text), true
    }
    const c = callOf(lead.id)
    run('delete from leads where id = ?', lead.id)
    tell('A project request was deleted by its sender', c && c.start_at > now ? [['Call now free', whenPT(c.start_at)]] : [])
    return json(res, 200, { ok: true }), true
  } catch (e) {
    // a busy or full disk: nothing was saved, and the page says so
    console.error(`build ${act}:`, String(e?.code ?? 'failed'))
    return json(res, 503, { code: 'not_saved', error: `That was not saved. Try again in a minute. ${TRY_MAIL}` }), true
  }
}

async function request(res, b, who, now) {
  // a field people never see. A bot fills it, but so may a password manager: the request is kept and marked, and the owner looks
  const flagged = line(b.x9, 10) ? 1 : 0
  const f = readForm(b.form)
  if (!f || f.age > DAY) return json(res, 400, { code: 'form_old', error: 'This form was open for a long time. Press send once more.', form: formToken() })
  if (f.age < minFormMs) return json(res, 400, { code: 'too_fast', error: 'That was very quick. Wait a few seconds and press send again.' })
  const { lead, error, step } = readBrief(b)
  if (error) return json(res, 400, { error, step })
  // the same form sent twice (a double press, a lost answer) is one request
  const before = one('select id from leads where form_id = ?', f.id)
  if (before) return json(res, 200, { r: privateToken(before.id) })
  if (!limits.ask.take(who) || (lead.email && !limits.address.take(mailbox(lead.email)))) return json(res, 429, { error: `You have sent several requests already. ${TRY_MAIL}` })
  if (!limits.askAll.take('all')) return json(res, 503, { error: `We are getting too many requests right now. ${TRY_MAIL}` })
  const id = newId()
  tx(() => {
    run('insert into leads (id, form_id, created_at, updated_at, what, chains, state, budget, timing, details, name, contact_kind, contact, email, flagged) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      id, f.id, now, now, JSON.stringify(lead.what), JSON.stringify(lead.chains), lead.state, lead.budget, lead.timing, lead.details, lead.name, lead.kind, lead.contact, lead.email, flagged)
    event(id, 'created', 'Request sent from the website', now)
    // most people pick a time at once and then get the booking email; this one is for those who leave without
    if (!flagged) queue({ id, email: lead.email }, 'saved', null, now, { wait: 10 * MIN })
  })
  tell(flagged ? 'New project request, may be spam' : 'New project request', [['To build', lead.what.map((k) => WHAT[k]).join(', ')], ['Budget', BUDGET[lead.budget]], ['When', TIMING[lead.timing]]])
  return json(res, 200, { r: privateToken(id) })
}
function ics(res, text) {
  res.writeHead(200, { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'attachment; filename="gully-labs-call.ics"', 'Cache-Control': 'no-store' })
  res.end(text)
}

/* ---- counts: for "Needs you" and Gully Command Center. Numbers only. */
export function buildCounts(now = clockNow()) {
  const n = (sql, ...a) => Number(one(sql, ...a).n)
  const calls = (from, to) => n("select count(*) n from calls where state = 'booked' and start_at >= ? and start_at < ?", from, to)
  return {
    requests: { new: n("select count(*) n from leads where stage = 'new'"), open: n("select count(*) n from leads where stage in ('new','talked','quoted')"), last7d: n('select count(*) n from leads where created_at > ?', now - 7 * DAY) },
    calls: { today: calls(dayStartLA(now), nextDayStartLA(now)), next7d: calls(now, now + 7 * DAY) },
  }
}
const s1 = (n, one_, many) => `${n} ${n === 1 ? one_ : many}`
/** When each request came in, for the daily digest (intake-notify.mjs). */
export const requestTimes = () => all('select created_at t from leads').map((r) => new Date(r.t).toISOString())
/** Rows for "Needs you" on the admin Overview. */
export function buildNeeds(now = clockNow()) {
  if (!buildOn()) return []
  try {
    const c = buildCounts(now), s = settings(), href = '#projects', rows = []
    if (c.calls.today) rows.push({ id: 'build-calls', title: `${s1(c.calls.today, 'project call', 'project calls')} today`, detail: 'Times and briefs are on the board.', href, action: 'Open requests' })
    if (c.requests.new) rows.push({ id: 'build-new', title: s1(c.requests.new, 'new project request', 'new project requests'), detail: 'Not answered yet.', href, action: 'Open requests' })
    if (!hoursSet(s)) rows.push({ id: 'build-hours', title: 'Set your times for project calls', detail: 'Until then nobody can book a call.', href, action: 'Set times' })
    else if (!s.link) rows.push({ id: 'build-link', title: 'Add your meeting link', detail: 'People who book a call do not see where to join yet.', href, action: 'Add the link' })
    if (mailsToday(now) >= MAIL_MAX.allDay[0]) rows.push({ id: 'build-mail-limit', title: 'Email limit for project requests reached', detail: 'New bookings get no email for now. Look for spam on the board.', href, action: 'Open requests' })
    if (!mailReady()) rows.push({ id: 'build-mail', title: 'Email is not set up', detail: 'Bookings and reminders are not emailed.', href: '#integrations', action: 'Open integrations' })
    return rows
  } catch {
    return [{ id: 'build-unread', title: 'Project requests: not read', detail: 'Their store did not answer. Ask Claude to look.', href: '#projects', action: 'Open requests' }]
  }
}
const ccToken = () => { try { return fs.readFileSync(path.join(integrationsDir(), 'BUILD_CC_TOKEN'), 'utf8').trim() } catch { return String(process.env.BUILD_CC_TOKEN ?? '').trim() } }
export function handleBuildCc(req, res, url) {
  if (url.pathname !== '/api/cc/build' || !buildOn()) return false
  const t = ccToken()
  if (t.length < 40) return false
  if (!limits.cc.take(rateKey(clientIp(req)))) return json(res, 429, { error: 'Too many requests.' }), true
  if (!same(crypto.createHash('sha256').update(bearer(req) ?? '').digest('hex'), crypto.createHash('sha256').update(t).digest('hex'))) return json(res, 401, { error: 'unauthorized' }), true
  if (req.method !== 'GET') return json(res, 405, { error: 'GET only' }), true
  const now = clockNow()
  return json(res, 200, { schema: 'gullylabs.build/1', asOf: new Date(now).toISOString(), ...buildCounts(now), link: 'https://admin.gullylabs.xyz/#projects' }), true
}

/* ---- the owner's board */
function board(now) {
  const s = settings()
  const events = Map.groupBy(all('select lead_id, at, kind, text from events order by id desc'), (e) => e.lead_id)
  const calls = Map.groupBy(all('select * from calls order by start_at desc'), (c) => c.lead_id)
  const leads = all('select * from leads order by created_at desc').map((l) => {
    const c = (calls.get(l.id) ?? []).find((x) => x.state === 'booked')
    return {
      id: l.id, stage: l.stage, flagged: !!l.flagged, createdAt: l.created_at, updatedAt: l.updated_at, deleteOn: dayLA(l.updated_at + KEEP_DAYS * DAY),
      what: JSON.parse(l.what).map((k) => WHAT[k] ?? k), chains: JSON.parse(l.chains).map((k) => CHAINS[k] ?? k), state: STATE[l.state], budget: BUDGET[l.budget], timing: TIMING[l.timing],
      details: l.details, name: l.name, contactKind: l.contact_kind, contact: l.contact, email: l.email, nextStep: l.next_step, nextAt: l.next_at,
      call: c ? { id: c.id, start: c.start_at, end: c.end_at, past: c.end_at <= now } : null,
      history: (events.get(l.id) ?? []).map(({ at, kind, text }) => ({ at, kind, text })),
    }
  })
  const days = lastDaysLA(30, now).map((day) => ({ day, requests: 0 }))
  const byDay = new Map(days.map((d) => [d.day, d]))
  for (const l of leads) { const d = byDay.get(dayLA(l.createdAt)); if (d) d.requests++ }
  const hours = Object.fromEntries(DAYS.map((d) => [d, s.hours[d] ? s.hours[d].map(clock) : null]))
  const free = freeSlots(s, busy(now), now)
  return { asOf: now, stages: STAGES, leads, days, counts: buildCounts(now), settings: { ...s, hours }, free: { count: free.length, next: free[0] ?? null }, mail: mailReady(), keepDays: KEEP_DAYS }
}

/** /api/admin/build*. admin.mjs has already checked the admin and its CSRF bearer. */
export async function handleBuildAdmin(req, res, url) {
  const p = url.pathname, now = clockNow()
  if (!buildOn()) return json(res, 404, { error: 'not found' }), true
  if (!adminSessionOf(req)) return json(res, 403, { code: 'gully_id_required', error: 'Sign in with Oriden to see project requests. The admin token cannot.' }), true
  if (req.method === 'GET') {
    if (p === '/api/admin/build') return json(res, 200, board(now)), true
    if (p === '/api/admin/build/export.csv') {
      const day = (t) => new Date(t).toISOString()
      const col = [['sent_at', (l) => day(l.createdAt)], ['stage', (l) => STAGES[l.stage]], ['to_build', (l) => l.what.join('; ')], ['chains', (l) => l.chains.join('; ')], ['has_today', (l) => l.state], ['budget', (l) => l.budget], ['when', (l) => l.timing], ['details', (l) => l.details], ['name', (l) => l.name], ['contact_by', (l) => l.contactKind], ['contact', (l) => l.contact], ['email', (l) => l.email], ['next_step', (l) => l.nextStep], ['next_date', (l) => l.nextAt], ['call_at', (l) => (l.call ? day(l.call.start) : '')], ['changed_at', (l) => day(l.updatedAt)]]
      return sendCsv(res, 'project-requests.csv', toCsv(col, board(now).leads))
    }
    if (p === '/api/admin/build/calls.ics') {
      const c = one("select * from calls where id = ? and state = 'booked'", String(url.searchParams.get('id') ?? ''))
      if (!c) return json(res, 404, { error: 'No such call.' }), true
      return ics(res, icsOf({ call: c, link: settings().link, now }).text), true
    }
    return json(res, 404, { error: 'not found' }), true
  }
  if (req.method !== 'POST') return json(res, 405, { error: 'GET or POST' }), true
  const b = (await readJson(req, 20_000)) ?? {}
  if (p === '/api/admin/build/settings') {
    const r = readSettings(b)
    if (r.error) return json(res, 400, { error: r.error }), true
    putSetting('desk', r.settings)
    return json(res, 200, board(now)), true
  }
  const m = /^\/api\/admin\/build\/lead\/([A-Za-z0-9_-]{12})(?:\/(cancel|delete))?$/.exec(p)
  const lead = m && one('select * from leads where id = ?', m[1])
  if (!lead) return json(res, 404, { error: 'No such request.' }), true
  if (m[2] === 'delete') {
    const c = callOf(lead.id)
    if (c && c.start_at > now) return json(res, 409, { error: 'This request has a call coming up. Cancel the call first, so the person is told.' }), true
    run('delete from leads where id = ?', lead.id)
    return json(res, 200, board(now)), true
  }
  if (m[2] === 'cancel') {
    if (!cancel(lead, 'Gully Labs', now)) return json(res, 409, { error: 'There is no call to cancel.' }), true
    void sendDue()
    return json(res, 200, board(now)), true
  }
  const nextAt = b.nextAt === undefined ? lead.next_at : String(b.nextAt)
  if (b.stage !== undefined && !has(STAGES, b.stage)) return json(res, 400, { error: 'No such column.' }), true
  if (nextAt && (!/^\d{4}-\d{2}-\d{2}$/.test(nextAt) || Number.isNaN(Date.parse(nextAt)) || addDays(nextAt, 0) !== nextAt)) return json(res, 400, { error: 'The date is not a date.' }), true
  const nextStep = b.nextStep === undefined ? lead.next_step : line(b.nextStep, 200)
  const note = block(b.note, 2000)
  tx(() => {
    if (b.stage !== undefined && b.stage !== lead.stage) { run('update leads set stage = ? where id = ?', b.stage, lead.id); event(lead.id, 'stage', `${STAGES[lead.stage]} to ${STAGES[b.stage]}`, now) }
    if (nextStep !== lead.next_step || nextAt !== lead.next_at) { run('update leads set next_step = ?, next_at = ? where id = ?', nextStep, nextAt, lead.id); event(lead.id, 'next', nextStep || nextAt ? `Next step: ${[nextStep, nextAt].filter(Boolean).join(', ')}` : 'Next step cleared', now) }
    if (note) event(lead.id, 'note', note, now)
  })
  return json(res, 200, board(now)), true
}

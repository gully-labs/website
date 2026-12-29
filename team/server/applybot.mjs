// Apply inside @GullyLabsBot (owner 2026-12-28, "why can't I apply in the bot?"). One question a message, four steps, each
// answer saved, so a person can stop and come back. Only three things leave the chat, each through golink.mjs into the
// phone's real browser: the Oriden sign-in, connecting X and the wallet signature.
//
//   1 Sign in          Oriden. The application belongs to that account; this Telegram account is tied to it only when
//                      the browser's code comes back from the same Telegram account.
//   2 About you        name, country, time zone, languages, what to help with
//   3 X and wallet     connect X, the verification post, the wallet. All three can be skipped, as on the web page.
//   4 Check and send   the answers, the rules, send
//
// Every rule stays in apply.mjs and is called from here: the form checks, the X minimums, one X and one wallet per
// person, the post check with its cap, the signature, the daily limits, and the owner's decision. An applicant is not on
// the team: nothing here reads a task, pay or a member, and the bot's team screens stay closed until the owner approved.
//
//   tables    apply_tg: one row a Telegram account: its application, the open question, the answers so far
//   buttons   tm:ap  tm:ap:<action>[:<value>]          a button from an older question never changes a later one
//   text      only while a question waits for typing (waitsForText), for 24 hours
import { countryName, cleanForm, connectAllowed, checkPost, clearWallet, HELP, RULE_LINES, RULES, again, intentUrl, postText, submit, submittedMail, unlinkX } from './apply.mjs'
import { Fail } from './core.mjs'
import { all, getSettings, one, run } from './db.mjs'
import { make } from './golink.mjs'
import { COOKIE_DAYS } from './referrals.mjs'
import { looksSecret } from '../web/secrets.js'
import { WORDS } from '../web/vendor/bip39-english.js'

const WORD_SET = new Set(WORDS.split(' '))

const ORDER = ['name', 'country', 'zone', 'langs', 'help', 'x', 'post', 'wallet', 'review']
const TYPED = new Set(['name', 'country', 'langs', 'xhandle', 'postlink'])
const WAIT_MS = 24 * 3_600_000
const DAY = 86_400_000
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s)
const short = (w) => `${w.slice(0, 6)}…${w.slice(-4)}`
const b = (text, act) => ({ text, callback_data: act ? `tm:ap:${act}` : 'tm:ap' })
const close = { text: 'Close', callback_data: 'tm:x' }
const day = (t) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric' }).format(t)

/* ------------------------------------------------------------ what is saved --- */

const row = (db, id) => one(db, 'select * from apply_tg where tg_user_id = ?', String(id)) ?? null
const appOf = (db, r) => (r?.application_id ? one(db, 'select * from applications where id = ?', r.application_id) : null) ?? null
const draftOf = (r) => {
  try {
    return JSON.parse(r?.draft ?? '{}')
  } catch {
    return {}
  }
}
function put(db, now, id, patch) {
  run(db, 'insert or ignore into apply_tg (tg_user_id, updated_at) values (?, ?)', String(id), now)
  for (const [k, v] of Object.entries({ ...patch, updated_at: now })) {
    if (!['application_id', 'at', 'draft', 'msg_id', 'asked_at', 'told', 'tries', 'ref', 'ref_at', 'updated_at'].includes(k)) throw new Error(k)
    run(db, `update apply_tg set ${k} = ? where tg_user_id = ?`, k === 'draft' ? JSON.stringify(v) : v, String(id))
  }
}
/** Does this person owe us a typed answer? The hub asks this, with the id only, before it passes any words on. */
export function waitsForText(db, now, tgId) {
  const r = row(db, tgId)
  return !!r && TYPED.has(r.at) && now - (r.asked_at ?? 0) <= WAIT_MS
}
/** After the browser: this Telegram account and this application belong together. Each has one of the other. */
export function bind(db, now, tgId, applicationId) {
  run(db, 'update apply_tg set application_id = null, at = null where application_id = ? and tg_user_id != ?', applicationId, String(tgId))
  const r = row(db, tgId)
  const same = r?.application_id === applicationId
  put(db, now, tgId, { application_id: applicationId, ...(same ? {} : { draft: r?.application_id ? {} : draftOf(r), told: null, tries: 0 }) })
  run(db, 'insert into audit (ts, actor_id, action, target, detail) values (?,?,?,?,?)', now, null, 'apply.tg_bound', String(applicationId), null)
}
/** A teammate's link opened in the chat (?start=ref-<code>, referrals.mjs). The first one is kept, as long as in a browser. */
export const refOf = (db, now, tgId) => {
  const r = row(db, tgId)
  return r?.ref && now - r.ref_at <= COOKIE_DAYS * DAY ? r.ref : null
}
export const noteRef = (db, now, tgId, code) => refOf(db, now, tgId) || put(db, now, tgId, { ref: code, ref_at: now })
export const applicationOf = (db, tgId) => appOf(db, row(db, tgId))
export const telegramOf = (db, applicationId) => one(db, 'select tg_user_id from apply_tg where application_id = ?', applicationId)?.tg_user_id ?? null

/* ------------------------------------------------------------ the answers --- */

const FILL = { name: 'Ada', country: 'US', timeZone: 'UTC', languages: 'English', x: 'ada', telegram: '', help: ['posts'], rules: true }
/** One answer through the form's own checks (cleanForm). -> the clean value; throws the form's own sentence. */
const checked = (field, value) => cleanForm({ ...FILL, [field]: value })[field]

const ALSO = { usa: 'US', america: 'US', 'united states of america': 'US', uk: 'GB', england: 'GB', scotland: 'GB', wales: 'GB', 'great britain': 'GB', uae: 'AE', emirates: 'AE', holland: 'NL', turkey: 'TR', 'ivory coast': 'CI', 'south korea': 'KR', korea: 'KR', czechia: 'CZ', 'czech republic': 'CZ', drc: 'CD' }
const plain = (s) => String(s).normalize('NFD').replace(/\p{M}/gu, '').replace(/&/g, 'and').replace(/[^\p{L} ]/gu, ' ').replace(/\s+/g, ' ').trim().toLowerCase()
const COUNTRIES = (() => {
  const out = []
  const seen = new Set()
  for (let x = 65; x <= 90; x++) for (let y = 65; y <= 90; y++) {
    const cc = String.fromCharCode(x, y)
    const n = countryName(cc)
    if (n && !seen.has(n)) (seen.add(n), out.push([cc, n, plain(n)]))
  }
  return out
})()
/** What a person typed for their country -> { cc } or { near: [[cc, name]] } (at most 5). */
export function countryFrom(text) {
  const q = plain(text).slice(0, 60)
  if (!q) return { near: [] }
  const code = String(text).trim()
  if (/^[A-Z]{2}$/.test(code) && !ALSO[q] && countryName(code)) return { cc: code }
  const cc = ALSO[q] ?? COUNTRIES.find(([, , p]) => p === q)?.[0]
  if (cc) return { cc }
  const has = COUNTRIES.filter(([, , p]) => q.length >= 3 && (p.startsWith(q) || p.includes(q) || q.includes(p)))
  return has.length === 1 ? { cc: has[0][0] } : { near: has.slice(0, 5).map(([c, n]) => [c, n]) }
}
/** The clocks of a country: one zone for each time of day it shows now, earliest first. */
export function zonesOf(cc, now) {
  let list = []
  try {
    const l = new Intl.Locale(`und-${cc}`)
    list = (l.getTimeZones?.() ?? l.timeZones ?? []).slice()
  } catch {
    list = []
  }
  const offset = (z) => new Intl.DateTimeFormat('en-US', { timeZone: z, timeZoneName: 'longOffset' }).formatToParts(now).find((p) => p.type === 'timeZoneName')?.value ?? ''
  const mins = (o) => {
    const m = /^GMT([+-])(\d\d):(\d\d)$/.exec(o)
    return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 0
  }
  const by = new Map()
  // the name people know: a big city, not "America/Indiana/Knox"
  for (const z of list.sort((p, q) => p.split('/').length - q.split('/').length)) {
    const o = offset(z)
    if (!by.has(o)) by.set(o, z)
  }
  return [...by].sort((p, q) => mins(p[0]) - mins(q[0])).map(([, z]) => z)
}
const KNOWN_CITY = { 'America/Adak': 'Hawaii-Aleutian' }
export const zoneLabel = (z, now) => `${KNOWN_CITY[z] ?? z.split('/').at(-1).replaceAll('_', ' ')}, ${new Intl.DateTimeFormat('en-US', { timeZone: z, hour: 'numeric', minute: '2-digit' }).format(now)}`

/* ------------------------------------------------------------- the screens --- */

const STEP = { signin: 1, name: 2, country: 2, zone: 2, langs: 2, help: 2, x: 3, xhandle: 3, post: 3, postlink: 3, wallet: 3, review: 4, rules: 4 }
const head = (at) => `<b>Apply</b>  Step ${STEP[at]} of 4`
const nav = (back) => [...(back ? [b('Back', 'b')] : []), b('Cancel', 'x')]
const card = (id, lines, keyboard) => ({ id: `apply:${id}`, text: lines.filter(Boolean).join('\n'), keyboard })

const asked = (c, q) =>
  q === 'post' ? !!c.app.x_user_id && !c.app.x_verified_at
  : q === 'wallet' ? !!c.app.x_verified_at
  : true
const has = (c, q) => {
  const d = c.draft
  if (q === 'name') return !!d.name
  if (q === 'country') return !!d.country
  if (q === 'zone') return !!d.timeZone
  if (q === 'langs') return !!d.languages
  if (q === 'help') return !!d.help?.length && !d.picking
  if (q === 'x') return !!c.app.x_user_id || !!d.x || !!d.noX
  if (q === 'post') return !!d.noPost
  if (q === 'wallet') return !!c.app.wallet || !!d.noWallet
  return false
}
/** The first question that still needs an answer. */
const nextOpen = (c) => ORDER.find((q) => q === 'review' || (asked(c, q) && !has(c, q)))
const prevOf = (c, at) => {
  const i = ORDER.indexOf({ xhandle: 'x', postlink: 'post', rules: 'review' }[at] ?? at)
  if (at === 'xhandle' || at === 'postlink' || at === 'rules') return ORDER[i]
  return ORDER.slice(0, i).filter((q) => asked(c, q)).at(-1) ?? null
}
const keep = (label) => [b(`Keep ${cut(label, 24)}`, 'k')]
const xShown = (c) => (c.app?.x_user_id ? c.app.x_shown || c.app.x_handle : c.draft.x || null)

/** The screen for where this person stands. `c`: see context() below. May throw a Fail when no more links can be made. */
function screenOf(c) {
  const { app, draft: d, note } = c
  const n = note ? esc(cut(note, 170)) : null
  if (!c.r || (c.r.at === null && !app)) {
    return c.open
      ? card('start', ['<b>Join the team</b>', 'Small jobs on real products, checked by people.', refOf(c.db, c.now, c.user.id) ? 'A person on the team sent you the link. Four short steps, here in the chat.' : 'Four short steps, here in the chat. You can stop and come back.'], [[b('Apply', 'go')], [{ text: 'I am on the team', callback_data: 'tm:link' }], [close]])
      : card('closed', ['<b>Join the team</b>', 'Applications are closed right now.'], [[{ text: 'I am on the team', callback_data: 'tm:link' }], [close]])
  }
  if (app && app.status !== 'draft') return statusScreen(c)
  const at = c.r.at
  if (at === null) return card('paused', ['<b>Your application is saved</b>', 'It is not sent yet. Go on whenever you like.'], [[b('Go on', 'go')], [close]])
  if (at === 'signin' || !app) return card('signin', [head('signin'), n ?? 'Sign in with Oriden, or make your free account there.', 'It opens in your own browser, where your passkey works.'], [[{ text: 'Sign in', web_app: { url: c.link('apply') } }], nav(false)])
  const back = !!prevOf(c, at)
  switch (at) {
    case 'name': {
      const old = d.name || (() => { try { return checked('name', app.name) } catch { return null } })()
      return card('name', [head(at), n, 'What is your name? Type it here.'], [...(old ? [keep(old)] : []), nav(back)])
    }
    case 'country':
      return card('country', [head(at), n, d.near?.length ? 'Which one is it? Or type it again.' : 'Which country do you live in? Type it here.'], [...(d.near ?? []).map(([cc, name]) => [b(cut(name, 34), `c:${cc}`)]), ...(d.country && !d.near?.length ? [keep(countryName(d.country))] : []), nav(back)])
    case 'zone':
      return card('zone', [head(at), n, 'What time is it where you are?'], [...zonesOf(d.country, c.now).slice(0, 12).map((z) => [b(zoneLabel(z, c.now), `z:${z}`)]), nav(back)])
    case 'langs':
      return card('langs', [head(at), n, 'Which languages do you speak? Type them here, with commas.'], [...(d.languages ? [keep(d.languages)] : []), nav(back)])
    case 'help': {
      const on = new Set(d.help ?? [])
      return card('help', [head(at), n, 'What do you want to help with? Tap all that fit, then Done.'], [...Object.entries(HELP).map(([id, w]) => [b(`${on.has(id) ? '✓ ' : ''}${w}`, `h:${id}`)]), [b('Done', 'hd')], nav(back)])
    }
    case 'x': {
      if (app.x_user_id) return card('x-on', [head(at), n, `X is connected: @${esc(xShown(c))}.`], [[b('Keep it', 'k')], [b('Use another account', 'xd')], nav(back)])
      const may = !!c.username || !!d.x
      if (!c.xOn) return card('x-off', [head(at), n, may ? 'What is your X handle? You can skip this.' : 'What is your X handle? We need X or a Telegram username.'], [[b('Type my X handle', 'xt')], ...(may ? [[b('Skip', 's')]] : []), nav(back)])
      return card('x', [head(at), n ?? 'Connect X to show that the account is yours.', may ? 'You can also type the handle, or skip this.' : 'Or type the handle. We need X or a Telegram username.'], [[{ text: 'Connect X', web_app: { url: c.link('x') } }], [b('Type my X handle', 'xt'), ...(may ? [b('Skip', 's')] : [])], nav(back)])
    }
    case 'xhandle':
      return card('xhandle', [head(at), n, 'Type your X handle, for example @yourname.'], [nav(true)])
    case 'post':
      return card('post', [head(at), n ?? `Post the prepared text from @${esc(xShown(c))}. Keep the code ${esc(app.verify_code)} in it.`, 'Then tap Check my post.'], [[{ text: 'Open the post on X', url: intentUrl(postText(app.verify_code, c.env)) }], [b('Check my post', 'pc')], [b('Paste the link', 'pl'), b('Skip', 's')], nav(back)])
    case 'postlink':
      return card('postlink', [head(at), n, 'Paste the link to your post here.'], [nav(true)])
    case 'wallet':
      if (app.wallet) return card('wallet-on', [head(at), n, `Pay would go to ${esc(short(app.wallet))}. Is that your wallet?`], [[b('Yes, keep it', 'k')], [b('Use another wallet', 'wd')], nav(back)])
      return card('wallet', [head(at), n ?? 'Sign one free message with the wallet you want to be paid to. Nothing is sent.', 'Never type a seed phrase or key in any chat.'], [[{ text: 'Sign with my wallet', web_app: { url: c.link('wallet') } }], [b('Skip', 's')], nav(back)])
    case 'rules':
      return card('rules', [head(at), n, ...RULE_LINES.map((r) => `• ${esc(r)}`), `<a href="${esc(c.base)}/terms.html">The full terms</a>`], [[b('I agree, send', 'send')], nav(true)])
    default: {
      const f = [
        ['Name', d.name], ['Country', countryName(d.country)], ['Time zone', String(d.timeZone ?? '').replaceAll('_', ' ')], ['Languages', d.languages],
        ['Help with', (d.help ?? []).map((h) => HELP[h]).join(', ')], ['X', xShown(c) ? `@${xShown(c)}${app.x_verified_at ? ', checked' : app.x_user_id ? ', connected' : ''}` : null], ['Telegram', c.username ? `@${c.username}` : null], ['Wallet', app.wallet ? short(app.wallet) : null],
      ].filter(([, v]) => v)
      if (d.change) return card('change', [head('review'), 'What do you want to change?'], [...ORDER.filter((q) => q !== 'review' && q !== 'post' && asked(c, q)).map((q) => [b({ name: 'Name', country: 'Country', zone: 'Time zone', langs: 'Languages', help: 'What I help with', x: 'X', wallet: 'Wallet' }[q], `q:${q}`)]), nav(true)])
      return card('review', [head('review'), n ?? 'Is this right? The owner reads it and decides.', '', ...f.map(([k, v]) => `${k}: ${esc(v)}`)], [[b('Yes, next', 'ok')], [b('Change something', 'ch')], nav(false)])
    }
  }
}
function statusScreen(c) {
  const a = c.app
  if (a.status === 'submitted') return card('waiting', ['<b>Waiting for review</b>', `Sent ${day(a.submitted_at)}. The owner reads it and decides.`, 'The answer comes here.'], [[{ text: 'Write to us', callback_data: 'ct!' }], [close]])
  if (a.status === 'approved') return card('approved', ['<b>You are on the team</b>', 'Your application was approved.', c.linkedElsewhere ? 'Your account is linked to another Telegram already.' : c.unlinked ? 'This chat was unlinked. Sign in once to link it again.' : 'Next: open your tasks.'], c.linkedElsewhere ? [[close]] : c.unlinked ? [[{ text: 'Sign in', web_app: { url: c.link('team') } }], [close]] : [[b('Open my tasks', 'in')], [close]])
  const from = a.decided_at + RULES.reapplyDays * DAY
  return card('rejected', ['<b>Not this time</b>', a.reason ? `Reason: ${esc(a.reason)}` : 'Your application was not accepted.', c.now >= from ? 'You can apply again now.' : `You can apply again from ${day(from)}.`], [[c.now >= from ? b('Apply again', 'again') : { text: 'Write to us', callback_data: 'ct!' }], [close]])
}

/* ------------------------------------------------------------- the presses --- */

/** Everything a screen reads. `opt`: { base, xl, env, xFetch } from the portal. */
function context(db, now, user, opt) {
  const r = row(db, user.id)
  const app = appOf(db, r)
  const m = app?.status === 'approved' && app.member_id ? one(db, 'select tg_user_id from members where id = ?', app.member_id) : null
  const step = (s) => make(db, now, user, s, opt.base, app?.id ?? null)
  return { db, now, user, r, app, draft: draftOf(r), username: typeof user.username === 'string' && /^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(user.username) ? user.username : null, open: getSettings(db).apply_open === 1, xOn: !!opt.xl?.configured, env: opt.env, base: opt.base, link: step, unlinked: !!m && !m.tg_user_id && !!one(db, "select 1 from audit where action in ('tg.link', 'tg.unlink') and target = ?", String(app.member_id)), linkedElsewhere: !!m?.tg_user_id && String(m.tg_user_id) !== String(user.id), note: null }
}
/** The screen as it stands, with nothing changed. */
export function current(db, now, user, opt, note = null) {
  const c = context(db, now, user, opt)
  c.note = note
  try {
    return screenOf(c)
  } catch (e) {
    if (!(e instanceof Fail)) throw e
    return card('slow', ['<b>Apply</b>', esc(cut(e.message, 170))], [[b('Try again')], nav(false)])
  }
}

/**
 * One press or one typed answer. -> { view, toast, home, linked }. What is typed or pressed is used only for the
 * question that is open now; anything else shows that question again.
 */
export async function act(db, now, user, { action = '', value = '', text = null }, opt) {
  const c = context(db, now, user, opt)
  const id = user.id
  const at = c.r?.at ?? null
  const to = (q, draft = c.draft) => put(db, now, id, { at: q, asked_at: now, draft })
  /** An answer is in: on to the first question still open. */
  const answer = (patch) => {
    c.draft = { ...c.draft, ...patch }
    delete c.draft.change
    put(db, now, id, { draft: c.draft })
    c.app = appOf(db, row(db, id))
    to(nextOpen(c))
  }
  const out = (note = null, more = {}) => ({ view: current(db, now, user, opt, note), toast: null, ...more })
  try {
    if (action === 'go' || (action === '' && text === null && c.app?.status === 'draft' && at === null && c.r)) {
      if (!c.open && !c.app) return out()
      if (!c.app) to('signin')
      else if (c.app.status === 'draft') to(nextOpen(c))
      return out()
    }
    if (action === 'in') {
      if (c.app?.status !== 'approved' || !c.app.member_id) return out()
      const m = one(db, "select * from members where id = ? and status = 'active' and sub = ?", c.app.member_id, c.app.sub)
      // linked before and not now, whatever ended it: only a fresh sign-in links again (golink.mjs): an old chat never lets itself back in
      if (!m || c.linkedElsewhere || c.unlinked) return out()
      opt.link(db, now, m, { id: String(id), username: c.username })
      return { view: null, toast: 'Linked.', linked: true }
    }
    if (action === 'again' && c.app?.status === 'rejected') {
      again(db, now, c.app)
      put(db, now, id, { told: null, tries: 0 })
      c.app = applicationOf(db, id)
      to(nextOpen({ ...c, draft: (c.draft = { ...c.draft, x: undefined, noX: undefined, noPost: undefined, noWallet: undefined }) }))
      return out()
    }
    if (action === 'x') {
      if (c.r) put(db, now, id, { at: null })
      const draft = c.app?.status === 'draft'
      return draft ? out(null, { toast: 'Saved. Come back any time.' }) : { view: { id: 'apply:left', text: 'Nothing was sent.', keyboard: [[b('Apply'), close]] }, toast: null }
    }
    if (!c.app || c.app.status !== 'draft') return out()
    if (text !== null) {
      const t = String(text).slice(0, 1000)
      if (looksSecret(t, WORD_SET)) return out('That looks like a key or a seed phrase. Never type one in a chat. Delete your message.')
      if (at === 'name') answer({ name: checked('name', t) })
      else if (at === 'langs') answer({ languages: checked('languages', t) })
      else if (at === 'country') {
        const f = countryFrom(t)
        if (!f.cc) {
          to('country', { ...c.draft, near: f.near })
          return out(f.near.length ? null : 'I do not know that country. Try its English name.')
        }
        country(f.cc)
      } else if (at === 'xhandle') answer({ x: checked('x', t) || bad('Type your X handle, for example @yourname.'), noX: undefined })
      else if (at === 'postlink') return await post(t)
      return out()
    }
    if (action === 'b') {
      if (c.draft.change) (delete c.draft.change, to('review'))
      else if (prevOf(c, at)) to(prevOf(c, at), { ...c.draft, near: undefined })
    } else if (action === 'k') {
      if (at === 'name') answer({ name: c.draft.name || checked('name', c.app.name) })
      else if (['country', 'langs', 'x', 'wallet'].includes(at) && has(c, at)) forward()
    } else if (action === 's' && ['x', 'post', 'wallet'].includes(at)) {
      if (at === 'x' && !c.username) return out('We need your X handle or a Telegram username.')
      answer(at === 'x' ? { noX: true, x: undefined } : at === 'post' ? { noPost: true } : { noWallet: true })
    } else if (action === 'c' && at === 'country' && countryName(value)) country(value)
    else if (action === 'z' && at === 'zone' && zonesOf(c.draft.country, now).includes(value)) answer({ timeZone: value })
    else if (action === 'h' && at === 'help' && Object.hasOwn(HELP, value)) {
      const on = new Set(c.draft.help ?? [])
      if (!on.delete(value)) on.add(value)
      put(db, now, id, { draft: { ...c.draft, help: [...on], picking: true } })
    } else if (action === 'hd' && at === 'help') answer({ help: checked('help', c.draft.help), picking: undefined })
    else if (action === 'xt' && at === 'x') to('xhandle')
    else if (action === 'xd' && at === 'x') (opt.xl?.drop(c.app.id), unlinkX(db, now, c.app), to('x', { ...c.draft, noX: undefined, noPost: undefined, noWallet: undefined }))
    else if (action === 'wd' && at === 'wallet') (clearWallet(db, now, c.app), to('wallet', { ...c.draft, noWallet: undefined }))
    else if (action === 'pl' && at === 'post') to('postlink')
    else if (action === 'pc' && at === 'post') return await post(null)
    else if (action === 'ch' && at === 'review') put(db, now, id, { draft: { ...c.draft, change: true } })
    else if (action === 'q' && at === 'review' && ORDER.includes(value) && value !== 'review' && asked(c, value)) (delete c.draft.change, to(value))
    else if (action === 'ok' && at === 'review') to('rules')
    else if (action === 'send' && at === 'rules') {
      const d = c.draft
      const sent = submit(db, now, c.app, { form: { name: d.name, country: d.country, timeZone: d.timeZone, languages: d.languages, help: d.help, x: xShown(c) ?? '', telegram: c.username ?? '', rules: true } })
      put(db, now, id, { at: null, told: null, tries: 0 })
      const mail = submittedMail(db, sent, opt.base)
      if (mail) Promise.resolve(opt.mail?.(...mail)).catch(() => {}) // it is in the queue whatever the mail does
      return out(null, { toast: 'Sent.' })
    }
    return out()
  } catch (e) {
    if (!(e instanceof Fail)) throw e
    // the form names the field that is wrong: that question opens again with the form's own words
    const q = at === 'rules' ? { name: 'name', country: 'country', timeZone: 'zone', languages: 'langs', help: 'help', x: 'x', telegram: 'x' }[e.field] : null
    if (q) to(q)
    return out(e.message)
  }

  function bad(m) {
    throw new Fail(400, 'bad_form', m)
  }
  /** Keep: the next question in order that still needs one, looking from here on. */
  function forward() {
    delete c.draft.change
    to(nextOpen(c), { ...c.draft, near: undefined })
  }
  function country(cc) {
    const zones = zonesOf(cc, now)
    // a country with one clock needs no question
    answer({ country: cc, near: undefined, timeZone: zones.length === 1 ? zones[0] : c.draft.country === cc ? c.draft.timeZone : undefined })
  }
  async function post(link) {
    const r = await checkPost(db, now, c.app, { url: link ?? undefined, x: opt.xl, fetchImpl: opt.xFetch })
    if (r.found) {
      answer({ noPost: undefined })
      return out(null, { toast: 'Found it.' })
    }
    to(r.needLink ? 'postlink' : link ? 'postlink' : 'post')
    return out(r.why ?? 'Not found yet.')
  }
}

/** X may be connected now (the browser asks before it goes to X). Throws the plain reason when it may not. */
export const xAllowed = (db, now, app) => connectAllowed(db, now, app)

/** After a step in the browser: the application changed, so the open question moves on. -> the Telegram id, or null */
export function advance(db, now, applicationId) {
  const id = telegramOf(db, applicationId)
  const r = id && row(db, id)
  if (!r) return null
  const app = appOf(db, r)
  if (app?.status !== 'draft') return id
  const c = { app, draft: draftOf(r) }
  if (app.x_user_id) (delete c.draft.noX, delete c.draft.x)
  put(db, now, id, { draft: c.draft, at: app.wallet && r.at === 'wallet' ? 'wallet' : nextOpen(c), asked_at: now })
  return id
}
export const cardId = (db, tgId) => row(db, tgId)?.msg_id ?? null
export const setCard = (db, now, tgId, id) => row(db, tgId) && put(db, now, tgId, { msg_id: id })

/* ------------------------------------------------------------- the decision --- */

/** Applications the owner decided whose applicant has not been told here yet. The state is saved, so a restart loses none. */
export const toTell = (db) => all(db, "select t.tg_user_id, t.tries, a.id, a.status, a.decided_at from apply_tg t join applications a on a.id = t.application_id where a.status in ('approved','rejected') and coalesce(t.told, '') != a.status || ':' || a.decided_at and t.tries < 5 limit 25")
export const told = (db, now, tgId, a) => put(db, now, tgId, { told: `${a.status}:${a.decided_at}`, tries: 0 })
export const notTold = (db, now, tgId, tries) => put(db, now, tgId, { tries })

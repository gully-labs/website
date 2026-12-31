// Team portal rules: people, tasks, listings, forum texts, tracked links, points and payouts.
// Pure functions over the database (db.mjs) so every rule has a test (team/scripts/test-*.mjs). No HTTP here.
import { assetByKey, fmtUnits } from './prices.mjs'
import crypto from 'node:crypto'
import { all, DEFAULT_SETTINGS, getSettings, one, ROLES, run, TEMPLATES, tx } from './db.mjs'
import { bannedHits } from './phrases.mjs'
import { isDisposable } from './disposable.mjs'
import { PRODUCTS, productById } from './products.mjs'
import { costLabel, gateOf, siteCost, siteInfo } from './listings.mjs'
import { kindFor, normHandle, rateCheck, xPostId } from './verify.mjs'
import { CONNECTION_LINE, earnsNothing, engagementHits } from './taskrules.mjs'
import { addDays, laDay, startOfDay, weekday } from './time.mjs'
import { CHAIN_TEMPLATES, chainsFor, isChainTemplate, isOpen, parseProof } from './onchain.mjs'
import { stepLines, stepsOf } from './steplinks.mjs'

export class Fail extends Error {
  constructor(status, code, message) {
    super(message)
    Object.assign(this, { status, code })
  }
}
export const fail = (status, code, message) => {
  throw new Fail(status, code, message)
}

export const DAY = 86_400_000
export const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex')
const HASH_SALT = process.env.TEAM_HASH_SALT || 'gully-team'
/** A salted hash of an IP, device or account id: enough to compare two, never the value itself. */
export const tag = (v) => (v ? sha(`${HASH_SALT}:${String(v).trim().toLowerCase()}`).slice(0, 32) : null)
export const laMonth = (ts) => laDay(ts).slice(0, 7)
const str = (v, max, name, { required = true } = {}) => {
  const s = String(v ?? '').trim()
  if (!s && required) fail(400, 'missing', `${name} is needed.`)
  if (s.length > max) fail(400, 'too_long', `${name} is too long (${max} characters at most).`)
  return s
}
const email = (v) => {
  const s = str(v, 254, 'Email').toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/.test(s)) fail(400, 'bad_email', 'That email address does not look right.')
  return s
}
export function httpUrl(v, name = 'Link') {
  const s = str(v, 2000, name)
  let u
  try {
    u = new URL(s)
  } catch {
    fail(400, 'bad_url', `${name} must be a full web address (https://…).`)
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') fail(400, 'bad_url', `${name} must start with https://.`)
  return u
}
/** The site a link belongs to: host without www., lower case. Duplicate checks compare this. */
export const siteOf = (v) => {
  const s = String(v ?? '').trim().toLowerCase()
  if (!s) return ''
  try {
    return new URL(s.includes('://') ? s : `https://${s}`).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}
const product = (v) => productById(String(v ?? '')) ?? fail(400, 'bad_product', 'Pick a product from the list.')

export function audit(db, now, actorId, action, target = null, detail = null) {
  run(db, 'insert into audit (ts, actor_id, action, target, detail) values (?,?,?,?,?)', now, actorId ?? null, action, target == null ? null : String(target), detail == null ? null : JSON.stringify(detail))
}

/* ------------------------------------------------------------------ roles --- */

const isOwner = (m) => m.role === 'owner'
const isManager = (m) => m.role === 'owner' || m.role === 'lead'
// Which areas each role opens. The server checks this on every call; the menu reads the same table.
export const AREAS = Object.freeze({
  home: ROLES,
  messages: ROLES,
  announcements: ROLES,
  group: ROLES,
  ask: ROLES,
  tasks: ROLES,
  learn: ROLES,
  listings: ['owner', 'lead', 'staff', 'seo'],
  articles: ['owner', 'lead', 'staff', 'seo'],
  posts: ['owner', 'lead', 'staff', 'ambassador'],
  share: ROLES,
  refer: ROLES,
  brand: ROLES,
  week: ROLES,
  points: ['owner', 'ambassador'],
  claims: ROLES,
  seo: ['owner', 'lead', 'seo'],
  me: ROLES,
  people: ['owner'],
  applications: ['owner'],
  routines: ['owner'],
  payouts: ['owner'],
  pay: ['owner'],
  accounting: ['owner'],
  settings: ['owner'],
  audit: ['owner'],
})
export const canOpen = (m, area) => !!AREAS[area]?.includes(m.role)
export function need(m, area) {
  if (!canOpen(m, area)) fail(403, 'forbidden', 'Your role does not open this page.')
}
export const needOwner = (m) => isOwner(m) || fail(403, 'forbidden', 'Only the owner can do this.')
const needManager = (m) => isManager(m) || fail(403, 'forbidden', 'Only a lead or the owner can do this.')

/* ----------------------------------------------------------------- people --- */

const publicMember = (m) => m && { id: m.id, email: m.email, name: m.name, role: m.role, status: m.status, wallet: m.wallet, walletVerified: !!m.wallet_verified_at, payoutWallet: m.payout_wallet ?? null, payoutWalletAt: m.payout_wallet_at ?? null, payCentsMonth: Number(m.pay_cents_month || 0), xHandle: m.x_handle ?? null, refCode: m.ref_code, invitedAt: m.invited_at, joinedAt: m.joined_at, removedAt: m.removed_at, tourDone: !!m.tour_done_at }
const newRef = () => crypto.randomBytes(5).toString('base64url').replace(/[-_]/g, 'x').toLowerCase()

/** The owner account always exists. OWNER_SUB is the Oriden sub of the owner admin (never an email match). */
export function ensureOwner(db, now, { sub, email: mail = 'owner@gullylabs.xyz', name = '' }) {
  if (!sub) return null
  const have = one(db, 'select * from members where sub = ?', sub)
  if (have) {
    if (have.role !== 'owner' || have.status !== 'active') run(db, "update members set role = 'owner', status = 'active', removed_at = null where id = ?", have.id)
    return have.id
  }
  const r = run(db, "insert into members (email, name, role, status, sub, ref_code, invited_at, joined_at) values (?,?,'owner','active',?,?,?,?)", mail, name, sub, newRef(), now, now)
  return Number(r.lastInsertRowid)
}

export function invite(db, now, actor, body) {
  needOwner(actor)
  const mail = email(body.email)
  const role = ROLES.includes(body.role) && body.role !== 'owner' ? body.role : fail(400, 'bad_role', 'Pick a role: Employee, SEO, Ambassador or Admin.')
  const name = str(body.name, 80, 'Name', { required: false })
  const have = one(db, 'select * from members where email = ?', mail)
  if (have && have.status !== 'removed') fail(409, 'already_added', 'This person is already on the team.')
  let id
  if (have) {
    // A removed person invited again starts fresh: the old Oriden link is cleared, so the invite email decides again.
    // The old Telegram link goes too: it signs people in (tgsession.mjs).
    run(db, "update members set role = ?, name = ?, status = 'invited', sub = null, tg_user_id = null, tg_username = null, tg_linked_at = null, invited_by = ?, invited_at = ?, joined_at = null, removed_at = null where id = ?", role, name || have.name, actor.id, now, have.id)
    id = have.id
  } else {
    id = Number(run(db, 'insert into members (email, name, role, ref_code, invited_by, invited_at) values (?,?,?,?,?,?)', mail, name, role, newRef(), actor.id, now).lastInsertRowid)
  }
  if (have?.tg_user_id) audit(db, now, actor.id, 'tg.unlink', id, { why: 'invited_again' })
  audit(db, now, actor.id, 'member.invite', id, { role })
  return publicMember(one(db, 'select * from members where id = ?', id))
}

export function setRole(db, now, actor, id, role) {
  needOwner(actor)
  const m = one(db, 'select * from members where id = ?', id) ?? fail(404, 'not_found', 'No such person.')
  if (m.role === 'owner') fail(400, 'owner_fixed', "The owner's role cannot be changed.")
  if (!ROLES.includes(role) || role === 'owner') fail(400, 'bad_role', 'Pick a role: Employee, SEO, Ambassador or Admin.')
  run(db, 'update members set role = ? where id = ?', role, id)
  audit(db, now, actor.id, 'member.role', id, { from: m.role, to: role })
}

/** One click: the person is removed and every session they have ends in the same write. */
export function removeMember(db, now, actor, id) {
  needOwner(actor)
  const m = one(db, 'select * from members where id = ?', id) ?? fail(404, 'not_found', 'No such person.')
  if (m.role === 'owner') fail(400, 'owner_fixed', 'The owner cannot be removed.')
  const ended = tx(db, () => {
    run(db, "update members set status = 'removed', removed_at = ? where id = ?", now, id)
    const n = run(db, 'delete from sessions where member_id = ?', id).changes
    // Open work goes back to the board so nothing is lost with the person.
    run(db, "update tasks set assignee_id = null where assignee_id = ? and status = 'open'", id)
    return Number(n)
  })
  audit(db, now, actor.id, 'member.remove', id, { sessionsEnded: ended })
  return { sessionsEnded: ended }
}

/**
 * Sign-in: an Oriden account is let in when its sub is already linked to an active member, or when its VERIFIED email
 * matches an open invite (the invite is then bound to that sub for good). Anyone else is refused.
 */
export function memberForSignIn(db, now, { sub, email: mail, emailVerified, name }) {
  if (!sub) return null
  let m = one(db, 'select * from members where sub = ?', sub)
  if (!m && mail && emailVerified) {
    const inv = one(db, "select * from members where email = ? and status = 'invited' and sub is null", String(mail).trim().toLowerCase())
    if (inv) {
      run(db, "update members set sub = ?, status = 'active', joined_at = ?, name = case when name = '' then ? else name end where id = ?", sub, now, String(name ?? '').slice(0, 80), inv.id)
      audit(db, now, inv.id, 'member.join', inv.id)
      m = one(db, 'select * from members where id = ?', inv.id)
    }
  }
  if (!m || m.status !== 'active') return null
  // The owner row starts with placeholders (name "Owner", owner@gullylabs.xyz): the first sign-in fills in the real
  // Oriden display name and verified email, so the account footer shows who is signed in, not "Owner / Owner".
  const nm = String(name ?? '').trim().slice(0, 80)
  if (nm && (m.name === '' || m.name === 'Owner')) run(db, 'update members set name = ? where id = ?', nm, m.id)
  const em = String(mail ?? '').trim().toLowerCase()
  if (em && emailVerified && m.email === 'owner@gullylabs.xyz' && !one(db, 'select id from members where email = ?', em)) run(db, 'update members set email = ? where id = ?', em, m.id)
  return one(db, 'select * from members where id = ?', m.id)
}

export function listMembers(db, actor) {
  needOwner(actor)
  return all(db, 'select * from members order by status = \'removed\', role, name, email').map(publicMember)
}
/** Names for the assignee picker: leads and the owner only, and only active people. */
export function assignable(db, actor) {
  needManager(actor)
  return all(db, "select id, name, email, role from members where status = 'active' order by name, email")
}
export const me = (m) => publicMember(m)

/** Some Oriden accounts have a cut wallet address for a name: that is not what a person is called. */
const NOT_A_NAME = /^(?:0x[0-9a-f]|owner$|[^\s@]+@)/i
/** What to call somebody: the first word of their name, else the first name Telegram gives, else nothing. */
export function callName(name, telegramFirst = null) {
  for (const n of [name, telegramFirst]) {
    const w = String(n ?? '').trim().split(/\s+/)[0]
    if (w && !NOT_A_NAME.test(w)) return w.length > 24 ? `${w.slice(0, 23)}…` : w
  }
  return null
}

/* --------------------------------------------------------------- sessions --- */

/** `via`: how they signed in, 'oriden' or 'telegram' (tgsession.mjs: fewer rights). */
/** Where a session is kept. One made by Telegram has its own prefix: code from before 2026-12-29 looks under the plain
 *  hash, finds nothing and asks for a sign-in, so putting an older version back never turns it into a full session. */
const sid = (token, via) => (via === 'telegram' ? `tg:${sha(token)}` : sha(token))
export function createSession(db, now, memberId, via = 'oriden') {
  const token = crypto.randomBytes(32).toString('base64url')
  const csrf = crypto.randomBytes(24).toString('base64url')
  run(db, 'insert into sessions (id, member_id, csrf, created, seen, via) values (?,?,?,?,?,?)', sid(token, via), memberId, csrf, now, now, via)
  audit(db, now, memberId, 'session.start', memberId)
  return { token, csrf }
}
const SESSION_MS = 12 * 3_600_000
const IDLE_MS = 2 * 3_600_000
/** Over: 12 hours after sign-in, or 2 hours without use. */
export const sessionOver = (now, s) => now - s.created > SESSION_MS || now - s.seen > IDLE_MS
/** touch: false for what a page asks by itself: a page nobody is using must not keep its own session alive. */
export function sessionMember(db, now, token, { touch = true } = {}) {
  if (typeof token !== 'string' || token.length < 20 || token.length > 100) return null
  const s = one(db, 'select * from sessions where id in (?, ?)', sid(token), sid(token, 'telegram'))
  if (!s) return null
  const id = s.id
  if (sessionOver(now, s)) {
    run(db, 'delete from sessions where id = ?', id)
    return null
  }
  const m = one(db, 'select * from members where id = ?', s.member_id)
  if (!m || m.status !== 'active') {
    run(db, 'delete from sessions where member_id = ?', s.member_id)
    return null
  }
  if (touch && now - s.seen > 60_000) run(db, 'update sessions set seen = ? where id = ?', now, id)
  return { id, member: m, csrf: s.csrf, via: s.via }
}
export function endSession(db, token) {
  if (typeof token === 'string') run(db, 'delete from sessions where id in (?, ?)', sid(token), sid(token, 'telegram'))
}

/* ------------------------------------------------------------------ tasks --- */

const TASK_COLS = 't.*, m.name as assignee_name, m.email as assignee_email'
const taskView = (t, now) =>
  t && {
    id: t.id,
    template: t.template,
    title: t.title,
    product: t.product,
    site: t.site,
    details: t.details,
    assigneeId: t.assignee_id,
    assignee: t.assignee_name || t.assignee_email || null,
    createdAt: t.created_at,
    dueAt: t.due_at,
    status: t.closed_at ? 'missed' : t.status,
    overdue: !t.closed_at && !!t.due_at && t.due_at < now && (t.status === 'open' || t.status === 'rejected'),
    // routine tasks: day or week, how long it takes, what proof it needs and what is ticked before it is sent
    practice: t.period === 'practice',
    routine: t.routine_id || t.period === 'practice' ? { id: t.routine_id, day: t.routine_day, period: t.period, minutes: t.minutes, launch: t.period === 'launch', proof: t.proof_need ?? 'link', posts: t.posts } : null,
    proofUrl: t.proof_url,
    proofFile: t.proof_file ? `/api/proof/${t.id}` : null,
    proofNote: t.proof_note,
    submittedAt: t.submitted_at,
    decidedAt: t.decided_at,
    rejectReason: t.reject_reason,
    textId: t.text_id,
    listingId: t.listing_id,
    articleId: t.article_id ?? null,
    requireText: t.require_text ?? null,
    verifyKind: t.verify_kind ?? (t.proof_url ? kindFor(t.template, t.proof_url) : null),
    verifyState: t.verify_state ?? null,
    verifyNote: t.verify_note ?? null,
    verifyAt: t.verify_at ?? null,
    recheckAt: t.recheck_at ?? null,
    // approved by a person (no automatic check could prove it): shown as "Reviewed by hand"
    byHand: t.status === 'approved' && t.decided_by != null && !t.verified_at,
    onchain: isChainTemplate(t.template)
      ? { chainId: t.chain_id ?? null, chainName: t.chain_id ? (chainsFor(t.template).find((c) => c.id === t.chain_id)?.name ?? null) : null, txHash: t.tx_hash ?? null, result: t.chain_result ?? null, explorer: t.explorer_url ?? null, token: t.token ?? null, chains: chainsFor(t.template), proofHint: CHAIN_TEMPLATES[t.template].proof }
      : null,
  }

export function createTask(db, now, actor, body) {
  needManager(actor)
  const template = TEMPLATES.includes(body.template) ? body.template : fail(400, 'bad_template', 'Pick a task type.')
  const chainTask = isChainTemplate(template)
  // An on-chain task belongs to the product whose contracts it reads, and opens only where that product is live.
  if (chainTask && !isOpen(template)) fail(400, 'not_open', `${CHAIN_TEMPLATES[template].label} tasks open when ${productById(CHAIN_TEMPLATES[template].product)?.name ?? 'the product'} is live on a chain.`)
  const p = chainTask ? product(CHAIN_TEMPLATES[template].product) : product(body.product)
  let chainId = null
  if (chainTask && body.chainId != null && body.chainId !== '') {
    chainId = Number(body.chainId)
    if (!chainsFor(template).some((c) => c.id === chainId)) fail(400, 'bad_chain', `${CHAIN_TEMPLATES[template].label} runs on ${chainsFor(template).map((c) => c.name).join(', ')}.`)
  }
  const title = str(body.title, 140, 'Title')
  const details = str(body.details, 4000, 'Details', { required: false })
  const asks = engagementHits(`${title}\n${details}\n${body.requireText ?? ''}`)
  if (asks.length) fail(400, 'no_engagement', `A task cannot ask for ${asks.join(' or ')}. X and most sites forbid it.`)
  const requireText = str(body.requireText, 200, 'What the post must carry', { required: false }) || null
  const site = body.site ? siteOf(body.site) || fail(400, 'bad_site', 'The site must be a web address.') : null
  const dueAt = body.dueAt ? Number(body.dueAt) : null
  if (dueAt != null && !(dueAt > 0)) fail(400, 'bad_due', 'The due date is not a date.')
  let assignee = null
  if (body.assigneeId != null && body.assigneeId !== '') {
    assignee = one(db, "select * from members where id = ? and status = 'active'", Number(body.assigneeId)) ?? fail(400, 'bad_assignee', 'That person is not on the team.')
  }
  return tx(db, () => {
    let listingId = null
    if (template === 'listing' || template === 'submission') {
      if (!site) fail(400, 'missing', 'A listing needs the site it goes on.')
      // One listing per site and product, ever. A second task for the same pair is refused.
      const have = one(db, 'select * from listings where product = ? and site = ?', p.id, site)
      if (have) needPaidOk(have)
      needGateOpen(db, now, have ?? { product: p.id, site })
      if (have && have.status !== 'todo' && have.status !== 'rejected') fail(409, 'duplicate_listing', `${p.name} is already ${have.status === 'live' ? 'listed' : 'being listed'} on ${site}.`)
      listingId = have ? have.id : Number(run(db, 'insert into listings (product, site, site_name, submit_url, created_at) values (?,?,?,?,?)', p.id, site, site, null, now).lastInsertRowid)
    }
    let textId = null
    if (body.textId != null && body.textId !== '') {
      const t = one(db, 'select * from texts where id = ?', Number(body.textId)) ?? fail(400, 'bad_text', 'That text is not in the approved list.')
      if (site && one(db, 'select 1 from text_uses where text_id = ? and site = ?', t.id, site)) fail(409, 'duplicate_text', `This text was already posted on ${site}. Pick another text.`)
      textId = t.id
    }
    const id = Number(run(db, 'insert into tasks (template, title, product, site, details, assignee_id, created_by, created_at, due_at, text_id, listing_id, require_text, chain_id) values (?,?,?,?,?,?,?,?,?,?,?,?,?)', template, title, p.id, chainTask ? null : site, details, assignee?.id ?? null, actor.id, now, dueAt, textId, listingId, chainTask ? null : requireText, chainId).lastInsertRowid)
    if (listingId) run(db, "update listings set status = 'assigned', task_id = ? where id = ?", id, listingId)
    audit(db, now, actor.id, 'task.create', id, { template, assignee: assignee?.id ?? null })
    return getTask(db, now, actor, id)
  })
}

function rawTask(db, id) {
  return one(db, `select ${TASK_COLS} from tasks t left join members m on m.id = t.assignee_id where t.id = ?`, Number(id))
}
/** A member sees a task only when it is theirs or unassigned (to pick up); leads and the owner see all. */
export const seesTask = (m, t) => isManager(m) || t.assignee_id === m.id || (t.assignee_id == null && t.status === 'open' && !t.closed_at && roleFits(m, t))
// Unassigned work is offered only to roles that do that kind of work: the ones the routine names, and only where the
// role opens the page the work is done on.
const WORKS_ON = { seo_fix: 'seo', listing: 'listings', submission: 'listings', article: 'articles' }
const roleFits = (m, t) => (t.for_roles ? t.for_roles.split(',').includes(m.role) && (t.period === 'launch' || !WORKS_ON[t.template] || canOpen(m, WORKS_ON[t.template])) : m.role === 'ambassador' ? t.template === 'social_share' || t.template === 'forum_post' || isChainTemplate(t.template) : m.role === 'seo' ? t.template === 'seo_fix' || t.template === 'listing' || t.template === 'submission' : true)
// A daily task nobody took is over at its due time (the tick closes it within a minute; until then it is not offered).
const dayOver = (t, now) => t.period === 'day' && t.assignee_id == null && t.status === 'open' && t.due_at != null && t.due_at <= now
const canTake = (m, t, now) => t.status === 'open' && t.assignee_id == null && !t.closed_at && !dayOver(t, now) && roleFits(m, t)
/** One task as its window shows it: also the steps with their buttons, what is ticked, and what this person may do. */
export function getTask(db, now, actor, id) {
  const t = rawTask(db, id)
  if (!t || !seesTask(actor, t)) fail(404, 'not_found', 'No such task.')
  return {
    ...taskView(t, now),
    steps: t.routine_id || t.period === 'practice' ? stepsOf(t, (area) => canOpen(actor, area)) : [],
    ticks: t.assignee_id ? all(db, 'select step from task_ticks where task_id = ? and member_id = ? order by step', t.id, t.assignee_id).map((r) => r.step) : [],
    canTake: canTake(actor, t, now),
    forRoles: t.for_roles ? t.for_roles.split(',') : null,
    reviewedBy: (t.decided_by && one(db, "select coalesce(nullif(name, ''), case role when 'owner' then 'the owner' else 'a lead' end) as name from members where id = ?", t.decided_by)?.name) || null,
  }
}
/** Ticks one step on or off. Only the person who has the task, and only while there is still something to do. */
export function tickStep(db, now, actor, id, { step, on }) {
  const t = rawTask(db, id)
  if (!t || t.assignee_id !== actor.id) fail(404, 'not_found', 'No such task.')
  if (t.closed_at || (t.status !== 'open' && t.status !== 'rejected')) fail(400, 'closed', 'This task is already sent in.')
  const n = t.routine_id || t.period === 'practice' ? stepLines(t.details).length : 0
  if (!Number.isInteger(step) || step < 0 || step >= n) fail(400, 'bad_value', 'No such step.')
  if (on === true) run(db, 'insert or ignore into task_ticks (task_id, member_id, step, at) values (?,?,?,?)', t.id, actor.id, step, now)
  else run(db, 'delete from task_ticks where task_id = ? and member_id = ? and step = ?', t.id, actor.id, step)
  return getTask(db, now, actor, t.id)
}
export function listTasks(db, now, actor, { scope = 'mine' } = {}) {
  let rows
  if (scope === 'all' && isManager(actor)) rows = all(db, `select ${TASK_COLS} from tasks t left join members m on m.id = t.assignee_id where t.closed_at is null order by t.status = 'approved', coalesce(t.due_at, 9e15), t.id desc limit 500`)
  else if (scope === 'review' && isManager(actor)) rows = all(db, `select ${TASK_COLS} from tasks t left join members m on m.id = t.assignee_id where t.status = 'submitted' order by t.submitted_at limit 500`)
  // what nobody finished in its time, kept for leads and the owner
  else if (scope === 'missed' && isManager(actor)) rows = all(db, `select ${TASK_COLS} from tasks t left join members m on m.id = t.assignee_id where t.closed_as = 'missed' order by t.closed_at desc, t.id desc limit 200`)
  else if (scope === 'open') rows = all(db, `select ${TASK_COLS} from tasks t left join members m on m.id = t.assignee_id where t.assignee_id is null and t.status = 'open' and t.closed_at is null order by coalesce(t.due_at, 9e15) limit 200`).filter((t) => canTake(actor, t, now))
  else rows = all(db, `select ${TASK_COLS} from tasks t left join members m on m.id = t.assignee_id where t.assignee_id = ? and t.closed_at is null order by t.status = 'approved', coalesce(t.due_at, 9e15), t.id desc limit 500`, actor.id)
  return rows.map((t) => taskView(t, now))
}
export function assignTask(db, now, actor, id, assigneeId) {
  const t = rawTask(db, id) ?? fail(404, 'not_found', 'No such task.')
  const self = Number(assigneeId) === actor.id
  if ((t.closed_at || dayOver(t, now)) && (isManager(actor) || roleFits(actor, t))) fail(409, 'missed', 'The time for this task is over. A new one comes with the next day or week.')
  // two people pressing Take at the same moment: the first one has it, the second is told so
  if (self && t.routine_id && t.assignee_id != null && t.assignee_id !== actor.id && roleFits(actor, t)) fail(409, 'taken', 'Someone just took this one. Pick another.')
  if (!isManager(actor)) {
    // A member may only pick up an unassigned task for themselves.
    if (!self || t.assignee_id != null || !seesTask(actor, t)) fail(403, 'forbidden', 'Only a lead or the owner assigns tasks.')
  }
  if (t.status === 'approved') fail(400, 'closed', 'This task is done.')
  // a lead sees every task to manage it, but takes only what is for a lead
  if (self && t.assignee_id == null && !roleFits(actor, t)) fail(403, 'not_your_role', 'This task is for another role.')
  if (t.listing_id && assigneeId) needGateOpen(db, now, one(db, 'select * from listings where id = ?', t.listing_id))
  const a = assigneeId == null || assigneeId === '' ? null : (one(db, "select id from members where id = ? and status = 'active'", Number(assigneeId)) ?? fail(400, 'bad_assignee', 'That person is not on the team.'))
  run(db, 'update tasks set assignee_id = ? where id = ?', a?.id ?? null, t.id)
  audit(db, now, actor.id, 'task.assign', t.id, { to: a?.id ?? null })
  return getTask(db, now, actor, t.id)
}

/** Proof: a link is always needed; a screenshot is optional (checked and stored by proof.mjs before this call). */
export function submitProof(db, now, actor, id, { url, note, file, connection }) {
  const t = rawTask(db, id)
  if (!t || t.assignee_id !== actor.id) fail(404, 'not_found', 'No such task.')
  if (t.closed_at) fail(409, 'missed', 'The day for this task is over, so it is closed. Take one from today.')
  if (t.status !== 'open' && t.status !== 'rejected') fail(400, 'closed', 'This task is already sent in.')
  if (t.article_id || t.template === 'article_accounts') fail(400, 'own_page', 'This task is done on the Articles page: each site has its own link there.')
  if (t.listing_id) needGateOpen(db, now, one(db, 'select * from listings where id = ?', t.listing_id))
  if (t.posts && connection !== true) fail(400, 'say_connection', t.posts === 2 ? 'Tick the box first: you wrote from the product account.' : `Tick the box first. ${CONNECTION_LINE}`)
  if (t.verify_state === 'gone') fail(409, 'post_gone', 'The post for this task was deleted before its 7-day check, so this task is closed. A new post does not count for it.')
  if (isChainTemplate(t.template)) return submitChainProof(db, now, actor, t, { url, note, file })
  if (t.proof_need && t.proof_need !== 'link') return submitWorkProof(db, now, actor, t, { url, note, file })
  const u = httpUrl(url, t.template === 'forum_post' ? 'Posted at' : 'Proof link')
  rateCheck(db, now, actor.id, u.href, fail)
  const xid = kindFor(t.template, u.href) === 'x' ? xPostId(u.href) : null
  if (kindFor(t.template, u.href) === 'x' && !xid) fail(400, 'bad_url', 'Send the link of the post itself (it has /status/ and a number).')
  if (xid && one(db, 'select 1 from used_posts where post_id = ? and task_id != ?', xid, t.id)) fail(409, 'post_used', 'This post was already sent in for another task. One post counts once.')
  const proofSite = siteOf(u.href)
  return tx(db, () => {
    if (t.text_id) {
      // The same approved text never goes on the same site twice, whoever posts it.
      const used = one(db, 'select * from text_uses where text_id = ? and site = ?', t.text_id, proofSite)
      if (used && used.task_id !== t.id) fail(409, 'duplicate_text', `This text is already posted on ${proofSite}. Use another text for that site.`)
      if (!used) run(db, 'insert into text_uses (text_id, site, url, member_id, task_id, ts) values (?,?,?,?,?,?)', t.text_id, proofSite, u.href, actor.id, t.id, now)
      else run(db, 'update text_uses set url = ?, ts = ? where id = ?', u.href, now, used.id)
    }
    run(db, "update tasks set status = 'submitted', proof_url = ?, proof_note = ?, proof_file = coalesce(?, proof_file), submitted_at = ?, connection_at = case when posts > 0 then submitted_at else null end, reject_reason = null, verify_kind = ?, verify_state = 'checking', verify_note = null, verify_at = null, recheck_at = null where id = ?", u.href, str(note, 1000, 'Note', { required: false }), file ?? null, now, kindFor(t.template, u.href), t.id)
    if (t.listing_id) run(db, "update listings set status = 'submitted', live_url = ? where id = ?", u.href, t.listing_id)
    audit(db, now, actor.id, 'task.submit', t.id)
    return getTask(db, now, actor, t.id)
  })
}

/**
 * Proof of routine work with nothing public to read: a short note, or a screenshot. A lead reads it; the owner's own is
 * done when it is sent, since nobody is above the owner to review it.
 */
function submitWorkProof(db, now, actor, t, { url, note, file }) {
  const link = String(url ?? '').trim() ? httpUrl(url, 'Link').href : null
  const text = str(note, 1000, 'What you did', { required: false })
  if (t.proof_need === 'shot' && !file) fail(400, 'need_shot', 'Add a screenshot of what you saw.')
  if (t.proof_need === 'note' && text.length < 10) fail(400, 'need_note', 'Write what you did in a sentence or two.')
  rateCheck(db, now, actor.id, 'work:', fail)
  return tx(db, () => {
    run(db, "update tasks set status = 'submitted', proof_url = ?, proof_note = ?, proof_file = coalesce(?, proof_file), submitted_at = ?, connection_at = ?, reject_reason = null, verify_kind = 'hand', verify_state = 'needs_review', verify_note = 'A lead reads this one.', verify_at = ?, recheck_at = null where id = ?", link, text, file ?? null, now, t.posts ? now : null, now, t.id)
    audit(db, now, actor.id, 'task.submit', t.id)
    // practice needs nobody's time: it is done when it is sent
    if (isOwner(actor) || t.period === 'practice') {
      run(db, "update tasks set status = 'approved', decided_by = ?, decided_at = ? where id = ?", actor.id, now, t.id)
      audit(db, now, actor.id, 'task.approve', t.id, { by: t.period === 'practice' ? 'practice' : 'the owner did it' })
    }
    return getTask(db, now, actor, t.id)
  })
}

/** On-chain proof: a transaction hash, an explorer link or (launches) the token address. The chain check runs next. */
function submitChainProof(db, now, actor, t, { url, note, file }) {
  if (file) fail(400, 'no_screenshots', 'A screenshot is not proof of an on-chain task. Send the transaction hash; the portal reads it on chain.')
  const input = str(url, 300, 'The transaction hash')
  const p = parseProof(input, t.template) ?? fail(400, 'bad_proof', t.template.endsWith('launch') ? 'Send the transaction hash (0x and 64 characters) or the token address.' : 'Send the transaction hash (0x and 64 characters) or its explorer link.')
  rateCheck(db, now, actor.id, 'chain:', fail)
  if (p.hash && one(db, "select 1 from used_posts where post_id like ? and task_id != ?", `tx:%:${p.hash}`, t.id)) fail(409, 'tx_used', 'This transaction was already sent in for another task. One transaction counts once.')
  return tx(db, () => {
    run(db, "update tasks set status = 'submitted', proof_url = ?, proof_note = ?, submitted_at = ?, reject_reason = null, verify_kind = 'chain', verify_state = 'checking', verify_note = null, verify_at = null, recheck_at = null, chain_result = null, tx_hash = ?, explorer_url = null, token = ? where id = ?", input, str(note, 1000, 'Note', { required: false }), now, p.hash ?? null, p.token ?? null, t.id)
    audit(db, now, actor.id, 'task.submit', t.id)
    return getTask(db, now, actor, t.id)
  })
}

export function decideTask(db, now, actor, id, { approve, reason }) {
  needManager(actor)
  const t = rawTask(db, id) ?? fail(404, 'not_found', 'No such task.')
  if (t.status !== 'submitted') fail(400, 'not_submitted', 'There is no proof to review on this task.')
  if (t.period === 'launch' && !isOwner(actor)) fail(403, 'owner_review', 'The owner reviews launch tasks.')
  if (t.assignee_id === actor.id && !isOwner(actor)) fail(403, 'own_task', 'Someone else has to review your own task.')
  // An on-chain task is approved only after the chain check proved it: nobody approves it on trust, the owner included.
  if (approve && isChainTemplate(t.template) && t.verify_state !== 'verified') fail(409, 'not_verified', 'The chain check has not proved this transaction, so it cannot be approved. Send it back or wait for the check.')
  // Articles on other sites: every post has to be right at this moment, not only when the task was sent.
  if (approve && t.article_id) {
    const posts = all(db, 'select state from article_posts where article_id = ? and off = 0', t.article_id)
    if (!posts.length || posts.some((p) => p.state !== 'live' && p.state !== 'hand')) fail(409, 'not_verified', 'A post of this article is not right any more. Send the task back with what has to be repaired.')
  }
  if (approve && t.verify_state === 'holding') fail(409, 'holding', `This X post is read again on ${new Date(t.recheck_at).toISOString().slice(0, 10)}. Points are paid then if it is still up.`)
  return tx(db, () => {
    if (approve) {
      run(db, "update tasks set status = 'approved', decided_by = ?, decided_at = ?, reject_reason = null where id = ?", actor.id, now, t.id)
      // A listing pays only once the listing check has read it live on the site (the check pays it then).
      const l = t.listing_id ? one(db, 'select * from listings where id = ?', t.listing_id) : null
      if (l) run(db, "update listings set status = 'live' where id = ?", l.id)
      const kind = t.template === 'forum_post' || t.template === 'social_share' ? 'post' : t.template === 'listing' || t.template === 'submission' ? 'listing' : isChainTemplate(t.template) ? 'onchain' : null
      if (kind && t.assignee_id && (kind !== 'listing' || l?.check_state === 'live')) award(db, now, t.assignee_id, kind, `task:${t.id}`)
    } else {
      const why = str(reason, 500, 'A reason')
      run(db, "update tasks set status = 'rejected', decided_by = ?, decided_at = ?, reject_reason = ? where id = ?", actor.id, now, why, t.id)
      if (t.listing_id) run(db, "update listings set status = 'assigned', live_url = null where id = ?", t.listing_id)
      // The text is free for that site again: the post did not count.
      if (t.text_id) run(db, 'delete from text_uses where task_id = ?', t.id)
    }
    audit(db, now, actor.id, approve ? 'task.approve' : 'task.reject', t.id, approve ? null : { reason: String(reason).slice(0, 200) })
    return getTask(db, now, actor, t.id)
  })
}

/* --------------------------------------------------------------- listings --- */

/** The kit of one row: roles that open Listings, and whoever holds the task for that row (a launch task is for any member). */
export const needListing = (db, actor, id) => (AREAS.listings.includes(actor.role) || one(db, 'select 1 from tasks where listing_id = ? and assignee_id = ? and closed_at is null', Number(id), actor.id) ? true : need(actor, 'listings'))

/** A site with no free way in costs money: nobody takes it until the owner has said yes to that cost. */
const costOf = (l) => siteCost(siteInfo(l))
const needPaidOk = (l) => {
  const c = costOf(l)
  if (c?.paidOnly && !l.paid_ok_at) fail(403, 'needs_owner_ok', `${costLabel(c)}. It can be taken once the owner approves the cost.`)
}
/** A site that waits for something the product does not do yet: nobody takes it or sends its link before that is live. */
const needGateOpen = (db, now, l) => {
  const g = l && gateOf(db, now, l)
  if (g && !g.open) fail(403, 'gate_closed', `${g.label}. It opens by itself: ${g.why}.`)
}
/** The owner approves (or takes back) the cost of a paid listing. Only then can a member take it. */
export function setListingPaidOk(db, now, actor, id, ok) {
  needOwner(actor)
  const l = one(db, 'select * from listings where id = ?', Number(id)) ?? fail(404, 'not_found', 'No such listing.')
  const c = costOf(l)
  if (!c?.paidOnly) fail(400, 'not_paid', 'This site has a free listing: nothing to approve.')
  if (!ok && l.status !== 'todo' && l.status !== 'rejected') fail(409, 'in_progress', 'Someone is already listing it.')
  run(db, 'update listings set paid_ok_at = ?, paid_ok_by = ? where id = ?', ok ? now : null, ok ? actor.id : null, l.id)
  audit(db, now, actor.id, ok ? 'listing.cost_ok' : 'listing.cost_ok_removed', l.id, { site: l.site, product: l.product, cost: c.priceText, usd: c.priceUsd })
  return { ok: true }
}
export function listListings(db, actor, { product: p, now = Date.now() } = {}) {
  need(actor, 'listings')
  const rows = p ? all(db, 'select * from listings where product = ? order by status, site', String(p)) : all(db, 'select * from listings order by product, status, site')
  const who = new Map(all(db, "select t.id, t.assignee_id, coalesce(nullif(m.name, ''), m.email) as name from tasks t join members m on m.id = t.assignee_id where t.template = 'listing'").map((r) => [r.id, r]))
  const free = new Set(all(db, "select listing_id from tasks where listing_id is not null and routine_id is not null and assignee_id is null and status = 'open' and closed_at is null").map((r) => r.listing_id))
  return rows.map((l) => {
    const t = who.get(l.task_id)
    // The tracker's four stages: to do (open or being listed) -> submitted -> live -> dead (gone from the site twice).
    const stage = l.check_state === 'gone' ? 'dead' : l.status === 'live' ? 'live' : l.status === 'submitted' ? 'submitted' : 'todo'
    return { id: l.id, product: l.product, site: l.site, siteName: l.site_name || l.site, submitUrl: l.submit_url, kind: l.kind, source: l.source, status: free.has(l.id) ? 'todo' : l.status, stage, liveSince: l.live_since ?? null, deadAt: l.dead_at ?? null, taskId: l.task_id, liveUrl: l.live_url, mine: t?.assignee_id === actor.id, claimedBy: t ? t.name : null, ...costView(l), gate: gateOf(db, now, l), check: l.check_at ? { at: l.check_at, state: l.check_state, note: l.check_note, dofollow: l.dofollow == null ? null : !!l.dofollow } : null }
  })
}
const costView = (l) => {
  const c = costOf(l)
  return { cost: c ? { type: c.type, priceText: c.priceText, priceUsd: c.priceUsd, label: costLabel(c) } : null, needsOwnerOk: !!c?.paidOnly && !l.paid_ok_at, paidOkAt: l.paid_ok_at ?? null, rank: siteInfo(l)?.rank ?? null, ...siteMarks(l) }
}
// What the site list says about this site: one of the first 50, no self-promotion, and what the last look at its page found.
const siteMarks = (l) => {
  const s = siteInfo(l)
  return { first50: s?.first50 === true, promo: s?.promo ?? null, recheck: s?.recheck ?? null }
}
/** Adds listing targets (from the MARKETING folder import or by hand). A site+product pair that exists is skipped. */
export function addListings(db, now, actor, rows) {
  needManager(actor)
  let added = 0
  const skipped = []
  for (const r of Array.isArray(rows) ? rows.slice(0, 5000) : []) {
    const p = productById(String(r.product ?? ''))
    const site = siteOf(r.site || r.submitUrl)
    if (!p || !site) {
      skipped.push({ site: String(r.site ?? '').slice(0, 80), why: 'no product or site' })
      continue
    }
    const res = run(db, 'insert or ignore into listings (product, site, site_name, submit_url, kind, source, created_at) values (?,?,?,?,?,?,?)', p.id, site, String(r.siteName ?? '').slice(0, 120), r.submitUrl ? String(r.submitUrl).slice(0, 2000) : null, String(r.kind ?? 'directory').slice(0, 40), String(r.source ?? '').slice(0, 200), now)
    if (res.changes) added++
    else skipped.push({ site, why: 'already tracked' })
  }
  audit(db, now, actor.id, 'listings.add', null, { added, skipped: skipped.length })
  return { added, skipped }
}
/** A member takes a listing: makes the task for themselves. Refused when someone already has it. */
export function claimListing(db, now, actor, id) {
  need(actor, 'listings')
  const l = one(db, 'select * from listings where id = ?', Number(id)) ?? fail(404, 'not_found', 'No such listing.')
  needGateOpen(db, now, l)
  // a daily listing task nobody took yet holds the row: pressing Start here takes that task
  const waiting = l.status === 'assigned' && l.task_id ? one(db, "select id from tasks where id = ? and routine_id is not null and assignee_id is null and status = 'open' and closed_at is null", l.task_id) : null
  if (waiting) {
    run(db, 'update tasks set assignee_id = ? where id = ?', actor.id, waiting.id)
    audit(db, now, actor.id, 'task.assign', waiting.id, { to: actor.id })
    return getTask(db, now, actor, waiting.id)
  }
  if (l.status !== 'todo' && l.status !== 'rejected') fail(409, 'duplicate_listing', `Someone already has ${l.site}.`)
  needPaidOk(l)
  return tx(db, () => {
    const p = productById(l.product)
    const tid = Number(run(db, "insert into tasks (template, title, product, site, details, assignee_id, created_by, created_at, listing_id) values ('listing',?,?,?,?,?,?,?,?)", `List ${p?.name ?? l.product} on ${l.site_name || l.site}`, l.product, l.site, l.submit_url ? `Submit here: ${l.submit_url}` : '', actor.id, actor.id, now, l.id).lastInsertRowid)
    run(db, "update listings set status = 'assigned', task_id = ? where id = ?", tid, l.id)
    audit(db, now, actor.id, 'listing.claim', l.id, { task: tid })
    return getTask(db, now, actor, tid)
  })
}

/* ------------------------------------------------------------ forum texts --- */

export function addTexts(db, now, actor, rows) {
  needOwner(actor)
  let added = 0
  const refused = []
  for (const r of Array.isArray(rows) ? rows.slice(0, 2000) : []) {
    const p = productById(String(r.product ?? ''))
    const body = String(r.body ?? '').trim()
    const title = String(r.title ?? '').trim().slice(0, 140) || body.slice(0, 60)
    if (!p || body.length < 20 || body.length > 6000) {
      refused.push({ title, why: 'no product, or the text is too short or too long' })
      continue
    }
    // The banned-phrase check blocks post text (owner rule 2026-12-14): a text with a hit never enters the list.
    const hits = bannedHits(body)
    if (hits.length) {
      refused.push({ title, why: `banned phrase: ${hits.slice(0, 3).join(', ')}` })
      continue
    }
    const res = run(db, 'insert or ignore into texts (product, kind, title, body, body_hash, source, created_at) values (?,?,?,?,?,?,?)', p.id, String(r.kind ?? 'forum').slice(0, 20), title, body, sha(body.replace(/\s+/g, ' ').toLowerCase()), String(r.source ?? '').slice(0, 200), now)
    if (res.changes) added++
    else refused.push({ title, why: 'already in the list' })
  }
  audit(db, now, actor.id, 'texts.add', null, { added, refused: refused.length })
  return { added, refused }
}
export function listTexts(db, actor, { product: p } = {}) {
  need(actor, 'posts')
  const rows = p ? all(db, 'select * from texts where product = ? order by id', String(p)) : all(db, 'select * from texts order by product, id')
  const uses = all(db, 'select u.text_id, u.site, u.url, u.ts, u.member_id from text_uses u')
  return rows.map((t) => ({
    id: t.id,
    product: t.product,
    kind: t.kind,
    title: t.title,
    body: t.body,
    // Which sites already carry it (so nobody posts it there again); who posted is shown to leads and the owner only.
    usedOn: uses.filter((u) => u.text_id === t.id).map((u) => ({ site: u.site, url: u.url, ts: u.ts, mine: u.member_id === actor.id })),
  }))
}
/** A member starts a forum post from an approved text: the task is theirs; "posted at" is asked at proof time. */
export function startPost(db, now, actor, { textId, site }) {
  need(actor, 'posts')
  const t = one(db, 'select * from texts where id = ?', Number(textId)) ?? fail(404, 'not_found', 'That text is not in the approved list.')
  const s = siteOf(site) || fail(400, 'bad_site', 'Type the site you will post on (for example reddit.com).')
  if (one(db, 'select 1 from text_uses where text_id = ? and site = ?', t.id, s)) fail(409, 'duplicate_text', `This text is already posted on ${s}. Pick another text.`)
  if (one(db, "select 1 from tasks where text_id = ? and site = ? and status in ('open','submitted')", t.id, s)) fail(409, 'duplicate_text', `Someone is already posting this text on ${s}.`)
  const id = Number(run(db, "insert into tasks (template, title, product, site, details, assignee_id, created_by, created_at, text_id) values ('forum_post',?,?,?,?,?,?,?,?)", `Post "${t.title}" on ${s}`, t.product, s, '', actor.id, actor.id, now, t.id).lastInsertRowid)
  audit(db, now, actor.id, 'post.start', id, { text: t.id, site: s })
  return getTask(db, now, actor, id)
}

/* ------------------------------------------------------------- share kit --- */

export function listAssets(db, actor, { product: p } = {}) {
  need(actor, 'share')
  return (p ? all(db, 'select * from assets where product = ? order by kind, id desc', String(p)) : all(db, 'select * from assets order by product, kind, id desc')).map((a) => ({ id: a.id, product: a.product, kind: a.kind, title: a.title, body: a.body, file: a.file ? `/kit/${a.file}` : null }))
}
export function addAssets(db, now, actor, rows) {
  needOwner(actor)
  let added = 0
  const refused = []
  for (const r of Array.isArray(rows) ? rows.slice(0, 5000) : []) {
    const p = productById(String(r.product ?? ''))
    const kind = ['post', 'banner', 'video'].includes(r.kind) ? r.kind : null
    const title = String(r.title ?? '').trim().slice(0, 140)
    if (!p || !kind || !title) continue
    if (kind === 'post') {
      const hits = bannedHits(String(r.body ?? ''))
      if (hits.length) {
        refused.push({ title, why: `banned phrase: ${hits.slice(0, 3).join(', ')}` })
        continue
      }
    }
    const file = r.file && /^[a-z0-9][a-z0-9._/-]{0,200}$/i.test(String(r.file)) && !String(r.file).includes('..') ? String(r.file) : null
    if (one(db, 'select 1 from assets where product = ? and kind = ? and title = ?', p.id, kind, title)) continue
    run(db, 'insert into assets (product, kind, title, body, file, source, created_at) values (?,?,?,?,?,?,?)', p.id, kind, title, r.body ? String(r.body).slice(0, 4000) : null, file, String(r.source ?? '').slice(0, 200), now)
    added++
  }
  audit(db, now, actor.id, 'assets.add', null, { added, refused: refused.length })
  return { added, refused }
}

/** The member's own link for each product: /r/<code>/<product> on the portal host counts the click, then forwards. */
export function myLinks(db, actor, base) {
  need(actor, 'share')
  const counts = all(db, 'select product, count(*) as n from clicks where member_id = ? group by product', actor.id)
  const sign = all(db, "select product, count(*) as n, sum(status = 'verified') as v from signups where member_id = ? group by product", actor.id)
  return PRODUCTS.filter((p) => p.url).map((p) => ({
    product: p.id,
    name: p.name,
    link: `${base}/r/${actor.ref_code}/${p.id}`,
    clicks: Number(counts.find((c) => c.product === p.id)?.n ?? 0),
    signups: Number(sign.find((c) => c.product === p.id)?.n ?? 0),
    verified: Number(sign.find((c) => c.product === p.id)?.v ?? 0),
    signupsConnected: !!one(db, 'select 1 from event_keys where product = ?', p.id),
  }))
}

/** A click on a personal link. Returns where to send the visitor, or null when the link is not a live member's. */
export function recordClick(db, now, { code, productId, ip, device }) {
  const p = productById(productId)
  const m = one(db, "select * from members where ref_code = ? and status = 'active'", String(code ?? ''))
  if (!p?.url || !m) return null
  const ipH = tag(ip)
  // One counted click per visitor, product and day: reloads and bots hammering a link do not inflate the count.
  const day0 = now - (now % DAY)
  if (!one(db, 'select 1 from clicks where member_id = ? and product = ? and ip_hash is ? and ts >= ?', m.id, p.id, ipH, day0)) {
    run(db, 'insert into clicks (ts, member_id, product, ip_hash, device_hash) values (?,?,?,?,?)', now, m.id, p.id, ipH, tag(device))
  }
  const u = new URL(p.url)
  u.searchParams.set('ref', m.ref_code)
  u.searchParams.set('utm_source', 'team')
  u.searchParams.set('utm_medium', m.role === 'ambassador' ? 'ambassador' : 'staff')
  u.searchParams.set('utm_campaign', m.ref_code)
  return u.href
}

/* ---------------------------------------------------------------- signups --- */

export function setEventKey(db, now, actor, productId) {
  needOwner(actor)
  const p = product(productId)
  const key = `gte_${crypto.randomBytes(24).toString('base64url')}`
  run(db, 'insert into event_keys (product, key_hash, created_at) values (?,?,?) on conflict(product) do update set key_hash = excluded.key_hash, created_at = excluded.created_at', p.id, sha(key), now)
  audit(db, now, actor.id, 'eventkey.set', p.id)
  return { product: p.id, key } // shown once
}
/** The current slug of a product, also for a retired one. */
export const productIdOf = (id) => product(id).id
export function productForEventKey(db, key) {
  if (typeof key !== 'string' || key.length < 20) return null
  return one(db, 'select product from event_keys where key_hash = ?', sha(key))?.product ?? null
}

/**
 * A product reports a sign-up that came in with ?ref=<code> (server to server, signed with that product's key), and
 * later the account's first real action. Points are given only at the first action, and only when no fraud check hits:
 *   self-referral          the new account is the member's own (same Oriden sub, email, device or IP as the member)
 *   same device or IP      another sign-up for this member already came from that device or IP in the last 30 days
 *   disposable email       the address is from a throw-away mail service
 * A refused sign-up is kept with its reason so the owner can see it; it never earns points.
 */
export function reportSignup(db, now, productId, ev) {
  const p = product(productId)
  const m = one(db, "select * from members where ref_code = ? and status = 'active'", String(ev.ref ?? ''))
  if (!m) fail(404, 'unknown_ref', 'No active member has this link code.')
  const account = str(ev.account, 200, 'account')
  const accountH = tag(`${p.id}:${account}`)
  const ipH = tag(ev.ip)
  const devH = tag(ev.device)
  const domain = String(ev.email ?? '').toLowerCase().split('@')[1] || String(ev.emailDomain ?? '').toLowerCase() || null
  return tx(db, () => {
    let s = one(db, 'select * from signups where product = ? and account_hash = ?', p.id, accountH)
    if (s && s.member_id !== m.id) return { id: s.id, status: s.status, reason: 'This account was already counted for another member.' } // first referrer keeps it
    if (!s) {
      let reason = null
      const mailH = ev.email ? tag(String(ev.email)) : null
      if (account === m.sub || (mailH && mailH === tag(m.email)) || (ipH && ipH === m.last_ip_hash) || (devH && devH === m.last_device_hash)) reason = 'self-referral'
      else if (domain && isDisposable(domain)) reason = 'disposable email'
      else if ((ipH && one(db, 'select 1 from signups where member_id = ? and ip_hash = ? and ts > ?', m.id, ipH, now - 30 * DAY)) || (devH && one(db, 'select 1 from signups where member_id = ? and device_hash = ? and ts > ?', m.id, devH, now - 30 * DAY))) reason = 'same device or IP as an earlier sign-up'
      const id = Number(run(db, 'insert into signups (ts, member_id, product, account_hash, ip_hash, device_hash, email_domain, status, reason) values (?,?,?,?,?,?,?,?,?)', now, m.id, p.id, accountH, ipH, devH, domain, reason ? 'rejected' : 'pending', reason).lastInsertRowid)
      s = one(db, 'select * from signups where id = ?', id)
    }
    if (ev.firstAction && s.status === 'pending') {
      run(db, "update signups set status = 'verified', first_action_at = ? where id = ?", now, s.id)
      if (m.role === 'ambassador') award(db, now, m.id, 'signup', `signup:${s.id}`)
      s = one(db, 'select * from signups where id = ?', s.id)
    }
    return { id: s.id, status: s.status, reason: s.reason }
  })
}

/* ----------------------------------------------------------------- points --- */

/**
 * Adds points for one verified outcome. Ambassadors only. One row per outcome (kind + ref is unique, so a replayed
 * event or a second approval never pays twice). Daily and monthly caps cut the amount; a capped row is kept at 0.
 */
export function award(db, now, memberId, kind, ref) {
  const m = one(db, 'select * from members where id = ?', memberId)
  if (!m || m.role !== 'ambassador' || m.status !== 'active') return 0
  if (one(db, 'select 1 from points where kind = ? and ref = ?', kind, ref)) return 0
  // a routine task proved by an X post earns nothing, whichever path approved it (taskrules.mjs)
  const forTask = /^task:(\d+)$/.exec(ref)
  if (forTask && earnsNothing(one(db, 'select routine_id, period, verify_kind, proof_url from tasks where id = ?', Number(forTask[1])))) return 0
  const s = getSettings(db)
  const base = Math.max(0, Math.floor(s[`points_${kind}`] ?? 0))
  const earned = all(db, "select ts, points from points where member_id = ? and kind in ('signup','post','listing','onchain') and ts > ?", m.id, now - 32 * DAY)
  const today = earned.filter((r) => laDay(r.ts) === laDay(now)).reduce((a, r) => a + r.points, 0)
  const month = earned.filter((r) => laMonth(r.ts) === laMonth(now)).reduce((a, r) => a + r.points, 0)
  const room = Math.max(0, Math.min(s.cap_points_day - today, s.cap_points_month - month))
  const pts = Math.min(base, room)
  run(db, 'insert into points (ts, member_id, kind, ref, points, note) values (?,?,?,?,?,?)', now, m.id, kind, ref, pts, pts < base ? 'cap reached' : null)
  return pts
}

/**
 * Is this person on a fixed weekly plan today (fixedpay.mjs)? A plan that has not ended counts, paused or not.
 * While it does, their points are a record of work and carry no money (owner 2026-12-28).
 */
export function onFixedPlan(db, now, memberId) {
  const p = one(db, 'select end_day from fixed_plans where member_id = ? order by id desc limit 1', memberId)
  return !!p && (!p.end_day || p.end_day >= laDay(now))
}

/** Balance of one member. Earned points sit on hold for hold_days before they can be paid out. */
export function balance(db, now, memberId) {
  const fixedPlan = onFixedPlan(db, now, memberId)
  // on a fixed weekly plan the points rate is nothing: the figures below then say $0 from points
  const s = fixedPlan ? { ...getSettings(db), rate_usd_per_point: 0 } : getSettings(db)
  const rows = all(db, 'select ts, kind, points from points where member_id = ?', memberId)
  const cut = now - s.hold_days * DAY
  let total = 0
  let onHold = 0
  for (const r of rows) {
    total += r.points
    if (r.points > 0 && r.kind !== 'payout_return' && r.ts > cut) onHold += r.points
  }
  const available = Math.max(0, total - onHold)
  // When the points on hold become payable: one entry per Pacific day, soonest first.
  const rel = new Map()
  for (const r of rows) if (r.points > 0 && r.kind !== 'payout_return' && r.ts > cut) {
    const at = r.ts + s.hold_days * DAY
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(at)
    const e = rel.get(day) ?? { day, at, points: 0 }
    e.points += r.points
    e.at = Math.min(e.at, at)
    rel.set(day, e)
  }
  const releases = [...rel.values()].sort((a, b) => a.at - b.at)
  const availableCents = Math.floor(available * s.rate_usd_per_point * 100 + 1e-6)
  const capMonthCents = Math.round(s.cap_payout_month_usd * 100)
  return { total, onHold, available, rate: s.rate_usd_per_point, availableCents, holdDays: s.hold_days, minPayoutCents: Math.round(s.min_payout_usd * 100), capMonthCents, expectedCents: capMonthCents > 0 ? Math.min(availableCents, capMonthCents) : availableCents, releases, fixedPlan }
}
export function myPoints(db, now, actor) {
  need(actor, 'points')
  return {
    balance: balance(db, now, actor.id),
    ledger: all(db, 'select id, ts, kind, points, note from points where member_id = ? order by ts desc, id desc limit 200', actor.id),
    payouts: myPayouts(db, actor.id),
    wallet: actor.wallet,
    walletVerified: !!actor.wallet_verified_at,
    payoutsOpen: getSettings(db).payouts_open === 1,
  }
}


/* ---------------------------------------------------------------- payouts --- */
// Runs, wallets and the ledger live in pay.mjs. This file keeps the views the other pages share.

// asset/amount: what the line sends (USDC 1:1 for rows from before 2026-12-21); the price stays on the run page
export const payoutView = (p) => ({ id: p.id, memberId: p.member_id, member: p.member_name, kind: p.kind, points: p.points, cents: p.cents, wallet: p.wallet, status: p.status, createdAt: p.created_at, paidAt: p.paid_at, txHash: p.tx_hash, runId: p.batch_id, basis: p.basis ?? null, fromDay: p.from_day ?? null, toDay: p.to_day ?? null, days: p.days ?? null, symbol: assetByKey(p.asset ?? 'USDC')?.symbol ?? 'USDC', amount: p.units ? fmtUnits(p.units, p.decimals ?? 6) : (p.cents / 100).toFixed(2) })
export const ADDR = /^0x[0-9a-fA-F]{40}$/

/** The Oriden account wallet, read at sign-in (shown only; payouts go to the signed payout wallet in pay.mjs). */
export function setVerifiedWallet(db, now, memberId, wallet) {
  if (!ADDR.test(String(wallet ?? ''))) return false
  const m = one(db, 'select wallet from members where id = ?', memberId)
  if (m?.wallet?.toLowerCase() === wallet.toLowerCase()) return true
  run(db, 'update members set wallet = ?, wallet_verified_at = ? where id = ?', wallet, now, memberId)
  audit(db, now, memberId, 'wallet.verified', memberId, { wallet })
  return true
}
/** A member's own payout history (every role that is paid). */
export const myPayouts = (db, memberId) => all(db, "select p.*, b.month as run_month from payouts p join batches b on b.id = p.batch_id where p.member_id = ? and p.status != 'cancelled' order by p.id desc limit 120", memberId).map((p) => ({ ...payoutView(p), month: p.run_month }))

/* --------------------------------------------------------------- settings --- */

const LIMITS = { ref_teammate_usd: [0, 1000], ref_teammate_tasks: [0, 100], ref_teammate_days: [0, 365], ref_customer_usd: [0, 1000], ref_cap_month_usd: [0, 10_000], terms_counsel_ok: [0, 1], rate_usd_per_point: [0, 10], min_payout_usd: [1, 10_000], hold_days: [14, 90], points_signup: [0, 1000], points_post: [0, 1000], points_listing: [0, 1000], points_onchain: [0, 1000], cap_points_day: [0, 100_000], cap_points_month: [0, 1_000_000], routine_reminders: [0, 1], cap_payout_month_usd: [0, 100_000], cap_batch_usd: [0, 1_000_000], apply_open: [0, 1], apply_min_x_age_days: [0, 3650], apply_min_x_followers: [0, 10_000_000], apply_x_cap_usd_day: [0, 1000] }
export function saveSettings(db, now, actor, body, { otherSafes = [] } = {}) {
  needOwner(actor)
  const changed = {}
  for (const [k, v] of Object.entries(body ?? {})) {
    // payouts_open only moves through setPayoutsOpen (it writes the audit line)
    // the paying wallet is set only by its own signature (payrun.mjs setPayer)
    if (!(k in DEFAULT_SETTINGS) || k === 'payout_chain_id' || k === 'payouts_open' || k.startsWith('ledger_') || k.startsWith('payer_')) continue
    let val
    if (k === 'marketing_safe') {
      val = String(v ?? '').trim()
      if (val && !ADDR.test(val)) fail(400, 'bad_safe', 'The Safe address must be 0x and 40 characters.')
      if (val && otherSafes.some((a) => String(a).toLowerCase() === val.toLowerCase())) fail(409, 'wrong_safe', "That Safe belongs to another product. Use the Gully Labs marketing Safe only.")
    } else {
      val = Number(v)
      const [lo, hi] = LIMITS[k]
      if (!Number.isFinite(val) || val < lo || val > hi) fail(400, 'bad_value', `${k.replaceAll('_', ' ')} must be between ${lo} and ${hi}.`)
      if (k !== 'rate_usd_per_point' && k !== 'min_payout_usd' && k !== 'cap_payout_month_usd' && k !== 'cap_batch_usd' && k !== 'apply_x_cap_usd_day' && !/^ref_.*_usd$/.test(k)) val = Math.floor(val)
    }
    run(db, 'insert into settings (key, value) values (?,?) on conflict(key) do update set value = excluded.value', k, String(val))
    changed[k] = val
  }
  audit(db, now, actor.id, 'settings.save', null, changed)
  return getSettings(db)
}

/* -------------------------------------------------------------------- SEO --- */

export function seoData(db, actor, { product: p } = {}) {
  need(actor, 'seo')
  const w = p ? [' where product = ?', [String(p)]] : ['', []]
  const keywords = all(db, `select * from seo_keywords${w[0]} order by product, coalesce(position, 999), keyword`, ...w[1])
  const hist = all(db, 'select keyword_id, day, position from seo_positions order by day')
  return {
    keywords: keywords.map((k) => ({ id: k.id, product: k.product, keyword: k.keyword, targetUrl: k.target_url, position: k.position, volume: k.volume, note: k.note, updatedAt: k.updated_at, history: hist.filter((h) => h.keyword_id === k.id).map((h) => [h.day, h.position]) })),
    fixes: all(db, `select * from seo_fixes${w[0]} order by status desc, product, url, item`, ...w[1]).map((f) => ({ id: f.id, product: f.product, url: f.url, item: f.item, status: f.status, doneAt: f.done_at })),
    backlinks: all(db, `select * from backlinks${w[0]} order by product, first_seen desc`, ...w[1]).map((b) => ({ id: b.id, product: b.product, sourceUrl: b.source_url, targetUrl: b.target_url, anchor: b.anchor, status: b.status, firstSeen: b.first_seen, lastChecked: b.last_checked })),
    briefs: all(db, `select * from briefs${w[0]} order by status = 'published', coalesce(due_at, 9e15)`, ...w[1]).map((b) => ({ id: b.id, product: b.product, title: b.title, keyword: b.keyword, outline: b.outline, status: b.status, dueAt: b.due_at, url: b.url })),
  }
}
export function saveKeyword(db, now, actor, body) {
  need(actor, 'seo')
  const p = product(body.product)
  const keyword = str(body.keyword, 120, 'Keyword').toLowerCase()
  const pos = body.position === '' || body.position == null ? null : Math.max(1, Math.min(999, Math.floor(Number(body.position)))) || null
  const vol = body.volume === '' || body.volume == null ? null : Math.max(0, Math.floor(Number(body.volume))) || 0
  const target = body.targetUrl ? httpUrl(body.targetUrl, 'Target page').href : null
  run(db, 'insert into seo_keywords (product, keyword, target_url, position, volume, note, updated_at) values (?,?,?,?,?,?,?) on conflict(product, keyword) do update set target_url = excluded.target_url, position = excluded.position, volume = excluded.volume, note = excluded.note, updated_at = excluded.updated_at', p.id, keyword, target, pos, vol, str(body.note, 500, 'Note', { required: false }), now)
  const k = one(db, 'select id from seo_keywords where product = ? and keyword = ?', p.id, keyword)
  if (pos != null) run(db, 'insert into seo_positions (keyword_id, day, position) values (?,?,?) on conflict(keyword_id, day) do update set position = excluded.position', k.id, laDay(now), pos)
  audit(db, now, actor.id, 'seo.keyword', k.id)
  return k.id
}
export const FIX_ITEMS = ['Title 60 characters or fewer', 'Description 120 to 160 characters', 'One h1', 'Canonical link', 'Share image and tags', 'JSON-LD', 'In the sitemap', 'Indexable (no noindex, robots allows)', 'Internal links work', 'Loads fast on a phone']
export function addFixPage(db, now, actor, body) {
  need(actor, 'seo')
  const p = product(body.product)
  const u = httpUrl(body.url, 'Page').href
  for (const item of FIX_ITEMS) run(db, 'insert or ignore into seo_fixes (product, url, item, created_at) values (?,?,?,?)', p.id, u, item, now)
  audit(db, now, actor.id, 'seo.fixpage', null, { url: u })
}
export function setFix(db, now, actor, id, done) {
  need(actor, 'seo')
  const f = one(db, 'select * from seo_fixes where id = ?', Number(id)) ?? fail(404, 'not_found', 'No such item.')
  run(db, 'update seo_fixes set status = ?, done_by = ?, done_at = ? where id = ?', done ? 'done' : 'open', done ? actor.id : null, done ? now : null, f.id)
}
export function addBacklink(db, now, actor, body) {
  need(actor, 'seo')
  const p = product(body.product)
  const src = httpUrl(body.sourceUrl, 'The page that links to us').href
  const dst = httpUrl(body.targetUrl, 'Our page').href
  const res = run(db, 'insert or ignore into backlinks (product, source_url, target_url, anchor, status, added_by, first_seen) values (?,?,?,?,?,?,?)', p.id, src, dst, str(body.anchor, 200, 'Link text', { required: false }), 'found', actor.id, now)
  if (!res.changes) fail(409, 'duplicate_backlink', 'That page is already in the tracker for this product.')
  audit(db, now, actor.id, 'seo.backlink', Number(res.lastInsertRowid))
  return Number(res.lastInsertRowid)
}
export function setBacklinkStatus(db, now, id, status) {
  run(db, 'update backlinks set status = ?, last_checked = ? where id = ?', status, now, Number(id))
}
export function saveBrief(db, now, actor, body) {
  need(actor, 'seo')
  const p = product(body.product)
  const title = str(body.title, 140, 'Title')
  const status = ['draft', 'ready', 'writing', 'published'].includes(body.status) ? body.status : 'draft'
  const url = body.url ? httpUrl(body.url, 'Published at').href : null
  if (status === 'published' && !url) fail(400, 'missing', 'A published brief needs the page it was published at.')
  const dueAt = body.dueAt ? Number(body.dueAt) || null : null
  if (body.id) {
    const b = one(db, 'select id from briefs where id = ?', Number(body.id)) ?? fail(404, 'not_found', 'No such brief.')
    run(db, 'update briefs set product = ?, title = ?, keyword = ?, outline = ?, status = ?, due_at = ?, url = ? where id = ?', p.id, title, str(body.keyword, 120, 'Keyword', { required: false }), str(body.outline, 8000, 'Outline', { required: false }), status, dueAt, url, b.id)
    return b.id
  }
  const id = Number(run(db, 'insert into briefs (product, title, keyword, outline, status, owner_id, due_at, url, created_at) values (?,?,?,?,?,?,?,?,?)', p.id, title, str(body.keyword, 120, 'Keyword', { required: false }), str(body.outline, 8000, 'Outline', { required: false }), status, actor.id, dueAt, url, now).lastInsertRowid)
  audit(db, now, actor.id, 'seo.brief', id)
  return id
}
/** The month's SEO report, from what is in the tracker (YYYY-MM, Pacific time). */
export function seoReport(db, now, actor, month = laMonth(now)) {
  need(actor, 'seo')
  if (!/^\d{4}-\d{2}$/.test(month)) fail(400, 'bad_month', 'The month must look like 2026-12.')
  const inMonth = (ts) => ts && laMonth(ts) === month
  const kws = all(db, 'select * from seo_keywords')
  const hist = all(db, 'select * from seo_positions where day like ? order by day', `${month}-%`)
  const moves = kws
    .map((k) => {
      const h = hist.filter((x) => x.keyword_id === k.id)
      return h.length >= 2 ? { product: k.product, keyword: k.keyword, from: h[0].position, to: h[h.length - 1].position } : null
    })
    .filter(Boolean)
  return {
    month,
    byProduct: PRODUCTS.map((p) => ({
      product: p.id,
      name: p.name,
      keywords: kws.filter((k) => k.product === p.id).length,
      top10: kws.filter((k) => k.product === p.id && k.position && k.position <= 10).length,
      fixesDone: all(db, "select done_at from seo_fixes where product = ? and status = 'done'", p.id).filter((f) => inMonth(f.done_at)).length,
      fixesOpen: Number(one(db, "select count(*) n from seo_fixes where product = ? and status = 'open'", p.id).n),
      backlinksNew: all(db, 'select first_seen from backlinks where product = ?', p.id).filter((b) => inMonth(b.first_seen)).length,
      backlinksLost: Number(one(db, "select count(*) n from backlinks where product = ? and status = 'lost'", p.id).n),
      briefsPublished: Number(one(db, "select count(*) n from briefs where product = ? and status = 'published'", p.id).n),
      listingsLive: Number(one(db, "select count(*) n from listings where product = ? and status = 'live'", p.id).n),
    })).filter((r) => r.keywords || r.fixesDone || r.fixesOpen || r.backlinksNew || r.briefsPublished || r.listingsLive),
    moves,
  }
}

/* -------------------------------------------------------------- dashboards --- */

const days = (now, n) => Array.from({ length: n }, (_, i) => laDay(now - (n - 1 - i) * DAY))
function series(rows, now, n = 30, val = () => 1) {
  const d = days(now, n)
  const map = new Map(d.map((k) => [k, 0]))
  for (const r of rows) {
    const k = laDay(r.ts)
    if (map.has(k)) map.set(k, map.get(k) + val(r))
  }
  return d.map((k) => [k, map.get(k)])
}

/**
 * Days finished in a row, Pacific, up to today: a day counts when at least one task was sent in and none of that day's
 * own was missed. Today still open does not break it, and neither does a weekend without work.
 */
export function streakOf(db, now, memberId) {
  const since = now - 130 * DAY
  const done = new Set(all(db, "select submitted_at as ts from tasks where assignee_id = ? and status in ('submitted','approved') and submitted_at > ?", memberId, since).map((r) => laDay(r.ts)))
  const missed = new Set(all(db, "select routine_day as d from tasks where assignee_id = ? and closed_as = 'missed' and closed_at > ?", memberId, since).map((r) => r.d))
  const today = laDay(now)
  let n = 0
  for (let i = 0; i < 120; i++) {
    const d = addDays(today, -i)
    if (missed.has(d)) break
    if (done.has(d)) n++
    else if (i > 0 && weekday(d) < 6) break
  }
  return n
}

export const FIRST_DAY = Object.freeze({
  owner: ['tour', 'routines', 'invite', 'review', 'practice'],
  lead: ['tour', 'task', 'review', 'wallet', 'practice'],
  staff: ['tour', 'task', 'listing', 'wallet', 'practice'],
  seo: ['tour', 'seofix', 'listing', 'wallet', 'practice'],
  ambassador: ['tour', 'share', 'task', 'practice'],
})

/** What one member sees on Home: only their own numbers. */
export function myHome(db, now, actor) {
  const since = now - 30 * DAY
  const out = {
    tasks: { open: 0, submitted: 0, approved: 0, rejected: 0, overdue: 0 },
    done30: series(all(db, "select decided_at as ts from tasks where assignee_id = ? and status = 'approved' and decided_at > ?", actor.id, since), now),
    clicks30: series(all(db, 'select ts from clicks where member_id = ? and ts > ?', actor.id, since), now),
    signups30: series(all(db, "select ts from signups where member_id = ? and status = 'verified' and ts > ?", actor.id, since), now),
    events: recentEvents(db, actor, isManager(actor) ? null : actor.id),
  }
  // Getting started: four first steps, each read from what the person has really done.
  if (!actor.started_hidden_at) {
    // Each role starts with its own first day (owner 2026-12-22), and every one ends with a practice task. An
    // ambassador's wallet waits until there is something to pay.
    const did = (sql) => !!one(db, sql, actor.id)
    const STEP = {
      tour: () => !!actor.tour_done_at,
      share: () => did('select 1 from clicks where member_id = ?'),
      task: () => did("select 1 from tasks where assignee_id = ? and status in ('submitted','approved') and coalesce(period, '') != 'practice'"),
      wallet: () => !!actor.payout_wallet,
      listing: () => did("select 1 from tasks where assignee_id = ? and template = 'listing'"),
      seofix: () => did("select 1 from tasks where assignee_id = ? and template = 'seo_fix'"),
      routines: () => did("select 1 from audit where actor_id = ? and action like 'routine.%'") || did("select 1 from audit where actor_id = ? and action = 'backlog.on'"),
      invite: () => did("select 1 from members where id != ? and status != 'removed'"),
      review: () => did("select 1 from tasks where decided_by = ? and assignee_id != decided_by"),
      practice: () => did("select 1 from tasks where assignee_id = ? and period = 'practice' and status = 'approved'"),
    }
    const steps = FIRST_DAY[actor.role].map((k) => [k, STEP[k]()])
    if (steps.some(([, ok]) => !ok)) out.started = Object.fromEntries(steps)
  }
  for (const t of all(db, 'select status, due_at from tasks where assignee_id = ? and closed_at is null', actor.id)) {
    out.tasks[t.status]++
    if (t.due_at && t.due_at < now && (t.status === 'open' || t.status === 'rejected')) out.tasks.overdue++
  }
  if (actor.role === 'ambassador') out.balance = balance(db, now, actor.id)
  // This week: points for ambassadors, approved tasks for everyone else (7 Pacific days, real rows only).
  out.week = actor.role === 'ambassador' ? series(all(db, 'select ts, points from points where member_id = ? and ts > ? and points > 0', actor.id, now - 7 * DAY), now, 7, (r) => r.points) : out.done30.slice(-7)
  out.weekUnit = actor.role === 'ambassador' ? 'points' : 'tasks'
  out.streak = streakOf(db, now, actor.id)
  // Team board: tasks approved in the last 7 days, active members only, names only (no emails).
  out.board = all(db, "select m.id, coalesce(nullif(m.name, ''), substr(m.email, 1, instr(m.email, '@') - 1)) as name, m.role, count(t.id) as n from members m join tasks t on t.assignee_id = m.id and t.status = 'approved' and t.decided_at > ? where m.status = 'active' group by m.id order by n desc, m.id limit 5", now - 7 * DAY).map((r) => ({ id: r.id, name: r.name, role: r.role, n: Number(r.n), me: r.id === actor.id }))
  if (isManager(actor)) out.toReview = Number(one(db, "select count(*) n from tasks where status = 'submitted'").n)
  if (isOwner(actor)) out.payoutsWaiting = Number(one(db, "select count(*) n from batches where status in ('ready','partial')").n)
  return out
}
/** Recent events for the live feed and toasts. A member gets their own; a lead and the owner get the team's task events. */
function recentEvents(db, actor, onlyMemberId) {
  const names = { 'task.approve': 'Task approved', 'task.reject': 'Task sent back', 'task.submit': 'Proof sent in', 'task.assign': 'Task assigned', 'payout.paid': 'Payout paid', 'member.join': 'Joined the team', 'listing.cost_ok': 'Listing cost approved', 'listing.verified': 'Listing checked: live', 'listing.lost': 'Listing gone from its site' }
  const rows = all(db, `select a.id, a.ts, a.action, a.target, a.actor_id from audit a where a.action in (${Object.keys(names).map(() => '?').join(',')}) order by a.id desc limit 200`, ...Object.keys(names))
  const out = []
  for (const r of rows) {
    const byYou = r.actor_id === actor.id
    let mine = byYou
    let yours = false // the reader's own proof or payout, whoever acted on it
    let title = null
    if (r.action.startsWith('task.')) {
      const t = one(db, 'select title, assignee_id from tasks where id = ?', Number(r.target))
      if (!t) continue
      yours = t.assignee_id === actor.id
      mine = mine || yours
      title = t.title
    } else if (r.action.startsWith('listing.')) {
      const l = one(db, 'select l.site_name, l.site, l.product, t.assignee_id from listings l left join tasks t on t.id = l.task_id where l.id = ?', Number(r.target))
      if (!l) continue
      mine = mine || l.assignee_id === actor.id
      title = `${productById(l.product)?.name ?? l.product} on ${l.site_name || l.site}`
    } else if (r.action.startsWith('payout.')) {
      const p = one(db, 'select member_id, cents from payouts where id = ?', Number(r.target))
      if (!p) continue
      yours = p.member_id === actor.id
      mine = mine || yours
      if (!mine && !isOwner(actor)) continue
      title = `$${(p.cents / 100).toFixed(2)}`
    }
    if (onlyMemberId != null && !mine) continue
    out.push({ id: r.id, ts: r.ts, kind: r.action, label: names[r.action], title, yours, byYou })
    if (out.length >= 20) break
  }
  return out
}

/** The owner's view of every person, and of one person in full. */
export function peopleDashboard(db, now, actor) {
  needOwner(actor)
  const since = now - 30 * DAY
  const members = all(db, "select * from members order by status = 'removed', role, name, email")
  return {
    people: members.map((m) => ({
      ...publicMember(m),
      tasksOpen: Number(one(db, "select count(*) n from tasks where assignee_id = ? and status in ('open','rejected') and closed_at is null", m.id).n),
      tasksDone30: Number(one(db, "select count(*) n from tasks where assignee_id = ? and status = 'approved' and decided_at > ?", m.id, since).n),
      overdue: Number(one(db, "select count(*) n from tasks where assignee_id = ? and status in ('open','rejected') and closed_at is null and due_at < ?", m.id, now).n),
      clicks30: Number(one(db, 'select count(*) n from clicks where member_id = ? and ts > ?', m.id, since).n),
      signups30: Number(one(db, "select count(*) n from signups where member_id = ? and status = 'verified' and ts > ?", m.id, since).n),
      points: balance(db, now, m.id).total,
      paidCents: Number(one(db, "select coalesce(sum(cents), 0) n from payouts where member_id = ? and status = 'paid'", m.id).n),
    })),
    team: {
      done30: series(all(db, "select decided_at as ts from tasks where status = 'approved' and decided_at > ?", since), now),
      clicks30: series(all(db, 'select ts from clicks where ts > ?', since), now),
      signups30: series(all(db, "select ts from signups where status = 'verified' and ts > ?", since), now),
      paid30: series(all(db, "select paid_at as ts, cents from payouts where status = 'paid' and paid_at > ?", since), now, 30, (r) => r.cents / 100),
    },
  }
}
export function personDashboard(db, now, actor, id) {
  needOwner(actor)
  const m = one(db, 'select * from members where id = ?', Number(id)) ?? fail(404, 'not_found', 'No such person.')
  const since = now - 30 * DAY
  return {
    person: publicMember(m),
    balance: balance(db, now, m.id),
    done30: series(all(db, "select decided_at as ts from tasks where assignee_id = ? and status = 'approved' and decided_at > ?", m.id, since), now),
    clicks30: series(all(db, 'select ts from clicks where member_id = ? and ts > ?', m.id, since), now),
    signups30: series(all(db, "select ts from signups where member_id = ? and status = 'verified' and ts > ?", m.id, since), now),
    points30: series(all(db, 'select ts, points from points where member_id = ? and points > 0 and ts > ?', m.id, since), now, 30, (r) => r.points),
    tasks: all(db, `select ${TASK_COLS} from tasks t left join members m on m.id = t.assignee_id where t.assignee_id = ? order by t.id desc limit 50`, m.id).map((t) => taskView(t, now)),
    signups: all(db, 'select id, ts, product, status, reason, email_domain from signups where member_id = ? order by id desc limit 50', m.id),
    payouts: myPayouts(db, m.id),
    sessions: Number(one(db, 'select count(*) n from sessions where member_id = ?', m.id).n),
  }
}
export function auditLog(db, actor, { before } = {}) {
  needOwner(actor)
  const rows = before ? all(db, 'select a.*, m.email as actor from audit a left join members m on m.id = a.actor_id where a.id < ? order by a.id desc limit 200', Number(before)) : all(db, 'select a.*, m.email as actor from audit a left join members m on m.id = a.actor_id order by a.id desc limit 200')
  return rows.map((r) => ({ id: r.id, ts: r.ts, actor: r.actor ?? 'system', action: r.action, target: r.target, detail: r.detail ? JSON.parse(r.detail) : null }))
}

/* ------------------------------------------------------ settings insights --- */

/**
 * What the owner's Settings page draws from (real rows only): points issued per Pacific day (14 days), verified and
 * pending sign-ups per product per day (7 days), and per active ambassador the raw numbers the live payout preview
 * needs (net points, recent earned points by age in days, USD already paid this month). Employees: monthly pay.
 */
export function settingsInsights(db, now, month = laDay(now).slice(0, 7)) {
  const pts = all(db, "select ts, points from points where points > 0 and kind in ('signup','post','listing','onchain','adjust') and ts > ?", now - 14 * DAY)
  const sign = all(db, 'select ts, product from signups where ts > ?', now - 7 * DAY)
  const products = [...new Set(sign.map((r) => r.product))]
  const signups = Object.fromEntries(products.map((p) => [p, series(sign.filter((r) => r.product === p), now, 7).map(([, v]) => v)]))
  const ambassadors = all(db, "select id from members where status = 'active' and role = 'ambassador'").map((m) => {
    const rows = all(db, 'select ts, kind, points from points where member_id = ?', m.id)
    const recent = new Map()
    for (const r of rows) {
      if (r.points <= 0 || r.kind === 'payout_return' || r.ts <= now - 90 * DAY) continue
      const age = Math.floor((now - r.ts) / DAY)
      recent.set(age, (recent.get(age) ?? 0) + r.points)
    }
    const paid = Number(one(db, "select coalesce(sum(p.cents), 0) n from payouts p join batches b on b.id = p.batch_id where p.member_id = ? and b.month = ? and p.status != 'cancelled'", m.id, month).n)
    return { net: rows.reduce((a, r) => a + r.points, 0), recent: [...recent].sort((a, b) => a[0] - b[0]), paidMonthCents: paid }
  })
  const employees = all(db, "select pay_cents_month c from members where status = 'active' and role in ('staff','seo','lead') and pay_cents_month > 0").map((r) => r.c)
  return { pointsDaily: series(pts, now, 14, (r) => r.points), signups, ambassadors, employeeMonthCents: employees.reduce((a, c) => a + c, 0), employees: employees.length, month }
}

/** Hide the Getting started card, or mark the tour seen (both stay off on every device). */
export function setOnboarding(db, now, actor, { tour, hideStarted }) {
  if (tour != null) run(db, 'update members set tour_done_at = ? where id = ?', tour ? now : null, actor.id)
  if (hideStarted) run(db, 'update members set started_hidden_at = ? where id = ?', now, actor.id)
  return { ok: true }
}

/* ---------------------------------------------------------------- X handle --- */

/** The member's own X handle: one per member, never shared by two members. Every change is logged. */
export function setXHandle(db, now, actor, value) {
  const h = value === '' || value == null ? null : normHandle(value) ?? fail(400, 'bad_handle', 'That is not an X handle (letters, numbers and _ , 15 at most).')
  if (h && one(db, 'select id from members where lower(x_handle) = ? and id != ?', h, actor.id)) fail(409, 'handle_taken', 'Another member already linked this X handle.')
  if (one(db, "select 1 from tasks where assignee_id = ? and verify_state = 'holding'", actor.id) && (actor.x_handle ?? null) !== h) fail(409, 'handle_holding', 'You have X posts waiting for their 7-day check. Change the handle after they are paid.')
  run(db, 'update members set x_handle = ?, x_handle_at = ? where id = ?', h, h ? now : null, actor.id)
  audit(db, now, actor.id, 'member.x_handle', actor.id, { from: actor.x_handle ?? null, to: h })
  return { xHandle: h }
}

/* ----------------------------------------------------------- weekly work --- */

const LA_TZ = 'America/Los_Angeles'
/** Monday 00:00 Pacific of the week holding ts, and its ISO week label (2026-W51). */
export function weekOf(ts) {
  const d = laDay(ts) // YYYY-MM-DD in Pacific time
  const day = new Date(`${d}T12:00:00Z`)
  const dow = (day.getUTCDay() + 6) % 7 // Monday = 0
  const mon = new Date(day.getTime() - dow * DAY)
  const monDay = mon.toISOString().slice(0, 10)
  const start = startOfDay(monDay)
  const th = new Date(mon.getTime() + 3 * DAY)
  const y = th.getUTCFullYear()
  const w = 1 + Math.round((th - Date.UTC(y, 0, 4) - 3 * DAY + ((new Date(Date.UTC(y, 0, 4)).getUTCDay() + 6) % 7) * DAY) / (7 * DAY))
  return { key: `${y}-W${String(w).padStart(2, '0')}`, start, end: startOfDay(addDays(monDay, 7)), monday: monDay }
}
export function weekByKey(key, now) {
  if (!/^\d{4}-W\d{2}$/.test(String(key ?? ''))) return weekOf(now)
  for (let i = 0; i < 160; i++) {
    const w = weekOf(now - i * 7 * DAY)
    if (w.key === key) return w
    if (w.key < key) break
  }
  return weekOf(now)
}

/** What a person did in one week (Pacific Monday to Sunday). Real rows only. */
function personWeek(db, m, w) {
  const q = (sql, ...a) => Number(one(db, sql, ...a).n)
  const done = q("select count(*) n from tasks where assignee_id = ? and status = 'approved' and decided_at >= ? and decided_at < ?", m.id, w.start, w.end)
  return {
    id: m.id,
    name: m.name || m.email.split('@')[0],
    role: m.role,
    tasksDone: done,
    verified: q("select count(*) n from tasks where assignee_id = ? and status = 'approved' and verified_at is not null and decided_at >= ? and decided_at < ?", m.id, w.start, w.end),
    byHand: q("select count(*) n from tasks where assignee_id = ? and status = 'approved' and verified_at is null and decided_at >= ? and decided_at < ?", m.id, w.start, w.end),
    listingsLive: q('select count(*) n from listings l join tasks t on t.id = l.task_id where t.assignee_id = ? and l.live_since >= ? and l.live_since < ?', m.id, w.start, w.end),
    postsLive: q("select count(*) n from tasks where assignee_id = ? and template in ('social_share','forum_post') and status = 'approved' and verified_at is not null and decided_at >= ? and decided_at < ?", m.id, w.start, w.end),
    postsHolding: q("select count(*) n from tasks where assignee_id = ? and verify_state = 'holding'", m.id),
    clicks: q('select count(*) n from clicks where member_id = ? and ts >= ? and ts < ?', m.id, w.start, w.end),
    signups: q("select count(*) n from signups where member_id = ? and status = 'verified' and ts >= ? and ts < ?", m.id, w.start, w.end),
    points: q("select coalesce(sum(points), 0) n from points where member_id = ? and points > 0 and kind in ('signup','post','listing','onchain','adjust') and ts >= ? and ts < ?", m.id, w.start, w.end),
    open: q("select count(*) n from tasks where assignee_id = ? and status in ('open','rejected') and closed_at is null", m.id),
  }
}
/**
 * Weekly summary. A member sees their own week; the owner (and leads) see everyone, the team totals, who did what for
 * each product, and the alerts. Sign-ups through links come from each product's own key; a product without one says
 * "not connected".
 */
export function weekly(db, now, actor, { week } = {}) {
  const w = weekByKey(week, now)
  const prev = weekOf(w.start - DAY)
  const next = w.end <= now ? weekOf(w.end + DAY) : null
  const mgr = isManager(actor)
  const members = mgr ? all(db, "select * from members where status = 'active' and role != 'owner' order by role, name, email") : [actor]
  const people = members.map((m) => personWeek(db, m, w))
  const days = Array.from({ length: 7 }, (_, i) => laDay(w.start + i * DAY + 3_600_000))
  const perDay = (sql, ...a) => {
    const rows = all(db, sql, ...a)
    return days.map((d) => [d, rows.filter((r) => laDay(r.ts) === d).length])
  }
  const who = mgr ? '' : ' and assignee_id = ?'
  const whoArg = mgr ? [] : [actor.id]
  const out = {
    week: { key: w.key, start: w.start, end: w.end, monday: w.monday, prev: prev.key, next: next?.key ?? null, current: now >= w.start && now < w.end },
    people,
    daily: perDay(`select decided_at as ts from tasks where status = 'approved' and decided_at >= ? and decided_at < ?${who}`, w.start, w.end, ...whoArg),
    connected: all(db, 'select product from event_keys').map((r) => r.product),
  }
  if (mgr) {
    const rows = all(db, "select t.product, t.assignee_id, t.template, t.verified_at, coalesce(nullif(m.name, ''), m.email) as name from tasks t join members m on m.id = t.assignee_id where t.status = 'approved' and t.decided_at >= ? and t.decided_at < ?", w.start, w.end)
    const byProduct = new Map()
    for (const r of rows) {
      const p = byProduct.get(r.product) ?? byProduct.set(r.product, { product: r.product, tasks: 0, verified: 0, people: new Map() }).get(r.product)
      p.tasks++
      if (r.verified_at) p.verified++
      const pp = p.people.get(r.assignee_id) ?? p.people.set(r.assignee_id, { id: r.assignee_id, name: r.name.split('@')[0], n: 0 }).get(r.assignee_id)
      pp.n++
    }
    const live = all(db, 'select l.product, count(*) n from listings l where l.live_since >= ? and l.live_since < ? group by l.product', w.start, w.end)
    const clicks = all(db, 'select product, count(*) n from clicks where ts >= ? and ts < ? group by product', w.start, w.end)
    const sign = all(db, "select product, count(*) n from signups where status = 'verified' and ts >= ? and ts < ? group by product", w.start, w.end)
    const ids = new Set([...byProduct.keys(), ...live.map((r) => r.product), ...clicks.map((r) => r.product), ...sign.map((r) => r.product)])
    out.products = [...ids].map((id) => {
      const p = byProduct.get(id)
      return { product: id, tasks: p?.tasks ?? 0, verified: p?.verified ?? 0, listingsLive: Number(live.find((r) => r.product === id)?.n ?? 0), clicks: Number(clicks.find((r) => r.product === id)?.n ?? 0), signups: out.connected.includes(id) ? Number(sign.find((r) => r.product === id)?.n ?? 0) : null, people: p ? [...p.people.values()].sort((a, b) => b.n - a.n) : [] }
    }).sort((a, b) => b.tasks - a.tasks || b.clicks - a.clicks)
    out.alerts = alerts(db, now)
  }
  return out
}

/** Work that sits too long. Thresholds in plain numbers; each alert links to the task. */
export const ALERT_RULES = Object.freeze({ reviewHours: 72, handHours: 48, overdueDays: 2, idleDays: 7 })
export function alerts(db, now) {
  const H = 3_600_000
  const name = "coalesce(nullif(m.name, ''), m.email)"
  const pick = (sql, ...a) => all(db, sql, ...a).map((r) => ({ id: r.id, title: r.title, product: r.product, who: r.who ? String(r.who).split('@')[0] : null, since: r.since }))
  return [
    { key: 'review', label: `Waiting for review over ${ALERT_RULES.reviewHours} h`, items: pick(`select t.id, t.title, t.product, ${name} as who, t.submitted_at as since from tasks t left join members m on m.id = t.assignee_id where t.status = 'submitted' and coalesce(t.verify_state, '') != 'holding' and t.submitted_at < ? order by t.submitted_at limit 50`, now - ALERT_RULES.reviewHours * H) },
    { key: 'hand', label: `Needs a reviewer over ${ALERT_RULES.handHours} h`, items: pick(`select t.id, t.title, t.product, ${name} as who, coalesce(t.verify_at, t.submitted_at) as since from tasks t left join members m on m.id = t.assignee_id where t.status = 'submitted' and t.verify_state = 'needs_review' and coalesce(t.verify_at, t.submitted_at) < ? order by since limit 50`, now - ALERT_RULES.handHours * H) },
    { key: 'overdue', label: `Overdue more than ${ALERT_RULES.overdueDays} days`, items: pick(`select t.id, t.title, t.product, ${name} as who, t.due_at as since from tasks t left join members m on m.id = t.assignee_id where t.status in ('open','rejected') and t.closed_at is null and t.due_at is not null and t.due_at < ? order by t.due_at limit 50`, now - ALERT_RULES.overdueDays * DAY) },
    { key: 'idle', label: `Taken, no proof after ${ALERT_RULES.idleDays} days`, items: pick(`select t.id, t.title, t.product, ${name} as who, t.created_at as since from tasks t join members m on m.id = t.assignee_id where t.status = 'open' and t.closed_at is null and t.due_at is null and t.created_at < ? order by t.created_at limit 50`, now - ALERT_RULES.idleDays * DAY) },
  ].filter((a) => a.items.length)
}

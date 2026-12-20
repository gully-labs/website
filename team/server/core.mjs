// Team portal rules: people, tasks, listings, forum texts, tracked links, points and payouts.
// Pure functions over the database (db.mjs) so every rule has a test (team/scripts/test-*.mjs). No HTTP here.
import crypto from 'node:crypto'
import { all, DEFAULT_SETTINGS, getSettings, one, ROLES, run, TEMPLATES, tx } from './db.mjs'
import { bannedHits } from './phrases.mjs'
import { isDisposable } from './disposable.mjs'
import { PRODUCTS, productById } from './products.mjs'

export class Fail extends Error {
  constructor(status, code, message) {
    super(message)
    Object.assign(this, { status, code })
  }
}
const fail = (status, code, message) => {
  throw new Fail(status, code, message)
}

const DAY = 86_400_000
export const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex')
const HASH_SALT = process.env.TEAM_HASH_SALT || 'gully-team'
/** A salted hash of an IP, device or account id: enough to compare two, never the value itself. */
export const tag = (v) => (v ? sha(`${HASH_SALT}:${String(v).trim().toLowerCase()}`).slice(0, 32) : null)
const laDay = (ts) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date(ts))
const laMonth = (ts) => laDay(ts).slice(0, 7)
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
  tasks: ROLES,
  listings: ['owner', 'lead', 'staff', 'seo'],
  posts: ['owner', 'lead', 'staff', 'ambassador'],
  share: ROLES,
  points: ['owner', 'ambassador'],
  seo: ['owner', 'lead', 'seo'],
  people: ['owner'],
  payouts: ['owner'],
  settings: ['owner'],
  audit: ['owner'],
})
export const canOpen = (m, area) => !!AREAS[area]?.includes(m.role)
export function need(m, area) {
  if (!canOpen(m, area)) fail(403, 'forbidden', 'Your role does not open this page.')
}
const needOwner = (m) => isOwner(m) || fail(403, 'forbidden', 'Only the owner can do this.')
const needManager = (m) => isManager(m) || fail(403, 'forbidden', 'Only a lead or the owner can do this.')

/* ----------------------------------------------------------------- people --- */

const publicMember = (m) => m && { id: m.id, email: m.email, name: m.name, role: m.role, status: m.status, wallet: m.wallet, walletVerified: !!m.wallet_verified_at, refCode: m.ref_code, invitedAt: m.invited_at, joinedAt: m.joined_at, removedAt: m.removed_at }
const newRef = () => crypto.randomBytes(5).toString('base64url').replace(/[-_]/g, 'x').toLowerCase()

/** The owner account always exists. OWNER_SUB is the Oriden sub of the owner admin (never an email match). */
export function ensureOwner(db, now, { sub, email: mail = 'owner@gullylabs.xyz', name = 'Owner' }) {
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
    run(db, "update members set role = ?, name = ?, status = 'invited', sub = null, invited_by = ?, invited_at = ?, joined_at = null, removed_at = null where id = ?", role, name || have.name, actor.id, now, have.id)
    id = have.id
  } else {
    id = Number(run(db, 'insert into members (email, name, role, ref_code, invited_by, invited_at) values (?,?,?,?,?,?)', mail, name, role, newRef(), actor.id, now).lastInsertRowid)
  }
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
  return m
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

/* --------------------------------------------------------------- sessions --- */

export function createSession(db, now, memberId) {
  const token = crypto.randomBytes(32).toString('base64url')
  const csrf = crypto.randomBytes(24).toString('base64url')
  run(db, 'insert into sessions (id, member_id, csrf, created, seen) values (?,?,?,?,?)', sha(token), memberId, csrf, now, now)
  audit(db, now, memberId, 'session.start', memberId)
  return { token, csrf }
}
const SESSION_MS = 12 * 3_600_000
const IDLE_MS = 2 * 3_600_000
export function sessionMember(db, now, token) {
  if (typeof token !== 'string' || token.length < 20 || token.length > 100) return null
  const id = sha(token)
  const s = one(db, 'select * from sessions where id = ?', id)
  if (!s) return null
  if (now - s.created > SESSION_MS || now - s.seen > IDLE_MS) {
    run(db, 'delete from sessions where id = ?', id)
    return null
  }
  const m = one(db, 'select * from members where id = ?', s.member_id)
  if (!m || m.status !== 'active') {
    run(db, 'delete from sessions where member_id = ?', s.member_id)
    return null
  }
  if (now - s.seen > 60_000) run(db, 'update sessions set seen = ? where id = ?', now, id)
  return { member: m, csrf: s.csrf }
}
export function endSession(db, token) {
  if (typeof token === 'string') run(db, 'delete from sessions where id = ?', sha(token))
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
    status: t.status,
    overdue: !!t.due_at && t.due_at < now && (t.status === 'open' || t.status === 'rejected'),
    proofUrl: t.proof_url,
    proofFile: t.proof_file ? `/api/proof/${t.id}` : null,
    proofNote: t.proof_note,
    submittedAt: t.submitted_at,
    decidedAt: t.decided_at,
    rejectReason: t.reject_reason,
    textId: t.text_id,
    listingId: t.listing_id,
  }

export function createTask(db, now, actor, body) {
  needManager(actor)
  const template = TEMPLATES.includes(body.template) ? body.template : fail(400, 'bad_template', 'Pick a task type.')
  const p = product(body.product)
  const title = str(body.title, 140, 'Title')
  const details = str(body.details, 4000, 'Details', { required: false })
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
      if (have && have.status !== 'todo' && have.status !== 'rejected') fail(409, 'duplicate_listing', `${p.name} is already ${have.status === 'live' ? 'listed' : 'being listed'} on ${site}.`)
      listingId = have ? have.id : Number(run(db, 'insert into listings (product, site, site_name, submit_url, created_at) values (?,?,?,?,?)', p.id, site, site, null, now).lastInsertRowid)
    }
    let textId = null
    if (body.textId != null && body.textId !== '') {
      const t = one(db, 'select * from texts where id = ?', Number(body.textId)) ?? fail(400, 'bad_text', 'That text is not in the approved list.')
      if (site && one(db, 'select 1 from text_uses where text_id = ? and site = ?', t.id, site)) fail(409, 'duplicate_text', `This text was already posted on ${site}. Pick another text.`)
      textId = t.id
    }
    const id = Number(run(db, 'insert into tasks (template, title, product, site, details, assignee_id, created_by, created_at, due_at, text_id, listing_id) values (?,?,?,?,?,?,?,?,?,?,?)', template, title, p.id, site, details, assignee?.id ?? null, actor.id, now, dueAt, textId, listingId).lastInsertRowid)
    if (listingId) run(db, "update listings set status = 'assigned', task_id = ? where id = ?", id, listingId)
    audit(db, now, actor.id, 'task.create', id, { template, assignee: assignee?.id ?? null })
    return getTask(db, now, actor, id)
  })
}

function rawTask(db, id) {
  return one(db, `select ${TASK_COLS} from tasks t left join members m on m.id = t.assignee_id where t.id = ?`, Number(id))
}
/** A member sees a task only when it is theirs or unassigned (to pick up); leads and the owner see all. */
const seesTask = (m, t) => isManager(m) || t.assignee_id === m.id || (t.assignee_id == null && t.status === 'open' && roleFits(m, t))
// Unassigned work is offered only to roles that do that kind of work.
const roleFits = (m, t) => (m.role === 'ambassador' ? t.template === 'social_share' || t.template === 'forum_post' : m.role === 'seo' ? t.template === 'seo_fix' || t.template === 'listing' || t.template === 'submission' : true)
export function getTask(db, now, actor, id) {
  const t = rawTask(db, id)
  if (!t || !seesTask(actor, t)) fail(404, 'not_found', 'No such task.')
  return taskView(t, now)
}
export function listTasks(db, now, actor, { scope = 'mine' } = {}) {
  let rows
  if (scope === 'all' && isManager(actor)) rows = all(db, `select ${TASK_COLS} from tasks t left join members m on m.id = t.assignee_id order by t.status = 'approved', coalesce(t.due_at, 9e15), t.id desc limit 500`)
  else if (scope === 'review' && isManager(actor)) rows = all(db, `select ${TASK_COLS} from tasks t left join members m on m.id = t.assignee_id where t.status = 'submitted' order by t.submitted_at limit 500`)
  else if (scope === 'open') rows = all(db, `select ${TASK_COLS} from tasks t left join members m on m.id = t.assignee_id where t.assignee_id is null and t.status = 'open' order by coalesce(t.due_at, 9e15) limit 200`).filter((t) => seesTask(actor, t))
  else rows = all(db, `select ${TASK_COLS} from tasks t left join members m on m.id = t.assignee_id where t.assignee_id = ? order by t.status = 'approved', coalesce(t.due_at, 9e15), t.id desc limit 500`, actor.id)
  return rows.map((t) => taskView(t, now))
}
export function assignTask(db, now, actor, id, assigneeId) {
  const t = rawTask(db, id) ?? fail(404, 'not_found', 'No such task.')
  const self = Number(assigneeId) === actor.id
  if (!isManager(actor)) {
    // A member may only pick up an unassigned task for themselves.
    if (!self || t.assignee_id != null || !seesTask(actor, t)) fail(403, 'forbidden', 'Only a lead or the owner assigns tasks.')
  }
  if (t.status === 'approved') fail(400, 'closed', 'This task is done.')
  const a = assigneeId == null || assigneeId === '' ? null : (one(db, "select id from members where id = ? and status = 'active'", Number(assigneeId)) ?? fail(400, 'bad_assignee', 'That person is not on the team.'))
  run(db, 'update tasks set assignee_id = ? where id = ?', a?.id ?? null, t.id)
  audit(db, now, actor.id, 'task.assign', t.id, { to: a?.id ?? null })
  return getTask(db, now, actor, t.id)
}

/** Proof: a link is always needed; a screenshot is optional (checked and stored by proof.mjs before this call). */
export function submitProof(db, now, actor, id, { url, note, file }) {
  const t = rawTask(db, id)
  if (!t || t.assignee_id !== actor.id) fail(404, 'not_found', 'No such task.')
  if (t.status !== 'open' && t.status !== 'rejected') fail(400, 'closed', 'This task is already sent in.')
  const u = httpUrl(url, t.template === 'forum_post' ? 'Posted at' : 'Proof link')
  const proofSite = siteOf(u.href)
  return tx(db, () => {
    if (t.text_id) {
      // The same approved text never goes on the same site twice, whoever posts it.
      const used = one(db, 'select * from text_uses where text_id = ? and site = ?', t.text_id, proofSite)
      if (used && used.task_id !== t.id) fail(409, 'duplicate_text', `This text is already posted on ${proofSite}. Use another text for that site.`)
      if (!used) run(db, 'insert into text_uses (text_id, site, url, member_id, task_id, ts) values (?,?,?,?,?,?)', t.text_id, proofSite, u.href, actor.id, t.id, now)
      else run(db, 'update text_uses set url = ?, ts = ? where id = ?', u.href, now, used.id)
    }
    run(db, "update tasks set status = 'submitted', proof_url = ?, proof_note = ?, proof_file = coalesce(?, proof_file), submitted_at = ?, reject_reason = null where id = ?", u.href, str(note, 1000, 'Note', { required: false }), file ?? null, now, t.id)
    if (t.listing_id) run(db, "update listings set status = 'submitted', live_url = ? where id = ?", u.href, t.listing_id)
    audit(db, now, actor.id, 'task.submit', t.id)
    return getTask(db, now, actor, t.id)
  })
}

export function decideTask(db, now, actor, id, { approve, reason }) {
  needManager(actor)
  const t = rawTask(db, id) ?? fail(404, 'not_found', 'No such task.')
  if (t.status !== 'submitted') fail(400, 'not_submitted', 'There is no proof to review on this task.')
  if (t.assignee_id === actor.id && !isOwner(actor)) fail(403, 'own_task', 'Someone else has to review your own task.')
  return tx(db, () => {
    if (approve) {
      run(db, "update tasks set status = 'approved', decided_by = ?, decided_at = ?, reject_reason = null where id = ?", actor.id, now, t.id)
      if (t.listing_id) run(db, "update listings set status = 'live' where id = ?", t.listing_id)
      const kind = t.template === 'forum_post' || t.template === 'social_share' ? 'post' : t.template === 'listing' || t.template === 'submission' ? 'listing' : null
      if (kind && t.assignee_id) award(db, now, t.assignee_id, kind, `task:${t.id}`)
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

export function listListings(db, actor, { product: p } = {}) {
  need(actor, 'listings')
  const rows = p ? all(db, 'select * from listings where product = ? order by status, site', String(p)) : all(db, 'select * from listings order by product, status, site')
  return rows.map((l) => ({ id: l.id, product: l.product, site: l.site, siteName: l.site_name || l.site, submitUrl: l.submit_url, kind: l.kind, status: l.status, taskId: l.task_id, liveUrl: l.live_url }))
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
  if (l.status !== 'todo' && l.status !== 'rejected') fail(409, 'duplicate_listing', `Someone already has ${l.site}.`)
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
  const s = getSettings(db)
  const base = Math.max(0, Math.floor(s[`points_${kind}`] ?? 0))
  const earned = all(db, "select ts, points from points where member_id = ? and kind in ('signup','post','listing') and ts > ?", m.id, now - 32 * DAY)
  const today = earned.filter((r) => laDay(r.ts) === laDay(now)).reduce((a, r) => a + r.points, 0)
  const month = earned.filter((r) => laMonth(r.ts) === laMonth(now)).reduce((a, r) => a + r.points, 0)
  const room = Math.max(0, Math.min(s.cap_points_day - today, s.cap_points_month - month))
  const pts = Math.min(base, room)
  run(db, 'insert into points (ts, member_id, kind, ref, points, note) values (?,?,?,?,?,?)', now, m.id, kind, ref, pts, pts < base ? 'cap reached' : null)
  return pts
}

/** Balance of one member. Earned points sit on hold for hold_days before they can be paid out. */
export function balance(db, now, memberId) {
  const s = getSettings(db)
  const rows = all(db, 'select ts, kind, points from points where member_id = ?', memberId)
  const cut = now - s.hold_days * DAY
  let total = 0
  let onHold = 0
  for (const r of rows) {
    total += r.points
    if (r.points > 0 && r.kind !== 'payout_return' && r.ts > cut) onHold += r.points
  }
  const available = Math.max(0, total - onHold)
  return { total, onHold, available, rate: s.rate_usd_per_point, availableCents: Math.floor(available * s.rate_usd_per_point * 100 + 1e-6), holdDays: s.hold_days, minPayoutCents: Math.round(s.min_payout_usd * 100) }
}
export function myPoints(db, now, actor) {
  need(actor, 'points')
  return {
    balance: balance(db, now, actor.id),
    ledger: all(db, 'select id, ts, kind, points, note from points where member_id = ? order by ts desc, id desc limit 200', actor.id),
    payouts: all(db, 'select id, points, cents, status, requested_at, paid_at, tx_hash, reason from payouts where member_id = ? order by id desc limit 100', actor.id).map(payoutView),
    wallet: actor.wallet,
    walletVerified: !!actor.wallet_verified_at,
    payoutsOpen: getSettings(db).payouts_open === 1,
  }
}

/**
 * The payout switch. Closing is always allowed. Opening needs all three: the marketing Safe address set, counsel's
 * sign-off on the ambassador terms recorded, and `safeIsContract` (the caller read Base and found contract code at
 * that address: a predicted Safe that was never created has none). No money moves here.
 */
export function setPayoutsOpen(db, now, actor, open, { safeIsContract = false } = {}) {
  needOwner(actor)
  const s = getSettings(db)
  if (open) {
    if (!ADDR.test(String(s.marketing_safe ?? ''))) fail(409, 'no_safe', 'Set the Gully Labs marketing Safe first.')
    if (s.terms_counsel_ok !== 1) fail(409, 'no_counsel', 'Counsel has not signed the ambassador terms yet.')
    if (!safeIsContract) fail(409, 'safe_not_live', 'Base shows no Safe at that address yet. Create the Safe first.')
  }
  run(db, "insert into settings (key, value) values ('payouts_open', ?) on conflict(key) do update set value = excluded.value", open ? '1' : '0')
  audit(db, now, actor.id, open ? 'payouts.open' : 'payouts.close', null, { safe: s.marketing_safe || null })
  return getSettings(db)
}

/* ---------------------------------------------------------------- payouts --- */

const payoutView = (p) => ({ id: p.id, memberId: p.member_id, member: p.member_name, points: p.points, cents: p.cents, wallet: p.wallet, status: p.status, requestedAt: p.requested_at, paidAt: p.paid_at, txHash: p.tx_hash, reason: p.reason, batchId: p.batch_id })
const ADDR = /^0x[0-9a-fA-F]{40}$/

/** The wallet comes from the member's Oriden account at sign-in (never typed into the portal). */
export function setVerifiedWallet(db, now, memberId, wallet) {
  if (!ADDR.test(String(wallet ?? ''))) return false
  const m = one(db, 'select wallet from members where id = ?', memberId)
  if (m?.wallet?.toLowerCase() === wallet.toLowerCase()) return true
  run(db, 'update members set wallet = ?, wallet_verified_at = ? where id = ?', wallet, now, memberId)
  audit(db, now, memberId, 'wallet.verified', memberId, { wallet })
  return true
}

export function requestPayout(db, now, actor) {
  if (actor.role !== 'ambassador') fail(403, 'forbidden', 'Payouts are for ambassadors.')
  const s = getSettings(db)
  if (s.payouts_open !== 1) fail(409, 'payouts_soon', 'Payouts open soon. Your points keep counting.')
  if (!(s.rate_usd_per_point > 0)) fail(409, 'no_rate', 'The owner has not set a points rate yet, so points cannot be paid out.')
  if (!actor.wallet || !actor.wallet_verified_at) fail(409, 'no_wallet', 'Add a wallet to your Oriden account, then sign in again.')
  return tx(db, () => {
    if (one(db, "select 1 from payouts where member_id = ? and status in ('requested','approved','sent')", actor.id)) fail(409, 'open_request', 'You already have a payout waiting.')
    const b = balance(db, now, actor.id)
    let cents = b.availableCents
    if (cents < b.minPayoutCents) fail(409, 'below_minimum', `You need $${(b.minPayoutCents / 100).toFixed(2)} of points past the ${b.holdDays}-day hold to ask for a payout.`)
    // Monthly cap per person: what is over the cap stays as points for next month.
    const paidThisMonth = all(db, "select cents, requested_at from payouts where member_id = ? and status in ('approved','sent','paid')", actor.id).filter((p) => laMonth(p.requested_at) === laMonth(now)).reduce((a, p) => a + p.cents, 0)
    const room = Math.round(s.cap_payout_month_usd * 100) - paidThisMonth
    if (room < b.minPayoutCents) fail(409, 'month_cap', 'You reached this month\'s payout limit. Your points stay and can be paid next month.')
    cents = Math.min(cents, room)
    const pts = Math.ceil(cents / 100 / s.rate_usd_per_point - 1e-9)
    const id = Number(run(db, 'insert into payouts (member_id, points, cents, rate, wallet, requested_at) values (?,?,?,?,?,?)', actor.id, pts, cents, s.rate_usd_per_point, actor.wallet, now).lastInsertRowid)
    // The points leave the balance now, so they cannot be asked for twice; a rejection puts them back.
    run(db, "insert into points (ts, member_id, kind, ref, points, note) values (?,?,'payout',?,?,?)", now, actor.id, `payout:${id}`, -pts, null)
    audit(db, now, actor.id, 'payout.request', id, { cents })
    return payoutView(one(db, 'select * from payouts where id = ?', id))
  })
}

export function listPayouts(db, actor) {
  needOwner(actor)
  return {
    payouts: all(db, 'select p.*, coalesce(nullif(m.name, \'\'), m.email) as member_name from payouts p join members m on m.id = p.member_id order by p.id desc limit 500').map(payoutView),
    batches: all(db, 'select * from batches order by id desc limit 100').map((b) => ({ id: b.id, createdAt: b.created_at, status: b.status, totalCents: b.total_cents, safe: b.safe, tendraRef: b.tendra_ref, note: b.note })),
  }
}

function returnPoints(db, now, p, why) {
  run(db, "insert or ignore into points (ts, member_id, kind, ref, points, note) values (?,?,'payout_return',?,?,?)", now, p.member_id, `payout:${p.id}`, p.points, why)
}

export function rejectPayout(db, now, actor, id, reason) {
  needOwner(actor)
  const p = one(db, 'select * from payouts where id = ?', Number(id)) ?? fail(404, 'not_found', 'No such payout.')
  if (p.status !== 'requested') fail(400, 'not_open', 'Only a waiting request can be turned down.')
  const why = str(reason, 500, 'A reason')
  tx(db, () => {
    run(db, "update payouts set status = 'rejected', decided_at = ?, reason = ? where id = ?", now, why, p.id)
    returnPoints(db, now, p, 'payout turned down')
    audit(db, now, actor.id, 'payout.reject', p.id, { reason: why.slice(0, 200) })
  })
}

/**
 * The owner's weekly batch: the chosen waiting requests become one batch paid from the Gully Labs marketing Safe.
 * Refused when no marketing Safe is set, when the Safe is another product's (funds never tangle), when a member has
 * been removed or changed wallet since asking, or when the batch is over the batch cap. Nothing is sent here: the batch
 * goes to Tendra payouts (tendra.mjs) and the owner signs in the Safe.
 */
export function approveBatch(db, now, actor, ids, { otherSafes = [] } = {}) {
  needOwner(actor)
  const s = getSettings(db)
  if (s.payouts_open !== 1) fail(409, 'payouts_soon', 'Payouts are switched off until the marketing Safe exists and counsel signs the ambassador terms.')
  const safe = String(s.marketing_safe ?? '')
  if (!ADDR.test(safe)) fail(409, 'no_safe', 'The Gully Labs marketing Safe is not set yet (Settings). No payout can be approved before it is.')
  if (otherSafes.some((a) => String(a).toLowerCase() === safe.toLowerCase())) fail(409, 'wrong_safe', "That Safe belongs to another product. Payouts come only from the Gully Labs marketing Safe.")
  const list = [...new Set((Array.isArray(ids) ? ids : []).map(Number))].filter((n) => n > 0)
  if (!list.length) fail(400, 'empty', 'Pick at least one request.')
  return tx(db, () => {
    const rows = list.map((id) => one(db, 'select p.*, m.status as m_status, m.wallet as m_wallet from payouts p join members m on m.id = p.member_id where p.id = ?', id) ?? fail(404, 'not_found', `Payout ${id} does not exist.`))
    for (const p of rows) {
      if (p.status !== 'requested') fail(400, 'not_open', `Payout ${p.id} is not waiting.`)
      if (p.m_status !== 'active') fail(409, 'removed', `Payout ${p.id}: this person is no longer on the team. Turn it down instead.`)
      if (String(p.m_wallet ?? '').toLowerCase() !== p.wallet.toLowerCase()) fail(409, 'wallet_changed', `Payout ${p.id}: the wallet changed after the request. Turn it down and ask the member to request again.`)
    }
    const total = rows.reduce((a, p) => a + p.cents, 0)
    if (total > Math.round(s.cap_batch_usd * 100)) fail(409, 'batch_cap', `This batch is $${(total / 100).toFixed(2)}, over the $${s.cap_batch_usd} batch limit. Pick fewer requests or raise the limit in Settings.`)
    const bid = Number(run(db, 'insert into batches (created_at, created_by, total_cents, safe) values (?,?,?,?)', now, actor.id, total, safe).lastInsertRowid)
    for (const p of rows) run(db, "update payouts set status = 'approved', batch_id = ?, decided_at = ? where id = ?", bid, now, p.id)
    audit(db, now, actor.id, 'batch.approve', bid, { payouts: list, cents: total })
    return batchDetail(db, bid)
  })
}
export function batchDetail(db, id) {
  const b = one(db, 'select * from batches where id = ?', Number(id))
  if (!b) return null
  return {
    id: b.id,
    createdAt: b.created_at,
    status: b.status,
    totalCents: b.total_cents,
    safe: b.safe,
    tendraRef: b.tendra_ref,
    note: b.note,
    items: all(db, 'select p.*, coalesce(nullif(m.name, \'\'), m.email) as member_name, m.email as member_email from payouts p join members m on m.id = p.member_id where p.batch_id = ? order by p.id', b.id).map((p) => ({ ...payoutView(p), email: p.member_email })),
  }
}
export function markBatchSent(db, now, actor, id, { tendraRef, note }) {
  needOwner(actor)
  const b = one(db, 'select * from batches where id = ?', Number(id)) ?? fail(404, 'not_found', 'No such batch.')
  if (b.status !== 'approved') fail(400, 'bad_state', 'This batch was already handed over.')
  tx(db, () => {
    run(db, "update batches set status = 'sent', tendra_ref = ?, note = ? where id = ?", tendraRef ? String(tendraRef).slice(0, 200) : null, note ? String(note).slice(0, 500) : null, b.id)
    run(db, "update payouts set status = 'sent' where batch_id = ? and status = 'approved'", b.id)
    audit(db, now, actor.id, 'batch.sent', b.id, { tendraRef: tendraRef ?? null })
  })
}
/**
 * One payout is marked paid only with the transaction that paid it, after chain.mjs has read that transaction on Base
 * and found the USDC transfer from the marketing Safe to the member's wallet for the exact amount (`verified`).
 */
export function markPaid(db, now, actor, id, { txHash, verified }) {
  needOwner(actor)
  const p = one(db, 'select * from payouts where id = ?', Number(id)) ?? fail(404, 'not_found', 'No such payout.')
  if (p.status !== 'sent' && p.status !== 'approved') fail(400, 'bad_state', 'This payout is not waiting for payment.')
  if (!/^0x[0-9a-fA-F]{64}$/.test(String(txHash ?? ''))) fail(400, 'bad_tx', 'Paste the transaction hash (0x… 64 characters).')
  if (verified !== true) fail(409, 'not_on_chain', 'That transaction does not show this USDC payment from the marketing Safe on Base.')
  if (one(db, 'select 1 from payouts where tx_hash = ? and member_id != ?', txHash.toLowerCase(), p.member_id)) fail(409, 'tx_reused', 'That transaction is already recorded for another person.')
  tx(db, () => {
    run(db, "update payouts set status = 'paid', tx_hash = ?, paid_at = ? where id = ?", txHash.toLowerCase(), now, p.id)
    if (p.batch_id && !one(db, "select 1 from payouts where batch_id = ? and status != 'paid'", p.batch_id)) run(db, "update batches set status = 'paid' where id = ?", p.batch_id)
    audit(db, now, actor.id, 'payout.paid', p.id, { tx: txHash.toLowerCase() })
  })
  return payoutView(one(db, 'select p.*, m.email as member_name from payouts p join members m on m.id = p.member_id where p.id = ?', p.id))
}
export function markFailed(db, now, actor, id, reason) {
  needOwner(actor)
  const p = one(db, 'select * from payouts where id = ?', Number(id)) ?? fail(404, 'not_found', 'No such payout.')
  if (p.status !== 'sent' && p.status !== 'approved') fail(400, 'bad_state', 'This payout is not waiting for payment.')
  tx(db, () => {
    run(db, "update payouts set status = 'failed', reason = ?, decided_at = ? where id = ?", str(reason, 500, 'A reason'), now, p.id)
    returnPoints(db, now, p, 'payout failed, points returned')
    audit(db, now, actor.id, 'payout.failed', p.id)
  })
}
export const markReceipt = (db, now, id) => run(db, 'update payouts set receipt_at = ? where id = ?', now, Number(id))

/* --------------------------------------------------------------- settings --- */

const LIMITS = { terms_counsel_ok: [0, 1], rate_usd_per_point: [0, 10], min_payout_usd: [1, 10_000], hold_days: [14, 90], points_signup: [0, 1000], points_post: [0, 1000], points_listing: [0, 1000], cap_points_day: [0, 100_000], cap_points_month: [0, 1_000_000], cap_payout_month_usd: [0, 100_000], cap_batch_usd: [0, 1_000_000] }
export function saveSettings(db, now, actor, body, { otherSafes = [] } = {}) {
  needOwner(actor)
  const changed = {}
  for (const [k, v] of Object.entries(body ?? {})) {
    // payouts_open only moves through setPayoutsOpen (it needs the on-chain Safe check)
    if (!(k in DEFAULT_SETTINGS) || k === 'payout_chain_id' || k === 'payouts_open') continue
    let val
    if (k === 'marketing_safe') {
      val = String(v ?? '').trim()
      if (val && !ADDR.test(val)) fail(400, 'bad_safe', 'The Safe address must be 0x and 40 characters.')
      if (val && otherSafes.some((a) => String(a).toLowerCase() === val.toLowerCase())) fail(409, 'wrong_safe', "That Safe belongs to another product. Use the Gully Labs marketing Safe only.")
    } else {
      val = Number(v)
      const [lo, hi] = LIMITS[k]
      if (!Number.isFinite(val) || val < lo || val > hi) fail(400, 'bad_value', `${k.replaceAll('_', ' ')} must be between ${lo} and ${hi}.`)
      if (k !== 'rate_usd_per_point' && k !== 'min_payout_usd' && k !== 'cap_payout_month_usd' && k !== 'cap_batch_usd') val = Math.floor(val)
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
  for (const t of all(db, 'select status, due_at from tasks where assignee_id = ?', actor.id)) {
    out.tasks[t.status]++
    if (t.due_at && t.due_at < now && (t.status === 'open' || t.status === 'rejected')) out.tasks.overdue++
  }
  if (actor.role === 'ambassador') out.balance = balance(db, now, actor.id)
  if (isManager(actor)) out.toReview = Number(one(db, "select count(*) n from tasks where status = 'submitted'").n)
  if (isOwner(actor)) out.payoutsWaiting = Number(one(db, "select count(*) n from payouts where status = 'requested'").n)
  return out
}
/** Recent events for the live feed and toasts. A member gets their own; a lead and the owner get the team's task events. */
function recentEvents(db, actor, onlyMemberId) {
  const names = { 'task.approve': 'Task approved', 'task.reject': 'Task sent back', 'task.submit': 'Proof sent in', 'task.assign': 'Task assigned', 'payout.paid': 'Payout paid', 'payout.request': 'Payout asked for', 'member.join': 'Joined the team' }
  const rows = all(db, `select a.id, a.ts, a.action, a.target, a.actor_id from audit a where a.action in (${Object.keys(names).map(() => '?').join(',')}) order by a.id desc limit 200`, ...Object.keys(names))
  const out = []
  for (const r of rows) {
    let mine = r.actor_id === actor.id
    let title = null
    if (r.action.startsWith('task.')) {
      const t = one(db, 'select title, assignee_id from tasks where id = ?', Number(r.target))
      if (!t) continue
      mine = mine || t.assignee_id === actor.id
      title = t.title
    } else if (r.action.startsWith('payout.')) {
      const p = one(db, 'select member_id, cents from payouts where id = ?', Number(r.target))
      if (!p) continue
      mine = mine || p.member_id === actor.id
      if (!mine && !isOwner(actor)) continue
      title = `$${(p.cents / 100).toFixed(2)}`
    }
    if (onlyMemberId != null && !mine) continue
    out.push({ id: r.id, ts: r.ts, kind: r.action, label: names[r.action], title })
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
      tasksOpen: Number(one(db, "select count(*) n from tasks where assignee_id = ? and status in ('open','rejected')", m.id).n),
      tasksDone30: Number(one(db, "select count(*) n from tasks where assignee_id = ? and status = 'approved' and decided_at > ?", m.id, since).n),
      overdue: Number(one(db, "select count(*) n from tasks where assignee_id = ? and status in ('open','rejected') and due_at < ?", m.id, now).n),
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
    payouts: all(db, 'select * from payouts where member_id = ? order by id desc limit 50', m.id).map(payoutView),
    sessions: Number(one(db, 'select count(*) n from sessions where member_id = ?', m.id).n),
  }
}
export function auditLog(db, actor, { before } = {}) {
  needOwner(actor)
  const rows = before ? all(db, 'select a.*, m.email as actor from audit a left join members m on m.id = a.actor_id where a.id < ? order by a.id desc limit 200', Number(before)) : all(db, 'select a.*, m.email as actor from audit a left join members m on m.id = a.actor_id order by a.id desc limit 200')
  return rows.map((r) => ({ id: r.id, ts: r.ts, actor: r.actor ?? 'system', action: r.action, target: r.target, detail: r.detail ? JSON.parse(r.detail) : null }))
}

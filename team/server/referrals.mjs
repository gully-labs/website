// Referral rewards for the team (owner 2026-12-28). Off until the owner sets the amounts; nothing here sends money.
//
//   teammate  somebody applies through a person's own link (/r/<code>/team, or the same link through the Telegram bot).
//             The reward is earned once they are approved, stay active for D days and have N approved tasks.
//   customer  a new account that a product reports for the person's product link, at its first real action: the rule
//             that already exists in core.reportSignup, with its checks. One reward per person, whatever the product.
//
// One level only: a reward goes to the person whose link it was and to nobody above them. The first link counts. Fixed
// dollars, with the amount of the day it was earned, cut at the person's monthly limit. Anything that looks like one
// person behind two accounts (same network, device or wallet, or tasks the referrer approved) waits for the owner.
// Earned rewards are paid in the Monday run as a line of their own beside weekly pay (fixedpay.mjs): a reward is on at
// most one line that is ready or paid, so it is never paid twice.
import * as core from './core.mjs'
import { all, getSettings, one, run, tx } from './db.mjs'
import { laDay } from './time.mjs'

const { DAY, audit, fail, laMonth, needOwner, tag } = core
export const KEYS = ['ref_teammate_usd', 'ref_teammate_tasks', 'ref_teammate_days', 'ref_customer_usd', 'ref_cap_month_usd']
export const COOKIE_DAYS = 30
const lc = (v) => String(v ?? '').trim().toLowerCase()
const cents = (usd) => Math.round(Number(usd) * 100)

/** What is open: a type is open only when every one of its settings and the monthly limit is above zero. */
export function openState(db) {
  const s = getSettings(db)
  const cap = s.ref_cap_month_usd > 0
  return {
    teammate: cap && s.ref_teammate_usd > 0 && s.ref_teammate_tasks > 0 && s.ref_teammate_days > 0,
    customer: cap && s.ref_customer_usd > 0,
    terms: { teammateCents: cents(s.ref_teammate_usd), tasks: s.ref_teammate_tasks, days: s.ref_teammate_days, customerCents: cents(s.ref_customer_usd), capCents: cents(s.ref_cap_month_usd) },
  }
}

const memberByCode = (db, code) => one(db, "select * from members where ref_code = ? and status = 'active' and role != 'owner'", String(code ?? ''))
/** A visit to /r/<code>/team. -> the code to remember in the visitor's browser, or null (closed, or nobody's link). */
export const linkCode = (db, code) => (openState(db).teammate ? memberByCode(db, code)?.ref_code ?? null : null)

/** A new application that came through a link. Only a first application counts, and only the first link. */
export function recordApplicant(db, now, applicationId, code) {
  if (!openState(db).teammate) return null
  const m = memberByCode(db, code)
  const a = one(db, 'select * from applications where id = ?', Number(applicationId))
  if (!m || !a || one(db, 'select 1 from referrals where application_id = ?', a.id)) return null
  if ((a.email && lc(a.email) === lc(m.email)) || a.sub === m.sub) return null // their own second account
  const id = Number(run(db, 'insert into referrals (referrer_id, application_id, at) values (?,?,?)', m.id, a.id, now).lastInsertRowid)
  audit(db, now, null, 'referral.applied', id, { referrer: m.id })
  return id
}

/** Reasons to look twice at a referred teammate, in plain words. Empty = nothing found. */
export function teammateFlags(db, ref) {
  const m = one(db, 'select * from members where id = ?', ref.referrer_id)
  const a = one(db, 'select * from applications where id = ?', ref.application_id)
  if (!m || !a) return ['The application is gone.']
  const t = a.member_id ? one(db, 'select * from members where id = ?', a.member_id) : null
  const out = []
  const nets = new Set([a.ip_hash, t?.last_ip_hash].filter(Boolean))
  const devs = new Set([a.device_hash, t?.last_device_hash].filter(Boolean))
  if (nets.has(m.last_ip_hash)) out.push(devs.has(m.last_device_hash) ? 'Same network and device as the person who referred them.' : 'Same network as the person who referred them.')
  const others = all(db, 'select a.ip_hash from referrals r join applications a on a.id = r.application_id where r.id != ?', ref.id)
  if (others.some((o) => o.ip_hash && nets.has(o.ip_hash))) out.push('Same network as another referred person.')
  const wallets = [...new Set([a.wallet, t?.payout_wallet, ...(t ? all(db, 'select address from wallet_proofs where member_id = ?', t.id).map((w) => w.address) : [])].filter(Boolean).map(lc))]
  const used = (w) => one(db, 'select 1 from members where id != ? and lower(payout_wallet) = ?', t?.id ?? 0, w) || one(db, 'select 1 from wallet_proofs where member_id != ? and lower(address) = ?', t?.id ?? 0, w) || one(db, 'select 1 from applications where id != ? and lower(wallet) = ?', a.id, w)
  if (wallets.some(used)) out.push('Their wallet was also used by somebody else.')
  if (t && one(db, "select 1 from tasks where assignee_id = ? and status = 'approved' and decided_by = ?", t.id, m.id)) out.push('The person who referred them approved some of their tasks.')
  return out
}

/** Books one reward, cut at what is left of the person's month. The unique key makes a second one impossible. */
function earn(db, now, { referrerId, kind, key, base, flags, person = null, mail = null }) {
  const cap = openState(db).terms.capCents
  const used = all(db, "select cents, at from ref_rewards where referrer_id = ? and state != 'refused' and at > ?", referrerId, now - 32 * DAY).filter((r) => laMonth(r.at) === laMonth(now)).reduce((n, r) => n + r.cents, 0)
  const c = Math.max(0, Math.min(base, cap - used))
  const state = flags.length ? 'review' : 'earned'
  const id = Number(run(db, 'insert into ref_rewards (referrer_id, kind, key, cents, base_cents, at, state, reason, person_hash, mail_hash) values (?,?,?,?,?,?,?,?,?,?)', referrerId, kind, key, c, base, now, state, flags.join(' ') || null, person, mail).lastInsertRowid)
  audit(db, now, null, 'referral.reward', id, { referrer: referrerId, kind, cents: c, state })
  return id
}

/** Books the reward of every referred teammate who has met all conditions. Safe to run as often as you like. */
export function settleTeammates(db, now) {
  const { teammate, terms } = openState(db)
  if (!teammate) return []
  const out = []
  for (const r of all(db, "select r.*, t.id as tid, t.joined_at as joined from referrals r join applications a on a.id = r.application_id join members t on t.id = a.member_id join members m on m.id = r.referrer_id where a.status = 'approved' and t.status = 'active' and m.status = 'active' and m.role != 'owner' and t.id != m.id and not exists (select 1 from ref_rewards w where w.key = 'teammate:' || r.id)")) {
    if (!r.joined || now - r.joined < terms.days * DAY) continue
    if (Number(one(db, "select count(*) n from tasks where assignee_id = ? and status = 'approved'", r.tid).n) < terms.tasks) continue
    out.push(tx(db, () => earn(db, now, { referrerId: r.referrer_id, kind: 'teammate', key: `teammate:${r.id}`, base: terms.teammateCents, flags: teammateFlags(db, r) })))
  }
  return out
}

/**
 * A product's sign-up report: the existing rule and its checks (core.reportSignup), then the reward when this report is
 * the one that verified the account. Points for the same sign-up carry no money once it is a paid referral.
 */
export function reportSignup(db, now, productId, ev) {
  const accountH = tag(`${core.productIdOf(productId)}:${String(ev.account ?? '').trim()}`)
  const before = one(db, 'select status from signups where product = ? and account_hash = ?', core.productIdOf(productId), accountH)?.status
  const out = core.reportSignup(db, now, productId, ev)
  const { customer, terms } = openState(db)
  if (out.status !== 'verified' || before === 'verified' || !customer) return out
  const s = one(db, 'select * from signups where id = ?', out.id)
  const m = one(db, 'select * from members where id = ?', s.member_id)
  if (!m || m.role === 'owner') return out
  const person = tag(`person:${String(ev.account).trim()}`)
  const mail = ev.email ? tag(String(ev.email)) : null
  // the same person on a second product, or somebody on the team or applying to it, is no new customer
  if (one(db, 'select 1 from ref_rewards where person_hash = ? or (mail_hash is not null and mail_hash = ?)', person, mail)) return out
  const acc = String(ev.account).trim()
  if (one(db, 'select 1 from members where sub = ? or (? is not null and lower(email) = ?)', acc, ev.email ?? null, lc(ev.email)) || one(db, 'select 1 from applications where sub = ?', acc)) return out
  const flags = []
  if (s.ip_hash && one(db, 'select 1 from members where last_ip_hash = ?', s.ip_hash)) flags.push('Same network as somebody on the team.')
  if (s.ip_hash && one(db, 'select 1 from signups where id != ? and member_id != ? and ip_hash = ? and ts > ?', s.id, m.id, s.ip_hash, now - 30 * DAY)) flags.push('Same network as a sign-up through another link.')
  tx(db, () => {
    earn(db, now, { referrerId: m.id, kind: 'customer', key: `signup:${s.id}`, base: terms.customerCents, flags, person, mail })
    run(db, "update points set points = 0, note = 'counted as a referral' where kind = 'signup' and ref = ?", `signup:${s.id}`)
  })
  return out
}

const ON_LINE = "select 1 from ref_reward_lines l join payouts p on p.id = l.payout_id where l.reward_id = w.id and p.status != 'cancelled'"
/** Earned rewards of one person that are on no line yet, up to `before` (ms). `ignoreBatch`: count that run's lines as none. */
export function payable(db, memberId, before, { ignoreBatch = null } = {}) {
  const rows = all(db, `select w.id, w.cents from ref_rewards w where w.referrer_id = ? and w.state = 'earned' and w.cents > 0 and w.at < ? and not exists (${ON_LINE}${ignoreBatch ? ' and p.batch_id != ?' : ''}) order by w.id`, Number(memberId), before, ...(ignoreBatch ? [Number(ignoreBatch)] : []))
  return { ids: rows.map((r) => r.id), cents: rows.reduce((n, r) => n + r.cents, 0) }
}
export const attach = (db, payoutId, ids) => ids.forEach((id) => run(db, 'insert into ref_reward_lines (reward_id, payout_id) values (?,?)', id, payoutId))
export const idsOn = (db, payoutId) => all(db, 'select reward_id from ref_reward_lines where payout_id = ? order by reward_id', payoutId).map((r) => r.reward_id)

/** The owner's word on one reward: pay it, or not. A reward on a pay run line does not change any more. */
export function decide(db, now, actor, id, { accept } = {}) {
  needOwner(actor)
  const w = one(db, 'select * from ref_rewards where id = ?', Number(id)) ?? fail(404, 'not_found', 'No such reward.')
  if (one(db, `select 1 from ref_rewards w where w.id = ? and exists (${ON_LINE})`, w.id)) fail(409, 'in_run', 'This reward is already in a pay run.')
  const state = accept === true ? 'earned' : 'refused'
  if (w.state === state) return { id: w.id, state }
  run(db, 'update ref_rewards set state = ?, decided_at = ?, decided_by = ? where id = ?', state, now, actor.id, w.id)
  audit(db, now, actor.id, accept ? 'referral.accept' : 'referral.refuse', w.id, { referrer: w.referrer_id, cents: w.cents })
  return { id: w.id, state }
}

export function saveTerms(db, now, actor, body = {}) {
  needOwner(actor)
  const set = {}
  for (const k of KEYS) if (body[k] !== undefined) set[k] = body[k] === '' || body[k] === null ? 0 : k.endsWith('_usd') ? Math.round(Number(body[k]) * 100) / 100 : body[k]
  core.saveSettings(db, now, actor, set)
  return openState(db)
}

/* ------------------------------------------------------------------ views --- */

const rewardState = (db, w) => {
  if (!w) return null
  if (w.state !== 'earned') return w.state
  if (one(db, "select 1 from ref_reward_lines l join payouts p on p.id = l.payout_id where l.reward_id = ? and p.status = 'paid'", w.id)) return 'paid'
  return w.cents === 0 ? 'capped' : 'earned'
}
const teammateRow = (db, now, r, terms) => {
  const a = one(db, 'select * from applications where id = ?', r.application_id)
  const t = a?.member_id ? one(db, 'select * from members where id = ?', a.member_id) : null
  const w = one(db, "select * from ref_rewards where key = 'teammate:' || ?", r.id)
  const paid = rewardState(db, w)
  const stage = paid ?? (!a || a.status === 'rejected' || (t && t.status !== 'active') ? 'closed' : a.status === 'approved' ? 'approved' : 'applied')
  const days = t?.joined_at ? Math.min(terms.days || 0, Math.floor((now - t.joined_at) / DAY)) : 0
  const tasks = t ? Number(one(db, "select count(*) n from tasks where assignee_id = ? and status = 'approved'", t.id).n) : 0
  return { id: r.id, at: r.at, stage, days, tasks, cents: w?.cents ?? null, rewardId: w?.id ?? null, app: a, member: t }
}
const daily = (rows, now) => {
  const n = rows.reduce((m, ts) => m.set(laDay(ts), (m.get(laDay(ts)) ?? 0) + 1), new Map())
  return Array.from({ length: 30 }, (_, i) => laDay(now - (29 - i) * DAY)).map((d) => [d, n.get(d) ?? 0])
}

/**
 * A person's own page. The people they referred are "Teammate 1", "Teammate 2"...: a stage and two counts, never a
 * name, an address or anything else that belongs to the other person.
 */
export function mine(db, now, me, base) {
  const o = openState(db)
  const rows = all(db, 'select * from referrals where referrer_id = ? order by id', me.id)
  const mates = rows.map((r, i) => {
    const { app, member, rewardId, ...v } = teammateRow(db, now, r, o.terms)
    return { ...v, id: i + 1 }
  }).reverse()
  const rewards = all(db, 'select * from ref_rewards where referrer_id = ? order by id', me.id).map((w) => ({ w, s: rewardState(db, w) }))
  const customers = rewards.filter(({ w }) => w.kind === 'customer').map(({ w, s }, i) => ({ id: i + 1, at: w.at, stage: s, cents: w.cents })).reverse()
  const sum = (f) => rewards.filter(f).reduce((n, { w }) => n + w.cents, 0)
  return {
    open: o,
    code: me.ref_code,
    link: `${base}/r/${me.ref_code}/team`,
    telegram: `https://t.me/GullyLabsBot?start=ref-${me.ref_code}`,
    teammates: mates,
    customers,
    earnedCents: sum(({ s }) => s === 'earned'),
    paidCents: sum(({ s }) => s === 'paid'),
    monthCents: sum(({ w }) => w.state !== 'refused' && laMonth(w.at) === laMonth(now)),
    series: daily([...rows.map((r) => r.at), ...rewards.filter(({ w }) => w.kind === 'customer').map(({ w }) => w.at)], now),
  }
}

/** The owner's list: who referred whom, what it stands at, and what to look at twice. */
export function admin(db, now, actor) {
  needOwner(actor)
  const o = openState(db)
  const s = getSettings(db)
  const names = new Map(all(db, 'select id, name, email from members').map((m) => [m.id, m.name || m.email]))
  const mates = all(db, 'select * from referrals order by id desc limit 300').map((r) => {
    const { app, member, ...v } = teammateRow(db, now, r, o.terms)
    return { ...v, kind: 'teammate', referrerId: r.referrer_id, referrer: names.get(r.referrer_id) ?? '', who: member?.name || app?.name || (app ? `Application ${app.id}` : 'Gone'), flags: teammateFlags(db, r) }
  })
  const customers = all(db, "select * from ref_rewards where kind = 'customer' order by id desc limit 300").map((w) => {
    const g = one(db, 'select product from signups where id = ?', Number(w.key.slice(7)))
    return { id: w.id, rewardId: w.id, kind: 'customer', at: w.at, stage: rewardState(db, w), cents: w.cents, referrerId: w.referrer_id, referrer: names.get(w.referrer_id) ?? '', product: g?.product ?? null, flags: w.reason ? [w.reason] : [] }
  })
  const rows = [...mates, ...customers].sort((a, b) => (b.stage === 'review') - (a.stage === 'review') || b.at - a.at)
  return {
    open: o,
    settings: Object.fromEntries(KEYS.map((k) => [k, s[k]])),
    rows,
    counts: { review: rows.filter((r) => r.stage === 'review').length, earnedCents: rows.filter((r) => r.stage === 'earned').reduce((n, r) => n + (r.cents ?? 0), 0), paidCents: rows.filter((r) => r.stage === 'paid').reduce((n, r) => n + (r.cents ?? 0), 0), total: rows.length },
    series: daily([...mates, ...customers].map((r) => r.at), now),
  }
}

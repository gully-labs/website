// Fixed weekly pay (owner 2026-12-28). The owner sets one amount a week, in dollars, per person. Nothing here sends money:
// payrun.mjs asks the owner's own wallet, and a line is paid only when Base shows the transfer.
//
//   plan     per person: dollars a week, a start day, an optional end day, pause, how it is paid out (weekly or
//            monthly, both in the Monday run) and a note. Every save is a new row in
//            fixed_plans that counts from a day on; the rows are the change history. Days already in a pay run never
//            change. Only the owner saves a plan. Points stay a record of work and carry no money for these people.
//   earning  pay is earned per Pacific calendar day: the weekly amount split over Monday to Sunday in whole cents so the
//            seven days add up to the weekly amount exactly (dayShare). A day earns only when the plan on that day is
//            started, not ended and not paused. No hold: a day earned is payable in the next Monday run.
//   run      built every Monday 00:00 Pacific for everything earned and not yet in a run, up to Sunday. One line per
//            person: days, amount, wallet. A person without a wallet, under the minimum, or paid monthly outside the
//            first Monday of a month is not in the run; their days stay and roll to the next one, with the reason shown.
//   check    before anything can be paid the run is compared with the plans again (verifyRun): every line's person,
//            days, amount and wallet must be what the plans and the signed wallets say now. A difference blocks pay.
import { audit, fail, needOwner, weekOf } from './core.mjs'
import { all, getSettings, one, run, tx } from './db.mjs'
import { BASE_USDC, usdcUnits } from './chain.mjs'
import { addDays, laDay, mondayOf, startOfDay, weekday } from './time.mjs'
import * as refs from './referrals.mjs'

export const PAYOUTS = ['weekly', 'monthly']
export const BASIS = 'weekly_fixed'
/** The second kind of line in a Monday run: referral rewards (referrals.mjs), apart from weekly pay. */
export const REFERRAL = 'referral'
export const LINES = [BASIS, REFERRAL]
const ADDR = /^0x[0-9a-fA-F]{40}$/
const lc = (a) => String(a ?? '').toLowerCase()
const money = (cents) => `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const DAYRE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/
export const validDay = (d) => DAYRE.test(String(d ?? '')) && new Date(`${d}T12:00:00Z`).toISOString().slice(0, 10) === d
const LOOKBACK = 400 // days: the furthest back an unpaid day is looked for

/** One day's share of a weekly amount, in cents. Monday to Sunday add up to the weekly amount exactly. */
export function dayShare(weeklyCents, day) {
  const i = weekday(day) - 1
  return Math.floor((weeklyCents * (i + 1)) / 7) - Math.floor((weeklyCents * i) / 7)
}

const versionsOf = (db, memberId) => all(db, 'select * from fixed_plans where member_id = ? order by id', Number(memberId))
/** The plan on a day: the newest row that counts from that day or earlier. */
export function planOn(vs, day) {
  for (let i = vs.length - 1; i >= 0; i--) if (vs[i].from_day <= day) return vs[i]
  return null
}
/** Cents earned on one day. `stopDay`: the day the person was removed (that day and later earn nothing). */
export function accrualOn(vs, day, stopDay = null) {
  if (stopDay && day >= stopDay) return 0
  const v = planOn(vs, day)
  if (!v || v.paused || day < v.start_day || (v.end_day && day > v.end_day)) return 0
  return dayShare(v.weekly_cents, day)
}
const planView = (v) => v && { weeklyCents: v.weekly_cents, startDay: v.start_day, endDay: v.end_day ?? null, paused: !!v.paused, payout: v.payout, note: v.note, fromDay: v.from_day, savedAt: v.at }
const stopDayOf = (m) => (m.status === 'removed' && m.removed_at ? laDay(m.removed_at) : null)

/** The last day of this person that is already in a pay run (a cancelled line gives its days back). */
export function coveredThrough(db, memberId, ignoreBatch = null) {
  return one(db, `select max(to_day) d from payouts where member_id = ? and basis = ? and status != 'cancelled' ${ignoreBatch ? 'and batch_id != ?' : ''}`, Number(memberId), BASIS, ...(ignoreBatch ? [Number(ignoreBatch)] : [])).d ?? null
}

/**
 * The owner saves a person's weekly pay. body: { weeklyUsd, startDay, endDay?, payout?, paused?, note?, fromDay? }.
 * The first plan counts from its start day (a start in the past is paid for in the next run). A change counts from
 * today, or from `fromDay` when the owner picks one; never from a day that is already in a pay run.
 */
export function setPlan(db, now, actor, memberId, body = {}) {
  needOwner(actor)
  const m = one(db, 'select * from members where id = ?', Number(memberId)) ?? fail(404, 'not_found', 'No such person.')
  if (m.role === 'owner') fail(400, 'owner', 'The owner is not paid through the portal.')
  if (m.status === 'removed') fail(400, 'removed', 'This person was removed. What they earned before that is still paid.')
  const today = laDay(now)
  const usd = Number(body.weeklyUsd)
  if (!Number.isFinite(usd) || usd <= 0 || usd > 50_000) fail(400, 'bad_value', 'Weekly pay must be above $0 and at most $50,000.')
  const weeklyCents = Math.round(usd * 100)
  if (Math.abs(usd * 100 - weeklyCents) > 1e-6) fail(400, 'bad_value', 'Weekly pay has at most two decimals.')
  const startDay = validDay(body.startDay) ? body.startDay : fail(400, 'bad_day', 'Pick the start day.')
  const endDay = body.endDay == null || body.endDay === '' ? null : validDay(body.endDay) ? body.endDay : fail(400, 'bad_day', 'The end day is not a date.')
  if (endDay && endDay < startDay) fail(400, 'bad_day', 'The end day is before the start day.')
  const payout = body.payout == null || body.payout === '' ? 'weekly' : PAYOUTS.includes(body.payout) ? body.payout : fail(400, 'bad_payout', 'Pick weekly or monthly.')
  const paused = body.paused === true ? 1 : 0
  const note = String(body.note ?? '').trim()
  if (note.length > 300) fail(400, 'bad_note', 'Keep the note under 300 characters.')
  const vs = versionsOf(db, m.id)
  const cur = vs.at(-1) ?? null
  let fromDay
  if (!cur) fromDay = startDay < today ? startDay : today
  else fromDay = body.fromDay == null || body.fromDay === '' ? today : validDay(body.fromDay) ? body.fromDay : fail(400, 'bad_day', 'The day the change counts from is not a date.')
  if (fromDay < addDays(today, -60)) fail(400, 'bad_day', 'That is more than 60 days back. Pick a later day.')
  if (fromDay > addDays(today, 366)) fail(400, 'bad_day', 'That is more than a year ahead.')
  const covered = coveredThrough(db, m.id)
  if (covered && fromDay <= covered) fail(409, 'covered', `Days up to ${covered} are already in a pay run and do not change. The change can count from ${addDays(covered, 1)}.`)
  if (cur && cur.weekly_cents === weeklyCents && cur.start_day === startDay && (cur.end_day ?? null) === endDay && cur.payout === payout && cur.paused === paused && cur.note === note) return personPlan(db, now, actor, m.id)
  return tx(db, () => {
    run(db, 'insert into fixed_plans (member_id, from_day, weekly_cents, start_day, end_day, paused, payout, note, at, actor_id) values (?,?,?,?,?,?,?,?,?,?)', m.id, fromDay, weeklyCents, startDay, endDay, paused, payout, note, now, actor.id)
    const strip = (v) => v && { weeklyCents: v.weekly_cents, startDay: v.start_day, endDay: v.end_day ?? null, paused: !!v.paused, payout: v.payout, note: v.note }
    audit(db, now, actor.id, 'pay.fixed', m.id, { from: strip(cur), to: { weeklyCents, startDay, endDay, paused: !!paused, payout, note }, countsFrom: fromDay })
    return personPlan(db, now, actor, m.id)
  })
}

const PAYOUT_WORDS = { weekly: 'paid every Monday', monthly: 'paid on the first Monday of each month' }
/** One history row in plain words: what changed against the row before. */
function changeWords(v, prev) {
  if (!prev) return `Set to ${money(v.weekly_cents)} a week from ${v.start_day}${v.end_day ? ` to ${v.end_day}` : ''}, ${PAYOUT_WORDS[v.payout]}${v.paused ? ', paused' : ''}.`
  const parts = []
  if (v.weekly_cents !== prev.weekly_cents) parts.push(`${money(prev.weekly_cents)} to ${money(v.weekly_cents)} a week`)
  if (v.paused !== prev.paused) parts.push(v.paused ? 'paused' : 'pause ended')
  if (v.start_day !== prev.start_day) parts.push(`start day ${prev.start_day} to ${v.start_day}`)
  if ((v.end_day ?? null) !== (prev.end_day ?? null)) parts.push(v.end_day ? `end day set to ${v.end_day}` : 'end day removed')
  if (v.payout !== prev.payout) parts.push(PAYOUT_WORDS[v.payout])
  if (v.note !== prev.note) parts.push('note changed')
  return `${parts.join(', ') || 'Saved again'}. Counts from ${v.from_day}.`
}

/** The person page (owner): the plan now, its history in words, what is earned and not yet in a run. */
export function personPlan(db, now, actor, memberId) {
  needOwner(actor)
  const m = one(db, 'select * from members where id = ?', Number(memberId)) ?? fail(404, 'not_found', 'No such person.')
  const vs = versionsOf(db, m.id)
  const today = laDay(now)
  const names = new Map(all(db, 'select id, name, email from members').map((x) => [x.id, x.name || x.email]))
  const u = unpaid(db, m, vs, today)
  return {
    memberId: m.id,
    today,
    plan: planView(vs.at(-1) ?? null),
    history: vs.map((v, i) => ({ id: v.id, at: v.at, by: names.get(v.actor_id) ?? 'Owner', words: changeWords(v, vs[i - 1] ?? null), note: v.note })).reverse(),
    earnedCents: u?.cents ?? 0,
    coveredThrough: coveredThrough(db, m.id),
    wallet: m.payout_wallet ?? null,
    series: vs.length ? Array.from({ length: 14 }, (_, i) => addDays(today, i - 13)).map((d) => [d, accrualOn(vs, d, stopDayOf(m)) / 100]) : [],
  }
}

/**
 * What a person has earned that is not in a run yet, through `throughDay`.
 * -> { fromDay, toDay, days, cents } | null (no plan, or nothing to count yet). fromDay..toDay is the whole stretch
 * the line covers; `days` counts only the days that earned.
 */
export function unpaid(db, m, vs, throughDay, { ignoreBatch = null } = {}) {
  if (!vs.length) return null
  const covered = coveredThrough(db, m.id, ignoreBatch)
  let start = covered ? addDays(covered, 1) : vs.reduce((a, v) => (v.from_day < a ? v.from_day : a), vs[0].from_day)
  const floor = addDays(throughDay, -LOOKBACK)
  if (start < floor) start = floor
  if (start > throughDay) return null
  const stop = stopDayOf(m)
  let cents = 0
  let days = 0
  for (let d = start; d <= throughDay; d = addDays(d, 1)) {
    const c = accrualOn(vs, d, stop)
    cents += c
    if (c > 0) days++
  }
  return { fromDay: start, toDay: throughDay, days, cents }
}

const NO_WALLET = 'No payout wallet yet. It rolls to next Monday.'
const under = (minCents) => `Under the ${money(minCents)} minimum. It rolls to next Monday.`
const firstMondayRun = (cutDay) => Number(cutDay.slice(8)) <= 7
/** The next first Monday of a month after `cutDay`. */
export function nextMonthlyRun(cutDay) {
  let d = addDays(cutDay, 7)
  while (!firstMondayRun(d)) d = addDays(d, 7)
  return d
}
/** "Wallet changed on <date>": the current wallet replaced another one and nothing was paid to it yet. */
function walletChangedAt(db, m) {
  if (!m.payout_wallet) return null
  const p = one(db, 'select created_at, replaced from wallet_proofs where member_id = ? order by id desc limit 1', m.id)
  if (!p?.replaced) return null
  if (one(db, "select 1 from payouts where member_id = ? and status = 'paid' and lower(wallet) = ?", m.id, lc(m.payout_wallet))) return null
  return p.created_at
}

/**
 * What the Monday run with cut day `cutDay` (a Monday; it pays through the Sunday before) holds, from the plans and
 * the signed wallets as they are now. Writes nothing. `ignoreBatch`: count that run's own lines as not yet in a run
 * (used to check a built run against the plans).
 * -> { cutDay, week, lines: [{ memberId, member, role, cents, units, days, fromDay, toDay, wallet, walletChangedAt, weeklyCents, payout }], rolled: [{ memberId, member, role, cents, reason }], totalCents }
 */
export function expected(db, cutDay, { ignoreBatch = null } = {}) {
  if (!validDay(cutDay) || weekday(cutDay) !== 1) fail(400, 'bad_day', 'A pay run is cut on a Monday.')
  const s = getSettings(db)
  const minCents = Math.round(s.min_payout_usd * 100)
  const through = addDays(cutDay, -1)
  const lines = []
  const rolled = []
  const members = all(db, "select m.* from members m where m.role != 'owner' and (exists (select 1 from fixed_plans f where f.member_id = m.id) or exists (select 1 from ref_rewards w where w.referrer_id = m.id and w.state = 'earned' and w.cents > 0)) order by lower(coalesce(nullif(m.name, ''), m.email)), m.id")
  for (const m of members) {
    const vs = versionsOf(db, m.id)
    const cur = planOn(vs, through) ?? vs.at(-1) ?? null
    const who = { memberId: m.id, member: m.name || m.email, role: m.role, basis: BASIS }
    // referral rewards: a line of their own. The minimum looks at everything the person is due together.
    const ref = refs.payable(db, m.id, startOfDay(cutDay), { ignoreBatch })
    const signed = m.payout_wallet && ADDR.test(m.payout_wallet)
    const refLine = (reason) => {
      if (!ref.cents) return
      if (reason) rolled.push({ ...who, basis: REFERRAL, cents: ref.cents, reason })
      else lines.push({ ...who, basis: REFERRAL, cents: ref.cents, units: usdcUnits(ref.cents).toString(), days: 0, fromDay: null, toDay: null, wallet: m.payout_wallet, walletChangedAt: walletChangedAt(db, m), rewardIds: ref.ids })
    }
    const u = unpaid(db, m, vs, through, { ignoreBatch })
    if (!u || u.cents === 0) {
      // someone with a plan that is still running is shown with the reason; a plan that ended and is fully paid is not
      if (cur && m.status === 'active' && (!cur.end_day || cur.end_day >= addDays(cutDay, -7))) rolled.push({ ...who, cents: 0, reason: cur.paused ? 'Paused. Nothing earned in these days.' : cur.start_day > through ? `Starts on ${cur.start_day}.` : 'Nothing earned in these days.' })
      refLine(!signed ? NO_WALLET : ref.cents < minCents ? under(minCents) : null)
      continue
    }
    const later = cur.payout === 'monthly' && !firstMondayRun(cutDay)
    const due = (later ? 0 : u.cents) + ref.cents
    if (later) rolled.push({ ...who, cents: u.cents, reason: `Paid monthly. Next in the run of ${nextMonthlyRun(cutDay)}.` })
    else if (!signed) rolled.push({ ...who, cents: u.cents, reason: NO_WALLET })
    else if (due < minCents) rolled.push({ ...who, cents: u.cents, reason: under(minCents) })
    else lines.push({ ...who, cents: u.cents, units: usdcUnits(u.cents).toString(), days: u.days, fromDay: u.fromDay, toDay: u.toDay, wallet: m.payout_wallet, walletChangedAt: walletChangedAt(db, m), weeklyCents: cur.weekly_cents, payout: cur.payout })
    refLine(!signed ? NO_WALLET : due < minCents ? under(minCents) : null)
  }
  return { cutDay, week: weekOf(startOfDay(through) + 12 * 3_600_000).key, lines, rolled, totalCents: lines.reduce((a, l) => a + l.cents, 0) }
}

const openBatches = (db) => all(db, "select * from batches where payer_kind = 'eoa' and status in ('ready','partial') order by id")
export const liveRound = (db) => one(db, 'select * from pay_rounds where live = 1') ?? null
/** After lines of a run were paid or left out: its total and status again. */
export function settleBatch(db, batchId) {
  const rows = all(db, 'select status, cents from payouts where batch_id = ?', batchId)
  const ready = rows.filter((r) => r.status === 'ready').length
  const paid = rows.filter((r) => r.status === 'paid').length
  const status = ready ? (paid ? 'partial' : 'ready') : paid ? 'paid' : 'cancelled'
  run(db, 'update batches set status = ?, total_cents = ? where id = ?', status, rows.filter((r) => r.status !== 'cancelled').reduce((a, r) => a + r.cents, 0), batchId)
  return status
}

/**
 * Builds the Monday run for `cutDay`. A run from an earlier Monday that still has unpaid lines is closed first: those
 * days come back and are in this run. Refused while a wallet prompt is open. `fromBlock` = the Base block read just
 * before (payments are looked for on Base from there on). -> the new run id.
 */
export function buildRun(db, now, { cutDay, fromBlock, ownerId, auto = false }) {
  const s = getSettings(db)
  if (s.payouts_open !== 1) fail(409, 'payouts_off', 'Payouts are switched off.')
  if (!ADDR.test(String(s.payer_eoa ?? ''))) fail(409, 'no_payer', 'Register the wallet you pay from first.')
  if (!validDay(cutDay) || weekday(cutDay) !== 1 || cutDay > mondayOf(laDay(now))) fail(400, 'bad_day', 'A pay run is cut on a Monday that has already started.')
  if (!(Number.isInteger(fromBlock) && fromBlock > 0)) fail(503, 'base_unread', 'Base could not be read, so the run was not built. Try again in a minute.')
  if (liveRound(db)) fail(409, 'in_flight', 'A payment is waiting for your wallet or for Base. Finish it first.')
  return tx(db, () => {
    for (const b of openBatches(db)) {
      const n = Number(run(db, "update payouts set status = 'cancelled' where batch_id = ? and status = 'ready'", b.id).changes)
      settleBatch(db, b.id)
      audit(db, now, auto ? null : ownerId, 'payrun.rolled', b.id, { lines: n, into: cutDay })
    }
    const e = expected(db, cutDay)
    if (!e.lines.length) fail(409, 'empty', 'Nobody is due in this run.')
    const bid = Number(run(db, "insert into batches (month, created_at, created_by, status, total_cents, safe, file_json, payer_kind, from_block, cut_day, rolled_json) values (?,?,?,'ready',?,?,'','eoa',?,?,?)", e.week, now, ownerId, e.totalCents, s.payer_eoa, fromBlock, cutDay, JSON.stringify(e.rolled)).lastInsertRowid)
    for (const l of e.lines) {
      const pid = Number(run(db, "insert into payouts (member_id, batch_id, kind, points, cents, rate, wallet, status, created_at, basis, currency, asset, token, units, decimals, price_e8, price_source, price_at, price_read_at, from_day, to_day, days, wallet_changed_at) values (?,?,'fixed',0,?,0,?,'ready',?,?,'USDC','USDC',?,?,6,'100000000','1 USDC per $1 owed',?,?,?,?,?,?)",
        l.memberId, bid, l.cents, l.wallet, now, l.basis, BASE_USDC, l.units, now, now, l.fromDay, l.toDay, l.days, l.walletChangedAt).lastInsertRowid)
      if (l.rewardIds) refs.attach(db, pid, l.rewardIds)
    }
    audit(db, now, auto ? null : ownerId, 'payrun.build', bid, { cutDay, week: e.week, cents: e.totalCents, lines: e.lines.length, rolled: e.rolled.length, auto })
    return bid
  })
}

/** Is a Monday run due to be built now? -> the cut day, or null. (The caller reads the Base block, then buildRun.) */
export function dueCut(db, now) {
  const s = getSettings(db)
  if (s.payouts_open !== 1 || !ADDR.test(String(s.payer_eoa ?? '')) || liveRound(db)) return null
  const cut = mondayOf(laDay(now))
  if (one(db, "select 1 from batches where payer_kind = 'eoa' and cut_day = ?", cut)) return null
  return expected(db, cut).lines.length ? cut : null
}

/** The owner leaves one person out of this run: their days stay earned and roll to the next Monday. */
export function leaveOut(db, now, actor, lineId) {
  needOwner(actor)
  const p = one(db, "select p.*, b.payer_kind from payouts p join batches b on b.id = p.batch_id where p.id = ?", Number(lineId)) ?? fail(404, 'not_found', 'No such line.')
  if (p.payer_kind !== 'eoa' || !LINES.includes(p.basis)) fail(400, 'bad_state', 'That line is not in a Monday run.')
  if (p.status !== 'ready') fail(400, 'bad_state', p.status === 'paid' ? 'That line is already paid.' : 'That line is already out of the run.')
  if (liveRound(db)) fail(409, 'in_flight', 'A payment is waiting for your wallet or for Base. Finish it first.')
  return tx(db, () => {
    run(db, "update payouts set status = 'cancelled' where id = ? and status = 'ready'", p.id)
    const status = settleBatch(db, p.batch_id)
    audit(db, now, actor.id, 'payrun.leave_out', p.id, { member: p.member_id, cents: p.cents })
    return { ok: true, runStatus: status }
  })
}

/**
 * The blocking check: the built run against the plans, the signed wallets, the registered paying wallet and the limit
 * for one run, as they are now. Any difference stops pay until the run is built again.
 * -> { ok, problems: [plain words] }
 */
export function verifyRun(db, batchId) {
  const b = one(db, 'select * from batches where id = ?', Number(batchId))
  if (!b || b.payer_kind !== 'eoa') return { ok: false, problems: ['This is not a Monday run.'] }
  const s = getSettings(db)
  const problems = []
  if (!ADDR.test(String(s.payer_eoa ?? '')) || lc(b.safe) !== lc(s.payer_eoa)) problems.push('This run was built for another paying wallet than the one registered now. Build the run again.')
  const e = expected(db, b.cut_day, { ignoreBatch: b.id })
  const want = new Map(e.lines.map((l) => [`${l.memberId}:${l.basis}`, l]))
  const rows = all(db, "select p.*, coalesce(nullif(m.name, ''), m.email) as member_name from payouts p join members m on m.id = p.member_id where p.batch_id = ? and p.status != 'cancelled' order by p.id", b.id)
  const seen = new Set()
  for (const p of rows) {
    const key = `${p.member_id}:${p.basis}`
    if (seen.has(key)) problems.push(`${p.member_name} is in this run twice.`)
    seen.add(key)
    if (p.status !== 'ready') continue
    const x = want.get(key)
    if (!x) {
      problems.push(`${p.member_name} is in the run with ${money(p.cents)}, but the plans and wallets no longer put them in it.`)
      continue
    }
    if (p.basis === REFERRAL && (p.cents !== x.cents || String(refs.idsOn(db, p.id)) !== String(x.rewardIds))) problems.push(`${p.member_name}: the run says ${money(p.cents)} for referrals, the earned rewards say ${money(x.cents)}.`)
    else if (p.cents !== x.cents || p.from_day !== x.fromDay || p.to_day !== x.toDay || p.days !== x.days) problems.push(`${p.member_name}: the run says ${money(p.cents)} for ${p.days} days, the plan says ${money(x.cents)} for ${x.days} days.`)
    else if (lc(p.wallet) !== lc(x.wallet)) problems.push(`${p.member_name}: the run pays ${p.wallet}, their signed wallet is ${x.wallet}.`)
    else if (p.kind !== 'fixed' || !LINES.includes(p.basis) || p.asset !== 'USDC' || lc(p.token) !== lc(BASE_USDC) || p.decimals !== 6 || String(p.units) !== usdcUnits(p.cents).toString()) problems.push(`${p.member_name}: the line does not send exactly ${money(p.cents)} in USDC on Base.`)
  }
  if (b.total_cents !== rows.reduce((a, p) => a + p.cents, 0)) problems.push('The run total is not the sum of its lines.')
  const left = rows.filter((p) => p.status === 'ready').reduce((a, p) => a + p.cents, 0)
  const cap = Math.round(s.cap_batch_usd * 100)
  if (left > cap) problems.push(`This run still has ${money(left)} to pay, over the ${money(cap)} limit for one run. Raise the limit or leave someone out.`)
  return { ok: problems.length === 0, problems }
}

/** A person's own view: weekly pay, what is earned and not paid yet, and the next payout day and amount. */
export function myPay(db, now, member) {
  const vs = versionsOf(db, member.id)
  if (!vs.length) return null
  const m = one(db, 'select * from members where id = ?', member.id)
  const s = getSettings(db)
  const today = laDay(now)
  const cur = vs.at(-1)
  const u = unpaid(db, m, vs, today)
  let nextRunDay = addDays(mondayOf(today), 7)
  if (cur.payout === 'monthly' && !firstMondayRun(nextRunDay)) nextRunDay = nextMonthlyRun(nextRunDay)
  const next = unpaid(db, m, vs, addDays(nextRunDay, -1))
  const inRun = all(db, "select p.cents from payouts p join batches b on b.id = p.batch_id where p.member_id = ? and p.basis = ? and p.status = 'ready' and b.payer_kind = 'eoa'", m.id, BASIS).reduce((a, p) => a + p.cents, 0)
  const minCents = Math.round(s.min_payout_usd * 100)
  const nextCents = next?.cents ?? 0
  const ended = !!cur.end_day && cur.end_day < today
  return {
    plan: planView(cur),
    today,
    earnedCents: u?.cents ?? 0,
    inRunCents: inRun,
    nextRunDay,
    nextCents,
    ended,
    // why the next run would not pay them, if so (the same reasons the owner sees)
    waits: !m.payout_wallet ? 'wallet' : nextCents > 0 && nextCents < minCents ? 'minimum' : null,
    minCents,
    payoutsOpen: s.payouts_open === 1,
    paidCents: Number(one(db, "select coalesce(sum(cents), 0) n from payouts where member_id = ? and basis = ? and status = 'paid'", m.id, BASIS).n),
    series: Array.from({ length: 14 }, (_, i) => addDays(today, i - 13)).map((d) => [d, accrualOn(vs, d, stopDayOf(m)) / 100]),
  }
}

/** For the owner's screens: what the plans cost a week, and how many people are on one. */
export function plansTotal(db, now) {
  const today = laDay(now)
  let weeklyCents = 0
  let people = 0
  for (const m of all(db, "select m.id from members m where m.status = 'active' and m.role != 'owner' and exists (select 1 from fixed_plans f where f.member_id = m.id)")) {
    const v = versionsOf(db, m.id).at(-1)
    if (v.paused || (v.end_day && v.end_day < today)) continue
    weeklyCents += v.weekly_cents
    people++
  }
  return { weeklyCents, people }
}
/** Each active person with their plan in one line, for People and the pay screens. */
export function plansList(db, actor) {
  needOwner(actor)
  return all(db, "select * from members where status = 'active' and role != 'owner' order by lower(coalesce(nullif(name, ''), email))").map((m) => ({ id: m.id, name: m.name || m.email, role: m.role, wallet: !!m.payout_wallet, plan: planView(versionsOf(db, m.id).at(-1) ?? null) }))
}

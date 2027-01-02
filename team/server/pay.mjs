// Team pay and on-chain accounting (owner plan 2026-12-20). The portal never holds a key and never sends money.
//
//   wallet   a member proves a payout wallet by signing a plain message (EIP-191, no gas). Every change is kept with its
//            signed proof and an audit line. There is no waiting time after a change (owner 2026-12-28, "no timelock
//            for teams"): the owner and the person are told at once (Telegram, and email when the key exists) and the
//            next pay run shows "wallet changed on <date>" on that person's line.
//   amounts  employees (Employee, SEO, Admin) get the fixed monthly amount the owner sets per person; ambassadors' approved
//            points past the hold convert at the owner's rate, capped per person per month. Nothing pays by default.
//   run      once a month the owner builds the run: lines (person, wallet, amount), one Safe Transaction Builder file for
//            the Gully Labs marketing Safe on Base (USDC transfers, batched by the Safe app), a plain-words summary.
//   ledger   every USDC transfer out of the marketing Safe is read from Base and matched to a run line; a transfer that
//            matches nothing is flagged, never hidden. A month reconciles when the ledger equals the chain.
//   switch   on or off, by the owner (2026-12-28: no Safe, no points rate and no counsel step for team pay; he cleared
//            counsel's gate himself that day). Nothing can be paid before he registers the wallet he pays from. Fixed weekly
//            pay and the Monday run from that wallet live in fixedpay.mjs and payrun.mjs. The Safe runs below still
//            work for whoever is paid through the Marketing Safe, and still need that Safe to be set.
import crypto from 'node:crypto'
import { audit, balance, DAY, fail, laMonth, needOwner, onFixedPlan, payoutView, weekByKey } from './core.mjs'
import { all, getSettings, one, run, tx } from './db.mjs'
import { BASE_CHAIN_ID, BASE_USDC, usdcUnits } from './chain.mjs'
import { recoverPersonalSign } from './vendor/evm-sig.mjs'
import { ASSETS, assetByKey, assetForPlan, fmtUnits, listedTokens, unitsFor } from './prices.mjs'

export const ADDR = /^0x[0-9a-fA-F]{40}$/
const CHALLENGE_TTL = 10 * 60_000
const EMPLOYEE_ROLES = ['staff', 'seo', 'lead']
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/
// A run covers one period: a month (2026-12), an ISO week (2026-W52) or a Pacific day (2026-12-21).
export const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$|^\d{4}-W(0[1-9]|[1-4]\d|5[0-3])$|^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/
export const periodType = (p) => (/W/.test(p) ? 'weekly' : p.length === 10 ? 'daily' : 'monthly')
const money = (cents) => `$${(cents / 100).toFixed(2)}`
const lc = (a) => String(a ?? '').toLowerCase()

/* ---------------------------------------------------------------- wallets --- */

/** Step 1: the text the member signs. Bound to the member, the address, a one-time nonce and the time. */
export function walletChallenge(db, now, actor, address) {
  if (actor.role === 'owner') fail(400, 'owner', 'The owner is not paid through the portal.')
  if (!ADDR.test(String(address ?? ''))) fail(400, 'bad_address', 'That is not a wallet address (0x and 40 characters).')
  run(db, 'delete from wallet_challenges where created_at < ?', now - CHALLENGE_TTL)
  const nonce = crypto.randomBytes(12).toString('hex')
  const message = `Gully Labs team portal\nI want team payouts sent to this wallet.\nWallet: ${address}\nMember: ${actor.id}\nNonce: ${nonce}\nIssued: ${new Date(now).toISOString()}`
  run(db, 'insert into wallet_challenges (nonce, member_id, address, message, created_at) values (?,?,?,?,?)', nonce, actor.id, address, message, now)
  return { nonce, message }
}

/** Step 2: the signature. The recovered signer must be the address. Returns the new wallet; `changed` when it replaced one. */
export function setPayoutWallet(db, now, actor, { nonce, signature }) {
  // a signing request for the owner's paying wallet (payrun.mjs, "payer-…") is never a payout wallet
  const c = /^payer-/.test(String(nonce ?? '')) ? null : one(db, 'select * from wallet_challenges where nonce = ? and member_id = ?', String(nonce ?? ''), actor.id)
  if (!c || now - c.created_at > CHALLENGE_TTL) fail(400, 'stale', 'This signing request is old. Start again.')
  const signer = recoverPersonalSign(c.message, signature)
  run(db, 'delete from wallet_challenges where nonce = ?', c.nonce)
  if (!signer || lc(signer) !== lc(c.address)) fail(400, 'bad_signature', 'The signature does not come from that wallet. Sign with the wallet you entered.')
  const m = one(db, 'select * from members where id = ?', actor.id)
  if (lc(m.payout_wallet) === lc(signer)) return walletView(m, now)
  return tx(db, () => {
    run(db, 'insert into wallet_proofs (member_id, address, message, signature, created_at, replaced) values (?,?,?,?,?,?)', actor.id, signer, c.message, String(signature).toLowerCase(), now, m.payout_wallet ?? null)
    run(db, 'update members set payout_wallet = ?, payout_wallet_at = ? where id = ?', signer, now, actor.id)
    audit(db, now, actor.id, 'wallet.change', actor.id, { from: m.payout_wallet ?? null, to: signer })
    return { ...walletView(one(db, 'select * from members where id = ?', actor.id), now), saved: true, replaced: m.payout_wallet ?? null }
  })
}
export const walletView = (m) => ({ wallet: m.payout_wallet ?? null, setAt: m.payout_wallet_at ?? null })
export const walletChangeMail = (m, wallet, base) => [
  m.email,
  'Your payout wallet was changed',
  `Hi${m.name ? ` ${m.name}` : ''},\n\nThe wallet for your Gully Labs team payouts was changed to:\n${wallet}\n\nIt is used from the next pay run on. If you did not make this change, write to team@gullylabs.xyz at once so it can be stopped.\n\nYour wallet history: ${base}/me\n\nGully Labs`,
]
/** The same change, told to the owner by email. */
export const walletChangeOwnerMail = (ownerEmail, m, wallet, replaced, base) => [
  ownerEmail,
  `${m.name || m.email} changed their payout wallet`,
  `${m.name || m.email} ${replaced ? 'changed' : 'set'} the wallet for their team pay.\n\nNew wallet: ${wallet}${replaced ? `\nOld wallet: ${replaced}` : ''}\n\nThe next pay run shows this change on their line. If it looks wrong, ask them before you pay.\n\nTheir page: ${base}/people/${m.id}\n\nGully Labs team portal`,
]
export function walletHistory(db, memberId) {
  return all(db, 'select id, address, message, signature, created_at, replaced from wallet_proofs where member_id = ? order by id desc', Number(memberId)).map((w) => ({ id: w.id, address: w.address, message: w.message, signature: w.signature, at: w.created_at, replaced: w.replaced }))
}

/* --------------------------------------------------------------- amounts --- */

export function setMonthlyPay(db, now, actor, memberId, usd) {
  needOwner(actor)
  const m = one(db, 'select * from members where id = ?', Number(memberId)) ?? fail(404, 'not_found', 'No such person.')
  if (!EMPLOYEE_ROLES.includes(m.role)) fail(400, 'not_employee', 'Fixed monthly pay is for employees. Ambassadors are paid from points.')
  const v = Number(usd)
  if (!Number.isFinite(v) || v < 0 || v > 100_000) fail(400, 'bad_value', 'Monthly pay must be between $0 and $100,000.')
  const cents = Math.round(v * 100)
  run(db, 'update members set pay_cents_month = ? where id = ?', cents, m.id)
  audit(db, now, actor.id, 'pay.set', m.id, { cents })
  return { id: m.id, payCentsMonth: cents }
}

/* ---------------------------------------------------------------- switch --- */

// The owner cleared counsel's gate himself on 2026-12-28 ("approved, turn it on"). It is written to the audit log the
// first time payouts are opened under this rule, with these words.
export const COUNSEL_CLEARED = Object.freeze({ on: '2026-12-28', by: 'owner', words: 'approved, turn it on' })
/**
 * The owner opens and closes payouts. Open means the Monday run may be built; it still needs the paying wallet he
 * registers with its own signature (payrun.mjs setPayer), so an open switch alone never pays anything. Nothing about
 * a Safe, a points rate or counsel (owner 2026-12-28). `actor` null = a release acting on the owner's word
 * (open-payouts.mjs): the audit log then says so instead of naming him as the one who pressed.
 */
export function setPayoutsOpen(db, now, actor, open) {
  if (actor !== null) needOwner(actor)
  const s = getSettings(db)
  return tx(db, () => {
    run(db, "insert into settings (key, value) values ('payouts_open', ?) on conflict(key) do update set value = excluded.value", open ? '1' : '0')
    if (open && !one(db, "select 1 from audit where action = 'counsel.cleared'")) {
      // terms_counsel_ok stays as it is: counsel did not sign anything, the owner decided
      audit(db, now, actor?.id ?? null, 'counsel.cleared', null, { ...COUNSEL_CLEARED, note: "The owner cleared counsel's gate for team pay himself. Counsel has not signed." })
    }
    audit(db, now, actor?.id ?? null, open ? 'payouts.open' : 'payouts.close', null, { payer: s.payer_eoa || null, ...(actor ? {} : { by: "a release, on the owner's word of 2026-12-28" }) })
    return getSettings(db)
  })
}

/* ------------------------------------------------------------------- run --- */

/* ---------------------------------------------------------------- plans --- */
// Pay settings per person (owner 2026-12-21): when (daily, weekly, monthly, per task), how much (fixed salary, a rate per
// verified task, or points at a rate), in what (USDC by default; the chain's native coin or a token, with the USD value
// recorded at payout), with a cap, a minimum and hold days. Without a plan a person keeps the old rule: employees their
// monthly amount, ambassadors their points, both monthly in USDC.
export const SCHEDULES = ['daily', 'weekly', 'monthly', 'per_task']
export const AMOUNT_TYPES = ['salary', 'per_task', 'points']
export const CURRENCIES = ['USDC', 'native', 'token']
const planRow = (r) => r && { memberId: r.member_id, schedule: r.schedule, amountType: r.amount_type, amountCents: r.amount_cents, usdPerPoint: r.usd_per_point, currency: r.currency, tokenSymbol: r.token_symbol, tokenAddress: r.token_address, capCents: r.cap_cents, minCents: r.min_cents, holdDays: r.hold_days, updatedAt: r.updated_at, custom: true }
/** The plan in force for a member: their own, else the default for their role. */
export function planFor(db, m) {
  const own = planRow(one(db, 'select * from pay_plans where member_id = ?', m.id))
  if (own) return own
  const s = getSettings(db)
  if (m.role === 'ambassador') return { memberId: m.id, schedule: 'monthly', amountType: 'points', amountCents: 0, usdPerPoint: null, currency: 'USDC', capCents: Math.round(s.cap_payout_month_usd * 100), minCents: Math.round(s.min_payout_usd * 100), holdDays: s.hold_days, custom: false }
  return { memberId: m.id, schedule: 'monthly', amountType: 'salary', amountCents: Number(m.pay_cents_month || 0), usdPerPoint: null, currency: 'USDC', capCents: 0, minCents: 0, holdDays: 0, custom: false }
}
const usdIn = (v, name, max = 100_000) => {
  const n = Number(v)
  if (!Number.isFinite(n) || n < 0 || n > max) fail(400, 'bad_value', `${name} must be between $0 and $${max.toLocaleString('en-US')}.`)
  return Math.round(n * 100)
}
/** Saves one plan for each member in the list (bulk or one person). Each change is an audit line with before and after. */
export function setPlans(db, now, actor, memberIds, body) {
  needOwner(actor)
  const ids = [...new Set((Array.isArray(memberIds) ? memberIds : []).map(Number).filter((n) => n > 0))].slice(0, 500)
  if (!ids.length) fail(400, 'no_people', 'Pick at least one person.')
  const schedule = SCHEDULES.includes(body.schedule) ? body.schedule : fail(400, 'bad_schedule', 'Pick when they are paid: daily, weekly, monthly or per task.')
  const amountType = AMOUNT_TYPES.includes(body.amountType) ? body.amountType : fail(400, 'bad_amount_type', 'Pick how the amount is set: fixed salary, per task or points.')
  if (schedule === 'per_task' && amountType === 'salary') fail(400, 'bad_combo', 'A fixed salary is paid daily, weekly or monthly, not per task.')
  const amountCents = amountType === 'points' ? 0 : usdIn(body.amountUsd, amountType === 'salary' ? 'The salary' : 'The rate per task')
  if (amountType !== 'points' && amountCents <= 0) fail(400, 'bad_value', 'Set an amount above $0.')
  const usdPerPoint = amountType === 'points' && body.usdPerPoint !== '' && body.usdPerPoint != null ? Number(body.usdPerPoint) : null
  if (usdPerPoint != null && !(usdPerPoint > 0 && usdPerPoint <= 10)) fail(400, 'bad_value', 'A point is worth between $0 and $10. Leave it empty to use the rate in Settings.')
  const currency = CURRENCIES.includes(body.currency ?? 'USDC') ? body.currency ?? 'USDC' : fail(400, 'bad_currency', 'Pick USDC, the native coin or a token.')
  const tokenSymbol = currency === 'token' ? String(body.tokenSymbol ?? '').trim().toUpperCase().slice(0, 12) || fail(400, 'missing', 'Name the token (its symbol).') : null
  const tokenAddress = currency === 'token' ? (ADDR.test(String(body.tokenAddress ?? '').trim()) ? String(body.tokenAddress).trim() : fail(400, 'bad_address', 'The token address on Base must be 0x and 40 characters.')) : null
  // only tokens on the payout list have a price source on Base; anything else could never be paid
  if (currency === 'token' && !assetForPlan({ currency, tokenAddress })) fail(400, 'not_listed', `Pick a token on the payout list (${listedTokens().join(', ')}). Others have no price source on Base.`)
  const capCents = usdIn(body.capUsd ?? 0, 'The cap', 1_000_000)
  const minCents = usdIn(body.minUsd ?? 0, 'The minimum', 10_000)
  const holdDays = Math.floor(Number(body.holdDays ?? 0))
  if (!(holdDays >= 0 && holdDays <= 90)) fail(400, 'bad_value', 'Hold days must be between 0 and 90.')
  if (amountType === 'points' && holdDays && holdDays < getSettings(db).hold_days) fail(400, 'bad_value', `Points keep the ${getSettings(db).hold_days}-day hold at least.`)
  if (capCents && minCents > capCents) fail(400, 'bad_value', 'The minimum is above the cap.')
  return tx(db, () => {
    const saved = []
    for (const id of ids) {
      const m = one(db, "select * from members where id = ? and status != 'removed'", id) ?? fail(404, 'not_found', `No such person (${id}).`)
      if (m.role === 'owner') fail(400, 'owner', 'The owner is not paid through the portal.')
      if (amountType === 'points' && m.role !== 'ambassador') fail(400, 'not_ambassador', `${m.name || m.email} is not an ambassador. Points pay ambassadors only.`)
      const before = planFor(db, m)
      run(db, `insert into pay_plans (member_id, schedule, amount_type, amount_cents, usd_per_point, currency, token_symbol, token_address, cap_cents, min_cents, hold_days, updated_at, updated_by) values (?,?,?,?,?,?,?,?,?,?,?,?,?)
        on conflict(member_id) do update set schedule = excluded.schedule, amount_type = excluded.amount_type, amount_cents = excluded.amount_cents, usd_per_point = excluded.usd_per_point, currency = excluded.currency, token_symbol = excluded.token_symbol, token_address = excluded.token_address, cap_cents = excluded.cap_cents, min_cents = excluded.min_cents, hold_days = excluded.hold_days, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
        m.id, schedule, amountType, amountCents, usdPerPoint, currency, tokenSymbol, tokenAddress, capCents, minCents, holdDays, now, actor.id)
      // a monthly USDC salary is also the person's monthly pay (one number, never two)
      if (amountType === 'salary' && schedule === 'monthly') run(db, 'update members set pay_cents_month = ? where id = ?', amountCents, m.id)
      const after = planFor(db, m)
      const strip = ({ updatedAt, custom, memberId, ...x }) => x
      audit(db, now, actor.id, 'pay.plan', m.id, { from: strip(before), to: strip(after) })
      saved.push(after)
    }
    return { saved: saved.length, plans: saved }
  })
}
/** Every active person with the plan in force (for the stepper and People). */
export function listPlans(db, actor) {
  needOwner(actor)
  return all(db, "select * from members where status = 'active' and role != 'owner' order by role, name, email").map((m) => ({ id: m.id, name: m.name || m.email, email: m.email, role: m.role, wallet: !!m.payout_wallet, plan: planFor(db, m) }))
}
/** The next payout dates for a schedule, from now (Pacific). Runs are built at the end of each period. */
export function nextDates(schedule, now, n = 3) {
  const out = []
  const laDayOf = (ts) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(ts)
  if (schedule === 'daily' || schedule === 'per_task') for (let i = 1; out.length < n; i++) out.push(laDayOf(now + i * DAY))
  else if (schedule === 'weekly') {
    let w = weekByKey('', now)
    for (let i = 0; out.length < n; i++) {
      out.push(laDayOf(w.end + 3_600_000))
      w = weekByKey('', w.end + DAY)
    }
  } else {
    const [y, m] = laDayOf(now).split('-').map(Number)
    for (let i = 1; out.length < n; i++) {
      const d = new Date(Date.UTC(y, m - 1 + i, 1))
      out.push(d.toISOString().slice(0, 10))
    }
  }
  return out
}

/** The window [start, end) of a period, Pacific. */
export function periodWindow(period) {
  const t = periodType(period)
  const la = (d) => [8, 7].map((h) => Date.parse(`${d}T${String(h).padStart(2, '0')}:00:00Z`)).find((x) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', hour: 'numeric', hourCycle: 'h23' }).format(x) === '00') ?? Date.parse(`${d}T08:00:00Z`)
  if (t === 'daily') return { start: la(period), end: la(new Date(Date.parse(`${period}T12:00:00Z`) + DAY).toISOString().slice(0, 10)) }
  if (t === 'weekly') {
    const w = weekByKey(period, Date.parse(`${period.slice(0, 4)}-12-31T12:00:00Z`) + 14 * DAY)
    return { start: w.start, end: w.end }
  }
  const [y, m] = period.split('-').map(Number)
  return { start: la(`${period}-01`), end: la(new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10)) }
}
const BASIS = { salary: 'Salary', per_task: 'Per task', points: 'Points' }
const fitsPeriod = (plan, type) => (plan.schedule === 'per_task' ? type === 'daily' : plan.schedule === type)

/** What a run for `period` would pay, without writing anything. Held people are listed with the reason. */
/** The assets the plans in force pay in (USDC always): the keys whose prices a run needs. */
export function assetsNeeded(db) {
  const keys = new Set(['USDC'])
  for (const m of all(db, "select * from members where status = 'active' and role != 'owner'")) {
    const a = assetForPlan(planFor(db, m))
    if (a) keys.add(a.key)
  }
  return [...keys]
}

/**
 * What a run for `period` would pay, without writing anything. Held people are listed with the reason. `prices` is a
 * Map asset key -> readPrice() result (read on Base by the caller just before); a line in an asset without a good
 * price waits, with the reason. USDC needs none.
 */
export function previewRun(db, now, actor, period, { prices = new Map() } = {}) {
  needOwner(actor)
  const s = getSettings(db)
  if (!PERIOD.test(String(period ?? ''))) fail(400, 'bad_month', 'Pick a month (YYYY-MM), a week (YYYY-Www) or a day (YYYY-MM-DD).')
  const type = periodType(period)
  const win = periodWindow(period)
  const lines = []
  const held = []
  const members = all(db, "select * from members where status = 'active' and role != 'owner' order by role, name, email")
  const monthOfRun = type === 'monthly' ? period : laMonth(Math.min(now, win.end - 1))
  for (const m of members) {
    // a person on a fixed weekly plan is paid in the Monday run from the owner's wallet, never here, and their points carry no money
    if (onFixedPlan(db, now, m.id)) continue
    const plan = planFor(db, m)
    if (!fitsPeriod(plan, type)) continue
    const who = { memberId: m.id, member: m.name || m.email, role: m.role }
    let cents = 0
    let points = 0
    let taskIds = []
    const kind = plan.amountType === 'points' ? 'points' : 'fixed'
    if (plan.amountType === 'points') {
      if (m.role !== 'ambassador') continue
      const rate = plan.usdPerPoint ?? s.rate_usd_per_point
      if (!(rate > 0)) continue
      const b = balance(db, now, m.id)
      const avail = Math.floor(b.available * rate * 100 + 1e-6)
      // points paid in the run's calendar month count against the monthly cap
      const paidMonth = Number(one(db, "select coalesce(sum(p.cents), 0) n from payouts p join batches b on b.id = p.batch_id where p.member_id = ? and (b.month = ? or (b.month like ? and length(b.month) != 7)) and p.kind = 'points' and p.status != 'cancelled'", m.id, monthOfRun, `${monthOfRun}%`).n)
      const capMonth = Math.round(s.cap_payout_month_usd * 100)
      const room = Math.max(0, (plan.custom && plan.capCents ? plan.capCents : capMonth) - (plan.custom && plan.capCents && type !== 'monthly' ? 0 : paidMonth))
      cents = Math.min(avail, room)
      if (cents <= 0) continue
      const min = plan.custom ? plan.minCents : b.minPayoutCents
      if (cents < min) {
        held.push({ ...who, cents, reason: `Under the $${(min / 100).toFixed(2)} minimum. The points stay.` })
        continue
      }
      points = Math.ceil(cents / 100 / rate - 1e-9)
    } else if (plan.amountType === 'salary') {
      cents = plan.amountCents
      if (cents <= 0) continue
      if (one(db, "select 1 from payouts p join batches b on b.id = p.batch_id where p.member_id = ? and b.month = ? and p.kind = 'fixed' and coalesce(p.basis, 'salary') = 'salary' and p.status != 'cancelled'", m.id, period)) continue
      if (plan.holdDays && now < win.start + plan.holdDays * DAY) {
        held.push({ ...who, cents, reason: `Payable from ${new Date(win.start + plan.holdDays * DAY).toISOString().slice(0, 10)} (${plan.holdDays} hold days).` })
        continue
      }
    } else {
      // per task: every approved task not paid yet, decided before the hold ends, at the person's rate. A routine task
      // proved by an X post is never a paid one (taskrules.mjs earnsNothing says the same for points). An article put on
      // other sites is not paid either until the owner has said yes and set a price (2026-12-30).
      const cut = Math.min(now - plan.holdDays * DAY, win.end)
      taskIds = all(db, "select t.id from tasks t where t.assignee_id = ? and t.status = 'approved' and t.decided_at < ? and coalesce(t.period, '') != 'practice' and t.article_id is null and not (t.routine_id is not null and (coalesce(t.verify_kind, '') = 'x' or t.proof_url like 'https://x.com/%' or t.proof_url like 'https://www.x.com/%' or t.proof_url like 'https://twitter.com/%' or t.proof_url like 'https://www.twitter.com/%' or t.proof_url like 'https://mobile.%')) and not exists (select 1 from payout_tasks pt join payouts p on p.id = pt.payout_id where pt.task_id = t.id and p.status != 'cancelled') order by t.decided_at", m.id, cut).map((r) => r.id)
      if (!taskIds.length) continue
      cents = taskIds.length * plan.amountCents
      if (plan.capCents && cents > plan.capCents) {
        taskIds = taskIds.slice(0, Math.floor(plan.capCents / plan.amountCents))
        cents = taskIds.length * plan.amountCents
        if (!cents) continue
      }
      if (cents < plan.minCents) {
        held.push({ ...who, cents, reason: `${taskIds.length} ${taskIds.length === 1 ? 'task' : 'tasks'}, under the $${(plan.minCents / 100).toFixed(2)} minimum. They wait.` })
        continue
      }
    }
    if (plan.amountType === 'salary' && plan.capCents && cents > plan.capCents) cents = plan.capCents
    const asset = assetForPlan(plan)
    if (!asset) {
      held.push({ ...who, cents, reason: `Paid in ${plan.tokenSymbol || 'a token'} at ${plan.tokenAddress}: that token is not on the payout list (${listedTokens().join(', ')}), so it has no price source and the line waits.` })
      continue
    }
    const price = asset.key === 'USDC' ? { ok: true, usdE8: '100000000', source: '1 USDC per $1 owed', feed: null, updatedAt: now, readAt: now } : prices.get(asset.key)
    if (!price?.ok) {
      held.push({ ...who, cents, reason: `Paid in ${asset.symbol}: ${price?.why ?? 'its price was not read on Base yet.'} The line waits; it is never guessed.` })
      continue
    }
    const units = unitsFor(cents, asset, price.usdE8)
    if (units <= 0n) {
      held.push({ ...who, cents, reason: `Paid in ${asset.symbol}: the amount rounds to zero.` })
      continue
    }
    if (!m.payout_wallet) {
      held.push({ ...who, cents, reason: 'No payout wallet yet.' })
      continue
    }
    lines.push({
      ...who, kind, basis: plan.amountType, basisLabel: BASIS[plan.amountType], cents, points, rate: kind === 'points' ? plan.usdPerPoint ?? s.rate_usd_per_point : 0, wallet: m.payout_wallet,
      currency: plan.currency ?? 'USDC', asset: asset.key, symbol: asset.symbol, token: asset.address, decimals: asset.decimals, units: units.toString(), amount: fmtUnits(units, asset.decimals),
      priceE8: price.usdE8, priceSource: price.source, priceFeed: price.feed ?? null, priceAt: price.updatedAt, priceReadAt: price.readAt, taskIds,
    })
  }
  return { month: period, period, type, lines, held, totalCents: lines.reduce((a, l) => a + l.cents, 0), safe: s.marketing_safe || null }
}

/** What each period costs at the plans in force (for the stepper review and People). */
export function planTotals(db, now) {
  const out = { daily: 0, weekly: 0, monthly: 0, perTaskPeople: 0, pointsPeople: 0 }
  for (const m of all(db, "select * from members where status = 'active' and role != 'owner'")) {
    const p = planFor(db, m)
    if (p.amountType === 'salary') out[p.schedule] += p.amountCents
    else if (p.amountType === 'per_task') out.perTaskPeople++
    else out.pointsPeople++
  }
  return out
}

/** Builds the month's run: lines, points taken off, the Safe file stored with the run. Refused while a month is red. */
export function buildRun(db, now, actor, month, { otherSafes = [], prices = new Map() } = {}) {
  needOwner(actor)
  const s = getSettings(db)
  if (s.payouts_open !== 1) fail(409, 'payouts_soon', 'Payouts are switched off. Switch them on on the pay run page first.')
  const safe = String(s.marketing_safe ?? '')
  if (!ADDR.test(safe)) fail(409, 'no_safe', 'The Gully Labs marketing Safe is not set yet.')
  if (otherSafes.some((a) => lc(a) === lc(safe))) fail(409, 'wrong_safe', 'That Safe belongs to another product. Payouts come only from the Gully Labs marketing Safe.')
  const red = reconcile(db).months.filter((x) => !x.ok)
  if (red.length) fail(409, 'not_reconciled', `The ledger does not match Base for ${red.map((x) => x.month).join(', ')}. Sort that out before a new run.`)
  return tx(db, () => {
    if (!PERIOD.test(String(month ?? ''))) fail(400, 'bad_month', 'Pick a month (YYYY-MM), a week (YYYY-Www) or a day (YYYY-MM-DD).')
    if (one(db, "select 1 from batches where month = ? and status = 'ready' and payer_kind = 'safe'", month)) fail(409, 'run_open', `The ${month} run is waiting to be signed. Cancel it first to build it again.`)
    const p = previewRun(db, now, actor, month, { prices })
    if (!p.lines.length) fail(409, 'empty', 'Nobody is due a payout for that month.')
    if (p.totalCents > Math.round(s.cap_batch_usd * 100)) fail(409, 'batch_cap', `This run is ${money(p.totalCents)}, over the $${s.cap_batch_usd} limit for one run. Raise the limit in Settings or pay part next month.`)
    const bid = Number(run(db, "insert into batches (month, created_at, created_by, status, total_cents, safe, file_json) values (?,?,?,'ready',?,?,'')", month, now, actor.id, p.totalCents, safe).lastInsertRowid)
    for (const l of p.lines) {
      const id = Number(run(db, "insert into payouts (member_id, batch_id, kind, points, cents, rate, wallet, status, created_at, basis, currency, asset, token, units, decimals, price_e8, price_source, price_feed, price_at, price_read_at) values (?,?,?,?,?,?,?,'ready',?,?,?,?,?,?,?,?,?,?,?,?)",
        l.memberId, bid, l.kind, l.points, l.cents, l.rate, l.wallet, now, l.basis, l.currency, l.asset, l.token, l.units, l.decimals, l.priceE8, l.priceSource, l.priceFeed, l.priceAt, l.priceReadAt).lastInsertRowid)
      for (const tid of l.taskIds ?? []) run(db, 'insert into payout_tasks (payout_id, task_id) values (?,?)', id, tid)
      // The points leave the balance with the run, so they cannot be paid twice; a cancelled run puts them back.
      if (l.kind === 'points') run(db, "insert into points (ts, member_id, kind, ref, points, note) values (?,?,'payout',?,?,?)", now, l.memberId, `payout:${id}`, -l.points, `${month} run`)
    }
    const detail = runDetail(db, bid)
    run(db, 'update batches set file_json = ? where id = ?', JSON.stringify(safeRunFile(detail)), bid)
    audit(db, now, actor.id, 'run.build', bid, { month, cents: p.totalCents, lines: p.lines.length })
    return runDetail(db, bid)
  })
}

export function cancelRun(db, now, actor, id) {
  needOwner(actor)
  const b = one(db, 'select * from batches where id = ?', Number(id)) ?? fail(404, 'not_found', 'No such run.')
  if ((b.payer_kind ?? 'safe') !== 'safe') fail(400, 'bad_state', 'A Monday run is not cancelled here. Leave people out on the pay run page.')
  if (b.status !== 'ready') fail(400, 'bad_state', 'Only a run waiting to be signed can be cancelled.')
  if (one(db, "select 1 from payouts where batch_id = ? and status = 'paid'", b.id)) fail(409, 'part_paid', 'Part of this run is already paid on Base. It cannot be cancelled.')
  tx(db, () => {
    for (const p of all(db, "select * from payouts where batch_id = ? and kind = 'points'", b.id)) run(db, "insert or ignore into points (ts, member_id, kind, ref, points, note) values (?,?,'payout_return',?,?,?)", now, p.member_id, `payout:${p.id}`, p.points, 'run cancelled')
    run(db, "update payouts set status = 'cancelled' where batch_id = ?", b.id)
    run(db, "update batches set status = 'cancelled' where id = ?", b.id)
    audit(db, now, actor.id, 'run.cancel', b.id)
  })
}

export function runDetail(db, id) {
  const b = one(db, 'select * from batches where id = ?', Number(id))
  if (!b) return null
  const lines = all(db, "select p.*, coalesce(nullif(m.name, ''), m.email) as member_name, m.role as member_role from payouts p join members m on m.id = p.member_id where p.batch_id = ? order by p.id", b.id).map((p) => ({ ...payoutView(p), role: p.member_role, kind: p.kind, basis: p.basis ?? (p.kind === 'points' ? 'points' : 'salary'), currency: p.currency ?? 'USDC', ...lineAsset(p) }))
  return { id: b.id, month: b.month, payerKind: b.payer_kind ?? 'safe', createdAt: b.created_at, status: b.status, totalCents: b.total_cents, safe: b.safe, safeTxHash: b.safe_tx_hash ?? null, paidCents: lines.filter((l) => l.status === 'paid').reduce((a, l) => a + l.cents, 0), lines }
}
/** A payout row's asset, amount and price (rows from before 2026-12-21 are USDC at 1:1). */
export function lineAsset(p) {
  const a = assetByKey(p.asset ?? 'USDC') ?? assetByKey('USDC')
  const units = p.units ?? usdcUnits(p.cents).toString()
  const decimals = p.decimals ?? a.decimals
  return { asset: a.key, symbol: a.symbol, token: p.token ?? a.address, units, decimals, amount: fmtUnits(units, decimals), priceE8: p.price_e8 ?? '100000000', priceSource: p.price_source ?? '1 USDC per $1 owed', priceFeed: p.price_feed ?? null, priceAt: p.price_at ?? p.created_at ?? null, priceReadAt: p.price_read_at ?? p.created_at ?? null }
}
/** Runs signed in the Marketing Safe (the Monday runs from the owner's own wallet are listed by payrun.mjs). */
export const listRuns = (db) => all(db, "select id from batches where payer_kind = 'safe' order by id desc limit 120").map((r) => runDetail(db, r.id))
export const runFile = (db, id) => {
  const b = one(db, 'select file_json from batches where id = ?', Number(id))
  return b?.file_json ? JSON.parse(b.file_json) : null
}

/** ERC-20 transfer(to, amount) calldata. */
export const transferData = (to, units) => '0xa9059cbb' + lc(to).replace(/^0x/, '').padStart(64, '0') + BigInt(units).toString(16).padStart(64, '0')

/**
 * The Safe Transaction Builder file (the Safe app batches the transfers into one MultiSend transaction when signed).
 * One USDC transfer on Base per line, to the line's wallet, for the line's exact amount.
 */
export function safeRunFile(r) {
  return {
    version: '1.0',
    chainId: String(BASE_CHAIN_ID),
    createdAt: r.createdAt,
    meta: { name: `Gully Labs team payouts, ${r.month} (run ${r.id})`, description: runDescription(r), txBuilderVersion: '1.16.5', createdFromSafeAddress: r.safe },
    transactions: r.lines.map((l) => {
      const units = l.units ?? usdcUnits(l.cents).toString()
      // native ETH: a plain value transfer to the wallet (no calldata)
      if (l.asset === 'ETH') return { to: l.wallet, value: String(units), data: null, contractMethod: null, contractInputsValues: null }
      return {
        to: l.token ?? BASE_USDC,
        value: '0',
        data: transferData(l.wallet, units),
        contractMethod: { inputs: [{ internalType: 'address', name: 'to', type: 'address' }, { internalType: 'uint256', name: 'amount', type: 'uint256' }], name: 'transfer', payable: false },
        contractInputsValues: { to: l.wallet, amount: String(units) },
      }
    }),
  }
}
const assetOrder = (k) => ASSETS.findIndex((a) => a.key === k || a.symbol === k)
const runAssets = (r) => [...new Set(r.lines.map((l) => l.symbol ?? 'USDC'))].sort((a, b) => assetOrder(a) - assetOrder(b))
function runDescription(r) {
  const parts = runAssets(r).map((sym) => {
    const ls = r.lines.filter((l) => (l.symbol ?? 'USDC') === sym)
    return `${ls.length} in ${sym}`
  })
  return `${r.lines.length} transfers on Base (${parts.join(', ')}), worth ${money(r.totalCents)} at the prices recorded with each line, from the Gully Labs Marketing Safe only.`
}
/** What the run still has to send, per asset: [{ asset, symbol, decimals, units }] (lines not paid yet). */
export function runNeeds(r) {
  const need = new Map()
  for (const l of r.lines) {
    if (l.status !== 'ready') continue
    const k = l.asset ?? 'USDC'
    const cur = need.get(k) ?? { asset: k, symbol: l.symbol ?? 'USDC', decimals: l.decimals ?? 6, units: 0n }
    cur.units += BigInt(l.units ?? usdcUnits(l.cents))
    need.set(k, cur)
  }
  return [...need.values()].sort((a, b) => assetOrder(a.asset) - assetOrder(b.asset))
}
/**
 * Plain words for the owner before signing, and FUND FIRST when the Safe is short. `held` = the Safe's balance per asset
 * read on Base ({ USDC: units|null, ETH: units|null, ... }); a bare value or null is the USDC balance (older callers).
 */
export function runSummary(r, held = null) {
  const bal = held == null || typeof held !== 'object' ? { USDC: held } : held
  const lines = [`Run ${r.id}, ${r.month}: ${r.lines.length} payments worth ${money(r.totalCents)}, on Base from the Marketing Safe ${r.safe}.`]
  for (const l of r.lines) lines.push(`- ${l.member} (${l.role}): ${money(l.cents)}${(l.symbol ?? 'USDC') === 'USDC' ? '' : ` = ${l.amount} ${l.symbol} at $${(Number(l.priceE8) / 1e8).toLocaleString('en-US', { maximumFractionDigits: 2 })} (${l.priceSource}, ${new Date(l.priceAt).toISOString().slice(0, 16).replace('T', ' ')} UTC)`} to ${l.wallet}${l.kind === 'points' ? `, ${l.points} points` : l.basis === 'per_task' ? ', per task' : ', salary'}`)
  const funding = runNeeds(r).map((n) => {
    const have = bal[n.asset]
    const short = have == null ? null : n.units > BigInt(have) ? n.units - BigInt(have) : 0n
    return { asset: n.asset, symbol: n.symbol, decimals: n.decimals, needUnits: n.units.toString(), haveUnits: have == null ? null : String(have), shortUnits: short == null ? null : short.toString(), need: fmtUnits(n.units, n.decimals), short: short == null ? null : fmtUnits(short, n.decimals), read: have != null }
  })
  const shortOnes = funding.filter((f) => f.shortUnits && f.shortUnits !== '0')
  const unread = funding.filter((f) => !f.read)
  if (shortOnes.length) lines.push(`FUND FIRST: send ${shortOnes.map((f) => `${f.short} ${f.symbol}`).join(' and ')} to the Marketing Safe on Base before signing.`)
  if (unread.length) lines.push(`The Safe's ${unread.map((f) => f.symbol).join(' and ')} balance could not be read. Check it holds the total before signing.`)
  if (!shortOnes.length && !unread.length) lines.push(funding.length ? 'The Safe holds enough for this run.' : 'Nothing is left to send in this run.')
  const usdc = funding.find((f) => f.asset === 'USDC')
  const fundingShortCents = !usdc ? 0 : usdc.shortUnits == null ? null : Number((BigInt(usdc.shortUnits) + 9_999n) / 10_000n)
  return { text: lines.join('\n'), fundingShortCents, funding, fundFirst: shortOnes.length > 0, unread: unread.length > 0 }
}

/**
 * Marks the run lines an execution paid (readback.mjs readExecution + matchLines). Only lines still waiting, only from
 * this Safe; `runId` limits it to one run (the owner's "Record the transaction"), null = any waiting run (the sync).
 * Idempotent: a transaction recorded twice pays nothing twice. -> { matched, paidIds }
 */
export function recordExecution(db, now, safe, exec, { runId = null, match }) {
  const ready = all(db, `select p.* from payouts p join batches b on b.id = p.batch_id where p.status = 'ready' and lower(b.safe) = ? ${runId ? 'and b.id = ?' : ''} order by b.id, p.id`, lc(safe), ...(runId ? [Number(runId)] : []))
  const lines = ready.map((p) => ({ id: p.id, batchId: p.batch_id, wallet: p.wallet, ...lineAsset(p) }))
  const paidIds = match(lines, exec)
  tx(db, () => {
    for (const id of paidIds) {
      const p = one(db, 'select * from payouts where id = ?', id)
      run(db, "update payouts set status = 'paid', tx_hash = ?, paid_at = ? where id = ? and status = 'ready'", exec.txHash, exec.ts, id)
      const left = Number(one(db, "select count(*) n from payouts where batch_id = ? and status = 'ready'", p.batch_id).n)
      run(db, 'update batches set status = ?, safe_tx_hash = coalesce(safe_tx_hash, ?) where id = ?', left ? 'partial' : 'paid', exec.txHash, p.batch_id)
      audit(db, now, null, 'payout.paid', id, { tx: exec.txHash, via: 'readback' })
    }
    run(db, 'insert into exec_seen (tx_hash, at, block, matched) values (?,?,?,?) on conflict(tx_hash) do update set matched = exec_seen.matched + excluded.matched', exec.txHash, now, exec.block ?? null, paidIds.length)
  })
  return { matched: paidIds.length, paidIds }
}

/* ---------------------------------------------------------------- ledger --- */

/**
 * Records USDC transfers out of the marketing Safe read from Base ({ txHash, logIndex, block, ts, to, units }) and
 * matches each to a waiting run line with the same wallet and exact amount (oldest run first). Idempotent.
 */
export function recordTransfers(db, now, safe, transfers) {
  let matched = 0
  const paidIds = []
  tx(db, () => {
    for (const t of transfers) {
      const key = [lc(t.txHash), Number(t.logIndex)]
      if (one(db, 'select 1 from chain_transfers where tx_hash = ? and log_index = ?', ...key)) continue
      const units = BigInt(t.units)
      const cents = units % 10_000n === 0n ? Number(units / 10_000n) : null
      const line = cents == null ? null : one(db, "select p.id, p.batch_id from payouts p join batches b on b.id = p.batch_id where p.status = 'ready' and coalesce(p.asset, 'USDC') = 'USDC' and lower(p.wallet) = ? and p.cents = ? and lower(b.safe) = ? order by b.id, p.id limit 1", lc(t.to), cents, lc(safe))
      // the same transfer already paid its line through the execution readback: link it, never flag it
      const known = line || cents == null ? null : one(db, "select p.id from payouts p where p.status = 'paid' and coalesce(p.asset, 'USDC') = 'USDC' and lower(p.tx_hash) = ? and lower(p.wallet) = ? and p.cents = ? and not exists (select 1 from chain_transfers c where c.payout_id = p.id) order by p.id limit 1", key[0], lc(t.to), cents)
      if (known) {
        run(db, 'insert into chain_transfers (tx_hash, log_index, block, ts, from_addr, to_addr, units, payout_id) values (?,?,?,?,?,?,?,?)', ...key, Number(t.block), Number(t.ts), lc(safe), lc(t.to), units.toString(), known.id)
        continue
      }
      run(db, 'insert into chain_transfers (tx_hash, log_index, block, ts, from_addr, to_addr, units, payout_id) values (?,?,?,?,?,?,?,?)', ...key, Number(t.block), Number(t.ts), lc(safe), lc(t.to), units.toString(), line?.id ?? null)
      if (line) {
        matched++
        paidIds.push(line.id)
        run(db, "update payouts set status = 'paid', tx_hash = ?, paid_at = ? where id = ?", key[0], Number(t.ts), line.id)
        const left = Number(one(db, "select count(*) n from payouts where batch_id = ? and status = 'ready'", line.batch_id).n)
        run(db, "update batches set status = ?, safe_tx_hash = coalesce(safe_tx_hash, ?) where id = ?", left ? 'partial' : 'paid', key[0], line.batch_id)
        audit(db, now, null, 'payout.paid', line.id, { tx: key[0] })
      } else audit(db, now, null, 'ledger.unmatched', key[0], { to: lc(t.to), units: units.toString() })
    }
  })
  return { matched, paidIds }
}

const monthOfTs = (ts) => laMonth(ts)
/** Per month: chain total out of the Safe vs ledger total of paid lines. Any unmatched transfer makes the month red. */
export function reconcile(db) {
  const months = new Map()
  const row = (m) => months.get(m) ?? months.set(m, { month: m, chainUnits: 0n, ledgerUnits: 0n, unmatched: 0 }).get(m)
  for (const t of all(db, 'select * from chain_transfers')) {
    const r = row(monthOfTs(t.ts))
    r.chainUnits += BigInt(t.units)
    if (t.payout_id == null) r.unmatched++
  }
  // USDC lines against USDC transfers; lines in ETH or another token are proven by their own execution readback
  for (const p of all(db, "select cents, paid_at from payouts where status = 'paid' and coalesce(asset, 'USDC') = 'USDC'")) row(monthOfTs(p.paid_at)).ledgerUnits += usdcUnits(p.cents)
  const out = [...months.values()].sort((a, b) => a.month.localeCompare(b.month)).map((r) => ({ month: r.month, chainCents: Number(r.chainUnits / 10_000n), ledgerCents: Number(r.ledgerUnits / 10_000n), unmatched: r.unmatched, ok: r.chainUnits === r.ledgerUnits && r.unmatched === 0 }))
  return { ok: out.every((m) => m.ok), months: out }
}

/** The accountant's view: every paid line and every transfer, per month and per person, with totals by role. */
export function ledger(db, { year, month } = {}) {
  const want = (ts) => (month ? monthOfTs(ts) === month : year ? monthOfTs(ts).startsWith(`${year}-`) : true)
  const rows = all(db, "select p.*, coalesce(nullif(m.name, ''), m.email) as member_name, m.role as member_role, b.month as run_month from payouts p join members m on m.id = p.member_id join batches b on b.id = p.batch_id where p.status = 'paid' order by p.paid_at, p.id").filter((p) => want(p.paid_at))
  const unmatched = all(db, 'select * from chain_transfers where payout_id is null order by ts').filter((t) => want(t.ts)).map((t) => ({ txHash: t.tx_hash, logIndex: t.log_index, ts: t.ts, to: t.to_addr, units: t.units }))
  const sum = (key) => rows.reduce((acc, p) => ((acc[key(p)] = (acc[key(p)] ?? 0) + p.cents), acc), {})
  let running = 0
  return {
    lines: rows.map((p) => ((running += p.cents), { id: p.id, paidAt: p.paid_at, month: monthOfTs(p.paid_at), run: p.batch_id, runMonth: p.run_month, member: p.member_name, memberId: p.member_id, role: p.member_role, kind: p.kind, wallet: p.wallet, cents: p.cents, txHash: p.tx_hash, runningCents: running, ...lineAsset(p) })),
    byMonth: sum((p) => monthOfTs(p.paid_at)),
    byPerson: sum((p) => p.member_name),
    byRole: sum((p) => p.member_role),
    totalCents: running,
    unmatched,
  }
}
const csvCell = (v) => {
  const s = String(v ?? '')
  return /[",\n]|^[=+\-@]/.test(s) ? `"${s.replace(/^([=+\-@])/, "'$1").replaceAll('"', '""')}"` : s
}
export function ledgerCsv(db, filter) {
  const l = ledger(db, filter)
  // usd = the dollars owed and paid; asset/amount = what was sent; price = the on-chain price used, its source and time
  const head = ['paid_utc', 'month', 'run', 'person', 'role', 'kind', 'wallet', 'usd', 'tx_hash', 'running_total_usd', 'asset', 'amount', 'price_usd', 'price_source', 'price_utc']
  const body = l.lines.map((r) => [new Date(r.paidAt).toISOString(), r.month, r.run, r.member, r.role, r.kind, r.wallet, (r.cents / 100).toFixed(2), r.txHash, (r.runningCents / 100).toFixed(2), r.symbol, r.amount, (Number(r.priceE8) / 1e8).toFixed(2), r.priceSource, r.priceAt ? new Date(r.priceAt).toISOString() : ''])
  for (const u of l.unmatched) body.push([new Date(u.ts).toISOString(), monthOfTs(u.ts), '', 'UNMATCHED', '', '', u.to, (Number(BigInt(u.units)) / 1e6).toFixed(6), u.txHash, '', 'USDC', (Number(BigInt(u.units)) / 1e6).toFixed(6), '', '', ''])
  return [head, ...body].map((r) => r.map(csvCell).join(',')).join('\n') + '\n'
}

/** The people register: role, dates, current wallet and every wallet with its signed proof. */
export function register(db, now) {
  return all(db, "select * from members where role != 'owner' order by status = 'removed', role, name, email").map((m) => ({
    id: m.id,
    name: m.name || m.email,
    email: m.email,
    role: m.role,
    status: m.status,
    startedAt: m.joined_at ?? null,
    removedAt: m.removed_at ?? null,
    payCentsMonth: Number(m.pay_cents_month || 0),
    ...walletView(m),
    walletHistory: walletHistory(db, m.id),
    paidCents: Number(one(db, "select coalesce(sum(cents), 0) n from payouts where member_id = ? and status = 'paid'", m.id).n),
  }))
}
export const DAY_MS = DAY

// The team in one answer for the owner's Command Center (spec: OxForged/reggie PR #11). Read only, no money logic here.
//   GET /api/cc/summary     Bearer TEAM_CC_TOKEN, schema gullylabs.team/1: the counts and up to 50 tasks that need someone
//   GET /internal/team      docker network only (like /internal/stats): the counts alone, for the business feed
//                           (gullylabs-feed answers them at /feed/v1/team behind its own sign-in)
// Never an email, wallet, handle or note. A person without a name is shown by role.
import { all, getSettings, one } from './db.mjs'
import * as apply from './apply.mjs'
import { onFixedPlan } from './core.mjs'
import * as pay from './pay.mjs'
import * as fixed from './fixedpay.mjs'
import { addDays, laDay, mondayOf } from './time.mjs'
import { pacificDay } from './stats.mjs'

export const TEAM_SCHEMA = 'gullylabs.team/1'
const ROLES = { owner: 'Owner', lead: 'Admin', staff: 'Employee', seo: 'SEO', ambassador: 'Ambassador' }
// earned rows only: what a person did. Adjustments and payouts are not earnings.
const EARNED = "kind in ('signup','post','listing','onchain') and points > 0"
const n = (db, sql, ...a) => Number(one(db, `select ${sql}`, ...a).n ?? 0)

/** Counts only. Practice tasks are not work and are left out. */
export function teamCounts(db, now) {
  const live = "from tasks where closed_at is null and coalesce(period, '') != 'practice'"
  const month = pacificDay(now).slice(0, 7)
  const byRole = {}
  for (const r of all(db, "select role, count(*) n from members where status = 'active' group by role order by role")) byRole[r.role] = Number(r.n)
  const earned = all(db, `select ts, points from points where ${EARNED} and ts > ?`, now - 33 * 86_400_000)
  const runs = pay.listRuns(db).filter((r) => r.status === 'ready' || r.status === 'partial')
  // a next payout date is said only when payouts are open and somebody has a plan that pays something
  const rate = getSettings(db).rate_usd_per_point
  const plans = getSettings(db).payouts_open === 1 ? all(db, "select * from members where status = 'active' and role != 'owner'").filter((m) => !onFixedPlan(db, now, m.id)).map((m) => pay.planFor(db, m)).filter((p) => p?.schedule && (p.amountType === 'points' ? (p.usdPerPoint ?? rate) > 0 : p.amountCents > 0)) : []
  const dates = plans.map((p) => pay.nextDates(p.schedule, now, 1)[0]).concat(getSettings(db).payouts_open === 1 && fixed.plansTotal(db, now).people ? [addDays(mondayOf(laDay(now)), 7)] : []).sort()
  // Monday runs from the owner's own wallet that still have lines to pay
  const mine = one(db, "select coalesce(sum(p.cents), 0) cents, count(distinct p.batch_id) n from payouts p join batches b on b.id = p.batch_id where b.payer_kind = 'eoa' and p.status = 'ready'")
  return {
    applications: { waiting: apply.counts(db).waiting },
    members: { active: n(db, "count(*) n from members where status = 'active'"), invited: n(db, "count(*) n from members where status = 'invited'"), byRole },
    tasks: {
      open: n(db, `count(*) n ${live} and status in ('open','rejected')`),
      waitingReview: n(db, `count(*) n ${live} and status = 'submitted'`),
      late: n(db, `count(*) n ${live} and status in ('open','rejected') and assignee_id is not null and due_at < ?`, now),
    },
    // month and total: earned. awaiting: earned and not paid out yet.
    points: {
      month: earned.filter((r) => pacificDay(r.ts).startsWith(month)).reduce((a, r) => a + Number(r.points), 0),
      total: n(db, `coalesce(sum(points), 0) n from points where ${EARNED}`),
      awaiting: Math.max(0, n(db, 'coalesce(sum(points), 0) n from points')),
    },
    payouts: { dueCents: runs.reduce((a, r) => a + Math.max(0, r.totalCents - r.paidCents), 0) + Number(mine.cents), waitingRuns: runs.length + Number(mine.n), nextDate: dates[0] ?? null },
  }
}

/** Waiting for review first, then late, then the rest that somebody has; at most 50. */
function taskList(db, now, base) {
  const rows = all(
    db,
    `select t.id, t.title, t.product, t.status, t.due_at, m.name, m.role from tasks t left join members m on m.id = t.assignee_id
     where t.closed_at is null and coalesce(t.period, '') != 'practice' and (t.status = 'submitted' or (t.status in ('open','rejected') and t.assignee_id is not null))
     order by case when t.status = 'submitted' then 0 when t.due_at < ? then 1 else 2 end, coalesce(t.due_at, 9e15), t.id limit 50`,
    now,
  )
  return rows.map((t) => ({
    id: String(t.id),
    title: t.title,
    product: t.product,
    assignee: t.name || ROLES[t.role] || '',
    status: t.status,
    dueAt: t.due_at ? new Date(Number(t.due_at)).toISOString() : null,
    link: `${base}/tasks/${t.id}`,
  }))
}

export const teamInternal = (db, now) => ({ schema: TEAM_SCHEMA, asOf: new Date(now).toISOString(), ...teamCounts(db, now) })
export function teamSummary(db, now, base) {
  const c = teamInternal(db, now)
  return { ...c, tasks: { ...c.tasks, list: taskList(db, now, base) } }
}

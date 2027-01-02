// Routines: plans that make the team's tasks every day and every week (owner 2026-12-22).
//
//   once        each task has a key: routine, Pacific day (or week) and slot. The key is unique in the database, so a
//               restart, a second tick or "make today's tasks now" never makes one twice.
//   today only  a day the server slept through is not made up later. A week's tasks can still be made later in that
//               week while they are not due yet.
//   products    from products.mjs (the registry), never typed here. A rotating routine goes round every product; one
//               that is not open yet gets the routine's "soon" words and nothing public to post.
//   missed      a daily task nobody took closes at its due time (2026-12-25: it was still offered 12 hours later), a
//               weekly one when its week ends. One a person took stays with them until a day after its day or week, then
//               closes as missed on them. Sent-in and sent-back work never closes by itself. A closed task stays on record.
//   listings    a listing task holds one real row of the Listings table: free sites first, best rank first. A paid site
//               is never handed out before the owner approves its cost, and a row held by any task is never given again.
import { all, getSettings, one, run, TEMPLATES, tx } from './db.mjs'
import { AREAS, audit, fail, listTasks, needOwner, weekByKey } from './core.mjs'
import { chainsFor, CHAIN_TEMPLATES, isChainTemplate, isOpen as chainOpen } from './onchain.mjs'
import { gateOf, siteCost, siteInfo } from './listings.mjs'
import { PRODUCTS, productById } from './products.mjs'
import { STARTER } from './starter.mjs'
import { BRAND_LINE, CONNECTION, CONNECTION_LINE, wordHits } from './taskrules.mjs'
import { stepLines } from './steplinks.mjs'
import { queue } from './telegram.mjs'
import { addDays, dayNo, laDay, mondayOf, pacificAt, startOfDay, weekday } from './time.mjs'

const POST_TYPES = new Set(['forum_post', 'social_share'])
const LISTING_TYPES = new Set(['listing', 'submission'])
const WHO_ROLES = ['owner', 'lead', 'staff', 'seo', 'ambassador']
const isLive = (p) => p.status === 'live' || p.status === 'renaming'
const host = (p) => (p.url ? new URL(p.url).hostname.replace(/^www\./, '') : p.name)
const fill = (text, p) => String(text).replaceAll('{product}', p.name).replaceAll('{site}', host(p))
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`

/** Adds the starter routines that are not there yet. Never changes one that is. -> number added */
export function seedStarter(db, now, list = STARTER) {
  const n = tx(db, () => list.reduce((sum, r) => sum + Number(run(db, 'insert or ignore into routines (key, title, steps, soon_title, soon_steps, template, product, who, days, weekday, due_time, copies, minutes, proof, posts, strict, links, soon_links, active, created_at, updated_at) values (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,?,?)',
      r.key, r.title, r.steps, r.soon_title, r.soon_steps, r.template, r.product, r.who, r.days, r.weekday, r.due_time, r.copies, r.minutes, r.proof, r.posts, r.strict, JSON.stringify(r.links ?? []), JSON.stringify(r.soon_links ?? []), now, now).changes), 0))
  fillLinks(db, list)
  if (n) audit(db, now, null, 'routine.starter', null, { added: n })
  return n
}

/**
 * The page buttons for routines and open tasks made before the buttons existed. A routine gets them only while its
 * words are still the starter's own, and a task only while its words are what its routine makes: a step the owner
 * rewrote never gets the button of another one.
 */
function fillLinks(db, list) {
  for (const r of list) {
    run(db, 'update routines set links = ? where key = ? and links is null and steps = ?', JSON.stringify(r.links ?? []), r.key, r.steps)
    run(db, 'update routines set soon_links = ? where key = ? and soon_links is null and soon_steps = ?', JSON.stringify(r.soon_links ?? []), r.key, r.soon_steps)
  }
  for (const t of all(db, "select id, product, details, routine_id from tasks where routine_id is not null and step_links is null and closed_at is null and status in ('open','rejected')")) {
    const r = one(db, 'select * from routines where id = ?', t.routine_id)
    const p = productById(t.product)
    if (!r || !p) continue
    const w = taskFor(r, p)
    if (t.details === w.steps || t.details.startsWith(`${w.steps}\n`)) run(db, 'update tasks set step_links = ? where id = ?', w.links, t.id)
  }
}

/* --------------------------------------------------------------- when and what --- */

const runsOn = (r, day) => r.days === 'daily' || r.days === 'weekly' || (r.days === 'weekdays' ? weekday(day) < 6 : weekday(day) === r.weekday)
const isOn = (r, day) => !!r.active && !(r.paused_until && day < r.paused_until)

/** The period a routine is in on `day`, or null when it makes nothing that day. */
function periodOf(r, day, now) {
  if (!runsOn(r, day)) return null
  if (r.days === 'weekly') {
    const mon = mondayOf(day)
    const due = pacificAt(addDays(mon, r.weekday - 1), r.due_time)
    if (due <= now) return null // its day is behind us this week: next Monday brings the next one
    return { key: `w:${mon}`, kind: 'week', day: mon, n: Math.round((dayNo(mon) - 4) / 7), due, close: startOfDay(addDays(mon, 7)) }
  }
  let due = pacificAt(day, r.due_time)
  const close = startOfDay(addDays(day, 1))
  if (due <= now) {
    if (r.strict) return null // no use after its time (posts that already went out)
    due = close - 60_000 // made late today: due by the end of today
  }
  return { key: `d:${day}`, kind: 'day', day, n: dayNo(day), due, close }
}

/**
 * Which product each slot of a rotating routine gets. Every slot steps through the whole list, one product a day (or a
 * week), and the slots start evenly spread, so together they pass every product within days.
 */
function rotation(routines) {
  const lanes = new Map()
  for (const kind of ['day', 'week']) {
    const slots = []
    for (const r of routines) if (r.product === '*' && !LISTING_TYPES.has(r.template) && !isChainTemplate(r.template) && (r.days === 'weekly') === (kind === 'week')) for (let s = 0; s < r.copies; s++) slots.push(`${r.id}:${s}`)
    slots.forEach((k, i) => lanes.set(k, Math.floor((i * PRODUCTS.length) / slots.length)))
  }
  return (r, slot, n) => PRODUCTS[(n + (lanes.get(`${r.id}:${slot}`) ?? 0)) % PRODUCTS.length]
}
// the launch backlog (backlog.mjs) has a row of its own so its tasks follow the same rules, but it never repeats
const BACKLOG = 'launch-backlog'
const activeRoutines = (db, day) => all(db, 'select * from routines where active = 1 and coalesce(key, \'\') != ? order by id', BACKLOG).filter((r) => isOn(r, day))

/**
 * The next free row: free sites first, then the product with the fewest listing tasks so far, then that product's best
 * site by the catalog's rank. So every open product gets its turn, best site first. One site a day if possible.
 */
export function nextListing(db, now, r, usedSites, usedProducts) {
  const had = new Map(all(db, "select product p, count(*) n from tasks where listing_id is not null and coalesce(closed_as, '') != 'off' group by product").map((x) => [productById(x.p)?.id, Number(x.n)]))
  const rows = all(db, "select * from listings where status = 'todo' and live_url is null and not exists (select 1 from tasks t where t.listing_id = listings.id and t.closed_at is null and t.status != 'approved')")
    .filter((l) => productById(l.product) && isLive(productById(l.product)) && ( // a product that is not open yet is not listed anywhere
      r.product === '*' || productById(l.product).id === productById(r.product)?.id))
    .filter((l) => gateOf(db, now, l)?.open !== false) // waits for something the product does not do yet
    .map((l) => ({ l, info: siteInfo(l), cost: siteCost(siteInfo(l)) }))
    .filter((x) => !x.cost?.paidOnly || x.l.paid_ok_at)
    .map((x) => ({ ...x, order: [x.cost?.paidOnly ? 2 : x.cost?.type === 'free+paid' ? 1 : 0, had.get(productById(x.l.product).id) ?? 0, x.info?.rank ?? 999, x.l.id] }))
    .sort((a, b) => a.order[0] - b.order[0] || a.order[1] - b.order[1] || a.order[2] - b.order[2] || a.order[3] - b.order[3])
  return (rows.find((x) => !usedSites.has(x.l.site) && !usedProducts.has(x.l.product)) ?? rows.find((x) => !usedSites.has(x.l.site)) ?? rows[0])?.l ?? null
}

/** The words, type and proof one slot gets for one product. */
export function taskFor(r, p) {
  const open = isLive(p)
  const soon = !open && !LISTING_TYPES.has(r.template)
  const template = soon ? 'team_work' : r.template
  const title = soon ? r.soon_title || 'Check what {product} says while it is not open yet' : r.title
  let steps = soon ? r.soon_steps || 'Open {site}.\nCheck that everything not open yet is marked Soon and that every link works.\nNote here what is wrong and the right words.' : r.steps
  const posts = soon ? 0 : POST_TYPES.has(template) ? 1 : r.posts
  const links = soon && !r.soon_steps ? ['site'] : JSON.parse((soon ? r.soon_links : r.links) ?? '[]')
  if (posts) {
    // who is speaking comes before the closing "Note here" step
    const lines = steps.split('\n')
    const at = lines.at(-1).startsWith('Note here') ? lines.length - 1 : lines.length
    lines.splice(at, 0, posts === 2 ? BRAND_LINE : CONNECTION_LINE)
    if (links.length > at) links.splice(at, 0, null)
    steps = lines.join('\n')
  }
  return { template, title: fill(title, p).slice(0, 140), steps: fill(steps, p), posts, links: JSON.stringify(links), proof: soon ? (r.proof === 'shot' ? 'shot' : 'note') : r.proof }
}

/* ------------------------------------------------------------------- the tick --- */

const memberOf = (who) => (/^m:\d+$/.test(who) ? Number(who.slice(2)) : null)

/** Makes what is due now and is not there yet. -> { made } */
export function generate(db, now) {
  const owner = one(db, "select id from members where role = 'owner' and status = 'active' order by id limit 1")
  if (!owner) return { made: 0 }
  const today = laDay(now)
  const list = activeRoutines(db, today)
  const pick = rotation(list)
  const made = tx(db, () => {
    let n = 0
    const todays = all(db, 'select l.site, l.product from tasks t join listings l on l.id = t.listing_id where t.routine_day = ?', today)
    const sites = new Set(todays.map((x) => x.site))
    const prods = new Set(todays.map((x) => x.product))
    for (const r of list) {
      const per = periodOf(r, today, now)
      if (!per) continue
      for (let slot = 0; slot < r.copies; slot++) {
        const key = `${r.id}:${per.key}:${slot}`
        if (one(db, 'select 1 from tasks where routine_key = ?', key)) continue
        let l = null
        let p
        if (LISTING_TYPES.has(r.template)) {
          l = nextListing(db, now, r, sites, prods)
          if (!l) continue
          p = productById(l.product)
          sites.add(l.site)
          prods.add(l.product)
        } else if (isChainTemplate(r.template)) {
          if (!chainOpen(r.template)) continue
          p = productById(CHAIN_TEMPLATES[r.template].product)
        } else p = r.product === '*' ? pick(r, slot, per.n) : productById(r.product)
        if (!p) continue // the product left the registry: nothing is made for it, and the Routines page says so
        const t = taskFor(r, p)
        const site = l?.site ?? null
        const title = l ? `List ${p.name} on ${l.site_name || l.site}` : t.title
        const steps = l ? `${t.steps}${l.submit_url ? `\nSubmit here: ${l.submit_url}` : ''}` : t.steps
        const mid = memberOf(r.who)
        const person = mid ? one(db, "select id from members where id = ? and status = 'active'", mid) : null
        const id = Number(run(db, 'insert into tasks (template, title, product, site, details, assignee_id, created_by, created_at, due_at, listing_id, require_text, routine_id, routine_key, routine_day, period, close_at, minutes, for_roles, proof_need, posts, step_links) values (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
          t.template, title, p.id, site, steps, person?.id ?? null, owner.id, now, per.due, l?.id ?? null, POST_TYPES.has(t.template) ? CONNECTION : null, r.id, key, per.day, per.kind, per.close, r.minutes, mid ? 'owner,lead' : r.who, t.proof, t.posts, t.links).lastInsertRowid)
        if (l) run(db, "update listings set status = 'assigned', task_id = ? where id = ?", id, l.id)
        n++
      }
    }
    if (n) audit(db, now, null, 'routine.made', null, { day: today, tasks: n })
    return n
  })
  return { made }
}

/** Closes what nobody finished. -> number closed */
export function closeMissed(db, now) {
  return tx(db, () => {
    const today = laDay(now)
    let n = 0
    for (const t of all(db, "select t.id, t.assignee_id, t.close_at, t.listing_id, r.active, r.paused_until from tasks t join routines r on r.id = t.routine_id where t.status = 'open' and t.closed_at is null and (t.close_at <= ? or (t.period = 'day' and t.assignee_id is null and t.due_at <= ?))", now, now)) {
      if (t.assignee_id && startOfDay(addDays(laDay(t.close_at), 1)) > now) continue
      run(db, 'update tasks set closed_at = ?, closed_as = ? where id = ?', now, isOn(t, today) || t.assignee_id ? 'missed' : 'off', t.id)
      // nobody worked on the listing: the row goes back on the Listings page
      if (t.listing_id) run(db, "update listings set status = 'todo', task_id = null where id = ? and task_id = ? and status = 'assigned'", t.listing_id, t.id)
      n++
    }
    if (n) audit(db, now, null, 'routine.closed', null, { tasks: n })
    return n
  })
}

/** 8 AM Pacific: one short list per person through the Telegram outbox. Off until the owner switches it on. */
export function queueMorning(db, now) {
  if (getSettings(db).routine_reminders !== 1) return 0
  const today = laDay(now)
  if (now < pacificAt(today, '08:00') || now >= pacificAt(today, '11:00')) return 0
  let n = 0
  for (const m of all(db, "select * from members where status = 'active' and tg_user_id is not null and tg_alerts != 0")) {
    if (one(db, "select 1 from tg_outbox where member_id = ? and kind = 'today' and ref = ?", m.id, today)) continue
    const d = dayView(db, now, m)
    const mine = d.list.filter((t) => t.status === 'open' || t.status === 'rejected')
    if (!mine.length && !d.openToday) continue
    const text = [mine.length ? `Yours today:\n${mine.slice(0, 5).map((t) => t.title).join('\n')}${mine.length > 5 ? `\nand ${mine.length - 5} more` : ''}` : 'Nothing is yours yet today.', d.openToday ? `${plural(d.openToday, 'task')} open to take.` : ''].filter(Boolean).join('\n\n')
    if (queue(db, now, m.id, 'today', today, text, mine.length ? '/' : '/tasks/open')) n++
  }
  return n
}

/** Everything the clock does, in order. Safe to run as often as anyone likes. */
export function tick(db, now) {
  const closed = closeMissed(db, now)
  const { made } = generate(db, now)
  return { closed, made, queued: queueMorning(db, now) }
}

/* ---------------------------------------------------------------- what people see --- */

const SOON = { day: 0, week: 1, launch: 2 }
/** Today for one member: their tasks for today, what is left of their week, and what is open to take. */
export function dayView(db, now, actor) {
  const today = laDay(now)
  const start = startOfDay(today)
  const end = startOfDay(addDays(today, 1))
  const mine = listTasks(db, now, actor, { scope: 'mine' })
  const todo = (t) => t.status === 'open' || t.status === 'rejected'
  const isToday = (t) => (todo(t) ? t.routine?.day === today || (t.dueAt != null && t.dueAt < end) || t.status === 'rejected' : t.submittedAt >= start && t.submittedAt < end)
  const order = (a, b) => (todo(b) - todo(a)) || (a.dueAt ?? 9e15) - (b.dueAt ?? 9e15) || a.id - b.id
  const list = mine.filter(isToday).sort(order)
  const week = mine.filter((t) => !isToday(t) && todo(t) && (t.routine?.period === 'week' || t.routine?.period === 'launch')).sort(order)
  const open = listTasks(db, now, actor, { scope: 'open' })
  const left = list.filter(todo)
  return {
    day: today,
    list,
    week,
    done: list.length - left.length,
    total: list.length,
    minutesLeft: left.reduce((a, t) => a + (t.routine?.minutes ?? 0), 0),
    openToday: open.filter((t) => t.routine?.period === 'day').length,
    openWeek: open.filter((t) => t.routine?.period === 'week').length,
    openLaunch: open.filter((t) => t.routine?.period === 'launch').length,
    openAny: open.filter((t) => !t.routine).length, // no fixed day: articles for other sites and tasks a lead wrote
    // three to start with, so a person with nothing yet has a button and not an empty page
    suggest: left.length ? [] : open.filter((t) => t.routine).sort((a, b) => SOON[a.routine.period] - SOON[b.routine.period] || a.overdue - b.overdue || a.dueAt - b.dueAt).slice(0, 3),
    nextAt: end,
  }
}

/** Done and missed in one week, per day, product and person. A member sees their own; a lead and the owner everyone. */
export function weekStats(db, now, actor, week) {
  const w = weekByKey(week, now)
  const mgr = actor.role === 'owner' || actor.role === 'lead'
  const days = Array.from({ length: 7 }, (_, i) => addDays(w.monday, i))
  const rows = all(db, `select t.product, t.assignee_id, t.status, t.closed_as, t.routine_day, t.period, t.submitted_at, coalesce(nullif(m.name, ''), m.email) as name from tasks t left join members m on m.id = t.assignee_id where t.routine_id is not null and t.period != 'launch' and t.routine_day >= ? and t.routine_day <= ? and coalesce(t.closed_as, '') != 'off'${mgr ? '' : ' and t.assignee_id = ?'}`, days[0], days[6], ...(mgr ? [] : [actor.id]))
  const state = (r) => (r.closed_as === 'missed' ? 'missed' : r.status === 'submitted' || r.status === 'approved' ? 'done' : 'open')
  const group = (keyOf, make) => {
    const g = new Map()
    for (const r of rows) {
      const k = keyOf(r)
      const e = g.get(k) ?? g.set(k, { ...make(r), done: 0, missed: 0, open: 0 }).get(k)
      e[state(r)]++
    }
    return [...g.values()].sort((a, b) => b.done + b.missed - (a.done + a.missed) || b.open - a.open)
  }
  const count = (s) => rows.filter((r) => state(r) === s).length
  return {
    made: rows.length,
    done: count('done'),
    missed: count('missed'),
    open: count('open'),
    // a week's task lands on the day it was sent in; a missed one of the week on its Sunday
    daily: days.map((d) => ({
      day: d,
      done: rows.filter((r) => state(r) === 'done' && (r.period === 'week' ? laDay(r.submitted_at) : r.routine_day) === d).length,
      missed: rows.filter((r) => state(r) === 'missed' && (r.period === 'week' ? days[6] : r.routine_day) === d).length,
    })),
    products: group((r) => r.product, (r) => ({ product: r.product })),
    people: group((r) => r.assignee_id ?? 0, (r) => ({ id: r.assignee_id ?? null, name: r.name ? String(r.name).split('@')[0] : null })),
  }
}

/**
 * Work per product, for the owner: every product of the registry with its last 7 days, and a warning for one that had
 * none. A plan that is younger than 7 days warns nobody yet: it says when the first task comes.
 */
export function workPerProduct(db, now) {
  const today = laDay(now)
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6))
  const rows = all(db, "select product, created_at, status, closed_as, period from tasks where coalesce(closed_as, '') != 'off' and coalesce(period, '') != 'practice' and created_at >= ?", startOfDay(addDays(today, -60)))
  const began = one(db, 'select min(created_at) t from routines').t
  const young = began == null || laDay(began) > addDays(today, -6)
  const next = young ? coverage(db, now).covered : []
  return PRODUCTS.map((p) => {
    const mine = rows.filter((r) => (productById(r.product)?.id ?? r.product) === p.id)
    const week = mine.filter((r) => laDay(r.created_at) >= days[0])
    const last = mine.reduce((a, r) => Math.max(a, r.created_at), 0)
    const state = week.length ? 'ok' : !young || !next.includes(p.id) ? 'none' : 'soon'
    return {
      product: p.id, state, made: week.length, last: last ? laDay(last) : null,
      done: week.filter((r) => r.status === 'submitted' || r.status === 'approved').length,
      missed: week.filter((r) => r.closed_as === 'missed').length,
      days: days.map((d) => week.filter((r) => laDay(r.created_at) === d).length),
    }
  }).sort((a, b) => (a.state === 'ok') - (b.state === 'ok') || b.made - a.made)
}

/* -------------------------------------------------------------- the owner's page --- */

/** Which products get at least one task in the next `days` days with what is switched on, and which get none. */
export function coverage(db, now, days = 7) {
  const today = laDay(now)
  const seen = new Set()
  for (let i = 0; i < days; i++) {
    const day = addDays(today, i)
    const list = activeRoutines(db, day)
    const pick = rotation(list)
    const at = i === 0 ? now : startOfDay(day)
    for (const r of list) {
      if (LISTING_TYPES.has(r.template)) continue // which site comes next depends on what is still free
      const per = periodOf(r, day, at)
      if (!per) continue
      for (let s = 0; s < r.copies; s++) {
        const p = isChainTemplate(r.template) ? (chainOpen(r.template) ? productById(CHAIN_TEMPLATES[r.template].product) : null) : r.product === '*' ? pick(r, s, per.n) : productById(r.product)
        if (p) seen.add(p.id)
      }
    }
  }
  return { covered: PRODUCTS.filter((p) => seen.has(p.id)).map((p) => p.id), missing: PRODUCTS.filter((p) => !seen.has(p.id)).map((p) => p.id) }
}

function view(db, now, r) {
  const today = laDay(now)
  const mid = memberOf(r.who)
  const m = mid ? one(db, 'select name, email, status from members where id = ?', mid) : null
  const c = one(db, "select sum(status in ('submitted','approved')) as done, sum(coalesce(closed_as, '') = 'missed') as missed, sum(status in ('open','rejected') and closed_at is null) as open from tasks where routine_id = ? and routine_day >= ?", r.id, addDays(today, -7))
  const why = r.product !== '*' && !productById(r.product) ? 'This product is not in the registry any more, so no tasks are made.' : isChainTemplate(r.template) && !chainOpen(r.template) ? 'Not open on any chain yet, so no tasks are made.' : mid && m?.status !== 'active' ? 'This person left the team. Leads get the tasks.' : null
  return {
    id: r.id, title: r.title, steps: r.steps, soonTitle: r.soon_title, soonSteps: r.soon_steps, template: r.template, product: r.product === '*' ? '*' : (productById(r.product)?.id ?? r.product), who: r.who,
    person: m ? m.name || m.email : null, days: r.days, weekday: r.weekday, dueTime: r.due_time, copies: r.copies, minutes: r.minutes, proof: r.proof, posts: r.posts, strict: !!r.strict,
    active: !!r.active, pausedUntil: r.paused_until && today < r.paused_until ? r.paused_until : null, starter: !!r.key, why,
    last7: { done: Number(c.done ?? 0), missed: Number(c.missed ?? 0), open: Number(c.open ?? 0) },
  }
}
export function listRoutines(db, now, actor) {
  needOwner(actor)
  const rows = all(db, 'select * from routines where coalesce(key, \'\') != ? order by days = \'weekly\', case when days = \'weekly\' then weekday else 0 end, due_time, id', BACKLOG)
  const on = rows.filter((r) => isOn(r, laDay(now)))
  const sum = (weekly) => on.filter((r) => (r.days === 'weekly') === weekly).reduce((a, r) => ({ tasks: a.tasks + r.copies, minutes: a.minutes + r.copies * r.minutes }), { tasks: 0, minutes: 0 })
  return { routines: rows.map((r) => view(db, now, r)), daily: sum(false), weekly: sum(true), coverage: coverage(db, now), products: PRODUCTS.length, reminders: getSettings(db).routine_reminders === 1, today: laDay(now) }
}
const rawRoutine = (db, id) => one(db, 'select * from routines where id = ? and coalesce(key, \'\') != ?', Number(id), BACKLOG) ?? fail(404, 'not_found', 'No such routine.')

/** Saves a routine (new without an id). Every rule about what a task may ask is checked here. */
export function saveRoutine(db, now, actor, id, b) {
  needOwner(actor)
  const old = id == null ? null : rawRoutine(db, id)
  const text = (v, max, name, need = false) => {
    const s = String(v ?? '').replace(/\r\n/g, '\n').trim()
    if (need && !s) fail(400, 'missing', `${name} is needed.`)
    if (s.length > max) fail(400, 'too_long', `${name} is too long (${max} characters at most).`)
    return s
  }
  const int = (v, lo, hi, name) => {
    const n = Number(v)
    if (!Number.isInteger(n) || n < lo || n > hi) fail(400, 'bad_value', `${name} must be between ${lo} and ${hi}.`)
    return n
  }
  const title = text(b.title, 100, 'Title', true)
  const steps = text(b.steps, 1500, 'Steps', true)
  // the page does not show the "not open yet" words; what is not sent stays as it is
  const soonTitle = text(b.soonTitle ?? old?.soon_title, 100, 'Title while not open')
  const soonSteps = text(b.soonSteps ?? old?.soon_steps, 1500, 'Steps while not open')
  const bad = [...new Set([title, steps, soonTitle, soonSteps].flatMap(wordHits))]
  if (bad.length) fail(400, 'bad_words', `A task cannot ask for or say this: ${bad.slice(0, 3).join(', ')}.`)
  const template = TEMPLATES.includes(b.template) ? b.template : fail(400, 'bad_template', 'Pick a task type.')
  if (isChainTemplate(template) && !chainsFor(template).length) fail(400, 'not_open', 'That product is not live on a chain yet.')
  const product = b.product === '*' ? '*' : (productById(b.product)?.id ?? fail(400, 'bad_product', 'Pick a product from the list.'))
  const mid = memberOf(String(b.who ?? ''))
  let who
  if (mid) who = one(db, "select 1 from members where id = ? and status = 'active'", mid) ? `m:${mid}` : fail(400, 'bad_assignee', 'That person is not on the team.')
  else {
    const roles = WHO_ROLES.filter((x) => String(b.who ?? '').split(',').includes(x))
    if (!roles.length) fail(400, 'bad_who', 'Pick who can take it.')
    who = roles.join(',')
  }
  if (LISTING_TYPES.has(template)) {
    const roles = mid ? [one(db, 'select role from members where id = ?', mid).role] : who.split(',')
    if (roles.some((x) => !AREAS.listings.includes(x))) fail(400, 'bad_who', 'Ambassadors do not open Listings, so they cannot take a listing.')
  }
  const days = ['daily', 'weekdays', 'weekday', 'weekly'].includes(b.days) ? b.days : fail(400, 'bad_days', 'Pick the days.')
  const wd = int(b.weekday ?? 5, 1, 7, 'The day')
  const due = /^([01]\d|2[0-3]):[0-5]\d$/.test(String(b.dueTime ?? '')) ? b.dueTime : fail(400, 'bad_due', 'The due time must look like 17:00.')
  const copies = int(b.copies ?? 1, 1, 10, 'How many')
  const minutes = int(b.minutes ?? 15, 5, 240, 'Minutes')
  // a public post, a listing or an SEO page is proved by its link
  const proof = LISTING_TYPES.has(template) || POST_TYPES.has(template) || isChainTemplate(template) ? 'link' : ['link', 'shot', 'note'].includes(b.proof) ? b.proof : fail(400, 'bad_proof', 'Pick the proof.')
  const posts = LISTING_TYPES.has(template) || isChainTemplate(template) ? 0 : POST_TYPES.has(template) ? 1 : int(b.posts ?? 0, 0, 2, 'Posting')
  // a button stays with its step while the words of that step stay the same
  const keep = (text, was, links) => {
    const old = stepLines(was)
    const have = JSON.parse(links ?? '[]')
    return JSON.stringify(stepLines(text).map((x) => have[old.indexOf(x)] ?? null))
  }
  const links = [keep(steps, old?.steps, old?.links), keep(soonSteps, old?.soon_steps, old?.soon_links)]
  const vals = [title, steps, soonTitle, soonSteps, template, product, who, days, wd, due, copies, minutes, proof, posts, b.strict ? 1 : 0, now, actor.id]
  let rid = old?.id
  if (old) run(db, 'update routines set title = ?, steps = ?, soon_title = ?, soon_steps = ?, template = ?, product = ?, who = ?, days = ?, weekday = ?, due_time = ?, copies = ?, minutes = ?, proof = ?, posts = ?, strict = ?, updated_at = ?, updated_by = ? where id = ?', ...vals, old.id)
  else rid = Number(run(db, 'insert into routines (title, steps, soon_title, soon_steps, template, product, who, days, weekday, due_time, copies, minutes, proof, posts, strict, updated_at, updated_by, created_at) values (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', ...vals, now).lastInsertRowid)
  run(db, 'update routines set links = ?, soon_links = ? where id = ?', ...links, rid)
  audit(db, now, actor.id, old ? 'routine.edit' : 'routine.new', rid, { title })
  return view(db, now, rawRoutine(db, rid))
}
export function setRoutineOn(db, now, actor, id, on) {
  needOwner(actor)
  const r = rawRoutine(db, id)
  run(db, 'update routines set active = ?, paused_until = null, updated_at = ?, updated_by = ? where id = ?', on ? 1 : 0, now, actor.id, r.id)
  audit(db, now, actor.id, on ? 'routine.on' : 'routine.off', r.id, { title: r.title })
  return view(db, now, rawRoutine(db, id))
}
/** No new tasks for this many days after today (0 = go on now). It starts again by itself. */
export function pauseRoutine(db, now, actor, id, days) {
  needOwner(actor)
  const r = rawRoutine(db, id)
  const n = Number(days)
  if (!Number.isInteger(n) || n < 0 || n > 90) fail(400, 'bad_value', 'Pause for 1 to 90 days.')
  const until = n ? addDays(laDay(now), n + 1) : null
  run(db, 'update routines set paused_until = ?, updated_at = ?, updated_by = ? where id = ?', until, now, actor.id, r.id)
  audit(db, now, actor.id, n ? 'routine.pause' : 'routine.resume', r.id, { title: r.title, until })
  return view(db, now, rawRoutine(db, id))
}
/** "Make today's tasks now": the same tick, by hand. */
export function makeNow(db, now, actor) {
  needOwner(actor)
  const out = tick(db, now)
  audit(db, now, actor.id, 'routine.run', null, out)
  return out
}

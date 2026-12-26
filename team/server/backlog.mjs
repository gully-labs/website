// The launch backlog: one set of real work per product, made once, when the owner switches it on (owner 2026-12-22:
// "we have a lot of work to do"). Listings, docs checks, phone tests, a tutorial, page fixes and partner outreach. Each
// task has a deadline, a proof and a yes from the owner, and any member may take it. It never repeats. A task that is
// late stays open: the work is still needed. Same rules as routines (taskrules.mjs): nobody is asked for likes, follows,
// reposts or votes, and nothing here is paid by the post.
import { all, one, run, tx } from './db.mjs'
import { audit, needOwner } from './core.mjs'
import { nextListing, taskFor } from './routines.mjs'
import { PRODUCTS } from './products.mjs'
import { addDays, laDay, pacificAt } from './time.mjs'

export const KEY = 'launch-backlog'
const ALL = 'owner,lead,staff,seo,ambassador'
const LISTINGS = 3 // per product
const WAVE = 4 // products a week, so a small team is never handed everything for the same day

/** day = the deadline, counted from the start of the product's week. soon_ words are for a product not open yet; none = not made. */
export const WORK = Object.freeze([
  { id: 'phone', day: 3, minutes: 30, template: 'team_work', proof: 'shot', posts: 0, title: 'Test {product} on a phone, start to finish',
    steps: 'Open {site} on your phone, signed out.\nGo through every item in the menu once.\nDo the main thing the product is for, up to the last step before any money moves.\nNote here each problem with its page, worst first.\nAdd a screenshot of the worst one, or of the last screen if all of it worked.',
    soon_title: 'Test the {product} page on a phone', soon_steps: 'Open {site} on your phone.\nOpen every link once and check nothing sounds open that is marked Soon.\nNote here each problem with its page.\nAdd a screenshot.' },
  { id: 'docs', day: 5, minutes: 45, template: 'team_work', proof: 'note', posts: 0, title: 'Check the {product} docs from first page to last',
    steps: 'Open the docs of {product}. If it has none, use every page of {site}.\nTry each step as written. Check names, links and numbers against the live product.\nNote here every wrong line with its page and the right words.',
    soon_title: 'Check every page of {product} says Soon where it should', soon_steps: 'Read every page of {site} and its docs.\nCheck names and links, and that nothing sounds open that is not.\nNote here every wrong line with its page and the right words.' },
  { id: 'listing', copies: LISTINGS, day: 6, minutes: 20, template: 'listing', proof: 'link', posts: 0, title: '',
    steps: 'Open the listing kit and copy each field as it is.\nUse your own account on the site. One account, in your own name.\nPaste the link of the listing when it is in.' },
  { id: 'seo', day: 6, minutes: 45, template: 'seo_fix', proof: 'link', posts: 0, title: 'Fix the title, description and share picture of the {product} pages',
    steps: 'Open the main pages of {site} and look at the title, description and share picture of each.\nWrite the right words for each one that is missing, cut off or says something old.\nPut them in one shared document, one line per page, and send its link.' },
  { id: 'tutorial', day: 7, minutes: 60, template: 'team_work', proof: 'link', posts: 0, title: 'Write one step by step tutorial for {product}',
    steps: 'Pick the one thing most new people come to {product} for.\nDo it yourself and take a real screenshot of each step.\nWrite it so a person who never used it can follow. No sample numbers.\nSend the link of the draft. It goes out after the owner says yes.' },
  { id: 'partners', day: 7, minutes: 60, template: 'team_work', proof: 'note', posts: 1, title: 'Write to five partners who could use {product}',
    steps: 'Find five teams with a real reason to use {product}, and write down that reason.\nWrite to each one by hand, one at a time, about their own project.\nStop at one message each unless they answer.\nNote here who you wrote to, why, and what they said.' },
])

const row = (db) => one(db, 'select * from routines where key = ?', KEY)
/** What switching on would make: { product, work, copies, due } for every product. */
export function planBacklog(now) {
  const today = laDay(now)
  const out = []
  PRODUCTS.forEach((p, i) => {
    const open = p.status === 'live' || p.status === 'renaming'
    for (const w of WORK) {
      if (!open && !w.soon_title) continue
      for (let s = 0; s < (w.copies ?? 1); s++) out.push({ product: p, work: w, slot: s, key: `launch:${p.id}:${w.id}:${s}`, due: pacificAt(addDays(today, Math.floor(i / WAVE) * 7 + w.day), '17:00') })
    }
  })
  return out
}

/**
 * On: makes what is not made yet and opens again what was put away, with fresh deadlines. Off: puts away what nobody has
 * taken; a task somebody has stays theirs. Pressing twice changes nothing.
 */
export function setBacklog(db, now, actor, on) {
  needOwner(actor)
  const out = tx(db, () => {
    run(db, "insert or ignore into routines (key, title, steps, who, days, active, created_at, updated_at) values (?, 'Launch backlog', '', ?, 'weekly', 0, ?, ?)", KEY, ALL, now, now)
    const r = row(db)
    let n = 0
    if (!on) {
      for (const t of all(db, "select id, listing_id from tasks where routine_id = ? and assignee_id is null and status = 'open' and closed_at is null", r.id)) {
        run(db, "update tasks set closed_at = ?, closed_as = 'off' where id = ?", now, t.id)
        if (t.listing_id) run(db, "update listings set status = 'todo', task_id = null where id = ? and task_id = ? and status = 'assigned'", t.listing_id, t.id)
        n++
      }
    } else if (!r.active) {
      const today = laDay(now)
      for (const x of planBacklog(now)) {
        const { product: p, work: w } = x
        const was = one(db, 'select id, closed_as, template from tasks where routine_key = ?', x.key)
        if (was && was.closed_as !== 'off') continue
        // the row a put-away listing task had may be somebody else's by now: it gets the best free one of today
        const l = w.template === 'listing' ? nextListing(db, now, { product: p.id }, new Set(), new Set()) : null
        if (w.template === 'listing' && !l) continue
        const t = taskFor(w, p)
        const title = l ? `List ${p.name} on ${l.site_name || l.site}` : t.title
        const steps = l?.submit_url ? `${t.steps}\nSubmit here: ${l.submit_url}` : t.steps
        let id = was?.id
        if (was) run(db, 'update tasks set closed_at = null, closed_as = null, title = ?, details = ?, template = ?, proof_need = ?, posts = ?, site = ?, listing_id = ?, due_at = ?, routine_day = ? where id = ?', title, steps, t.template, t.proof, t.posts, l?.site ?? null, l?.id ?? null, x.due, today, id)
        else id = Number(run(db, "insert into tasks (template, title, product, site, details, created_by, created_at, due_at, listing_id, routine_id, routine_key, routine_day, period, minutes, for_roles, proof_need, posts) values (?,?,?,?,?,?,?,?,?,?,?,?,'launch',?,?,?,?)",
          t.template, title, p.id, l?.site ?? null, steps, actor.id, now, x.due, l?.id ?? null, r.id, x.key, today, w.minutes, ALL, t.proof, t.posts).lastInsertRowid)
        if (l) run(db, "update listings set status = 'assigned', task_id = ? where id = ?", id, l.id)
        n++
      }
    }
    run(db, 'update routines set active = ?, updated_at = ?, updated_by = ? where id = ?', on ? 1 : 0, now, actor.id, r.id)
    audit(db, now, actor.id, on ? 'backlog.on' : 'backlog.off', r.id, { tasks: n })
    return n
  })
  return { ...backlogView(db, now), changed: out }
}

/** For the owner's page: on or off, how far each product is, and how many wait for the owner's yes. */
export function backlogView(db, now) {
  const r = row(db)
  const rows = r ? all(db, "select product, status, assignee_id, due_at from tasks where routine_id = ? and closed_at is null", r.id) : []
  const plan = planBacklog(now)
  const count = (l, f) => l.filter(f).length
  return {
    on: !!r?.active,
    plan: { tasks: plan.length, minutes: plan.reduce((a, x) => a + x.work.minutes, 0), weeks: Math.ceil(PRODUCTS.length / WAVE) },
    total: rows.length,
    done: count(rows, (t) => t.status === 'approved'),
    review: count(rows, (t) => t.status === 'submitted'),
    taken: count(rows, (t) => t.assignee_id && t.status !== 'approved' && t.status !== 'submitted'),
    late: count(rows, (t) => t.due_at < now && (t.status === 'open' || t.status === 'rejected')),
    products: PRODUCTS.map((p) => { const l = rows.filter((t) => t.product === p.id); return { product: p.id, total: l.length, done: count(l, (t) => t.status === 'approved') } }).filter((x) => x.total),
  }
}

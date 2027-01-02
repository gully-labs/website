// Articles on other sites (owner 2026-12-30): every article of our own blogs becomes one task, with one row per writing
// site the product has an account on, steps to tick, and a check of the published post.
// - Articles come from each blog's own feed and its sitemap; the blog and the accounts come from the registry. Nothing
//   is typed here. A blog that cannot be read says so.
// - Our own page is first: a task opens two days after the article was published there.
// - A row is done only when the post itself was read: our title, a link to our article and, where the site has a field for
//   it, the original address. What a site does not let us read, a lead opens and confirms; the page says "by hand".
// - Nobody gets a password: people write as invited members. Until the owner says the team is invited, a row is his.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { packProblems, PICTURES, sha256, siteText } from './articlepack.mjs'
import { audit, canOpen, DAY, fail, httpUrl } from './core.mjs'
import { all, one, run, tx } from './db.mjs'
import { noCode, noTags, tagsOf } from './html.mjs'
import { regOf, safeFetch } from './listings.mjs'
import { planFor } from './pay.mjs'
import { callName } from './telegram.mjs'
import { PRODUCTS, productById } from './products.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
export const CATALOG = JSON.parse(fs.readFileSync(path.join(here, '../data/article-sites.json'), 'utf8'))
export const SITES = CATALOG.sites
export const WAIT = 2 * DAY
const HOUR = 3_600_000
const WHO = 'owner,lead,staff,seo'
const siteById = (id) => SITES.find((s) => s.id === id) ?? fail(404, 'not_found', 'No such site.')

/* ------------------------------------------------------------------ reading */
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }
const unent = (s) => s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(Math.min(0x10ffff, Number(e[1] === 'x' || e[1] === 'X' ? `0x${e.slice(2)}` : e.slice(1)) || 32)) : ENT[e.toLowerCase()] ?? m))
const field = (x, name) => {
  const a = x.search(new RegExp(`<${name}(\\s[^>]*)?>`, 'i'))
  if (a < 0) return ''
  const from = x.indexOf('>', a) + 1
  const to = x.indexOf(`</${name}>`, from)
  if (to < 0) return ''
  const v = x.slice(from, to).trim()
  return v.startsWith('<![CDATA[') ? v.slice(9, v.lastIndexOf(']]>')).trim() : unent(v).trim()
}
const attr = (tag, name) => unent(new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`, 'i').exec(tag)?.[1] ?? '')
/** RSS and Atom, the parts we use: title, address, summary, tags, date, and the sha256 of the content as the feed gives it. */
export function readFeed(xml) {
  const atom = /<feed[\s>]/i.test(xml.slice(0, 2000))
  const open = atom ? '<entry' : '<item'
  const out = []
  for (const part of xml.split(new RegExp(`${open}[\\s>]`, 'i')).slice(1)) {
    const link = atom ? attr(tagsOf(part, 'link').find((t) => /alternate/i.test(t)) ?? tagsOf(part, 'link')[0] ?? '', 'href') : field(part, 'link')
    const body = field(part, atom ? 'content' : 'content:encoded')
    const tags = atom ? tagsOf(part, 'category').map((t) => attr(t, 'term')) : part.split(/<category[^>]*>/i).slice(1).map((c) => c.split('</category>')[0].replace(/^<!\[CDATA\[|\]\]>$/g, ''))
    out.push({ url: link, title: field(part, 'title'), summary: field(part, atom ? 'summary' : 'description'), tags: tags.map((t) => unent(t).trim()).filter(Boolean).slice(0, 8), at: Date.parse(field(part, atom ? 'published' : 'pubDate')), sha: body ? sha256(body) : null })
  }
  return out.filter((e) => e.url && e.title && Number.isFinite(e.at))
}
/** The same address however it is written: no query, no hash, no last slash, no www. */
export const plainUrl = (v) => {
  try {
    const u = new URL(v)
    return `${u.hostname.replace(/^www\./, '')}${u.pathname.replace(/\/+$/, '')}`.toLowerCase()
  } catch {
    return ''
  }
}
const words = (s) => String(s ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const metaOf = (html, name) => attr(tagsOf(html, 'meta').find((t) => new RegExp(`(name|property)=["']${name}["']`, 'i').test(t)) ?? '', 'content')
const canonical = (html) => attr(tagsOf(html, 'link').find((t) => /rel=["']canonical["']/i.test(t)) ?? '', 'href')

async function text(url, opt, accept = 'text/html') {
  const r = await safeFetch(url, { ...opt, accept })
  if (r.status !== 200) throw new Error(`answered ${r.status}`)
  return { body: r.body.toString('utf8'), url: r.url, type: r.type }
}
/** The blog of a product: the registry's own link, else /blog/ on its site. Null when it has no feed. */
async function feedOf(p, opt) {
  const r = regOf(p) ?? {}
  const home = r.links?.blog ?? (r.site ? new URL('/blog/', r.site).href : null)
  if (!home) return null
  const page = await text(home, opt).catch((e) => {
    // the registry names no blog and the usual place has none: that is "no blog", not a failed reading
    if (!r.links?.blog && /answered 40[34]|answered 410/.test(e.message)) return null
    throw e
  })
  if (!page) return null
  const link = tagsOf(page.body, 'link').find((t) => /application\/(rss|atom)\+xml/i.test(t))
  if (!link) return null
  const feed = new URL(attr(link, 'href'), page.url)
  const base = new URL(r.site ?? p.url).hostname.replace(/^www\./, '')
  // a test host's feed is not the product's blog
  return feed.hostname === base || (feed.hostname.endsWith(`.${base}`) && !/^(testnet|dev|demo|staging)\./.test(feed.hostname)) ? { home: page.url, feed: feed.href } : null
}

/**
 * Reads every blog. New articles are added, changed ones updated; one that left the feed stays (feeds list only the newest).
 * Older ones come from the blog's sitemap of posts, a few each time.
 */
const leftOut = (url) => CATALOG.leaveOut.some((x) => new URL(url).pathname.includes(x.path))
export async function readBlogs(db, now, opt = {}) {
  for (const p of PRODUCTS.filter((x) => x.status === 'live' || x.status === 'launching')) {
    let f = null
    let why = null
    let n = 0
    try {
      f = await feedOf(p, opt)
      if (!f) why = 'no blog'
      else {
        const host = new URL(f.home).hostname
        for (const e of readFeed((await text(f.feed, opt, 'application/rss+xml, application/atom+xml')).body)) {
          if (new URL(e.url, f.home).hostname !== host || leftOut(new URL(e.url, f.home).href)) continue
          save(db, now, p.id, { ...e, url: new URL(e.url, f.home).href })
          n++
        }
        await older(db, now, p, f, opt).catch(() => {}) // the feed is the source; the sitemap only adds what it left out
      }
    } catch (e) {
      why = String(e.message).slice(0, 120)
    }
    const ok = f && !why
    run(db, 'insert into article_feeds (product, home, read_at, ok_at, why) values (?,?,?,?,?) on conflict(product) do update set home = coalesce(excluded.home, home), read_at = excluded.read_at, ok_at = coalesce(excluded.ok_at, ok_at), why = excluded.why', p.id, f?.home ?? null, now, ok ? now : null, why)
  }
}
function save(db, now, product, e) {
  run(
    db,
    `insert into articles (product, url, title, summary, tags, published_at, sha, first_seen, read_at) values (?,?,?,?,?,?,?,?,?)
     on conflict(url) do update set title = excluded.title, summary = excluded.summary, tags = excluded.tags, sha = coalesce(excluded.sha, sha), read_at = excluded.read_at`,
    product, e.url, e.title.slice(0, 300), String(e.summary ?? '').slice(0, 600), JSON.stringify(e.tags ?? []), e.at, e.sha ?? null, now, now
  )
}
async function older(db, now, p, f, opt) {
  const map = await text(new URL('/sitemap.xml', f.home).href, opt, 'application/xml')
  const posts = [...map.body.matchAll(/<loc>\s*([^<\s]+)/g)].map((m) => unent(m[1])).find((u) => /posts/.test(u) && new URL(u).hostname === new URL(f.home).hostname)
  if (!posts) return
  const urls = [...(await text(posts, opt, 'application/xml')).body.matchAll(/<loc>\s*([^<\s]+)/g)].map((m) => unent(m[1])).filter((u) => new URL(u).hostname === new URL(f.home).hostname)
  const fresh = urls.filter((u) => !leftOut(u) && !one(db, 'select 1 from articles where url = ?', u)).slice(0, 8)
  for (const u of fresh) {
    const { body } = await text(u, opt)
    const at = Date.parse(metaOf(body, 'article:published_time'))
    if (!Number.isFinite(at)) continue
    save(db, now, p.id, { url: u, title: metaOf(body, 'og:title') || field(body, 'title'), summary: metaOf(body, 'og:description'), tags: tagsOf(body, 'meta').filter((t) => /article:tag/i.test(t)).map((t) => attr(t, 'content')).slice(0, 8), at })
  }
}

/* ------------------------------------------------------------------- the state */
const slugOf = (a) => new URL(a.url).pathname.split('/').filter(Boolean).at(-1) ?? ''
const MARKDIR = path.join(here, '../data/site-marks')
/** The official mark of a writing site: the file for this theme, else the one that works on both; null = not in our folder. */
export function siteMarkFile(id, theme) {
  const f = [`${id}-${theme === 'light' ? 'light' : 'dark'}`, id].flatMap((n) => [`${n}.svg`, `${n}.png`, `${n}.ico`]).find((n) => fs.existsSync(path.join(MARKDIR, n)))
  return f ? { file: f, dir: MARKDIR } : null
}
const linkOf = (product, s) => regOf(productById(product))?.links?.[s.link] ?? null
/** The product's accounts, one per site: the registry's link (null = not made yet) and whether the team is invited. */
export function accounts(db, product) {
  return SITES.map((s) => {
    const t = one(db, 'select * from article_accounts where product = ? and site = ?', product, s.id)
    return { site: s.id, url: linkOf(product, s), team: !!t?.team_ok, since: t?.at ?? null }
  })
}
/** The pack of an article: { state: 'ready' | 'none' | 'changed' | 'refused', pack, files, why }. */
export function packOf(library, a) {
  const e = library.article(a.product, slugOf(a))
  if (!e || plainUrl(e.pack?.url) !== plainUrl(a.url)) return { state: 'none', why: [], needs: 'both' }
  const why = packProblems(e.pack, { sites: SITES, files: e.files })
  const r = e.pack?.reviews
  if (why.length) return { state: 'refused', why, needs: !e.files['still.png'] ? 'banner' : r?.words?.ok !== true || r?.picture?.ok !== true ? 'review' : 'fix' }
  if (a.sha && e.pack.sourceSha256 !== a.sha) return { state: 'changed', why: ['the article changed after the texts were written'], needs: 'text' }
  return { state: 'ready', why: [], pack: e.pack, files: e.files }
}
const postsOf = (db, a) => all(db, 'select ap.*, m.name as by_name from article_posts ap left join members m on m.id = ap.by_id where article_id = ?', a.id)
const DONE = new Set(['live', 'hand'])

function stateOf(db, now, library, a) {
  const acc = accounts(db, a.product)
  const mine = acc.filter((x) => x.url)
  const posts = postsOf(db, a)
  const pack = packOf(library, a)
  const usable = mine.filter((x) => pack.state !== 'ready' || pack.pack.texts[x.site])
  // rows of a site this article no longer goes to count for nothing
  const counting = posts.filter((x) => usable.some((y) => y.site === x.site))
  const done = posts.filter((x) => DONE.has(x.state) && mine.some((y) => y.site === x.site)).length
  const task = one(db, 'select t.*, m.name as assignee_name from tasks t left join members m on m.id = t.assignee_id where t.article_id = ?', a.id)
  const opens = a.published_at + WAIT
  const state = !mine.length ? 'noaccount' : task?.status === 'approved' ? (counting.some((x) => !DONE.has(x.state)) ? 'repair' : 'done') : task?.status === 'submitted' ? 'sent' : opens > now ? 'waits' : pack.state !== 'ready' ? 'notready' : task?.assignee_id ? 'taken' : 'open'
  return { acc, mine, usable, posts, pack, done, task, opens, state }
}
const base = (a, s) => ({
  id: a.id, product: a.product, title: a.title, summary: a.summary, url: a.url, publishedAt: a.published_at, state: s.state, opensAt: s.opens, done: s.done, of: s.usable.length,
  sites: s.acc.map((x) => ({ id: x.site, has: !!x.url, state: s.posts.find((y) => y.site === x.site)?.state ?? null })),
  taskId: s.task?.id ?? null, assigneeId: s.task?.assignee_id ?? null, assignee: s.task?.assignee_name ?? null,
  needs: s.state === 'notready' ? s.pack.needs : null,
  picture: s.pack.files ? s.pack.files['still.png'].file : null,
})
const publicSite = (s) => ({ id: s.id, name: s.name, domain: s.domain, original: !!s.original, team: s.team, make: s.make, help: s.help, unsure: s.unsure ?? null })

export function list(db, now, me, library) {
  if (!canOpen(me, 'articles')) fail(403, 'forbidden', 'Your role does not open this page.')
  const rows = all(db, 'select * from articles order by published_at desc').map((a) => base(a, stateOf(db, now, library, a)))
  const products = [...new Set(rows.map((r) => r.product))]
  return {
    now, articles: rows, sites: SITES.map(publicSite), catalogRead: CATALOG.read,
    accounts: Object.fromEntries(products.map((p) => [p, accounts(db, p)])),
    blogs: all(db, "select product, home, read_at as readAt, ok_at as okAt, why from article_feeds where coalesce(why, '') != 'no blog'").map((b) => ({ ...b, count: rows.filter((r) => r.product === b.product).length })),
  }
}
const canWrite = (me, x, s) => me.role === 'owner' || (x.team && s.task?.assignee_id === me.id)
/** Who did what on this article, newest first: names only, never an address. */
function activity(db, a, task) {
  const rows = all(db, "select ts, actor_id, action, detail from audit where (action in ('article.link', 'article.confirm') and target = ?) or (action in ('task.assign', 'task.submit', 'task.approve', 'task.reject') and target = ?) order by id desc limit 6", String(a.id), String(task?.id ?? 0))
  const name = (id) => { const m = one(db, 'select id, name, email from members where id = ?', id); return m ? callName(m) : 'A teammate' }
  return rows.map((r) => {
    const d = JSON.parse(r.detail ?? '{}') ?? {}
    return { at: r.ts, who: name(r.actor_id), what: r.action, site: d.site ?? null, ok: d.ok ?? null, to: r.action === 'task.assign' && d.to && d.to !== r.actor_id ? name(d.to) : null, off: r.action === 'task.assign' && !d.to }
  })
}
export function view(db, now, me, library, id) {
  if (!canOpen(me, 'articles')) fail(403, 'forbidden', 'Your role does not open this page.')
  const a = one(db, 'select * from articles where id = ?', Number(id)) ?? fail(404, 'not_found', 'No such article.')
  const s = stateOf(db, now, library, a)
  const f = s.pack.files ?? {}
  const open = s.state !== 'waits' && s.pack.state === 'ready' && s.state !== 'done'
  const pic = (k) => (k && f[PICTURES[k]] ? { name: PICTURES[k], ...f[PICTURES[k]] } : null)
  return {
    ...base(a, s),
    video: f['banner.mp4']?.file ?? null,
    // a repair can wait for the person who posts, or for a lead who opens the new address
    waitsLead: s.state === 'repair' && !s.posts.some((x) => x.state === 'wrong' && s.usable.some((y) => y.site === x.site)),
    downloads: open || s.state === 'done' ? ['still', 'mp4', 'gif'].map(pic).filter(Boolean) : [],
    next: s.state === 'done' || s.state === 'sent' ? null : s.usable.filter((x) => !s.posts.some((y) => y.site === x.site && y.state !== 'wrong')).map((x) => ({ site: x.site, from: s.opens }))[0] ?? null,
    log: activity(db, a, s.task),
    packState: s.pack.state,
    packWhy: me.role === 'owner' || me.role === 'lead' ? s.pack.why : [],
    canTake: s.state === 'open' && !!s.task && (me.role === 'owner' || s.mine.some((x) => x.team)),
    ownerOnly: s.mine.length > 0 && !s.mine.some((x) => x.team),
    unpaid: planFor(db, me).amountType === 'per_task', // said to the people who are paid per task: this one is not
    canConfirm: me.role === 'owner' || me.role === 'lead',
    taskStatus: s.task?.status ?? null,
    rejectReason: s.task?.reject_reason ?? null,
    rows: s.acc.map((x) => {
      const site = siteById(x.site)
      const post = s.posts.find((y) => y.site === x.site)
      const t = s.pack.pack?.texts[x.site]
      const still = f['still.png'] ? pic(site.image.file.startsWith('still') ? site.image.file : null) ?? pic('still') : null
      return {
        site: x.site, account: x.url, team: x.team, mayWrite: !!x.url && canWrite(me, x, s) && ((open && s.state !== 'sent' && !!t) || (s.state === 'repair' && !!post)),
        steps: site.steps, open: site.open,
        ticks: all(db, 'select step from article_ticks where article_id = ? and site = ? and member_id = ? order by step', a.id, x.site, me.id).map((r) => r.step),
        copy: open && x.url && t ? siteText(site, t, a) : null,
        pictures: open && x.url && t ? [...new Map([still, site.image.still || site.image.video === false ? null : pic('mp4'), site.image.still ? null : pic('gif')].filter(Boolean).map((q) => [q.name, q])).values()] : [],
        post: post ? { url: post.live_url, state: post.state, note: post.note, at: post.checked_at, by: post.by_name, checks: JSON.parse(post.checks ?? '{}') } : null,
      }
    }),
  }
}

/* --------------------------------------------------------------- the lifecycle */
/** One task per article, from the moment there is something to do; and one setup task per product with accounts missing. */
export function sweep(db, now, library) {
  const owner = one(db, "select id from members where role = 'owner' order by id limit 1")
  if (!owner) return
  for (const a of all(db, 'select * from articles')) {
    const s = stateOf(db, now, library, a)
    const team = s.mine.some((x) => x.team)
    if (s.task) {
      if (s.task.status === 'open' && s.task.assignee_id == null && s.task.for_roles !== (team ? WHO : 'owner')) run(db, 'update tasks set for_roles = ? where id = ?', team ? WHO : 'owner', s.task.id)
      markOff(db, a, s)
      // the last row was right while the pack was being renewed: the task goes to review now
      if (s.task.status === 'open' && s.task.assignee_id != null) finish(db, now, { id: s.task.assignee_id }, library, a)
      continue
    }
    if (s.state !== 'open' || !s.usable.length) continue
    // an article from long ago has no date to miss
    const due = now - a.published_at < 7 * DAY ? a.published_at + WAIT + DAY : null
    run(db, 'insert into tasks (template, title, product, details, created_by, created_at, due_at, for_roles, article_id) values (?,?,?,?,?,?,?,?,?)', 'article', `Publish again: ${a.title}`.slice(0, 200), a.product, `Our article goes on ${s.usable.length === 1 ? '1 site' : `${s.usable.length} sites`}, each with a link back.`, owner.id, now, due, team ? WHO : 'owner', a.id)
  }
  for (const { product } of all(db, 'select distinct product from articles')) {
    // one site at a time, in the order of the catalog (Medium first)
    const missing = accounts(db, product).filter((x) => !x.url).map((x) => siteById(x.site))
    const t = one(db, "select * from tasks where template = 'article_accounts' and product = ?", product)
    const name = productById(product)?.name ?? product
    const [next, ...later] = missing
    const details = next ? [`Next: ${next.name}, ${next.make.url}`, ...[...next.make.steps, 'Send the address of the account for the Gully registry. The row opens after the next release.'].map((s, i) => `${i + 1}. ${s}`), later.length ? `After that: ${later.map((s) => s.name).join(', ')}.` : ''].filter(Boolean).join('\n') : 'Every account is in the registry.'
    if (missing.length && !t) run(db, 'insert into tasks (template, title, product, details, created_by, created_at, for_roles, assignee_id) values (?,?,?,?,?,?,?,?)', 'article_accounts', `Make the writing accounts for ${name}`, product, details, owner.id, now, 'owner', owner.id)
    else if (t && t.details !== details) run(db, 'update tasks set details = ? where id = ?', details, t.id)
    if (t && !missing.length && t.status !== 'approved') run(db, "update tasks set status = 'approved', decided_by = ?, decided_at = ? where id = ?", owner.id, now, t.id)
    if (t && missing.length && t.status === 'approved') run(db, "update tasks set status = 'open', decided_by = null, decided_at = null where id = ?", t.id)
  }
}

function rowFor(db, now, me, library, id, site, { write = true } = {}) {
  if (!canOpen(me, 'articles')) fail(403, 'forbidden', 'Your role does not open this page.')
  const a = one(db, 'select * from articles where id = ?', Number(id)) ?? fail(404, 'not_found', 'No such article.')
  const s = stateOf(db, now, library, a)
  const site1 = siteById(site)
  const x = s.mine.find((y) => y.site === site1.id) ?? fail(409, 'no_account', `${productById(a.product)?.name ?? a.product} has no ${site1.name} account yet.`)
  if (s.opens > now) fail(409, 'too_early', 'Our own page goes first. This opens two days after the article was published.')
  if (s.state === 'done') fail(400, 'closed', 'This article is finished.')
  if (write && s.task?.status === 'submitted') fail(409, 'in_review', 'This article is in review. It can be changed once it is sent back.')
  // a post that is already out can be repaired while the text is being renewed; a new one needs its reviews
  if (write && s.pack.state !== 'ready' && !(s.state === 'repair' && s.posts.some((y) => y.site === site1.id))) fail(409, 'not_ready', 'The text and the banner of this article have to pass their reviews first.')
  if (write && !canWrite(me, x, s)) fail(403, 'not_yours', x.team ? 'Take the task first.' : `The owner posts on ${site1.name}: the team is not invited there yet.`)
  return { a, s, site: site1, x }
}
export function tick(db, now, me, library, id, { site, step, on }) {
  const r = rowFor(db, now, me, library, id, site)
  if (!Number.isInteger(step) || step < 0 || step >= r.site.steps.length) fail(400, 'bad_value', 'No such step.')
  if (on === true) run(db, 'insert or ignore into article_ticks (article_id, site, member_id, step, at) values (?,?,?,?,?)', r.a.id, r.site.id, me.id, step, now)
  else run(db, 'delete from article_ticks where article_id = ? and site = ? and member_id = ? and step = ?', r.a.id, r.site.id, me.id, step)
  return view(db, now, me, library, r.a.id)
}

/** Every http address a link leads to, also when the site wraps it in its own redirect. */
const leadsTo = (html) =>
  tagsOf(html, 'a').flatMap((t) => {
    const h = attr(t, 'href')
    const out = [h]
    try {
      for (const v of new URL(h).searchParams.values()) if (/^https?:/i.test(v)) out.push(v)
    } catch {
      /* a link inside the page */
    }
    return out
  })
/** Whose post is it? true = on the account of the registry, false = on somebody else's, null = the address does not tell. */
export function onAccount(url, site, account) {
  const [u, a] = [new URL(url), new URL(account)]
  const host = (x) => x.hostname.replace(/^www\./, '')
  const seg = (x) => x.pathname.split('/').filter(Boolean)[0]?.replace(/^@/, '').toLowerCase() ?? ''
  const sub = (x, d) => (host(x).endsWith(`.${d}`) ? host(x).slice(0, -d.length - 1) : '')
  if (site.id === 'devto') return seg(u) === seg(a)
  if (site.id === 'substack') return host(u) === host(a)
  if (site.id === 'tumblr') return (sub(u, 'tumblr.com') || seg(u)) === (sub(a, 'tumblr.com') || seg(a))
  // a publication, a team blog or an article of a Page has an address of its own: a lead looks
  return host(u) === host(a) && seg(u) === seg(a) ? true : null
}
/** The address of a post, not of the account or the site itself. */
export function isPost(url, site) {
  const u = new URL(url)
  const seg = u.pathname.split('/').filter(Boolean)
  if (site.id === 'tumblr') return seg.some((x) => /^\d+$/.test(x))
  if (site.id === 'substack') return seg.includes('p') && seg.length > 1
  return seg.length >= (site.hosts.includes(u.hostname.replace(/^www\./, '')) ? 2 : 1)
}
/** Reads the published post. -> { state: 'live' | 'wrong' | 'unread', checks: { title, link, original }, note } */
export async function readPost(url, site, article, titles, opt = {}) {
  const want = plainUrl(article.url)
  const has = (html) => ({ title: titles.some((t) => words(unent(noTags(html))).includes(words(t))), link: leadsTo(html).some((h) => plainUrl(h) === want) })
  const ours = `Our account is ${article.account ?? 'not in the registry'}.`
  // somebody else's account is wrong whatever the site answers, also when it answers nothing
  if (article.account && onAccount(url, site, article.account) === false) return { state: 'wrong', checks: { account: false }, note: `Not right yet: it is not on our account ${article.account}.` }
  let r
  try {
    r = await safeFetch(url, opt)
  } catch (e) {
    return { state: 'unread', checks: {}, note: `The post could not be opened: ${e.message}. ${ours} A lead opens the post and confirms.` }
  }
  if (!site.hosts.some((h) => new URL(r.url).hostname === h || new URL(r.url).hostname.endsWith(`.${h}`))) return { state: 'wrong', checks: {}, note: `The address leads away from ${site.name}.` }
  if ([401, 403, 429, 999].includes(r.status) || r.status >= 500) {
    const viaFeed = site.id === 'medium' ? await mediumFeed(url, opt) : null
    const checks = viaFeed ? has(viaFeed) : {}
    return { state: 'unread', checks, note: `${site.name} blocks our automatic check.${viaFeed ? ' Its feed was read instead.' : ''} ${ours} A lead opens the post and confirms.` }
  }
  if (r.status !== 200) return { state: 'wrong', checks: {}, note: `The address answered ${r.status}.` }
  if (!isPost(r.url, site)) return { state: 'wrong', checks: {}, note: 'The address leads to a front page, not to the post.' }
  const mine = article.account ? onAccount(r.url, site, article.account) : null
  const html = noCode(r.body.toString('utf8'))
  const checks = { ...has(html), ...(site.original ? { original: plainUrl(canonical(html)) === want } : {}) }
  const bad = [checks.title ? null : 'our title is not on the page', checks.link ? null : 'there is no link to our article', checks.original === false ? 'the original address is not ours' : null, mine === false ? `it is not on our account ${article.account}` : null].filter(Boolean)
  if (!bad.length && mine === null) return { state: 'unread', checks, note: `The address does not show whose post it is. ${ours} A lead opens the post and confirms.` }
  return { state: bad.length ? 'wrong' : 'live', checks: { ...checks, account: mine }, note: bad.length ? `Not right yet: ${bad.join(', ')}.` : null }
}
/** Medium closes its pages to us and leaves its feeds open: the entry of this post, or null. */
async function mediumFeed(url, opt) {
  try {
    const u = new URL(url)
    const who = u.pathname.split('/').filter(Boolean)[0]
    if (!who || u.hostname.replace(/^www\./, '') !== 'medium.com') return null
    const { body } = await text(`https://medium.com/feed/${encodeURIComponent(who).replace('%40', '@')}`, opt, 'application/rss+xml')
    const part = body.split(/<item>/i).slice(1).find((i) => plainUrl(field(i, 'link')) === plainUrl(url))
    return part ? `<h1>${field(part, 'title')}</h1>${field(part, 'content:encoded')}` : null
  } catch {
    return null
  }
}

export async function setLink(db, now, me, library, id, { site, url }, opt = {}) {
  const r = rowFor(db, now, me, library, id, site)
  const u = httpUrl(url, 'The address of the post')
  if (!r.site.hosts.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`))) fail(400, 'bad_url', `Paste the address of the post on ${r.site.name}.`)
  const key = plainUrl(u.href)
  if (!isPost(u.href, r.site)) fail(400, 'bad_url', 'Paste the address of the post itself, not of the site.')
  if (one(db, 'select 1 from article_posts where url_key = ? and not (article_id = ? and site = ?)', key, r.a.id, r.site.id)) fail(409, 'used', 'This address already counts for another article.')
  if (Number(one(db, "select count(*) n from audit where actor_id = ? and action = 'article.link' and ts > ?", me.id, now - HOUR).n) >= 40) fail(429, 'slow_down', 'That is 40 checks in an hour. Try again later.')
  audit(db, now, me.id, 'article.link', r.a.id, { site: r.site.id })
  const t = r.s.pack.pack?.texts[r.site.id]
  const c = await readPost(u.href, r.site, { ...r.a, account: r.x.url }, [r.a.title, t?.title].filter(Boolean), opt)
  tx(db, () => {
    run(
      db,
      `insert into article_posts (article_id, site, live_url, url_key, state, checks, note, checked_at, by_id, at) values (?,?,?,?,?,?,?,?,?,?)
       on conflict(article_id, site) do update set live_url = excluded.live_url, url_key = excluded.url_key, state = excluded.state, checks = excluded.checks, note = excluded.note, checked_at = excluded.checked_at, by_id = excluded.by_id, at = excluded.at`,
      r.a.id, r.site.id, u.href, key, c.state, JSON.stringify(c.checks), c.note, now, me.id, now
    )
    finish(db, now, me, library, r.a)
  })
  return view(db, now, me, library, r.a.id)
}
/** A post the site keeps closed to us: a lead or the owner opened it and says it is right. Never the person who posted it, except the owner. */
export function confirm(db, now, me, library, id, { site, ok }) {
  if (me.role !== 'owner' && me.role !== 'lead') fail(403, 'forbidden', 'Only a lead or the owner confirms a post.')
  const r = rowFor(db, now, me, library, id, site, { write: false })
  const post = one(db, 'select * from article_posts where article_id = ? and site = ?', r.a.id, r.site.id)
  if (post?.state !== 'unread') fail(400, 'nothing', 'There is nothing to confirm here.')
  if (post.by_id === me.id && me.role !== 'owner') fail(403, 'own_task', 'Someone else has to confirm your own post.')
  tx(db, () => {
    run(db, 'update article_posts set state = ?, note = ?, checked_at = ? where article_id = ? and site = ?', ok === true ? 'hand' : 'wrong', ok === true ? `Opened and confirmed by hand by ${me.name || 'a lead'}.` : 'A lead opened it: title, link or original address is not right.', now, r.a.id, r.site.id)
    audit(db, now, me.id, 'article.confirm', r.a.id, { site: r.site.id, ok: ok === true })
    finish(db, now, me, library, r.a)
  })
  return view(db, now, me, library, r.a.id)
}
/** Marks the rows of sites this article no longer goes to, so that they cannot hold up an approval. */
function markOff(db, a, s) {
  if (s.pack.state !== 'ready') return
  for (const p of s.posts) {
    const off = s.usable.some((x) => x.site === p.site) ? 0 : 1
    if (p.off !== off) run(db, 'update article_posts set off = ? where article_id = ? and site = ?', off, a.id, p.site)
  }
}
/** Every row done: the task goes to review with its links. The owner's own work is done at once, as everywhere. */
function finish(db, now, me, library, a) {
  const s = stateOf(db, now, library, a)
  if (!s.task || s.pack.state !== 'ready' || !s.usable.length || !['open', 'rejected'].includes(s.task.status)) return
  markOff(db, a, s)
  const posts = s.usable.map((x) => s.posts.find((p) => p.site === x.site))
  if (!posts.every((p) => p && DONE.has(p.state))) return
  const who = s.task.assignee_id ?? me.id
  const byHand = posts.some((p) => p.state === 'hand')
  run(db, "update tasks set assignee_id = ?, status = 'submitted', submitted_at = ?, proof_url = ?, proof_note = ?, reject_reason = null, verify_kind = 'article', verify_state = 'verified', verify_note = ?, verify_at = ?, verified_at = ? where id = ?", who, now, posts[0].live_url, posts.map((p) => p.live_url).join('\n').slice(0, 1000), byHand ? 'Read by the portal; closed sites confirmed by hand.' : 'Title, link and original address read on every site.', now, now, s.task.id)
  audit(db, now, who, 'task.submit', s.task.id)
  if (one(db, 'select role from members where id = ?', who)?.role === 'owner') {
    run(db, "update tasks set status = 'approved', decided_by = ?, decided_at = ? where id = ?", who, now, s.task.id)
    audit(db, now, who, 'task.approve', s.task.id, { by: 'the owner did it' })
  }
}
/** Live posts are read again every 7 days; one that lost its link or its original address says so. */
export async function recheck(db, now, library, opt = {}, limit = 20) {
  for (const p of all(db, "select ap.*, a.url, a.title, a.product from article_posts ap join articles a on a.id = ap.article_id where ap.state in ('live', 'hand') and ap.checked_at < ? order by ap.checked_at limit ?", now - 7 * DAY, limit)) {
    const site = SITES.find((s) => s.id === p.site)
    if (!site) continue // the site left our list; its row stays as it is
    const pack = packOf(library, one(db, 'select * from articles where id = ?', p.article_id))
    const c = await readPost(p.live_url, site, { ...p, account: linkOf(p.product, site) }, [p.title, pack.pack?.texts[p.site]?.title].filter(Boolean), opt)
    if (c.state === 'unread') run(db, 'update article_posts set checked_at = ? where article_id = ? and site = ?', now - 6 * DAY, p.article_id, p.site) // tomorrow again
    else if (p.state === 'hand' && c.state === 'live') run(db, 'update article_posts set checked_at = ? where article_id = ? and site = ?', now, p.article_id, p.site)
    else run(db, 'update article_posts set state = ?, checks = ?, note = ?, checked_at = ? where article_id = ? and site = ?', c.state, JSON.stringify(c.checks), c.note, now, p.article_id, p.site)
  }
}
export function setTeam(db, now, me, library, { product, site, on }) {
  if (me.role !== 'owner') fail(403, 'forbidden', 'Only the owner can do this.')
  const p = productById(product) ?? fail(400, 'bad_product', 'Pick a product from the list.')
  const s = siteById(site)
  if (!linkOf(p.id, s)) fail(409, 'no_account', `${p.name} has no ${s.name} account yet.`)
  run(db, 'insert into article_accounts (product, site, team_ok, by_id, at) values (?,?,?,?,?) on conflict(product, site) do update set team_ok = excluded.team_ok, by_id = excluded.by_id, at = excluded.at', p.id, s.id, on === true ? 1 : 0, me.id, now)
  audit(db, now, me.id, 'article.team', p.id, { site: s.id, on: on === true })
  sweep(db, now, library)
  return list(db, now, me, library)
}

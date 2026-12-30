// The public side of /apply (owner 2026-12-26: "bad ux no data"): what the work is, which jobs are open now, how points
// and pay work today, and what the products did in the last 30 days. Readable signed out and without JavaScript.
//
// PUBLIC DATA RULE: everything here is a count, a setting, or words written in this file. A task's own title, steps,
// site, link or person never leaves the database: the queries below do not even read them into an answer. A job is named
// by its kind (KINDS), matched on the routine's key, so an owner's edit to a routine cannot put internal words here.
// scripts/test-join.mjs plants names, emails and task words in every table and fails if one comes out.
import { all, getSettings, one } from './db.mjs'
import { CHAIN_TEMPLATES, isChainTemplate, isOpen as chainOpen } from './onchain.mjs'
import { productById, publicProducts } from './products.mjs'
import { STARTER } from './starter.mjs'
import fs from 'node:fs'
import { signinBoardHtml } from '../web/board.js'

/** Public names of the jobs an ambassador can take, by routine key: [icon, for an open product, for a product
    marked Soon, the repeating job in one line]. The gullylabs.xyz home page shows the same last lines (test-landing-truth). */
const KINDS = Object.freeze({
  walk: ['smartphone', 'Try it on your phone and report what is broken', 'Check that its page only says what is true today', 'Try a product on your phone and report what is broken'],
  answer: ['message-circle', 'Answer one question about it on a forum you use', 'List what a new reader would ask', 'Answer one question on a forum you use'],
  tutorial: ['book-open', 'Draft one short tutorial', 'Draft a short note on what it will do', 'Draft one short tutorial'],
  clip: ['film', 'Record one short clip of it', 'Collect clean screenshots of it', 'Record one short clip of a product'],
})
const BY_TEMPLATE = Object.freeze({
  forum_post: ['message-circle', 'Answer a question on a forum'],
  social_share: ['share-2', 'Share an approved post'],
  listing: ['globe', 'Submit a listing'],
  submission: ['globe', 'Submit a listing'],
  seo_fix: ['search', 'Fix a page for search'],
  sign_up: ['user', 'Try the sign-up'],
})
const PROOF = Object.freeze({ link: 'Send a link', shot: 'Send a screenshot', note: 'Send a short note' })
const STARTER_TITLE = new Map(STARTER.map((r) => [r.key, r.title]))
const isLive = (p) => p.status === 'live' || p.status === 'renaming'
const REPEAT = Object.freeze({ daily: 'Every day', weekdays: 'Every weekday', weekday: 'Every week', weekly: 'Every week' })

/** The public name of one job. An edited routine (its title is not the starter's any more) falls back to its type. */
function kindOf({ key, rtitle, template, live }) {
  const k = key && STARTER_TITLE.get(key) === rtitle ? KINDS[key] : null
  if (k) return { icon: k[0], label: live ? k[1] : k[2] }
  if (isChainTemplate(template)) return { icon: 'wallet', label: CHAIN_TEMPLATES[template].label }
  const t = BY_TEMPLATE[template]
  return t ? { icon: t[0], label: t[1] } : { icon: 'check', label: 'Team job' }
}
// The same rule as core.mjs roleFits for an ambassador: the roles written on the task, else the types they work on.
const forAmbassador = (t) => (t.for_roles ? t.for_roles.split(',').includes('ambassador') : t.template === 'social_share' || t.template === 'forum_post' || isChainTemplate(t.template))

export function joinData(db, now) {
  const s = getSettings(db)
  // Columns are named one by one: no title of a task, no steps, no site, no person.
  const rows = all(db, `select t.template, t.product, t.for_roles, t.minutes, r.key as key, r.title as rtitle from tasks t left join routines r on r.id = t.routine_id where t.status = 'open' and t.assignee_id is null and t.closed_at is null`)
  const marks = new Map(publicProducts().map((p) => [p.id, p]))
  const products = new Map()
  let forYou = 0
  for (const t of rows) {
    const p = productById(t.product)
    if (!p || !forAmbassador(t)) continue
    forYou++
    const live = isLive(p)
    const g = products.get(p.id) ?? { id: p.id, name: p.name, soon: !live, mark: marks.get(p.id).mark, markLight: marks.get(p.id).markLight, count: 0, kinds: new Map() }
    g.count++
    const k = kindOf({ ...t, live })
    const e = g.kinds.get(k.label) ?? { ...k, count: 0, minutes: Number(t.minutes) || null }
    e.count++
    g.kinds.set(k.label, e)
    products.set(p.id, g)
  }
  const order = [...marks.keys()]
  const work = all(db, 'select key, title, days, minutes, proof, who from routines where active = 1 order by id')
    .filter((r) => r.who.split(',').includes('ambassador') && KINDS[r.key] && STARTER_TITLE.get(r.key) === r.title)
    .map((r) => ({ icon: KINDS[r.key][0], label: KINDS[r.key][3], repeat: REPEAT[r.days] ?? 'Every week', minutes: r.minutes, proof: PROOF[r.proof] ?? PROOF.note }))
  return {
    at: now,
    open: s.apply_open === 1,
    people: Number(one(db, "select count(*) n from members where status = 'active'").n),
    jobs: {
      total: rows.length,
      forYou,
      products: [...products.values()].map((g) => ({ ...g, kinds: [...g.kinds.values()].sort((a, b) => b.count - a.count) })).sort((a, b) => a.soon - b.soon || b.count - a.count || order.indexOf(a.id) - order.indexOf(b.id)),
    },
    work,
    points: { signup: s.points_signup, post: s.points_post, onchain: chainOpen('rh_swap') || chainOpen('core_launch') || chainOpen('core_liquidity') ? s.points_onchain : null, capDay: s.cap_points_day, capMonth: s.cap_points_month, holdDays: s.hold_days },
    pay: { open: s.payouts_open === 1 && s.rate_usd_per_point > 0, usdPerPoint: s.payouts_open === 1 ? s.rate_usd_per_point : 0, minUsd: s.min_payout_usd },
  }
}

/* ------------------------------------------------- what the products did, 30 days --- */
// The Gully Labs board (public, the same document the gullylabs.xyz home page draws). Only names from the registry and
// whole numbers of the right shape are passed on. An answer older than a day is not shown as today's.
const DAY = 86_400_000
export function readActivity(doc) {
  const v = doc?.tiles?.volume?.['30d']
  const labels = v?.bars?.labels
  if (!Array.isArray(labels) || labels.length < 3 || labels.length > 40 || !labels.every((d) => /^\d{4}-\d\d-\d\d$/.test(d))) return null
  const series = (Array.isArray(v.bars.series) ? v.bars.series : []).flatMap((s) => {
    const p = productById(s?.id)
    if (!p || !Array.isArray(s.data) || s.data.length !== labels.length || !s.data.every((n) => Number.isFinite(n) && n >= 0)) return []
    const usd = Math.round(s.data.reduce((a, n) => a + n, 0) * 100) / 100
    return usd > 0 ? [{ id: p.id, name: p.name, mark: `/brand/marks/${p.mark.dark}`, markLight: `/brand/marks/${p.mark.light}`, usd, data: s.data.map((n) => Math.round(n * 100) / 100) }] : []
  }).sort((a, b) => b.usd - a.usd).slice(0, 5)
  const readAt = Date.parse(v.readAt ?? doc.generatedAt)
  // the board's own sentence about RouterHouse's volume goes wherever that volume goes
  const note = series.some((s) => s.id === 'routerhouse') && typeof v.note === 'string' ? v.note.slice(0, 120) : ''
  return series.length && readAt ? { ...(note ? { note } : {}), days: labels, series, usd: Math.round(series.reduce((a, s) => a + s.usd, 0) * 100) / 100, source: 'gullylabs.xyz', readAt } : null
}

/** The public answer, counts read at most every 30 s and the board at most every 5 minutes. */
export function createJoin(db, { now = Date.now, fetchImpl = fetch, url = 'https://gullylabs.xyz/api/labs/stats' } = {}) {
  let counts = null
  let act = null
  let tried = 0
  let busy = null
  const readBoard = () => (busy ??= (async () => {
    tried = now()
    try {
      const r = await fetchImpl(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(8000) })
      const text = r.ok ? await r.text() : ''
      if (text && text.length < 4_000_000) act = readActivity(JSON.parse(text)) ?? act
    } catch {
      /* the page says "not read" until the next try */
    } finally {
      busy = null
    }
  })())
  return async ({ waitMs = 0 } = {}) => {
    const t = now()
    if (t - tried >= (act ? 5 * 60_000 : 60_000)) readBoard()
    if (busy && !act && waitMs) await Promise.race([busy, new Promise((ok) => setTimeout(ok, waitMs))])
    if (!counts || t - counts.at >= 30_000) counts = joinData(db, t)
    return { ...counts, activity: act && t - act.readAt < DAY ? act : null }
  }
}

/* ------------------------------------------------------------------ the page --- */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const ic = (n) => `<i class="ji" data-i="${n}" aria-hidden="true"></i>`
const n0 = (n) => Number(n).toLocaleString('en-US')
const jobs = (n) => `${n0(n)} ${n === 1 ? 'job' : 'jobs'}`
const plate = (p, size = 24) => `<span class="j-mark"><img class="on-dark" src="${esc(p.mark)}" alt="" width="${size}" height="${size}"><img class="on-light" src="${esc(p.markLight)}" alt="" width="${size}" height="${size}"></span>`

/** The board of open jobs: one row per product. Also drawn again by join.js when a count changes. */
export function boardHtml(j) {
  if (!j.products.length) return `<div class="j-none">${ic('clock')}<p><b>Every job is taken right now.</b> New ones are added each morning, Pacific time.</p></div>`
  return `<ul class="j-rows">${j.products.map((p, i) => `<li data-p="${esc(p.id)}"${i >= 8 ? ' data-more hidden' : ''}>${plate(p)}<div class="j-what"><b>${esc(p.name)}${p.soon ? ' <span class="chip">Soon</span>' : ''}</b>${p.kinds.map((k) => `<span>${ic(k.icon)}<span>${esc(k.label)}${k.count > 1 ? `, ${n0(k.count)} open` : ''}</span></span>`).join('')}</div><span class="j-n"><b class="mono">${n0(p.count)}</b><small>open</small></span></li>`).join('')}</ul>${j.products.length > 8 ? `<button type="button" class="btn j-more" data-show>Show ${j.products.length - 8} more products</button>` : ''}`
}
export const boardFoot = (j) => (j.total > j.forYou ? `The whole team has ${jobs(j.total)} waiting. The other ${n0(j.total - j.forYou)} need a staff role.` : '')
export const peopleLine = (n) => `${n0(n)} ${n === 1 ? 'person is' : 'people are'} on the team today.`

function payHtml(d) {
  const { points: p, pay } = d
  const state = pay.open
    ? `<p class="j-state good">${ic('circle-check')}<span><b>Payouts are open.</b> One point is worth $${esc(pay.usdPerPoint)} today. The owner sets the rate and can change it for points not paid out yet.</span></p>`
    : `<p class="j-state">${ic('clock')}<span><b>Payouts are not open yet.</b> Points have no cash value today. They are counted from your first job, and the owner sets a rate before any payout.</span></p>`
  const row = (icon, what, pts, how) => `<tr><td>${ic(icon)}<span><b>${what}</b><small>${how}</small></span></td><td class="mono">${n0(pts)}</td></tr>`
  return `${state}<table class="j-pts"><thead><tr><th scope="col">Result</th><th scope="col">Points</th></tr></thead><tbody>${row('users', 'A new user from your link', p.signup, 'They sign up and take a first real action')}${row('message-circle', 'An approved post or answer', p.post, 'A lead or an automatic check approves it')}${p.onchain ? row('wallet', 'An on-chain job', p.onchain, 'Checked on chain; you pay the network fee') : ''}</tbody></table>
<ul class="j-fine"><li>At most ${n0(p.capDay)} points a day and ${n0(p.capMonth)} a month.</li><li>New points wait ${n0(p.holdDays)} days before they can be paid.</li><li>Trying a product, drafts, clips, clicks and views earn no points today. A daily job proved with an X post earns none either.</li>${pay.open ? `<li>The smallest payout is $${esc(pay.minUsd)}.</li>` : ''}</ul>`
}

/** The header of the two public pages (/apply and /signin): logo, the menu (Open jobs, Roles, Points, Help; a
    button with the same list on a phone), the page's own action, and the theme control. */
const MENU = [['target', 'Open jobs', '/apply#h-board'], ['users', 'Roles', '/apply#roles'], ['coins', 'Points', '/apply#points'], ['mail', 'Help', 'mailto:team@gullylabs.xyz']]
export function topHtml({ here = '', right = '' } = {}) {
  const links = (cls) => MENU.map(([i, t, h]) => `<a class="${cls}" href="${here && h.startsWith(here) ? h.slice(here.length) : h}">${ic(i)}${t}</a>`).join('')
  return `<header class="j-top"><div class="j-wrap">
  <a class="j-logo" href="https://gullylabs.xyz/" aria-label="Gully Labs home"><img class="on-dark" src="/brand/marks/labs-logotype-reversed.svg" alt="Gully Labs" height="28"><img class="on-light" src="/brand/marks/labs-logotype-color.svg" alt="Gully Labs" height="28"></a>
  <nav class="j-nav" aria-label="Team">${links('j-nl')}</nav>
  <span class="sp"></span>
  ${right}
  <button type="button" class="icon-btn" data-theme-next aria-label="Theme">${ic('moon')}</button>
  <details class="j-menu"><summary class="icon-btn" aria-label="Menu">${ic('menu')}</summary><nav aria-label="Team menu">${links('j-ml')}</nav></details>
</div></header>`
}

/** The sign-in page: web/signin.html with the header, the board of open jobs and the gate line drawn in. `d` is the
    public join answer (the same one /apply and /api/public/join give), or null when it could not be read. */
const SIGNIN = fs.readFileSync(new URL('../web/signin.html', import.meta.url), 'utf8')
export function renderSignin(d, { mail = false } = {}) {
  const closed = d && !d.open
  return SIGNIN.replace('<!--top-->', () => topHtml())
    .replace('<!--gate-->', () => (closed ? `<p class="msg info" id="gate" role="status">${ic('clock')}<span>Applications are closed right now. Invites still work.</span></p>` : ''))
    .replace('<!--board-->', () => signinBoardHtml(d))
    .replace('<!--answer-->', () => (mail ? 'By email too' : 'When you sign in'))
    .replace('<!--data-->', () => JSON.stringify(d ? { at: d.at, open: d.open, jobs: d.jobs } : null).replace(/</g, '\\u003c'))
}

export function renderJoin(d) {
  const cta = (extra = '') => (d.open ? `<a class="btn pri ${extra}" href="/auth/start">${ic('user')}<span>Apply<span class="j-wide"> with Oriden</span></span></a>` : '')
  const role = (icon, name, line, open) => `<li>${ic(icon)}<div><b>${name}</b><span>${line}</span></div><span class="chip${open ? ' good' : ''}">${open ? 'Apply here' : 'By invite'}</span></li>`
  const step = (t, x) => `<li><b>${t}</b><span>${x}</span></li>`
  return `<!doctype html>
<html lang="en" data-theme="dark">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex, nofollow">
<meta name="theme-color" content="#06080D">
<title>Join the team | Gully Labs</title>
<meta name="description" content="Open jobs at Gully Labs: try our products, answer questions, record clips. See what is open today, how points work, and apply.">
<meta property="og:title" content="Join the Gully Labs team">
<meta property="og:description" content="See the jobs open today, how points work, and apply.">
<meta property="og:url" content="https://team.gullylabs.xyz/apply">
<link rel="canonical" href="https://team.gullylabs.xyz/apply">
<link rel="icon" href="/brand/marks/labs-mark-color.svg" type="image/svg+xml">
<script src="/boot.js"></script>
<link rel="preload" href="/gully-shell/assets/fonts/inter-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/gully-shell/tokens.css?v=3.0.4">
<link rel="stylesheet" href="/app.css?v=3.0.4">
<link rel="stylesheet" href="/join.css">
<link rel="stylesheet" href="/gully-shell/shell.css?v=3.0.4">
<script type="module" src="/join.js"></script>
</head>
<body class="join">
<a class="j-skip" href="#main">Skip to content</a>
${topHtml({ here: '/apply', right: `<span class="j-late" data-late hidden>${cta()}</span><a class="btn j-in" href="/auth/start?as=team" aria-label="Sign in">${ic('log-in')}<span class="j-wide">Sign in</span></a>` })}
<main id="main">
  <section class="j-wrap j-hero">
    <div class="j-lead">
      <h1>Small jobs on real products</h1>
      <p>Try what we build, answer questions about it, record how it works. Pick a job, do it, send the proof.</p>
      ${d.open ? `<div class="j-act" data-cta>${cta('j-big')}<p>Oriden is our free account. The form takes about two minutes.</p></div>` : `<p class="j-state">${ic('clock')}<span><b>Applications are closed right now.</b> Invites still work. Questions: <a href="mailto:team@gullylabs.xyz">team@gullylabs.xyz</a></span></p>`}
      <p class="j-inv">Have an invite? <a href="/auth/start?as=team">Sign in with the email it was sent to</a></p>
      <p class="j-people">${ic('users')}<span data-people>${peopleLine(d.people)}</span></p>
    </div>
    <section class="j-board" aria-labelledby="h-board">
      <div class="j-bh"><h2 id="h-board">Open to ambassadors</h2><span class="j-count"><b class="mono" data-total>${n0(d.jobs.forYou)}</b> <span data-unit>${d.jobs.forYou === 1 ? 'job' : 'jobs'}</span></span></div>
      <div data-board>${boardHtml(d.jobs)}</div>
      <p class="j-bf"><span data-foot>${boardFoot(d.jobs)}</span> <span data-read></span></p>
    </section>
  </section>

  <section class="j-wrap j-sec j-two">
    <div><h2>The work</h2><p class="j-sub">These come back, each time with another product.</p>
      ${d.work.length ? `<ul class="j-work">${d.work.map((w) => `<li>${ic(w.icon)}<div><b>${esc(w.label)}</b><span>${esc(w.repeat)}. About ${n0(w.minutes)} minutes. ${esc(w.proof)}.</span></div></li>`).join('')}</ul>` : '<p class="j-sub">No repeating jobs are switched on today.</p>'}
    </div>
    <div id="roles"><h2>Roles</h2><p class="j-sub">Ambassador is the one you can apply for.</p>
      <ul class="j-roles">${role('megaphone', 'Ambassador', 'Takes open jobs, shares approved posts, brings new users', d.open)}${role('users', 'Staff', 'Listings, replies and daily checks', false)}${role('search', 'SEO', 'Pages, guides and search', false)}${role('shield-check', 'Lead', 'Plans the week and reviews proofs', false)}</ul>
    </div>
  </section>

  <section class="j-wrap j-sec j-two">
    <div id="points"><h2>Points and pay</h2><p class="j-sub">Points count results, not hours.</p>${payHtml(d)}</div>
    <div><h2>How you get in</h2><p class="j-sub">A person reads every application.</p>
      <ol class="j-steps">${step('Sign in', 'Make a free Oriden account, or use the one you have.')}${step('Send the form', 'Who you are, where you are, and what you want to help with.')}${step('The owner decides', 'You see the answer when you sign in again.')}${step('Start', 'The portal opens with three small first tasks.')}</ol>
      <p class="j-never">${ic('shield-check')}<span>We never ask for ID documents, your home address, or a wallet key or seed phrase.</span></p>
    </div>
  </section>

  <section class="j-wrap j-sec" aria-labelledby="h-act">
    <div class="j-ah"><div><h2 id="h-act">What you would be working on</h2><p class="j-sub">Dollars moved through our products per day, last 30 days. It is early, and these are the real numbers.</p></div><p class="j-sum" data-sum></p></div>
    <div class="j-chart" data-chart data-live><p class="j-wait">${d.activity ? '' : 'The daily numbers could not be read just now. This page tries again every minute.'}</p></div>
  </section>
</main>
<footer class="j-foot"><div class="j-wrap"><a href="https://gullylabs.xyz/">${ic('globe')}gullylabs.xyz</a><a href="https://docs.gullylabs.xyz/">${ic('book-open')}Docs</a><a href="/terms.html" data-terms>${ic('receipt')}Draft terms</a><a href="mailto:team@gullylabs.xyz">${ic('mail')}team@gullylabs.xyz</a></div></footer>
<script type="application/json" id="join-data">${JSON.stringify(d).replace(/</g, '\\u003c')}</script>
</body>
</html>
`
}

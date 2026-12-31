// Articles on other sites (node --test team/scripts/test-articles.mjs). No network: fetch and DNS are faked.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import * as art from '../server/articles.mjs'
import { packProblems, namesDay, productHits, sha256, siteText, textSha, toHtml } from '../server/articlepack.mjs'
import * as c from '../server/core.mjs'
import * as pay from '../server/pay.mjs'
import { all, one, openDb, run } from '../server/db.mjs'
import { createLibrary } from '../server/library.mjs'

const DAY = 86_400_000
const T0 = Date.parse('2026-12-30T18:00:00Z')
const PUBLIC = async () => [{ address: '93.184.216.34' }]
const answer = (body, status = 200) => ({ status, headers: { get: (k) => (k.toLowerCase() === 'content-type' ? 'text/html' : null) }, arrayBuffer: async () => new TextEncoder().encode(body) })
const web = (pages) => ({ fetchImpl: async (u) => (pages[u] == null ? answer('gone', 404) : typeof pages[u] === 'number' ? answer('no', pages[u]) : answer(pages[u])), lookup: PUBLIC })
const URL1 = 'https://blog.routerhouse.xyz/plans/'
const BODY = '<p>Quotes &amp; orders</p>'
const atom = `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><title>RouterHouse blog</title><entry><title>Plans: free &amp; paid</title><link rel="alternate" type="text/html" href="${URL1}"/><published>2026-12-27T00:00:00Z</published><category term="Developers"/><summary>Plans.</summary><content type="html">${BODY.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')}</content></entry>
<entry><title>Too new</title><link rel="alternate" href="https://blog.routerhouse.xyz/new/"/><published>2026-12-30T00:00:00Z</published><content type="html">x</content></entry>
<entry><title>Daily routing report: 26 December 2026</title><link rel="alternate" href="https://blog.routerhouse.xyz/daily-routing-report-2026-12-26/"/><published>2026-12-26T00:00:00Z</published></entry>
<entry><title>Elsewhere</title><link rel="alternate" href="https://evil.example/x/"/><published>2026-12-20T00:00:00Z</published></entry></feed>`
const BLOG = { 'https://blog.routerhouse.xyz/': '<link rel="alternate" type="application/atom+xml" href="/feed.xml">', 'https://blog.routerhouse.xyz/feed.xml': atom }

const png = (w, h) => { const b = Buffer.alloc(33); b.write('\x89PNG', 0, 'latin1'); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return b }
const STILL = png(1920, 1080)
const texts = Object.fromEntries(['medium', 'hashnode', 'devto', 'substack', 'tumblr'].map((s) => [s, { title: 'What the plans give you', text: `Quotes need no key.\n\n- one\n- two`, tags: ['defi'], figuresOf: null }]))
const goodPack = (o = {}) => ({ v: 1, product: 'routerhouse', url: URL1, sourceSha256: sha256(BODY), kind: 'screen', sources: [{ figure: '2 a second', url: URL1, readAt: '2026-12-30T00:00:00Z' }], texts, reviews: { words: { ok: true, by: 'reader-1', textSha256: textSha(texts) }, picture: { ok: true, by: 'reader-2', pictureSha256: { 'still.png': sha256(STILL) } } }, ...o })
const FILES = { 'still.png': { file: 'routerhouse/article/plans/still.png', ext: 'png', bytes: 33, sha256: sha256(STILL), w: 1920, h: 1080 } }
function library(pack = goodPack()) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'team-art-'))
  fs.mkdirSync(path.join(dir, 'routerhouse/article/plans'), { recursive: true })
  fs.writeFileSync(path.join(dir, FILES['still.png'].file), STILL)
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ products: [], articles: pack ? [{ product: 'routerhouse', slug: 'plans', files: FILES, pack }] : [] }))
  return createLibrary(dir)
}
async function setup(pack) {
  const db = openDb()
  const owner = c.ensureOwner(db, T0, { sub: 'own' }) ?? one(db, "select * from members where role = 'owner'")
  const add = (role, n) => (run(db, "insert into members (email, name, role, status, ref_code, invited_at) values (?,?,?,'active',?,?)", `${n}@x.io`, n, role, n, T0), one(db, 'select * from members where email = ?', `${n}@x.io`))
  const lib = library(pack)
  await art.readBlogs(db, T0, web(BLOG))
  art.sweep(db, T0, lib)
  const a = one(db, 'select * from articles where url = ?', URL1)
  return { db, lib, a, owner: one(db, "select * from members where role = 'owner'") ?? owner, lead: add('lead', 'lea'), staff: add('staff', 'sam'), other: add('staff', 'otto'), amb: add('ambassador', 'amy') }
}
const SITE_POST = (o = {}) => `<title>x</title><link rel="canonical" href="${o.canonical ?? URL1}"><h1>${o.title ?? 'Plans: free &amp; paid'}</h1><p>First published on <a href="${o.link ?? `${URL1}?utm_source=x`}">our blog</a></p>`

test('feeds: RSS and Atom, title, address, tags, date and the sha of the content as the feed gives it', () => {
  const [e] = art.readFeed(atom)
  assert.deepEqual([e.title, e.url, e.tags, e.sha], ['Plans: free & paid', URL1, ['Developers'], sha256(BODY)])
  const [r] = art.readFeed('<rss><channel><title>c</title><item><title><![CDATA[A <b>]]></title><link>https://b.x/a/</link><category><![CDATA[Guide]]></category><pubDate>Sun, 27 Dec 2026 14:13:37 GMT</pubDate><content:encoded><![CDATA[<p>hi</p>]]></content:encoded></item></channel></rss>')
  assert.deepEqual([r.title, r.tags, r.sha, r.at], ['A <b>', ['Guide'], sha256('<p>hi</p>'), Date.parse('2026-12-27T14:13:37Z')])
})

test('blogs: only addresses on the blog itself; a blog that fails says so and the articles stay', async () => {
  const { db } = await setup()
  assert.deepEqual(all(db, "select title from articles where product = 'routerhouse' order by id").map((r) => r.title), ['Plans: free & paid', 'Too new'])
  await art.readBlogs(db, T0 + 1, web({ ...BLOG, 'https://blog.routerhouse.xyz/feed.xml': 503 }))
  const f = one(db, "select * from article_feeds where product = 'routerhouse'")
  assert.match(f.why, /503/)
  assert.equal(f.ok_at, T0)
  assert.equal(all(db, 'select 1 from articles').length, 2)
})

test('one task per article, only when there is something to do: two days old, pack reviewed, an account exists', async () => {
  const { db, a, lib } = await setup()
  const t = all(db, "select * from tasks where template = 'article'")
  assert.equal(t.length, 1)
  assert.equal(t[0].article_id, a.id)
  assert.equal(t[0].for_roles, 'owner', 'nobody is invited yet: the owner posts')
  art.sweep(db, T0, lib)
  assert.equal(all(db, "select 1 from tasks where template = 'article'").length, 1, 'a second sweep adds nothing')
  const setupTasks = all(db, "select * from tasks where template = 'article_accounts'")
  assert.equal(setupTasks.length, 1)
  assert.match(setupTasks[0].details, /LinkedIn/)
  assert.equal(all((await setup(null)).db, "select 1 from tasks where template = 'article'").length, 0, 'no pack, no task')
})

test('packs: two reviewers, the reviewed words and pictures only, sources, tag limits, fee figures and Elysium', () => {
  const bad = (p, files = FILES) => packProblems(p, { sites: art.SITES, files }).join(' | ')
  assert.equal(bad(goodPack()), '')
  const r = goodPack().reviews
  assert.match(bad(goodPack({ reviews: { ...r, picture: { ...r.picture, by: 'reader-1' } } })), /one reviewer/)
  assert.match(bad(goodPack({ texts: { ...texts, devto: { ...texts.devto, text: 'Other words' } } })), /changed after their review/)
  assert.match(bad(goodPack(), { 'still.png': { ...FILES['still.png'], sha256: 'x' } }), /still.png changed/)
  assert.match(bad(goodPack(), {}), /still.png is missing/)
  assert.match(bad(goodPack({ kind: 'text' })), /not a screen/)
  assert.match(bad(goodPack({ sources: undefined })), /no source/)
  const withText = (text, tags = []) => { const t = { devto: { title: 'T', text, tags } }; return bad(goodPack({ texts: t, reviews: { ...r, words: { ...r.words, textSha256: textSha(t) } } })) }
  assert.match(withText('Fine words.', ['a', 'b', 'c', 'd', 'e']), /more than 4 tags/)
  assert.match(withText('Please repost this.'), /reposts/)
  assert.match(withText('The fee is 0.15 % on every swap.'), /fee figure/)
  assert.deepEqual(productHits('routerhouse', 'Swaps are open on Elysium today.'), ['swaps or app fees on Elysium'])
  assert.deepEqual(productHits('routerhouse', 'Swaps on Elysium are not open yet.'), [])
  assert.deepEqual(productHits('peddles', 'The fee is 3 %.'), [])
})

test('the text of a site: link line where there is no field for the original address; everything is escaped', () => {
  const s = (id) => art.SITES.find((x) => x.id === id)
  const sub = siteText(s('substack'), texts.substack, { url: URL1 })
  assert.ok(sub.text.startsWith(`First published on [blog.routerhouse.xyz](${URL1}).`))
  assert.ok(sub.html.startsWith(`<p>First published on <a href="${URL1}">`))
  const dev = siteText(s('devto'), texts.devto, { url: URL1 })
  assert.ok(!dev.text.includes('First published') && dev.html === null)
  assert.equal(toHtml('<img src=x onerror=1> [a](javascript:1) **b**'), '<p>&lt;img src=x onerror=1&gt; [a](javascript:1) <strong>b</strong></p>')
})

test('the check: title, link and original address; a wrong one is named; a closed site needs a lead', async () => {
  const site = art.SITES.find((s) => s.id === 'devto')
  const at = 'https://dev.to/routerhouse/plans-1'
  const ACC = { devto: 'https://dev.to/routerhouse', tumblr: 'https://www.tumblr.com/routerhouse', medium: 'https://medium.com/@routerhouse' }
  const read = (html, s = site, u = at, more = {}) => art.readPost(u, s, { url: URL1, account: ACC[s.id] }, ['Plans: free & paid'], web({ [u]: html, ...more }))
  assert.deepEqual((await read(SITE_POST())).checks, { title: true, link: true, original: true, account: true })
  assert.equal((await read(SITE_POST())).state, 'live')
  assert.match((await read(SITE_POST({ canonical: at }))).note, /original address is not ours/)
  assert.match((await read(SITE_POST({ link: 'https://blog.routerhouse.xyz.evil.io/plans/' }))).note, /no link to our article/)
  assert.match((await read(SITE_POST({ title: 'Other' }))).note, /title is not on the page/)
  assert.equal((await read(404)).state, 'wrong')
  const tum = art.SITES.find((s) => s.id === 'tumblr')
  const wrapped = await read(SITE_POST({ canonical: 'https://www.tumblr.com/x/1', link: `https://href.li/?z=${encodeURIComponent(URL1)}` }), tum, 'https://www.tumblr.com/routerhouse/1/plans')
  assert.deepEqual([wrapped.state, wrapped.checks], ['live', { title: true, link: true, account: true }], 'a site without the field is not asked for it, and a wrapped link counts')
  const med = art.SITES.find((s) => s.id === 'medium')
  const mu = 'https://medium.com/routerhouse/plans-1'
  const closed = await read(403, med, mu, { 'https://medium.com/feed/routerhouse': `<rss><item><title><![CDATA[Plans: free & paid]]></title><link>${mu}?source=rss</link><content:encoded><![CDATA[<a href="${URL1}">x</a>]]></content:encoded></item></rss>` })
  assert.deepEqual([closed.state, closed.checks], ['unread', { title: true, link: true }], 'never live on trust')
})

test('from take to done: ticks per person, team only where invited, one address counts once, then review as today', async () => {
  const x = await setup()
  const { db, lib, a, owner, lead, staff, other } = x
  const T = T0 + 1000
  const task = one(db, "select * from tasks where template = 'article'")
  assert.throws(() => c.assignTask(db, T, staff, task.id, staff.id), /assigns tasks|No such/)
  for (const site of ['hashnode', 'devto', 'substack', 'tumblr', 'medium']) art.setTeam(db, T, owner, lib, { product: 'routerhouse', site, on: true })
  assert.throws(() => art.setTeam(db, T, lead, lib, { product: 'routerhouse', site: 'devto', on: false }), /Only the owner/)
  assert.throws(() => art.setTeam(db, T, owner, lib, { product: 'routerhouse', site: 'linkedin', on: true }), /no LinkedIn account/)
  assert.throws(() => art.tick(db, T, staff, lib, a.id, { site: 'devto', step: 0, on: true }), /Take the task first/)
  c.assignTask(db, T, staff, task.id, staff.id)
  art.tick(db, T, staff, lib, a.id, { site: 'devto', step: 0, on: true })
  const ticksOf = (me) => art.view(db, T, me, lib, a.id).rows.find((r) => r.site === 'devto').ticks
  assert.deepEqual([ticksOf(staff), ticksOf(owner)], [[0], []], 'ticks are per person')
  assert.throws(() => art.tick(db, T, other, lib, a.id, { site: 'devto', step: 0, on: true }), /Take the task first/)
  assert.throws(() => c.submitProof(db, T, staff, task.id, { url: 'https://dev.to/a/b' }), /Articles page/)
  await assert.rejects(art.setLink(db, T, staff, lib, a.id, { site: 'devto', url: 'https://medium.com/a/b' }, web({})), /on DEV/)
  await assert.rejects(art.setLink(db, T, staff, lib, a.id, { site: 'linkedin', url: 'https://linkedin.com/pulse/b' }, web({})), /no LinkedIn account/)
  const at = { hashnode: 'https://routerhouse.hashnode.dev/plans', devto: 'https://dev.to/routerhouse/plans-1', substack: 'https://routerhouse.substack.com/p/plans', tumblr: 'https://www.tumblr.com/routerhouse/1/plans' }
  let v = await art.setLink(db, T, staff, lib, a.id, { site: 'devto', url: at.devto }, web({ [at.devto]: SITE_POST({ canonical: at.devto }) }))
  assert.equal(v.rows.find((r) => r.site === 'devto').post.state, 'wrong')
  for (const [site, u] of Object.entries(at)) v = await art.setLink(db, T, staff, lib, a.id, { site, url: u }, web({ [u]: SITE_POST() }))
  assert.equal(v.rows.find((r) => r.site === 'hashnode').post.state, 'unread', 'a blog address of its own does not show whose it is')
  v = art.confirm(db, T, lead, lib, a.id, { site: 'hashnode', ok: true })
  assert.equal(v.done, 4)
  assert.equal(v.taskStatus, 'open', 'one site is still missing')
  const mu = 'https://medium.com/routerhouse/plans-1'
  v = await art.setLink(db, T, staff, lib, a.id, { site: 'medium', url: mu }, web({ [mu]: 403 }))
  assert.equal(v.taskStatus, 'open', 'a post nobody read does not finish the task')
  assert.throws(() => art.confirm(db, T, staff, lib, a.id, { site: 'medium', ok: true }), /Only a lead/)
  v = art.confirm(db, T, lead, lib, a.id, { site: 'medium', ok: true })
  assert.deepEqual([v.taskStatus, v.state, v.done], ['submitted', 'sent', 5])
  c.decideTask(db, T, lead, task.id, { approve: true })
  assert.equal(art.view(db, T, staff, lib, a.id).state, 'done')
  assert.equal(all(db, 'select 1 from points').length, 0, 'no points beyond the present rules')
  // a post that later loses its original address says so
  await art.recheck(db, T + 8 * DAY, lib, web(Object.fromEntries(Object.values(at).map((u) => [u, u === at.devto ? SITE_POST({ canonical: u }) : SITE_POST()]))))
  assert.equal(one(db, "select state from article_posts where site = 'devto'").state, 'wrong')
  assert.equal(one(db, "select state from article_posts where site = 'hashnode'").state, 'hand', 'what a lead confirmed stays confirmed')
})

test('a text whose article changed later, or too early, cannot be used; ambassadors do not see the page', async () => {
  const { db, lib, a, owner, amb } = await setup(goodPack({ sourceSha256: 'older' }))
  const v = art.view(db, T0, owner, lib, a.id)
  assert.deepEqual([v.state, v.packState, v.rows.some((r) => r.copy)], ['notready', 'changed', false])
  const n = one(db, "select id from articles where title = 'Too new'").id
  assert.equal(art.view(db, T0, owner, lib, n).state, 'waits')
  await assert.rejects(art.setLink(db, T0, owner, lib, n, { site: 'devto', url: 'https://dev.to/a/b' }, web({})), /Our own page goes first/)
  assert.throws(() => art.list(db, T0, amb, lib), /does not open/)
})

test('the catalog: every site has steps, help pages on its own domain and a read date; what no page says is marked', () => {
  assert.match(art.CATALOG.read, /^2026-/)
  for (const s of art.SITES) {
    assert.ok(s.steps.length >= 4 && s.help.length >= 1 && s.team.steps.length && s.make.steps.length, s.id)
    for (const h of s.help) assert.ok(new URL(h.url).hostname.endsWith(s.domain), `${s.id}: ${h.url}`)
    if (!s.original) assert.ok(s.unsure, `${s.id} has no field for the original address and says so`)
  }
})

test('marks: the official files, unchanged, for both themes; a product whose site has no blog is not an error', async () => {
  const dir = new URL('../data/site-marks/', import.meta.url)
  const sums = [...fs.readFileSync(new URL('SOURCE.md', dir), 'utf8').matchAll(/^([0-9a-f]{64}) \*(\S+)$/gm)]
  assert.equal(sums.length, fs.readdirSync(dir).length - 1)
  for (const [, sum, f] of sums) assert.equal(sha256(fs.readFileSync(new URL(f, dir))), sum, f)
  for (const s of art.SITES) for (const t of ['dark', 'light']) assert.ok(art.siteMarkFile(s.id, t), `${s.id} ${t}`)
  const { db } = await setup()
  assert.equal(one(db, "select why from article_feeds where product = 'oriden'").why, 'no blog')
  assert.match(one(db, "select why from article_feeds where product = 'peddles'").why, /404/, 'a blog the registry names and that does not answer is a failed reading')
})

test('over HTTP: every script the app imports is served, and the page answers by role', async (t) => {
  const { createApp } = await import('../server/app.mjs')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'team-art-http-'))
  const app = createApp({ ...process.env, NODE_ENV: 'test', TEAM_DEV_LOGIN: '1', DATA_DIR: dir, TEAM_BASE_URL: 'http://127.0.0.1' }, { fetchImpl: web({}).fetchImpl, lookup: PUBLIC })
  t.after(() => app.server.close())
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r))
  const base = `http://127.0.0.1:${app.server.address().port}`
  for (const [role, code] of [['staff', 200], ['ambassador', 403]]) {
    run(app.db, "insert into members (email, name, role, status, ref_code, invited_at) values (?,?,?,'active',?,?)", `${role}@x.io`, role, role, role, T0)
    const cookie = (await fetch(`${base}/auth/dev?as=${role}@x.io`, { redirect: 'manual' })).headers.get('set-cookie').split(';')[0]
    assert.equal((await fetch(`${base}/api/articles`, { headers: { cookie } })).status, code, role)
    if (code !== 200) continue
    const js = fs.readFileSync(new URL('../web/app.js', import.meta.url), 'utf8')
    for (const [, u] of js.matchAll(/from '(\/[^']+)'/g)) assert.match((await fetch(base + u, { headers: { cookie } })).headers.get('content-type'), /javascript/, u)
    assert.equal((await fetch(`${base}/writingmark/devto`, { headers: { cookie } })).headers.get('content-type'), 'image/svg+xml')
  }
})

test('figures of one day: the text must name the day, and nobody may forget to say', () => {
  const day = (o) => { const t = { ...texts, substack: { ...texts.substack, ...o } }; return packProblems(goodPack({ texts: t, reviews: { words: { ok: true, by: 'a', textSha256: textSha(t) }, picture: goodPack().reviews.picture } }), { sites: art.SITES, files: FILES }) }
  assert.deepEqual(day({ figuresOf: '2026-12-26', text: 'Read on 26 December 2026: 5 venues.' }), [])
  assert.match(day({ figuresOf: '2026-12-26' })[0], /does not say so/)
  assert.match(day({ figuresOf: undefined })[0], /nobody checked/)
  for (const t of ['December 26', 'Dec 26, 2026', '26 Dec', '2026-12-26']) assert.ok(namesDay(t, '2026-12-26'), t)
  assert.ok(!namesDay('December 2, 2026 and 126 December', '2026-12-26'))
})

test('the page says what is missing, what comes next and who did what, with names only', async () => {
  const none = await setup(null)
  assert.equal(art.list(none.db, T0, none.owner, none.lib).articles.find((x) => x.id === none.a.id).needs, 'both')
  const { db, lib, a, owner, staff } = await setup()
  art.setTeam(db, T0, owner, lib, { product: 'routerhouse', site: 'medium', on: true })
  c.assignTask(db, T0, staff, one(db, 'select id from tasks where article_id = ?', a.id).id, staff.id)
  run(db, "update members set name = '' where id = ?", staff.id)
  await art.setLink(db, T0 + 5, staff, lib, a.id, { site: 'medium', url: 'https://medium.com/routerhouse/x-1' }, web({ 'https://medium.com/routerhouse/x-1': 403 }))
  const v = art.view(db, T0 + 6, owner, lib, a.id)
  assert.deepEqual([v.needs, v.next.site], [null, 'hashnode'], 'Medium waits for a lead, so the next one is Hashnode')
  assert.match(v.rows.find((r) => r.site === 'medium').post.note, /^Medium blocks our automatic check\./)
  assert.deepEqual(v.log.map((r) => [r.who, r.what]), [[`Member without a name (${String(staff.id).padStart(3, '0')})`, 'article.link'], [`Member without a name (${String(staff.id).padStart(3, '0')})`, 'task.assign']])
  assert.ok(!JSON.stringify(v.log).includes('@'))
})

/* ------------------------------------------------- found by the independent read, 2026-12-31 */
const POSTS = { devto: 'https://dev.to/routerhouse/x-1', hashnode: 'https://hashnode.com/@routerhouse/x-1', substack: 'https://routerhouse.substack.com/p/x-1', tumblr: 'https://www.tumblr.com/routerhouse/1/x-1', medium: 'https://medium.com/@routerhouse/x-1' }
async function sent() {
  const w = await setup()
  const { db, lib, a, owner, staff } = w
  for (const s of Object.keys(POSTS)) art.setTeam(db, T0, owner, lib, { product: 'routerhouse', site: s, on: true })
  const id = one(db, 'select id from tasks where article_id = ?', a.id).id
  c.assignTask(db, T0, staff, id, staff.id)
  const pages = web(Object.fromEntries(Object.values(POSTS).map((u) => [u, SITE_POST()])))
  for (const [site, url] of Object.entries(POSTS)) await art.setLink(db, T0 + 1, staff, lib, a.id, { site, url }, pages)
  return { ...w, id, pages }
}
test('a post on somebody else\'s account never counts by itself', async () => {
  const site = (id) => art.SITES.find((s) => s.id === id)
  const acc = { devto: 'https://dev.to/routerhouse', hashnode: 'https://hashnode.com/@routerhouse', substack: 'https://routerhouse.substack.com', tumblr: 'https://www.tumblr.com/routerhouse', medium: 'https://medium.com/@routerhouse' }
  for (const [id, url] of Object.entries(POSTS)) assert.equal(art.onAccount(url, site(id), acc[id]), true, id)
  for (const [id, url, want] of [['devto', 'https://dev.to/stranger/x', false], ['substack', 'https://stranger.substack.com/p/x', false], ['tumblr', 'https://stranger.tumblr.com/post/1', false], ['tumblr', 'https://routerhouse.tumblr.com/post/1', true], ['hashnode', 'https://stranger.hashnode.dev/x', null], ['medium', 'https://medium.com/someone-else/x', null]]) {
    assert.equal(art.onAccount(url, site(id), acc[id]), want, url)
    const r = await art.readPost(url, site(id), { url: URL1, account: acc[id] }, ['Plans: free & paid'], web({ [url]: SITE_POST() }))
    assert.equal(r.state, want === true ? 'live' : want === false ? 'wrong' : 'unread', url)
  }
})
test('in review nothing can be swapped, and a post that broke stops the approval', async () => {
  const { db, lib, a, staff, lead, id, pages } = await sent()
  assert.equal(one(db, 'select status from tasks where id = ?', id).status, 'submitted')
  await assert.rejects(art.setLink(db, T0 + 2, staff, lib, a.id, { site: 'devto', url: 'https://dev.to/routerhouse/other' }, pages), { code: 'in_review' })
  assert.throws(() => art.tick(db, T0 + 2, staff, lib, a.id, { site: 'devto', step: 0, on: true }), { code: 'in_review' })
  run(db, "update article_posts set state = 'wrong' where article_id = ? and site = 'devto'", a.id)
  assert.throws(() => c.decideTask(db, T0 + 3, lead, id, { approve: true }), { code: 'not_verified' })
})
test('sent back: the address can be checked again and the task goes to review again', async () => {
  const { db, lib, a, staff, lead, id, pages } = await sent()
  c.decideTask(db, T0 + 3, lead, id, { approve: false, reason: 'Wrong cover on DEV.' })
  await art.setLink(db, T0 + 4, staff, lib, a.id, { site: 'devto', url: POSTS.devto }, pages)
  assert.equal(one(db, 'select status from tasks where id = ?', id).status, 'submitted')
})
test('a post that breaks after the approval shows as a repair and can be repaired; one by hand is read again too', async () => {
  const { db, lib, a, staff, lead, id, pages } = await sent()
  run(db, "update article_posts set state = 'hand' where site = 'medium'")
  c.decideTask(db, T0 + 3, lead, id, { approve: true })
  assert.equal(art.view(db, T0 + 4, staff, lib, a.id).state, 'done')
  await art.recheck(db, T0 + 8 * DAY, lib, web({ ...Object.fromEntries(Object.values(POSTS).map((u) => [u, SITE_POST()])), [POSTS.medium]: 404 }))
  assert.equal(art.view(db, T0 + 8 * DAY, staff, lib, a.id).state, 'repair')
  await art.setLink(db, T0 + 8 * DAY, staff, lib, a.id, { site: 'medium', url: POSTS.medium }, pages)
  assert.equal(art.view(db, T0 + 8 * DAY, staff, lib, a.id).state, 'done')
})
test('no text without its reviews: ticks and addresses are refused when the pack is gone', async () => {
  const { db, a, owner } = await setup()
  assert.throws(() => art.tick(db, T0, owner, library(null), a.id, { site: 'devto', step: 0, on: true }), { code: 'not_ready' })
})
test('a table in a text is copied as a table', () => assert.match(toHtml('| A | B |\n| --- | --- |\n| 1 | <b> |'), /<tr><th>A<\/th><th>B<\/th><\/tr><tr><td>1<\/td><td>&lt;b&gt;<\/td><\/tr>/))

test('an approved article is not paid per task, and says so to the people it concerns', async () => {
  const { db, lib, a, owner, lead, staff, other, id } = await sent()
  pay.setPlans(db, T0, owner, [staff.id], { schedule: 'per_task', amountType: 'per_task', amountUsd: 18, holdDays: 0 })
  run(db, "update members set payout_wallet = '0x1111111111111111111111111111111111111111', payout_wallet_at = 1 where id = ?", staff.id)
  c.decideTask(db, T0 + 3, lead, id, { approve: true })
  const now = T0 + 2 * DAY
  const cents = () => { const p = pay.previewRun(db, now, owner, '2026-12-30'); return [...p.lines, ...p.held].filter((l) => l.memberId === staff.id).reduce((n, l) => n + (l.cents ?? 0), 0) }
  assert.equal(cents(), 0, 'only the article is approved: nothing to pay')
  run(db, "insert into tasks (template, title, product, created_by, created_at, assignee_id, status, decided_at) values ('custom', 'A normal task', 'routerhouse', ?, ?, ?, 'approved', ?)", owner.id, T0, staff.id, T0 + 4)
  assert.equal(cents(), 1800, 'a normal task still counts')
  assert.deepEqual([art.view(db, now, staff, lib, a.id).unpaid, art.view(db, now, other, lib, a.id).unpaid], [true, false])
})

/* ------------------------------------------------- found by the second read */
test('a repair stays open until its new post is checked, and a lead can still say yes or no', async () => {
  const { db, lib, a, staff, lead, id, pages } = await sent()
  c.decideTask(db, T0 + 3, lead, id, { approve: true })
  run(db, "update article_posts set state = 'wrong' where site = 'hashnode'")
  const strange = 'https://stranger.hashnode.dev/x-1'
  await art.setLink(db, T0 + 4, staff, lib, a.id, { site: 'hashnode', url: strange }, web({ [strange]: SITE_POST() }))
  const v = art.view(db, T0 + 5, staff, lib, a.id)
  assert.deepEqual([v.state, v.waitsLead, v.rows.find((r) => r.site === 'hashnode').post.state], ['repair', true, 'unread'])
  assert.equal(art.confirm(db, T0 + 6, lead, lib, a.id, { site: 'hashnode', ok: false }).waitsLead, false)
  await art.setLink(db, T0 + 7, staff, lib, a.id, { site: 'hashnode', url: POSTS.hashnode }, pages)
  assert.equal(art.view(db, T0 + 8, staff, lib, a.id).state, 'done')
})
test('a repair has its form while the text is being renewed, and a finished task goes to review once the pack is back', async () => {
  const w = await sent()
  const { db, lib, a, staff, lead, id } = w
  run(db, "update tasks set status = 'open' where id = ?", id)
  art.sweep(db, T0 + 2, library(null))
  assert.equal(one(db, 'select status from tasks where id = ?', id).status, 'open', 'no pack: it waits')
  art.sweep(db, T0 + 3, lib)
  assert.equal(one(db, 'select status from tasks where id = ?', id).status, 'submitted')
  c.decideTask(db, T0 + 4, lead, id, { approve: true })
  run(db, "update article_posts set state = 'wrong' where site = 'devto'")
  const v = art.view(db, T0 + 5, staff, library(null), a.id)
  assert.deepEqual([v.state, v.rows.find((r) => r.site === 'devto').mayWrite], ['repair', true])
})
test('sent back stays sent back: the hourly look does not send it in again', async () => {
  const { db, lib, lead, id } = await sent()
  c.decideTask(db, T0 + 3, lead, id, { approve: false, reason: 'Wrong cover on DEV.' })
  art.sweep(db, T0 + 4, lib)
  assert.equal(one(db, 'select status from tasks where id = ?', id).status, 'rejected')
})
test('a row of a site the article no longer goes to does not stop the approval', async () => {
  const { db, a, owner, lead, staff, id } = await sent()
  run(db, "insert into article_posts (article_id, site, live_url, url_key, state, checked_at, by_id, at) values (?, 'oldsite', 'https://old.example/x', 'old', 'wrong', 1, ?, 1)", a.id, staff.id)
  assert.throws(() => c.decideTask(db, T0 + 3, lead, id, { approve: true }), { code: 'not_verified' })
  art.sweep(db, T0 + 4, library(goodPack()))
  c.decideTask(db, T0 + 5, lead, id, { approve: true })
  assert.equal(art.view(db, T0 + 6, owner, library(goodPack()), a.id).state, 'done')
})
test('a blocked site does not hide a wrong account, and a front page is not a post', async () => {
  const site = (id) => art.SITES.find((s) => s.id === id)
  const r = await art.readPost('https://dev.to/stranger/x', site('devto'), { url: URL1, account: 'https://dev.to/routerhouse' }, ['x'], web({ 'https://dev.to/stranger/x': 403 }))
  assert.deepEqual([r.state, r.note.includes('https://dev.to/routerhouse')], ['wrong', true])
  for (const [id, u] of Object.entries(POSTS)) assert.ok(art.isPost(u, site(id)), u)
  for (const [id, u] of [['tumblr', 'https://www.tumblr.com/routerhouse'], ['tumblr', 'https://routerhouse.tumblr.com/archive'], ['devto', 'https://dev.to/routerhouse'], ['medium', 'https://medium.com/@routerhouse'], ['hashnode', 'https://hashnode.com/@routerhouse'], ['hashnode', 'https://routerhouse.hashnode.dev/'], ['substack', 'https://routerhouse.substack.com/archive']]) assert.ok(!art.isPost(u, site(id)), u)
  assert.ok(art.isPost('https://routerhouse.hashnode.dev/x-1', site('hashnode')))
})
test('a day that does not exist is a problem of the pack, not a crash', () => {
  for (const d of ['2026-13-01', '2026-02-31']) {
    const t = { ...texts, substack: { ...texts.substack, figuresOf: d } }
    assert.ok(packProblems(goodPack({ texts: t }), { sites: art.SITES, files: FILES }).some((x) => /nobody checked/.test(x)), d)
    assert.equal(namesDay('any text', '2026-13-01'), false)
  }
})

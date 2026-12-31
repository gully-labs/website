// Articles on other sites (node --test team/scripts/test-articles.mjs). No network: fetch and DNS are faked.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import * as art from '../server/articles.mjs'
import { packProblems, productHits, sha256, siteText, textSha, toHtml } from '../server/articlepack.mjs'
import * as c from '../server/core.mjs'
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
<entry><title>Elsewhere</title><link rel="alternate" href="https://evil.example/x/"/><published>2026-12-20T00:00:00Z</published></entry></feed>`
const BLOG = { 'https://blog.routerhouse.xyz/': '<link rel="alternate" type="application/atom+xml" href="/feed.xml">', 'https://blog.routerhouse.xyz/feed.xml': atom }

const png = (w, h) => { const b = Buffer.alloc(33); b.write('\x89PNG', 0, 'latin1'); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return b }
const STILL = png(1920, 1080)
const texts = Object.fromEntries(['medium', 'hashnode', 'devto', 'substack', 'tumblr'].map((s) => [s, { title: 'What the plans give you', text: `Quotes need no key.\n\n- one\n- two`, tags: ['defi'] }]))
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
  const read = (html, s = site, u = at, more = {}) => art.readPost(u, s, { url: URL1 }, ['Plans: free & paid'], web({ [u]: html, ...more }))
  assert.deepEqual((await read(SITE_POST())).checks, { title: true, link: true, original: true })
  assert.equal((await read(SITE_POST())).state, 'live')
  assert.match((await read(SITE_POST({ canonical: at }))).note, /original address is not ours/)
  assert.match((await read(SITE_POST({ link: 'https://blog.routerhouse.xyz.evil.io/plans/' }))).note, /no link to our article/)
  assert.match((await read(SITE_POST({ title: 'Other' }))).note, /title is not on the page/)
  assert.equal((await read(404)).state, 'wrong')
  const tum = art.SITES.find((s) => s.id === 'tumblr')
  const wrapped = await read(SITE_POST({ canonical: 'https://www.tumblr.com/x/1', link: `https://href.li/?z=${encodeURIComponent(URL1)}` }), tum, 'https://www.tumblr.com/routerhouse/1/plans')
  assert.deepEqual([wrapped.state, wrapped.checks], ['live', { title: true, link: true }], 'a site without the field is not asked for it, and a wrapped link counts')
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
  assert.equal(one(db, "select state from article_posts where site = 'hashnode'").state, 'live')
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
  for (const s of art.SITES.filter((x) => x.id !== 'linkedin')) for (const t of ['dark', 'light']) assert.ok(art.siteMarkFile(s.id, t), `${s.id} ${t}`)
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

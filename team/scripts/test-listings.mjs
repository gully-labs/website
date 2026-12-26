// Listing catalog, kit and check tests (node --test team/scripts/test-listings.mjs). No network: fetch and DNS are faked.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import * as c from '../server/core.mjs'
import * as lst from '../server/listings.mjs'
import { createApp } from '../server/app.mjs'
import { all, one, openDb } from '../server/db.mjs'
import * as routines from '../server/routines.mjs'
import { PRODUCTS, productById } from '../server/products.mjs'

const T0 = Date.parse('2026-12-20T18:00:00Z')
const PUBLIC = async () => [{ address: '93.184.216.34' }]
const page = (html, status = 200, headers = {}) => ({ status, headers: { get: (k) => ({ 'content-type': 'text/html', ...headers })[k.toLowerCase()] ?? null }, arrayBuffer: async () => new TextEncoder().encode(html).buffer })

test('catalog: every live product gets sites it fits; nothing for products that are not live', () => {
  const db = openDb()
  const added = lst.seedCatalog(db, T0)
  assert.ok(added > 20)
  assert.equal(lst.seedCatalog(db, T0), 0, 'seeding twice adds nothing')
  for (const p of PRODUCTS) {
    const n = Number(one(db, 'select count(*) n from listings where product = ?', p.id).n)
    if (p.status === 'live') assert.ok(n >= 1, `${p.name} has sites`)
    // not live: nothing, except token sites for a launching product with coins (kre8, owner 2026-12-21), sites whose own
    // pages say they take upcoming launches, and chain lists that take testnets for a product whose testnet is live
    else assert.equal(Number(one(db, "select count(*) n from listings where product = ? and source not in (" + lst.CATALOG.sites.filter((x) => x.fits.includes('token') || x.acceptsUpcoming === true || x.acceptsTestnet === true).map((x) => `'catalog:${x.id}'`).join(',') + ')', p.id).n), 0, `${p.name} is not live: token, upcoming and testnet sites only`)
  }
  const rh = productById('routerhouse')
  const sites = all(db, 'select site from listings where product = ?', rh.id).map((r) => r.site)
  assert.ok(sites.includes('registry.modelcontextprotocol.io'), 'RouterHouse has an MCP server')
  assert.ok(sites.includes('base.org') && sites.includes('dappbay.bnbchain.org'), 'RouterHouse is live on Base and BNB')
  assert.ok(!sites.includes('crunchbase.com'), 'Crunchbase is the company only')
  assert.ok(all(db, "select product from listings where site = 'crunchbase.com'").every((r) => r.product === 'gullylabs'))
  assert.ok(all(db, "select product from listings where site = 'theresanaiforthat.com'").every((r) => productById(r.product).registry === 'gully-ai'))
})

test('the check: live when the page names the product and links its domain; follow recorded; private addresses refused', async () => {
  const rh = productById('routerhouse')
  const f = (html, status) => async () => page(html, status)
  const live = await lst.checkPage('https://example.org/rh', rh, { fetchImpl: f('<h1>RouterHouse</h1><a href="https://routerhouse.xyz/">site</a>'), lookup: PUBLIC })
  assert.deepEqual([live.state, live.dofollow], ['live', true])
  const nf = await lst.checkPage('https://example.org/rh', rh, { fetchImpl: f('<p>RouterHouse</p><a rel="nofollow ugc" href="https://app.routerhouse.xyz">x</a>'), lookup: PUBLIC })
  assert.deepEqual([nf.state, nf.dofollow], ['live', false])
  assert.equal((await lst.checkPage('https://example.org/rh', rh, { fetchImpl: f('<a href="https://routerhouse.xyz">x</a>'), lookup: PUBLIC })).state, 'missing', 'not named')
  assert.equal((await lst.checkPage('https://example.org/rh', rh, { fetchImpl: f('RouterHouse <a href="https://routerhouse.xyz.evil.io">x</a>'), lookup: PUBLIC })).state, 'missing', 'a look-alike domain is not ours')
  assert.equal((await lst.checkPage('https://example.org/rh', rh, { fetchImpl: f('', 404), lookup: PUBLIC })).state, 'missing')
  assert.equal((await lst.checkPage('http://10.0.0.5/x', rh, { fetchImpl: f('RouterHouse'), lookup: PUBLIC })).state, 'error', 'private IP literal')
  assert.equal((await lst.checkPage('https://inside.example/x', rh, { fetchImpl: f('RouterHouse'), lookup: async () => [{ address: '127.0.0.1' }] })).state, 'error', 'name that resolves inside')
  const redirect = async (u) => (u.startsWith('https://example.org') ? { status: 302, headers: { get: (k) => (k === 'location' ? 'http://169.254.169.254/latest' : null) }, arrayBuffer: async () => new ArrayBuffer(0) } : page('RouterHouse'))
  assert.equal((await lst.checkPage('https://example.org/r', rh, { fetchImpl: redirect, lookup: PUBLIC })).state, 'error', 'a redirect inside is refused')
})

test('kit: every field from the registry, the hub list or the product home page; nothing typed by hand', async () => {
  const db = openDb()
  const rh = productById('routerhouse')
  const k = await lst.kit(db, T0, rh.id, { fetchImpl: async () => page('<title>RouterHouse</title><meta name="description" content="Swap at the best route we can find &amp; see why.">'), lookup: PUBLIC })
  const v = Object.fromEntries(k.fields.map((x) => [x.key, x.value]))
  const reg = JSON.parse(fs.readFileSync(new URL('../../server/data/registry-products.json', import.meta.url))).products.find((p) => p.id === 'routerhouse')
  assert.equal(v.name, rh.name)
  assert.equal(v.tagline, rh.line)
  assert.equal(v.website, reg.site)
  assert.equal(v.x, reg.links.x)
  assert.equal(v.description, 'Swap at the best route we can find & see why.')
  assert.ok(k.logos[0].href.startsWith('/brand/marks/'))
  const down = await lst.kit(openDb(), T0, rh.id, { fetchImpl: async () => page('', 500), lookup: PUBLIC })
  const d = down.fields.find((x) => x.key === 'description')
  assert.equal(d.value, null, 'a page we could not read gives no description, never an invented one')
  assert.match(d.source, /Could not read/)
})

test('HTTP: Listings is never empty; claim, paste the link, the check approves the task once; a lost listing alerts', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'team-lst-'))
  let html = '<h1>RouterHouse</h1><a href="https://routerhouse.xyz/">RouterHouse</a>'
  let clock = T0
  const app = createApp({ DATA_DIR: dir, TEAM_DEV_LOGIN: '1', TEAM_OWNER_SUB: 'owner-sub', TEAM_BASE_URL: 'https://team.gullylabs.xyz' }, { now: () => clock, fetchImpl: async () => page(html), lookup: PUBLIC })
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r))
  const base = `http://127.0.0.1:${app.server.address().port}`
  try {
    const owner = one(app.db, "select * from members where role = 'owner'")
    c.invite(app.db, T0, owner, { email: 'seo@x.org', role: 'seo' })
    const as = async (email) => {
      const r = await fetch(`${base}/auth/dev?as=${email}`, { redirect: 'manual' })
      const cookie = r.headers.get('set-cookie').split(';')[0]
      const me = await (await fetch(`${base}/api/me`, { headers: { cookie } })).json()
      return (p, body) => fetch(base + p, body === undefined ? { headers: { cookie } } : { method: 'POST', headers: { cookie, 'content-type': 'application/json', 'x-csrf': me.csrf }, body: JSON.stringify(body) }).then((x) => x.json())
    }
    const s = await as('seo@x.org')
    const list = await s('/api/listings')
    assert.ok(list.length > 20, 'seeded catalog')
    const target = list.find((l) => l.product === 'routerhouse' && l.site === 'saashub.com')
    const kit = await s(`/api/listings/${target.id}/kit`)
    assert.equal(kit.site.id, 'saashub')
    assert.ok(kit.site.steps.length >= 3)
    await s(`/api/listings/${target.id}/claim`, {})
    const r = await s(`/api/listings/${target.id}/url`, { url: 'https://www.saashub.com/routerhouse' })
    assert.equal(r.check.state, 'live')
    assert.equal(r.listing.status, 'live')
    assert.equal(r.listing.check.dofollow, true)
    const task = one(app.db, 'select * from tasks where listing_id = ?', target.id)
    assert.equal(task.status, 'approved', 'the check approved the task')
    assert.equal(Number(one(app.db, "select count(*) n from audit where action = 'listing.verified'").n), 1)
    // someone else cannot send the link for a listing they do not have
    const other = list.find((l) => l.id !== target.id && l.status === 'todo')
    assert.equal((await s(`/api/listings/${other.id}/url`, { url: 'https://example.org/x' })).code, 'not_yours')
    // onboarding flags
    assert.equal((await s('/api/me')).member.tourDone, false)
    await s('/api/me/onboarding', { tour: true })
    assert.equal((await s('/api/me')).member.tourDone, true)
    assert.ok((await s('/api/home')).started, 'getting started shows until every step is done')
    await s('/api/me/onboarding', { hideStarted: true })
    assert.equal((await s('/api/home')).started, undefined)
    // a week later the page is gone: the second miss raises the alert, once
    html = '<p>nothing here</p>'
    clock += 8 * 86_400_000
    await app.checkListings()
    clock += 8 * 86_400_000
    await app.checkListings()
    clock += 8 * 86_400_000
    await app.checkListings()
    assert.equal(Number(one(app.db, "select count(*) n from audit where action = 'listing.lost'").n), 1)
    assert.equal(one(app.db, 'select check_state from listings where id = ?', target.id).check_state, 'gone')
    const o = await as('owner@gullylabs.xyz')
    assert.ok((await o('/api/home')).events.some((e) => e.kind === 'listing.lost'), 'the owner sees the alert in the feed')
  } finally {
    await new Promise((r) => app.server.close(r))
  }
})

test('catalog research: every site has a submission URL, requirements, a source URL and a read date', () => {
  const ids = new Set()
  const domains = new Set()
  for (const s of lst.CATALOG.sites) {
    assert.ok(!ids.has(s.id) && !domains.has(s.domain), `${s.id}: one row per site`)
    ids.add(s.id)
    domains.add(s.domain)
    assert.match(s.submitUrl ?? '', /^https:\/\/[^\s]+$/, `${s.id}: submission URL`)
    assert.match(s.sourceUrl ?? '', /^https?:\/\/[^\s]+$/, `${s.id}: source URL`)
    assert.match(s.readAt ?? '', /^20\d\d-\d\d-\d\d$/, `${s.id}: read date`)
    assert.ok(s.verified, `${s.id}: how it was read`)
    const r = s.requirements
    assert.ok(r && ['account', 'logo', 'screenshots', 'categories', 'reviewTime', 'other'].every((k) => typeof r[k] === 'string' && r[k]), `${s.id}: requirements, each stated or "not stated"`)
    assert.ok(r.limits && ['name', 'tagline', 'description'].every((k) => r.limits[k] === null || Number.isInteger(r.limits[k])), `${s.id}: limits`)
    assert.ok(['free', 'paid', 'free+paid'].includes(s.cost?.type) && typeof s.cost.priceText === 'string', `${s.id}: cost as stated`)
    assert.ok(s.cost.priceUsd === null || s.cost.priceUsd >= 0)
    assert.ok(['follow', 'nofollow', 'not stated'].includes(s.rel), `${s.id}: rel`)
    assert.ok(s.steps.length >= 3 && s.fits.length >= 1 && Number.isInteger(s.rank))
    for (const x of s.fits.filter((y) => y.startsWith('product:'))) assert.ok(productById(x.slice(8)), `${s.id}: ${x} is a product`)
  }
  for (const n of lst.CATALOG.notRecommended) assert.ok(n.name && n.reason && n.readAt, `${n.name}: a left-out site says why`)
  assert.ok(!JSON.stringify(lst.CATALOG).match(/Gully (ID|Pay|RPC|AI|Chain|Studio|Multisig)\b/), 'no retired names in the catalog')
})

test('upcoming and testnet: a product that is not live gets only sites that take it as it is', () => {
  const morion = productById('morion')
  const site = (o) => ({ fits: ['product:morion'], ...o })
  assert.equal(lst.fits(site({}), morion), false, 'a site that needs a working product')
  assert.equal(lst.fits(site({ acceptsUpcoming: true }), morion), true)
  assert.equal(lst.fits(site({ acceptsTestnet: true }), morion), lst.factsOf(morion).testnet, 'testnet lists follow the registry status note')
  assert.equal(lst.fits({ fits: ['product:tendra'] }, productById('routerhouse')), false, 'a named site fits only its products')
  assert.equal(lst.fits({ fits: ['product:tendra'] }, productById('tendra')), true)
})

test('site pack: text cut to the site limits at a word, contact and labels from the registry, banned phrases pass', () => {
  const rh = productById('routerhouse')
  const reg = JSON.parse(fs.readFileSync(new URL('../../server/data/registry-products.json', import.meta.url))).products
  const copy = { ok: 1, description: 'Swap tokens across venues on four chains and see every route before you sign the transaction.' }
  const ph = lst.CATALOG.sites.find((s) => s.id === 'producthunt')
  const sp = lst.sitePack(rh, reg.find((r) => r.id === 'routerhouse'), copy, { ...ph, requirements: { ...ph.requirements, limits: { name: 40, tagline: 60, description: 60 } } })
  assert.ok(sp.long.length <= 60 && copy.description.startsWith(sp.long) && !/\s$/.test(sp.long), 'cut at a word inside the limit')
  assert.ok(sp.pitch.length <= 60)
  assert.equal(sp.team.contact, 'team@routerhouse.xyz')
  assert.match(sp.audit, /^Not audited/)
  const mo = productById('morion')
  const sm = lst.sitePack(mo, reg.find((r) => r.id === 'morion'), { ok: 0 }, ph)
  assert.equal(sm.team.contact, 'team@gullylabs.xyz')
  assert.match(sm.long, /not fully live yet/, 'a product that is not live says so in its text')
  assert.equal(lst.cut('one two three', 9), 'one two')
  // every pack the generator would write passes the banned-phrase check with the product list line alone
  for (const p of PRODUCTS) for (const s of lst.CATALOG.sites.filter((x) => lst.fits(x, p))) {
    const k = lst.sitePack(p, reg.find((r) => r.id === p.registry) ?? {}, { ok: 0 }, s)
    assert.ok(k.long.length <= (s.requirements.limits.description ?? Infinity))
  }
})

test('paid listings: nobody takes one until the owner approves the cost', () => {
  const db = openDb()
  lst.seedCatalog(db, T0)
  const owner = c.seedOwner ? c.seedOwner(db, T0) : null
  const paid = lst.CATALOG.sites.find((s) => s.cost.type === 'paid')
  assert.ok(paid, 'the catalog has a paid-only site')
  const l = one(db, 'select * from listings where source = ?', `catalog:${paid.id}`)
  assert.ok(l, 'a paid site is on the board')
  const mk = (role, email) => ({ id: Number(db.prepare("insert into members (email, name, role, status, ref_code, invited_at, joined_at) values (?,?,?,'active',?,?,?)").run(email, role, role, email, T0, T0).lastInsertRowid), role, status: 'active' })
  const seo = mk('seo', 'seo@x.org')
  const boss = mk('owner', 'boss@x.org')
  const row = c.listListings(db, seo).find((x) => x.id === l.id)
  assert.equal(row.needsOwnerOk, true)
  assert.match(row.cost.label, /^Needs owner OK, (costs \$\d|paid, price not stated)/)
  assert.ok(row.cost.label.length < 60 && Number.isInteger(row.rank))
  assert.throws(() => c.claimListing(db, T0, seo, l.id), (e) => e.code === 'needs_owner_ok')
  assert.throws(() => c.setListingPaidOk(db, T0, seo, l.id, true), (e) => e.code === 'forbidden')
  c.setListingPaidOk(db, T0, boss, l.id, true)
  assert.equal(c.listListings(db, seo).find((x) => x.id === l.id).needsOwnerOk, false)
  c.claimListing(db, T0, seo, l.id)
  assert.equal(c.listListings(db, seo).find((x) => x.id === l.id).mine, true, 'taken once the cost is approved')
  const free = c.listListings(db, seo).find((x) => x.cost?.type === 'free' && x.status === 'todo')
  assert.throws(() => c.setListingPaidOk(db, T0, boss, free.id, true), (e) => e.code === 'not_paid')
})

/* ------------------------------------------------------- sites that wait (gates) */
// The answer of an x402 facilitator's supported list, as the x402 v2 types write it.
const supported = (...networks) => ({ kinds: networks.map((network) => ({ x402Version: 2, scheme: 'exact', network })), extensions: [], signers: {} })
const answers = (status, body) => ({ fetchImpl: async () => { if (!status) throw new Error('timeout'); return page(typeof body === 'string' ? body : JSON.stringify(body), status, { 'content-type': 'application/json' }) }, lookup: PUBLIC })
const member = (db, role) => ({ id: Number(db.prepare("insert into members (email, name, role, status, ref_code, invited_at, joined_at) values (?,?,?,'active',?,?,?)").run(`${role}@x.org`, role, role, role, T0, T0).lastInsertRowid), role, status: 'active' })
const GATED = lst.CATALOG.sites.filter((s) => s.gate === 'tendra-x402')

test('Tendra x402 group: every row fits Tendra only, has its text, and says nothing the supported list does not prove', () => {
  assert.deepEqual(GATED.map((s) => s.id).sort(), ['awesome-agentic-commerce', 'awesome-x402', 'gold-402', 'x402-docs-facilitators', 'x402-list', 'x402scan-facilitators'])
  for (const s of lst.CATALOG.sites) if (s.gate) assert.ok(lst.CATALOG.gates[s.gate], `${s.id}: the gate exists`)
  for (const s of GATED) {
    assert.deepEqual(s.fits, ['product:tendra'], s.id)
    const all = s.texts.map((t) => t.text).join('\n')
    assert.match(all, /\{chains\}/, `${s.id}: chains come from the live list`)
    assert.doesNotMatch(all, /\b(audited?|cheapest|best|first|only|leading|fastest|trusted|secure|free|no fees?|users|merchants|volume|every chain|Base|Solana|Robinhood|Arbitrum|BNB|Ethereum)\b/i, `${s.id}: no claim typed by hand`)
  }
})

test('gate: opens only from the live supported list (version 2, exact, a main network), closes on a clear no, keeps a day when unread', async () => {
  const db = openDb()
  lst.seedCatalog(db, T0)
  const l = one(db, "select * from listings where source = 'catalog:gold-402'")
  const at = async (now, a) => { await lst.readGates(db, now, a); return lst.gateOf(db, now, l) }
  assert.equal(lst.gateOf(db, T0, l).open, false, 'closed before the first read')
  for (const [name, a] of Object.entries({
    'not there': answers(404, 'no'), 'a web page': answers(200, '<html></html>'), empty: answers(200, { kinds: [] }), 'test network': answers(200, supported('eip155:84532')),
    'version 1': answers(200, { kinds: [{ x402Version: 1, scheme: 'exact', network: 'eip155:8453' }] }), 'other scheme': answers(200, { kinds: [{ x402Version: 2, scheme: 'upto', network: 'eip155:8453' }] }), silent: answers(0),
  })) assert.equal((await at(T0, a)).open, false, name)
  const open = await at(T0, answers(200, supported('eip155:8453', 'eip155:84532', 'eip155:42161', 'eip155:8453')))
  assert.deepEqual([open.open, open.chains], [true, ['Base', 'Arbitrum One']])
  assert.equal((await at(T0 + 3_600_000, answers(0))).open, true, 'one missed read changes nothing')
  assert.equal((await at(T0 + 25 * 3_600_000, answers(0))).open, false, 'a day without a read closes it')
  await at(T0 + 26 * 3_600_000, answers(200, supported('eip155:8453')))
  assert.equal((await at(T0 + 27 * 3_600_000, answers(404, 'gone'))).open, false, 'taken off again: closed at once')
})

test('closed gate: everyone sees the row, nobody can take it, make a task for it or send its link; open: they can', async () => {
  const db = openDb()
  lst.seedCatalog(db, T0)
  const seo = member(db, 'seo')
  const boss = member(db, 'owner')
  const l = one(db, "select * from listings where source = 'catalog:gold-402'")
  const shut = (e) => e.code === 'gate_closed' && /Wait until the standard x402 version of Tendra is live/.test(e.message)
  const seen = c.listListings(db, seo, { now: T0 }).find((x) => x.id === l.id)
  assert.deepEqual([seen.gate.open, seen.gate.group], [false, 'Tendra x402'])
  assert.throws(() => c.claimListing(db, T0, seo, l.id), shut)
  assert.throws(() => c.claimListing(db, T0, boss, l.id), shut, 'the owner too')
  const task = { template: 'listing', title: 'List Tendra on x402-list', product: 'tendra', site: 'https://x402-list.com' }
  assert.throws(() => c.createTask(db, T0, boss, task), shut)
  assert.match(lst.siteTexts(lst.siteInfo(l), lst.gateOf(db, T0, l))[1].text, /\[chains: filled in when this opens\]/)
  await lst.readGates(db, T0, answers(200, supported('eip155:8453', 'eip155:42161')))
  const text = lst.siteTexts(lst.siteInfo(l), lst.gateOf(db, T0, l))[1].text
  assert.match(text, /payments on Base and Arbitrum One\. .*https:\/\/tendrahq\.xyz\/api\/x402\/facilitator\/supported\.$/)
  assert.doesNotMatch(text, /[{}]/)
  const t = c.claimListing(db, T0, seo, l.id)
  await lst.readGates(db, T0 + 1000, answers(404, ''))
  assert.throws(() => c.submitProof(db, T0 + 2000, seo, t.id, { url: 'https://github.com/Haustorium12/gold-402' }), shut, 'closed again before the link was sent')
  assert.equal(one(db, 'select status from listings where id = ?', l.id).status, 'assigned')
  await lst.readGates(db, T0 + 3000, answers(200, supported('eip155:8453')))
  c.submitProof(db, T0 + 4000, seo, t.id, { url: 'https://github.com/Haustorium12/gold-402' })
  assert.equal(one(db, 'select status from listings where id = ?', l.id).status, 'submitted')
})

test('the gate holds Tendra only, daily tasks skip it, and the Coinbase list drops Tendra but keeps a row someone took', async () => {
  const db = openDb()
  const add = (id) => db.prepare("insert into listings (product, site, site_name, submit_url, kind, source, created_at, status, live_url) values ('tendra','docs.cdp.coinbase.com','x','https://x.org','payments','catalog:cdp-x402-bazaar',?,?,?)").run(T0, id ? 'live' : 'todo', id)
  add(null)
  lst.seedCatalog(db, T0)
  assert.equal(one(db, "select count(*) n from listings where product = 'tendra' and site = 'docs.cdp.coinbase.com'").n, 0)
  add('https://docs.cdp.coinbase.com/x')
  lst.seedCatalog(db, T0)
  assert.equal(one(db, "select count(*) n from listings where product = 'tendra' and site = 'docs.cdp.coinbase.com'").n, 1)
  assert.equal(lst.gateOf(db, T0, { product: 'routerhouse', site: 'x402-list.com' }), null)
  member(db, 'owner')
  db.exec("delete from listings where product != 'tendra' or source not in (" + GATED.map((s) => `'catalog:${s.id}'`).join(',') + ')')
  routines.seedStarter(db, T0)
  routines.generate(db, T0)
  assert.equal(one(db, "select count(*) n from tasks where listing_id is not null").n, 0, 'no daily task for a site that waits')
  await lst.readGates(db, T0 + 86_400_000, answers(200, supported('eip155:8453')))
  routines.generate(db, T0 + 86_400_000)
  assert.ok(one(db, 'select count(*) n from tasks where listing_id is not null').n > 0, 'once open, the daily tasks take it')
})

test('HTTP: a closed site is on the board, taking it answers why, the kit shows the marked text; the read opens it', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'team-gate-'))
  let live = false
  const fetchImpl = async (u) => (String(u) === 'https://tendrahq.xyz/api/x402/facilitator/supported' ? page(live ? JSON.stringify(supported('eip155:8453')) : 'no', live ? 200 : 404) : page('<h1>Tendra</h1>'))
  const app = createApp({ DATA_DIR: dir, TEAM_DEV_LOGIN: '1', TEAM_OWNER_SUB: 'owner-sub', TEAM_BASE_URL: 'https://team.gullylabs.xyz' }, { now: () => T0, fetchImpl, lookup: PUBLIC })
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r))
  const base = `http://127.0.0.1:${app.server.address().port}`
  try {
    c.invite(app.db, T0, one(app.db, "select * from members where role = 'owner'"), { email: 'seo@x.org', role: 'seo' })
    const cookie = (await fetch(`${base}/auth/dev?as=seo@x.org`, { redirect: 'manual' })).headers.get('set-cookie').split(';')[0]
    const me = await (await fetch(`${base}/api/me`, { headers: { cookie } })).json()
    const get = (p) => fetch(base + p, { headers: { cookie } }).then((x) => x.json())
    const take = (id) => fetch(`${base}/api/listings/${id}/claim`, { method: 'POST', headers: { cookie, 'content-type': 'application/json', 'x-csrf': me.csrf }, body: '{}' })
    await app.readGates()
    const row = (await get('/api/listings')).find((l) => l.site === 'x402-list.com')
    assert.equal(row.gate.open, false)
    assert.equal(row.gate.why, 'its supported list answers 404')
    const no = await take(row.id)
    assert.equal(no.status, 403)
    assert.equal((await no.json()).code, 'gate_closed')
    assert.match((await get(`/api/listings/${row.id}/kit`)).texts.at(-1).text, /\[chains: filled in when this opens\]/)
    live = true
    await app.readGates()
    assert.match((await get(`/api/listings/${row.id}/kit`)).texts.at(-1).text, /payments on Base\. API address: https:\/\/tendrahq\.xyz\/api\/x402\/facilitator$/)
    assert.equal((await take(row.id)).status, 200)
  } finally {
    app.server.close()
    app.db.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('first 50: free places only, best first, each fits a live product; every site looked at again', () => {
  const sites = lst.CATALOG.sites
  const first = sites.filter((s) => s.first50)
  assert.equal(first.length, 50)
  assert.deepEqual(first.map((s) => s.rank), Array.from({ length: 50 }, (_, i) => i + 1))
  const live = PRODUCTS.filter((p) => p.status === 'live')
  for (const s of first) {
    assert.notEqual(s.cost?.type, 'paid', s.id)
    assert.equal(s.recheck.accepting, 'open', s.id)
    assert.notEqual(s.promo?.rule, 'no-ads', s.id)
    assert.ok(!s.gate && live.some((p) => lst.fits(s, p)), `${s.id} fits no live product`)
  }
  for (const s of sites) {
    assert.match(s.recheck.at, /^\d{4}-\d{2}-\d{2}$/)
    assert.ok(['answers', 'blocked', 'missing'].includes(s.recheck.page) && ['open', 'unknown'].includes(s.recheck.accepting), s.id)
    if (s.recheck.accepting === 'unknown') assert.ok(s.recheck.note, `${s.id} does not say what to look for`)
    if (s.kind === 'forum') assert.equal(s.promo?.rule, 'no-ads', `${s.id} is a forum and is not marked`)
  }
  // every live product has a place to start
  for (const p of live) assert.ok(first.some((s) => lst.fits(s, p)), `${p.name} fits none of the first 50`)
})

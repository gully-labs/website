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
    // not live: nothing, except token sites for a launching product with coins (kre8, owner 2026-12-21)
    else assert.equal(Number(one(db, "select count(*) n from listings where product = ? and source not in (" + lst.CATALOG.sites.filter((x) => x.fits.includes('token')).map((x) => `'catalog:${x.id}'`).join(',') + ')', p.id).n), 0, `${p.name} is not live: token sites only`)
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

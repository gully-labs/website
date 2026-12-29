// Reach gate in the repo (owner 2026-12-20: Teams in the gullylabs.xyz menus, nothing buried). node --test:
//   - the Company menu resolves from the registry and the footer catalog: a planned host is a Soon row with no link, an
//     open host is a plain link, a missing source throws (never a guessed link)
//   - every place in scripts/design/reach.json is covered by the menu or the header buttons
//   - the judge: a missing place, a Soon row that is a link or a button, fail
//   - in a real browser (skipped only when Chromium is not installed): the home page drawn here from the fixtures passes
//     the same reach check the deploy runs (scripts/design/reach-gate.mjs)
import './_retired-env.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { resolveMenu, HOME_MENU } from '../server/home-menu.mjs'
import { createHash } from 'node:crypto'
import { FILES, REACH, filesCheck, judge, reachCheck } from './design/reach-check.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'))
const menu = read('server/data/home-menu.json'), registry = read('server/data/registry-products.json'), footer = read('server/data/footer.json')
const rows = HOME_MENU.flatMap((g) => g.rows)

test('Teams and Verify follow the registry: planned = a Soon row with no link; open = a plain link', () => {
  for (const id of ['teams', 'verify']) {
    const def = menu.groups.flatMap((g) => g.rows).find((r) => r.id === id)
    assert.ok(def?.host, `${id} reads its host from the registry`)
    const h = registry.labs.hosts.find((x) => x.url === def.host)
    assert.ok(h, `${def.host} is a Gully Labs host in the vendored registry (run scripts/sync-registry-products.mjs)`)
    const r = rows.find((x) => x.id === id)
    if (h.planned) { assert.equal(r.href, null); assert.equal(r.status, 'soon') } else { assert.equal(r.href, def.host); assert.equal(r.status, 'live') }
    const open = { ...registry, labs: { ...registry.labs, hosts: registry.labs.hosts.map((x) => (x.url === def.host ? { url: x.url } : x)) } }
    const shut = { ...registry, labs: { ...registry.labs, hosts: registry.labs.hosts.map((x) => (x.url === def.host ? { url: x.url, planned: true } : x)) } }
    assert.deepEqual(((m) => [m.href, m.status])(resolveMenu(menu, open, footer).flatMap((g) => g.rows).find((x) => x.id === id)), [def.host, 'live'])
    assert.deepEqual(((m) => [m.href, m.status])(resolveMenu(menu, shut, footer).flatMap((g) => g.rows).find((x) => x.id === id)), [null, 'soon'])
  }
})

test('a row whose source is missing throws: no guessed links', () => {
  const bad = (row) => assert.throws(() => resolveMenu({ groups: [{ id: 'g', title: 'G', icon: 'box', rows: [row] }] }, registry, footer))
  bad({ id: 'a', host: 'https://nope.gullylabs.xyz/', label: 'x', line: 'y', icon: 'box' })
  bad({ id: 'b', footer: 'company/Nope', line: 'y', icon: 'box' })
  bad({ id: 'c', bot: 'NopeBot', label: 'x', line: 'y', icon: 'box' })
  bad({ id: 'd', label: 'x', line: 'y', icon: 'box' })
})

test('every row has a label, a short line, an icon the page can draw, and a link or a Soon chip', () => {
  const icons = fs.readFileSync(path.join(ROOT, 'public/gully-v2/assets/vendor/lucide-icons.js'), 'utf8')
  const ids = new Set()
  for (const g of HOME_MENU) {
    assert.ok(icons.includes(`"${g.icon}":`), `group ${g.id}: icon ${g.icon} is in public/gully-v2/assets/vendor/lucide-icons.js`)
    for (const r of g.rows) {
      assert.ok(!ids.has(r.id), `${r.id} twice`); ids.add(r.id)
      assert.ok(r.label && r.line && r.line.split(/\s+/).length <= 7, `${r.id}: label and a line of 7 words or fewer`)
      assert.ok(icons.includes(`"${r.icon}":`), `${r.id}: icon ${r.icon} is in public/gully-v2/assets/vendor/lucide-icons.js`)
      assert.ok(r.href || r.status === 'soon', `${r.id}: a link or Soon`)
      assert.ok(!r.href || !/^#|^$/.test(r.href), `${r.id}: no dead link`)
      assert.ok(!/Gully Pay|Gully ID|Gully RPC|Gully AI\b|Gully Chain|Gully Studio|Gully Multisig/.test(`${r.label} ${r.line}`), `${r.id}: no retired name`)
    }
  }
})

test('every place the reach gate requires is covered by the menu, the header buttons or the footer', () => {
  const { account } = read('server/data/home-menu.json')
  const header = ['https://x.com/Gully_Labs', 'https://app.gullylabs.xyz/', ...[account.signup, account.signin].map((x) => x.host + x.path)]
  const footerLinks = ['/terms', '/privacy', '/legal'].map((p) => `https://gullylabs.xyz${p}`)
  const abs = (h) => (h?.startsWith('/') ? `https://gullylabs.xyz${h}` : h)
  for (const r of REACH) {
    const re = new RegExp(r.href)
    const ok = r.in === 'page' ? footerLinks.some((h) => re.test(h)) : rows.some((x) => re.test(abs(x.href) ?? '') || (r.soon && x.status === 'soon' && x.href === null && x.id === r.id && re.test(x.host))) || header.some((h) => re.test(h))
    assert.ok(ok, `${r.name} (${r.id}) is not in the Company menu or the header`)
  }
})

test('the judge fails a missing place, a Soon row for a place that must be a link, and a clickable Soon row', () => {
  const req = [{ id: 'docs', name: 'Docs', href: '^https://docs\\.gullylabs\\.xyz/?$' }, { id: 'teams', name: 'Teams', href: '^https://team\\.gullylabs\\.xyz/?$', soon: true }]
  const view = (rows) => ({ rows, page: [], products: [{ id: 'p', name: 'P' }] })
  const prod = { href: 'https://p.xyz/', text: 'P line', spot: 'Products > Trade', link: true }
  const prodPhone = { ...prod, spot: 'Menu > Trade' }
  const good = judge(req, { desktop: view([prod, { href: 'https://docs.gullylabs.xyz/', spot: 'Company > Build', link: true }, { href: null, reach: 'teams', spot: 'Company > Company', link: false, soon: true, clickable: false }]), phone: view([prodPhone, { href: 'https://docs.gullylabs.xyz/', spot: 'Menu > Build', link: true }, { href: null, reach: 'teams', spot: 'Menu > Company', link: false, soon: true, clickable: false }]) })
  assert.deepEqual(good.findings, [])
  assert.equal(good.table.find((t) => t.id === 'teams').desktop, 'Company > Company (Soon, no link)')
  const missing = judge(req, { desktop: view([prod]), phone: view([prodPhone, { href: 'https://docs.gullylabs.xyz/', spot: 'Menu', link: true }, { href: null, reach: 'teams', spot: 'Menu', link: false, soon: true, clickable: true }]) })
  assert.equal(missing.findings.length, 3, JSON.stringify(missing.findings))
  const docsSoon = judge(req.slice(0, 1), { desktop: view([prod, { href: null, reach: 'docs', spot: 'x', link: false, soon: true }]), phone: view([prodPhone, { href: 'https://docs.gullylabs.xyz/', spot: 'Menu', link: true }]) })
  assert.equal(docsSoon.findings.length, 1)
  const noProduct = judge([], { desktop: view([]), phone: view([prodPhone]) })
  assert.equal(noProduct.findings.length, 1)
})

test('the home page in a real browser passes the reach gate (desktop 1440 and phone 390)', async (t) => {
  let chromium
  try { ({ chromium } = await import('playwright')) } catch { return t.skip('playwright is not installed here') }
  let browser
  try { browser = await chromium.launch() } catch { return t.skip('Chromium is not installed here (the deploy runs it on the box)') }
  const { renderCorporate } = await import('../server/corporate.mjs')
  const { shapeDoc } = await import('../server/labs-stats.mjs')
  const fx = (n) => read(`scripts/fixtures/labs-stats/${n}.json`)
  const doc = shapeDoc({
    rhVolume: fx('rh-volume'), rhAll: fx('rh-stats-all'), rh7: fx('rh-stats-7d'), rh30: fx('rh-stats-30d'), rhFills: fx('rh-fills'), rhFees: fx('rh-fees'), fees: fx('fees'),
    rhStatus: fx('rh-status'), core: fx('core-overview'), pay: fx('pay'), cairn: fx('cairn'), zayden: fx('zayden'), rpc: fx('rpc'), swoop: fx('swoop'), gid: fx('gid'),
    venues: fx('labs-stats'), oridenUp: false, rhChain: [],
  }, Date.parse('2026-12-20T04:01:00Z'))
  doc.facts = (await import('./fixtures/home-facts.mjs')).homeFacts()
  const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' }
  const server = http.createServer(async (req, res) => {
    const p = new URL(req.url, 'http://x').pathname
    if (p === '/') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(await renderCorporate('<title>Gully Labs</title>', { doc, analytics: false })) }
    if (p === '/api/labs/stats') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify(doc)) }
    const f = path.join(ROOT, 'public', path.normalize(p))
    if (!f.startsWith(path.join(ROOT, 'public')) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404); return res.end() }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] ?? 'application/octet-stream' }); res.end(fs.readFileSync(f))
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  try {
    const r = await reachCheck(browser, `http://127.0.0.1:${server.address().port}`)
    assert.deepEqual(r.findings, [], r.findings.map((f) => `${f.at}: ${f.note}`).join('\n'))
    const teams = r.table.find((x) => x.id === 'teams')
    assert.ok(teams.desktop && teams.phone, 'Teams is in the desktop Company menu and the phone menu')
  } finally { await browser.close(); server.close() }
})

test('email signature pictures: the listed files, byte for byte, and the live check says which one is missing', async () => {
  assert.deepEqual(fs.readdirSync(path.join(ROOT, 'public/brand/email')).sort(), FILES.map((f) => path.basename(f.path)).sort())
  for (const f of FILES) assert.equal(createHash('sha256').update(fs.readFileSync(path.join(ROOT, 'public', f.path))).digest('hex'), f.sha256, f.path)
  const served = fs.readFileSync(path.join(ROOT, 'server/server.mjs'), 'utf8')
  for (const f of FILES) assert.ok(served.includes(`'${path.extname(f.path)}': '${f.type}'`), `the server has no type for ${f.path}`)
  const answer = (status, type) => async () => new Response(null, { status, headers: { 'content-type': type } })
  assert.deepEqual(await filesCheck('https://x.test', FILES, async (u) => new Response(null, { headers: { 'content-type': FILES.find((f) => u.endsWith(f.path)).type } })), [])
  assert.equal((await filesCheck('https://x.test', FILES, answer(404, 'image/png'))).length, FILES.length)
  assert.equal((await filesCheck('https://x.test', FILES, answer(200, 'text/html'))).length, FILES.length) // the app shell is not a picture
})

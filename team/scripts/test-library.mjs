// Brand library: the Share kit shows a mix of products, and banners get their status from the banner manifest
// (node --test team/scripts/test-library.mjs). No network.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import zlib from 'node:zlib'
import { createLibrary, zipBytes } from '../server/library.mjs'
import { plan } from './add-banners.mjs'
import { fileProblems, uploadProblems } from './check-upload.mjs'
import { loadFacts, refusals } from './library-truth.mjs'

const CHAINS = { chains: [{ name: 'Base', ordersOpen: true }, { name: 'Kinetiq Elysium', ordersOpen: false }, { name: 'Ethereum', ordersOpen: false }, { name: 'Solana' }] }
const FACTS = loadFacts(CHAINS)

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'lib-'))
const it = (p, kind, n, status = 'draft') => ({ file: `${p}/${kind}/${n}`, kind, title: n, ext: 'gif', bytes: 3, status, source: 'laptop path' })
const product = (id, items) => ({ id, name: id, items, zip: { file: `zips/${id}.zip`, bytes: 1 } })

test('share kit: the first six files are six products when six have files, approved ones first', () => {
  const dir = tmp()
  const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g']
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ products: ids.map((id, n) => product(id, [...Array(9)].map((_, i) => it(id, i < 6 ? 'banner' : 'social', `${i}.gif`, n === 6 && i === 3 ? 'approved' : 'draft')))) }))
  const items = createLibrary(dir).shareItems()
  assert.equal(new Set(items.slice(0, 6).map((i) => i.product)).size, 6)
  assert.equal(items[0].product, 'g', 'an approved file comes before drafts')
  assert.equal(items[0].status, 'approved')
  assert.equal(new Set(items.slice(0, 7).map((i) => i.product)).size, 7)
  assert.ok(items.every((i) => !('source' in i)))
  for (const id of ids) assert.equal(items.filter((i) => i.product === id && i.kind === 'banner').length, 4, 'every product keeps its share')
})

test('banners: status and reasons come from the manifest, a changed file stops the run, other files stay', () => {
  const dir = tmp()
  fs.mkdirSync(path.join(dir, 'Peddles'))
  const body = Buffer.from('gif')
  const sha256 = crypto.createHash('sha256').update(body).digest('hex')
  for (const n of ['x.gif', 'x.png', 'y.gif', 'y.png']) fs.writeFileSync(path.join(dir, 'Peddles', n), body)
  const msg = (n, approved) => ({ id: `peddles-${n}`, productId: 'peddles', folder: 'Peddles', headline: 'Launch coins', link: 'https://peddles.xyz/', approved, reasons: approved ? [] : ['the claim was not found'], files: [{ size: '300x250', width: 300, height: 250, theme: 'dark', use: ['team'], status: 'pass', reasons: [], animated: { file: `${n}.gif`, sha256 }, static: { file: `${n}.png`, sha256 } }] })
  const lib = { generated: 'now', messages: [msg('x', true), msg('y', false)] }
  const man = { products: [product('peddles', [it('peddles', 'logo', 'l.svg'), it('peddles', 'banner', 'x.gif'), it('peddles', 'banner', 'old.gif'), it('peddles', 'video', 'v.mp4')])] }
  const { next, put } = plan(man, lib, dir, FACTS)
  const b = next.products[0].items.filter((i) => i.kind === 'banner')
  const status = Object.fromEntries(b.map((i) => [i.file.split('/')[2], i.status]))
  assert.deepEqual(status, { 'x.gif': 'approved', 'x.png': 'approved', 'y.gif': 'draft', 'y.png': 'draft', 'old.gif': 'draft' })
  assert.equal(b[0].file, 'peddles/banner/x.gif')
  assert.match(b.find((i) => i.file.endsWith('y.gif')).note, /claim was not found/)
  assert.equal(put.length, 4)
  assert.equal(next.products[0].items.filter((i) => i.kind !== 'banner').length, 2)
  lib.messages[0].files[0].animated.sha256 = 'other'
  assert.throws(() => plan(man, lib, dir, FACTS), /sha256/)
})

const why = (product, words, o = {}) => refusals({ product, kind: 'banner', name: 'a.png', words, sha256: 'x', ...o }, FACTS)
test('gate: retired names, closed chains and closed features are refused, true words pass', () => {
  assert.deepEqual(why('routerhouse', 'One quote. Our venues, compared. Base, BNB, Robinhood, Solana'), [])
  assert.match(why('routerhouse', 'Base, BNB, Robinhood, Elysium, Solana')[0], /Kinetiq Elysium, where swaps are closed/)
  assert.deepEqual(why('morionsafe', 'On Elysium, Robinhood Chain and Anubis'), [], 'another product may still be open there')
  assert.deepEqual(why('routerhouse', 'Kinetiq Elysium: Soon'), [])
  assert.match(why('routerhouse', 'Elysium: soon. More words stand between these two, far enough. Swap on Elysium')[0], /closed/, 'one honest place does not excuse another')
  for (const t of ['Gully ID', 'gully-id-kit', 'gullyid', 'HolderMaps', ['gl', 'USD'].join(''), 'gullychain.xyz']) assert.ok(why('gullylabs', t).length, t)
  assert.ok(why('zayden', 'ok', { name: 'gully_ai-logo.svg' }).length, 'the file name counts')
  assert.deepEqual(why('gullylabs', 'Gully Labs. Gully Core. Gully Security. RouterHouse paid idle'), [])
  assert.match(why('oriden', 'Add a guardian, recover your account').join(), /recovery is closed/)
  assert.match(why('tendra', 'USDC on Base and Solana').join(), /Solana is off/)
  assert.deepEqual(why('tendra', 'USDC on Solana: Soon'), [])
  assert.match(why('swoop', 'Pay per action').join(), /closed/)
  assert.match(why('peddles', 'The fastest launch, audited').join(), /never make.*audit/)
})
test('gate: a picture nobody read and a retired mark stay out, an unread chain list builds nothing', () => {
  assert.match(why('kre8', null)[0], /were not read/)
  assert.deepEqual(why('kre8', null, { kind: 'logo' }), [])
  const z = JSON.parse(fs.readFileSync(new URL('../../server/data/retired-marks.json', import.meta.url), 'utf8')).groups.find((g) => g.id === 'zayden-z').shas[0]
  assert.match(why('zayden', '', { kind: 'logo', sha256: z })[0], /retired mark/)
  for (const bad of [null, {}, { chains: [] }, { error: 'x' }]) assert.throws(() => loadFacts(bad), /chain list was not read/)
})
test('banners: a message that is no longer true does not go in, and its files in the library go out', () => {
  const dir = tmp()
  const m = { id: 'routerhouse-compare', productId: 'routerhouse', folder: 'R', headline: 'Compared', sub: 'Base, Elysium', link: 'https://routerhouse.xyz/', approved: true, reasons: [], files: [] }
  const man = { products: [product('routerhouse', [it('routerhouse', 'logo', 'l.svg'), { ...it('routerhouse', 'banner', 'c.gif', 'approved'), message: m.id }, { ...it('routerhouse', 'banner', 'k.gif', 'approved'), message: 'routerhouse-checks' }])] }
  const { next, put, refused } = plan(man, { generated: 'now', messages: [m] }, dir, FACTS)
  assert.deepEqual(next.products[0].items.map((i) => i.file.split('/')[2]), ['l.svg', 'k.gif'])
  assert.equal(put.length, 0)
  assert.match(refused[0], /routerhouse-compare: names Kinetiq Elysium/)
})
test('age: the newer of kit and banner date is shown, a check that never ran is null', () => {
  const dir = tmp()
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ builtAt: '2026-12-21T00:00:00Z', bannersAt: '2026-12-26T00:00:00Z', products: [product('a', [])] }))
  const lib = createLibrary(dir)
  for (const d of [lib.dates(), lib.summary(), lib.view('a')]) assert.deepEqual([d.builtAt, d.checkedAt], ['2026-12-26T00:00:00Z', null])
  assert.equal(createLibrary(tmp()).dates(), null)
})

test('gate: a list that is empty and a chain that says neither open nor closed stop the build', () => {
  const read = (f) => JSON.parse(fs.readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8'))
  const [registry, marks, list] = ['server/data/registry-products.json', 'server/data/retired-marks.json', 'team/data/library-truth.json'].map(read)
  assert.ok(loadFacts(CHAINS, { registry, marks, list }))
  for (const o of [{ list: { ...list, closed: [] } }, { list: { ...list, never: [] } }, { list: { ...list, swapProducts: [] } }, { marks: { groups: [] } }, { registry: { ...registry, oldNames: {} } }, { registry: { ...registry, retiredDomains: [] } }]) assert.throws(() => loadFacts(CHAINS, { registry, marks, list, ...o }), /list is empty/)
  for (const v of [null, undefined, 'false']) assert.throws(() => loadFacts({ chains: [...CHAINS.chains, { name: 'BNB Chain', ordersOpen: v }] }), /BNB Chain/)
  assert.throws(() => loadFacts({ chains: [...CHAINS.chains.slice(0, 3), { name: 'Solana', ordersOpen: null }] }), /Solana/)
  assert.match(why('kre8', ' | ', { kind: 'video' })[0], /no word was read/)
  assert.deepEqual(why('kre8', '', { kind: 'social' }), [], 'a profile picture has no words')
})
test('build: a missing folder, a folder with no file and an empty word list stage nothing', () => {
  const dir = tmp()
  fs.mkdirSync(path.join(dir, 'kit/social'), { recursive: true })
  fs.mkdirSync(path.join(dir, 'empty'))
  const pic = Buffer.from('picture')
  fs.writeFileSync(path.join(dir, 'kit/social/a.png'), pic)
  const sha = crypto.createHash('sha256').update(pic).digest('hex')
  const save = (n, v) => (fs.writeFileSync(path.join(dir, n), JSON.stringify(v)), path.join(dir, n))
  const chains = save('chains.json', CHAINS)
  const run = (sources, words) => {
    const stage = path.join(dir, 'stage')
    fs.rmSync(stage, { recursive: true, force: true })
    const r = spawnSync(process.execPath, [fileURLToPath(new URL('./build-library.mjs', import.meta.url)), '--conf', save('conf.json', { roots: {}, rules: {}, products: [{ id: 'kre8', name: 'kre8', less: 'because', sources }] }), '--chains', chains, '--words', save('words.json', words), '--stage', stage], { encoding: 'utf8' })
    return { code: r.status, staged: fs.existsSync(path.join(stage, 'manifest.json')) && JSON.parse(fs.readFileSync(path.join(stage, 'manifest.json'), 'utf8')), err: r.stderr }
  }
  const kit = { dir: path.join(dir, 'kit'), status: 'official' }
  const ok = run([kit], { [sha]: 'Your page' })
  assert.equal(ok.code, 0, ok.err)
  assert.equal(ok.staged.products[0].items.length, 1)
  assert.equal(ok.staged.products[0].less, 'because')
  for (const [sources, words] of [[[kit, { dir: path.join(dir, 'gone') }], { [sha]: 'x' }], [[kit, { dir: path.join(dir, 'empty') }], { [sha]: 'x' }], [[kit], { [sha]: '' }], [[kit], {}]]) {
    const r = run(sources, words)
    assert.equal(r.code, 1)
    assert.equal(r.staged, false)
    assert.match(r.err, /STOPPED/)
  }
})
test('upload: a product that lost more than a third needs a reason; old, broken and unread libraries are refused', () => {
  const items = (n, from = 0) => [...Array(n)].map((_, i) => ({ file: `a/logo/${i + from}`, sha256: String(i + from) }))
  const now = Date.now()
  const lib = (n, o = {}) => ({ checkedAt: new Date(now - 1000).toISOString(), products: [{ id: 'a', items: items(n), ...o }] })
  assert.deepEqual(uploadProblems(lib(6), lib(9), now), [], 'a third may go')
  assert.match(uploadProblems(lib(5), lib(9), now)[0], /a: 4 of 9 files would go/)
  assert.deepEqual(uploadProblems(lib(5, { less: 'the old kit was replaced' }), lib(9), now), [])
  assert.match(uploadProblems(lib(5, { less: ' ' }), lib(9), now)[0], /no reason/)
  assert.match(uploadProblems({ ...lib(9), products: [] }, lib(9), now)[0], /9 of 9/, 'a product that is gone')
  assert.match(uploadProblems({ ...lib(9), products: [{ id: 'a', items: items(9, 50) }] }, lib(9), now)[0], /9 of 9/, 'as many files, all others')
  assert.match(uploadProblems({ ...lib(9), checkedAt: new Date(now - 25 * 36e5).toISOString() }, lib(9), now)[0], /24 hours/)
  assert.match(uploadProblems({ ...lib(9), checkedAt: undefined }, lib(9), now)[0], /24 hours/)
  for (const live of [null, {}, { products: null }]) assert.match(uploadProblems(lib(9), live, now)[0], /not read/)
  const dir = tmp()
  fs.mkdirSync(path.join(dir, 'a/logo'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'a/logo/0'), 'changed')
  assert.deepEqual(fileProblems(lib(2), dir).map((x) => x.replace(/^\S+ /, '')), ['is not the file the manifest lists', 'is listed and not there'])
})
test('portal: no path of our machines and no note of ours reaches a member', () => {
  const dir = tmp()
  const secret = { source: '~/Desktop/MARKETING/x', note: 'WAITS-FOR-OWNER 03-APPROVALS.txt', message: 'm', sha256: 'abc' }
  const p = { ...product('a', [{ ...it('a', 'banner', 'x.gif'), ...secret }, { ...it('a', 'logo', 'l.svg', 'official'), ...secret }]), kitSource: '~/Desktop/KIT', coloursSource: 'KIT/FROZEN.md', notes: ['OUR-NOTE'], less: 'OUR-REASON', usage: ['Use it whole.'] }
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ rules: { source: '~/Desktop/RULES.txt', do: ['Do.'], dont: ['Do not.'] }, products: [p] }))
  const lib = createLibrary(dir)
  const seen = JSON.stringify([lib.view('a'), lib.shareItems(), lib.summary(), lib.dates()])
  assert.doesNotMatch(seen, /Desktop|MARKETING|OWNER|APPROVALS|OUR-|FROZEN|KIT|RULES|sha256|abc/)
  assert.match(seen, /No approval is on record/)
  assert.deepEqual(lib.view('a').usage, ['Use it whole.'])
  assert.deepEqual(lib.view('a').rules, { do: ['Do.'], dont: ['Do not.'] })
})
test('drafts say so when they leave the portal: in the zip with a note, and as a single download', async () => {
  const dir = tmp()
  fs.mkdirSync(path.join(dir, 'a/video'), { recursive: true })
  const body = Buffer.from('gif')
  const f = (n, status) => ({ ...it('a', 'video', n, status), crc32: zlib.crc32(body) })
  for (const n of ['clip.mp4', 'ok.mp4']) fs.writeFileSync(path.join(dir, 'a/video', n), body)
  const items = [f('clip.mp4', 'draft'), f('ok.mp4', 'approved')]
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ products: [product('a', items)] }))
  const lib = createLibrary(dir)
  const { PassThrough } = await import('node:stream')
  const res = () => { const r = new PassThrough(); r.writeHead = (c, h) => { r.head = h }; return r }
  const z = res()
  lib.zip({ method: 'GET', headers: {} }, z, 'a')
  const out = Buffer.concat(await z.toArray())
  assert.equal(out.length, z.head['Content-Length'])
  assert.equal(out.length, zipBytes(items))
  assert.equal(lib.summary().products[0].zip.bytes, out.length)
  const names = []
  for (let at = out.readUInt32LE(out.length - 6), n = out.readUInt16LE(out.length - 12); n--; ) {
    assert.equal(out.readUInt32LE(at), 0x02014b50)
    const l = out.readUInt16LE(at + 28)
    const local = out.readUInt32LE(at + 42)
    const size = out.readUInt32LE(at + 20)
    names.push(out.toString('utf8', at + 46, at + 46 + l))
    assert.equal(zlib.crc32(out.subarray(local + 30 + l, local + 30 + l + size)), out.readUInt32LE(at + 16))
    at += 46 + l
  }
  assert.deepEqual(names, ['READ-ME-DRAFTS.txt', 'video/DRAFT-clip.mp4', 'video/ok.mp4'])
  assert.equal(zipBytes([items[1]]), 76 + 2 * 'video/ok.mp4'.length + 3 + 22, 'no note when nothing is a draft')
  for (const [n, name] of [['clip.mp4', 'DRAFT-clip.mp4'], ['ok.mp4', 'ok.mp4']]) {
    const d = res()
    lib.serve({ method: 'HEAD', headers: {} }, d, `a/video/${n}`, { download: true })
    assert.match(d.head['Content-Disposition'], new RegExp(`"${name}"`))
  }
})

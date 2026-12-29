// Brand library: the Share kit shows a mix of products, and banners get their status from the banner manifest
// (node --test team/scripts/test-library.mjs). No network.
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { createLibrary } from '../server/library.mjs'
import { plan } from './add-banners.mjs'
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
  for (const t of ['Gully ID', 'gully-id-kit', 'gullyid', 'HolderMaps', 'glUSD', 'gullychain.xyz']) assert.ok(why('gullylabs', t).length, t)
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

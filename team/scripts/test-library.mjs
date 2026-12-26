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
  const { next, put } = plan(man, lib, dir)
  const b = next.products[0].items.filter((i) => i.kind === 'banner')
  const status = Object.fromEntries(b.map((i) => [i.file.split('/')[2], i.status]))
  assert.deepEqual(status, { 'x.gif': 'approved', 'x.png': 'approved', 'y.gif': 'draft', 'y.png': 'draft', 'old.gif': 'draft' })
  assert.equal(b[0].file, 'peddles/banner/x.gif')
  assert.match(b.find((i) => i.file.endsWith('y.gif')).note, /claim was not found/)
  assert.equal(put.length, 4)
  assert.equal(next.products[0].items.filter((i) => i.kind !== 'banner').length, 2)
  lib.messages[0].files[0].animated.sha256 = 'other'
  assert.throws(() => plan(man, lib, dir), /sha256/)
})

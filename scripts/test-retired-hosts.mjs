// Old hosts and the retired testnet stay out of the hub's server (owner 2026-12-20: "no old domains anywhere, new
// domains only"; Gully Chain testnet 485590 retired 2026-12-17). Run: node --test scripts/test-retired-hosts.mjs
// Fails when: a product on the Board links or falls back to an old host; the Board feed or the products status reads a
// product at an old host by default; payments.mjs lists chain 485590 again (payment or read-only).
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
const code = (p) => read(p).split(/\r?\n/).filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n')
// API paths that stay on an old host by decision are not in these files; a bare old host here is a link or a read.
const OLD = /\b(?:[a-z0-9-]+\.)*(?:gullypay|gullyrpc|gullyid|gullymultisig|gullyai|gullychain|gullystudio)\.xyz\b/gi

test('Board product list: every product links its current host; no old-host fallback, no probe', () => {
  const { products } = JSON.parse(read('server/data/labs-products.json'))
  for (const p of products) {
    assert.equal(p.fallback, undefined, `${p.id} falls back to ${p.fallback}`)
    assert.equal(p.probe, undefined, `${p.id} is still probed before it is linked`)
    assert.deepEqual(p.href.match(OLD) ?? [], [], `${p.id} links an old host`)
  }
})

test('Board feed and products status read each product at its current host by default', () => {
  for (const f of ['server/labs-stats.mjs', 'server/product-status.mjs', 'server/hub.mjs', 'server/hub-live.mjs']) assert.deepEqual(code(f).match(OLD) ?? [], [], `${f} names an old host`)
})

test('Board feed: a product links its own host whatever a host probe said', async () => {
  const { shapeDoc } = await import('../server/labs-stats.mjs')
  const d = shapeDoc({ up: { oriden: false, gullypay: false, gullyrpc: false, morionsafe: false } })
  const by = Object.fromEntries(d.products.map((p) => [p.id, p]))
  assert.deepEqual([by.oriden.href, by.gullypay.href, by.gullyrpc.href, by.morionsafe.href], ['https://oriden.xyz/', 'https://tendrahq.xyz/', 'https://railhaus.xyz/', 'https://safe.morionhq.xyz/'])
  for (const id of ['oriden', 'gullypay', 'gullyrpc', 'morionsafe']) assert.equal(by[id].link, true)
})

test('payments.mjs: the retired testnet 485590 is neither a payment chain nor a read-only chain', async () => {
  const pay = await import('../server/payments.mjs')
  assert.equal(pay.CHAINS[485590], undefined)
  assert.equal(pay.READ_CHAINS[485590], undefined)
  assert.equal(pay.chainInfo(485590), null)
  assert.ok(!/485590/.test(code('server/payments.mjs')), 'payments.mjs still names 485590 in code')
})

test('products status: Railhaus networks carry no retired-chain flag', async () => {
  const { readRpc } = await import('../server/product-status.mjs')
  const r = readRpc({ chains: [{ chainId: 8453, status: 'live' }, { chainId: 485590, status: 'live' }] })
  assert.equal('gullyChain' in r, false)
  assert.ok(!/485590|gullyChain/.test(code('server/labs-stats.mjs') + code('server/product-status.mjs')))
})

// The app on Gully V3: the live Base card draws a real answer only, and says so when there is none.  node --test scripts/test-hub-v3.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import { feeHistory, gwei, readBase } from '../src/pages/developers/chainNow.ts'

const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')

test('a fee history becomes figures; anything else is refused, never filled in', () => {
  const h = feeHistory({ oldestBlock: '0x64', gasUsedRatio: [0.1, 0.25], baseFeePerGas: ['0x4c4b40', '0x989680', '0x1'], reward: [['0x3b9aca00'], ['0x0']] })
  assert.deepEqual(h, { block: 101, full: [10, 25], tip: [1, 0], fee: 0.01 })
  assert.equal(feeHistory({ oldestBlock: '0x1', gasUsedRatio: [0, 0], baseFeePerGas: [], reward: [] }).tip, null)
  for (const bad of [null, {}, { gasUsedRatio: [0.1] }, { oldestBlock: '0x1', gasUsedRatio: [0.1, 'x'] }]) assert.throws(() => feeHistory(bad))
  assert.equal(gwei(null), 'not read')
  assert.equal(gwei(0.005), '0.0050 gwei')
  assert.equal(gwei(0.00001), 'under 0.0001 gwei')
})

test('the card reads our own RPC first and takes its line away after two failed reads', () => {
  assert.match(read('src/pages/developers/chainNow.ts'), /URLS = \['https:\/\/rpc\.railhaus\.xyz\//)
  assert.match(read('src/pages/developers/Blocks.tsx'), /if \(fails\.current > 1\) setD\(null\)/)
})

test('a node with no newer block counts as not answering, and the next one is asked', async (t) => {
  const ans = (hex) => new Response(JSON.stringify({ result: { oldestBlock: hex, gasUsedRatio: [0.1, 0.2] } }))
  const asked = []
  t.mock.method(globalThis, 'fetch', async (url) => (asked.push(new URL(url).host), ans(asked.length === 1 ? '0x64' : '0x70')))
  assert.equal((await readBase(101)).block, 113)
  assert.deepEqual(asked, ['rpc.railhaus.xyz', 'mainnet.base.org'])
  await assert.rejects(readBase(113), /no block after 113/)
})

test('offline is a failed read, and no old figure leads the signed-out page', () => {
  const b = read('src/pages/developers/Blocks.tsx'), p = read('src/pages/developers/PublicOverview.tsx')
  assert.match(b, /if \(!navigator\.onLine\) throw/)
  assert.match(b, /if \(!document\.hidden\) void tick\(\)/)
  assert.match(p, /const up = !out && asked\.length/)
  assert.match(p, /const out = !!\(hub\.error \|\| hub\.timedOut\)/)
})

test('the app, the docs and the inner pages are on V3 only', () => {
  for (const f of ['src/pages/developers/hubKit.ts', 'src/pages/developers/kit.tsx', 'server/seo.mjs', 'server/docs-v2.mjs', 'server/pages-v3.mjs']) assert.ok(!/gully-v2/.test(read(f)), f)
  assert.deepEqual(JSON.parse(read('scripts/design/v3-surfaces.json')).surfaces.map((s) => s.id).sort(), ['docs', 'home', 'hub', 'inner'])
})

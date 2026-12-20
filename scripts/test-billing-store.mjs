// billing.json on disk (server/json-file.mjs, used by server/billing.mjs). Backend audit 2026-12-20: the ledger
// loaded as empty on ANY read or parse error and the next save wrote the empty ledger over the real one, so
// payments, quotes and invoices could be lost (and a used transaction hash accepted again).
//   npm run test:billing-store
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { readJsonFile, writeJsonFile } from '../server/json-file.mjs'

const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gully-billing-store-'))
const LEDGER = { payments: [{ id: 'p1', kind: 'plan', chainId: 8453, assetId: 'usdc-base', symbol: 'USDC', decimals: 6, usdCents: '4900', txHash: '0x' + 'ab'.repeat(32) }], quotes: [], invoices: [], links: [] }

test('no file and no previous copy is a first start', () => {
  assert.equal(readJsonFile(path.join(dir(), 'billing.json')), null)
})
test('a cut-off ledger stops the read and is left untouched', () => {
  const f = path.join(dir(), 'billing.json')
  writeJsonFile(f, LEDGER)
  const cut = fs.readFileSync(f, 'utf8').slice(0, 30)
  fs.writeFileSync(f, cut)
  assert.throws(() => readJsonFile(f), /not valid JSON.*refusing to start/)
  assert.equal(fs.readFileSync(f, 'utf8'), cut)
})
test('an empty file, or JSON that is not an object, stops the read', () => {
  const f = path.join(dir(), 'billing.json')
  for (const bad of ['', 'null', '[]', '7']) {
    fs.writeFileSync(f, bad)
    assert.throws(() => readJsonFile(f), /refusing to start/, JSON.stringify(bad))
  }
})
test('a read error other than "not found" stops the read', () => {
  const f = path.join(dir(), 'billing.json')
  fs.mkdirSync(f) // EISDIR, as a bad disk or wrong owner would fail
  assert.throws(() => readJsonFile(f), /cannot be read.*refusing to start/)
})
test('a ledger that vanished while its previous copy is still there stops the read', () => {
  const f = path.join(dir(), 'billing.json')
  writeJsonFile(f, LEDGER)
  writeJsonFile(f, LEDGER)
  fs.rmSync(f)
  assert.throws(() => readJsonFile(f), /missing but .*\.bak exists/)
})
test('write keeps the previous copy as .bak and leaves no temp file', () => {
  const d = dir()
  const f = path.join(d, 'sub', 'billing.json')
  writeJsonFile(f, LEDGER)
  assert.equal(fs.existsSync(`${f}.bak`), false)
  const next = { ...LEDGER, invoices: [{ id: 'i1' }] }
  writeJsonFile(f, next)
  assert.deepEqual(JSON.parse(fs.readFileSync(`${f}.bak`, 'utf8')), LEDGER)
  assert.deepEqual(readJsonFile(f), next)
  assert.deepEqual(fs.readdirSync(path.dirname(f)).sort(), ['billing.json', 'billing.json.bak'])
})
test('a write that fails leaves the ledger as it was', () => {
  const d = dir()
  const f = path.join(d, 'billing.json')
  writeJsonFile(f, LEDGER)
  const loop = {}
  loop.self = loop
  assert.throws(() => writeJsonFile(f, loop))
  assert.deepEqual(readJsonFile(f), LEDGER)
  assert.deepEqual(fs.readdirSync(d), ['billing.json'])
})

// The real module: billing.mjs must refuse to load on a damaged ledger, and must not touch the file.
const billingUrl = pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'server', 'billing.mjs')).href
const loadBilling = (dataDir, body) =>
  spawnSync(process.execPath, ['--input-type=module', '-e', `const b = await import(${JSON.stringify(billingUrl)}); ${body}`], {
    env: { ...process.env, DATA_DIR: dataDir, NODE_ENV: 'test' },
    encoding: 'utf8',
    timeout: 60_000,
  })

test('billing.mjs: a damaged billing.json stops the load; the file is not replaced by an empty ledger', () => {
  const d = dir()
  const f = path.join(d, 'billing.json')
  const cut = JSON.stringify(LEDGER).slice(0, 50)
  fs.writeFileSync(f, cut)
  const r = loadBilling(d, 'b.save(); process.exit(0)')
  assert.notEqual(r.status, 0, 'the import must fail')
  assert.match(r.stderr, /billing\.json is not valid JSON/)
  assert.equal(fs.readFileSync(f, 'utf8'), cut)
})
test('billing.mjs: a good ledger loads, a used hash stays used, and save keeps the previous copy', () => {
  const d = dir()
  const f = path.join(d, 'billing.json')
  fs.writeFileSync(f, JSON.stringify(LEDGER))
  const r = loadBilling(d, `if (!b.hashUsed(8453, ${JSON.stringify(LEDGER.payments[0].txHash)})) process.exit(3); b.save(); process.exit(0)`)
  assert.equal(r.status, 0, r.stderr)
  assert.deepEqual(JSON.parse(fs.readFileSync(`${f}.bak`, 'utf8')), LEDGER)
  assert.equal(JSON.parse(fs.readFileSync(f, 'utf8')).payments.length, 1)
})
test('billing.mjs: no billing.json is a first start', () => {
  const d = dir()
  const r = loadBilling(d, 'if (b.ledger().payments.length !== 0) process.exit(3); process.exit(0)')
  assert.equal(r.status, 0, r.stderr)
})

// The team portal server never holds a key, signs or sends a transaction (main 2026-12-21). Payouts are Safe
// Transaction Builder files the owner signs, or (2026-12-28) transactions the owner's own browser wallet signs on the
// pay run page; the server only reads balances, prices, nonces, gas estimates and receipts.
// The only sends in the portal are in the member's own browser wallet (wallet check signature, claim), never here.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const SERVER = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'server')
const BANNED = [/signTransaction/, /sendTransaction/, /eth_sendRawTransaction/, /eth_sendTransaction/, /eth_sign\b/, /eth_signTypedData/, /privateKey/i, /private_key/i, /\bnew\s+Wallet\s*\(/, /\bWallet\s*\(\s*['"`0x]/, /mnemonic/i, /secp256k1\.sign/, /fromSecretKey|Keypair\./]

// server/vendor holds the MIT @noble bundle (keccak, signature recovery); it is checked below by what the server imports
function files(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === 'vendor' ? [] : files(path.join(dir, e.name))) : /\.(mjs|js|cjs)$/.test(e.name) ? [path.join(dir, e.name)] : []))
}

test('team server: no private key, no signing, no transaction sending', () => {
  const hits = []
  for (const f of files(SERVER)) {
    fs.readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
      for (const re of BANNED) if (re.test(line)) hits.push(`${path.relative(SERVER, f)}:${i + 1} ${re}`)
    })
  }
  assert.deepEqual(hits, [])
})

test('the RPC methods the server calls are reads only', () => {
  const methods = new Set()
  for (const f of files(SERVER)) for (const m of fs.readFileSync(f, 'utf8').matchAll(/['"`](eth_[A-Za-z]+|net_version)['"`]/g)) methods.add(m[1])
  const READS = new Set(['eth_call', 'eth_chainId', 'eth_blockNumber', 'eth_getBalance', 'eth_getLogs', 'eth_getTransactionByHash', 'eth_getTransactionReceipt', 'eth_getBlockByNumber', 'eth_getBlockByHash', 'eth_getCode', 'net_version', 'eth_getTransactionCount', 'eth_gasPrice', 'eth_estimateGas'])
  assert.deepEqual([...methods].filter((m) => !READS.has(m)), [])
})

test('from the vendored curve bundle the server imports hashing and signature recovery only, never the test signer', () => {
  const used = new Set()
  for (const f of files(SERVER)) for (const m of fs.readFileSync(f, 'utf8').matchAll(/import\s*\{([^}]*)\}\s*from\s*['"]\.\/vendor\/evm-sig\.mjs['"]/g)) m[1].split(',').map((x) => x.trim().split(/\s+as\s+/)[0]).filter(Boolean).forEach((x) => used.add(x))
  assert.ok(used.size > 0)
  assert.deepEqual([...used].filter((x) => !['keccak256Hex', 'recoverPersonalSign', 'toChecksum'].includes(x)), [])
})

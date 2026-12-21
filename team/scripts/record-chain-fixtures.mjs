// Records real mainnet transactions as test fixtures for the on-chain task checks (team/server/onchain.mjs).
// For each action and chain in team/data/onchain.json it looks back from the newest block for the action's own event,
// and saves the transaction, its receipt and its block time, exactly as the RPC returned them (logs kept whole).
//
//   node team/scripts/record-chain-fixtures.mjs --out team/scripts/fixtures/chain [--per 2] [--chunk 5000] [--max-chunks 300]
// RPC: TEAM_RPC_TEMPLATE (default https://rpc.railhaus.xyz/gully-internal/evm/{chainId}, reachable from our boxes).
// Run it on the gully box (detached); the laptop network filters some hosts.
import fs from 'node:fs'
import path from 'node:path'
import { EVENTS, rpcUrlFor } from '../server/onchain.mjs'

const args = process.argv.slice(2)
const opt = (k, d) => {
  const i = args.indexOf(`--${k}`)
  return i >= 0 ? args[i + 1] : d
}
const OUT = path.resolve(opt('out', 'team/scripts/fixtures/chain'))
const PER = Number(opt('per', 2))
const CHUNK = Number(opt('chunk', 5000))
const MAX = Number(opt('max-chunks', 300))
const ONLY = opt('only', '')
const ACTIONS = opt('actions', '')
const data = JSON.parse(fs.readFileSync(new URL('../data/onchain.json', import.meta.url), 'utf8'))
fs.mkdirSync(OUT, { recursive: true })

async function rpc(chainId, method, params) {
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(rpcUrlFor(chainId), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(30_000) })
      const j = await r.json()
      if (j.error) throw new Error(`${method}: ${j.error.message}`)
      return j.result
    } catch (e) {
      if (i === 3) throw e
      await new Promise((ok) => setTimeout(ok, 1500 * (i + 1)))
    }
  }
}
// Which contract emits which event, per action (the same pairs the verifier accepts).
const SEARCH = {
  core_launch: [['launchRegistry', 'LaunchRegistered'], ['launchpadKitV2', 'LaunchCreatedV2']],
  core_liquidity: [['clPoolManager', 'ModifyLiquidity'], ['binPoolManager', 'BinMint'], ['clPoolManager', 'CLInitialize']],
  rh_swap: [['fillRouter', 'Filled']],
}

async function find(action, chainId, addr, topic) {
  const hashes = new Set()
  // Some chains answer the whole range at once (newest last); the rest are read back in chunks.
  try {
    const all = await rpc(chainId, 'eth_getLogs', [{ address: addr, topics: [topic], fromBlock: '0x0', toBlock: 'latest' }])
    for (const l of [...all].reverse()) if (hashes.size < PER) hashes.add(l.transactionHash)
    return [...hashes]
  } catch {}
  let to = Number(await rpc(chainId, 'eth_blockNumber', []))
  let chunk = CHUNK
  for (let n = 0; n < MAX && hashes.size < PER && to > 0; n++) {
    const from = Math.max(0, to - chunk + 1)
    let logs
    try {
      logs = await rpc(chainId, 'eth_getLogs', [{ address: addr, topics: [topic], fromBlock: '0x' + from.toString(16), toBlock: '0x' + to.toString(16) }])
    } catch (e) {
      if (chunk > 500) {
        chunk = Math.floor(chunk / 2)
        n--
        continue
      }
      throw e
    }
    for (const l of [...logs].reverse()) if (hashes.size < PER) hashes.add(l.transactionHash)
    to = from - 1
  }
  return [...hashes]
}

const summary = []
for (const [action, pairs] of Object.entries(SEARCH)) {
  if (ACTIONS && !ACTIONS.split(',').includes(action)) continue
  for (const [chainId, c] of Object.entries(data.actions[action].chains)) {
    if (ONLY && !ONLY.split(',').includes(chainId)) continue
    for (const [key, ev] of pairs) {
      if (!c[key]) continue
      let found = []
      try {
        found = await find(action, chainId, c[key], EVENTS[ev].topic)
      } catch (e) {
        summary.push({ action, chainId, ev, error: e.message })
        continue
      }
      for (const h of found) {
        const tx = await rpc(chainId, 'eth_getTransactionByHash', [h])
        const receipt = await rpc(chainId, 'eth_getTransactionReceipt', [h])
        const block = await rpc(chainId, 'eth_getBlockByNumber', [receipt.blockNumber, false])
        const keep = { action, chainId: Number(chainId), event: ev, recordedAt: new Date().toISOString(), rpc: 'railhaus gully-internal', tx: { hash: tx.hash, from: tx.from, to: tx.to, blockNumber: tx.blockNumber, value: tx.value }, receipt: { transactionHash: receipt.transactionHash, status: receipt.status, from: receipt.from, to: receipt.to, blockNumber: receipt.blockNumber, logs: receipt.logs.map((l) => ({ address: l.address, topics: l.topics, data: l.data, logIndex: l.logIndex })) }, block: { number: block.number, timestamp: block.timestamp } }
        fs.writeFileSync(path.join(OUT, `${action}-${chainId}-${ev}-${h.slice(2, 10)}.json`), JSON.stringify(keep, null, 1) + '\n')
      }
      summary.push({ action, chainId, ev, found: found.length })
      console.log(action, chainId, ev, found.length)
    }
  }
}
fs.writeFileSync(path.join(OUT, `_summary${ACTIONS ? '-' + ACTIONS.replace(/,/g, '-') : ''}.json`), JSON.stringify(summary, null, 1) + '\n')

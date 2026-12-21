// A JSON-RPC stand-in that answers from recorded real mainnet transactions (team/scripts/fixtures/chain/*.json, made by
// record-chain-fixtures.mjs). Used by test-chain.mjs (as a fetch stub) and by the journey gate (as an HTTP server on the
// candidate's own loopback, so the journeys never touch a live chain).
//
//   import { loadFixtures, fakeRpc } from './fixture-rpc.mjs'   fetchImpl = fakeRpc(loadFixtures())
//   node team/scripts/fixture-rpc.mjs --port 8545               TEAM_RPC_TEMPLATE=http://127.0.0.1:8545/evm/{chainId}
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
export const FIXTURE_DIR = path.join(here, 'fixtures/chain')

export function loadFixtures(dir = FIXTURE_DIR) {
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.json') && !f.startsWith('_'))
    .sort()
    .map((f) => ({ file: f, ...JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) }))
}

const hex = (n) => '0x' + Number(n).toString(16)
/** -> a fetch() that answers JSON-RPC for every chain in the fixtures. `down` = chain ids that answer 503. */
export function fakeRpc(fixtures, { down = [], wrongChain = [] } = {}) {
  const byChain = new Map()
  for (const f of fixtures) {
    if (!byChain.has(f.chainId)) byChain.set(f.chainId, [])
    byChain.get(f.chainId).push(f)
  }
  const answer = (chainId, { method, params }) => {
    const fx = byChain.get(chainId) ?? []
    const head = Math.max(0, ...fx.map((f) => Number(f.block.number))) + 50
    // a block's time: between two recorded blocks it is read off the line between them; outside, 1 s per block
    const pts = [...new Map(fx.map((f) => [Number(f.block.number), Number(f.block.timestamp)])).entries()].sort((a, b) => a[0] - b[0])
    const tsAt = (n) => {
      if (!pts.length) return 1_700_000_000 + n
      if (n <= pts[0][0]) return pts[0][1] - (pts[0][0] - n)
      const last = pts[pts.length - 1]
      if (n >= last[0]) return last[1] + (n - last[0])
      const i = pts.findIndex(([b]) => b >= n)
      const [b0, t0] = pts[i - 1]
      const [b1, t1] = pts[i]
      return Math.round(t0 + ((t1 - t0) * (n - b0)) / (b1 - b0))
    }
    switch (method) {
      case 'eth_chainId':
        return hex(wrongChain.includes(chainId) ? chainId + 1 : chainId)
      case 'eth_blockNumber':
        return hex(head)
      case 'eth_getTransactionReceipt':
        return fx.find((f) => f.receipt.transactionHash.toLowerCase() === String(params[0]).toLowerCase())?.receipt ?? null
      case 'eth_getTransactionByHash':
        return fx.find((f) => f.tx.hash.toLowerCase() === String(params[0]).toLowerCase())?.tx ?? null
      case 'eth_getBlockByNumber': {
        const n = Number(params[0])
        const f = fx.find((x) => Number(x.block.number) === n)
        return f ? f.block : { number: hex(n), timestamp: hex(tsAt(n)) }
      }
      case 'eth_getLogs': {
        const q = params[0]
        const from = Number(q.fromBlock ?? 0)
        const to = q.toBlock === 'latest' ? head : Number(q.toBlock ?? head)
        const out = []
        for (const f of fx)
          for (const l of f.receipt.logs) {
            const b = Number(f.receipt.blockNumber)
            if (b < from || b > to) continue
            if (q.address && String(l.address).toLowerCase() !== String(q.address).toLowerCase()) continue
            if ((q.topics ?? []).some((t, i) => t != null && String(l.topics[i] ?? '').toLowerCase() !== String(t).toLowerCase())) continue
            out.push({ ...l, blockNumber: f.receipt.blockNumber, transactionHash: f.receipt.transactionHash })
          }
        return out
      }
      default:
        throw new Error(`fake rpc: ${method} not recorded`)
    }
  }
  return async (url, init) => {
    const m = /\/evm\/(\d+)/.exec(String(url))
    const chainId = m ? Number(m[1]) : 0
    if (down.includes(chainId)) return new Response('down', { status: 503 })
    const body = JSON.parse(init.body)
    try {
      return Response.json({ jsonrpc: '2.0', id: body.id, result: answer(chainId, body) })
    } catch (e) {
      return Response.json({ jsonrpc: '2.0', id: body.id, error: { code: -32601, message: e.message } })
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf('--port')
  const port = i > 0 ? Number(process.argv[i + 1]) : 8545
  const f = fakeRpc(loadFixtures())
  http
    .createServer(async (req, res) => {
      let b = ''
      for await (const c of req) b += c
      const r = await f(`http://x${req.url}`, { body: b || '{}' })
      res.writeHead(r.status, { 'content-type': 'application/json' })
      res.end(await r.text())
    })
    .listen(port, '127.0.0.1', () => console.log(`fixture rpc on 127.0.0.1:${port}`))
}

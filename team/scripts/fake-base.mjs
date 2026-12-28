// A stand-in for Base, for the pay-run tests and the pay journey. It keeps USDC balances, allowances, nonces, pending
// and mined transactions and their logs, and answers the JSON-RPC reads the server makes. What a contract answers is
// real where it can be: the Disperse code and the USDC symbol and decimals are the recorded answers of Base mainnet
// (scripts/fixtures/base-pay/base-8453.json). The transfers themselves are simulated: nothing here touches a chain.
//
//   import { fakeBase } from './fake-base.mjs'      const base = fakeBase(); fetchImpl = base.fetch
//   node team/scripts/fake-base.mjs --port 8796     TEAM_BASE_RPC=http://127.0.0.1:8796/evm/8453
//                                                   (plus the test-only method fake_do for the journey's wallet)
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const REC = JSON.parse(fs.readFileSync(path.join(here, 'fixtures/base-pay/base-8453.json'), 'utf8'))
export const USDC = REC.usdc.address
export const DISPERSE = REC.disperse.address
const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'
const lc = (a) => String(a ?? '').toLowerCase()
const hex = (n) => '0x' + BigInt(n).toString(16)
const word = (v) => (typeof v === 'bigint' ? v.toString(16) : lc(v).replace(/^0x/, '')).padStart(64, '0')
const wordAt = (data, i) => data.slice(10 + i * 64, 74 + i * 64)
const addrAt = (data, i) => '0x' + wordAt(data, i).slice(24)
const bigAt = (data, i) => BigInt('0x' + (wordAt(data, i) || '0'))
const TRUE = '0x' + '1'.padStart(64, '0')
class Revert extends Error {}

export function fakeBase({ block = 40_000_000, time = Date.parse('2027-01-04T08:00:00Z') } = {}) {
  const st = { block, block0: block, time0: time, chainId: 8453, down: false, usdc: new Map(), eth: new Map(), allow: new Map(), nonce: new Map(), txs: new Map(), pending: [], logs: [], blocked: new Set(), sent: 0, disperseCode: REC.disperse.code, calls: [] }
  const bal = (m, a) => m.get(lc(a)) ?? 0n
  const tsOf = (b) => Math.floor(st.time0 / 1000) + (b - st.block0) * 2
  /** Runs one call. dry = no state change. Throws Revert when the contract would. -> { out, logs } */
  function exec({ from, to, data }, dry) {
    const sel = lc(data).slice(0, 10)
    const logs = []
    const move = (src, dst, amt, spender = null) => {
      if (st.blocked.has(lc(dst)) || st.blocked.has(lc(src))) throw new Revert('blocked')
      if (bal(st.usdc, src) < amt) throw new Revert('balance')
      if (spender) {
        const k = `${lc(src)}|${lc(spender)}`
        if ((st.allow.get(k) ?? 0n) < amt) throw new Revert('allowance')
        if (!dry) st.allow.set(k, st.allow.get(k) - amt)
        else st.allow.set(k, st.allow.get(k) - amt)
      }
      st.usdc.set(lc(src), bal(st.usdc, src) - amt)
      st.usdc.set(lc(dst), bal(st.usdc, dst) + amt)
      logs.push({ address: lc(USDC), topics: [TRANSFER, '0x' + word(src), '0x' + word(dst)], data: '0x' + word(amt) })
    }
    // a dry run works on a copy
    const keep = dry ? { usdc: new Map(st.usdc), allow: new Map(st.allow) } : null
    try {
      if (lc(to) === lc(USDC)) {
        if (sel === '0x313ce567') return { out: REC.usdc.decimals, logs }
        if (sel === '0x95d89b41') return { out: REC.usdc.symbol, logs }
        if (sel === '0x70a08231') return { out: '0x' + word(bal(st.usdc, addrAt(data, 0))), logs }
        if (sel === '0xdd62ed3e') return { out: '0x' + word(st.allow.get(`${addrAt(data, 0)}|${addrAt(data, 1)}`) ?? 0n), logs }
        if (sel === '0xa9059cbb') return (move(from, addrAt(data, 0), bigAt(data, 1)), { out: TRUE, logs })
        if (sel === '0x095ea7b3') return (st.allow.set(`${lc(from)}|${addrAt(data, 0)}`, bigAt(data, 1)), { out: TRUE, logs })
        throw new Revert('usdc method')
      }
      if (lc(to) === lc(DISPERSE) && sel === '0x51ba162c') {
        const token = addrAt(data, 0)
        if (token !== lc(USDC)) throw new Revert('token')
        const body = lc(data).slice(10)
        const at = (off) => Number(BigInt('0x' + body.slice(off * 2, off * 2 + 64)))
        const o1 = at(32)
        const o2 = at(64)
        const n = at(o1)
        if (at(o2) !== n) throw new Revert('lengths')
        for (let i = 0; i < n; i++) move(from, '0x' + body.slice((o1 + 32 + i * 32) * 2 + 24, (o1 + 64 + i * 32) * 2), BigInt('0x' + body.slice((o2 + 32 + i * 32) * 2, (o2 + 64 + i * 32) * 2)), DISPERSE)
        return { out: '0x', logs }
      }
      if (lc(data) === '0x' || !data) return { out: '0x', logs } // a plain transfer of nothing (a "cancel" in a wallet)
      throw new Revert('unknown call')
    } finally {
      if (dry) (st.usdc = keep.usdc), (st.allow = keep.allow)
    }
  }
  const pendingOf = (a) => st.pending.filter((h) => st.txs.get(h).from === lc(a)).length
  function mineTx(h) {
    const t = st.txs.get(h)
    st.pending = st.pending.filter((x) => x !== h)
    st.block++
    const snapshot = { usdc: new Map(st.usdc), allow: new Map(st.allow) }
    let ok = true
    let logs = []
    try {
      logs = exec(t, false).logs
    } catch (e) {
      if (!(e instanceof Revert)) throw e
      ok = false
      st.usdc = snapshot.usdc
      st.allow = snapshot.allow
    }
    st.nonce.set(t.from, Math.max(st.nonce.get(t.from) ?? 0, t.nonce + 1))
    t.blockNumber = st.block
    t.receipt = { transactionHash: h, blockNumber: hex(st.block), status: ok ? '0x1' : '0x0', logs: logs.map((l, i) => ({ ...l, logIndex: hex(i), blockNumber: hex(st.block), transactionHash: h })) }
    st.logs.push(...t.receipt.logs)
    return t.receipt
  }
  const api = {
    st,
    fund(addr, { usdc = 0n, eth = 10n ** 16n } = {}) {
      st.usdc.set(lc(addr), BigInt(usdc))
      st.eth.set(lc(addr), BigInt(eth))
    },
    /** What a wallet does with a transaction request. mine: false leaves it waiting. -> the hash */
    send({ from, to, data = '0x' }, { mine = true, nonce = null } = {}) {
      const n = nonce ?? (st.nonce.get(lc(from)) ?? 0) + pendingOf(from)
      const h = '0x' + crypto.createHash('sha256').update(JSON.stringify([lc(from), lc(to), lc(data), n, ++st.sent])).digest('hex')
      st.txs.set(h, { hash: h, from: lc(from), to: lc(to), input: lc(data), data: lc(data), nonce: n, blockNumber: null, receipt: null })
      st.pending.push(h)
      if (mine) mineTx(h)
      return h
    },
    mine: (h) => mineTx(h),
    /** The wallet replaces a waiting transaction: the old hash is gone for good, the new one is mined. */
    replace(h, tx) {
      const old = st.txs.get(h)
      st.pending = st.pending.filter((x) => x !== h)
      st.txs.delete(h)
      return api.send(tx ?? { from: old.from, to: old.from, data: '0x' }, { nonce: old.nonce })
    },
    /** A waiting transaction the network forgot. */
    drop(h) {
      st.pending = st.pending.filter((x) => x !== h)
      st.txs.delete(h)
    },
    advance: (n = 1) => (st.block += n),
    usdcOf: (a) => bal(st.usdc, a),
    allowance: (owner, spender = DISPERSE) => st.allow.get(`${lc(owner)}|${lc(spender)}`) ?? 0n,
    answer({ method, params = [] }) {
      st.calls.push(method)
      switch (method) {
        case 'eth_chainId':
          return hex(st.chainId)
        case 'eth_blockNumber':
          return hex(st.block)
        case 'eth_gasPrice':
          return hex(100_000_000n)
        case 'eth_getCode':
          return lc(params[0]) === lc(DISPERSE) ? st.disperseCode : lc(params[0]) === lc(USDC) ? '0x6080' : '0x'
        case 'eth_getBalance':
          return hex(bal(st.eth, params[0]))
        case 'eth_getTransactionCount':
          return hex((st.nonce.get(lc(params[0])) ?? 0) + (params[1] === 'pending' ? pendingOf(params[0]) : 0))
        case 'eth_call':
          return exec(params[0], true).out
        case 'eth_estimateGas':
          return (exec(params[0], true), hex(60_000))
        case 'eth_getTransactionByHash': {
          const t = st.txs.get(lc(params[0]))
          return t ? { hash: t.hash, from: t.from, to: t.to, input: t.input, nonce: hex(t.nonce), blockNumber: t.blockNumber == null ? null : hex(t.blockNumber) } : null
        }
        case 'eth_getTransactionReceipt':
          return st.txs.get(lc(params[0]))?.receipt ?? null
        case 'eth_getBlockByNumber':
          return { number: params[0], timestamp: hex(tsOf(Number(params[0]))) }
        case 'eth_getLogs': {
          const q = params[0]
          const from = Number(q.fromBlock ?? 0)
          const to = q.toBlock == null || q.toBlock === 'latest' ? st.block : Number(q.toBlock)
          return st.logs.filter((l) => Number(l.blockNumber) >= from && Number(l.blockNumber) <= to && (!q.address || lc(l.address) === lc(q.address)) && !(q.topics ?? []).some((t, i) => t != null && lc(l.topics[i]) !== lc(t)))
        }
        default:
          throw new Error(`fake base: ${method} is not a read the server may make`)
      }
    },
    /** A fetch() that answers JSON-RPC. */
    async fetch(_url, init) {
      if (st.down) return new Response('down', { status: 503 })
      const body = JSON.parse(init.body)
      try {
        return Response.json({ jsonrpc: '2.0', id: body.id, result: api.answer(body) })
      } catch (e) {
        return Response.json({ jsonrpc: '2.0', id: body.id, error: { code: e instanceof Revert ? 3 : -32601, message: e.message } })
      }
    },
  }
  return api
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf('--port')
  const port = i > 0 ? Number(process.argv[i + 1]) : 8796
  const h = process.argv.indexOf('--host') // the pay journey's browser runs in another container of the test network
  const host = h > 0 ? process.argv[h + 1] : '127.0.0.1'
  // the clock of the fake chain follows the real one, so block times are "now" for the server under test
  const base = fakeBase({ time: Date.now() })
  const big = (o) => JSON.parse(JSON.stringify(o, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)))
  http
    .createServer(async (req, res) => {
      let b = ''
      for await (const c of req) b += c
      const body = JSON.parse(b || '{}')
      res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' })
      // test-only control for the journey's injected wallet: fund, send, mine, replace, drop, advance, block, usdcOf
      if (body.method === 'fake_do') {
        const [fn, ...args] = body.params
        try {
          const a = args.map((x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, typeof v === 'string' && /^\d+n$/.test(v) ? BigInt(v.slice(0, -1)) : v])) : x))
          const out = fn === 'block' ? (base.st.blocked.add(String(a[0]).toLowerCase()), true) : fn === 'unblock' ? (base.st.blocked.delete(String(a[0]).toLowerCase()), true) : base[fn](...a)
          return res.end(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: big(out ?? null) }))
        } catch (e) {
          return res.end(JSON.stringify({ jsonrpc: '2.0', id: body.id, error: { code: -32000, message: e.message } }))
        }
      }
      const r = await base.fetch('', { body: b })
      res.end(await r.text())
    })
    .listen(port, host, () => console.log(`fake base on ${host}:${port}`))
}

// Team claims on a Base fork (owner "2 yes", 2026-12-21): the real GullyLabsTeamClaims bytecode deployed on an anvil
// fork of Base with the real Marketing Safe as owner and treasury; the portal builds the rounds and the Safe batch,
// the batch runs as the Safe, the portal stores the rounds, reads roundState()/rounds()/isClaimed() through its own
// reader, and members claim with the portal's claim() and claimMany() calldata. Skipped unless BASE_FORK_URL is set and
// anvil is on the PATH (the box image has neither, so the deploy's in-image tests skip it; run it where Foundry is).
//   BASE_FORK_URL=https://mainnet.base.org node --test team/scripts/test-claims-fork.mjs
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import * as c from '../server/core.mjs'
import * as claims from '../server/claims.mjs'
import { BASE_USDC } from '../server/chain.mjs'
import { one, openDb } from '../server/db.mjs'
import { keccak256Hex } from '../server/vendor/evm-sig.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const FORK = process.env.BASE_FORK_URL ?? ''
const hasAnvil = FORK && spawnSync('anvil', ['--version'], { stdio: 'ignore' }).status === 0
const SAFE = '0xCf59D67205ccCb93ac15F9B15074b15E64a2952B'
// Fresh addresses (no code on Base: the well-known anvil keys carry EIP-7702 sweepers on mainnets, which would forward
// the ETH away), impersonated on the fork to send.
const fresh = (tag) => '0x' + keccak256Hex(new TextEncoder().encode(`gully-team-claims-fork-${tag}`)).slice(-40)
const DEPLOYER = fresh('deployer')
const RELAYER = fresh('relayer')
const M = [fresh('m0'), fresh('m1'), fresh('m2')]
const ETH = 10n ** 18n

const freePort = () => new Promise((ok) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)) }) })
const w32 = (v) => BigInt(v).toString(16).padStart(64, '0')
const addrW = (a) => a.toLowerCase().slice(2).padStart(64, '0')

test('claims on a Base fork: deploy, Safe batch as the Safe, claim(), claimMany(), roundState(), ended rounds refuse', { skip: !hasAnvil && 'set BASE_FORK_URL and put anvil (Foundry) on the PATH', timeout: 240_000 }, async () => {
  const port = await freePort()
  const url = `http://127.0.0.1:${port}`
  const anvil = spawn('anvil', ['--fork-url', FORK, '--port', String(port), '--silent', '--no-rate-limit'], { stdio: 'ignore' })
  let id = 0
  const rpc = async (method, params = []) => {
    const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) })
    const j = await r.json()
    if (j.error) throw Object.assign(new Error(j.error.message), { data: j.error.data })
    return j.result
  }
  try {
    for (let i = 0; ; i++) {
      try {
        if (Number(await rpc('eth_chainId')) === 8453) break
      } catch {
        /* starting */
      }
      if (i > 120) throw new Error('anvil did not start')
      await new Promise((r) => setTimeout(r, 500))
    }
    const send = async (from, to, data, value = 0n) => {
      const h = await rpc('eth_sendTransaction', [{ from, ...(to ? { to } : {}), data, value: '0x' + value.toString(16), gas: '0x7a1200' }])
      for (let i = 0; i < 100; i++) {
        const rc = await rpc('eth_getTransactionReceipt', [h])
        if (rc) return rc
        await new Promise((r) => setTimeout(r, 100))
      }
      throw new Error(`no receipt for ${h}`)
    }
    for (const a of [DEPLOYER, RELAYER, ...M]) {
      assert.equal(await rpc('eth_getCode', [a, 'latest']), '0x', `${a} has no code`)
      await rpc('anvil_impersonateAccount', [a])
      await rpc('anvil_setBalance', [a, '0x' + ETH.toString(16)])
    }
    // the Marketing Safe exists on Base (the fork reads the real one)
    assert.ok((await rpc('eth_getCode', [SAFE, 'latest'])).length > 2, 'the Marketing Safe is on Base')

    // deploy the contract (owner and treasury = the Marketing Safe, 7-day minimum, as DeployGullyLabsTeamClaims does)
    const fx = JSON.parse(fs.readFileSync(path.join(here, 'fixtures/claims/GullyLabsTeamClaims.json'), 'utf8'))
    const dep = await send(DEPLOYER, null, fx.creationCode + addrW(SAFE) + addrW(SAFE) + w32(7 * 86400))
    assert.equal(dep.status, '0x1')
    const contract = dep.contractAddress
    const cfg = claims.claimsConfig({ TEAM_CLAIMS_CONTRACT: contract, TEAM_CLAIMS_RPC: url })
    assert.equal(cfg.connected, true)
    const reader = claims.chainReader(cfg)

    // the portal's rounds: round 1 pays M0 and M1, round 2 pays M0 again and M2 (both native ETH, as USDC rounds work
    // the same way with approve + createRound; their batch shape is checked in test-claims.mjs)
    const ts = Number((await rpc('eth_getBlockByNumber', ['latest', false])).timestamp)
    const r1 = claims.buildRound({ contract, roundId: 1, token: claims.NATIVE, lines: [{ account: M[0], amount: ETH / 10n }, { account: M[1], amount: ETH / 20n }], end: ts + 8 * 86400, label: '2026-12 team payouts', now: ts })
    const r2 = claims.buildRound({ contract, roundId: 2, token: claims.NATIVE, lines: [{ account: M[0], amount: ETH / 4n }, { account: M[2], amount: ETH / 8n }], end: ts + 8 * 86400, label: '2026-W52', now: ts })
    // the Safe batch, run as the Safe (the Transaction Builder's MultiSend runs each call with the Safe as sender)
    await rpc('anvil_impersonateAccount', [SAFE])
    await rpc('anvil_setBalance', [SAFE, '0x' + (5n * ETH).toString(16)])
    for (const r of [r1, r2]) {
      const file = claims.safeBatchFile(r, { safe: SAFE })
      assert.equal(file.transactions.length, 1, 'native: createRound with value, no approve')
      for (const t of file.transactions) assert.equal((await send(SAFE, t.to, t.data, BigInt(t.value))).status, '0x1')
    }
    // a third createRound for round 2 again is refused by the contract (a batch signed twice cannot fund twice)
    const again = claims.safeBatchFile(r2, { safe: SAFE }).transactions[0]
    await assert.rejects(rpc('eth_call', [{ from: SAFE, to: again.to, data: again.data, value: '0x' + BigInt(again.value).toString(16) }, 'latest']))

    // the portal stores both rounds (checked leaf by leaf) and reads them on chain
    const db = openDb()
    const owner = one(db, 'select * from members where id = ?', c.ensureOwner(db, Date.now(), { sub: 'owner-sub' }))
    const mem = M.map((a, i) => {
      const m = c.invite(db, Date.now(), owner, { email: `m${i}@x.org`, role: 'ambassador' })
      const s = c.memberForSignIn(db, Date.now(), { sub: `s${i}`, email: `m${i}@x.org`, emailVerified: true, name: `m${i}` })
      db.prepare('update members set payout_wallet = ? where id = ?').run(a, s.id)
      return s
    })
    for (const r of [r1, r2]) assert.equal((await claims.registerRound(db, ts * 1000, owner, JSON.parse(JSON.stringify(r)), cfg, reader)).stored, true)
    assert.equal(await reader.roundState(1), 2, 'roundState: claimable')
    assert.equal(await reader.roundState(3), 0, 'roundState: no round')
    const rounds = await claims.listRounds(db, ts * 1000, cfg, reader)
    assert.deepEqual(rounds.rounds.map((r) => [r.roundId, r.state, r.claimed, r.symbol]), [[2, 'open', '0', 'ETH'], [1, 'open', '0', 'ETH']])

    // M0 has two open lines in ETH: one claimMany for both; M1 claims its one line with claim()
    const mine0 = await claims.myClaims(db, ts * 1000, mem[0], cfg, reader)
    assert.deepEqual(mine0.claims.map((x) => [x.roundId, x.state]).sort(), [[1, 'open'], [2, 'open']])
    assert.equal(mine0.many.length, 1)
    assert.equal(mine0.many[0].amount, (ETH / 10n + ETH / 4n).toString())
    const before0 = BigInt(await rpc('eth_getBalance', [M[0], 'latest']))
    // anyone may send it (here a relayer pays the gas): the money goes to M0
    assert.equal((await send(RELAYER, contract, mine0.many[0].data)).status, '0x1')
    assert.equal(BigInt(await rpc('eth_getBalance', [M[0], 'latest'])) - before0, ETH / 10n + ETH / 4n)
    const mine1 = await claims.myClaims(db, ts * 1000, mem[1], cfg, reader)
    assert.equal(mine1.claims.length, 1)
    const before1 = BigInt(await rpc('eth_getBalance', [M[1], 'latest']))
    assert.equal((await send(RELAYER, contract, mine1.claims[0].data)).status, '0x1')
    assert.equal(BigInt(await rpc('eth_getBalance', [M[1], 'latest'])) - before1, ETH / 20n)
    assert.deepEqual((await claims.myClaims(db, ts * 1000, mem[0], cfg, reader)).claims.map((x) => x.state), ['claimed', 'claimed'])
    assert.equal(await reader.isClaimed(1, 1), true)
    // a claim sent twice reverts with AlreadyClaimed, which the page says in plain words
    const twice = await rpc('eth_call', [{ from: M[1], to: contract, data: mine1.claims[0].data }, 'latest']).catch((e) => e)
    assert.equal(claims.ERROR_WORDS[String(twice.data ?? '').slice(0, 10)], 'This line is already claimed.')

    // after the end: roundState 3, M2's unclaimed line reads "ended", a claim reverts with Ended, sweep returns the rest
    await rpc('evm_increaseTime', [9 * 86400])
    await rpc('evm_mine')
    assert.equal(await reader.roundState(2), 3)
    const late = await claims.myClaims(db, (ts + 9 * 86400) * 1000, mem[2], cfg, reader)
    assert.deepEqual(late.claims.map((x) => x.state), ['ended'])
    const data2 = claims.claimData(2, r2.claims[1])
    const ended = await rpc('eth_call', [{ from: M[2], to: contract, data: data2 }, 'latest']).catch((e) => e)
    assert.match(claims.ERROR_WORDS[String(ended.data ?? '').slice(0, 10)] ?? '', /has ended/)
    const safeBefore = BigInt(await rpc('eth_getBalance', [SAFE, 'latest']))
    assert.equal((await send(RELAYER, contract, '0x' + keccak256Hex(new TextEncoder().encode('sweep(uint256)')).slice(2, 10) + w32(2))).status, '0x1')
    assert.equal(BigInt(await rpc('eth_getBalance', [SAFE, 'latest'])) - safeBefore, ETH / 8n, 'the unclaimed line went back to the Marketing Safe')
    assert.equal(await reader.roundState(2), 4, 'closed')
    assert.equal(BASE_USDC.length, 42)
  } finally {
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(anvil.pid), '/t', '/f'], { stdio: 'ignore' })
    else anvil.kill('SIGKILL')
  }
})

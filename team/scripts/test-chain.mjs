// On-chain task checks (node --test team/scripts/test-chain.mjs). Every verifier runs against REAL mainnet
// transactions recorded by record-chain-fixtures.mjs (fixtures/chain/*.json, receipts exactly as Railhaus returned
// them), answered by fixture-rpc.mjs. Pass and fail cases per fixture; the few cases a chain cannot give on demand
// (a reverted launch, a liquidity removal) are made from a real fixture by changing one field and are named "derived".
// The HTTP part walks the roles: ambassador and staff send proof, only a lead or the owner approves, and only what the
// chain proved; a screenshot is refused; points land once.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import * as c from '../server/core.mjs'
import * as v from '../server/verify.mjs'
import * as oc from '../server/onchain.mjs'
import { one, openDb } from '../server/db.mjs'
import { createApp } from '../server/app.mjs'
import { productById } from '../server/products.mjs'
import { fakeRpc, loadFixtures } from './fixture-rpc.mjs'
import { build, facts, findOps } from './sync-onchain.mjs'

const FX = loadFixtures()
const H = 3_600_000
const D = 24 * H
const ENV = { TEAM_RPC_TEMPLATE: 'http://rpc.test/evm/{chainId}' }
const OTHER = '0x1111111111111111111111111111111111111111'
const blockAt = (f) => Number(f.block.timestamp) * 1000
const byAction = (a) => FX.filter((f) => f.action === a && !f.expect)
const member = (wallet, extra = {}) => ({ id: 1, wallet, wallet_verified_at: wallet ? 1 : null, payout_wallet: null, payout_wallet_at: null, ...extra })
const task = (f, extra = {}) => ({ template: f.action, created_at: blockAt(f) - H, chain_id: null, ...extra })
const run = (t, m, input, opts = {}) => oc.checkChain(t, m, input, { fetchImpl: fakeRpc(opts.fixtures ?? FX, opts.rpc), env: ENV, now: Date.now(), maxScan: 400, chunk: 50_000, ...opts.check })

test('fixtures: real mainnet transactions for every on-chain action that has happened on chain, from the registry contracts', () => {
  assert.ok(FX.length >= 3, 'recorded fixtures exist')
  for (const f of FX) {
    const contracts = Object.values(oc.ONCHAIN.actions[f.action].chains[f.chainId] ?? {}).filter((x) => /^0x/.test(x)).map((x) => x.toLowerCase())
    assert.ok(contracts.length, `${f.file}: chain ${f.chainId} is in the registry for ${f.action}`)
    assert.ok(f.receipt.logs.some((l) => contracts.includes(l.address.toLowerCase()) && l.topics[0] === oc.EVENTS[f.event].topic), `${f.file}: the recorded event comes from a registry contract`)
    assert.match(f.file, new RegExp(`^${f.action}-${f.chainId}-${f.event}-`), `${f.file}: named after what it holds`)
    assert.equal(f.receipt.status, '0x1', f.file)
  }
  // the event topics the verifier computes match what the chain emitted
  const seen = new Set(FX.flatMap((f) => f.receipt.logs.map((l) => l.topics[0])))
  for (const ev of new Set(FX.map((f) => f.event))) assert.ok(seen.has(oc.EVENTS[ev].topic), ev)
  for (const a of ['rh_swap', 'core_liquidity']) assert.ok(byAction(a).length, `a real ${a} fixture`)
})

test('onchain.json is generated from the gully-ops registry and is not behind it (when gully-ops is next to the repo)', () => {
  const d = oc.ONCHAIN
  assert.match(d.source.sha, /^[0-9a-f]{40}$/)
  for (const [id, ch] of Object.entries(d.chains)) assert.ok(ch.name && (ch.explorer === null || /^https:\/\//.test(ch.explorer)), id)
  assert.deepEqual(Object.keys(d.actions).sort(), Object.keys(oc.CHAIN_TEMPLATES).sort())
  // RouterHouse swaps read the router the manifest names; Gully Core launches read the registry + kit of each record
  for (const ch of Object.values(d.actions.rh_swap.chains)) assert.match(ch.fillRouter, /^0x[0-9a-fA-F]{40}$/)
  for (const ch of Object.values(d.actions.core_launch.chains)) assert.ok(ch.launchRegistry || ch.launchpadKitV2)
  const ops = findOps()
  if (!ops) return // the image has no gully-ops checkout: the file is checked where the repo sits next to it
  let next
  try {
    next = build(ops)
  } catch {
    return // a checkout without origin/main fetched cannot be compared
  }
  assert.equal(facts(d), facts(next), 'team/data/onchain.json is behind gully-ops: run node team/scripts/sync-onchain.mjs')
})

test('parseProof and chainFromLink: hashes, explorer links, token addresses only for launches', () => {
  const h = '0x' + 'ab'.repeat(32)
  assert.deepEqual(oc.parseProof(h, 'rh_swap'), { hash: h })
  assert.deepEqual(oc.parseProof(`https://basescan.org/tx/${h.toUpperCase().replace('0X', '0x')}`, 'rh_swap'), { hash: h })
  assert.deepEqual(oc.parseProof('0x' + 'cd'.repeat(20), 'core_launch'), { token: '0x' + 'cd'.repeat(20) })
  assert.equal(oc.parseProof('0x' + 'cd'.repeat(20), 'rh_swap'), null)
  assert.equal(oc.parseProof('a screenshot of my swap', 'rh_swap'), null)
  assert.equal(oc.chainFromLink(`https://basescan.org/tx/${h}`), 8453)
  assert.equal(oc.chainFromLink(`https://bscscan.com/tx/${h}`), 56)
  assert.equal(oc.chainFromLink('https://example.com/tx/1'), null)
  assert.throws(() => oc.rpcUrlFor(8453, { TEAM_RPC_TEMPLATE: 'https://rpc.gullyrpc.xyz/x/evm/{chainId}' }), /retired/)
  assert.equal(oc.rpcUrlFor(56, {}), 'https://rpc.railhaus.xyz/gully-internal/evm/56')
})

// real transactions recorded as fail cases (for example a liquidity removal): the check must say exactly this
for (const f of FX.filter((x) => x.expect)) {
  test(`real tx ${f.action} on ${f.chainId} (${f.tx.hash.slice(0, 10)}) is refused: ${f.expectWhy}`, async () => {
    const r = await run(task(f), member(f.tx.from), f.tx.hash)
    assert.equal(r.result, f.expect, r.note)
    assert.equal(r.state, 'failed')
  })
}

for (const f of FX.filter((x) => !x.expect)) {
  const name = `${f.action} on ${f.chainId} (${f.event}, ${f.tx.hash.slice(0, 10)})`
  test(`real tx ${name}: verified for the sender, with the explorer link`, async () => {
    const r = await run(task(f), member(f.tx.from), f.tx.hash)
    assert.equal(r.result, 'verified', r.note)
    assert.equal(r.state, 'verified')
    assert.equal(r.chainId, f.chainId)
    assert.equal(r.txHash, f.tx.hash.toLowerCase())
    assert.equal(r.blockAt, blockAt(f))
    const ex = oc.ONCHAIN.chains[f.chainId].explorer
    if (ex) assert.equal(r.explorer, `${ex}/tx/${f.tx.hash.toLowerCase()}`)
    // the explorer link works as proof too, and pins the chain
    if (ex) assert.equal((await run(task(f), member(f.tx.from), `${ex}/tx/${f.tx.hash}`)).result, 'verified')
    // a task pinned to its chain still finds it
    assert.equal((await run(task(f, { chain_id: f.chainId }), member(f.tx.from), f.tx.hash)).result, 'verified')
  })
  test(`real tx ${name}: wrong wallet, too early, no wallet, pinned to another chain`, async () => {
    const ww = await run(task(f), member(OTHER), f.tx.hash)
    assert.equal(ww.result, 'wrong_wallet', ww.note)
    assert.equal(ww.state, 'failed')
    assert.match(ww.note, /not your wallet/)
    // a member whose payout wallet (signed) sent it is accepted even when the Oriden wallet is another one
    assert.equal((await run(task(f), member(OTHER, { payout_wallet: f.tx.from, payout_wallet_at: 1 }), f.tx.hash)).result, 'verified')
    // a wallet that is not proven does not count
    assert.equal((await run(task(f), member(f.tx.from, { wallet_verified_at: null }), f.tx.hash)).result, 'no_wallet')
    const early = await run(task(f, { created_at: blockAt(f) + 60_000 }), member(f.tx.from), f.tx.hash)
    assert.equal(early.result, 'too_early', early.note)
    const other = oc.chainsFor(f.action).find((x) => x.id !== f.chainId)
    if (other) assert.equal((await run(task(f, { chain_id: other.id }), member(f.tx.from), f.tx.hash)).result, 'not_found')
  })
  test(`real tx ${name}: is not another action`, async () => {
    for (const a of Object.keys(oc.CHAIN_TEMPLATES)) {
      if (a === f.action || (a.endsWith('launch') && f.action.endsWith('launch')) || !oc.isOpen(a) || !oc.ONCHAIN.actions[a].chains[f.chainId]) continue
      const r = await run({ template: a, created_at: blockAt(f) - H }, member(f.tx.from), f.tx.hash)
      assert.ok(['wrong_action', 'verified'].includes(r.result), `${a}: ${r.result}`)
      // a swap is never a launch or a pool, and a launch is never a swap
      if (f.action === 'rh_swap' || a === 'rh_swap') assert.equal(r.result, 'wrong_action', `${f.action} sent as ${a}: ${r.note}`)
    }
  })
}

test('derived from a real tx: a reverted transaction is not proof', async () => {
  const f = FX.find((x) => !x.expect)
  const bad = { ...f, receipt: { ...f.receipt, status: '0x0' } }
  const r = await run(task(f), member(f.tx.from), f.tx.hash, { fixtures: [bad] })
  assert.equal(r.result, 'failed_tx')
})

test('derived from a real tx: removing liquidity is not adding it', async () => {
  const f = FX.find((x) => x.event === 'ModifyLiquidity' && !x.expect)
  if (!f) return
  const flip = (l) => {
    if (l.topics[0] !== oc.EVENTS.ModifyLiquidity.topic) return l
    const w = l.data.slice(2).match(/.{64}/g)
    w[2] = 'f'.repeat(56) + 'ffffff00' // a negative liquidityDelta
    return { ...l, data: '0x' + w.join('') }
  }
  const bad = { ...f, receipt: { ...f.receipt, logs: f.receipt.logs.map(flip) } }
  const hasOther = bad.receipt.logs.some((l) => [oc.EVENTS.CLInitialize.topic, oc.EVENTS.BinMint.topic, oc.EVENTS.BinInitialize.topic].includes(l.topics[0]))
  const r = await run(task(f), member(f.tx.from), f.tx.hash, { fixtures: [bad] })
  assert.equal(r.result, hasOther ? 'verified' : 'wrong_action', r.note)
})

test('a hash no chain knows is Not found; a chain that cannot be read is retried, never failed', async () => {
  const f = FX.find((x) => x.action === 'rh_swap') ?? FX[0]
  const nf = await run(task(f), member(f.tx.from), '0x' + '12'.repeat(32))
  assert.equal(nf.result, 'not_found')
  assert.equal(nf.state, 'failed')
  const ids = oc.chainsFor(f.action).map((x) => x.id)
  const down = await run(task(f), member(f.tx.from), f.tx.hash, { rpc: { down: ids } })
  assert.equal(down.result, 'rpc')
  assert.equal(down.state, 'error')
  // a connection that reads another chain is refused, not trusted
  const wrong = await run(task(f), member(f.tx.from), f.tx.hash, { rpc: { wrongChain: ids } })
  assert.equal(wrong.state, 'error')
})

test('a launch is found from its token address alone', async () => {
  const f = FX.find((x) => x.action === 'core_launch')
  if (!f) return
  const token = oc.matches('core_launch', f.chainId, f.receipt).find((m) => m.token)?.token
  assert.ok(token)
  const r = await run(task(f), member(f.tx.from), token)
  assert.equal(r.result, 'verified', r.note)
  assert.equal(r.token, token)
  assert.equal((await run(task(f), member(f.tx.from), '0x' + '77'.repeat(20))).result, 'not_found')
})

test('kre8 launches stay closed until the registry marks a kre8 chain live', () => {
  assert.equal(oc.isOpen('kre8_launch'), Object.keys(oc.ONCHAIN.actions.kre8_launch.chains).length > 0)
  for (const [id, st] of Object.entries(oc.ONCHAIN.actions.kre8_launch.chainStates)) if (st !== 'live') assert.ok(!oc.ONCHAIN.actions.kre8_launch.chains[id], id)
})

/* ------------------------------------------------------- rules in the db --- */

function world() {
  const db = openDb()
  const get = (id) => one(db, 'select * from members where id = ?', id)
  const T = Date.now() - 400 * D
  const owner = get(c.ensureOwner(db, T, { sub: 'owner-sub' }))
  const add = (email, role) => {
    const m = c.invite(db, T, owner, { email, role })
    return c.memberForSignIn(db, T, { sub: `sub-${m.id}`, email, emailVerified: true, name: email.split('@')[0] })
  }
  return { db, owner, get, lead: add('lead@x.org', 'lead'), amb: add('amb@x.org', 'ambassador'), staff: add('staff@x.org', 'staff'), seo: add('seo@x.org', 'seo') }
}
const deps = { award: c.award, audit: c.audit, fetchImpl: fakeRpc(FX), env: ENV }

test('rules: on-chain task product comes from the template; closed actions and wrong chains are refused', () => {
  const w = world()
  const f = FX.find((x) => x.action === 'rh_swap') ?? FX[0]
  const t = c.createTask(w.db, blockAt(f) - H, w.owner, { template: f.action, title: 'Do one swap', product: 'zayden' })
  assert.equal(t.product, productById(oc.CHAIN_TEMPLATES[f.action].product).id)
  assert.notEqual(t.product, 'zayden')
  assert.ok(t.onchain && t.onchain.chains.length)
  assert.throws(() => c.createTask(w.db, Date.now(), w.owner, { template: f.action, title: 'x', chainId: 424242 }), (e) => e.code === 'bad_chain')
  if (!oc.isOpen('kre8_launch')) assert.throws(() => c.createTask(w.db, Date.now(), w.owner, { template: 'kre8_launch', title: 'Launch on kre8' }), (e) => e.code === 'not_open')
})

test('rules: proof is a hash, never a screenshot; one transaction counts once; only a proved task is approved; points once', async () => {
  const w = world()
  const f = FX.find((x) => x.action === 'rh_swap') ?? FX[0]
  c.setVerifiedWallet(w.db, blockAt(f) - 2 * H, w.amb.id, f.tx.from)
  const mk = (who) => c.createTask(w.db, blockAt(f) - H, w.owner, { template: f.action, title: 'Do one swap', assigneeId: who.id })
  const t1 = mk(w.amb)
  assert.throws(() => c.submitProof(w.db, Date.now(), w.get(w.amb.id), t1.id, { url: f.tx.hash, file: 'abc.png' }), (e) => e.code === 'no_screenshots')
  assert.throws(() => c.submitProof(w.db, Date.now(), w.get(w.amb.id), t1.id, { url: 'https://x.com/me/status/1' }), (e) => e.code === 'bad_proof')
  c.submitProof(w.db, Date.now(), w.get(w.amb.id), t1.id, { url: f.tx.hash })
  // nobody approves before the chain check ran, the owner included
  assert.throws(() => c.decideTask(w.db, Date.now(), w.owner, t1.id, { approve: true }), (e) => e.code === 'not_verified')
  const out = await v.verifySubmitted(w.db, Date.now(), t1.id, deps)
  assert.equal(out.state, 'verified', out.note)
  const seen = c.getTask(w.db, Date.now(), w.get(w.amb.id), t1.id)
  assert.equal(seen.status, 'submitted') // waits for a lead
  assert.equal(seen.onchain.result, 'verified')
  assert.equal(seen.onchain.chainId, f.chainId)
  assert.match(seen.onchain.explorer ?? 'none', oc.ONCHAIN.chains[f.chainId].explorer ? /\/tx\/0x/ : /none/)
  // staff and ambassadors do not approve
  assert.throws(() => c.decideTask(w.db, Date.now(), w.get(w.staff.id), t1.id, { approve: true }), (e) => e.status === 403)
  assert.throws(() => c.decideTask(w.db, Date.now(), w.get(w.amb.id), t1.id, { approve: true }), (e) => e.status === 403)
  c.decideTask(w.db, Date.now(), w.get(w.lead.id), t1.id, { approve: true })
  const pts = one(w.db, "select * from points where member_id = ? and kind = 'onchain'", w.amb.id)
  assert.equal(pts.points, 8)
  assert.equal(pts.ref, `task:${t1.id}`)
  assert.equal(c.getTask(w.db, Date.now(), w.get(w.amb.id), t1.id).byHand, false)
  // the same transaction for a second task is refused at once
  const t2 = mk(w.amb)
  assert.throws(() => c.submitProof(w.db, Date.now(), w.get(w.amb.id), t2.id, { url: f.tx.hash }), (e) => e.code === 'tx_used')
})

test('rules: the wrong wallet is sent back with the reason; seo does not see on-chain work; ambassadors and staff can take it', async () => {
  const w = world()
  const f = FX.find((x) => x.action === 'rh_swap') ?? FX[0]
  c.setVerifiedWallet(w.db, Date.now(), w.staff.id, OTHER)
  const t = c.createTask(w.db, blockAt(f) - H, w.owner, { template: f.action, title: 'Do one swap', assigneeId: w.staff.id })
  c.submitProof(w.db, Date.now(), w.get(w.staff.id), t.id, { url: f.tx.hash })
  const out = await v.verifySubmitted(w.db, Date.now(), t.id, deps)
  assert.equal(out.state, 'failed')
  const back = c.getTask(w.db, Date.now(), w.get(w.staff.id), t.id)
  assert.equal(back.status, 'rejected')
  assert.equal(back.onchain.result, 'wrong_wallet')
  assert.match(back.rejectReason, /not your wallet/)
  const open = c.createTask(w.db, Date.now(), w.owner, { template: f.action, title: 'Open swap' })
  assert.ok(c.listTasks(w.db, Date.now(), w.get(w.amb.id), { scope: 'open' }).some((x) => x.id === open.id))
  assert.ok(c.listTasks(w.db, Date.now(), w.get(w.staff.id), { scope: 'open' }).some((x) => x.id === open.id))
  assert.ok(!c.listTasks(w.db, Date.now(), w.get(w.seo.id), { scope: 'open' }).some((x) => x.id === open.id))
})

/* ------------------------------------------------------------- HTTP roles --- */

test('HTTP: roles on one on-chain task, end to end (ambassador sends the hash, sees Verified, lead approves, points)', async () => {
  const f = FX.find((x) => x.action === 'rh_swap') ?? FX[0]
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'team-chain-'))
  const app = createApp({ DATA_DIR: dir, TEAM_DEV_LOGIN: '1', TEAM_OWNER_SUB: 'owner-sub', TEAM_BASE_URL: 'https://team.gullylabs.xyz', ...ENV }, { fetchImpl: fakeRpc(FX) })
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r))
  const base = `http://127.0.0.1:${app.server.address().port}`
  try {
    const owner = one(app.db, "select * from members where role = 'owner'")
    for (const [email, role] of [['lead@x.org', 'lead'], ['staff@x.org', 'staff'], ['amb@x.org', 'ambassador'], ['seo@x.org', 'seo']]) c.invite(app.db, Date.now(), owner, { email, role })
    const as = async (email) => {
      const r = await fetch(`${base}/auth/dev?as=${email}`, { redirect: 'manual' })
      const cookie = r.headers.get('set-cookie').split(';')[0]
      const me = await (await fetch(`${base}/api/me`, { headers: { cookie } })).json()
      const call = async (p, body) => {
        const res = await fetch(base + p, body === undefined ? { headers: { cookie } } : { method: 'POST', headers: { cookie, 'content-type': 'application/json', 'x-csrf': me.csrf }, body: JSON.stringify(body) })
        return { status: res.status, body: await res.json().catch(() => null) }
      }
      return { me, call }
    }
    const lead = await as('lead@x.org')
    const amb = await as('amb@x.org')
    const staff = await as('staff@x.org')
    const seo = await as('seo@x.org')
    // the task form lists the on-chain types and where they run
    assert.ok(lead.me.chainTasks.some((x) => x.template === f.action && x.open && x.chains.length))
    // only leads and the owner make tasks
    assert.equal((await staff.call('/api/tasks', { template: f.action, title: 'x' })).status, 403)
    assert.equal((await amb.call('/api/tasks', { template: f.action, title: 'x' })).status, 403)
    const made = await lead.call('/api/tasks', { template: f.action, title: 'Swap on RouterHouse' })
    assert.equal(made.status, 200, JSON.stringify(made.body))
    const id = made.body.id
    // the task was set before the real transaction (the fixture is older than today)
    app.db.prepare('update tasks set created_at = ? where id = ?').run(blockAt(f) - H, id)
    c.setVerifiedWallet(app.db, Date.now(), amb.me.member.id, f.tx.from)
    assert.equal((await seo.call(`/api/tasks/${id}/assign`, { assigneeId: seo.me.member.id })).status, 403)
    assert.equal((await amb.call(`/api/tasks/${id}/assign`, { assigneeId: amb.me.member.id })).status, 200)
    // a screenshot is refused before anything is stored
    const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c626001000000ffff03000006000557bfabd40000000049454e44ae426082', 'hex').toString('base64')
    const shot = await amb.call(`/api/tasks/${id}/proof`, { url: f.tx.hash, file: png })
    assert.equal(shot.status, 400)
    assert.equal(shot.body.code, 'no_screenshots')
    const sent = await amb.call(`/api/tasks/${id}/proof`, { url: f.tx.hash })
    assert.equal(sent.status, 200, JSON.stringify(sent.body))
    assert.equal(sent.body.check.state, 'verified', sent.body.check.note)
    assert.equal(sent.body.onchain.result, 'verified')
    // ambassador and staff cannot approve; the lead can
    assert.equal((await amb.call(`/api/tasks/${id}/decide`, { approve: true })).status, 403)
    assert.equal((await staff.call(`/api/tasks/${id}/decide`, { approve: true })).status, 403)
    const ok = await lead.call(`/api/tasks/${id}/decide`, { approve: true })
    assert.equal(ok.status, 200, JSON.stringify(ok.body))
    assert.equal(ok.body.status, 'approved')
    const pts = await amb.call('/api/points')
    assert.equal(pts.status, 200)
    assert.ok(pts.body.ledger.some((r) => r.kind === 'onchain' && r.points === 8))
    // a second approve changes nothing and pays nothing twice
    assert.equal((await lead.call(`/api/tasks/${id}/decide`, { approve: true })).status, 400)
    assert.equal(one(app.db, "select count(*) n from points where kind = 'onchain'").n, 1)
  } finally {
    await new Promise((r) => app.server.close(r))
  }
})

test('regression (journey gate 2026-12-21): a transaction another task already holds is refused as used, never a crash', async () => {
  const w = world()
  const f = FX.find((x) => x.action === 'rh_swap')
  c.setVerifiedWallet(w.db, blockAt(f) - 2 * H, w.amb.id, f.tx.from)
  const old = c.createTask(w.db, blockAt(f) - H, w.owner, { template: f.action, title: 'Older task', assigneeId: w.amb.id })
  // a row from before used_posts existed: the task holds the post id, used_posts has nothing
  w.db.prepare('update tasks set post_id = ? where id = ?').run(`tx:${f.chainId}:${f.tx.hash.toLowerCase()}`, old.id)
  const t = c.createTask(w.db, blockAt(f) - H, w.owner, { template: f.action, title: 'New task', assigneeId: w.amb.id })
  c.submitProof(w.db, Date.now(), w.get(w.amb.id), t.id, { url: f.tx.hash })
  const out = await v.verifySubmitted(w.db, Date.now(), t.id, deps)
  assert.equal(out.state, 'failed')
  assert.match(out.note, /already sent in/)
  assert.equal(c.getTask(w.db, Date.now(), w.get(w.amb.id), t.id).onchain.result, 'used')
})

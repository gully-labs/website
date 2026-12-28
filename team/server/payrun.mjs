// The Monday pay run, paid from the owner's own wallet in his browser (owner 2026-12-28: "I'm using an EOA wallet and
// no timelock for teams"). The server never holds a key and never sends: it builds every transaction itself (no
// address or amount is ever taken from the browser), the owner's wallet signs it, and a line is paid only when Base
// shows the USDC Transfer from the registered paying wallet to that person's wallet for that exact amount.
//
//   payer    the owner registers the wallet he pays from by signing a plain message with it (no gas). Every pay
//            transaction is built for that address; another account in the wallet is refused in the browser, and a
//            transaction from another address can never mark a line paid.
//   batch    one transaction pays every line: Disperse (disperse.app) on Base, disperseTokenSimple(token, wallets,
//            amounts), which moves USDC straight from the paying wallet to each wallet (transferFrom), so each line
//            still has its own Transfer log from the payer. Evidence for the contract (2026-12-28): the same address
//            the official app ships (0xD152…2150, in disperse.app's own bundle together with this exact code), the
//            code read on Base (identical to the Ethereum deployment but for the compiler's metadata hash), and a full
//            source match on Sourcify for chain 8453. The code is checked again on Base before every prompt
//            (DISPERSE_CODE_KECCAK); a different code stops the run.
//   approval exact amount only: approve(Disperse, total of the lines about to be paid). The pay transaction uses all
//            of it, so the allowance is back to 0 when the run is paid. Only a call from the paying wallet itself can
//            use that allowance in Disperse, and a second pay transaction for the same lines cannot succeed: the
//            allowance is gone after the first.
//   prompts  two for a run: the approval, then the payment. Each is a "round" (pay_rounds): asked (the wallet prompt
//            is open), sent (the wallet gave a hash), then done, failed or released. There is never more than one
//            live round, and nothing about the run can change while one is live.
//   states   wrong network and wrong account are caught in the browser before a prompt; a rejected prompt closes the
//            round at once; a reverted transaction closes it as failed; a transaction replaced in the wallet is found
//            by the payer's nonce and read from Base (a speed-up pays the lines, a cancel pays nothing); a prompt
//            that never answered, or a hash Base never saw, can be released by the owner only after Base shows no
//            payment, nothing of his is waiting on Base and three minutes have passed.
import crypto from 'node:crypto'
import { audit, fail, Fail, needOwner } from './core.mjs'
import { all, getSettings, one, run, tx } from './db.mjs'
import { BASE_CHAIN_ID, BASE_USDC, checkUsdc, onBase, rpc } from './chain.mjs'
import { keccak256Hex, recoverPersonalSign } from './vendor/evm-sig.mjs'
import * as fixed from './fixedpay.mjs'
import { queue as tgQueue } from './telegram.mjs'
import { addDays, laDay, mondayOf, startOfDay } from './time.mjs'

export const DISPERSE = '0xD152f549545093347A162Dce210e7293f1452150'
// keccak256 of the contract's code on Base without the trailing compiler metadata (the last 43 bytes)
export const DISPERSE_CODE_KECCAK = '0xab5361a2ceb73b9f4ae4dc31c9079082571483cbd6115cc3010aa93963634d6b'
export const SEL = { transfer: '0xa9059cbb', approve: '0x095ea7b3', allowance: '0xdd62ed3e', balanceOf: '0x70a08231', disperseTokenSimple: '0x51ba162c' }
const TRANSFER_TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'
export const CONFIRMATIONS = 2
export const WALLET_WAIT_MS = 90_000 // a prompt with no answer is "waiting for your wallet" this long
export const RELEASE_WAIT_MS = 180_000
export const DEAD_WAIT_MS = 60_000
export const MAX_LINES = 100 // lines in one pay transaction
const CHALLENGE_TTL = 10 * 60_000
const ADDR = /^0x[0-9a-fA-F]{40}$/
const HASH = /^0x[0-9a-fA-F]{64}$/
const lc = (a) => String(a ?? '').toLowerCase()
const word = (v) => (typeof v === 'bigint' ? v.toString(16) : lc(v).replace(/^0x/, '')).padStart(64, '0')
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex')
const money = (cents) => `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const centsOf = (units) => Number(BigInt(units) / 10_000n)
const centsUp = (units) => Number((BigInt(units) + 9_999n) / 10_000n) // what must be added is never said a cent short

/* ------------------------------------------------------------- calldata --- */

export const transferData = (to, units) => SEL.transfer + word(to) + word(BigInt(units))
export const approveData = (spender, units) => SEL.approve + word(spender) + word(BigInt(units))
/** disperseTokenSimple(address token, address[] recipients, uint256[] values) */
export function disperseData(token, wallets, units) {
  const n = BigInt(wallets.length)
  return SEL.disperseTokenSimple + word(token) + word(0x60n) + word(0x60n + 32n + 32n * n) + word(n) + wallets.map((w) => word(w)).join('') + word(n) + units.map((u) => word(BigInt(u))).join('')
}

/* ---------------------------------------------------------- chain reads --- */

/**
 * Everything the pay run reads on Base, over the server's own connection (TEAM_BASE_RPC). Tests pass a fetch stub.
 * Every method throws when Base cannot be read; callers turn that into "Base could not be read".
 */
export function baseReader({ rpcUrl = process.env.TEAM_BASE_RPC, fetchImpl = fetch } = {}) {
  const q = (method, params) => rpc(rpcUrl, fetchImpl, method, params)
  const hex = (n) => '0x' + Number(n).toString(16)
  const times = new Map()
  return {
    async head() {
      await onBase(rpcUrl, fetchImpl)
      return Number(await q('eth_blockNumber', []))
    },
    usdcOk: () => checkUsdc({ rpcUrl, fetchImpl }),
    async disperseOk() {
      const code = lc(await q('eth_getCode', [DISPERSE, 'latest']))
      const body = code.replace(/^0x/, '').replace(/a165627a7a72305820[0-9a-f]{64}0029$/, '')
      return body.length > 0 && keccak256Hex(Buffer.from(body, 'hex')) === DISPERSE_CODE_KECCAK
    },
    async account(payer) {
      const [usdc, eth, allowance, nl, np, gp] = await Promise.all([
        q('eth_call', [{ to: BASE_USDC, data: SEL.balanceOf + word(payer) }, 'latest']),
        q('eth_getBalance', [payer, 'latest']),
        q('eth_call', [{ to: BASE_USDC, data: SEL.allowance + word(payer) + word(DISPERSE) }, 'latest']),
        q('eth_getTransactionCount', [payer, 'latest']),
        q('eth_getTransactionCount', [payer, 'pending']),
        q('eth_gasPrice', []).catch(() => '0x0'),
      ])
      return { usdc: BigInt(usdc), eth: BigInt(eth), allowance: BigInt(allowance), nonceLatest: Number(nl), noncePending: Number(np), gasPrice: BigInt(gp) }
    },
    /** A dry run of one call from the paying wallet. -> { ok, out } (a revert is ok: false, never a throw) */
    async call(tx) {
      try {
        return { ok: true, out: await q('eth_call', [tx, 'latest']) }
      } catch {
        return { ok: false, out: null }
      }
    },
    async gas(tx) {
      try {
        return BigInt(await q('eth_estimateGas', [tx]))
      } catch {
        return null
      }
    },
    async receipt(hash) {
      const rc = await q('eth_getTransactionReceipt', [hash])
      return rc ? { ok: rc.status === '0x1', block: Number(rc.blockNumber), logs: (rc.logs ?? []).map((l) => ({ ...l, blockNumber: l.blockNumber ?? rc.blockNumber, transactionHash: l.transactionHash ?? rc.transactionHash })) } : null
    },
    async txByHash(hash) {
      const t = await q('eth_getTransactionByHash', [hash])
      return t ? { from: lc(t.from), to: lc(t.to), input: lc(t.input ?? t.data ?? '0x'), nonce: Number(t.nonce), mined: t.blockNumber != null } : null
    },
    async blockTime(block) {
      if (!times.has(block)) times.set(block, Number((await q('eth_getBlockByNumber', [hex(block), false])).timestamp) * 1000)
      return times.get(block)
    },
    /** Every USDC Transfer log out of `payer` in [fromBlock, toBlock]. */
    async payerLogs(payer, fromBlock, toBlock, chunk = 9_000) {
      const out = []
      for (let a = Math.max(0, fromBlock); a <= toBlock; a += chunk) {
        const b = Math.min(toBlock, a + chunk - 1)
        out.push(...((await q('eth_getLogs', [{ address: BASE_USDC, fromBlock: hex(a), toBlock: hex(b), topics: [TRANSFER_TOPIC, '0x' + word(payer)] }])) ?? []))
      }
      return out
    },
  }
}
/** A raw log -> { txHash, logIndex, block, from, to, units } when it is a USDC Transfer on Base, else null. */
export function usdcTransfer(l) {
  if (!l || l.removed || lc(l.address) !== lc(BASE_USDC) || l.topics?.length !== 3 || lc(l.topics[0]) !== TRANSFER_TOPIC) return null
  return { txHash: lc(l.transactionHash), logIndex: Number(l.logIndex), block: Number(l.blockNumber), from: '0x' + lc(l.topics[1]).slice(26), to: '0x' + lc(l.topics[2]).slice(26), units: BigInt(l.data).toString() }
}

/* ---------------------------------------------------------------- payer --- */

/** Step 1 of registering the paying wallet: the text the owner signs with it. */
export function payerChallenge(db, now, actor, address) {
  needOwner(actor)
  if (!ADDR.test(String(address ?? ''))) fail(400, 'bad_address', 'That is not a wallet address (0x and 40 characters).')
  run(db, 'delete from wallet_challenges where created_at < ?', now - CHALLENGE_TTL)
  const nonce = 'payer-' + crypto.randomBytes(12).toString('hex')
  const message = `Gully Labs team portal\nI pay the team from this wallet.\nWallet: ${address}\nOwner: ${actor.id}\nNonce: ${nonce}\nIssued: ${new Date(now).toISOString()}`
  run(db, 'insert into wallet_challenges (nonce, member_id, address, message, created_at) values (?,?,?,?,?)', nonce, actor.id, address, message, now)
  return { nonce, message }
}
/** Step 2: the signature. Only a wallet that signed is ever the paying wallet. Refused while a payment is in flight. */
export function setPayer(db, now, actor, { nonce, signature }) {
  needOwner(actor)
  const c = /^payer-/.test(String(nonce ?? '')) ? one(db, 'select * from wallet_challenges where nonce = ? and member_id = ?', String(nonce), actor.id) : null
  if (!c || now - c.created_at > CHALLENGE_TTL) fail(400, 'stale', 'This signing request is old. Start again.')
  const signer = recoverPersonalSign(c.message, signature)
  run(db, 'delete from wallet_challenges where nonce = ?', c.nonce)
  if (!signer || lc(signer) !== lc(c.address)) fail(400, 'bad_signature', 'The signature does not come from that wallet. Sign with the wallet you pay from.')
  if (fixed.liveRound(db)) fail(409, 'in_flight', 'A payment is waiting for your wallet or for Base. Finish it first.')
  const before = getSettings(db).payer_eoa || null
  return tx(db, () => {
    for (const [k, v] of [['payer_eoa', signer], ['payer_eoa_at', String(now)]]) run(db, 'insert into settings (key, value) values (?,?) on conflict(key) do update set value = excluded.value', k, v)
    audit(db, now, actor.id, 'payer.set', null, { from: before, to: signer })
    return { payer: signer, payerAt: now }
  })
}

/* --------------------------------------------------------------- ledger --- */

const cursorOf = (db, key) => Number(one(db, 'select value from alert_cursors where key = ?', key)?.value ?? 0)
const setCursor = (db, key, v) => run(db, 'insert into alert_cursors (key, value) values (?,?) on conflict(key) do update set value = excluded.value', key, String(v))

/**
 * Marks lines paid from USDC Transfer logs out of the paying wallet. One log pays one line, once: the oldest waiting
 * line of a Monday run built for that payer, to that wallet, for exactly that amount, built at or before the log's
 * block. When no waiting line fits, a line that was taken out of its run (rolled or left out) is looked at too: money
 * that reached the person for days nobody has paid yet counts for those days, so they are never paid a second time.
 * The run built since then no longer equals the plans and asks to be built again (verifyRun).
 * A log that matches nothing is the owner's own business and is left alone. `times` = block -> ms.
 * -> [paid payout ids]
 */
export function settleLogs(db, now, payer, transfers, times) {
  const paid = []
  tx(db, () => {
    for (const t of [...transfers].sort((a, b) => a.block - b.block || a.logIndex - b.logIndex)) {
      if (lc(t.from) !== lc(payer)) continue
      if (one(db, 'select 1 from chain_transfers where tx_hash = ? and log_index = ?', t.txHash, t.logIndex)) continue
      const late = () =>
        one(db, "select p.id, p.batch_id, p.member_id, p.cents from payouts p join batches b on b.id = p.batch_id where b.payer_kind = 'eoa' and lower(b.safe) = ? and p.status = 'cancelled' and p.basis in (?, ?) and lower(p.wallet) = ? and p.units = ? and coalesce(b.from_block, 0) <= ? and not exists (select 1 from payouts q where q.member_id = p.member_id and q.basis = p.basis and q.status = 'paid' and q.to_day >= p.from_day) and not exists (select 1 from ref_reward_lines l join ref_reward_lines k on k.reward_id = l.reward_id join payouts q on q.id = k.payout_id where l.payout_id = p.id and q.status = 'paid') order by b.id desc, p.id desc limit 1", lc(payer), ...fixed.LINES, lc(t.to), String(t.units), t.block)
      const line = one(db, "select p.id, p.batch_id, p.member_id, p.cents from payouts p join batches b on b.id = p.batch_id where b.payer_kind = 'eoa' and lower(b.safe) = ? and p.status = 'ready' and p.basis in (?, ?) and lower(p.wallet) = ? and p.units = ? and coalesce(b.from_block, 0) <= ? order by b.id, p.id limit 1", lc(payer), ...fixed.LINES, lc(t.to), String(t.units), t.block) ?? late()
      if (!line) continue
      const ts = times.get(t.block) ?? now
      run(db, 'insert into chain_transfers (tx_hash, log_index, block, ts, from_addr, to_addr, units, payout_id) values (?,?,?,?,?,?,?,?)', t.txHash, t.logIndex, t.block, ts, lc(payer), lc(t.to), String(t.units), line.id)
      run(db, "update payouts set status = 'paid', tx_hash = ?, paid_at = ? where id = ? and status in ('ready','cancelled')", t.txHash, ts, line.id)
      run(db, 'update batches set safe_tx_hash = coalesce(safe_tx_hash, ?) where id = ?', t.txHash, line.batch_id)
      fixed.settleBatch(db, line.batch_id)
      audit(db, now, null, 'payout.paid', line.id, { tx: t.txHash, via: 'own wallet, read on Base' })
      tgQueue(db, now, line.member_id, 'paid', String(line.id), `Paid: ${money(line.cents)} reached your wallet on Base.`, '/')
      paid.push(line.id)
    }
  })
  return paid
}

/** Reads the payer's USDC transfers on Base since the run was built (or since the last read) and settles them. */
async function sync(db, now, b, R, head, fromBlock = null) {
  const key = `payrun_scan_${b.id}`
  const to = head - CONFIRMATIONS
  // a little before the run was built, so a payment of an older run that landed in between is seen
  const from = fromBlock ?? Math.max(Number(b.from_block) - 60, cursorOf(db, key) - 20)
  if (to < from) return []
  const logs = (await R.payerLogs(b.safe, from, to)).map(usdcTransfer).filter(Boolean)
  const times = new Map()
  for (const t of logs) if (!times.has(t.block)) times.set(t.block, await R.blockTime(t.block))
  const paid = settleLogs(db, now, b.safe, logs, times)
  if (fromBlock == null) setCursor(db, key, to)
  return paid
}

/** Before a run is built: every open run is read on Base first, so what was already paid is never rolled as unpaid. */
export async function catchUp(db, now, R, head) {
  const paid = []
  for (const b of all(db, "select * from batches where payer_kind = 'eoa' and status in ('ready','partial') order by id")) paid.push(...(await sync(db, now, b, R, head)))
  return paid
}

/* --------------------------------------------------------------- rounds --- */

const readyLines = (db, batchId) => all(db, "select p.*, coalesce(nullif(m.name, ''), m.email) as member_name from payouts p join members m on m.id = p.member_id where p.batch_id = ? and p.status = 'ready' order by p.id", batchId)
const closeRound = (db, now, r, state, note) => {
  run(db, 'update pay_rounds set state = ?, live = null, closed_at = ?, note = ? where id = ? and live = 1', state, now, note, r.id)
  audit(db, now, null, `payrun.round_${state}`, r.id, { step: r.step, tx: r.tx_hash ?? null, note })
}
const targetOf = (r) => (r.step === 'approve' ? BASE_USDC : DISPERSE)
const roundView = (r, extra = {}) => r && { id: r.id, runId: r.batch_id, step: r.step, state: r.state, txHash: r.tx_hash ?? null, totalCents: centsOf(r.total_units), lines: JSON.parse(r.line_ids).length, askedAt: r.asked_at, note: r.note ?? null, canRelease: false, ...extra }
const unread = () => fail(503, 'base_unread', 'Base could not be read right now. Nothing was asked of your wallet. Try again in a minute.')
const guard = (db, actor) => {
  needOwner(actor)
  const s = getSettings(db)
  if (s.payouts_open !== 1) fail(409, 'payouts_off', 'Payouts are switched off.')
  if (!ADDR.test(String(s.payer_eoa ?? ''))) fail(409, 'no_payer', 'Register the wallet you pay from first.')
  return s
}

/**
 * The next wallet prompt for this run, built entirely on the server: the exact approval, or the one transaction that
 * pays every waiting line. Before anything is asked: the run is checked against the plans, Base is read for payments
 * already made, the paying wallet must hold the total and gas, each line and the whole transaction are dry-run.
 * -> { done } | { resume, round } | { round: { id, step, token }, tx, review, paidIds }
 */
export async function ask(db, now, actor, batchId, R) {
  const s = guard(db, actor)
  const b = one(db, "select * from batches where id = ? and payer_kind = 'eoa'", Number(batchId)) ?? fail(404, 'not_found', 'No such run.')
  const live = fixed.liveRound(db)
  if (live) return { resume: true, round: roundView(live), paidIds: [] }
  if (b.status !== 'ready' && b.status !== 'partial') fail(409, 'bad_state', 'This run has nothing left to pay.')
  const v = fixed.verifyRun(db, b.id)
  if (!v.ok) throw new Fail(409, 'batch_mismatch', v.problems[0])
  const payer = s.payer_eoa
  let head, acct, paidIds
  try {
    head = await R.head()
    const usdc = await R.usdcOk()
    if (!usdc.ok) fail(409, 'usdc_check', 'The USDC contract on Base did not answer as USDC with 6 decimals. Nothing was asked of your wallet.')
    paidIds = await sync(db, now, b, R, head)
    const again = fixed.verifyRun(db, b.id) // a payment just found may have changed what is owed
    if (!again.ok) fail(409, 'batch_mismatch', again.problems[0])
    acct = await R.account(payer)
  } catch (e) {
    if (e.status) throw e
    unread()
  }
  const lines = readyLines(db, b.id).slice(0, MAX_LINES)
  const total = lines.reduce((a, l) => a + BigInt(l.units), 0n)
  if (!lines.length && acct.allowance === 0n) return { done: true, paidIds }
  let step, data, review
  try {
    if (lines.length) {
      if (acct.usdc < total) fail(409, 'short_usdc', `Your wallet holds ${money(centsOf(acct.usdc))} in USDC on Base and this run needs ${money(centsOf(total))}. Add ${money(centsUp(total - acct.usdc))} first.`)
      if (!(await R.disperseOk())) fail(409, 'contract_check', 'The pay contract on Base is not the code this portal checked. Nothing was asked of your wallet.')
      // each line by itself first, so a wallet Base refuses (a blocked address) is named before any prompt
      const bad = []
      for (const l of lines) {
        const r = await R.call({ from: payer, to: BASE_USDC, data: transferData(l.wallet, l.units) })
        if (!r.ok || !/1$/.test(r.out ?? '')) bad.push(l.member_name)
      }
      if (bad.length) fail(409, 'line_fails', `Base refuses a USDC payment to ${bad.join(', ')}. Leave ${bad.length === 1 ? 'them' : 'those people'} out of this run and ask for another wallet.`)
    }
    step = !lines.length || acct.allowance !== total ? 'approve' : 'send'
    data = step === 'approve' ? approveData(DISPERSE, total) : disperseData(BASE_USDC, lines.map((l) => l.wallet), lines.map((l) => l.units))
    const call = { from: payer, to: step === 'approve' ? BASE_USDC : DISPERSE, data }
    const sim = await R.call(call)
    if (!sim.ok) fail(409, 'sim_failed', 'The dry run of this transaction failed on Base, so nothing was asked of your wallet. Read Base again in a minute.')
    const gas = await R.gas(call)
    const cost = gas == null ? null : gas * acct.gasPrice
    if (acct.eth === 0n || (cost != null && acct.eth < (cost * 12n) / 10n)) fail(409, 'short_gas', 'Your wallet has too little ETH on Base for the network fee. Add a little ETH first.')
    review = { gasWei: cost == null ? null : cost.toString() }
  } catch (e) {
    if (e.status) throw e
    unread()
  }
  const token = crypto.randomBytes(18).toString('hex')
  const ids = step === 'send' ? lines.map((l) => l.id) : []
  // the lock: one live round at most (unique), and the run must still be exactly what was read and dry-run above
  const round = tx(db, () => {
    const again = readyLines(db, b.id).slice(0, MAX_LINES)
    if (again.length !== lines.length || again.some((l, i) => l.id !== lines[i].id || l.units !== lines[i].units || lc(l.wallet) !== lc(lines[i].wallet)) || !fixed.verifyRun(db, b.id).ok || lc(getSettings(db).payer_eoa) !== lc(payer)) fail(409, 'changed', 'The run changed while Base was being read. Try again.')
    if (fixed.liveRound(db)) fail(409, 'in_flight', 'A payment is already waiting for your wallet in another window.')
    const id = Number(run(db, "insert into pay_rounds (batch_id, step, state, live, token_hash, payer, total_units, line_ids, calldata, asked_at, ask_block) values (?,?,'asked',1,?,?,?,?,?,?,?)", b.id, step, sha(token), lc(payer), total.toString(), JSON.stringify(ids), data, now, head).lastInsertRowid)
    audit(db, now, actor.id, 'payrun.ask', id, { run: b.id, step, cents: centsOf(total), lines: lines.length })
    return id
  })
  return {
    round: { id: round, step, token },
    tx: { from: payer, to: step === 'approve' ? BASE_USDC : DISPERSE, data, value: '0x0', chainId: '0x' + BASE_CHAIN_ID.toString(16) },
    review: { ...review, step, totalCents: centsOf(total), lines: lines.length, persons: new Set(lines.map((l) => l.member_id)).size, payer, contract: DISPERSE, people: lines.map((l) => ({ member: l.member_name, cents: l.cents, wallet: l.wallet })) },
    paidIds,
  }
}
const liveWithToken = (db, actor, roundId, token) => {
  needOwner(actor)
  const r = one(db, 'select * from pay_rounds where id = ?', Number(roundId)) ?? fail(404, 'not_found', 'No such payment step.')
  if (typeof token !== 'string' || !crypto.timingSafeEqual(Buffer.from(sha(token)), Buffer.from(r.token_hash))) fail(403, 'bad_token', 'This step was started in another window. Continue there, or read Base again here.')
  return r
}
/** The wallet returned a transaction hash: the round is locked to it. The same answer twice is one answer. */
export function sent(db, now, actor, roundId, { token, txHash }) {
  const r = liveWithToken(db, actor, roundId, token)
  if (!HASH.test(String(txHash ?? ''))) fail(400, 'bad_hash', 'That is not a transaction hash.')
  if (r.tx_hash) return lc(r.tx_hash) === lc(txHash) ? roundView(r) : fail(409, 'locked', 'This step is already locked to another transaction.')
  if (r.live !== 1 || r.state !== 'asked') fail(409, 'bad_state', 'This step is closed. Read Base again.')
  run(db, "update pay_rounds set state = 'sent', tx_hash = ?, sent_at = ? where id = ? and live = 1 and state = 'asked' and tx_hash is null", lc(txHash), now, r.id)
  audit(db, now, actor.id, 'payrun.sent', r.id, { tx: lc(txHash) })
  return roundView(one(db, 'select * from pay_rounds where id = ?', r.id))
}
/** The owner said no in the wallet (the wallet's own "rejected" answer): nothing was sent, the step is closed. */
export function rejected(db, now, actor, roundId, { token }) {
  const r = liveWithToken(db, actor, roundId, token)
  if (r.live !== 1 || r.state !== 'asked' || r.tx_hash) fail(409, 'bad_state', 'This step can no longer be closed that way. Read Base again.')
  closeRound(db, now, r, 'released', 'Rejected in the wallet. Nothing was sent.')
  return roundView(one(db, 'select * from pay_rounds where id = ?', r.id))
}

/**
 * Where the live round stands on Base, and what follows from it. Settles lines that Base shows paid.
 * -> { round | null, paidIds }   round.state as shown: wallet, waiting, confirming, no_answer, not_seen, done,
 * failed, released; round.canRelease when the owner may close a round that Base never saw.
 */
export async function check(db, now, R) {
  const r = fixed.liveRound(db)
  if (!r) return { round: null, paidIds: [] }
  const b = one(db, 'select * from batches where id = ?', r.batch_id)
  const ids = JSON.parse(r.line_ids)
  const allPaid = () => ids.length > 0 && ids.every((id) => one(db, 'select status from payouts where id = ?', id)?.status === 'paid')
  const finish = (state, note) => (closeRound(db, now, r, state, note), { round: roundView({ ...r, state, note }), paidIds })
  let paidIds = []
  let head, acct
  try {
    head = await R.head()
    acct = await R.account(r.payer)
    const settled = async () => {
      if (r.step === 'approve') return acct.allowance === BigInt(r.total_units)
      paidIds = paidIds.concat(await sync(db, now, b, R, head, r.ask_block))
      return allPaid()
    }
    if (r.tx_hash) {
      const rc = await R.receipt(r.tx_hash)
      if (rc) {
        if (head - rc.block < CONFIRMATIONS) return { round: roundView(r, { state: 'confirming' }), paidIds }
        if (!rc.ok) return finish('failed', 'The transaction failed on Base. Nothing was paid by it.')
        const t = await R.txByHash(r.tx_hash)
        if (t && t.from === lc(r.payer) && t.to === lc(targetOf(r)) && t.input === lc(r.calldata)) {
          if (r.step === 'approve') return finish('done', 'Approved for the exact amount.')
          const logs = rc.logs.map(usdcTransfer).filter(Boolean)
          paidIds = paidIds.concat(settleLogs(db, now, r.payer, logs, new Map([[rc.block, await R.blockTime(rc.block)]])))
          if (allPaid()) return finish('done', 'Paid. Read on Base.')
        }
        // a hash that is not this step's transaction proves nothing: fall through to what Base shows
      } else {
        const t = await R.txByHash(r.tx_hash)
        if (t && r.tx_nonce == null) (run(db, 'update pay_rounds set tx_nonce = ? where id = ?', t.nonce, r.id), (r.tx_nonce = t.nonce))
        if (t?.mined) return { round: roundView(r, { state: 'confirming' }), paidIds }
        if (r.tx_nonce != null && acct.nonceLatest > r.tx_nonce) {
          // another transaction took this one's place in the wallet (a speed-up or a cancel). Seen twice, a minute
          // apart, before it counts: one slow answer from Base must never look like a cancel.
          if (!r.dead_seen_at) run(db, 'update pay_rounds set dead_seen_at = ? where id = ?', now, r.id)
          else if (now - r.dead_seen_at >= DEAD_WAIT_MS) return (await settled()) ? finish('done', 'Paid by the transaction that replaced it in your wallet. Read on Base.') : finish('released', 'Replaced or cancelled in your wallet. Base shows no payment from it.')
          return { round: roundView(r, { state: 'waiting' }), paidIds }
        }
        if (t) return { round: roundView(r, { state: 'waiting' }), paidIds }
        if (now - (r.sent_at ?? r.asked_at) < RELEASE_WAIT_MS) return { round: roundView(r, { state: 'waiting' }), paidIds }
      }
    }
    if (await settled()) return finish('done', r.step === 'approve' ? 'Approved for the exact amount.' : 'Paid. Read on Base.')
    if (!r.tx_hash && now - r.asked_at < WALLET_WAIT_MS) return { round: roundView(r, { state: 'wallet' }), paidIds }
    const canRelease = now - r.asked_at >= RELEASE_WAIT_MS && acct.nonceLatest === acct.noncePending
    return { round: roundView(r, { state: r.tx_hash ? 'not_seen' : 'no_answer', canRelease }), paidIds }
  } catch (e) {
    if (e.status) throw e
    return { round: roundView(r, { state: r.tx_hash ? 'waiting' : 'wallet', unread: true }), paidIds }
  }
}
/**
 * The owner closes a round Base never saw, to be asked again. Allowed only when a fresh read says so (check).
 * Even then a late first transaction cannot pay twice: both need the same exact allowance, and only one can use it.
 */
export async function release(db, now, actor, roundId, R) {
  needOwner(actor)
  const out = await check(db, now, R)
  if (!out.round || out.round.id !== Number(roundId)) return out
  if (out.round.unread) unread()
  if (!out.round.canRelease) fail(409, 'not_yet', 'Not yet: Base must show no payment, nothing of yours may be waiting on Base, and three minutes must have passed since the prompt.')
  const r = fixed.liveRound(db)
  closeRound(db, now, r, 'released', 'Closed by the owner: Base showed no payment from this prompt.')
  audit(db, now, actor.id, 'payrun.release', r.id, null)
  return { round: roundView({ ...r, state: 'released', note: 'Closed by the owner: Base showed no payment from this prompt.' }), paidIds: out.paidIds }
}

/* ----------------------------------------------------------------- view --- */

const lineView = (p) => ({ id: p.id, basis: p.basis, memberId: p.member_id, member: p.member_name, role: p.member_role, cents: p.cents, days: p.days, fromDay: p.from_day, toDay: p.to_day, wallet: p.wallet, walletChangedAt: p.wallet_changed_at ?? null, status: p.status, txHash: p.tx_hash ?? null, paidAt: p.paid_at ?? null })
export function runView(db, id) {
  const b = one(db, "select * from batches where id = ? and payer_kind = 'eoa'", Number(id))
  if (!b) return null
  const rows = all(db, "select p.*, coalesce(nullif(m.name, ''), m.email) as member_name, m.role as member_role from payouts p join members m on m.id = p.member_id where p.batch_id = ? order by p.id", b.id)
  const lines = rows.filter((p) => p.status !== 'cancelled').map(lineView)
  const open = b.status === 'ready' || b.status === 'partial'
  let rolled = JSON.parse(b.rolled_json || '[]')
  let check = null
  if (open) {
    // live: who is not in this run now, and why (someone who became payable after it was built waits for Monday too)
    const e = fixed.expected(db, b.cut_day, { ignoreBatch: b.id })
    const keyOf = (l) => `${l.memberId}:${l.basis}`
    const inRun = new Set(lines.map(keyOf))
    rolled = [...e.rolled, ...e.lines.filter((l) => !inRun.has(keyOf(l))).map((l) => ({ memberId: l.memberId, member: l.member, role: l.role, basis: l.basis, cents: l.cents, reason: rows.some((p) => p.member_id === l.memberId && p.basis === l.basis && p.status === 'cancelled') ? 'Left out of this run. It rolls to next Monday.' : 'Became payable after this run was built. It rolls to next Monday.' }))]
    check = fixed.verifyRun(db, b.id)
  }
  const paidCents = lines.filter((l) => l.status === 'paid').reduce((a, l) => a + l.cents, 0)
  const leftCents = lines.filter((l) => l.status === 'ready').reduce((a, l) => a + l.cents, 0)
  return { id: b.id, week: b.month, cutDay: b.cut_day, fromDay: addDays(b.cut_day, -7), toDay: addDays(b.cut_day, -1), builtAt: b.created_at, status: b.status, payer: b.safe, totalCents: b.total_cents, paidCents, leftCents, lines, rolled, check }
}
/**
 * The owner's pay run screen. Reads Base for the paying wallet (USDC, ETH for gas, allowance) unless `chain` is false.
 */
export async function view(db, now, actor, R, { runId = null } = {}) {
  needOwner(actor)
  const s = getSettings(db)
  const today = laDay(now)
  const cut = mondayOf(today)
  const payer = ADDR.test(String(s.payer_eoa ?? '')) ? s.payer_eoa : null
  let round = null
  if (fixed.liveRound(db)) round = (await check(db, now, R)).round
  const openRow = one(db, "select id from batches where payer_kind = 'eoa' and status in ('ready','partial') order by id desc limit 1")
  const shown = runId ? runView(db, runId) : openRow ? runView(db, openRow.id) : null
  if (runId && !shown) fail(404, 'not_found', 'No such run.')
  const preview = shown ? null : fixed.expected(db, cut)
  let chain = { ok: false, why: payer ? 'Base could not be read right now.' : 'No paying wallet registered yet.' }
  if (payer) {
    try {
      const head = await R.head()
      const a = await R.account(payer)
      chain = { ok: true, block: head, readAt: now, usdcUnits: a.usdc.toString(), ethWei: a.eth.toString(), allowanceUnits: a.allowance.toString() }
    } catch {
      /* said as "not read" on the screen */
    }
  }
  const history = all(db, "select id from batches where payer_kind = 'eoa' order by id desc limit 12").map((r) => runView(db, r.id)).map((r) => ({ id: r.id, week: r.week, cutDay: r.cutDay, status: r.status, totalCents: r.totalCents, paidCents: r.paidCents, lines: r.lines.length }))
  // paid per week, the last 8 Mondays (real paid lines only), for the chart
  const weeks = Array.from({ length: 8 }, (_, i) => addDays(cut, (i - 7) * 7))
  const paidRows = all(db, "select b.cut_day, p.cents from payouts p join batches b on b.id = p.batch_id where b.payer_kind = 'eoa' and p.status = 'paid'")
  const series = weeks.map((d) => [d, paidRows.filter((p) => p.cut_day === d).reduce((a, p) => a + p.cents, 0) / 100])
  const lastRound = one(db, 'select * from pay_rounds order by id desc limit 1')
  return {
    open: s.payouts_open === 1,
    payer,
    payerAt: s.payer_eoa_at || null,
    counselCleared: !!one(db, "select 1 from audit where action = 'counsel.cleared'"),
    today,
    cutDay: cut,
    nextBuildAt: startOfDay(addDays(cut, 7)),
    settings: { minUsd: s.min_payout_usd, capRunUsd: s.cap_batch_usd },
    plans: fixed.plansTotal(db, now),
    run: shown,
    preview,
    canBuild: !shown && s.payouts_open === 1 && !!payer && preview.lines.length > 0,
    round: round ?? (lastRound && !lastRound.live && now - (lastRound.closed_at ?? 0) < 600_000 ? roundView(lastRound) : null),
    chain,
    contract: DISPERSE,
    history,
    series,
    people: fixed.plansList(db, actor),
  }
}

// Team claims (owner decision 2026-12-21): an approved pay run becomes one round of the GullyLabsTeamClaims contract on
// Base. Each person claims their own line (and pays their own gas); what is not claimed by the round's end goes back to
// the Gully Labs Marketing Safe. This module builds the round's Merkle tree (the same leaves and sorted-pair hashing the
// contract checks with OpenZeppelin MerkleProof) and the Safe Transaction Builder file the owner signs:
//   USDC:  approve(contract, total) + createRound(roundId, USDC, root, total, start, end, label)
//   ETH:   createRound{value: total}(roundId, 0x0, root, total, start, end, label)
// No network, no keys: pure functions (the CLI in team/scripts/claims-round.mjs reads Base for the next round id).
import { keccak256Hex } from './vendor/evm-sig.mjs'
import { BASE_CHAIN_ID, BASE_RPC_DEFAULT, BASE_USDC } from './chain.mjs'

export const NATIVE = '0x0000000000000000000000000000000000000000'
export const MIN_DAYS = 7
export const MAX_DAYS = 400
const ADDR = /^0x[0-9a-fA-F]{40}$/
const fail = (code, message) => { throw Object.assign(new Error(message), { code }) }

const hexToBytes = (h) => Uint8Array.from(Buffer.from(h.replace(/^0x/, ''), 'hex'))
const k = (hex) => keccak256Hex(hexToBytes(hex))
const word = (v) => BigInt(v).toString(16).padStart(64, '0')
const addrWord = (a) => a.toLowerCase().replace(/^0x/, '').padStart(64, '0')
const selector = (sig) => keccak256Hex(new TextEncoder().encode(sig)).slice(0, 10)

export const SEL = {
  approve: selector('approve(address,uint256)'),
  createRound: selector('createRound(uint256,address,bytes32,uint256,uint64,uint64,string)'),
  claim: selector('claim(uint256,uint256,address,uint256,bytes32[])'),
  claimMany: selector('claimMany((uint256,uint256,address,uint256,bytes32[])[])'),
  roundCount: selector('roundCount()'),
}

/** keccak256(bytes.concat(keccak256(abi.encode(chainId, contract, roundId, index, account, amount)))) */
export function leafHash({ chainId, contract, roundId, index, account, amount }) {
  const enc = '0x' + word(chainId) + addrWord(contract) + word(roundId) + word(index) + addrWord(account) + word(amount)
  return k(k(enc))
}

/** OpenZeppelin commutative pair hash: keccak256 of the two words, smaller first. */
export const hashPair = (a, b) => (BigInt(a) < BigInt(b) ? k(a + b.slice(2)) : k(b + a.slice(2)))

/** Layers bottom-up; an odd last node moves up unchanged (the contract's tests use the same shape). */
function layers(leaves) {
  const out = [leaves]
  while (out.at(-1).length > 1) {
    const l = out.at(-1)
    const next = []
    for (let i = 0; i < l.length; i += 2) next.push(i + 1 < l.length ? hashPair(l[i], l[i + 1]) : l[i])
    out.push(next)
  }
  return out
}

export function proofFor(ls, index) {
  const p = []
  for (let d = 0, i = index; d < ls.length - 1; d++, i >>= 1) {
    const sib = i ^ 1
    if (sib < ls[d].length) p.push(ls[d][sib])
  }
  return p
}

export function verify(proof, root, leaf) {
  let h = leaf
  for (const p of proof) h = hashPair(h, p)
  return h === root
}

/**
 * Builds a round. lines: [{ account, amount (base units, string|bigint), member?, note? }]. Refuses a repeated wallet,
 * a zero amount or a bad address. Every proof is checked against the root before it is returned.
 */
export function buildRound({ chainId = BASE_CHAIN_ID, contract, roundId, token, lines, start = 0, end, label, now = Math.floor(Date.now() / 1000) }) {
  if (!ADDR.test(String(contract ?? ''))) fail('bad_contract', 'The claims contract address is missing or wrong.')
  if (!(Number.isInteger(roundId) && roundId >= 1)) fail('bad_round', 'The round id must be the next round (roundCount + 1).')
  if (!(token === NATIVE || ADDR.test(String(token ?? '')))) fail('bad_token', 'The token is missing or wrong.')
  if (!Array.isArray(lines) || !lines.length) fail('empty', 'The run has no lines.')
  if (Buffer.byteLength(String(label ?? '')) > 64) fail('bad_label', 'The label is longer than 64 bytes.')
  if (!(Number.isInteger(start) && Number.isInteger(end))) fail('bad_dates', 'Start and end are whole Unix seconds.')
  // start 0 = claims open when the Safe batch executes; the contract then needs end >= execution time + 7 days
  const from = start === 0 ? now : start
  if (start !== 0 && start < now) fail('bad_dates', 'The start is in the past.')
  if (end - from < MIN_DAYS * 86400 || end - from > MAX_DAYS * 86400) fail('bad_dates', `A round stays open ${MIN_DAYS} to ${MAX_DAYS} days.`)
  const seen = new Set()
  const rows = lines.map((l, index) => {
    if (!ADDR.test(String(l.account ?? ''))) fail('bad_address', `Line ${index + 1}: the wallet is not an address.`)
    const a = l.account.toLowerCase()
    if (a === NATIVE) fail('bad_address', `Line ${index + 1}: the zero address.`)
    if (seen.has(a)) fail('repeat_wallet', `Line ${index + 1}: ${l.account} is in this run twice. Merge the lines first.`)
    seen.add(a)
    const amount = BigInt(l.amount)
    if (amount <= 0n) fail('bad_amount', `Line ${index + 1}: the amount must be above zero.`)
    return { index, account: l.account, amount, member: l.member ?? null, leaf: leafHash({ chainId, contract, roundId, index, account: l.account, amount }) }
  })
  const total = rows.reduce((s, r) => s + r.amount, 0n)
  if (total >= 2n ** 128n) fail('too_large', 'The round total is too large.')
  const ls = layers(rows.map((r) => r.leaf))
  const root = ls.at(-1)[0]
  const claims = rows.map((r) => {
    const proof = proofFor(ls, r.index)
    if (!verify(proof, root, r.leaf)) fail('internal', 'A proof did not verify.')
    return { index: r.index, account: r.account, amount: r.amount.toString(), member: r.member, proof }
  })
  // the batch must execute before this time, or the contract refuses it (the round would be open under 7 days)
  const signBy = start === 0 ? end - MIN_DAYS * 86400 : start
  return { chainId, contract, roundId, token, root, total: total.toString(), start, end, signBy, label: label ?? '', claims }
}

/** createRound calldata (ABI encoded, the label as a dynamic string). */
export function createRoundData(r) {
  const lb = Buffer.from(String(r.label ?? ''), 'utf8')
  const strWords = lb.length ? lb.toString('hex').padEnd(Math.ceil(lb.length / 32) * 64, '0') : ''
  return SEL.createRound + word(r.roundId) + addrWord(r.token) + r.root.slice(2) + word(r.total) + word(r.start) + word(r.end) + word(7 * 32) + word(lb.length) + strWords
}

export const approveData = (spender, amount) => SEL.approve + addrWord(spender) + word(amount)

/** claim(roundId, index, account, amount, proof) calldata, for the portal's claim button and for tests. */
export function claimData(roundId, c) {
  return SEL.claim + word(roundId) + word(c.index) + addrWord(c.account) + word(c.amount) + word(5 * 32) + word(c.proof.length) + c.proof.map((p) => p.slice(2)).join('')
}

/**
 * claimMany(ClaimArgs[]) calldata: several leaves in one transaction (all or nothing). ClaimArgs is
 * (roundId, index, account, amount, proof): a dynamic tuple, so the array holds offsets to each tuple.
 */
export function claimManyData(list) {
  if (!Array.isArray(list) || !list.length) fail('empty', 'Nothing to claim.')
  const tuples = list.map((c) => word(c.roundId) + word(c.index) + addrWord(c.account) + word(c.amount) + word(5 * 32) + word(c.proof.length) + c.proof.map((p) => p.slice(2)).join(''))
  let off = list.length * 32
  const heads = tuples.map((t) => {
    const h = word(off)
    off += t.length / 2
    return h
  })
  return SEL.claimMany + word(32) + word(list.length) + heads.join('') + tuples.join('')
}

/**
 * The Safe Transaction Builder file for the Marketing Safe: approve exactly the total (USDC) and create the round, in
 * one batch. Signing it twice cannot fund twice: the contract refuses a second createRound for the same round id.
 */
export function safeBatchFile(r, { safe, createdAt = Date.now() } = {}) {
  if (!ADDR.test(String(safe ?? ''))) fail('no_safe', 'The Marketing Safe address is missing.')
  const human = r.token === NATIVE ? `${r.total} wei of ETH` : `${r.total} base units of ${r.token.toLowerCase() === BASE_USDC.toLowerCase() ? 'USDC' : r.token}`
  const txs = []
  if (r.token !== NATIVE) txs.push({ to: r.token, value: '0', data: approveData(r.contract, r.total) })
  txs.push({ to: r.contract, value: r.token === NATIVE ? r.total : '0', data: createRoundData(r) })
  return {
    version: '1.0',
    chainId: String(r.chainId),
    createdAt,
    meta: {
      name: `Gully Labs team claims, round ${r.roundId}${r.label ? ` (${r.label})` : ''}`,
      description: `Funds round ${r.roundId} of the team claims contract ${r.contract} with ${human} for ${r.claims.length} people. Claims open ${r.start === 0 ? 'when this batch executes (sign before ' + new Date(r.signBy * 1000).toISOString() + ')' : new Date(r.start * 1000).toISOString()} and end ${new Date(r.end * 1000).toISOString()}; the rest returns to this Safe. Root ${r.root}.`,
      txBuilderVersion: '1.16.5',
      createdFromSafeAddress: safe,
    },
    transactions: txs,
  }
}

/** A pay run from the portal (runDetail: lines with wallet + cents) -> USDC lines (6 decimals). */
export function linesFromRun(run) {
  return (run.lines ?? []).filter((l) => l.status !== 'cancelled').map((l) => ({ account: l.wallet, amount: (BigInt(l.cents) * 10_000n).toString(), member: l.member ?? null }))
}

/* ------------------------------------------------------------------------------------------------------------------
 * The portal side of claims: the owner registers a round's tree (the file claims-round.mjs wrote); each member sees
 * only their own lines (matched to every wallet they have signed for), with the state read live from the chain, and
 * gets the claim calldata for their wallet. Nothing here holds a key or sends a transaction.
 * ---------------------------------------------------------------------------------------------------------------- */

export const READ = {
  rounds: selector('rounds(uint256)'),
  isClaimed: selector('isClaimed(uint256,uint256)'),
  claimsPaused: selector('claimsPaused()'),
  roundState: selector('roundState(uint256)'),
  decimals: selector('decimals()'),
  symbol: selector('symbol()'),
}

/** Contract errors -> plain words for the claim button (selector -> sentence). */
export const ERROR_WORDS = Object.fromEntries(
  [
    ['ClaimsPaused()', 'Claims are paused by Gully Labs right now. Your money stays in the contract; try again later.'],
    ['NoRound(uint256)', 'This round is not on chain yet: the Marketing Safe has not funded it.'],
    ['RoundClosed(uint256)', 'This round is closed. What was not claimed went back to the Marketing Safe.'],
    ['NotStarted(uint256)', 'Claims for this round have not opened yet.'],
    ['Ended(uint256)', 'This round has ended. Write to team@gullylabs.xyz about a late payout.'],
    ['AlreadyClaimed()', 'This line is already claimed.'],
    ['InvalidProof()', 'Your proof does not match the round on chain. Do not retry; write to team@gullylabs.xyz.'],
    ['RoundOverdrawn()', 'The round would pay more than it holds. Do not retry; write to team@gullylabs.xyz.'],
    ['InvalidParams()', 'The claim data is wrong. Reload the page and try again.'],
    ['NativeSendFailed()', 'Your wallet refused the ETH. Claim to a plain wallet, not a contract that rejects ETH.'],
  ].map(([s, m]) => [selector(s), m]),
)

const CHAINS = {
  8453: { name: 'Base', testnet: false, explorer: 'https://basescan.org' },
  84532: { name: 'Base Sepolia', testnet: true, explorer: 'https://sepolia.basescan.org' },
  7878787: { name: 'Morion testnet', testnet: true, explorer: null },
}
const MORION_RPC = 'https://rpc.railhaus.xyz/open/evm/7878787'

/** Where claims live: TEAM_CLAIMS_CONTRACT (+ TEAM_CLAIMS_CHAIN, default Base; TEAM_CLAIMS_RPC). Unset = not connected. */
export function claimsConfig(env = process.env) {
  const chainId = Number(env.TEAM_CLAIMS_CHAIN || BASE_CHAIN_ID)
  const chain = CHAINS[chainId]
  if (!chain) return { connected: false, why: 'The claims chain is not one the portal knows.' }
  const contract = String(env.TEAM_CLAIMS_CONTRACT ?? '').trim()
  if (!contract) return { connected: false, chainId, chain: chain.name, why: 'The claims contract is not deployed yet. Payouts still go out the usual way from the Marketing Safe.' }
  if (!ADDR.test(contract)) return { connected: false, chainId, chain: chain.name, why: 'The claims contract address on the server is wrong.' }
  const rpcUrl = env.TEAM_CLAIMS_RPC || (chainId === BASE_CHAIN_ID ? env.TEAM_BASE_RPC || BASE_RPC_DEFAULT : chainId === 7878787 ? MORION_RPC : '')
  if (!rpcUrl) return { connected: false, chainId, chain: chain.name, why: 'The chain connection for claims is not set up on the server.' }
  return { connected: true, chainId, chain: chain.name, testnet: chain.testnet, explorer: chain.explorer, contract, rpcUrl }
}

/** A small JSON-RPC reader for one chain. Checks the chain id once; every call fails loudly (never a made-up value). */
export function chainReader(cfg, fetchImpl = fetch) {
  let checked = null
  const call = async (method, params) => {
    const r = await fetchImpl(cfg.rpcUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(15_000) })
    if (!r.ok) throw new Error(`rpc ${r.status}`)
    const j = await r.json()
    if (j.error) throw new Error(`rpc error: ${j.error.message ?? ''}`)
    return j.result
  }
  const ready = async () => {
    checked ??= call('eth_chainId', []).then((id) => {
      if (Number(id) !== cfg.chainId) throw new Error(`The RPC answers chain ${Number(id)}, not ${cfg.chainId}.`)
    })
    return checked
  }
  const ethCall = async (to, data) => (await ready(), call('eth_call', [{ to, data }, 'latest']))
  const words = (hex) => (hex ?? '0x').slice(2).match(/.{64}/g) ?? []
  return {
    async round(roundId) {
      const w = words(await ethCall(cfg.contract, READ.rounds + word(roundId)))
      if (w.length < 7) throw new Error('rounds() answered short')
      return { root: '0x' + w[0], token: '0x' + w[1].slice(24), start: Number(BigInt('0x' + w[2])), end: Number(BigInt('0x' + w[3])), closed: BigInt('0x' + w[4]) !== 0n, total: BigInt('0x' + w[5]).toString(), claimed: BigInt('0x' + w[6]).toString() }
    },
    /** The contract's own state: 0 no round, 1 waiting for its start, 2 claimable, 3 ended, 4 closed. */
    async roundState(roundId) {
      const v = Number(BigInt(await ethCall(cfg.contract, READ.roundState + word(roundId))))
      if (!(v >= 0 && v <= 4)) throw new Error('roundState out of range')
      return v
    },
    async isClaimed(roundId, index) {
      return BigInt(await ethCall(cfg.contract, READ.isClaimed + word(roundId) + word(index))) !== 0n
    },
    async paused() {
      return BigInt(await ethCall(cfg.contract, READ.claimsPaused)) !== 0n
    },
    async token(token) {
      if (token.toLowerCase() === NATIVE) return { symbol: 'ETH', decimals: 18 }
      const dec = Number(BigInt(await ethCall(token, READ.decimals)))
      const s = words(await ethCall(token, READ.symbol))
      const len = s.length >= 2 ? Number(BigInt('0x' + s[1])) : 0
      const symbol = len ? Buffer.from(s.slice(2).join(''), 'hex').subarray(0, len).toString('utf8') : ''
      if (!(dec >= 0 && dec <= 36) || !/^[A-Za-z0-9.$-]{1,12}$/.test(symbol)) throw new Error('token metadata unreadable')
      return { symbol, decimals: dec }
    },
  }
}

/**
 * Checks a round file (claims-round.mjs output) against the contract's leaf encoding: every leaf rebuilt from its
 * fields, every proof verified against the root, indexes 0..n-1 once each, one line per wallet, the lines adding up to
 * the total, and the file made for this portal's chain and contract. Returns the clean round or throws.
 */
export function checkRoundFile(r, cfg) {
  if (!r || typeof r !== 'object' || !Array.isArray(r.claims) || !r.claims.length) fail('bad_file', 'That is not a claims round file.')
  if (Number(r.chainId) !== cfg.chainId) fail('wrong_chain', `The file is for chain ${r.chainId}, the portal reads ${cfg.chainId}.`)
  if (String(r.contract).toLowerCase() !== cfg.contract.toLowerCase()) fail('wrong_contract', 'The file is for another claims contract.')
  if (!(Number.isInteger(r.roundId) && r.roundId >= 1)) fail('bad_round', 'The round id is missing.')
  if (!/^0x[0-9a-f]{64}$/.test(String(r.root))) fail('bad_root', 'The root is missing.')
  if (!(r.token === NATIVE || ADDR.test(String(r.token)))) fail('bad_token', 'The token is missing.')
  const seen = new Set()
  let sum = 0n
  r.claims.forEach((c, i) => {
    if (c.index !== i) fail('bad_index', `Line ${i + 1}: the index is not ${i}.`)
    if (!ADDR.test(String(c.account)) || c.account.toLowerCase() === NATIVE) fail('bad_address', `Line ${i + 1}: the wallet is not an address.`)
    if (seen.has(c.account.toLowerCase())) fail('repeat_wallet', `Line ${i + 1}: a wallet is in the file twice.`)
    seen.add(c.account.toLowerCase())
    const amount = BigInt(c.amount)
    if (amount <= 0n) fail('bad_amount', `Line ${i + 1}: the amount must be above zero.`)
    if (!Array.isArray(c.proof) || !c.proof.every((p) => /^0x[0-9a-f]{64}$/.test(p))) fail('bad_proof', `Line ${i + 1}: the proof is malformed.`)
    const lf = leafHash({ chainId: cfg.chainId, contract: r.contract, roundId: r.roundId, index: i, account: c.account, amount })
    if (!verify(c.proof, r.root, lf)) fail('bad_proof', `Line ${i + 1}: the proof does not match the root.`)
    sum += amount
  })
  if (sum.toString() !== String(r.total)) fail('bad_total', 'The lines do not add up to the total.')
  return { chainId: cfg.chainId, contract: r.contract, roundId: r.roundId, token: r.token, root: r.root, total: sum.toString(), start: Number(r.start) || 0, end: Number(r.end), label: String(r.label ?? '').slice(0, 64), claims: r.claims.map((c) => ({ index: c.index, account: c.account, amount: String(c.amount), member: c.member ?? null, proof: c.proof })) }
}

const roundRows = (db, cfg) => db.prepare('select * from claim_rounds where chain_id = ? and lower(contract) = lower(?) order by round_id desc').all(cfg.chainId, cfg.contract)

/** Owner: store a checked round file. The same file twice is fine; another tree for the same round id is refused. */
export async function registerRound(db, now, actor, file, cfg, reader) {
  if (actor.role !== 'owner') fail('forbidden', 'Only the owner can add a claims round.')
  if (!cfg.connected) fail('not_connected', cfg.why)
  const r = checkRoundFile(file, cfg)
  const have = db.prepare('select root from claim_rounds where chain_id = ? and lower(contract) = lower(?) and round_id = ?').get(cfg.chainId, cfg.contract, r.roundId)
  if (have) {
    if (have.root !== r.root) fail('round_taken', `Round ${r.roundId} is already stored with another tree.`)
    return { roundId: r.roundId, stored: false }
  }
  let meta
  try {
    meta = await reader.token(r.token)
  } catch {
    fail('not_read', 'The token could not be read on chain, so the round was not stored. Try again in a minute.')
  }
  db.prepare('insert into claim_rounds (chain_id, contract, round_id, token, symbol, decimals, root, total, start_at, end_at, label, lines, tree, created_at, created_by) values (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(
    cfg.chainId, r.contract, r.roundId, r.token, meta.symbol, meta.decimals, r.root, r.total, r.start, r.end, r.label, r.claims.length, JSON.stringify(r), now, actor.id)
  db.prepare('insert into audit (ts, actor_id, action, target, detail) values (?,?,?,?,?)').run(now, actor.id, 'claims.round', String(r.roundId), JSON.stringify({ root: r.root, total: r.total, lines: r.claims.length }))
  return { roundId: r.roundId, stored: true }
}

/**
 * One round's state from chain against the stored tree. `onchain.state` is the contract's roundState() (block time on
 * Base, not the server clock); without it the state is worked out from rounds() and the server time.
 */
export function roundState(row, onchain, paused, nowS) {
  if (!onchain) return 'not_read'
  if (onchain.end === 0 || onchain.state === 0) return 'waiting' // the Safe batch has not executed
  if (onchain.root !== row.root) return 'mismatch'
  const st = onchain.state ?? (onchain.closed ? 4 : nowS < onchain.start ? 1 : nowS >= onchain.end ? 3 : 2)
  if (st === 4) return 'closed'
  if (st === 1) return 'soon'
  if (st === 3) return 'ended'
  return paused ? 'paused' : 'open'
}

async function readRounds(rows, reader) {
  const paused = await reader.paused().catch(() => null)
  const out = new Map()
  await Promise.all(
    rows.map(async (row) => {
      const [r, st] = await Promise.all([reader.round(row.round_id).catch(() => null), reader.roundState ? reader.roundState(row.round_id).catch(() => null) : null])
      out.set(row.round_id, r && st != null ? { ...r, state: st } : r)
    }),
  )
  return { paused, onchain: out }
}

const pub = (cfg) => ({ connected: cfg.connected, chainId: cfg.chainId ?? null, chain: cfg.chain ?? null, testnet: !!cfg.testnet, explorer: cfg.explorer ?? null, contract: cfg.contract ?? null, why: cfg.why ?? null })

/** A member's own lines (any wallet they have signed for), each with its live state and, when open, the calldata. */
export async function myClaims(db, now, member, cfg, reader) {
  if (!cfg.connected) return { ...pub(cfg), claims: [], errors: ERROR_WORDS }
  const wallets = new Set(db.prepare('select address from wallet_proofs where member_id = ?').all(member.id).map((w) => w.address.toLowerCase()))
  const mw = db.prepare('select payout_wallet from members where id = ?').get(member.id)?.payout_wallet
  if (mw) wallets.add(mw.toLowerCase())
  const rows = roundRows(db, cfg)
  const mine = []
  for (const row of rows) for (const c of JSON.parse(row.tree).claims) if (wallets.has(c.account.toLowerCase())) mine.push({ row, c })
  const { paused, onchain } = mine.length ? await readRounds([...new Set(mine.map((m) => m.row))], reader) : { paused: null, onchain: new Map() }
  const nowS = Math.floor(now / 1000)
  const claims = await Promise.all(
    mine.map(async ({ row, c }) => {
      const oc = onchain.get(row.round_id)
      let state = roundState(row, oc, paused, nowS)
      if (state === 'paused' && paused === null) state = 'not_read'
      if (['open', 'paused', 'ended', 'closed'].includes(state)) {
        const done = await reader.isClaimed(row.round_id, c.index).catch(() => null)
        if (done === null) state = 'not_read'
        else if (done) state = 'claimed'
      }
      return {
        roundId: row.round_id, label: row.label, index: c.index, account: c.account, amount: c.amount, symbol: row.symbol, decimals: row.decimals, token: row.token,
        start: oc?.start ?? null, end: oc?.end || row.end_at, state, proof: c.proof,
        data: state === 'open' ? claimData(row.round_id, c) : null,
      }
    }),
  )
  // one transaction for every open line of the same wallet in the same token (claimMany: all or nothing)
  const groups = new Map()
  for (const c of claims) if (c.state === 'open') {
    const k = `${c.account.toLowerCase()}|${c.token.toLowerCase()}`
    groups.set(k, [...(groups.get(k) ?? []), c])
  }
  const many = [...groups.values()].filter((l) => l.length > 1).map((l) => ({ account: l[0].account, rounds: l.map((c) => c.roundId), amount: l.reduce((a, c) => a + BigInt(c.amount), 0n).toString(), symbol: l[0].symbol, decimals: l[0].decimals, token: l[0].token, data: claimManyData(l) }))
  return { ...pub(cfg), wallets: [...wallets], claims, many, errors: ERROR_WORDS, readAt: now }
}

/** Owner: every stored round with its money on chain (claimed / total) and state. */
export async function listRounds(db, now, cfg, reader) {
  if (!cfg.connected) return { ...pub(cfg), rounds: [] }
  const rows = roundRows(db, cfg)
  const { paused, onchain } = rows.length ? await readRounds(rows, reader) : { paused: null, onchain: new Map() }
  const nowS = Math.floor(now / 1000)
  return {
    ...pub(cfg),
    paused,
    rounds: rows.map((row) => {
      const oc = onchain.get(row.round_id)
      return { roundId: row.round_id, label: row.label, root: row.root, symbol: row.symbol, decimals: row.decimals, total: row.total, lines: row.lines, state: roundState(row, oc, paused, nowS), claimed: oc && oc.end ? oc.claimed : null, start: oc?.start ?? null, end: oc?.end || row.end_at, addedAt: row.created_at }
    }),
  }
}

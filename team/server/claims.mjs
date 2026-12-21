// Team claims (owner decision 2026-12-21): an approved pay run becomes one round of the GullyLabsTeamClaims contract on
// Base. Each person claims their own line (and pays their own gas); what is not claimed by the round's end goes back to
// the Gully Labs Marketing Safe. This module builds the round's Merkle tree (the same leaves and sorted-pair hashing the
// contract checks with OpenZeppelin MerkleProof) and the Safe Transaction Builder file the owner signs:
//   USDC:  approve(contract, total) + createRound(roundId, USDC, root, total, start, end, label)
//   ETH:   createRound{value: total}(roundId, 0x0, root, total, start, end, label)
// No network, no keys: pure functions (the CLI in team/scripts/claims-round.mjs reads Base for the next round id).
import { keccak256Hex } from './vendor/evm-sig.mjs'
import { BASE_CHAIN_ID, BASE_USDC } from './chain.mjs'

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

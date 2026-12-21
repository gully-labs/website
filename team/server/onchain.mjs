// On-chain task checks (owner 2026-12-21: "token creation swaps everything ... be verifiable"). The proof of an
// on-chain task is the transaction hash (or, for a launch, the token address); a screenshot never counts. The portal
// reads the chain itself through Railhaus and answers one of:
//
//   verified      the transaction succeeded on a chain the product serves, emitted the action's own event from the
//                 product's own contract (addresses from team/data/onchain.json, generated from the gully-ops registry
//                 and product records, never typed here), was sent by the member's proven wallet, after the task was set
//   not_found     no chain the action runs on knows this hash (or this token)
//   wrong_wallet  the action is real, but neither the sender nor the event's own payer/creator is the member's wallet
//   wrong_action  the transaction is real but is not this action (for example a plain transfer sent as a launch)
//   failed_tx     the transaction reverted
//   too_early     the transaction is older than the task
//   no_wallet     the member has no proven wallet yet
//   pending       the hash is known but not yet in a block (read again later)
//   rpc           the chain could not be read (read again later)
//
// Pure apart from JSON-RPC reads through `fetchImpl`, so every rule is tested against recorded real mainnet
// transactions (team/scripts/test-chain.mjs).
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { keccak256Hex } from './vendor/evm-sig.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const DATA_FILE = process.env.TEAM_ONCHAIN_FILE || path.join(here, '../data/onchain.json')
export const ONCHAIN = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'))

const enc = new TextEncoder()
const sig = (s) => ({ sig: s, topic: keccak256Hex(enc.encode(s)) })
// Event signatures from the contract sources in gully-ops l3/gully-core/packages (core, launchpad, registry, routing).
export const EVENTS = Object.freeze({
  Filled: sig('Filled(address,address,address,address,address,uint256,uint256,uint256,uint256,uint256)'),
  LaunchRegistered: sig('LaunchRegistered(bytes32,address,address,address,address,address,uint16,uint24,bool,address,address,uint8,uint64)'),
  LaunchCreatedV2: sig('LaunchCreated(address,address,address,address,address,uint256,uint256,uint8,uint40,uint256,address,uint256)'),
  LaunchAndBuyExecuted: sig('LaunchAndBuyExecuted(address,address,address,bytes32,uint256,uint256,uint24)'),
  CLInitialize: sig('Initialize(bytes32,address,address,address,uint24,bytes32,uint160,int24)'),
  BinInitialize: sig('Initialize(bytes32,address,address,address,uint24,bytes32,uint24)'),
  ModifyLiquidity: sig('ModifyLiquidity(bytes32,address,int24,int24,int256,bytes32)'),
  BinMint: sig('Mint(bytes32,address,uint256[],bytes32,bytes32[],bytes32,bytes32)'),
})

const topicAddr = (t) => (t ? '0x' + String(t).slice(26).toLowerCase() : null)
const word = (data, i) => String(data ?? '0x').slice(2 + i * 64, 2 + (i + 1) * 64)
const wordAddr = (data, i) => {
  const w = word(data, i)
  return w.length === 64 ? '0x' + w.slice(24).toLowerCase() : null
}
const positive = (data, i) => {
  const w = word(data, i)
  return w.length === 64 && parseInt(w[0], 16) < 8 && /[1-9a-f]/.test(w)
}

// Which contract may emit which event for each action, and who the event names as the actor (besides tx.from).
const LAUNCH = [
  { contract: 'launchRegistry', event: 'LaunchRegistered', token: (l) => topicAddr(l.topics[2]), actors: (l) => [wordAddr(l.data, 6), wordAddr(l.data, 7)] },
  { contract: 'launchpadKitV2', event: 'LaunchCreatedV2', token: (l) => topicAddr(l.topics[1]), actors: (l) => [topicAddr(l.topics[2])] },
  { contract: 'launchAndBuy', event: 'LaunchAndBuyExecuted', token: (l) => topicAddr(l.topics[1]), actors: (l) => [topicAddr(l.topics[2])] },
]
const RULES = {
  core_launch: LAUNCH,
  kre8_launch: LAUNCH,
  core_liquidity: [
    { contract: 'clPoolManager', event: 'ModifyLiquidity', ok: (l) => positive(l.data, 2), actors: () => [] },
    { contract: 'binPoolManager', event: 'BinMint', actors: () => [] },
    { contract: 'clPoolManager', event: 'CLInitialize', actors: () => [] },
    { contract: 'binPoolManager', event: 'BinInitialize', actors: () => [] },
  ],
  rh_swap: [{ contract: 'fillRouter', event: 'Filled', actors: (l) => [topicAddr(l.topics[1])] }],
}

/** The on-chain task types: label, product (portal registry id), what the proof is. */
export const CHAIN_TEMPLATES = Object.freeze({
  core_launch: { label: 'Token launch', product: 'gully-core', what: 'a Gully Core token launch', proof: 'Launch transaction hash or the token address' },
  rh_swap: { label: 'Swap', product: 'routerhouse', what: 'a swap through the RouterHouse router', proof: 'Swap transaction hash' },
  core_liquidity: { label: 'Pool or liquidity', product: 'gully-core', what: 'a new Gully Core pool or added liquidity', proof: 'Transaction hash' },
  kre8_launch: { label: 'kre8 launch', product: 'kre8', what: 'a kre8 token launch', proof: 'Launch transaction hash or the token address' },
})
export const isChainTemplate = (t) => Object.hasOwn(CHAIN_TEMPLATES, t)
/** Chains an action runs on now, as [{ id, name, explorer }]. kre8 has none until the registry marks a chain live. */
export const chainsFor = (template) =>
  Object.keys(ONCHAIN.actions[template]?.chains ?? {}).map((id) => ({ id: Number(id), name: ONCHAIN.chains[id]?.name ?? `Chain ${id}`, explorer: ONCHAIN.chains[id]?.explorer ?? null }))
export const isOpen = (template) => chainsFor(template).length > 0

export const explorerTx = (chainId, hash) => {
  const e = ONCHAIN.chains[chainId]?.explorer
  return e ? `${e}/tx/${hash}` : null
}
export const explorerAddr = (chainId, a) => {
  const e = ONCHAIN.chains[chainId]?.explorer
  return e ? `${e}/${/basescan|bscscan|etherscan/.test(e) ? 'token' : 'address'}/${a}` : null
}

// Railhaus is the RPC for every Gully read; retired hosts are refused (owner 2026-12-20).
export const RPC_TEMPLATE_DEFAULT = 'https://rpc.railhaus.xyz/gully-internal/evm/{chainId}'
const RETIRED = /(^|\.)(gullyrpc\.xyz|gullychain\.xyz)$/i
export function rpcUrlFor(chainId, env = process.env) {
  const u = String(env.TEAM_RPC_TEMPLATE || RPC_TEMPLATE_DEFAULT).replace('{chainId}', String(chainId))
  let host = ''
  try {
    host = new URL(u).hostname
  } catch {
    throw Object.assign(new Error('bad rpc'), { why: 'The chain connection is not set up right on the server.' })
  }
  if (RETIRED.test(host)) throw Object.assign(new Error('retired rpc'), { why: 'The chain connection points at a retired domain. Use rpc.railhaus.xyz.' })
  return u
}

function reader({ fetchImpl = fetch, env = process.env, timeoutMs = 12_000 } = {}) {
  const checked = new Map()
  const call = async (chainId, method, params) => {
    const r = await fetchImpl(rpcUrlFor(chainId, env), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(timeoutMs) })
    if (!r.ok) throw Object.assign(new Error(`rpc ${r.status}`), { why: `The ${ONCHAIN.chains[chainId]?.name ?? 'chain'} connection answered ${r.status}.` })
    const j = await r.json()
    if (j.error) throw Object.assign(new Error('rpc error'), { why: `The ${ONCHAIN.chains[chainId]?.name ?? 'chain'} connection sent an error.` })
    return j.result
  }
  return async (chainId, method, params) => {
    // The first read on a chain proves the connection really is that chain.
    if (!checked.has(chainId)) checked.set(chainId, call(chainId, 'eth_chainId', []).then((id) => Number(id) === Number(chainId)))
    if (!(await checked.get(chainId))) throw Object.assign(new Error('wrong chain'), { why: `The connection for ${ONCHAIN.chains[chainId]?.name ?? chainId} reads another chain.` })
    return call(chainId, method, params)
  }
}

const HASH = /0x[0-9a-fA-F]{64}/
const ADDR = /0x[0-9a-fA-F]{40}(?![0-9a-fA-F])/
/** What the member sent: { hash } | { token } | null. Accepts a bare hash or address, or an explorer link. */
export function parseProof(input, template) {
  const s = String(input ?? '').trim()
  const h = HASH.exec(s)
  if (h) return { hash: h[0].toLowerCase() }
  const launch = template === 'core_launch' || template === 'kre8_launch'
  const a = ADDR.exec(s)
  if (a && launch) return { token: a[0].toLowerCase() }
  return null
}
/** The chain an explorer link names (basescan.org -> 8453), or null. */
export function chainFromLink(input) {
  let host = ''
  try {
    host = new URL(String(input)).hostname.toLowerCase()
  } catch {
    return null
  }
  for (const [id, c] of Object.entries(ONCHAIN.chains)) {
    try {
      if (c.explorer && new URL(c.explorer).hostname.toLowerCase() === host) return Number(id)
    } catch {}
  }
  return null
}

/** Matching events in one receipt for one action on one chain. -> [{ rule, log, token }] */
export function matches(template, chainId, receipt) {
  const c = ONCHAIN.actions[template]?.chains?.[chainId]
  if (!c) return []
  const out = []
  for (const log of receipt.logs ?? []) {
    for (const rule of RULES[template]) {
      const addr = c[rule.contract]
      if (!addr || String(log.address).toLowerCase() !== addr.toLowerCase()) continue
      if (String(log.topics?.[0]).toLowerCase() !== EVENTS[rule.event].topic) continue
      if (rule.ok && !rule.ok(log)) continue
      out.push({ rule, log, token: rule.token?.(log) ?? null })
    }
  }
  return out
}

/** The member's proven wallets: the Oriden account wallet and the signed payout wallet. Lower case. */
export const walletsOf = (m) => [m.wallet_verified_at ? m.wallet : null, m.payout_wallet_at ? m.payout_wallet : null].filter((a) => /^0x[0-9a-fA-F]{40}$/.test(String(a ?? ''))).map((a) => a.toLowerCase())

/**
 * Checks one on-chain proof.
 *   task: { template, created_at, chain_id? }   member: members row   input: what the member sent
 * -> { result, state: 'verified'|'failed'|'error', note, chainId?, txHash?, token?, blockAt?, explorer? }
 */
export async function checkChain(task, member, input, { fetchImpl, env, now = Date.now(), maxScan = 40, chunk = 5000 } = {}) {
  const template = task.template
  const what = CHAIN_TEMPLATES[template]?.what ?? 'this action'
  const res = (result, state, note, extra = {}) => ({ result, state, note, ...extra })
  if (!isChainTemplate(template)) return res('wrong_action', 'failed', 'This task is not an on-chain task.')
  if (!isOpen(template)) return res('not_open', 'failed', `${CHAIN_TEMPLATES[template].label} tasks open when the product is live on a chain.`)
  const wallets = walletsOf(member)
  if (!wallets.length) return res('no_wallet', 'failed', 'Prove your wallet on Me first (sign in with Oriden with a wallet, or sign your payout wallet). Only your own wallet counts.')
  const p = parseProof(input, template)
  if (!p) return res('bad_proof', 'failed', template.endsWith('launch') ? 'Send the transaction hash (0x and 64 characters) or the token address.' : 'Send the transaction hash (0x and 64 characters) or its explorer link.')
  const hinted = task.chain_id ? [Number(task.chain_id)] : [chainFromLink(input)].filter(Boolean)
  let chains = chainsFor(template).map((c) => c.id)
  if (hinted.length && chains.includes(hinted[0])) chains = [hinted[0]]
  const read = reader({ fetchImpl, env })
  const errs = []

  // A token address: find its launch event on the registry or kit, newest blocks first, back to the task's start.
  let hash = p.hash
  let chainOfToken = null
  if (!hash) {
    for (const id of chains) {
      try {
        const found = await findLaunchTx(read, template, id, p.token, task.created_at, { maxScan, chunk })
        if (found) {
          hash = found
          chainOfToken = id
          break
        }
      } catch (e) {
        errs.push(e.why ?? e.message)
      }
    }
    if (!hash) {
      if (errs.length === chains.length) return res('rpc', 'error', `The chain could not be read (${errs[0]}). It is read again in a few minutes.`)
      return res('not_found', 'failed', `No launch of ${short(p.token)} was found on ${names(chains)} since the task was set. Send the launch transaction hash instead.`)
    }
    chains = [chainOfToken]
  }

  for (const id of chains) {
    let rc
    try {
      rc = await read(id, 'eth_getTransactionReceipt', [hash])
      if (!rc) {
        const tx = await read(id, 'eth_getTransactionByHash', [hash])
        if (tx) return res('pending', 'error', `The transaction is on ${ONCHAIN.chains[id].name} but not in a block yet. It is read again in a few minutes.`, { chainId: id, txHash: hash, explorer: explorerTx(id, hash) })
        continue
      }
    } catch (e) {
      errs.push(e.why ?? e.message)
      continue
    }
    const extra = { chainId: id, txHash: hash, explorer: explorerTx(id, hash) }
    const chainName = ONCHAIN.chains[id].name
    if (Number(rc.status) !== 1) return res('failed_tx', 'failed', `The transaction failed on ${chainName} (it reverted), so nothing happened.`, extra)
    const hits = matches(template, id, rc)
    if (!hits.length) return res('wrong_action', 'failed', `The transaction on ${chainName} is not ${what}.`, extra)
    const block = await read(id, 'eth_getBlockByNumber', [rc.blockNumber, false]).catch(() => null)
    const at = block ? Number(block.timestamp) * 1000 : null
    if (at == null) return res('rpc', 'error', `The block time on ${chainName} could not be read. It is read again in a few minutes.`, extra)
    extra.blockAt = at
    const token = hits.find((h) => h.token)?.token ?? null
    if (token) extra.token = token
    if (at < Number(task.created_at)) return res('too_early', 'failed', `The transaction is from ${new Date(at).toISOString().slice(0, 16).replace('T', ' ')} UTC, before the task was set. Do it again for this task.`, extra)
    if (at > now + 5 * 60_000) return res('rpc', 'error', 'The block time is in the future; the chain is read again later.', extra)
    const actors = new Set([String(rc.from ?? '').toLowerCase(), ...hits.flatMap((h) => h.rule.actors(h.log))].filter(Boolean))
    const mine = wallets.find((w) => actors.has(w))
    if (!mine) return res('wrong_wallet', 'failed', `It is ${what}, but it was sent by ${short(rc.from)}, not your wallet ${wallets.map(short).join(' or ')}.`, extra)
    return res('verified', 'verified', `${cap(what)} on ${chainName}, sent by your wallet ${short(mine)}${token ? `, token ${short(token)}` : ''}.`, { ...extra, wallet: mine })
  }
  if (errs.length && errs.length === chains.length) return res('rpc', 'error', `The chain could not be read (${errs[0]}). It is read again in a few minutes.`)
  return res('not_found', 'failed', `No transaction with this hash on ${names(chains)}.`)
}

async function findLaunchTx(read, template, chainId, token, since, { maxScan, chunk }) {
  const c = ONCHAIN.actions[template].chains[chainId]
  const latest = Number(await read(chainId, 'eth_blockNumber', []))
  const pairs = [
    [c.launchRegistry, EVENTS.LaunchRegistered.topic, 2],
    [c.launchpadKitV2, EVENTS.LaunchCreatedV2.topic, 1],
  ].filter(([a]) => a)
  let to = latest
  for (let n = 0; n < maxScan && to > 0; n++) {
    const from = Math.max(0, to - chunk + 1)
    for (const [address, t0, pos] of pairs) {
      const topics = [t0, null, null]
      topics[pos] = '0x' + '0'.repeat(24) + token.slice(2)
      const logs = await read(chainId, 'eth_getLogs', [{ address, topics: topics.slice(0, pos + 1), fromBlock: '0x' + from.toString(16), toBlock: '0x' + to.toString(16) }])
      if (logs?.length) return logs[0].transactionHash
    }
    const b = await read(chainId, 'eth_getBlockByNumber', ['0x' + from.toString(16), false])
    if (b && Number(b.timestamp) * 1000 < Number(since)) return null
    to = from - 1
  }
  return null
}

const short = (a) => (a ? `${String(a).slice(0, 6)}…${String(a).slice(-4)}` : '?')
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1)
const names = (ids) => ids.map((id) => ONCHAIN.chains[id]?.name ?? id).join(', ')

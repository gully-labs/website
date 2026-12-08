// What is live across Gully Labs, for the hub (gullylabs.xyz, /products and the Gully Labs App), read server-side
// because most of these hosts do not open CORS to gullylabs.xyz (2026-10-26).
//
//   GET /api/hub   public, cached 60 s:
//     services   every public Gully surface probed once a minute: up, state (up | checking | down | coming), response
//                time and the last hour's times. A probe that fails is tried once more in the same round. `down` is
//                only said after DOWN_AFTER rounds in a row without an answer: one missed round is `checking`
//                (owner, 2026-11-28: a busy minute on this server once painted every service "Down"). Gully Chain: site, Gully Street app and its feed, explorer, faucet, bridge,
//                docs, developer portal, public RPC, indexer, copy trading, Gully Social, Gully Multisig (coming until it answers 200),
//                Gully Sentry, Gully Offerwall.
//                Gully Labs: Gully Pay (and its admin), Gully RPC (site, app, gateway), HolderMaps, Gully Security,
//                Gully AI (site; the API is coming until the GPU box is up), Gully Studio (and its portals),
//                Gully IPFS and the status page.
//     chain      Gully Chain testnet head from its indexer (the browser reads the RPC itself; this is the fallback).
//     quests     Gully Quests (on chain, QuestRegistry 0xE3E5…13Bb): the indexer's /quests/stats and /quests, else
//                questCount() over RPC.
//     x402       Gully Pay's facilitator networks and assets (gullypay.xyz/x402/status).
//     gateway    Gully RPC's gateway networks and their state (rpc.gullyrpc.xyz).
//     statusPage status.gullylabs.xyz: the overall banner and each service's pill, parsed from its HTML.
//
// Nothing is invented: a source that cannot be read is null (or `up: false` for a probe), never zero.

import { keccak_256 } from './vendor/noble.mjs'

const TTL = 60_000
const TIMEOUT = 4_000
const HISTORY = 60
/** A second try for a probe that failed, with more time: the first wave shares the server with every other probe. */
const RETRY_TIMEOUT = 8_000
/** Rounds in a row without an answer before a surface is `down`. Before that it is `checking`. */
export const DOWN_AFTER = 2
const UA = 'GullyLabs-Hub/1 (+https://gullylabs.xyz/products)'

export const GULLY_CHAIN_ID = 485590
export const QUEST_REGISTRY = '0xE3E57e15A9973281A8de2B3bedd512BE8C3813Bb'
const env = (k, d) => String(process.env[k] ?? d).replace(/\/+$/, '')
const INDEXER = () => env('GULLY_INDEXER', 'https://indexer.gullychain.xyz')
const CHAIN_RPC = () => env('GULLY_RPC_485590', 'https://testnet-rpc.gullychain.xyz').split(',')[0]
const X402 = () => env('GULLYPAY_X402_URL', 'https://gullypay.xyz/x402/status')
const GATEWAY = () => env('GULLYRPC_GATEWAY_URL', 'https://rpc.gullyrpc.xyz')
const STATUS_PAGE = () => env('GULLY_STATUS_PAGE_URL', 'https://status.gullylabs.xyz')

/** Every surface the hub shows, in display order. `probe` is the URL checked; `url` is where a person goes. `soon`
    marks a surface still being set up: it reads "coming" (never "down") until it answers 200, and only 200 counts as up. */
export const SURFACES = [
  { key: 'chain-site', group: 'chain', name: 'Gully Chain', url: 'https://gullychain.xyz' },
  { key: 'street', group: 'chain', name: 'kre8 app', url: 'https://kre8.fun' },
  { key: 'chain-app', group: 'chain', name: 'Gully Chain app', url: 'https://app.gullychain.xyz' },
  { key: 'explorer', group: 'chain', name: 'Explorer', url: 'https://testnet.gullyscan.xyz' },
  { key: 'faucet', group: 'chain', name: 'Faucet', url: 'https://faucet.gullychain.xyz' },
  { key: 'bridge', group: 'chain', name: 'Bridge', url: 'https://testnet-bridge.gullychain.xyz' },
  { key: 'docs', group: 'chain', name: 'Docs', url: 'https://docs.gullychain.xyz' },
  { key: 'devportal', group: 'chain', name: 'Developer portal', url: 'https://dev.gullychain.xyz' },
  { key: 'rpc-public', group: 'chain', name: 'Public RPC', url: 'https://testnet-rpc.gullychain.xyz', rpc: true },
  { key: 'indexer', group: 'chain', name: 'Indexer', url: 'https://indexer.gullychain.xyz', probe: 'https://indexer.gullychain.xyz/head' },
  // Gully Street's social feed reads the indexer's /feed; copy trading has its own engine; Gully Multisig counts as live only on a 200.
  { key: 'social', group: 'chain', name: 'kre8 feed', url: 'https://kre8.fun', probe: 'https://indexer.gullychain.xyz/feed?limit=1' },
  { key: 'copy', group: 'chain', name: 'Copy trading engine', url: 'https://kre8.fun/copy', probe: 'https://copy.kre8.fun/health' },
  // Gully Social (posts, follows, profiles; services/social in gully-street) answers /healthz.
  { key: 'social-api', group: 'chain', name: 'kre8 social service', url: 'https://kre8.fun', probe: 'https://social.kre8.fun/healthz' },
  { key: 'safe', group: 'chain', name: 'Gully Multisig', url: 'https://gullymultisig.xyz' },
  // Gully Core: its site and its mainnet app (live on the mainnets the manifest lists). Its card reads these, never a test network's hosts.
  { key: 'core-site', group: 'chain', name: 'Gully Core', url: 'https://gullycore.xyz' },
  { key: 'core-app', group: 'chain', name: 'Gully Core app', url: 'https://app.gullycore.xyz' },
  // Gully Sentry: free testnet Sentry Keys and the watchers that check Gully Chain's assertions (2026-10-28).
  { key: 'sentry', group: 'chain', name: 'Gully Sentry', url: 'https://sentry.gullychain.xyz', probe: 'https://sentry.gullychain.xyz/api/healthz' },
  // Gully Offerwall (OfferwallManager on chain 485590, built on Gully Quests): its public stats answer JSON.
  { key: 'offerwall', group: 'chain', name: 'Swoop Ads API', url: 'https://offers.kre8.fun', probe: 'https://offers.kre8.fun/v1/stats' },
  { key: 'gully-id', group: 'labs', name: 'Gully ID', url: 'https://gullyid.xyz', probe: 'https://gullyid.xyz/health' },
  { key: 'pay', group: 'labs', name: 'Gully Pay', url: 'https://gullypay.xyz', probe: 'https://gullypay.xyz/api/status' },
  { key: 'x402', group: 'labs', name: 'Gully Pay x402', url: 'https://gullypay.xyz/api/x402/status' },
  { key: 'rpc-site', group: 'labs', name: 'Gully RPC', url: 'https://gullyrpc.xyz', probe: 'https://gullyrpc.xyz/status.json' },
  { key: 'rpc-app', group: 'labs', name: 'Gully RPC app', url: 'https://app.gullyrpc.xyz' },
  { key: 'rpc-gateway', group: 'labs', name: 'Gully RPC gateway', url: 'https://rpc.gullyrpc.xyz' },
  { key: 'holders', group: 'labs', name: 'HolderMaps', url: 'https://holdermaps.xyz' },
  { key: 'security', group: 'labs', name: 'Gully Security', url: 'https://gullysecurity.xyz' },
  { key: 'gullyai', group: 'labs', name: 'Gully AI', url: 'https://gullyai.xyz' },
  // The model goes live when the GPU box arrives: until the gateway answers 200 it is "coming", not down.
  { key: 'ai-api', group: 'labs', name: 'Gully AI API', url: 'https://gullyai.xyz/docs/', probe: 'https://ai.gullylabs.xyz/healthz', soon: true },
  { key: 'swoop', group: 'labs', name: 'Swoop Ads', url: 'https://swoopads.xyz' },
  { key: 'cairn', group: 'labs', name: 'Cairn', url: 'https://cairnfeeds.xyz' },
  { key: 'studio', group: 'labs', name: 'Gully Studio', url: 'https://gullystudio.xyz' },
  { key: 'studio-dev', group: 'labs', name: 'Gully Studio dev portal', url: 'https://dev.gullystudio.xyz', soon: true },
  { key: 'studio-docs', group: 'labs', name: 'Gully Studio docs', url: 'https://docs.gullystudio.xyz', soon: true },
  // The gateway serves only pinned content: the inline empty-directory CID answers without the network.
  { key: 'ipfs', group: 'labs', name: 'Gully IPFS', url: 'https://docs.gullylabs.xyz/ipfs', probe: 'https://ipfs.gullylabs.xyz/ipfs/bafyaabakaieac' },
  // The app's own services (owner, 2026-11-20: the landing promotes what the app offers, so each has a probe).
  { key: 'analytics', group: 'labs', name: 'Gully Analytics', url: 'https://analytics.gullylabs.xyz' },
  { key: 'api', group: 'labs', name: 'Gully Labs API', url: 'https://gullylabs.xyz/api/plans' },
  { key: 'status', group: 'labs', name: 'Status page', url: 'https://status.gullylabs.xyz' },
]

let fetchFn = (...a) => globalThis.fetch(...a)
let cache = null
let inflight = null
const history = new Map()
/** Rounds in a row each surface has not answered. */
const misses = new Map()

async function call(url, init = {}, timeout = TIMEOUT) {
  const ctl = new AbortController()
  const t = setTimeout(() => ctl.abort(), timeout)
  try {
    return await fetchFn(url, { redirect: 'manual', ...init, signal: ctl.signal, headers: { 'user-agent': UA, ...(init.headers ?? {}) } })
  } finally {
    clearTimeout(t)
  }
}

async function getJson(url) {
  try {
    const r = await call(url, { headers: { accept: 'application/json' } })
    return r.ok ? await r.json() : null
  } catch {
    return null
  }
}

async function chainRpc(method, params = [], timeout = TIMEOUT) {
  const r = await call(CHAIN_RPC(), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }, timeout)
  if (!r.ok) throw new Error(`HTTP ${r.status}`)
  const j = await r.json()
  if (j?.error || typeof j?.result !== 'string') throw new Error('bad answer')
  return j.result
}

/** One probe: up when the host answers below 500 (a redirect counts), with the time it took; down on TLS or network errors. */
export async function probe(s, timeout = TIMEOUT) {
  const t0 = Date.now()
  try {
    if (s.rpc) {
      await chainRpc('eth_blockNumber', [], timeout)
      return { up: true, ms: Date.now() - t0, code: 200 }
    }
    const r = await call(s.probe ?? s.url, { method: 'GET' }, timeout)
    // Drain nothing: the body is not needed (and may be a page); cancel it so the socket is freed.
    try {
      await r.body?.cancel()
    } catch {
      /* already consumed */
    }
    return { up: r.status < 500, ms: Date.now() - t0, code: r.status }
  } catch {
    return { up: false, ms: null, code: null }
  }
}

/** One round: every surface at once, then one more try, with more time, for each that did not answer. */
async function probeAll() {
  const first = await Promise.all(SURFACES.map((s) => probe(s)))
  return Promise.all(first.map((p, i) => (p.up || SURFACES[i].soon ? p : probe(SURFACES[i], RETRY_TIMEOUT))))
}

/** The state of one surface after a round. `answered`: this round got an answer that counts as up. A surface still
    being set up is `coming` until it answers. One missed round is `checking`, never `down`. */
export function surfaceState(s, answered) {
  if (answered) {
    misses.set(s.key, 0)
    return 'up'
  }
  if (s.soon) return 'coming'
  const n = (misses.get(s.key) ?? 0) + 1
  misses.set(s.key, n)
  return n >= DOWN_AFTER ? 'down' : 'checking'
}

function remember(key, at, ms) {
  const h = history.get(key) ?? []
  const last = h[h.length - 1]
  if (!last || Date.parse(at) - Date.parse(last.t) >= 60_000) {
    h.push({ t: at, ms })
    if (h.length > HISTORY) h.shift()
  }
  history.set(key, h)
  return [...h]
}

const big = (v) => {
  try {
    return v == null ? null : BigInt(v)
  } catch {
    return null
  }
}
const eth = (wei) => (wei == null ? null : Number(wei) / 1e18)

/** The retired first testnet stable (its vault share matches too): withdrawn from every public surface. */
export const WITHDRAWN = new RegExp(['gl', 'usd'].join(''), 'i')

/** Gully Quests from the indexer's /quests/stats and /quests (shape checked on the live indexer, 2026-10-26). */
export function readQuests(stats, list) {
  if (!stats || typeof stats.quests !== 'number') return null
  const ethPool = (stats.pools ?? []).find((p) => /^0x0{40}$/i.test(String(p.asset)))
  const hourly = Array.isArray(stats.hourly) ? stats.hourly.slice(-48).map((h) => Number(h.completions) || 0) : []
  // quests about a withdrawn asset never reach a public list (the indexer hides them too; this is the second lock)
  const quests = Array.isArray(list?.quests)
    ? list.quests.filter((q) => !WITHDRAWN.test(String(q?.title ?? ''))).map((q) => ({
        id: String(q.id),
        title: String(q.title ?? '').slice(0, 80),
        state: String(q.state ?? q.status ?? ''),
        kind: q.verifierKind ? String(q.verifierKind) : null,
        completions: Number(q.completions) || 0,
        max: Number(q.maxCompletions) || 0,
        spotsLeft: q.spotsLeft == null ? null : Number(q.spotsLeft),
        rewardEth: /^0x0{40}$/i.test(String(q.rewardAsset)) ? eth(big(q.rewardAmount)) : null,
        endsAt: q.end ? new Date(Number(q.end) * 1000).toISOString() : null,
      }))
    : []
  const recent = Array.isArray(stats.recent)
    ? stats.recent.filter((c) => !WITHDRAWN.test(String(c?.title ?? ''))).slice(0, 5).map((c) => ({ questId: String(c.questId), title: c.title ? String(c.title).slice(0, 80) : null, who: c.name ? String(c.name) : `${String(c.account).slice(0, 6)}…${String(c.account).slice(-4)}`, at: c.timestamp ? new Date(Number(c.timestamp) * 1000).toISOString() : null, rewardEth: eth(big(c.reward)) }))
    : []
  return {
    source: 'indexer',
    registry: QUEST_REGISTRY,
    total: stats.quests,
    active: Number(stats.active) || 0,
    upcoming: Number(stats.upcoming) || 0,
    ended: Number(stats.ended) || 0,
    completions: Number(stats.completions) || 0,
    completions24h: Number(stats.completions24h) || 0,
    poolEth: ethPool ? eth(big(ethPool.available)) : null,
    paidEth: ethPool ? eth(big(ethPool.paid)) : null,
    hourly,
    quests,
    recent,
  }
}

async function quests() {
  const [stats, list] = await Promise.all([getJson(`${INDEXER()}/quests/stats`), getJson(`${INDEXER()}/quests?limit=12`)])
  const q = readQuests(stats, list)
  if (q) return q
  // Fallback: the registry itself (questCount()), when the indexer cannot be read.
  try {
    const res = await chainRpc('eth_call', [{ to: QUEST_REGISTRY, data: QUEST_COUNT }, 'latest'])
    const n = Number(BigInt(res))
    return { source: 'chain', registry: QUEST_REGISTRY, total: n, active: null, upcoming: null, ended: null, completions: null, completions24h: null, poolEth: null, paidEth: null, hourly: [], quests: [], recent: [] }
  } catch {
    return null
  }
}

/** Gully Pay's facilitator (x402/status): its networks, assets and whether Gully Chain is one of them. */
export function readX402(j) {
  if (!j || !Array.isArray(j.supportedNetworks)) return null
  const named = { base: 'Base', 'base-sepolia': 'Base Sepolia', ethereum: 'Ethereum', bsc: 'BNB Chain', solana: 'Solana', 'gully-chain-testnet': 'Gully Chain Testnet', 'gully-chain': 'Gully Chain' }
  return {
    networks: j.supportedNetworks.map((n) => ({ id: String(n), name: j.networks?.[n]?.name ?? named[n] ?? String(n), chainId: j.networks?.[n]?.chainId ?? null, testnet: /sepolia|testnet/.test(String(n)) })),
    assets: Array.isArray(j.supportedAssets) ? j.supportedAssets.map(String) : [],
    schemes: Array.isArray(j.supportedSchemes) ? j.supportedSchemes.map(String) : [],
    gullyChain: j.supportedNetworks.some((n) => /^gully-chain/.test(String(n))),
  }
}

/** Gully RPC's gateway root: the public networks and their state. */
export function readGateway(j) {
  if (!j || !Array.isArray(j.public)) return null
  const networks = j.public.map((n) => ({ alias: String(n.alias ?? ''), chainId: Number(String(n.id ?? '').split(':')[1]) || null, state: String(n.state ?? ''), blockTimeMs: Number.isFinite(Number(n.blockTimeMs)) ? Number(n.blockTimeMs) : null }))
  return { networks, ok: networks.filter((n) => n.state === 'OK').length, total: networks.length, gullyChain: networks.some((n) => n.chainId === GULLY_CHAIN_ID) }
}

/** status.gullylabs.xyz is a static page: the banner class and each `nm` + `pill` pair. */
export function readStatusPage(html) {
  if (typeof html !== 'string' || !html.includes('class="banner')) return null
  const overall = (html.match(/class="banner\s+(ok|warn|bad)"/) ?? [])[1] ?? null
  // Admin consoles never reach this public answer (owner, 2026-11-10: no admin data on public sites), even when the
  // status page lists one.
  const services = [...html.matchAll(/<span class="nm">([^<]{1,60})<\/span>(?:(?!class="nm")[\s\S]){0,4000}?<span class="pill\s+(up|down|degraded|pending)">/g)].filter((m) => m[2] !== 'pending' && !/admin/i.test(m[1])).map((m) => ({ name: m[1].trim(), state: m[2] }))
  return { overall, services, up: services.filter((s) => s.state === 'up').length, total: services.length }
}

async function statusPage() {
  try {
    const r = await call(STATUS_PAGE(), { headers: { accept: 'text/html' } })
    return r.ok ? readStatusPage(await r.text()) : null
  } catch {
    return null
  }
}

async function read() {
  const at = new Date().toISOString()
  const [probes, head, q, x, g, sp] = await Promise.all([probeAll(), getJson(`${INDEXER()}/head`), quests(), getJson(X402()), getJson(`${GATEWAY()}/`), statusPage()])
  const services = SURFACES.map((s, i) => {
    const p = probes[i]
    const up = s.soon ? p.code === 200 : p.up
    return { key: s.key, group: s.group, name: s.name, url: s.url, up, state: surfaceState(s, up), code: p.code, ms: up ? p.ms : null, history: remember(s.key, at, up ? p.ms : null) }
  })
  const block = Number(head?.block)
  return {
    generatedAt: at,
    services,
    chain: Number.isFinite(block) && block > 0 ? { chainId: GULLY_CHAIN_ID, head: block, at: head.timestamp ? new Date(Number(head.timestamp) * 1000).toISOString() : null, source: 'indexer' } : null,
    quests: q,
    x402: readX402(x),
    gateway: readGateway(g),
    statusPage: sp,
  }
}

// questCount() selector, from keccak256("questCount()") (vendored noble, the same helper gully-chain.mjs uses).
const QUEST_COUNT = '0x' + Array.from(keccak_256(new TextEncoder().encode('questCount()')).slice(0, 4), (b) => b.toString(16).padStart(2, '0')).join('')

/** A reading older than this is not served while a new one is made: the caller waits for the new one. */
const STALE = 5 * 60_000

export async function hub() {
  const age = cache ? Date.now() - cache.at : Infinity
  if (age < TTL) return cache.body
  inflight ??= read()
    .then((body) => {
      cache = { at: Date.now(), body }
      return body
    })
    .finally(() => (inflight = null))
  // A round can take several seconds (a second try for a surface that did not answer). The last reading, with its own
  // `generatedAt`, is served meanwhile, so no page waits on the probes.
  if (age < STALE) {
    inflight.catch(() => {})
    return cache.body
  }
  return inflight
}

/** GET /api/hub. Returns true when it answered. */
export async function handleHub(req, res, url, send) {
  if (url.pathname !== '/api/hub') return false
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    send(res, 405, '', { Allow: 'GET, HEAD' })
    return true
  }
  const body = await hub()
  send(res, 200, req.method === 'HEAD' ? '' : JSON.stringify(body), { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60', 'Access-Control-Allow-Origin': '*' })
  return true
}

/** Tests: the next hub() makes a new round and waits for it. */
export function _expireHub() {
  if (cache) cache.at = 0
}

/** Tests: swap fetch, forget the cache and history. */
export function _resetHub(fn) {
  fetchFn = fn ?? ((...a) => globalThis.fetch(...a))
  cache = null
  inflight = null
  history.clear()
  misses.clear()
}

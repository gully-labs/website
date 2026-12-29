// GET /api/labs/stats: one read-only board of every Gully Labs product's own public figures, for the corporate page
// (design/gullylabs-corporate-2026-12-18 in gully-protocol; owner 2026-12-18: "I just want stats on all our projects:
// TVL, volume, fees").
//
// Rules (CLAUDE.md "chain is the source of truth", "every word true"):
//   - every figure names its source, its window ("24 h", "30 d", "since <date>") and the check it passed;
//   - a figure is shown only when its reconciliation check passes; a failed check holds the figure back
//     (state 'held', with the reason), it never shows a number nobody can stand behind;
//   - a source that cannot be read is 'error' and one that answers with old data is 'stale' (with its age): neither is
//     ever shown as zero, and both show on the admin Health card (watchdog below);
//   - a product with nothing measurable yet is 'soon': the page says Soon, never 0;
//   - testnet figures never enter a money total; money is USD only, a token without a price is never valued.
//
// Sources (all public, no key; read server-side because most send no CORS header for gullylabs.xyz):
//   RouterHouse  app.routerhouse.xyz/api/listing/v1/{volume,stats,stats/fills,stats/fees,status}: fills of the
//                RouterHouse routers read from chain events by routerhouse-listing; a sample of fills is checked
//                against the chain itself (eth_getTransactionReceipt through Railhaus, keyless `gullychain` project).
//   Gully Core   api.gullycore.xyz/v1/overview: per chain indexer (pools, volume, value locked, fees paid, feed).
//   Tendra       tendrahq.xyz/api/public/stats (30 d payments, merchants, chain mix).
//   Cairn        cairnfeeds.xyz/api/feeds (feeds on Kinetiq Elysium 99901, read from chain by the Cairn site).
//   Zayden       api.askzayden.xyz/v1/stats (requests per hour, 24 h; moved from api.gullyai.xyz 2026-12-20); api.askzayden.xyz/v1/pricing (the API price per
//                1M tokens and whether it is on sale: field api.tokens; the one source, never a typed copy).
//   Railhaus    app.railhaus.xyz/api/public/stats (requests 24 h, success %, requests/s).
//   Swoop        offers.kre8.fun/v1/stats (offer completions and USDC paid, 24 h).
//   Oriden       oriden.xyz/v1/stats/public (accounts, sign-ins). Every product is linked at its
//                current host (the old-host fallbacks went 2026-12-21: the new hosts are live).
//   Token names  a fill the listing names no symbol for is named from chain: ERC-20 symbol() through Railhaus, cached;
//                never "a token" (owner 2026-12-18).
//   PeddleSwap, Peddles: this server's own venue ledger (server/stats.mjs readStats: their APIs, on chain, DefiLlama).
//   Products with no public figures yet are listed with their status, never with zeros.

import fs from 'node:fs'
import { reportFigures } from './owner-line.mjs'
import { readStats } from './stats.mjs'
import { tendraBoardProducts } from './tendra-brand.mjs'
import { historyStore, range, dailySum, bucketAvg } from './labs-history.mjs'
import { statTiles } from './stat-tiles.mjs'
import { tapeDoc } from './tape.mjs'
import { factsOf, moneyRule, ownLeftOut, withMoney } from './facts.mjs'
import { homeView } from './fact-view.mjs'
import { slim } from './home-v2.mjs'

/** The product list (one source for the page and this board): server/data/labs-products.json. */
export const PRODUCTS = tendraBoardProducts(JSON.parse(fs.readFileSync(new URL('./data/labs-products.json', import.meta.url), 'utf8')).products)
const META = Object.fromEntries(PRODUCTS.map((p) => [p.id, p]))

const env = (k, d) => String(process.env[k] ?? d).replace(/\/+$/, '')
const RH = () => env('RH_LISTING_URL', 'https://app.routerhouse.xyz/api/listing')
export const SOURCES = {
  rhVolume: () => `${RH()}/v1/volume`,
  rhAll: () => `${RH()}/v1/stats?period=all`,
  rh7: () => `${RH()}/v1/stats?period=7d`,
  rh30: () => `${RH()}/v1/stats?period=30d`,
  rhFills: () => `${RH()}/v1/stats/fills?limit=50`,
  rhFees: () => `${RH()}/v1/stats/fees?period=30d`,
  rhStatus: () => `${RH()}/v1/status`,
  // Fees that ARRIVED in each product's own fee Safe, read from chain (gully-ops l3/fee-inflows)
  fees: () => `${env('FEE_INFLOWS_URL', 'https://api.gullylabs.xyz/fees')}/v1/fees?period=30d`,
  // the same indexer per PT day per product, and the Safes it watches (the home's Fees tile: daily bars, Safe links)
  feesDailyRh: () => `${env('FEE_INFLOWS_URL', 'https://api.gullylabs.xyz/fees')}/v1/fees/daily?product=routerhouse&days=30`,
  feesDailyCore: () => `${env('FEE_INFLOWS_URL', 'https://api.gullylabs.xyz/fees')}/v1/fees/daily?product=gully-core&days=30`,
  feesSafes: () => `${env('FEE_INFLOWS_URL', 'https://api.gullylabs.xyz/fees')}/v1/fees/products`,
  core: () => `${env('GULLY_CORE_API', 'https://api.gullycore.xyz')}/v1/overview`,
  pay: () => `${env('GULLYPAY_URL', 'https://tendrahq.xyz')}/api/public/stats`,
  cairn: () => `${env('CAIRN_URL', 'https://cairnfeeds.xyz')}/api/feeds`,
  zayden: () => `${env('ZAYDEN_API', env('GULLY_AI_API', 'https://api.askzayden.xyz'))}/v1/stats`,
  zaydenPricing: () => `${env('ZAYDEN_PRICING_API', 'https://api.askzayden.xyz')}/v1/pricing`,
  rpc: () => `${env('GULLYRPC_APP_URL', 'https://app.railhaus.xyz')}/api/public/stats`,
  swoop: () => `${env('GULLY_OFFERWALL_URL', 'https://offers.kre8.fun')}/v1/stats`,
  gid: () => `${env('GULLY_ID_URL', 'https://oriden.xyz')}/v1/stats/public`,
  // what the product cards and the strip say (server/facts.mjs)
  rhChains: () => 'https://api.routerhouse.xyz/v1/chains',
  rhVenues: () => `${RH()}/v1/venues`,
  coreChains: () => `${env('GULLY_CORE_API', 'https://api.gullycore.xyz')}/v1/chains`,
  ps4663: () => 'https://api.peddleswap.xyz/v1/stats/overview',
  ps8453: () => 'https://api-base.peddleswap.xyz/v1/stats/overview',
  ps56: () => 'https://api-bsc.peddleswap.xyz/v1/stats/overview',
  ps6714: () => 'https://api-anubis.peddleswap.xyz/v1/stats/overview',
  ps99901: () => 'https://api-elysium.peddleswap.xyz/v1/stats/overview',
  peddlesChains: () => 'https://api.peddles.xyz/api/v1/chains',
  oridenMethods: () => `${env('GULLY_ID_URL', 'https://oriden.xyz')}/v1/auth/methods`,
  safeChains: () => 'https://safe.morionhq.xyz/cgw/v1/chains',
  security: () => 'https://gullysecurity.xyz/api/security/engine',
  swoopPricing: () => `${env('GULLY_OFFERWALL_URL', 'https://offers.kre8.fun')}/v1/public/pricing`,
  morionBlock: () => RPC(7878787),
  tendraCheckout: () => `${env('GULLYPAY_URL', 'https://tendrahq.xyz')}/api/checkout/demo`,
  oridenLlms: () => `${env('GULLY_ID_URL', 'https://oriden.xyz')}/llms.txt`,
  zaydenChains: () => `${env('ZAYDEN_PRICING_API', 'https://api.askzayden.xyz')}/v1/intel/chains`,
  tendraPage: () => `${env('GULLYPAY_URL', 'https://tendrahq.xyz')}/pricing`,
  kre8App: () => 'https://app.kre8.fun/',
}
const RPC = (chainId) => `${env('GULLY_RPC_URL', 'https://rpc.railhaus.xyz/open/evm')}/${chainId}`

/** Mainnets only: a testnet figure never enters a money total. */
export const MAINNETS = new Set([1, 56, 4663, 6714, 8453, 42161, 99901])
const CHAIN_NAMES = { 56: 'BNB Chain', 4663: 'Robinhood Chain', 6714: 'Anubis', 8453: 'Base', 99901: 'Kinetiq Elysium' }

// How old a source's own timestamp may be before its figures are called stale.
export const STALE_SEC = { routerhouse: 15 * 60, gullycore: 30 * 60, pay: 30 * 60, cairnRead: 30 * 60, zayden: 30 * 60, zaydenPricing: 30 * 60, rpc: 15 * 60, gid: 30 * 60 }
const TIMEOUT = 8_000
const TTL = 45_000
const UA = 'GullyLabs-Stats/1 (+https://gullylabs.xyz/)'

const num = (v) => {
  const n = typeof v === 'string' ? Number(v) : v
  return typeof n === 'number' && Number.isFinite(n) ? n : null
}
const near = (a, b, tol = 0.011) => a !== null && b !== null && Math.abs(a - b) <= tol
const sum = (xs) => xs.reduce((a, b) => a + (num(b) ?? 0), 0)
const iso = (t) => (t ? new Date(t).toISOString() : null)
const ageSec = (atMs, now) => (atMs ? Math.max(0, Math.round((now - atMs) / 1000)) : null)

async function getJson(url) {
  const r = await fetch(url, { headers: { accept: 'application/json', 'user-agent': UA }, signal: AbortSignal.timeout(TIMEOUT) })
  const body = await r.json().catch(() => null)
  if (!r.ok) return { __status: r.status, __body: body }
  return body
}

async function getText(url) {
  const r = await fetch(url, { headers: { accept: 'text/html, text/plain', 'user-agent': UA }, signal: AbortSignal.timeout(TIMEOUT) })
  if (!r.ok) return { __status: r.status, __body: null }
  return r.text()
}
/** The newest block of a chain: its number and its time. */
async function newestBlock(url) {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': UA }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_getBlockByNumber', params: ['latest', false] }), signal: AbortSignal.timeout(TIMEOUT) })
  if (!r.ok) return { __status: r.status, __body: null }
  return r.json()
}
/** Sources that are not a plain JSON GET. */
const OTHER = { tendraPage: getText, oridenLlms: getText, kre8App: getText, morionBlock: newestBlock }

async function receipt(chainId, tx) {
  const r = await fetch(RPC(chainId), {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'user-agent': UA },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_getTransactionReceipt', params: [tx] }),
    signal: AbortSignal.timeout(TIMEOUT),
  })
  const j = await r.json()
  return j?.result ?? null
}

/** Does a new host answer 200 yet (Oriden, Tendra, Morion Safe)? */
async function probeHost(url) {
  const r = await fetch(url, { method: 'HEAD', redirect: 'manual', headers: { 'user-agent': UA }, signal: AbortSignal.timeout(TIMEOUT) })
  return r.status === 200
}

/** ERC-20 symbol() from chain (string or bytes32 return), through Railhaus. */
const SYMBOLS = new Map() // `${chainId}:${token}` -> symbol (a token's symbol does not change; misses are retried next read)
async function symbolOnChain(chainId, token) {
  const r = await fetch(RPC(chainId), {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'user-agent': UA },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_call', params: [{ to: token, data: '0x95d89b41' }, 'latest'] }),
    signal: AbortSignal.timeout(TIMEOUT),
  })
  return decodeSymbol((await r.json())?.result)
}
export function decodeSymbol(hex) {
  if (typeof hex !== 'string' || !/^0x[0-9a-f]*$/i.test(hex) || hex.length < 66) return null
  const b = Buffer.from(hex.slice(2), 'hex')
  let s
  if (b.length >= 96 && b.readUInt32BE(28) === 32) {
    const len = b.readUInt32BE(60)
    s = b.subarray(64, 64 + Math.min(len, 32)).toString('utf8')
  } else s = b.subarray(0, 32).toString('utf8').replace(/\0+$/, '')
  s = s.replace(/[^\x20-\x7E]/g, '').trim()
  return /^[A-Za-z0-9.$+_-]{1,16}$/.test(s) ? s : null
}
const shortAddr = (a) => (typeof a === 'string' && /^0x[0-9a-f]{40}$/i.test(a) ? `${a.slice(0, 6)}…${a.slice(-4)}` : 'unknown token')

/** Reads every source; a failed source is { __error }. Injectable for tests. */
export async function collect({ get = getJson, getReceipt = receipt, samples = 3, readVenues = () => readStats(), probe = probeHost, getSymbol = symbolOnChain } = {}) {
  const keys = Object.keys(SOURCES)
  const out = {}
  try {
    out.venues = await readVenues()
  } catch (e) {
    out.venues = { __error: String(e?.message ?? e).slice(0, 160) }
  }
  out.up = {}
  out.readAt = {} // source key -> when this server read it (ms); for feeds that carry no timestamp of their own
  await Promise.all(
    PRODUCTS.filter((p) => p.probe).map(async (p) => {
      try {
        out.up[p.id] = (await probe(p.href)) === true
      } catch {
        out.up[p.id] = false
      }
    }),
  )
  await Promise.all(
    keys.map(async (k) => {
      try {
        out[k] = await (get === getJson && OTHER[k] ? OTHER[k] : get)(SOURCES[k]())
        out.readAt[k] = Date.now()
      } catch (e) {
        out[k] = { __error: String(e?.message ?? e).slice(0, 160) }
      }
    }),
  )
  // Token names the listing does not know: read from chain once, then cached.
  out.symbols = {}
  const want = new Set()
  for (const f of out.rhFills?.fills ?? []) for (const side of [f.in, f.out]) if (side && !side.symbol && /^0x[0-9a-f]{40}$/i.test(side.token ?? '') && MAINNETS.has(f.chainId)) want.add(`${f.chainId}:${side.token.toLowerCase()}`)
  await Promise.all(
    [...want].map(async (k) => {
      if (!SYMBOLS.has(k)) {
        const [c, t] = k.split(':')
        try {
          const s = await getSymbol(Number(c), t)
          if (s) SYMBOLS.set(k, s)
        } catch {}
      }
      if (SYMBOLS.has(k)) out.symbols[k] = SYMBOLS.get(k)
    }),
  )
  // Chain check: the newest fills must be real, successful transactions on their chain.
  out.rhChain = []
  for (const f of (out.rhFills?.fills ?? []).filter((x) => MAINNETS.has(x.chainId)).slice(0, samples)) {
    try {
      const rc = await getReceipt(f.chainId, f.tx)
      out.rhChain.push({ chainId: f.chainId, tx: f.tx, found: !!rc, ok: rc?.status === '0x1', logs: rc?.logs?.length ?? 0 })
    } catch (e) {
      out.rhChain.push({ chainId: f.chainId, tx: f.tx, found: false, ok: false, error: String(e?.message ?? e).slice(0, 80) })
    }
  }
  return out
}

const bad = (raw) => !raw || raw.__error || raw.__status
const why = (raw) => (raw?.__error ? raw.__error : raw?.__status ? `HTTP ${raw.__status}` : 'no answer')

function fig(key, label, value, unit, window, source, check) {
  const ok = check.ok && value !== null
  return { key, label, value: ok ? value : null, unit, window, source, state: ok ? 'ok' : 'held', check: check.detail }
}

/* ---------------------------------------------------------------------------------------------- per product --- */

/** What RouterHouse's own feed says swaps paid the routers in 30 d (null = not published or still catching up). */
function routerEarned(fees) {
  return !bad(fees) && fees.connected === true && fees.complete === true ? num(fees.totalUsd) : null
}

/** Pure: "Fees received" of one product = fees that arrived in its own fee Safe in 30 d, from the fee-inflow indexer
    (chain is the source). Not read = held (never 0); still catching up = Soon. Reconciled: the indexer's own check
    against the product's fee feed must be green, and the Safe can never have received more than the product earned.
    `earned` = the product's own fee feed for the same window (null when it has none or it is not complete). */
export function feesReceived(raw, product, earned = null) {
  const d = raw.fees, source = SOURCES.fees()
  const base = { key: 'fees30d', label: 'Fees received', unit: 'usd', window: '30 d', source }
  if (bad(d) || d.connected !== true) return { ...base, value: null, state: 'held', check: `fees received not read from chain (${bad(d) ? why(d) : 'not connected'})` }
  if (d.complete !== true) return { ...base, value: null, state: 'soon', check: `fee read catching up (${(d.catchingUp ?? []).join(', ') || 'a read failed'})` }
  const row = (d.products ?? []).find((x) => x.product === product)
  const rc = d.reconcile?.[product] ?? null
  const usd = row ? num(row.usd) : null
  const within = earned === null || usd === null || usd <= earned * 1.1 + 0.5
  const ok = !!row && (rc === null || rc.ok === true) && within
  const detail = !row ? 'no fee Safe is watched for this product'
    : rc && rc.ok !== true ? `does not reconcile with the product's own fee feed (${rc.status})`
    : !within ? 'more arrived in the Safe than the product says it earned'
    : `read from chain: fees that arrived in the product's own Safe${rc ? '; reconciled with its own fee feed' : ''}`
  const f = fig('fees30d', 'Fees received', usd, 'usd', '30 d', source, { ok, detail })
  const held = earned !== null && usd !== null ? +Math.max(0, earned - usd).toFixed(2) : null
  return { ...f, readAt: d.readAt ?? null, ...(earned !== null ? { earnedUsd: earned, notCollectedUsd: held, tip: held > 0 ? `$${held.toFixed(2)} earned by the routers is not collected into the Safe yet` : 'Every fee the routers earned is in the Safe' } : {}) }
}

function routerhouse(raw, now) {
  const p = { id: 'routerhouse', name: 'RouterHouse', href: 'https://routerhouse.xyz/', app: 'https://app.routerhouse.xyz/', line: 'Swaps across venues', mark: 'routerhouse' }
  // RouterHouse answers (2026-12-14 on): no test/real split; each /v1/stats period carries reconciled.ok (series = total,
  // checked by the listing against eth_getLogs). Every figure is shown only when its own answer reconciles.
  const v = raw.rhVolume, all = raw.rhAll, m7 = raw.rh7, m30 = raw.rh30, st = raw.rhStatus
  if (bad(v) || bad(all) || bad(st)) return { ...p, state: 'error', error: [v, all, st].filter(bad).map(why).join('; '), figures: [] }
  const r = v.routed ?? {}
  const heads = (st.chains ?? []).map((c) => Date.parse(c.at))
  const oldest = heads.length ? Math.min(...heads) : null
  const age = ageSec(oldest, now)
  const stale = age === null || age > STALE_SEC.routerhouse || (st.chains ?? []).some((c) => c.error)
  const byChain = Object.entries(r.byChain ?? {}).map(([id, x]) => ({ chainId: /^\d+$/.test(id) ? Number(id) : id, name: CHAIN_NAMES[id] ?? id, usd: num(x.usd), fills: num(x.fills) }))
  const c24 = { ok: near(num(r.usd24h), sum(byChain.map((x) => x.usd)), 0.05) && num(r.fills24h) === sum(byChain.map((x) => x.fills)), detail: '24 h = sum of chains' }
  const period = (d, label) => ({ ok: !bad(d) && d?.reconciled?.ok === true && num(d?.totals?.usd) !== null, detail: `${label} total reconciled by the listing (series = total)` })
  const cAll = period(all, 'all-time'), c7 = period(m7, '7 d'), c30 = period(m30, '30 d')
  const firstDay = (all.series ?? []).find((d) => (d.usd ?? 0) > 0)?.day ?? null
  const chain = raw.rhChain ?? []
  // Since 2026-12-28 the listing leaves our own swaps out and says so (excludesOwn). No fill then is a real zero, and only
  // when the list answered, is empty for every chain, and the totals say zero too. Any other empty list still holds the figure.
  const f = raw.rhFills
  const noneYet = !bad(f) && f.excludesOwn === true && Array.isArray(f.fills) && f.fills.length === 0 && num(r.fills24h) === 0 && num(r.usd24h) === 0 && byChain.every((x) => x.usd === 0 && x.fills === 0) && !stale
  const cChain = noneYet ? { ok: true, detail: 'no swap by an outside user in the feed, and its totals say zero' } : { ok: chain.length > 0 && chain.every((x) => x.found && x.ok), detail: `newest ${chain.length} fills found on chain, status success (Railhaus receipts)` }
  const feesFig = feesReceived(raw, 'routerhouse', routerEarned(raw.rhFees))
  const figures = [
    fig('volume24h', '24 h volume', num(r.usd24h), 'usd', '24 h', SOURCES.rhVolume(), { ok: c24.ok && cChain.ok, detail: `${c24.detail}; ${cChain.detail}` }),
    fig('volume30d', '30 d volume', bad(m30) ? null : num(m30.totals?.usd), 'usd', '30 d', SOURCES.rh30(), c30),
    fig('volume7d', '7 d volume', bad(m7) ? null : num(m7.totals?.usd), 'usd', '7 d', SOURCES.rh7(), c7),
    fig('volumeAll', 'All-time volume', num(all.totals?.usd), 'usd', firstDay ? `since ${firstDay}` : 'all time', SOURCES.rhAll(), cAll),
    fig('swaps24h', 'Swaps', num(r.fills24h), 'count', '24 h', SOURCES.rhVolume(), c24),
    fig('chains', 'Chains', byChain.filter((x) => (x.fills ?? 0) > 0).length, 'count', '24 h', SOURCES.rhVolume(), c24),
    feesFig,
  ]
  const series = cAll.ok ? (all.series ?? []).slice(-30).map((d) => ({ t: d.day, v: +(num(d.usd) ?? 0).toFixed(2) })) : []
  // 30 d split by chain and by venue
  const byChain30 = bad(m30) ? [] : (m30.byChain ?? []).filter((c) => MAINNETS.has(c.chainId)).map((c) => ({ chainId: c.chainId, name: CHAIN_NAMES[c.chainId] ?? c.name, usd: num(c.usd), fills: num(c.fills) }))
  const venues = new Map()
  for (const x of bad(m30) ? [] : m30.byVenue ?? []) {
    if (!MAINNETS.has(x.chainId)) continue
    const v = venues.get(x.venue) ?? { venue: x.venue, usd: 0, fills: 0, chains: [] }
    v.usd = +(v.usd + (num(x.usd) ?? 0)).toFixed(2)
    v.fills += num(x.fills) ?? 0
    v.chains.push(x.chainId)
    venues.set(x.venue, v)
  }
  const byVenue30 = [...venues.values()].sort((a, b) => b.usd - a.usd)
  const splitNote = '30 d'
  return { ...p, state: stale ? 'stale' : 'ok', readAt: iso(oldest), ageSec: age, figures, byChain, byChain30, byVenue30, splitNote, series, seriesLabel: 'Volume per day, USD, 30 d' }
}

function gullycore(raw, now) {
  const p = { id: 'gullycore', name: 'Gully Core', href: 'https://gullycore.xyz/', app: 'https://app.gullycore.xyz/', line: 'Swap, launch, lock', mark: 'gullycore' }
  const d = raw.core
  if (bad(d) || !d.data?.items) return { ...p, state: 'error', error: why(d), figures: [], series: [] }
  const items = d.data.items.filter((i) => MAINNETS.has(i.chainId))
  const chains = (d.data.chains ?? []).filter((c) => MAINNETS.has(c.chainId))
  const times = chains.map((c) => Date.parse(c.indexedToTimestamp)).filter(Number.isFinite)
  const oldest = times.length ? Math.min(...times) : null
  const age = ageSec(oldest, now)
  const stale = age === null || age > STALE_SEC.gullycore || chains.some((c) => c.status !== 'ok')
  const indexed = { ok: chains.length > 0 && chains.every((c) => c.status === 'ok'), detail: 'every mainnet indexer answers ok and is at chain head' }
  const tvl = items.map((i) => num(i.valueLocked?.usd))
  const vol = items.map((i) => num(i.volume?.last24h?.usd))
  const unpricedTvl = sum(items.map((i) => i.valueLocked?.unpricedTokens ?? 0))
  const feesPaid = items.map((i) => num(i.fees?.paid?.usd))
  const swaps = sum(items.map((i) => i.volume?.last24h?.swaps))
  // The hourly buckets start on the hour, the 24 h figure is rolling: buckets may hold less, never more. Where the feed is
  // not cut off, its trades of the last 24 h must add up to the figure exactly.
  const hourly = (i) => sum((i.volume?.hourly ?? []).map((h) => h.usd))
  const fromFeed = (i) => {
    const since = Date.parse(i.asOf) - 86_400_000
    const t = (i.feed ?? []).filter((e) => e.kind === 'trade' && Date.parse(e.at) >= since)
    return (i.feed ?? []).length < 20 ? sum(t.map((e) => e.usd)) : null
  }
  const volOk = (i) => {
    const v = num(i.volume?.last24h?.usd) ?? 0
    const f = fromFeed(i)
    return hourly(i) <= v + 0.05 && (f === null || near(f, v, 0.05))
  }
  const cVol = { ok: indexed.ok && items.every(volOk), detail: `${indexed.detail}; per chain, hourly buckets never exceed the 24 h figure and the feed's trades add up to it` }
  const figures = [
    { ...fig('tvl', 'Value locked', tvl.some((x) => x !== null) ? +sum(tvl).toFixed(2) : 0, 'usd', 'now', SOURCES.core(), { ok: indexed.ok, detail: `${indexed.detail}; ${unpricedTvl} unpriced tokens not valued` }), unpriced: unpricedTvl },
    fig('volume24h', '24 h volume', +sum(vol).toFixed(2), 'usd', '24 h', SOURCES.core(), cVol),
    fig('swaps24h', 'Swaps', swaps, 'count', '24 h', SOURCES.core(), cVol),
    fig('pools', 'Pools', sum(items.map((i) => i.pools?.total)), 'count', 'now', SOURCES.core(), indexed),
    fig('feesPaid', 'Fees paid', +sum(feesPaid).toFixed(2), 'usd', 'all time', SOURCES.core(), indexed),
    feesReceived(raw, 'gully-core'),
  ]
  const byChain = items.map((i) => ({ chainId: i.chainId, name: CHAIN_NAMES[i.chainId] ?? String(i.chainId), usd: num(i.valueLocked?.usd), pools: i.pools?.total ?? 0 }))
  const hours = new Map()
  for (const i of items) for (const h of i.volume?.hourly ?? []) hours.set(h.t, (hours.get(h.t) ?? 0) + (num(h.usd) ?? 0))
  const series = [...hours.entries()].sort((a, b) => a[0] - b[0]).map(([t, v]) => ({ t: new Date(t * 1000).toISOString(), v: +v.toFixed(2) }))
  return { ...p, state: stale ? 'stale' : 'ok', readAt: iso(oldest), ageSec: age, figures, byChain, series, seriesLabel: 'Volume per hour, USD, 24 h (mainnets)' }
}

function pay(raw, now) {
  const p = { id: 'gullypay', name: 'Tendra', href: 'https://tendrahq.xyz/', app: 'https://tendrahq.xyz/', line: 'Payments for every app', mark: 'gullypay' }
  const d = raw.pay
  if (bad(d) || !d.totals) return { ...p, state: 'error', error: why(d), figures: [], series: [] }
  const at = Date.parse(d.generatedAt)
  const age = ageSec(at, now)
  // 2026-12-20: Tendra's totals still count a payment on the retired testnet, so the hub reads the daily series
  // (mainnet only) and shows it only when it equals the sum of the payment rails (card, stablecoin, x402) to the cent.
  const dailySum = sum((d.daily ?? []).map((x) => x.volumeCents))
  const dailyPay = sum((d.daily ?? []).map((x) => x.payments))
  const rails = d.railMix ?? []
  const railSum = sum(rails.map((r) => r.volumeCents)), railPay = sum(rails.map((r) => r.payments))
  const cVol = { ok: Array.isArray(d.daily) && d.daily.length > 0 && dailySum === railSum && dailyPay === railPay, detail: `30 d = sum of daily (${dailySum} c, ${dailyPay} payments) = sum of payment rails (${railSum} c, ${railPay})` }
  const figures = [
    fig('volume30d', '30 d volume', +(dailySum / 100).toFixed(2), 'usd', '30 d', SOURCES.pay(), cVol),
    fig('payments30d', 'Payments', dailyPay, 'count', '30 d', SOURCES.pay(), cVol),
    fig('merchants', 'Merchants', d.totals.merchants, 'count', 'all time', SOURCES.pay(), { ok: true, detail: 'count from the Tendra API' }),
    { key: 'fees30d', label: 'Fees', value: null, unit: 'usd', window: '30 d', source: SOURCES.pay(), state: 'soon', check: 'not published by Tendra yet' },
  ]
  const series = (d.daily ?? []).map((x) => ({ t: x.date, v: +(x.volumeCents / 100).toFixed(2) }))
  return { ...p, state: age > STALE_SEC.pay ? 'stale' : 'ok', readAt: iso(at), ageSec: age, figures, series, seriesLabel: 'Payment volume per day, USD, 30 d' }
}

function cairn(raw, now) {
  const p = { id: 'cairn', name: 'Cairn', href: 'https://cairnfeeds.xyz/', app: 'https://cairnfeeds.xyz/', line: 'Price feeds on chain', mark: 'cairn' }
  const d = raw.cairn
  if (bad(d) || !d.feeds) return { ...p, state: 'error', error: why(d), figures: [] }
  const feeds = Object.entries(d.feeds).map(([pair, f]) => ({ pair, rounds: num(f.roundId) ?? 0, updatedAt: num(f.updatedAt), stale: !!f.stale, staleAfter: num(f.params?.staleAfter) ?? 7200 }))
  const at = (num(d.readAt) ?? 0) * 1000
  const age = ageSec(at, now)
  const nowSec = now / 1000
  const fresh = feeds.filter((f) => f.updatedAt && nowSec - f.updatedAt <= f.staleAfter)
  const cStale = { ok: feeds.every((f) => f.stale === !(f.updatedAt && nowSec - f.updatedAt <= f.staleAfter) || Math.abs(nowSec - f.updatedAt - f.staleAfter) < 120), detail: 'each feed\'s stale flag agrees with its last on-chain update and its staleAfter' }
  const lastUpdate = Math.max(0, ...feeds.map((f) => f.updatedAt ?? 0))
  const figures = [
    fig('feeds', 'Feeds', feeds.length, 'count', 'now', SOURCES.cairn(), { ok: !!d.block, detail: `read from chain ${d.chainId} at block ${d.block}` }),
    { ...fig('fresh', `Fresh, of ${feeds.length}`, fresh.length, 'count', 'now', SOURCES.cairn(), cStale), tip: fresh.length < feeds.length ? `Not updated within its window: ${feeds.filter((f) => !fresh.includes(f)).map((f) => f.pair).join(', ')}` : 'Every feed updated within its window' },
    fig('rounds', 'Updates', sum(feeds.map((f) => f.rounds)), 'count', 'all time', SOURCES.cairn(), { ok: !!d.block, detail: 'sum of each feed\'s latest round id on chain' }),
  ]
  return { ...p, state: age > STALE_SEC.cairnRead ? 'stale' : 'ok', readAt: iso(at), ageSec: age, figures, feeds, lastUpdate: lastUpdate ? iso(lastUpdate * 1000) : null, paused: fresh.length === 0 }
}

function hourlyProduct(base, d, now, staleSec, mk) {
  if (bad(d)) return { ...base, state: 'error', error: why(d), figures: [], series: [] }
  const at = Date.parse(d.generatedAt ?? '') || null
  const age = ageSec(at, now)
  return { ...base, state: at === null ? 'ok' : age > staleSec ? 'stale' : 'ok', readAt: iso(at), ageSec: age, ...mk(d) }
}

function zayden(raw, now) {
  const base = { id: 'zayden', name: 'Zayden', href: 'https://askzayden.xyz/', app: 'https://askzayden.xyz/', line: 'Your AI assistant', mark: 'zayden' }
  const apiPrice = zaydenApiPrice(raw.zaydenPricing, raw.readAt?.zaydenPricing ?? null, now)
  const p = zaydenUsage(base, raw, now)
  return { ...p, apiPrice, figures: [...p.figures, ...apiPriceFigures(apiPrice)] }
}
function zaydenUsage(base, raw, now) {
  return hourlyProduct(base, raw.zayden, now, STALE_SEC.zayden, (d) => {
    const hours = d.hours ?? []
    const c = { ok: sum(hours.map((h) => h.requests)) === d.totals24h?.requests, detail: '24 h total = sum of hourly' }
    return {
      figures: [
        fig('answers24h', 'Answers', (d.totals24h?.requests ?? 0) - (d.totals24h?.errors ?? 0), 'count', '24 h', SOURCES.zayden(), c),
        fig('docs24h', 'From docs', d.totals24h?.docs ?? null, 'count', '24 h', SOURCES.zayden(), { ok: sum(hours.map((h) => h.docs)) === d.totals24h?.docs, detail: '24 h total = sum of hourly' }),
      ],
      series: hours.map((h) => ({ t: h.t, v: h.requests })),
      seriesLabel: 'Questions per hour, 24 h',
    }
  })
}

/** Plain USD for a per-token price: two decimals, up to four when the feed carries them ($0.40, $4.00, $0.125). */
export const usdPrice = (v) => `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`

/** Pure: the Zayden API price from the pricing feed's `api.tokens` (d = the feed's answer, readAtMs = when this server
    read it). Every number comes from the feed. A feed that did not answer, answers in another shape or currency, or a
    read older than STALE_SEC.zaydenPricing is 'notread' with no numbers at all: never an old or typed price.
    state: 'ok' = on sale, 'soon' = priced but not on sale yet, 'notread'. */
export function zaydenApiPrice(d, readAtMs, now = Date.now()) {
  const source = SOURCES.zaydenPricing()
  const none = (reason) => ({ state: 'notread', stateLabel: 'Not read', reason, source, readAt: iso(readAtMs), onSale: null, inputPer1MUsd: null, outputPer1MUsd: null, per: '1M tokens', text: null })
  if (bad(d)) return none(why(d))
  const t = d.api?.tokens
  const inp = num(t?.inputPer1MUsd), outp = num(t?.outputPer1MUsd)
  if (d.currency !== 'USD') return none('the pricing feed is not in USD')
  if (!t || inp === null || outp === null || inp <= 0 || outp <= 0) return none('the pricing feed has no api.tokens price')
  if (typeof t.onSale !== 'boolean') return none('the pricing feed does not say whether the API is on sale')
  const age = ageSec(readAtMs, now)
  if (age === null || age > STALE_SEC.zaydenPricing) return none(age === null ? 'no read time' : `last read is ${Math.round(age / 60)} min old`)
  const onSale = t.onSale === true && t.state !== 'soon'
  return {
    state: onSale ? 'ok' : 'soon',
    stateLabel: onSale ? 'On sale' : 'Soon, not on sale',
    source,
    readAt: iso(readAtMs),
    onSale,
    inputPer1MUsd: inp,
    outputPer1MUsd: outp,
    per: '1M tokens',
    text: `${usdPrice(inp)} in / ${usdPrice(outp)} out per 1M tokens`,
    later: typeof t.later === 'string' ? t.later : null,
    riseNoticeDays: num(t.riseNoticeDays),
    opensWhen: !onSale && typeof t.opensWhen === 'string' ? t.opensWhen : null,
  }
}
/** The same price as two figures (input, output) for consumers that list figures. */
function apiPriceFigures(a) {
  const one = (key, label, value) => ({ key, label, value, unit: 'usd', window: 'per 1M tokens', source: a.source, readAt: a.readAt, state: a.state, stateLabel: a.stateLabel, onSale: a.onSale, check: a.state === 'notread' ? `not read: ${a.reason}` : 'read from the Zayden pricing feed (api.tokens, USD)' })
  return [one('apiPriceIn', 'API price in', a.inputPer1MUsd), one('apiPriceOut', 'API price out', a.outputPer1MUsd)]
}

function rpc(raw, now) {
  const base = { id: 'gullyrpc', name: 'Railhaus', href: 'https://railhaus.xyz/', app: 'https://app.railhaus.xyz/', line: 'Nodes for every chain', mark: 'gullyrpc' }
  return hourlyProduct(base, raw.rpc, now, STALE_SEC.rpc, (d) => {
    const ok = { ok: d.available === true && num(d.now?.requests24h) !== null, detail: 'Railhaus metrics service answers available' }
    return {
      figures: [
        fig('requests24h', 'Requests', num(d.now?.requests24h), 'count', '24 h', SOURCES.rpc(), ok),
        fig('rps', 'Per second', num(d.now?.rps), 'rate', 'now', SOURCES.rpc(), ok),
        fig('success', 'Success', num(d.now?.successPct24h), 'pct', '24 h', SOURCES.rpc(), ok),
      ],
      series: (d.rps ?? []).map((x) => ({ t: new Date(x.t * 1000).toISOString(), v: x.v })),
      seriesLabel: 'Requests per second, last 30 min',
    }
  })
}

function swoop(raw, now) {
  const base = { id: 'swoop', name: 'Swoop', href: 'https://swoopads.xyz/', app: 'https://swoopads.xyz/', line: 'Ads that pay creators', mark: 'swoop' }
  return hourlyProduct(base, raw.swoop, now, Infinity, (d) => {
    const s = d.series ?? []
    // Hourly buckets start on the hour and the totals are rolling: buckets may hold less, never more.
    const c = { ok: sum(s.map((x) => x.completions)) <= (d.totals?.completions ?? -1) && sum(s.map((x) => x.paid)) <= (num(d.totals?.paid) ?? -1) + 0.005, detail: 'hourly buckets never exceed the 24 h totals' }
    return {
      figures: [
        fig('paid24h', 'Paid (USDC)', num(d.totals?.paid), 'usd', '24 h', SOURCES.swoop(), c),
        fig('completions24h', 'Completed', d.totals?.completions ?? null, 'count', '24 h', SOURCES.swoop(), c),
        fig('liveOffers', 'Live offers', d.liveOffers ?? null, 'count', 'now', SOURCES.swoop(), { ok: true, detail: 'count from the offers API' }),
      ],
      series: s.map((x) => ({ t: x.t, v: x.completions })),
      seriesLabel: 'Offers completed per hour, 24 h',
    }
  })
}

function gid(raw, now) {
  const base = { id: 'oriden' }
  return hourlyProduct(base, raw.gid, now, STALE_SEC.gid, (d) => ({
    figures: [
      fig('users', 'Accounts', d.totals?.users ?? null, 'count', 'all time', SOURCES.gid(), { ok: true, detail: 'count from the Oriden API (oriden.xyz)' }),
      // the 24 h figure is rolling and the hourly buckets start on the hour: the buckets may hold more (25 h), never far less
      fig('signins24h', 'Sign-ins', num(d.signins24h), 'count', '24 h', SOURCES.gid(), { ok: num(d.signins24h) !== null && sum((d.hourly ?? []).map((h) => h.n)) >= num(d.signins24h), detail: 'the hourly buckets (25 h) hold at least the rolling 24 h figure' }),
      fig('mau', 'Monthly active', num(d.mau), 'count', '30 d', SOURCES.gid(), { ok: num(d.mau) !== null, detail: 'count from the Oriden API' }),
    ],
    series: (d.dailySignins ?? []).map((x) => ({ t: x.day, v: x.n })),
    seriesLabel: 'Sign-ins per day, 30 d',
  }))
}

/** PeddleSwap and Peddles, from this server's venue ledger (server/stats.mjs, which has its own watchdog). */
function venue(raw, id, now) {
  const doc = raw.venues
  if (bad(doc) || !Array.isArray(doc?.venues)) return { id, state: 'error', error: why(doc), figures: [], series: [] }
  const v = doc.venues.find((x) => x.key === id)
  if (!v || v.state !== 'ok') return { id, state: 'error', error: v?.error ?? 'not in the venue ledger', figures: [], series: [] }
  const at = Date.parse(doc.generatedAt)
  const age = ageSec(at, now)
  const vol = v.series?.volume ?? [], tvl = v.series?.tvl ?? [], fees = v.series?.fees ?? []
  // DefiLlama puts the running day in the daily series before it is in the all-time total: compare finished UTC days only
  const today = Math.floor((Number.isFinite(at) ? at : now) / 86_400_000) * 86_400
  const finished = vol.filter((x) => x.t < today)
  const last30 = (xs) => xs.slice(-30)
  const src = (k) => v.sources?.[k]?.url || v.sources?.[k]?.name || 'gullylabs.xyz/api/stats'
  const tvlCheck = { ok: tvl.length > 0 && near(num(v.tvlUsd), num(tvl.at(-1)?.v), Math.max(1, Math.abs(num(v.tvlUsd) ?? 0) * 0.1)), detail: `value locked within 10 % of the series' last day (${src('tvl')})` }
  const v30 = vol.length >= 2 ? +sum(last30(vol).map((x) => x.v)).toFixed(2) : null
  const vCheck = { ok: v30 !== null && near(sum((v.daily ?? []).slice(-30).map((x) => x.v)), v30, 0.05), detail: '30 d volume = sum of the daily series' }
  const figures = [fig('volume30d', '30 d volume', v30, 'usd', '30 d', src('volume'), vCheck), fig('tvl', 'Value locked', num(v.tvlUsd), 'usd', 'now', src('tvl'), tvlCheck)]
  if (num(v.volumeAllUsd) !== null) figures.push(fig('volumeAll', 'All-time volume', num(v.volumeAllUsd), 'usd', v.volumeAllSince ? `since ${v.volumeAllSince.slice(0, 10)}${v.onchain?.live ? `, on ${v.onchain.chains.map((c) => c.name).join(', ')}` : ''}` : 'all time', src('volume'), { ok: num(v.volumeAllUsd) + 0.05 >= sum(finished.map((x) => x.v)), detail: 'all-time volume is at least the sum of the finished days (UTC)' }))
  if (fees.length) {
    const f30 = +sum(last30(fees).map((x) => x.v)).toFixed(2)
    figures.push(fig('fees30d', 'Fees', f30, 'usd', '30 d', src('fees'), { ok: num(v.feesAllUsd) === null || f30 <= num(v.feesAllUsd) + 0.05, detail: '30 d fees never exceed all-time fees' }))
  }
  const stale = age === null || age > 30 * 60
  return { id, state: stale ? 'stale' : 'ok', readAt: iso(at), ageSec: age, figures, series: last30(vol).map((x) => ({ t: new Date(x.t * 1000).toISOString().slice(0, 10), v: +(+x.v).toFixed(2) })), seriesLabel: 'Volume per day, USD, 30 d' }
}

/** Pure: the board document from one collect(). */
export function shapeDoc(raw, now = Date.now()) {
  const built = Object.fromEntries([routerhouse(raw, now), gullycore(raw, now), pay(raw, now), cairn(raw, now), rpc(raw, now), zayden(raw, now), swoop(raw, now), gid(raw, now), venue(raw, 'peddleswap', now), venue(raw, 'peddles', now)].map((x) => [x.id, x]))
  // Every product of the list, in its order; one without a feed carries its status and no figures (never zeros).
  const products = PRODUCTS.map((m) => {
    const b = built[m.id] ?? { state: m.status === 'live' || m.status === 'renaming' ? 'nofigures' : m.status, figures: [] }
    // A new host is linked once it answers 200; until then the old live host (fallback) or no link at all.
    const up = m.probe ? (raw.up?.[m.id] ?? (m.id === 'oriden' ? raw.oridenUp : false)) === true : true
    const href = up ? m.href : m.fallback ?? m.href
    const link = up || !!m.fallback
    const status = m.id === 'oriden' && up ? 'live' : m.status
    return { ...b, id: m.id, name: m.name, ...(m.was ? { was: m.was } : {}), line: m.line, href, link, status, group: m.group, home: m.home === true, ...(m.part ? { part: m.part } : {}), mark: m.mark, note: b.note }
  })
  const get = (id, key) => products.find((p) => p.id === id)?.figures.find((f) => f.key === key)
  const total = (label, window, parts) => {
    const shown = parts.map(([id, key]) => [id, get(id, key)]).filter(([, f]) => f && f.state === 'ok' && f.value !== null)
    const held = parts.filter(([id, key]) => !shown.some(([s]) => s === id) && get(id, key))
    return { label, window, usd: shown.length ? +sum(shown.map(([, f]) => f.value)).toFixed(2) : null, covers: shown.map(([id]) => id), notCounted: held.map(([id]) => id), parts: shown.map(([id, f]) => ({ id, usd: +f.value.toFixed(2), unpriced: f.unpriced ?? 0 })) }
  }
  const totals = [
    total('Volume', '24 h', [['routerhouse', 'volume24h'], ['gullycore', 'volume24h']]),
    total('Volume', '7 d', [['routerhouse', 'volume7d']]),
    total('Volume', '30 d', [['routerhouse', 'volume30d'], ['peddleswap', 'volume30d'], ['peddles', 'volume30d'], ['gullypay', 'volume30d']]),
    total('Value locked', 'now', [['gullycore', 'tvl'], ['peddleswap', 'tvl'], ['peddles', 'tvl']]),
    total('Fees', '30 d', [['peddles', 'fees30d'], ['routerhouse', 'fees30d'], ['gullycore', 'fees30d'], ['gullypay', 'fees30d']]),
  ]
  // Live events for toasts: real, on-chain, newest first. Token names: the listing's, else the chain's, else a short address.
  const sym = (c, side) => side?.symbol || raw.symbols?.[`${c}:${String(side?.token ?? '').toLowerCase()}`] || shortAddr(side?.token)
  const events = [
    ...(raw.rhFills?.fills ?? []).filter((f) => MAINNETS.has(f.chainId)).map((f) => ({ product: 'routerhouse', kind: 'swap', at: new Date(f.ts * 1000).toISOString(), chainId: f.chainId, chain: f.chain, text: `${sym(f.chainId, f.in)} to ${sym(f.chainId, f.out)} via ${f.venue}`, usd: num(f.usd), tx: f.tx })),
    ...(raw.core?.data?.items ?? []).filter((i) => MAINNETS.has(i.chainId)).flatMap((i) => (i.feed ?? []).map((e) => ({ product: 'gullycore', kind: e.kind, at: e.at, chainId: i.chainId, chain: CHAIN_NAMES[i.chainId], text: e.kind === 'trade' ? `${e.symbolIn} swapped` : e.kind, usd: num(e.usd), tx: e.txHash }))),
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, 20)
  const issues = []
  for (const p of products) {
    if (p.state === 'error' || p.state === 'stale') issues.push({ product: p.id, kind: p.state, detail: p.state === 'error' ? p.error : `data is ${Math.round((p.ageSec ?? 0) / 60)} min old` })
    for (const f of p.figures) if (f.state === 'held') issues.push({ product: p.id, kind: 'check', detail: `${f.label} (${f.window}) held back: ${f.check}` })
    if (p.apiPrice?.state === 'notread') issues.push({ product: p.id, kind: 'notread', detail: `API price not read (${p.apiPrice.reason}); the page says Not read, never a number` })
    if (p.id === 'cairn' && p.paused) issues.push({ product: 'cairn', kind: 'paused', detail: `no feed updated since ${p.lastUpdate}` })
  }
  const facts = factsOf(raw, PRODUCTS, (k) => SOURCES[k](), now)
  for (const [id, f] of Object.entries(facts)) if (f.soon === 'Not read') issues.push({ product: id, kind: 'notread', detail: 'its fact for the home page was not read; the card says Not read' })
  // A money figure says whether the feed it comes from leaves our own activity out; the home page shows only those that do.
  // Fees come from the fee indexer, a feed of its own: the product's word does not cover them.
  const own = ownLeftOut(raw)
  for (const p of products) for (const f of p.figures) if (f.unit === 'usd') f.ownOut = f.source === SOURCES.fees() ? raw.fees?.excludesOwn === true : own[p.id] === true
  return { generatedAt: new Date(now).toISOString(), products, totals, events, chainChecks: raw.rhChain ?? [], issues, feeDaily: feeDaily(raw), facts, ownLeftOut: own }
}

/** Pure: fees that arrived in each product's own Safe per PT day, 30 d, from the fee-inflow indexer (chain is the
    source), and the Safes it watches. A daily read that failed or is still catching up is days: null with the reason
    (the tile says so); never zeros in place of a read. */
export function feeDaily(raw) {
  const one = (id, d) => (bad(d) || d.connected !== true || d.complete !== true
    ? { id, days: null, why: bad(d) ? 'not read' : d.connected !== true ? 'not connected' : 'catching up' }
    : { id, days: (d.days ?? []).map((x) => ({ day: x.day, usd: num(x.usd) ?? 0, count: num(x.count) ?? 0 })), readAt: d.readAt ?? null })
  const w = bad(raw.feesSafes) ? null : raw.feesSafes.products ?? {}
  const safes = (feedId) => (w?.[feedId] ?? []).map((x) => ({ chain: x.chain, address: x.address }))
  return {
    source: SOURCES.feesDailyRh().split('?')[0],
    products: [
      { ...one('routerhouse', raw.feesDailyRh), safes: safes('routerhouse') },
      { ...one('gullycore', raw.feesDailyCore), safes: safes('gully-core') },
    ],
    safesRead: w !== null,
  }
}

/* ----------------------------------------------------------------------------------- chart ranges + events --- */

const HOUR = 3_600_000
const hourOf = (ms) => new Date(Math.floor(ms / HOUR) * HOUR).toISOString()

/** RouterHouse fills of the last 24 h per hour, only when the fill list is complete and adds up to the 24 h figure. */
export function rhHourly(raw, now) {
  const r = raw.rhVolume?.routed
  const fills = (raw.rhFills?.fills ?? []).filter((f) => MAINNETS.has(f.chainId))
  if (!r || bad(raw.rhFills)) return null
  const since = now - 24 * HOUR
  const day = fills.filter((f) => f.ts * 1000 >= since)
  const complete = fills.length > day.length || (raw.rhFills.fills ?? []).length < 50 // the list reaches back past 24 h
  const ok = complete && day.length === num(r.fills24h) && near(sum(day.map((f) => f.usd)), num(r.usd24h), 0.05)
  if (!ok) return null
  const m = new Map()
  for (let h = Math.floor(since / HOUR) * HOUR + HOUR; h <= now; h += HOUR) m.set(new Date(h).toISOString(), 0)
  for (const f of day) {
    const k = hourOf(f.ts * 1000)
    if (m.has(k)) m.set(k, +(m.get(k) + (num(f.usd) ?? 0)).toFixed(2))
  }
  return [...m.entries()].map(([t, v]) => ({ t, v }))
}

const R = (pts, o) => ({ '24h': range(pts.h24 ?? [], { ...o, ...o.h24, window: '24h' }), '7d': range(pts.d7 ?? [], { ...o, ...o.d7, window: '7d' }), '30d': range(pts.d30 ?? [], { ...o, ...o.d30, window: '30d' }) })
const firstOf = (rs, order) => order.find((k) => rs[k]) ?? null

/** Adds `ranges` (24 h / 7 d / 30 d chart data, real points only) and `extra` charts to the products of a board
    document, recording what the feeds published in `store` so the longer windows fill up from real reads. */
export function withRanges(doc, raw, store, now = Date.parse(doc.generatedAt)) {
  const P = (id) => doc.products.find((p) => p.id === id)
  const RR = (pts, o) => R(pts, { ...o, now })
  const since = now - 31 * 86_400_000
  const keep = (key, pts) => (store.put(key, pts), store.get(key, since))
  const q15 = new Date(Math.floor(now / 900_000) * 900_000).toISOString()
  const snap = (id, key) => {
    const f = P(id)?.figures?.find((x) => x.key === key)
    return f && f.state === 'ok' && f.value !== null ? keep(`${id}:${key}`, [{ t: q15, v: f.value }]) : store.get(`${id}:${key}`, since)
  }
  const set = (id, ranges, order, extra) => {
    const p = P(id)
    if (!p) return
    p.ranges = ranges
    p.defaultRange = firstOf(ranges, order)
    if (extra?.length) p.extra = extra
  }
  const tvlExtra = (id, source) => {
    const pts = snap(id, 'tvl')
    const rs = RR({ h24: pts, d7: pts, d30: pts }, { unit: 'usd', label: 'Value locked, USD', step: '15m', source, recorded: true })
    return firstOf(rs, ['24h', '7d', '30d']) ? [{ key: 'tvl', label: 'Value locked', ranges: rs }] : []
  }

  // RouterHouse: hourly from the reconciled fill list (24 h), daily from the listing (7 d, 30 d).
  {
    const p = P('routerhouse')
    if (p && p.state !== 'error') {
      const hourly = rhHourly(raw, now)
      const h = keep('routerhouse:volumeHour', hourly ?? [])
      const daily = (p.series ?? []).filter((x) => x.t)
      set('routerhouse', RR({ h24: h, d7: daily, d30: daily }, { unit: 'usd', source: SOURCES.rhAll(), h24: { label: 'Volume per hour, USD', step: 'hour', source: SOURCES.rhFills() }, d7: { label: 'Volume per day, USD', step: 'day' }, d30: { label: 'Volume per day, USD', step: 'day' } }), ['24h', '7d', '30d'])
    }
  }
  // Hourly feeds (Gully Core volume, Zayden answers, Swoop completions): 24 h from the feed, 7 d hourly and 30 d daily
  // from what this server recorded of the same feed.
  const hourlyFeed = (id, key, [perHour, perDay], unit, source, extra) => {
    const p = P(id)
    if (!p || p.state === 'error') return
    const h = keep(`${id}:${key}`, p.series ?? [])
    set(id, RR({ h24: h, d7: h, d30: dailySum(h) }, { unit, source, h24: { label: perHour, step: 'hour' }, d7: { label: perHour, step: 'hour', recorded: true }, d30: { label: perDay, step: 'day', recorded: true } }), ['24h', '7d', '30d'], extra)
  }
  hourlyFeed('gullycore', 'volumeHour', ['Volume per hour, USD', 'Volume per day, USD'], 'usd', SOURCES.core(), P('gullycore') ? tvlExtra('gullycore', SOURCES.core()) : [])
  hourlyFeed('zayden', 'answersHour', ['Questions per hour', 'Questions per day'], 'count', SOURCES.zayden())
  hourlyFeed('swoop', 'completionsHour', ['Offers completed per hour', 'Offers completed per day'], 'count', SOURCES.swoop())

  // PeddleSwap and Peddles: daily volume from the venue ledger (7 d, 30 d), value locked recorded.
  for (const id of ['peddleswap', 'peddles']) {
    const p = P(id)
    if (!p || p.state === 'error') continue
    const daily = p.series ?? []
    const src = p.figures.find((f) => f.key === 'volume30d')?.source
    set(id, RR({ d7: daily, d30: daily }, { unit: 'usd', label: 'Volume per day, USD', step: 'day', source: src }), ['30d', '7d'], tvlExtra(id, p.figures.find((f) => f.key === 'tvl')?.source))
  }
  // Tendra (Gully Pay API): payment volume per day. While the 30 d total is held, the chart says so instead of drawing.
  {
    const p = P('gullypay')
    if (p && p.state !== 'error') {
      const daily = p.series ?? []
      const held = p.figures.find((f) => f.key === 'volume30d')?.state === 'held'
      const rs = RR({ d7: daily, d30: daily }, { unit: 'usd', label: 'Payment volume per day, USD', step: 'day', source: SOURCES.pay() })
      for (const k of Object.keys(rs)) if (rs[k] && held) rs[k] = { ...rs[k], held: true, points: [], check: p.figures.find((f) => f.key === 'volume30d')?.check }
      set('gullypay', rs, ['30d', '7d'])
    }
  }
  // Oriden: sign-ins per hour (24 h) and per day (7 d, 30 d); new accounts per day as an extra chart.
  {
    const p = P('oriden'), g = raw.gid
    if (p && p.state !== 'error' && !bad(g)) {
      const h = keep('oriden:signinsHour', (g.hourly ?? []).map((x) => ({ t: x.hour ?? x.t, v: num(x.n) ?? 0 })))
      const daily = (g.dailySignins ?? []).map((x) => ({ t: x.day, v: num(x.n) ?? 0 }))
      const newUsers = (g.dailyNewUsers ?? []).map((x) => ({ t: x.day, v: num(x.n) ?? 0 }))
      const nu = RR({ d7: newUsers, d30: newUsers }, { unit: 'count', label: 'New accounts per day', step: 'day', source: SOURCES.gid() })
      set('oriden', RR({ h24: h, d7: daily, d30: daily }, { unit: 'count', source: SOURCES.gid(), h24: { label: 'Sign-ins per hour', step: 'hour' }, d7: { label: 'Sign-ins per day', step: 'day' }, d30: { label: 'Sign-ins per day', step: 'day' } }), ['24h', '7d', '30d'], firstOf(nu, ['30d']) ? [{ key: 'newUsers', label: 'New accounts', ranges: nu }] : [])
    }
  }
  // Railhaus (Railhaus metrics): requests per second, 5 min averages recorded from the feed's 30 min window.
  {
    const p = P('gullyrpc')
    if (p && p.state !== 'error') {
      const five = keep('gullyrpc:rps5m', bucketAvg(p.series ?? [], 300_000))
      set('gullyrpc', RR({ h24: five, d7: bucketAvg(five, HOUR), d30: bucketAvg(five, 6 * HOUR) }, { unit: 'rate', source: SOURCES.rpc(), recorded: true, h24: { label: 'Requests per second, 5 min average', step: '5m' }, d7: { label: 'Requests per second, hourly average', step: 'hour' }, d30: { label: 'Requests per second, 6 h average', step: '6h' } }), ['24h', '7d', '30d'])
    }
  }
  // Cairn: feed updates on chain (sum of each feed's latest round id), recorded every 15 min: a flat line while paused.
  {
    const p = P('cairn')
    if (p && p.state !== 'error') {
      const pts = snap('cairn', 'rounds')
      set('cairn', RR({ h24: pts, d7: pts, d30: pts }, { unit: 'count', label: 'Feed updates on chain, all time', step: '15m', source: SOURCES.cairn(), recorded: true }), ['24h', '7d', '30d'])
      if (!p.defaultRange) delete p.ranges
    }
  }
  store.save()
  return doc
}

/** Live events the feeds do not list one by one: a rise in Oriden accounts or Swoop completed offers between two reads. */
const DERIVED = []
export function derivedEvents(prev, doc, now = Date.parse(doc.generatedAt)) {
  if (!prev) return []
  const fig = (d, id, key) => d.products.find((p) => p.id === id)?.figures?.find((f) => f.key === key && f.state === 'ok')?.value ?? null
  const out = []
  const a0 = fig(prev, 'oriden', 'users'), a1 = fig(doc, 'oriden', 'users')
  if (a0 !== null && a1 !== null && a1 > a0) out.push({ product: 'oriden', kind: 'account', at: new Date(now).toISOString(), text: `${a1 - a0} new Oriden account${a1 - a0 === 1 ? '' : 's'}`, usd: null, count: a1 - a0 })
  const c0 = fig(prev, 'swoop', 'completions24h'), c1 = fig(doc, 'swoop', 'completions24h')
  const p0 = fig(prev, 'swoop', 'paid24h'), p1 = fig(doc, 'swoop', 'paid24h')
  if (c0 !== null && c1 !== null && c1 > c0) out.push({ product: 'swoop', kind: 'offer', at: new Date(now).toISOString(), text: `${c1 - c0} offer${c1 - c0 === 1 ? '' : 's'} completed on Swoop Ads`, usd: p0 !== null && p1 !== null && p1 > p0 ? +(p1 - p0).toFixed(2) : null, count: c1 - c0 })
  return out
}
function mergeDerived(doc, ev, now) {
  DERIVED.unshift(...ev)
  const cut = now - 24 * HOUR
  while (DERIVED.length && (DERIVED.length > 20 || Date.parse(DERIVED.at(-1).at) < cut)) DERIVED.pop()
  if (DERIVED.length) doc.events = [...doc.events, ...DERIVED].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, 24)
  return doc
}

/* -------------------------------------------------------------------------------------------- serving --- */

/** The money rule (facts.mjs) for this read: doc.money says which products may show money on the home page, doc.homeTiles
    are the money tiles over those products only (empty while none passes). A failure here shows no money at all. */
export function homeMoney(doc, raw, history, now) {
  doc.money = {}
  doc.homeTiles = {}
  try {
    doc.money = moneyRule(doc, raw, history, now)
    history.save()
    const may = (id) => doc.money[id] === true
    if (Object.values(doc.money).some(Boolean)) {
      doc.facts = withMoney(doc.facts, doc, doc.money)
      const totals = doc.totals.map((t) => {
        const parts = t.parts.filter((x) => may(x.id))
        return { ...t, parts, covers: parts.map((x) => x.id), usd: parts.length ? +sum(parts.map((x) => x.usd)).toFixed(2) : null }
      })
      const t = statTiles({ ...doc, totals }, now)
      doc.homeTiles = { volume: t.volume, locked: t.locked, fees: t.fees }
    }
  } catch {}
  return doc
}

let cache = null // { at, doc }
let store = null // labs-history store (DATA_DIR/labs-history.json), opened on the first read
let inflight = null
/** Tests: serve a fixed document. */
export function setLabsStatsForTest(doc) {
  cache = { at: Date.now(), doc }
}

export async function labsStats({ fresh = false, now = Date.now() } = {}) {
  if (!fresh && cache && now - cache.at < TTL) return cache.doc
  if (!inflight)
    inflight = collect()
      .then((raw) => {
        const t = Date.now()
        const doc = shapeDoc(raw, t)
        try {
          withRanges(doc, raw, (store ||= historyStore()), t)
        } catch {}
        mergeDerived(doc, derivedEvents(cache?.doc, doc, t), t)
        homeMoney(doc, raw, (store ||= historyStore()), t)
        try {
          doc.tiles = statTiles(doc)
        } catch {}
        cache = { at: Date.now(), doc }
        return doc
      })
      .finally(() => (inflight = null))
  if (cache && !fresh) return cache.doc // serve the last good document while one read refreshes
  return inflight
}

/** The board as it is now, or null before the first read. Never waits: the read it starts is there for the next call. */
export function labsStatsNow() {
  labsStats().catch(() => undefined)
  return cache?.doc ?? null
}

/** The project tape (tape.mjs) from the board as it is now. Never waits: an old board starts a read for the next call. */
export function labsTape() {
  return tapeDoc(labsStatsNow(), PRODUCTS)
}

export async function handleLabsStats(req, res, url, send) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, JSON.stringify({ error: 'GET only' }), { 'Content-Type': 'application/json', Allow: 'GET' })
  if (url?.searchParams?.get('view') === 'tape') {
    const tape = labsTape()
    return send(res, 200, req.method === 'HEAD' ? '' : JSON.stringify(tape), { 'Content-Type': 'application/json', 'Cache-Control': tape.readAt ? 'public, max-age=15' : 'no-store', 'Access-Control-Allow-Origin': '*' })
  }
  let body
  let code = 200
  try {
    const d = await labsStats()
    body = JSON.stringify(url?.searchParams?.get('view') === 'home' ? homeView(d, PRODUCTS, slim(d)) : d)
  } catch (e) {
    code = 503
    body = JSON.stringify({ error: 'stats unavailable', detail: String(e?.message ?? e).slice(0, 120) })
  }
  // send() writes the headers and ends with a string body (server.mjs): called once, outside the try.
  send(res, code, req.method === 'HEAD' ? '' : body, { 'Content-Type': 'application/json', 'Cache-Control': code === 200 ? 'public, max-age=30' : 'no-store', 'Access-Control-Allow-Origin': '*' })
}

/* ------------------------------------------------------------------------------------------- watchdog --- */

let lastCheck = null // { at, issues }
/** One pass over the board. Sends nothing: the admin Health card shows the verdict, and what lasts an hour is part of the
    one figures line in the owner's daily summary (owner-line.mjs). */
export async function labsWatchdogTick({ now = Date.now(), doc } = {}) {
  const d = doc ?? (await labsStats({ fresh: true }))
  lastCheck = { at: new Date(now).toISOString(), issues: d.issues }
  reportFigures('board', d.issues.map((i) => META[i.product]?.name ?? i.product), now)
  return { issues: d.issues }
}

/** For the admin Health card: the latest verdict, or { at: null } before the first pass. */
export const labsWatchdogHealth = () => lastCheck ?? { at: null, issues: [] }

let timer = null
export function startLabsStatsWatchdog(everyMs = 15 * 60_000) {
  if (timer) return
  timer = setInterval(() => labsWatchdogTick().catch(() => undefined), everyMs)
  timer.unref?.()
}

// CLI: `node server/labs-stats.mjs` prints one live document; `--check` exits 1 when any figure is held or any
// source is stale/unreadable (the blocking live check for a release).
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())) {
  const doc = shapeDoc(await collect())
  console.log(JSON.stringify(doc, null, 2))
  if (process.argv.includes('--check') && doc.issues.length) {
    console.error(`labs-stats: ${doc.issues.length} issue(s)\n` + doc.issues.map((i) => `  ${i.product} ${i.kind}: ${i.detail}`).join('\n'))
    process.exit(1)
  }
}

// GET /api/labs/stats: one read-only board of every Gully Labs product's own public figures, for the corporate page
// (design/gullylabs-corporate-2026-12-18 in gully-protocol; owner 2026-12-18: "I just want stats on all our projects:
// TVL, volume, fees").
//
// Rules (CLAUDE.md "chain is the source of truth", "every word true"):
//   - every figure names its source, its window ("24 h", "30 d", "since <date>") and the check it passed;
//   - a figure is shown only when its reconciliation check passes; a failed check holds the figure back
//     (state 'held', with the reason), it never shows a number nobody can stand behind;
//   - a source that cannot be read is 'error' and one that answers with old data is 'stale' (with its age): neither is
//     ever shown as zero, and both raise an admin alert (watchdog below);
//   - a product with nothing measurable yet is 'soon': the page says Soon, never 0;
//   - testnet figures never enter a money total; money is USD only, a token without a price is never valued.
//
// Sources (all public, no key; read server-side because most send no CORS header for gullylabs.xyz):
//   RouterHouse  app.routerhouse.xyz/api/listing/v1/{volume,stats,stats/fills,stats/fees,status}: fills of the
//                RouterHouse routers read from chain events by routerhouse-listing; a sample of fills is checked
//                against the chain itself (eth_getTransactionReceipt through Gully RPC, keyless `gullychain` project).
//   Gully Core   api.gullycore.xyz/v1/overview: per chain indexer (pools, volume, value locked, fees paid, feed).
//   Gully Pay    gullypay.xyz/api/public/stats (30 d payments, merchants, chain mix).
//   Cairn        cairnfeeds.xyz/api/feeds (feeds on Kinetiq Elysium 99901, read from chain by the Cairn site).
//   Zayden       api.gullyai.xyz/v1/stats (requests per hour, 24 h).
//   Gully RPC    app.gullyrpc.xyz/api/public/stats (requests 24 h, success %, requests/s).
//   Swoop        offers.kre8.fun/v1/stats (offer completions and USDC paid, 24 h).
//   Oriden       (ex Gully ID) gullyid.xyz/v1/stats/public (accounts, sign-ins). A product with `probe` (Oriden, Tendra,
//                Morion Safe) is linked at its new host only once that answers 200; until then at `fallback` or not at all.
//   Token names  a fill the listing names no symbol for is named from chain: ERC-20 symbol() through Gully RPC, cached;
//                never "a token" (owner 2026-12-18).
//   PeddleSwap, Peddles: this server's own venue ledger (server/stats.mjs readStats: their APIs, on chain, DefiLlama).
//   Products with no public figures yet are listed with their status, never with zeros.

import fs from 'node:fs'
import { notifyAdminAlert } from './intake-notify.mjs'
import { readStats } from './stats.mjs'
import { tendraBoardProducts } from './tendra-brand.mjs'

/** The product list (one source for the page and this board): server/data/labs-products.json. */
export const PRODUCTS = tendraBoardProducts(JSON.parse(fs.readFileSync(new URL('./data/labs-products.json', import.meta.url), 'utf8')).products)
const META = Object.fromEntries(PRODUCTS.map((p) => [p.id, p]))

const env = (k, d) => String(process.env[k] ?? d).replace(/\/+$/, '')
const RH = () => env('RH_LISTING_URL', 'https://app.routerhouse.xyz/api/listing')
export const SOURCES = {
  rhVolume: () => `${RH()}/v1/volume`,
  rhAll: () => `${RH()}/v1/stats?period=365d`,
  rh30: () => `${RH()}/v1/stats?period=30d`,
  rhFills: () => `${RH()}/v1/stats/fills?limit=20`,
  rhFees: () => `${RH()}/v1/stats/fees?period=30d`,
  rhStatus: () => `${RH()}/v1/status`,
  core: () => `${env('GULLY_CORE_API', 'https://api.gullycore.xyz')}/v1/overview`,
  pay: () => `${env('GULLYPAY_URL', 'https://gullypay.xyz')}/api/public/stats`,
  cairn: () => `${env('CAIRN_URL', 'https://cairnfeeds.xyz')}/api/feeds`,
  zayden: () => `${env('GULLY_AI_API', 'https://api.gullyai.xyz')}/v1/stats`,
  rpc: () => `${env('GULLYRPC_APP_URL', 'https://app.gullyrpc.xyz')}/api/public/stats`,
  swoop: () => `${env('GULLY_OFFERWALL_URL', 'https://offers.kre8.fun')}/v1/stats`,
  gid: () => `${env('GULLY_ID_URL', 'https://gullyid.xyz')}/v1/stats/public`,
}
const RPC = (chainId) => `${env('GULLY_RPC_URL', 'https://rpc.gullyrpc.xyz/gullychain/evm')}/${chainId}`

/** Mainnets only: a testnet figure never enters a money total. */
export const MAINNETS = new Set([1, 56, 4663, 6714, 8453, 42161, 99901])
const CHAIN_NAMES = { 56: 'BNB Chain', 4663: 'Robinhood Chain', 6714: 'Anubis', 8453: 'Base', 99901: 'Kinetiq Elysium', 485590: 'Gully Chain testnet' }

// How old a source's own timestamp may be before its figures are called stale.
export const STALE_SEC = { routerhouse: 15 * 60, gullycore: 30 * 60, pay: 30 * 60, cairnRead: 30 * 60, zayden: 30 * 60, rpc: 15 * 60, gid: 30 * 60 }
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

/** ERC-20 symbol() from chain (string or bytes32 return), through Gully RPC. */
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
        out[k] = await get(SOURCES[k]())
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

function routerhouse(raw, now) {
  const p = { id: 'routerhouse', name: 'RouterHouse', href: 'https://routerhouse.xyz/', app: 'https://app.routerhouse.xyz/', line: 'Swaps across venues', mark: 'routerhouse' }
  const v = raw.rhVolume, all = raw.rhAll, m30 = raw.rh30, st = raw.rhStatus
  if (bad(v) || bad(all) || bad(st)) return { ...p, state: 'error', error: [v, all, st].filter(bad).map(why).join('; '), figures: [] }
  const r = v.routed ?? {}
  const heads = (st.chains ?? []).map((c) => Date.parse(c.at))
  const oldest = heads.length ? Math.min(...heads) : null
  const age = ageSec(oldest, now)
  const stale = age === null || age > STALE_SEC.routerhouse || (st.chains ?? []).some((c) => c.error)
  const byChain = Object.entries(r.byChain ?? {}).map(([id, x]) => ({ chainId: Number(id), name: CHAIN_NAMES[id] ?? id, usd: num(x.usd), fills: num(x.fills) }))
  const c24 = { ok: near(num(r.users24h?.usd), sum(byChain.map((x) => x.usd))) && near(num(r.usd24h), num(r.users24h?.usd) + (num(r.own24h?.usd) ?? 0)), detail: 'users 24 h = sum of chains; total = users + own test swaps' }
  const userAll = num(all.totals?.usd) !== null && num(all.test?.usd) !== null ? +(all.totals.usd - all.test.usd).toFixed(2) : null
  const cAll = { ok: near(sum((all.series ?? []).map((d) => d.usd)), num(all.totals?.usd), 0.05) && near(sum((all.series ?? []).map((d) => d.testUsd)), num(all.test?.usd), 0.05), detail: 'all-time total = sum of daily series; test swaps taken out' }
  const firstDay = (all.series ?? []).find((d) => (d.usd ?? 0) > 0)?.day ?? null
  const user30 = !bad(m30) && num(m30.totals?.usd) !== null ? +(m30.totals.usd - (num(m30.test?.usd) ?? 0)).toFixed(2) : null
  const c30 = { ok: !bad(m30) && near(sum((m30.series ?? []).map((d) => d.usd)), num(m30.totals?.usd), 0.05), detail: '30 d total = sum of daily series; test swaps taken out' }
  const chain = raw.rhChain ?? []
  const cChain = { ok: chain.length > 0 && chain.every((x) => x.found && x.ok), detail: `newest ${chain.length} fills found on chain, status success (Gully RPC receipts)` }
  const fees = raw.rhFees
  const feesFig = bad(fees) || !fees.totals
    ? { key: 'fees30d', label: 'Fees', value: null, unit: 'usd', window: '30 d', source: SOURCES.rhFees(), state: 'soon', check: `fee read not published yet (${why(fees) || 'no totals'})` }
    : fig('fees30d', 'Router fees', num(fees.totals?.usd), 'usd', '30 d', SOURCES.rhFees(), { ok: true, detail: 'read from chain by the listing service' })
  const figures = [
    fig('volume24h', '24 h volume', num(r.users24h?.usd), 'usd', '24 h', SOURCES.rhVolume(), { ok: c24.ok && cChain.ok, detail: `${c24.detail}; ${cChain.detail}` }),
    fig('volume30d', '30 d volume', user30, 'usd', '30 d', SOURCES.rh30(), c30),
    fig('volumeAll', 'All-time volume', userAll, 'usd', firstDay ? `since ${firstDay}` : 'all time', SOURCES.rhAll(), cAll),
    fig('swaps24h', 'Swaps', num(r.users24h?.fills), 'count', '24 h', SOURCES.rhVolume(), c24),
    fig('chains', 'Chains', byChain.filter((x) => (x.fills ?? 0) > 0).length, 'count', '24 h', SOURCES.rhVolume(), c24),
    feesFig,
  ]
  const series = (all.series ?? []).slice(-30).map((d) => ({ t: d.day, v: +((d.usd ?? 0) - (d.testUsd ?? 0)).toFixed(2) }))
  return { ...p, state: stale ? 'stale' : 'ok', readAt: iso(oldest), ageSec: age, figures, byChain, series, seriesLabel: 'Volume per day, USD, 30 d (test swaps out)' }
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
    fig('tvl', 'Value locked', tvl.some((x) => x !== null) ? +sum(tvl).toFixed(2) : 0, 'usd', 'now', SOURCES.core(), { ok: indexed.ok, detail: `${indexed.detail}; ${unpricedTvl} unpriced tokens not valued` }),
    fig('volume24h', '24 h volume', +sum(vol).toFixed(2), 'usd', '24 h', SOURCES.core(), cVol),
    fig('swaps24h', 'Swaps', swaps, 'count', '24 h', SOURCES.core(), cVol),
    fig('pools', 'Pools', sum(items.map((i) => i.pools?.total)), 'count', 'now', SOURCES.core(), indexed),
    fig('feesPaid', 'Fees paid', +sum(feesPaid).toFixed(2), 'usd', 'all time', SOURCES.core(), indexed),
  ]
  const byChain = items.map((i) => ({ chainId: i.chainId, name: CHAIN_NAMES[i.chainId] ?? String(i.chainId), usd: num(i.valueLocked?.usd), pools: i.pools?.total ?? 0 }))
  const hours = new Map()
  for (const i of items) for (const h of i.volume?.hourly ?? []) hours.set(h.t, (hours.get(h.t) ?? 0) + (num(h.usd) ?? 0))
  const series = [...hours.entries()].sort((a, b) => a[0] - b[0]).map(([t, v]) => ({ t: new Date(t * 1000).toISOString(), v: +v.toFixed(2) }))
  return { ...p, state: stale ? 'stale' : 'ok', readAt: iso(oldest), ageSec: age, figures, byChain, series, seriesLabel: 'Volume per hour, USD, 24 h (mainnets)' }
}

function pay(raw, now) {
  const p = { id: 'gullypay', name: 'Gully Pay', href: 'https://gullypay.xyz/', app: 'https://gullypay.xyz/', line: 'Payments for every app', mark: 'gullypay' }
  const d = raw.pay
  if (bad(d) || !d.totals) return { ...p, state: 'error', error: why(d), figures: [], series: [] }
  const at = Date.parse(d.generatedAt)
  const age = ageSec(at, now)
  const dailySum = sum((d.daily ?? []).map((x) => x.volumeCents))
  const testnetPayments = sum((d.chainMix ?? []).filter((c) => /test|sepolia/i.test(c.network)).map((c) => c.payments))
  const cVol = { ok: dailySum === d.totals.volumeCents && testnetPayments === 0, detail: `30 d total (${d.totals.volumeCents} c) = sum of daily (${dailySum} c); no testnet payments in it (${testnetPayments} found)` }
  const figures = [
    fig('volume30d', '30 d volume', +(d.totals.volumeCents / 100).toFixed(2), 'usd', '30 d', SOURCES.pay(), cVol),
    fig('payments30d', 'Payments', d.totals.payments, 'count', '30 d', SOURCES.pay(), cVol),
    fig('merchants', 'Merchants', d.totals.merchants, 'count', 'all time', SOURCES.pay(), { ok: true, detail: 'count from the Gully Pay API' }),
    { key: 'fees30d', label: 'Fees', value: null, unit: 'usd', window: '30 d', source: SOURCES.pay(), state: 'soon', check: 'not published by Gully Pay yet' },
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
    fig('fresh', 'Up to date', fresh.length, 'count', 'now', SOURCES.cairn(), cStale),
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

function rpc(raw, now) {
  const base = { id: 'gullyrpc', name: 'Gully RPC', href: 'https://gullyrpc.xyz/', app: 'https://app.gullyrpc.xyz/', line: 'Nodes for every chain', mark: 'gullyrpc' }
  return hourlyProduct(base, raw.rpc, now, STALE_SEC.rpc, (d) => {
    const ok = { ok: d.available === true && num(d.now?.requests24h) !== null, detail: 'Gully RPC metrics service answers available' }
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
      fig('users', 'Accounts', d.totals?.users ?? null, 'count', 'all time', SOURCES.gid(), { ok: true, detail: 'count from the Oriden API (gullyid.xyz until oriden.xyz opens)' }),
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
  const last30 = (xs) => xs.slice(-30)
  const src = (k) => v.sources?.[k]?.url || v.sources?.[k]?.name || 'gullylabs.xyz/api/stats'
  const tvlCheck = { ok: tvl.length > 0 && near(num(v.tvlUsd), num(tvl.at(-1)?.v), Math.max(1, Math.abs(num(v.tvlUsd) ?? 0) * 0.1)), detail: `value locked within 10 % of the series' last day (${src('tvl')})` }
  const v30 = vol.length >= 2 ? +sum(last30(vol).map((x) => x.v)).toFixed(2) : null
  const vCheck = { ok: v30 !== null && near(sum((v.daily ?? []).slice(-30).map((x) => x.v)), v30, 0.05), detail: '30 d volume = sum of the daily series' }
  const figures = [fig('volume30d', '30 d volume', v30, 'usd', '30 d', src('volume'), vCheck), fig('tvl', 'Value locked', num(v.tvlUsd), 'usd', 'now', src('tvl'), tvlCheck)]
  if (num(v.volumeAllUsd) !== null) figures.push(fig('volumeAll', 'All-time volume', num(v.volumeAllUsd), 'usd', v.volumeAllSince ? `since ${v.volumeAllSince.slice(0, 10)}` : 'all time', src('volume'), { ok: num(v.volumeAllUsd) + 0.05 >= sum(vol.map((x) => x.v)), detail: 'all-time volume is at least the sum of the daily series' }))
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
    return { ...b, id: m.id, name: m.name, ...(m.was ? { was: m.was } : {}), line: m.line, href, link, status, group: m.group, mark: m.mark, note: b.note }
  })
  const get = (id, key) => products.find((p) => p.id === id)?.figures.find((f) => f.key === key)
  const total = (label, window, parts) => {
    const shown = parts.map(([id, key]) => [id, get(id, key)]).filter(([, f]) => f && f.state === 'ok' && f.value !== null)
    const held = parts.filter(([id, key]) => !shown.some(([s]) => s === id) && get(id, key))
    return { label, window, usd: shown.length ? +sum(shown.map(([, f]) => f.value)).toFixed(2) : null, covers: shown.map(([id]) => id), notCounted: held.map(([id]) => id) }
  }
  const totals = [
    total('Volume', '24 h', [['routerhouse', 'volume24h'], ['gullycore', 'volume24h']]),
    total('Volume', '30 d', [['routerhouse', 'volume30d'], ['peddleswap', 'volume30d'], ['peddles', 'volume30d'], ['gullypay', 'volume30d']]),
    total('Value locked', 'now', [['gullycore', 'tvl'], ['peddleswap', 'tvl'], ['peddles', 'tvl']]),
    total('Fees', '30 d', [['peddles', 'fees30d'], ['routerhouse', 'fees30d'], ['gullypay', 'fees30d']]),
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
    if (p.id === 'cairn' && p.paused) issues.push({ product: 'cairn', kind: 'paused', detail: `no feed updated since ${p.lastUpdate}` })
  }
  return { generatedAt: new Date(now).toISOString(), products, totals, events, chainChecks: raw.rhChain ?? [], issues }
}

/* -------------------------------------------------------------------------------------------- serving --- */

let cache = null // { at, doc }
let inflight = null
/** Tests: serve a fixed document. */
export function setLabsStatsForTest(doc) {
  cache = { at: Date.now(), doc }
}

export async function labsStats({ fresh = false, now = Date.now() } = {}) {
  if (!fresh && cache && now - cache.at < TTL) return cache.doc
  if (!inflight) inflight = collect().then((raw) => ((cache = { at: Date.now(), doc: shapeDoc(raw) }), cache.doc)).finally(() => (inflight = null))
  if (cache && !fresh) return cache.doc // serve the last good document while one read refreshes
  return inflight
}

export async function handleLabsStats(req, res, url, send) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, JSON.stringify({ error: 'GET only' }), { 'Content-Type': 'application/json', Allow: 'GET' })
  let body
  let code = 200
  try {
    body = JSON.stringify(await labsStats())
  } catch (e) {
    code = 503
    body = JSON.stringify({ error: 'stats unavailable', detail: String(e?.message ?? e).slice(0, 120) })
  }
  // send() writes the headers and ends with a string body (server.mjs): called once, outside the try.
  send(res, code, req.method === 'HEAD' ? '' : body, { 'Content-Type': 'application/json', 'Cache-Control': code === 200 ? 'public, max-age=30' : 'no-store', 'Access-Control-Allow-Origin': '*' })
}

/* ------------------------------------------------------------------------------------------- watchdog --- */

const alerted = new Map() // product -> { day, sig }
export async function labsWatchdogTick({ now = Date.now(), doc, notify = notifyAdminAlert } = {}) {
  const d = doc ?? (await labsStats({ fresh: true }))
  const day = new Date(now).toISOString().slice(0, 10)
  const sent = []
  for (const product of [...new Set(d.issues.map((i) => i.product))]) {
    const mine = d.issues.filter((i) => i.product === product)
    const sig = mine.map((i) => `${i.kind}: ${i.detail}`).join(' | ')
    const prev = alerted.get(product)
    if (prev && prev.day === day && prev.sig === sig) continue
    const r = await notify({ emoji: '📉', title: `Gully Labs stats board: ${product}`, fields: [['Problem', sig], ['Effect', 'the figure is held back or marked stale on gullylabs.xyz, never shown as zero']], adminUrl: 'https://admin.gullylabs.xyz/#health' })
    if (r?.sent) {
      alerted.set(product, { day, sig })
      sent.push(product)
    }
  }
  return { issues: d.issues, sent }
}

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

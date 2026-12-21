// Payout assets and their prices (owner "2 yes", 2026-12-21). A payout line owes dollars; when it is paid in something
// other than USDC, the amount sent is the dollars divided by a price read live on Base, and the line keeps that price,
// its source and its time. No price, or a price that is stale, off-feed or read while the Base sequencer is down or just
// back = the line waits. A price is never guessed, cached past its feed's age limit or taken from an off-chain API.
//
//   USDC        1 USDC per $1 owed (the dollar coin itself; the ledger reconciles it to the cent).
//   ETH, WETH   Chainlink ETH / USD on Base.     cbBTC  Chainlink cbBTC / USD.     EURC  Chainlink EURC / USD.
// The list, addresses and feeds live in team/data/pay-assets.json (each read on Base when it was added).
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { BASE_CHAIN_ID, onBase, rpc } from './chain.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const file = [path.join(here, '../data/pay-assets.json'), path.join(here, 'data/pay-assets.json')].find((p) => fs.existsSync(p))
export const ASSETS_FILE = JSON.parse(fs.readFileSync(file, 'utf8'))
if (ASSETS_FILE.chainId !== BASE_CHAIN_ID) throw new Error('pay-assets.json is not for Base')
export const ASSETS = ASSETS_FILE.assets
const lc = (a) => String(a ?? '').toLowerCase()
export const assetByKey = (k) => ASSETS.find((a) => a.key === k) ?? null
/** The asset for a pay plan's currency: USDC, native = ETH, token = the listed token at that address (or null). */
export function assetForPlan(plan) {
  if (!plan || plan.currency === 'USDC' || !plan.currency) return assetByKey('USDC')
  if (plan.currency === 'native') return assetByKey('ETH')
  return ASSETS.find((a) => a.address && lc(a.address) === lc(plan.tokenAddress)) ?? null
}
export const listedTokens = () => ASSETS.filter((a) => a.address && a.key !== 'USDC').map((a) => a.symbol)

const SEL = { latestRoundData: '0xfeaf968c', description: '0x7284e416', decimals: '0x313ce567', balanceOf: '0x70a08231' }
const words = (hex) => (String(hex ?? '0x').slice(2).match(/.{64}/g) ?? [])
const int256 = (w) => {
  const v = BigInt('0x' + w)
  return v >= 2n ** 255n ? v - 2n ** 256n : v
}
const str = (hex) => {
  const w = words(hex)
  const len = w.length >= 2 ? Number(BigInt('0x' + w[1])) : 0
  return Buffer.from(w.slice(2).join(''), 'hex').subarray(0, len).toString('utf8')
}
const call = (rpcUrl, fetchImpl, to, data) => rpc(rpcUrl, fetchImpl, 'eth_call', [{ to, data }, 'latest'])
async function roundData(rpcUrl, fetchImpl, feed) {
  const w = words(await call(rpcUrl, fetchImpl, feed, SEL.latestRoundData))
  if (w.length < 5) throw new Error('short answer')
  return { roundId: BigInt('0x' + w[0]), answer: int256(w[1]), startedAt: Number(BigInt('0x' + w[2])), updatedAt: Number(BigInt('0x' + w[3])), answeredInRound: BigInt('0x' + w[4]) }
}
const no = (why) => ({ ok: false, why })

/**
 * The USD price of one whole unit of `asset`, read on Base now. -> { ok, key, usdE8 (string, 8 decimals), source, feed,
 * updatedAt (ms, the feed's own time), readAt (ms), block } | { ok: false, why } (plain words for the owner).
 */
export async function readPrice(asset, { rpcUrl = process.env.TEAM_BASE_RPC, fetchImpl = fetch, now = Date.now() } = {}) {
  if (!asset) return no('This token is not on the payout list, so it has no price source.')
  if (asset.price.type === 'par') return { ok: true, key: asset.key, usdE8: '100000000', source: '1 USDC per $1 owed', feed: null, updatedAt: now, readAt: now, block: null }
  try {
    await onBase(rpcUrl, fetchImpl)
    const seq = await roundData(rpcUrl, fetchImpl, ASSETS_FILE.sequencer.feed)
    if (seq.answer !== 0n) return no('The Base sequencer is down, so prices are not trusted right now. The line waits.')
    if (now / 1000 - seq.startedAt < ASSETS_FILE.sequencer.graceSec) return no('The Base sequencer came back less than an hour ago. Prices wait out the hour.')
    const p = asset.price
    const desc = str(await call(rpcUrl, fetchImpl, p.feed, SEL.description))
    if (desc !== p.description) return no(`The price feed answers "${desc}", not "${p.description}". Nothing was priced.`)
    const dec = Number(BigInt(await call(rpcUrl, fetchImpl, p.feed, SEL.decimals)))
    const r = await roundData(rpcUrl, fetchImpl, p.feed)
    if (r.answer <= 0n) return no(`The ${p.description} feed has no price.`)
    if (r.answeredInRound < r.roundId) return no(`The ${p.description} feed answer is from an old round.`)
    if (now / 1000 - r.updatedAt > p.maxAgeSec) return no(`The ${p.description} price is older than ${Math.round(p.maxAgeSec / 3600)} h. The line waits for a fresh one.`)
    const usdE8 = dec === 8 ? r.answer : dec > 8 ? r.answer / 10n ** BigInt(dec - 8) : r.answer * 10n ** BigInt(8 - dec)
    const block = Number(await rpc(rpcUrl, fetchImpl, 'eth_blockNumber', []))
    return { ok: true, key: asset.key, usdE8: usdE8.toString(), source: `Chainlink ${p.description} on Base`, feed: p.feed, updatedAt: r.updatedAt * 1000, readAt: now, block }
  } catch (e) {
    return no(e.why ?? 'Base could not be read, so the price was not read. The line waits.')
  }
}

/** Reads every asset in `keys` once (same feed read once). -> Map key -> readPrice result */
export async function readPrices(keys, opts = {}) {
  const out = new Map()
  await Promise.all([...new Set(keys)].map(async (k) => out.set(k, await readPrice(assetByKey(k), opts))))
  return out
}

/** cents owed -> base units of the asset at usdE8 (rounded down: never sends more than owed). */
export function unitsFor(cents, asset, usdE8) {
  const p = BigInt(usdE8)
  if (p <= 0n) throw new Error('no price')
  return (BigInt(cents) * 10n ** BigInt(asset.decimals) * 10n ** 8n) / (100n * p)
}
/** Base units -> a plain decimal string ("0.066446", trailing zeros cut). */
export function fmtUnits(units, decimals) {
  const u = BigInt(units)
  const d = 10n ** BigInt(decimals)
  const frac = (u % d).toString().padStart(decimals, '0').replace(/0+$/, '')
  return `${u / d}${frac ? '.' + frac : ''}`
}

/** The Safe's balance of each asset in base units (string), or null when it could not be read. */
export async function balances(safe, keys, { rpcUrl = process.env.TEAM_BASE_RPC, fetchImpl = fetch } = {}) {
  const out = {}
  let base = true
  try {
    await onBase(rpcUrl, fetchImpl)
  } catch {
    base = false
  }
  await Promise.all(
    [...new Set(keys)].map(async (k) => {
      const a = assetByKey(k)
      if (!a || !base) return (out[k] = null)
      try {
        out[k] = a.address
          ? BigInt(await call(rpcUrl, fetchImpl, a.address, SEL.balanceOf + lc(safe).slice(2).padStart(64, '0'))).toString()
          : BigInt(await rpc(rpcUrl, fetchImpl, 'eth_getBalance', [safe, 'latest'])).toString()
      } catch {
        out[k] = null
      }
    }),
  )
  return out
}

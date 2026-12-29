// What each product card and the moving strip say on gullylabs.xyz (owner approval 2026-12-29, gully-protocol
// design/home-facts-2026-12-29). Pure. One place, used by the cards, the strip, the "live" count and the chain cards.
//
//   - one or two facts per product, read from the product's own public feed, each with its source and read time;
//   - a chain counts when the registry has it on AND the product's own feed answered for it at this read. RouterHouse
//     says itself where swaps are open (ordersOpen), so its own word decides. Tendra and Zayden have no chain in the
//     registry yet: there the live part and the product's own list decide (OWN_LIST);
//   - "Swaps live", "Solana: Soon": the state is the registry's and the sync files' (server/data/product-features.json,
//     scripts/sync-product-features.mjs) or the product's own answer. This file only holds the noun;
//   - no answer = no fact and no "live"; never the last value (MAX_AGE_SEC);
//   - accounts, answers and shops are not counted here: those feeds still hold our own tests;
//   - money comes back by one rule for every product: moneyRule() below.
import fs from 'node:fs'

const SYNC = JSON.parse(fs.readFileSync(new URL('./data/product-features.json', import.meta.url), 'utf8')).products
const MARKS = JSON.parse(fs.readFileSync(new URL('./data/exchange-marks.json', import.meta.url), 'utf8')).marks
export const MAX_AGE_SEC = 300
/** The product's own clock: older than this and its answer is not "now". */
const OWN_AGE = 10 * 60_000
export const CHAIN = {
  1: { name: 'Ethereum', file: 'ethereum.svg' }, 56: { name: 'BNB Chain', file: 'bnb-chain.svg' }, 4663: { name: 'Robinhood Chain', file: 'robinhood.png' },
  6714: { name: 'Anubis', file: 'anubis.png' }, 8453: { name: 'Base', file: 'base-square.svg' }, 42161: { name: 'Arbitrum', file: 'arbitrum.svg' },
  99901: { name: 'Kinetiq Elysium', file: 'elysium.svg', disc: true }, solana: { name: 'Solana', file: 'solana.svg' },
}
const ORDER = [8453, 56, 4663, 'solana', 99901, 1, 42161, 6714]
const MORION = '7878787'
/** The noun of the part a card names: product -> [feature id in its sync file, noun], and the next part when it is not live. */
export const PARTS = {
  routerhouse: { on: ['evm-chains', 'Swaps'], next: ['cross-chain', 'Cross-chain'] },
  gullycore: { on: ['swap', 'Swaps'], next: ['solana', 'Solana'] },
  peddleswap: { on: ['swap', 'Swaps'] },
  peddles: { on: ['site', 'Launches'] },
  gullypay: { on: ['checkout', 'Checkout'], next: ['cards', 'Cards'] },
  oriden: { on: ['passkeys', 'Sign-in'] },
  zayden: { on: ['ask', 'Answers'] },
  morion: { on: ['testnet', 'Testnet'], next: ['mainnet', 'Mainnet'] },
  morionsafe: { on: ['safes', 'Shared wallets'] },
  gullyrpc: { on: ['live-gateway', 'Gateway'] },
  cairn: { on: ['feeds', 'Feeds'] },
  gullysecurity: {},
  kre8: { on: ['app-profiles', 'Profiles'], next: ['app-trading', 'Coins'] },
  swoop: { on: ['campaigns', 'Ad spots'], next: ['offers', 'Offers'] },
  icekut: {},
}
const WAY = { google: 'Google', apple: 'Apple', x: 'X', facebook: 'Facebook', telegram: 'Telegram', email: 'Email', wallet: 'Wallet', solana: 'Solana', passkey: 'Passkey' }
const PAY_WAY = { checkout: 'Checkout', links: 'links', x402: 'x402' }
const STATE = { live: 'live', soon: 'Soon', testnet: 'testnet', beta: 'Beta', off: 'Off' }

const REGISTRY = 'Gully registry'
/** The registry names no mainnet for these: their own list is the only one. A chain the registry does name follows it. */
const PAY_CHAIN = { base: '8453', bsc: '56', robinhood: '4663', ethereum: '1', arbitrum: '42161', elysium: '99901', solana: 'solana' }
const OWN_LIST = new Set(['gullypay', 'zayden'])
const bad = (d) => d === null || d === undefined || !!d.__error || !!d.__status
const host = (u) => String(u).replace(/^https?:\/\//, '')
const chainKey = (id) => (/^\d+$/.test(String(id)) ? Number(id) : id)
const sortChains = (ids) => [...new Set(ids.map(chainKey))].filter((id) => CHAIN[id]).sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b))
const chainMarks = (ids) => ids.map((id) => ({ n: CHAIN[id].name, src: `/chains/${CHAIN[id].file}`, ...(CHAIN[id].disc ? { disc: true } : {}) }))

/** RouterHouse: the chains where its own API takes a swap order now. `ordersOpen` is its word per chain. It does not send
    that field for Solana: there the chain must be listed as live and the registry's Solana feature must be live. */
export function routerhouseOpen(chains, sync = SYNC.routerhouse) {
  const solana = sync.features.find((f) => f.id === 'solana')?.status === 'live'
  return chains.filter((c) => c.status === 'live' && !c.ordersPaused && (c.ordersOpen === true || (c.chainId === 'solana' && !('ordersOpen' in c) && solana))).map((c) => c.chainId)
}

/** Pure: { [product id]: { part, soon, facts, live, why } } from one collect(). `src(key)` = the address of a source. */
export function factsOf(raw, products, src, now = Date.now(), sync = SYNC) {
  const at = (k) => (raw.readAt?.[k] ? new Date(raw.readAt[k]).toISOString() : new Date(now).toISOString())
  const own = (t) => { const ms = typeof t === 'number' ? t : Date.parse(t ?? ''); return Number.isFinite(ms) && Math.abs(now - ms) <= OWN_AGE }
  const S = (id) => sync[products.find((p) => p.id === id).registry]
  const feature = (id, f) => S(id).features.find((x) => x.id === f)
  const fact = (v, l, viz, data, source, key, more = {}) => ({ v: String(v), l, viz, data, src: source, at: at(key), ...more })
  /** The chain rule: on in the registry, and the product's own feed answered for it. */
  const both = (id, answered, states = ['live']) => sortChains(answered).filter((c) => states.includes(S(id).chains[String(c)]))
  const ownList = (id, answered) => sortChains(answered).filter((c) => { const s = S(id).chains[String(c)]; return s === undefined ? OWN_LIST.has(id) : s === 'live' })
  /** The chains a product names in the first sentence of its own llms.txt that lists more than one. */
  const named = (doc) => {
    if (typeof doc !== 'string') return []
    const intro = doc.split('\n').filter((l) => l.startsWith('>')).map((l) => l.slice(1).trim()).join(' ')
    const names = (t) => Object.entries(CHAIN).filter(([, c]) => t.includes(c.name)).map(([id]) => id)
    return names(intro.split(/\.\s/).find((t) => names(t).length > 1) ?? '')
  }
  /** Where a product is open when its card's facts are about something else: { chains, src, at }. */
  const OPEN = {
    gullypay() {
      // what the checkout offers a buyer right now, after its own switches
      return bad(raw.tendraCheckout) ? [] : [ownList('gullypay', raw.tendraCheckout.ways.wallet.map((w) => PAY_CHAIN[w.id]).filter(Boolean)), host(src('tendraCheckout')), 'tendraCheckout']
    },
    oriden: () => (bad(raw.oridenMethods) ? [] : [ownList('oriden', named(raw.oridenLlms)), `${host(src('oridenLlms'))} + ${REGISTRY}`, 'oridenLlms']),
    zayden: () => (bad(raw.zaydenChains) ? [] : [ownList('zayden', raw.zaydenChains.chains.filter((c) => c.state === 'ok' && own(c.head.timestamp * 1000)).map((c) => c.id)), host(src('zaydenChains')), 'zaydenChains']),
  }
  const chainFact = (ids, source, key) => (ids.length ? fact(ids.length, ids.length === 1 ? 'chain' : 'chains', 'marks', chainMarks(ids), source, key, { chains: ids }) : null)

  const READ = {
    routerhouse() {
      if (bad(raw.rhChains) || bad(raw.rhVenues)) return []
      const open = routerhouseOpen(raw.rhChains.chains, S('routerhouse')).map(String)
      const venues = raw.rhVenues.venues.filter((v) => v.routed === true && v.state === 'live' && open.includes(String(v.chainId)))
      const chains = sortChains(venues.map((v) => v.chainId)) // open, and with at least one exchange behind it
      const brands = new Map(venues.map((v) => [v.profile?.brand ?? v.slug, v.profile]))
      if (!brands.size) return []
      const marks = [...brands].filter(([b, p]) => MARKS[b] && MARKS[b].sha256 === p?.logo?.sha256).map(([b, p]) => ({ n: p.name, src: `/venues/routed/${MARKS[b].file}`, ...(b === 'ramses' ? { disc: true } : {}) }))
      return [fact(brands.size, 'exchanges connected', 'marks', marks, host(src('rhVenues')), 'rhVenues'), chainFact(chains, host(src('rhChains')), 'rhChains')]
    },
    gullycore() {
      if (bad(raw.core) || bad(raw.coreChains)) return []
      const fresh = new Set((raw.core.data?.items ?? []).filter((i) => own(i.asOf)).map((i) => i.chainId))
      return [chainFact(sortChains(raw.coreChains.data.filter((c) => c.isMainnet && c.indexed && fresh.has(c.chainId)).map((c) => c.chainId)), `${host(src('core'))}, each read within 10 min`, 'core')]
    },
    peddleswap() {
      const ids = Object.keys(raw).filter((k) => /^ps\d+$/.test(k) && !bad(raw[k]) && own(raw[k].updatedAt)).map((k) => raw[k].chainId)
      return [chainFact(both('peddleswap', ids), `PeddleSwap's API for each chain + ${REGISTRY}`, 'ps4663')]
    },
    peddles() {
      if (bad(raw.peddlesChains)) return []
      return [chainFact(both('peddles', raw.peddlesChains.data.filter((c) => !c.isTestnet).map((c) => c.chainId)), `${host(src('peddlesChains'))} + ${REGISTRY}`, 'peddlesChains')]
    },
    gullypay() {
      const fee = S('gullypay').prices.find((p) => p.id === 'fee')?.text.match(/^[\d.]+%/)?.[0]
      if (!fee || typeof raw.tendraPage !== 'string' || !raw.tendraPage.replace(/\s/g, '').includes(fee)) return [] // the page must say the same
      const ways = S('gullypay').features.filter((f) => f.status === 'live' && PAY_WAY[f.id])
      return [fact(fee, 'fee on a payment', 'words', ways.map((f) => PAY_WAY[f.id]), `${host(src('tendraPage'))} + ${REGISTRY}`, 'tendraPage')]
    },
    oriden() {
      if (bad(raw.oridenMethods)) return []
      const on = raw.oridenMethods.methods.filter((m) => m.enabled === true)
      return on.length ? [fact(on.length, on.length === 1 ? 'way to sign in' : 'ways to sign in', 'words', on.map((m) => WAY[m.id] ?? m.id), host(src('oridenMethods')), 'oridenMethods')] : []
    },
    zayden() {
      if (bad(raw.zaydenPricing)) return []
      const n = raw.zaydenPricing.tiers?.find((t) => t.id === 'free' && t.state === 'open')?.entitlements?.askPerDay
      return n > 0 ? [fact(n, 'free questions a day', 'pips', Math.min(n, 24), `${host(src('zaydenPricing'))}, with a free account`, 'zaydenPricing')] : []
    },
    morion() {
      const b = raw.morionBlock?.result
      const age = now / 1000 - Number(b?.timestamp) // no time, or one that is no number: NaN, and NaN passes neither test
      if (bad(raw.morionBlock) || !(Number(b?.number) > 0) || !(age <= 1800 && age >= -120)) return [] // a chain without a new block is not open
      return [fact('Open', 'testnet', 'blocks', Number(b.number), `rpc.railhaus.xyz/open/evm/${MORION}, block ${Number(b.number).toLocaleString('en-US')}`, 'morionBlock')]
    },
    morionsafe() {
      if (bad(raw.safeChains)) return []
      return [chainFact(both('morionsafe', raw.safeChains.results.filter((c) => !c.isTestnet).map((c) => c.chainId)), `${host(src('safeChains'))} + ${REGISTRY}`, 'safeChains')]
    },
    gullyrpc() {
      const d = raw.rpc
      if (bad(d) || d.available !== true || !own(d.generatedAt) || !(d.now?.p50Ms > 0)) return []
      return [
        fact(`${(d.now.p50Ms / 1000).toFixed(2)} s`, 'typical answer', 'line', (d.p50 ?? []).map((x) => x?.v).filter((v) => Number.isFinite(v) && v > 0).map(Math.round), host(src('rpc')), 'rpc'),
        chainFact(both('gullyrpc', (d.networks ?? []).filter((n) => n.requests24h > 0).map((n) => n.chainId), ['beta', 'live']), `${host(src('rpc'))} + ${REGISTRY}`, 'rpc')]
    },
    cairn() {
      const d = raw.cairn
      if (bad(d) || !d.feeds || !own(d.readAt * 1000)) return []
      const feeds = Object.entries(d.feeds).map(([n, f]) => ({ n, ok: !f.stale && !f.paused })), ok = feeds.filter((f) => f.ok).length
      return [fact(feeds.length, ok === feeds.length ? 'price feeds, all fresh' : `price feeds, ${ok} fresh`, 'feeds', feeds, `${host(src('cairn'))}, read on chain`, 'cairn', { chains: ok ? [chainKey(d.chainId)] : [], stopped: ok === 0 })]
    },
    gullysecurity() {
      if (bad(raw.security)) return []
      const on = (raw.security.engines.find((e) => e.id === 'static')?.checks ?? []).filter((c) => c.status === 'online')
      return on.length ? [fact(on.length, on.length === 1 ? 'code checker running' : 'code checkers running', 'words', on.map((c) => c.name.replace(/ \(.*/, '')), host(src('security')), 'security')] : []
    },
    kre8() {
      if (typeof raw.kre8App !== 'string' || raw.kre8App.length < 200) return []
      const words = feature('kre8', 'app-profiles').name.split(':')[1]?.split(/,| and /).map((w) => w.trim()).filter((w) => w && w !== 'profiles') ?? []
      return [fact('Open', 'profiles', 'words', words.map((w, i) => (i ? w : w[0].toUpperCase() + w.slice(1))), `${host(src('kre8App'))} answers + ${REGISTRY}`, 'kre8App')]
    },
    swoop() {
      const d = raw.swoopPricing
      if (bad(d) || d.live !== true || d.creatorShareStatus !== 'confirmed') return []
      return [fact(`${d.creatorShareBps / 100}%`, 'of each ad to the creator', 'split', d.creatorShareBps / 100, host(src('swoopPricing')), 'swoopPricing')]
    },
    icekut: () => [],
  }

  const one = (id) => {
    let facts = []
    try { facts = READ[id]().filter(Boolean) } catch { facts = [] } // an answer in another shape is no answer
    const P = PARTS[id], s = S(id), not = { part: null, soon: 'Not read', facts: [], live: false }
    if (id === 'gullysecurity') {
      // Never "live" here: a scan that stopped half way can still look finished. The words are the engine's own state.
      if (!facts.length) return not
      const ai = raw.security.engines.find((e) => e.id === 'ai')
      return { part: { text: raw.security.state === 'partial' ? 'Partial' : 'Beta', tone: 'warn', tip: raw.security.text ?? '' }, soon: ai && ai.status !== 'online' ? `AI review: ${/paused/i.test(ai.note ?? '') ? 'Paused' : 'Off'}` : null, facts, live: false }
    }
    if (!P.on) return { part: null, soon: s.status === 'soon' ? STATE.soon : 'Not read', facts, live: false }
    if (!facts.length) return not // no answer = no word that it is live
    const f = feature(id, P.on[0]), n = P.next && feature(id, P.next[0])
    const soon = n && n.status !== 'live' ? `${P.next[1]}: ${STATE[n.status] ?? n.status}` : null
    if (facts[0].stopped) return { part: { text: `${P.on[1]}: Paused`, tone: 'warn' }, soon, facts, live: false }
    if (f?.status !== 'live') return { part: null, soon: `${P.on[1]}: ${STATE[f?.status] ?? 'Not read'}`, facts, live: false }
    const states = Object.values(s.chains)
    if (states.includes('testnet') && !states.includes('live')) return { part: { text: `${P.on[1]} live`, tone: 'warn' }, soon, facts, live: false }
    if (states.includes('beta') && !states.includes('live')) return { part: { text: STATE.beta, tone: 'warn' }, soon, facts, live: false }
    return { part: { text: `${P.on[1]} live`, tone: 'good' }, soon, facts, live: true }
  }
  const withOpen = (id, f) => {
    if (!OPEN[id] || !f.part) return f
    try { const [chains, source, key] = OPEN[id](); return chains?.length ? { ...f, open: { chains, names: chains.map((c) => CHAIN[c].name), src: source, at: at(key) } } : f } catch { return f }
  }
  return Object.fromEntries(products.filter((p) => READ[p.id]).map((p) => [p.id, withOpen(p.id, one(p.id))]))
}

const openOn = (f) => (f.part ? [...new Set([...(f.open?.chains ?? []), ...f.facts.flatMap((x) => x.chains ?? [])])] : [])
/** The products the chain cards leave out: no list of their chains was read. One that has not launched is not missing. */
export const leftOut = (facts, products) => products.filter((p) => p.status === 'live' && facts?.[p.id] && !openOn(facts[p.id]).length)

/** Which products are open on which chain, from the same facts: [{ id, name, file, products: [ids] }]. */
export function chainsFrom(facts) {
  const m = new Map(ORDER.map((id) => [id, []]))
  for (const [id, f] of Object.entries(facts ?? {})) for (const c of openOn(f)) m.get(c)?.push(id)
  return [...m].filter(([, ps]) => ps.length).map(([id, ps]) => ({ id, ...CHAIN[id], products: ps }))
}

/** The one count at the top: how many cards have a part the registry calls live and the product answered for. */
export function countLive(facts) {
  const all = Object.values(facts ?? {})
  const notRead = all.filter((f) => f.soon === 'Not read').length, live = all.filter((f) => f.live).length
  return { live, notRead, other: all.length - live - notRead, of: all.length }
}

/* ------------------------------------------------------------------------------------------------- money --- */
/** Money is on the home page only for a product that did this much in 30 days, this many days in a row. One rule for all. */
export const MONEY = { usd30d: 10_000, days: 7 }
const DAY = 86_400_000
/** Does the product's own feed say it leaves our own swaps and tests out? Only a plain yes counts. */
const LEAVES_OWN_OUT = {
  routerhouse: (raw) => raw.rhFills?.excludesOwn === true,
  gullycore: (raw) => raw.core?.data?.excludesOwn === true,
  gullypay: (raw) => raw.pay?.excludesOwn === true,
  peddleswap: (raw) => raw.venues?.venues?.find((v) => v.key === 'peddleswap')?.excludesOwn === true,
  peddles: (raw) => raw.venues?.venues?.find((v) => v.key === 'peddles')?.excludesOwn === true,
}
/** { [product id]: true } for the products whose feed says so now. */
export const ownLeftOut = (raw) => Object.fromEntries(Object.entries(LEAVES_OWN_OUT).map(([id, says]) => [id, says(raw) === true]))
/** One read: 1 = passes the line now, 0 = does not, null = could not be read (says nothing about the day). */
export function moneyRead(p, raw) {
  if (p.state === 'error' || p.state === 'stale') return null
  const f = (p.figures ?? []).find((x) => x.key === 'volume30d')
  if (!f) return 0
  return f.state === 'ok' && f.value >= MONEY.usd30d && LEAVES_OWN_OUT[p.id]?.(raw) === true ? 1 : 0
}
/** Pure: shown or not after these days. days: Map(day number -> 1 | 0), finished days only. Seven days in a row above the
    line switch the money on, seven days in a row under it switch it off; a day nobody read breaks both rows. */
export function moneyShown(days, today) {
  let on = false, row = 0, last = null
  for (let d = today - 32; d < today; d++) {
    const v = days.get(d) ?? null
    row = v === null ? 0 : v === last ? row + 1 : 1
    last = v
    if (row >= MONEY.days) on = v === 1
  }
  return on
}
/** Records this read (the worst read of a day is the day) and answers which products may show money now. */
export function moneyRule(doc, raw, store, now) {
  const today = Math.floor(now / DAY), out = {}
  for (const p of doc.products) {
    const key = `${p.id}:over10k`, t = new Date(today * DAY).toISOString(), v = moneyRead(p, raw)
    const had = new Map(store.get(key).map((x) => [Math.floor(Date.parse(x.t) / DAY), x.v]))
    if (v !== null) store.put(key, [{ t, v: Math.min(v, had.get(today) ?? 1) }])
    // the figure must also pass its check at this very read
    out[p.id] = v !== null && (p.figures ?? []).find((x) => x.key === 'volume30d')?.state === 'ok' && moneyShown(had, today)
  }
  return out
}
const usdText = (v) => (v >= 1e6 ? `$${(v / 1e6).toFixed(2)}M` : `$${(v / 1e3).toFixed(1)}K`)
/** Puts the 30 d volume first on the card and the strip of each product that may show money. */
export function withMoney(facts, doc, money) {
  return Object.fromEntries(Object.entries(facts).map(([id, f]) => {
    const p = money[id] && f.part ? doc.products.find((x) => x.id === id) : null
    const v = p?.figures.find((x) => x.key === 'volume30d')
    if (!v || v.state !== 'ok' || !(v.value >= 1e3)) return [id, f]
    const line = (p.ranges?.['30d']?.points ?? []).map((x) => x.v)
    return [id, { ...f, facts: [{ v: usdText(v.value), l: 'volume, 30 d', viz: line.length >= 3 ? 'line' : 'none', data: line, unit: 'usd', src: host(v.source), at: p.readAt ?? doc.generatedAt }, ...f.facts] }]
  }))
}

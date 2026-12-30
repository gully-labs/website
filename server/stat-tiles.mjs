// The four live tiles of the gullylabs.xyz stat row (owner 2026-12-21: "make these sections a live animated chart"):
// Volume 24 h, Value locked, Fees 30 d, Products live. Pure: built from the board document (server/labs-stats.mjs)
// after its chart ranges are set, so the page and GET /api/labs/stats carry the same tiles.
// Rules: every tile carries its source and read time; a total is the board's own total and equals the sum of its parts
// (scripts/test-stat-tiles.mjs); a series that does not exist is null with a plain reason (the tile says "no history
// yet"), never invented or padded points.

const HOUR = 3_600_000
export const EXPLORER_ADDR = {
  1: 'https://etherscan.io/address/',
  56: 'https://bscscan.com/address/',
  4663: 'https://robinhoodchain.blockscout.com/address/',
  8453: 'https://basescan.org/address/',
  42161: 'https://arbiscan.io/address/',
  99901: 'https://elysium.kinetiq.xyz/explorer/address/',
  solana: 'https://solscan.io/account/',
}
export const CHAIN_NAME = { 1: 'Ethereum', 56: 'BNB Chain', 4663: 'Robinhood Chain', 6714: 'Anubis', 8453: 'Base', 42161: 'Arbitrum', 99901: 'Kinetiq Elysium', solana: 'Solana' }
const r2 = (v) => +(+v).toFixed(2)

/** Points of a product's recorded value-locked history (the `extra` tvl chart), 30 d. */
const tvlPoints = (p) => (p?.extra ?? []).find((x) => x?.key === 'tvl')?.ranges?.['30d']?.points ?? []

export function statTiles(doc, now = Date.parse(doc.generatedAt)) {
  const P = (id) => doc.products.find((p) => p.id === id)
  const T = (label, win) => doc.totals.find((t) => t.label === label && t.window === win)
  const part = (x) => ({ id: x.id, name: P(x.id)?.name ?? x.id, usd: x.usd, mark: P(x.id)?.mark?.dark ?? null })
  const readAt = doc.generatedAt

  /* Volume per window: 24 h = hourly bars, 7 d and 30 d = daily bars, stacked by product; bars only when every product
     with volume in the total has that history (otherwise the reason, never a partial chart passed off as the total) */
  const DAY = 86_400_000
  const volWin = (win, key, step) => {
    const vol = T('Volume', win)
    if (!vol || vol.usd === null) return null
    const parts = vol.parts.map(part)
    const hist = vol.parts.map((x) => ({ id: x.id, usd: x.usd, pts: P(x.id)?.ranges?.[key]?.held ? null : P(x.id)?.ranges?.[key]?.points ?? null }))
    const missing = hist.filter((h) => !h.pts?.length && h.usd > 0)
    let bars = null
    if (!missing.length) {
      const n = step === HOUR ? 24 : key === '7d' ? 7 : 30
      const end = Math.floor(now / step) * step
      const slot = (ms) => (step === HOUR ? new Date(Math.floor(ms / HOUR) * HOUR).toISOString() : new Date(ms).toISOString().slice(0, 10))
      const labels = Array.from({ length: n }, (_, i) => slot(end - (n - 1 - i) * step))
      const series = hist.filter((h) => h.pts?.length).map((h) => {
        const m = new Map()
        for (const p of h.pts) m.set(slot(Date.parse(p.t)), (m.get(slot(Date.parse(p.t))) ?? 0) + p.v)
        return { id: h.id, name: P(h.id)?.name ?? h.id, data: labels.map((l) => r2(m.get(l) ?? 0)) }
      })
      bars = series.length ? { labels, series } : null
    }
    return { usd: vol.usd, ...(vol.note ? { note: vol.note } : {}), parts, bars, why: missing.length ? `No ${step === HOUR ? 'hourly' : 'daily'} history yet for ${missing.map((h) => P(h.id)?.name ?? h.id).join(' and ')}` : null }
  }
  const volume = { '24h': volWin('24 h', '24h', HOUR), '7d': volWin('7 d', '7d', DAY), '30d': volWin('30 d', '30d', DAY), readAt }

  /* Value locked: 30 d line of the recorded history (summed only where every product has a point), change vs 7 d ago */
  const tv = T('Value locked', 'now')
  let locked = null
  if (tv && tv.usd !== null) {
    const parts = tv.parts.map(part)
    const per = tv.parts.map((x) => new Map(tvlPoints(P(x.id)).map((p) => [p.t, p.v])))
    const ts = [...(per[0]?.keys() ?? [])].filter((t) => per.every((m) => typeof m.get(t) === 'number')).sort()
    // one point per 6 h (the last of each bucket) keeps 30 d light on a phone
    const buckets = new Map()
    for (const t of ts) buckets.set(Math.floor(Date.parse(t) / (6 * HOUR)), t)
    const line = [...buckets.values()].map((t) => ({ t, v: r2(per.reduce((s, m) => s + m.get(t), 0)) }))
    const weekAgo = now - 7 * 86_400_000
    const base = [...ts].reverse().find((t) => Date.parse(t) <= weekAgo && Date.parse(t) > weekAgo - 6 * HOUR)
    const was = base ? r2(per.reduce((s, m) => s + m.get(base), 0)) : null
    locked = {
      usd: tv.usd, parts,
      line: line.length >= 3 ? line : null,
      change7d: was !== null && was > 0 ? { usd: r2(tv.usd - was), pct: +(((tv.usd - was) / was) * 100).toFixed(1) } : null,
      since: ts[0] ?? null,
      why: line.length >= 3 ? null : 'No history yet: value locked is recorded every 15 min from now on',
      readAt,
    }
  }

  /* Fees 30 d: daily bars per product from the fee-inflow indexer, each product with its Safes */
  const fe = T('Fees', '30 d')
  let fees = null
  if (fe && fe.usd !== null) {
    const fd = doc.feeDaily ?? { products: [] }
    const daily = new Map(fd.products.map((x) => [x.id, x]))
    const parts = fe.parts.map((x) => {
      const d = daily.get(x.id)
      const safes = (d?.safes ?? []).map((s) => ({ chain: s.chain, chainName: CHAIN_NAME[s.chain] ?? String(s.chain), address: s.address, url: EXPLORER_ADDR[s.chain] ? EXPLORER_ADDR[s.chain] + s.address : null }))
      const src = P(x.id)?.figures?.find((f) => f.key === 'fees30d')?.source ?? null
      return { ...part(x), days: d?.days ?? null, why: d ? (d.days ? null : `Daily fees ${d.why}`) : 'Read from its own fee feed; no daily history', safes, source: d?.days ? fd.source : src }
    })
    const withDays = parts.filter((x) => x.days?.length)
    const labels = withDays[0]?.days.map((d) => d.day) ?? []
    const series = withDays.map((x) => ({ id: x.id, name: x.name, data: labels.map((l) => r2(x.days.find((d) => d.day === l)?.usd ?? 0)) }))
    const daySum = series.reduce((s, x) => s + x.data.reduce((a, b) => a + b, 0), 0)
    const own = parts.filter((x) => !x.days && x.usd > 0)
    // bars only when the daily history carries fees; an all-zero chart beside a non-zero total would mislead
    const bars = labels.length && daySum > 0 ? { labels, series } : null
    fees = {
      usd: fe.usd, parts, bars,
      why: bars ? null : [labels.length ? 'No fees arrived in a watched Safe in 30 d' : 'No daily fee history yet', own.length ? `${own.map((x) => x.name).join(', ')}: own fee feed, no daily history` : null].filter(Boolean).join('. '),
      notCounted: fe.notCounted,
      source: fd.source ?? null,
      readAt,
    }
    for (const x of parts) delete x.days
  }

  /* Products live: from the registry status of the home products */
  const home = doc.products.filter((p) => p.home)
  const rows = home.map((p) => ({ id: p.id, name: p.name, status: p.status, mark: p.mark?.dark ?? null, href: p.link === false ? null : p.href }))
  const live = { n: rows.filter((r) => r.status === 'live').length, of: rows.length, rows, source: 'Gully registry', readAt }

  return { volume, locked, fees, live }
}

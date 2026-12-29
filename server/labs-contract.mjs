// Contract between the gullylabs.xyz hub and every product feed it reads (owner 2026-12-20: "a rename must break the
// build, not show Held"). feedContract() runs the real readers (shapeDoc, rhHourly) over the feeds' answers wrapped in
// a recording proxy and lists every field the readers asked for that the answer does not have. A field listed in
// OPTIONAL may be absent by design (an error marker, a key only present when something is wrong, an extra the
// reader falls back from). Anything else missing = the feed renamed or dropped a field the hub reads.
import { shapeDoc, rhHourly, SOURCES } from './labs-stats.mjs'

export const OPTIONAL = new Set([
  '__error', '__status', '__body', // collect() error markers
  'rhStatus.chains[].error', // only present on a failing chain
  'core.data.items[].feed[].usd', // an unpriced trade carries no usd (the reader counts it as 0 and says so)
  'swoop.generatedAt', // Swoop's stats carry no timestamp; the reader uses its own read time
  'rhChains.chains[].ordersOpen', 'rhChains.chains[].ordersPaused', // RouterHouse sends neither for Solana (facts.mjs routerhouseOpen)
  'rhVenues.venues[].profile.logo.sha256', // an exchange without a mark is counted, no mark is drawn
  'security.text',
  'core.data.excludesOwn', 'pay.excludesOwn', 'fees.excludesOwn', // not said yet: without that word the home page shows no money of that feed
  'fees.reconcile.gully-core', // Gully Core has no fee feed of its own to reconcile against (RouterHouse has)
])
/** Feeds the hub already shows as "Soon" when they do not answer (not published yet). */
export const OPTIONAL_FEEDS = new Set(['rhFees'])

const norm = (k) => (/^\d+$/.test(k) || /^0x[0-9a-f]+$/i.test(k) ? '[]' : k)

function record(doc, root, missing) {
  const wrap = (o, path) => new Proxy(o, {
    get(t, k, rcv) {
      const v = Reflect.get(t, k, rcv)
      if (typeof k !== 'string') return v
      const p = `${path}${norm(k) === '[]' ? '[]' : `.${k}`}`
      if (v === undefined && !(k in t)) {
        if (!Array.isArray(t) || !/^\d+$/.test(k)) missing.add(p)
        return v
      }
      return v && typeof v === 'object' ? wrap(v, p) : v
    },
  })
  return doc && typeof doc === 'object' ? wrap(doc, root) : doc
}

/** Fields the hub reads that the given answers lack: [{ feed, path, url }]. Feeds answering with an error are listed too. */
export function feedContract(raw, now = Date.now()) {
  const missing = new Set()
  const out = { ...raw }
  const errors = []
  for (const k of Object.keys(SOURCES)) {
    if (raw[k]?.__error && !OPTIONAL_FEEDS.has(k)) errors.push({ feed: k, path: '(no answer)', url: SOURCES[k](), error: raw[k].__error })
    else out[k] = record(raw[k], k, missing)
  }
  shapeDoc(out, now)
  rhHourly(out, now)
  const list = [...missing].filter((p) => ![...OPTIONAL].some((o) => p === o || p.endsWith(`.${o}`))).sort()
  return [...errors, ...list.map((p) => ({ feed: p.split(/[.[]/)[0], path: p, url: SOURCES[p.split(/[.[]/)[0]]?.() }))]
}

/** Hub figures shown as "—" because their check failed (state held/stale/error): each one fails the release
    (owner 2026-12-20). "Soon" (not published yet) is not a failure. */
export function heldFigures(doc) {
  return doc.products.flatMap((p) => (p.figures ?? []).filter((f) => f.state !== 'ok' && f.state !== 'soon').map((f) => ({ product: p.id, key: f.key, check: f.check })))
}

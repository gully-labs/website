// Listing catalog, listing kit and the automatic listing check (owner 2026-12-20: "automate it").
// - The catalog (team/data/listing-sites.json) is seeded for every live product it fits, so Listings is never empty.
// - The kit fills every field from one source: the hub list (name, one-line), the Gully registry (site, docs, app,
//   socials, chains) and the product's own home page (its meta description, read and cached here). A field we could
//   not read says so; nothing is typed by hand.
// - The check reads the listing page a person pasted: Live when it names the product and links the product's domain
//   (rel recorded: follow or not), then the task is approved and points paid by the normal rules. Live listings are
//   read again every 7 days; one that is gone twice raises an alert. Nothing is ever submitted to a third-party site.
import dns from 'node:dns/promises'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { all, one, run, tx } from './db.mjs'
import { PRODUCTS, productById } from './products.mjs'
import { isPrivate, liveFetch } from './public-fetch.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const pick = (...c) => c.find((p) => p && fs.existsSync(p))
const DAY = 86_400_000
export const CATALOG = JSON.parse(fs.readFileSync(pick(path.join(here, '../data/listing-sites.json'), path.join(here, 'data/listing-sites.json')), 'utf8'))
const REGFILE = pick(process.env.TEAM_REGISTRY_FILE, path.join(here, 'data/registry-products.json'), path.join(here, '../../server/data/registry-products.json'))
const REG = REGFILE ? JSON.parse(fs.readFileSync(REGFILE, 'utf8')) : { products: [] }
export const regOf = (p) => REG.products.find((r) => r.id === p.registry || r.id === p.id) ?? null
const AI = new Set(['gully-ai'])
// Products with tokens or pools to list on token sites (owner 2026-12-21): Gully Core pools and kre8 coins only.
const TOKENS = new Set(['gully-core', 'kre8'])

/** What a product is, for matching sites: live, on which chains, MCP, packages, AI, the company itself. */
export function factsOf(p) {
  const r = regOf(p) ?? {}
  const live = p.status === 'live'
  const chains = r.liveChains ?? []
  const chain = live && (chains.length > 0 || (r.chains ?? []).includes('derived'))
  const solana = live && (r.liveChains ?? []).includes('solana')
  return { live, chain, chains, mcp: live && !!r.mcp, npm: live && !!r.npm, ai: live && AI.has(r.id), company: p.id === 'gullylabs', token: (live || p.status === 'launching') && TOKENS.has(r.id), solana, l2: live && r.id === 'morion', testnet: !live && /testnet\b.*\blive\b/i.test(r.statusNote ?? '') }
}
export function fits(site, p) {
  const f = factsOf(p)
  // A site that names its products (product:<id>) fits only those. A product that is not live yet (launching, soon)
  // gets such a site only when the site itself takes upcoming launches (acceptsUpcoming, read from the site).
  const named = site.fits.filter((x) => x.startsWith('product:')).map((x) => x.slice(8))
  if (named.includes(p.id)) return f.live || site.acceptsUpcoming === true || (f.testnet && site.acceptsTestnet === true)
  // token sites also fit a launching product with coins (kre8): its coins trade before the app leaves launch
  if (!f.live && !(f.token && site.fits.includes('token'))) return false
  return site.fits.some((x) => (x === 'live' ? !f.company : x === 'company' ? f.company : x.startsWith('chain:') ? f.chains.includes(Number(x.slice(6))) : !!f[x]))
}
/** Adds every catalog site to every live product it fits. Existing rows are kept as they are. */
export function seedCatalog(db, now) {
  let added = 0
  // A site taken out of the catalog (dead, paused, ruled out) leaves the board if nobody ever took it.
  const ids = new Set(CATALOG.sites.map((s) => `catalog:${s.id}`))
  // The same for a site that no longer fits one product (its rules were read again).
  const left = (l) => {
    const s = CATALOG.sites.find((x) => `catalog:${x.id}` === l.source)
    const p = productById(l.product)
    return s && p && s.fits.every((x) => x.startsWith('product:')) && !s.fits.includes(`product:${p.id}`)
  }
  for (const l of all(db, "select id, source, product from listings where source like 'catalog:%' and status = 'todo' and task_id is null and live_url is null")) if (!ids.has(l.source) || left(l)) run(db, 'delete from listings where id = ?', l.id)
  for (const s of CATALOG.sites) {
    for (const p of PRODUCTS) {
      if (!fits(s, p)) continue
      added += run(db, 'insert or ignore into listings (product, site, site_name, submit_url, kind, source, created_at) values (?,?,?,?,?,?,?)', p.id, s.domain, s.name, s.submitUrl, s.kind, `catalog:${s.id}`, now).changes
    }
  }
  return added
}
/** What a site charges, as its own pages state it. paidOnly = no free way to be listed: the owner approves the cost first. */
export function siteCost(site) {
  const c = site?.cost
  if (!c) return null
  const usd = Number.isFinite(c.priceUsd) ? c.priceUsd : null
  return { type: c.type, priceText: c.priceText ?? null, priceUsd: usd, paidOnly: c.type === 'paid' }
}
export const costLabel = (c) => (!c ? '' : c.paidOnly ? `Needs owner OK, ${c.priceUsd != null && c.priceUsd > 0 ? `costs $${c.priceUsd}` : 'paid, price not stated by the site'}` : c.type === 'free+paid' ? 'Free listing; paid extras need the owner' : 'Free')
export const siteInfo = (l) => CATALOG.sites.find((s) => `catalog:${s.id}` === l.source || s.domain === l.site) ?? null

/* ------------------------------------------------------------------ gates */
// A site with a gate cannot be used until the product really does what the site lists. The gate opens only from the
// product's own public answer (an x402 facilitator's supported list), read here; there is no button for it.
const GATE_TTL = DAY
const X402_CHAINS = { 'eip155:1': 'Ethereum', 'eip155:56': 'BNB Chain', 'eip155:4663': 'Robinhood Chain', 'eip155:8453': 'Base', 'eip155:42161': 'Arbitrum One', 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp': 'Solana' }
const gateUrl = (id) => (id === 'tendra-x402' && process.env.TEAM_X402_SUPPORTED_URL) || CATALOG.gates[id].supportedUrl
/** The main networks an x402 supported answer names in version 2 with the exact scheme; test networks do not count. */
export function x402Chains(j) {
  const kinds = Array.isArray(j?.kinds) ? j.kinds : []
  return [...new Set(kinds.filter((k) => k?.x402Version === 2 && k.scheme === 'exact' && Object.hasOwn(X402_CHAINS, k.network)).map((k) => X402_CHAINS[k.network]))]
}
/** Reads every gate. An answer that is not a supported list closes the gate at once; no answer keeps the last one for a day. */
export async function readGates(db, now, { fetchImpl = liveFetch, lookup } = {}) {
  for (const id of Object.keys(CATALOG.gates ?? {})) {
    let chains = null
    let why = null
    try {
      const r = await safeFetch(gateUrl(id), { fetchImpl, lookup, accept: 'application/json' })
      if (r.status >= 500 || r.status === 429) throw new Error(`answered ${r.status}`)
      let j = null
      try {
        j = r.status === 200 ? JSON.parse(r.body.toString('utf8')) : null
      } catch {
        /* not a supported list */
      }
      chains = x402Chains(j)
      if (!chains.length) why = r.status === 200 ? 'its supported list names no main network yet' : `its supported list answers ${r.status}`
    } catch (e) {
      why = `its supported list could not be read (${String(e.message).slice(0, 80)})`
    }
    if (chains) run(db, 'insert into gate_reads (gate, read_at, ok_at, chains, why) values (?,?,?,?,?) on conflict(gate) do update set read_at = excluded.read_at, ok_at = excluded.ok_at, chains = excluded.chains, why = excluded.why', id, now, chains.length ? now : null, JSON.stringify(chains), why)
    else run(db, "insert into gate_reads (gate, read_at, ok_at, chains, why) values (?,?,null,'[]',?) on conflict(gate) do update set read_at = excluded.read_at, why = excluded.why", id, now, why)
  }
}
/** The gate of one listing: null when it has none, else { open, group, label, why, chains, readAt }. */
export function gateOf(db, now, l) {
  const id = siteInfo(l)?.gate
  const g = id && CATALOG.gates[id]
  if (!g || productById(l.product)?.id !== g.product) return null
  const r = one(db, 'select * from gate_reads where gate = ?', id)
  const chains = r ? JSON.parse(r.chains) : []
  const open = !!r?.ok_at && now - r.ok_at < GATE_TTL && chains.length > 0
  return { open, group: g.group, label: g.label, why: open ? null : r?.why ?? 'its supported list was not read yet', chains: open ? chains : [], readAt: r?.read_at ?? null, supportedUrl: gateUrl(id) }
}
const list = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`)
/** The text for one site. The chains come from the gate's own read; until then the place stays marked, never guessed. */
export const siteTexts = (site, gate) => (site?.texts ?? []).map((t) => ({ label: t.label, text: t.text.replaceAll('{chains}', gate?.open ? list(gate.chains) : '[chains: filled in when this opens]').replaceAll('{supported}', gate?.supportedUrl ?? '').replaceAll('{endpoint}', (gate?.supportedUrl ?? '').replace(/\/supported$/, '')) }))

/* ------------------------------------------------------------------ safe fetch */
// Only public addresses: a pasted link can never make the server read its own network.
export { isPrivate }
export async function safeFetch(url, { fetchImpl = liveFetch, lookup = dns.lookup, max = 2_000_000, timeout = 10_000, accept = 'text/html' } = {}) {
  // tests hand in a stand-in; the real fetch looks names up again by itself, so it is never used for these links
  const send = fetchImpl === globalThis.fetch ? liveFetch.page : fetchImpl.page ?? fetchImpl
  let u = new URL(url)
  for (let hop = 0; hop < 5; hop++) {
    if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('only web links')
    if (u.port || u.username || u.password) throw new Error('only plain web links')
    const host = u.hostname.replace(/^\[|\]$/g, '')
    const ips = net.isIP(host) ? [{ address: host }] : await lookup(host, { all: true })
    if (!ips.length || ips.some((a) => isPrivate(a.address))) throw new Error('not a public address')
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), timeout)
    let r
    try {
      r = await send(u.href, { redirect: 'manual', addresses: ips, max, signal: ctl.signal, headers: { 'user-agent': 'Mozilla/5.0 (compatible; GullyLabsTeamCheck/1.0; +https://team.gullylabs.xyz)', accept } })
    } finally {
      clearTimeout(timer)
    }
    if (r.status >= 300 && r.status < 400 && r.headers.get('location')) {
      u = new URL(r.headers.get('location'), u)
      continue
    }
    const buf = Buffer.from(await r.arrayBuffer())
    return { status: r.status, url: u.href, type: r.headers.get('content-type') ?? '', body: buf.subarray(0, max) }
  }
  throw new Error('too many redirects')
}

/* --------------------------------------------------------------- product copy */
const meta = (html, re) => (re.exec(html)?.[1] ?? '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim()
export function readMeta(html) {
  const tag = (name) => meta(html, new RegExp(`<meta[^>]+(?:name|property)=["']${name}["'][^>]*content=["']([^"']*)["']`, 'i')) || meta(html, new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:name|property)=["']${name}["']`, 'i'))
  return { title: meta(html, /<title[^>]*>([^<]*)<\/title>/i), description: tag('description') || tag('og:description'), image: tag('og:image') }
}
/** The product's own words from its home page, read at most once a day. */
export async function productCopy(db, now, p, { fetchImpl = liveFetch, lookup, force = false } = {}) {
  const have = one(db, 'select * from product_copy where product = ?', p.id)
  if (have && !force && now - have.at < DAY) return have
  let row
  try {
    const r = await safeFetch(p.url, { fetchImpl, lookup })
    if (r.status !== 200) throw new Error(`answered ${r.status}`)
    const m = readMeta(r.body.toString('utf8'))
    row = { ok: 1, title: m.title.slice(0, 200), description: m.description.slice(0, 600), image: m.image ? new URL(m.image, r.url).href : null, why: null }
  } catch (e) {
    if (have?.ok) return have // keep the last good copy, with its date
    row = { ok: 0, title: null, description: null, image: null, why: String(e.message).slice(0, 120) }
  }
  run(db, 'insert into product_copy (product, at, ok, title, description, image, why) values (?,?,?,?,?,?,?) on conflict(product) do update set at = excluded.at, ok = excluded.ok, title = excluded.title, description = excluded.description, image = excluded.image, why = excluded.why', p.id, now, row.ok, row.title, row.description, row.image, row.why)
  return one(db, 'select * from product_copy where product = ?', p.id)
}
const LINK_NAMES = { app: 'App', developer: 'Docs for developers', x: 'X', telegram: 'Telegram', discord: 'Discord', github: 'GitHub', youtube: 'YouTube', medium: 'Medium', blog: 'Blog', status: 'Status page' }
/** Every field of the listing kit, each with where it came from. */
export async function kit(db, now, productId, opts = {}, site = null) {
  const p = productById(productId)
  if (!p) return null
  const r = regOf(p) ?? {}
  const c = await productCopy(db, now, p, opts)
  const f = (key, label, value, source) => ({ key, label, value: value ?? null, source })
  const links = Object.entries(r.links ?? {}).filter(([k]) => LINK_NAMES[k]).map(([k, v]) => f(k, LINK_NAMES[k], v, 'Gully registry'))
  return {
    product: p.id,
    name: p.name,
    readAt: c.at,
    fields: [
      f('name', 'Name', p.name, 'Gully registry'),
      f('tagline', 'Tagline', p.line || null, 'gullylabs.xyz product list'),
      f('description', 'Description', c.ok ? c.description || null : null, c.ok ? `${new URL(p.url).host} home page` : `Could not read ${new URL(p.url).host}: ${c.why}`),
      f('website', 'Website', r.site ?? p.url, 'Gully registry'),
      f('docs', 'Docs', r.docs ?? null, 'Gully registry'),
      ...links,
      f('chains', 'Live chains', r.liveChains?.length ? r.liveChains.map((id) => CHAIN_NAMES[id] ?? `Chain ${id}`).join(', ') : null, 'Gully registry'),
      f('mcp', 'MCP server', r.mcp ? new URL(r.mcp).origin + '/' : null, 'Gully registry'),
      f('category', 'Category', CATEGORY[r.id] ?? null, 'Gully registry'),
    ].filter((x, i, arr) => (x.value || ['description', 'tagline'].includes(x.key)) && (!x.value || arr.findIndex((y) => y.value === x.value) === i)),
    logos: [
      { label: 'Logo for dark backgrounds', href: `/brand/marks/${p.mark.dark}`, file: p.mark.dark.split('/').pop() },
      ...(p.mark.light !== p.mark.dark ? [{ label: 'Logo for light backgrounds', href: `/brand/marks/${p.mark.light}`, file: p.mark.light.split('/').pop() }] : []),
    ],
    image: c.ok ? c.image : null,
    pack: textPack(p, r, c),
    sitePack: site ? sitePack(p, r, c, site) : null,
  }
}
/**
 * The ready-to-paste text for a listing, built only from the registry and the product's own home page (true claims
 * only: nothing here is typed by hand). Each block says where it came from.
 */
export function textPack(p, r, c) {
  const desc = c?.ok && c.description ? c.description : null
  const chains = r.liveChains?.length ? r.liveChains.map((id) => CHAIN_NAMES[id] ?? `Chain ${id}`).join(', ') : null
  const links = [r.site ?? p.url, r.docs, r.links?.x, r.links?.telegram, r.links?.github].filter(Boolean)
  const out = []
  if (p.line) out.push({ key: 'short', label: 'One line', text: `${p.name}: ${p.line}`.slice(0, 140), source: 'gullylabs.xyz product list' })
  if (desc) out.push({ key: 'desc', label: 'Description', text: desc, source: `${new URL(p.url).host} home page` })
  const full = [p.line ? `${p.name}: ${p.line}` : p.name, desc, chains ? `Live on ${chains}.` : null, links.length ? `Links: ${links.join(' , ')}` : null].filter(Boolean).join('\n\n')
  out.push({ key: 'full', label: 'Full text', text: full, source: 'Gully registry and the home page' })
  return out
}
/** Cuts at a word, never mid-word, and never past the site's limit. */
export function cut(text, max) {
  const t = String(text ?? '').replace(/\s+/g, ' ').trim()
  if (!max || t.length <= max) return t
  const head = t.slice(0, max + 1)
  const at = head.lastIndexOf(' ')
  return (at > max * 0.5 ? head.slice(0, at) : t.slice(0, max)).replace(/[\s,;:.\-]+$/, '')
}
const STATUS_LINE = { launching: 'Launching: not fully live yet.', soon: 'Coming soon: not live yet.' }
/**
 * The pack for one site: the same registry and home-page text, cut to that site's limits, with the contact, the
 * honest labels and what the site asks for. Built by code only; a field we have no source for is left out.
 */
export function sitePack(p, r, c, site) {
  const lim = site?.requirements?.limits ?? {}
  const desc = c?.ok && c.description ? c.description : null
  const chains = r.liveChains?.length ? r.liveChains.map((id) => CHAIN_NAMES[id] ?? `Chain ${id}`).join(', ') : null
  const label = STATUS_LINE[p.status] ?? null
  const note = p.status !== 'live' && r.statusNote ? `${r.statusNote}.` : null
  const long = [desc ?? (p.line ? `${p.name}: ${p.line}.` : null), label, note, chains ? `Live on ${chains}.` : null].filter(Boolean).join(' ')
  const contact = r.id === 'routerhouse' ? 'team@routerhouse.xyz' : 'team@gullylabs.xyz'
  const links = [['Website', r.site ?? p.url], ['Docs', r.docs ?? r.links?.developer], ['App', r.links?.app], ['X', r.links?.x], ['Telegram', r.links?.telegram], ['Discord', r.links?.discord], ['GitHub', r.links?.github]].filter(([, v]) => v)
  const cost = siteCost(site)
  return {
    site: site?.id ?? null,
    product: p.id,
    name: cut(p.name, lim.name),
    pitch: p.line ? cut(p.line, lim.tagline ?? 60) : null,
    short: cut(desc ?? (p.line ? `${p.name}: ${p.line}` : p.name), Math.min(lim.description ?? 160, 160)),
    long: cut(long, lim.description),
    limits: { name: lim.name ?? null, tagline: lim.tagline ?? null, description: lim.description ?? null },
    category: CATEGORY[r.id] ?? null,
    siteCategories: site?.requirements?.categories ?? null,
    status: p.status,
    statusLabel: label,
    chains,
    links,
    team: { company: 'Gully Labs', contact },
    audit: 'Not audited. Say so where the site asks; never claim an audit.',
    cost: cost ? { ...cost, label: costLabel(cost) } : null,
    sources: { name: 'Gully registry', pitch: 'gullylabs.xyz product list', description: desc ? `${new URL(p.url).host} home page` : 'gullylabs.xyz product list (home page not read)', links: 'Gully registry' },
  }
}
const CHAIN_NAMES = { 1: 'Ethereum', 56: 'BNB Chain', 4663: 'Robinhood Chain', 8453: 'Base', 42161: 'Arbitrum One', 99901: 'Elysium', 6714: 'Anubis' }
// The registry's product group, in the words directories use.
const CATEGORY = { routerhouse: 'DeFi, DEX aggregator', 'gully-core': 'DeFi, DEX', peddleswap: 'DeFi, DEX', 'gully-id': 'Wallet, sign-in', 'gully-pay': 'Payments', 'gully-rpc': 'Developer tools, RPC', multisig: 'Wallet, multisig', cairn: 'Oracle', 'gully-ai': 'AI assistant', swoop: 'Advertising', 'gully-security': 'Security', kre8: 'Creator platform', morion: 'Blockchain', peddles: 'Games', 'gully-labs': 'Company' }

/* ---------------------------------------------------------------- the check */
const strip = (s) => s.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ')
/** Reads one listing page. -> { state: 'live' | 'missing' | 'error', dofollow, note } */
export async function checkPage(url, p, { fetchImpl = liveFetch, lookup } = {}) {
  let r
  try {
    r = await safeFetch(url, { fetchImpl, lookup })
  } catch (e) {
    return { state: 'error', dofollow: null, note: `Could not open the page: ${e.message}` }
  }
  if (r.status === 403 || r.status === 429) return { state: 'error', dofollow: null, note: `The site refused the check (${r.status}). Someone reviews it by hand.` }
  if (r.status !== 200) return { state: 'missing', dofollow: null, note: `The page answered ${r.status}.` }
  const html = strip(r.body.toString('utf8'))
  const domain = new URL(p.url).hostname.replace(/^www\./, '')
  const text = html.replace(/<[^>]+>/g, ' ')
  const named = text.toLowerCase().includes(p.name.toLowerCase())
  const anchors = [...html.matchAll(/<a\b[^>]*>/gi)].map((m) => m[0])
  const ours = anchors.filter((a) => {
    const h = /href\s*=\s*["']([^"']+)["']/i.exec(a)?.[1]
    try {
      const host = new URL(h, r.url).hostname.replace(/^www\./, '')
      return host === domain || host.endsWith('.' + domain)
    } catch {
      return false
    }
  })
  if (!named || !ours.length) return { state: 'missing', dofollow: null, note: !named ? `The page does not name ${p.name}.` : `The page does not link ${domain}.` }
  const follow = ours.some((a) => !/rel\s*=\s*["'][^"']*\b(nofollow|ugc|sponsored)\b/i.test(a))
  return { state: 'live', dofollow: follow, note: `Names ${p.name} and links ${domain}${follow ? '' : ' (nofollow)'}.` }
}

/**
 * Checks the listings that are due: sent in and not read in 6 hours, or live and not read in 7 days. A sent-in listing
 * that checks out approves its task (points by the normal caps); a live one that is gone twice is flagged and alerted.
 */
export async function runChecks(db, now, { award, audit, ids = null, fetchImpl, lookup, limit = 25 } = {}) {
  const due = ids
    ? all(db, `select * from listings where id in (${ids.map(() => '?').join(',')}) and live_url is not null`, ...ids)
    : all(db, "select * from listings where live_url is not null and ((status = 'submitted' and (check_at is null or check_at < ?)) or (status = 'live' and (check_at is null or check_at < ?))) order by coalesce(check_at, 0) limit ?", now - 6 * 3_600_000, now - 7 * DAY, limit)
  const out = []
  for (const l of due) {
    const p = productById(l.product)
    if (!p) continue
    const c = await checkPage(l.live_url, p, { fetchImpl, lookup })
    tx(db, () => {
      const fresh = one(db, 'select * from listings where id = ?', l.id)
      if (c.state === 'live') {
        run(db, "update listings set check_at = ?, check_state = 'live', check_note = ?, dofollow = ?, fail_count = 0, dead_at = null, live_since = coalesce(live_since, ?) where id = ?", now, c.note, c.dofollow ? 1 : 0, now, l.id)
        const t0 = fresh.task_id ? one(db, 'select * from tasks where id = ?', fresh.task_id) : null
        // approved by hand before the site showed it: the points are paid now that the check reads it live
        if (t0 && t0.status === 'approved' && t0.assignee_id) {
          award(db, now, t0.assignee_id, 'listing', `task:${t0.id}`)
          run(db, "update tasks set verify_kind = 'listing', verify_state = 'verified', verify_note = ?, verify_at = ?, verified_at = coalesce(verified_at, ?) where id = ?", c.note, now, now, t0.id)
        }
        if (fresh.status === 'submitted' && fresh.task_id) {
          const t = t0
          if (t && t.status === 'submitted' && t.period === 'launch') {
            // the site shows it; a launch task still waits for the owner's yes (decideTask pays it then)
            run(db, "update tasks set verify_kind = 'listing', verify_state = 'needs_review', verify_note = 'The listing is live on the site. The owner approves it next.', verify_at = ? where id = ?", now, t.id)
          } else if (t && t.status === 'submitted') {
            run(db, "update tasks set status = 'approved', decided_by = null, decided_at = ?, reject_reason = null, verify_kind = 'listing', verify_state = 'verified', verify_note = ?, verify_at = ?, verified_at = ? where id = ?", now, c.note, now, now, t.id)
            run(db, "update listings set status = 'live' where id = ?", l.id)
            if (t.assignee_id) award(db, now, t.assignee_id, 'listing', `task:${t.id}`)
            audit(db, now, null, 'listing.verified', l.id, { task: t.id, dofollow: c.dofollow })
            audit(db, now, null, 'task.approve', t.id, { by: 'listing check' })
          }
        }
      } else {
        const fails = c.state === 'missing' ? (fresh.fail_count ?? 0) + 1 : fresh.fail_count ?? 0
        const gone = fresh.status === 'live' && fails >= 2
        run(db, 'update listings set check_at = ?, check_state = ?, check_note = ?, fail_count = ?, dead_at = case when ? then coalesce(dead_at, ?) else dead_at end where id = ?', now, gone ? 'gone' : c.state, c.note, fails, gone ? 1 : 0, now, l.id)
        if (fresh.status === 'submitted' && fresh.task_id) run(db, "update tasks set verify_kind = 'listing', verify_state = ?, verify_note = ?, verify_at = ? where id = ? and status = 'submitted'", c.state === 'error' ? 'needs_review' : 'checking', c.note, now, fresh.task_id)
        if (fresh.status === 'live' && fails === 2) audit(db, now, null, 'listing.lost', l.id, { note: c.note })
      }
    })
    out.push({ id: l.id, ...c })
  }
  return out
}

/* --------------------------------------------------------------- site marks */
/** The site's own icon (its favicon or touch icon, the file as the site serves it), cached; null when it has none. */
export async function siteMark(db, now, dataDir, domain, { fetchImpl = liveFetch, lookup } = {}) {
  const have = one(db, 'select * from site_marks where domain = ?', domain)
  if (have && now - have.at < 30 * DAY) return have.file ? { file: path.join(dataDir, 'sitemarks', have.file), type: have.type } : null
  const host = domain.split('/')[0]
  let found = null
  try {
    const page = await safeFetch(`https://${host}/`, { fetchImpl, lookup, max: 400_000 })
    const html = page.body.toString('utf8')
    const links = [...html.matchAll(/<link\b[^>]*>/gi)].map((m) => m[0]).filter((t) => /rel\s*=\s*["'][^"']*(apple-touch-icon|icon)[^"']*["']/i.test(t))
    const hrefs = [...links.filter((t) => /apple-touch-icon/i.test(t)), ...links].map((t) => /href\s*=\s*["']([^"']+)["']/i.exec(t)?.[1]).filter(Boolean)
    for (const h of [...hrefs, '/favicon.ico']) {
      try {
        const r = await safeFetch(new URL(h, page.url).href, { fetchImpl, lookup, max: 300_000, accept: 'image/*' })
        const type = r.type.split(';')[0].trim()
        if (r.status === 200 && /^image\//.test(type) && r.body.length > 64) {
          found = { body: r.body, type }
          break
        }
      } catch {
        /* next */
      }
    }
  } catch {
    /* no mark */
  }
  let file = null
  if (found) {
    fs.mkdirSync(path.join(dataDir, 'sitemarks'), { recursive: true })
    file = `${host.replace(/[^a-z0-9.-]/gi, '_')}.${{ 'image/png': 'png', 'image/svg+xml': 'svg', 'image/x-icon': 'ico', 'image/vnd.microsoft.icon': 'ico', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' }[found.type] ?? 'img'}`
    fs.writeFileSync(path.join(dataDir, 'sitemarks', file), found.body)
  }
  run(db, 'insert into site_marks (domain, at, file, type) values (?,?,?,?) on conflict(domain) do update set at = excluded.at, file = excluded.file, type = excluded.type', domain, now, file, found?.type ?? null)
  return file ? { file: path.join(dataDir, 'sitemarks', file), type: found.type } : null
}

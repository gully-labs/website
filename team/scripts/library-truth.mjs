// The gate of the brand library: a file whose words are no longer true does not get in.
// Three sources, no hand-kept copy of any of them: the registry (retired products, old names, old domains, retired marks),
// the live chain list of RouterHouse (GET /v1/chains: a chain whose orders are closed) and team/data/library-truth.json
// (features that are closed today). Pure functions; build-library.mjs and add-banners.mjs both use them.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'))
const quote = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
// "Gully ID" is found as Gully ID, gully-id, gully_id and gullyid; never inside a longer word
const nameRe = (n) => new RegExp(`(?<![a-z0-9])${n.trim().split(/\s+/).map(quote).join('[\\s_-]?')}(?![a-z0-9])`, 'i')
// Kinetiq Elysium is found as Elysium, Robinhood Chain as Robinhood
const chainRe = (n) => nameRe(n.replace(/^Kinetiq /, '').replace(/ (Chain|Network)$/, ''))
// what makes a closed thing true to name: the file itself says it is not open, right beside it
const HONEST = /\b(soon|paused|closed|not open|not live|switched off|quotes? only)\b/i

/** chains = the answer of https://api.routerhouse.xyz/v1/chains. Without it nothing is built: closed chains would be a guess. */
export function loadFacts(chains, { registry = read('server/data/registry-products.json'), marks = read('server/data/retired-marks.json'), list = read('team/data/library-truth.json') } = {}) {
  if (!Array.isArray(chains?.chains) || !chains.chains.some((c) => c.name && typeof c.ordersOpen === 'boolean')) throw new Error('the chain list was not read: save https://api.routerhouse.xyz/v1/chains and pass it with --chains')
  // a chain whose field is there but says neither yes nor no was not read; Solana has no such field (it has no router contract)
  const unread = chains.chains.filter((c) => !c.name || (typeof c.ordersOpen !== 'boolean' && !(c.name === 'Solana' && c.ordersOpen === undefined)))
  if (unread.length) throw new Error(`the chain list does not say whether orders are open on ${unread.map((c) => c.name ?? 'a chain without a name').join(', ')}`)
  const empty = Object.entries({ 'old names': Object.keys(registry.oldNames ?? {}), 'retired addresses': registry.retiredDomains, 'retired marks': marks.groups?.flatMap((g) => g.shas), 'swap products': list.swapProducts, 'closed features': list.closed, 'claims we never make': list.never }).filter(([, l]) => !l?.length).map(([n]) => n)
  if (empty.length) throw new Error(`a list is empty, so nothing would be refused for it: ${empty.join(', ')}`)
  const retired = new Set([...Object.keys(registry.oldNames), ...registry.products.filter((p) => p.status === 'retired').map((p) => p.name)])
  return {
    names: [...retired].map((n) => [nameRe(n), n]),
    domains: registry.retiredDomains.map((d) => [nameRe(d.domain), d.domain]),
    chains: chains.chains.filter((c) => c.ordersOpen === false).map((c) => [chainRe(c.name), c.name]),
    swapProducts: list.swapProducts,
    closed: list.closed.map((c) => ({ ...c, re: new RegExp(c.re, 'gi') })),
    never: list.never.map((c) => ({ ...c, re: new RegExp(c.re, 'gi') })),
    marks: new Map(marks.groups.flatMap((g) => g.shas.map((s) => [s, g]))),
  }
}

/** true when at least one place where `re` is found is not marked soon, paused or closed within the same few words */
function saysOpen(text, re) {
  for (const m of text.matchAll(new RegExp(re.source, 'gi'))) if (!HONEST.test(text.slice(Math.max(0, m.index - 30), m.index + m[0].length + 30))) return true
  return false
}

/**
 * Why a file may not be in the library; [] = it may.
 * words: every word a person reads on it (null = nobody read it yet). A banner, clip or social picture without its words
 * is refused, because its text is only in the picture. Logos and kit files are held against their name and their sha256.
 */
export function refusals({ product, kind, name, words, sha256 }, facts) {
  const why = []
  // the old Multisig page carried two of our own Gully Labs badges; on Gully Labs itself they are current
  const mark = facts.marks.get(sha256)
  if (mark && !(mark.id === 'gully-multisig' && product === 'gullylabs')) why.push(`a retired mark: ${mark.product}`)
  if (words == null && ['banner', 'video', 'social'].includes(kind)) why.push('its words were not read (team/scripts/read-library-words.mjs)')
  if (words != null && !words.replace(/[\s|]/g, '') && ['banner', 'video'].includes(kind)) why.push('no word was read on it, so nobody knows what it says')
  const text = `${name} \n ${words ?? ''}`
  for (const [re, n] of facts.names) if (re.test(text)) why.push(`names the retired ${n}`)
  for (const [re, n] of facts.domains) if (re.test(text)) why.push(`names the retired address ${n}`)
  if (facts.swapProducts.includes(product)) for (const [re, n] of facts.chains) if (saysOpen(text, re)) why.push(`names ${n}, where swaps are closed`)
  const applies = (c) => !c.products?.length || c.products.includes(product)
  for (const c of facts.closed) if (applies(c) && saysOpen(text, c.re)) why.push(c.why)
  for (const c of facts.never) if (applies(c) && text.search(c.re) >= 0) why.push(c.why)
  return [...new Set(why)]
}

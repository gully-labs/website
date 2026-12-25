// Names and domains nobody may read on gullylabs.xyz any more, from the Gully registry copy (server/data/registry-products.json,
// written by scripts/sync-registry-products.mjs). One list, matched the way people write names: HolderMaps is also "Holder Map",
// "Holder Maps" and "holder maps" (2026-12-25: a check for the exact word HolderMaps let three pages show "Holder Map").
import fs from 'node:fs'

const REG = JSON.parse(fs.readFileSync(new URL('../../server/data/registry-products.json', import.meta.url), 'utf8'))
const host = (u) => new URL(u).hostname
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** "HolderMaps" -> /\bHolder[ -]?Maps?\b/i, "Gully Chain" -> /\bGully[ -]?Chains?\b/i */
export const nameRe = (name) => new RegExp(`\\b${name.replace(/([a-z])([A-Z])/g, '$1 $2').split(/\s+/).map(esc).join('[ -]?').replace(/s$/, '')}s?\\b(?!\\.xyz)`, 'i')

export const retiredRules = (reg = REG) => {
  const byId = new Map(reg.products.map((p) => [p.id, p]))
  const names = Object.entries(reg.oldNames).map(([old, now]) => ({ old, say: now, re: nameRe(old) }))
  for (const p of reg.products) {
    if (p.status !== 'retired' || reg.oldNames[p.name]) continue
    // part of another product now: the words may stay where the text names that product beside them or its link opens it
    const home = byId.get(p.replacedBy)
    names.push({ old: p.name, say: home ? `${home.name} (${p.redirect})` : 'leave it out', re: nameRe(p.name), ...(home ? { home: { name: home.name, host: host(p.redirect) } } : {}) })
  }
  const domains = [
    ...reg.retiredDomains,
    ...reg.products.flatMap((p) => p.legacyDomains ?? []),
    ...reg.products.filter((p) => p.status === 'retired' && p.site).map((p) => ({ domain: host(p.site), say: p.redirect ?? 'leave it out' })),
  ].map(({ domain, say }) => ({ old: domain, say, re: new RegExp(`(?<![\\w-])(?:[\\w-]+\\.)*${esc(domain)}\\b`, 'i') }))
  return [...names, ...domains]
}

/** The new home named right beside the old words ("Zayden holder map", "Holder maps: Zayden maps who..."), not elsewhere in a long paragraph. */
const near = (line, r) => [...line.matchAll(new RegExp(r.re.source, 'gi'))].every((m) => line.slice(Math.max(0, m.index - 20), m.index + m[0].length + 20).toLowerCase().includes(r.home.name.toLowerCase()))

/** items: { text, line (the paragraph, row or button around it), href (of the link it is in, or '') }. Returns one string per finding. */
export function findRetired(items, rules = retiredRules()) {
  const out = new Set()
  for (const { text, line = text, href = '' } of items) for (const r of rules) {
    if (!r.re.test(text)) continue
    if (r.home && (near(line, r) || (/^https?:/.test(href) && host(href) === r.home.host))) continue
    out.add(`"${text.replace(/\s+/g, ' ').trim().slice(0, 140)}" shows ${r.old}; the registry says ${r.say}`)
  }
  return [...out]
}

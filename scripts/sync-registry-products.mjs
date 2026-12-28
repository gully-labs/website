// Refresh server/data/registry-products.json from the Gully registry (gully-ops origin/main stack/registry/products.json).
// Run: node scripts/sync-registry-products.mjs <path to a gully-ops checkout> ; then npm run test:corporate.
// (A path ending in .json is read as a saved copy of that file: no git, for a run without the network.)
import fs from 'node:fs'
import crypto from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { statesTs } from '../server/product-state.mjs'
const ops = process.argv[2] || '../gully-ops'
const saved = /\.json$/.test(ops)
if (!saved) execFileSync('git', ['-C', ops, 'fetch', '-q', 'origin'])
const raw = saved ? fs.readFileSync(ops) : execFileSync('git', ['-C', ops, 'show', 'origin/main:stack/registry/products.json'])
const d = JSON.parse(raw.toString('utf8'))
const out = {
  $comment: 'Vendored from gully-ops origin/main stack/registry/products.json by scripts/sync-registry-products.mjs (ids, names, status, site and docs hosts, renames, old names, chain states). scripts/test-corporate.mjs compares server/data/labs-products.json against it.',
  source: 'gully-ops origin/main:stack/registry/products.json',
  sha256: crypto.createHash('sha256').update(raw).digest('hex'),
  // old product names -> current names (registry domainRules.oldNames): no Gully Labs surface may show the old one
  oldNames: d.domainRules?.oldNames ?? {},
  // domains no reader may be shown any more (scripts/lib/retired-names.mjs): the retired ones, and per product the old
  // host that only code still calls (registry domains.legacy)
  retiredDomains: (d.domainRules?.retired ?? []).map((x) => ({ domain: x.domain, say: x.say })),
  // Gully Labs' own hosts and bots (server/home-menu.mjs): a host marked planned shows as "Soon", never as a link
  // (owner 2026-12-20: Teams on team.gullylabs.xyz, contract verification on verify.gullylabs.xyz).
  // safes = the Gully Labs Marketing Safe per chain (ambassador payouts, team.gullylabs.xyz reads it and checks it on
  // chain); masterSafe = the GullyLabs Master Safe that must own it. Empty until the registry carries them.
  labs: (({ hosts = [], bots = [], safes = {}, masterSafe = {}, domains = {}, socials = {}, discord = {}, telegramChannels = [] } = {}) => ({
    hosts: hosts.map((h) => ({ url: h.url, ...(h.planned ? { planned: true } : {}) })),
    bots: bots.filter((b) => !b.retired).map((b) => ({ username: b.username, name: b.name })),
    safes,
    masterSafe,
    // the public links of Gully Labs itself, one source for the bot's Links screen and the team portal's menu
    links: Object.fromEntries(Object.entries({
      website: domains.site,
      discord: discord.invite,
      x: socials.x,
      telegram: telegramChannels[0]?.handle ? `https://t.me/${telegramChannels[0].handle.replace(/^@/, '')}` : null,
      telegramGroup: socials.telegramGroup ?? null,
      github: domains.github?.org ? `https://github.com/${domains.github.org}` : null,
    }).filter(([, v]) => typeof v === 'string' && /^https:\/\//.test(v))),
  }))(d.products.find((p) => p.id === 'gully-labs')),
  products: d.products.map((p) => ({
    id: p.id,
    name: p.name,
    // the registry status (live | launching | soon | retired): the home page's status chip must say the same
    status: p.status,
    // the registry's one-line status and its canonical site and docs hosts (docs.gullylabs.xyz home, the blog menu)
    ...(p.statusNote ? { statusNote: p.statusNote } : {}),
    ...(p.domains?.site ? { site: p.domains.site } : {}),
    ...(p.domains?.docs ? { docs: p.domains.docs } : {}),
    ...(p.domains?.legacy?.length ? { legacyDomains: p.domains.legacy.map((x) => ({ domain: x.domain, say: x.say })) } : {}),
    // where a retired product went
    ...(p.retired?.replacedBy ? { replacedBy: p.retired.replacedBy, redirect: p.retired.redirect } : {}),
    ...(p.rename ? { rename: p.rename.name, renameDomain: p.rename.domain } : {}),
    // chain states as the registry has them (live | beta | testnet | devnet | soon | off): the page's status chip is
    // checked against them (a product is not called Live when no chain of it is live).
    chains: typeof p.chains === 'string' ? ['derived'] : [...new Set(Object.values(p.chains ?? {}))].sort(),
    // for the team portal's listing kit and catalog: chain ids that are live, public links and socials, and whether the
    // product has packages, an agent skill or an MCP server (which directories it fits)
    liveChains: typeof p.chains === 'object' && p.chains ? Object.entries(p.chains).filter(([, v]) => v === 'live').map(([k]) => Number(k)).filter(Boolean).sort((x, y) => x - y) : [],
    links: Object.fromEntries(Object.entries({ app: p.domains?.app, developer: p.domains?.developer, ...(p.socials ?? {}) }).filter(([k, v]) => !k.startsWith('$') && typeof v === 'string' && /^https:\/\//.test(v))),
    npm: Array.isArray(p.npm) && p.npm.some((x) => x.published),
    // for /downloads (server/downloads.mjs): every package with the version that is on npm (null = not published yet),
    // the agent skill pack and the product's Telegram bots that are open (not retired, retiring or pending)
    ...(Array.isArray(p.npm) && p.npm.length ? { packages: p.npm.map((x) => ({ name: x.package, version: x.published ?? null, ...(x.publicSource ? { source: x.publicSource } : {}) })) } : {}),
    ...(Array.isArray(p.surfaces?.items) ? { surfaces: p.surfaces.items.map((x) => ({ id: x.id, status: x.status, where: x.where })) } : {}),
    ...(p.agentSkill?.install ? { skill: { status: p.agentSkill.status, install: p.agentSkill.install, page: p.agentSkill.page } } : {}),
    ...((p.bots ?? []).some((b) => !b.retired && !b.retiring && !b.pending) ? { bots: p.bots.filter((b) => !b.retired && !b.retiring && !b.pending).map((b) => ({ username: b.username, name: b.name, does: b.does })) } : {}),
    agentSkill: p.agentSkill?.status === 'live',
    mcp: (p.hosts ?? []).map((h) => h.url).find((u) => /^https:\/\/mcp\./.test(u ?? '')) ?? null,
  })),
}
fs.writeFileSync(new URL('../server/data/registry-products.json', import.meta.url), JSON.stringify(out, null, 1) + '\n')
// the same states and words for the React pages
fs.writeFileSync(new URL('../src/data/productStates.generated.ts', import.meta.url), statesTs(out))
console.log(`registry-products.json: ${out.products.length} products, sha ${out.sha256.slice(0, 12)}`)

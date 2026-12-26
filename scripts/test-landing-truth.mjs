// Landing truth on gullylabs.xyz (audit 2026-12-23). A card line or a count is never typed against its source:
//   - the kre8 card said "launching on Kinetiq Elysium" while kre8's coin launch chains are Base, BNB Chain and Robinhood
//     Chain and the registry has kre8 live on no chain: a card line names a chain only when the registry says the product
//     is live on it;
//   - "Verify a contract" is Soon exactly while the registry marks verify.gullylabs.xyz planned (the menu reads it);
//   - Gully Security's "seven mainnets" is the scanner's own chain list (server/security/chains.mjs), counted here.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { CHAINS } from '../server/security/chains.mjs'

const text = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8')
const json = (p) => JSON.parse(text(p))
const list = json('../server/data/labs-products.json')
const registry = json('../server/data/registry-products.json')
const reach = json('./design/reach.json')

// Every name a card line could use for a chain, by registry chain id.
const CHAIN_WORDS = {
  8453: [/\bBase\b/], 56: [/\bBNB\b/, /\bBSC\b/], 4663: [/\bRobinhood\b/], 99901: [/\bElysium\b/, /\bKinetiq\b/], 6714: [/\bAnubis\b/],
  1: [/\bEthereum\b/], 42161: [/\bArbitrum\b/], 7878787: [/\bMorion\b/], 'solana-mainnet': [/\bSolana\b/], 999: [/\bHyperEVM\b/],
}

test('a product card names a chain only when the registry says the product is live on it', () => {
  for (const p of list.products) {
    if (!p.registry || !p.line) continue
    const r = registry.products.find((x) => x.id === p.registry)
    const live = new Set((r?.liveChains ?? []).map(String))
    for (const [id, words] of Object.entries(CHAIN_WORDS)) {
      if (live.has(id) || p.registry === 'morion' || p.registry === 'multisig') continue // Morion and Morion Safe carry the chain's name as their own
      for (const w of words) assert.doesNotMatch(p.line, w, `${p.id}: "${p.line}" names a chain the registry does not list as live for ${p.registry}`)
    }
  }
  const kre8 = list.products.find((p) => p.id === 'kre8')
  assert.doesNotMatch(kre8.line, /Elysium/)
  // the blog theme carries the same line
  assert.doesNotMatch(text('../ghost/theme/gully/partials/links/products.hbs'), /launching on Kinetiq Elysium/)
})

test('"Verify a contract" is Soon exactly while the registry marks verify.gullylabs.xyz planned', () => {
  const host = registry.labs.hosts.find((h) => h.url === 'https://verify.gullylabs.xyz/')
  assert.ok(host, 'verify.gullylabs.xyz is a registry host')
  const row = reach.required.find((r) => r.id === 'verify')
  assert.equal(row.soon === true, host.planned === true, 'scripts/design/reach.json `soon` for verify must follow the registry `planned` flag')
})

test('Gully Security says as many mainnets as the scanner accepts', () => {
  const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve']
  const mainnets = Object.values(CHAINS).filter((c) => !/sepolia|testnet|devnet/i.test(`${c.key} ${c.name}`))
  const about = text('../src/pages/hub/hubData.ts').split('\n').find((l) => l.includes('Automated security scans of any smart contract on'))
  assert.ok(about, 'the Gully Security blurb')
  const said = about.match(/smart contract on (\w+) mainnets/)?.[1]
  assert.equal(said, WORDS[mainnets.length], `the blurb says "${said}" and the scanner accepts ${mainnets.length}: ${mainnets.map((c) => c.name).join(', ')}`)
})

test('"Join the team" on the home page: the portal\'s own words, one link to the public jobs page, no typed count', async () => {
  const { JOIN_JOBS, JOIN_URL, renderHomeV2 } = await import('../server/home-v2.mjs')
  const portal = text('../team/server/join.mjs')
  for (const [, line] of JOIN_JOBS) assert.ok(portal.includes(`'${line}'`), `the team portal has no job called "${line}"`)
  assert.equal(JOIN_URL, 'https://team.gullylabs.xyz/apply')
  const html = renderHomeV2('', { doc: null, menu: null, products: list.products })
  const section = html.match(/<section class="sec" id="join">[\s\S]*?<\/section>/)?.[0]
  assert.ok(section, 'the page body has the section')
  assert.ok(section.includes(`href="${JOIN_URL}"`))
  assert.doesNotMatch(section.replace(/<[^>]+>/g, ' '), /\d/, 'the number of open jobs is read live, never typed')
  assert.ok(!html.includes('https://team.gullylabs.xyz/signin'), 'the menus link to the jobs page, not to the sign-in page')
})

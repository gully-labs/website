// /downloads, /explain, /ai-tools (server/extra-pages.mjs): whole pages from the server, kit rules kept.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import crypto from 'node:crypto'
import { renderAiTools, renderDownloads, renderExplain } from '../server/extra-pages.mjs'
import { downloadsManifest } from '../server/downloads.mjs'

const head = '<title>t</title>'
test('the downloads kit copy is byte-identical to its SHA256SUMS', () => {
  const dir = new URL('../server/vendor/gully-downloads/', import.meta.url)
  for (const line of fs.readFileSync(new URL('SHA256SUMS', dir), 'utf8').trim().split('\n')) {
    const [sum, name] = line.trim().split(/\s+\*?/)
    assert.equal(crypto.createHash('sha256').update(fs.readFileSync(new URL(name, dir))).digest('hex'), sum, name)
  }
})
test('/downloads: every group, coming soon items carry no store link or badge, live files carry a checksum', () => {
  const html = renderDownloads(head)
  const m = downloadsManifest()
  for (const g of m.groups) assert.ok(html.includes(`id="dl-${g.id}"`), g.id)
  for (const card of html.split('<article').slice(1).filter((c) => c.includes('data-state="soon"'))) {
    assert.ok(!/gdl-btn|gdl-badge/.test(card), 'a soon card has no download button or badge')
  }
  for (const it of m.groups.flatMap((g) => g.items).filter((i) => i.file && i.state !== 'soon')) assert.ok(html.includes(it.sha256), it.id)
  assert.equal((html.match(/<h1[\s>]/g) ?? []).length, 1)
  assert.ok(html.includes('application/ld+json'))
})
// The explainer is live on askzayden.xyz (mainnet chains); this page opens it and has no form of its own, whatever the
// server flag of the older test network explainer says (owner 2026-12-02: no test network on this site).
test('/explain: opens the live explainer, with no form and no script, flag on or off', () => {
  const old = process.env.AI_EXPLAIN_TX
  for (const flag of ['0', '1']) {
    process.env.AI_EXPLAIN_TX = flag
    const html = renderExplain(head)
    assert.ok(html.includes('https://askzayden.xyz/explain') && !html.replace(/<header[\s\S]*<\/header>|<nav[\s\S]*?<\/nav>/g, '').includes('Coming soon'), `flag ${flag}`)
    // (the site footer's one labelled "Gully Chain · Testnet" link group is the same on every page; the page itself has none)
    assert.ok(!/id="xform"|<form|<input|\/gl-kit\/explain\.js|test\s?net/i.test(html.replace(/<footer[\s\S]*<\/footer>/, '').replace(/^[\s\S]*<main/, '<main')), `flag ${flag}: no form, script or test-network wording`)
  }
  if (old === undefined) delete process.env.AI_EXPLAIN_TX; else process.env.AI_EXPLAIN_TX = old
})
test('/ai-tools: every tool says Live or Coming soon; nothing unpublished is offered as an install that works today', () => {
  const html = renderAiTools(head)
  assert.ok(html.includes('Coming soon') && html.includes('Live'))
  assert.ok(html.includes('Not on npm yet'))
  assert.ok(html.includes('https://mcp.askzayden.xyz/mcp') && !/Gully MCP|Gully CLI|gully-mcp|Gully Dev Copilot/.test(html), 'the MCP server that is live, under its own name')
  assert.ok(!/admin\.|internal|e2e/i.test(html.slice(html.indexOf('<main>'), html.indexOf('</main>'))))
})
// Audit 2026-12-22: /downloads sold retired products' packages. Every npm item that can be installed is a published package of
// the Gully registry, and nothing on the page names a retired product or an old address.
test('/downloads: live npm packages come from the registry; no retired product or old address', () => {
  const m = downloadsManifest()
  const { npm } = JSON.parse(fs.readFileSync(new URL('../.stack/snapshot.json', import.meta.url), 'utf8'))
  const published = new Set(Object.values(npm).flat().filter((p) => p.published).map((p) => p.package))
  const live = m.groups.flatMap((g) => g.items).filter((i) => i.platform === 'npm' && i.state !== 'soon')
  assert.ok(live.length > 0)
  for (const i of live) assert.ok(published.has(i.name), `${i.name} is not a published package in the registry`)
  const { products } = JSON.parse(fs.readFileSync(new URL('../server/data/registry-products.json', import.meta.url), 'utf8'))
  const body = renderDownloads(head).match(/<main>[\s\S]*<\/main>/)[0]
  for (const p of products.filter((x) => x.status === 'retired')) assert.ok(!body.includes(p.name), `${p.name} is retired`)
  assert.ok(!/Gully (Pay|ID|RPC|AI|Multisig)\b|gully(id|pay|rpc|ai|chain|multisig)\.xyz/i.test(body), 'an old name or address')
})

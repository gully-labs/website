// /downloads comes from the registry (owner 2026-12-21: the page was a hand list with old names and packages that are
// not on npm). Blocking: node --test scripts/test-downloads.mjs
//   packages   exactly the registry's packages of products that are not retired: a version on npm = a card with that
//              version; no version = "Coming soon", no link
//   apps       no app of ours is in a store: no store badge and no store link anywhere; an app is "Coming soon"
//   names      no old product name, no retired product, no package from the old hand list
//   hand list  the page has no list of its own: server/data/gully-downloads.json is gone, and a product or package added
//              to the registry copy shows on the page without another edit
import './_retired-env.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { renderDownloads } from '../server/extra-pages.mjs'

const REG = JSON.parse(fs.readFileSync(new URL('../server/data/registry-products.json', import.meta.url), 'utf8'))
const html = renderDownloads('<title>Downloads</title>')
const main = html.slice(html.indexOf('<main'), html.indexOf('</main>'))
const text = main.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
const open = REG.products.filter((p) => p.status !== 'retired')
const cards = main.split('<article').slice(1).map((c) => c.split('</article>')[0])
const card = (name) => cards.find((c) => c.includes(`>${name}</h3>`))

test('no old product name, no retired product, no package from the old hand list', () => {
  for (const old of Object.keys(REG.oldNames)) assert.ok(!new RegExp(`\\b${old}\\b`).test(text), `the page says "${old}"`)
  for (const p of REG.products.filter((x) => x.status === 'retired')) assert.ok(!text.includes(p.name), `the page names ${p.name}, which is retired`)
  for (const gone of ['@gullylabs/core-sdk', '@gullylabs/core-cli', '@gullylabs/create-core-app', '@gullylabs/chain', '@gullylabs/cli', 'Gully Lens', 'gullyai.xyz', 'gullychain.xyz', 'gullypay.xyz', 'HolderMaps']) assert.ok(!main.includes(gone), `the page still has ${gone}`)
})

test('every package is the registry\'s: on npm = its version and an npm link; not on npm = Coming soon and no link', () => {
  const want = open.flatMap((p) => (p.packages ?? []).map((k) => ({ ...k, product: p.name })))
  assert.ok(want.length >= 20, 'the registry copy lists the packages (run scripts/sync-registry-products.mjs)')
  for (const k of want) {
    const c = card(k.name)
    assert.ok(c, `${k.name} (${k.product}) is in the registry and not on the page`)
    if (k.version) {
      assert.match(c, /data-state="live"/, `${k.name}: on npm`)
      assert.ok(c.includes(`Version ${k.version}`), `${k.name}: shows ${k.version}`)
      assert.ok(c.includes(`href="https://www.npmjs.com/package/${k.name}"`), `${k.name}: links to npm`)
    } else {
      assert.match(c, /data-state="soon"/, `${k.name} is not on npm: Coming soon`)
      assert.ok(!/href="https:\/\/www\.npmjs\.com|gdl-btn|gdl-code/.test(c), `${k.name} is not on npm: no link and no install line`)
    }
  }
  // and nothing else: every npm card on the page is a registry package
  const names = new Set(want.map((k) => k.name))
  for (const c of cards.filter((x) => x.includes('data-platform="npm"'))) { const n = />([^<]+)<\/h3>/.exec(c)[1]; assert.ok(names.has(n), `${n} is on the page and not in the registry`) }
})

test('stores: no badge and no store link; every app card is Coming soon', () => {
  const apps = cards.filter((c) => /data-platform="(ios|android|chrome|edge|firefox|safari|macos|windows|linux|vscode)"/.test(c))
  assert.ok(!/gdl-badge|badges\//.test(main) && !/<img/.test(cards.join('')), 'a store badge')
  assert.ok(!/apps\.apple\.com|play\.google\.com|chromewebstore\.google\.com|addons\.mozilla\.org|microsoftedge\.microsoft\.com|marketplace\.visualstudio\.com/.test(html), 'a store link')
  assert.ok(apps.length >= 1, 'the registry lists apps that wait on a store')
  for (const c of apps) { assert.match(c, /data-state="soon"/); assert.match(c, /Not available yet/); assert.ok(!/gdl-btn/.test(c)) }
  assert.ok(!/Download on the App Store|Get it on Google Play/.test(html))
})

test('files carry a checksum and belong to a product of the registry', () => {
  const F = JSON.parse(fs.readFileSync(new URL('../server/data/download-files.json', import.meta.url), 'utf8')).files
  for (const [id, list] of Object.entries(F)) {
    assert.ok(open.some((p) => p.id === id), `${id} is not an open product of the registry`)
    for (const f of list) { assert.match(f.url, /^https:\/\//); assert.match(f.sha256, /^[0-9a-f]{64}$/); assert.ok(main.includes(f.sha256), `${f.name}: the page shows its checksum`) }
  }
})

test('agent skills, MCP servers and bots are the registry\'s, with their state', () => {
  for (const p of open) {
    if (p.skill?.status === 'live') assert.ok(main.includes(p.skill.install), `${p.name}: the skill pack's install line`)
    else if (p.skill) assert.ok(!main.includes(p.skill.install), `${p.name}: the skill pack is not live, so no install line`)
    if (p.mcp) assert.ok(main.includes(new URL(p.mcp).host), `${p.name}: its MCP server`)
    for (const b of p.bots ?? []) assert.ok(main.includes(`https://t.me/${b.username}`), `${p.name}: @${b.username}`)
  }
})

test('no hand list: the old manifest is gone and a new registry package shows without another edit', async () => {
  assert.ok(!fs.existsSync(new URL('../server/data/gully-downloads.json', import.meta.url)), 'server/data/gully-downloads.json is the old hand list')
  const src = fs.readFileSync(new URL('../server/downloads.mjs', import.meta.url), 'utf8') + fs.readFileSync(new URL('../server/extra-pages.mjs', import.meta.url), 'utf8').split('export function renderExplain')[0] + fs.readFileSync(new URL('../server/pages-v3.mjs', import.meta.url), 'utf8').split('/downloads ---')[1].split('/ai-tools ---')[0]
  for (const p of open.filter((x) => x.packages)) {
    for (const k of p.packages) assert.ok(!src.includes(k.name), `${k.name} is typed into the page code`)
    if (p.id !== 'gully-labs') assert.ok(!new RegExp(`['"\`>]${p.name}['"\`<]`).test(src), `${p.name} is typed into the page code`)
  }
  const { downloadsManifest } = await import('../server/downloads.mjs')
  const reg = structuredClone(REG)
  reg.products.push({ id: 'newthing', name: 'Newthing', status: 'live', links: { developer: 'https://docs.newthing.example' }, packages: [{ name: '@newthing/sdk', version: '1.2.3' }, { name: '@newthing/later', version: null }] })
  reg.products.find((p) => p.id === 'cairn').status = 'retired'
  const m = downloadsManifest(reg)
  const g = m.groups.find((x) => x.id === 'newthing')
  assert.deepEqual(g.items.map((i) => [i.name, i.state, i.version ?? null]), [['@newthing/sdk', 'live', '1.2.3'], ['@newthing/later', 'soon', null]])
  assert.ok(!m.groups.some((x) => x.id === 'cairn'), 'a retired product leaves the page')
  assert.equal(m.groups.find((x) => x.id === 'gully-core').items.length, REG.products.find((p) => p.id === 'gully-core').packages.length)
})

test('one h1, a count that is true, and the page data for crawlers lists the same packages', () => {
  assert.equal((html.match(/<h1[\s>]/g) ?? []).length, 1)
  const live = cards.filter((c) => /data-state="live"/.test(c)).length
  assert.ok(new RegExp(`\\b${live} available today`).test(text), `the intro says how many are available (${live})`)
  assert.ok(html.includes('application/ld+json'))
  const build = fs.readFileSync(new URL('./build-page-content.mjs', import.meta.url), 'utf8')
  assert.ok(!build.includes('gully-downloads.json') && build.includes('downloadsManifest'), 'build-page-content.mjs reads the same manifest')
})

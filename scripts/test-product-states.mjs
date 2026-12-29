// UX audit Dec 24, L20: Morion was "Launching" on the home page, "Coming online" on /projects and "Testnet live" in the
// docs. BLOCKING: every page takes a product's state from the Gully registry and says it in one of four words
// (server/product-state.mjs: Live, Launching, Soon, Retired). The pages are drawn here and compared product by product.
// Run: node --test scripts/test-product-states.mjs
import './_retired-env.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import { STATE_WORD, productStates, stateWord, statesTs } from '../server/product-state.mjs'
import { renderCorporate } from '../server/corporate.mjs'
import { renderProjects } from '../server/landing.mjs'
import { renderDocsHomeV2 } from '../server/docs-v2.mjs'
import { renderDocsHome } from '../server/docs-home.mjs'
import { PRODUCTS } from '../server/labs-stats.mjs'
import { homeFacts } from './fixtures/home-facts.mjs'
import { STATUS_WORD, chipOf } from '../server/landing-graphs.mjs'
import { SURFACES } from '../server/hub.mjs'

const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const text = (html) => html.replace(/<svg[\s\S]*?<\/svg>|<i [^>]*><\/i>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
const registry = JSON.parse(read('server/data/registry-products.json'))
const WORDS = Object.values(STATE_WORD)
/** Card key on /projects -> registry id. */
const KEY = { id: 'gully-id', pay: 'gully-pay', chain: 'morion', rpc: 'gully-rpc', security: 'gully-security', studio: 'icekut', ai: 'gully-ai', core: 'gully-core', multisig: 'multisig', kre8: 'kre8', swoop: 'swoop', cairn: 'cairn' }

test('four words, and every registry state is one of them', () => {
  assert.deepEqual(WORDS, ['Live', 'Launching', 'Soon', 'Retired'])
  const states = productStates(registry)
  assert.equal(Object.keys(states).length, registry.products.length)
  assert.throws(() => productStates({ products: [{ id: 'x', status: 'beta' }] }), /beta/)
})

test('the React pages carry the same states as the server', () => {
  assert.equal(read('src/data/productStates.generated.ts'), statesTs(registry), 'run: node scripts/sync-registry-products.mjs <gully-ops>')
})

test('one product, one word: home, /projects (tiles and map), both docs homes and the header menus agree', async () => {
  const said = new Map() // registry id -> { page: word }
  const say = (id, page, word) => said.set(id, { ...(said.get(id) ?? {}), [page]: word })

  // the header menus are inside the home page: only a product that is not live shows a chip there
  const home = await renderCorporate('<title>t</title>', { doc: { generatedAt: new Date().toISOString(), products: PRODUCTS.map((p) => ({ figures: [], ...p })), totals: [], events: [], issues: [], facts: homeFacts() }, analytics: false })
  for (const p of PRODUCTS) {
    const cards = [...home.matchAll(/<(a|button|div|li|article)\b[^>]*class="[^"]*pcard[^"]*"[\s\S]*?<\/\1>/g)].map((m) => m[0]).filter((c) => c.includes(`<b>${p.name}</b>`))
    assert.ok(cards.length, `${p.name} has no card`)
    // A home card names a part ("Swaps live", "Cards: Soon"); those words follow the part's own state in the registry's sync
    // files (test-facts.mjs). A chip without a part is about the whole product and says the registry's word.
    for (const c of cards) for (const w of [...c.matchAll(/<span class="chip[^>]*>([^<]*)<\/span>/g)].map((m) => m[1])) {
      if (WORDS.includes(w)) say(p.registry, 'home', w)
      else assert.match(w, /^[A-Z][\w -]*( live|: (Soon|Paused|Off|Beta|testnet))$|^(Beta|Partial)$/, `${p.name}: "${w}"`)
    }
    const row = [...home.matchAll(/<a href="[^"]*"[^>]*title="[^"]*"><span class="ib mark">[\s\S]*?<\/a>/g)].map((m) => text(m[0])).find((t) => t === p.name || WORDS.some((w) => t === `${p.name} ${w}`))
    if (row) say(p.registry, 'menu', row.slice(p.name.length).trim() || 'Live')
  }

  const projects = await renderProjects('<title>t</title>', { hub: null, products: null, live: null, stats: null })
  for (const [, key, fb] of projects.matchAll(/data-p="([\w-]+)"[\s\S]*?data-fb="([^"]*)"/g)) if (KEY[key]) say(KEY[key], 'projects', fb)
  const stages = JSON.parse(projects.match(/id="boot">([\s\S]*?)<\/script>/)[1]).stages
  for (const [key, word] of Object.entries(stages)) if (KEY[key]) say(KEY[key], 'map', word)

  for (const [page, html] of [['docs', renderDocsHomeV2('', { analytics: false })], ['docs-old', renderDocsHome('', { analytics: false })]])
    for (const [, id, card] of html.matchAll(/data-product="([\w-]+)"([\s\S]*?class="chip[\s\S]*?<\/span>)/g)) say(id, page, WORDS.find((w) => text(card).endsWith(w)))

  const wrong = []
  for (const [id, pages] of said) for (const [page, word] of Object.entries(pages)) if (word !== stateWord(id)) wrong.push(`${id} on ${page}: "${word}", the registry says "${stateWord(id)}"`)
  assert.deepEqual(wrong, [])
  for (const id of ['morion', 'kre8', 'icekut', 'gully-core']) assert.ok(Object.keys(said.get(id) ?? {}).length >= 3, `${id} is compared on at least three pages: ${JSON.stringify(said.get(id))}`)
})

test('the news list and the roadmap use the same words', async () => {
  const H = await import('../src/pages/hub/hubData.ts')
  for (const n of H.LATEST) assert.ok(WORDS.includes(n.state), `${n.name}: ${n.state}`)
  assert.equal(H.LATEST.find((n) => n.key === 'studio').state, stateWord('icekut'))
  for (const p of H.HUB_PRODUCTS) assert.equal(H.STATUS_LABEL[p.status], stateWord(KEY[p.key]), p.name)
  const road = read('src/docs/pages/Roadmap.tsx')
  assert.match(road, /title="Morion" status=\{PRODUCT_STATE\.morion\}/)
  assert.ok(!/TESTNET LIVE|IN PROGRESS|PLANNED/.test(road))
})

test('a service that belongs to a product that is not open says the product\'s word', () => {
  for (const s of SURFACES.filter((x) => x.comingSoon)) assert.ok(s.product && productStates(registry)[s.product] !== 'live', `${s.key}: the registry calls it live, take comingSoon off`)
  assert.equal(chipOf({ services: [{ key: 'chain-site', state: 'coming', stage: stateWord('morion') }] }, ['chain-site']).word, stateWord('morion'))
  assert.equal(STATUS_WORD.coming, STATE_WORD.soon)
})

test('the browser scripts carry the same words, and no old one is left', () => {
  assert.doesNotMatch(read('public/corp/home-v2.js'), /'Live'|'Launching'|Coming soon/, 'the home script has no state word: the server sends them')
  for (const f of ['public/corp/shelf.js']) {
    const w = read(f).match(/const WORDS? = (\{ live[^}]*\})/)[1]
    for (const k of ['live', 'launching', 'soon']) assert.match(w, new RegExp(`${k}: '${STATE_WORD[k]}'`), `${f}: ${k}`)
  }
  for (const f of ['server/landing.mjs', 'server/landing-graphs.mjs', 'server/docs-v2.mjs', 'server/docs-home.mjs', 'server/gully-core-derive.mjs', 'src/pages/hub/hubData.ts', 'src/terminal/kit.tsx', 'src/pages/developers/PublicOverview.tsx', 'scripts/build-page-content.mjs', 'server/data/page-content.json'])
    assert.ok(!/'Coming'|"Coming"|Coming online|Open beta|'In build'|"In build"|'Planned'|"Planned"/.test(read(f)), `${f} has a state word of its own`)
})

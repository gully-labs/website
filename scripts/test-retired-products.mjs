// Audit 2026-12-22: HolderMaps was retired in the registry and still shown as LIVE on /projects, /services and the product menu.
// A product the registry calls retired is in no product list, and its old page opens its new home.
//   npm run test:retired-products
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { features } from '../src/content/features.ts'
import { knowledgeView } from '../server/ask-knowledge.mjs'
import { findRetired } from './lib/retired-names.mjs'
import { TESTNET_PRODUCT_URLS, movedPageUrl } from '../server/hosts.mjs'

const read = (f) => JSON.parse(fs.readFileSync(new URL(f, import.meta.url), 'utf8'))
const content = read('../server/data/page-content.json')
const retired = read('../server/data/registry-products.json').products.filter((p) => p.status === 'retired').map((p) => p.name)

const strings = (v) => (typeof v === 'string' ? [{ text: v }] : v && typeof v === 'object' ? Object.values(v).flatMap(strings) : [])

test('no product list of the site names a retired product', () => {
  assert.ok(retired.includes('HolderMaps') && retired.includes('Gully Chain'))
  const lists = { product: content.product, hub: content.hub, landing: content.landing.products, services: content.services, projects: content.body['/projects'], servicesPage: content.body['/services'] }
  for (const [where, v] of Object.entries(lists)) {
    assert.ok(v, `${where} is in the page content`)
    for (const name of retired) assert.ok(!JSON.stringify(v).includes(name), `${where} names ${name}`)
    // and as people write them: HolderMaps is also "Holder Map" (2026-12-25)
    assert.deepEqual(findRetired(strings(v)).filter((x) => / shows HolderMaps;/.test(x)), [], where)
  }
})
test('the old HolderMaps product page opens the holder map in Zayden; live product pages stay', () => {
  assert.equal(movedPageUrl('/products/holders'), 'https://askzayden.xyz/x/holders')
  assert.equal(movedPageUrl('/products/security'), null)
  assert.ok(!Object.hasOwn(TESTNET_PRODUCT_URLS, 'holders'))
})
test('Morion reads as open to developers with its mainnet closed, never as "not live"', () => {
  const text = JSON.stringify([content.product, content.landing, content.body['/ecosystem']])
  assert.ok(!/network is not live|not live yet/i.test(text))
})
// Release review 2026-12-23: /services proved its work with Gully Quests (it ran on the retired test network), Zayden's page
// linked a closed offer on gullychain.xyz and still said Gully Pay, and the light /ask title was dark on dark.
test('/services shows no quests from the retired test network', () => {
  for (const v of [content.body['/services'], content.services]) assert.ok(!/Gully Quests/.test(JSON.stringify(v)))
})
test('no feature people can use today links to a retired host', () => {
  const bad = features.filter((f) => ['live', 'beta', 'testnet'].includes(f.status) && /\/\/([a-z0-9-]+\.)*(gullychain|gullyscan|gullystudio|holdermaps)\.xyz/.test(f.url)).map((f) => f.id)
  assert.deepEqual(bad, [])
})
test('what Zayden knows lists the payment product as Tendra', () => {
  assert.equal(knowledgeView({ chunks: [] }).products.find((p) => p.id === 'pay').name, 'Tendra')
})
test("Zayden's own colours set the text colour too, so a title never takes the page's light-mode ink", () => {
  assert.match(fs.readFileSync(new URL('../src/brand/GullyAiBrand.tsx', import.meta.url), 'utf8'), /data-product-brand="gullyai" className=\{`text-ink /)
})
test('/services: the case cards fill their rows, no card alone on the last one', () => {
  const src = fs.readFileSync(new URL('../src/terminal/sections.tsx', import.meta.url), 'utf8')
  const css = fs.readFileSync(new URL('../src/terminal/terminal.css', import.meta.url), 'utf8')
  const cards = src.slice(src.indexOf('const cases:'), src.indexOf('  ]\n', src.indexOf('const cases:'))).match(/\{ slug: '/g).length
  const cols = /\.gt-cases \{[^}]*grid-template-columns: repeat\((\d+), minmax\(0, 1fr\)\)/.exec(css)
  assert.ok(cols, 'the grid names its number of columns')
  assert.equal(cards % Number(cols[1]), 0, `${cards} cards in ${cols?.[1]} columns`)
})
test('/projects: Cairn has the registry status, as on the home page', () => {
  const st = read('../server/data/registry-products.json').products.find((p) => p.id === 'cairn').status
  const card = content.landing.newAndComing?.find((x) => x.key === 'cairn') ?? JSON.parse(/\{"key":"cairn","name":"Cairn price feeds"[^}]*\}/.exec(JSON.stringify(content))[0])
  assert.equal(card.state.toLowerCase(), st)
  assert.match(fs.readFileSync(new URL('../server/landing.mjs', import.meta.url), 'utf8'), /key: 'cairn'[^}]*label: stateWord\('cairn'\)/)
})

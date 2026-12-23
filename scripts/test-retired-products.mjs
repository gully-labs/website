// Audit 2026-12-22: HolderMaps was retired in the registry and still shown as LIVE on /projects, /services and the product menu.
// A product the registry calls retired is in no product list, and its old page opens its new home.
//   npm run test:retired-products
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { TESTNET_PRODUCT_URLS, movedPageUrl } from '../server/hosts.mjs'

const read = (f) => JSON.parse(fs.readFileSync(new URL(f, import.meta.url), 'utf8'))
const content = read('../server/data/page-content.json')
const retired = read('../server/data/registry-products.json').products.filter((p) => p.status === 'retired').map((p) => p.name)

test('no product list of the site names a retired product', () => {
  assert.ok(retired.includes('HolderMaps') && retired.includes('Gully Chain'))
  const lists = { product: content.product, hub: content.hub, landing: content.landing.products, services: content.services, projects: content.body['/projects'], servicesPage: content.body['/services'], partners: content.body['/partners'] }
  for (const [where, v] of Object.entries(lists)) {
    assert.ok(v, `${where} is in the page content`)
    for (const name of retired) assert.ok(!JSON.stringify(v).includes(name), `${where} names ${name}`)
  }
})
test('the old HolderMaps product page opens the holder map in Zayden; live product pages stay', () => {
  assert.equal(movedPageUrl('/products/holders'), 'https://askzayden.xyz/x/holders')
  assert.equal(movedPageUrl('/products/security'), null)
  assert.ok(!Object.hasOwn(TESTNET_PRODUCT_URLS, 'holders'))
})
test('Morion reads as open to developers with its mainnet closed, never as "not live"', () => {
  const text = JSON.stringify([content.product, content.landing, content.body['/partners'], content.body['/ecosystem']])
  assert.ok(!/network is not live|not live yet/i.test(text))
})

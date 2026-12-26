// The products the Telegram bot shows, as data (the screens are in telegram-products.mjs).
//
// One source per fact: which products exist, their names, state words and links come from the Gully registry
// (server/data/registry-products.json); the one-line descriptions, the order and the rows that are not products from the
// site's own list (server/data/labs-products.json, kept equal to the registry by scripts/test-corporate.mjs). A product
// added to the registry is in the bot at the next deploy; scripts/test-telegram.mjs fails when one cannot be reached.
import fs from 'node:fs'
import { STATE_WORD } from './product-state.mjs'

const read = (f) => JSON.parse(fs.readFileSync(new URL(`./data/${f}`, import.meta.url), 'utf8'))

/** Pure: the products the bot shows, from the two files. */
export function botProducts(registry = read('registry-products.json'), site = read('labs-products.json')) {
  const order = site.products.map((p) => p.registry)
  const place = (id) => (order.includes(id) ? order.indexOf(id) : order.length)
  return registry.products
    .filter((p) => p.status !== 'retired' && !(p.id in site.excluded))
    .map((p) => {
      const own = site.products.find((x) => x.registry === p.id)
      return { id: p.id, name: p.name, line: own?.plain ?? own?.line ?? '', state: p.status, site: p.site ?? own?.href ?? null, docs: p.docs ?? null, app: p.links?.app ?? null, telegram: p.links?.telegram ?? null, bot: p.bots?.[0]?.username ?? null }
    })
    .sort((a, b) => place(a.id) - place(b.id))
}
export const PRODUCTS = botProducts()
export const productById = (id) => PRODUCTS.find((p) => p.id === id) ?? null

/** Where people apply to join: the team site, from the registry's host list. */
export const TEAM_URL = (() => {
  const h = read('registry-products.json').labs.hosts.find((x) => /^https:\/\/team\./.test(x.url) && !x.planned)
  if (!h) throw new Error('telegram-products: the team site is not an open host in the registry')
  return new URL('apply', h.url).toString()
})()

const count = (state) => PRODUCTS.filter((p) => p.state === state).length
/** "12 live, 2 launching, 1 soon". */
export const countsLine = () => ['live', 'launching', 'soon'].filter(count).map((s) => `${count(s)} ${STATE_WORD[s].toLowerCase()}`).join(', ')

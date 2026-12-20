// Turns the marketing folder's one table of backlinks and listings (Desktop\MARKETING\09-BACKLINKS-AND-LISTINGS.txt)
// into the portal's import file. It reads the table only; it never changes the marketing folder.
//   node team/scripts/marketing-listings.mjs "C:\Users\Admin\Desktop\MARKETING" > listings.json
// Then, on the box:  docker exec -i gully-team node team/server/import-cli.mjs < listings.json
// Rows with no usable URL, a retired product, or a status that says "do not submit" are left out and listed on stderr.
import fs from 'node:fs'
import path from 'node:path'

// Older names in the table mean the renamed product (registry, 2026-12-18). Gully Chain is retired: no listing work.
const PRODUCT = { routerhouse: 'routerhouse', 'gully core': 'gullycore', cairn: 'cairn', 'gully labs': 'gullylabs', peddleswap: 'peddleswap', peddles: 'peddles', 'gully id': 'oriden', oriden: 'oriden', 'gully ai': 'zayden', zayden: 'zayden', 'gully pay': 'gullypay', tendra: 'gullypay', 'gully rpc': 'gullyrpc', railhaus: 'gullyrpc', kre8: 'kre8', 'swoop ads': 'swoop', morion: 'morion', 'morion safe': 'morionsafe', icekut: 'icekut', holdermaps: 'holdermaps' }

export function parseListings(text) {
  const listings = []
  const left = []
  for (const line of text.split(/\r?\n/)) {
    const c = line.split(' | ').map((x) => x.trim())
    if (c.length < 6 || c[0] === 'PRODUCT') continue
    const [name, siteName, url, status, , pack] = c
    const product = PRODUCT[name.toLowerCase()]
    if (!product) { left.push(`${name}: ${siteName} (no such product now)`); continue }
    if (!/^https?:\/\/[^\s]+$/.test(url)) { left.push(`${name}: ${siteName} (no URL in the table)`); continue }
    if (/not applicable|do not submit/i.test(status)) { left.push(`${name}: ${siteName} (${status})`); continue }
    listings.push({ product, siteName: siteName.slice(0, 120), site: url, submitUrl: url, kind: /github\.com/.test(url) ? 'pull request' : 'directory', source: `MARKETING 09-BACKLINKS-AND-LISTINGS.txt; pack ${pack}; status there: ${status}`.slice(0, 200) })
  }
  return { listings, left }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1'))) {
  const dir = process.argv[2]
  if (!dir) { console.error('usage: node team/scripts/marketing-listings.mjs <MARKETING folder>'); process.exit(2) }
  const { listings, left } = parseListings(fs.readFileSync(path.join(dir, '09-BACKLINKS-AND-LISTINGS.txt'), 'utf8'))
  for (const l of left) console.error('left out:', l)
  console.error(`${listings.length} rows`)
  process.stdout.write(JSON.stringify({ listings }, null, 1))
}

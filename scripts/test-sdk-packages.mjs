// Blocking (SDK table 2026-12-20, fix item 7): the tracker, widget and Holder Map clients ship as ONE package,
// @gullylabs/widgets, with the entries /tracker, /widget and /holders. The three old one-package names are not an install
// line or an import anywhere a person or an AI agent reads: docs pages, the feature catalog, llms.txt, llms-full.txt and the
// HTML the server sends for /integrate before scripts run (a crawler gets the install line there).
//   npm run test:sdk-packages
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8')
const OLD = /@gullylabs\/(?:tracker|holders|widget(?!s))(?![\w-])/g
// the changelog keeps the names a past release shipped under
const HISTORY = new Set(['src/docs/pages/Changelog.tsx'])
const walk = (dir) => fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : [`${dir}/${e.name}`]))

test('no page, catalog entry or llms file names the three old packages', () => {
  const files = [...walk('src').filter((f) => /\.(tsx?|json|md)$/.test(f)), 'server/seo.mjs', 'server/data/llms.txt', 'server/data/llms-full.txt', 'README.md'].filter((f) => !HISTORY.has(f))
  const hits = files.flatMap((f) => read(f).split('\n').flatMap((l, i) => (l.match(OLD) ? [`${f}:${i + 1}: ${l.trim().slice(0, 120)}`] : [])))
  // what the site's own chat answers from: the changelog is history, and the SDK repo's README says which names the package replaces
  const index = JSON.parse(read('server/data/ask-index.json'))
  for (const c of index.chunks ?? index) if (!['Changelog', 'GitHub README'].includes(c.source) && c.text.match(OLD)) hits.push(`ask-index ${c.source} ${c.url}`)
  assert.deepEqual(hits, [])
})

test('llms.txt and llms-full.txt list @gullylabs/widgets with its entries and install line', () => {
  for (const f of ['server/data/llms.txt', 'server/data/llms-full.txt']) {
    const t = read(f)
    for (const entry of ['@gullylabs/widgets/tracker', '@gullylabs/widgets/widget', '@gullylabs/widgets/holders']) assert.ok(t.includes(entry), `${f}: ${entry}`)
  }
  for (const f of ['server/data/llms.txt', 'server/data/llms-full.txt']) assert.ok(read(f).includes('npm i @gullylabs/widgets'), `${f}: install line`)
})

test('the HTML the server sends for /integrate carries the install line, and the page says the same', () => {
  const line = read('server/seo.mjs').split('\n').find((l) => l.includes("'/integrate': ["))
  assert.match(line, /npm i @gullylabs\/widgets/)
  const page = read('src/docs/pages/IntegrateDocs.tsx')
  const desc = /description="([^"]+)"/.exec(page)[1]
  assert.ok(line.includes(desc), 'server/seo.mjs and the page give the same description')
  assert.match(page, /const INSTALL = `npm i @gullylabs\/widgets\n/)
})

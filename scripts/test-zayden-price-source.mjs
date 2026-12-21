// Blocking: Zayden's API price is never typed into this site. The one source is the live feed
// https://api.askzayden.xyz/v1/pricing (field api.tokens), read by server/labs-stats.mjs (zaydenApiPrice) and served in
// GET /api/labs/stats; the home page (public/corp/home-v2.js) draws what that document says, or "Not read".
// This test fails when the price shows up as a literal in the site's own source: a dollar amount next to per-token
// wording, a number assigned to a Per1MUsd field, or today's feed values written out as "$x in" / "$y out".
//
//   node --test scripts/test-zayden-price-source.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { usdPrice, SOURCES } from '../server/labs-stats.mjs'

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..')
// The site's own source: what is built into the image and served. Fixtures and tests are not served (scripts/ is not scanned).
const DIRS = ['server', 'src', 'public', 'api', 'docs', 'openapi', 'marketing', 'ghost']
const FILES = ['index.html']
const TEXT = /\.(mjs|cjs|js|jsx|ts|tsx|json|html|css|txt|md|svg|xml|ya?ml|hbs)$/i
const SKIP = /(^|[\\/])(node_modules|dist|vendor|fonts)([\\/]|$)/

function* walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (SKIP.test(p)) continue
    if (e.isDirectory()) yield* walk(p)
    else if (TEXT.test(e.name)) yield p
  }
}
const sources = () => [...DIRS.filter((d) => fs.existsSync(path.join(ROOT, d))).flatMap((d) => [...walk(path.join(ROOT, d))]), ...FILES.map((f) => path.join(ROOT, f)).filter((f) => fs.existsSync(f))]

const PER_TOKEN = /(1\s?M tokens|million tokens|per 1\s?M\b|\/\s?1\s?M\b|per\s?MTok|\/\s?MTok)/i
const DOLLARS = /\$\s?\d+(\.\d+)?/
const FIELD = /(input|output)Per1MUsd["']?\s*[:=]\s*["']?\d/i

/** Every line of `text` that types a per-token dollar price. */
export function typedPrices(text, feedTokens) {
  const hits = []
  const today = feedTokens ? [`${usdPrice(feedTokens.inputPer1MUsd)} in`, `${usdPrice(feedTokens.outputPer1MUsd)} out`] : []
  const lines = text.split(/\r?\n/)
  lines.forEach((line, i) => {
    if (line.length > 4000) return // minified bundles and data blobs: no prose
    if (PER_TOKEN.test(line) && DOLLARS.test(line)) hits.push([i + 1, 'a dollar amount next to per-token wording'])
    else if (FIELD.test(line)) hits.push([i + 1, 'a number assigned to a Per1MUsd field'])
    else if (today.some((t) => line.includes(t))) hits.push([i + 1, "today's feed price written out"])
  })
  return hits
}

const feed = JSON.parse(fs.readFileSync(new URL('./fixtures/labs-stats/zayden-pricing.json', import.meta.url), 'utf8')).api.tokens

test('the detector catches a typed price (and passes text without one)', () => {
  const inS = usdPrice(feed.inputPer1MUsd), outS = usdPrice(feed.outputPer1MUsd)
  assert.equal(typedPrices(`<p>API: ${inS} in / ${outS} out per 1M tokens</p>`, feed).length, 1)
  assert.equal(typedPrices(`const price = '${inS} per million tokens'`, feed).length, 1)
  assert.equal(typedPrices(`const tokens = { inputPer1MUsd: ${feed.inputPer1MUsd}, outputPer1MUsd: ${feed.outputPer1MUsd} }`, feed).length, 1)
  assert.equal(typedPrices(`"outputPer1MUsd": "${feed.outputPer1MUsd}"`, feed).length, 1)
  assert.equal(typedPrices(`label = 'Pay ${outS} out'`, feed).length, 1)
  assert.equal(typedPrices('$9.99 / 1M tokens', feed).length, 1)
  assert.equal(typedPrices("const inp = num(t?.inputPer1MUsd), outp = num(t?.outputPer1MUsd)\ntext: `${usdPrice(inp)} in / ${usdPrice(outp)} out per 1M tokens`", feed).length, 0)
  assert.equal(typedPrices('Input price (USD per million tokens), a number from the provider page', feed).length, 0)
})

test('no Zayden API price is typed into the site source: it comes from the pricing feed', () => {
  const found = []
  let n = 0
  for (const f of sources()) {
    n++
    for (const [line, what] of typedPrices(fs.readFileSync(f, 'utf8'), feed)) found.push(`${path.relative(ROOT, f)}:${line}: ${what}`)
  }
  assert.ok(n > 200, `scanned only ${n} files`)
  assert.deepEqual(found, [], `a per-token price is typed in the source. Read it from ${SOURCES.zaydenPricing()} (server/labs-stats.mjs zaydenApiPrice) instead:\n${found.join('\n')}`)
})

test('the page draws the price from the board document only', () => {
  const js = fs.readFileSync(path.join(ROOT, 'public/corp/home-v2.js'), 'utf8')
  assert.ok(js.includes('p.apiPrice'), 'home-v2.js reads apiPrice from /api/labs/stats')
  assert.ok(js.includes('<b class="na">Not read</b>'), 'a failed or old read says Not read')
  assert.ok(/a\.stateLabel/.test(js), 'the sale label ("Soon, not on sale") comes from the document')
  const srv = fs.readFileSync(path.join(ROOT, 'server/labs-stats.mjs'), 'utf8')
  assert.ok(/zaydenPricing: \(\) => `\$\{env\('ZAYDEN_PRICING_API', 'https:\/\/api\.askzayden\.xyz'\)\}\/v1\/pricing`/.test(srv), 'the source is api.askzayden.xyz/v1/pricing')
})

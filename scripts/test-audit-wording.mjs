// "Not audited" wording lives in ONE place per project (owner, 2026-12-08). gullylabs.xyz has no such place: the line
// about each product's own contracts is on that product's docs (docs.gullycore.xyz/trust/, docs.gullychain.xyz/contracts/,
// docs.cairnfeeds.xyz beta page, ...). So no shipped file of this repo may say that a Gully contract is not audited.
// Not this rule, and allowed below: Gully Security's own product copy (a scan is not an audit; Gully Labs has not
// audited any project), and the description of the Gully Core Trust docs page inside the manifest copy.
// Never the other way round either: nothing here may claim an audit of Gully's own contracts.
// npm run test:audit-wording
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const WORDING = /not audited|unaudited|not been audited|no external audit/i
// Shipped: the app, the server and its data, static files, the blog theme, the generators that write shipped text, README.
const SHIPPED = /^(src|server|public|blog-theme|contracts\/[^/]+\.md$|README\.md$|index\.html$|scripts\/(gen|build|sync)-)/
const SKIP = /\.(png|jpe?g|webp|gif|ico|woff2?|ttf|mp4|zip|pdf|avif)$/i
const ALLOWED = [
  // Gully Security product copy: about projects a user scans, not about Gully's contracts.
  { file: /./, line: /has not audited any project/i },
  // gullycore.xyz/manifest.json copy: the Trust docs page describes itself. The page is Gully Core's one place.
  { file: /^server\/data\/gully-core-manifest\.json$/, line: /"description": "What to trust about Gully Core:/ },
]

function files() {
  try {
    return execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 }).split('\n').filter(Boolean)
  } catch {
    // no git (a box run from an archive): walk the tree
    const out = []
    const walk = (d) => {
      for (const e of fs.readdirSync(path.join(ROOT, d), { withFileTypes: true })) {
        if (e.name === 'node_modules' || e.name === 'dist' || e.name === '.git') continue
        const rel = d ? `${d}/${e.name}` : e.name
        if (e.isDirectory()) walk(rel)
        else out.push(rel)
      }
    }
    walk('')
    return out
  }
}

export function findings(list = files()) {
  const out = []
  for (const f of list) {
    if (!SHIPPED.test(f) || SKIP.test(f)) continue
    let text
    try {
      text = fs.readFileSync(path.join(ROOT, f), 'utf8')
    } catch {
      continue
    }
    if (!WORDING.test(text)) continue
    text.split('\n').forEach((line, i) => {
      if (!WORDING.test(line)) return
      if (ALLOWED.some((a) => a.file.test(f) && a.line.test(line))) return
      out.push(`${f}:${i + 1}: ${line.trim().slice(0, 160)}`)
    })
  }
  return out
}

test('no shipped file says a Gully contract is not audited (the one place is each product\'s own docs page)', () => {
  const list = findings()
  assert.deepEqual(list, [], 'remove the wording (keep beta, testnet, signer and risk lines):\n  ' + list.join('\n  '))
})

test('the rule still bites: a planted line is found, the Gully Security line is not', () => {
  assert.ok(WORDING.test('Beta: not audited, signers run by Gully Labs.'))
  assert.ok(WORDING.test('Custodies third-party funds; unaudited.'))
  assert.ok(ALLOWED[0].line.test('A scan is not an audit and is no guarantee of safety. Gully Labs has not audited any project.'))
  assert.ok(!ALLOWED.some((a) => a.file.test('src/pages/hub/hubData.ts') && a.line.test("line: 'Beta: not audited, signers run by Gully Labs.'")))
})

test('nothing claims an audit of Gully\'s own contracts on the hub', () => {
  const hub = fs.readFileSync(path.join(ROOT, 'src/pages/hub/hubData.ts'), 'utf8')
  assert.doesNotMatch(hub, /\b(fully |is |are |been )audited\b/i)
})

// "Not audited" wording lives in ONE place per project (owner, 2026-12-08). gullylabs.xyz has no such place: the line
// about each product's own contracts is on that product's docs (docs.gullycore.xyz/trust/, docs.gullychain.xyz/contracts/,
// docs.cairnfeeds.xyz beta page, ...). So no shipped file of this repo may say that a Gully contract is not audited.
// Not this rule, and allowed below: Gully Security's own product copy (a scan is not an audit; Gully Labs has not
// audited any project), and the description of the Gully Core Trust docs page inside the manifest copy.
// Never the other way round either (owner: never claim an audit): no shipped line may say "audited" of our contracts or of
// the code they are built from. Every shipped line with the word is in SAYS_NO_CLAIM below, or it fails (2026-12-29: the Gully
// Core page said "built on PancakeSwap Infinity's audited core", and only the hub file was checked).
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

const CLAIM = /\baudited\b|\b(?:passed|completed|cleared|after) (?:an?|its|the|two|three|\d+) (?:\w+ ){0,2}audits?\b|\baudits? (?:passed|completed|by [A-Z])/i
const SAYS_NO_CLAIM = [
  { file: /./, line: /has not audited any project|has audited anything/i }, // Gully Security: says no
  { file: /^server\/ai\/explain-tx\.mjs$/, line: /FORBIDDEN = |^- Do not give advice/ }, // words Zayden may never use
  { file: /^server\/security\/source\.mjs$/, line: /\(is\|has been\)/ }, // spots a scanned repo that tells the scanner it is audited
  { file: /^server\/security\/triage\.mjs$/, line: /UNTRUSTED DATA/ }, // the same, for the reviewer model
  { file: /^server\/data\/gully-core-manifest\.json$/, line: /^\s*"audited": false,?$/ },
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

export function findings(list = files(), wording = WORDING, allowed = ALLOWED) {
  const out = []
  for (const f of list) {
    if (!SHIPPED.test(f) || SKIP.test(f)) continue
    let text
    try {
      text = fs.readFileSync(path.join(ROOT, f), 'utf8')
    } catch {
      continue
    }
    if (!wording.test(text)) continue
    text.split('\n').forEach((line, i) => {
      if (!wording.test(line)) return
      if (allowed.some((a) => a.file.test(f) && a.line.test(line))) return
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

test('no shipped file claims an audit, of our contracts or of the code they are built from', () => {
  const list = findings(files(), CLAIM, SAYS_NO_CLAIM)
  assert.deepEqual(list, [], 'never claim an audit; say what is true instead:\n  ' + list.join('\n  '))
})

test('the claim rule bites: the line of the Gully Core page and its like are found, an honest line is not', () => {
  for (const l of ["Built on PancakeSwap Infinity\u2019s audited core.", 'Our contracts are fully audited', 'It passed an external audit', 'Audit by Example Labs']) assert.ok(CLAIM.test(l) && !SAYS_NO_CLAIM.some((a) => a.file.test('src/terminal/catalog.ts') && a.line.test(l)), l)
  assert.ok(!CLAIM.test('A scan is not an audit and is no guarantee of safety.'))
  assert.ok(!CLAIM.test('Built from PancakeSwap Infinity\u2019s open-source code.'))
})

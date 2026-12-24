// Runs every scripts/test-*.mjs, one at a time, and names each one that fails.
//
//   node scripts/test-all.mjs            (after npm run build; the page tests need Chromium)
//   node scripts/test-all.mjs ask pwa    only the files whose name contains one of the words
//
// CI runs it on every pull request and on main, so a test file nobody listed by hand cannot stay red unseen.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const DIR = path.dirname(fileURLToPath(import.meta.url))
// Not test files, or not runnable here. Each needs its reason; a red test is fixed, never added.
const SKIP = {
  'test-all.mjs': 'this file',
  'test-helpers.mjs': 'shared helpers, holds no tests',
}
const LIMIT_MS = 240_000
// The Gully Core sync test checks the committed copy here; CI compares it with the live manifest in a step of its own, so a chain
// switched on elsewhere never turns a pull request red.
const env = { ...process.env, SYNC_OFFLINE: '1', GULLY_CORE_MANIFEST_URL: 'http://127.0.0.1:9/manifest.json' }

const only = process.argv.slice(2)
const files = fs.readdirSync(DIR).filter((f) => /^test-.*\.mjs$/.test(f) && !SKIP[f] && (!only.length || only.some((w) => f.includes(w)))).sort()
if (!files.length) {
  console.error('no test file matches')
  process.exit(1)
}
const red = []
for (const f of files) {
  const t0 = Date.now()
  const r = spawnSync(process.execPath, ['--test', '--test-force-exit', path.join(DIR, f)], { cwd: path.dirname(DIR), env, encoding: 'utf8', timeout: LIMIT_MS, killSignal: 'SIGKILL', maxBuffer: 64 * 1024 * 1024 })
  const ok = r.status === 0
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${f} ${Math.round((Date.now() - t0) / 1000)} s`)
  if (ok) continue
  red.push(f)
  const lines = `${r.stdout ?? ''}\n${r.stderr ?? ''}`.split('\n')
  const said = lines.filter((l) => /\bFAIL\b|✖|not ok|Error/.test(l))
  console.log((r.error ? [`  ${r.error.message}`] : []).concat((said.length ? said : lines.slice(-20)).slice(0, 25).map((l) => `  ${l.slice(0, 400)}`)).join('\n'))
}
console.log(`\n${files.length - red.length} of ${files.length} test files pass${red.length ? `. Red: ${red.join(', ')}` : ''}`)
process.exit(red.length ? 1 : 0)

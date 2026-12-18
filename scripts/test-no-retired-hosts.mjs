// Blocking: nothing in the website calls a retired Gully Chain RPC or API host (owner 2026-12-15: the Gully Chain testnet
// is retired). The testnet RPC stub answers browser preflights without allow-headers, so one call from a page logs a
// console error on every page and fails the deploy's design gate (2026-12-18). Links to Gully Chain sites are content and
// are not covered here; RPC, indexer, websocket and Sentry API hosts are.
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'

export const RETIRED = /https?:\/\/(testnet-rpc|rpc|indexer|ws|wss)\.gullychain\.xyz|wss?:\/\/[a-z0-9.-]*gullychain\.xyz|sentry\.gullychain\.xyz\/api/i

test('no code calls a retired Gully Chain RPC or API host', () => {
  const files = execFileSync('git', ['ls-files', 'src', 'server', 'public', 'api', 'index.html'], { encoding: 'utf8' })
    .split('\n')
    .filter((f) => /\.(m?[jt]sx?|html|json)$/.test(f))
    // generated knowledge for the assistant (text about history, never fetched) and the vendored Gully Core manifest
    .filter((f) => !/^server\/data\/(ask-index\.json|llms(-full)?\.txt|page-content\.json|gully-core-manifest\.json)$/.test(f))
  const hits = []
  for (const f of files) {
    let s
    try { s = fs.readFileSync(f, 'utf8') } catch { continue }
    s.split('\n').forEach((l, i) => RETIRED.test(l) && hits.push(`${f}:${i + 1}: ${l.trim().slice(0, 120)}`))
  }
  assert.deepEqual(hits, [], `retired Gully Chain hosts still referenced:\n${hits.join('\n')}`)
})

// Release gate (owner 2026-12-20): reads every product feed the hub reads, live, and fails (exit 1) when an answer lacks a
// field the hub reads, or a feed does not answer. Run before a gullylabs.xyz release: node scripts/check-labs-feeds.mjs
import { collect } from '../server/labs-stats.mjs'
import { feedContract } from '../server/labs-contract.mjs'

const raw = await collect({ samples: 0 })
const bad = feedContract(raw)
for (const b of bad) console.log(`FEED CONTRACT: ${b.path} missing (${b.url})${b.error ? `: ${b.error}` : ''}`)
console.log(bad.length ? `FEED CONTRACT: FAIL ${bad.length}` : 'FEED CONTRACT: PASS')
process.exit(bad.length ? 1 : 0)

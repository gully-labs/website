// Release gate (owner 2026-12-20): reads every product feed the hub reads, live, and fails (exit 1) when an answer lacks a
// field the hub reads, a feed does not answer, or a figure on the hub does not reconcile (it would show "—").
// Run before a gullylabs.xyz release: node scripts/check-labs-feeds.mjs
import { collect, shapeDoc } from '../server/labs-stats.mjs'
import { feedContract, heldFigures } from '../server/labs-contract.mjs'

const raw = await collect()
const bad = feedContract(raw)
for (const b of bad) console.log(`FEED CONTRACT: ${b.path} missing (${b.url})${b.error ? `: ${b.error}` : ''}`)
const held = heldFigures(shapeDoc(raw))
for (const h of held) console.log(`FIGURE NOT RECONCILED: ${h.product} ${h.key}: ${h.check ?? ''}`)
const n = bad.length + held.length
console.log(n ? `FEED CONTRACT: FAIL ${n}` : 'FEED CONTRACT: PASS (every field present, every figure reconciled)')
process.exit(n ? 1 : 0)

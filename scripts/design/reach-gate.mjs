#!/usr/bin/env node
// The reach gate as a command (scripts/design/reach-check.mjs has the rules). Run by gully-ops deploy-gully-web-v2.sh on
// the box after the new container answers, in the Playwright image; a failure puts the previous image back.
//   node scripts/design/reach-gate.mjs --base https://gullylabs.xyz [--json out.json]
// Prints one REACH row per place (where it is on desktop and on the phone), FAIL rows, and as the last line
// "REACH GATE: PASS|FAIL <n> findings". A finding must show twice (a fresh second look) before it counts.
import fs from 'node:fs'
import { chromium } from 'playwright'
import { FILES, filesCheck, reachCheck } from './reach-check.mjs'

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : process.argv[i + 1] }
const base = arg('base', 'https://gullylabs.xyz').replace(/\/$/, '')
const browser = await chromium.launch()
let r
try {
  r = await reachCheck(browser, base)
  if (r.findings.length) { const again = new Set((await reachCheck(browser, base)).findings.map((f) => f.at + f.note)); r.findings = r.findings.filter((f) => again.has(f.at + f.note)) }
} finally { await browser.close() }
let files = await filesCheck(base)
if (files.length) { await new Promise((ok) => setTimeout(ok, 5000)); files = await filesCheck(base) }
r.findings.push(...files)
console.log(`REACH files: ${FILES.length - files.length} of ${FILES.length} answer as pictures (email signature)`)
for (const t of r.table) console.log(`REACH ${t.id}: desktop ${t.desktop ?? 'MISSING'} | phone ${t.phone ?? 'MISSING'}`)
for (const f of r.findings) console.log(`FAIL ${f.at}: ${f.note}`)
if (arg('json')) fs.writeFileSync(arg('json'), JSON.stringify(r, null, 2))
console.log(`REACH GATE: ${r.findings.length ? 'FAIL' : 'PASS'} ${r.findings.length} findings, ${r.table.length} places, ${base}`)
process.exit(r.findings.length ? 1 : 0)

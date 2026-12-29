// The last look before a library goes up (team/ops/upload-library.sh runs it).
//   node team/scripts/check-upload.mjs --stage <dir> --live <manifest.json of the library in place, or - for standard input>
// Refuses a library that was not checked in the last 24 hours, one whose files are not the files its manifest lists, and
// one in which a product lost more than a third of its files with no reason in the source list ("less": "why" on the product).
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export function uploadProblems(next, live, now = Date.now()) {
  const out = []
  const age = (now - Date.parse(next.checkedAt)) / 36e5
  if (!(age >= 0 && age <= 24)) out.push('the words of this library were not checked in the last 24 hours, build it again')
  if (!Array.isArray(live?.products)) return [...out, 'the library in place was not read, so nobody knows what would go']
  for (const was of live.products) {
    const p = next.products.find((x) => x.id === was.id)
    const have = new Set((p?.items ?? []).map((i) => i.sha256))
    const gone = was.items.filter((i) => !have.has(i.sha256)).length
    if (gone * 3 > was.items.length && !p?.less?.trim()) out.push(`${was.id}: ${gone} of ${was.items.length} files would go and the source list gives no reason ("less")`)
  }
  return out
}

/** Every listed file is there with the bytes the manifest names. */
export function fileProblems(next, dir) {
  const out = []
  for (const i of next.products.flatMap((p) => p.items)) {
    const f = path.join(dir, i.file)
    if (!fs.existsSync(f)) out.push(`${i.file} is listed and not there`)
    else if (crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex') !== i.sha256) out.push(`${i.file} is not the file the manifest lists`)
  }
  return out
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = (k) => process.argv[process.argv.indexOf(k) + 1]
  const dir = arg('--stage')
  const next = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'))
  const live = JSON.parse(fs.readFileSync(arg('--live') === '-' ? 0 : arg('--live'), 'utf8'))
  const bad = [...uploadProblems(next, live), ...fileProblems(next, dir)]
  for (const b of bad.slice(0, 40)) console.error(`REFUSED: ${b}`)
  if (bad.length) process.exit(1)
  for (const p of next.products) if (p.less) console.log(`${p.id}: fewer files on purpose: ${p.less}`)
}

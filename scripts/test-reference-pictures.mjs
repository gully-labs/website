// BLOCKING: a pull request that changes a screen brings its reference pictures (scripts/design/ref-record.mjs says how).
// No browser and no git history: it reads the merged tree, so it holds on the merge commit itself.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { entry, pictureSum, RECORD, SHOTS, SOURCES, sourceSum } from './design/ref-record.mjs'

const DIR = path.dirname(RECORD)
const rec = JSON.parse(fs.readFileSync(RECORD, 'utf8'))

test('every screen with pictures names its sources, and every picture is there', () => {
  const have = [...new Set(fs.readdirSync(DIR).filter((f) => f.endsWith('.png')).map((f) => f.replace(/-\d+-(dark|light)\.png$/, '')))].sort()
  assert.deepEqual(have, Object.keys(SOURCES).sort())
  assert.deepEqual(Object.keys(rec).sort(), have, 'design/reference/sources.json')
  const gate = fs.readFileSync(new URL('./design/gl-gate.mjs', import.meta.url), 'utf8')
  for (const s of have) { assert.ok(gate.includes(`{ key: '${s}',`), `${s} is a gated screen`); for (const x of SHOTS) assert.ok(fs.existsSync(path.join(DIR, `${s}-${x}`)), `${s}-${x}`) }
})

test('no page changed without its pictures', () => {
  const behind = Object.keys(SOURCES).filter((s) => rec[s]?.sources !== sourceSum(s))
  assert.deepEqual(behind, [], `changed since their pictures were taken: ${behind.join(', ')}. Replace design/reference/<screen>-*.png after looking at them, then: node scripts/design/ref-record.mjs ${behind.join(' ')}`)
  const swapped = Object.keys(SOURCES).filter((s) => rec[s].pictures !== pictureSum(s))
  assert.deepEqual(swapped, [], `pictures replaced and not recorded: ${swapped.join(', ')}`)
})

test('the check itself: a changed page with the old pictures is refused, a reason is kept, a line ending is no change', () => {
  assert.throws(() => entry({ sources: 'a', pictures: 'p' }, 'b', 'p', null), /pictures did not/)
  assert.deepEqual(entry({ sources: 'a', pictures: 'p' }, 'b', 'p', 'comment only, no output'), { sources: 'b', pictures: 'p', same: 'comment only, no output' })
  assert.deepEqual(entry({ sources: 'a', pictures: 'p' }, 'b', 'q', null), { sources: 'b', pictures: 'q' })
  assert.equal(sourceSum('about', () => 'x\r\ny'), sourceSum('about', () => 'x\ny'))
  assert.notEqual(sourceSum('about', () => 'x'), sourceSum('about', () => 'y'))
})

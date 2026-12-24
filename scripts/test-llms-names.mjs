// Blocking: the feature catalog and the text files built from it (/llms.txt, /llms-full.txt) name the current source
// verification host and do not advertise the retired chain. Found live on 2026-12-24 on gullylabs.xyz, app. and docs.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const FILES = ['src/content/features.ts', 'server/data/llms.txt', 'server/data/llms-full.txt']
const OLD = [/verify\.gullychain\.xyz/i, /Closed: Gully Chain is retired/i, /\bGully Safe\b/]

for (const f of FILES) {
  test(`${f}: no old host or name`, () => {
    const lines = fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8').split('\n')
    const hits = lines.flatMap((l, i) => (OLD.some((r) => r.test(l)) ? [`${f}:${i + 1}: ${l.trim().slice(0, 140)}`] : []))
    assert.deepEqual(hits, [], `old names:\n${hits.join('\n')}`)
  })
}

test('the menu does not show our internal wording ("the owner approves")', () => {
  for (const f of ['server/data/home-menu.json', 'src/content/site-nav.json'])
    assert.doesNotMatch(fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'), /the owner approves/i, f)
})

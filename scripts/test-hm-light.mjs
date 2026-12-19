// HolderMaps in light mode: no white text on the white page, no black text on the dark gold (2026-12-19: "Open the full map" was blank).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
const read = (f) => fs.readFileSync(new URL(`../src/holdermaps/${f}`, import.meta.url), 'utf8')

test('the outline button inside the page follows the theme', () => {
  assert.match(read('hm.css'), /\.hm main \.hm-btn\.ghost \{ color: var\(--hm-white\) \}/)
})
test('black text never sits on the theme gold (it turns dark in light mode): the kit yellow stays', () => {
  for (const f of ['hm.css', 'hm-app.css']) for (const line of read(f).split('\n')) {
    if (/^html\[|\.hm-btn/.test(line.trim())) continue // the filled button has its own light rule
    assert.ok(!(/(?<![-\w])color: #0a0a0a/.test(line) && /background: var\(--hm-yellow\)/.test(line)), `${f}: ${line.trim().slice(0, 120)}`)
  }
})

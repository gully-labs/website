// Audit 2026-12-22 (GL6): on the light theme the tracker heatmap put dark labels on dark tiles and the gap figures read at
// 2.58:1. Figures reach AA on both themes' surfaces, and a tile's label is always the ink that reads best on it.
//   npm run test:gap-colours
import test from 'node:test'
import assert from 'node:assert/strict'
import { contrast, gapPair, readableOn } from '../src/lib/gapColours.ts'

const LIGHT = { bg: '#F1F3F8', ink: '#0E1C38', surface: '#FFFFFF' }
const DARK = { bg: '#06080D', ink: '#ffffff', surface: '#11151e' }
test('gap figures are at least 4.5:1 on the page and card of both themes', () => {
  for (const [light, t] of [[true, LIGHT], [false, DARK]]) for (const c of Object.values(gapPair(light))) for (const on of [t.bg, t.surface]) assert.ok(contrast(c, on) >= 4.5, `${c} on ${on}: ${contrast(c, on).toFixed(2)}`)
})
test('a full-colour tile carries a readable label on both themes', () => {
  for (const [light, t] of [[true, LIGHT], [false, DARK]]) for (const c of Object.values(gapPair(light))) assert.ok(contrast(c, readableOn(c, t.bg, t.ink)) >= 4.5, c)
  assert.equal(readableOn(gapPair(true).up, LIGHT.bg, LIGHT.ink), LIGHT.bg, 'a dark tile on the light theme takes the light ink')
})

// The one status mapping (server/landing-graphs.mjs chipOf): what every chip on the server-drawn pages says.
// Owner, 2026-11-28: every service card on the landing said "Down" while the services were up. The rules checked here:
//   Down only when the status source says the component is down; up with no response time is Live with plain words;
//   an unreadable source or a missed check is a neutral "Checking", never red; no chart line from invented numbers.
// Run: npm run test:status-chip
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { stripComments } from '../server/landing.mjs'
import { statusFindings } from './design/status-check.mjs'
import { board, cards, chipOf, line, mapNodes, probeState, productView, serviceView, STATUS_WORD } from '../server/landing-graphs.mjs'

const svc = (key, state, ms = null, history = []) => ({ key, name: key, state, ms, history })
const hubOf = (...services) => ({ services })
const KEYS = ['api']

test('up with a response time: Live and the time', () => {
  const c = chipOf(hubOf(svc('api', 'up', 212)), KEYS)
  assert.deepEqual([c.state, c.word, c.note, c.ms], ['live', 'Live', '212 ms', 212])
})

test('up with no response time: still Live, and it says the time was not measured', () => {
  const c = chipOf(hubOf(svc('api', 'up', null)), KEYS)
  assert.deepEqual([c.state, c.word, c.note, c.ms], ['live', 'Live', 'response time not measured', null])
})

test('degraded: some probes confirmed down, some answering', () => {
  const c = chipOf(hubOf(svc('a', 'up', 100), svc('b', 'down'), svc('c', 'up', 300)), ['a', 'b', 'c'])
  assert.deepEqual([c.state, c.word, c.note], ['degraded', 'Degraded', '2/3 answering'])
})

test('down: only when the status source says every probe is down', () => {
  const one = chipOf(hubOf(svc('api', 'down')), KEYS)
  assert.deepEqual([one.state, one.word, one.note], ['down', 'Down', 'not answering'])
  const all = chipOf(hubOf(svc('a', 'down'), svc('b', 'down')), ['a', 'b'])
  assert.deepEqual([all.state, all.note], ['down', '0/2 answering'])
})

test('unknown: a missed check, or a state this code does not know, is Checking and never Down', () => {
  for (const state of ['checking', 'unknown', 'pending', 'anything-new']) {
    const c = chipOf(hubOf(svc('api', state)), KEYS)
    assert.deepEqual([c.state, c.word], ['reading', 'Checking'], state)
  }
  // One of several being checked again, the rest answering: still Live.
  assert.equal(chipOf(hubOf(svc('a', 'up', 90), svc('b', 'checking')), ['a', 'b']).state, 'live')
  // One confirmed down and one being checked again: not "every probe down", so not Down.
  assert.equal(chipOf(hubOf(svc('a', 'down'), svc('b', 'checking')), ['a', 'b']).state, 'degraded')
})

test('fetch failed: the status source could not be read: Checking, never Down', () => {
  for (const hub of [null, undefined, {}, { services: null }]) {
    const c = chipOf(hub, KEYS)
    assert.deepEqual([c.state, c.word, c.note], ['reading', 'Checking', 'status not available right now'])
  }
  // The source answered but does not list the probe (an id mismatch): unknown, not down.
  assert.equal(chipOf(hubOf(svc('other', 'up', 50)), KEYS).state, 'reading')
})

test('a surface still being set up is Coming online; an answer from before `state` existed still reads', () => {
  assert.deepEqual([chipOf(hubOf(svc('api', 'coming')), KEYS).state, chipOf(hubOf(svc('api', 'coming')), KEYS).word], ['coming', 'Coming online'])
  assert.equal(probeState({ up: true }), 'up')
  assert.equal(probeState({ up: false }), 'down')
  assert.equal(probeState(undefined), 'unknown')
})

test('every card of the landing goes through the mapping', () => {
  const s = { key: 'keys', probes: ['api'], chart: 'latency', caption: 'Gully Labs API response time' }
  const hist = (n) => Array.from({ length: n }, (_, i) => ({ ms: 200 + i }))
  // The owner's screenshot: the API answers, with no response time on record. It was "Down · –".
  const quiet = serviceView({ hub: hubOf(svc('api', 'up', null, [{ ms: null }, { ms: null }])) }, s)
  assert.deepEqual([quiet.state, quiet.word, quiet.ms], ['live', 'Live', 'response time not measured'])
  // No series: a resting line and words, no drawn curve.
  assert.ok(!quiet.chart.includes('g-line') && quiet.chart.includes('g-rest') && quiet.chart.includes('No response times yet'), quiet.chart)
  const live = serviceView({ hub: hubOf(svc('api', 'up', 230, hist(30))) }, s)
  assert.deepEqual([live.state, live.word, live.ms], ['live', 'Live', '230 ms'])
  assert.ok(live.chart.includes('g-line'))
  const missed = serviceView({ hub: hubOf(svc('api', 'checking', null, hist(30))) }, s)
  assert.deepEqual([missed.state, missed.word], ['reading', 'Checking'])
  const down = serviceView({ hub: hubOf(svc('api', 'down', null, hist(30))) }, s)
  assert.deepEqual([down.state, down.word, down.ms], ['down', 'Down', 'not answering'])
  const unread = serviceView({ hub: null }, s)
  assert.deepEqual([unread.state, unread.word], ['reading', 'Checking'])
  assert.ok(!unread.chart.includes('g-line'))
  // Six services behind one card: one of them down is Degraded, not Down.
  const dev = { key: 'services', probes: ['a', 'b', 'c'], chart: 'latency', caption: 'x' }
  assert.equal(serviceView({ hub: hubOf(svc('a', 'up', 1), svc('b', 'down'), svc('c', 'up', 3)) }, dev).word, 'Degraded')
  // A card with no probe has no status source to disagree with.
  const bill = serviceView({ hub: null, plans: [{ name: 'Free', usd: 0 }] }, { key: 'billing', probes: [], chart: 'plans', caption: 'Plans' })
  assert.deepEqual([bill.state, bill.word, bill.ms], ['live', 'Live', ''])
})

test('product pages, the map and the board follow the same mapping', () => {
  const hub = hubOf(svc('safe', 'checking'), svc('gully-id', 'up', 100), svc('core-site', 'up', 80), svc('core-app', 'down'), svc('holders', 'down'))
  const v = productView({ hub }, { card: null, hub: ['safe'], metric: null })
  assert.deepEqual([v.state, v.word, v.ms], ['reading', 'Checking', '–'])
  const m = mapNodes({ hub, stages: { multisig: 'Live', holdermaps: 'Live', core: 'Open beta' } })
  assert.deepEqual([m.multisig.tag, m.multisig.cls], ['Live', 'live'], 'a missed check keeps the stage, never Down')
  assert.deepEqual([m.holdermaps.tag, m.holdermaps.cls], ['Down', 'down'], 'confirmed down says Down')
  assert.equal(m.core.tag, 'Open beta', 'one of two down is not Down')
  const c = cards({ hub })
  assert.deepEqual([c.multisig.state, c.holdermaps.state, c.core.state, c.id.state], ['reading', 'down', 'degraded', 'live'])
  // A venue whose figures could not be read is not an outage.
  assert.equal(cards({ hub, stats: { venues: [{ key: 'peddles', state: 'error' }] } }).peddles.state, 'reading')
  const b = board({ hub })
  assert.equal(b.up, '2/5')
  assert.equal((b.cells.match(/class="c off"/g) ?? []).length, 2)
  assert.equal((b.cells.match(/class="c chk"/g) ?? []).length, 1)
})

test('no chart line is drawn from invented numbers', () => {
  assert.ok(!line([null, null, null], 'x').includes('g-line'))
  assert.ok(!line([120], 'x', 'No response times yet').includes('g-line'))
  assert.ok(line([120, null, 140], 'x').includes('g-line'))
  // Only the measured points are drawn: two points, one segment.
  assert.equal((line([120, null, 140], 'x').match(/class="g-line"[^>]* d="M[^"L]*L[^"L]*"/) ?? []).length, 1)
})

test('nothing but the mapping writes the word Down on the server-drawn pages', () => {
  assert.equal(STATUS_WORD.down, 'Down')
  for (const f of ['landing-graphs.mjs', 'landing.mjs', 'landing-live.mjs', 'product-pages.mjs', 'product-live.mjs']) {
    const src = stripComments(fs.readFileSync(new URL(`../server/${f}`, import.meta.url), 'utf8'))
    const said = [...src.matchAll(/['"`>]Down['"`<]/g)].length
    assert.equal(said, f === 'landing-graphs.mjs' ? 1 : 0, `${f}: "Down" is written ${said} times outside STATUS_WORD`)
  }
})

test('the deploy gate fails when a card says Down while its status component is up', () => {
  const hub = [{ key: 'api', state: 'up' }, { key: 'ipfs', state: 'down' }, { key: 'a', state: 'up' }, { key: 'b', state: 'down' }]
  const card = (key, probes, state, word) => ({ key, probes, state, word })
  // The bug of 2026-11-28.
  const bug = statusFindings({ hub, cards: [card('keys', ['api'], 'down', 'Down')], marks: [] })
  assert.equal(bug.length, 1)
  assert.match(bug[0].note, /card "keys" says Down while its status components are not all down \(api: up; 1 up\)/)
  // Honest pages pass: Live while up, Down while the source says down, Degraded for one of two.
  assert.deepEqual(statusFindings({ hub, cards: [card('keys', ['api'], 'live', 'Live'), card('ipfs', ['ipfs'], 'down', 'Down'), card('dev', ['a', 'b'], 'degraded', 'Degraded')], marks: ['ipfs'] }), [])
  // One of two down is not Down.
  assert.equal(statusFindings({ hub, cards: [card('dev', ['a', 'b'], 'down', 'Down')], marks: [] }).length, 1)
  // The source cannot be read, or lists nothing down: nothing may be painted as an outage.
  assert.equal(statusFindings({ hub: null, cards: [card('keys', ['api'], 'down', 'Down')], marks: [] }).length, 1)
  assert.deepEqual(statusFindings({ hub: null, cards: [card('keys', ['api'], 'reading', 'Checking')], marks: [] }), [])
  assert.equal(statusFindings({ hub: [{ key: 'api', state: 'up' }], cards: [], marks: ['multisig'] }).length, 1)
  assert.equal(statusFindings({ hub, cards: [card('billing', [], 'down', 'Down')], marks: [] }).length, 1)
})

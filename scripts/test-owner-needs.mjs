// The admin Overview's "Needs you" list: a posting desk without keys or without an alert chat is listed with a direct link, and a desk that
// does not answer is never shown as "nothing to do".
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { deskNeeds, nameNeeds, ownerNeeds } from '../server/owner-needs.mjs'

const FULL = { schema: 'posts-desk.setup/1', appKeys: true, telegramKey: true, alertChat: true, accounts: 7, connected: 7, silent: [] }
const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')

test('a desk with no keys, no accounts and no alert chat: each is a row with a direct link', () => {
  const rows = deskNeeds({ ...FULL, appKeys: false, alertChat: false, connected: 0, silent: ['Swoop Ads'] })
  assert.deepEqual(rows.map((r) => r.id), ['desk-keys', 'desk-accounts', 'desk-chat', 'desk-silent'])
  for (const r of rows) assert.match(r.href, /^\/posting\/#(setup|accounts)$/)
  assert.match(rows[3].detail, /Swoop Ads/)
})
test('no Telegram key: said first and once, the form it is saved in also holds the chat', () => {
  const rows = deskNeeds({ ...FULL, telegramKey: false, alertChat: false })
  assert.deepEqual(rows.map((r) => r.id), ['desk-telegram'])
  assert.match(rows[0].detail, /posts nothing on Telegram/)
  // a desk from before this answer: nothing is claimed about the key
  const { telegramKey, ...old } = FULL
  assert.deepEqual(deskNeeds(old), [])
})
const T = Date.parse('2026-12-30T18:00:00Z')
const names = (...n) => ({ ranAt: '2026-12-30T15:40:00Z', names: n })
test('Telegram names: a bare channel and a silent bot each get their exact step', () => {
  const rows = nameNeeds(names({ name: '@oridenhq', kind: 'channel', faults: ['picture', 'description'] }, { name: '@peddlesnews', kind: 'channel', admin: '@kre8_bot', faults: ['description'] },
    { name: '@OridenBot', kind: 'bot', answers: false, faults: ['picture', 'answers'] }, { name: '@kre8_bot', kind: 'bot', answers: null, faults: [] }, { name: '@Router_House', kind: 'channel', faults: ['posts'] }), T)
  assert.deepEqual(rows.map((r) => r.title), ['@oridenhq has no picture and no description', '@peddlesnews has no description', '@Router_House: no post for two days', '@OridenBot does not answer'])
  assert.match(rows[0].detail, /Add Admin, @GullyLabsBot/)
  assert.match(rows[1].detail, /Add Admin, @kre8_bot\./)
  assert.equal(rows[3].href, 'https://admin.oriden.xyz/integrations')
})
test('Telegram names: in order = no row; no file or an old one = its own row; a name that is no Telegram name is never a link', () => {
  assert.deepEqual(nameNeeds(names({ name: '@oridenhq', kind: 'channel', faults: [] }, { name: '@OridenBot', kind: 'bot', answers: true, faults: [] }), T), [])
  for (const j of [null, {}, { ...names(), ranAt: '2026-12-28T15:40:00Z' }]) assert.deepEqual(nameNeeds(j, T).map((r) => r.id), ['telegram-unread'])
  assert.deepEqual(nameNeeds(names({ name: '@x/../y"', kind: 'bot', answers: false, faults: ['answers'] }), T), [])
})
test('everything set up: no row', () => assert.deepEqual(deskNeeds(FULL), []))
test('no answer is a row of its own', () => {
  for (const s of [null, {}, { schema: 'x' }]) assert.deepEqual(deskNeeds(s).map((r) => r.id), ['desk-unread'])
})
test('read from our own network at most once a minute; a failed read is not "nothing"', async () => {
  let t = 1e12, n = 0
  const down = async (u) => { n += 1; assert.match(String(u), /(\/internal\/setup|\/telegram-names\.json)$/); throw new Error('refused') }
  assert.equal((await ownerNeeds({ fetchImpl: down, now: () => t }))[0].id, 'desk-unread')
  await ownerNeeds({ fetchImpl: down, now: () => t + 30_000 })
  assert.equal(n, 2)
  t += 61_000
  const both = async (u) => Response.json(/setup$/.test(String(u)) ? FULL : { ranAt: new Date(t).toISOString(), names: [] })
  assert.deepEqual(await ownerNeeds({ fetchImpl: both, now: () => t }), [])
})
test('the Overview route sends the list and the Overview section draws it', () => {
  assert.match(read('server/admin.mjs'), /needs: \[\.\.\.buildNeeds\(\), \.\.\.\(await ownerNeeds\(\)\)\]/)
  assert.match(read('src/pages/admin/AdminPage.tsx'), /<Sec id="overview" at=\{sec\}>\s*<NeedsYou items=\{o\.needs\} \/>/)
})

// The admin Overview's "Needs you" list: a posting desk without keys or without an alert chat is listed with a direct link, and a desk that
// does not answer is never shown as "nothing to do".
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { deskNeeds, ownerNeeds } from '../server/owner-needs.mjs'

const FULL = { schema: 'posts-desk.setup/1', appKeys: true, alertChat: true, accounts: 7, connected: 7, silent: [] }
const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')

test('a desk with no keys, no accounts and no alert chat: each is a row with a direct link', () => {
  const rows = deskNeeds({ ...FULL, appKeys: false, alertChat: false, connected: 0, silent: ['Swoop Ads'] })
  assert.deepEqual(rows.map((r) => r.id), ['desk-keys', 'desk-accounts', 'desk-chat', 'desk-silent'])
  for (const r of rows) assert.match(r.href, /^\/posting\/#(setup|accounts)$/)
  assert.match(rows[3].detail, /Swoop Ads/)
})
test('everything set up: no row', () => assert.deepEqual(deskNeeds(FULL), []))
test('no answer is a row of its own', () => {
  for (const s of [null, {}, { schema: 'x' }]) assert.deepEqual(deskNeeds(s).map((r) => r.id), ['desk-unread'])
})
test('read from our own network at most once a minute; a failed read is not "nothing"', async () => {
  let t = 1e12, n = 0
  const down = async (u) => { n += 1; assert.match(String(u), /\/internal\/setup$/); throw new Error('refused') }
  assert.equal((await ownerNeeds({ fetchImpl: down, now: () => t }))[0].id, 'desk-unread')
  await ownerNeeds({ fetchImpl: down, now: () => t + 30_000 })
  assert.equal(n, 1)
  t += 61_000
  assert.deepEqual(await ownerNeeds({ fetchImpl: async () => Response.json(FULL), now: () => t }), [])
})
test('the Overview route sends the list and the Overview section draws it', () => {
  assert.match(read('server/admin.mjs'), /needs: await ownerNeeds\(\)/)
  assert.match(read('src/pages/admin/AdminPage.tsx'), /<Sec id="overview" at=\{sec\}>\s*<NeedsYou items=\{o\.needs\} \/>/)
})

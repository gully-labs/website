// The bot's own cards in groups (server/telegram-group.mjs): one at a time, closed by the person who asked or a group
// admin, gone after two minutes, also after a restart; nothing else in the group is ever deleted.
//   node --test scripts/test-telegram-group.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CARD_MS, createCards } from '../server/telegram-group.mjs'

test('cards in a group: only its asker or an admin closes one; expiry touches only cards the bot wrote down; pinned ones stay', async () => {
  let saved = '[]' // what the hub keeps in its data file
  let at = 1_000_000
  let id = 100
  let pin = null
  let answer = {}
  const calls = []
  const deleted = () => calls.filter(([m]) => m === 'deleteMessage').map(([, x]) => x)
  const tg = async (m, b) => {
    calls.push([m, b.message_id ?? null])
    if (answer[m]) return answer[m]
    if (m === 'getChatMember') return { ok: true, status: 200, result: { status: b.user_id === 77 ? 'administrator' : 'member' } }
    if (m === 'getChat') return { ok: true, status: 200, result: { pinned_message: pin ? { message_id: pin } : undefined } }
    return { ok: true, status: 200, result: true }
  }
  const make = () => createCards({ list: () => JSON.parse(saved), save: (l) => (saved = JSON.stringify(l)), send: async () => ({ ok: true, id: ++id }), tg, now: () => at })
  let cards = make()
  await cards.open(-1, 5, {}) // 101
  await cards.open(-1, 5, {}) // 102 takes its place
  await cards.open(-2, 6, {}) // 103, another group: left alone
  assert.deepEqual(deleted(), [101])
  assert.match(await cards.press(-1, 102, 9), /Only the person who asked/)
  assert.deepEqual(deleted(), [101], 'a stranger closes nothing')
  assert.match(await cards.press(-1, 55, 77), /stays/, "a message that is not a card is never deleted, not for an admin's press either")
  assert.equal(await cards.press(-1, 102, 5), null)
  assert.equal(await cards.press(-2, 103, 77), null, 'a group admin may')
  assert.deepEqual(deleted(), [101, 102, 103])

  await cards.open(-1, 5, {}) // 104
  at += CARD_MS - 1
  await cards.sweep()
  assert.equal(deleted().at(-1), 103, 'not yet')
  at += 1
  cards = make() // a restart: the list is what was saved
  await cards.sweep()
  assert.equal(deleted().at(-1), 104)

  await cards.open(-1, 5, {}) // 105, pinned by an admin without the bot hearing of it
  pin = 105
  at += CARD_MS
  await cards.sweep()
  await cards.open(-1, 5, {}) // 106, the bot saw it being pinned
  cards.pinned(-1, 106)
  at += CARD_MS
  await cards.sweep()
  assert.equal(deleted().at(-1), 104)

  // Telegram is down: kept and tried again. Too old to delete: one short line without buttons, once
  await cards.open(-1, 5, {}) // 107
  at += CARD_MS
  answer = { deleteMessage: { ok: false, status: 500, error: 'x' } }
  await cards.sweep()
  assert.ok(cards.find(-1, 107))
  answer = { deleteMessage: { ok: false, status: 400, error: "Bad Request: message can't be deleted" } }
  await cards.sweep()
  await cards.sweep()
  assert.deepEqual(calls.filter(([m]) => m === 'editMessageText'), [['editMessageText', 107]])
  assert.equal(saved, '[]')
})

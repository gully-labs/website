// Team communication: who may read and write what, unread counts, mute, presence, refusal of keys and recovery words,
// the live stream, Telegram alerts (once only, never the words), 12-month retention, and the database both ways.
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import * as c from '../server/core.mjs'
import * as chat from '../server/chat.mjs'
import * as tg from '../server/telegram.mjs'
import { createApp } from '../server/app.mjs'
import { all, one, openDb, run } from '../server/db.mjs'
import { looksSecret } from '../web/secrets.js'
import { WORDS } from '../web/vendor/bip39-english.js'

const T0 = Date.parse('2026-12-20T18:00:00Z')
const MIN = 60_000
const DAY = 86_400_000
let nn = 0
const key = () => `test-nonce-${++nn}`
function world(db = openDb()) {
  const owner = one(db, 'select * from members where id = ?', c.ensureOwner(db, T0 - 90 * DAY, { sub: 'o', email: 'o@x.co', name: 'Olga Owner' }))
  const mk = (name, role) => {
    const email = `${name.split(' ')[0].toLowerCase()}@x.co`
    c.invite(db, T0 - 60 * DAY, owner, { email, name, role })
    return c.memberForSignIn(db, T0 - 60 * DAY, { sub: `s-${email}`, email, emailVerified: true, name })
  }
  const w = { db, owner, lead: mk('Maya Lead', 'lead'), ann: mk('Ann Able', 'staff'), bob: mk('Bob Best', 'staff'), amb: mk('Lena Park', 'ambassador') }
  w.team = chat.listRooms(db, T0, owner)[0].id
  w.say = (who, room, text, more = {}, at = T0) => chat.send(db, at, who, room, { text, nonce: key(), ...more })
  w.linkTg = (m, id) => run(db, 'update members set tg_user_id = ? where id = ?', id, m.id)
  w.outbox = (m) => all(db, 'select kind, ref, text, link from tg_outbox where member_id = ? order by id', m.id).map((r) => ({ ...r }))
  w.task = (assignee, title = 'List Zayden on Futuretools') => c.createTask(db, T0, w.lead, { template: 'team_work', product: 'zayden', title, assigneeId: assignee?.id })
  return w
}
const code = (k) => (e) => e.code === k

/* ---------------------------------------------------------------- access --- */

test('the Team room is for every active member; a removed member is refused everywhere', () => {
  const w = world()
  w.say(w.ann, w.team, 'Hello')
  assert.equal(chat.readRoom(w.db, w.amb, w.team).messages.length, 1)
  const dm = chat.openDirect(w.db, T0, w.ann, w.bob.id).id
  w.say(w.ann, dm, 'Hi Bob')
  c.removeMember(w.db, T0, w.owner, w.bob.id)
  const gone = one(w.db, 'select * from members where id = ?', w.bob.id)
  assert.throws(() => chat.readRoom(w.db, gone, w.team), code('not_found'))
  assert.throws(() => chat.readRoom(w.db, gone, dm), code('not_found'))
  assert.throws(() => w.say(gone, w.team, 'x'), code('not_found'))
  assert.throws(() => w.say(w.ann, dm, 'Still there?'), code('gone'))
  assert.equal(chat.readRoom(w.db, w.ann, dm).messages.length, 1, 'the other person keeps what was written to them')
  assert.throws(() => chat.openDirect(w.db, T0, w.ann, w.bob.id), code('not_found'))
})

test('one-to-one messages are for the two people only: not the owner, not a lead, not in the change log', () => {
  const w = world()
  const dm = chat.openDirect(w.db, T0, w.ann, w.bob.id).id
  assert.equal(chat.openDirect(w.db, T0, w.bob, w.ann.id).id, dm, 'the same conversation from both sides')
  const m = w.say(w.ann, dm, 'Between us')
  for (const other of [w.owner, w.lead, w.amb]) {
    assert.throws(() => chat.readRoom(w.db, other, dm), code('not_found'))
    assert.throws(() => w.say(other, dm, 'me too'), code('not_found'))
    assert.throws(() => chat.edit(w.db, T0, other, m.id, { text: 'x' }), code('not_found'))
    assert.throws(() => chat.markRead(w.db, other, dm, m.id), code('not_found'))
    assert.deepEqual(chat.changes(w.db, other, 0).items, [])
    assert.ok(!chat.listRooms(w.db, T0, other).some((r) => r.id === dm))
  }
  assert.equal(chat.changes(w.db, w.bob, 0).items.length, 1)
  assert.throws(() => chat.openDirect(w.db, T0, w.ann, w.ann.id), code('self'))
})

test('a task thread follows the task: who cannot open the task cannot read or write there', () => {
  const w = world()
  const t = w.task(w.ann)
  const m = chat.comment(w.db, T0, w.ann, t.id, { text: 'Which logo?', nonce: key() })
  assert.equal(chat.readTaskThread(w.db, T0, w.owner, t.id).messages.length, 1)
  assert.throws(() => chat.readTaskThread(w.db, T0, w.bob, t.id), code('not_found'))
  assert.throws(() => chat.comment(w.db, T0, w.bob, t.id, { text: 'x', nonce: key() }), code('not_found'))
  assert.throws(() => chat.readRoom(w.db, w.bob, m.room), code('not_found'))
  c.assignTask(w.db, T0, w.lead, t.id, w.bob.id)
  assert.throws(() => chat.readTaskThread(w.db, T0, w.ann, t.id), code('not_found'), 'given to someone else: the thread went with it')
  assert.equal(chat.readTaskThread(w.db, T0, w.bob, t.id).messages.length, 1)
})

test('a linked task shows its title only to someone who may open it', () => {
  const w = world()
  const t = w.task(w.ann, 'Private title')
  w.say(w.ann, w.team, 'This one', { taskId: t.id })
  assert.equal(chat.readRoom(w.db, w.lead, w.team).messages[0].task.title, 'Private title')
  assert.equal(chat.readRoom(w.db, w.bob, w.team).messages[0].task.title, null)
  assert.throws(() => w.say(w.bob, w.team, 'mine?', { taskId: t.id }), code('bad_task'))
})

/* -------------------------------------------------------------- messages --- */

test('send, answer, edit and delete: only your own, marked, and the words are gone after a delete', () => {
  const w = world()
  const a = w.say(w.ann, w.team, '  First\r\nline\u202e  ')
  assert.equal(a.text, 'First\nline', 'line breaks kept, direction tricks and outer space dropped')
  const b = w.say(w.bob, w.team, 'Answer', { replyTo: a.id })
  assert.deepEqual([b.replyTo.id, b.replyTo.author], [a.id, 'Ann Able'])
  assert.throws(() => chat.edit(w.db, T0, w.owner, a.id, { text: 'changed' }), code('not_yours'))
  assert.throws(() => chat.remove(w.db, T0, w.owner, a.id), code('not_yours'))
  assert.equal(chat.edit(w.db, T0, w.ann, a.id, { text: 'Better' }).edited, true)
  const gone = chat.remove(w.db, T0, w.ann, a.id)
  assert.deepEqual([gone.deleted, gone.text], [true, ''])
  assert.equal(one(w.db, 'select body from chat_messages where id = ?', a.id).body, '')
  assert.equal(chat.readRoom(w.db, w.bob, w.team).messages[1].replyTo.id, null)
  assert.throws(() => chat.edit(w.db, T0, w.ann, a.id, { text: 'back' }), code('deleted'))
  const dm = chat.openDirect(w.db, T0, w.ann, w.bob.id).id
  assert.throws(() => w.say(w.ann, dm, 'x', { replyTo: b.id }), code('bad_reply'), 'an answer cannot quote another conversation')
})

test('empty and over-long text is refused; the same press sent twice is one message', () => {
  const w = world()
  assert.throws(() => w.say(w.ann, w.team, ' \n '), code('empty'))
  assert.throws(() => w.say(w.ann, w.team, 'a '.repeat(2100)), code('too_long'))
  assert.throws(() => chat.send(w.db, T0, w.ann, w.team, { text: 'x' }), code('bad_nonce'))
  const nonce = key()
  const one1 = chat.send(w.db, T0, w.ann, w.team, { text: 'Once', nonce })
  assert.equal(chat.send(w.db, T0 + 5000, w.ann, w.team, { text: 'Once', nonce }).id, one1.id)
  assert.equal(chat.readRoom(w.db, w.bob, w.team).messages.length, 1)
})

test('older messages come a page at a time, none missing and none twice', () => {
  const w = world()
  for (let i = 0; i < 120; i++) w.say(w.ann, w.team, `n${i}`)
  const got = []
  let before
  for (let more = true; more; ) {
    const p = chat.readRoom(w.db, w.bob, w.team, { before })
    got.unshift(...p.messages.map((m) => m.text))
    before = p.messages[0].id
    more = p.more
  }
  assert.deepEqual(got, Array.from({ length: 120 }, (_, i) => `n${i}`))
})

/* ---------------------------------------------------------------- unread --- */

test('unread counts: yours never count, reading clears them, a later join starts at zero', () => {
  const w = world()
  w.say(w.ann, w.team, 'one')
  const last = w.say(w.ann, w.team, 'two')
  assert.equal(chat.counts(w.db, T0, w.ann).messages, 0)
  assert.equal(chat.counts(w.db, T0, w.bob).messages, 2)
  chat.markRead(w.db, w.bob, w.team, last.id)
  assert.equal(chat.counts(w.db, T0, w.bob).messages, 0)
  chat.markRead(w.db, w.bob, w.team, 1)
  assert.equal(chat.counts(w.db, T0, w.bob).messages, 0, 'reading never goes backwards')
  chat.markRead(w.db, w.amb, w.team, 9e9)
  w.say(w.ann, w.team, 'three')
  assert.equal(chat.counts(w.db, T0, w.amb).messages, 1, 'a number from the future does not hide later messages')
  c.invite(w.db, T0 + MIN, w.owner, { email: 'new@x.co', name: 'New One', role: 'staff' })
  const late = c.memberForSignIn(w.db, T0 + MIN, { sub: 's-new', email: 'new@x.co', emailVerified: true, name: 'New One' })
  assert.equal(chat.counts(w.db, T0 + MIN, late).messages, 0)
})

test('mute: no count and no Telegram, but a message that names you still reaches you', () => {
  const w = world()
  w.linkTg(w.bob, '900')
  const dm = chat.openDirect(w.db, T0, w.ann, w.bob.id).id
  chat.mute(w.db, w.bob, dm, true)
  chat.mute(w.db, w.bob, w.team, true)
  w.say(w.ann, dm, 'psst')
  w.say(w.ann, w.team, 'nothing for you')
  assert.equal(chat.counts(w.db, T0, w.bob).messages, 0)
  assert.deepEqual(w.outbox(w.bob), [])
  w.say(w.ann, w.team, '@Bob Best look', { mentions: [w.bob.id] })
  assert.equal(chat.counts(w.db, T0, w.bob).messages, 1)
  assert.deepEqual(w.outbox(w.bob).map((r) => r.kind), ['chat_mention'])
  chat.mute(w.db, w.bob, dm, false)
  assert.equal(chat.counts(w.db, T0, w.bob).messages, 2)
})

/* -------------------------------------------------------------- presence --- */

test('online for two minutes, then last seen; "Show me as offline" hides the dot and the time', () => {
  const w = world()
  const see = (at) => chat.team(w.db, at, w.ann).find((m) => m.id === w.bob.id)
  assert.deepEqual([see(T0).online, see(T0).seenAt], [false, null])
  chat.here(w.db, T0, w.bob)
  assert.equal(see(T0 + 119_000).online, true)
  assert.deepEqual([see(T0 + 121_000).online, see(T0 + 121_000).seenAt], [false, T0])
  chat.setChoices(w.db, w.bob, { hideOnline: true })
  chat.here(w.db, T0 + 5 * MIN, w.bob)
  assert.deepEqual([see(T0 + 5 * MIN).online, see(T0 + 5 * MIN).seenAt], [false, null])
  assert.ok(!chat.onlineIds(w.db, T0 + 5 * MIN).includes(w.bob.id))
  assert.deepEqual(Object.keys(see(T0)).sort(), ['id', 'name', 'online', 'role', 'seenAt'], 'no address, device or place')
})

/* --------------------------------------------------------- keys and words --- */

test('the word list is the published one', () => {
  assert.equal(crypto.createHash('sha256').update(WORDS.split(' ').join('\n') + '\n').digest('hex'), '2f5eed53a4727b4bf8880d8f3f199efc90e58503646d9ff8eff3a2ed3b24dbda')
})

const W = WORDS.split(' ')
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
const b58 = (n) => Array.from({ length: n }, (_, i) => B58[(i * 7 + 3) % 58]).join('')
const hex = 'ab12cd34'.repeat(8)
test('recovery words and keys are refused, nothing is stored and the refusal does not repeat them', () => {
  const w = world()
  const phrase = Array.from({ length: 12 }, (_, i) => W[(i * 157 + 11) % 2048])
  const bad = [
    phrase.join(' '), phrase.join(', '), phrase.map((x, i) => `${i + 1}. ${x}`).join('\n'), `my wallet: ${phrase.join(' ').toUpperCase()} ok?`,
    [...phrase, ...phrase].join(' '), phrase.join('\u200b '),
    hex, `0x${hex}`, `key=${hex}`, `see 0x${hex.toUpperCase()}.`, b58(88), `5${b58(50)}`, `xprv${b58(107)}`, `[${Array(64).fill(12).join(',')}]`, `[${Array(32).fill(212).join(', ')}]`,
    '-----BEGIN PRIVATE KEY-----\nMIIE', `12345678:${'Ab3_'.repeat(8)}xyz`, `ghp_${'a1B2'.repeat(9)}`, `https://evil.example/?k=${hex}`,
  ]
  for (const text of bad) {
    assert.throws(() => w.say(w.ann, w.team, text), (e) => e.code === 'looks_secret' && e.status === 422 && !e.message.includes(text.slice(0, 12)), text.slice(0, 30))
    assert.throws(() => chat.comment(w.db, T0, w.lead, w.task(w.ann).id, { text, nonce: key() }), code('looks_secret'))
    assert.throws(() => chat.announce(w.db, T0, w.lead, { title: 'Hello', text }), code('looks_secret'))
  }
  const m = w.say(w.ann, w.team, 'fine')
  assert.throws(() => chat.edit(w.db, T0, w.ann, m.id, { text: hex }), code('looks_secret'))
  assert.equal(one(w.db, 'select count(*) n from chat_messages').n, 1)
  assert.equal(one(w.db, "select count(*) n from chat_rooms where kind = 'task'").n, 0, 'a refused comment opens no thread')
  assert.ok(!JSON.stringify(all(w.db, 'select * from audit')).includes(hex))
})
test('ordinary messages are not refused: addresses, explorer links, hashes in links, long prose', () => {
  const ok = [
    'Send it to 0x779E12e4140FC07888Dc5A460f6a59b09AE2eed9', `Done: https://basescan.org/tx/0x${hex}`, `https://solscan.io/tx/${b58(88)}?cluster=mainnet`, `(https://bscscan.com/tx/0x${hex}).`,
    '6hbgMtJxFruCv7nRm14qQeqsLirTs9Tat5QujYVYrc4r', 'commit 5e2740b1c0ffee5e2740b1c0ffee5e2740b1c0ff',
    'Please check the listing before the end of the day because the site will close the form and we need the right logo, the short text and the link to the docs page ready for them.',
    'about above absent absorb abstract absurd abuse access accident account accuse',
    'Call me on 2026-12-24 at 10:30, room 12345678.',
  ]
  const set = new Set(W)
  for (const t of ok) assert.equal(looksSecret(t, set), null, t.slice(0, 40))
})

/* --------------------------------------------------------------- changes --- */

test('changes after N: everything once, edits as their latest state, and a reset when the log no longer reaches back', () => {
  const w = world()
  const n0 = chat.lastEvent(w.db)
  const a = w.say(w.ann, w.team, 'a')
  w.say(w.ann, w.team, 'b')
  chat.edit(w.db, T0, w.ann, a.id, { text: 'a2' })
  const d = chat.changes(w.db, w.bob, n0)
  assert.deepEqual(d.items.map((i) => i.message.text), ['a2', 'b'])
  assert.deepEqual(chat.changes(w.db, w.bob, d.cursor).items, [])
  for (let i = 0; i < 7; i++) w.say(w.ann, w.team, `m${i}`)
  const seen = []
  let cur = d.cursor
  for (let more = true; more; ) {
    const p = chat.changes(w.db, w.bob, cur, 3)
    seen.push(...p.items.map((i) => i.message.text))
    cur = p.cursor
    more = p.more
  }
  assert.deepEqual(seen, ['m0', 'm1', 'm2', 'm3', 'm4', 'm5', 'm6'])
  chat.cleanup(w.db, T0 + 4 * DAY)
  assert.equal(chat.changes(w.db, w.bob, 1).reset, true)
  assert.equal(chat.changes(w.db, w.bob, cur).reset, false, 'someone who is up to date is not reset')
  assert.equal(chat.changes(w.db, w.bob, 1e9).reset, true)
})

/* ------------------------------------------------------------- Telegram --- */

test('one-to-one: one alert until it is read, no words in it, a page to open; none while the person is in the app', () => {
  const w = world()
  w.linkTg(w.bob, '900')
  const dm = chat.openDirect(w.db, T0, w.ann, w.bob.id).id
  const first = w.say(w.ann, dm, 'The secret plan')
  w.say(w.ann, dm, 'and more of it')
  assert.deepEqual(w.outbox(w.bob), [{ kind: 'chat_dm', ref: `${dm}:0`, text: 'Ann Able sent you a message.', link: `/messages/${dm}` }])
  chat.markRead(w.db, w.bob, dm, first.id + 1)
  w.say(w.ann, dm, 'later')
  assert.equal(w.outbox(w.bob).length, 2, 'read, then a new message: a new alert')
  chat.here(w.db, T0 + MIN, w.bob)
  chat.markRead(w.db, w.bob, dm, 9e9)
  w.say(w.ann, dm, 'you are here', {}, T0 + 2 * MIN)
  assert.equal(w.outbox(w.bob).length, 2, 'active in the app: no Telegram as well')
  chat.setChoices(w.db, w.bob, { hideOnline: true })
  w.say(w.ann, dm, 'hidden but here', {}, T0 + 2 * MIN)
  assert.equal(w.outbox(w.bob).length, 2, 'the offline switch is what others see, not a reason to alert')
})

test('mentions and comments: assignee and reviewer are told once each; every kind has its own switch', () => {
  const w = world()
  for (const [m, id] of [[w.owner, '1'], [w.lead, '2'], [w.ann, '3'], [w.bob, '4']]) w.linkTg(m, id)
  const t = w.task(w.ann)
  chat.comment(w.db, T0, w.ann, t.id, { text: 'Which logo?', nonce: key() })
  assert.deepEqual(w.outbox(w.lead).map((r) => [r.kind, r.link]), [['chat_comment', `/tasks/${t.id}`]], 'the lead who made the task reviews it')
  assert.deepEqual(w.outbox(w.owner), [])
  chat.comment(w.db, T0, w.lead, t.id, { text: '@Ann Able the square one', nonce: key(), mentions: [w.ann.id, w.bob.id] })
  assert.deepEqual(w.outbox(w.ann).map((r) => r.kind), ['chat_mention'], 'named on the task: one alert, not two')
  assert.deepEqual(w.outbox(w.bob), [], 'someone who cannot open the task cannot be named into it')
  w.say(w.ann, w.team, 'hello @Bob Best', { mentions: [w.bob.id, w.lead.id] })
  assert.deepEqual(w.outbox(w.bob).map((r) => r.kind), ['chat_mention'])
  assert.equal(w.outbox(w.lead).length, 1, 'an id without the name in the text names nobody')
  assert.ok(chat.listRooms(w.db, T0, w.ann).some((r) => r.kind === 'task' && r.unread === 1), 'the thread is in the Messages list of those told')
  run(w.db, 'delete from tg_outbox')
  chat.setChoices(w.db, w.bob, { alerts: { chat_mention: false } })
  w.say(w.ann, w.team, '@Bob Best again', { mentions: [w.bob.id] })
  assert.deepEqual(w.outbox(w.bob), [])
  assert.deepEqual(chat.choices(w.db, w.bob.id).alerts.map((a) => a.on), [true, false, true, true])
  tg.setAlerts(w.db, w.bob, false)
  chat.setChoices(w.db, w.bob, { alerts: { chat_mention: true } })
  w.say(w.ann, w.team, '@Bob Best third', { mentions: [w.bob.id] })
  assert.deepEqual(w.outbox(w.bob), [], 'the switch for all alerts still wins')
})

test('an alert waiting to be sent is dropped once seen, once deleted or after an hour, and sent only once', async () => {
  const w = world()
  w.linkTg(w.bob, '900')
  w.linkTg(w.amb, '901')
  const dm = chat.openDirect(w.db, T0, w.ann, w.bob.id).id
  const m = w.say(w.ann, dm, 'a')
  chat.markRead(w.db, w.bob, dm, m.id)
  const men = w.say(w.ann, w.team, '@Lena Park x', { mentions: [w.amb.id] })
  assert.equal(chat.trimAlerts(w.db, T0 + MIN), 1)
  assert.equal(w.outbox(w.bob).length, 0)
  chat.remove(w.db, T0, w.ann, men.id)
  assert.equal(w.outbox(w.amb).length, 0)
  w.say(w.ann, dm, 'b')
  assert.equal(chat.trimAlerts(w.db, T0 + 61 * MIN), 1, 'a bot connected late does not flood anyone')
  w.say(w.ann, dm, 'c', {}, T0 + 62 * MIN)
  const sent = []
  const fake = async (url, o) => (sent.push(JSON.parse(o.body)), { ok: true, status: 200, json: async () => ({ ok: true }) })
  await tg.send(w.db, T0 + 63 * MIN, 'tok', 'https://team.test', fake)
  await tg.send(w.db, T0 + 64 * MIN, 'tok', 'https://team.test', fake)
  assert.equal(sent.length, 1)
  assert.equal(sent[0].reply_markup.inline_keyboard[0][0].web_app.url, `https://team.test/tg?to=${encodeURIComponent(`/messages/${dm}`)}`)
})

/* -------------------------------------------------------- announcements --- */

test('announcements: leads and the owner write; everyone gets it until read; only the writer sees who read it', () => {
  const w = world()
  for (const m of [w.ann, w.bob]) w.linkTg(m, `9${m.id}`)
  assert.throws(() => chat.announce(w.db, T0, w.ann, { title: 'x', text: 'y' }), code('forbidden'))
  const a = chat.announce(w.db, T0, w.lead, { title: 'Call moves', text: 'Thursday, 9 AM.' })
  assert.deepEqual(w.outbox(w.ann).map((r) => [r.kind, r.text, r.link]), [['chat_news', 'New announcement from Maya Lead.', '/announcements']])
  assert.equal(chat.homeNews(w.db, w.ann).length, 1)
  assert.equal(chat.homeNews(w.db, w.lead).length, 0)
  chat.readNews(w.db, T0 + MIN, w.ann, a.id)
  chat.readNews(w.db, T0 + MIN, w.ann, a.id)
  assert.equal(chat.homeNews(w.db, w.ann).length, 0)
  assert.deepEqual(w.outbox(w.ann), [], 'read in the app before the bot sent it')
  const mine = chat.news(w.db, w.lead).list[0]
  assert.deepEqual(mine.readers.filter((r) => r.read).map((r) => r.name), ['Ann Able'])
  assert.equal(mine.readers.length, 4)
  assert.equal(chat.news(w.db, w.owner).list[0].readers, undefined)
  assert.throws(() => chat.removeNews(w.db, T0, w.ann, a.id), code('forbidden'))
  chat.removeNews(w.db, T0, w.owner, a.id)
  assert.equal(chat.news(w.db, w.bob).list.length, 0)
  const log = JSON.stringify(all(w.db, "select action, target, detail from audit where action like 'announcement%'"))
  assert.match(log, /announcement\.write/)
  assert.ok(!log.includes('Thursday') && !log.includes('Call moves'), 'the audit log never holds the words')
})

/* ------------------------------------------------------------ retention --- */

test('cleanup: 12 months and no longer; an account that is deleted takes its messages with it', () => {
  const w = world()
  const old = w.say(w.ann, w.team, 'old', {}, T0 - 366 * DAY)
  w.say(w.ann, w.team, 'kept', {}, T0 - 364 * DAY)
  chat.announce(w.db, T0 - 366 * DAY, w.lead, { title: 'Old', text: 'news' })
  assert.deepEqual({ ...chat.cleanup(w.db, T0), events: 0 }, { messages: 1, announcements: 1, events: 0 })
  assert.equal(one(w.db, 'select 1 from chat_messages where id = ?', old.id), undefined)

  w.say(w.bob, w.team, 'from Bob')
  assert.throws(() => chat.forgetMember(w.db, T0, w.lead, w.bob.id), code('forbidden'))
  assert.throws(() => chat.forgetMember(w.db, T0, w.owner, w.bob.id), code('still_here'))
  c.removeMember(w.db, T0, w.owner, w.bob.id)
  const at = chat.lastEvent(w.db)
  assert.equal(chat.forgetMember(w.db, T0, w.owner, w.bob.id).messages, 1)
  assert.equal(chat.changes(w.db, w.ann, at).reset, true, 'open pages load again')
  assert.equal(one(w.db, 'select count(*) n from chat_messages where author_id = ?', w.bob.id).n, 0)

  // whatever deletes the row itself one day: the database clears the words in the same step
  const db = w.db
  const x = Number(run(db, "insert into members (email, name, role, status, ref_code, invited_at, joined_at) values ('t@x.co','Tim','staff','active','reftim',?,?)", T0, T0).lastInsertRowid)
  w.say(one(db, 'select * from members where id = ?', x), w.team, 'from Tim')
  run(db, 'delete from members where id = ?', x)
  assert.equal(one(db, 'select count(*) n from chat_messages where author_id = ?', x).n, 0)
})

test('the database: an existing file gains the tables in place and keeps its rows; twice is the same as once', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-'))
  const file = path.join(dir, 't.sqlite')
  // the schema before this release: today's file without the new tables and columns
  const db = openDb(file)
  const w = world(db)
  const t = w.task(w.ann)
  for (const x of all(db, "select name, type from sqlite_master where name like 'chat_%' or name like 'announcement%' or name = 'members_chat_delete'").sort((a, b) => (a.type === 'trigger' ? -1 : b.type === 'trigger' ? 1 : 0))) if (x.type !== 'index') db.exec(`drop ${x.type} if exists ${x.name}`)
  for (const col of ['here_at', 'hide_online', 'chat_alerts_off']) db.exec(`alter table members drop column ${col}`)
  const before = JSON.stringify([all(db, 'select * from members order by id'), all(db, 'select * from tasks'), all(db, 'select * from audit')])
  db.close()
  openDb(file).close()
  const up = openDb(file)
  const cols = 'id,email,name,role,status'
  assert.equal(JSON.stringify(all(up, `select ${cols} from members order by id`)), JSON.stringify(JSON.parse(before)[0].map((m) => Object.fromEntries(cols.split(',').map((k) => [k, m[k]])))))
  assert.equal(JSON.stringify(all(up, 'select * from tasks')), JSON.stringify(JSON.parse(before)[1]))
  const ann = one(up, 'select * from members where id = ?', w.ann.id)
  chat.comment(up, T0, ann, t.id, { text: 'after the upgrade', nonce: key() })
  // rollback: the release before knows none of this and writes its own rows with its own column lists
  up.close()
  const raw = new DatabaseSync(file)
  raw.exec('pragma foreign_keys = on')
  raw.prepare("insert into members (email, name, role, ref_code, invited_by, invited_at) values ('r@x.co','Rolled','staff','refr',1,?)").run(T0)
  raw.prepare('update tasks set assignee_id = null where id = ?').run(t.id)
  raw.prepare("insert into tg_outbox (member_id, kind, ref, text, link, created_at) values (1,'task','9','x','/tasks/9',?)").run(T0)
  assert.equal(raw.prepare("select count(*) n from members where email = 'r@x.co'").get().n, 1)
  raw.close()
  fs.rmSync(dir, { recursive: true, force: true })
})

/* ----------------------------------------------------------------- HTTP --- */

async function serve() {
  let clock = T0
  const db = openDb()
  const w = world(db)
  const app = createApp({ NODE_ENV: 'test', TEAM_BASE_URL: 'https://team.test', DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'chath-')) }, { db, now: () => clock, fetchImpl: async () => { throw new Error('no network') } })
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r))
  const port = app.server.address().port
  const as = (m) => {
    const s = c.createSession(db, clock, m.id)
    const call = async (p, body, headers = {}) => {
      const r = await fetch(`http://127.0.0.1:${port}${p}`, { method: body ? 'POST' : 'GET', headers: { cookie: `__Host-team=${s.token}`, ...(body ? { 'content-type': 'application/json', 'x-csrf': s.csrf } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined })
      return { status: r.status, j: await r.json().catch(() => null) }
    }
    /** A raw stream: what arrives, as [{ id, event, data }]. */
    const stream = (after, last) =>
      new Promise((resolve) => {
        const got = []
        const st = { got, ended: false, until: async (f, ms = 3000) => { for (let t = Date.now(); Date.now() - t < ms; ) { const v = f(got); if (v) return v; await new Promise((r) => setTimeout(r, 15)) } throw new Error(`not seen in ${JSON.stringify(got).slice(0, 400)}`) } }
        const req = http.get({ port, host: '127.0.0.1', path: `/api/chat/stream${after == null ? '' : `?after=${after}`}`, headers: { cookie: `__Host-team=${s.token}`, ...(last == null ? {} : { 'last-event-id': String(last) }) } }, (res) => {
          st.status = res.statusCode
          st.headers = res.headers
          let buf = ''
          res.on('data', (d) => {
            buf += d
            for (let i; (i = buf.indexOf('\n\n')) >= 0; buf = buf.slice(i + 2)) {
              const f = Object.fromEntries(buf.slice(0, i).split('\n').map((l) => [l.slice(0, l.indexOf(':')), l.slice(l.indexOf(':') + 1).trim()]))
              if (f.event) got.push({ id: f.id && Number(f.id), event: f.event, data: JSON.parse(f.data) })
            }
          })
          res.on('end', () => (st.ended = true))
          res.on('error', () => (st.ended = true))
          resolve(st)
        })
        st.stop = () => req.destroy()
        req.on('error', () => (st.ended = true))
      })
    return { call, stream, s }
  }
  return { ...w, app, as, tick: (ms) => (clock += ms), stop: () => (app.chat.stop(), app.server.closeAllConnections(), app.server.close()) }
}
const texts = (st) => st.got.filter((g) => g.event === 'changes').flatMap((g) => g.data.items.filter((i) => i.message).map((i) => i.message.text))

test('live: B sees what A writes; a dropped connection picks up exactly where it stopped', async () => {
  const w = await serve()
  try {
    const a = w.as(w.ann)
    const b = w.as(w.bob)
    const start = (await b.call('/api/chat')).j.cursor
    const s1 = await b.stream(start)
    assert.match(s1.headers['content-type'], /text\/event-stream/)
    assert.match(s1.headers['cache-control'], /no-transform/)
    const send = (text) => a.call(`/api/chat/rooms/${w.team}/send`, { text, nonce: key() })
    assert.equal((await send('one')).status, 200)
    await s1.until(() => texts(s1).includes('one'))
    const last = s1.got.at(-1).id
    assert.equal(s1.got.at(-1).data.counts.messages, 1)
    s1.stop()
    await send('two')
    await send('three')
    const s2 = await b.stream(start, last) // the browser repeats the first address and adds the id it stopped at
    await s2.until(() => texts(s2).length >= 2)
    assert.deepEqual(texts(s2), ['two', 'three'])
    const p = (await b.call(`/api/chat/changes?after=${last}`)).j
    assert.deepEqual(p.items.map((i) => i.message.text), ['two', 'three'], 'asking gives the same answer as the stream')
    const c1 = (await w.as(w.amb).call(`/api/chat/changes?after=${start}`)).j
    assert.equal(c1.items.length, 3)
    s2.stop()
  } finally {
    w.stop()
  }
})

test('live: a removed member is cut off at once, a signed-out tab too, and a one-to-one never reaches a third stream', async () => {
  const w = await serve()
  try {
    const b = w.as(w.bob)
    const own = w.as(w.owner)
    const sb = await b.stream()
    const so = await own.stream()
    const l = w.as(w.lead)
    const sl = await l.stream()
    const dm = (await b.call('/api/chat/direct', { memberId: w.ann.id })).j.id
    await b.call(`/api/chat/rooms/${dm}/send`, { text: 'only us', nonce: key() })
    await sb.until(() => texts(sb).includes('only us'))
    assert.equal((await own.call(`/api/chat/rooms/${dm}`)).status, 404)
    assert.equal((await own.call(`/api/people/${w.bob.id}/remove`, {})).status, 200)
    await sb.until(() => sb.ended)
    assert.equal(sb.got.at(-1).event, 'bye')
    assert.equal((await b.call('/api/chat')).status, 401)
    await own.call(`/api/chat/rooms/${w.team}/send`, { text: 'after', nonce: key() })
    await so.until(() => texts(so).includes('after'))
    assert.ok(!texts(so).includes('only us') && !texts(sl).includes('only us'))
    assert.ok(!texts(sb).includes('after'))
    await fetch(`http://127.0.0.1:${w.app.server.address().port}/auth/signout`, { method: 'POST', headers: { cookie: `__Host-team=${l.s.token}`, 'x-csrf': l.s.csrf } })
    await sl.until(() => sl.ended)
  } finally {
    w.stop()
  }
})

test('a page left open does not keep its session alive, and its stream ends with the session', async () => {
  const w = await serve()
  try {
    const b = w.as(w.bob)
    const s = await b.stream()
    for (let i = 0; i < 4; i++) {
      w.tick(29 * MIN)
      assert.equal((await b.call('/api/chat/changes?after=0')).status, 200)
    }
    w.tick(5 * MIN)
    await w.as(w.ann).call(`/api/chat/rooms/${w.team}/send`, { text: 'after two hours', nonce: key() })
    await s.until(() => s.ended)
    assert.ok(!texts(s).includes('after two hours'))
    assert.equal((await b.call('/api/chat/changes?after=0')).status, 401)
  } finally {
    w.stop()
  }
})

test('HTTP: signed out, no CSRF token, too fast and too long are refused; no message text is ever logged', async () => {
  const w = await serve()
  const logged = []
  const keep = [console.log, console.error, console.warn]
  console.log = console.error = console.warn = (...x) => logged.push(x.join(' '))
  try {
    const port = w.app.server.address().port
    for (const p of ['/api/chat', '/api/chat/stream', '/api/chat/changes', '/api/announcements']) assert.equal((await fetch(`http://127.0.0.1:${port}${p}`)).status, 401)
    const a = w.as(w.ann)
    assert.equal((await a.call(`/api/chat/rooms/${w.team}/send`, { text: 'x', nonce: key() }, { 'x-csrf': 'no' })).status, 403)
    const bad = await a.call(`/api/chat/rooms/${w.team}/send`, { text: `0x${hex}`, nonce: key() })
    assert.deepEqual([bad.status, bad.j.code], [422, 'looks_secret'])
    assert.equal((await a.call(`/api/chat/rooms/${w.team}/send`, { text: 'marker-text-77', nonce: key() })).status, 200)
    let last
    for (let i = 0; i < 31; i++) last = await a.call(`/api/chat/rooms/${w.team}/send`, { text: `m${i}`, nonce: key() })
    assert.equal(last.status, 429)
    assert.equal((await w.as(w.bob).call(`/api/chat/rooms/${w.team}/send`, { text: 'mine is my own limit', nonce: key() })).status, 200)
    w.tick(61_000)
    assert.equal((await a.call(`/api/chat/rooms/${w.team}/send`, { text: 'later', nonce: key() })).status, 200)
    assert.equal((await a.call('/api/chat/rooms/999/send', { text: 'x', nonce: key() })).status, 404)
    assert.equal((await a.call('/api/chat/rooms/1/nothing', { text: 'x' })).status, 404)
    const home = (await a.call('/api/home')).j
    assert.deepEqual(home.news, [])
    assert.ok(!logged.join('\n').includes('marker-text-77') && !logged.join('\n').includes(hex), 'nothing written is logged')
    assert.ok(!JSON.stringify(all(w.db, 'select * from audit')).includes('marker-text-77'))
    // Telegram without a bot token: nothing breaks, nothing is sent, and the page says so
    assert.deepEqual(await w.app.alerts(), { connected: false, queued: 0, sent: 0 })
    assert.equal((await a.call('/api/tg')).j.bot, false)
  } finally {
    ;[console.log, console.error, console.warn] = keep
    w.stop()
  }
})

test('the browser never turns a message into HTML: only http(s) links and names', async () => {
  // chat.js is a browser module: its text function is run here with the few names it needs
  const src = fs.readFileSync(new URL('../web/chat.js', import.meta.url), 'utf8')
  const body = src.slice(src.indexOf('const LINK ='), src.indexOf('let words = null')).replace('export function rich', 'function rich')
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch])
  const rich = new Function('esc', 'x', `${body}; return rich`)(esc, { state: { me: { id: 1 } } })
  assert.equal(rich('<img src=x onerror=alert(1)>'), '&lt;img src=x onerror=alert(1)&gt;')
  assert.equal(rich('javascript:alert(1) data:text/html,x ftp://a.b'), 'javascript:alert(1) data:text/html,x ftp://a.b')
  assert.equal(rich('see https://a.co/x?y=1&z=2.'), 'see <a href="https://a.co/x?y=1&amp;z=2" target="_blank" rel="noopener noreferrer nofollow">https://a.co/x?y=1&amp;z=2</a>.')
  assert.ok(!/<(?!a |\/a|span |\/span)/.test(rich('https://a.co/"><script>x</script> @<b>', [{ id: 2, name: '<b>' }])))
  assert.equal(rich('@Ann hi mail@ann.co', [{ id: 1, name: 'Ann' }]), '<span class="at you">@Ann</span> hi mail@ann.co')
})

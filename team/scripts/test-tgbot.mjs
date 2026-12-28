// The team's screens in @GullyLabsBot (server/tgbot.mjs): every screen reachable, Back everywhere, limits held, no dead
// end, old buttons answered kindly, only the linked person's own data, no key ever asked for, each animation uploaded once.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import * as c from '../server/core.mjs'
import * as bot from '../server/tgbot.mjs'
import * as tg from '../server/telegram.mjs'
import * as fixed from '../server/fixedpay.mjs'
import { labsLinks } from '../server/registry.mjs'
import { one, openDb, run } from '../server/db.mjs'

const T0 = Date.parse('2026-12-30T18:00:00Z') // a Wednesday
const BASE = 'https://team.gullylabs.xyz'
function world() {
  const db = openDb(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tgbot-')), 'team.sqlite'))
  c.ensureOwner(db, T0, { sub: 'o', email: 'owner@gullylabs.xyz' })
  const owner = one(db, "select * from members where role = 'owner'")
  const mk = (email, name, role, id) => {
    const m = c.invite(db, T0, owner, { email, name, role })
    c.memberForSignIn(db, T0, { sub: email, email, emailVerified: true, name })
    if (id) tg.link(db, T0, m, { id: String(id), username: null })
    return one(db, 'select * from members where id = ?', m.id)
  }
  const amb = mk('amb@example.com', 'Lena <b>Park', 'ambassador', 300)
  const other = mk('other@example.com', 'Other Person', 'ambassador', 301)
  const task = (title, a) => c.createTask(db, T0, owner, { template: 'forum_post', product: 'routerhouse', title, ...(a ? { assigneeId: a.id } : {}) })
  const calls = []
  let n = 0
  const st = { fail: null }
  const call = async (method, body) => {
    const form = body instanceof FormData
    const x = form ? Object.fromEntries([...body.entries()].map(([k, v]) => [k, k === 'reply_markup' || k === 'media' ? JSON.parse(v) : v])) : body
    calls.push({ m: method, b: x, form })
    const f = st.fail?.(method, x, form)
    if (f) return { ok: false, status: f.status ?? 400, result: null, error: f.error }
    const clip = form ? (x.clip ?? x.animation)?.name : null
    return { ok: true, status: 200, result: clip ? { animation: { file_id: `F-${clip}`, file_unique_id: `U-${clip}` } } : { message_id: ++n } }
  }
  const press = async (data, from = 300, message = { message_id: 5, chat: { id: from, type: 'private' } }) => {
    const w = bot.wants(db, { callback_query: { id: 'q', data, from: { id: from }, message } })
    if (!w) return null
    await bot.handle(db, T0, call, w, { base: BASE })
    return calls.at(-1)
  }
  const say = (text, from = 300, type = 'private') => bot.wants(db, { message: { text, from: { id: from, is_bot: false }, chat: { id: type === 'private' ? from : -100, type } } })
  return { db, owner, amb, other, task, calls, call, press, say, st }
}
const me = (w, id = 300) => one(w.db, 'select * from members where tg_user_id = ?', String(id))
const routes = (v) => v.keyboard.flat().map((x) => x.callback_data).filter((x) => x?.startsWith('tm:')).map((x) => x.slice(3))
const plain = (t) => t.replace(/<[^>]+>/g, '')

/** Walks every button from Home and holds each screen to the limits. */
function walk(w, who) {
  const seen = new Map()
  const todo = ['home']
  while (todo.length) {
    const r = todo.pop()
    if (seen.has(r)) continue
    const v = bot.screen(w.db, T0, who, r, { base: BASE })
    seen.set(r, v)
    const words = plain(v.text)
    assert.ok(words.split('\n').length <= 3, `${r}: more than 3 lines`)
    for (const l of words.split('\n')) assert.ok(l.length <= 110, `${r}: long line (${l.length}): ${l}`)
    assert.ok(v.text.length <= 1024, r)
    assert.ok(bot.clip(v.clip).buf.length > 1000, `${r}: its animation`)
    assert.ok(!/undefined|null|NaN/.test(JSON.stringify(v).replaceAll('":null', '')), r)
    const list = /^(?:mine|open|proof):/.test(r)
    const last = v.keyboard.at(-1).map((x) => x.text)
    if (!['home', 'tutend', ...(who ? ['linked'] : [])].includes(r)) assert.ok(last.includes('Home') || last.includes('Cancel') || last.includes('Skip'), `${r}: no way home (${last})`)
    const body = v.keyboard.slice(0, -1).flat()
    assert.ok(body.length <= (list ? 7 : 6), `${r}: ${body.length} buttons`)
    for (const row of v.keyboard) assert.ok(row.length >= 1 && row.length <= 2, `${r}: a row of ${row.length}`)
    for (const x of v.keyboard.flat()) {
      if (x.callback_data) assert.ok(Buffer.byteLength(x.callback_data) <= 64, x.callback_data)
      assert.ok(x.callback_data || x.url || x.web_app, `${r}: a button that does nothing`)
      if (x.web_app) assert.ok(x.web_app.url.startsWith(`${BASE}/tg?to=%2F`), x.web_app.url)
      if (!list) assert.ok(x.text.split(' ').length <= 4 && x.text.length <= 16, `${r}: long label ${x.text}`)
    }
    todo.push(...routes(v))
  }
  return seen
}

test('linked: every screen is reached from Home, each within the limits, none a dead end', () => {
  const w = world()
  for (let i = 1; i <= 7; i++) w.task(`Open task number ${i} with a long title that has to be cut somewhere`)
  for (let i = 1; i <= 6; i++) w.task(`Held ${i}`, w.amb)
  fixed.setPlan(w.db, T0, w.owner, w.amb.id, { weeklyUsd: 70, startDay: '2026-12-28', payout: 'weekly' })
  const seen = walk(w, me(w))
  for (const r of ['tasks', 'mine:1', 'mine:2', 'open:1', 'open:2', 'proof:1', 'pay', 'wallet:1', 'wallet:2', 'wallet:3', 'invite', 'links', 'help', 'tut:1', 'tut:2', 'tut:3', 'tut:4', 'tutend', 'fd', 'fd:1', 'fd:5', 'fdok', 'safety']) assert.ok(seen.has(r), `${r} is not reached`)
  assert.ok([...seen.keys()].some((r) => r.startsWith('take:')) && [...seen.keys()].some((r) => r.startsWith('pf:')) && [...seen.keys()].some((r) => r.startsWith('ps:')))
  assert.equal(seen.get('mine:1').keyboard.slice(0, 5).every((r) => r.length === 1), true, '5 rows, then Next')
  assert.deepEqual(seen.get('mine:1').keyboard[5].map((x) => x.text), ['Next ›'])
  assert.deepEqual(seen.get('home').keyboard.flat().map((x) => x.text), ['Tasks', 'Pay', 'Invite', 'Tutorial', 'Links', 'Open app'])
  // Mon, Tue and Wed of a $70 week, and the next Monday
  assert.equal(plain(seen.get('home').text), 'Hi Lena\n6 open tasks. $30.00 earned this week. Payday Mon, Jan 4.')
  for (const [r, v] of seen) assert.ok(!/Other|other@|amb@/.test(v.text), `${r}: somebody else's data`)
})

test('not linked: Apply, invite, link, tutorial and links; the public menu one press away; nothing about the team', () => {
  const w = world()
  w.task('SECRET TASK')
  const seen = walk(w, null)
  for (const r of ['code', 'link:1', 'link:2', 'linked', 'tut:4', 'links', 'help']) assert.ok(seen.has(r), r)
  const home = seen.get('home').keyboard.flat()
  assert.deepEqual(home.map((x) => x.text), ['Apply', 'I have an invite', 'Link account', 'Tutorial', 'Links', 'Products'])
  assert.equal(home.at(-1).callback_data, 'm!', "the hub's own menu, as a new message")
  assert.equal(home[0].url, `${BASE}/apply`)
  // a member's button pressed by somebody who is not linked shows the way in, never data
  for (const r of ['tasks', 'mine:1', 'pay', 't:1', 'takeit:1', 'ps:1']) assert.ok(!/SECRET/.test(bot.screen(w.db, T0, null, r, { base: BASE }).text) && /Link your account first/.test(bot.screen(w.db, T0, null, r, { base: BASE }).text), r)
})

test('steppers say the step they are on; no screen asks for a key, and the wallet one warns', () => {
  const w = world()
  const t = w.task('One')
  const s = (r, who = me(w)) => bot.screen(w.db, T0, who, r, { base: BASE }).text
  assert.match(s('open:1'), /Step 1 of 3/)
  assert.match(s(`take:${t.id}`), /Step 2 of 3/)
  assert.match(s('link:1', null), /Step 1 of 2/)
  assert.match(s('wallet:1'), /Step 1 of 3.*\nNever type a seed phrase or key in any chat\./)
  assert.match(s('wallet:3'), /No wallet yet/)
  for (let i = 1; i <= 4; i++) assert.match(s(`tut:${i}`), new RegExp(`${i} of 4`))
  // the first day: what is done is read from the portal, "fd" opens the first step that is left, each step has Back
  assert.match(s('fd'), /Set your wallet<\/b>\nStep 2 of 5\./)
  assert.match(s('fd', null), /Step 1 of 5/)
  c.assignTask(w.db, T0, w.amb, t.id, w.amb.id)
  assert.match(s('fd:3'), /Step 3 of 5\. Done\./)
  assert.match(s('fd:5'), /No weekly pay is set for you/)
  fixed.setPlan(w.db, T0, w.owner, w.amb.id, { weeklyUsd: 70, startDay: '2026-12-28', payout: 'weekly' })
  assert.match(s('fd:5'), /not switched on yet/, 'pay is never promised while payouts are off')
  run(w.db, "insert or replace into settings (key, value) values ('payouts_open', '1')")
  assert.match(s('fd:5'), /Next payday: Mon, Jan 4/)
  for (let i = 2; i <= 5; i++) assert.equal(bot.screen(w.db, T0, me(w), `fd:${i}`, { base: BASE }).keyboard.at(-1)[0].callback_data, `tm:fd:${i - 1}`)
  const src = fs.readFileSync(new URL('../server/tgbot.mjs', import.meta.url), 'utf8')
  assert.doesNotMatch(src, /force_reply|guarantee|earn up to|passive|🚀|💰/i)
})

test('take a task from the chat: it is theirs, once; a task somebody else took is refused and never moved', async () => {
  const w = world()
  const a = w.task('Free one')
  const b = w.task('Held by other', w.other)
  await w.press(`tm:takeit:${a.id}`)
  assert.equal(one(w.db, 'select assignee_id a from tasks where id = ?', a.id).a, w.amb.id)
  assert.match(w.calls.at(-1).b.media?.caption ?? w.calls.at(-1).b.caption, /It is yours/)
  await w.press(`tm:takeit:${b.id}`)
  assert.equal(one(w.db, 'select assignee_id a from tasks where id = ?', b.id).a, w.other.id)
  // the owner can assign anything in the portal, but a button here never takes a task away from a person
  tg.link(w.db, T0, w.owner, { id: '1', username: null })
  await w.press(`tm:takeit:${b.id}`, 1)
  assert.equal(one(w.db, 'select assignee_id a from tasks where id = ?', b.id).a, w.other.id)
  await w.press(`tm:takeit:${a.id}`, 999)
  assert.equal(one(w.db, 'select assignee_id a from tasks where id = ?', a.id).a, w.amb.id, 'not linked: nothing is taken')
})

test('one message, edited in place; each animation is uploaded once; an edit Telegram refuses becomes a new message', async () => {
  const w = world()
  await w.press('tm:home')
  assert.deepEqual(w.calls.map((x) => [x.m, x.form]), [['answerCallbackQuery', false], ['editMessageMedia', true]])
  const at = { message_id: 5, chat: { id: 300, type: 'private' }, animation: { file_unique_id: 'U-home.mp4' } }
  await w.press('tm:tasks', 300, at)
  assert.deepEqual([w.calls.at(-1).m, w.calls.at(-1).b.message_id], ['editMessageCaption', 5])
  await w.press('tm:tut:1', 300, at)
  await w.press('tm:tut:1', 300, at)
  assert.deepEqual(w.calls.filter((x) => x.m === 'editMessageMedia').map((x) => x.form), [true, true, false], 'the second time by file id')
  w.st.fail = (m) => (m.startsWith('edit') ? { error: "Bad Request: message can't be edited" } : null)
  await w.press('tm:tasks', 300, at)
  assert.equal(w.calls.at(-1).m, 'sendAnimation')
  w.st.fail = (m) => (m.startsWith('edit') ? { error: 'Bad Request: message is not modified' } : null)
  const n = w.calls.length
  await w.press('tm:tasks', 300, at)
  assert.deepEqual(w.calls.slice(n).map((x) => x.m), ['answerCallbackQuery', 'editMessageCaption'], 'pressed twice: nothing new is sent')
  // a file id Telegram dropped is uploaded again; without media at all the words still arrive
  w.st.fail = (m, b, form) => (m.startsWith('edit') || (m === 'sendAnimation' && !form) ? { error: 'Bad Request: wrong file identifier' } : null)
  await w.press('tm:tasks', 300, at)
  assert.deepEqual([w.calls.at(-1).m, w.calls.at(-1).form], ['sendAnimation', true])
  w.st.fail = (m) => (m === 'answerCallbackQuery' || m === 'sendMessage' ? null : { error: 'Bad Request' })
  await w.press('tm:tasks', 300, at)
  assert.equal(w.calls.at(-1).m, 'sendMessage')
})

test('an old or broken button gets a kind answer and Home; a task that is gone leads back', async () => {
  const w = world()
  await w.press('tm:something:old')
  assert.match(w.calls[0].b.text, /older menu/)
  assert.match(w.calls.at(-1).b.media.caption, /^<b>Hi Lena/)
  assert.match(bot.screen(w.db, T0, me(w), 't:9999', { base: BASE }).text, /not there any more/)
})

test('what the portal takes: private chats of the person themselves; a plain /start only when linked; groups never', async () => {
  const w = world()
  for (const [t, r] of [['/start', 'home'], ['/start portal', 'home'], ['/tasks', 'tasks'], ['/proof', 'proof:1'], ['/pay', 'pay'], ['/points@GullyLabsBot', 'pay'], ['/invite', 'invite'], ['/tutorial', 'tut:1'], ['/links', 'links'], ['/teamhelp', 'help'], ['/start tm-first', 'fd'], ['/start tm-tasks', 'mine:1'], ['/start tm-pay', 'pay'], ['/start tm-help', 'help'], ['/start tm-take-12', 'take:12'], ['/start tm-nope', undefined]]) assert.equal(w.say(t)?.route, r, t)
  for (const [t, r] of [['/start', undefined], ['/start portal', 'home'], ['/tasks', undefined], ['/tutorial', 'tut:1'], ['/links', 'links']]) assert.equal(w.say(t, 999)?.route, r, `${t} from a stranger`)
  for (const t of ['/start abcdefghijklmnop1234', '/start contact', '/tasks please', 'hello', '/help', '/gap NVDA']) assert.equal(w.say(t), null, t)
  for (const t of ['/start', '/tasks', '/links']) assert.equal(w.say(t, 300, 'supergroup'), null, `${t} in a group`)
  assert.equal(await w.press('tm:home', 300, { message_id: 1, chat: { id: -100, type: 'supergroup' } }), null)
  assert.equal(await w.press('tm:home', 300, { message_id: 1, chat: { id: 301, type: 'private' } }), null, "never another person's chat")
  assert.equal(bot.wants(w.db, { callback_query: { id: 'q', data: 'm', from: { id: 300 }, message: { chat: { id: 300, type: 'private' } } } }), null)
  run(w.db, "update members set status = 'removed' where id = ?", w.amb.id)
  assert.equal(w.say('/tasks'), null, 'a person who left the team')
})

test('right after linking: one message with the tutorial, once', async () => {
  const w = world()
  await bot.welcome(w.db, T0, w.call, w.amb, BASE)
  await bot.welcome(w.db, T0, w.call, w.amb, BASE)
  assert.equal(w.calls.length, 1)
  assert.match(w.calls[0].b.caption, /This chat is linked[\s\S]*tutorial/)
  assert.deepEqual(w.calls[0].b.reply_markup.inline_keyboard.flat().map((x) => x.text), ['Tutorial', 'Skip'])
})

test('links come from the registry; the retired Discord invite is nowhere the team or the bot can show', () => {
  const L = labsLinks()
  assert.deepEqual(Object.keys(L).sort(), ['discord', 'github', 'telegram', 'telegramGroup', 'website', 'x'])
  assert.equal(L.telegramGroup, 'https://t.me/GullyLabsChat')
  assert.equal(L.telegram, 'https://t.me/GullyLabsNews')
  assert.match(L.discord, /nN5ZBJpZVm$/)
  const w = world()
  const urls = bot.screen(w.db, T0, null, 'links', { base: BASE }).keyboard.flat().filter((x) => x.url).map((x) => x.url)
  // GitHub is one press away on the website; six buttons is the limit of a screen
  assert.deepEqual(urls.sort(), Object.entries(L).filter(([k]) => k !== 'github').map(([, v]) => v).sort())
  const root = new URL('../../', import.meta.url)
  const bad = []
  const look = (dir) => {
    for (const f of fs.readdirSync(new URL(dir, root), { withFileTypes: true })) {
      const p = `${dir}${f.name}`
      if (f.isDirectory()) look(`${p}/`)
      else if (/\.(m?js|tsx?|html|json|md)$/.test(f.name) && !p.endsWith('test-tgbot.mjs') && fs.readFileSync(new URL(p, root), 'utf8').includes('tY2ErsNNBp')) bad.push(p)
    }
  }
  for (const d of ['team/', 'server/', 'src/', 'public/']) if (fs.existsSync(new URL(d, root))) look(d)
  assert.deepEqual(bad, [])
})

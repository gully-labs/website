// The team side of @GullyLabsBot (server/tgbot.mjs): every screen reachable, Back everywhere, limits held, no dead
// end, old buttons answered kindly, only the linked person's own data, no key ever asked for, each animation uploaded once.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import * as c from '../server/core.mjs'
import * as cards from '../server/tgcards.mjs'
import * as go from '../server/golink.mjs'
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
    await bot.handle(db, T0, call, w, { base: BASE, link: tg.link, env: {}, xl: { configured: true, drop() {} } })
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
  const todo = ['home', 'tut:1', 'links', 'help', 'safety']
  while (todo.length) {
    const r = todo.pop()
    if (seen.has(r) || /^(?:x$|join|ap)/.test(r)) continue // Close, and Apply (test-applybot.mjs)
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
    assert.ok(['Close', 'Cancel'].includes(last.at(-1)), `${r}: no Close (${last})`)
    if (who && !['home', 'link', 'tutend'].includes(r)) assert.ok(last.includes('Home') || last.includes('Cancel') || last.includes('Skip'), `${r}: no way home (${last})`)
    const body = v.keyboard.slice(0, -1).flat()
    assert.ok(body.length <= (list ? 7 : 5), `${r}: ${body.length} buttons`)
    for (const row of v.keyboard) assert.ok(row.length >= 1 && row.length <= 3, `${r}: a row of ${row.length}`)
    for (const x of v.keyboard.flat()) {
      if (x.callback_data) assert.ok(Buffer.byteLength(x.callback_data) <= 64, x.callback_data)
      assert.ok(x.callback_data || x.url || x.web_app, `${r}: a button that does nothing`)
      if (x.web_app) assert.ok(x.web_app.url.startsWith(who ? `${BASE}/tg?to=%2F` : `${BASE}/tg`), x.web_app.url)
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
  assert.deepEqual(seen.get('mine:1').keyboard[5].map((x) => x.text), ['Next'])
  assert.deepEqual(seen.get('home').keyboard.flat().map((x) => x.text), ['Tasks', 'Send proof', 'Pay', 'Invite', 'Help', 'Gully Labs menu', 'Close'])
  assert.equal(seen.get('home').keyboard.at(-1)[0].callback_data, 'm:t', "the hub's own menu, which then says Team")
  // Mon, Tue and Wed of a $70 week, and the next Monday
  assert.equal(plain(seen.get('home').text), 'Hi Lena\n6 tasks wait for you.\n$30.00 earned this week. Payday Mon, Jan 4.')
  for (const [r, v] of seen) assert.ok(!/Other|other@|amb@/.test(v.text), `${r}: somebody else's data`)
})

// Owner 2026-12-29: "Hi 0xC46E…a07A, 0 open tasks. No weekly pay set." with a picture marked "Example".
test('the greeting: a person\'s name, never a wallet; with nothing to do it says what comes next; no line about pay that is not set', () => {
  const w = world()
  const home = (id = 300, first = null) => bot.screen(w.db, T0, me(w, id), 'home', { base: BASE, first })
  const named = (name) => run(w.db, 'update members set name = ? where tg_user_id = ?', name, '300')
  for (const [name, first, want] of [['0xC46E…a07A', 'Ada', 'Hi Ada'], ['0xC46E…a07A', null, 'Hello'], ['0xC46E…a07A', '0xdead', 'Hello'], ['Owner', 'Ada', 'Hi Ada'], ['', 'Ada', 'Hi Ada'], ['lena@example.com', 'Ada', 'Hi Ada'], ['Lena Park', 'Ada', 'Hi Lena'], ['', '<b>x', 'Hi &lt;b&gt;x']]) {
    named(name)
    assert.equal(home(300, first).text.split('\n')[0], `<b>${want}</b>`, `${name} / ${first}`)
  }
  named('Lena Park')
  // nothing to take, one, several
  assert.match(home().text, /Nothing waits for you\. New tasks are added each morning\.$/)
  assert.equal(home().keyboard[0][0].callback_data, 'tm:pay')
  w.task('One')
  assert.match(home().text, /Nothing waits for you\. Next: take the one open task\.$/)
  assert.deepEqual(home().keyboard[0].map((x) => [x.text, x.callback_data]), [['Take a task', 'tm:open:1']])
  w.task('Two')
  assert.match(home().text, /Next: take one of 2 open tasks\.$/)
  assert.doesNotMatch(home().text, /weekly pay|0 open/i)
  // the owner: what waits for them, and the button opens it
  tg.link(w.db, T0, w.owner, { id: '900', username: null })
  assert.match(home(900, 'Ada').text, /^<b>Hi Ada<\/b>\nNothing waits for you\./)
  const t = w.task('Three', w.amb)
  c.submitProof(w.db, T0, me(w), t.id, { url: 'https://example.com/p', note: 'x' })
  assert.match(home(900).text, /1 proof waits for you\./)
  assert.match(home(900).keyboard[0][0].web_app.url, /to=%2Ftasks%2Freview$/)
  // the clip behind the greeting is made without sample rows
  const src = fs.readFileSync(new URL('./build-tg-clips.mjs', import.meta.url), 'utf8')
  assert.match(src, /home: \['Gully Labs team', '[^']+', false\]/)
})

test('not linked: the way in and nothing else; nothing about the team', () => {
  const w = world()
  w.task('SECRET TASK')
  const seen = walk(w, null)
  for (const [r, v] of seen) assert.ok(!/SECRET|Lena/.test(JSON.stringify(v)), r)
  const url = `${BASE}/go/abc`
  const home = bot.screen(w.db, T0, null, 'home', { base: BASE, go: url }).keyboard.flat()
  assert.deepEqual(home.map((x) => x.text), ['Sign in', 'Join the team', 'Gully Labs menu', 'Close'])
  assert.equal(home[0].web_app.url, url, 'one button into the browser, no "Next" and no "Check"')
  assert.equal(home[1].callback_data, 'tm:join', 'Apply is here in the chat, not a link')
  // a member's button pressed by somebody who is not linked shows the way in, never data
  for (const r of ['tasks', 'mine:1', 'pay', 't:1', 'takeit:1', 'ps:1', 'proof:1', 'invite', 'wallet:3', 'fd']) {
    const v = bot.screen(w.db, T0, null, r, { base: BASE, go: url })
    assert.match(v.text, /for people on the team/, r)
    assert.deepEqual(v.keyboard.flat().map((x) => x.text), ['Sign in', 'Join the team', 'Gully Labs menu', 'Close'], r)
  }
})

test('steppers say the step they are on; no screen asks for a key, and the wallet one warns', () => {
  const w = world()
  const t = w.task('One')
  const s = (r, who = me(w)) => bot.screen(w.db, T0, who, r, { base: BASE }).text
  assert.match(s('open:1'), /Step 1 of 3/)
  assert.match(s(`take:${t.id}`), /Step 2 of 3/)
  assert.match(s('wallet:1'), /Step 1 of 3.*\nNever type a seed phrase or key in any chat\./)
  assert.match(s('wallet:3'), /No wallet yet/)
  for (let i = 1; i <= 4; i++) assert.match(s(`tut:${i}`), new RegExp(`${i} of 4`))
  // the first day: what is done is read from the portal, "fd" opens the first step that is left, each step has Back
  assert.match(s('fd'), /Set your wallet<\/b>\nStep 2 of 5\./)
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

test('what the portal takes: private chats of the person themselves; a plain /start is the hub, for everybody; groups never', async () => {
  const w = world()
  const code = 'a'.repeat(43)
  for (const [t, r] of [['/start', undefined], ['/start portal', 'home'], ['/portal', 'home'], ['/start apply', 'join'], ['/apply', 'join'], ['/team', 'join'], [`/start ok-${code}`, `ok:${code}`], ['/tasks', 'tasks'], ['/proof', 'proof:1'], ['/pay', 'pay'], ['/points@GullyLabsBot', 'pay'], ['/invite', 'invite'], ['/tutorial', 'tut:1'], ['/links', 'links'], ['/teamhelp', 'help'], ['/start tm-first', 'fd'], ['/start tm-tasks', 'mine:1'], ['/start tm-pay', 'pay'], ['/start tm-help', 'help'], ['/start tm-proof', 'proof:1'], ['/start tm-take-12', 'take:12'], ['/start tm-nope', undefined]]) assert.equal(w.say(t)?.route, r, t)
  // somebody who is not on the team: a member command is answered with the way in
  for (const [t, r] of [['/start', undefined], ['/start portal', 'home'], ['/start apply', 'join'], ['/tasks', 'tasks'], ['/pay', 'tasks'], ['/tutorial', 'tut:1'], ['/links', 'links']]) assert.equal(w.say(t, 999)?.route, r, `${t} from a stranger`)
  for (const t of ['/start abcdefghijklmnop1234', '/start contact', '/start ok-short', '/tasks please', 'hello', '/help', '/gap NVDA']) assert.equal(w.say(t), null, t)
  for (const t of ['/start', '/start portal', '/tasks', '/links', '/apply']) assert.equal(w.say(t, 300, 'supergroup'), null, `${t} in a group`)
  assert.equal(await w.press('tm:home', 300, { message_id: 1, chat: { id: -100, type: 'supergroup' } }), null)
  assert.equal(await w.press('tm:home', 300, { message_id: 1, chat: { id: 301, type: 'private' } }), null, "never another person's chat")
  assert.equal(bot.wants(w.db, { callback_query: { id: 'q', data: 'm', from: { id: 300 }, message: { chat: { id: 300, type: 'private' } } } }), null)
  run(w.db, "update members set status = 'removed' where id = ?", w.amb.id)
  assert.equal(w.say('/tasks')?.route, 'tasks')
  assert.equal(bot.onTeam(w.db, 300), false)
  await w.press('tm:tasks')
  assert.match(w.calls.at(-1).b.media.caption, /for people on the team/, 'a person who left the team sees the way in, no task')
})

test('an applicant, or anybody not linked, trying every member command and button: no task, pay, name or change', async () => {
  const w = world()
  const t = w.task('SECRET TASK')
  const held = w.task('SECRET HELD', w.amb)
  const before = JSON.stringify([one(w.db, 'select count(*) n, group_concat(assignee_id) a, group_concat(status) s from tasks'), one(w.db, 'select count(*) n, group_concat(tg_user_id) t from members')])
  for (const cmd of ['/tasks', '/proof', '/pay', '/points', '/invite', '/teamhelp', '/start tm-tasks', '/start tm-open', '/start tm-pay', `/start tm-take-${t.id}`, '/start portal']) {
    const x = w.say(cmd, 999)
    await bot.handle(w.db, T0, w.call, x, { base: BASE, link: tg.link })
  }
  for (const d of [`t:${t.id}`, `take:${t.id}`, `takeit:${t.id}`, `pf:${held.id}`, `ps:${held.id}`, 'mine:1', 'open:1', 'pay', 'wallet:3', 'fdok', 'ap:in', 'ap:send', 'home']) await w.press(`tm:${d}`, 999)
  assert.ok(w.calls.length > 20)
  assert.ok(!/SECRET|Lena|amb@|\$\d/.test(JSON.stringify(w.calls.map((x) => x.b))))
  assert.equal(JSON.stringify([one(w.db, 'select count(*) n, group_concat(assignee_id) a, group_concat(status) s from tasks'), one(w.db, 'select count(*) n, group_concat(tg_user_id) t from members')]), before)
})

test('Close in a private chat: the card goes; when Telegram refuses, its buttons do; nothing else changes', async () => {
  const w = world()
  const t = w.task('One', w.amb)
  await w.press('tm:x')
  assert.deepEqual(w.calls.map((x) => x.m), ['answerCallbackQuery', 'deleteMessage'])
  assert.equal(w.calls[1].b.message_id, 5)
  w.st.fail = (m) => (m === 'deleteMessage' ? { error: "Bad Request: message can't be deleted" } : null)
  await w.press('tm:x', 300, { message_id: 6, chat: { id: 300, type: 'private' }, animation: { file_unique_id: 'U' } })
  assert.equal(w.calls.at(-1).m, 'editMessageCaption')
  assert.deepEqual(w.calls.at(-1).b.reply_markup, { inline_keyboard: [] })
  assert.ok(w.calls.at(-1).b.caption.length < 60)
  assert.equal(one(w.db, 'select assignee_id a from tasks where id = ?', t.id).a, w.amb.id)
})

test('right after linking: the tasks, with the tutorial offered once', async () => {
  const w = world()
  await bot.welcome(w.db, T0, w.call, w.amb, BASE)
  await bot.welcome(w.db, T0, w.call, w.amb, BASE)
  assert.equal(w.calls.length, 1)
  assert.match(w.calls[0].b.caption, /^<b>Linked<\/b>\n[\s\S]*tutorial/)
  assert.deepEqual(w.calls[0].b.reply_markup.inline_keyboard.flat().map((x) => x.text), ['Tutorial', 'Skip', 'Close'])
})

/* ------------------------------------------------------ into the browser and back --- */

test('a link into the browser: one account, one step, 15 minutes, used once, only its hash is kept', () => {
  const w = world()
  const ada = { id: 900, username: 'ada', first_name: 'Ada' }
  const tok = (url) => url.split('/go/')[1]
  const a = tok(go.make(w.db, T0, ada, 'team', BASE))
  assert.match(a, go.TOKEN)
  assert.ok(!JSON.stringify(go.openFor(w.db, 900)).includes(a), 'the token itself is not in the table')
  assert.equal(go.peek(w.db, T0, a).tg_username, 'ada')
  assert.ok(go.peek(w.db, T0, a), 'reading it (a link preview) uses nothing up')
  assert.equal(go.peek(w.db, T0 + go.GO_MS + 1, a), null, 'expired')
  assert.equal(go.open(w.db, T0 + go.GO_MS + 1, a), null, 'expired: cannot be opened')
  const o = go.open(w.db, T0, a)
  assert.ok(o.pass)
  assert.equal(go.open(w.db, T0, a), null, 'replayed')
  assert.equal(go.peek(w.db, T0, a), null)
  const b1 = tok(go.make(w.db, T0, ada, 'team', BASE))
  go.make(w.db, T0, ada, 'team', BASE)
  assert.equal(go.open(w.db, T0, b1), null, 'a newer link ends the older one')
  assert.equal(go.byPass(w.db, T0 + go.PASS_MS + 1, o.pass), null, 'the browser pass runs out')
  // the code that comes back
  const g = go.byPass(w.db, T0, o.pass)
  const codeOf = (u) => new URL(u).searchParams.get('start').slice(go.START.length)
  const c1 = codeOf(go.confirm(w.db, T0, g, `member:${w.amb.id}`))
  const c2 = codeOf(go.confirm(w.db, T0, g, `member:${w.amb.id}`))
  assert.equal(go.finish(w.db, T0, c1, 900).why, 'dead', 'only the last code counts')
  assert.equal(go.finish(w.db, T0 + go.CODE_MS + 1, c2, 900).why, 'dead', 'expired')
  assert.equal(go.finish(w.db, T0, c2, 900).ok, true)
  assert.equal(go.finish(w.db, T0, c2, 900).why, 'dead', 'replayed')
  for (const x of ['', null, 'x', 'a'.repeat(43)]) assert.equal(go.finish(w.db, T0, x, 900).ok, false)
  for (let i = 0; i < 17; i++) go.make(w.db, T0, ada, 'x', BASE)
  assert.throws(() => go.make(w.db, T0, ada, 'x', BASE), (e) => e.status === 429)
})

test('/start portal is one step; a forwarded link never links somebody else, in either direction', async () => {
  const w = world()
  const mk = (email) => {
    const m = c.invite(w.db, T0, w.owner, { email, name: email.split('@')[0], role: 'ambassador' })
    c.memberForSignIn(w.db, T0, { sub: email, email, emailVerified: true, name: email.split('@')[0] })
    return one(w.db, 'select * from members where id = ?', m.id)
  }
  const kim = mk('kim@example.com')
  const lee = mk('lee@example.com')
  const opt = { base: BASE, link: tg.link }
  const send = async (text, from) => {
    await bot.handle(w.db, T0, w.call, bot.wants(w.db, { message: { text, from: { ...from, is_bot: false }, chat: { id: from.id, type: 'private' } } }), opt)
    return w.calls.at(-1).b
  }
  const linkIn = (b) => b.reply_markup.inline_keyboard.flat().find((x) => x.text === 'Sign in').web_app.url
  /** What the browser does once somebody signed in there and pressed yes. */
  const browser = (url, member) => {
    const o = go.open(w.db, T0, url.split('/go/')[1])
    return new URL(go.confirm(w.db, T0, o.row, `member:${member.id}`)).searchParams.get('start')
  }
  const tgOf = (m) => one(w.db, 'select tg_user_id t from members where id = ?', m.id).t
  const [KIM, EVE] = [{ id: 901, username: 'kim' }, { id: 902, username: 'eve' }]

  // Eve makes a link and sends it to Kim, who signs in as Kim and says yes. The code opens in Kim's Telegram, not Eve's.
  const s1 = browser(linkIn(await send('/start portal', EVE)), kim)
  const r1 = await send(`/start ${s1}`, KIM)
  assert.match(r1.text, /Nothing was linked[\s\S]*another Telegram account/)
  assert.equal(tgOf(kim), null)
  assert.match((await send(`/start ${s1}`, EVE)).text, /Nothing was linked/, 'and the code is dead for Eve too')
  assert.equal(tgOf(kim), null)
  assert.equal(one(w.db, "select count(*) n from audit where action = 'tg.go_other'").n, 1, 'written down')

  // Kim's own link in the wrong hands: Eve signs in as somebody else on the team and the code comes back from Eve's Telegram
  const s2 = browser(linkIn(await send('/start portal', KIM)), lee)
  await send(`/start ${s2}`, EVE)
  assert.equal(tgOf(lee), null)
  assert.equal(tgOf(kim), null)

  // the real thing: one link, one yes, back, Linked, and the tasks
  const s3 = browser(linkIn(await send('/start portal', KIM)), kim)
  const done = await send(`/start ${s3}`, KIM)
  assert.equal(tgOf(kim), '901')
  assert.match(done.caption, /^<b>Linked<\/b>\nYou hold 0/)
  assert.ok(done.reply_markup.inline_keyboard.flat().some((x) => x.text === 'My tasks'))
  // Lee signs in on a link of Kim's Telegram, which belongs to Kim now: refused in plain words, nothing moves
  const again = go.make(w.db, T0, KIM, 'team', BASE)
  const r4 = await send(`/start ${browser(again, lee)}`, KIM)
  assert.match(r4.text ?? r4.caption, /Nothing was linked/)
  assert.deepEqual([tgOf(kim), tgOf(lee)], ['901', null])
  assert.match((await send('/start portal', KIM)).caption, /^<b>Hi kim/, 'linked: the same link opens the team side')
})

/* ------------------------------------------------------------- cards in the group --- */

test('the group card: one line, one button, nothing about anybody, the same words for whoever types', () => {
  const w = world()
  w.task('SECRET', w.amb)
  for (const x of ['tasks', 'today', 'proof', 'pay', 'points', 'invite', 'tutorial', 'menu', 'help', 'products', 'status', 'apply', 'gap', 'gap NVDA', 'portal', 'links']) {
    const v = bot.groupCard(`/${x}`, true)
    assert.equal(v.text.split('\n').length, 1, x)
    assert.deepEqual(v.keyboard.map((r) => r.length), [1, 1], x)
    assert.match(v.keyboard[0][0].url, /^https:\/\/t\.me\/GullyLabsBot\?start=[A-Za-z0-9_-]{1,64}$/)
    assert.equal(v.keyboard[1][0].callback_data, 'tm:x')
  }
  assert.equal(bot.groupCard('/gap@GullyLabsBot', true).text, 'Which stock? Example: /gap NVDA')
  assert.equal(bot.groupCard('/pay', false).keyboard[0][0].url, 'https://t.me/GullyLabsBot?start=apply', 'not on the team: Apply')
  assert.equal(bot.groupCard('/nothing', true), null)
})

test('cards in the group close: by the asker or an admin, never a stranger; untouched ones after two minutes, also after a restart', async () => {
  const w = world()
  const admins = new Set([77])
  const calls = []
  let id = 100
  let pinnedId = null
  let refuse = false
  const call = async (m, b) => {
    calls.push([m, b.message_id ?? null])
    if (m === 'sendMessage') return { ok: true, status: 200, result: { message_id: ++id } }
    if (m === 'getChatMember') return { ok: true, status: 200, result: { status: admins.has(b.user_id) ? 'administrator' : 'member' } }
    if (m === 'getChat') return { ok: true, status: 200, result: { pinned_message: pinnedId ? { message_id: pinnedId } : undefined } }
    if (m === 'deleteMessage' && refuse) return { ok: false, status: 400, error: "Bad Request: message can't be deleted" }
    return { ok: true, status: 200, result: true }
  }
  const deleted = () => calls.filter(([m]) => m === 'deleteMessage').map(([, x]) => x)
  const view = bot.groupCard('/tasks', true)
  await cards.open(w.db, T0, call, '-1', 300, view) // 101
  await cards.open(w.db, T0, call, '-1', 300, view) // 102 takes its place
  assert.deepEqual(deleted(), [101])
  assert.match(await cards.press(w.db, call, '-1', 102, 555), /Only the person who asked/)
  assert.deepEqual(deleted(), [101], 'a stranger closes nothing')
  assert.equal(await cards.press(w.db, call, '-1', 102, 300), null)
  assert.deepEqual(deleted(), [101, 102])
  await cards.open(w.db, T0, call, '-1', 300, view) // 103
  assert.equal(await cards.press(w.db, call, '-1', 103, 77), null, 'a group admin may')
  // a message that is not in the list (a person's, a post, the pinned card) is never deleted, whoever presses
  assert.match(await cards.press(w.db, call, '-1', 9, 77), /stays/)
  assert.ok(!deleted().includes(9))
  // two minutes; the list is in the database, so a restart changes nothing
  await cards.open(w.db, T0, call, '-1', 300, view) // 104
  assert.equal(await cards.sweep(w.db, T0 + 60_000, call), 0)
  assert.equal(await cards.sweep(w.db, T0 + 121_000, call), 1)
  assert.equal(deleted().at(-1), 104)
  // somebody pinned one: it stays for good
  await cards.open(w.db, T0, call, '-1', 300, view) // 105
  pinnedId = 105
  await cards.sweep(w.db, T0 + 121_000, call)
  await cards.sweep(w.db, T0 + 999_000, call)
  await cards.open(w.db, T0, call, '-1', 300, view) // 106
  cards.pinned(w.db, '-1', 106)
  await cards.sweep(w.db, T0 + 999_000, call)
  assert.ok(!deleted().includes(105) && !deleted().includes(106))
  // too old to delete: one short line without buttons, once
  await cards.open(w.db, T0, call, '-1', 300, view) // 107
  refuse = true
  await cards.sweep(w.db, T0 + 121_000, call)
  await cards.sweep(w.db, T0 + 200_000, call)
  assert.deepEqual(calls.filter(([m]) => m === 'editMessageText'), [['editMessageText', 107]])
  assert.ok(deleted().every((x) => x > 100), 'only the bot\'s own cards')
})

test('links come from the registry; the retired Discord invite is nowhere the team or the bot can show', () => {
  const L = labsLinks()
  assert.deepEqual(Object.keys(L).sort(), ['discord', 'github', 'telegram', 'telegramGroup', 'website', 'x'])
  assert.equal(L.telegramGroup, 'https://t.me/GullyLabsChat')
  assert.equal(L.telegram, 'https://t.me/GullyLabsNews')
  assert.match(L.discord, /nN5ZBJpZVm$/)
  const w = world()
  const urls = bot.screen(w.db, T0, null, 'links', { base: BASE }).keyboard.flat().filter((x) => x.url).map((x) => x.url)
  // GitHub is one press away on the website; five buttons is the limit of a screen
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

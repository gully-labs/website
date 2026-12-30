// The door to a private group (server/public-chat/portal.mjs), against a fake Telegram: nothing leaves this machine.
//   node --test scripts/test-chat-portal.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { tempDir } from './_temp-dir.mjs'
import { createPortals, cut, LINK_MS, PAUSE_MS, PICK, SENDING_MS, TEAM_SILENT_MS, TWICE_MS, WAITS_MS, Words, YES_HOLDS_MS } from '../server/public-chat/portal.mjs'

const [ADMIN, OTHER, ANA, BO, BOT] = [900, 901, 7001, 7002, 78]
const [CH, GR, TEAM, OLD] = ['-1001111111', '-1002222222', '-1003333333', '-44444']
const wait = async () => undefined

function rig(o = {}) {
  let t = Date.parse('2026-12-29T18:00:00Z')
  let mid = 100
  let n = 0
  const file = path.join(tempDir('portal-'), 'chat-portals.json')
  const calls = []
  const logs = []
  const tele = {
    chats: { [CH]: { type: 'channel', title: 'Gully <Builders>', username: 'GullyBuilders' }, [GR]: { type: 'supergroup', title: 'Builders', description: 'Ask the team, show your work.' }, [TEAM]: { type: 'supergroup', title: 'Team' }, [OLD]: { type: 'group', title: 'Old group' } },
    who: { '@GullyLabsChat': { [ADMIN]: 'administrator' }, [CH]: { [ADMIN]: 'creator', [OTHER]: 'creator', [BOT]: { can_post_messages: true } }, [GR]: { [ADMIN]: 'creator', [OTHER]: 'creator', [BOT]: { can_invite_users: true } }, [TEAM]: { [ADMIN]: 'creator', [BOT]: { can_invite_users: true } }, [OLD]: { [ADMIN]: 'creator', [BOT]: { can_invite_users: true } } },
    net: false,
    fail: {},
  }
  const api = {
    async call(method, params = {}) {
      calls.push({ method, params })
      await o.slow?.(method, params)
      const bad = typeof tele.fail[method] === 'function' ? tele.fail[method](params) : tele.fail[method]
      if (bad) throw Object.assign(new Error(method), bad === true ? {} : typeof bad === 'object' ? bad : { description: bad })
      if (method === 'createChatInviteLink') return { invite_link: `https://t.me/+secret${(n += 1)}` }
      if (method === 'sendMessage') return { message_id: (mid += 1) }
      if (/^send/.test(method)) return { message_id: (mid += 1), animation: { file_id: `F-${params.caption.slice(0, 12)}` } }
      return true
    },
    upload: (method, f, k) => api.call(method, { ...f, upload: k }),
    async read(method, p = {}) {
      if (tele.net) return { ok: false, net: true }
      if (method === 'getMe') return { ok: true, result: { id: BOT } }
      if (method === 'getChat') return tele.chats[p.chat_id] ? { ok: true, result: { id: Number(p.chat_id), ...tele.chats[p.chat_id] } } : { ok: false, description: 'Bad Request: chat not found' }
      const s = tele.who[p.chat_id]?.[p.user_id]
      if (!s) return { ok: true, result: { status: 'left' } }
      return { ok: true, result: typeof s === 'string' ? { status: s, can_post_messages: true, can_invite_users: true } : { status: 'administrator', ...s } }
    },
  }
  const make = () => createPortals({ file, token: () => 'x', api, now: () => t, log: (m) => logs.push(m), isTeamGroup: async (id) => (tele.teamDown ? null : id === Number(tele.teamIs ?? TEAM)), wait: o.wait ?? wait })
  // the bot hands work over and goes on; the tests wait for it
  const send = async (u) => {
    const took = await h.portals.handle(u)
    await h.portals.settled()
    return took
  }
  const h = { send, portals: make(), make, tele, calls, logs, file, pass: (ms) => (t += ms), disk: () => JSON.parse(fs.readFileSync(file, 'utf8')), named: (m) => calls.filter((c) => c.method === m) }
  h.say = (uid, text, chat = { id: uid, type: 'private' }) => h.send({ message: { message_id: 1, chat, from: { id: uid, first_name: 'Ana' }, text } })
  h.tap = (uid, data, message_id) => h.send({ callback_query: { id: 'q', data, from: { id: uid, first_name: 'Ana' }, message: { message_id, chat: { id: uid, type: 'private' } } } })
  h.placed = (id, uid = ADMIN, status = 'administrator') => h.send({ my_chat_member: { chat: { id: Number(id), ...h.tele.chats[id] }, from: { id: uid }, new_chat_member: { status } } })
  h.join = (uid, url, x = {}) => h.send({ chat_join_request: { chat: { id: Number(GR) }, from: { id: uid, first_name: 'Ana', ...x }, invite_link: { invite_link: url } } })
  h.last = () => calls.filter((c) => /^(send|edit)/.test(c.method)).at(-1).params
  h.words = (p = h.last()) => p.caption ?? p.text ?? p.media?.caption
  h.keys = (p = h.last()) => p.reply_markup.inline_keyboard.flat()
  h.toast = () => h.named('answerCallbackQuery').at(-1).params.text
  h.w = () => h.disk().wizards[ADMIN].mid
  return h
}
const wizard = async (h) => {
  await h.placed(CH)
  await h.placed(GR)
  await h.say(ADMIN, '/newportal')
  await h.tap(ADMIN, 'gp:ch', h.w())
  await h.tap(ADMIN, `gp:c:${CH}`, h.w())
  await h.tap(ADMIN, `gp:g:${GR}`, h.w())
}
const live = async () => {
  const h = rig()
  await wizard(h)
  await h.tap(ADMIN, 'gp:pub', h.w())
  h.id = Object.keys(h.disk().portals)[0]
  h.calls.length = 0
  return h
}
const right = (h) => {
  const ask = /Tap the (\S+) below/.exec(h.words())[1]
  return h.keys().find((k) => k.text === ask).callback_data
}
const wrong = (h) => h.keys().find((k) => k.callback_data !== right(h)).callback_data
const midOf = (h, uid = ANA) => h.disk().people[`${h.id}:${uid}`].mid
const pass = async (h, uid = ANA) => {
  await h.say(uid, `/start gp-${h.id}`)
  await h.tap(uid, right(h), midOf(h, uid))
  assert.match(h.words(), /Right\. One more/)
  await h.tap(uid, right(h), midOf(h, uid))
  return h.keys()[0].url
}

test('one message, one step at a time, one main button; Publish only at the end, and nothing is posted before it', async () => {
  const h = rig()
  await h.placed(CH)
  await h.placed(GR)
  await h.say(ADMIN, '/newportal')
  const seen = []
  const look = () => {
    seen.push(h.words().split('\n').find((l) => /\d of 3|Bots out/.test(l)))
    assert.equal(h.keys().filter((k) => k.style === 'primary').length, 1, h.words())
  }
  look()
  for (const d of ['gp:ch', `gp:c:${CH}`, `gp:g:${GR}`]) {
    assert.ok(!h.keys().some((k) => k.callback_data === 'gp:pub'), 'Publish is not there yet')
    await h.tap(ADMIN, d, h.w())
    look()
  }
  assert.deepEqual(seen.map((s) => s.slice(0, 9)), ['<b>People', '<b>1 of 3', '<b>2 of 3', '<b>3 of 3'])
  assert.equal(h.calls.filter((c) => /^send/.test(c.method)).length, 1, 'the same message changes in place')
  assert.ok(!h.calls.some((c) => String(c.params.chat_id) === CH || String(c.params.chat_id) === GR))
  assert.match(h.words(), /<blockquote><b>Builders<\/b>/)
  assert.match(h.words(), /Gully &lt;Builders&gt;/)
  await h.tap(ADMIN, 'gp:pub', h.w())
  const post = h.calls.filter((c) => String(c.params.chat_id) === CH)
  assert.equal(post.length, 1)
  assert.match(post[0].params.reply_markup.inline_keyboard[0][0].url, /^https:\/\/t\.me\/GullyLabsBot\?start=gp-[a-z0-9]{10}$/)
  assert.match(h.words(), /Your portal is live/)
  // a second tap on Publish posts nothing
  await h.tap(ADMIN, 'gp:pub', h.w())
  assert.equal(h.calls.filter((c) => String(c.params.chat_id) === CH).length, 1)
  assert.match(h.toast(), /published already/)
})

test('only an admin of our chat, the channel and the group; Telegram is asked at every step', async () => {
  const h = rig()
  await h.placed(CH, OTHER)
  await h.say(OTHER, '/newportal')
  assert.match(h.words(), /for the admins of the Gully Labs chat/)
  assert.equal(fs.existsSync(h.file), false, 'what a stranger adds is not remembered')
  await wizard(h)
  // no longer an admin of the channel, of the group, of our chat; the bot's right gone; no answer: nothing is posted
  for (const [c, u] of [[CH, ADMIN], [GR, ADMIN], ['@GullyLabsChat', ADMIN], [CH, BOT], [GR, BOT]]) {
    const was = h.tele.who[c][u]
    delete h.tele.who[c][u]
    const w = structuredClone(h.disk().wizards)
    await h.tap(ADMIN, 'gp:pub', w[ADMIN].mid)
    assert.deepEqual(h.disk().portals, {}, `${c} ${u}`)
    h.tele.who[c][u] = was
    await h.say(ADMIN, '/newportal')
    for (const d of ['gp:ch', `gp:c:${CH}`, `gp:g:${GR}`]) await h.tap(ADMIN, d, h.w())
  }
  h.tele.net = true
  await h.tap(ADMIN, 'gp:pub', h.w())
  assert.match(h.toast(), /did not answer/)
  assert.deepEqual(h.disk().portals, {})
  h.tele.net = false
  // a stranger who sends the same button data
  await h.tap(OTHER, 'gp:pub', 5)
  assert.match(h.toast(), /for the admins/)
  assert.ok(!h.calls.some((c) => String(c.params.chat_id) === CH))
})

test('a missing right is said with its exact name; the team\'s group, a public group and our public chat cannot be chosen', async () => {
  const h = rig()
  h.tele.who[GR][BOT] = { can_invite_users: false }
  await wizard(h)
  assert.match(h.words(), /Builders: one right is missing[\s\S]*<b>Invite Users via Link<\/b>/)
  h.tele.who[GR][BOT] = { can_invite_users: true }
  await h.tap(ADMIN, h.keys().find((k) => /look again/.test(k.text)).callback_data, h.w())
  assert.match(h.words(), /3 of 3/)
  await h.tap(ADMIN, 'gp:gr', h.w())
  await h.placed(TEAM)
  await h.tap(ADMIN, `gp:g:${TEAM}`, h.w())
  assert.match(h.toast(), /team’s group has its own way in/)
  h.tele.chats[GR].username = 'nowpublic'
  await h.tap(ADMIN, `gp:g:${GR}`, h.w())
  assert.match(h.toast(), /must be private/)
  await h.send({ my_chat_member: { chat: { id: -100555, type: 'supergroup', username: 'GullyLabsChat', title: 'x' }, from: { id: ADMIN }, new_chat_member: { status: 'administrator' } } })
  assert.equal(h.disk().chats['-100555'], undefined)
})

test('adding the bot while the list is open refreshes it; Cancel and Back publish nothing', async () => {
  const h = rig()
  await h.say(ADMIN, '/start newportal')
  await h.tap(ADMIN, 'gp:ch', h.w())
  assert.match(h.words(), /not in a public channel of yours yet/)
  await h.placed(CH)
  assert.ok(h.keys().some((k) => k.callback_data === `gp:c:${CH}`))
  await h.tap(ADMIN, `gp:c:${CH}`, h.w())
  await h.tap(ADMIN, 'gp:ch', h.w())
  assert.match(h.words(), /1 of 3/)
  await h.tap(ADMIN, 'gp:x', h.w())
  assert.match(h.words(), /Nothing was published/)
  assert.deepEqual(h.disk().portals, {})
})

test('the link asks to join, ends in ten minutes, lets in only its own person and is taken back; it is in no log and on no disk', async () => {
  const h = await live()
  const url = await pass(h)
  const made = h.named('createChatInviteLink')[0].params
  assert.equal(made.creates_join_request, true)
  assert.equal(made.member_limit, undefined)
  assert.equal(made.expire_date, Math.floor((Date.parse('2026-12-29T18:00:00Z') + LINK_MS) / 1000))
  assert.equal(await h.join(BO, url), true)
  assert.equal(h.named('approveChatJoinRequest').length, 0)
  assert.equal(h.named('declineChatJoinRequest')[0].params.user_id, BO)
  assert.equal(await h.join(ANA, url), true)
  assert.equal(h.named('approveChatJoinRequest')[0].params.user_id, ANA)
  assert.equal(h.named('revokeChatInviteLink')[0].params.invite_link, url)
  assert.match(h.words(), /You’re in/)
  assert.equal(h.keys().length, 0, 'the link is gone from the message')
  for (const s of [fs.readFileSync(h.file, 'utf8'), h.logs.join()]) assert.doesNotMatch(s, /secret|t\.me\/\+/)
  assert.doesNotMatch(h.logs.join(), /7001|7002|-100/)
  // a request with no link of ours is somebody else's business
  assert.equal(await h.join(BO, 'https://t.me/+other'), false)
})

test('after ten minutes the message says so, a late request is declined, and New check gives a new link', async () => {
  const h = await live()
  const url = await pass(h)
  h.pass(LINK_MS + 1000)
  await h.portals.tick()
  assert.match(h.words(), /That link has ended/)
  assert.equal(await h.join(ANA, url), true)
  assert.equal(h.named('approveChatJoinRequest').length, 0)
  assert.equal(h.named('declineChatJoinRequest').length, 1)
  await h.tap(ANA, h.keys()[0].callback_data, h.disk().people[`${h.id}:${ANA}`].mid)
  assert.match(h.words(), /Three steps to/)
})

test('limits per person: three wrong taps, three links a day; members, banned and look-alike accounts get no link', async () => {
  const h = await live()
  await h.say(ANA, `/start gp-${h.id}`)
  const mid = () => h.disk().people[`${h.id}:${ANA}`].mid
  await h.tap(ANA, wrong(h), mid())
  assert.match(h.words(), /That was not it\. Wait 10 seconds/)
  await h.tap(ANA, right(h), mid())
  assert.match(h.toast(), /Wait 10 seconds, then tap/, 'the right picture too soon after a miss counts for nothing')
  for (let i = 0; i < 2; i++) {
    h.pass(PAUSE_MS)
    await h.tap(ANA, wrong(h), mid())
  }
  assert.match(h.toast(), /Three times not it\. Try again in 10 minutes/)
  await h.say(ANA, `/start gp-${h.id}`)
  assert.match(h.words(), /Try again in \d+ minutes/)
  h.pass(11 * 60_000)
  for (let i = 0; i < 3; i++) await pass(h)
  h.pass(11 * 60_000)
  await h.say(ANA, `/start gp-${h.id}`)
  assert.match(h.words(), /three links today/)
  assert.equal(h.named('createChatInviteLink').length, 3)
  h.tele.who[GR][BO] = 'member'
  await h.say(BO, `/start gp-${h.id}`)
  assert.match(h.words(), /already/)
  h.tele.who[GR][BO] = 'kicked'
  await h.say(BO, `/start gp-${h.id}`)
  assert.match(h.words(), /cannot join/)
  await h.send({ message: { message_id: 1, chat: { id: 7003, type: 'private' }, from: { id: 7003, first_name: 'Gully Labs Support' }, text: `/start gp-${h.id}` } })
  assert.match(h.words(), /cannot join/)
  assert.equal(h.named('createChatInviteLink').length, 3)
})

test('a very new account waits for an admin; a closed door makes no link; an unknown one says so', async () => {
  const h = await live()
  const fresh = 8_500_000_000
  const url = await pass(h, fresh)
  await h.join(fresh, url)
  assert.equal(h.named('approveChatJoinRequest').length, 0)
  assert.equal(h.named('declineChatJoinRequest').length, 0)
  assert.match(h.words(), /one request waits for you/)
  const url2 = await pass(h)
  await h.say(ADMIN, '/newportal')
  await h.tap(ADMIN, `gp:v:${h.id}`, h.w())
  await h.tap(ADMIN, `gp:close:${h.id}`, h.w())
  assert.match(h.words(), /The portal is closed/)
  await h.join(ANA, url2)
  assert.equal(h.named('approveChatJoinRequest').length, 0)
  for (const id of [h.id, 'aaaaaaaaaa']) {
    await h.say(BO, `/start gp-${id}`)
    assert.match(h.words(), /closed right now/)
  }
})

test('a video goes up once and is reused; when it fails the still picture goes, then the words alone', async () => {
  const h = await live()
  await h.say(ANA, `/start gp-${h.id}`)
  await h.say(BO, `/start gp-${h.id}`)
  const [a, b2] = h.named('sendAnimation')
  assert.equal(a.params.upload, 'animation')
  assert.equal(b2.params.upload, undefined)
  assert.match(b2.params.animation, /^F-/)
  h.tele.fail.sendAnimation = 'Bad Request: wrong type of the web page content'
  await h.say(ANA, `/start gp-${h.id}`)
  assert.equal(h.named('sendPhoto').length, 1)
  h.tele.fail.sendPhoto = 'Bad Request: IMAGE_PROCESS_FAILED'
  await h.say(ANA, `/start gp-${h.id}`)
  assert.match(h.named('sendMessage').at(-1).params.text, /Three steps to/)
})

test('one welcome inside, away after an hour; only for somebody who has just joined', async () => {
  const h = await live()
  const joined = (from = 'left', is_bot = false) => h.send({ chat_member: { chat: { id: Number(GR) }, old_chat_member: { status: from }, new_chat_member: { status: 'member', user: { id: 5, is_bot } } } })
  await joined('administrator')
  await joined('left', true)
  assert.equal(h.named('sendAnimation').length, 0)
  await joined()
  await joined()
  assert.equal(h.named('sendAnimation').length, 1)
  assert.match(h.words(), /Welcome to Builders/)
  await h.send({ callback_query: { id: 'q', data: 'gq:rules', from: { id: ANA }, message: { message_id: 4, chat: { id: Number(GR), type: 'supergroup' } } } })
  assert.match(h.toast(), /^Be kind/)
  h.pass(61 * 60_000)
  await h.portals.tick()
  assert.equal(h.named('deleteMessage').length, 1)
})

test('the records: closed to other users, kept over a restart, never written over when they cannot be read', async () => {
  const h = await live()
  if (process.platform !== 'win32') assert.equal(fs.statSync(h.file).mode & 0o777, 0o600)
  h.portals = h.make()
  await h.say(ANA, `/start gp-${h.id}`)
  assert.match(h.words(), /Three steps to/)
  fs.writeFileSync(h.file, '{broken')
  h.portals = h.make()
  assert.equal(await h.say(ANA, `/start gp-${h.id}`), true)
  assert.equal(fs.readFileSync(h.file, 'utf8'), '{broken')
  assert.match(h.logs.at(-1), /could not be read/)
})

test('a group that became a supergroup keeps its portal; the rest of the bot keeps its own updates', async () => {
  const h = await live()
  await h.send({ message: { chat: { id: Number(GR) }, migrate_to_chat_id: -100999 } })
  assert.equal(h.disk().portals[h.id].gr, '-100999')
  for (const text of ['/start', '/portal', '/start join', '/newportal@OtherBot', '/start gp-short']) assert.equal(await h.say(ANA, text), false, text)
  assert.equal(await h.say(ANA, '/newportal', { id: -1005, type: 'supergroup' }), false)
  assert.equal(await h.tap(ANA, 'gl:p', 4), false)
})

test('every word fits: a caption 1024, a button 30 characters', () => {
  const p = { id: 'a', grTitle: 'G'.repeat(80), chTitle: 'C'.repeat(80), about: 'a'.repeat(300), chName: 'x', mid: 1 }
  const list = [{ id: '-1', title: 'T'.repeat(80), ok: true }, { id: '-2', title: 'T'.repeat(80), ok: false }]
  for (const c of [Words.start([p]), Words.ch(list), Words.ch([]), Words.gr({ ch: p.chTitle }, list), Words.miss('ch', p.chTitle, 1), Words.look(p), Words.published(p), Words.live(p), Words.none(), Words.shut(p), Words.link(p, 'u'), Words.ended(p), Words.used(p), Words.held(p), Words.inside(p)]) {
    assert.ok(c.text.length <= 1024)
    for (const k of c.buttons.flat()) assert.ok([...k.text].length <= 32, k.text)
    assert.ok(fs.existsSync(new URL(`../server/public-chat/assets/tg/${c.banner}.mp4`, import.meta.url)) && fs.existsSync(new URL(`../server/public-chat/assets/tg/${c.banner}.jpg`, import.meta.url)), c.banner)
  }
})

/* ------------------------------------------------------ the independent read of 2026-12-29 --- */

test('one person cannot hold up another: their messages wait in their own line, are limited, and joining has a line of its own', async () => {
  let release
  const gate = new Promise((ok) => (release = ok))
  const o = {}
  const h = rig(o)
  await wizard(h)
  await h.tap(ADMIN, 'gp:pub', h.w())
  h.id = Object.keys(h.disk().portals)[0]
  const url = await pass(h)
  o.slow = async (method, p) => p.chat_id === BO && gate // Telegram keeps BO waiting (429)
  h.calls.length = 0
  const start = (uid) => h.portals.handle({ message: { message_id: 1, chat: { id: uid, type: 'private' }, from: { id: uid, first_name: 'Bo' }, text: `/start gp-${h.id}` } })
  // the delivery itself is answered at once, so the ten connections stay free for the guard of the chat
  for (let i = 0; i < 40; i++) assert.equal(await start(BO), true)
  await start(7005)
  await h.portals.handle({ chat_join_request: { chat: { id: Number(GR) }, from: { id: ANA, first_name: 'Ana' }, invite_link: { invite_link: url } } })
  for (let i = 0; i < 20; i++) await new Promise((ok) => setImmediate(ok))
  assert.ok(h.calls.some((c) => c.params.chat_id === 7005 && /Three steps/.test(c.params.caption)), 'somebody else is served meanwhile')
  assert.equal(h.named('approveChatJoinRequest').length, 1, 'and let in')
  assert.equal(h.calls.filter((c) => c.params.chat_id === BO).length, 1)
  release()
  await h.portals.settled()
  assert.ok(h.calls.filter((c) => c.params.chat_id === BO).length <= 5, 'forty messages, five answers at most')
  h.calls.length = 0
  for (let i = 0; i < 40; i++) {
    await start(BO)
    await h.portals.settled()
  }
  assert.ok(h.calls.filter((c) => c.params.chat_id === BO).length <= 2, 'then one word, then silence')
})

test('blind taps: far fewer than one round in ten passes, and every further round waits longer', async () => {
  let passed = 0
  const h = await live()
  for (let n = 0; n < 150; n++) {
    const uid = 20_000 + n
    await h.say(uid, `/start gp-${h.id}`)
    for (let i = 0; i < 6; i++) {
      const e = h.disk().people[`${h.id}:${uid}`]
      if (!e.ask || e.links?.length) break
      await h.tap(uid, `gq:${h.id}:${Math.floor(Math.random() * PICK.length)}`, e.mid)
      h.pass(PAUSE_MS)
    }
    if (h.disk().people[`${h.id}:${uid}`].links?.length) passed++
  }
  assert.ok(passed <= 20, `${passed} of 150 passed`) // expected about 6; one picture out of six let about 66 through
  for (const [i, text] of ['10 minutes', '60 minutes', '24 hours', '24 hours'].entries()) {
    await h.say(ANA, `/start gp-${h.id}`)
    for (let k = 0; k < 3; k++) {
      await h.tap(ANA, wrong(h), midOf(h))
      h.pass(PAUSE_MS)
    }
    assert.match(h.toast(), new RegExp(`Try again in ${text}`))
    h.pass(i < 2 ? WAITS_MS[i] : 0)
    if (i === 2) break
  }
})

test('the team\'s group: no answer from the team portal is a no, and once known it is refused without asking', async () => {
  const h = rig()
  h.tele.teamDown = true
  await h.placed(CH)
  await h.placed(TEAM)
  await h.placed(GR)
  await h.say(ADMIN, '/newportal')
  await h.tap(ADMIN, 'gp:ch', h.w())
  await h.tap(ADMIN, `gp:c:${CH}`, h.w())
  for (const g of [TEAM, GR]) {
    await h.tap(ADMIN, `gp:g:${g}`, h.w())
    assert.match(h.toast(), /could not check .* no for now/)
    assert.equal(h.disk().wizards[ADMIN].gr, null)
  }
  h.tele.teamDown = false
  await h.tap(ADMIN, `gp:g:${GR}`, h.w())
  assert.match(h.words(), /3 of 3/)
  h.tele.teamDown = true
  await h.tap(ADMIN, 'gp:pub', h.w())
  assert.match(h.toast(), /no for now/)
  assert.deepEqual(h.disk().portals, {}, 'asked again at Publish')
  h.tele.teamDown = false
  await h.placed(TEAM)
  h.pass(TWICE_MS)
  await h.placed(TEAM)
  h.tele.teamDown = true
  h.portals = h.make()
  await h.tap(ADMIN, 'gp:gr', h.w())
  const lock = h.keys().find((k) => k.callback_data?.includes(TEAM))
  assert.match(lock.text, /^🔒/)
  assert.ok(!lock.style, 'never the main button')
  await h.tap(ADMIN, lock.callback_data, h.w())
  assert.match(h.words(), /belongs to the team/)
  await h.tap(ADMIN, key(h, /Ask again/), h.w())
  assert.match(h.toast(), /no for now/, 'no answer opens nothing')
  h.tele.teamDown = false
  await h.tap(ADMIN, key(h, /Ask again/), h.w())
  assert.match(h.toast(), /still says it is the team/)
  assert.equal(h.disk().wizards[ADMIN].gr, null)
})

test('passed, but Telegram is busy: said in words, no link of the day is used, the same picture works a minute later', async () => {
  const h = await live()
  await h.say(ANA, `/start gp-${h.id}`)
  await h.tap(ANA, right(h), midOf(h))
  const again = right(h)
  const busy = { description: 'Too Many Requests: retry after 30', retryAfter: 30 }
  h.tele.fail.createChatInviteLink = busy
  await h.tap(ANA, again, midOf(h))
  assert.match(h.toast(), /Telegram is busy.*cost you no link/)
  assert.ok(!h.calls.some((c) => c.params.chat_id === ADMIN), 'the admins are not told that a right is missing')
  delete h.tele.fail.createChatInviteLink
  for (const m of ['editMessageMedia', 'editMessageCaption', 'sendAnimation', 'sendPhoto', 'sendMessage']) h.tele.fail[m] = busy
  await h.tap(ANA, again, midOf(h))
  assert.match(h.toast(), /Telegram is busy/)
  assert.equal(h.named('revokeChatInviteLink').length, 1, 'the link nobody saw is taken back')
  h.tele.fail = {}
  assert.equal(h.disk().people[`${h.id}:${ANA}`].links.length, 0)
  await h.tap(ANA, again, midOf(h))
  assert.match(h.words(), /You passed/)
  assert.equal(h.disk().people[`${h.id}:${ANA}`].links.length, 1)
})

test('closing: a group admin may always shut the door; the post is changed only by somebody who may post in the channel, and the words say what happened', async () => {
  const close = async (prepare) => {
    const h = await live()
    prepare(h)
    await h.say(ADMIN, '/newportal')
    await h.tap(ADMIN, `gp:close:${h.id}`, h.w())
    assert.equal(h.disk().portals[h.id].open, false)
    return h
  }
  assert.match((await close(() => {})).words(), /The post in the channel says so/)
  const no = await close((h) => delete h.tele.who[CH][ADMIN])
  assert.match(no.words(), /still shows its button.*An admin of the channel can delete it/)
  assert.ok(!no.calls.some((c) => String(c.params.chat_id) === CH))
  const failed = await close((h) => (h.tele.fail.editMessageMedia = (p) => (String(p.chat_id) === CH ? 'Bad Request: message to edit not found' : null)))
  assert.match(failed.words(), /still shows its button.*Delete it there/)
})

test('a long title is never cut through an emoji', () => {
  const family = '👨‍👩‍👧‍👦'
  for (let n = 60; n < 90; n++) {
    const t = cut('a'.repeat(n) + family + '🚀'.repeat(20), 80)
    assert.ok(t.length <= 80 && t.isWellFormed() && !t.endsWith('\u200d'), t)
    if (n > 69) assert.ok(!t.includes('👨'), 'whole or not at all')
  }
  const c = Words.ch([{ id: '-1', title: `${'a'.repeat(24)}${family.repeat(3)}`, ok: true }])
  assert.match(c.buttons[0][0].text, new RegExp(`${family}…$`))
  assert.doesNotMatch(Words.link({ id: 'a' }, 'u').text, /at once\.$/)
  assert.match(Words.link({ id: 'a' }, 'u').text, /very new account waits for an admin/)
})

/* ------------------------------------------------------ the second read of 2026-12-29 --- */

test('the post says what it takes: two taps', () => {
  assert.match(Words.post({ grTitle: 'Builders' }), /Two taps, then your own link/)
})

/** the row was written, then the bot stopped: nobody knows whether the post went out */
const halfway = async () => {
  const h = rig()
  await wizard(h)
  await h.tap(ADMIN, 'gp:pub', h.w())
  const d = h.disk()
  h.id = Object.keys(d.portals)[0]
  delete d.portals[h.id].mid
  d.wizards[ADMIN].step = 'look'
  fs.writeFileSync(h.file, JSON.stringify(d))
  h.portals = h.make()
  h.calls.length = 0
  h.posts = () => h.calls.filter((c) => /^send/.test(c.method) && String(c.params.chat_id) === CH).length
  return h
}
const key = (h, re) => h.keys().find((k) => re.test(k.text)).callback_data

test('a restart in the middle of Publish: nothing is posted twice by itself; an admin looks and says it', async () => {
  const h = await halfway()
  await h.tap(ADMIN, 'gp:pub', h.w())
  assert.match(h.toast(), /being published right now/, 'the other container of a deploy may still be sending')
  h.pass(SENDING_MS + 1000)
  await h.tap(ADMIN, 'gp:pub', h.w())
  assert.match(h.words(), /Is the post in the channel\?/)
  assert.equal(h.posts(), 0)
  const again = key(h, /Not there/)
  await h.tap(ADMIN, key(h, /It is there/), h.w())
  assert.match(h.words(), /Your portal is live/)
  assert.equal(h.keys()[0].url, 'https://t.me/GullyBuilders')
  await h.tap(ADMIN, again, h.w())
  await h.tap(ADMIN, 'gp:pub', h.w())
  assert.equal(h.posts(), 0, 'said to be there: never sent again')

  const k = await halfway()
  k.pass(SENDING_MS + 1000)
  await k.tap(ADMIN, 'gp:pub', k.w())
  await k.tap(ADMIN, key(k, /Not there/), k.w())
  assert.match(k.words(), /Your portal is live/)
  assert.equal(k.posts(), 1)
  assert.deepEqual(Object.keys(k.disk().portals), [k.id], 'under the same id')
})

test('the second try fails: the button of the first post still works, and an old tap on "publish" sends nothing', async () => {
  for (const bad of ['Bad Request: not enough rights to send', true, 'Bad Gateway', { message: 'telegram sendAnimation 502', description: 'The server is having a moment' }]) {
    const h = await halfway()
    h.pass(SENDING_MS + 1000)
    await h.tap(ADMIN, 'gp:pub', h.w())
    const again = key(h, /Not there/)
    for (const m of ['sendAnimation', 'sendPhoto', 'sendMessage']) h.tele.fail[m] = (p) => (String(p.chat_id) === CH ? bad : null)
    await h.tap(ADMIN, again, h.w())
    h.tele.fail = {}
    assert.equal(h.posts(), 1, `${bad}: one try, not three`)
    await h.tap(ADMIN, again, h.w())
    assert.match(h.words(), /Is the post in the channel\?/)
    assert.equal(h.posts(), 1)
    await h.say(ANA, `/start gp-${h.id}`)
    assert.match(h.words(), /Three steps to Builders/)
  }
})

test('an error of a server on the way, whatever its words, is no clear answer to the first Publish: the row stays', async () => {
  const h = rig()
  await wizard(h)
  h.tele.fail.sendAnimation = (p) => (String(p.chat_id) === CH ? { message: 'telegram sendAnimation 502', description: 'The server is having a moment' } : null)
  await h.tap(ADMIN, 'gp:pub', h.w())
  assert.match(h.words(), /Is the post in the channel\?/)
  assert.equal(Object.keys(h.disk().portals).length, 1)
})

test('no answer to the first Publish: the row stays and can be closed; refused by Telegram: nothing stays', async () => {
  const h = rig()
  await wizard(h)
  h.tele.fail.sendAnimation = (p) => (String(p.chat_id) === CH ? true : null)
  await h.tap(ADMIN, 'gp:pub', h.w())
  assert.match(h.words(), /Is the post in the channel\?/)
  const id = Object.keys(h.disk().portals)[0]
  await h.say(ADMIN, '/newportal')
  await h.tap(ADMIN, key(h, /Builders/), h.w())
  await h.tap(ADMIN, key(h, /Close/), h.w())
  assert.equal(h.disk().portals[id].open, false)
  assert.match(h.words(), /If its post is in Gully &lt;Builders&gt;, delete it there/)
  await h.say(ANA, `/start gp-${id}`)
  assert.match(h.words(), /closed right now/)
  const k = rig()
  await wizard(k)
  for (const m of ['sendAnimation', 'sendPhoto', 'sendMessage']) k.tele.fail[m] = (p) => (String(p.chat_id) === CH ? 'Bad Request: not enough rights' : null)
  await k.tap(ADMIN, 'gp:pub', k.w())
  assert.match(k.toast(), /did not take the post/)
  assert.deepEqual(k.disk().portals, {})
})

test('a send that takes minutes: a second admin posts nothing, cannot close it half-way, and its failure takes no live row away', async () => {
  let let_go
  const gate = new Promise((ok) => (let_go = ok))
  const h = rig({ slow: (m, p) => (/^send/.test(m) && String(p.chat_id) === CH ? gate : null) })
  h.tele.who['@GullyLabsChat'][OTHER] = 'administrator'
  await wizard(h)
  await h.say(OTHER, '/newportal')
  const mid = () => h.disk().wizards[OTHER].mid
  for (const d of ['gp:ch', `gp:c:${CH}`, `gp:g:${GR}`]) await h.tap(OTHER, d, mid())
  const first = h.tap(ADMIN, 'gp:pub', h.w())
  const until = async (f) => { for (let i = 0; i < 500 && !f(); i++) await new Promise((ok) => setTimeout(ok, 2)); assert.ok(f()) }
  const posts = () => h.calls.filter((c) => /^send/.test(c.method) && String(c.params.chat_id) === CH).length
  await until(() => posts() === 1)
  h.pass(SENDING_MS * 2)
  const id = Object.keys(h.disk().portals)[0]
  const toasts = h.named('answerCallbackQuery').length
  const [two, shut] = [h.tap(OTHER, 'gp:pub', mid()), h.tap(OTHER, `gp:close:${id}`, mid())]
  await until(() => h.named('answerCallbackQuery').length === toasts + 2)
  for (const c of h.named('answerCallbackQuery').slice(-2)) assert.match(c.params.text, /being published right now/)
  assert.equal(posts(), 1)
  let_go()
  await Promise.all([first, two, shut])
  assert.equal(posts(), 1)
  assert.ok(h.disk().portals[id].open && h.disk().portals[id].mid)
})

test('Telegram is busy between the two pictures: the picture on the screen stays the right one, and no miss is counted', async () => {
  const h = await live()
  await h.say(ANA, `/start gp-${h.id}`)
  const first = right(h)
  const busy = { description: 'Too Many Requests: retry after 30', retryAfter: 30 }
  for (const m of ['editMessageMedia', 'editMessageCaption', 'sendAnimation', 'sendPhoto', 'sendMessage']) h.tele.fail[m] = busy
  await h.tap(ANA, first, midOf(h))
  assert.match(h.toast(), /Right, but Telegram is busy/)
  h.tele.fail = {}
  await h.tap(ANA, first, midOf(h))
  assert.match(h.words(), /Right\. One more/)
  assert.equal(h.disk().people[`${h.id}:${ANA}`].tries ?? 0, 0)
})

test('a group that becomes the team\'s later: shut within a minute without a visitor, its post says so, the admin is told once', async () => {
  const h = await live()
  const url = await pass(h)
  h.tele.teamIs = GR
  h.pass(61_000)
  h.calls.length = 0
  const busy = { description: 'Too Many Requests: retry after 30', retryAfter: 30 }
  h.tele.fail.editMessageMedia = (p) => (String(p.chat_id) === CH ? busy : null)
  await h.portals.tick()
  assert.equal(h.disk().portals[h.id].open, true, 'one yes shuts nothing for good')
  await h.say(BO, `/start gp-${h.id}`)
  assert.match(h.words(), /closed right now/, 'but nobody more gets in')
  h.calls.length = 0
  h.pass(30_000)
  await h.portals.tick()
  assert.equal(h.disk().portals[h.id].open, false)
  assert.equal(h.named('sendMessage').length, 0, 'Telegram is busy: again at the next look')
  h.tele.fail = {}
  h.pass(30_000)
  await h.portals.tick()
  const post = h.named('editMessageMedia').at(-1).params
  assert.equal(String(post.chat_id), CH)
  assert.match(post.media.caption, /closed right now/)
  assert.deepEqual(post.reply_markup.inline_keyboard, [])
  assert.match(h.named('sendMessage').at(-1).params.text, /belongs to the team now.*\n?.*The post in the channel says so/s)
  const n = h.calls.length
  h.pass(30_000)
  await h.portals.tick()
  assert.equal(h.calls.length, n)
  await h.join(ANA, url)
  assert.equal(h.named('approveChatJoinRequest').length, 0)
  assert.equal(h.named('declineChatJoinRequest').length, 1, 'a link already out opens nothing')
})

test('one wrong yes of the team portal: ten minutes later the door is open again; two wrong ones: an admin asks again and publishes', async () => {
  const h = await live()
  const url = await pass(h)
  h.tele.teamIs = GR
  h.pass(61_000)
  await h.portals.tick()
  h.tele.teamIs = null
  h.tele.teamDown = true
  h.pass(30_000)
  await h.say(BO, `/start gp-${h.id}`)
  assert.match(h.words(), /closed right now/, 'silence after a yes is no no')
  h.tele.teamDown = false
  h.pass(30_000)
  await h.portals.tick()
  assert.equal(h.disk().portals[h.id].open, true)
  await h.join(ANA, url)
  assert.equal(h.named('approveChatJoinRequest').length, 0, 'one no does not outweigh a yes of a minute ago')
  h.pass(YES_HOLDS_MS)
  await h.portals.tick()
  assert.deepEqual([h.disk().team, h.disk().maybe], [[], {}])
  await h.say(BO, `/start gp-${h.id}`)
  assert.match(h.words(), /Three steps/)

  h.tele.teamIs = GR
  h.pass(61_000)
  await h.portals.tick()
  h.pass(30_000)
  await h.portals.tick()
  assert.equal(h.disk().portals[h.id].open, false)
  assert.match(h.named('sendMessage').at(-1).params.text, /Send \/newportal, choose the group and tap Ask again/)
  h.tele.teamIs = null
  await h.say(ADMIN, '/newportal')
  await h.tap(ADMIN, 'gp:ch', h.w())
  await h.tap(ADMIN, `gp:c:${CH}`, h.w())
  await h.tap(ADMIN, key(h, /🔒 Builders/), h.w())
  await h.tap(OTHER, `gp:free:${GR}`, h.w())
  assert.deepEqual(h.disk().team, [GR], 'only an admin of our chat')
  await h.tap(ADMIN, key(h, /Ask again/), h.w())
  assert.match(h.words(), /3 of 3/)
  await h.tap(ADMIN, 'gp:pub', h.w())
  assert.match(h.words(), /Your portal is live/)
  assert.deepEqual(h.disk().team, [])
})

test('yes and no by turns: nobody gets in, however long it goes on, and such a group cannot be published', async () => {
  const h = await live()
  h.pass(61_000)
  for (let i = 0; i < 60; i++) {
    h.tele.teamIs = i % 2 ? null : GR
    await h.portals.tick()
    await h.say(8000 + i, `/start gp-${h.id}`)
    assert.match(h.words(), /closed right now/, `visitor ${i}`)
    h.pass(30_000)
  }
  await h.say(ADMIN, '/newportal')
  await h.tap(ADMIN, 'gp:ch', h.w())
  await h.tap(ADMIN, `gp:c:${CH}`, h.w())
  h.tele.teamIs = null
  await h.tap(ADMIN, `gp:g:${GR}`, h.w())
  assert.match(h.toast(), /no for now/)
})

test('records of the release before (a yes kept as a plain time) are read: a no works, a second yes shuts, broken rows are dropped', async () => {
  const before = async (team) => {
    const h = await live()
    h.pass(61_000)
    h.tele.teamIs = GR
    await h.portals.tick()
    const d = h.disk()
    d.maybe = { [GR]: d.maybe[GR].row, '-1': null, '-2': 'x' }
    fs.writeFileSync(h.file, JSON.stringify(d))
    h.portals = h.make()
    h.tele.teamIs = team
    h.pass(30_000)
    await h.portals.tick()
    return h
  }
  const no = await before(null)
  assert.equal(no.disk().portals[no.id].open, true)
  assert.deepEqual(Object.keys(no.disk().maybe), [GR])
  no.pass(YES_HOLDS_MS)
  await no.portals.tick()
  assert.deepEqual(no.disk().maybe, {})
  await no.say(BO, `/start gp-${no.id}`)
  assert.match(no.words(), /Three steps/)
  const yes = await before(GR)
  assert.equal(yes.disk().portals[yes.id].open, false)
  assert.deepEqual(yes.disk().team, [GR])
})

test('the team portal is silent: the last no holds half an hour, then nobody gets in until it answers', async () => {
  const h = await live()
  h.tele.teamDown = true
  h.pass(TEAM_SILENT_MS - 60_000)
  await h.say(BO, `/start gp-${h.id}`)
  assert.match(h.words(), /Three steps/)
  h.pass(120_000)
  await h.say(ANA, `/start gp-${h.id}`)
  assert.match(h.words(), /closed right now/)
  assert.equal(h.disk().portals[h.id].open, true)
  h.tele.teamDown = false
  h.pass(30_000)
  await h.portals.tick()
  await h.say(ANA, `/start gp-${h.id}`)
  assert.match(h.words(), /Three steps/)
})

test('thousands of other accounts do not push out a limit', async () => {
  const h = await live()
  const start = async (uid) => {
    const n = h.calls.length
    await h.say(uid, '/start gp-aaaaaaaaaa')
    return h.calls.length - n
  }
  for (let i = 0; i < 9; i++) await start(BO)
  assert.equal(await start(BO), 0)
  for (let i = 0; i < 5_200; i++) await start(100_000 + i)
  assert.equal(await start(BO), 0)
})

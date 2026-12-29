// The door to a private group (server/public-chat/portal.mjs), against a fake Telegram: nothing leaves this machine.
//   node --test scripts/test-chat-portal.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { tempDir } from './_temp-dir.mjs'
import { createPortals, LINK_MS, Words } from '../server/public-chat/portal.mjs'

const [ADMIN, OTHER, ANA, BO, BOT] = [900, 901, 7001, 7002, 78]
const [CH, GR, TEAM, OLD] = ['-1001111111', '-1002222222', '-1003333333', '-44444']
const wait = async () => undefined

function rig() {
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
      const bad = tele.fail[method]
      if (bad) throw Object.assign(new Error(method), bad === true ? {} : { description: bad })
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
  const make = () => createPortals({ file, token: () => 'x', api, now: () => t, log: (m) => logs.push(m), isTeamGroup: async (id) => id === Number(TEAM), wait })
  const h = { portals: make(), make, tele, calls, logs, file, pass: (ms) => (t += ms), disk: () => JSON.parse(fs.readFileSync(file, 'utf8')), named: (m) => calls.filter((c) => c.method === m) }
  h.say = (uid, text, chat = { id: uid, type: 'private' }) => h.portals.handle({ message: { message_id: 1, chat, from: { id: uid, first_name: 'Ana' }, text } })
  h.tap = (uid, data, message_id) => h.portals.handle({ callback_query: { id: 'q', data, from: { id: uid, first_name: 'Ana' }, message: { message_id, chat: { id: uid, type: 'private' } } } })
  h.placed = (id, uid = ADMIN, status = 'administrator') => h.portals.handle({ my_chat_member: { chat: { id: Number(id), ...h.tele.chats[id] }, from: { id: uid }, new_chat_member: { status } } })
  h.join = (uid, url, x = {}) => h.portals.handle({ chat_join_request: { chat: { id: Number(GR) }, from: { id: uid, first_name: 'Ana', ...x }, invite_link: { invite_link: url } } })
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
const pass = async (h, uid = ANA) => {
  await h.say(uid, `/start gp-${h.id}`)
  await h.tap(uid, right(h), h.disk().people[`${h.id}:${uid}`].mid)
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
  await h.portals.handle({ my_chat_member: { chat: { id: -100555, type: 'supergroup', username: 'GullyLabsChat', title: 'x' }, from: { id: ADMIN }, new_chat_member: { status: 'administrator' } } })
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
  for (let i = 0; i < 3; i++) await h.tap(ANA, wrong(h), mid())
  assert.match(h.toast(), /Three times not it/)
  await h.say(ANA, `/start gp-${h.id}`)
  assert.match(h.words(), /Try again in \d+ minutes/)
  h.pass(11 * 60_000)
  for (let i = 0; i < 3; i++) await pass(h)
  await h.say(ANA, `/start gp-${h.id}`)
  assert.match(h.words(), /three links today/)
  assert.equal(h.named('createChatInviteLink').length, 3)
  h.tele.who[GR][BO] = 'member'
  await h.say(BO, `/start gp-${h.id}`)
  assert.match(h.words(), /already/)
  h.tele.who[GR][BO] = 'kicked'
  await h.say(BO, `/start gp-${h.id}`)
  assert.match(h.words(), /cannot join/)
  await h.portals.handle({ message: { message_id: 1, chat: { id: 7003, type: 'private' }, from: { id: 7003, first_name: 'Gully Labs Support' }, text: `/start gp-${h.id}` } })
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
  const joined = (from = 'left', is_bot = false) => h.portals.handle({ chat_member: { chat: { id: Number(GR) }, old_chat_member: { status: from }, new_chat_member: { status: 'member', user: { id: 5, is_bot } } } })
  await joined('administrator')
  await joined('left', true)
  assert.equal(h.named('sendAnimation').length, 0)
  await joined()
  await joined()
  assert.equal(h.named('sendAnimation').length, 1)
  assert.match(h.words(), /Welcome to Builders/)
  await h.portals.handle({ callback_query: { id: 'q', data: 'gq:rules', from: { id: ANA }, message: { message_id: 4, chat: { id: Number(GR), type: 'supergroup' } } } })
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
  await h.portals.handle({ message: { chat: { id: Number(GR) }, migrate_to_chat_id: -100999 } })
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

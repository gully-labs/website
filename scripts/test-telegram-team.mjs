// The contract between the hub's bot (server/telegram-team.mjs) and the team portal (team/server/tggroup.mjs): which
// updates are handed over, how they are signed, and that the two files agree. A rename on either side fails here.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { tempDir } from './_temp-dir.mjs'
import { test } from 'node:test'
import { forwardToTeam, isTeamStart, isTeamUpdate, MEMBER_COMMANDS, quietGroup, signTeamForward, TEAM_BUTTON, TEAM_COMMANDS, TEAM_UPDATES, teamPortalUrl, teamWaits } from '../server/telegram-team.mjs'
import * as bot from '../team/server/tgbot.mjs'
import { START, TOKEN as GO_TOKEN } from '../team/server/golink.mjs'
import * as portal from '../team/server/tggroup.mjs'
import * as core from '../team/server/core.mjs'
import * as ptg from '../team/server/telegram.mjs'
import { createApp } from '../team/server/app.mjs'
import { one, openDb } from '../team/server/db.mjs'

const TOKEN = '7012345678:AAH9-test_token_never_real_0123456789ab'
const group = (text, type = 'supergroup') => ({ message: { text, chat: { id: -100123, type }, from: { id: 5 } } })

test('both sides name the same commands, sign the same way, and the webhook asks Telegram for the team updates', () => {
  assert.deepEqual([...TEAM_COMMANDS], [...portal.TEAM_COMMANDS])
  assert.deepEqual([...MEMBER_COMMANDS].sort(), [...bot.LINKED_COMMANDS, ...bot.OPEN_COMMANDS, ...bot.APPLY_COMMANDS].sort())
  assert.equal(TEAM_BUTTON, bot.PREFIX)
  const raw = JSON.stringify({ chat_join_request: { chat: { id: 1 }, from: { id: 2 } } })
  const ts = String(Date.now())
  assert.equal(signTeamForward(TOKEN, ts, raw), portal.signForward(TOKEN, ts, raw))
  assert.equal(portal.checkForward(TOKEN, ts, raw, signTeamForward(TOKEN, ts, raw)), true)
  assert.equal(portal.checkForward(TOKEN, ts, `${raw} `, signTeamForward(TOKEN, ts, raw)), false)
  const hub = fs.readFileSync(new URL('../server/telegram.mjs', import.meta.url), 'utf8')
  assert.match(hub, /ALLOWED_UPDATES = Object\.freeze\(\['message', 'edited_message', 'callback_query', 'inline_query', \.\.\.TEAM_UPDATES\]\)/)
  assert.deepEqual([...TEAM_UPDATES], ['chat_join_request', 'chat_member', 'my_chat_member'])
  // the portal image carries the kit picture it sets on the group
  assert.match(fs.readFileSync(new URL('../team/Dockerfile', import.meta.url), 'utf8'), /COPY public\/brand\/telegram\/avatar-640\.png \.\/public\/brand\/telegram\/avatar-640\.png/)
  // the hub itself never lets anyone in or out of a group: that is the portal's call, and in the public chat its guard's (public-chat/)
  for (const f of fs.readdirSync(new URL('../server/', import.meta.url)).filter((x) => /^telegram.*\.mjs$/.test(x))) assert.doesNotMatch(fs.readFileSync(new URL(`../server/${f}`, import.meta.url), 'utf8'), /approveChatJoinRequest|declineChatJoinRequest|banChatMember|createChatInviteLink/, f)
})

test('only join requests, member changes and the three group commands are handed over', () => {
  for (const k of TEAM_UPDATES) assert.equal(isTeamUpdate({ [k]: { chat: { id: 1 } } }), true, k)
  assert.equal(isTeamUpdate(group('/today')), true)
  assert.equal(isTeamUpdate(group('/portal@GullyLabsBot')), true)
  assert.equal(isTeamUpdate(group('/teamgroup ABCDEFGH', 'group')), true)
  assert.equal(isTeamUpdate(group('/todayx')), false)
  assert.equal(isTeamUpdate(group('/gap TSLA')), false)
  assert.equal(isTeamUpdate(group('see you /today')), false, 'group talk is never passed on')
  assert.equal(isTeamUpdate({ message: { text: '/today', chat: { id: 5, type: 'private' }, from: { id: 5 } } }), false, 'a private chat stays with the hub')
  // a person's own team commands, typed to the bot in private (owner 2026-12-28): the bare command only
  const priv = (text) => ({ message: { text, chat: { id: 5, type: 'private' }, from: { id: 5 } } })
  for (const c of MEMBER_COMMANDS) assert.equal(isTeamUpdate(priv(`/${c}`)), true, c)
  assert.equal(isTeamUpdate(priv('/tasks@GullyLabsBot')), true)
  assert.equal(isTeamUpdate(priv('/start portal')), true)
  // owner 2026-12-28: one home for everybody. A plain /start is the hub's, for a person on the team too
  assert.equal(isTeamUpdate(priv('/start')), false)
  assert.equal(isTeamUpdate(priv('/menu')), false)
  assert.equal(isTeamUpdate(priv('/start apply')), true)
  // every start parameter the portal makes is one the hub hands over, and the portal knows each of them
  const code = 'aB3_-'.repeat(8) + 'xyz'
  assert.ok(GO_TOKEN.test(code) && Buffer.byteLength(START + code) <= 64)
  for (const p of ['portal', 'apply', `${START}${code}`, 'tm-first', 'tm-tasks', 'tm-open', 'tm-pay', 'tm-help', 'tm-proof', 'tm-invite', 'tm-tutorial', 'tm-links', 'tm-take-12', 'ref-ab12cd']) {
    assert.equal(isTeamUpdate(priv(`/start ${p}`)), true, p)
    assert.equal(isTeamStart(p), true, p)
    assert.ok(bot.startRoute(p), `${p} opens a screen`)
  }
  for (const p of ['menu', 'contact', 'go-top', 'gap-NVDA', 'ok-short', 'abcdefghijklmnop1234']) assert.equal(isTeamStart(p), false, p)
  assert.equal(isTeamUpdate(priv('/start tm-take-12')), true)
  assert.equal(isTeamUpdate(group('/start')), false)
  const press = (data, type = 'private') => ({ callback_query: { data, message: { chat: { id: 5, type } } } })
  assert.equal(isTeamUpdate(press('tm:home')), true)
  assert.equal(isTeamUpdate(press('tm:home', 'group')), false)
  assert.equal(isTeamUpdate(press('stk:rh')), false)
  for (const t of ['/start portals', '/tasks please', '/task', '/pointsx', 'my /points', '/help', '/gap NVDA', 'hello']) assert.equal(isTeamUpdate(priv(t)), false, t)
  for (const c of MEMBER_COMMANDS.filter((x) => !TEAM_COMMANDS.includes(x))) assert.equal(isTeamUpdate(group(`/${c}`)), false, `${c} in a group stays with the hub`)
  assert.equal(isTeamUpdate(priv('my name is Ada')), false, 'typed words are only passed on after the portal said a question waits')
  assert.equal(isTeamUpdate({ callback_query: { data: 'm' } }), false)
  assert.equal(isTeamUpdate(null), false)
})

test('the team group: the hub is silent there, asks with the group id only, and stays silent when the portal is down', async () => {
  const env = { TEAM_PORTAL_URL: 'http://portal:8080' }
  const sent = []
  let up = true
  let t = 1_000_000
  const opt = { env, now: () => t, fetchImpl: async (url, init) => {
    const u = JSON.parse(init.body)
    sent.push(u)
    if (!up) throw new Error('down')
    return { status: 200, json: async () => ({ handled: (u.chat_check?.id ?? u.message?.chat.id) === -7 }) }
  } }
  const say = (id, text, chat = {}) => quietGroup({ message: { text, chat: { id, type: 'supergroup', ...chat } } }, TOKEN, opt)
  assert.equal(await say(-7, 'our plans for tomorrow'), true)
  assert.deepEqual(sent, [{ chat_check: { id: -7 } }], 'talk is never passed on')
  assert.equal(await say(-7, '/pay'), true)
  assert.equal(sent.at(-1).message.text, '/pay', 'a command is: the portal answers there with one line and one button')
  // the Close button of the portal's card, and somebody pinning a message
  const press = (data) => quietGroup({ callback_query: { data, from: { id: 5 }, message: { chat: { id: -7, type: 'supergroup' } } } }, TOKEN, opt)
  const n = sent.length
  assert.equal(await press('tm:x'), true)
  assert.equal(await press('stk:rh:p1'), true)
  assert.equal(await quietGroup({ message: { pinned_message: { message_id: 4 }, chat: { id: -7, type: 'supergroup' } } }, TOKEN, opt), true)
  assert.deepEqual(sent.slice(n).map((u) => u.callback_query?.data ?? 'pinned'), ['tm:x', 'pinned'])
  sent.length = 2
  assert.equal(await say(-8, '/help'), false, 'any other group goes on as before')
  assert.equal(await say(-8, '/help'), false)
  assert.equal(sent.length, 3, 'asked once, then remembered')
  up = false
  t += 3_600_000
  assert.equal(await say(-7, 'hello'), true)
  assert.equal(await say(-9, '/help'), false)
  assert.equal(await say(-10, '/help', { username: 'GullyLabsChat' }), true, 'silent there until that group is set up')
  assert.equal(await quietGroup({ message: { text: '/help', chat: { id: 5, type: 'private' } } }, TOKEN, opt), false)
})

test('typed words: the hub asks with the id alone, and only a plain yes lets them through', async () => {
  const env = { TEAM_PORTAL_URL: 'http://portal:8080' }
  const sent = []
  const opt = (handled) => ({ env, fetchImpl: async (url, init) => (sent.push(init.body), { status: 200, json: async () => ({ handled }) }) })
  assert.equal(await teamWaits(5, TOKEN, opt(true)), true)
  assert.deepEqual(JSON.parse(sent[0]), { apply_check: { id: '5' } })
  assert.equal(await teamWaits(5, TOKEN, opt(false)), false)
  assert.equal(await teamWaits(undefined, TOKEN, opt(true)), false)
  assert.equal(await teamWaits(5, TOKEN, { env, fetchImpl: async () => { throw new Error('down') } }), false, 'a portal that is down: nothing is passed on')
})

test('the hand-over: off outside production, our own network only, and a portal that is down never stops the bot', async () => {
  assert.equal(teamPortalUrl({}), '')
  assert.equal(teamPortalUrl({ NODE_ENV: 'production' }), 'http://gullylabs-team:8080')
  assert.equal(teamPortalUrl({ NODE_ENV: 'production', TEAM_PORTAL_URL: 'off' }), '')
  assert.equal(teamPortalUrl({ TEAM_PORTAL_URL: 'http://127.0.0.1:9' }), 'http://127.0.0.1:9')
  assert.equal(teamPortalUrl({ NODE_ENV: 'production', TEAM_PORTAL_URL: 'http://x/y?z' }), 'http://gullylabs-team:8080', 'a path or query is not taken')
  const env = { TEAM_PORTAL_URL: 'http://portal:8080' }
  const seen = []
  const fetchImpl = (answer) => async (url, init) => (seen.push({ url, init }), answer())
  assert.equal(await forwardToTeam(group('/today'), TOKEN, { env: {}, fetchImpl: async () => assert.fail('off means no call') }), false)
  assert.equal(await forwardToTeam(group('/today'), '', { env, fetchImpl: async () => assert.fail('no token, no call') }), false)
  assert.equal(await forwardToTeam(group('/today'), TOKEN, { env, now: () => 1766858400000, fetchImpl: fetchImpl(() => ({ status: 200, json: async () => ({ handled: true }) })) }), true)
  assert.equal(seen[0].url, 'http://portal:8080/internal/tg/update')
  assert.equal(seen[0].init.headers['x-gully-sig'], portal.signForward(TOKEN, '1766858400000', seen[0].init.body))
  assert.ok(!JSON.stringify(seen[0]).includes(TOKEN.split(':')[1]), 'the token itself is never sent')
  assert.equal(await forwardToTeam(group('/today'), TOKEN, { env, fetchImpl: fetchImpl(() => ({ status: 200, json: async () => ({ handled: false }) })) }), false)
  assert.equal(await forwardToTeam(group('/today'), TOKEN, { env, fetchImpl: fetchImpl(() => ({ status: 404, json: async () => ({}) })) }), false)
  assert.equal(await forwardToTeam(group('/today'), TOKEN, { env, fetchImpl: async () => { throw new Error('down') } }), false)
})

test('end to end: the hub hands a join request to a running portal, which lets a member in and keeps a stranger out', async () => {
  const T0 = Date.now()
  const CHAT = -1001234567890
  const db = openDb()
  const owner = one(db, 'select * from members where id = ?', core.ensureOwner(db, T0 - 1000, { sub: 'owner-sub' }))
  const inv = core.invite(db, T0 - 1000, owner, { email: 'emp@x.org', role: 'staff' })
  const emp = core.memberForSignIn(db, T0 - 1000, { sub: `sub-${inv.id}`, email: 'emp@x.org', emailVerified: true, name: 'emp' })
  ptg.link(db, T0, owner, { id: '100', username: 'o' })
  ptg.link(db, T0, emp, { id: '200', username: 'e' })
  const calls = []
  const telegram = async (url, init) => {
    const method = url.split('/').pop()
    const b = JSON.parse(init.body)
    calls.push([method, b.user_id])
    const result = method === 'getChatMember' ? (b.user_id === 100 ? { status: 'creator', user: { id: 100 } } : b.user_id === 7012345678 ? { status: 'administrator', can_invite_users: true, user: { id: b.user_id, is_bot: true } } : { status: 'left', user: { id: b.user_id } }) : method === 'getChat' ? { id: CHAT, title: 'team' } : true
    return { ok: true, status: 200, json: async () => ({ ok: true, result }) }
  }
  const app = createApp({ TEAM_BASE_URL: 'http://x', TEAM_OWNER_SUB: 'owner-sub', TEAM_HASH_SALT: 's', DATA_DIR: tempDir('hubteam-'), TEAM_TG_BOT_TOKEN: TOKEN }, { db, fetchImpl: telegram })
  await new Promise((ok) => app.server.listen(0, '127.0.0.1', ok))
  const env = { TEAM_PORTAL_URL: `http://127.0.0.1:${app.server.address().port}` }
  try {
    const jr = (id) => ({ chat_join_request: { chat: { id: CHAT, type: 'supergroup' }, from: { id, is_bot: false }, date: 1 } })
    assert.equal(await forwardToTeam(jr(200), TOKEN, { env }), false, 'no group registered yet: nothing is answered')
    const { code } = portal.newCode(db, Date.now(), owner)
    assert.equal(await forwardToTeam({ message: { text: `/teamgroup ${code}`, chat: { id: CHAT, type: 'supergroup' }, from: { id: 100, is_bot: false } } }, TOKEN, { env }), true)
    await portal.confirm(db, Date.now(), owner, TOKEN, portal.botApi(TOKEN, telegram))
    assert.equal(await forwardToTeam(jr(200), TOKEN, { env }), true)
    assert.equal(await forwardToTeam(jr(666), TOKEN, { env }), true)
    assert.deepEqual(calls.filter(([m]) => /JoinRequest/.test(m)), [['approveChatJoinRequest', 200], ['declineChatJoinRequest', 666]])
    assert.equal(await forwardToTeam(jr(200), '7012345678:AAH9-another_bot_token_0123456789abcd', { env }), false, "another bot's key is refused")
  } finally {
    app.server.close()
  }
})

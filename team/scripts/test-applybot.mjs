// Apply inside @GullyLabsBot, from the first tap to the owner's decision, over a running server: the bot's updates as the
// hub signs them, a browser with its own cookies for the three steps that leave the chat, and stand-ins for Telegram,
// Oriden and X. No network, throwaway keys. Also: replayed, expired and forwarded links, typed secrets, closed sign-up,
// and a teammate's link (?start=ref-<code>).
//   node --test team/scripts/test-applybot.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import * as a from '../server/apply.mjs'
import * as ab from '../server/applybot.mjs'
import { createApp } from '../server/app.mjs'
import * as tg from '../server/telegram.mjs'
import * as c from '../server/core.mjs'
import { all, one, openDb, run } from '../server/db.mjs'
import * as go from '../server/golink.mjs'
import { tellDecisions } from '../server/tgbot.mjs'
import { signForward } from '../server/tggroup.mjs'
import { addressOfKeyForTest, signPersonalForTest } from '../server/vendor/evm-sig.mjs'
import { createFakeX } from './fixture-x.mjs'

const TOKEN = '7012345678:AAH9-test_token_never_real_0123456789ab'
const BASE = 'https://team.gullylabs.xyz'
const K = '0x' + '11'.repeat(32)
const W = addressOfKeyForTest(K)
const D = 86_400_000
const ADA = { id: 900, username: 'ada_lovely', first_name: 'Ada' }
const EVE = { id: 902, username: 'eve_other', first_name: 'Eve' }
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')

async function server() {
  const x = createFakeX()
  const clock = { add: 0 }
  const now = () => Date.now() + clock.add
  const sent = []
  let nonce = null
  let id = 10
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(String(url))
    if (u.hostname === 'api.telegram.org') {
      const f = init.body instanceof FormData ? Object.fromEntries([...init.body.entries()].filter(([, v]) => typeof v === 'string')) : JSON.parse(init.body ?? '{}')
      const m = u.pathname.split('/').at(-1)
      sent.push({ m, b: f })
      return Response.json({ ok: true, result: m.startsWith('send') ? { message_id: ++id, animation: { file_id: 'F', file_unique_id: 'U' } } : true })
    }
    if (u.hostname === 'oriden.xyz' && u.pathname === '/oauth2/token') {
      const sub = new URLSearchParams(init.body).get('code')
      return Response.json({ access_token: `at-${sub}`, id_token: `h.${b64({ iss: 'https://oriden.xyz', aud: 'gully-team', nonce, exp: Math.floor(now() / 1000) + 600, sub })}.s` })
    }
    if (u.hostname === 'oriden.xyz' && u.pathname === '/v1/profile') {
      const sub = init.headers.authorization.replace('Bearer at-', '')
      return Response.json({ sub, client: 'gully-team', email: `${sub}@x.org`, displayName: sub })
    }
    return x.fetchImpl(url, init)
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'team-applybot-'))
  const app = createApp({ DATA_DIR: dir, TEAM_OWNER_SUB: 'owner-sub', TEAM_BASE_URL: BASE, TEAM_HASH_SALT: 's', TEAM_TG_BOT_TOKEN: TOKEN, TEAM_X_CLIENT_ID: 'x-client-id-0123456789', TEAM_X_CLIENT_SECRET: 'x-client-secret-0123456789abcdef0123' }, { fetchImpl, now })
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r))
  const base = `http://127.0.0.1:${app.server.address().port}`
  const db = app.db
  const owner = one(db, "select * from members where role = 'owner'")
  /** The bot's next message: { to, text, keys, by(label) } */
  const screen = async (n) => {
    let last
    for (let i = 0; i < 200 && !last; i++) {
      last = sent.slice(n).findLast((s) => /^(?:send|edit)/.test(s.m))
      if (!last) await new Promise((r) => setTimeout(r, 10))
    }
    assert.ok(last, 'the bot said nothing')
    const obj = (v) => (typeof v === 'string' ? JSON.parse(v) : v)
    const keys = (obj(last.b.reply_markup)?.inline_keyboard ?? []).flat()
    return { to: Number(last.b.chat_id), text: last.b.text ?? last.b.caption ?? obj(last.b.media)?.caption, keys, by: (t) => keys.find((k) => k.text === t) ?? assert.fail(`no button "${t}" in ${keys.map((k) => k.text)}`) }
  }
  /** What the hub does with an update. */
  const update = async (u, wait = true) => {
    const n = sent.length
    const raw = JSON.stringify(u)
    const ts = String(now())
    const r = await fetch(`${base}/internal/tg/update`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-gully-ts': ts, 'x-gully-sig': signForward(TOKEN, ts, raw) }, body: raw })
    const body = await r.json()
    return wait ? (assert.equal(body.handled, true, raw), screen(n)) : body
  }
  const chat = (who) => ({
    say: (text) => update({ message: { text, from: { ...who, is_bot: false }, chat: { id: who.id, type: 'private' } } }),
    tap: (data) => update({ callback_query: { id: 'q', data, from: who, message: { message_id: 5, chat: { id: who.id, type: 'private' }, text: 'x' } } }),
  })
  const browser = () => {
    const jar = new Map()
    const get = async (p, body, headers = { 'x-go': '1' }) => {
      const r = await fetch(base + p.replace(BASE, ''), { method: body ? 'POST' : 'GET', redirect: 'manual', headers: { cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '), ...(body ? { 'content-type': 'application/json', ...headers } : {}) }, body: body ? JSON.stringify(body) : undefined })
      for (const sc of r.headers.getSetCookie()) {
        const [k, ...v] = sc.split(';')[0].split('=')
        v.join('=') ? jar.set(k, v.join('=')) : jar.delete(k)
      }
      return r
    }
    /** Continue on the page behind the bot's button, and the Oriden sign-in when that is where it leads. -> where it ends, or the status */
    const follow = async (url, sub) => {
      const r = await get(`/api/go/${url.split('/go/')[1]}`, {})
      if (r.status !== 200) return r.status
      const { next } = await r.json()
      if (!next.startsWith('/auth/start')) return next
      const q = new URL((await get(next)).headers.get('location')).searchParams
      nonce = q.get('nonce')
      return (await get(`/auth/gully/callback?state=${q.get('state')}&code=${sub}`)).headers.get('location')
    }
    /** Yes on the page -> what Telegram then sends, or the status */
    const yes = async (shown = null) => {
      const r = await get('/api/go/confirm', { link: shown ?? (await (await get('/api/go')).json()).link })
      return r.status === 200 ? `/start ${new URL((await r.json()).url).searchParams.get('start')}` : r.status
    }
    return { get, follow, yes, jar, page: async () => (await get('/api/go')).json() }
  }
  const linkOf = async (who) => (await chat(who).tap('tm:ap:go')).by('Sign in').web_app.url
  return { db, x, sent, clock, now, owner, chat, browser, update, screen, linkOf, close: () => new Promise((r) => app.server.close(r)) }
}

test('the whole of Apply in the chat: four steps, three trips to the browser, the decision comes back; never on the team before that', async () => {
  const s = await server()
  try {
    // a teammate sent the link, and referral rewards are open
    c.saveSettings(s.db, s.now(), s.owner, { ref_teammate_usd: 25, ref_teammate_tasks: 3, ref_teammate_days: 14, ref_cap_month_usd: 500 })
    c.invite(s.db, s.now(), s.owner, { email: 'mate@x.org', name: 'Mate', role: 'ambassador' })
    const mate = c.memberForSignIn(s.db, s.now(), { sub: 'mate', email: 'mate@x.org', emailVerified: true, name: 'Mate' })

    const me = s.chat(ADA)
    let v = await me.say(`/start ref-${mate.ref_code}`)
    assert.match(v.text, /Join the team[\s\S]*A person on the team sent you the link/)
    assert.ok(!v.text.includes('Mate'))
    v = await me.tap(v.by('Apply').callback_data)
    assert.match(v.text, /Step 1 of 4/)
    const b = s.browser()
    const url = v.by('Sign in').web_app.url
    const api = `/api/go/${url.split('/go/')[1]}`
    // a chat app that looks at the link uses nothing up, and nothing happens by opening it
    assert.equal((await b.get(url)).status, 200)
    assert.deepEqual(await (await b.get(api)).json(), { step: 'apply', telegram: { username: 'ada_lovely', name: 'Ada' }, signedIn: false })
    assert.equal((await b.get(api, {}, {})).status, 403, 'a press from another site is refused')
    assert.equal(await b.follow(url, 'ada'), '/go')
    assert.equal(await b.follow(url, 'ada'), 410, 'replayed')
    const page = await b.page()
    assert.deepEqual([page.telegram.username, page.account.kind, page.account.email], ['ada_lovely', 'applicant', 'ada@x.org'], 'the page names both accounts before the yes')
    assert.equal(ab.applicationOf(s.db, ADA.id), null, 'nothing is tied by signing in')
    v = await me.say(await b.yes())
    const app = () => one(s.db, "select * from applications where sub = 'ada'")
    assert.equal(ab.applicationOf(s.db, ADA.id).id, app().id)
    assert.deepEqual(all(s.db, 'select referrer_id r, application_id a from referrals').map((x) => [x.r, x.a]), [[mate.id, app().id]], "the teammate's link counts, from the bot too")
    assert.match(v.text, /Step 2 of 4[\s\S]*name/)

    // typed answers, one at a time; the hub may ask whether one is open
    assert.deepEqual(await s.update({ apply_check: { id: String(ADA.id) } }, false), { handled: true })
    assert.deepEqual(await s.update({ apply_check: { id: String(EVE.id) } }, false), { handled: false })
    v = await me.say('abandon ability able about above absent absorb abstract absurd abuse access accident')
    assert.match(v.text, /Never type one in a chat/)
    assert.ok(!JSON.stringify(all(s.db, 'select * from apply_tg')).includes('abandon'), 'and it is not kept')
    v = await me.say('Ada Lovely')
    assert.match(v.text, /country/)
    assert.match((await me.say('nowhere at all')).text, /do not know that country/)
    v = await me.say('Portugal')
    assert.match(v.text, /What time is it/)
    v = await me.tap(v.keys[0].callback_data)
    assert.match(v.text, /languages/)
    // Cancel says it is saved; coming back opens the same question
    v = await me.tap(v.by('Cancel').callback_data)
    assert.match(v.text, /saved/)
    assert.deepEqual(await s.update({ apply_check: { id: String(ADA.id) } }, false), { handled: false }, 'no words are taken while it is paused')
    v = await me.say('/apply')
    if (!/languages/.test(v.text)) v = await me.tap(v.by('Go on').callback_data)
    assert.match(v.text, /languages/)
    v = await me.tap(v.by('Back').callback_data)
    assert.match(v.text, /What time/)
    v = await me.tap(v.keys[0].callback_data)
    v = await me.say('English, Portuguese')
    v = await me.tap(v.by(a.HELP.posts).callback_data)
    v.by(`✓ ${a.HELP.posts}`)
    v = await me.tap(v.by('Done').callback_data)

    // X, in the browser
    assert.match(v.text, /Step 3 of 4/)
    assert.equal(await b.follow(v.by('Connect X').web_app.url), '/apply/x/start')
    const st = await b.get('/apply/x/start')
    const n = s.sent.length
    await b.get(`/apply/x/callback?state=${new URL(st.headers.get('location')).searchParams.get('state')}&code=ok-ada`)
    v = await s.screen(n)
    assert.equal(v.to, ADA.id)
    assert.ok(app().x_user_id)
    assert.match(v.text, new RegExp(app().verify_code), 'the bot goes on by itself: the post')
    assert.equal(new URL(v.by('Open the post on X').url).searchParams.get('text'), a.postText(app().verify_code), 'the post text is the one on the web page')
    await me.tap(v.by('Check my post').callback_data)
    assert.equal(app().x_verified_at, null)
    s.x.post('ada', a.postText(app().verify_code))
    s.clock.add += 60_000
    v = await me.tap('tm:ap:pc')
    assert.ok(app().x_verified_at)

    // the wallet, in the browser: the same one-time page as on the web
    const tok = (await b.follow(v.by('Sign with my wallet').web_app.url)).split('/').pop()
    const ch = await (await b.get(`/api/apply/sign/${tok}/challenge`, { address: W })).json()
    const n2 = s.sent.length
    assert.equal((await b.get(`/api/apply/sign/${tok}/save`, { nonce: ch.nonce, signature: signPersonalForTest(ch.message, K) })).status, 200)
    v = await s.screen(n2)
    assert.equal(app().wallet.toLowerCase(), W.toLowerCase())
    v = await me.tap(v.by('Yes, keep it').callback_data)

    // check and send: the rules come before the send button
    assert.match(v.text, /Step 4 of 4[\s\S]*Ada Lovely[\s\S]*Portugal/)
    await me.tap('tm:ap:send')
    assert.equal(app().status, 'draft', 'no sending past the rules')
    v = await me.tap('tm:ap:ok')
    for (const r of a.RULE_LINES) assert.ok(v.text.includes(r))
    v = await me.tap(v.by('I agree, send').callback_data)
    assert.match(v.text, /Waiting for review/)
    assert.equal(app().status, 'submitted')

    // an applicant is on nobody's team yet
    const mates = () => one(s.db, "select count(*) n from members where role != 'owner'").n
    assert.equal(mates(), 1)
    for (const x of ['/tasks', '/pay', '/invite', '/proof']) assert.match((await me.say(x)).text, /for people on the team/, x)
    await me.tap('tm:ap:in')
    assert.equal(mates(), 1)
    for (const p of ['/api/me', '/api/tasks', '/api/applications']) assert.equal((await b.get(p)).status, 401, p)

    // the decision: told once, also after a restart (the state is in the database)
    a.decide(s.db, s.now(), s.owner, app().id, { approve: true })
    assert.equal(ab.toTell(s.db).length, 1)
    const calls = []
    const call = async (m, body) => (calls.push([m, body]), { ok: true, status: 200, result: { message_id: 1 } })
    const opt = { base: BASE, xl: { configured: true }, env: {} }
    await tellDecisions(s.db, s.now(), call, opt)
    await tellDecisions(s.db, s.now(), call, opt)
    assert.equal(calls.length, 1)
    assert.equal(calls[0][1].chat_id, ADA.id)
    assert.match(calls[0][1].text, /You are on the team/)
    v = await me.tap('tm:ap:in')
    assert.equal(one(s.db, "select tg_user_id t from members where sub = 'ada'").t, String(ADA.id))
    assert.match(v.text, /^<b>Linked<\/b>/)

    // unlinked: the old chat does not let itself back in, it asks for a sign-in like any other
    const ada = one(s.db, "select * from members where sub = 'ada'")
    tg.unlink(s.db, s.now(), ada)
    v = await me.tap('tm:ap:in')
    assert.equal(one(s.db, 'select tg_user_id t from members where id = ?', ada.id).t, null)
    assert.match(v.text, /This chat was unlinked/)
    const back = s.browser()
    assert.equal(await back.follow(v.by('Sign in').web_app.url, 'ada'), '/go')
    assert.match((await me.say(await back.yes())).text, /^<b>Linked<\/b>/)
    assert.equal(one(s.db, 'select tg_user_id t from members where id = ?', ada.id).t, String(ADA.id))

    // removed, invited again and back on the team: the old chat asks for a sign-in too, also when no line says "unlinked"
    for (const quiet of [false, true]) {
      c.removeMember(s.db, s.now(), s.owner, ada.id)
      c.invite(s.db, s.now(), s.owner, { email: ada.email, name: 'Ada', role: 'ambassador' })
      assert.ok(c.memberForSignIn(s.db, s.now(), { sub: 'ada', email: ada.email, emailVerified: true, name: 'Ada' }))
      if (quiet) s.db.exec("delete from audit where action = 'tg.unlink'")
      v = await me.tap('tm:ap:in')
      assert.equal(one(s.db, 'select tg_user_id t from members where id = ?', ada.id).t, null)
      assert.match(v.text, /This chat was unlinked/)
      tg.link(s.db, s.now(), one(s.db, 'select * from members where id = ?', ada.id), { id: String(ADA.id), username: 'ada' })
    }
  } finally {
    await s.close()
  }
})

test('two links open in one browser: a yes counts only for the Telegram name its page showed', async () => {
  const s = await server()
  try {
    c.invite(s.db, s.now(), s.owner, { email: 'mate@x.org', name: 'Mate', role: 'ambassador' })
    const mate = c.memberForSignIn(s.db, s.now(), { sub: 'mate', email: 'mate@x.org', emailVerified: true, name: 'Mate' })
    const b = s.browser()
    await b.follow(await s.linkOf(ADA), 'mate')
    const first = await b.page()
    assert.equal(first.telegram.username, ADA.username)
    await b.follow(await s.linkOf(EVE), 'mate')
    assert.equal((await b.page()).telegram.username, EVE.username)
    assert.equal(await b.yes(first.link), 409, 'the page still says Ada')
    assert.equal(await b.yes('x'), 409)
    assert.equal(Number(one(s.db, "select count(*) n from audit where action = 'tg.link_failed'").n), 2, 'written down')
    assert.equal(one(s.db, 'select count(*) n from tg_go where code_hash is not null').n, 0)
    assert.match(await b.yes((await b.page()).link), /^\/start ok-/)
    assert.equal(one(s.db, 'select tg_user_id t from members where id = ?', mate.id).t, null)
    assert.doesNotMatch(JSON.stringify(first), /[a-f0-9]{64}/, 'no link hash on the page')
  } finally {
    await s.close()
  }
})

test('links in the wrong hands: forwarded either way, expired, or used again, they tie nothing to nobody', async () => {
  const s = await server()
  try {
    const [ada, eve] = [s.chat(ADA), s.chat(EVE)]
    // Eve sends Ada her link. Ada signs in and presses yes; the code comes back from Ada's Telegram, which is not Eve's
    const b = s.browser()
    await b.follow(await s.linkOf(EVE), 'ada')
    const code = await b.yes()
    assert.match((await ada.say(code)).text, /Nothing was linked[\s\S]*another Telegram account/)
    assert.match((await eve.say(code)).text, /Nothing was linked/, 'dead for Eve as well')
    for (const who of [EVE, ADA]) assert.equal(ab.applicationOf(s.db, who.id), null)
    // expired link, expired code, expired pass
    const old = await s.linkOf(ADA)
    s.clock.add += go.GO_MS + 1000
    assert.equal(await s.browser().follow(old, 'ada'), 410)
    const b2 = s.browser()
    await b2.follow(await s.linkOf(ADA), 'ada')
    const late = await b2.yes()
    s.clock.add += go.CODE_MS + 1000
    assert.match((await ada.say(late)).text, /Nothing was linked/)
    s.clock.add += go.PASS_MS
    assert.equal(await b2.yes(), 410)
    assert.equal(ab.applicationOf(s.db, ADA.id), null)
    assert.equal(await s.browser().yes(), 410, 'without a link of the bot there is nothing to say yes to')
    // Ada's X link, opened in a browser that is signed in as somebody else
    const b3 = s.browser()
    await b3.follow(await s.linkOf(ADA), 'ada')
    await ada.say(await b3.yes())
    const app = one(s.db, "select * from applications where sub = 'ada'")
    const other = s.browser()
    await other.follow(await s.linkOf(EVE), 'eve')
    await other.follow(go.make(s.db, s.now(), ADA, 'x', BASE, app.id), 'eve')
    assert.equal((await other.page()).mismatch, true, 'the page says it is the wrong account')
    assert.equal(await other.yes(), 409)
    assert.equal(one(s.db, 'select x_user_id x from applications where id = ?', app.id).x, null)
  } finally {
    await s.close()
  }
})

test('link my account: signed in on the web already needs no second sign-in, the page asks, and says when it replaces another Telegram', async () => {
  const s = await server()
  try {
    for (const body of [{}, { initData: '' }, { initData: 'user=%7B%22id%22%3A1%7D&hash=00' }]) assert.ok((await s.browser().get('/api/go/new', body)).status >= 400, 'no link without Telegram\'s own signature')
    const m = c.invite(s.db, s.now(), s.owner, { email: 'kim@x.org', name: 'Kim', role: 'ambassador' })
    const b = s.browser()
    const v = await s.chat(ADA).say('/start portal')
    assert.deepEqual(v.keys.map((k) => k.text), ['Sign in', 'Join the team', 'Gully Labs menu', 'Close'])
    assert.equal(await b.follow(v.by('Sign in').web_app.url, 'kim'), '/go')
    const page = await b.page()
    assert.deepEqual([page.account.kind, page.telegram.username, page.already], ['member', 'ada_lovely', false])
    assert.equal(one(s.db, 'select tg_user_id t from members where id = ?', m.id).t, null, 'nothing before the yes')
    assert.match((await s.chat(ADA).say(await b.yes())).text, /^<b>Linked<\/b>/)
    assert.equal(one(s.db, 'select tg_user_id t from members where id = ?', m.id).t, '900')
    // Eve's link in Kim's browser: no sign-in is asked, but the page names Eve's Telegram and the one it would replace
    const v2 = await s.chat(EVE).say('/start portal')
    assert.equal(await b.follow(v2.by('Sign in').web_app.url), '/go')
    const p2 = await b.page()
    assert.deepEqual([p2.telegram.username, p2.replaces], ['eve_other', 'ada_lovely'])
    assert.match((await s.chat(ADA).say(await b.yes())).text, /Nothing was linked/, "Kim's own Telegram brings back Eve's code: refused")
    assert.equal(one(s.db, 'select tg_user_id t from members where id = ?', m.id).t, '900')
  } finally {
    await s.close()
  }
})

test("declined with a reason, and again later; closed sign-up; the rules are the web page's; a button of an older question does nothing", async () => {
  const db = openDb()
  const T0 = Date.parse('2026-12-28T18:00:00Z')
  const owner = one(db, 'select * from members where id = ?', c.ensureOwner(db, T0, { sub: 'o' }))
  const opt = { base: BASE, env: {}, xl: { configured: false, drop() {} }, link() {} }
  const act = async (action, value = '', now = T0) => (await ab.act(db, now, ADA, { action, value }, opt)).view
  const say = async (text) => (await ab.act(db, T0, ADA, { text }, opt)).view
  await act('go')
  const app = a.forSignIn(db, T0, { sub: 'ada', email: 'ada@x.org', name: 'Ada', ip: '9.9.9.9', device: 'ua' })
  ab.bind(db, T0, ADA.id, app.id)
  await act('go')
  await say('Ada')
  const at = await say('Japan')
  for (const x of [['hd'], ['send'], ['q', 'wallet']]) assert.equal((await act(...x)).id, at.id, 'the button of another question')
  await say('Japanese')
  await act('h', 'testing')
  await act('h', 'nonsense')
  await act('hd')
  await act('s')
  await act('ok')
  assert.equal((await act('send')).id, 'apply:waiting')
  a.decide(db, T0 + D, owner, app.id, { approve: false, reason: 'No samples <yet>' })
  const no = ab.current(db, T0 + D, ADA, opt)
  assert.match(no.text, /Reason: No samples &lt;yet&gt;[\s\S]*You can apply again from/)
  assert.equal((await act('again', '', T0 + D)).id, 'apply:rejected', 'not before the day')
  const later = T0 + D + a.RULES.reapplyDays * D + 1
  assert.ok(ab.current(db, later, ADA, opt).keyboard.flat().some((k) => k.text === 'Apply again'))
  assert.notEqual((await act('again', '', later)).id, 'apply:rejected')
  assert.equal(one(db, 'select status from applications where id = ?', app.id).status, 'draft')
  run(db, "insert or replace into settings (key, value) values ('apply_open', '0')")
  assert.equal(ab.current(db, T0, EVE, opt).id, 'apply:closed')
  assert.equal((await ab.act(db, T0, EVE, { action: 'go' }, opt)).view.id, 'apply:closed')
  const web = fs.readFileSync(new URL('../web/apply.js', import.meta.url), 'utf8')
  assert.deepEqual([.../const RULES = \[([\s\S]*?)\n\]/.exec(web)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]), [...a.RULE_LINES])
  for (const [t, cc] of [['Portugal', 'PT'], ['usa', 'US'], ['UK', 'GB'], ['Brazil', 'BR'], ['japan', 'JP']]) assert.equal(ab.countryFrom(t).cc, cc, t)
})

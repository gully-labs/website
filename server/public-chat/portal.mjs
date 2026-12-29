// The door to a private group (owner 2026-12-29): one post in a public channel -> the one-tap check in private -> a link for that one
// person, ten minutes -> in. Made by one message that changes in place: /newportal, channel, group, look at the real post, Publish.
//
// Who may make one: only an admin of our own chat (t.me/GullyLabsChat) who is also an admin of that channel and of that group. All three
//   are asked of Telegram at every step, never remembered. Our own groups first; never the public chat or the team's group.
// The link: made for one person, it asks to join (creates_join_request) instead of letting in, ends after ten minutes, and this bot
//   lets in only the person it was made for. Passed on, it opens nothing. It is taken back once used. Kept here: only its sha256. The
//   link itself is in the person's own message, never on disk and never in a log.
// Limits per person: 3 wrong taps = 10 minutes' wait; 10 checks an hour; 3 links a day. A name that looks like our team gets no link. A
//   doubtful account (very new) is not let in by itself: its request waits in the group for an admin.
// Kept per person: Telegram id, times, counts; dropped a day after the last step. No names, no messages.
// State: DATA_DIR/chat-portals.json, saved after every step and read again when the other container of a deploy wrote it.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { serial } from './lib/chat-guard-recent.mjs'
import { BOT, BOT_URL } from './lib/chat-guard-names.mjs'
import { NEVER_FIRST, NEWS_URL, TAP } from './lib/tg-chat-cards.mjs'
import { joinSignals } from './lib/tg-chat-guard.mjs'
import { groupFiles } from './lib/tg-group.mjs'
import { createCards } from './lib/tg-video-card.mjs'
import { TelegramApi, withRetry } from './lib/tg.mjs'
import { CHAT } from './own.mjs'

export const LINK_MS = 600_000
export const WAIT_MS = 600_000
export const LINKS_A_DAY = 3
export const CHECKS_AN_HOUR = 10
export const HELLO_GAP_MS = 600_000
export const HELLO_TTL_MS = 3600_000
const DAY = 86_400_000
const HOUR = 3600_000
const MAX_CHATS = 200
const ASSETS = path.join(import.meta.dirname, 'assets')
const NEED = { ch: ['can_post_messages', 'Post Messages'], gr: ['can_invite_users', 'Invite Users via Link'] }
const ADD = { ch: `${BOT_URL}?startchannel&admin=post_messages`, gr: `${BOT_URL}?startgroup&admin=invite_users` }
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex')
const short = (s, n = 26) => ([...String(s)].length > n ? `${[...String(s)].slice(0, n - 1).join('')}…` : String(s))
const b = (text, callback_data, style) => ({ text, callback_data, ...(style ? { style } : {}) })
const NO = (back) => [b('‹ Back', `gp:${back}`), b('❌ Cancel', 'gp:x')]
const RULES = 'Be kind. No ads and no invites to other groups. Never post a private key or a seed phrase. We never message you first and never ask for your keys.'
export const START_CMD = /^\/start(?:@\w+)?\s+gp-([a-z0-9]{10})\s*$/i
/** typed, or the button on the admin page (t.me/GullyLabsBot?start=newportal) */
export const COMMAND = /^\/(?:newportal(?:@(\w+))?|start(?:@\w+)?\s+newportal)\s*$/i

/** the words, one card for each step. t = titles as they are in Telegram now */
export const Words = {
  start: (open = []) => ({ banner: 's-setup', text: '<b>People in. Bots out.</b>\nOne public post, one check, one link for each person. Three choices and your portal is open.', buttons: [[b('📢 Choose the channel', 'gp:ch', 'primary')], ...open.map((p) => [b(`🔗 ${short(p.grTitle)}`, `gp:v:${p.id}`)])] }),
  ch: (list) => ({ banner: 's-setup', text: `<b>1 of 3. Where do people find you?</b>\n${list.length ? 'Tap the public channel for the post. These are the ones we both run.' : 'I am not in a public channel of yours yet. Add me as an admin with one right, Post Messages. I notice it by myself.'}`, buttons: [...rows(list, 'c'), [{ text: '➕ Add me to a channel', url: ADD.ch, ...(list.length ? {} : { style: 'primary' }) }], NO('s')] }),
  gr: (t, list) => ({ banner: 's-setup', text: `${done('Channel', t.ch)}\n\n<b>2 of 3. Where does the check lead?</b>\n${list.length ? 'Tap the private group.' : 'I am not in a private group of yours yet. Add me as an admin with one right, Invite Users via Link. I notice it by myself.'}`, buttons: [...rows(list, 'g'), [{ text: '➕ Add me to a group', url: ADD.gr, ...(list.length ? {} : { style: 'primary' }) }], NO('ch')] }),
  miss: (kind, title, id, before = '') => ({ banner: 's-setup', text: `${before}<b>${esc(title)}: one right is missing</b>\nOpen it in Telegram, tap its name, Edit, Administrators, ${BOT}. Switch on <b>${NEED[kind][1]}</b>, then tap below.`, buttons: [[b('🔄 Done, look again', `gp:${kind === 'ch' ? 'c' : 'g'}:${id}`, 'primary')], NO(kind)] }),
  post: (p) => `<b>${esc(p.grTitle)}</b>\n${esc(p.about || 'A private group for people who build with us. Ask the team, show your work.')}\n\nOne tap, then your own link.`,
  look: (p) => ({ banner: 's-post', text: `<b>3 of 3. This is your post.</b>\n<blockquote>${Words.post(p)}</blockquote>\n${done('Channel', p.chTitle)}\n${done('Group', p.grTitle)}`, buttons: [[b('🚀 Publish', 'gp:pub', 'primary')], NO('gr')] }),
  published: (p) => ({ banner: 's-post', text: Words.post(p), buttons: [[{ text: '🔗 Get my link', url: `${BOT_URL}?start=gp-${p.id}`, style: 'primary' }]] }),
  live: (p) => ({ banner: 's-live', text: `<b>Your portal is live.</b>\nShare the channel. Everyone who passes the check gets their own link.\n\n${done('Channel', p.chTitle)}\n${done('Group', p.grTitle)}\n✅ Post published`, buttons: [[{ text: '🔗 Open your portal', url: `https://t.me/${p.chName}/${p.mid}`, style: 'primary' }], [b('⏸ Close the portal', `gp:close:${p.id}`)]] }),
  none: (text = '<b>Nothing is open now.</b>\nYour channel and group stay as they are. Start again when you like.') => ({ banner: 's-setup', text, buttons: [[b('📢 Choose the channel', 'gp:ch', 'primary')]] }),
  shut: (p) => ({ banner: 's-post', text: `<b>${esc(p.grTitle)}</b>\nThis door is closed right now.`, buttons: [] }),
  check: (p, ask, options, again) => ({ banner: 's-pcheck', text: `<b>Three steps to ${esc(p.grTitle)}</b>\n${again ? 'That was not it. ' : 'Show you are a person, get your own link, join.'}\n\nTap the ${ask} below.\n\nNo wallet, no login code, no download. If something asks for one, it is not us.`, buttons: [options.slice(0, 3), options.slice(3)].map((r) => r.map((e) => b(e, `gq:${p.id}:${TAP.indexOf(e)}`))) }),
  link: (p, url) => ({ banner: 's-plink', text: '<b>You passed. Come in.</b>\nThis link is yours. It works once, for you alone, and ends in 10 minutes. Tap it, then “Request to Join”: I let you in at once.', buttons: [[{ text: '🚀 Join the group', url, style: 'primary' }]] }),
  ended: (p) => ({ banner: 's-pcheck', text: '<b>That link has ended</b>\n10 minutes passed. Take the check again for a new one.', buttons: [[b('🔄 New check', `gq:${p.id}:new`, 'primary')]] }),
  used: (p) => ({ banner: 's-inside', text: `<b>You’re in.</b>\n${esc(p.grTitle)} is in your chat list now. Say hello.\n${NEVER_FIRST}`, buttons: [] }),
  held: (p) => ({ banner: 's-pcheck', text: `<b>Almost there.</b>\nAn admin of ${esc(p.grTitle)} looks at your request. Nobody will message you about it.`, buttons: [] }),
  inside: (p) => ({ banner: 's-inside', text: `<b>Welcome to ${esc(p.grTitle)}</b>\nShow us what you are making, or what is in your way. The people who build the swaps, payments and RPC are here.\n${NEVER_FIRST}`, buttons: [[b('📜 Rules', 'gq:rules'), { text: '🛟 Help', url: `${BOT_URL}?start=gl-h` }]] }),
}
const done = (what, title) => `✅ ${what}: <b>${esc(title)}</b>`
const rows = (list, k) => list.slice(0, 6).map((c, i) => [b(c.ok ? `${k === 'c' ? '📢' : '🏠'} ${short(c.title)}` : `⚠️ ${short(c.title, 12)}: a right is off`, `gp:${k}:${c.id}`, c.ok && !list.slice(0, i).some((x) => x.ok) ? 'primary' : undefined)])

export function createPortals({ file, token, fetchImpl = fetch, now = Date.now, log = (m) => console.log(m), api: given = null, isTeamGroup = async () => false, wait }) {
  const raw = given ?? new TelegramApi({ token, mode: () => 'live', fetchImpl })
  const opts = { tries: 2, capMs: 8_000, log, ...(wait ? { wait } : {}) }
  const api = { call: (m, p) => withRetry(() => raw.call(m, p), opts), upload: (m, ...r) => withRetry(() => raw.upload(m, ...r), opts), read: (m, p) => raw.read(m, p) }
  const turn = serial()
  const taps = new Map()
  let db = null
  let stamp = null
  let cards = null
  const mark = () => {
    try {
      const s = fs.statSync(file)
      return `${s.mtimeMs}:${s.size}:${s.ino}`
    } catch {
      return 'none'
    }
  }
  function open() {
    const m = mark()
    if (db && m === stamp) return
    // a file that is there and cannot be read throws: the portal stops and nothing is written over it
    const j = m === 'none' ? {} : JSON.parse(fs.readFileSync(file, 'utf8'))
    db = { v: 1, chats: {}, portals: {}, wizards: {}, people: {}, files: {}, ...j }
    stamp = m
    cards = createCards({ api, file: groupFiles(ASSETS, path).banner, have: db.files, log: (t) => log(`portal: ${t}`) })
  }
  function save() {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const tmp = `${file}.${process.pid}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(db), { mode: 0o600 })
    fs.renameSync(tmp, file)
    stamp = mark()
  }
  const job = (fn) => turn(async () => {
    open()
    const was = JSON.stringify(db)
    try {
      return await fn()
    } finally {
      if (JSON.stringify(db) !== was) save()
    }
  })
  const why = (e) => String(e?.description || 'Telegram did not answer').slice(0, 120)
  const allow = (key, n, ms) => {
    const a = (taps.get(key) ?? []).filter((t) => now() - t < ms)
    if (a.length >= n) return false
    taps.set(key, [...a, now()])
    if (taps.size > 5_000) taps.delete(taps.keys().next().value)
    return true
  }

  /* ---- what Telegram says, asked every time ---- */
  /** true | false | null (no answer: then nothing goes on) */
  async function mayRun(uid, chatId, right = null) {
    const m = await api.read('getChatMember', { chat_id: chatId, user_id: uid })
    if (!m.ok) return m.net || m.retryAfter ? null : false
    return m.result?.status === 'creator' || (m.result?.status === 'administrator' && (!right || m.result[right] === true))
  }
  let me = null
  /** this bot's right in a chat: true | false (off) | 'out' (no admin there) | null */
  async function botHas(chatId, right) {
    if (!me) {
      const r = await api.read('getMe')
      if (!r.ok) return null
      me = r.result.id
    }
    const m = await api.read('getChatMember', { chat_id: chatId, user_id: me })
    if (!m.ok) return m.net || m.retryAfter ? null : 'out'
    if (m.result?.status !== 'administrator') return 'out'
    return m.result[right] === true
  }
  const ours = (uid) => mayRun(uid, `@${CHAT}`)
  const fits = (c, kind) => (kind === 'ch' ? c.type === 'channel' && Boolean(c.username) : c.type !== 'channel' && !c.username)
  /** the channels or groups that this person and the bot both run */
  async function mine(uid, kind) {
    const out = []
    // our news channel had this bot as an admin before portals were there, so Telegram never told us about it
    const news = NEWS_URL.split('/').pop()
    if (kind === 'ch' && !Object.values(db.chats).some((c) => c.username === news)) {
      const r = await api.read('getChat', { chat_id: `@${news}` })
      if (r.ok && r.result?.id) db.chats[r.result.id] = { type: r.result.type, title: String(r.result.title ?? '').slice(0, 80), username: r.result.username ?? null }
    }
    for (const [id, c] of Object.entries(db.chats)) {
      if (out.length >= 6) break
      if (!fits(c, kind) || (await mayRun(uid, id, NEED[kind][0])) !== true) continue
      const has = await botHas(id, NEED[kind][0])
      if (has === 'out' || has === null) continue
      out.push({ id, title: c.title, ok: has })
    }
    return out
  }
  /** a chat as it is now -> { title, name, about } or null */
  async function fresh(id, kind) {
    const r = await api.read('getChat', { chat_id: id })
    if (!r.ok) return null
    const c = { type: r.result.type, title: String(r.result.title ?? '').slice(0, 80), username: r.result.username ?? null }
    db.chats[id] = c
    return fits(c, kind) ? { title: c.title, name: c.username, about: String(r.result.description ?? '').slice(0, 300) } : null
  }

  /* ---- the admin's one message ---- */
  async function show(uid, c, mid = null) {
    const w = (db.wizards[uid] ??= {})
    w.at = now()
    if (mid) {
      try {
        await cards.editCard('editMessageMedia', { chat_id: uid, message_id: mid }, c)
        w.mid = mid
        return
      } catch (e) {
        if (/not modified/i.test(e.description ?? '')) return
      }
    }
    const m = await cards.sendCard({ chat_id: uid }, c)
    if (m?.message_id) w.mid = m.message_id
  }
  const openOnes = async (uid) => {
    const out = []
    for (const p of Object.values(db.portals)) if (p.open && out.length < 5 && (await mayRun(uid, p.gr)) === true) out.push(p)
    return out
  }
  /** step by step; every step asks Telegram again who this person is */
  async function admin(uid, what, arg, mid, answer) {
    const w = (db.wizards[uid] ??= { at: now() })
    const we = await ours(uid)
    if (we === null) return answer('Telegram did not answer. Try again in a moment.')
    if (!we) {
      delete db.wizards[uid]
      return answer('This is for the admins of the Gully Labs chat.')
    }
    const go = async (c) => {
      await answer()
      await show(uid, c, mid)
    }
    if (what === 's') {
      Object.assign(w, { step: 's', ch: null, gr: null })
      return go(Words.start(await openOnes(uid)))
    }
    if (what === 'x') {
      Object.assign(w, { step: 's', ch: null, gr: null })
      return go(Words.none('<b>Cancelled. Nothing was published.</b>\nYour channel and group stay as they are.'))
    }
    if (what === 'ch') {
      Object.assign(w, { step: 'ch', ch: null, gr: null })
      return go(Words.ch(await mine(uid, 'ch')))
    }
    if (what === 'v' || what === 'close') {
      const p = db.portals[arg]
      if (!p?.open) return go(Words.none())
      const may = await mayRun(uid, p.gr)
      if (may !== true) return answer(may === null ? 'Telegram did not answer. Try again in a moment.' : 'Only an admin of that group can do this.')
      if (what === 'v') return go(Words.live(p))
      p.open = false
      p.closedAt = now()
      // the post stays, without its button; when Telegram refuses that, the door is shut all the same
      await cards.editCard('editMessageMedia', { chat_id: p.ch, message_id: p.mid }, Words.shut(p)).catch((e) => log(`portal: the post was not changed (${why(e)})`))
      return go(Words.none('<b>The portal is closed.</b>\nThe post in your channel says so. Nobody gets a new link.'))
    }
    const kind = what === 'c' ? 'ch' : what === 'g' ? 'gr' : null
    if (kind) {
      if (kind === 'gr' && !w.ch) return admin(uid, 'ch', null, mid, answer)
      if (!/^-\d{5,20}$/.test(arg) || !db.chats[arg]) return admin(uid, kind, null, mid, answer)
      const may = await mayRun(uid, arg, NEED[kind][0])
      if (may === null) return answer('Telegram did not answer. Try again in a moment.')
      if (!may) return answer('Only an admin of it can choose it.')
      const c = await fresh(arg, kind)
      if (!c) return answer(kind === 'ch' ? 'The channel must be public: give it a name in its settings.' : 'The group must be private.')
      if (kind === 'gr' && (String(arg) === String(w.ch) || (await isTeamGroup(Number(arg))))) return answer('The team’s group has its own way in. Choose another one.')
      const has = await botHas(arg, NEED[kind][0])
      if (has === null) return answer('Telegram did not answer. Try again in a moment.')
      if (has !== true) return go(Words.miss(kind, c.title, arg, kind === 'gr' ? `${done('Channel', db.chats[w.ch]?.title)}\n\n` : ''))
      w[kind] = arg
      return admin(uid, kind === 'ch' ? 'gr' : 'look', null, mid, answer)
    }
    if (what === 'gr') {
      if (!w.ch) return admin(uid, 'ch', null, mid, answer)
      Object.assign(w, { step: 'gr', gr: null })
      return go(Words.gr({ ch: db.chats[w.ch]?.title }, await mine(uid, 'gr')))
    }
    if (what === 'look' || what === 'pub') {
      if (what === 'pub' && w.step === 'live') return answer('It is published already.')
      // Publish counts only on the step that shows the post: an old button or a second tap publishes nothing
      if (!w.ch || !w.gr || (what === 'pub' && w.step !== 'look')) return admin(uid, w.ch ? 'gr' : 'ch', null, mid, answer)
      for (const k of ['ch', 'gr']) {
        const [a, z] = [await mayRun(uid, w[k], NEED[k][0]), await botHas(w[k], NEED[k][0])]
        if (a === null || z === null) return answer('Telegram did not answer. Try again in a moment.')
        if (a !== true || z !== true) return z !== true && a === true ? go(Words.miss(k, db.chats[w[k]]?.title, w[k])) : answer('You are no admin there any more.')
      }
      const [ch, gr] = [await fresh(w.ch, 'ch'), await fresh(w.gr, 'gr')]
      if (!ch || !gr) return answer(!ch ? 'The channel must be public.' : 'The group must be private.')
      const p = { id: null, ch: w.ch, gr: w.gr, chTitle: ch.title, chName: ch.name, grTitle: gr.title, about: gr.about, by: uid }
      if (what === 'look') {
        w.step = 'look'
        return go(Words.look(p))
      }
      const same = Object.values(db.portals).find((x) => x.open && x.ch === p.ch && x.gr === p.gr)
      w.step = 'live'
      if (same) return go(Words.live(same))
      Object.assign(p, { id: [...crypto.randomBytes(10)].map((x) => (x % 36).toString(36)).join(''), open: true, at: now(), in: 0 })
      db.portals[p.id] = p
      save() // the button of the post works from the moment it is there
      try {
        p.mid = (await cards.sendCard({ chat_id: p.ch }, Words.published(p))).message_id
      } catch (e) {
        delete db.portals[p.id]
        w.step = 'look'
        return answer(e.description ? `Telegram did not take the post: ${why(e)}` : 'Telegram did not answer. Look at the channel first, then try again.')
      }
      return go(Words.live(p))
    }
    return answer()
  }

  /* ---- the person at the door ---- */
  const key = (p, uid) => `${p.id}:${uid}`
  const pick = () => TAP[crypto.randomInt(TAP.length)]
  const shuffled = () => TAP.map((e) => [crypto.randomInt(1e6), e]).sort((x, y) => x[0] - y[0]).map(([, e]) => e)
  const say = (uid, text) => api.call('sendMessage', { chat_id: uid, text, parse_mode: 'HTML' }).catch(() => null)
  const minutes = (ms) => Math.max(1, Math.ceil(ms / 60_000))
  async function put(uid, e, c, mid = null) {
    if (mid) {
      try {
        await cards.editCard('editMessageMedia', { chat_id: uid, message_id: mid }, c)
        e.mid = mid
        return
      } catch {
        /* gone or too old: a new one */
      }
    }
    const m = await cards.sendCard({ chat_id: uid }, c)
    if (m?.message_id) e.mid = m.message_id
  }
  /** -> the reason this person gets no check now, or null */
  async function stop(p, user, e) {
    if (!p?.open) return 'This door is closed right now.'
    if (e.wait > now()) return `Three times not it. Try again in ${minutes(e.wait - now())} minutes.`
    e.links = (e.links ?? []).filter((t) => now() - t < DAY)
    if (e.links.length >= LINKS_A_DAY) return 'You had three links today. Try again tomorrow.'
    if (joinSignals(user, '').includes('lookalike')) return 'This account cannot join.'
    const m = await api.read('getChatMember', { chat_id: p.gr, user_id: user.id })
    if (m.ok && m.result?.status === 'kicked') return 'This account cannot join.'
    if (m.ok && (['member', 'administrator', 'creator'].includes(m.result?.status) || (m.result?.status === 'restricted' && m.result.is_member))) return `You are in ${esc(p.grTitle)} already.`
    return null
  }
  async function check(p, user, { mid = null, again = false, tell }) {
    const e = p ? (db.people[key(p, user.id)] ??= {}) : {}
    e.at = now()
    const no = (await stop(p, user, e)) ?? (allow(`c${user.id}`, CHECKS_AN_HOUR, HOUR) ? null : 'Too many checks. Try again in an hour.')
    if (no) return tell(no)
    await tell()
    e.ask = pick()
    await put(user.id, e, Words.check(p, e.ask, shuffled(), again), mid)
  }
  async function tapped(q, id, what) {
    const answer = (text) => api.call('answerCallbackQuery', { callback_query_id: q.id, ...(text ? { text: text.replace(/&(amp|lt|gt);/g, (_, x) => ({ amp: '&', lt: '<', gt: '>' })[x]).slice(0, 200), show_alert: true } : {}) }).catch(() => undefined)
    if (id === 'rules') return answer(RULES)
    const p = db.portals[id]
    const mid = q.message?.message_id
    const e = p ? db.people[key(p, q.from.id)] : null
    if (what === 'new' || !e?.ask || e.mid !== mid) return check(p, q.from, { mid, tell: answer })
    if (!allow(`t${q.from.id}`, 30, HOUR)) return answer('Too many taps. Try again in an hour.')
    const no = await stop(p, q.from, e)
    if (no) return answer(no)
    if (TAP[Number(what)] !== e.ask) {
      e.tries = (e.tries ?? 0) + 1
      if (e.tries >= 3) {
        Object.assign(e, { tries: 0, wait: now() + WAIT_MS })
        delete e.ask
        return answer('Three times not it. Try again in 10 minutes.')
      }
      e.ask = pick()
      await answer()
      return put(q.from.id, e, Words.check(p, e.ask, shuffled(), true), mid)
    }
    let url
    try {
      url = (await api.call('createChatInviteLink', { chat_id: p.gr, name: 'Portal', creates_join_request: true, expire_date: Math.floor((now() + LINK_MS) / 1000) }))?.invite_link
    } catch (x) {
      log(`portal: no link could be made (${why(x)})`)
    }
    if (!url) {
      if (!p.told || now() - p.told > DAY) {
        p.told = now()
        await say(p.by, `<b>${esc(p.grTitle)}: your portal cannot make links</b>\nOpen the group, tap its name, Edit, Administrators, ${BOT}. Switch on <b>${NEED.gr[1]}</b>. People can try again right after.`)
      }
      return answer('The door is stuck. The admins know. Try again later.')
    }
    delete e.ask
    Object.assign(e, { tries: 0, passes: [...(e.passes ?? []), { h: sha(url), ends: now() + LINK_MS }], links: [...(e.links ?? []), now()] })
    await answer()
    await put(q.from.id, e, Words.link(p, url), mid)
  }
  /** a request to join with one of our links -> true. Any other request is not ours */
  async function request(r) {
    const url = r.invite_link?.invite_link
    if (!url) return false
    const h = sha(url)
    const hit = Object.entries(db.people).find(([, e]) => e.passes?.some((x) => x.h === h))
    if (!hit) return false
    const [k, e] = hit
    const { ends } = e.passes.find((x) => x.h === h)
    const [id, uid] = k.split(':')
    const p = db.portals[id]
    if (!p || String(r.chat?.id) !== String(p.gr)) return false
    const to = { chat_id: p.gr, user_id: r.from.id }
    if (String(r.from.id) !== uid || !p.open || now() > ends) {
      await api.call('declineChatJoinRequest', to).catch((x) => log(`portal: a request was not declined (${why(x)})`))
      log(`portal: a request was declined: ${String(r.from.id) !== uid ? 'the link was made for somebody else' : 'the link has ended'}`)
      return true
    }
    const odd = joinSignals(r.from, r.bio)
    if (odd.length) {
      await api.call('revokeChatInviteLink', { chat_id: p.gr, invite_link: url }).catch(() => undefined)
      delete e.passes
      await put(r.from.id, e, Words.held(p), e.mid).catch(() => undefined)
      await say(p.by, `<b>${esc(p.grTitle)}: one request waits for you</b>\nReason: ${odd.includes('new-account') ? 'a very new account' : 'the name or bio looks odd'}. Open the group, tap its name, Member Requests.`)
      return true
    }
    try {
      await api.call('approveChatJoinRequest', to)
    } catch (x) {
      log(`portal: a request was not approved (${why(x)})`)
      return true
    }
    await api.call('revokeChatInviteLink', { chat_id: p.gr, invite_link: url }).catch(() => undefined)
    delete e.passes
    p.in = (p.in ?? 0) + 1
    await put(r.from.id, e, Words.used(p), e.mid).catch(() => undefined)
    return true
  }
  /** one welcome at a time in the group, away after an hour */
  async function welcome(p) {
    if (p.helloAt && now() - p.helloAt < HELLO_GAP_MS) return
    const old = p.hello
    p.helloAt = now()
    const m = await cards.sendCard({ chat_id: p.gr, disable_notification: true }, Words.inside(p)).catch((e) => log(`portal: the welcome was not sent (${why(e)})`))
    if (!m?.message_id) return
    p.hello = m.message_id
    if (old) await api.call('deleteMessage', { chat_id: p.gr, message_id: old }).catch(() => undefined)
  }

  /* ---- the bot was made an admin somewhere, or lost it ---- */
  async function placed(u) {
    const c = u.chat
    const is = u.new_chat_member?.status
    if (!c || c.type === 'private' || String(c.username ?? '').toLowerCase() === CHAT.toLowerCase()) return
    if (is !== 'administrator') return void delete db.chats[c.id]
    // only what one of our own admins adds is remembered; the bot is in many groups that have nothing to do with this
    if (!db.chats[c.id] && (await ours(u.from?.id)) !== true) return
    db.chats[c.id] = { type: c.type, title: String(c.title ?? '').slice(0, 80), username: c.username ?? null }
    for (const k of Object.keys(db.chats).slice(0, Math.max(0, Object.keys(db.chats).length - MAX_CHATS))) delete db.chats[k]
    const w = db.wizards[u.from?.id]
    if (w?.mid && ['ch', 'gr'].includes(w.step) && now() - w.at < HOUR) await admin(u.from.id, w.step, null, w.mid, async () => undefined)
  }
  /** a group that became a supergroup has a new id */
  function moved(from, to) {
    if (!db.chats[from]) return
    db.chats[to] = { ...db.chats[from], type: 'supergroup' }
    delete db.chats[from]
    for (const p of Object.values(db.portals)) if (String(p.gr) === String(from)) p.gr = String(to)
    for (const w of Object.values(db.wizards)) if (String(w.gr) === String(from)) w.gr = String(to)
  }

  const quiet = (e) => log(`portal: ${e.description ?? (e instanceof SyntaxError ? 'its records could not be read' : (e.code ?? e.name ?? 'error'))}`)
  /** -> true when the update was the portal's: then nothing else of the bot sees it */
  async function handle(u) {
    const m = u?.message
    const q = u?.callback_query
    const priv = (m ?? q?.message)?.chat?.type === 'private'
    if (priv && m && typeof m.text === 'string' && m.from && !m.from.is_bot) {
      const id = START_CMD.exec(m.text)?.[1]?.toLowerCase()
      if (id) return job(() => check(db.portals[id], m.from, { tell: (t) => (t ? say(m.from.id, t) : null) })).then(() => true, (e) => (quiet(e), true))
      const c = COMMAND.exec(m.text)
      if (!c || (c[1] && c[1].toLowerCase() !== BOT.toLowerCase())) return false
      return job(async () => {
        if (!allow(`a${m.from.id}`, 20, HOUR)) return
        await admin(m.from.id, 's', null, null, (t) => (t ? say(m.from.id, t) : null))
      }).then(() => true, (e) => (quiet(e), true))
    }
    if (q) {
      const d = String(q.data ?? '')
      const w = priv ? /^gp:(s|x|ch|gr|pub|(?:c|g|v|close):([\w-]{1,24}))$/.exec(d) : null
      const p = priv ? /^gq:([a-z0-9]{10}):(\d|new)$/.exec(d) : null
      if (!w && !p && d !== 'gq:rules') return false
      const answer = (text) => api.call('answerCallbackQuery', { callback_query_id: q.id, ...(text ? { text: text.slice(0, 200), show_alert: true } : {}) }).catch(() => undefined)
      return job(async () => {
        if (!w) return tapped(q, p?.[1] ?? 'rules', p?.[2])
        if (!allow(`w${q.from.id}`, 120, HOUR)) return answer('Too many taps. Try again in an hour.')
        return admin(q.from.id, w[1].split(':')[0], w[2] ?? null, q.message.message_id, answer)
      }).then(() => true, (e) => (quiet(e), true))
    }
    if (u?.chat_join_request) return job(() => request(u.chat_join_request)).catch((e) => (quiet(e), false))
    // these are read here too; the rest of the bot sees them as before
    if (u?.my_chat_member) await job(() => placed(u.my_chat_member)).catch(quiet)
    else if (u?.chat_member || m?.migrate_to_chat_id) {
      await job(async () => {
        if (m?.migrate_to_chat_id) return moved(m.chat.id, m.migrate_to_chat_id)
        const c = u.chat_member
        const p = Object.values(db.portals).find((x) => x.open && String(x.gr) === String(c.chat?.id))
        if (p && ['left', 'kicked'].includes(c.old_chat_member?.status) && c.new_chat_member?.status === 'member' && !c.new_chat_member.user?.is_bot) await welcome(p)
      }).catch(quiet)
    }
    return false
  }

  /** every half minute: a link that has ended says so, the welcome goes after an hour, old rows go */
  const tick = () => job(async () => {
    const t = now()
    for (const [k, e] of Object.entries(db.people)) {
      const [id, uid] = k.split(':')
      // kept an hour longer than the link lives: a request that Telegram delivers late is still declined, not left open
      if (e.passes?.length && t > e.passes.at(-1).ends && !e.passes.at(-1).said) {
        e.passes.at(-1).said = 1
        const p = db.portals[id]
        if (p && e.mid && !e.ask) await cards.editCard('editMessageMedia', { chat_id: Number(uid), message_id: e.mid }, Words.ended(p)).catch(() => undefined)
      }
      if (e.passes && t > e.passes.at(-1).ends + HOUR) delete e.passes
      if (t - (e.at ?? 0) > DAY && !(e.links ?? []).some((x) => t - x < DAY)) delete db.people[k]
    }
    for (const p of Object.values(db.portals)) {
      if (p.hello && t - p.helloAt > HELLO_TTL_MS) {
        await api.call('deleteMessage', { chat_id: p.gr, message_id: p.hello }).catch(() => undefined)
        delete p.hello
      }
      if (!p.open && t - (p.closedAt ?? 0) > 30 * DAY) delete db.portals[p.id]
    }
    for (const [uid, w] of Object.entries(db.wizards)) if (t - w.at > DAY) delete db.wizards[uid]
  }).catch(quiet)
  return { handle, tick }
}

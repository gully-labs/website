// The door to a private group (owner 2026-12-29): one post in a public channel -> the one-tap check in private -> a link for that one
// person, ten minutes -> in. Made by one message that changes in place: /newportal, channel, group, look at the real post, Publish.
//
// Who may make one: only an admin of our own chat (t.me/GullyLabsChat) who is also an admin of that channel and of that group. All three
//   are asked of Telegram at every step, never remembered. Our own groups first; never the public chat or the team's group.
// The link: made for one person, it asks to join (creates_join_request) instead of letting in, ends after ten minutes, and this bot
//   lets in only the person it was made for. Passed on, it opens nothing. It is taken back once used. Kept here: only its sha256. The
//   link itself is in the person's own message, never on disk and never in a log.
// The check: two pictures, one after the other, each out of nine. Blind taps pass about one round in thirty; a miss costs ten seconds.
// Limits per person: 3 wrong taps = 10 minutes' wait, then an hour, then a day; 6 openings in 10 minutes; 3 links a day. A name that looks like our team gets no link. A
//   doubtful account (very new) is not let in by itself: its request waits in the group for an admin.
// One person's messages wait only for that person's own (a line each, five deep); letting somebody in has a line of its own.
// Kept per person: Telegram id, times, counts; dropped a day after the last step. No names, no messages.
// One post per portal: a second one goes out only when an admin has looked and says the first is not there. A row whose post may be out is
//   never dropped, so the button of that post works, and it can always be closed.
// A group that becomes the team's: at the first yes of the team portal nobody more gets in, at the second (half a minute later) the door is
//   shut for good, the post says so and the admin who made it is told. Was that wrong: /newportal, the group with the lock, Ask again.
// State: DATA_DIR/chat-portals.json, saved after every step and read again when the other container of a deploy wrote it.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { BOT, BOT_URL } from './lib/chat-guard-names.mjs'
import { NEVER_FIRST, NEWS_URL, TAP } from './lib/tg-chat-cards.mjs'
import { joinSignals } from './lib/tg-chat-guard.mjs'
import { groupFiles } from './lib/tg-group.mjs'
import { createCards, noAnswer } from './lib/tg-video-card.mjs'
import { TelegramApi, withRetry } from './lib/tg.mjs'
import { CHAT } from './own.mjs'

export const LINK_MS = 600_000
/** after three wrong taps: the first, the second and every further time in a day */
export const WAITS_MS = [600_000, 3600_000, 86_400_000]
export const PAUSE_MS = 10_000
export const PICK = [...TAP, '🎁', '⚓', '🔔']
const DEEP = 5
/** rows of the limits in memory; what is over goes every half minute, so other accounts do not push out a limit that still counts */
const MAX_LIMITS = 200_000
const TEAM_AGAIN_MS = 60_000
/** two answers this far apart are two answers; one alone is remembered for nothing but "not now" */
export const TWICE_MS = 20_000
/** after any yes of the team portal nobody gets in for this long, whatever it says in between */
export const YES_HOLDS_MS = 600_000
/** the team portal is silent: the last no holds this long, then nobody gets in until it answers again */
export const TEAM_SILENT_MS = 1800_000
/** longer than one post can take with every retry: until then another container of a deploy may still be sending it */
export const SENDING_MS = 240_000
/** a gateway in front of Telegram answered, not Telegram: nobody knows whether it was done */
const NO_ANSWER = /bad gateway|gateway time|internal server error|service unavailable/i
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
const SIGNS = new Intl.Segmenter('en', { granularity: 'grapheme' })
const signs = (s) => [...SIGNS.segment(String(s ?? ''))].map((x) => x.segment)
/** at most n UTF-16 units, never through the middle of an emoji */
export function cut(s, n) {
  let out = ''
  for (const x of signs(s)) {
    if (out.length + x.length > n) break
    out += x
  }
  return out
}
const short = (s, n = 26) => (signs(s).length > n ? `${signs(s).slice(0, n - 1).join('')}…` : String(s))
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
  barred: (title, id) => ({ banner: 's-setup', text: `<b>${esc(title)} belongs to the team</b>\nThe team portal says so, and the team’s group has its own way in.\n\nIs that wrong? Ask the team portal again.`, buttons: [[b('🔄 Ask again', `gp:free:${id}`, 'primary')], NO('gr')] }),
  post: (p) => `<b>${esc(p.grTitle)}</b>\n${esc(p.about || 'A private group for people who build with us. Ask the team, show your work.')}\n\nTwo taps, then your own link.`,
  look: (p) => ({ banner: 's-post', text: `<b>3 of 3. This is your post.</b>\n<blockquote>${Words.post(p)}</blockquote>\n${done('Channel', p.chTitle)}\n${done('Group', p.grTitle)}`, buttons: [[b('🚀 Publish', 'gp:pub', 'primary')], NO('gr')] }),
  published: (p) => ({ banner: 's-post', text: Words.post(p), buttons: [[{ text: '🔗 Get my link', url: `${BOT_URL}?start=gp-${p.id}`, style: 'primary' }]] }),
  live: (p) => ({ banner: 's-live', text: `<b>Your portal is live.</b>\nShare the channel. Everyone who passes the check gets their own link.\n\n${done('Channel', p.chTitle)}\n${done('Group', p.grTitle)}\n✅ Post published`, buttons: [[{ text: '🔗 Open your portal', url: `https://t.me/${p.chName}${p.mid ? `/${p.mid}` : ''}`, style: 'primary' }], [b('⏸ Close the portal', `gp:close:${p.id}`)]] }),
  unsure: (p) => ({ banner: 's-post', text: `<b>Is the post in the channel?</b>\nTelegram did not say whether it went out. Open ${esc(p.chTitle)} and look, then tap one.\n\nIf it is there, its button works.`, buttons: [[{ text: '📢 Open the channel', url: `https://t.me/${p.chName}`, style: 'primary' }], [b('✅ It is there', `gp:there:${p.id}`), b('🚀 Not there, publish', `gp:again:${p.id}-${p.sends ?? 0}`)], [b('⏸ Close the portal', `gp:close:${p.id}`)]] }),
  none: (text = '<b>Nothing is open now.</b>\nYour channel and group stay as they are. Start again when you like.') => ({ banner: 's-setup', text, buttons: [[b('📢 Choose the channel', 'gp:ch', 'primary')]] }),
  shut: (p) => ({ banner: 's-post', text: `<b>${esc(p.grTitle)}</b>\nThis door is closed right now.`, buttons: [] }),
  check: (p, ask, options, { again = false, second = false } = {}) => ({ banner: 's-pcheck', text: `<b>Three steps to ${esc(p.grTitle)}</b>\n${again ? 'That was not it. Wait 10 seconds, then try again.' : second ? 'Right. One more.' : 'Show you are a person with two taps, get your own link, join.'}\n\nTap the ${ask} below.\n\nNo wallet, no login code, no download. If something asks for one, it is not us.`, buttons: [0, 3, 6].map((i) => options.slice(i, i + 3).map((e) => b(e, `gq:${p.id}:${PICK.indexOf(e)}`))) }),
  link: (p, url) => ({ banner: 's-plink', text: '<b>You passed. Come in.</b>\nThis link is yours. It works once, for you alone, and ends in 10 minutes. Tap it, then “Request to Join”. Most people are in at once. A very new account waits for an admin.', buttons: [[{ text: '🚀 Join the group', url, style: 'primary' }]] }),
  ended: (p) => ({ banner: 's-pcheck', text: '<b>That link has ended</b>\n10 minutes passed. Take the check again for a new one.', buttons: [[b('🔄 New check', `gq:${p.id}:new`, 'primary')]] }),
  used: (p) => ({ banner: 's-inside', text: `<b>You’re in.</b>\n${esc(p.grTitle)} is in your chat list now. Say hello.\n${NEVER_FIRST}`, buttons: [] }),
  held: (p) => ({ banner: 's-pcheck', text: `<b>Almost there.</b>\nAn admin of ${esc(p.grTitle)} looks at your request. Nobody will message you about it.`, buttons: [] }),
  inside: (p) => ({ banner: 's-inside', text: `<b>Welcome to ${esc(p.grTitle)}</b>\nShow us what you are making, or what is in your way. The people who build the swaps, payments and RPC are here.\n${NEVER_FIRST}`, buttons: [[b('📜 Rules', 'gq:rules'), { text: '🛟 Help', url: `${BOT_URL}?start=gl-h` }]] }),
}
const NO_TEAM = 'I could not check that this is not the team’s own group, so no for now. Try again in a minute.'
const SENDING = 'It is being published right now. Look again in a few minutes.'
const TEAMS_NOW = (p) => `<b>${esc(p.grTitle)}: the portal is closed</b>\nThis group belongs to the team now and has its own way in.\nIs that wrong? Send /newportal, choose the group and tap Ask again.`
const done = (what, title) => `✅ ${what}: <b>${esc(title)}</b>`
const rows = (list, k) => list.slice(0, 6).map((c, i) => [b(c.team ? `🔒 ${short(c.title)}` : c.ok ? `${k === 'c' ? '📢' : '🏠'} ${short(c.title)}` : `⚠️ ${short(c.title, 12)}: a right is off`, `gp:${k}:${c.id}`, c.ok && !c.team && !list.slice(0, i).some((x) => x.ok) ? 'primary' : undefined)])

export function createPortals({ file, token, fetchImpl = fetch, now = Date.now, log = (m) => console.log(m), api: given = null, isTeamGroup = async () => null, wait }) {
  const raw = given ?? new TelegramApi({ token, mode: () => 'live', fetchImpl })
  const opts = { tries: 2, capMs: 8_000, log, ...(wait ? { wait } : {}) }
  const clear = (e) => {
    if (NO_ANSWER.test(e.description ?? '') || (e.description && noAnswer(e))) e.description = ''
    throw e
  }
  const api = { call: (m, p) => withRetry(() => raw.call(m, p), opts).catch(clear), upload: (m, ...r) => withRetry(() => raw.upload(m, ...r), opts).catch(clear), read: (m, p) => raw.read(m, p) }
  const taps = new Map()
  const lines = new Map()
  const going = new Set()
  /** portals whose post is being sent by this process; a row of another process is known by its `run` */
  const posting = new Set()
  const RUN = crypto.randomBytes(6).toString('hex')
  const sending = (p) => posting.has(p.id) || (!p.mid && !p.there && p.run !== RUN && now() - p.at < SENDING_MS)
  let running = 0
  let saved = null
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
    // never under the feet of somebody else's step that is still going on
    if (db && running > 0) return
    const m = mark()
    if (db && m === stamp) return
    // a file that is there and cannot be read throws: the portal stops and nothing is written over it
    const j = m === 'none' ? {} : JSON.parse(fs.readFileSync(file, 'utf8'))
    db = { v: 1, chats: {}, portals: {}, wizards: {}, people: {}, files: {}, team: [], maybe: {}, ...j }
    // #354 kept only the time of the first yes; anything else that is no yes is dropped
    db.maybe = Object.fromEntries(Object.entries(db.maybe ?? {}).map(([k, v]) => [k, typeof v === 'number' ? { row: v, last: v } : v]).filter(([, v]) => typeof v?.last === 'number'))
    stamp = m
    saved = JSON.stringify(db)
    cards = createCards({ api, file: groupFiles(ASSETS, path).banner, have: db.files, log: (t) => log(`portal: ${t}`) })
  }
  function save() {
    const text = JSON.stringify(db)
    if (text === saved) return
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const tmp = `${file}.${process.pid}.tmp`
    fs.writeFileSync(tmp, text, { mode: 0o600 })
    fs.renameSync(tmp, file)
    stamp = mark()
    saved = text
  }
  /** one line for each person (and one for each group and for letting people in): a slow answer for one never holds up another.
   *  More than `deep` waiting in one line: dropped, null */
  function job(line, fn, deep = Infinity) {
    const l = lines.get(line) ?? { n: 0, tail: Promise.resolve() }
    if (l.n >= deep) return Promise.resolve(null)
    l.n += 1
    lines.set(line, l)
    const run = l.tail.then(async () => {
      open()
      running += 1
      try {
        return await fn()
      } finally {
        running -= 1
        save()
      }
    })
    l.tail = run.catch(() => undefined).then(() => {
      l.n -= 1
      if (!l.n) lines.delete(line)
    })
    return run
  }
  const quiet = (e) => log(`portal: ${e.description ?? (e instanceof SyntaxError ? 'its records could not be read' : (e.code ?? e.name ?? 'error'))}`)
  /** Work that Telegram's delivery does not wait for: it opens ten connections to this bot, and the guard of the chat needs them. */
  const later = (line, fn, deep) => {
    const p = job(line, fn, deep).catch(quiet).finally(() => going.delete(p))
    going.add(p)
  }
  const why = (e) => String(e?.description || 'Telegram did not answer').slice(0, 120)
  const allow = (key, n, ms) => {
    const a = (taps.get(key) ?? []).filter((t) => now() - t < ms)
    if (a.length >= n) return false
    taps.set(key, [...a, now()])
    if (taps.size > MAX_LIMITS) taps.delete(taps.keys().next().value)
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
  /** the team's private group: true | false | null (nobody could say, and that is a no). Known after two yes in a row: refused without asking */
  async function isTeam(id) {
    id = String(id)
    if (db.team.includes(id)) return true
    const is = await isTeamGroup(Number(id)).catch(() => null)
    // yes: { row: the first of the yes in a row, last: the newest one }
    if (is === true) {
      const y = (db.maybe[id] = { row: db.maybe[id]?.row ?? now(), last: now() })
      if (now() - y.row >= TWICE_MS && !db.team.includes(id)) {
        db.team.push(id)
        delete db.maybe[id]
      }
      return true
    }
    if (is !== false) return null
    if (!db.maybe[id]) return false
    db.maybe[id].row = null
    if (now() - db.maybe[id].last < YES_HOLDS_MS) return null // yes and no by turns: not sure is a no
    delete db.maybe[id]
    return false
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
      if (r.ok && r.result?.id) db.chats[r.result.id] = { type: r.result.type, title: cut(r.result.title, 80), username: r.result.username ?? null }
    }
    for (const [id, c] of Object.entries(db.chats)) {
      if (out.length >= 6) break
      if (!fits(c, kind) || (await mayRun(uid, id, NEED[kind][0])) !== true) continue
      const has = await botHas(id, NEED[kind][0])
      if (has === 'out' || has === null) continue
      out.push({ id, title: c.title, ok: has, team: kind === 'gr' && db.team.includes(id) })
    }
    return out.sort((x, y) => x.team - y.team)
  }
  /** a chat as it is now -> { title, name, about } or null */
  async function fresh(id, kind) {
    const r = await api.read('getChat', { chat_id: id })
    if (!r.ok) return null
    const c = { type: r.result.type, title: cut(r.result.title, 80), username: r.result.username ?? null }
    db.chats[id] = c
    return fits(c, kind) ? { title: c.title, name: c.username, about: cut(r.result.description, 300) } : null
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
    for (const p of Object.values(db.portals)) if (p.open && !sending(p) && out.length < 5 && (await mayRun(uid, p.gr)) === true) out.push(p)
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
    if (['v', 'close', 'there', 'again'].includes(what)) {
      const [id, n] = String(arg).split('-')
      const p = db.portals[id]
      if (!p?.open) return go(Words.none())
      if (sending(p)) return answer(SENDING)
      const may = await mayRun(uid, p.gr)
      if (may !== true) return answer(may === null ? 'Telegram did not answer. Try again in a moment.' : 'Only an admin of that group can do this.')
      if (what === 'there' && !p.mid) {
        const post = await mayRun(uid, p.ch, NEED.ch[0])
        if (post !== true) return answer(post === null ? 'Telegram did not answer. Try again in a moment.' : 'Only an admin of the channel can say this.')
        p.there = now()
      }
      if (what !== 'close') {
        if (p.mid || p.there) {
          w.step = 'live'
          return go(Words.live(p))
        }
        // the button counts for the try it was shown for: a second tap on it sends nothing
        if (what !== 'again' || Number(n) !== (p.sends ?? 0)) return go(Words.unsure(p))
        Object.assign(w, { step: 'look', ch: String(p.ch), gr: String(p.gr) })
        return admin(uid, 'pub', 'again', mid, answer)
      }
      p.open = false
      p.closedAt = now()
      save() // shut from here on, whatever becomes of the post
      // an admin of the group may always shut its door; the post is the channel's, so only somebody who may post there changes it
      const post = (await mayRun(uid, p.ch, NEED.ch[0])) === true
      const changed = post && p.mid && (await cards.editCard('editMessageMedia', { chat_id: p.ch, message_id: p.mid }, Words.shut(p)).then(() => true, (e) => (log(`portal: the post was not changed (${why(e)})`), false)))
      return go(Words.none(`<b>The portal is closed.</b>\nNobody gets a new link. ${changed ? 'The post in the channel says so.' : !p.mid && !p.there ? `If its post is in ${esc(p.chTitle)}, delete it there.` : `The post in ${esc(p.chTitle)} still shows its button, which opens nothing now. ${post ? 'Delete it there.' : 'An admin of the channel can delete it.'}`}`))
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
      if (kind === 'gr') {
        const team = await isTeam(arg)
        if (db.team.includes(String(arg))) return go(Words.barred(c.title, arg))
        if (team !== false) return answer(team ? 'The team’s group has its own way in. Choose another one.' : NO_TEAM)
      }
      const has = await botHas(arg, NEED[kind][0])
      if (has === null) return answer('Telegram did not answer. Try again in a moment.')
      if (has !== true) return go(Words.miss(kind, c.title, arg, kind === 'gr' ? `${done('Channel', db.chats[w.ch]?.title)}\n\n` : ''))
      w[kind] = arg
      return admin(uid, kind === 'ch' ? 'gr' : 'look', null, mid, answer)
    }
    if (what === 'free') {
      const g = db.team.includes(String(arg)) ? db.chats[arg] : null
      if (!g) return admin(uid, 'gr', null, mid, answer)
      const may = await mayRun(uid, arg, NEED.gr[0])
      if (may !== true) return answer(may === null ? 'Telegram did not answer. Try again in a moment.' : 'Only an admin of it can choose it.')
      const is = await isTeamGroup(Number(arg)).catch(() => null)
      if (is !== false) return answer(is === true ? 'The team portal still says it is the team’s group.' : NO_TEAM)
      db.team = db.team.filter((x) => x !== String(arg))
      return admin(uid, 'g', arg, mid, answer)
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
      const team = await isTeam(w.gr)
      if (team !== false) return answer(team ? 'The team’s group has its own way in. Choose another one.' : NO_TEAM)
      const [ch, gr] = [await fresh(w.ch, 'ch'), await fresh(w.gr, 'gr')]
      if (!ch || !gr) return answer(!ch ? 'The channel must be public.' : 'The group must be private.')
      const p = { id: null, ch: w.ch, gr: w.gr, chTitle: ch.title, chName: ch.name, grTitle: gr.title, about: gr.about, by: uid }
      if (what === 'look') {
        w.step = 'look'
        return go(Words.look(p))
      }
      const same = Object.values(db.portals).find((x) => x.open && x.ch === p.ch && x.gr === p.gr)
      if (same && sending(same)) return answer(SENDING)
      if (same?.mid || same?.there) {
        w.step = 'live'
        return go(Words.live(same))
      }
      // the post of this row may be out (a restart, or no answer from Telegram): a person looks first, nothing is sent twice by itself
      if (same && arg !== 'again') return go(Words.unsure(same))
      Object.assign(p, { id: same?.id ?? [...crypto.randomBytes(10)].map((x) => (x % 36).toString(36)).join(''), open: true, at: now(), in: same?.in ?? 0, teamAt: now(), run: RUN, sends: (same?.sends ?? 0) + 1 })
      db.portals[p.id] = p
      posting.add(p.id)
      try {
        save() // the button of the post works from the moment it is there
        p.mid = (await cards.sendCard({ chat_id: p.ch }, Words.published(p))).message_id
      } catch (e) {
        // only a post that Telegram refused, with none before it, leaves nothing behind
        if (!e.description) return go(Words.unsure(p))
        if (!same) delete db.portals[p.id]
        return answer(`Telegram did not take the post: ${why(e)}`)
      } finally {
        posting.delete(p.id)
      }
      if (!p.open) return go(Words.none(TEAMS_NOW(p)))
      w.step = 'live'
      return go(Words.live(p))
    }
    return answer()
  }

  /* ---- the person at the door ---- */
  const key = (p, uid) => `${p.id}:${uid}`
  const pick = () => PICK[crypto.randomInt(PICK.length)]
  const shuffled = () => PICK.map((e) => [crypto.randomInt(1e6), e]).sort((x, y) => x[0] - y[0]).map(([, e]) => e)
  const say = (uid, text) => api.call('sendMessage', { chat_id: uid, text, parse_mode: 'HTML' }).catch(() => null)
  const span = (ms) => (ms <= 60_000 ? 'a minute' : ms < 5400_000 ? `${Math.ceil(ms / 60_000)} minutes` : `${Math.ceil(ms / HOUR)} hours`)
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
  /** the next picture. When it does not reach the person, the one they see stays the right one */
  async function ask(uid, e, p, step, how, mid) {
    const was = { ask: e.ask, step: e.step }
    Object.assign(e, { ask: pick(), step })
    try {
      await put(uid, e, Words.check(p, e.ask, shuffled(), how), mid)
      return true
    } catch (x) {
      log(`portal: a picture was not delivered (${why(x)})`)
      Object.assign(e, was)
      return false
    }
  }
  /** Is the group still not the team's? Asked every minute. One yes: nobody more gets in for ten minutes; two in a row: shut. No answer: the last no holds for half an hour */
  async function stillFine(p) {
    if (!db.team.includes(String(p.gr)) && !db.maybe[p.gr] && now() - (p.teamAt ?? 0) < TEAM_AGAIN_MS) return true
    const is = await isTeam(p.gr)
    if (is === false) p.teamAt = now()
    if (db.team.includes(String(p.gr)) && p.open) {
      Object.assign(p, { open: false, closedAt: now(), tell: 1 })
      log('portal: shut, its group is the team\'s now')
    }
    return is === false || (is === null && !db.maybe[p.gr] && now() - (p.teamAt ?? 0) < TEAM_SILENT_MS)
  }
  /** shut by us: the post says so, and the admin who made the portal is told. Telegram busy: again half a minute later, for an hour */
  async function shutPost(p) {
    let says = false
    if (p.mid) {
      try {
        await cards.editCard('editMessageMedia', { chat_id: p.ch, message_id: p.mid }, Words.shut(p))
        says = true
      } catch (e) {
        says = /not modified/i.test(e.description ?? '')
        if (!says && (e.retryAfter > 0 || !e.description) && now() - p.closedAt < HOUR) return
        if (!says) log(`portal: the post was not changed (${why(e)})`)
      }
    }
    delete p.tell
    save() // told once, also when the bot stops here
    await say(p.by, `${TEAMS_NOW(p)}\n${says ? 'The post in the channel says so.' : `${p.mid || p.there ? 'Its post is still' : 'If its post is'} in ${esc(p.chTitle)}${p.mid || p.there ? '. Delete' : ', delete'} it there.`}`)
  }
  /** -> the reason this person gets no check now, or null */
  async function stop(p, user, e) {
    if (!p?.open || !(await stillFine(p))) return 'This door is closed right now.'
    if (e.wait > now()) return `Three times not it. Try again in ${span(e.wait - now())}.`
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
    await ask(user.id, e, p, 1, { again }, mid)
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
    if (e.pause > now()) return answer(`Wait ${Math.ceil((e.pause - now()) / 1000)} seconds, then tap.`)
    if (PICK[Number(what)] !== e.ask) {
      e.tries = (e.tries ?? 0) + 1
      if (e.tries >= 3) {
        e.rounds = [...(e.rounds ?? []).filter((t) => now() - t < DAY), now()]
        const wait = WAITS_MS[Math.min(e.rounds.length, WAITS_MS.length) - 1]
        Object.assign(e, { tries: 0, wait: now() + wait })
        delete e.ask
        return answer(`Three times not it. Try again in ${span(wait)}.`)
      }
      e.pause = now() + PAUSE_MS
      return answer((await ask(q.from.id, e, p, 1, { again: true }, mid)) ? undefined : 'That was not it. Wait 10 seconds, then try again.')
    }
    if (e.step !== 2) {
      return answer((await ask(q.from.id, e, p, 2, { second: true }, mid)) ? undefined : 'Right, but Telegram is busy. Tap the same picture again in a minute.')
    }
    const BUSY = 'Telegram is busy. Tap the same picture again in a minute. This cost you no link.'
    let url
    try {
      url = (await api.call('createChatInviteLink', { chat_id: p.gr, name: 'Portal', creates_join_request: true, expire_date: Math.floor((now() + LINK_MS) / 1000) }))?.invite_link
    } catch (x) {
      log(`portal: no link could be made (${why(x)})`)
      if (x.retryAfter > 0 || !x.description) return answer(BUSY)
    }
    if (!url) {
      if (!p.told || now() - p.told > DAY) {
        p.told = now()
        await say(p.by, `<b>${esc(p.grTitle)}: your portal cannot make links</b>\nOpen the group, tap its name, Edit, Administrators, ${BOT}. Switch on <b>${NEED.gr[1]}</b>. People can try again right after.`)
      }
      return answer('The door is stuck. The admins know. Try again later.')
    }
    const pass = { h: sha(url), ends: now() + LINK_MS }
    e.passes = [...(e.passes ?? []), pass]
    save() // the link works from the moment it is there
    try {
      await put(q.from.id, e, Words.link(p, url), mid)
    } catch (x) {
      // it never reached them: taken back, not counted, and the same picture can be tapped again
      log(`portal: the link was not delivered (${why(x)})`)
      e.passes = e.passes.filter((y) => y !== pass)
      await api.call('revokeChatInviteLink', { chat_id: p.gr, invite_link: url }).catch(() => undefined)
      return answer(BUSY)
    }
    delete e.ask
    Object.assign(e, { tries: 0, links: [...(e.links ?? []), now()] })
    await answer()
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
    if (String(r.from.id) !== uid || !p.open || now() > ends || !(await stillFine(p))) {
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
    db.chats[c.id] = { type: c.type, title: cut(c.title, 80), username: c.username ?? null }
    if (c.type !== 'channel') await isTeam(c.id)
    for (const k of Object.keys(db.chats).slice(0, Math.max(0, Object.keys(db.chats).length - MAX_CHATS))) delete db.chats[k]
    const w = db.wizards[u.from?.id]
    if (w?.mid && ['ch', 'gr'].includes(w.step) && now() - w.at < HOUR) await admin(u.from.id, w.step, null, w.mid, async () => undefined)
  }
  /** a group that became a supergroup has a new id */
  function moved(from, to) {
    if (!db.chats[from]) return
    if (db.team.includes(String(from))) db.team.push(String(to))
    db.chats[to] = { ...db.chats[from], type: 'supergroup' }
    delete db.chats[from]
    for (const p of Object.values(db.portals)) if (String(p.gr) === String(from)) p.gr = String(to)
    for (const w of Object.values(db.wizards)) if (String(w.gr) === String(from)) w.gr = String(to)
  }

  /** -> true when the update was the portal's: then nothing else of the bot sees it */
  async function handle(u) {
    const m = u?.message
    const q = u?.callback_query
    const priv = (m ?? q?.message)?.chat?.type === 'private'
    if (priv && m && typeof m.text === 'string' && m.from && !m.from.is_bot) {
      const id = START_CMD.exec(m.text)?.[1]?.toLowerCase()
      if (id) {
        // six in ten minutes, then one word, then silence
        const ok = allow(`s${m.from.id}`, 6, 600_000)
        if (ok || allow(`sw${m.from.id}`, 1, 600_000)) later(`p${m.from.id}`, () => (ok ? check(db.portals[id], m.from, { tell: (t) => (t ? say(m.from.id, t) : null) }) : say(m.from.id, 'Too many tries. Open the post again in 10 minutes.')), DEEP)
        return true
      }
      const c = COMMAND.exec(m.text)
      if (!c || (c[1] && c[1].toLowerCase() !== BOT.toLowerCase())) return false
      if (allow(`a${m.from.id}`, 20, HOUR)) later(`p${m.from.id}`, () => admin(m.from.id, 's', null, null, (t) => (t ? say(m.from.id, t) : null)), DEEP)
      return true
    }
    if (q) {
      const d = String(q.data ?? '')
      const w = priv ? /^gp:(s|x|ch|gr|pub|(?:c|g|v|close|there|again|free):([\w-]{1,24}))$/.exec(d) : null
      const p = priv ? /^gq:([a-z0-9]{10}):(\d|new)$/.exec(d) : null
      if (!w && !p && d !== 'gq:rules') return false
      const answer = (text) => api.call('answerCallbackQuery', { callback_query_id: q.id, ...(text ? { text: text.slice(0, 200), show_alert: true } : {}) }).catch(() => undefined)
      // so many taps in ten minutes are no person: not even an answer
      if (!allow(`q${q.from.id}`, 60, 600_000)) return true
      later(`p${q.from.id}`, () => (w ? admin(q.from.id, w[1].split(':')[0], w[2] ?? null, q.message.message_id, answer) : tapped(q, p?.[1] ?? 'rules', p?.[2])), DEEP)
      return true
    }
    // letting somebody in waits for nobody's taps
    if (u?.chat_join_request) return job(`j${u.chat_join_request.from?.id}`, () => request(u.chat_join_request)).catch((e) => (quiet(e), false))
    // these are read here too; the rest of the bot sees them as before
    if (u?.my_chat_member) later(`p${u.my_chat_member.from?.id}`, () => placed(u.my_chat_member))
    else if (u?.chat_member || m?.migrate_to_chat_id) {
      later(`g${(u.chat_member ?? m).chat?.id}`, async () => {
        if (m?.migrate_to_chat_id) return moved(m.chat.id, m.migrate_to_chat_id)
        const c = u.chat_member
        const p = Object.values(db.portals).find((x) => x.open && String(x.gr) === String(c.chat?.id))
        if (p && ['left', 'kicked'].includes(c.old_chat_member?.status) && c.new_chat_member?.status === 'member' && !c.new_chat_member.user?.is_bot) await welcome(p)
      })
    }
    return false
  }

  /** every half minute: a link that has ended says so, the welcome goes after an hour, old rows go */
  const tick = () => job('tick', async () => {
    const t = now()
    for (const [k, a] of taps) if (t - a.at(-1) > HOUR) taps.delete(k)
    for (const [k, e] of Object.entries(db.people)) {
      const [id, uid] = k.split(':')
      // kept an hour longer than the link lives: a request that Telegram delivers late is still declined, not left open
      if (e.passes?.length && t > e.passes.at(-1).ends && !e.passes.at(-1).said) {
        e.passes.at(-1).said = 1
        const p = db.portals[id]
        if (p && e.mid && !e.ask) await cards.editCard('editMessageMedia', { chat_id: Number(uid), message_id: e.mid }, Words.ended(p)).catch(() => undefined)
      }
      if (e.passes && t > (e.passes.at(-1)?.ends ?? 0) + HOUR) delete e.passes
      if (t - (e.at ?? 0) > DAY && !(e.wait > t) && ![...(e.links ?? []), ...(e.rounds ?? [])].some((x) => t - x < DAY)) delete db.people[k]
    }
    for (const p of Object.values(db.portals)) {
      if (p.open) await stillFine(p)
      if (p.tell && !posting.has(p.id)) await shutPost(p)
      if (p.hello && t - p.helloAt > HELLO_TTL_MS) {
        await api.call('deleteMessage', { chat_id: p.gr, message_id: p.hello }).catch(() => undefined)
        delete p.hello
      }
      if (!p.open && t - (p.closedAt ?? 0) > 30 * DAY) delete db.portals[p.id]
    }
    for (const [uid, w] of Object.entries(db.wizards)) if (t - w.at > DAY) delete db.wizards[uid]
  }).catch(quiet)
  /** waits for all that was begun (tests) */
  const settled = async () => {
    while (going.size) await Promise.all(going)
  }
  return { handle, tick, settled }
}

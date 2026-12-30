// @GullyLabsBot in the public chat t.me/GullyLabsChat (owner 2026-12-28: "Keep @routerhousebot, which guards the chat, update it for
// gullylabs bot as it shows in the group"). The guard itself is lib/tg-group.mjs, the same code @routerhousebot runs (gully-ops
// l3/routerhouse-bot/lib): join check, 24 h of text only, scam and link removal, mutes and bans, one pinned welcome, tidy service lines.
//
// THE setting is `guard` in DATA_DIR/public-chat.json, public at GET /api/telegram/chat-guard:
//   routerhousebot (default)   this bot watches: it writes down what it would do and changes nothing in the chat
//   GullyLabsBot               this bot guards; @routerhousebot reads the setting and stands by (chat-guard-follow.mjs there)
// It guards only while Telegram itself says it is an admin with the four rights (read once a minute, and at once when they change).
// Without them it stops, tells the operators' chat, and @routerhousebot covers. When they come back it waits SETTLE_MS first, so that
// the other one has stopped; what came in while nobody acted is gone through then. `waits` in the setting tells the other one how long.
// Records that cannot be read: this bot acts on nothing, the setting says `broken`, and @routerhousebot guards until they can be read again.
//
// Hand-over (gully-ops l3/routerhouse-bot/chat-guard.sh): ready -> the other bot releases -> take(records) here. Way back: release() here.
//   POST /api/telegram/chat-guard { do: ready | take | release }, signed with a key made from the bot token: only a program inside this
//   container can make it (cli.mjs). The owner's page can give the chat back, never take it.
//
// State is on disk after every step and read again when another container of ours wrote it (two run side by side during a deploy).
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { createRecent, serial } from './lib/chat-guard-recent.mjs'
import { BOT, OTHER } from './lib/chat-guard-names.mjs'
import { botRights, Card, createTgGroup, extraRights, groupFiles, WELCOME_FIELDS } from './lib/tg-group.mjs'
import { TelegramApi } from './lib/tg.mjs'

export { BOT, OTHER }
export const CHAT = 'GullyLabsChat'
export const RIGHTS_MS = 60_000
export const TICK_MS = 30_000
export const SETTLE_MS = 120_000
export const GAP_MS = 180_000
/** the other bot stops covering while this many ms of the wait are left, or later (chat-guard-follow.mjs HANDS_MS) */
export const HANDS_MS = 45_000
/** at the latest the other bot covers a lost admin place after GONE_MS, one lost right after PART_MS, unreadable records after BROKEN_MS
 *  (its first look, its wait, its next look; chat-guard-follow.mjs). Back before that: go through everything since. Twice is better than never */
export const GONE_MS = 90_000
export const PART_MS = 240_000
export const BROKEN_MS = 120_000
/** what Telegram itself says about the bot. Anything else (a gateway, an unknown error) is no answer */
const SAID = /not enough rights|user not found|participant|chat not found|kicked|not a member|admin.*required|unauthorized|forbidden/i
const ASSETS = path.join(import.meta.dirname, 'assets')
const same = (a, b) => String(a ?? '').toLowerCase() === b.toLowerCase()

/** the signature of a call from inside the container */
export const signGuard = (token, ts, raw) => crypto.createHmac('sha256', crypto.createHmac('sha256', String(token)).update('gully-chat-guard').digest()).update(`${ts}.${raw}`).digest('hex')

export function createPublicChat({ file, token, fetchImpl = fetch, now = Date.now, log = (m) => console.log(m), alert = async () => {}, api = null, wait, later, pace }) {
  const tgApi = api ?? new TelegramApi({ token, mode: () => 'live', fetchImpl })
  const turn = serial()
  const recent = createRecent({ now })
  let st = null
  let g = null
  let stamp = null
  let me = null
  let brokenAt = 0
  let opened = false

  const mark = () => {
    try {
      const s = fs.statSync(file)
      return `${s.mtimeMs}:${s.size}:${s.ino}`
    } catch {
      return 'none'
    }
  }
  const actingBy = (s) => same(s?.guard, BOT) && s.rights?.ok === true && now() >= (s.settle ?? 0)
  const acting = () => actingBy(st)
  let running = false
  /** wait until the other bot has stopped. missed = nobody acted since then; null = the other one covers until HANDS_MS before the end */
  function settleFrom(t, missed) {
    st.settle = t + SETTLE_MS
    st.resumeFrom = missed ?? st.settle - HANDS_MS
  }
  function open() {
    const m = mark()
    if (st && (running || m === stamp)) return // a step under way keeps its own records to the end, whoever asks meanwhile
    let j = {}
    try {
      j = JSON.parse(fs.readFileSync(file, 'utf8'))
    } catch (e) {
      // a file that is there and cannot be read is never treated as "no records": nothing is overwritten
      if (m !== 'none') {
        st = null
        if (!brokenAt) {
          brokenAt = now()
          say(`the records of the public chat (public-chat.json) could not be read, so @${BOT} does nothing there. If it had the chat, @${OTHER} guards within about two minutes, until the file can be read again. The rest of the bot goes on.`)
        }
        throw new Error(`public chat: the records could not be read (${e.code ?? 'not JSON'})`)
      }
    }
    st = { guard: OTHER, since: null, rights: null, audit: [], tgGroup: {}, ...j }
    stamp = m
    // readable again, or a server that was down for a while: the other bot may be covering and needs a moment to stop
    const t = now()
    if ((brokenAt || (!opened && t - (st.rights?.at ?? t) > GAP_MS)) && same(st.guard, BOT) && st.rights?.ok) settleFrom(t, brokenAt && t - brokenAt < BROKEN_MS ? brokenAt : null)
    brokenAt = 0
    opened = true
    g = createTgGroup({
      state: st, api: tgApi, persist: () => {}, saveNow: saveWelcome, now, log: (t) => log(`public chat: ${t}`), token,
      files: { ...groupFiles(ASSETS, path), photo: path.join(ASSETS, 'gully-labs-640.png') },
      opsAlert: (t) => alert(t), passive: () => !acting(), ...(wait ? { wait } : {}), ...(later ? { later } : {}), ...(pace !== undefined ? { pace } : {}),
    })
  }
  /** a hand-over that another container of ours finished while this step ran is never written over: then this copy is dropped */
  function overtaken() {
    if (mark() === stamp) return false
    try {
      return String(JSON.parse(fs.readFileSync(file, 'utf8')).since ?? '') > String(st.since ?? '')
    } catch {
      return mark() !== 'none' // a file that is there and cannot be read is left alone
    }
  }
  function write(o) {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const tmp = `${file}.${process.pid}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(o), { mode: 0o600 })
    fs.renameSync(tmp, file)
  }
  /** the newest file on the disk, when another container of ours wrote it after this one read it; null = nobody did */
  const others = () => (mark() === stamp || mark() === 'none' ? null : JSON.parse(fs.readFileSync(file, 'utf8')))
  const rev = (o) => o?.tgGroup?.welcomeRev ?? 0
  /** the file only knows that a welcome is being sent, and this copy knows what became of that very one: then ours is the newer record */
  function answers(j) {
    if (!j.tgGroup?.welcomeUnclear || j.tgGroup.welcomeUnclear.at !== st.tgGroup.welcome?.of) return false
    st.tgGroup.welcomeRev = Math.max(rev(j), rev(st)) + 1
    return true
  }
  function welcomeInto(to, from) {
    to.tgGroup ??= {}
    for (const k of WELCOME_FIELDS) {
      if (from.tgGroup[k] === undefined) delete to.tgGroup[k]
      else to.tgGroup[k] = from.tgGroup[k]
    }
  }
  function save() {
    let j = null
    try {
      j = others()
    } catch {
      /* overtaken() has looked: a file that cannot be read is left alone there */
    }
    if (j && rev(j) > rev(st) && !answers(j)) welcomeInto(st, j) // the other container posted the welcome meanwhile: its record stays
    write(st)
    stamp = mark()
  }
  /** what is known about the pinned welcome, on the disk at once: before it is sent and right after. When another container wrote the file meanwhile,
   *  only the welcome goes into its records. false = nothing may be sent: not saved, the other one is at the welcome too, or the chat was handed over */
  function saveWelcome() {
    try {
      const j = others()
      if (!j) {
        write(st)
        stamp = mark()
        return true
      }
      if (String(j.since ?? '') > String(st.since ?? '') || (rev(j) >= rev(st) && !answers(j))) return false
      welcomeInto(j, st)
      write(j) // stamp stays as it was: the rest of this copy is older than the file
      return true
    } catch (e) {
      log(`public chat: the welcome was not written down (${e.code ?? e.name})`)
      return false
    }
  }
  /** everything goes through here: one at a time, on the newest records, saved before the next one */
  const job = (fn, { yields = false } = {}) => turn(async () => {
    open()
    running = true
    try {
      return await fn()
    } finally {
      running = false
      // the minute's tick of a container that is on its way out never writes over what the new one just saved
      if ((yields && mark() !== stamp) || overtaken()) {
        saveWelcome() // all but what it knows about the welcome
        st = null
      }
      else save()
    }
  })
  function say(t) {
    log(`public chat: ${t}`)
    Promise.resolve(alert(`Gully Labs chat: ${t}`)).catch(() => undefined)
  }

  /** what Telegram says about this bot in the chat. No answer = the last answer stands */
  async function readRights() {
    const c = await tgApi.read('getChat', { chat_id: `@${CHAT}` })
    if (c.ok && c.result?.type === 'supergroup') g.know(c.result)
    if (!me?.ok) me = await tgApi.read('getMe')
    if (me.ok) st.botId = me.result.id
    const m = me.ok ? await tgApi.read('getChatMember', { chat_id: `@${CHAT}`, user_id: me.result.id }) : me
    const t = now()
    if (!m.ok && (m.net || m.retryAfter || !SAID.test(m.description ?? ''))) return { read: false, why: 'Telegram did not answer, try again' }
    const why = botRights(me, m)
    const was = st.rights
    const mine = same(st.guard, BOT)
    st.rights = { ok: !why, why, at: t, extra: m.ok ? extraRights(m.result) : [] }
    if (mine && why && was?.ok) st.lost = { at: t, all: !m.ok || !['administrator', 'creator'].includes(m.result?.status) }
    if (mine && why && was?.ok) say(`@${BOT} cannot guard any more: ${why}. @${OTHER} takes over within a few minutes. Put it right in Telegram: Group > Administrators > @${BOT}.`)
    // back after a loss, or after nobody looked for a while: the other bot may be covering and needs a moment to stop
    const waiting = was && st.settle > was.at && st.settle >= t - RIGHTS_MS // open() has set the wait already
    if (mine && !why && (!was?.ok || (t - was.at > GAP_MS && !waiting))) {
      settleFrom(t, st.lost && t - st.lost.at < (st.lost.all ? GONE_MS : PART_MS) ? st.lost.at : null)
      delete st.lost
    }
    return { read: true, why, chat: c.ok ? c.result : null }
  }
  /** the wait is over: this bot acts, and goes through what came in since */
  async function settled() {
    if (!st.resumeFrom || !acting()) return
    const from = st.resumeFrom
    delete st.resumeFrom
    g.started()
    say(`@${BOT} guards the chat.`)
    await replay(from)
  }
  async function route(u) {
    const m = u.message
    const c = typeof m?.text === 'string' ? /^\/([a-z_]{1,32})(?:@(\w+))?(?:\s+([\s\S]*))?$/i.exec(m.text) : null
    if (c && m.from && !m.from.is_bot) {
      if (await g.guard(m)) return // a slash in front does not get a link past the guard
      if (!c[2] || same(c[2], BOT) || same(c[2], OTHER)) await g.command(c[1].toLowerCase(), m, c[3] ?? '') // the menu of the bot that stands by leads here too
      return
    }
    if (u.callback_query) return void (await g.callback(u.callback_query))
    await g.onUpdate(u)
  }
  async function replay(since) {
    for (const u of recent.since(since)) await route(u).catch((e) => log(`public chat: ${e.description ?? e.message}`))
  }

  /** only the public chat stops when its records cannot be read: every other update goes to the rest of the bot */
  function readable() {
    try {
      open()
      return true
    } catch {
      return false
    }
  }
  const chatOf = (u) => (u?.message ?? u?.edited_message ?? u?.callback_query?.message ?? u?.chat_join_request ?? u?.chat_member ?? u?.my_chat_member)?.chat
  function isHere(u) {
    const c = chatOf(u)
    if (!c) return false
    if (same(c.username, CHAT)) return true
    if (!st && !readable()) return false
    return Boolean(st.tgGroup.chatId) && String(c.id) === String(st.tgGroup.chatId)
  }
  /** the private side: the join check and the product cards. Nothing else typed to the bot is ours */
  function privateRoute(u) {
    const q = u?.callback_query
    if (q) return q.message?.chat?.type === 'private' && /^(jg|gl):/.test(String(q.data ?? '')) ? () => g.callback(q) : null
    const m = u?.message
    if (m?.chat?.type !== 'private' || typeof m.text !== 'string' || !m.from || m.from.is_bot) return null
    if (/^\/(?:start(?:@\w+)?\s+join|join(?:@\w+)?)\s*$/i.test(m.text)) return () => g.startDirect(m.from.id, m.chat.id)
    const card = /^\/start(?:@\w+)?\s+gl(?:-([a-z0-9-]{1,32}))?\s*$/i.exec(m.text)
    const key = (card?.[1] ?? 'p').toLowerCase()
    return card && Card.cardFor(key) ? () => g.startCard(m.chat.id, key) : null
  }

  /** -> true when the update was the chat's or its check's: then nothing else of this bot sees it */
  async function handle(u) {
    const here = isHere(u)
    const priv = here ? null : privateRoute(u)
    if (here && !u.callback_query && !readable()) recent.note(u) // gone through when the records can be read again
    if (!here && (!priv || !readable())) return false
    await job(async () => {
      if (!here) return priv()
      const c = u.chat_member ?? u.my_chat_member
      if (u.my_chat_member || same(c?.new_chat_member?.user?.username, BOT)) await readRights()
      await settled()
      if (!u.callback_query) recent.note(u)
      await route(u)
    }).catch((e) => log(`public chat: ${e.description ?? e.message}`))
    return true
  }

  let sweptAt = 0
  const tick = () => job(async () => {
    if (now() - (st.rights?.at ?? 0) >= RIGHTS_MS - 5_000 || !st.rights?.ok) await readRights()
    await settled()
    if (now() - sweptAt >= 55_000) {
      sweptAt = now()
      await g.sweep()
    }
  }, { yields: true }).catch((e) => log(`public chat: ${e.description ?? e.message}`))

  /** what still stands in the way of taking over; [] = ready */
  async function blockers() {
    const r = await readRights()
    if (!r.read) return [r.why]
    const out = r.why ? [r.why] : []
    if (!r.chat) out.push('Telegram does not show the chat')
    else {
      if (r.chat.is_forum) out.push('Topics are on: turn them off in the group settings')
      if (!r.chat.join_by_request) out.push('Approve new members is off: turn it on')
      if (!r.chat.join_to_send_messages) out.push('Only members can write is off: turn it on')
    }
    return out
  }
  const ready = () => job(async () => {
    const b = await blockers()
    return { ready: !b.length, blockers: b, extra: st.rights?.extra ?? [], guard: st.guard, watch: g.view().watch }
  })
  const take = (doc, by = 'admin') => job(async () => {
    if (same(st.guard, BOT)) throw new Error(`@${BOT} guards already`)
    const b = await blockers()
    if (b.length) throw new Error(b.join('. '))
    g.take(doc) // throws before anything changes
    Object.assign(st, { guard: BOT, since: new Date(now()).toISOString(), by, settle: 0 })
    delete st.resumeFrom
    save() // from here the other bot stands by for good
    await replay(doc.at - 10_000)
    const s = await g.setup({ dry: false, by })
    say(`@${BOT} guards the chat from now. @${OTHER} stands by.`)
    return { guard: st.guard, steps: s.steps }
  })
  const release = (by = 'admin') => job(async () => {
    if (!same(st.guard, BOT)) throw new Error(`@${OTHER} guards already`)
    Object.assign(st, { guard: OTHER, since: new Date(now()).toISOString(), by })
    save()
    const doc = g.release()
    g.replaces(null) // the other bot takes our welcome away once its own is up
    await g.stoppedHere()
    say(`@${BOT} gave the chat back. @${OTHER} guards within a minute.`)
    return doc
  })
  /** public: who guards, and what the other bot needs to follow. Nothing about members */
  function setting() {
    if (!readable()) return { chat: CHAT, broken: true, brokenFor: now() - brokenAt, acting: false, waits: null }
    let s = st
    try {
      s = (running && others()) || st // another container may have handed the chat over while a step is under way here
    } catch {
      /* the next look reads it */
    }
    return { chat: CHAT, guard: s.guard, acting: actingBy(s), waits: same(s.guard, BOT) && s.rights?.ok && !actingBy(s) ? s.settle - now() : null, since: s.since, botId: s.botId ?? null, welcome: s.tgGroup?.welcome?.mid ?? null }
  }
  function view() {
    open()
    return { ...g.view(), chat: CHAT, bot: BOT, other: OTHER, guard: st.guard, acting: acting(), since: st.since, rights: st.rights ? { ok: st.rights.ok, why: st.rights.why, extra: st.rights.extra, at: new Date(st.rights.at).toISOString() } : null }
  }
  const setup = (dry, by) => job(() => g.setup({ dry, by }))
  const decide = (o) => job(() => g.decide(o))
  return { handle, isHere, tick, ready, take, release, setting, view, setup, decide }
}
export { Card }

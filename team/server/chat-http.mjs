// The routes and the live stream of team communication. The rules are in chat.mjs.
//
// Live updates: one server-sent-events connection per open tab. A write wakes every stream; each one reads "what came
// after my last event" from the database for its own member, so the stream only carries what that member may read, and
// a browser that reconnects (Last-Event-ID) gets exactly what it missed. A browser that cannot hold a stream asks
// /api/chat/changes?after=N every few seconds and gets the same answer.
import * as chat from './chat.mjs'
import { sessionOver } from './core.mjs'
import { one } from './db.mjs'

const BEAT_MS = 20_000 // under the edge's idle limit; also how often each stream checks that its session still stands
const MAX_STREAMS = 400
const MAX_PER_MEMBER = 6

export function createChat({ db, now, limited, json, bot = () => false, onNews = () => {} }) {
  const streams = new Set() // { res, memberId, sid, cursor }
  let online = ''
  const slow = (res) => json(res, 429, { code: 'slow_down', message: 'That is a lot at once. Wait a minute and try again.' })

  /** The member behind an open stream, or null once they are removed, signed out or their session is over. Never extends it. */
  const standing = (s) => {
    const x = one(db, 'select created, seen from sessions where id = ? and member_id = ?', s.sid, s.memberId)
    return x && !sessionOver(now(), x) ? (one(db, "select * from members where id = ? and status = 'active'", s.memberId) ?? null) : null
  }
  const write = (s, name, data, id) => {
    s.res.write(`${id == null ? '' : `id: ${id}\n`}event: ${name}\ndata: ${JSON.stringify(data)}\n\n`)
    // a reader that stopped reading is let go instead of filling the server's memory; it catches up when it returns
    if (s.res.writableLength > 512_000) close(s)
  }
  function close(s, bye = false) {
    if (!streams.delete(s)) return
    if (bye) s.res.write('event: bye\ndata: {}\n\n')
    s.res.end()
  }
  function push(s, { numbers = false } = {}) {
    const me = standing(s)
    if (!me) return close(s, true)
    let c
    do {
      c = chat.changes(db, me, s.cursor)
      const moved = c.cursor !== s.cursor
      s.cursor = c.cursor
      if (c.items.length || c.reset) write(s, 'changes', { reset: c.reset, items: c.items, counts: chat.counts(db, now(), me) }, s.cursor)
      else if (numbers) write(s, 'changes', { items: [], counts: chat.counts(db, now(), me) }, s.cursor)
      else if (moved) s.res.write(`id: ${s.cursor}\nevent: skip\ndata: {}\n\n`)
    } while (c.more && streams.has(s))
  }
  /** Something was written: every open stream reads what is new for its member. */
  const wake = () => [...streams].forEach((s) => push(s))
  /** This member's numbers changed (read in another tab, muted): their own streams only. */
  const wakeMember = (id) => [...streams].filter((s) => s.memberId === id).forEach((s) => push(s, { numbers: true }))
  const showOnline = (force) => {
    const ids = chat.onlineIds(db, now())
    const key = ids.join(',')
    if (key === online && !force) return
    online = key
    for (const s of streams) write(s, 'online', { ids: ids.filter((i) => i !== s.memberId) })
  }
  /** Ends the streams whose member may no longer read (removed, signed out). Called right after such a change. */
  const sweep = () => [...streams].forEach((s) => !standing(s) && close(s, true))
  const beat = setInterval(() => {
    sweep()
    for (const s of streams) s.res.write(': beat\n\n')
    showOnline()
  }, BEAT_MS)
  beat.unref()

  function open(req, res, me, sid, after) {
    const mine = [...streams].filter((s) => s.memberId === me.id)
    if (mine.length >= MAX_PER_MEMBER) close(mine[0]) // the oldest tab goes back to polling
    if (streams.size >= MAX_STREAMS) return json(res, 503, { code: 'full', message: 'Live updates are busy. Messages still arrive every few seconds.' })
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no', Connection: 'keep-alive' })
    req.socket.setNoDelay(true)
    const s = { res, memberId: me.id, sid, cursor: after }
    streams.add(s)
    const gone = () => streams.delete(s)
    res.on('close', gone)
    res.on('error', gone)
    res.write('retry: 3000\n\n')
    write(s, 'online', { ids: chat.onlineIds(db, now()).filter((i) => i !== me.id) })
    push(s, { numbers: true })
  }

  const start = (me) => {
    // the cursor is read first: whatever is written while the lists are read arrives again as a change, never not at all
    const cursor = chat.lastEvent(db)
    return { cursor, counts: chat.counts(db, now(), me), rooms: chat.listRooms(db, now(), me), team: chat.team(db, now(), me), canAnnounce: chat.canAnnounce(me), limits: chat.LIMITS }
  }
  /** GET. -> true when the path was one of these. */
  function get(req, res, p, q, me, sid) {
    if (!p.startsWith('/api/chat') && p !== '/api/announcements') return false
    const room = /^\/api\/chat\/rooms\/(\d+)$/.exec(p)
    const task = /^\/api\/chat\/task\/(\d+)$/.exec(p)
    if (p === '/api/chat/stream') {
      if (req.method !== 'GET') return (json(res, 405, { code: 'method', message: 'Not allowed.' }), true)
      if (limited(req, 40, 'chat-stream', me.id)) return (slow(res), true)
      const after = Number(req.headers['last-event-id'] ?? q.after)
      open(req, res, me, sid, Number.isSafeInteger(after) && after >= 0 ? after : chat.lastEvent(db))
      return true
    }
    if (limited(req, 240, 'chat-read', me.id)) return (slow(res), true)
    if (p === '/api/chat') json(res, 200, start(me))
    else if (p === '/api/chat/changes') json(res, 200, { ...chat.changes(db, me, q.after), counts: chat.counts(db, now(), me), online: chat.onlineIds(db, now()).filter((i) => i !== me.id) })
    else if (p === '/api/chat/choices') json(res, 200, chat.choices(db, me.id))
    else if (p === '/api/announcements') json(res, 200, chat.news(db, me, { bot: bot() }))
    else if (room) json(res, 200, chat.readRoom(db, me, room[1], q))
    else if (task) json(res, 200, chat.readTaskThread(db, now(), me, task[1], q))
    else return false
    return true
  }
  /** POST, after the app's own session and CSRF checks. -> true when the path was one of these. */
  function post(req, res, p, body, me) {
    if (!p.startsWith('/api/chat/') && !p.startsWith('/api/announcements')) return false
    const t = now()
    const done = (out, after) => {
      after?.()
      json(res, 200, out)
      return true
    }
    if (p === '/api/chat/here') {
      if (!limited(req, 20, 'chat-here', me.id)) chat.here(db, t, me) // more often than that changes nothing
      return done({ ok: true }, showOnline)
    }
    if (p === '/api/chat/choices') return done(chat.setChoices(db, me, body), showOnline)
    if (p === '/api/chat/direct') return limited(req, 30, 'chat-open', me.id) ? (slow(res), true) : done(chat.openDirect(db, t, me, body.memberId))
    if (p === '/api/announcements') return limited(req, 10, 'news', me.id, 3_600_000) ? (slow(res), true) : ((out) => done(out, () => (wake(), onNews({ id: out.id, title: out.title, text: out.text, author: out.author, roles: out.roles }))))(chat.announce(db, t, me, body, { bot: bot() }))
    const m = /^\/api\/(chat\/rooms|chat\/task|chat\/messages|announcements)\/(\d+)\/([a-z]+)$/.exec(p)
    if (!m) return false
    const id = Number(m[2])
    const what = `${m[1]}/${m[3]}`
    const writes = ['chat/rooms/send', 'chat/task/send', 'chat/messages/edit', 'chat/messages/delete'].includes(what)
    if (writes && limited(req, 30, 'chat-write', me.id)) return (slow(res), true)
    if (!writes && limited(req, 120, 'chat-mark', me.id)) return (slow(res), true)
    if (what === 'chat/rooms/send') return done(chat.send(db, t, me, id, body), wake)
    if (what === 'chat/task/send') return done(chat.comment(db, t, me, id, body), wake)
    if (what === 'chat/messages/edit') return done(chat.edit(db, t, me, id, body), wake)
    if (what === 'chat/messages/delete') return done(chat.remove(db, t, me, id), wake)
    if (what === 'chat/rooms/read') return done(chat.markRead(db, me, id, body.upTo), () => wakeMember(me.id))
    if (what === 'chat/rooms/mute') return done(chat.mute(db, me, id, body.on === true), () => wakeMember(me.id))
    if (what === 'announcements/read') return done(chat.readNews(db, t, me, id), () => wakeMember(me.id))
    if (what === 'announcements/delete') return done(chat.removeNews(db, t, me, id), wake)
    return false
  }
  return { get, post, wake, sweep, streams, stop: () => (clearInterval(beat), [...streams].forEach((s) => close(s))) }
}

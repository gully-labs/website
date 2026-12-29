// Team communication, browser side: Messages (the Team room, one-to-one, task threads), announcements, who is online and
// the live connection. app.js owns the frame, the router and the components and hands them in through setup().
import { ICONS } from '/vendor/lucide.js'
import { looksSecret, needsWords } from '/secrets.js'

// Lucide icons (ISC, lucide 1.80.0 and 1.96.0) that the portal's vendored set does not carry.
ICONS['messages-square'] ??= [['path', { d: 'M16 10a2 2 0 0 1-2 2H6.828a2 2 0 0 0-1.414.586l-2.202 2.202A.71.71 0 0 1 2 14.286V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z' }], ['path', { d: 'M20 9a2 2 0 0 1 2 2v10.286a.71.71 0 0 1-1.212.502l-2.202-2.202A2 2 0 0 0 17.172 19H10a2 2 0 0 1-2-2v-1' }]]
ICONS['graduation-cap'] ??= [['path', { d: 'M21.42 10.922a1 1 0 0 0-.019-1.838L12.83 5.18a2 2 0 0 0-1.66 0L2.6 9.08a1 1 0 0 0 0 1.832l8.57 3.908a2 2 0 0 0 1.66 0z' }], ['path', { d: 'M22 10v6' }], ['path', { d: 'M6 12.5V16a6 3 0 0 0 12 0v-3.5' }]]
ICONS.reply ??= [['path', { d: 'M20 18v-2a4 4 0 0 0-4-4H4' }], ['path', { d: 'm9 17-5-5 5-5' }]]
ICONS['bell-off'] ??= [['path', { d: 'M10.268 21a2 2 0 0 0 3.464 0' }], ['path', { d: 'M17 17H4a1 1 0 0 1-.74-1.673C4.59 13.956 6 12.499 6 8a6 6 0 0 1 .258-1.742' }], ['path', { d: 'm2 2 20 20' }], ['path', { d: 'M8.668 3.01A6 6 0 0 1 18 8c0 2.687.77 4.653 1.707 6.05' }]]
ICONS['at-sign'] ??= [['circle', { cx: '12', cy: '12', r: '4' }], ['path', { d: 'M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8' }]]

let x // what app.js hands over
let esc, ic, api, act, toast, $, $$
const LA = 'America/Los_Angeles'
const clock = (ts) => new Intl.DateTimeFormat('en-US', { timeZone: LA, hour: 'numeric', minute: '2-digit' }).format(ts)
const dayName = (ts) => {
  const d = x.laDay(ts)
  if (d === x.laDay(Date.now())) return 'Today'
  if (d === x.laDay(Date.now() - 86_400_000)) return 'Yesterday'
  return new Intl.DateTimeFormat('en-US', { timeZone: LA, weekday: 'short', month: 'short', day: 'numeric' }).format(ts)
}
const when = (ts) => (x.laDay(ts) === x.laDay(Date.now()) ? clock(ts) : new Intl.DateTimeFormat('en-US', { timeZone: LA, month: 'short', day: 'numeric' }).format(ts))
const nonce = () => `${Date.now().toString(36)}-${[...crypto.getRandomValues(new Uint8Array(9))].map((b) => b.toString(36).padStart(2, '0')).join('')}`
const badge = (n) => (n > 99 ? '99+' : String(n))

const S = { ready: false, cursor: 0, rooms: [], team: [], online: new Set(), counts: { messages: 0, announcements: 0 }, max: 4000 }
const drafts = new Map() // conversation -> what is typed but not sent, kept while the page is open and nowhere else
let conv = null // the conversation on screen: { key, room, people, ids, more, root }

export function setup(helpers) {
  x = helpers
  ;({ esc, ic, api, act, toast, $, $$ } = x)
  wire()
}
export const counts = () => S.counts

/* -------------------------------------------------------------- the words --- */

const LINK = /https?:\/\/[^\s<>"'`]+/gi
/** Plain text to HTML: everything escaped first, then http(s) links and the names it mentions. Nothing else becomes HTML. */
export function rich(text, mentions = []) {
  const names = mentions.map((m) => ({ ...m, tag: `@${m.name}` })).sort((a, b) => b.tag.length - a.tag.length)
  const plain = (s) => {
    let out = ''
    for (let i = 0; i < s.length; ) {
      const m = s[i] === '@' && names.find((n) => s.startsWith(n.tag, i))
      if (m) {
        out += `<span class="at ${m.id === x.state.me.id ? 'you' : ''}">${esc(m.tag)}</span>`
        i += m.tag.length
      } else {
        const next = s.indexOf('@', i + 1)
        out += esc(s.slice(i, next < 0 ? s.length : next))
        i = next < 0 ? s.length : next
      }
    }
    return out
  }
  let out = ''
  let at = 0
  for (const m of String(text).matchAll(LINK)) {
    const raw = m[0].replace(/[).,;:!?\]}]+$/, '')
    let u = null
    try {
      u = new URL(raw)
    } catch {
      /* not a link after all */
    }
    if (!u || (u.protocol !== 'https:' && u.protocol !== 'http:')) continue
    out += `${plain(text.slice(at, m.index))}<a href="${esc(u.href)}" target="_blank" rel="noopener noreferrer nofollow">${esc(raw)}</a>`
    at = m.index + raw.length
  }
  return out + plain(text.slice(at))
}

let words = null
const loadWords = () => (words ??= import('/vendor/bip39-english.js').then((m) => new Set(m.WORDS.split(' ')), () => ((words = null), null)))
const checkSecret = async (text) => looksSecret(text, needsWords(text) ? await loadWords() : null)

/* ---------------------------------------------------------------- people --- */

const mate = (id) => S.team.find((m) => m.id === id)
const isOn = (id) => S.online.has(id)
const seen = (m) => (isOn(m.id) ? 'Online' : m.seenAt ? `Last seen ${x.ago(m.seenAt)}` : 'Offline')
const face = (name, id) => `<span class="pz">${x.avatar(name)}${id ? `<i class="pd ${isOn(id) ? 'on' : ''}" data-pd="${id}"></i>` : ''}</span>`
function drawOnline() {
  $$('[data-pd]').forEach((e) => e.classList.toggle('on', isOn(Number(e.dataset.pd))))
  $$('[data-ps]').forEach((e) => {
    const m = mate(Number(e.dataset.ps))
    if (m) e.textContent = seen(m)
  })
  const n = $('[data-online-n]')
  if (n) n.textContent = `${S.online.size} online`
}
function setOnline(ids) {
  const now = new Set(ids)
  // someone who just left was here a moment ago; someone who hides leaves with no time after the next load
  for (const m of S.team) if (S.online.has(m.id) && !now.has(m.id)) m.seenAt = Date.now()
  S.online = now
  drawOnline()
}

/* ------------------------------------------------------------- the badges --- */

function setCounts(c) {
  if (!c) return
  S.counts = c
  for (const [href, n] of [['/messages', c.messages], ['/announcements', c.announcements]]) {
    for (const a of $$(`.gls-nav a[href="${href}"]`)) {
      $('.gls-cnt', a)?.remove()
      if (n) a.insertAdjacentHTML('beforeend', `<span class="gls-cnt">${badge(n)}</span>`)
    }
  }
  $$('[data-chatlink]').forEach((a) => (a.outerHTML = topLink()))
  const more = $('.gls-ptabs [data-more]')
  if (more) {
    $('.tabdot', more)?.remove()
    if (c.messages + c.announcements) more.insertAdjacentHTML('beforeend', '<i class="tabdot" role="img" aria-label="New messages"></i>')
  }
}
/** The button in the top bar, on every page and every width. */
export const topLink = () => {
  const n = S.counts.messages
  const on = location.pathname.startsWith('/messages')
  return `<a class="gls-btn gls-ghost gls-icon chatlink" href="/messages" data-link data-chatlink ${on ? 'aria-current="page"' : ''} aria-label="Messages${n ? `, ${n} unread` : ''}" title="Messages">${x.gi('messages-square')}${n ? `<span class="cnt">${badge(n)}</span>` : ''}</a>`
}
export const tabDot = () => (S.counts.messages + S.counts.announcements ? '<i class="tabdot" role="img" aria-label="New messages"></i>' : '')

/* --------------------------------------------------------- the first load --- */

let loading = null
const load = () =>
  (loading ??= api('/api/chat')
    .then((d) => {
      // only the first load sets where the changes start: a later one must not jump over what is still on its way
      Object.assign(S, { ready: true, rooms: d.rooms, team: d.team, canAnnounce: d.canAnnounce, max: d.limits.text, cursor: S.ready ? S.cursor : d.cursor })
      S.online = new Set(d.team.filter((m) => m.online).map((m) => m.id))
      setCounts(d.counts)
    })
    .finally(() => (loading = null)))

/* ------------------------------------------------------- the Messages page --- */

const ROOM_ICON = { team: 'users', task: 'circle-check' }
function roomRow(r) {
  const open = location.pathname === `/messages/${r.id}`
  const pic = r.kind === 'direct' ? face(r.title, r.closed ? null : r.withId) : `<span class="ic">${ic(ROOM_ICON[r.kind])}</span>`
  const line = r.last ? `${r.kind === 'direct' && r.last.author === r.title ? '' : `${esc(r.last.author)}: `}${esc(r.last.text)}` : 'No messages yet'
  return `<a class="item rm ${open ? 'on' : ''}" href="${r.kind === 'task' ? `/tasks/${r.taskId}` : `/messages/${r.id}`}" data-link ${open ? 'aria-current="page"' : ''}>${pic}<span class="rm-b"><span class="t">${esc(r.title)}</span><span class="ln">${line}</span></span><span class="rm-r">${r.last ? `<time>${when(r.last.at)}</time>` : ''}<span class="rm-m">${r.muted ? `${ic('bell-off')}<span class="sr-only">Muted</span>` : ''}${r.unread ? `<b class="un ${r.muted && !r.named ? 'q' : ''}">${badge(r.unread)}<span class="sr-only"> unread</span></b>` : ''}</span></span></a>`
}
const roomList = (n = 8) => {
  const rows = S.rooms.map(roomRow)
  return `${rows.slice(0, n).join('')}${rows.length > n ? `<div data-rest hidden class="list">${rows.slice(n).join('')}</div>` : ''}`
}
const listCard = (cls = '') => `<section class="card rooms ${cls}" aria-labelledby="rl-h"><h2 id="rl-h">${ic('messages-square')}Conversations</h2><div class="list" data-rooms>${roomList()}</div>${x.moreBtn(S.rooms.length, 8)}</section>`
const mateRow = (m) => `<button type="button" class="item" data-dm="${m.id}">${face(m.name, m.id)}<span><span class="t">${esc(m.name)}</span><span class="s"><span>${x.ROLE[m.role]}</span><span data-ps="${m.id}">${seen(m)}</span></span></span>${ic('arrow-right')}</button>`
function teamCard() {
  const rows = [...S.team].sort((a, b) => isOn(b.id) - isOn(a.id) || a.name.localeCompare(b.name)).map(mateRow)
  return `<section class="card" aria-labelledby="tm-h"><h2 id="tm-h">${ic('users')}Write to someone<span class="chip sp" data-online-n>${S.online.size} online</span></h2><div class="list">${rows.length ? rows.slice(0, 12).join('') + (rows.length > 12 ? `<div data-rest hidden class="list">${rows.slice(12).join('')}</div>` : '') : x.empty('Nobody else is on the team yet.')}</div>${x.moreBtn(rows.length)}</section>`
}

export async function pageMessages(sub) {
  await load()
  if (!sub) {
    conv = null
    return `${x.head('Messages', 'Stored on our server for 12 months, not end-to-end encrypted.', `<a class="btn" href="/me#alerts" data-link>${ic('settings')}Alerts and status</a>`)}<div class="grid split msgs">${listCard()}${teamCard()}</div>`
  }
  const d = await api(`/api/chat/rooms/${Number(sub) || 0}`)
  const r = d.room
  if (r.kind === 'task') return (queueMicrotask(() => x.go(`/tasks/${r.taskId}`)), '')
  conv = { key: `r${r.id}`, room: r, people: d.people, firstUnread: r.unread ? r.lastRead : null, path: `/api/chat/rooms/${r.id}` }
  const m = r.kind === 'direct' ? mate(r.withId) : null
  const status = r.closed ? 'No longer on the team' : m ? `<span data-ps="${m.id}">${seen(m)}</span>` : `${d.people.length + 1} people`
  return `<div class="grid conv">${listCard('conv-l')}<section class="cv">
    <div class="cv-h"><a class="icon-btn cv-back" href="/messages" data-link aria-label="All conversations">${ic('arrow-left')}</a>${r.kind === 'direct' ? face(r.title, r.closed ? null : r.withId) : `<span class="ic">${ic('users')}</span>`}<div class="grow"><h1>${esc(r.title)}</h1><p class="s">${status}</p></div><button type="button" class="icon-btn" data-mute aria-pressed="${r.muted}" aria-label="Mute" title="${r.muted ? 'Muted. You are still told when someone names you.' : 'Mute'}">${ic(r.muted ? 'bell-off' : 'bell')}</button></div>
    ${thread(d, r.kind === 'direct' ? `${r.closed ? '' : 'Write the first message.'}` : 'Nobody has written here yet.')}
    ${r.closed ? `<p class="note">${ic('info')}<span>${esc(r.title)} is no longer on the team. You can still read this.</span></p>` : composer(`Message ${r.kind === 'direct' ? r.title.split(' ')[0] : 'the team'}`)}
    <p class="hint cv-n">${r.kind === 'direct' ? `The portal shows this only to you and ${esc(r.title)}. ` : ''}Messages are stored on our server, not end-to-end encrypted.</p>
  </section></div>`
}

/* --------------------------------------------------------------- a thread --- */

const tick = (l, icon, attr, cls = '') => `<button type="button" class="btn sm ${cls}" ${attr}>${ic(icon)}${l}</button>`
function msgHtml(m, prev) {
  const day = !prev || x.laDay(prev.at) !== x.laDay(m.at) ? `<div class="day" role="separator"><span>${dayName(m.at)}</span></div>` : ''
  const cont = !day && prev && prev.authorId === m.authorId && m.at - prev.at < 300_000 && !m.replyTo && !prev.deleted
  const fresh = conv?.firstUnread != null && !m.mine && m.id > conv.firstUnread && (!prev || prev.id <= conv.firstUnread || prev.mine) && !conv.marked
  if (fresh) conv.marked = m.id
  const line = conv?.marked === m.id ? '<div class="day new" role="separator"><span>New</span></div>' : ''
  const quote = m.replyTo ? `<div class="q">${ic('reply')}<span>${m.replyTo.id ? `<b>${esc(m.replyTo.author)}</b> ${esc(m.replyTo.text)}` : 'A message that is no longer here'}</span></div>` : ''
  const task = m.task ? (m.task.title ? `<a class="btn sm tl" href="/tasks/${m.task.id}" data-link>${ic('circle-check')}<span>${esc(m.task.title)}</span></a>` : `<span class="chip">${ic('lock')}A task you cannot open</span>`) : ''
  return `${day}${line}<div class="msg ${cont ? 'cont' : ''} ${m.mine ? 'mine' : ''}" data-m="${m.id}" role="listitem">${cont ? '<span></span>' : x.avatar(m.author, m.mine)}<div class="mb">${cont ? '' : `<div class="mh"><b>${m.mine ? 'You' : esc(m.author)}</b><time datetime="${new Date(m.at).toISOString()}" title="${x.fmtTime(m.at)}">${clock(m.at)}</time></div>`}${quote}${m.deleted ? '<p class="mt post gone">Message deleted</p>' : `<p class="mt post">${rich(m.text, m.mentions)}${m.edited ? ' <small>(edited)</small>' : ''}</p>`}${task}<div class="ma" hidden></div></div>${m.deleted ? '' : `<button type="button" class="mo" data-mo aria-expanded="false" aria-label="Actions for the message from ${m.mine ? 'you' : esc(m.author)} at ${clock(m.at)}">${ic('ellipsis')}</button>`}</div>`
}
function thread(d, none) {
  conv.list = d.messages
  conv.more = d.more
  return `<div class="log" data-log>${logHtml(none)}</div><button type="button" class="btn sm jump" data-jump hidden>${ic('chevron-down')}New messages</button><div class="sr-only" role="status" aria-live="polite" data-said></div>`
}
function logHtml(none = 'Nothing here yet.') {
  if (!conv.list.length) return `<div data-none>${x.empty(none)}</div>`
  return `${conv.more ? `<button type="button" class="btn sm older" data-older>${ic('chevron-up')}Older messages</button>` : ''}<div role="list" aria-label="Messages">${conv.list.map((m, i) => msgHtml(m, conv.list[i - 1])).join('')}</div>`
}
const root = () => (conv ? $(conv.sel ?? '.cv') : null)
const redraw = () => {
  const log = $('[data-log]', root() ?? document)
  if (log) log.innerHTML = logHtml()
}

function composer(label, post = '') {
  const d = drafts.get(conv.key) ?? {}
  return `<form class="cmp" data-cmp novalidate><div class="cmp-x" data-ctx></div><p class="note bad" data-warn role="alert" hidden></p><ul class="ats" data-ats role="listbox" aria-label="People" hidden></ul>
  <div class="cmp-r"><button type="button" class="icon-btn" data-addtask aria-label="Link a task" title="Link a task">${ic('circle-check')}</button><textarea name="text" rows="1" maxlength="${S.max}" aria-label="${esc(label)}" placeholder="${esc(label)}" autocomplete="off" enterkeyhint="${touch() ? 'enter' : 'send'}">${esc(d.text ?? '')}</textarea><button type="submit" class="btn ${post ? '' : 'pri'}" data-send aria-label="${post || 'Send'}">${ic('send')}<span class="sd">${post || 'Send'}</span></button></div></form>`
}
const touch = () => matchMedia('(pointer: coarse)').matches
const draft = () => {
  if (!drafts.has(conv.key)) drafts.set(conv.key, { text: '', mentions: new Map() })
  const d = drafts.get(conv.key)
  d.mentions ??= new Map()
  return d
}
function grow(t) {
  t.style.height = 'auto'
  t.style.height = `${Math.min(180, t.scrollHeight + 2)}px`
}
function drawCtx() {
  const box = $('[data-ctx]', root())
  if (!box) return
  const d = draft()
  const chipx = (icon, text, attr) => `<span class="cx-c">${ic(icon)}<span>${text}</span><button type="button" class="mo" ${attr}>${ic('x')}</button></span>`
  box.innerHTML = [d.edit ? chipx('pencil', 'Editing your message', 'data-noctx="edit" aria-label="Stop editing"') : '', d.reply ? chipx('reply', `Answering ${esc(d.reply.mine ? 'yourself' : d.reply.author)}: ${esc(d.reply.text.slice(0, 80))}`, 'data-noctx="reply" aria-label="Do not answer this message"') : '', d.task ? chipx('circle-check', esc(d.task.title), 'data-noctx="task" aria-label="Remove the task"') : ''].join('')
}
async function submit(form) {
  const t = $('textarea', form)
  const btn = $('[data-send]', form)
  const d = draft()
  const text = t.value.trim()
  if (!text || btn.disabled) return t.focus()
  btn.disabled = true
  try {
    const bad = await checkSecret(text)
    if (bad) return warn(bad)
    const mentions = [...d.mentions].filter(([, n]) => text.includes(`@${n}`)).map(([id]) => id)
    // the same press sent again after a dropped connection carries the same id, so it can never arrive twice
    d.nonce ??= nonce()
    const c = conv
    const out = d.edit ? await api(`/api/chat/messages/${d.edit}/edit`, { text, mentions }) : await api(`${c.path}/send`, { text, mentions, nonce: d.nonce, replyTo: d.reply?.id, taskId: d.task?.id })
    drafts.delete(c.key)
    if (conv !== c) return
    // what was typed while it was on its way stays
    if (t.value.trim() === text) t.value = ''
    else draft().text = t.value
    grow(t)
    drawCtx()
    warn(null)
    put(out)
    if (!d.edit) toEnd()
    t.focus()
  } catch (e) {
    if (e.code === 'looks_secret') warn({ message: e.message })
    else if (e.message !== 'signed out') toast(e.status ? e.message : 'Not sent: no connection. Your text is still here, press Send again.', { kind: 'critical', ms: 7000 })
  } finally {
    btn.disabled = !!$('[data-warn]', form)?.dataset.on
  }
}
function warn(bad) {
  const w = $('[data-warn]', root())
  if (!w) return
  w.hidden = !bad
  bad ? (w.dataset.on = '1') : delete w.dataset.on
  w.innerHTML = bad ? `${ic('lock')}<span>${esc(bad.message)}</span>` : ''
  $('[data-send]', root()).disabled = !!bad
}

/* ------------------------------------------------- what arrives, in place --- */

const nearEnd = () => (conv?.sel ? true : innerHeight + scrollY > document.documentElement.scrollHeight - 220)
function toEnd() {
  const r = root()
  if (!r) return
  $('[data-jump]', r)?.setAttribute('hidden', '')
  if (conv.sel) $(`[data-m="${conv.list.at(-1)?.id}"]`, r)?.scrollIntoView({ block: 'nearest' })
  else scrollTo(0, document.documentElement.scrollHeight)
}
/** Puts one message on screen: a new one at its place, a changed one over the old. The id decides, so nothing doubles. */
function put(m) {
  if (!conv || !root()) return false
  const i = conv.list.findIndex((o) => o.id === m.id)
  if (i >= 0) {
    if (JSON.stringify(conv.list[i]) === JSON.stringify(m)) return false
    conv.list[i] = m
    redraw()
    return false
  }
  if (conv.list.length && m.id < conv.list[0].id) return false // older than what is loaded
  conv.list.push(m)
  conv.list.sort((a, b) => a.id - b.id)
  redraw()
  return true
}
let readTimer = 0
function readSoon() {
  clearTimeout(readTimer)
  if (!conv?.room || document.hidden) return
  const c = conv
  readTimer = setTimeout(() => {
    const last = c.list.at(-1)?.id
    if (conv !== c || document.hidden || !last || last <= (c.sent ?? c.room.lastRead)) return
    c.sent = last
    api(`/api/chat/rooms/${c.room.id}/read`, { upTo: last }).then((r) => {
      const i = S.rooms.findIndex((o) => o.id === r.id)
      if (i >= 0) S.rooms[i] = r
      drawRooms()
    }, () => (c.sent = 0))
  }, 400)
}
const drawRooms = () => $$('[data-rooms]').forEach((e) => (e.innerHTML = roomList()))
let roomsTimer = 0
const refreshRooms = () => {
  clearTimeout(roomsTimer)
  roomsTimer = setTimeout(() => $('[data-rooms]') && load().then(drawRooms, () => {}), 250)
}
const told = new Set()
function apply(d) {
  if (d.reset) {
    // away longer than the log is kept, or someone's messages were deleted: read everything again
    load().then(() => (conv && !conv.sel ? x.render() : drawRooms()), () => {})
  }
  for (const it of d.items ?? []) {
    if (it.kind === 'news') {
      if (location.pathname === '/announcements' && !$('dialog[open]')) x.render()
      else if (location.pathname === '/') homeNews()
      continue
    }
    const m = it.message
    const here = conv && root() && ((conv.room && conv.room.id === m.room) || (conv.taskId && conv.taskId === it.taskId))
    if (here) {
      if (conv.taskId && !conv.room) conv.room = { id: m.room, lastRead: 0 }
      const end = nearEnd()
      const added = put(m)
      if (added && !m.mine) {
        const said = $('[data-said]', root())
        if (said) said.textContent = `${m.author}: ${m.text}`
        if (end && !document.hidden) toEnd()
        else $('[data-jump]', root())?.removeAttribute('hidden')
      }
      if (end) readSoon()
    }
    const named = m.mentions.some((p) => p.id === x.state.me.id)
    if (!m.mine && !m.deleted && !m.edited && !told.has(m.id) && (!here || document.hidden) && (named || (!it.muted && it.roomKind !== 'team'))) {
      toast(m.text.length > 140 ? `${m.text.slice(0, 139)}…` : m.text, { kind: 'info', title: it.roomKind === 'task' ? `${m.author} commented on a task` : named && it.roomKind === 'team' ? `${m.author} named you in the Team room` : m.author })
    }
    told.add(m.id)
  }
  if (d.items?.some((i) => i.kind === 'message')) refreshRooms()
  setCounts(d.counts)
}

/* -------------------------------------------------------- the connection --- */

// A stream (server-sent events) while it holds; a question every few seconds when it does not. Both ask for "what came
// after N" with the same N, so switching between them loses nothing and shows nothing twice.
let es = null
let pollT = 0
let lost = 0
function connect() {
  if (es || !x.state.me) return
  clearTimeout(pollT)
  if (!('EventSource' in window)) return poll()
  es = new EventSource(`/api/chat/stream?after=${S.cursor}`)
  es.addEventListener('open', () => (lost = 0))
  const on = (name, f) => es.addEventListener(name, (e) => {
    const d = JSON.parse(e.data)
    if (e.lastEventId) S.cursor = d.reset ? Number(e.lastEventId) : Math.max(S.cursor, Number(e.lastEventId) || 0)
    f(d)
  })
  on('changes', apply)
  on('skip', () => {})
  on('online', (d) => setOnline(d.ids))
  on('bye', () => (disconnect(), api('/api/me').then(() => setTimeout(connect, 1000), () => {}))) // signed out: api() opens the sign-in page
  es.addEventListener('error', () => {
    // the browser reconnects by itself and says where it stopped; after three tries, or a refusal, ask instead
    if (++lost < 3 && es?.readyState !== EventSource.CLOSED) return
    disconnect()
    poll()
    setTimeout(connect, 60_000)
  })
}
function disconnect() {
  es?.close()
  es = null
  clearTimeout(pollT)
}
async function poll() {
  clearTimeout(pollT)
  if (es) return
  try {
    let d
    do {
      d = await api(`/api/chat/changes?after=${S.cursor}`)
      S.cursor = d.reset ? d.cursor : Math.max(S.cursor, d.cursor)
      apply(d)
    } while (d.more)
    setOnline(d.online)
  } catch (e) {
    if (e.message === 'signed out') return
  }
  if (!es) pollT = setTimeout(poll, document.hidden ? 30_000 : 5000)
}
/** Called once after sign-in. The stream opens when the first page has settled, so it never slows the first view. */
export function start() {
  if (!S.ready) load().catch(() => {})
  setTimeout(() => document.visibilityState !== 'prerender' && connect(), 2500)
  beat()
  setInterval(beat, 45_000)
}
// "Online" is a person using the page, not a page left open: a touch, key or scroll in the last two minutes.
let moved = Date.now()
function beat() {
  if (!x.state.me || document.hidden || Date.now() - moved > 120_000) return
  api('/api/chat/here', {}).catch(() => {})
}

/* ---------------------------------------------------------- announcements --- */

const newsCard = (a) => `<article class="card news ${a.read ? '' : 'new'}" data-news="${a.id}"><div class="nw-h"><span class="ic">${ic('megaphone')}</span><div class="grow"><h2>${esc(a.title)}</h2><p class="s">${a.mine ? 'You' : esc(a.author)}, ${x.fmtTime(a.at)}${a.roles ? `, to ${esc(rolesOf(a.roles))}` : ''}</p></div>${a.canDelete ? `<button type="button" class="icon-btn" data-newsdel="${a.id}" aria-label="Delete ${esc(a.title)}">${ic('trash-2')}</button>` : ''}</div>
  <p class="post nw-t">${rich(a.text)}</p>${a.readers ? readers(a) : `<div class="row">${a.read ? '' : tick('Got it', 'check', `data-gotit="${a.id}"`, 'pri')}<button type="button" class="btn sm" data-dm="${a.authorId}">${ic('reply')}Answer ${esc(a.author)}</button></div>`}${a.telegram ? tgLine(a.telegram) : ''}</article>`
const ROLES_PL = { owner: 'the owner', lead: 'admins', staff: 'employees', seo: 'SEO', ambassador: 'ambassadors' }
const rolesOf = (l) => l.map((r) => ROLES_PL[r]).join(', ')
// how the Telegram copy of it is doing, for the writer
const tgLine = (t) => `<p class="hint nw-tg">${ic('send')}<span>Telegram: ${t.total ? `${t.sent} of ${t.total} delivered${t.failed ? `, ${t.failed} refused (they have to press Connect Telegram again)` : t.sent < t.total ? ', the rest within a minute' : ''}` : 'nobody it is for has linked Telegram'}.</span></p>`
function readers(a) {
  const n = a.readers.filter((r) => r.read).length
  if (!a.readers.length) return `<p class="hint">Nobody else was on the team yet.</p>`
  return `<details class="rds"><summary>${ic('eye')}Read by ${n} of ${a.readers.length}</summary><div class="row">${a.readers.map((r) => `<span class="chip ${r.read ? 'good' : ''}">${ic(r.read ? 'check' : 'clock')}${esc(r.name)}${r.read ? '' : '<span class="sr-only">, not yet</span>'}</span>`).join('')}</div></details>`
}
export async function pageNews() {
  const d = await api('/api/announcements')
  const none = x.empty(d.canWrite ? 'No announcements yet. Write one and everyone sees it at the top of Today.' : 'No announcements yet. New ones show at the top of Today.')
  return `${x.head('Announcements', '', d.canWrite ? `<button type="button" class="btn pri" data-writenews>${ic('plus')}New announcement</button>` : '')}<div class="stack newsl">${d.list.length ? d.list.slice(0, 12).map(newsCard).join('') : `<div class="card">${none}</div>`}${d.list.length > 12 ? `<div data-rest hidden class="stack">${d.list.slice(12).map(newsCard).join('')}</div>` : ''}</div>`
}
async function writeNews() {
  const a = await act(() => api('/api/announcements'))
  if (!a) return
  const all = a.reach
  const box = (r) => `<label class="tickbox"><input type="checkbox" name="role" value="${r.role}"><span>${x.ROLE[r.role]}${r.role === 'seo' ? '' : 's'} <small class="muted">${r.people}</small></span></label>`
  const d = x.dialog(`${ic('megaphone')}New announcement`, `<div class="form" id="nw">
    <fieldset class="nw-to"><legend>Who gets it</legend><label class="tickbox"><input type="checkbox" name="everyone" checked><span>Everyone</span></label>${all.length > 1 ? all.map(box).join('') : ''}</fieldset>
    <label class="f">Title<input name="title" maxlength="120" required autocomplete="off"></label><label class="f">Text<textarea name="text" rows="6" maxlength="4000" required></textarea></label>
    <label class="tickbox"><input type="checkbox" name="telegram" ${a.bot ? '' : 'disabled'}><span>Also send it on Telegram, with these words</span></label>
    <p class="${a.bot ? 'hint' : 'note warn'}" data-nreach role="status"></p><p class="note bad" data-nwarn role="alert" hidden></p></div>`, `<button type="button" class="btn pri" data-do="news">${ic('send')}<span data-nsend>Send</span></button>`)
  const el = (q) => $(`#nw ${q}`, d)
  const picked = () => (el('[name=everyone]').checked ? null : [...d.querySelectorAll('#nw [name=role]:checked')].map((b) => b.value))
  const show = () => {
    const roles = picked()
    const to = all.filter((r) => !roles || roles.includes(r.role))
    const n = to.reduce((s, r) => s + r.people, 0)
    const t = to.reduce((s, r) => s + r.telegram, 0)
    const ppl = `${n} ${n === 1 ? 'person' : 'people'}`
    $('[data-nreach]', d).innerHTML = a.bot
      ? `Goes to ${ppl}. ${t} of them linked Telegram. Answers come to your Messages here.`
      : `${ic('circle-alert')}<span><b>Telegram: Not connected.</b> It shows in the portal to ${ppl}.${x.state.me.role === 'owner' ? ' <a href="/settings#telegram" data-link>Connect the bot</a>' : ' The owner connects the bot in Settings.'}</span>`
    $('[data-nsend]', d).textContent = n ? `Send to ${ppl}` : 'Pick who gets it'
    $('[data-do=news]', d).disabled = !n
  }
  d.onchange = (e) => {
    if (e.target.name === 'everyone' && e.target.checked) for (const b of d.querySelectorAll('#nw [name=role]')) b.checked = false
    if (e.target.name === 'role') el('[name=everyone]').checked = !d.querySelector('#nw [name=role]:checked')
    show()
  }
  show()
  el('[name=title]').focus()
  d.onclick = async (e) => {
    const b = e.target.closest('[data-do=news]')
    if (!b) return
    const f = { title: el('[name=title]').value, text: el('[name=text]').value, roles: picked(), telegram: el('[name=telegram]').checked }
    const w = $('[data-nwarn]', d)
    const bad = await checkSecret(`${f.title}\n${f.text}`)
    w.hidden = !bad
    w.innerHTML = bad ? `${ic('lock')}<span>${esc(bad.message)}</span>` : ''
    if (bad) return
    b.disabled = true
    await act(() => api('/api/announcements', f), 'Announcement sent', () => (d.close(), location.pathname === '/announcements' ? x.render() : null))
    b.disabled = false
  }
}
/** The strip at the top of Today: the newest announcement you have not read, until you say you have. */
let homeList = []
export function homeStrip(list) {
  homeList = list ?? []
  return `<div data-homenews>${strip()}</div>`
}
function strip() {
  const a = homeList[0]
  if (!a) return ''
  return `<section class="card nws" aria-label="Announcement"><span class="ic">${ic('megaphone')}</span><button type="button" class="nws-b" data-readnews="${a.id}"><b>${esc(a.title)}</b><span>${esc(a.author)}: ${esc(a.text)}</span></button><button type="button" class="btn sm" data-gotit="${a.id}">${ic('check')}Got it</button></section>`
}
const homeNews = () =>
  api('/api/home').then((h) => {
    homeList = h.news ?? []
    const e = $('[data-homenews]')
    if (e) e.innerHTML = strip()
  }, () => {})

/* --------------------------------------------------------- task comments --- */

/** Fills the Comments part of an open task. */
export async function taskThread(id, box) {
  let d
  try {
    d = await api(`/api/chat/task/${id}`)
  } catch (e) {
    box.innerHTML = `<p class="hint">${esc(e.message)}</p>`
    return
  }
  if (!box.isConnected) return
  // the same window drawn again (a task just taken) still goes back to the conversation behind it
  const back = conv?.sel ? conv.back : conv
  conv = { back, key: `t${id}`, taskId: id, sel: '#dlg .tcm', room: d.room, people: d.people, firstUnread: d.room?.unread ? d.room.lastRead : null, path: `/api/chat/task/${id}` }
  const mine = conv
  box.classList.add('tcm')
  box.innerHTML = `<h3 class="sub">${ic('messages-square')}Comments</h3>${thread(d, 'No comments yet. The person on the task and the reviewer are told.')}${composer('Write a comment', 'Post comment')}`
  box.closest('dialog').addEventListener('close', () => conv === mine && (conv = back), { once: true })
  drawCtx()
  readSoon()
}

/* --------------------------------------------------- your own choices (Me) --- */

export async function choicesCard() {
  const [c, t] = await Promise.all([api('/api/chat/choices'), api('/api/tg')])
  const row = (attr, label, on, off) => `<label class="tickbox"><input type="checkbox" ${attr} ${on ? 'checked' : ''} ${off ? 'disabled' : ''}><span>${label}</span></label>`
  const chipT = !t.bot ? `<span class="chip warn sp">${ic('circle-alert')}Not connected</span>` : t.linked ? `<span class="chip good sp">${ic('check')}Linked${t.username ? ` to @${esc(t.username)}` : ''}</span>` : `<span class="chip warn sp">${ic('circle-alert')}Not linked</span>`
  const body = !t.bot
    ? `<p>The team bot is not connected yet, so nothing reaches you in Telegram. ${x.state.me.role === 'owner' ? '<a href="/settings#telegram" data-link>Connect it in Settings</a>.' : 'The owner connects it. Your button shows here then.'}</p>`
    : t.linked
      ? `<p class="hint">Announcements and messages reach you there when you are not in the app.${t.alerts ? '' : ' All alerts are off.'}</p><div class="row"><button type="button" class="btn sm" data-tgoff>${ic('x')}Unlink Telegram</button></div>`
      : `<ol class="todo"><li>Press the button. It opens @${esc(t.botName)} in Telegram.</li><li>Tap Sign in there. This browser opens and asks if that Telegram account is yours.</li><li>Say yes. The bot then says Linked.</li></ol><div class="row"><a class="btn pri" href="${esc(t.appLink)}" target="_blank" rel="noopener noreferrer">${ic('send')}Connect Telegram</a><button type="button" class="btn" data-tgcheck>${ic('refresh-cw')}I did it</button></div>`
  return `<section class="card stack" id="telegram" aria-labelledby="tl-h"><h2 id="tl-h">${ic('send')}Telegram${chipT}</h2>${body}<a class="item" href="/group" data-link><span class="ic">${ic('users')}</span><span class="t">Team group on Telegram</span>${ic('arrow-right')}</a><h3 class="sub" id="alerts">${ic('bell')}What to send me</h3><div class="als">${c.alerts.map((a) => row(`data-alert="${a.kind}"`, a.label, a.on)).join('')}</div><h3 class="sub">${ic('messages-square')}In Messages</h3><div class="als">${row('data-hide', 'Show me as offline', c.hideOnline)}</div></section>`
}

/* ---------------------------------------------------------------- events --- */

/** After a page is drawn: the conversation starts at its end, and a task link opens its task. */
export function mounted() {
  setCounts(S.counts)
  document.body.classList.toggle('in-conv', !!$('.cv'))
  const task = /^\/tasks\/(\d+)$/.exec(location.pathname)
  if (task) {
    history.replaceState(null, '', '/tasks')
    x.openTask(Number(task[1]))
  }
  if (!$('.cv')) return (conv = conv?.sel && $(conv.sel) ? conv : null)
  const t = $('.cv textarea')
  if (t) (grow(t), drawCtx())
  toEnd()
  requestAnimationFrame(toEnd)
  readSoon()
}
/** True when the page has put the scroll where it belongs, so the router leaves it alone. */
export const placed = () => !!$('.cv')

const pickAt = (t) => /(?:^|\s)@([^\s@]{0,30}(?: [^\s@]{0,20})?)$/.exec(t.value.slice(0, t.selectionStart))
function drawAts(t) {
  const ul = $('[data-ats]', root())
  if (!ul) return
  const q = pickAt(t)
  const list = q ? conv.people.filter((p) => p.name.toLowerCase().split(' ').some((w) => w.startsWith(q[1].toLowerCase())) || p.name.toLowerCase().startsWith(q[1].toLowerCase())).slice(0, 5) : []
  ul.hidden = !list.length
  ul.innerHTML = list.map((p, i) => `<li role="option" id="at-${p.id}" aria-selected="${!i}" data-at-id="${p.id}">${x.avatar(p.name)}<span>${esc(p.name)}</span></li>`).join('')
  list.length ? t.setAttribute('aria-activedescendant', `at-${list[0].id}`) : t.removeAttribute('aria-activedescendant')
}
function useAt(li) {
  const t = $('textarea', root())
  const q = pickAt(t)
  const p = conv.people.find((o) => o.id === Number(li.dataset.atId))
  if (!q || !p) return
  const end = t.selectionStart
  t.setRangeText(`@${p.name} `, end - q[1].length - 1, end, 'end')
  draft().mentions.set(p.id, p.name)
  draft().text = t.value
  drawAts(t)
  t.focus()
}
async function pickTask() {
  const c = conv
  const list = (await act(() => api(`/api/tasks?scope=${x.state.areas.manage ? 'all' : 'mine'}`))) ?? []
  const use = (t) => {
    const d = drafts.get(c.key) ?? { text: '', mentions: new Map() }
    d.task = { id: t.id, title: t.title }
    drafts.set(c.key, d)
    if (conv === c) drawCtx()
  }
  if (!list.length) return toast('You have no tasks to link yet.')
  if (c.sel) {
    // inside a task the dialog is already in use: the list opens in the composer
    const box = $('[data-ctx]', root())
    box.innerHTML = `<label class="f">Link a task<select data-tasksel><option value="">Pick a task</option>${list.slice(0, 100).map((t) => `<option value="${t.id}">${esc(t.title)}</option>`).join('')}</select></label>`
    $('select', box).focus()
    $('select', box).onchange = (e) => use(list.find((t) => t.id === Number(e.target.value)) ?? list[0])
    return
  }
  const d = x.dialog(`${ic('circle-check')}Link a task`, `<div class="pal"><input class="pal-in" type="search" aria-label="Task name" placeholder="Task name" autocomplete="off"><div class="list">${list.slice(0, 100).map((t) => `<button type="button" class="item" data-usetask="${t.id}"><span class="ic">${ic('circle-check')}</span><span><span class="t">${esc(t.title)}</span><span class="s">${esc(t.assignee ?? 'Nobody yet')}</span></span></button>`).join('')}</div></div>`)
  const q = $('.pal-in', d)
  q.oninput = () => $$('[data-usetask]', d).forEach((b) => (b.hidden = !b.textContent.toLowerCase().includes(q.value.trim().toLowerCase())))
  q.focus()
  d.onclick = (e) => {
    const b = e.target.closest('[data-usetask]')
    if (!b) return
    use(list.find((t) => t.id === Number(b.dataset.usetask)))
    d.close()
    $('.cv textarea')?.focus()
  }
}
function actions(row, btn) {
  const box = $('.ma', row)
  const open = box.hidden
  $$('.msg .ma:not([hidden])', root()).forEach((b) => ((b.hidden = true), $('[data-mo]', b.closest('.msg'))?.setAttribute('aria-expanded', 'false')))
  if (!open) return
  const m = conv.list.find((o) => o.id === Number(row.dataset.m))
  box.innerHTML = `${$('[data-cmp]', root()) ? tick('Reply', 'reply', 'data-act="reply"') : ''}${m.mine ? `${$('[data-cmp]', root()) ? tick('Edit', 'pencil', 'data-act="edit"') : ''}${tick('Delete', 'trash-2', 'data-act="delete"', 'danger')}` : ''}`
  box.hidden = false
  btn.setAttribute('aria-expanded', 'true')
  $('button', box)?.focus({ preventScroll: true })
  box.scrollIntoView({ block: 'nearest' })
}
async function doAct(kind, row, btn) {
  const m = conv.list.find((o) => o.id === Number(row.dataset.m))
  const t = $('textarea', root())
  if (kind === 'delete') {
    if (btn.dataset.sure) return act(() => api(`/api/chat/messages/${m.id}/delete`, {}), null, put)
    btn.dataset.sure = '1'
    btn.innerHTML = `${ic('trash-2')}Delete for everyone?`
    return
  }
  const d = draft()
  if (kind === 'reply') (d.reply = m), delete d.edit
  if (kind === 'edit') {
    d.edit = m.id
    delete d.reply
    m.mentions.forEach((p) => d.mentions.set(p.id, p.name))
    t.value = d.text = m.text
    grow(t)
  }
  drawCtx()
  actions(row, $('[data-mo]', row))
  t.focus()
}

function wire() {
  for (const ev of ['pointerdown', 'keydown', 'scroll', 'touchstart']) addEventListener(ev, () => {
    const away = Date.now() - moved > 120_000
    moved = Date.now()
    if (away) beat()
  }, { passive: true, capture: true })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return
    moved = Date.now()
    beat()
    if (nearEnd()) readSoon()
    if (!es && S.ready) connect()
  })
  addEventListener('pagehide', disconnect)
  addEventListener('pageshow', (e) => e.persisted && connect())
  addEventListener('scroll', () => conv && !conv.sel && nearEnd() && ($('[data-jump]')?.setAttribute('hidden', ''), readSoon()), { passive: true })
  // the phone keyboard: the composer rides on top of it, also where the page itself does not shrink (iPhone, Telegram)
  const vv = window.visualViewport
  const fit = () => {
    const kb = Math.max(0, Math.round(innerHeight - vv.height - vv.offsetTop))
    document.documentElement.style.setProperty('--kb', `${kb > 80 ? kb : 0}px`)
  }
  vv?.addEventListener('resize', fit)
  vv?.addEventListener('scroll', fit)
  document.addEventListener('focusin', (e) => {
    if (!e.target.matches?.('.cv textarea') || !touch()) return
    document.body.classList.add('typing')
    if (nearEnd()) setTimeout(toEnd, 300)
  })
  document.addEventListener('focusout', (e) => e.target.matches?.('.cv textarea') && document.body.classList.remove('typing'))

  let warnT = 0
  document.addEventListener('input', (e) => {
    if (!e.target.matches('[data-cmp] textarea') || !conv) return
    const t = e.target
    grow(t)
    draft().text = t.value
    delete draft().nonce
    drawAts(t)
    clearTimeout(warnT)
    warnT = setTimeout(async () => conv && t.isConnected && warn(await checkSecret(t.value)), 250)
  })
  document.addEventListener('keydown', (e) => {
    if (!e.target.matches?.('[data-cmp] textarea') || e.isComposing) return
    const ul = $('[data-ats]', root())
    const on = !ul.hidden && $('[aria-selected="true"]', ul)
    if (on && ['ArrowDown', 'ArrowUp', 'Enter', 'Tab', 'Escape'].includes(e.key)) {
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Escape') return (ul.hidden = true)
      if (e.key === 'Enter' || e.key === 'Tab') return useAt(on)
      const all = $$('li', ul)
      const n = all[(all.indexOf(on) + (e.key === 'ArrowDown' ? 1 : all.length - 1)) % all.length]
      all.forEach((l) => l.setAttribute('aria-selected', String(l === n)))
      return e.target.setAttribute('aria-activedescendant', n.id)
    }
    if (e.key === 'Escape' && (draft().edit || draft().reply)) {
      e.preventDefault()
      e.stopPropagation()
      return dropCtx(draft().edit ? 'edit' : 'reply')
    }
    if (e.key === 'Enter' && !e.shiftKey && !touch()) {
      e.preventDefault()
      submit(e.target.form)
    }
  }, true)
  document.addEventListener('submit', (e) => e.target.matches('[data-cmp]') && (e.preventDefault(), submit(e.target)))
  document.addEventListener('mousedown', (e) => e.target.closest('[data-at-id]') && e.preventDefault()) // the text keeps the focus
  document.addEventListener('change', (e) => {
    const h = e.target.closest('[data-hide]')
    const a = e.target.closest('[data-alert]')
    if (!h && !a) return
    e.target.disabled = true
    act(() => api('/api/chat/choices', h ? { hideOnline: h.checked } : { alerts: { [a.dataset.alert]: a.checked } }), h ? (h.checked ? 'You show as offline' : 'You show as online') : 'Saved').then((ok) => {
      e.target.disabled = false
      if (!ok) e.target.checked = !e.target.checked
    })
  })
  document.addEventListener('click', async (e) => {
    const at = (s) => e.target.closest(s)
    let b
    if ((b = at('[data-dm]'))) return act(() => api('/api/chat/direct', { memberId: Number(b.dataset.dm) }), null, (r) => x.go(`/messages/${r.id}`))
    if ((b = at('[data-at-id]'))) return useAt(b)
    if ((b = at('[data-mo]'))) return actions(b.closest('.msg'), b)
    if ((b = at('[data-act]'))) return doAct(b.dataset.act, b.closest('.msg'), b)
    if ((b = at('[data-noctx]'))) return dropCtx(b.dataset.noctx)
    if (at('[data-addtask]')) return pickTask()
    if (at('[data-jump]')) return (toEnd(), readSoon())
    if ((b = at('[data-older]'))) {
      const c = conv
      b.disabled = true
      const d = await act(() => api(`${c.path}?before=${c.list[0].id}`))
      if (!d || conv !== c) return
      const from = document.documentElement.scrollHeight - scrollY
      c.list = [...d.messages, ...c.list]
      c.more = d.more
      redraw()
      if (!c.sel) scrollTo(0, document.documentElement.scrollHeight - from) // what you were reading stays where it was
      return
    }
    if ((b = at('[data-mute]'))) {
      const on = b.getAttribute('aria-pressed') !== 'true'
      return act(() => api(`/api/chat/rooms/${conv.room.id}/mute`, { on }), on ? 'Muted. You are still told when someone names you.' : 'Not muted any more', () => {
        b.setAttribute('aria-pressed', String(on))
        b.innerHTML = ic(on ? 'bell-off' : 'bell')
        refreshRooms()
      })
    }
    if (at('[data-tgcheck]')) return x.render()
    if (at('[data-tgoff]')) return act(() => api('/api/tg/unlink', {}), 'Telegram unlinked', () => x.render())
    if (at('[data-writenews]')) return (S.ready ? Promise.resolve() : load()).then(writeNews, () => {})
    if ((b = at('[data-readnews]'))) {
      const a = homeList.find((n) => n.id === Number(b.dataset.readnews))
      if (a) x.dialog(esc(a.title), `<div class="stack"><p class="s muted">${esc(a.author)}, ${x.fmtTime(a.at)}</p><p class="post nw-t">${rich(a.text)}</p></div>`, `<button type="button" class="btn pri" data-gotit="${a.id}">${ic('check')}Got it</button>`)
      return
    }
    if ((b = at('[data-gotit]'))) {
      const id = Number(b.dataset.gotit)
      b.disabled = true
      return act(() => api(`/api/announcements/${id}/read`, {}), null, () => {
        if (b.closest('dialog')) b.closest('dialog').close()
        if (location.pathname === '/announcements') return x.render()
        homeList = homeList.filter((n) => n.id !== id)
        const h = $('[data-homenews]')
        if (h) h.innerHTML = strip()
      })
    }
    if ((b = at('[data-newsdel]'))) {
      const d = x.dialog('Delete this announcement?', '<p>It goes for everyone.</p>', `<button type="button" class="btn danger" data-do="del">${ic('trash-2')}Delete</button>`)
      d.onclick = (ev) => ev.target.closest('[data-do=del]') && act(() => api(`/api/announcements/${b.dataset.newsdel}/delete`, {}), 'Deleted', () => (d.close(), x.render()))
      return
    }
    if ((b = at('[data-forget]'))) {
      const d = x.dialog('Delete their messages?', '<p>Every message, comment and announcement this person wrote is deleted. This cannot be undone.</p>', `<button type="button" class="btn danger" data-do="del">${ic('trash-2')}Delete messages</button>`)
      d.onclick = (ev) => ev.target.closest('[data-do=del]') && act(() => api(`/api/people/${b.dataset.forget}/forget`, {}), (o) => `${o.messages} ${o.messages === 1 ? 'message' : 'messages'} deleted`, () => d.close())
    }
  })
}
function dropCtx(k) {
  const d = draft()
  delete d[k]
  if (k === 'edit') {
    const t = $('textarea', root())
    t.value = d.text = ''
    grow(t)
  }
  drawCtx()
  $('textarea', root())?.focus()
}

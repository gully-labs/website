// @GullyLabsBot for the team: a small app in one message (owner 2026-12-28). Private chats only.
//
// The hub (website/server/telegram.mjs) owns the webhook and hands over, signed: the buttons whose data starts with
// "tm:", the team's own commands, /apply, and what a person types while an Apply question waits. wants() says at once
// whether the portal takes an update, so the hub never waits for Telegram; handle() then answers. /start is the hub's:
// one home for everybody; this is the team side of the same bot, one button away.
//
// One message, edited in place. The team's screens carry a short animation (clips below), Apply is plain text. The whole
// route is in the button, so a press works on a message of any age; what no longer exists says so and leads back. Every
// screen ends with Close (a stepper: Cancel). At most 5 buttons beside that last row, 3 lines of text, 5 rows a list
// (scripts/lib/bot-messages.mjs, a blocking test).
//   tm:home  tm:tasks  tm:mine:<p>  tm:t:<id>                        home, tasks, one task
//   tm:open:<p>  tm:take:<id>  tm:takeit:<id>                        take a task, 3 steps
//   tm:proof:<p>  tm:pf:<id>  tm:ps:<id>                             send proof, 3 steps (sent in the portal, checked there)
//   tm:pay  tm:wallet:<1-3>  tm:invite  tm:links  tm:help            pay, payout wallet in 3 steps, share, links, help
//   tm:join  tm:ap...                                                Apply, in the chat (applybot.mjs)
//   tm:link                                                          "I am on the team": one button into the browser (golink.mjs)
//   tm:tut:<1-4>  tm:tutend                                          the tutorial, 4 cards
//   tm:fd  tm:fd:<1-5>  tm:fdok  tm:safety                           the first day, 5 steps; what is done is read from the portal
//   tm:x                                                             Close: takes the card away, never what it is about
// Links from the team group open the same screens: t.me/GullyLabsBot?start=tm-<name> (startRoute below).
// Figures come from the portal's own tables, for the linked person only. Nothing is asked for in chat: no key, no seed
// phrase, no wallet address.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as apply from './applybot.mjs'
import { CHAT_COMMANDS } from './botfacts.mjs'
import { waiting as applicationsWaiting } from './apply.mjs'
import { assignTask, audit, callName, Fail, getTask, listTasks } from './core.mjs'
import { getSettings, one, run } from './db.mjs'
import { myPay } from './fixedpay.mjs'
import { finish, make, START } from './golink.mjs'
import { linkCode, openState as referOpen } from './referrals.mjs'
import { labsLinks } from './registry.mjs'
import { mondayOf } from './time.mjs'

export const PREFIX = 'tm:'
/** Commands the bot answers for the team. The first group works for anyone, the second for a linked person only. */
export const OPEN_COMMANDS = Object.freeze(['tutorial', 'links', 'portal'])
export const LINKED_COMMANDS = Object.freeze(['tasks', 'proof', 'pay', 'points', 'invite', 'teamhelp'])
export { CHAT_COMMANDS }
/** /apply, for anyone. /team is its older name. */
export const APPLY_COMMANDS = Object.freeze(['apply', 'team'])
export const METHODS = Object.freeze(['sendAnimation', 'sendMessage', 'editMessageMedia', 'editMessageCaption', 'editMessageText', 'answerCallbackQuery', 'deleteMessage'])
export const HELP_EMAIL = 'team@gullylabs.xyz'
const PAGE = 5
const CLIPS = path.join(path.dirname(fileURLToPath(import.meta.url)), '../data/tg-clips')

/* ------------------------------------------------------------- small parts --- */

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const usd = (c) => `$${(c / 100).toFixed(2)}`
const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s)
const n1 = (n, a, b) => `${n} ${n === 1 ? a : b}`
const dayWords = (d) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(`${d}T12:00:00Z`))
const dueWords = (at) => (at ? `Due ${new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(at)} PT` : 'No due date')
const b = (text, route) => ({ text, callback_data: PREFIX + route })
const link = (text, url) => ({ text, url })
const pairs = (list) => list.reduce((o, x, i) => (i % 2 ? o.at(-1).push(x) : o.push([x]), o), [])
const close = b('Close', 'x')
// "m:t" tells the hub that this chat belongs to somebody on the team, so its menu says Team
const menu = (me) => ({ text: 'Gully Labs menu', callback_data: me ? 'm:t' : 'm' })
export const onTeam = (db, tgId) => !!memberOf(db, tgId)
const nav = (back) => [...(back === 'home' ? [] : [b('Back', back)]), b('Home', 'home'), close]
const stepNav = (back) => [b('Back', back), b('Cancel', 'home')]
const step = (n, of, title) => `<b>${title}</b>\nStep ${n} of ${of}. `
const memberOf = (db, tgId) => one(db, "select * from members where tg_user_id = ? and status = 'active'", String(tgId))
const held = (db, now, me) => listTasks(db, now, me).filter((t) => t.status === 'open' || t.status === 'rejected')
const free = (db, now, me) => listTasks(db, now, me, { scope: 'open' })
/** One page of a list: 5 rows, then Previous / Next. */
function rows(list, page, route, open) {
  const pages = Math.max(1, Math.ceil(list.length / PAGE))
  const p = Math.min(Math.max(1, page || 1), pages)
  const out = list.slice((p - 1) * PAGE, p * PAGE).map((t) => [b(cut(t.title, 40), `${open}:${t.id}`)])
  if (pages > 1) out.push([...(p > 1 ? [b('Previous', `${route}:${p - 1}`)] : []), ...(p < pages ? [b('Next', `${route}:${p + 1}`)] : [])])
  return { rows: out, note: pages > 1 ? ` Page ${p} of ${pages}.` : '' }
}

/** The five steps of the first day, true when done. Read from the portal's own tables, so it is saved per person by itself. */
export const firstDay = (db, me) => [
  true,
  !!me.payout_wallet,
  !!one(db, 'select 1 from tasks where assignee_id = ? limit 1', me.id),
  !!one(db, 'select 1 from tasks where assignee_id = ? and submitted_at is not null limit 1', me.id),
  !!one(db, 'select 1 from alert_cursors where key = ?', `tg-first:${me.id}`),
]
/** "?start=tm-tasks" -> the screen it opens, or null. Buttons in a group can only be links, so they carry these. */
export const startRoute = (p) => {
  const r = /^ref-([a-z0-9]{4,16})$/.exec(p ?? '')
  if (r) return `ref:${r[1]}`
  const m = /^tm-(first|tasks|open|pay|help|proof|invite|tutorial|links)$|^tm-take-(\d{1,12})$/.exec(p ?? '')
  return !m ? (p === 'portal' ? 'home' : p === 'apply' ? 'join' : new RegExp(`^${START}[A-Za-z0-9_-]{43}$`).test(p ?? '') ? `ok:${p.slice(START.length)}` : null) : m[2] ? `take:${m[2]}` : { first: 'fd', tasks: 'mine:1', open: 'open:1', pay: 'pay', help: 'help', proof: 'proof:1', invite: 'invite', tutorial: 'tut:1', links: 'links' }[m[1]]
}
export const startLink = (p) => `https://t.me/GullyLabsBot?start=${p}`
/**
 * A command typed in the team's own group -> its short card: one line, one button into the private chat, Close. The card
 * says nothing about anybody: tasks, pay and names stay in private, whoever types the command (owner 2026-12-28).
 */
const GROUP_CARDS = {
  tasks: ['Your tasks are in our private chat.', 'My tasks', 'tm-tasks'],
  today: ['Open tasks are in our private chat.', 'See tasks', 'tm-open'],
  proof: ['Send your proof in our private chat.', 'Send proof', 'tm-proof'],
  pay: ['Pay is only shown in our private chat.', 'My pay', 'tm-pay'],
  points: ['Pay is only shown in our private chat.', 'My pay', 'tm-pay'],
  invite: ['Your share links are in our private chat.', 'My links', 'tm-invite'],
  tutorial: ['How it works, in 4 short cards.', 'Start', 'tm-tutorial'],
  links: ['Our own places, in one list.', 'See links', 'tm-links'],
  portal: ['The team side opens in our private chat.', 'Open', 'portal'],
  help: ['Ask us in our private chat.', 'Get help', 'tm-help'],
  teamhelp: ['Ask us in our private chat.', 'Get help', 'tm-help'],
  menu: ['Everything this bot does, in our private chat.', 'Open menu', 'menu'],
  start: ['Everything this bot does, in our private chat.', 'Open menu', 'menu'],
  products: ['Every Gully Labs product, one by one.', 'See products', 'go-products'],
  status: ['What works right now.', 'See status', 'go-status'],
  apply: ['Want to work with us? Apply in our private chat.', 'Apply', 'apply'],
  team: ['Want to work with us? Apply in our private chat.', 'Apply', 'apply'],
}
const OF_THE_TEAM = new Set(['tasks', 'today', 'proof', 'pay', 'points', 'invite', 'portal', 'teamhelp'])
export function groupCard(text, onTeam) {
  const m = /^\/([a-z]+)(?:@\w+)?(?:\s+([^\n]{0,40}))?/i.exec(String(text ?? '').slice(0, 200))
  const c = m?.[1].toLowerCase()
  const t = /^\$?([A-Za-z.]{1,8})\s*$/.exec(m?.[2] ?? '')?.[1]?.toUpperCase()
  const [line, button, start] = c === 'gap'
    ? t ? [`${t} against the real share price.`, `See ${t}`, `gap-${t.replace('.', '_')}`] : ['Which stock? Example: /gap NVDA', 'See stock tokens', 'go-gap']
    : !onTeam && OF_THE_TEAM.has(c) ? ['That is for people on the team.', 'Join the team', 'apply'] : GROUP_CARDS[c] ?? []
  return line ? { text: line, keyboard: [[link(button, startLink(start))], [close]] } : null
}

/* ----------------------------------------------------------------- screens --- */

/** One screen: { clip, text, keyboard }. `me` is null for somebody who is not linked. Pure but for the reads. */
export function screen(db, now, me, route, { base = 'https://team.gullylabs.xyz', done = null, go = null, first = null } = {}) {
  const [name, arg] = route.split(':')
  const id = Number(arg)
  const app = (text, to = '/') => ({ text, web_app: { url: `${base}/tg?to=${encodeURIComponent(to)}` } })
  const view = (text, keyboard, clip = 'home') => ({ clip, text, keyboard })
  const task = () => {
    try {
      return getTask(db, now, me, id)
    } catch {
      return null
    }
  }
  const gone = (back) => view('<b>That task is not there any more</b>\nSomebody took it, or its day is over.', [[b('See tasks', back)], nav('tasks')])

  /* for anyone */
  if (name === 'tut') {
    const cards = [
      ['Link your account', 'Tap I am on the team and sign in once.\nAfter that this chat is yours.'],
      ['Take a task', 'Pick one that suits you and read what it asks.\nIt is yours once you take it.'],
      ['Send proof', 'A link, a screenshot or a transaction, as the task says.\nA person checks it. If it is sent back, you see why.'],
      ['Get paid on Monday', 'If you are on weekly pay, each active day counts.\nIt is sent in USDC on Base to the wallet you signed.'],
    ]
    const i = Math.min(Math.max(1, id || 1), cards.length)
    const [t, x] = cards[i - 1]
    return view(`<b>${t}</b>  ${i} of ${cards.length}\n${x}`, [[...(i > 1 ? [b('Back', `tut:${i - 1}`)] : []), b(i < cards.length ? 'Next' : 'Done', i < cards.length ? `tut:${i + 1}` : 'tutend')], [b(i < cards.length ? 'Skip' : 'Home', 'home'), close]], `tutorial-${i}`)
  }
  if (name === 'links') {
    const L = labsLinks()
    const names = [['website', 'Website'], ['discord', 'Discord'], ['x', 'X'], ['telegram', 'News'], ['telegramGroup', 'Chat']]
    return view('<b>Links</b>\nThese are our own places.\nNobody from the team asks for a seed phrase or a key.', [...pairs(names.filter(([k]) => L[k]).map(([k, w]) => link(w, L[k]))), nav('home')])
  }
  if (name === 'help') return view(`<b>Help</b>\n${me ? 'Ask here, in private. The answer comes back to this chat.' : 'Send /contact here and type your message.'}\nOr write to ${HELP_EMAIL}.`, [...pairs([...(me ? [app('Ask', '/ask'), b('First day', 'fd')] : []), b('Tutorial', 'tut:1'), b('Links', 'links'), b('Safety', 'safety')]), nav('home')])
  if (name === 'safety') return view('<b>Safety</b>\nWe never ask for a seed phrase, a key or money.\nPay and wallet questions belong in the portal, not in a group.', [nav('help')])

  /* not linked: one button into the browser, or Apply */
  if (!me) {
    const lead = ['home', 'link', 'tutend'].includes(name) ? '<b>Team side</b>' : '<b>That part is for people on the team</b>'
    return view(`${lead}\nOn the team? Sign in once and this chat is linked. It opens in your own browser.\nHave an invite? Use the email it was sent to.`, [[{ text: 'Sign in', web_app: { url: go ?? `${base}/tg` } }], [b('Join the team', 'join')], [menu(me), close]])
  }

  /* linked */
  const pay = name === 'home' || name === 'link' || name === 'pay' || name === 'tutend' ? myPay(db, now, me) : null
  const week = pay ? pay.series.filter(([d]) => d >= mondayOf(pay.today)).reduce((s, [, v]) => s + Math.round(v * 100), 0) : 0
  switch (name) {
    case 'tasks': {
      const m = held(db, now, me).length
      const f = free(db, now, me).length
      return view(`<b>${done === 'linked' ? 'Linked' : 'Tasks'}</b>\nYou hold ${m}. ${n1(f, 'more is', 'more are')} open to take.`, [[b('My tasks', 'mine:1'), b('Take one', 'open:1')], [b('Send proof', 'proof:1'), app('Open app', '/tasks')], nav('home')])
    }
    case 'mine': {
      const list = held(db, now, me)
      const r = rows(list, id, 'mine', 't')
      return view(`<b>My tasks</b>\n${list.length ? `Tap one to read it.${r.note}` : 'You hold no task right now.'}`, [...(list.length ? r.rows : [[b('Take one', 'open:1')]]), nav('tasks')])
    }
    case 't': {
      const t = task()
      if (!t) return gone('mine:1')
      const mine = t.assigneeId === me.id
      const state = t.status === 'submitted' ? 'In review.' : t.status === 'approved' ? 'Approved.' : t.status === 'rejected' ? `Sent back: ${esc(cut(t.rejectReason || 'open it to see why', 120))}` : `${dueWords(t.dueAt)}.`
      return view(`<b>${esc(cut(t.title, 90))}</b>\n${state}`, [[...(mine && ['open', 'rejected'].includes(t.status) ? [b('Send proof', `pf:${t.id}`)] : []), app('Read it', `/tasks/${t.id}`)], nav('mine:1')])
    }
    case 'open': {
      const list = free(db, now, me)
      const r = rows(list, id, 'open', 'take')
      return view(`${step(1, 3, 'Take a task')}${list.length ? `Pick one.${r.note}` : 'Nothing is open to take right now.'}`, [...r.rows.filter((x) => x.length), stepNav('tasks')], 'tutorial-2')
    }
    case 'take': {
      const t = task()
      if (!t || t.assigneeId || t.status !== 'open') return gone('open:1')
      return view(`${step(2, 3, esc(cut(t.title, 90)))}${dueWords(t.dueAt)}.\nTake it only if you can do it in time.`, [[b('Take it', `takeit:${t.id}`), app('Read it', `/tasks/${t.id}`)], stepNav('open:1')], 'tutorial-2')
    }
    case 'takeit': {
      const t = task()
      if (!t || done !== 'taken') return gone('open:1')
      return view(`${step(3, 3, 'It is yours')}${esc(cut(t.title, 90))}\n${dueWords(t.dueAt)}.`, [[app('Start', `/tasks/${t.id}`), b('Send proof', `pf:${t.id}`)], nav('tasks')], 'tutorial-2')
    }
    case 'proof': {
      const list = held(db, now, me)
      const r = rows(list, id, 'proof', 'pf')
      return view(`${step(1, 3, 'Send proof')}${list.length ? `Which task?${r.note}` : 'You hold no task that waits for proof.'}`, [...(list.length ? r.rows : [[b('Take one', 'open:1')]]), stepNav('tasks')], 'tutorial-3')
    }
    case 'pf': {
      const t = task()
      if (!t || t.assigneeId !== me.id) return gone('proof:1')
      if (!['open', 'rejected'].includes(t.status)) return screen(db, now, me, `ps:${t.id}`, { base })
      return view(`${step(2, 3, esc(cut(t.title, 90)))}Open it, add your proof and press Send.\nThen come back and press Check.`, [[app('Add proof', `/tasks/${t.id}`), b('Check', `ps:${t.id}`)], stepNav('proof:1')], 'tutorial-3')
    }
    case 'ps': {
      const t = task()
      if (!t || t.assigneeId !== me.id) return gone('proof:1')
      if (['open', 'rejected'].includes(t.status)) return view(`${step(2, 3, 'No new proof yet')}Open the task, add your proof and press Send.`, [[app('Add proof', `/tasks/${t.id}`), b('Check', `ps:${t.id}`)], stepNav('proof:1')], 'tutorial-3')
      return view(`${step(3, 3, t.status === 'approved' ? 'Approved' : 'Proof is in')}${esc(cut(t.title, 90))}\n${t.status === 'approved' ? 'Nothing left to do here.' : 'A person checks it. You are told here.'}`, [[b('My tasks', 'mine:1'), b('Take one', 'open:1')], nav('tasks')], 'tutorial-3')
    }
    case 'pay': {
      const w = me.payout_wallet ? `${me.payout_wallet.slice(0, 6)}…${me.payout_wallet.slice(-4)}` : null
      const text = !pay?.plan || pay.ended
        ? `<b>Pay</b>\nNo weekly pay is set for you.\n${w ? `Your payout wallet: ${w}.` : 'No payout wallet yet.'}`
        : `<b>Pay</b>\n${usd(pay.earnedCents + pay.inRunCents)} earned and not paid yet, ${usd(pay.paidCents)} paid so far.\n${w ? `Next payday: ${dayWords(pay.nextRunDay)}, to ${w}.` : 'Add a payout wallet to be paid.'}`
      return view(text, [[b(w ? 'Wallet' : 'Add wallet', 'wallet:1'), app('Details', me.role === 'ambassador' ? '/points' : '/me')], nav('home')])
    }
    case 'wallet': {
      if (id === 3) return view(`${step(3, 3, me.payout_wallet ? 'Wallet signed' : 'No wallet yet')}${me.payout_wallet ? `Payouts go to\n<code>${me.payout_wallet}</code>` : 'Sign it in the portal first, then press Check.'}`, [[...(me.payout_wallet ? [b('My pay', 'pay')] : [b('Check', 'wallet:3'), app('Open app', '/me')])], stepNav('wallet:2')])
      if (id === 2) return view(`${step(2, 3, 'Sign it')}Open the portal and press Connect wallet.\nOne free signature. Nothing is sent.`, [[app('Open app', '/me'), b('Check', 'wallet:3')], stepNav('wallet:1')])
      return view(`${step(1, 3, 'Payout wallet')}Use a wallet only you control. We pay USDC on Base.\nNever type a seed phrase or key in any chat.`, [[b('Next', 'wallet:2')], stepNav('pay')])
    }
    case 'fd':
    case 'fdok': {
      const s = firstDay(db, me)
      const left = s.findIndex((x) => !x)
      if (name === 'fdok') return view(left < 0 ? '<b>First day done</b>\nYou are set. New tasks are under Tasks.' : `<b>Nearly there</b>\n${n1(s.filter((x) => !x).length, 'step is', 'steps are')} left. You can do them in any order.`, [[left < 0 ? b('Tasks', 'tasks') : b('Next step', `fd:${left + 1}`)], nav('fd:5')])
      const n = id || (left < 0 ? 5 : left + 1)
      const p = n === 5 ? myPay(db, now, me) : null
      const [title, text, act] = [
        ['Connect your account', 'This chat is linked to your team account.', null],
        ['Set your wallet', s[1] ? 'Your payout wallet is signed.' : 'Pay arrives in USDC on Base, to a wallet you control.', b(s[1] ? 'My wallet' : 'Set wallet', 'wallet:1')],
        ['Take your first task', s[2] ? 'You have taken one.' : 'Pick one that suits you and read what it asks.', b(s[2] ? 'My tasks' : 'Take one', s[2] ? 'mine:1' : 'open:1')],
        ['Send proof', s[3] ? 'You have sent one. A person checks each.' : 'A link, a screenshot or a transaction. A person checks it.', b('Send proof', 'proof:1')],
        ['How pay works', !p?.plan || p.ended ? 'No weekly pay is set for you. The owner sets it.' : getSettings(db).payouts_open === 1 ? `Each active day counts. Next payday: ${dayWords(p.nextRunDay)}.` : 'Weekly pay is set for you. Paying out is not switched on yet.', b('My pay', 'pay')],
      ][n - 1]
      return view(`<b>${title}</b>\nStep ${n} of 5.${s[n - 1] ? ' Done.' : ''}\n${text}`, [[...(act ? [act] : []), n < 5 ? b('Next', `fd:${n + 1}`) : b('Got it', 'fdok')], stepNav(n > 1 ? `fd:${n - 1}` : 'home')], n === 5 ? 'tutorial-4' : `tutorial-${Math.max(1, n - 1)}`)
    }
    case 'invite': {
      const o = referOpen(db)
      if (o.teammate) return view(`<b>Bring in a teammate</b>\n${usd(o.terms.teammateCents)} when they are approved, stay ${n1(o.terms.days, 'day', 'days')} and have ${n1(o.terms.tasks, 'approved task', 'approved tasks')}.\n<code>https://t.me/GullyLabsBot?start=ref-${me.ref_code}</code>`, [[app('My referrals', '/refer'), app('Product links', '/share')], nav('home')])
      return view('<b>Share</b>\nYour own links to each product are in the portal.\nInviting teammates for a reward is not open.', [[app('My links', '/share')], nav('home')])
    }
    default: {
      // What waits for this person, and when nothing does: what comes next. No line about pay that is not set up.
      const who = callName(me.name, first)
      const hello = name === 'tutend' ? 'That is all of it' : who ? `Hi ${esc(who)}` : 'Hello'
      const end = [menu(me), close]
      let mine, open
      try {
        mine = held(db, now, me).length
        open = free(db, now, me).length
      } catch {
        return view(`<b>${hello}</b>\nYour figures could not be read just now.`, [[b('Tasks', 'tasks'), b('Pay', 'pay')], [b('Help', 'help')], end])
      }
      if (me.role === 'owner') {
        const proofs = listTasks(db, now, me, { scope: 'review' }).length
        const people = applicationsWaiting(db)
        const wait = [proofs && n1(proofs, 'proof', 'proofs'), people && n1(people, 'application', 'applications')].filter(Boolean)
        return view(`<b>${hello}</b>\n${wait.length ? `${wait.join(' and ')} ${proofs + people === 1 ? 'waits' : 'wait'} for you.` : 'Nothing waits for you. New proofs and applications come here.'}`, [[proofs ? app('Check proofs', '/tasks/review') : people ? app('Applications', '/applications') : app('Open the portal', '/')], [b('Tasks', 'tasks'), b('Invite', 'invite')], [b('Help', 'help')], end])
      }
      const money = pay?.plan && !pay.ended ? `\n${usd(week)} earned this week. Payday ${dayWords(pay.nextRunDay)}.` : ''
      if (mine) return view(`<b>${hello}</b>\n${n1(mine, 'task waits', 'tasks wait')} for you.${money}`, [[b('Tasks', 'tasks'), b('Send proof', 'proof:1')], [b('Pay', 'pay'), b('Invite', 'invite')], [b('Help', 'help')], end])
      const next = open ? `Nothing waits for you. Next: take one of ${open} open tasks.` : 'Nothing waits for you. New tasks are added each morning.'
      return view(`<b>${hello}</b>\n${open === 1 ? 'Nothing waits for you. Next: take the one open task.' : next}${money}`, [[open ? b('Take a task', 'open:1') : b('My pay', 'pay')], [b('Tasks', 'tasks'), ...(open ? [b('Pay', 'pay')] : [])], [b('Invite', 'invite'), b('Help', 'help')], end])
    }
  }
}
const KNOWN = /^(?:fd(?::[1-5])?|fdok|safety|home|tasks|pay|invite|links|help|link|join|x|tutend|(?:mine|open|proof|t|take|takeit|pf|ps):\d{1,12}|wallet:[123]|tut:[1-4]|ap(?::[a-z]{1,5}(?::[A-Za-z0-9_+/-]{1,45})?)?)$/
/** Buttons of messages sent before 2026-12-28 that now have one screen. */
const OLD = { 'link:1': 'link', 'link:2': 'link', linked: 'link', code: 'link' }

/* ------------------------------------------------------------ the updates --- */

const cmdOf = (text) => /^\/([a-z]+)(?:@\w+)?(?:\s+(\S+))?\s*$/i.exec(String(text ?? '').slice(0, 200))
/** What an update asks of this bot: { route, user, chat, cb } or null when it is not ours. At once, no network. */
export function wants(db, u, now = Date.now()) {
  const q = u?.callback_query
  if (q) {
    const m = q.message
    if (!String(q.data ?? '').startsWith(PREFIX) || m?.chat?.type !== 'private' || !q.from?.id || String(q.from.id) !== String(m.chat.id)) return null
    const r = ((x) => OLD[x] ?? x)(String(q.data).slice(PREFIX.length))
    return { route: KNOWN.test(r) ? r : 'home', old: !KNOWN.test(r), user: q.from, chat: m.chat.id, cb: q }
  }
  const msg = u?.message
  if (msg?.chat?.type !== 'private' || !msg.from?.id || msg.from.is_bot || String(msg.from.id) !== String(msg.chat.id)) return null
  const m = cmdOf(msg.text)
  // words that are not a command: only while an Apply question waits for them (the hub asks first, with the id alone)
  if (!m) return typeof msg.text === 'string' && !msg.text.startsWith('/') && apply.waitsForText(db, now, msg.from.id) ? { route: 'ap:text', text: msg.text, user: msg.from, chat: msg.chat.id, cb: null } : null
  const c = m[1].toLowerCase()
  const linked = !!memberOf(db, msg.from.id)
  const route = c === 'start' ? (m[2] ? startRoute(m[2]) : null)
    : m[2] ? null
    : APPLY_COMMANDS.includes(c) ? 'join'
    : c === 'portal' ? 'home' : c === 'links' ? 'links' : c === 'tutorial' ? 'tut:1'
    : ({ tasks: 'tasks', proof: 'proof:1', pay: 'pay', points: 'pay', invite: 'invite', teamhelp: 'help' }[c] ?? null) && (linked ? { tasks: 'tasks', proof: 'proof:1', pay: 'pay', points: 'pay', invite: 'invite', teamhelp: 'help' }[c] : 'tasks')
  return route ? { route, user: msg.from, chat: msg.chat.id, cb: null } : null
}

const files = new Map()
/** The animation of a screen: { name, sha, buf }. A missing file is an error at start-up (tests), never a blank. */
export function clip(name) {
  if (!files.has(name)) {
    const buf = fs.readFileSync(path.join(CLIPS, `${name}.mp4`))
    files.set(name, { name, buf, sha: crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16) })
  }
  return files.get(name)
}
const idKey = (c) => `tg-clip:${c.name}:${c.sha}`
const cached = (db, c) => one(db, 'select file_id, unique_id from tg_clips where key = ?', idKey(c))
function remember(db, c, result) {
  const a = result?.animation ?? result?.document
  if (a?.file_id) run(db, 'insert into tg_clips (key, file_id, unique_id) values (?,?,?) on conflict(key) do update set file_id = excluded.file_id, unique_id = excluded.unique_id', idKey(c), a.file_id, a.file_unique_id ?? '')
}
/** A screen of plain text (Apply). A message with an animation cannot become text: the new one takes its place. */
async function showText(call, chat, v, from) {
  const body = { chat_id: chat, text: v.text, parse_mode: 'HTML', disable_web_page_preview: true, reply_markup: { inline_keyboard: v.keyboard } }
  if (from && !from.animation) {
    const r = await call('editMessageText', { ...body, message_id: from.message_id })
    if (r.ok || /not modified/i.test(r.error ?? '')) return { ...r, ok: true, result: { message_id: from.message_id } }
  }
  const r = await call('sendMessage', body)
  if (r.ok && from?.animation) await call('deleteMessage', { chat_id: chat, message_id: from.message_id })
  return r
}
/** Shows a screen: edits the message it came from, or sends a new one. An edit Telegram refuses becomes a new message. */
export async function show(db, call, chat, v, from = null) {
  if (!v.clip) return showText(call, chat, v, from)
  const c = clip(v.clip)
  const have = cached(db, c)
  const reply_markup = { inline_keyboard: v.keyboard }
  const same = (r) => /not modified/i.test(r.error ?? '')
  if (from) {
    const at = { chat_id: chat, message_id: from.message_id }
    if (have?.unique_id && from.animation?.file_unique_id === have.unique_id) {
      const r = await call('editMessageCaption', { ...at, caption: v.text, parse_mode: 'HTML', reply_markup })
      if (r.ok || same(r)) return r
    } else {
      const media = { type: 'animation', caption: v.text, parse_mode: 'HTML' }
      let r = have ? await call('editMessageMedia', { ...at, media: { ...media, media: have.file_id }, reply_markup }) : { ok: false }
      if (!r.ok && !same(r)) {
        const f = new FormData()
        f.set('chat_id', String(chat))
        f.set('message_id', String(from.message_id))
        f.set('media', JSON.stringify({ ...media, media: 'attach://clip' }))
        f.set('clip', new Blob([c.buf], { type: 'video/mp4' }), `${c.name}.mp4`)
        f.set('reply_markup', JSON.stringify(reply_markup))
        r = await call('editMessageMedia', f)
        if (r.ok) remember(db, c, r.result)
      }
      if (r.ok || same(r)) return r
    }
  }
  if (have) {
    const r = await call('sendAnimation', { chat_id: chat, animation: have.file_id, caption: v.text, parse_mode: 'HTML', reply_markup })
    if (r.ok) return r
    if (r.status !== 400) return r
    run(db, 'delete from tg_clips where key = ?', idKey(c)) // a file id Telegram no longer takes: upload again
  }
  const f = new FormData()
  f.set('chat_id', String(chat))
  f.set('animation', new Blob([c.buf], { type: 'video/mp4' }), `${c.name}.mp4`)
  f.set('caption', v.text)
  f.set('parse_mode', 'HTML')
  f.set('reply_markup', JSON.stringify(reply_markup))
  const r = await call('sendAnimation', f)
  if (r.ok) remember(db, c, r.result)
  return r.ok || r.status === 403 ? r : call('sendMessage', { chat_id: chat, text: v.text, parse_mode: 'HTML', reply_markup })
}

/** The Close button in a private chat: the card goes, or, when Telegram refuses, its buttons do. Nothing else changes. */
async function closeCard(call, chat, msg) {
  const at = { chat_id: chat, message_id: msg.message_id }
  const r = await call('deleteMessage', at)
  if (r.ok) return r
  const reply_markup = { inline_keyboard: [] }
  return msg.animation ? call('editMessageCaption', { ...at, caption: 'Closed. /menu opens it again.', reply_markup }) : call('editMessageText', { ...at, text: 'Closed. /menu opens it again.', reply_markup })
}

/** A screen of Apply: the open question is one message, and an older one never keeps its buttons. */
async function applyCard(db, now, call, w, v) {
  const from = w.cb?.message ?? null
  const old = apply.cardId(db, w.user.id)
  if (old && old !== from?.message_id) await call('deleteMessage', { chat_id: w.chat, message_id: old })
  const r = await show(db, call, w.chat, v, from)
  if (r.ok && r.result?.message_id) apply.setCard(db, now, w.user.id, r.result.message_id)
  return r
}

/** The return code of golink.mjs came back: what the browser confirmed is done now, for this Telegram account only. */
async function comeBack(db, now, call, w, code, opt) {
  const f = finish(db, now, code, w.user.id)
  const sorry = (line) => show(db, call, w.chat, { text: `<b>Nothing was linked</b>\n${line}`, keyboard: [[b('I am on the team', 'link')], [b('Join the team', 'join')], [close]] })
  if (!f.ok) {
    if (f.why === 'other') audit(db, now, null, 'tg.go_other', null, { step: f.row.step })
    return sorry(f.why === 'other' ? 'That link was made for another Telegram account. Start again from your own chat.' : 'That link was used or is too old. Start again, it takes a minute.')
  }
  const [kind, id] = String(f.row.subject).split(':')
  if (kind === 'application') {
    apply.bind(db, now, w.user.id, Number(id))
    const { view } = await apply.act(db, now, w.user, { action: 'go' }, opt)
    return applyCard(db, now, call, w, view)
  }
  const m = one(db, "select * from members where id = ? and status = 'active'", Number(id))
  if (!m) return sorry('That account is not on the team any more.')
  try {
    opt.link(db, now, m, { id: String(w.user.id), username: typeof w.user.username === 'string' ? w.user.username.slice(0, 64) : null })
  } catch (e) {
    if (!(e instanceof Fail)) if (!e.status) throw e
    return sorry(esc(e.message))
  }
  return show(db, call, w.chat, screen(db, now, one(db, 'select * from members where id = ?', m.id), 'tasks', { base: opt.base, done: 'linked' }))
}

/**
 * Answers what wants() took. `opt`: { base, link } and for Apply { xl, env, xFetch, mail } (app.mjs).
 */
export async function handle(db, now, call, w, opt = {}) {
  const { base } = opt
  let { route } = w
  let me = memberOf(db, w.user.id)
  let done = null
  let toast = w.old ? 'That button is from an older menu. Here is the current one.' : null
  const [name, arg] = route.split(':')
  if (name === 'x') {
    if (!w.cb) return null
    await call('answerCallbackQuery', { callback_query_id: w.cb.id })
    return closeCard(call, w.chat, w.cb.message)
  }
  // a teammate's link: the first one counts, as in a browser; then the same Apply as for everybody
  if (name === 'ref') {
    if (!me && linkCode(db, arg)) apply.noteRef(db, now, w.user.id, arg)
    return handle(db, now, call, { ...w, route: 'join' }, opt)
  }
  if (name === 'ok') return comeBack(db, now, call, w, arg, opt)
  if ((name === 'join' || name === 'ap') && !me) {
    const [, action = '', ...rest] = route.split(':')
    const out = await apply.act(db, now, w.user, w.text !== undefined ? { text: w.text } : { action, value: rest.join(':') }, opt)
    if (w.cb) await call('answerCallbackQuery', { callback_query_id: w.cb.id, ...(out.toast ?? toast ? { text: out.toast ?? toast } : {}) })
    if (!out.linked) return applyCard(db, now, call, w, out.view)
    me = memberOf(db, w.user.id)
    return show(db, call, w.chat, screen(db, now, me, 'tasks', { base, done: 'linked' }), w.cb?.message ?? null)
  }
  if (name === 'join' || name === 'ap' || name === 'link') {
    if (me) (route = 'home'), (toast = name === 'link' ? null : 'You are on the team already.')
  }
  if (name === 'takeit' && me) {
    try {
      const t = getTask(db, now, me, Number(arg))
      if (t.assigneeId && t.assigneeId !== me.id) throw Object.assign(new Error('Someone just took this one. Pick another.'), { status: 409 })
      if (!t.assigneeId) assignTask(db, now, me, Number(arg), me.id)
      done = 'taken'
      toast = 'Taken. It is on your list.'
    } catch (e) {
      toast = cut(e.status ? e.message : 'That did not work. Try again in a minute.', 180)
    }
  }
  if (name === 'fdok' && me) run(db, 'insert or ignore into alert_cursors (key, value) values (?, ?)', `tg-first:${me.id}`, String(now))
  // not linked: the screen carries this account's own one-time link into the browser
  let go = null
  if (!me && !['tut', 'links', 'help', 'safety'].includes(name)) {
    try {
      go = make(db, now, w.user, 'team', base)
    } catch (e) {
      if (!e.status) throw e
      if (w.cb) return call('answerCallbackQuery', { callback_query_id: w.cb.id, text: e.message, show_alert: true })
      return show(db, call, w.chat, { text: `<b>Team side</b>\n${esc(e.message)}`, keyboard: [[close]] })
    }
  }
  // the spinner on the button stops first; the screen follows
  if (w.cb) await call('answerCallbackQuery', { callback_query_id: w.cb.id, ...(toast ? { text: toast } : {}) })
  const r = await show(db, call, w.chat, screen(db, now, me, route, { base, done, go, first: w.user.first_name }), w.cb?.message ?? null)
  if (me) audit(db, now, me.id, 'tg.command', route.split(':')[0])
  return r
}

/** The browser finished a step of Apply (X connected, wallet signed): the next question is asked in the chat by itself. */
export async function pushApply(db, now, call, applicationId, opt, note = null) {
  const id = apply.advance(db, now, applicationId)
  if (!id) return null
  const name = one(db, 'select tg_username from tg_go where tg_user_id = ? order by created_at desc limit 1', id)?.tg_username ?? undefined
  const w = { user: { id: Number(id), username: name }, chat: Number(id), cb: null }
  return applyCard(db, now, call, w, apply.current(db, now, w.user, opt, note))
}
/** Tells applicants what the owner decided, once each. A blocked bot ends it; Telegram being down is tried again. */
export async function tellDecisions(db, now, call, opt) {
  let n = 0
  for (const a of apply.toTell(db)) {
    const user = { id: Number(a.tg_user_id) }
    const v = apply.current(db, now, user, opt)
    const r = await call('sendMessage', { chat_id: user.id, text: v.text, parse_mode: 'HTML', reply_markup: { inline_keyboard: v.keyboard } })
    if (r.ok || r.status === 403 || r.status === 400) (apply.told(db, now, a.tg_user_id, a), (n += r.ok ? 1 : 0))
    else apply.notTold(db, now, a.tg_user_id, a.tries + 1)
  }
  return n
}

/** Offered once, right after somebody links: the tutorial. */
export async function welcome(db, now, call, member, base) {
  const key = `tg-hello:${member.id}`
  if (one(db, 'select 1 from alert_cursors where key = ?', key)) return null
  run(db, 'insert into alert_cursors (key, value) values (?, ?)', key, String(now))
  const me = one(db, 'select * from members where id = ?', member.id)
  const v = screen(db, now, me, 'tasks', { base, done: 'linked' })
  return show(db, call, Number(me.tg_user_id), { ...v, text: `${v.text}\nNew here? The tutorial is 4 short cards.`, keyboard: [[b('Tutorial', 'tut:1'), b('Skip', 'home')], [close]] })
}

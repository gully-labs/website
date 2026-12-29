// The bot in groups (owner 2026-12-28): a command gets one short line and one button that opens the private chat at the
// right place, and Close. No menu, no lists and no join screen in a group. The bot's new card there replaces its last one;
// one that nobody touches goes away after about two minutes, also after a restart (the list is saved).
//
// Only cards written down here are ever deleted, and a card is written down when the bot sends it: a person's message, an
// alert, an announcement or anything pinned is never in the list. The team's own group is the portal's
// (team/server/tgcards.mjs does the same there).
//
//   start links   t.me/<bot>?start=menu | go-<command> | gap-<TICKER>[-rh|-bn|-sl] | apply     (fromStart reads them back)
import { chainName, CHAIN_OF, closeBtn, ubtn } from './telegram-ui.mjs'

export const CARD_MS = 120_000
const CHAIN_WORD = { rh: 'robinhood', bn: 'bsc', sl: 'solana' }

const CARDS = {
  menu: ['Everything this bot does, in our private chat.', 'Open menu', 'menu'],
  products: ['Every Gully Labs product, one by one.', 'See products', 'go-products'],
  status: ['What works right now, product by product.', 'See status', 'go-status'],
  apply: ['Want to work with us? Apply in our private chat.', 'Apply', 'apply'],
  top: ['The widest gaps to the real share price right now.', 'See top gaps', 'go-top'],
  movers: ['The biggest gap moves of the day.', 'See movers', 'go-movers'],
  alerts: ['Your alerts are in our private chat.', 'My alerts', 'go-alerts'],
  ask: ['Ask Zayden in our private chat.', 'Ask Zayden', 'go-ask'],
  holders: ['Who holds a token, drawn as a map.', 'Token holders', 'go-holders'],
  security: ['Who controls a contract, and what changed.', 'Check a contract', 'go-security'],
  app: ['The app opens in our private chat.', 'Open app', 'go-app'],
  contact: ['Write to the team in our private chat.', 'Write to us', 'contact'],
  help: ['Help is in our private chat.', 'Get help', 'go-help'],
}
const SAME = { start: 'menu', more: 'menu', team: 'apply', score: 'security', monitors: 'security' }
export const GROUP_COMMANDS = Object.freeze([...Object.keys(CARDS), ...Object.keys(SAME), 'gap'])
/** What "go-<name>" may open: the commands of this bot that show a screen. */
const GO = new Set(['products', 'status', 'top', 'movers', 'alerts', 'ask', 'holders', 'security', 'app', 'help', 'gap'])

/** The card for one command, or null. `gapLine(ticker, chainCode)`: the figure in words, or null when it may not be shown. */
export async function groupCardFor(cmd, args, bot, gapLine = async () => null) {
  const url = (start) => `https://t.me/${bot}?start=${start}`
  const card = ([line, label, start]) => ({ text: line, keyboard: [[ubtn(label, url(start))], [closeBtn]] })
  if (cmd !== 'gap') return CARDS[SAME[cmd] ?? cmd] ? card(CARDS[SAME[cmd] ?? cmd]) : null
  const [t = '', c = ''] = String(args ?? '').trim().split(/\s+/)
  const ticker = /^\$?([A-Za-z.]{1,8})$/.exec(t)?.[1].toUpperCase()
  if (!ticker) return card(['Which stock? Example: /gap NVDA', 'See stock tokens', 'go-gap'])
  const cc = { robinhood: 'rh', rh: 'rh', hood: 'rh', bsc: 'bn', bnb: 'bn', binance: 'bn', solana: 'sl', sol: 'sl' }[c.toLowerCase()] ?? null
  const line = await gapLine(ticker, cc)
  return card([line ?? `${ticker}${cc ? ` on ${chainName(CHAIN_OF[cc])}` : ''} against the real share price.`, `See ${ticker}`, `gap-${ticker.replace('.', '_')}${cc ? `-${cc}` : ''}`])
}
/** A start link of a group card as the command it stands for, or null. */
export function fromStart(p) {
  const s = String(p ?? '')
  if (s === 'menu') return '/start'
  const go = /^go-([a-z]{2,10})$/.exec(s)
  if (go) return GO.has(go[1]) ? `/${go[1]}` : null
  const g = /^gap-([A-Z_]{1,8})(?:-(rh|bn|sl))?$/.exec(s)
  return g ? `/gap ${g[1].replace('_', '.')}${g[2] ? ` ${CHAIN_WORD[g[2]]}` : ''}` : null
}
/** Where a button of a message sent to a group before 2026-12-28 leads now. */
export function startOfButton(data) {
  const c = /^c:(rh|bn|sl):([A-Z.]{1,8}):/.exec(String(data ?? ''))
  if (c) return `gap-${c[2].replace('.', '_')}-${c[1]}`
  return { st: 'go-status', more: 'go-products', stk: 'go-gap', top: 'go-top', ma: 'go-alerts', hm: 'go-holders', sec: 'go-security', ai: 'go-ask', all: 'go-help' }[String(data ?? '').split(':')[0]] ?? 'menu'
}

/**
 * The cards on show. `list()` and `save(list)` keep them (DATA_DIR/telegram.json), `send(chat, view)` and `tg(method, body)`
 * are the bot's own calls.
 */
export function createCards({ list, save, send, tg, now = Date.now }) {
  const same = (a, chat, id) => a.chat === String(chat) && a.id === Number(id)
  const drop = (chat, id) => save(list().filter((c) => !same(c, chat, id)))
  const find = (chat, id) => list().find((c) => same(c, chat, id)) ?? null
  const NOT_THERE = /message to delete not found|message to edit not found|message is not modified/i
  async function close(chat, id) {
    if (!find(chat, id)) return false
    const at = { chat_id: String(chat), message_id: Number(id) }
    const r = await tg('deleteMessage', at)
    if (!r.ok && r.status !== 400 && r.status !== 403) return false // slow or down: tried again
    if (!r.ok && !NOT_THERE.test(r.error ?? '')) {
      const e = await tg('editMessageText', { ...at, text: 'Closed.', reply_markup: { inline_keyboard: [] } })
      if (!e.ok && e.status !== 400 && e.status !== 403) return false
    }
    drop(chat, id)
    return true
  }
  return {
    find,
    close,
    pinned: drop,
    async open(chat, asker, view) {
      for (const c of list().filter((x) => x.chat === String(chat))) await close(c.chat, c.id)
      const s = await send(chat, view)
      if (s.ok && s.id) save([...list(), { chat: String(chat), id: s.id, asker: String(asker ?? ''), at: now() }].slice(-5_000))
      return s
    },
    /** -> what to say to the person who pressed, or null when it is closed */
    async press(chat, id, from) {
      const c = find(chat, id)
      let may = !!c && !!from && c.asker === String(from)
      if (!may) {
        const m = await tg('getChatMember', { chat_id: String(chat), user_id: Number(from) })
        may = !!m.ok && ['creator', 'administrator'].includes(m.result?.status)
      }
      if (!may) return 'Only the person who asked, or a group admin, can close this.'
      if (!c) return 'This one stays. A group admin can delete it in Telegram.'
      return (await close(chat, id)) ? null : 'Telegram did not answer. Try again.'
    },
    async sweep() {
      for (const c of list().filter((x) => now() - x.at >= CARD_MS).slice(0, 20)) {
        const chat = await tg('getChat', { chat_id: c.chat })
        if (!chat.ok && chat.status !== 400 && chat.status !== 403) return
        if (chat.result?.pinned_message?.message_id === c.id) drop(c.chat, c.id)
        else if (!(await close(c.chat, c.id)) && now() - c.at > 3_600_000) drop(c.chat, c.id)
      }
    },
  }
}

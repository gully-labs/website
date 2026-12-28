// How long a message of a bot may be (owner 2026-12-28, "bad ux"). Standalone: give it the messages a bot can send, as
// data, and it says which ones are too long. No import, no network, any bot.
//
//   checkMessages([{ id, where: 'private' | 'group', text, keyboard }], { exceptions, legal })  ->  ['<id>: <what is wrong>']
//
//   private   at most 3 lines and 200 characters, 5 buttons
//   group     at most 2 lines and 200 characters, 1 button
//   both      a card with 2 or more buttons ends with Close, or Cancel inside a guided form; no emoji and no arrow on a
//             button; a list row of buttons is still counted one by one
//   not counted: the buttons of the last rows that only move about or close (MOVES), and `legal`: lines about risk or
//             the law, which are never cut short
//   exceptions { '<id or prefix*>': { why, lines?, chars?, buttons?, close? } }: a longer message, by name, with the reason.
//             One that no message needs any more is reported too, so the list can only shrink.
//
// `text` is Telegram HTML: tags do not count as characters.
export const LIMITS = Object.freeze({ private: { lines: 3, chars: 200, buttons: 5 }, group: { lines: 2, chars: 200, buttons: 1 } })
export const MOVES = new Set(['Back', 'Menu', 'More', 'Home', 'Close', 'Cancel', 'Previous', 'Next', 'Gully Labs menu'])
export const LEGAL = [/^(?:Updated [^·]+ · )?Information only, not (?:investment )?advice\.$/]
const EMOJI = /[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u2190-\u21ff\u25a0-\u25ff\u2039\u203a]/u

export const plain = (html) => String(html ?? '').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&')
const moves = (b) => MOVES.has(b.text) || /^Page \d+\/\d+$/.test(b.text)

/** The size of one message: { lines, chars, buttons } without what is not counted. */
export function measure(m, legal = LEGAL) {
  const lines = plain(m.text).split('\n').map((l) => l.trim()).filter((l) => l && !legal.some((r) => r.test(l)))
  return { lines: lines.length, chars: lines.join('\n').length, buttons: (m.keyboard ?? []).flat().filter((b) => !moves(b)).length }
}
export function checkMessages(messages, { exceptions = {}, legal = LEGAL } = {}) {
  const out = []
  const used = new Set()
  const ruleOf = (id) => Object.keys(exceptions).find((k) => (k.endsWith('*') ? id.startsWith(k.slice(0, -1)) : k === id))
  for (const [k, e] of Object.entries(exceptions)) if (!e.why) out.push(`exception ${k}: no reason given`)
  for (const m of messages) {
    const max = LIMITS[m.where]
    if (!max) throw new Error(`${m.id}: where is ${m.where}`)
    const key = ruleOf(m.id)
    const over = exceptions[key] ?? {}
    const is = measure(m, legal)
    for (const k of ['lines', 'chars', 'buttons']) {
      if (is[k] > max[k]) used.add(key)
      if (is[k] > Math.max(max[k], over[k] ?? 0)) out.push(`${m.id}: ${is[k]} ${k}, at most ${Math.max(max[k], over[k] ?? 0)}`)
    }
    const all = (m.keyboard ?? []).flat()
    for (const b of all) if (EMOJI.test(b.text.replace(/^✓ /, ''))) out.push(`${m.id}: emoji or arrow on the button "${b.text}"`)
    const last = all.at(-1)?.text
    if (all.length > 1 && !['Close', 'Cancel'].includes(last)) {
      used.add(key)
      if (!over.close) out.push(`${m.id}: the last button is "${last}", not Close or Cancel`)
    }
  }
  for (const k of Object.keys(exceptions)) if (!used.has(k)) out.push(`exception ${k}: no message needs it, take it out`)
  return out
}

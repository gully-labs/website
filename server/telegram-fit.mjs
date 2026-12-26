// Will the words fit on the button? Telegram never wraps a button's label, it cuts it off, and buttons in a row share the
// width of the message above them. Every keyboard goes through fitRows (telegram.mjs keyboardFor): a row whose labels do
// not fit is split until they do. scripts/test-telegram.mjs presses every button and fails on a label that does not fit.
// The same measure as the Zayden bot's (gully-ai bot/src/labels.js).

// Widths in 1/1000 of the text size, bold Roboto rounded up (the widest of the system fonts Telegram uses here).
const GROUPS = [[0, '\ufe0f\u200d'], [270, "iljI.,:;'|!·’"], [370, 'ftr()[]/- "'], [530, 'cksvxyzJ*'], [590, 'abdeghnopquL$0123456789_?FET'], [650, 'BKPRSXYZ+=<>~#&±−'], [700, 'ACDGHNOQUVw'], [900, 'mMW%@…']]
const ADV = new Map(GROUPS.flatMap(([w, cs]) => [...cs].map((ch) => [ch, w])))
const SIZE = 15 // Telegram draws button labels at 15
/** The width of a label on the phone, in density-independent pixels. */
export const labelWidth = (s) => ([...String(s)].reduce((n, ch) => n + (ADV.get(ch) ?? (ch.codePointAt(0) > 0x25ff ? 1300 : 720)), 0) / 1000) * SIZE

// A 360 wide phone, the narrowest in common use: the keyboard under a short text, and under a picture or a long text.
const KEYBOARD = { narrow: 232, wide: 298 }
const GAP = 5
const PADDING = 10
export const room = (n, wide = false) => (KEYBOARD[wide ? 'wide' : 'narrow'] - GAP * (n - 1)) / n - PADDING
export const fits = (label, n, wide = false) => labelWidth(label) <= room(n, wide)
/** Does the message above take the whole width? A line of text that wraps does. */
export const isWide = (text) => String(text ?? '').replace(/<[^>]*>/g, '').split('\n').some((l) => l.length >= 42)

/** The same buttons in the same order; a row is split only where a label would be cut off. */
export function fitRows(rows, wide = false) {
  const ok = (r) => r.every((b) => fits(b.text, r.length, wide))
  return rows.flatMap((row) => {
    if (row.length < 2 || ok(row)) return [row]
    const out = []
    for (const b of row) {
      const last = out.at(-1)
      if (last && ok([...last, b])) last.push(b)
      else out.push([b])
    }
    return out
  })
}

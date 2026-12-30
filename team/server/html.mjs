// Reading pages other people wrote. Every step here goes through the text once, so a page made to be slow cannot hold the server.
const LONG = 4096 // a tag or a link longer than this is nobody's honest markup

/** Every <...> of the text: { at, end, tag }. */
export function* tags(html) {
  for (let i = html.indexOf('<'); i >= 0; ) {
    const j = html.indexOf('>', i + 1)
    if (j < 0) return
    if (j > i + 1) yield { at: i, end: j + 1, tag: html.slice(i, j + 1) }
    i = html.indexOf('<', j + 1)
  }
}
/** The tags of one name, long ones left out. */
export const tagsOf = (html, name) => {
  const is = new RegExp(`^<${name}\\b`, 'i')
  return [...tags(html)].map((t) => t.tag).filter((t) => t.length <= LONG && is.test(t))
}
/** The text without its tags. */
export function noTags(html) {
  const out = []
  let from = 0
  for (const t of tags(html)) {
    out.push(html.slice(from, t.at))
    from = t.end
  }
  out.push(html.slice(from))
  return out.join(' ')
}
/** Without <script> and <style> and what is in them; one that never closes stays. */
export function noCode(html, names = ['script', 'style']) {
  const open = new RegExp(`<(${names.join('|')})`, 'gi')
  const close = Object.fromEntries(names.map((n) => [n, new RegExp(`</${n}>`, 'gi')]))
  const out = []
  let from = 0
  for (let m; (m = open.exec(html)); ) {
    const re = close[m[1].toLowerCase()]
    if (!re) continue
    re.lastIndex = open.lastIndex
    if (!re.test(html)) {
      close[m[1].toLowerCase()] = null // none left for any later one either
      continue
    }
    out.push(html.slice(from, m.index))
    from = open.lastIndex = re.lastIndex
  }
  out.push(html.slice(from))
  return out.join(' ')
}
/** What stands between <a ...> and </a>. */
export function linkTexts(html) {
  const out = []
  const close = /<\/a>/gi
  let from = 0
  for (const t of tags(html)) {
    if (t.at < from || !/^<a\b/i.test(t.tag)) continue
    close.lastIndex = t.end
    const m = close.exec(html)
    if (!m) break
    out.push(html.slice(t.end, m.index).slice(0, LONG))
    from = close.lastIndex
  }
  return out
}

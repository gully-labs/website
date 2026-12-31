// The texts and banners of one article, written for each site (agreed with the banner lane 2026-12-30). A pack is used
// only when nothing here speaks against it: both reviews passed, by two different reviewers, for exactly these words and
// these pictures; every figure in a picture has its source; nothing in the text breaks the rules for posts.
import crypto from 'node:crypto'
import { wordHits } from './taskrules.mjs'

export const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex')
export const textSha = (texts) => sha256(JSON.stringify(texts))
export const PICTURES = Object.freeze({ still: 'still.png', 'still-1600x840': 'still-1600x840.png', 'still-1000x420': 'still-1000x420.png', gif: 'banner.gif', mp4: 'banner.mp4' })

const sentences = (t) => String(t).split(/(?<=[.!?])\s+|\n+/)
/** What a product's texts may not say for now (coordinator 2026-12-30): RouterHouse fee figures, and Elysium as open. */
export function productHits(product, text) {
  if (product !== 'routerhouse') return []
  const out = []
  for (const s of sentences(text)) {
    if (/\bfees?\b/i.test(s) && /(\$\s?\d|\d[\d.,]*\s?(%|percent|bps|basis points?))/i.test(s)) out.push('a RouterHouse fee figure')
    if (/\belysium\b/i.test(s) && /\b(swaps?|swapping|trades?|trading|app fees?)\b/i.test(s) && !/\b(not|soon|later|closed|paused|yet)\b/i.test(s)) out.push('swaps or app fees on Elysium')
  }
  return [...new Set(out)]
}

/** Every reason this pack may not be used: [] when it is good. files = { name: { sha256, w, h } } as they lie in the library. */
export function packProblems(pack, { sites, files }) {
  const out = []
  if (pack?.v !== 1 || !pack.product || !pack.url || !pack.texts) return ['the pack is not in the agreed form']
  const w = pack.reviews?.words
  const p = pack.reviews?.picture
  if (w?.ok !== true || !w.by) out.push('the words have no passed review')
  else if (w.textSha256 !== textSha(pack.texts)) out.push('the words changed after their review')
  if (p?.ok !== true || !p.by) out.push('the pictures have no passed review')
  if (w?.by && w.by === p?.by) out.push('one reviewer judged both the words and the pictures')
  if (!files['still.png']) out.push('still.png is missing')
  else if (files['still.png'].w !== 1920 || files['still.png'].h !== 1080) out.push('still.png is not 1920 x 1080')
  for (const [name, f] of Object.entries(files)) if (p?.ok === true && p.pictureSha256?.[name] !== f.sha256) out.push(`${name} changed after its review`)
  if (!['screen', 'chart', 'drawing'].includes(pack.kind)) out.push('the picture is not a screen, a chart or a drawing')
  if (!Array.isArray(pack.sources) || pack.sources.some((s) => !s?.figure || !/^https:\/\//.test(s.url ?? '') || !Number.isFinite(Date.parse(s.readAt)))) out.push('a figure in the picture has no source')
  for (const [id, t] of Object.entries(pack.texts)) {
    const s = sites.find((x) => x.id === id)
    if (!s) out.push(`${id}: not a site we use`)
    else if (!t?.title || !t.text) out.push(`${s.name}: title or text missing`)
    else {
      if (!Array.isArray(t.tags) || t.tags.length > s.maxTags) out.push(`${s.name}: more than ${s.maxTags} tags`)
      const all = `${t.title}\n${t.text}\n${(t.tags ?? []).join(' ')}`
      for (const h of [...new Set([...wordHits(all), ...productHits(pack.product, all)])]) out.push(`${s.name}: ${h}`)
    }
  }
  return out
}

/* ------------------------------------------------------------- the text itself */
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const inline = (s) =>
  esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\[([^\]]+)\]\((https:\/\/[^\s)]+)\)/g, '<a href="$2">$1</a>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|\W)\*([^*\n]+)\*/g, '$1<em>$2</em>')
/** Markdown as the editors of Medium, Substack, LinkedIn and Tumblr take it from the clipboard. Everything is escaped first. */
export function toHtml(md) {
  const out = []
  for (const block of String(md).replace(/\r/g, '').split(/\n{2,}/)) {
    const b = block.trim()
    if (!b) continue
    const h = /^(#{1,4})\s+(.+)$/.exec(b)
    const lines = b.split('\n')
    if (h && lines.length === 1) out.push(`<h${Math.max(2, h[1].length)}>${inline(h[2])}</h${Math.max(2, h[1].length)}>`)
    else if (lines.every((l) => /^[-*]\s+/.test(l))) out.push(`<ul>${lines.map((l) => `<li>${inline(l.replace(/^[-*]\s+/, ''))}</li>`).join('')}</ul>`)
    else if (lines.every((l) => /^\d+\.\s+/.test(l))) out.push(`<ol>${lines.map((l) => `<li>${inline(l.replace(/^\d+\.\s+/, ''))}</li>`).join('')}</ol>`)
    else out.push(`<p>${lines.map(inline).join('<br>')}</p>`)
  }
  return out.join('\n')
}
/** The text for one site. A site with no field for the original address gets the link to our article as its first line. */
export function siteText(site, t, article) {
  const first = site.original ? '' : `First published on [${new URL(article.url).host}](${article.url}).\n\n`
  const text = first + t.text.trim()
  return { title: t.title, text, html: site.copy === 'rich' ? toHtml(text) : null, tags: t.tags ?? [] }
}

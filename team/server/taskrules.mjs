// What a task may never ask for (owner 2026-12-22). Checked when a task or a routine is saved, not left to whoever
// writes it. X's rules forbid coordinated engagement, so nobody here is asked, or rewarded, for likes, reposts,
// follows, votes, reviews or replies in return for replies.
import { bannedHits } from './phrases.mjs'
import { PRODUCTS } from './products.mjs'

const ENGAGEMENT = [
  [/\b(re-?posts?|re-?posting|re-?posted|re-?tweets?|re-?tweeting|re-?tweeted|quote[- ]tweets?)\b/i, 'reposts'],
  [/\b(up-?|down-?)?vot(e|es|ed|ing)\b/i, 'votes'],
  [/\blikes\b|\bliking\b|\b(please|and|or|then|to|must)\s+like\b|(^|[.\n:;,]\s*)like\s+(our|the|this|that|these|every|each|all|a|an|it|and|\d+)\b|\blike\s+(and|or|&|\+)\s+\w+/i, 'likes'],
  [/\bfollowers\b|\bfollows\b|\bfollow[- ](for[- ]follow|back|us|our|me|@\w+)|\bfollow\s+(the|this|these|each|every|all|\d+)\s+(\w+\s+)?(accounts?|pages?|profiles?|channels?|handles?)\b|\b(must|and|or)\s+follow\s*($|[.,;\n])/i, 'follows'],
  [/\b(leave|write|post|give|add|get|ask(ing)? (\w+\s+){0,3}for|collect|send)\s+(\w+[- ]){0,4}(reviews?|ratings?|stars)\b|\b(five|5)[- ]stars?\b/i, 'reviews'],
  [/\brepl(y|ies)[- ]for[- ](a[- ])?repl(y|ies)\b|\bcomment[- ]for[- ]comment\b|\b(engagement|like|reply)[- ](pods?|groups?|rings?)\b|\braid(s|ing)?\b/i, 'replies in return for replies'],
]
const CONDUCT = [
  [/\b(mass|bulk|blast)[- ](dms?|direct messages?|messages?|messaging|emails?)\b|\b(dm|message)\s+(everyone|everybody|all)\b/i, 'mass direct messages'],
  [/\b(fake|second|extra|burner|alt|sock[- ]?puppet)\s+(\w+\s+)?(accounts?|profiles?|names?)\b/i, 'fake accounts'],
  [/\bprice\s+(target|prediction|will|is going|goes)\b|\b(going|goes|will go)\s+up\b|\bbuy\s+(now|the dip|before)\b/i, 'price talk'],
]
const hits = (list, text) => list.filter(([re]) => re.test(String(text ?? ''))).map(([, w]) => w)
/** Engagement a text asks for: [] when it asks for none. */
export const engagementHits = (text) => hits(ENGAGEMENT, text)

const NAMES = [...PRODUCTS].map((p) => p.name).sort((a, b) => b.length - a.length)
/** Every reason a routine's words are refused: engagement, conduct, and the marketing banned-phrase check. */
export function wordHits(text) {
  // "Morion Safe" and "Gully Security" are names, not safety claims: names are taken out before the phrase check
  let t = String(text ?? '')
  for (const n of NAMES) t = t.replaceAll(n, 'Product')
  return [...hits(ENGAGEMENT, text), ...hits(CONDUCT, text), ...bannedHits(t)]
}

/** The words every post carries in the post itself, and what the person ticks before the proof is taken. */
export const CONNECTION = 'I work with Gully Labs'
export const CONNECTION_LINE = `Say it plainly in the post itself: "${CONNECTION}". A hashtag alone is not enough.`
export const BRAND_LINE = 'Write only from the product account, never from a personal one, so readers see who is speaking.'

/** An X or Twitter address, whatever the task type says. */
export function isXLink(url) {
  try {
    return /^(www\.|mobile\.)?(x|twitter)\.com$/i.test(new URL(String(url)).hostname)
  } catch {
    return false
  }
}
/** X cuts off apps that reward people for posting there (January 2026): a routine task proved by an X post earns nothing. */
export const earnsNothing = (task) => task?.period === 'practice' || !!task?.routine_id && (task.verify_kind === 'x' || isXLink(task.proof_url))

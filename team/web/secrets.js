// Refuses text that looks like a wallet key, recovery words or a service key. The browser uses it to warn before a
// message is sent; the server runs the same file and has the last word (server/chat.mjs). Nothing found here is kept
// or logged: the answer is only which kind of thing it looks like.
const SAY = {
  phrase: 'This looks like the recovery words of a wallet. It was not sent. Never share them with anyone, and delete them here.',
  key: 'This looks like a private key. It was not sent. If it is a transaction, paste its explorer link instead.',
  token: 'This looks like a secret key for a service. It was not sent. Keys go in Settings, never in a message.',
}
const HEX = /(?:^|[^0-9a-fA-F])(?:0x)?[0-9a-fA-F]{64}(?![0-9a-fA-F])/
const B58 = '[1-9A-HJ-NP-Za-km-z]'
const KEY = [
  HEX,
  /-----BEGIN [A-Z ]*PRIVATE KEY/i,
  new RegExp(`(?:^|[^1-9A-Za-z])${B58}{86,88}(?![1-9A-Za-z])`), // a Solana secret key (64 bytes in base58)
  new RegExp(`(?:^|[^1-9A-Za-z])[5KL]${B58}{50,51}(?![1-9A-Za-z])`), // a Bitcoin key (WIF)
  new RegExp(`(?:^|[^1-9A-Za-z])[xyztuv]prv${B58}{100,112}(?![1-9A-Za-z])`), // an extended key
  /\[\s*(?:\d{1,3}\s*,\s*){31}(?:(?:\d{1,3}\s*,\s*){32})?\d{1,3}\s*,?\s*\]/, // a key file: 32 or 64 numbers
]
const TOKEN = [/(?:^|\D)\d{8,12}:[A-Za-z0-9_-]{35}(?![A-Za-z0-9_-])/, /(?:^|[^A-Za-z0-9])(?:ghp_|gho_|ghs_|github_pat_)[A-Za-z0-9_]{30,}/, /(?:^|[^A-Za-z0-9])sk-[A-Za-z0-9_-]{30,}/, /(?:^|[^A-Z0-9])AKIA[A-Z0-9]{16}(?![A-Z0-9])/, /(?:^|[^A-Za-z0-9])(?:sk|rk)_live_[A-Za-z0-9]{16,}/, /(?:^|[^A-Za-z0-9])re_[A-Za-z0-9]{6,}_[A-Za-z0-9]{16,}/]
// A transaction or block page on an explorer carries a hash of the same shape; the link says what it is.
const EXPLORER = /https?:\/\/[^\s/]+(?:\/[^\s/]+)*?\/(?:tx|txs|transaction|transactions|block|blocks|hash)\/(?:0x)?[0-9A-Za-z]{43,90}(?=[/?#\s).,;]|$)/gi
const INVISIBLE = /[\u00ad\u200b-\u200f\u2060-\u2064\ufeff]/g

/** Twelve or more words in a row that are all on the wallet word list. Numbers and commas between them do not hide it. */
function hasPhrase(text, words) {
  let run = 0
  for (const w of text.toLowerCase().split(/[\s,;.:|/\\"'`()[\]{}<>*_=+-]+/)) {
    if (!w || /^\d{1,2}$/.test(w)) continue
    run = words.has(w) ? run + 1 : 0
    if (run >= 12) return true
  }
  return false
}
/** True when the text is long enough to need the word list (the browser loads the list only then). */
export const needsWords = (text) => (String(text).match(/[A-Za-z]{3,8}/g)?.length ?? 0) >= 12

/** -> null, or { kind, message }. `words`: a Set of the wallet word list, or null when it was not needed. */
export function looksSecret(value, words = null) {
  const text = String(value ?? '').normalize('NFKC').replace(INVISIBLE, '')
  const bare = text.replace(EXPLORER, ' ')
  if (KEY.some((re) => re.test(bare))) return { kind: 'key', message: SAY.key }
  if (TOKEN.some((re) => re.test(bare))) return { kind: 'token', message: SAY.token }
  if (words && hasPhrase(text, words)) return { kind: 'phrase', message: SAY.phrase }
  return null
}

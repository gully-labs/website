// The banned-phrase check for post text (owner rule 2026-12-14: post text reads like a person on the team wrote it;
// no unproven claims, hype words, emoji, hashtags or retired names). One source: the marketing department's own check,
// gully-marketing engine/lib/words.mjs, copied byte-identical to vendor/words.mjs (sha in vendor/WORDS-SOURCE.json).
import { checkWords } from './vendor/words.mjs'

/** -> the reasons a text is refused. Empty = the text passes. */
export const bannedHits = (text) => checkWords(String(text ?? ''))

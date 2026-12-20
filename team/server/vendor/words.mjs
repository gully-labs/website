// The banned-phrase check (blocking) for every draft the engine writes. Sources of the lists: gully-marketing CLAUDE.md hard
// rule 3 (no price / safety / token promises), the owner's "no AI look" rule of 2026-12-14 (same list as the RouterHouse
// daily posts, gully-ops l3/routerhouse-bot/lib/daily/words.mjs), "every word true" (2026-12-11) and the retired names.
export const RISK = 'Crypto assets are risky.';

const CLAIMS = [
  [/\bbest\s+(price|rate|route|execution)\b/i, 'no recorded comparison'], [/\bcheapest\b/i, 'never marketed as cheapest'], [/\blowest fees?\b/i, 'no recorded comparison'],
  [/\b(fastest|faster than)\b/i, 'no recorded comparison'], [/\bthe only\b/i, 'unproven'], [/\bguarantee(d|s)?\b/i, 'no guarantees'],
  [/\b(safe|secure[ds]?|risk[- ]free|trustless)\b/i, 'no safety claims'], [/\baudit(ed|s)?\b/i, 'audit wording lives in one docs place'],
  [/\bquantum[- ](proof|safe)\b/i, 'never claimed'], [/\b(zero|no) fees?\b/i, 'untrue'], [/\bfree swaps?\b/i, 'untrue'],
  [/\b(moon|100x|1000x|gem|pump|ape in|wagmi|lfg)\b/i, 'hype word'], [/\bairdrops?\b/i, 'no token or airdrop promise'],
  [/\b(profit|returns?|yield|passive income|earn up to)\b/i, 'no money promise'], [/\bverified token\b/i, 'untrue'], [/\bnumber one\b|#1\b/i, 'unproven'],
];
export const AI_PHRASES = /\b(revolutioni[sz]e[sd]?|seamless(ly)?|unlock(s|ed|ing)?|game[- ]?changer|the future of|dive in|dive into|we['’]re (so )?(excited|thrilled)|we are (excited|thrilled)|elevate[sd]?|empower(s|ed|ing)?|cutting[- ]edge|next[- ]gen(eration)?|say goodbye|supercharge[sd]?|harness(es|ed|ing)?|effortless(ly)?|delve|reimagine[sd]?|in today['’]s|take .{0,20} to the next level|leverage[sd]?|robust|holistic|ecosystem of|stay tuned|big news|introducing)\b/i;
// retired names never go out (gully-ops sites/_shared/retired-strings.json keeps the public sites clean; this keeps posts clean)
export const RETIRED = /\b(Gully\s?AI|Gully\s?Studio|Gully\s?Chain|Gully\s?ID|Gully\s?Pay|Gully\s?RPC|DeepCore)\b/i;
const EMOJI = /\p{Extended_Pictographic}/gu;
export const hasLink = (t) => /https?:\/\/|\bwww\.|\bt\.me\/|\b[a-z0-9-]+(\.[a-z0-9-]+)*\.(xyz|com|io|app|org|net|fun|dev|co|ai|me)\b/i.test(String(t));
const URL_RX = /https?:\/\/\S+/g;
/** X counts every link as 23 characters */
export const xLength = (t) => [...String(t).replace(URL_RX, 'x'.repeat(23))].length;

/** -> [] when the text may be written as a draft. opts: { risk: the product names tokens or trading, link: 'required' | 'none' | 'any', max } */
export function checkWords(text, { risk = false, link = 'any', max = null } = {}) {
  const t = String(text); const body = t.replace(URL_RX, ' '); const why = [];
  for (const [rx, w] of CLAIMS) { const m = body.match(rx); if (m) why.push(`"${m[0]}" (${w})`); }
  const ai = AI_PHRASES.exec(body); if (ai) why.push(`AI-sounding phrase: "${ai[0]}"`);
  const old = RETIRED.exec(body); if (old) why.push(`retired name: "${old[0]}"`);
  if (/[—–]/.test(t)) why.push('a dash used as punctuation (em or en dash)');
  const emoji = (t.match(EMOJI) ?? []).length; if (emoji) why.push(`emoji (${emoji})`);
  if (/(^|\n)[^\n.!?]*\?\s*($|\n)/.test(body)) why.push('a question used as a hook');
  if (/\bit['’]?s not\b[^.\n]{1,60}[,;]\s*it['’]?s\b/i.test(body) || /\bnot just\b[^.\n]{1,60}\bbut\b/i.test(body)) why.push('an "it is not X, it is Y" contrast');
  if (/#\w+/.test(body)) why.push('a hashtag');
  if ((t.match(/!/g) ?? []).length) why.push('an exclamation mark');
  if (risk && !t.includes(RISK)) why.push('the risk line is missing');
  if (link === 'none' && hasLink(t)) why.push('a link in the post that must carry none');
  if (link === 'required' && !/https:\/\/\S+/.test(t)) why.push('the link is missing');
  if (max != null && xLength(t) > max) why.push(`${xLength(t)} characters, over ${max}`);
  return why;
}

// What the Gully Labs Telegram chat lets through (owner 2026-12-28). Pure and tested: no Telegram call, no state.
// Moderation is light: a link by a new member is taken away with a private explanation; only a clear scam is muted, and banned
// when it comes a second time. Which links are ours comes from the registry (lib/hub-data.mjs), never from a list typed here.
import { PROJECTS, UNDER_LABS, CHAT_URL, NEWS_URL } from './hub-data.mjs';
import { LINK } from './links.mjs';
import { LURE_WORDS } from './community.mjs';

// ---- names
const HOMO = { а: 'a', е: 'e', о: 'o', р: 'p', с: 'c', у: 'y', х: 'x', і: 'i', ј: 'j', ѕ: 's', һ: 'h', ԁ: 'd', ս: 'u', ո: 'n', 'ı': 'i', '0': 'o', '1': 'l', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', '|': 'l', '$': 's' };
/** "RоuterHоuse Suppоrt" (Cyrillic о) -> "routerhousesupport" */
export function fold(s) {
  return [...String(s ?? '').normalize('NFKC').toLowerCase()].map((c) => HOMO[c] ?? c).join('').replace(/[^a-z]/g, '').replace(/rn/g, 'm').replace(/vv/g, 'w');
}
// names nobody else has: enough on their own
const OWN = /r[o]?uterh[o]?use|routerhous|ruterhouse|routehouse|gu[il]+ylabs?|gu[il]+ycore|gu[il]+ysupport|gu[il]+yteam|gu[il]+yadmin|swoopads|askzayden|tendrahq|railhaus|caimfeeds|peddleswap|morionhq|oridenhq/;
// ordinary words and short names: only together with a team word
const SHARED = ['zayden', 'cairn', 'morion', 'tendra', 'peddles', 'oriden', 'swoop', 'gully', 'kre'].map(fold);
const TEAM = /support|admin|team|moderator|official|helpdesk|customercare|agent/;
const oneName = (n) => { const f = fold(n); return OWN.test(f) || (TEAM.test(f) && SHARED.some((w) => f.includes(w) || (w === 'gully' && /gu[il]+y/.test(f)))); };
/** a name that passes itself off as one of our teams (look-alike letters folded). admins = the folded names of the real admins */
export const lookAlike = (u, admins = []) => {
  const full = `${u?.first_name ?? ''}${u?.last_name ?? ''}`; if (oneName(full) || oneName(u?.username)) return true;
  const f = fold(full); return f.length >= 5 && admins.includes(f);
};

// ---- links
const list = PROJECTS.flatMap((p) => p.links.map((l) => l.url)).concat(UNDER_LABS.map((u) => u.url), Object.values(LINK).filter((v) => typeof v === 'string'), CHAT_URL, NEWS_URL);
const parse = (u) => { try { return new URL(/^[a-z]+:\/\//i.test(u) ? u : `https://${u}`); } catch { return null; } };
const hostOf = (u) => u.hostname.toLowerCase().replace(/^www\./, '').replace(/^telegram\.(me|dog)$/, 't.me').replace(/^(mobile\.)?twitter\.com$/, 'x.com').replace(/^discord(app)?\.com$/, 'discord.com');
const first = (u) => (u.pathname.split('/')[1] ?? '').toLowerCase();
const SHARED_HOSTS = new Set(['t.me', 'x.com', 'discord.gg', 'discord.com', 'github.com', 'npmjs.com', 'medium.com', 'dev.to', 'hashnode.com', 'youtube.com', 'tiktok.com', 'instagram.com', 'facebook.com', 'bsky.app', 'mastodon.social', 'tumblr.com', 'linktr.ee', 'linkedin.com', 'threads.com', 'reddit.com']);
const OURS = new Set(); const HOSTS = new Set();
for (const s of list) { const u = parse(s); if (!u) continue; const h = hostOf(u); if (SHARED_HOSTS.has(h)) { if (first(u)) OURS.add(`${h}/${first(u)}`); } else HOSTS.add(/substack\.com$/.test(h) ? h : h.split('.').slice(-2).join('.')); }
/** our own hosts and accounts, from the registry */
export const ourHosts = () => [...HOSTS];
export function isOurs(s) {
  const u = parse(s); if (!u || !/^https?:$/.test(u.protocol) || u.username) return false; const h = hostOf(u);
  if (SHARED_HOSTS.has(h)) return OURS.has(`${h}/${first(u)}`);
  return [...HOSTS].some((x) => h === x || h.endsWith(`.${x}`));
}
const BRANDS = [...HOSTS].map((h) => fold(h.split('.').at(-2))).filter((n) => n.length >= 6);
/** a site that passes for one of ours: our name with something added, other letters or another ending */
export const fakeSite = (s) => { const u = parse(s); if (!u || isOurs(s)) return false; const h = hostOf(u); return !SHARED_HOSTS.has(h) && BRANDS.some((b) => fold(h.replace(/\.[a-z]+$/, '')).includes(b)); };
const URLISH = /(?:https?:\/\/|www\.)[^\s<>"')\]]+|\b(?:t|telegram)\.me\/[^\s<>"')\]]+|\b(?:[a-z0-9-]+\.)+(?:com|xyz|io|org|net|app|gg|me|co|ly|link|site|online|finance|exchange|fun|top|vip|live|pro|cc|info|ru|cn|dev|click|shop|money|cash|ai|so|to)\b(?:\/[^\s<>"')\]]*)?/gi;
/** every web address in a message: plain, hidden behind words, or on a button */
export function linksIn(m) {
  const out = [];
  for (const [t, es] of [[m?.text, m?.entities], [m?.caption, m?.caption_entities]]) {
    const s = String(t ?? '').normalize('NFKC'); out.push(...(s.match(URLISH) ?? []));
    for (const e of es ?? []) { if (e.type === 'text_link' && e.url) out.push(e.url); if (e.type === 'url') out.push(String(t ?? '').slice(e.offset, e.offset + e.length)); }
  }
  for (const b of (m?.reply_markup?.inline_keyboard ?? []).flat()) if (b.url) out.push(b.url);
  return [...new Set(out.map((x) => x.replace(/[.,!?;:]+$/, '')).filter(Boolean))];
}
export const hasLink = (m) => linksIn(m).length > 0;
export const isInvite = (s) => { const u = parse(s); if (!u || isOurs(s)) return false; const h = hostOf(u); return h === 't.me' || h === 'discord.gg' || (h === 'discord.com' && first(u) === 'invite') || h === 'wa.me' || h === 'chat.whatsapp.com'; };
export const isForward = (m) => Boolean(m?.forward_origin || m?.forward_from || m?.forward_from_chat || m?.forward_date);
export const hasMedia = (m) => ['photo', 'video', 'animation', 'document', 'audio', 'voice', 'video_note', 'sticker', 'poll', 'contact', 'location', 'story', 'paid_media'].some((k) => m?.[k]);
/** contract addresses in a text: EVM and Solana */
export const addressesIn = (t) => [...new Set([...(String(t).match(/\b0x[0-9a-fA-F]{40}\b/g) ?? []).map((x) => x.toLowerCase()), ...(String(t).match(/\b[1-9A-HJ-NP-Za-km-z]{32,44}\b/g) ?? []).filter((x) => /\d/.test(x) && /[A-Z]/.test(x) && /[a-z]/.test(x))])];

// ---- words
export const SPAM_BIO = /\b(airdrops?|giveaways?|claim|investment|forex|signals?|pump|dm me|whats ?app|recover(y|ing)? (funds|wallets?)|onlyfans|escort|casino|betting|guaranteed (profit|returns?))\b|18\+/i;
export const LURES = new RegExp(`\\b(${LURE_WORDS.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')).join('|')})\\b`, 'i');
const SPAM_BASE = /\b(airdrop|claim (your|now|free)|connect (your )?wallet|seed phrase|recovery phrase|private key|dm me|message me|inbox me|whats ?app|recover(y)? (your )?(funds|wallet)|investment (plan|opportunity)|guaranteed (profit|returns?)|pump signals?|free (crypto|usdt|eth|tokens?))\b/i;
export const SPAM_TEXT = { test: (t) => SPAM_BASE.test(t) || LURES.test(t) };
/** asks people to a private chat or promises money: never a normal question here */
const PULL = /\b((dm|pm|inbox|text|message|contact|write) me|send me a (dm|message)|whats ?app|support agent|recover(y)? (your )?(funds|wallet)|guaranteed (profit|returns?)|investment (plan|opportunity)|pump signals?)\b/i;
export const isQuestion = (t) => { const s = String(t).trim(); return s.split(/\s+/).length >= 3 && (/\?/.test(s) || /^(how|what|why|where|when|who|can|could|does|do|is|are|which|will|should)\b/i.test(s)); };

/**
 * -> null (fine) | { rule, level } for a message of somebody who is not an admin.
 * level: 'remove' (taken away, told why in private) or 'scam' (taken away and muted; a second one is a ban).
 */
export function judge(m, { fresh = false } = {}) {
  const text = `${m?.text ?? ''} ${m?.caption ?? ''}`.normalize('NFKC'); const urls = linksIn(m); const outside = urls.filter((u) => !isOurs(u));
  if (outside.some(fakeSite)) return { rule: 'fake-site', level: 'scam' };
  if (outside.length && SPAM_TEXT.test(text)) return { rule: 'scam-link', level: 'scam' };
  if (outside.some(isInvite)) return { rule: 'invite', level: 'remove' };
  if (PULL.test(text) || (SPAM_TEXT.test(text) && !isQuestion(text))) return { rule: 'scam-words', level: 'remove' };
  if (fresh) {
    if (outside.length) return { rule: 'new-link', level: 'remove' };
    if (isForward(m)) return { rule: 'new-forward', level: 'remove' };
    if (hasMedia(m)) return { rule: 'new-media', level: 'remove' };
    if (addressesIn(text).length) return { rule: 'new-address', level: 'remove' };
  }
  return null;
}
/** what the person reads, in private, when a message was taken away */
export const WHY = {
  'fake-site': 'Your message had a link to a site that looks like one of ours and is not. It was removed.',
  'scam-link': 'Your message looked like a scam and was removed. If that is wrong, the team can see it and will undo it.',
  invite: 'Invites to other groups are not allowed here, so your message was removed.',
  'scam-words': 'Your message had words that scams use, so it was removed. Please write it another way, and keep help in this chat.',
  'new-link': 'In your first 24 hours, links are limited to our own sites. Please post it again without the link.',
  'new-forward': 'In your first 24 hours you cannot forward messages here. Please write it in your own words.',
  'new-media': 'In your first 24 hours you can send text only. Please describe it in words.',
  'new-address': 'In your first 24 hours you cannot post contract addresses. Please ask without it.',
  address: 'That is a lot of contract addresses in a short time, so your message was removed.',
  flood: 'That was a lot of messages at once. You can write again in 10 minutes.',
  channel: 'Please write here as yourself, not as a channel.',
};
/** the same, for the owner's log */
export const LOG_WORDS = { 'fake-site': 'link to a fake copy of our site', 'scam-link': 'scam words with a link', invite: 'invite to another group', 'scam-words': 'scam words', 'new-link': 'link by a new member', 'new-forward': 'forward by a new member', 'new-media': 'media by a new member', 'new-address': 'contract address by a new member', address: 'too many contract addresses', flood: 'too many messages at once', channel: 'written as a channel', lookalike: 'name looks like our team' };
/** -> reason codes for a join request: lookalike (block), admin-name / new-account / spam-bio (hold) */
export function joinSignals(user, bio, { newId = 8_400_000_000, admins = [] } = {}) {
  const r = [];
  if (lookAlike(user)) r.push('lookalike'); else if (lookAlike(user, admins)) r.push('admin-name');
  if (Number(user?.id) >= newId) r.push('new-account');
  if (SPAM_BIO.test(String(bio ?? ''))) r.push('spam-bio');
  return r;
}

// The words, buttons and pictures of the Gully Labs Telegram chat (owner 2026-12-28: one public chat for every product, no topics,
// compact). Products, their order, links and state come from lib/hub-data.mjs, the same list the Discord server is built from.
import fs from 'node:fs';
import { PROJECTS, COMING_SOON, CHAT_URL, NEWS_URL } from './hub-data.mjs';
import { BOT_URL, LOOK, OTHER, OTHER_URL } from './chat-guard-names.mjs';

export { CHAT_URL, NEWS_URL, COMING_SOON, BOT_URL };
export const LABS = PROJECTS.find((p) => p.section === 'server');
export const PRODUCTS = PROJECTS.filter((p) => p.section !== 'server');
export const product = (id) => PRODUCTS.find((p) => p.id === id) ?? null;
/** "tendra", "Swoop", "/help gully core" -> the product, or null */
export function findProduct(word) {
  const w = String(word ?? '').toLowerCase().replace(/[^a-z0-9]/g, ''); if (w.length < 3) return null;
  return PRODUCTS.find((p) => p.id.replace(/-/g, '') === w || p.name.toLowerCase().replace(/[^a-z0-9]/g, '') === w) ?? PRODUCTS.find((p) => p.name.toLowerCase().replace(/[^a-z0-9]/g, '').startsWith(w)) ?? null;
}
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const link = (p, kind) => p.links.find((l) => l.kind === kind)?.url ?? null;
const pairs = (list) => list.reduce((r, b) => { if (!r.length || r.at(-1).length === 2) r.push([]); r.at(-1).push(b); return r; }, []);
/** the picture of a card: assets/tg/<id>.mp4, that product's own animated banner */
export const bannerFile = (id) => new URL(`../assets/tg/${id}.mp4`, import.meta.url);
export const hasBanner = (id) => fs.existsSync(bannerFile(id));

export const NEVER_FIRST = 'We never message you first and never ask for your keys.';
export const DESCRIPTION = `The one chat for everything Gully Labs builds: swaps, payments, price feeds, sign-in and ads.\n\nNews: @${NEWS_URL.split('/').pop()}\nSite: ${new URL(link(LABS, 'site')).hostname}\n\n${NEVER_FIRST}`;
export const REPORT_TOAST = 'To report a message, reply to it with /report. Only the team sees it. Did someone message you first and say they are from our team? It is a scam: block them.';

/** the pinned "Start here": banner, three lines, six buttons in rows of two */
export const welcome = () => LOOK?.welcome(KIT) ?? ({ banner: 'gully-labs', text: `<b>Welcome to Gully Labs</b>\nOne chat for all our products. Ask in public, be kind, no spam.\n${NEVER_FIRST}`,
  buttons: [[{ text: '🧩 Products', callback_data: 'gl:p' }, { text: '📣 News', url: NEWS_URL }], [{ text: '🏠 Website', url: link(LABS, 'site') }, { text: '👾 Discord', url: LABS.invite }], [{ text: '𝕏 X', url: link(LABS, 'x') }, { text: '🛟 Help', callback_data: 'gl:h' }]] });
/** the short hello after somebody joined; one at a time, no name in it */
export const hello = () => LOOK?.hello(KIT) ?? ({ text: 'Welcome. Tell us what you are looking for, or pick a product.', buttons: [[{ text: '🧩 Products', callback_data: 'gl:p' }, { text: '🛟 Help', callback_data: 'gl:h' }], [REPORT]] });
export const label = (p) => (p.state === COMING_SOON ? `${p.name}: ${COMING_SOON}` : p.name);
const REPORT = { text: '🚩 Report', callback_data: 'gl:r' };
/** what a bot with cards of its own builds them from */
const KIT = { PRODUCTS, COMING_SOON, NEWS_URL, NEVER_FIRST, REPORT, label, pairs, site: link(LABS, 'site') };
/** all products, in the registry's order; one that is not live has a row of its own, so its label fits a small phone */
export function products() {
  if (LOOK) return LOOK.products(KIT);
  const live = PRODUCTS.filter((p) => p.state !== COMING_SOON); const soon = PRODUCTS.filter((p) => p.state === COMING_SOON);
  const b = (p) => ({ text: label(p), callback_data: `gl:p:${p.id}` });
  return { banner: 'gully-labs', text: '<b>Our products</b>\nPick one for its site, docs, news and help.', buttons: [...pairs(live.map(b)), ...soon.map((p) => [b(p)]), [{ text: '🛟 Help', callback_data: 'gl:h' }, REPORT]] };
}
const KIND = { site: ['🏠', 'Website'], app: ['🚀', 'App'], docs: ['📚', 'Docs'], status: ['🟢', 'Status'], telegram: ['📣', 'News'], x: ["𝕏", "X"], bot: ['🤖', 'Bot'] };
export function productCard(p) {
  const links = Object.entries(KIND).filter(([k]) => link(p, k)).map(([k, [e, n]]) => ({ text: `${e} ${n}`, url: link(p, k) }));
  return { banner: p.id, text: `<b>${esc(label(p))}</b>\n${esc(p.about ?? p.line)}`, buttons: [...pairs([...links, { text: '🛟 Help', callback_data: `gl:h:${p.id}` }]), [{ text: '🧩 All products', callback_data: 'gl:p' }, REPORT]] };
}
export function help(p = null) {
  if (!p && LOOK) return LOOK.help(KIT);
  if (!p) return { banner: 'gully-labs', text: `<b>Help</b>\nAsk here, in public. Say which product it is about and what happened.\nNever post a private key or a seed phrase. ${NEVER_FIRST}`, buttons: [...pairs(PRODUCTS.map((x) => ({ text: x.name, callback_data: `gl:h:${x.id}` }))), [{ text: '🧩 Products', callback_data: 'gl:p' }, REPORT]] };
  const links = ['docs', 'status', 'site'].filter((k) => link(p, k)).map((k) => ({ text: `${KIND[k][0]} ${KIND[k][1]}`, url: link(p, k) }));
  return { banner: p.id, text: `<b>Help with ${esc(p.name)}</b>${p.state === COMING_SOON ? ` (${COMING_SOON})` : ''}\nAsk here, in public. Start with “${esc(p.name)}”, then what you did and what you saw.\nNever post a private key or a seed phrase. ${NEVER_FIRST}`, buttons: [...pairs(links), [{ text: `🧩 ${p.name}`, callback_data: `gl:p:${p.id}` }, REPORT]] };
}
/** a card by its button: p | p:<id> | h | h:<id>, and the extra ones of LOOK; null = not one of ours */
export function cardFor(key) {
  if (Object.hasOwn(LOOK?.more ?? {}, key)) return LOOK.more[key](KIT);
  const m = /^(p|h)(?:[:-]([a-z0-9-]{2,30}))?$/.exec(String(key)); if (!m) return null;
  const p = m[2] ? product(m[2]) : null; if (m[2] && !p) return null;
  return m[1] === 'p' ? (p ? productCard(p) : products()) : help(p);
}
export const REMINDER = 'Thanks for asking. Answers come here, in this chat. Nobody from the team will message you privately.';

// ---- the join check, in the bot's private chat
export const TAP = ['🏠', '🔑', '📈', '🧭', '🚀', '🛠'];
const SAFE = 'This check is one tap. It never asks for a wallet, a login code, a download or a command to run. If something does, it is not us.';
export const check = (ask, { options = TAP, again = false, waiting = false } = {}) => ({
  ...(LOOK ? LOOK.check(ask, { again, waiting }) : { text: `<b>Join the Gully Labs chat</b>\n${again ? 'That was not it. ' : waiting ? 'Your request is still open. ' : ''}Tap the ${ask} below to show you are a person.\n\n${SAFE}` }),
  buttons: [options.slice(0, 3), options.slice(3)].map((row) => row.map((e) => ({ text: e, callback_data: `jg:${TAP.indexOf(e)}` }))) });
export const JOINED = `<b>You are in.</b>\nFor your first 24 hours you can send text only: no links, media or forwards.\n${NEVER_FIRST}`;
/** the words after the check, with the way into the chat */
export const joined = (url, menu = false) => ({ ...(LOOK?.joined ?? { text: JOINED }), buttons: [[...(url ? [{ text: '💬 Open the chat', url, ...(LOOK ? { style: 'primary' } : {}) }] : []), ...(menu ? [{ text: '🧩 Products', callback_data: 'gl:p' }] : [])]] });
export const HELD = 'Thanks. A person from the team looks at your request. Nobody will message you about it.';
/** this bot's check, after the other bot took over the chat */
export const moved = () => ({ text: `<b>The check is with @${OTHER} now</b>\nOpen it and tap Start. Your request stays open.\n\n${SAFE}`, buttons: [[{ text: '💬 Open the check', url: `${OTHER_URL}?start=join` }]] });

// The public Telegram chat of Gully Labs, t.me/GullyLabsChat (owner 2026-12-28: "one chat for all gully labs like on discord", no
// topics, compact, safe). One flat chat for every product; the words and buttons are in lib/tg-chat-cards.mjs, what is let through
// in lib/tg-chat-guard.mjs, the products in lib/hub-data.mjs (the registry, the same list as the Discord server).
//
// Set-up (admin -> Bot -> Telegram group -> Dry run -> Apply; idempotent):
//   checks Topics off, Approve new members on, Only members can write on, the bot's four rights, and names every other admin bot
//   (one bot guards the chat, never two); sets the description, the member rights and the command menu; posts the welcome ONCE,
//   pins it and edits it in place from then on; tidies what the old topics left behind. Telegram never says that somebody deleted it, so
//   Apply and an hourly look ask (welcomeState): gone = posted and pinned again, no clear answer = never a second one.
// In the chat: Products and Help answer in a message only the person who tapped can see (Bot API ephemeral messages), so the chat
//   stays quiet; when Telegram refuses that, the button opens the bot's private chat on the same card. No message ever carries a
//   thread id and no code here can make a topic.
// Join check, all inside Telegram: chat_join_request -> a DM with six pictures, tap the named one -> then account signals:
//     pass     -> approveChatJoinRequest, 24 h of text only (restrictChatMember until_date)
//     doubtful -> held for the owner (admin "Join requests": Approve / Decline / Decline and ban)
//     no check within 24 h -> declined. A look-alike of one of our teams is declined at once.
//   The check page of the app (POST /internal/tg/join) still works for whoever has it open.
// News: @GullyLabsNews reaches the chat by Telegram's own link (channel -> Discussion). Those copies are never moderated; Telegram pins
//   each one, the bot unpins it, the welcome stays pinned. This service never copies a post into the chat itself.
// Two bots know this chat, one guards it (owner 2026-12-28; lib/chat-guard-names.mjs). passive() = the other one guards: this copy
//   follows the chat and writes down what it WOULD do (view().watch), and no call of it changes anything there: every write to the chat
//   and every message of the join check stops in api / tell below. release() gives the records to the other bot, take() receives them.
// Privacy: per person only the Telegram user id, the decision, short reason codes and times are kept, and dropped after 30 days
//   (join rows) or 60 days (joined / wrote again after a week). No names, bios or messages are stored.
import crypto from 'node:crypto';
import { telegramMenu } from './commands.mjs';
import { reachFirst, sleep, withRetry } from './tg.mjs';
import { audit } from './store.mjs';
import { verifyInitData } from './swaps.mjs';
import * as Card from './tg-chat-cards.mjs';
import { createCards, markup, noAnswer } from './tg-video-card.mjs';
import { BOT, OTHER, OTHER_URL, ADMIN_PAGE } from './chat-guard-names.mjs';
import { joinSignals, lookAlike, judge, fold, addressesIn, isQuestion, WHY, LOG_WORDS } from './tg-chat-guard.mjs';

export * from './tg-chat-guard.mjs';
export { Card };
export const JOIN_TTL_MS = 24 * 3600_000;
export const REMIND_MS = 10 * 60_000;
/** the way in that needs no request: opens the bot's check first (t.me/<bot>?start=join) */
export const JOIN_START_URL = `${Card.BOT_URL}?start=join`;
export const INVITE_TTL_S = 3600;
export const NEW_MEMBER_MS = 24 * 3600_000;
export const KEEP_MS = 30 * 24 * 3600_000;
export const INIT_MAX_AGE_S = 600;
export const MIN_TAP_MS = 700;
export const HELLO_GAP_MS = 10 * 60_000;
export const HELLO_TTL_MS = 60 * 60_000;
export const UNANSWERED_MS = 4 * 3600_000;
/** the records that go from one guard to the other. Not in it: file ids and the command menu (each bot has its own) */
export const HAND_OVER = ['join', 'newbies', 'people', 'strikes', 'reports', 'questions', 'reminded', 'counts', 'log', 'hello', 'helloAt', 'card', 'autoPins', 'ideas', 'done', 'toldNoNews'];
/** records older than this are not taken: the chat has moved on since */
export const HAND_OVER_MAX_AGE_MS = 60_000;
const DAY = 24 * 3600_000; const WEEK = 7 * DAY;
const TAP = Card.TAP;

/** the owner's taps that connect the news channel, and what to do when nobody knows if the welcome is up */
export const NEWS_TAPS = `Telegram > @${Card.NEWS_URL.split('/').pop()} > tap its name > Edit > Discussion > Gully Labs Community > Link Group. Its posts then arrive in the chat by themselves.`;
export const UNCLEAR = 'The welcome may be up or not. Look in the chat and delete it if it is there. Then press Apply twice, at least 10 seconds apart: the first time only shows this text.';
const WELCOME_EVERY_MS = 3600_000; const ASK_GAP_MS = 10_000; const ASK_TTL_MS = 3600_000;
/** the records of the pinned welcome: two copies of a service that save the same file keep the ones with the higher welcomeRev */
export const WELCOME_FIELDS = ['welcomeRev', 'welcome', 'welcomeMissing', 'welcomeUnclear', 'welcomeBack', 'welcomeCheckedAt', 'welcomeSeenAt', 'toldDeleted', 'toldMissing', 'oldWelcome'];
export const NO_ANSWER = 'Telegram did not answer, try again';
/** the fewest rights that run the chat; anything more is named in the set-up so the owner can switch it off */
export const RIGHTS = [['can_pin_messages', 'Pin messages'], ['can_delete_messages', 'Delete messages'], ['can_restrict_members', 'Ban users'], ['can_invite_users', 'Invite users via link']];
const EXTRA = { can_change_info: 'Change group info', can_promote_members: 'Add new admins', can_manage_topics: 'Manage topics', can_manage_video_chats: 'Manage video chats', can_post_stories: 'Post stories', can_edit_stories: 'Edit stories', can_delete_stories: 'Delete stories', can_manage_tags: 'Manage member tags', can_send_welcome_messages: 'Send welcome messages', is_anonymous: 'Remain anonymous' };
/** the bot's own rights in the group -> null when fine, else the plain-words reason. getMe / getChatMember results are api.read answers.
 *  A failed read is never "not an admin": no answer = "Telegram did not answer"; an error from Telegram says what it said. */
export function botRights(me, m) {
  if (!me?.ok) return me?.net ? NO_ANSWER : `Telegram would not tell who the bot is: ${me?.description ?? 'unknown error'}`;
  if (!m?.ok) return m?.net ? NO_ANSWER : /not enough rights|user not found|participant/i.test(m?.description ?? '') ? 'The bot is not an admin of the group' : `Telegram refused to show the bot's rights: ${m?.description ?? 'unknown error'}`;
  const st = m.result?.status;
  if (st === 'creator') return null;
  if (st !== 'administrator') return 'The bot is not an admin of the group';
  const missing = RIGHTS.filter(([k]) => m.result[k] !== true).map(([, l]) => l);
  return missing.length ? `The bot needs: ${missing.join(', ')}` : null;
}
export const extraRights = (m) => Object.entries(EXTRA).filter(([k]) => m?.[k] === true).map(([, l]) => l);
/** Products and Help are asked in a message only the bot sees; /report stays an ordinary reply (and is deleted at once) */
export const GROUP_COMMANDS = telegramMenu('communityGroup').map((c) => (c.command === 'report' ? c : { ...c, is_ephemeral: true })); // from the ONE command registry (commands.json)
/** 24 h after joining: text only (Telegram lifts it at until_date) */
export const NEWBIE_PERMS = { can_send_messages: true, can_send_audios: false, can_send_documents: false, can_send_photos: false, can_send_videos: false, can_send_video_notes: false, can_send_voice_notes: false, can_send_polls: false, can_send_other_messages: false, can_add_web_page_previews: false, can_change_info: false, can_invite_users: false, can_pin_messages: false, can_manage_topics: false };
export const MUTED = Object.fromEntries(Object.keys(NEWBIE_PERMS).map((k) => [k, false]));
/** what no member may do; what they may send is the owner's choice and stays as it is */
export const NEVER_MEMBERS = ['can_change_info', 'can_invite_users', 'can_pin_messages', 'can_manage_topics'];
const ptHour = (t) => Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', hourCycle: 'h23' }).format(new Date(t)));

export function createTgGroup({ state, api: rawApi, wait = sleep, pace = 1100, persist = () => {}, now = Date.now, log = () => {}, killed = () => false, token = () => null, files = {}, newId = 8_400_000_000, opsAlert = null, later = (fn, ms) => { setTimeout(fn, ms).unref?.(); }, passive = () => false, covering = () => false, saveNow = null }) {
  const g = (state.tgGroup ??= {}); saveNow ??= () => { persist(); return true; };
  // Telegram flood control (owner 2026-12-14): every send waits the retry_after Telegram names and tries again, at most 3 tries and
  // 150 s of waiting in set-up (2 tries, 8 s elsewhere); set-up sends are spaced.
  let setupMode = false;
  const opts = () => (setupMode ? { tries: 3, capMs: 150_000, wait, log } : { tries: 2, capMs: 8_000, wait, log });
  // the other bot guards: a write to the chat is written down, not sent. Reads, answers to a tap and private cards go through
  const stopped = (m, p) => passive() && !/^get/.test(m) && String(p?.chat_id ?? p?.scope?.chat_id ?? '') === String(g.chatId ?? NaN);
  const would = (what) => { const w = (g.watch ??= { since: iso(now()), n: {}, last: [] }); w.n[what] = (w.n[what] ?? 0) + 1; w.last.push({ at: iso(now()), what }); if (w.last.length > 100) w.last.splice(0, w.last.length - 100); persist(); return null; };
  const api = {
    call: async (m, p) => (stopped(m, p) ? would(m) : withRetry(() => rawApi.call(m, p), opts())),
    upload: async (m, f, ...r) => (stopped(m, f) ? would(m) : withRetry(() => rawApi.upload(m, f, ...r), opts())),
  };
  /** a message of the join check or a decision, to one person: only the guard writes it */
  const tell = async (dm, c) => (passive() ? would('message to a person') : sendCard({ chat_id: dm }, c));
  /** a read that did not reach Telegram (network blip, timeout, flood wait) is tried once more before it counts as a failure */
  async function readRetry(method, params) {
    let r = await rawApi.read(method, params);
    if (!r.ok && (r.net || r.retryAfter)) { await wait(r.retryAfter ? Math.min(30, r.retryAfter) * 1000 + 500 : 1500); r = await rawApi.read(method, params); }
    return r;
  }
  const spaced = async () => { if (setupMode && pace > 0) await wait(pace); };
  g.join ??= {}; g.newbies ??= {}; g.reports ??= []; g.files ??= {}; g.people ??= {}; g.reminded ??= {}; g.questions ??= []; g.strikes ??= {}; g.log ??= []; g.autoPins ??= {};
  g.counts ??= { requests: 0, approved: 0, held: 0, declined: 0, blocked: 0 };
  const hash = (o) => crypto.createHash('sha256').update(JSON.stringify(o)).digest('hex').slice(0, 16);
  const uidKey = (id) => String(id);
  const count = (k) => { if (!passive()) g.counts[k] = (g.counts[k] ?? 0) + 1; };
  const iso = (t) => new Date(t).toISOString();
  /** every action goes to the audit log; with `words` also to the short log the owner reads on the group page */
  const act = (by, what, detail = {}, words = null) => { if (passive()) { if (words) would(words); return; } audit(state, by, what, detail, now()); if (words) { g.log.push({ at: iso(now()), what: words, ...(detail.uid ? { uid: detail.uid } : {}) }); if (g.log.length > 200) g.log.splice(0, g.log.length - 200); } };
  const alertOwner = (text) => { if (passive()) return; Promise.resolve(opsAlert?.(`Gully Labs chat: ${text}`)).catch(() => {}); };
  const rate = new Map();
  // t = when it happened: a late or replayed message counts at the time it was written, not at the time it reached us
  const allow = (k, n, ms = 3600_000, t = now()) => { const a = (rate.get(k) ?? []).filter((x) => Math.abs(t - x) < ms); if (a.length >= n) { rate.set(k, a); return false; } a.push(t); rate.set(k, a); if (rate.size > 5000) rate.delete(rate.keys().next().value); return true; };
  const groupUrl = () => (g.username ? `https://t.me/${g.username}` : null);
  const isHere = (chat) => Boolean(g.chatId) && String(chat?.id) === String(g.chatId);

  // ------------------------------------------------------------------ sending a card
  // lib/tg-video-card.mjs: the video once, then Telegram's file id; a still picture or the words alone when it cannot be sent
  const { banner, sendCard, editCard } = createCards({ api, file: files.banner ?? null, have: g.files, persist, log: (t) => log(`group: ${t}`) });
  /** words only one member sees. Telegram does not promise that they arrive: nothing important may depend on it */
  const whisper = (uid, text, m = null) => api.call('sendMessage', { chat_id: g.chatId, ephemeral_message_parameters: { receiver_user_id: Number(uid) }, ...(m?.ephemeral_message_id ? { reply_parameters: { ephemeral_message_id: m.ephemeral_message_id } } : {}), text, parse_mode: 'HTML', reply_markup: { inline_keyboard: [[{ text: '🚩 Report', callback_data: 'gl:r' }]] } }).catch((e) => { log(`group: a private line was not delivered (${e.description ?? e.message})`); return null; });
  /** an ordinary message of which only the newest stays (slot = hello | card) */
  async function onlyOne(slot, c) {
    const old = g[slot]?.mid; const m = await sendCard({ chat_id: g.chatId, disable_notification: true }, c);
    if (!m?.message_id) return m; g[slot] = { mid: m.message_id, at: now() }; persist();
    if (old) await api.call('deleteMessage', { chat_id: g.chatId, message_id: old }).catch(() => {});
    return m;
  }

  // ------------------------------------------------------------------ set-up
  /** a message a person deleted. Every other refusal, or no answer, says nothing about it */
  const GONE = /message to edit not found|MESSAGE_ID_INVALID/i;
  const reason = (e) => String(e.description || (e.notSent ? e.message : NO_ANSWER)).slice(0, 120);
  /** is our welcome still in the chat? Telegram tells a bot nothing when somebody deletes a message, and a bot cannot read one. Pinned on top = there;
   *  otherwise its own buttons are set once more, which changes nothing ("not modified"). -> 'there' | 'gone' | the reason why nobody knows */
  async function welcomeState(pinned) {
    if (pinned && pinned === g.welcome.mid) return 'there';
    try { await api.call('editMessageReplyMarkup', { chat_id: g.chatId, message_id: g.welcome.mid, reply_markup: markup(Card.welcome()) }); return 'there'; } catch (e) { return /not modified/i.test(e.description ?? '') ? 'there' : GONE.test(e.description ?? '') ? 'gone' : reason(e); }
  }
  // The records of the welcome have a number that only grows: two copies of this service (a deploy) never write an older one over a newer one.
  const noted = () => { g.welcomeRev = (g.welcomeRev ?? 0) + 1; persist(); };
  /** on the disk before anything is asked of Telegram. false = not saved, or another copy of this service is at it: then nothing is sent */
  const onDisk = () => { noted(); if (saveNow() !== false) return true; g.welcomeRev = 0; return false; };
  const lost = () => { g.welcomeMissing ??= { at: now(), mid: g.welcome?.mid ?? null }; delete g.welcome; noted(); };
  const seen = () => { g.welcomeSeenAt = now(); if (g.welcomeMissing) { delete g.welcomeMissing; noted(); } persist(); };
  /** -> null | why it could not be pinned */
  async function pinIt() {
    try { await api.call('pinChatMessage', { chat_id: g.chatId, message_id: g.welcome.mid, disable_notification: true }); if (g.welcome.pinned !== true) { g.welcome.pinned = true; noted(); } return null; } catch (e) { return reason(e); }
  }
  /** by: 'check' (every hour) and 'chat guard' go on by themselves; anybody else is a person who pressed Apply. pinned = the message on top of the chat now */
  async function pinWelcome({ dry, by = 'admin', pinned = null }) {
    const what = 'the pinned welcome'; const c = Card.welcome(); const b = banner(c.banner); const h = hash([c, b?.sha ?? null]); const W = g.welcome; const alone = by === 'check' || by === 'chat guard';
    if (covering()) return { what, action: 'skip', why: `the welcome of @${OTHER} stays up while @${BOT} only stands in` };
    const up = async (action, why) => { seen(); if (g.welcome.pinned === true || dry) return { what, action, why }; const no = await pinIt(); return no ? { what, action: 'failed', why: `it is there, but not pinned: ${no}` } : { what, action: 'update', why: 'pinned again' }; };
    if (W?.mid && W.hash === h) {
      if (dry && passive()) return { what, action: 'keep' };
      const s = await welcomeState(pinned); if (s === 'there') return up('keep');
      if (s !== 'gone') return { what, action: 'failed', why: `not checked: ${s}` }; lost();
    }
    if (dry) return { what, action: g.welcome?.mid ? 'update' : 'create', why: g.welcome?.mid ? 'edited in place' : `${g.welcomeMissing?.mid ? 'missing, somebody deleted it in Telegram; ' : ''}posted once and pinned; buttons: ${c.buttons.flat().map((x) => x.text).join(', ')}` };
    await spaced();
    if (g.welcome?.mid) {
      try { await editCard('editMessageMedia', { chat_id: g.chatId, message_id: W.mid }, c); g.welcome = { ...W, hash: h }; noted(); return await up('update', 'edited in place'); }
      catch (e) { if (/not modified/i.test(e.description ?? '')) { g.welcome = { ...W, hash: h }; noted(); return up('keep'); } if (!GONE.test(e.description ?? '')) return { what, action: 'failed', why: reason(e) }; lost(); }
    }
    // a send without a clear answer may be up: only a person who has looked says "send it again", not two quick taps and not the Apply of another day
    const unsure = (say) => { if (say && g.welcomeUnclear && !g.welcomeUnclear.told) { g.welcomeUnclear.told = now(); noted(); alertOwner(`Telegram gave no clear answer when the welcome was posted. ${UNCLEAR}`); } return { what, action: 'failed', why: UNCLEAR }; };
    if (g.welcomeUnclear) {
      if (alone) return unsure(now() - g.welcomeUnclear.at > 120_000); /* younger: another copy of this service may be sending it right now */ const ago = now() - (g.welcomeUnclear.asked ?? 0);
      if (ago < ASK_GAP_MS || ago > ASK_TTL_MS) { if (ago > ASK_TTL_MS) { g.welcomeUnclear.asked = now(); noted(); } return unsure(false); }
    }
    const backs = (g.welcomeBack ?? []).filter((t) => now() - t < DAY);
    if (by === 'check' && backs.length >= 3) { if (!g.toldDeleted) { g.toldDeleted = now(); noted(); alertOwner('the pinned welcome keeps being deleted: it was put back three times in a day and is gone again. Somebody with the right to delete messages, or another bot, removes it. Look at Group > Recent actions, then press Apply in the admin (Bot, Telegram group).'); } return { what, action: 'failed', why: 'deleted again and again' }; }
    const no = (why) => { if (alone && !g.toldMissing) { g.toldMissing = now(); noted(); alertOwner(`the pinned welcome is missing and could not be put back: ${why}. It is tried again every hour.`); } return { what, action: 'failed', why }; };
    const back = g.welcomeMissing?.mid; const before = g.welcomeUnclear; let m;
    try { await reachFirst(rawApi); } catch (e) { return no(reason(e)); }
    g.welcomeUnclear = { at: now() }; if (!onDisk()) { if (before) g.welcomeUnclear = before; else delete g.welcomeUnclear; return { what, action: 'failed', why: 'the records could not be saved, or another copy of this service is posting it: nothing was sent' }; }
    try { m = await sendCard({ chat_id: g.chatId, disable_notification: true }, c); } catch (e) { if (noAnswer(e)) return unsure(true); delete g.welcomeUnclear; noted(); return no(reason(e)); }
    if (!m?.message_id) { delete g.welcomeUnclear; noted(); return { what, action: 'create', why: 'dry sending mode: nothing was sent' }; }
    g.welcome = { mid: m.message_id, hash: h, of: g.welcomeUnclear?.at }; delete g.welcomeUnclear; delete g.welcomeMissing; delete g.toldMissing; g.welcomeCheckedAt = now(); if (back) g.welcomeBack = [...backs, now()]; if (!backs.length) delete g.toldDeleted;
    // written before the pin: a failed pin never leads to a second copy. Cannot be written (the chat was handed over meanwhile): nobody would know of it, so it goes again
    if (!onDisk()) { const gone = await api.call('deleteMessage', { chat_id: g.chatId, message_id: m.message_id }).then(() => true, () => false); if (gone) { delete g.welcome; g.welcomeMissing = { at: now(), mid: null }; return { what, action: 'failed', why: 'posted, but it could not be written down, so it was taken away again' }; } }
    seen();
    const bad = await pinIt(); if (back) alertOwner(`the pinned welcome was deleted in Telegram. It is posted${bad ? `, but not pinned: ${bad}` : ' and pinned again'}.`);
    return bad ? { what, action: 'failed', why: `posted, not pinned: ${bad}` } : { what, action: 'create', why: back ? 'it was missing: posted and pinned again' : 'posted and pinned' };
  }
  /** the welcome of the bot that guarded before: taken away only when ours is up */
  async function dropOld() { if (!g.oldWelcome || g.welcome?.pinned !== true || covering()) return false; await api.call('deleteMessage', { chat_id: g.chatId, message_id: g.oldWelcome }).catch(() => {}); delete g.oldWelcome; noted(); return true; }
  const newsStep = (linked) => (linked ? { what: 'the news channel', action: 'keep' } : { what: 'the news channel', action: 'failed', why: NEWS_TAPS });

  async function setup({ dry = true, by = 'admin' } = {}) {
    const steps = []; const out = (s) => { steps.push(s); return s; };
    const target = g.chatId ?? g.candidate?.chatId ?? null;
    if (!dry && passive()) { out({ what: 'the group', action: 'failed', why: `@${OTHER} guards this chat. Set-up is its job.` }); g.setup = { dry, at: iso(now()), steps, by }; persist(); return g.setup; }
    setupMode = !dry;
    const done = () => { setupMode = false; g.setup = { dry, at: iso(now()), steps, by }; persist(); for (const s of steps) if (s.action === 'failed') log(`telegram group set-up: ${s.what}: ${s.why ?? ''}`); act(by, dry ? 'tg_group_dry_run' : 'tg_group_apply', { failed: steps.filter((s) => s.action === 'failed').length }); return g.setup; };
    if (!target) { out({ what: 'the group', action: 'failed', why: `Add @${BOT} to the group as an admin, then run the dry run again.` }); return done(); }
    const c = await readRetry('getChat', { chat_id: target });
    if (!c.ok) { out({ what: 'the group', action: 'failed', why: c.net ? NO_ANSWER : `Telegram: ${c.description}` }); return done(); }
    const chat = c.result; const bad = [];
    if (chat.type !== 'supergroup') bad.push('It is not a public group');
    if (chat.is_forum) bad.push('Topics are on: turn Topics off in the group settings (one chat for all products)');
    if (!chat.join_by_request) bad.push('Approve new members is off: turn it on (Group type)');
    if (!chat.join_to_send_messages) bad.push('Only members can write is off: turn it on (Group type), so comments under the news come from members only');
    const me = await readRetry('getMe');
    const m = me.ok ? await readRetry('getChatMember', { chat_id: target, user_id: me.result.id }) : me;
    const rights = botRights(me, m); if (rights) bad.push(rights);
    out({ what: `the group "${String(chat.title ?? '').slice(0, 60)}"`, action: bad.length ? 'failed' : 'keep', why: bad.join('. ') || 'Topics off, Approve new members on, members only, bot rights in place' });
    if (bad.length) return done();
    if (!dry) { g.chatId = chat.id; keepChat(chat); persist(); } else if (isHere(chat)) { keepChat(chat); persist(); } // the page shows the chat as it was just read

    // one bot guards the chat: any other admin bot is the owner's to dismiss (a bot cannot take away rights it did not give). The bot that
    // stands by for this one keeps its rights: it takes over when this one loses them
    const ad = await readRetry('getChatAdministrators', { chat_id: target, return_bots: true });
    if (!ad.ok) out({ what: 'other admin bots', action: 'failed', why: ad.net ? NO_ANSWER : `Telegram: ${ad.description}` });
    else { const others = ad.result.filter((x) => x.user?.is_bot && x.user.id !== me.result.id && String(x.user.username).toLowerCase() !== OTHER.toLowerCase()).map((x) => `@${x.user.username}`); out({ what: 'other admin bots', action: others.length ? 'failed' : 'keep', why: others.length ? `Group > Administrators > ${others.join(', ')} > Dismiss admin. One bot guards the chat.` : 'none' }); }
    const extra = extraRights(m.result); const mayInfo = m.result.can_change_info === true || m.result.status === 'creator';

    const step = async (what, same, run, why = undefined) => {
      if (same) return out({ what, action: 'keep' }); if (dry) return out({ what, action: 'update', why });
      try { await spaced(); await run(); return out({ what, action: 'update', why }); } catch (e) { return out({ what, action: 'failed', why: String(e.description ?? e.message).slice(0, 120) }); }
    };
    if (chat.description !== Card.DESCRIPTION && !mayInfo) out({ what: 'the description', action: 'failed', why: `The bot may not change it. Paste it in Edit > Description: ${Card.DESCRIPTION}` });
    else await step('the description', chat.description === Card.DESCRIPTION, () => api.call('setChatDescription', { chat_id: g.chatId, description: Card.DESCRIPTION }));
    if (chat.photo || !files.photo) out({ what: 'the picture', action: 'keep' }); else if (!mayInfo) out({ what: 'the picture', action: 'failed', why: 'The group has no picture and the bot may not set it' });
    else await step('the picture', false, () => api.upload('setChatPhoto', { chat_id: g.chatId }, 'photo', files.photo, 'image/png', 'gully-labs.png'));
    const perms = chat.permissions ?? {}; const open = NEVER_MEMBERS.filter((k) => perms[k] === true);
    await step('what members may do', !open.length, () => api.call('setChatPermissions', { chat_id: g.chatId, use_independent_chat_permissions: true, permissions: { ...perms, ...Object.fromEntries(NEVER_MEMBERS.map((k) => [k, false])) } }), 'no change of info, no invites or bots, no pinning');

    const cmdHash = hash([GROUP_COMMANDS]);
    await step('the command menu', g.cmdHash === cmdHash, async () => { await api.call('setMyCommands', { commands: GROUP_COMMANDS, scope: { type: 'chat', chat_id: g.chatId } }); g.cmdHash = cmdHash; persist(); }, GROUP_COMMANDS.map((x) => `/${x.command}`).join(' '));
    out(await pinWelcome({ dry, by, pinned: chat.pinned_message?.message_id }));
    out(newsStep(chat.linked_chat_id != null));
    if (!dry && (await dropOld())) { out({ what: 'the welcome of the bot before', action: 'update', why: 'deleted' }); }

    // what the topics left behind: our own "topic created" lines and the records of the old cards
    const old = Object.values(g.topics ?? {}).map((t) => t.id).filter(Boolean);
    if (g.topics || g.pins) {
      if (dry) out({ what: 'what the old topics left', action: 'update', why: `${old.length} of our own lines, deleted where Telegram allows it` });
      else {
        let gone = 0; for (const id of old) { try { await api.call('deleteMessage', { chat_id: g.chatId, message_id: id }); gone += 1; } catch { /* already gone, or a line Telegram keeps */ } }
        for (const k of ['topics', 'pins', 'live', 'generalName']) delete g[k]; persist(); out({ what: 'what the old topics left', action: 'update', why: `${gone} of ${old.length} lines deleted; the rest were gone already or Telegram keeps them` });
      }
    }
    if (extra.length) out({ what: 'rights the bot does not need', action: 'skip', why: `Group > Administrators > @${me.result.username ?? BOT}: switch off ${extra.join(', ')}` });
    return done();
  }

  // ------------------------------------------------------------------ Products, Help, Report
  async function onCard(q) {
    const answer = (x = {}) => api.call('answerCallbackQuery', { callback_query_id: q.id, ...x }).catch(() => {});
    const uid = q.from?.id; const msg = q.message; const key = String(q.data).slice(3);
    if (!uid || !msg?.chat) { await answer(); return true; }
    if (!allow(`gl${uid}`, 40, 600_000)) { await answer({ text: 'One moment, please. Too many taps.' }); return true; }
    if (key === 'r') { await answer({ text: Card.REPORT_TOAST, show_alert: true }); return true; }
    const c = Card.cardFor(key); if (!c) { await answer(); return true; }
    if (msg.chat.type === 'private') { try { await editCard('editMessageMedia', { chat_id: msg.chat.id, message_id: msg.message_id }, c); } catch (e) { if (!/not modified/i.test(e.description ?? '')) await sendCard({ chat_id: msg.chat.id }, c).catch(() => {}); } await answer(); return true; }
    if (!isHere(msg.chat)) { await answer(); return true; }
    try {
      if (msg.ephemeral_message_id) await editCard('editEphemeralMessageMedia', { chat_id: g.chatId, receiver_user_id: uid, ephemeral_message_id: msg.ephemeral_message_id }, c);
      else await sendCard({ chat_id: g.chatId, ephemeral_message_parameters: { callback_query_id: q.id } }, c);
      await answer();
    } catch (e) { if (/not modified/i.test(e.description ?? '')) { await answer(); return true; } log(`group card: ${e.description ?? e.message}`); await answer({ url: `${Card.BOT_URL}?start=gl-${key.replace(':', '-')}` }); }
    return true;
  }
  /** the same card in the bot's private chat: t.me/<bot>?start=gl-p-tendra, /products */
  const startCard = (chatId, key) => { const c = Card.cardFor(key); return c ? sendCard({ chat_id: chatId }, c) : null; };

  // ------------------------------------------------------------------ join check
  function toOwner(what, uid, reasons, via = {}) { act('tg-group', what, { uid, reasons: reasons.join(','), ...via }, `Join request held: ${reasons.join(', ')}`); alertOwner(`a join request is waiting for you on ${ADMIN_PAGE}. Reasons: ${reasons.join(', ')}`); }
  const pick = () => TAP[crypto.randomInt(TAP.length)];
  const shuffled = () => TAP.map((e) => [crypto.randomInt(1_000_000), e]).sort((a, b) => a[0] - b[0]).map(([, e]) => e);
  async function sendCheck(uid, extra = {}) {
    const e = g.join[uid]; e.ask = pick(); e.askedAt = now(); persist();
    return tell(e.dm, Card.check(e.ask, { options: shuffled(), ...extra })).catch((x) => { log(`join DM failed: ${x.description ?? x.message}`); return null; });
  }
  async function onJoinRequest(r) {
    if (!isHere(r.chat)) return false;
    const uid = uidKey(r.from?.id); if (!uid || r.from?.is_bot) return true;
    if (!allow(`j${uid}`, 3, DAY)) { act('tg-group', 'tg_join_rate_limited', { uid }); return true; }
    count('requests');
    const reasons = joinSignals(r.from, r.bio, { newId, admins: await adminNames() });
    if (reasons.includes('lookalike')) {
      await api.call('declineChatJoinRequest', { chat_id: g.chatId, user_id: r.from.id }).catch(() => {});
      g.join[uid] = { at: now(), status: 'blocked', reasons }; count('blocked'); persist();
      act('tg-group', 'tg_join_blocked', { uid, reasons: reasons.join(',') }, 'Join request declined: the name looks like our team'); return true;
    }
    g.join[uid] = { at: now(), status: 'asked', reasons, tries: 0, dm: r.user_chat_id ?? r.from.id, path: 'request' };
    count('viaRequest'); act('tg-group', 'tg_join_asked', { uid, reasons: reasons.join(',') || '-' });
    await sendCheck(uid); return true;
  }

  /** a single-use invite link (one person, one hour) for people who did the check BEFORE asking */
  async function inviteFor(uid) {
    const r = await api.call('createChatInviteLink', { chat_id: g.chatId, member_limit: 1, expire_date: Math.floor(now() / 1000) + INVITE_TTL_S, name: `check ${uid}`.slice(0, 32) });
    return r?.invite_link ?? null;
  }
  /** the check passed: approve the pending request, or (verified first) issue the single-use invite link */
  async function admit(uid, by) {
    const e = g.join[uid];
    if (e.path === 'direct') {
      const url = await inviteFor(uid); e.status = 'approved'; e.decidedAt = now(); delete e.ask; count('approved'); persist(); act(by, 'tg_join_invited', { uid });
      return { state: 'approved', inviteUrl: url, startUrl: url ?? groupUrl() };
    }
    return approve(uid, by);
  }
  /** a person verified first (bot /start join, or the page with no request): a row for them, signals from their own initData */
  function openDirect(uid, user) {
    const e = (g.join[uid] = { at: now(), status: 'asked', path: 'direct', reasons: joinSignals(user ?? { id: Number(uid) }, '', { newId }), ask: pick(), tries: 0, dm: Number(uid) });
    count('viaDirect'); persist(); return e;
  }
  /** /start join or /join in the bot's private chat: the check opens at once */
  async function startDirect(uid, chat) {
    if (!g.chatId) return null;
    if (passive()) return sendCard({ chat_id: chat }, Card.moved());
    const k = uidKey(uid); const e = g.join[k];
    if (e?.status === 'held') return api.call('sendMessage', { chat_id: chat, text: Card.HELD });
    if (e?.status === 'blocked') return api.call('sendMessage', { chat_id: chat, text: 'This account cannot join the chat.' });
    if (e?.status !== 'asked') openDirect(k, { id: Number(k) }); g.join[k].dm = chat;
    return sendCheck(k);
  }
  /** a tap on the check: signed by Telegram from the same user id that asked. "jg:ok" is the button of an older message */
  async function onCheck(q) {
    const uid = uidKey(q.from?.id); const e = g.join[uid];
    const answer = (text) => api.call('answerCallbackQuery', { callback_query_id: q.id, ...(text ? { text, show_alert: true } : {}) }).catch(() => {});
    if (passive()) { // a check this bot sent before the other one took the chat: it goes on there
      await answer(); const c = Card.moved();
      try { await editCard('editMessageMedia', { chat_id: q.message.chat.id, message_id: q.message.message_id }, c); } catch { await sendCard({ chat_id: q.from.id }, c).catch(() => {}); }
      return true;
    }
    if (!e || !['asked', 'held', 'approved'].includes(e.status)) { await answer('There is no open request from this account. Ask to join the chat again.'); return true; }
    if (e.status === 'approved') { await answer('You are in.'); return true; }
    if (e.status === 'held') { await answer(Card.HELD); return true; }
    if (!allow(`v${uid}`, 20)) { await answer('Too many tries. Wait a minute.'); return true; }
    const show = async (extra) => {
      e.ask = pick(); e.askedAt = now(); persist(); const c = Card.check(e.ask, { options: shuffled(), ...extra });
      try { await editCard('editMessageMedia', { chat_id: q.message.chat.id, message_id: q.message.message_id }, c); } catch { await sendCard({ chat_id: q.message?.chat?.id ?? e.dm }, c).catch(() => {}); }
    };
    const tapped = TAP[Number(/^jg:(\d)$/.exec(String(q.data))?.[1] ?? NaN)];
    if (!tapped) { await answer(); await show({}); return true; }
    count('viaCallback');
    if (tapped !== e.ask) {
      e.tries = (e.tries ?? 0) + 1; persist();
      if (e.tries >= 3) { await answer('That did not match three times. You can ask to join again later.'); await decline(uid, 'tg-group', { why: 'tap check failed 3 times' }); return true; }
      await answer(); await show({ again: true }); return true;
    }
    if (e.askedAt && now() - e.askedAt < MIN_TAP_MS && !e.reasons.includes('fast')) e.reasons.push('fast');
    if (e.reasons.length) {
      e.status = 'held'; e.heldAt = now(); delete e.ask; count('held'); persist(); toOwner('tg_join_held', uid, e.reasons, { via: 'callback' });
      await answer(Card.HELD); return true;
    }
    try {
      const r = await admit(uid, 'tg-group'); await answer();
      if (r.inviteUrl) await sendCard({ chat_id: q.message?.chat?.id ?? e.dm }, Card.joined(r.inviteUrl)).catch(() => {});
    } catch (x) { await answer(`Telegram did not accept it (${String(x.description ?? x.message).slice(0, 60)}). Try again in a minute.`); }
    return true;
  }
  const callback = (q) => (String(q.data).startsWith('gl:') ? onCard(q) : onCheck(q));

  const limitNew = (uid) => api.call('restrictChatMember', { chat_id: g.chatId, user_id: Number(uid), permissions: NEWBIE_PERMS, use_independent_chat_permissions: true, until_date: Math.floor((now() + NEW_MEMBER_MS) / 1000) }).catch((x) => log(`newbie limits not set: ${x.description ?? x.message}`));
  const arrived = (uid) => { g.newbies[uid] = now(); g.people[uid] ??= { j: now() }; };
  async function approve(uid, by) {
    const e = g.join[uid];
    await api.call('approveChatJoinRequest', { chat_id: g.chatId, user_id: Number(uid) });
    e.status = 'approved'; e.decidedAt = now(); delete e.ask; count('approved'); arrived(uid);
    await limitNew(uid); persist(); act(by, 'tg_join_approved', { uid }, 'New member let in');
    const start = groupUrl();
    if (e.dm) await sendCard({ chat_id: e.dm }, Card.joined(start, true)).catch(() => {});
    return { state: 'approved', startUrl: start };
  }
  async function decline(uid, by, { ban = false, why = 'declined' } = {}) {
    const e = g.join[uid] ?? (g.join[uid] = { at: now() });
    await api.call('declineChatJoinRequest', { chat_id: g.chatId, user_id: Number(uid) }).catch(() => {});
    if (ban) await api.call('banChatMember', { chat_id: g.chatId, user_id: Number(uid) }).catch(() => {});
    e.status = ban ? 'blocked' : 'declined'; e.decidedAt = now(); delete e.ask; count(ban ? 'blocked' : 'declined'); persist();
    act(by, ban ? 'tg_join_banned' : 'tg_join_declined', { uid, why }, `Join request ${ban ? 'declined and banned' : 'declined'}: ${why}`);
    return { state: e.status };
  }

  /** POST /internal/tg/join { initData, pick? } -> { status, body } */
  async function verifyJoin({ initData, pick } = {}) {
    const v = verifyInitData(String(initData ?? ''), token(), { now: now(), maxAgeSec: INIT_MAX_AGE_S });
    if (passive()) return { status: 409, body: { error: `The check moved to @${OTHER}. Open ${OTHER_URL}?start=join` } };
    if (!v) return { status: 403, body: { error: 'Open this page from the button the bot sent you (the link works for 10 minutes).' } };
    if (!allow(`v${v.userId}`, 20)) return { status: 429, body: { error: 'Too many tries. Wait a minute.' } };
    let e = g.join[v.userId];
    if ((!e || e.status === 'declined') && g.chatId) e = openDirect(v.userId, v.user); // verified first: no request yet
    if (!e || !['asked', 'held', 'approved'].includes(e.status)) return { status: 404, body: { error: 'There is no open request to join from this account. Ask to join the group again.' } };
    if (e.status === 'approved') return { status: 200, body: { state: 'approved', startUrl: groupUrl() } };
    if (e.status === 'held') return { status: 200, body: { state: 'held' } };
    if (now() - e.at > JOIN_TTL_MS) { await decline(v.userId, 'tg-group', { why: 'timeout' }); return { status: 410, body: { error: 'This request has ended. Ask to join again.' } }; }
    if (pick == null) { e.shownAt = now(); persist(); return { status: 200, body: { state: 'ask', ask: e.ask, options: [...TAP].sort(() => crypto.randomInt(3) - 1) } }; }
    if (!e.shownAt) return { status: 400, body: { error: 'Load the page again.' } };
    if (String(pick) !== e.ask) {
      e.tries = (e.tries ?? 0) + 1; persist();
      if (e.tries >= 3) { await decline(v.userId, 'tg-group', { why: 'tap check failed 3 times' }); return { status: 403, body: { error: 'That did not match three times. Ask to join again later.' } }; }
      e.ask = TAP[crypto.randomInt(TAP.length)]; e.shownAt = now(); persist();
      return { status: 200, body: { state: 'ask', again: true, ask: e.ask, options: [...TAP].sort(() => crypto.randomInt(3) - 1) } };
    }
    if (now() - e.shownAt < MIN_TAP_MS && !e.reasons.includes('fast')) e.reasons.push('fast');
    if (e.reasons.length) {
      e.status = 'held'; e.heldAt = now(); delete e.ask; count('held'); persist();
      toOwner('tg_join_held', v.userId, e.reasons);
      if (e.dm) await api.call('sendMessage', { chat_id: e.dm, text: Card.HELD }).catch(() => {});
      return { status: 200, body: { state: 'held' } };
    }
    return { status: 200, body: await admit(v.userId, 'tg-group') };
  }

  /** the owner's decision on a held request: approve | decline | ban */
  async function decide({ uid, action, by }) {
    const k = uidKey(uid); const e = g.join[k];
    if (!/^\d{4,16}$/.test(k) || !e || e.status !== 'held') return { status: 404, body: { error: 'No held request for this user.' } };
    if (passive()) return { status: 409, body: { error: `@${OTHER} guards the chat. Decide it there.` } };
    if (!g.chatId) return { status: 409, body: { error: 'Run the group set-up first.' } };
    try {
      if (action === 'approve') return { status: 200, body: await admit(k, by) };
      if (action === 'decline' || action === 'ban') return { status: 200, body: await decline(k, by, { ban: action === 'ban', why: 'owner' }) };
    } catch (x) { return { status: 502, body: { error: `Telegram: ${String(x.description ?? x.message).slice(0, 120)}` } }; }
    return { status: 400, body: { error: 'action is approve, decline or ban' } };
  }

  // ------------------------------------------------------------------ every minute
  const keepChat = (chat) => { g.title = String(chat.title ?? '').slice(0, 80); g.username = chat.username ?? null; g.linked = chat.linked_chat_id ?? null; };
  let chatAt = 0; let names = { at: 0, list: [] };
  /** the folded names of the real admins, kept in memory only */
  async function adminNames() {
    if (g.chatId && now() - names.at > 3600_000) { const r = await rawApi.read('getChatAdministrators', { chat_id: g.chatId }); names = { at: now(), list: r.ok ? r.result.filter((x) => !x.user?.is_bot).map((x) => fold(`${x.user.first_name ?? ''}${x.user.last_name ?? ''}`)).filter((n) => n.length >= 5) : names.list }; }
    return names.list;
  }
  const unpin = (id) => api.call('unpinChatMessage', { chat_id: g.chatId, message_id: id }).catch(() => {});
  async function sweep() {
    const t = now();
    for (const [uid, e] of Object.entries(g.join)) {
      if (e.status === 'asked' && passive()) { if (t - e.at > JOIN_TTL_MS) { e.status = 'declined'; e.decidedAt = t; persist(); } } // the other bot ends it; ours is only the record
      else if (e.status === 'asked' && g.chatId && !killed()) {
        if (e.recheck) { delete e.recheck; persist(); await sendCheck(uid, { waiting: true }); continue; } // taken over from the other bot
        if (t - e.at > JOIN_TTL_MS) {
          const dm = e.dm; await decline(uid, 'tg-group', { why: 'no check within 24 hours' });
          if (dm) await api.call('sendMessage', { chat_id: dm, text: 'Your request to join the Gully Labs chat ended without the check. Tap below to try again.', reply_markup: { inline_keyboard: [[{ text: '💬 Join the chat', url: JOIN_START_URL }]] } }).catch(() => {});
        } else if (!e.nudges && t - e.at > REMIND_MS) { e.nudges = 1; count('nudged'); persist(); if (e.dm) await sendCheck(uid, { waiting: true }); }
      } else if (e.status !== 'asked' && e.status !== 'held' && t - (e.decidedAt ?? e.at) > KEEP_MS) { delete g.join[uid]; persist(); }
    }
    for (const [uid, at] of Object.entries(g.newbies)) if (t - at > NEW_MEMBER_MS) { delete g.newbies[uid]; persist(); }
    for (const [uid, p] of Object.entries(g.people)) if (t - p.j > 60 * DAY) { delete g.people[uid]; persist(); }
    for (const [uid, s] of Object.entries(g.strikes)) if (t - s.at > KEEP_MS) { delete g.strikes[uid]; persist(); }
    for (const [uid, at] of Object.entries(g.reminded)) if (t - at > 180 * DAY) { delete g.reminded[uid]; persist(); }
    if (g.reports.length > 50) { g.reports.splice(0, g.reports.length - 50); persist(); }
    if (g.questions.length && t - g.questions[0].at > KEEP_MS) { g.questions = g.questions.filter((x) => t - x.at <= KEEP_MS); persist(); }
    if (!g.chatId || killed() || passive()) return;
    if (g.hello && t - g.hello.at > HELLO_TTL_MS) { await api.call('deleteMessage', { chat_id: g.chatId, message_id: g.hello.mid }).catch(() => {}); delete g.hello; persist(); }
    if (g.card && t - g.card.at > HELLO_TTL_MS) { await api.call('deleteMessage', { chat_id: g.chatId, message_id: g.card.mid }).catch(() => {}); delete g.card; persist(); }
    for (const [id, at] of Object.entries(g.autoPins)) { await unpin(Number(id)); if (t - at > 120_000) delete g.autoPins[id]; persist(); }
    // a question nobody answered for 4 hours goes to the owner once, between 9 AM and 6 PM Pacific
    const h = ptHour(t); if (h >= 9 && h < 18) { const late = g.questions.filter((x) => !x.done && !x.told && t - x.at > UNANSWERED_MS); if (late.length) { for (const x of late) x.told = true; persist(); alertOwner(`${late.length === 1 ? 'a question has' : `${late.length} questions have`} no answer after 4 hours: ${late.slice(0, 5).map((x) => x.link).join(' ')}`); } }
    // the group as it is now: a renamed group never leaves a dead link behind, and the welcome stays the pinned message
    if (t - chatAt > 600_000) {
      chatAt = t; const r = await rawApi.read('getChat', { chat_id: g.chatId }); if (!r.ok) return;
      const was = `${g.title}|${g.username}|${g.linked}`; keepChat(r.result); if (was !== `${g.title}|${g.username}|${g.linked}`) persist();
      const top = r.result.pinned_message; if (top?.is_automatic_forward) await unpin(top.message_id);
      if (g.linked == null && !g.toldNoNews) { g.toldNoNews = t; persist(); alertOwner(`no news channel is connected to the group, so no news arrives there. ${NEWS_TAPS}`); } else if (g.linked != null && g.toldNoNews) { delete g.toldNoNews; persist(); }
      const had = g.welcome?.mid;
      if ((had || g.welcomeMissing) && !covering() && t - (g.welcomeCheckedAt ?? 0) >= WELCOME_EVERY_MS) {
        g.welcomeCheckedAt = t; persist();
        if (had && had === top?.message_id) { if (g.welcome.pinned !== true) { g.welcome.pinned = true; noted(); } seen(); }
        else { const s = await pinWelcome({ dry: false, by: 'check', pinned: top?.message_id }); if (s.action === 'failed') log(`the welcome: ${s.why}`); }
        await dropOld();
      }
      if (had && had === g.welcome?.mid && !top) await pinIt();
    }
  }

  // ------------------------------------------------------------------ in the chat
  const adminCache = new Map();
  async function isAdmin(uid) {
    const h = adminCache.get(uid); if (h && now() - h.at < 300_000) return h.v;
    let v = false; try { const m = await api.call('getChatMember', { chat_id: g.chatId, user_id: uid }); v = ['administrator', 'creator'].includes(m?.status); } catch { v = false; }
    adminCache.set(uid, { v, at: now() }); return v;
  }
  const msgLink = (m) => (g.username ? `https://t.me/${g.username}/${m.message_id}` : `https://t.me/c/${String(g.chatId).replace(/^-100/, '')}/${m.message_id}`);
  const drop = (id) => (id ? api.call('deleteMessage', { chat_id: g.chatId, message_id: id }).catch(() => {}) : null);
  const mute = (uid, ms) => api.call('restrictChatMember', { chat_id: g.chatId, user_id: Number(uid), permissions: MUTED, use_independent_chat_permissions: true, ...(ms ? { until_date: Math.floor((now() + ms) / 1000) } : {}) }).catch((e) => log(`mute failed: ${e.description ?? e.message}`));
  const AUDIT = { flood: 'tg_flood_muted', lookalike: 'tg_lookalike_blocked', channel: 'tg_channel_message_removed' };
  async function remove(m, rule, level = 'remove') {
    if (passive()) { would(`Message removed: ${LOG_WORDS[rule]}`); return true; } // no strike: only the guard counts them
    if ((g.done ??= []).includes(m.message_id)) return true; g.done.push(m.message_id); if (g.done.length > 100) g.done.shift(); // seen twice around a hand-over: one strike, not two
    const uid = uidKey(m.from?.id); await drop(m.message_id); count('removed');
    let did = 'removed';
    if (level === 'scam') {
      const s = (g.strikes[uid] ??= { n: 0, at: now() }); s.n += 1; s.at = now(); s.scam = (s.scam ?? 0) + 1;
      if (s.scam >= 2) { await api.call('banChatMember', { chat_id: g.chatId, user_id: Number(uid) }).catch(() => {}); did = 'removed, and the account is banned (second scam)'; count('blocked'); } else { await mute(uid, DAY); did = 'removed, and the account is muted for a day'; }
      alertOwner(`a message was ${did}: ${LOG_WORDS[rule]}. If that was wrong: Group > Members > lift the limit.`);
    } else if (rule === 'flood') { await mute(uid, 600_000); did = 'removed, and muted for 10 minutes'; }
    else if (rule !== 'channel') { const s = (g.strikes[uid] ??= { n: 0, at: now() }); if (now() - s.at > DAY) s.n = 0; s.n += 1; s.at = now(); if (s.n >= 4) { await mute(uid, 3600_000); did = 'removed, and muted for an hour (fourth time in a day)'; } }
    act('tg-group', AUDIT[rule] ?? (level === 'scam' ? 'tg_scam_removed' : rule.startsWith('new-') ? 'tg_newbie_link_removed' : 'tg_spam_removed'), { uid, rule }, `Message ${did}: ${LOG_WORDS[rule]}`); persist();
    if (WHY[rule] && m.from && !m.from.is_bot && allow(`w${uid}`, 5)) await whisper(m.from.id, WHY[rule], m);
    return true;
  }

  /** true = the message was taken away (or was a line of Telegram's own); also asked for commands and for edited messages */
  async function guard(m, { edited = false } = {}) {
    if (!isHere(m?.chat)) return false;
    if (m.is_automatic_forward) { // a post of our linked news channel: never moderated, and not left pinned
      if (!edited && !passive()) { g.autoPins[m.message_id] = now(); persist(); await unpin(m.message_id); later(() => unpin(m.message_id), 4000); }
      return true;
    }
    if (m.sender_chat) { if (isHere(m.sender_chat) || String(m.sender_chat.id) === String(g.linked)) return false; return remove(m, 'channel'); }
    if (!m.from || m.from.is_bot) return false;
    const uid = uidKey(m.from.id); const fresh = Boolean(g.newbies[uid]) && now() - g.newbies[uid] < NEW_MEMBER_MS;
    const look = lookAlike(m.from); let v = look ? { rule: 'lookalike' } : judge(m, { fresh });
    if (!v && !edited) {
      const text = String(m.text ?? m.caption ?? '').trim().toLowerCase(); const at = m.date > 0 ? Math.min(now(), m.date * 1000) : now();
      if (!allow(`f${uid}`, 7, 10_000, at) || (text.length > 3 && !allow(`s${uid}:${hash(text)}`, 3, 300_000, at))) v = { rule: 'flood' };
      else if (addressesIn(text).length) { let n = 0; for (const a of addressesIn(m.text ?? m.caption)) if (!allow(`a${uid}`, 3, 3600_000, at) || !allow(`a:${a}`, 5, 3600_000, at)) n += 1; if (n) v = { rule: 'address' }; }
    }
    if (!v) return false;
    if (await isAdmin(m.from.id)) return false;
    if (v.rule === 'lookalike' && !passive() && !g.done?.includes(m.message_id)) { await mute(uid); count('blocked'); await remove(m, 'lookalike'); alertOwner('a member with a name that looks like our team was muted.'); return true; }
    return remove(m, v.rule, v.level);
  }

  async function greet() {
    if (killed() || passive() || (g.helloAt && now() - g.helloAt < HELLO_GAP_MS)) return; g.helloAt = now();
    await onlyOne('hello', Card.hello()).catch((e) => log(`welcome line: ${e.description ?? e.message}`));
  }
  const SERVICE = ['new_chat_members', 'left_chat_member', 'pinned_message', 'new_chat_title', 'new_chat_photo', 'forum_topic_created', 'forum_topic_closed', 'forum_topic_edited'];
  async function onMessage(m) {
    if (!isHere(m.chat)) return false;
    if (Array.isArray(m.new_chat_members)) { for (const u of m.new_chat_members) { const k = uidKey(u.id); if (!u.is_bot && !g.newbies[k] && g.join[k]?.status !== 'approved') arrived(k); } persist(); }
    if (SERVICE.some((k) => m[k])) { await drop(m.message_id); return true; } // Telegram's own lines (joined, left, pinned) are noise here
    if (await guard(m)) return true;
    if (!m.from || m.from.is_bot || m.sender_chat) { if (isHere(m.sender_chat)) answered(m, true); return true; }
    const uid = uidKey(m.from.id); const p = g.people[uid]; if (p && !p.a && now() - p.j >= WEEK) { p.a = true; persist(); }
    const text = String(m.text ?? m.caption ?? '').trim(); const admin = await isAdmin(m.from.id);
    if (answered(m, admin)) return true;
    const toPerson = m.reply_to_message && !m.reply_to_message.is_automatic_forward && !m.reply_to_message.from?.is_bot && uidKey(m.reply_to_message.from?.id) !== uid;
    if (!admin && !toPerson && isQuestion(text) && !g.questions.some((x) => x.id === m.message_id)) {
      g.questions.push({ id: m.message_id, uid, at: now(), link: msgLink(m) }); if (g.questions.length > 500) g.questions.shift(); persist();
      if (!g.reminded[uid] && !passive()) { g.reminded[uid] = now(); persist(); await whisper(m.from.id, Card.REMINDER); }
    }
    return true;
  }
  /** a reply by somebody else answers that question; an admin's next message without a reply answers the newest open one */
  function answered(m, admin) {
    const r = m.reply_to_message; const uid = uidKey(m.from?.id); const open = g.questions.filter((x) => !x.done && (admin || x.uid !== uid));
    const hit = r ? open.find((x) => x.id === r.message_id) : admin ? open.filter((x) => now() - x.at < DAY).at(-1) : null; if (!hit) return false;
    hit.done = now(); persist(); return true;
  }

  async function onMemberUpdate(u) {
    if (!isHere(u.chat)) return false;
    const user = u.new_chat_member?.user; const uid = uidKey(user?.id); const was = u.old_chat_member?.status; const is = u.new_chat_member?.status; adminCache.delete(user?.id);
    if (user && ['left', 'kicked'].includes(was) && ['member', 'restricted'].includes(is) && !user.is_bot) {
      const e = g.join[uid]; if (e && ['asked', 'held'].includes(e.status)) { e.status = 'approved'; e.decidedAt = now(); delete e.ask; persist(); } // let in by an admin by hand, or by the other bot
      const known = Boolean(g.newbies[uid]); if (!known) { arrived(uid); persist(); await limitNew(uid); } if (passive()) return true;
      if (lookAlike(user) && !(await isAdmin(Number(uid)))) { await mute(uid); count('blocked'); act('tg-group', 'tg_lookalike_blocked', { uid }, 'New member muted: the name looks like our team'); alertOwner('a new member with a name that looks like our team was muted.'); return true; }
      await greet();
    }
    return true;
  }

  /** the chat's own commands. Everything else typed here stays unanswered: other bots' and RouterHouse's own commands live in private */
  async function command(cmd, m, rest = '') {
    if (!isHere(m.chat)) return undefined;
    if (passive()) return null; // the other bot answers here
    if (cmd === 'report') {
      const r = m.reply_to_message; await drop(m.message_id);
      if (!r) { await whisper(m.from.id, Card.REPORT_TOAST, m); return null; }
      if (!allow(`r${m.from.id}`, 5)) return null;
      g.reports.push({ at: iso(now()), link: msgLink(r), by: uidKey(m.from.id), about: uidKey(r.from?.id) });
      act('tg-group', 'tg_report', { link: msgLink(r) }, 'A member reported a message'); persist(); alertOwner(`a message was reported ${msgLink(r)}`);
      await whisper(m.from.id, 'Thank you. The team looks at it.', m); return null;
    }
    if (!['products', 'help', 'support', 'start'].includes(cmd) || !allow(`gl${m.from.id}`, 40, 600_000)) return null;
    const p = Card.findProduct(rest); const c = Card.cardFor(`${cmd === 'products' ? 'p' : 'h'}${p ? `:${p.id}` : ''}`);
    await drop(m.message_id);
    try { return await sendCard({ chat_id: g.chatId, ephemeral_message_parameters: { receiver_user_id: m.from.id }, ...(m.ephemeral_message_id ? { reply_parameters: { ephemeral_message_id: m.ephemeral_message_id } } : {}) }, c); }
    catch (e) { log(`group command: ${e.description ?? e.message}`); return onlyOne('card', c).catch(() => null); }
  }

  /** -> true when the chat handled the update */
  async function onUpdate(u) {
    const mcm = u.my_chat_member;
    if (mcm && mcm.chat?.type === 'supergroup' && ['member', 'administrator'].includes(mcm.new_chat_member?.status)) {
      const ours = !g.chatId && `https://t.me/${mcm.chat.username ?? ''}`.toLowerCase() === Card.CHAT_URL.toLowerCase();
      if (ours) { g.candidate = { chatId: mcm.chat.id, title: String(mcm.chat.title ?? '').slice(0, 80), at: iso(now()) }; persist(); act('tg-group', 'tg_group_seen', { title: g.candidate.title }); }
      return ours || isHere(mcm.chat);
    }
    if (!g.chatId) return false;
    if (u.chat_join_request) return onJoinRequest(u.chat_join_request);
    if (u.chat_member) return onMemberUpdate(u.chat_member);
    if (u.edited_message) { await guard(u.edited_message, { edited: true }); return isHere(u.edited_message.chat); }
    if (u.message) return onMessage(u.message);
    return false;
  }

  // ------------------------------------------------------------------ one guard to the other
  const copy = (o) => JSON.parse(JSON.stringify(o));
  /** the records for the other bot, read after this one stopped (passive() is true already) */
  const release = () => ({ v: 1, at: now(), from: BOT, chatId: g.chatId ?? null, welcome: g.welcome?.mid ?? null, state: copy(Object.fromEntries(HAND_OVER.filter((k) => g[k] !== undefined).map((k) => [k, g[k]]))) });
  /** ours has to go up when this bot guards for good; a set-up that could not post it is followed by the hourly look */
  const due = () => { g.welcomeMissing = { at: now(), mid: null }; if (g.welcomeUnclear) delete g.welcomeUnclear.told; delete g.welcomeCheckedAt; noted(); };
  /** the records of the other bot become ours. Throws with the reason, and then nothing was changed */
  function take(doc) {
    if (doc?.v !== 1 || doc.from !== OTHER || !doc.state || typeof doc.state !== 'object') throw new Error(`These are not records of @${OTHER}`);
    if (!g.chatId || String(doc.chatId) !== String(g.chatId)) throw new Error('These records are of another chat');
    if (!(now() - doc.at >= -15_000 && now() - doc.at <= HAND_OVER_MAX_AGE_MS)) throw new Error('These records are too old: release again');
    for (const k of HAND_OVER) if (doc.state[k] !== undefined) g[k] = copy(doc.state[k]);
    if (doc.welcome) g.oldWelcome = doc.welcome; delete g.welcome; due(); delete g.cmdHash; started();
  }
  /** this bot starts to act: open checks go out again under its name with a full day to answer, and nothing it only watched counts as a flood */
  function started() {
    for (const e of Object.values(g.join)) if (e.status === 'asked') { e.recheck = true; e.at = now(); e.tries = 0; delete e.nudges; delete e.ask; }
    rate.clear(); adminCache.clear(); delete g.watch; persist();
  }
  /** the other bot acts from here. Without a list of its own this bot would show its general menu in the chat, and nobody would answer
   *  it there: one command stays, /help, and the other bot answers it */
  const stoppedHere = () => { delete g.cmdHash; for (const k of ['welcomeBack', 'toldDeleted', 'toldMissing']) delete g[k]; noted(); return rawApi.call('setMyCommands', { commands: GROUP_COMMANDS.filter((c) => c.command === 'help').map(({ command, description }) => ({ command, description })), scope: { type: 'chat', chat_id: g.chatId } }).catch(() => null); };
  /** the other bot's welcome is up (mid = null: ours is gone) or is to be taken away once ours is up */
  const replaces = (mid) => { delete g.welcome; delete g.welcomeUnclear; due(); if (mid) g.oldWelcome = mid; else delete g.oldWelcome; noted(); };
  /** the chat this copy looks after, learned from its public address before any set-up */
  function know(chat) { if (g.chatId || !chat?.id) return; g.chatId = chat.id; keepChat(chat); persist(); }

  /** what the owner reads on the group page: counts only, nobody's profile */
  function numbers() {
    const t = now(); const P = Object.values(g.people); const old = P.filter((p) => t - p.j >= WEEK); const Q = g.questions; const mins = Q.filter((q) => q.done).map((q) => Math.round((q.done - q.at) / 60_000)).sort((a, b) => a - b);
    return { new7d: P.filter((p) => t - p.j < WEEK).length, new30d: P.filter((p) => t - p.j < 30 * DAY).length, afterWeek: { of: old.length, active: old.filter((p) => p.a).length }, questions: { asked: Q.length, answered: mins.length, medianMinutes: mins.length ? mins[Math.floor(mins.length / 2)] : null } };
  }
  /** the last set-up as the page shows it. What changed in Telegram since then is said, not the "keep" of that day */
  const welcomeNow = () => (passive() || covering() ? 'other bot' : g.welcomeUnclear ? 'unclear' : !g.welcome?.mid ? 'missing' : g.welcome.pinned === true ? 'there' : 'not pinned');
  function setupNow() {
    if (!g.setup || !g.chatId || passive()) return g.setup ?? null; const w = welcomeNow(); const bad = { unclear: ['not sure it is there', UNCLEAR], missing: ['missing', g.toldDeleted ? 'It keeps being deleted in Telegram. Look at Group > Recent actions, then press Apply.' : 'It is not in the chat. The bot puts it up within the hour, or press Apply.'], 'not pinned': ['not pinned', 'It is in the chat, but Telegram did not let the bot pin it. It is tried again within the hour, or press Apply.'] }[w];
    const steps = g.setup.steps; if (!steps.length || steps[0].action === 'failed') return g.setup; // the group itself was not right: nothing after it was read
    const mine = (s) => (s.what === 'the pinned welcome' && (s.action === 'failed' || (g.setup.dry && s.action !== 'keep')) && w === 'there' && (g.welcomeSeenAt ?? 0) > Date.parse(g.setup.at) ? { what: s.what, action: 'keep' } : s);
    const never = !g.welcomeMissing && w === 'missing'; // before the first Apply nothing is missing: the plan says "posted once and pinned"
    return { ...g.setup, steps: [...steps.filter((s) => s.what !== 'the news channel').map(mine).filter((s) => s && !(bad && !never && s.what === 'the pinned welcome')), ...(bad && !never ? [{ what: `Welcome message: ${bad[0]}`, action: 'failed', why: bad[1] }] : []), g.linked != null ? newsStep(true) : { ...newsStep(false), what: 'News channel: not connected' }] };
  }
  function view() {
    const held = Object.entries(g.join).filter(([, e]) => e.status === 'held').map(([uid, e]) => ({ uid, at: iso(e.heldAt ?? e.at), reasons: e.reasons ?? [] }));
    return {
      set: Boolean(g.chatId), title: g.title ?? null, link: groupUrl(), newsLinked: g.linked != null, candidate: g.chatId ? null : g.candidate ?? null, pins: g.welcome?.mid ? ['welcome'] : [], welcome: welcomeNow(), topics: [],
      counts: { ...g.counts, waiting: Object.values(g.join).filter((e) => e.status === 'asked').length }, held,
      pending: Object.entries(g.join).filter(([, e]) => e.status === 'asked').map(([uid, e]) => ({ uid, ageMin: Math.floor((now() - e.at) / 60_000), nudges: e.nudges ?? 0, path: e.path ?? 'request' })),
      paths: { direct: g.counts.viaDirect ?? 0, request: g.counts.viaRequest ?? 0, callback: g.counts.viaCallback ?? 0 },
      numbers: numbers(), unanswered: g.questions.filter((x) => !x.done && now() - x.at > UNANSWERED_MS).slice(-20).reverse().map((x) => ({ at: iso(x.at), link: x.link })), log: g.log.slice(-50).reverse(),
      watch: g.watch ? { since: g.watch.since, n: { ...g.watch.n }, last: g.watch.last.slice(-30).reverse() } : null, ideas: (g.ideas ?? []).slice(-50).reverse(), reports: g.reports.slice(-20).reverse().map((r) => ({ at: r.at, link: r.link })), setup: setupNow(),
    };
  }

  return { setup, onUpdate, guard, command, verifyJoin, callback, startDirect, startCard, decide, sweep, view, groupUrl, release, take, started, stoppedHere, replaces, know, get chatId() { return g.chatId ?? null; } };
}

/** the pictures: each product's banner, and the official mark for a group that has no picture */
export const groupFiles = (assets, path) => ({ banner: (id) => path.join(assets, 'tg', `${id}.mp4`), photo: path.join(assets, 'discord/hub/mark-gully-labs.png') });

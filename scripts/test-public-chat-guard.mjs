// Every behaviour of the chat's guard, as @GullyLabsBot runs it: the tests of @routerhousebot's copy (gully-ops l3/routerhouse-bot/tests/
// tg-group.test.mjs), on this side's files, name and pictures. Fake Telegram; nothing is sent.
// The public Gully Labs chat on Telegram (server/public-chat/lib/tg-group.mjs, tg-chat-cards.mjs, tg-chat-guard.mjs): set-up (dry run / apply, the welcome
// posted once), Products and Help for every product, the join check, the 24 h newcomer limits, the guard, news posts from the linked
// channel, reports, the owner's numbers, and that no message ever carries a thread id.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Card, REMIND_MS, JOIN_START_URL, createTgGroup, groupFiles, joinSignals, lookAlike, fold, hasLink, linksIn, isOurs, fakeSite, judge, isQuestion, addressesIn, botRights, extraRights, WHY, LOG_WORDS, SPAM_TEXT, LURES, GROUP_COMMANDS, NEWBIE_PERMS, JOIN_TTL_MS, NEW_MEMBER_MS, HELLO_GAP_MS, HELLO_TTL_MS, UNANSWERED_MS } from '../server/public-chat/lib/tg-group.mjs';
import { LINK } from '../server/public-chat/lib/links.mjs';

const TOKEN = '123456:TEST-token';
const GROUP = -1001234567890; const NEWS = -1009999999999; const DAY = 24 * 3600_000;
const ASSETS = path.join(path.dirname(fileURLToPath(import.meta.url)), '../server/public-chat/assets');
function initData(user, { at = Math.floor(Date.now() / 1000), token = TOKEN, tamper = false } = {}) {
  const p = new URLSearchParams({ auth_date: String(at), query_id: 'AAE', user: JSON.stringify(user) });
  const dcs = [...p.entries()].map(([k, v]) => `${k}=${v}`).sort().join('\n');
  const secret = crypto.createHmac('sha256', 'WebAppData').update(token).digest();
  p.set('hash', crypto.createHmac('sha256', secret).update(dcs).digest('hex'));
  if (tamper) p.set('user', JSON.stringify({ ...user, id: user.id + 1 }));
  return p.toString();
}


const GOOD = { id: GROUP, type: 'supergroup', join_by_request: true, join_to_send_messages: true, title: 'Gully Labs Community', username: 'GullyLabsChat', linked_chat_id: NEWS, description: 'old', photo: { small_file_id: 'x' }, permissions: { can_send_messages: true, can_send_photos: true, can_invite_users: false } };
const FOUR = { status: 'administrator', can_pin_messages: true, can_delete_messages: true, can_restrict_members: true, can_invite_users: true };
function fakeApi({ chat = {}, me = {}, admins = [], fail = {} } = {}) {
  const calls = []; let mid = 100; const deleted = new Set();
  const api = {
    deleted, vanish(id) { deleted.add(id); if (api.chat.pinned_message?.message_id === id) delete api.chat.pinned_message; }, // somebody deleted it in the app: the bot is told nothing
    calls, chat: { ...GOOD, ...chat }, fail,
    named: (m) => calls.filter((c) => c.method === m),
    async call(method, params = {}) {
      calls.push({ method, params }); const f = api.fail[method]; const why = typeof f === 'function' ? f(params) : f; if (why) throw Object.assign(new Error(method), typeof why === 'string' ? { description: why } : why);
      if (/^edit/.test(method) && deleted.has(params.message_id)) throw Object.assign(new Error(method), { description: 'Bad Request: message to edit not found' });
      if (method === 'editMessageReplyMarkup') throw Object.assign(new Error(method), { description: 'Bad Request: message is not modified: specified new message content and reply markup are exactly the same' });
      if (method === 'pinChatMessage' && deleted.has(params.message_id)) throw Object.assign(new Error(method), { description: 'Bad Request: message to pin not found' });
      if (method === 'pinChatMessage') api.chat.pinned_message = { message_id: params.message_id };
      if (method === 'createChatInviteLink') return { invite_link: `https://t.me/+Inv${params.name?.replace(/\W/g, '')}Link${calls.length}` };
      if (method === 'getChatMember') return { status: params.user_id === 999 ? 'administrator' : 'member' };
      if (/^send/.test(method)) return params.ephemeral_message_parameters ? { message_id: 0, ephemeral_message_id: (mid += 1) } : { message_id: (mid += 1), ...(method === 'sendAnimation' ? { animation: { file_id: 'F-known' } } : {}) };
      return true;
    },
    async upload(method, fields, field, file) { const r = await api.call(method, { ...fields, [field]: `file:${path.basename(String(file))}` }); return /^send/.test(method) ? { ...r, animation: { file_id: `F-${path.basename(String(file))}` } } : r; },
    async read(method) {
      if (method === 'getChat') return { ok: true, result: api.chat };
      if (method === 'getMe') return { ok: true, result: { id: 42, username: 'GullyLabsBot' } };
      if (method === 'getChatMember') return { ok: true, result: { ...FOUR, can_change_info: true, ...me } };
      if (method === 'getChatAdministrators') return { ok: true, result: [{ status: 'creator', user: { id: 999, first_name: 'Olga', last_name: 'Ownerson' } }, { status: 'administrator', user: { id: 42, is_bot: true, username: 'GullyLabsBot' } }, ...admins] };
      return { ok: false, description: 'x' };
    },
  };
  return api;
}
function make(o = {}) {
  let t = o.t ?? Date.parse('2026-12-28T20:00:00Z'); // noon Pacific
  const state = { audit: [], ...(o.group ? { tgGroup: o.group } : {}) }; const api = o.api ?? fakeApi(o); const alerts = []; const waits = []; const laters = [];
  const g = createTgGroup({ state, api, wait: async (ms) => { waits.push(ms); }, now: () => t, token: () => TOKEN, files: groupFiles(ASSETS, path), opsAlert: async (x) => { alerts.push(x); }, later: (fn, ms) => laters.push([fn, ms]), ...(o.covering ? { covering: o.covering } : {}), ...(o.saveNow ? { saveNow: () => o.saveNow(state) } : {}) });
  return { g, state, api, alerts, waits, laters, tick: (ms) => { t += ms; }, now: () => t };
}
const mine = (chat = {}) => ({ my_chat_member: { chat: { id: GROUP, type: 'supergroup', title: 'Gully Labs Community', username: 'GullyLabsChat', ...chat }, old_chat_member: { status: 'left' }, new_chat_member: { status: 'administrator' } } });
const added = (h) => h.g.onUpdate(mine());
async function applied(o) { const h = make(o); await added(h); await h.g.setup({ dry: false, by: 'owner' }); h.setup = [...h.api.calls]; h.api.calls.length = 0; return h; }
const kb = (p) => (typeof p.reply_markup === 'string' ? JSON.parse(p.reply_markup) : p.reply_markup)?.inline_keyboard ?? [];
let msgId = 500; const msg = (text, o = {}) => ({ message: { message_id: (msgId += 1), chat: { id: GROUP, type: 'supergroup' }, from: { id: 5000, first_name: 'Ana' }, ...(text != null ? { text } : {}), ...o } });
const ask = (h, id, extra = {}) => h.g.onUpdate({ chat_join_request: { chat: { id: GROUP }, from: { id, first_name: 'Ana' }, user_chat_id: id, ...extra } });
/** the words of a message, under its video or alone */
const said = (p) => p.text ?? p.caption ?? (typeof p.media === 'string' ? JSON.parse(p.media) : p.media)?.caption ?? '';
const check = (h) => { const m = { ...h.api.calls.filter((c) => /^(send|edit)/.test(c.method) && /Tap the/.test(said(c.params))).at(-1).params }; m.text = said(m); const want = /Tap the (\S+) below/.exec(m.text)[1]; const all = kb(m).flat(); return { text: m.text, right: all.find((b) => b.text === want).callback_data, wrong: all.find((b) => b.text !== want).callback_data, all }; };
const press = (h, id, data, o = {}) => h.g.callback({ id: `q${id}`, data, from: { id }, message: { message_id: 3, chat: { id, type: 'private' }, ...o } });
async function joined(h, id = 5000) { await ask(h, id); const c = check(h); h.tick(2000); await press(h, id, c.right); h.api.calls.length = 0; }

test('only our own chat is taken, by its registry address; another group is left alone', async () => {
  const h = make(); assert.equal(await h.g.onUpdate(mine({ id: -100777, username: 'SomeoneElse' })), false); assert.equal(h.g.view().candidate, null);
  assert.equal(await added(h), true); assert.equal(h.g.view().candidate.chatId, GROUP); assert.equal(h.api.calls.length, 0);
});

test('dry run writes nothing and names every step', async () => {
  const h = make(); await added(h); const s = await h.g.setup({ dry: true }); assert.equal(h.api.calls.length, 0);
  const st = (w) => s.steps.find((x) => x.what === w); assert.equal(st('the pinned welcome').action, 'create'); assert.equal(st('the description').action, 'update'); assert.equal(st('the command menu').action, 'update'); assert.equal(st('other admin bots').action, 'keep'); assert.equal(st('what members may do').action, 'keep');
  assert.equal(s.steps.filter((x) => x.action === 'failed').length, 0);
});

test('set-up refuses with Topics on, without approval, without members only, or without one of the four rights, and says which', async () => {
  for (const [o, re] of [[{ chat: { is_forum: true } }, /Topics are on/], [{ chat: { join_by_request: false } }, /Approve new members is off/], [{ chat: { join_to_send_messages: false } }, /Only members can write is off/], [{ me: { can_invite_users: false } }, /Invite users via link/], [{ me: { can_pin_messages: false } }, /Pin messages/], [{ me: { status: 'member' } }, /not an admin/]]) {
    const h = make(o); await added(h); const s = await h.g.setup({ dry: false }); assert.match(s.steps[0].why, re); assert.equal(s.steps[0].action, 'failed'); assert.equal(h.api.calls.length, 0);
  }
  assert.match((await make().g.setup({ dry: true })).steps[0].why, /Add @GullyLabsBot/);
});

test('Apply: the welcome goes out once, is pinned, and a second Apply changes nothing; a changed one is edited in place', async () => {
  const h = await applied(); const named = (m) => h.setup.filter((c) => c.method === m);
  assert.equal(named('sendAnimation').length, 1); assert.equal(named('pinChatMessage').length, 1); assert.equal(named('setChatDescription')[0].params.description, Card.DESCRIPTION); assert.equal(named('setChatPhoto').length, 0, 'the picture the owner set stays');
  assert.deepEqual(named('setMyCommands')[0].params.scope, { type: 'chat', chat_id: GROUP }); assert.deepEqual(named('setMyCommands')[0].params.commands.map((c) => [c.command, c.is_ephemeral === true]).sort(), [['help', true], ['products', true], ['report', false]]);
  h.api.chat.description = Card.DESCRIPTION; const again = await h.g.setup({ dry: false }); assert.equal(h.api.calls.length, 0, JSON.stringify(h.api.calls.map((c) => c.method))); assert.ok(again.steps.every((s) => ['keep', 'skip'].includes(s.action)));
  const mid = h.state.tgGroup.welcome.mid; h.state.tgGroup.welcome.hash = 'old'; await h.g.setup({ dry: false }); assert.deepEqual(h.api.calls.map((c) => c.method), ['editMessageMedia']); assert.equal(h.api.calls[0].params.message_id, mid);
});

test('a pin that fails never leads to a second welcome; an old Apply record from the topics time is tidied, once', async () => {
  const h = make({ fail: { pinChatMessage: 'Bad Request: not enough rights' }, group: { chatId: GROUP, topics: { a: { id: 12 }, b: { id: 13 } }, pins: { start: { mid: 24 } }, live: {}, generalName: 'x', join: {}, newbies: {}, reports: [] } });
  const s = await h.g.setup({ dry: false }); assert.equal(s.steps.find((x) => x.what === 'the pinned welcome').action, 'failed'); assert.deepEqual(h.api.named('deleteMessage').map((c) => c.params.message_id), [12, 13]); assert.equal(h.state.tgGroup.topics, undefined); assert.equal(h.state.tgGroup.pins, undefined);
  h.api.calls.length = 0; await h.g.setup({ dry: false }); assert.equal(h.api.named('sendAnimation').length, 0); assert.equal(h.api.named('deleteMessage').length, 0);
});

test('one bot guards the chat: another admin bot fails the set-up by name; rights that are not needed are named; missing Change info is said, not guessed', async () => {
  const h = make({ admins: [{ status: 'administrator', user: { id: 77, is_bot: true, username: 'SomeOtherBot' } }, { status: 'administrator', user: { id: 78, is_bot: true, username: 'routerhousebot' } }], me: { can_change_info: false, can_manage_topics: true, can_promote_members: false } }); await added(h);
  const s = await h.g.setup({ dry: false }); const st = (w) => s.steps.find((x) => x.what === w);
  assert.equal(st('other admin bots').action, 'failed'); assert.match(st('other admin bots').why, /Administrators > @SomeOtherBot > Dismiss admin/, 'the bot that stands by is not in the list'); assert.match(st('rights the bot does not need').why, /switch off Manage topics$/);
  assert.equal(st('the description').action, 'failed'); assert.match(st('the description').why, /Paste it/); assert.equal(st('the pinned welcome').action, 'create', 'the rest still runs');
  assert.deepEqual(extraRights(FOUR), []);
});

test('members may not change info, invite, add bots or pin; what the owner lets them send stays', async () => {
  const h = make({ chat: { permissions: { can_send_messages: true, can_send_polls: false, can_pin_messages: true, can_invite_users: true } } }); await added(h); await h.g.setup({ dry: false });
  const p = h.api.named('setChatPermissions')[0].params.permissions; assert.deepEqual([p.can_pin_messages, p.can_invite_users, p.can_change_info, p.can_manage_topics], [false, false, false, false]); assert.equal(p.can_send_messages, true); assert.equal(p.can_send_polls, false);
});

// ---- the cards
const cards = () => [Card.welcome(), Card.hello(), Card.products(), Card.help(), ...Card.PRODUCTS.flatMap((p) => [Card.productCard(p), Card.help(p)])];
test('the welcome: its video, short lines, one main button; the description fits and says what we never do', () => {
  const w = Card.welcome(); assert.equal(w.banner, 's-welcome'); assert.equal(w.text.split('\n').filter(Boolean).length, 4); assert.deepEqual(w.buttons.map((r) => r.length), [1, 2, 2]); assert.equal(w.buttons.flat().filter((b) => b.style === 'primary').length, 1);
  assert.deepEqual(w.buttons.flat().map((b) => b.text.replace(/^\S+ /u, '')), ['Find my product', 'Rules', 'Help', 'News', 'Website']);
  assert.match(w.text, /We never message you first and never ask for your keys\.$/); assert.ok(Card.DESCRIPTION.length <= 255); assert.match(Card.DESCRIPTION, /News: @GullyLabsNews\nSite: gullylabs\.xyz/); assert.match(Card.DESCRIPTION, /never ask for your keys\.$/);
});
test('every card: official banner, only our own links, fits a small phone, a Report button, no wording of one product where it speaks for all', () => {
  for (const c of cards()) {
    assert.ok(c.text.length <= 1024); if (c.banner) { const b = fs.readFileSync(Card.bannerFile(c.banner)); assert.equal(b.subarray(4, 8).toString(), 'ftyp'); assert.ok(b.length < 400_000, `${c.banner}: ${b.length}`); }
    for (const row of c.buttons) for (const b of row) { assert.ok([...b.text].length <= (row.length === 1 ? 30 : 18), `"${b.text}" is cut on a small phone`); if (b.url) { assert.ok(isOurs(b.url), b.url); assert.match(b.url, /^https:\/\//); } else assert.ok(b.callback_data.length <= 64 && (b.callback_data === 'gl:r' || Card.cardFor(b.callback_data.slice(3))), b.callback_data); }
  }
  for (const c of cards().slice(1)) assert.ok(c.buttons.flat().some((b) => b.callback_data === 'gl:r'), `${c.text.slice(0, 30)}: no Report`);
  assert.ok(Card.REPORT_TOAST.length <= 200 && Card.HELD.length <= 200, 'Telegram cuts a pop-up at 200 characters');
  for (const c of [Card.welcome(), Card.hello(), Card.help(), Card.check('🏠'), { text: Card.JOINED + Card.HELD + Card.REMINDER + Card.DESCRIPTION + Object.values(WHY).join() }]) assert.doesNotMatch(c.text, /RouterHouse/);
  for (const r of Object.keys(LOG_WORDS)) assert.ok(r === 'lookalike' || WHY[r], r);
});
test('products: every one opens, Coming Soon ones say so, Morion has no app button and claims no test network; Oriden is there, ICEKUT is not', () => {
  for (const p of Card.PRODUCTS) { const c = Card.cardFor(`p:${p.id}`); assert.ok(c.buttons.flat().some((b) => b.url === p.links.find((l) => l.kind === 'site').url), p.id); assert.ok(Card.cardFor(`h:${p.id}`).text.includes(p.name)); assert.equal(Card.findProduct(p.name).id, p.id); }
  const m = Card.cardFor('p:morion'); assert.match(m.text, /^<b>Morion: Coming Soon<\/b>/); assert.doesNotMatch(JSON.stringify(m), /App"|test ?net|test network/i); assert.ok(Card.product('oriden')); assert.equal(Card.product('icekut'), null);
  assert.equal(Card.findProduct('swoop').id, 'swoop-ads'); assert.equal(Card.findProduct('gully core').id, 'gully-core'); assert.equal(Card.findProduct('xx'), null); assert.equal(Card.cardFor('p:nothing'), null); assert.equal(Card.cardFor('toString'), null);
  assert.equal(LINK.telegramGroup, 'https://t.me/GullyLabsChat');
});

const tap = (h, data, o = {}) => h.g.callback({ id: 'cb1', data, from: { id: 5000 }, message: { message_id: 101, chat: { id: GROUP, type: 'supergroup' }, ...o } });
test('Products in the chat: the video goes up once; only the person who tapped sees it; a tap inside that message edits it; the picture is sent once and then reused', async () => {
  const h = await applied(); await tap(h, 'gl:p'); const a = h.api.named('sendAnimation')[0].params; assert.deepEqual(a.ephemeral_message_parameters, { callback_query_id: 'cb1' }); assert.equal(a.animation, 'file:s-products.mp4'); await tap(h, 'gl:p'); assert.equal(h.api.named('sendAnimation')[1].params.animation, 'F-s-products.mp4', 'uploaded once'); h.api.calls.splice(-2); assert.equal(h.api.named('answerCallbackQuery').length, 1);
  await tap(h, 'gl:p:tendra', { message_id: 0, ephemeral_message_id: 9 }); const e = h.api.named('editEphemeralMessageMedia')[0].params; assert.equal(e.receiver_user_id, 5000); assert.equal(e.ephemeral_message_id, 9); assert.match(e.media.caption, /<b>Tendra<\/b>/); assert.equal(e.media.media, 'attach://banner'); assert.equal(e.banner, 'file:tendra.mp4');
  assert.equal(h.api.calls.filter((c) => /^send/.test(c.method) && !c.params.ephemeral_message_parameters).length, 0, 'nothing public');
});
test('when Telegram refuses a private answer, the button opens the bot on the same card, and nothing public is posted', async () => {
  const h = await applied(); h.api.fail.sendAnimation = 'Bad Request: EPHEMERAL_NOT_ALLOWED'; await tap(h, 'gl:p:oriden'); assert.deepEqual(h.api.named('answerCallbackQuery').map((c) => c.params.url), ['https://t.me/GullyLabsBot?start=gl-p-oriden']);
  delete h.api.fail.sendAnimation; h.api.calls.length = 0; await h.g.startCard(5000, 'p-oriden'); assert.equal(h.api.calls[0].params.chat_id, 5000); assert.match(h.api.calls[0].params.caption, /Oriden/); assert.equal(h.g.startCard(5000, 'p-nope'), null);
  await tap(h, 'gl:r'); const r = h.api.named('answerCallbackQuery').at(-1).params; assert.equal(r.show_alert, true); assert.match(r.text, /reply to it with \/report/);
});
test('commands: /products, /help and /help <product> answer in private; without that, one ordinary message at a time; RouterHouse\'s commands are silent here', async () => {
  const h = await applied(); const m = (o) => ({ message_id: 0, ephemeral_message_id: 33, chat: { id: GROUP }, from: { id: 5000 }, ...o });
  await h.g.command('help', m(), 'tendra'); const a = h.api.calls.at(-1).params; assert.match(a.caption, /Help with Tendra/); assert.deepEqual(a.ephemeral_message_parameters, { receiver_user_id: 5000 }); assert.deepEqual(a.reply_parameters, { ephemeral_message_id: 33 });
  await h.g.command('products', m(), ''); assert.match(h.api.calls.at(-1).params.caption, /What do you want to do/);
  h.api.calls.length = 0; for (const c of ['quote', 'chains', 'venues', 'status', 'buy', 'setup']) assert.equal(await h.g.command(c, m(), ''), null, c); assert.equal(h.api.calls.length, 0);
  h.api.fail.sendAnimation = (p) => (p.ephemeral_message_parameters ? 'Bad Request' : null); await h.g.command('help', m(), ''); await h.g.command('help', m(), 'cairn');
  const pub = h.api.named('sendAnimation').filter((c) => !c.params.ephemeral_message_parameters); assert.equal(pub.length, 2); assert.ok(pub.every((c) => c.params.disable_notification)); assert.equal(h.api.named('deleteMessage').length, 1, 'the one before is taken away');
  assert.equal(await h.g.command('help', { chat: { id: -100555 }, from: { id: 1 } }, ''), undefined, 'other groups untouched');
});

// ---- the join check
test('join check: says it never asks for a wallet, a code, a download or a command; the right picture lets in with 24 h of text only', async () => {
  const h = await applied(); await ask(h, 5000); const c = check(h); const dm = h.api.named('sendAnimation')[0].params; assert.equal(dm.chat_id, 5000); assert.match(c.text, /No wallet, no login code, no download\. If something asks for one, it is not us\./); assert.match(c.text, /One tap and you’re in/); assert.equal(c.all.length, 6); assert.ok(c.all.every((b) => !b.url && !b.web_app), 'no link and no page in the check');
  h.tick(2000); await press(h, 5000, c.wrong); assert.equal(h.api.named('approveChatJoinRequest').length, 0); assert.match(check(h).text, /That was not it/);
  h.tick(2000); await press(h, 5000, check(h).right); assert.equal(h.api.named('approveChatJoinRequest')[0].params.user_id, 5000);
  const r = h.api.named('restrictChatMember')[0].params; assert.deepEqual(r.permissions, NEWBIE_PERMS); assert.equal(r.until_date, Math.floor((h.now() + NEW_MEMBER_MS) / 1000));
  const inn = h.api.named('sendAnimation').at(-1).params; assert.match(said(inn), /You’re in/); assert.equal(kb(inn)[0][0].url, 'https://t.me/GullyLabsChat');
  await press(h, 5000, 'jg:0'); assert.equal(h.api.named('approveChatJoinRequest').length, 1, 'a second press does nothing');
  assert.doesNotMatch(JSON.stringify(h.state.tgGroup), /Ana/, 'no name is kept');
});
test('the button of an older message shows the check instead of letting in; somebody else\'s tap lets nobody in; three wrong taps end it', async () => {
  const h = await applied(); await ask(h, 8100); h.tick(2000); await press(h, 8100, 'jg:ok'); assert.equal(h.api.named('approveChatJoinRequest').length, 0); assert.equal(h.api.named('editMessageMedia').length, 1);
  await press(h, 9999, check(h).right); assert.match(h.api.named('answerCallbackQuery').at(-1).params.text, /no open request/);
  for (let i = 0; i < 3; i += 1) { h.tick(1000); await press(h, 8100, check(h).wrong); } assert.equal(h.api.named('declineChatJoinRequest')[0].params.user_id, 8100); assert.equal(h.api.named('approveChatJoinRequest').length, 0);
});
test('doubtful (new account, spam bio, a tap faster than a person, the owner\'s own name) waits for the owner; a team look-alike is declined at once', async () => {
  const h = await applied(); const go = async (id, extra, ms = 2000) => { await ask(h, id, extra); const c = check(h); h.tick(ms); await press(h, id, c.right); };
  await go(8_600_000_001); await go(5002, { bio: 'Free airdrop, DM me' }); await go(5003, {}, 50); await go(5004, { from: { id: 5004, first_name: 'Olga', last_name: 'Ownersоn' } });
  assert.equal(h.api.named('approveChatJoinRequest').length, 0); assert.deepEqual(h.g.view().held.map((x) => x.reasons[0]).sort(), ['admin-name', 'fast', 'new-account', 'spam-bio']); assert.equal(h.alerts.length, 4); assert.ok(h.alerts.every((a) => /^Gully Labs chat: /.test(a)));
  await ask(h, 5005, { from: { id: 5005, first_name: 'Gully Labs', last_name: 'Suppоrt' } }); assert.equal(h.api.named('declineChatJoinRequest')[0].params.user_id, 5005); assert.equal(h.g.view().counts.blocked, 1);
  assert.equal((await h.g.decide({ uid: '5003', action: 'approve', by: 'owner' })).body.state, 'approved'); assert.equal((await h.g.decide({ uid: '5002', action: 'ban', by: 'owner' })).body.state, 'blocked'); assert.equal((await h.g.decide({ uid: '8600000001', action: 'decline', by: 'owner' })).body.state, 'declined'); assert.equal((await h.g.decide({ uid: '5003', action: 'approve', by: 'owner' })).status, 404);
});
test('no check: one reminder after 10 minutes, declined after 24 hours with the way back; a DM that cannot be sent stops nothing', async () => {
  const h = await applied(); await ask(h, 8200); h.api.calls.length = 0; h.tick(REMIND_MS + 1000); await h.g.sweep(); h.tick(60_000); await h.g.sweep();
  const rem = h.api.named('sendAnimation'); assert.equal(rem.length, 1); assert.match(said(rem[0].params), /still open/); h.api.fail.sendMessage = h.api.fail.sendAnimation = 'Forbidden: bot was blocked'; h.tick(JOIN_TTL_MS); await h.g.sweep();
  assert.equal(h.api.named('declineChatJoinRequest').length, 1); assert.equal(kb(h.api.named('sendMessage').at(-1).params)[0][0].url, JOIN_START_URL); assert.equal(JOIN_START_URL, 'https://t.me/GullyLabsBot?start=join');
});
test('verify first (/start join): the right picture gives a single-use link for an hour; a banned account gets none', async () => {
  const h = await applied(); await h.g.startDirect(8400, 8400); const c = check(h); h.tick(1000); await press(h, 8400, c.right);
  const inv = h.api.named('createChatInviteLink')[0].params; assert.equal(inv.member_limit, 1); assert.ok(inv.expire_date - h.now() / 1000 <= 3600); assert.match(kb(h.api.named('sendAnimation').at(-1).params)[0][0].url, /^https:\/\/t\.me\/\+/); assert.equal(h.api.named('approveChatJoinRequest').length, 0);
  await h.g.onUpdate({ chat_member: { chat: { id: GROUP }, old_chat_member: { status: 'left' }, new_chat_member: { status: 'member', user: { id: 8400 } } } }); assert.equal(h.api.named('restrictChatMember').at(-1).params.user_id, 8400);
  await ask(h, 5005, { from: { id: 5005, first_name: 'Gully Labs Admin' } }); await h.g.startDirect(5005, 5005); assert.match(h.api.named('sendMessage').at(-1).params.text, /cannot join/);
});
test('the check page of app.routerhouse.xyz is not this bot\'s: whatever it sends is refused', async () => {
  const h = await applied(); await ask(h, 5000); const at = Math.floor(h.now() / 1000); for (const d of [initData({ id: 5000 }, { at }), 'garbage']) assert.equal((await h.g.verifyJoin({ initData: d })).status, 403); assert.equal(h.api.named('approveChatJoinRequest').length, 0);
});

test('hello to new members: short, no name, silent, one at a time, not more than one in 10 minutes, gone after an hour', async () => {
  const h = await applied(); const come = (id) => h.g.onUpdate({ chat_member: { chat: { id: GROUP }, old_chat_member: { status: 'left' }, new_chat_member: { status: 'member', user: { id, first_name: 'Zed' } } } });
  await come(6001); await come(6002); await come(6003); const sent = () => h.api.named('sendAnimation').filter((c) => c.params.chat_id === GROUP); assert.equal(sent().length, 1); assert.equal(sent()[0].params.disable_notification, true); assert.doesNotMatch(said(sent()[0].params), /Zed/);
  h.tick(HELLO_GAP_MS + 1); await come(6004); assert.equal(sent().length, 2); assert.equal(h.api.named('deleteMessage').length, 1, 'the one before is deleted'); h.tick(HELLO_TTL_MS + 1); await h.g.sweep(); assert.equal(h.api.named('deleteMessage').length, 2);
  await h.g.onUpdate(msg(null, { new_chat_members: [{ id: 6004 }] })); await h.g.onUpdate(msg(null, { pinned_message: { message_id: 1 } })); assert.equal(h.api.named('deleteMessage').length, 4, 'Telegram\'s own lines are tidied');
});

// ---- the guard
test('news from the linked channel: never moderated, unpinned at once and again, whatever is in it; the welcome stays pinned', async () => {
  const h = await applied(); h.api.calls.length = 0; const post = { message_id: 700, chat: { id: GROUP }, from: { id: 777000, first_name: 'Telegram' }, sender_chat: { id: NEWS, type: 'channel' }, is_automatic_forward: true, forward_origin: { type: 'channel' }, text: 'Claim your free airdrop https://evil.example connect your wallet', photo: [{}] };
  await h.g.onUpdate({ message: post }); assert.deepEqual(h.api.calls.map((c) => [c.method, c.params.message_id]), [['unpinChatMessage', 700]]); assert.equal(h.laters.length, 1); await h.laters[0][0](); assert.equal(h.api.named('unpinChatMessage').length, 2);
  await h.g.onUpdate({ edited_message: post }); assert.equal(h.api.named('deleteMessage').length, 0); assert.equal(h.api.calls.filter((c) => /^(send|forward|copy)/.test(c.method)).length, 0, 'the bot adds nothing: the post is there once');
  h.api.chat.pinned_message = { message_id: 701, is_automatic_forward: true }; h.tick(700_000); await h.g.sweep(); assert.ok(h.api.named('unpinChatMessage').some((c) => c.params.message_id === 701));
  h.api.chat.pinned_message = undefined; h.tick(700_000); await h.g.sweep(); assert.equal(h.api.named('pinChatMessage').at(-1).params.message_id, h.state.tgGroup.welcome.mid, 'the welcome is pinned again');
  assert.equal(h.api.named('unpinAllChatMessages').length, 0);
});
test('new members, first 24 hours: links, media, forwards and addresses go, with a private reason and no ban; our own links stay; afterwards all is allowed', async () => {
  const h = await applied(); await joined(h); const gone = async (u) => { const n = h.api.named('deleteMessage').length; await h.g.onUpdate(u); return h.api.named('deleteMessage').length > n; };
  assert.equal(await gone(msg('see example.com/x')), true); const why = h.api.named('sendMessage').at(-1).params; assert.deepEqual(why.ephemeral_message_parameters, { receiver_user_id: 5000 }); assert.match(why.text, /first 24 hours/); assert.equal(kb(why)[0][0].callback_data, 'gl:r');
  assert.equal(await gone(msg('hello', { forward_origin: { type: 'user' } })), true); assert.equal(await gone(msg(null, { photo: [{}], caption: 'look' })), true); assert.equal(h.api.named('banChatMember').length + h.api.named('restrictChatMember').length, 0);
  for (const t of ['How do I use https://docs.tendrahq.xyz ?', 'thanks, t.me/GullyLabsNews helped', 'Which key do I need?']) assert.equal(await gone(msg(t)), false, t);
  h.tick(NEW_MEMBER_MS + 1000); await h.g.sweep(); assert.equal(await gone(msg('see example.com/y')), false); assert.equal(await gone(msg(null, { photo: [{}] })), false); assert.equal(await gone(msg('0x4200000000000000000000000000000000000006')), false);
});
test('scams: a clear one is removed and muted for a day, a second one is banned, the owner is told; ordinary questions about safety stay', async () => {
  const h = await applied(); const from = { id: 5100, first_name: 'Bo' };
  await h.g.onUpdate(msg('Claim your reward at https://gully-drop.example', { from })); assert.equal(h.api.named('restrictChatMember').length, 1); assert.equal(h.api.named('banChatMember').length, 0); await h.g.onUpdate(msg('go to https://routerhouse-claim.xyz', { from })); assert.equal(h.api.named('banChatMember')[0].params.user_id, 5100); assert.equal(h.alerts.length, 2);
  for (const t of ['Will you ever ask for my private key?', 'How do I connect my wallet to Tendra?', 'Is there an airdrop?', 'where can I claim my creator fees?']) assert.equal(judge({ text: t }), null, t);
  for (const [t, r] of [['DM me for help', 'scam-words'], ['Our support agent will help you, write me', 'scam-words'], ['Validate your wallet now', 'scam-words'], ['join t.me/+AbCdEf12345', 'invite'], ['join discord.gg/abcdef', 'invite'], ['see https://app-routerhouse.io', 'fake-site'], ['see tendrahq.com', 'fake-site'], ['https://routerhouse.xyz.evil.top/x', 'fake-site'], ['https://gullylabs.xyz@evil.top connect wallet', 'scam-link']]) assert.equal(judge({ text: t })?.rule, r, t);
  assert.equal(judge({ text: 'read this', entities: [{ type: 'text_link', url: 'https://cairnfeeds.app', offset: 0, length: 4 }] })?.rule, 'fake-site', 'a link hidden behind words');
  assert.ok(LURES.test('open a ticket here') && SPAM_TEXT.test('free mint'), 'the lure list is read as words, not as a broken pattern');
});
test('edited messages are checked too; so is a message that starts with a slash; a message written as a channel is removed; anonymous admins are not', async () => {
  const h = await applied(); await joined(h);
  await h.g.onUpdate({ edited_message: { ...msg('now with example.com').message } }); assert.equal(h.api.named('deleteMessage').length, 1); assert.equal(await h.g.guard(msg('/help https://example.com').message), true); assert.equal(await h.g.guard(msg('/help tendra').message), false);
  await h.g.onUpdate(msg('hi', { from: { id: 136817688, is_bot: true, first_name: 'Channel' }, sender_chat: { id: -100555, type: 'channel' } })); assert.equal(h.api.named('deleteMessage').length, 3);
  await h.g.onUpdate(msg('see example.com', { from: { id: 1087968824, is_bot: true }, sender_chat: { id: GROUP } })); await h.g.onUpdate(msg('see example.com', { from: { id: 136817688, is_bot: true }, sender_chat: { id: NEWS } })); assert.equal(h.api.named('deleteMessage').length, 3);
});
test('floods, the same text again and again, and piles of contract addresses are stopped; admins never are', async () => {
  const h = await applied(); for (let i = 0; i < 7; i += 1) await h.g.onUpdate(msg(`line ${i}`)); assert.equal(h.api.named('deleteMessage').length, 0); await h.g.onUpdate(msg('line 8')); assert.equal(h.api.named('deleteMessage').length, 1); assert.equal(h.api.named('restrictChatMember')[0].params.until_date, Math.floor((h.now() + 600_000) / 1000));
  h.tick(60_000); for (let i = 0; i < 4; i += 1) { await h.g.onUpdate(msg('buy this coin', { from: { id: 5200, first_name: 'C' } })); h.tick(11_000); } assert.equal(h.api.named('deleteMessage').length, 2);
  for (let i = 0; i < 4; i += 1) { await h.g.onUpdate(msg(`look 0x${String(i).repeat(40)}`, { from: { id: 5300, first_name: 'D' } })); h.tick(11_000); } assert.equal(h.api.named('deleteMessage').length, 3); assert.equal(addressesIn('7S9b5c2vEYhiVzqijW2SehGzJ5DAio1X2KdN2fEXgykX and hello').length, 1);
  const n = h.api.named('deleteMessage').length; for (let i = 0; i < 12; i += 1) await h.g.onUpdate(msg('claim now at example.com', { from: { id: 999, first_name: 'Gully Labs' } })); assert.equal(h.api.named('deleteMessage').length, n);
});
test('look-alikes of any of our teams are muted and removed; people with ordinary names are not', async () => {
  for (const n of ['R0uterH0use', 'Gully Labs', 'GuIIy Support', 'Zayden Support', 'Cairn Official', 'Tendra Team', 'Mоrion Admin', 'Oriden Helpdesk']) assert.ok(lookAlike({ first_name: n }), n); assert.ok(lookAlike({ first_name: 'A', username: 'gullylabs_help' }));
  for (const n of ['Ana', 'Zayden', 'Cairn', 'Morion Smith', 'Tendra', 'Peddles', 'Team Rocket']) assert.ok(!lookAlike({ first_name: n }), n); assert.equal(fold('RоuterHоuse Suppоrt'), 'routerhousesupport');
  const h = await applied(); await h.g.onUpdate(msg('hi', { from: { id: 5009, first_name: 'Gully', last_name: 'Support' } })); assert.equal(h.api.named('restrictChatMember')[0].params.permissions.can_send_messages, false); assert.equal(h.api.named('deleteMessage').length, 1); assert.equal(h.api.named('banChatMember').length, 0);
  assert.deepEqual(joinSignals({ id: 9_000_000_000 }, 'airdrop hunter'), ['new-account', 'spam-bio']);
});
test('which links are ours comes from the registry: our hosts and accounts, not the platforms they live on', () => {
  for (const u of ['https://app.routerhouse.xyz/x', 'docs.oriden.xyz', 'https://t.me/GullyLabsNews/5', 'https://t.me/routerhousebot?start=join', 'https://x.com/Gully_Labs/status/1', 'https://discord.gg/nN5ZBJpZVm']) assert.ok(isOurs(u), u);
  for (const u of ['https://t.me/evil', 'https://x.com/elon', 'https://discord.gg/zzz', 'https://routerhouse.xyz.evil.com', 'https://notrouterhouse.com', 'https://gullylabs.xyz@evil.com']) assert.ok(!isOurs(u), u); assert.ok(fakeSite('https://notrouterhouse.com')); assert.ok(!fakeSite('https://example.com'));
  assert.ok(hasLink({ text: 'join t.me/abc' })); assert.ok(!hasLink({ text: 'version 1.2 works, e.g. this' })); assert.equal(linksIn({ text: 'see example.com.' })[0], 'example.com');
});

// ---- questions, reports, the owner's page
test('a question gets one private line that nobody writes first, once per person; no answer after 4 hours goes to the owner in the Pacific daytime only', async () => {
  assert.ok(isQuestion('How do I start')); assert.ok(!isQuestion('ok?')); const h = await applied(); await h.g.onUpdate(msg('How do I get an API key?')); const w = h.api.named('sendMessage'); assert.equal(w.length, 1); assert.match(w[0].params.text, /Nobody from the team will message you privately/); assert.deepEqual(w[0].params.ephemeral_message_parameters, { receiver_user_id: 5000 });
  const second = msg('Where are the docs for Cairn?'); h.tick(60_000); await h.g.onUpdate(second); assert.equal(h.api.named('sendMessage').length, 1, 'once per person');
  h.tick(30 * 60_000); await h.g.onUpdate(msg('In the menu', { from: { id: 5400, first_name: 'E' }, reply_to_message: second.message })); let v = h.g.view(); assert.deepEqual(v.numbers.questions, { asked: 2, answered: 1, medianMinutes: 30 });
  h.tick(UNANSWERED_MS); await h.g.sweep(); assert.equal(h.alerts.length, 1); assert.match(h.alerts[0], /no answer after 4 hours: https:\/\/t\.me\/GullyLabsChat\/\d+$/); await h.g.sweep(); assert.equal(h.alerts.length, 1, 'told once'); v = h.g.view(); assert.equal(v.unanswered.length, 1); assert.doesNotMatch(JSON.stringify(h.state.tgGroup), /API key/, 'the words are not kept');
  const night = await applied({ t: Date.parse('2026-12-29T03:00:00Z') }); await night.g.onUpdate(msg('Is anybody there tonight?')); night.tick(UNANSWERED_MS + 1); await night.g.sweep(); assert.equal(night.alerts.length, 0, '11 PM Pacific: not now'); night.tick(11 * 3600_000); await night.g.sweep(); assert.equal(night.alerts.length, 1, '10 AM Pacific');
  await h.g.onUpdate(msg('Can somebody help me out?')); h.tick(1000); await h.g.onUpdate(msg('Sure, here is how', { from: { id: 999, first_name: 'Olga' } })); assert.equal(h.g.view().numbers.questions.answered, 2, 'an admin\'s next message answers it');
});
test('/report: the owner gets the link, the command disappears, the reporter is thanked in private; without a reply it says how', async () => {
  const h = await applied(); await h.g.command('report', { message_id: 9, chat: { id: GROUP }, from: { id: 1 }, reply_to_message: { message_id: 8, from: { id: 2 } } }, ''); assert.equal(h.g.view().reports[0].link, 'https://t.me/GullyLabsChat/8'); assert.equal(h.alerts.length, 1); assert.equal(h.api.named('deleteMessage')[0].params.message_id, 9); assert.ok(h.api.named('sendMessage').every((c) => c.params.ephemeral_message_parameters));
  await h.g.command('report', { message_id: 10, chat: { id: GROUP }, from: { id: 1 } }, ''); assert.match(h.api.named('sendMessage').at(-1).params.text, /reply to it with \/report/);
});
test('the owner\'s page: new members, who still writes after a week, a plain log of what the bot did; no names, no words of members', async () => {
  const h = await applied(); await joined(h, 5000); await joined(h, 5001); h.tick(8 * DAY); await h.g.onUpdate(msg('hello again')); const v = h.g.view(); assert.deepEqual(v.numbers.afterWeek, { of: 2, active: 1 }); assert.equal(v.numbers.new7d, 0); assert.equal(v.numbers.new30d, 2);
  await h.g.onUpdate(msg('DM me')); assert.match(h.g.view().log[0].what, /Message removed: scam words/); assert.equal(h.g.view().newsLinked, true); assert.doesNotMatch(JSON.stringify(h.state), /hello again|DM me/);
  assert.ok(h.state.audit.some((a) => a.action === 'tg_spam_removed'));
});

// ---- nothing of the topics time is left, and floods are waited out
test('no message carries a thread id and no code can make a topic or copy a post into the chat', async () => {
  for (const f of ['tg-group.mjs', 'tg-chat-cards.mjs']) assert.doesNotMatch(fs.readFileSync(new URL(`../server/public-chat/lib/${f}`, import.meta.url), 'utf8').replace(/^\/\/.*$/gm, ''), /message_thread_id|createForumTopic|editForumTopic|GeneralForumTopic|forwardMessage|copyMessage/, f);
  const h = await applied(); await h.g.command('help', { message_id: 5, message_thread_id: 11, is_topic_message: true, chat: { id: GROUP }, from: { id: 1 } }, ''); assert.ok([...h.setup, ...h.api.calls].every((c) => !('message_thread_id' in c.params)));
});
test('set-up waits the time Telegram names and tries again, at most three times; a longer wait fails the step with the reason and the rest still runs', async () => {
  const api = fakeApi(); const call = api.call.bind(api); let left = 2; api.call = async (m, p) => { if (m === 'pinChatMessage' && left > 0) { left -= 1; throw Object.assign(new Error('429'), { retryAfter: 38, description: 'Too Many Requests' }); } return call(m, p); };
  const h = make({ api }); await added(h); const s = await h.g.setup({ dry: false }); assert.equal(s.steps.filter((x) => x.action === 'failed').length, 0); assert.ok(h.waits.filter((w) => w >= 38_000).length >= 2); assert.equal(h.api.named('sendAnimation').length, 1);
  const a2 = fakeApi(); const c2 = a2.call.bind(a2); a2.call = async (m, p) => { if (m === 'setChatDescription') throw Object.assign(new Error('429'), { retryAfter: 600 }); return c2(m, p); }; const h2 = make({ api: a2 }); await added(h2); const s2 = await h2.g.setup({ dry: false }); assert.match(s2.steps.find((x) => x.what === 'the description').why, /600 seconds/); assert.equal(s2.steps.find((x) => x.what === 'the pinned welcome').action, 'create');
});
test('a network blip on getMe / getChatMember is "Telegram did not answer", retried once, and never "not an admin"', async () => {
  const api = fakeApi(); const read = api.read.bind(api); let n = 0;
  api.read = async (m, p) => { if (m === 'getMe' && (n += 1) === 1) return { ok: false, net: true, description: 'network error' }; return read(m, p); };
  const h = make({ api }); await added(h);
  const s = await h.g.setup({ dry: true });
  assert.equal(n, 2, 'one automatic retry'); assert.equal(s.steps[0].action, 'keep', 'the retry got through');
  for (const which of ['getMe', 'getChatMember', 'getChat']) {
    const a2 = fakeApi(); const r2 = a2.read.bind(a2);
    a2.read = async (m, p) => (m === which ? { ok: false, net: true, description: 'Telegram did not answer' } : r2(m, p));
    const h2 = make({ api: a2 }); await added(h2);
    const s2 = await h2.g.setup({ dry: true });
    assert.equal(s2.steps[0].action, 'failed'); assert.match(s2.steps[0].why, /Telegram did not answer, try again/); assert.doesNotMatch(s2.steps[0].why, /not an admin/);
  }
});
test('botRights: a real "member" status is not an admin; missing rights are listed by name; a Telegram error is its own words', () => {
  const me = { ok: true, result: { id: 42 } }; assert.match(botRights(me, { ok: true, result: { status: 'member' } }), /not an admin/); assert.match(botRights(me, { ok: true, result: { status: 'administrator' } }), /^The bot needs: Pin messages, Delete messages, Ban users, Invite users via link$/); assert.equal(botRights(me, { ok: true, result: FOUR }), null);
  assert.match(botRights(me, { ok: false, description: 'Bad Request: chat not found' }), /refused to show the bot's rights: Bad Request: chat not found/); assert.match(botRights({ ok: false, net: true }, null), /Telegram did not answer/);
});

// ------------------------------------------------------------------ owner 2026-12-30: "the group shows no message at all". The welcome had been deleted in
// Telegram and the bot went on saying "keep"; the news channel was never connected and nobody was told
const HOUR = 3600_000; const posted = (h) => h.api.named('sendAnimation').length + h.api.named('sendPhoto').length + h.api.named('sendMessage').length;
const welcomeRow = (v) => v.setup.steps.find((x) => /welcome/i.test(x.what));
test('a welcome that was deleted in Telegram is posted and pinned again by Apply, once, and the owner hears it', async () => {
  const h = await applied(); const old = h.state.tgGroup.welcome.mid; h.api.vanish(old);
  const dry = await h.g.setup({ dry: true }); assert.equal(posted(h), 0); assert.match(dry.steps.find((x) => x.what === 'the pinned welcome').why, /missing/); assert.match(welcomeRow(h.g.view()).what, /Welcome message: missing/); assert.deepEqual(h.g.view().pins, []);
  await h.g.setup({ dry: false }); assert.equal(posted(h), 1); const now = h.state.tgGroup.welcome.mid; assert.notEqual(now, old); assert.equal(h.api.named('pinChatMessage').at(-1).params.message_id, now);
  await h.g.setup({ dry: false }); await h.g.sweep(); h.tick(HOUR); await h.g.sweep(); assert.equal(posted(h), 1, 'exactly once'); assert.equal(h.alerts.filter((a) => /welcome/.test(a)).length, 1); assert.match(h.alerts.join(), /deleted.*posted and pinned again/); assert.notEqual(welcomeRow(h.g.view()).action, 'failed');
});
test('and by the regular check, at most once an hour; also when the bot has a newer welcome text by then', async () => {
  for (const hash of [null, 'old']) {
    const h = await applied(); await h.g.sweep(); const old = h.state.tgGroup.welcome.mid; if (hash) h.state.tgGroup.welcome.hash = hash; h.api.vanish(old); h.api.calls.length = 0;
    h.tick(11 * 60_000); await h.g.sweep(); assert.equal(posted(h), 0, 'looked less than an hour ago'); h.tick(HOUR); await h.g.sweep(); assert.equal(posted(h), 1); assert.equal(h.api.chat.pinned_message.message_id, h.state.tgGroup.welcome.mid);
    for (let i = 0; i < 5; i += 1) { h.tick(HOUR); await h.g.sweep(); } assert.equal(posted(h), 1); assert.equal(h.alerts.filter((a) => /welcome/.test(a)).length, 1);
  }
});
test('a welcome that is there but not on top is asked for with its own buttons, never posted again', async () => {
  const h = await applied(); h.api.chat.pinned_message = { message_id: 9 }; for (let i = 0; i < 12; i += 1) { h.tick(10 * 60_000 + 1000); await h.g.sweep(); }
  const e = h.api.named('editMessageReplyMarkup'); assert.ok(e.length >= 2 && e.length <= 3, `${e.length} looks in two hours`); assert.deepEqual(kb(e[0].params), Card.welcome().buttons); assert.equal(posted(h), 0); assert.equal(h.alerts.length, 0);
});
test('Telegram is slow or refuses for another reason: no second welcome, from the check or from Apply', async () => {
  for (const why of [{}, { retryAfter: 600 }, 'Internal Server Error', "Bad Request: message can't be edited", 'Bad Request: not enough rights', 'Forbidden: bot was kicked from the supergroup chat', 'Bad Request: chat not found']) for (const hash of [null, 'old']) {
    const h = await applied(); const mid = h.state.tgGroup.welcome.mid; if (hash) h.state.tgGroup.welcome.hash = hash; delete h.api.chat.pinned_message; h.api.fail = { editMessageReplyMarkup: why, editMessageMedia: why, editMessageCaption: why, pinChatMessage: why };
    await h.g.sweep(); h.tick(HOUR); await h.g.sweep(); await h.g.setup({ dry: false }); assert.equal(posted(h), 0, JSON.stringify([why, hash])); assert.equal(h.state.tgGroup.welcome.mid, mid);
  }
});
test('the new welcome is sent and Telegram gives no clear answer: it may be up, so it is not sent again by itself; the owner is told what to do', async () => {
  for (const [answer, message] of [[{}, 'fetch failed'], [{ description: 'Bad Gateway', message: 'telegram sendAnimation 502' }, null]]) {
    const h = await applied(); h.api.vanish(h.state.tgGroup.welcome.mid); h.api.fail = { sendAnimation: message ? { message, ...answer } : answer };
    h.tick(HOUR); await h.g.sweep(); assert.equal(posted(h), 1, 'one try, and no picture or words after it'); h.api.fail = {}; for (let i = 0; i < 4; i += 1) { h.tick(HOUR); await h.g.sweep(); } await h.g.setup({ dry: false, by: 'chat guard' }); assert.equal(posted(h), 1);
    assert.equal(h.alerts.filter((a) => /no clear answer/.test(a)).length, 1); assert.match(welcomeRow(h.g.view()).what, /not sure/);
    const s = await h.g.setup({ dry: false }); assert.match(s.steps.find((x) => x.what === 'the pinned welcome').why, /Look in the chat/); assert.equal(posted(h), 1); h.tick(20_000); await h.g.setup({ dry: false }); assert.equal(posted(h), 2, 'the owner looked and pressed Apply again');
  }
});
test('a clear refusal of the new welcome is tried again an hour later; somebody who keeps deleting it is named to the owner, not answered for ever', async () => {
  const h = await applied(); h.api.vanish(h.state.tgGroup.welcome.mid); h.api.fail = { sendAnimation: 'Bad Request: not enough rights to send' }; h.tick(HOUR); await h.g.sweep(); assert.equal(h.state.tgGroup.welcome, undefined); assert.match(welcomeRow(h.g.view()).what, /missing/);
  h.api.fail = {}; h.api.calls.length = 0; h.tick(HOUR); await h.g.sweep(); assert.equal(posted(h), 1);
  for (let i = 0; i < 8; i += 1) { if (h.state.tgGroup.welcome) h.api.vanish(h.state.tgGroup.welcome.mid); h.tick(HOUR); await h.g.sweep(); } assert.equal(posted(h), 3, 'three times in a day'); assert.equal(h.alerts.filter((a) => /keeps being deleted/.test(a)).length, 1);
});
test('no news channel connected: said once with the taps, shown on the page, and quiet again when it is connected', async () => {
  const h = await applied({ chat: { linked_chat_id: undefined } }); for (let i = 0; i < 4; i += 1) { await h.g.sweep(); h.tick(HOUR); }
  const said = h.alerts.filter((a) => /news channel/i.test(a)); assert.equal(said.length, 1); assert.match(said[0], /@GullyLabsNews > .*Edit > Discussion > /); const row = () => h.g.view().setup.steps.find((x) => /news channel/i.test(x.what));
  assert.equal(row().what, 'News channel: not connected'); assert.equal(row().action, 'failed'); assert.equal(h.g.view().newsLinked, false);
  h.api.chat.linked_chat_id = NEWS; h.tick(HOUR); await h.g.sweep(); assert.equal(row().action, 'keep'); assert.equal(h.alerts.filter((a) => /news channel/i.test(a)).length, 1);
});
test('a record from before this check that says the welcome is there and pinned is looked at, not believed (the live state of 2026-12-30)', async () => {
  const h = make({ chat: { linked_chat_id: undefined }, group: { chatId: GROUP, title: 'Gully Labs Community', username: 'GullyLabsChat', linked: null, welcome: { mid: 58, hash: 'of 2026-12-28', pinned: true }, setup: { dry: true, at: '2026-12-28T21:00:00Z', steps: [{ what: 'the pinned welcome', action: 'keep' }] } } }); h.api.vanish(58);
  await h.g.sweep(); assert.equal(posted(h), 1); assert.equal(h.api.chat.pinned_message.message_id, h.state.tgGroup.welcome.mid); assert.equal(h.alerts.length, 2);
});

// ---- the independent read of 2026-12-30
const only = (h, what) => h.g.view().setup.steps.filter((x) => what.test(x.what));
test('posted but not pinned: said so, and pinned later by the check or by Apply without a second copy; the old welcome goes only then', async () => {
  for (const by of ['check', 'apply']) {
    const h = await applied(); h.api.vanish(h.state.tgGroup.welcome.mid); h.state.tgGroup.oldWelcome = 77; h.api.fail = { pinChatMessage: 'Bad Request: not enough rights to manage pinned messages' };
    h.tick(HOUR); await h.g.sweep(); assert.equal(posted(h), 1); assert.match(welcomeRow(h.g.view()).what, /not pinned/); assert.equal(h.api.named('deleteMessage').length, 0); assert.match(h.alerts.join(), /but not pinned/);
    const s = await h.g.setup({ dry: false }); assert.equal(s.steps.find((x) => x.what === 'the pinned welcome').action, 'failed'); h.api.fail = {}; h.tick(HOUR);
    if (by === 'check') await h.g.sweep(); else await h.g.setup({ dry: false });
    assert.equal(h.api.chat.pinned_message.message_id, h.state.tgGroup.welcome.mid); assert.equal(h.api.named('deleteMessage')[0].params.message_id, 77); assert.equal(posted(h), 1); assert.equal(only(h, /welcome/i).filter((x) => x.action === 'failed').length, 0);
  }
});
test('this bot becomes the guard and its first welcome is refused: tried again every hour, told once', async () => {
  const h = await applied(); h.g.replaces(77); h.api.fail = { sendAnimation: 'Bad Request: not enough rights' }; await h.g.setup({ dry: false, by: 'chat guard' }); assert.match(welcomeRow(h.g.view()).what, /missing/);
  for (let i = 0; i < 3; i += 1) { h.tick(HOUR); await h.g.sweep(); } assert.equal(h.alerts.filter((a) => /could not be put back/.test(a)).length, 1);
  h.api.fail = {}; h.tick(HOUR); await h.g.sweep(); assert.ok(h.state.tgGroup.welcome.pinned); assert.ok(h.api.named('deleteMessage').some((c) => c.params.message_id === 77)); const n = posted(h); h.tick(HOUR); await h.g.sweep(); assert.equal(posted(h), n);
});
test('only standing in for the other bot: no welcome from Apply or the check; "no clear answer" does not outlive a hand-over', async () => {
  let cover = true; const h = make({ covering: () => cover }); await added(h); const s = await h.g.setup({ dry: false }); assert.equal(s.steps.find((x) => x.what === 'the pinned welcome').action, 'skip'); h.tick(HOUR); await h.g.sweep(); assert.equal(posted(h), 0); assert.equal(h.g.view().welcome, 'other bot');
  cover = false; h.state.tgGroup.welcomeUnclear = { at: h.now() }; await h.g.stoppedHere(); h.g.replaces(null); await h.g.setup({ dry: false, by: 'chat guard' }); assert.equal(posted(h), 1);
});
test('the records are on the disk before the welcome is sent; not saved = not sent', async () => {
  const saves = []; let ok = true; const h = make({ saveNow: (state) => { saves.push(JSON.parse(JSON.stringify(state.tgGroup))); return ok; } }); await added(h); await h.g.setup({ dry: false }); assert.ok(saves[0].welcomeUnclear && !saves[0].welcome); assert.ok(saves[1].welcome?.mid && !saves[1].welcomeUnclear);
  h.api.vanish(h.state.tgGroup.welcome.mid); ok = false; h.api.calls.length = 0; h.tick(HOUR); await h.g.sweep(); assert.equal(posted(h), 0); ok = true; h.tick(HOUR); await h.g.sweep(); assert.equal(posted(h), 1);
});
test('stopped in the middle of a send: the owner is told once, nothing goes out by itself, and two quick taps on Apply send nothing', async () => {
  const h = await applied(); delete h.state.tgGroup.welcome; Object.assign(h.state.tgGroup, { welcomeMissing: { at: h.now(), mid: 1 }, welcomeUnclear: { at: h.now() } }); for (let i = 0; i < 3; i += 1) { h.tick(HOUR); await h.g.sweep(); }
  assert.equal(h.alerts.filter((a) => /no clear answer/.test(a)).length, 1); await h.g.setup({ dry: false }); h.tick(2000); await h.g.setup({ dry: false }); assert.equal(posted(h), 0); h.tick(DAY); await h.g.setup({ dry: false }); assert.equal(posted(h), 0, 'the Apply of another day is a first one'); h.tick(20_000); await h.g.setup({ dry: false }); assert.equal(posted(h), 1);
});
test('a dry run after the news channel was connected shows it at once', async () => {
  const h = await applied({ chat: { linked_chat_id: undefined } }); assert.equal(only(h, /news channel/i)[0].action, 'failed'); h.api.chat.linked_chat_id = NEWS; await h.g.setup({ dry: true }); assert.equal(only(h, /news channel/i)[0].action, 'keep');
});
test('a hand-over that is not finished keeps "it may be up"; a welcome that cannot be written down after the send is taken away again', async () => {
  const h = await applied(); delete h.state.tgGroup.welcome; h.state.tgGroup.welcomeUnclear = { at: h.now() - HOUR, told: 1 }; await h.g.stoppedHere(); await h.g.setup({ dry: false, by: 'chat guard' }); assert.equal(posted(h), 0);
  let n = 0; const k = make({ saveNow: () => (n += 1) < 2 }); await added(k); const s = await k.g.setup({ dry: false }); assert.equal(posted(k), 1); assert.equal(k.api.named('deleteMessage').length, 1); assert.equal(k.state.tgGroup.welcome, undefined); assert.equal(s.steps.find((x) => x.what === 'the pinned welcome').action, 'failed');
});
test('after a dry run that said "missing", the page says "keep" once the check has put it back', async () => {
  const h = await applied(); h.api.vanish(h.state.tgGroup.welcome.mid); await h.g.setup({ dry: true }); h.tick(HOUR); await h.g.sweep(); assert.equal(welcomeRow(h.g.view()).action, 'keep');
});

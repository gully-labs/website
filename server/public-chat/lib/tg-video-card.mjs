// Sends a card: a short video with the words under it and buttons, or plain words. The same file in both homes of the chat guard.
// A video is uploaded once; after that Telegram's own file id is used (kept in `have`, with the sum of the file, so a new cut is uploaded
// again). When the video cannot be sent the still picture goes out (<name>.jpg next to it), and without one the words alone: a check, a
// link or a welcome never fails because of a picture.
import crypto from 'node:crypto';
import fs from 'node:fs';

/** what is wrong with the chat or the moment, not with the picture: a second try with less would fail too, or send twice */
const NOT_THE_PICTURE = /not modified|blocked|chat not found|not enough rights|kicked|not a member|deactivated|too many requests|asked us to wait|message to edit not found|can't be edited|MESSAGE_ID_INVALID|chat_write_forbidden|have no rights|upgraded to a supergroup|ephemeral|query is too old/i;
export const markup = (c) => ({ inline_keyboard: c.buttons ?? [] });
/** nobody knows whether it went out: no words from Telegram, or an error of a server on the way */
export const noAnswer = (e) => !e?.notSent && (!e?.description || / 5\d\d$/.test(e.message ?? '')) && !(e?.retryAfter > 0);
const words = (c) => ({ text: c.text, parse_mode: 'HTML', link_preview_options: { is_disabled: true }, ...(c.buttons ? { reply_markup: markup(c) } : {}) });

export function createCards({ api, file = null, have = {}, persist = () => {}, log = () => {} }) {
  const sums = new Map();
  /** the video of a card: { file, sha, still } or null */
  function banner(id) {
    if (!id) return null; if (sums.has(id)) return sums.get(id);
    const f = file ? file(id) : null; const still = f?.replace(/\.mp4$/, '.jpg');
    const v = f && fs.existsSync(f) ? { file: f, sha: crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex').slice(0, 16), still: still !== f && fs.existsSync(still) ? still : null } : null;
    sums.set(id, v); return v;
  }
  const remember = (id, sha, m) => { const f = m?.animation?.file_id ?? m?.document?.file_id; if (f && have[id]?.id !== f) { have[id] = { id: f, sha }; persist(); } };
  // A message only one person sees has its own way out (the caller opens the private chat).
  // No words from Telegram = nobody knows whether it went out: said again only in a private chat, where a second copy does no harm
  // (an edit may be tried with less at any time: done twice it does no harm)
  const less = (e, where, edit = false) => !where.ephemeral_message_parameters && !where.receiver_user_id && ((edit ? !e.description : noAnswer(e)) ? Number(where.chat_id) > 0 : !NOT_THE_PICTURE.test(e.description ?? '')) && !(e.retryAfter > 0);

  /** a new message */
  async function sendCard(where, c) {
    const b = banner(c.banner); if (!b) return api.call('sendMessage', { ...where, ...words(c) });
    const fields = { ...where, caption: c.text, parse_mode: 'HTML', reply_markup: markup(c) }; const old = have[c.banner];
    try {
      if (old?.sha === b.sha) { try { return await api.call('sendAnimation', { ...fields, animation: old.id }); } catch (e) { if (!/file/i.test(e.description ?? '')) throw e; delete have[c.banner]; } }
      const m = await api.upload('sendAnimation', fields, 'animation', b.file, 'video/mp4', `${c.banner}.mp4`); remember(c.banner, b.sha, m); return m;
    } catch (e) { if (!less(e, where)) throw e; log(`card ${c.banner}: the video was not sent (${e.description ?? 'no answer'})`); }
    if (b.still) { try { return await api.upload('sendPhoto', fields, 'photo', b.still, 'image/jpeg', `${c.banner}.jpg`); } catch (e) { if (!less(e, where)) throw e; } }
    return api.call('sendMessage', { ...where, ...words(c) });
  }
  /** the same card in place of an earlier one: method = editMessageMedia or editEphemeralMessageMedia. Words without a picture under a
   *  message that has one keep that picture */
  async function editCard(method, where, c) {
    const caption = () => api.call(method.replace('Media', 'Caption'), { ...where, caption: c.text, parse_mode: 'HTML', reply_markup: markup(c) });
    const b = banner(c.banner);
    if (!b) { try { return await api.call(method.replace('Media', 'Text'), { ...where, text: c.text, parse_mode: 'HTML', reply_markup: markup(c) }); } catch (e) { if (!/no text in the message/i.test(e.description ?? '')) throw e; return caption(); } }
    const media = (m) => ({ type: 'animation', media: m, caption: c.text, parse_mode: 'HTML' }); const old = have[c.banner];
    try {
      if (old?.sha === b.sha) { try { return await api.call(method, { ...where, media: media(old.id), reply_markup: markup(c) }); } catch (e) { if (!/file/i.test(e.description ?? '')) throw e; delete have[c.banner]; } }
      const m = await api.upload(method, { ...where, media: media('attach://banner'), reply_markup: markup(c) }, 'banner', b.file, 'video/mp4', `${c.banner}.mp4`); remember(c.banner, b.sha, m); return m;
    } catch (e) { if (!less(e, where, true)) throw e; log(`card ${c.banner}: the video was not changed (${e.description ?? 'no answer'})`); return caption(); }
  }
  return { banner, sendCard, editCard };
}

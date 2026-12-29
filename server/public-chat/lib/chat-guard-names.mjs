// Who is who in the public chat t.me/GullyLabsChat. The ONLY file of the guard that differs between its two homes (this one and
// gully-ops l3/routerhouse-bot/lib/): the bot this copy speaks for, and the other bot that may guard the chat instead of it.
// Everything else of the guard is the same file in both places; scripts/test-public-chat.mjs holds the sums.
export const BOT = 'GullyLabsBot';
export const OTHER = 'routerhousebot';
export const BOT_URL = `https://t.me/${BOT}`;
export const OTHER_URL = `https://t.me/${OTHER}`;
/** where the owner decides held requests */
export const ADMIN_PAGE = 'admin.gullylabs.xyz, Telegram > Gully Labs chat';
/** cards of its own (words, video, buttons) in place of the ones in tg-chat-cards.mjs */
export { LOOK } from '../look.mjs'

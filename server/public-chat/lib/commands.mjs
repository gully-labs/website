import { SHARED } from './shared.mjs';
/** the commands of the public chat, from the guard's one list */
export const telegramMenu = (scope) => (scope === 'communityGroup' ? SHARED.commands : []);

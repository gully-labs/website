// chat-guard-shared.json: the sums of the guard's files, its scam words and its command menu, made in gully-ops (chat-guard-shared.mjs --write).
import fs from 'node:fs';
export const SHARED = JSON.parse(fs.readFileSync(new URL('./chat-guard-shared.json', import.meta.url), 'utf8'));

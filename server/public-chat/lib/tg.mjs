// The Telegram wire (same pattern as the Swoop bot, gully-offerwall api/src/bot/telegram.ts, written fresh for Node with no
// dependencies). DRY RUN is the default: in `dry` mode no method touches the network; every call is kept in `sent` (the admin
// "what would be sent" view and the tests read it). `live` needs RH_BOT_SEND=live AND a token. The token only ever appears
// inside the request URL built here; errors carry Telegram's own reason, never the URL.
import fs from 'node:fs';

const TIMEOUT = 15_000;
export const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

/** Telegram flood control (HTTP 429 "retry after N"): wait that long and try again. At most `tries` tries and `capMs` of total
 *  waiting; past that the error is thrown with a plain-words `description` ("Telegram asked us to wait N seconds"). */
export async function withRetry(fn, { tries = 3, capMs = 120_000, wait = sleep, log = () => {} } = {}) {
  let waited = 0;
  for (let i = 1; ; i += 1) {
    try { return await fn(); } catch (e) {
      const ra = Number(e?.retryAfter);
      if (!(ra > 0) || i >= tries) { if (ra > 0) e.description = `Telegram asked us to wait ${ra} seconds and it still said so after ${i} tries`; throw e; }
      const ms = Math.ceil(ra * 1000) + 500;
      if (waited + ms > capMs) { e.description = `Telegram asked us to wait ${ra} seconds, more than we wait here: run it again in a minute`; throw e; }
      log(`telegram said wait ${ra}s; waiting`); waited += ms; await wait(ms);
    }
  }
}

/** Before a send that must never go out twice: one small read (getMe). No answer to it = Telegram was not reached and nothing was sent, which is a clear
 *  failure (notSent), so the caller may try again. Once the read came back, an unclear answer to the send itself stays unclear. (2026-12-27: the 1 PM post) */
export async function reachFirst(api) {
  if (!api.live) return; const r = await api.read('getMe');
  if (!r.ok && r.net) throw Object.assign(new Error('Telegram could not be reached, so nothing was sent'), { notSent: true });
}

export class TelegramApi {
  constructor({ token = () => null, mode = () => 'dry', fetchImpl = fetch, log = () => {} } = {}) {
    this.token = token; this.mode = mode; this.f = fetchImpl; this.log = log;
    /** dry-run calls, newest last, at most 200 */
    this.sent = [];
  }
  get configured() { return Boolean(this.token()); }
  get live() { return this.mode() === 'live' && this.configured; }

  async call(method, params = {}) {
    if (!this.live) {
      this.sent.push({ method, params, at: Date.now() });
      if (this.sent.length > 200) this.sent.shift();
      this.log(`telegram dry run: ${method}`);
      return null;
    }
    const r = await this.f(`https://api.telegram.org/bot${this.token()}/${method}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(params),
      signal: AbortSignal.timeout(method === 'getUpdates' ? 40_000 : TIMEOUT),
    });
    const j = await r.json().catch(() => null);
    if (!r.ok || !j?.ok) {
      const e = new Error(`telegram ${method} ${r.status}`);
      e.retryAfter = j?.parameters?.retry_after;
      e.description = String(j?.description ?? '').slice(0, 120);
      throw e;
    }
    return j.result;
  }

  /** a read the admin "Test" button makes (getMe / getChat): always reaches Telegram when a token is there, even in dry mode */
  async read(method, params = {}) {
    const t = this.token();
    if (!t) return { ok: false, description: 'no token saved' };
    try {
      const r = await this.f(`https://api.telegram.org/bot${t}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(params), signal: AbortSignal.timeout(TIMEOUT) });
      const j = await r.json().catch(() => null);
      // 5xx = a gateway in front of Telegram, not Telegram: no answer
      return j && typeof j === 'object' && (j.ok || !(r.status >= 500 || j.error_code >= 500)) ? { ok: !!j.ok, result: j.result, description: j.ok ? undefined : String(j.description ?? `HTTP ${r.status}`).slice(0, 120), ...(j.ok ? {} : { retryAfter: j.parameters?.retry_after }) } : { ok: false, net: true, description: `Telegram did not answer (HTTP ${r.status})` };
    } catch (e) { return { ok: false, net: true, description: e?.name === 'TimeoutError' ? 'Telegram did not answer' : 'network error' }; }
  }

  async upload(method, fields, field, file, type, name) {
    if (!this.live) return this.call(method, { ...fields, [field]: `file:${name}` });
    const f = new FormData();
    for (const [k, v] of Object.entries(fields)) if (v !== undefined) f.set(k, typeof v === 'string' ? v : JSON.stringify(v));
    f.set(field, new Blob([Buffer.isBuffer(file) ? file : fs.readFileSync(file)], { type }), name);
    const r = await this.f(`https://api.telegram.org/bot${this.token()}/${method}`, { method: 'POST', body: f, signal: AbortSignal.timeout(30_000) });
    const j = await r.json().catch(() => null);
    if (!r.ok || !j?.ok) { const e = new Error(`telegram ${method} ${r.status}`); e.retryAfter = j?.parameters?.retry_after; e.description = String(j?.description ?? '').slice(0, 120); throw e; }
    return j.result;
  }

  static keyboard(buttons) {
    // webApp: a Mini App button (Telegram allows it in private chats only; screens send url buttons to groups)
    return buttons?.length ? { inline_keyboard: buttons.map((row) => row.map((b) => (b.webApp ? { text: b.text, web_app: { url: b.webApp } } : b.url ? { text: b.text, url: b.url } : { text: b.text, callback_data: String(b.data ?? '').slice(0, 64) }))) } : undefined;
  }
}

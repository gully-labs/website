/*
 * Chips and small states.
 *   <gl-token chain="6714" address="0x…" symbol="DAI" logo="https://…" verified></gl-token>
 *     image mark; without `logo` and with `meta` set (a URL template, e.g. https://testnet.gullycore.xyz/v1/tokens/{chain}/{address},
 *     the Gully Core token-metadata contract: { symbol, logo, verified }) it looks the token up; with no image a kit-palette
 *     identicon (never a letter blob). No `meta`, no request: a page never logs a failed lookup it did not ask for.
 *   <gl-chain chain="6714" name="Anubis" icon="https://…svg" rpc="https://…"></gl-chain>  kit icon + name + live health dot
 *     (green when the RPC answers eth_chainId with this id within 4 s, grey when not checked or not answering).
 *   <gl-live-badge></gl-live-badge>  "Live" with a pulse.   <gl-status-chip state="good|warning|serious|critical" label="…">
 *   <gl-skeleton w="60%" h="16"></gl-skeleton>
 */
import { define, identicon, esc } from './gl-core.js';

const metaCache = new Map();
async function tokenMeta(tpl, chain, address) {
  const url = tpl.replace('{chain}', encodeURIComponent(chain)).replace('{address}', encodeURIComponent(address));
  if (!metaCache.has(url)) metaCache.set(url, fetch(url, { headers: { accept: 'application/json' } }).then((r) => (r.ok ? r.json() : null)).then((j) => j?.data || j).catch(() => null));
  return metaCache.get(url);
}
function identiconSvg(address, size) {
  const { bg, fg, cells } = identicon(address); let r = '';
  for (let i = 0; i < 15; i++) if (cells[i]) { const col = Math.floor(i / 5), row = i % 5; for (const c of col === 2 ? [2] : [col, 4 - col]) r += `<rect x="${c}" y="${row}" width="1" height="1"/>`; }
  return `<svg viewBox="-0.5 -0.5 6 6" width="${size}" height="${size}" aria-hidden="true"><rect x="-0.5" y="-0.5" width="6" height="6" fill="${bg}"/><g fill="${fg}">${r}</g></svg>`;
}
const chip = `:host{display:inline-flex;vertical-align:middle;font:var(--gl-font);color:var(--gl-ink)}.c{display:inline-flex;align-items:center;gap:6px;min-height:28px;padding:2px 10px 2px 3px;border:1px solid var(--gl-line);border-radius:var(--gl-pill);background:var(--gl-surface);white-space:nowrap}
.m{position:relative;flex:none;border-radius:50%;overflow:hidden;display:grid}.m img,.m svg{width:100%;height:100%;display:block;object-fit:cover}
.v{width:14px;height:14px;color:var(--gl-up)}b{font-weight:600}`;

export class GlToken extends HTMLElement {
  static observedAttributes = ['chain', 'address', 'symbol', 'logo', 'verified', 'size'];
  constructor() { super(); this._r = this.attachShadow({ mode: 'open' }); }
  connectedCallback() { this.render(); this.load(); }
  attributeChangedCallback(n) { if (!this.isConnected) return; this.render(); if (n === 'address' || n === 'chain') this.load(); }
  async load() {
    if (this.getAttribute('logo') || !this.getAttribute('meta') || !this.getAttribute('address') || !this.getAttribute('chain')) return;
    const m = await tokenMeta(this.getAttribute('meta'), this.getAttribute('chain'), this.getAttribute('address'));
    if (!m) return;
    if (m.logo && !this.getAttribute('logo')) this.setAttribute('logo', m.logo);
    if (m.symbol && !this.getAttribute('symbol')) this.setAttribute('symbol', m.symbol);
    if (m.verified && !this.hasAttribute('verified')) this.setAttribute('verified', '');
  }
  render() {
    const s = Number(this.getAttribute('size') || 22), sym = this.getAttribute('symbol') || '', logo = this.getAttribute('logo'), addr = this.getAttribute('address') || sym;
    const mark = logo ? `<img src="${esc(logo)}" alt="" width="${s}" height="${s}" loading="lazy">` : identiconSvg(addr, s);
    this._r.innerHTML = `<style>${chip}</style><span class="c" part="chip"><span class="m" style="width:${s}px;height:${s}px">${mark}</span><b>${esc(sym || (addr ? addr.slice(0, 6) + '…' : ''))}</b>${this.hasAttribute('verified') ? '<svg class="v" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-label="verified"><path d="M20 6 9 17l-5-5"/></svg>' : ''}</span>`;
    const img = this._r.querySelector('img'); if (img) img.onerror = () => { img.replaceWith(Object.assign(document.createElement('span'), { innerHTML: identiconSvg(addr, s) }).firstChild); };
  }
}

const health = new Map();
async function probe(rpc, chain) {
  if (!health.has(rpc)) health.set(rpc, (async () => {
    try {
      const ab = new AbortController(); const t = setTimeout(() => ab.abort(), 4000);
      const r = await fetch(rpc, { method: 'POST', signal: ab.signal, headers: { 'content-type': 'application/json' }, body: '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}' });
      clearTimeout(t); const j = await r.json(); return parseInt(j.result, 16) === Number(chain);
    } catch { return false; }
  })());
  return health.get(rpc);
}
export class GlChain extends HTMLElement {
  static observedAttributes = ['chain', 'name', 'icon', 'rpc'];
  constructor() { super(); this._r = this.attachShadow({ mode: 'open' }); this._ok = null; }
  connectedCallback() { this.render(); const rpc = this.getAttribute('rpc'); if (rpc) probe(rpc, this.getAttribute('chain')).then((ok) => { this._ok = ok; this.render(); }); }
  attributeChangedCallback() { if (this.isConnected) this.render(); }
  render() {
    const name = this.getAttribute('name') || `Chain ${this.getAttribute('chain') || ''}`, icon = this.getAttribute('icon');
    const st = this._ok === null ? 'unknown' : this._ok ? 'up' : 'down';
    this._r.innerHTML = `<style>${chip}.d{position:absolute;right:-2px;bottom:-2px;width:8px;height:8px;border-radius:50%;border:2px solid var(--gl-surface);background:var(--gl-muted)}.d.up{background:var(--gl-up)}.d.down{background:var(--gl-down)}.m{overflow:visible}</style>
<span class="c" part="chip" title="${esc(name)}: ${st === 'up' ? 'RPC answering' : st === 'down' ? 'RPC not answering' : 'not checked'}"><span class="m" style="width:22px;height:22px">${icon ? `<img src="${esc(icon)}" alt="" width="22" height="22" style="border-radius:50%">` : identiconSvg(name, 22)}<i class="d ${st === 'unknown' ? '' : st}" aria-hidden="true"></i></span><b>${esc(name)}</b></span>`;
  }
}

export class GlLiveBadge extends HTMLElement {
  connectedCallback() {
    (this._r ||= this.attachShadow({ mode: 'open' })).innerHTML = `<style>:host{display:inline-flex}.b{display:inline-flex;align-items:center;gap:6px;font:600 .72rem/1 ui-monospace,monospace;letter-spacing:.08em;text-transform:uppercase;color:var(--gl-up);padding:5px 9px;border-radius:var(--gl-pill);border:1px solid currentColor}
i{width:7px;height:7px;border-radius:50%;background:currentColor;animation:p 1.6s ease-in-out infinite}@keyframes p{50%{opacity:.3}}@media (prefers-reduced-motion:reduce){i{animation:none}}</style><span class="b" part="badge"><i></i>${esc(this.textContent.trim() || 'Live')}</span>`;
  }
}

const STATES = { good: ['--gl-up', 'M20 6 9 17l-5-5'], warning: ['--gl-warn', 'M12 9v4M12 17h.01'], serious: ['--gl-warn', 'M12 8v5M12 16h.01'], critical: ['--gl-down', 'M18 6 6 18M6 6l12 12'] };
export class GlStatusChip extends HTMLElement {
  static observedAttributes = ['state', 'label'];
  constructor() { super(); this._r = this.attachShadow({ mode: 'open' }); }
  connectedCallback() { this.render(); } attributeChangedCallback() { if (this.isConnected) this.render(); }
  render() {
    const [tok, path] = STATES[this.getAttribute('state')] || STATES.good;
    this._r.innerHTML = `<style>:host{display:inline-flex}.s{display:inline-flex;align-items:center;gap:5px;font:600 .78rem/1 system-ui,sans-serif;padding:5px 9px 5px 7px;border-radius:var(--gl-pill);border:1px solid var(${tok});color:var(--gl-ink)}svg{width:14px;height:14px;color:var(${tok})}</style><span class="s" part="chip"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="${path}"/></svg>${esc(this.getAttribute('label') || this.getAttribute('state') || 'good')}</span>`;
  }
}

export class GlSkeleton extends HTMLElement {
  connectedCallback() {
    const w = this.getAttribute('w') || '100%', h = this.getAttribute('h') || '16';
    (this._r ||= this.attachShadow({ mode: 'open' })).innerHTML = `<style>:host{display:block}i{display:block;width:${esc(w)};height:${Number(h) || 16}px;border-radius:8px;background:linear-gradient(90deg,var(--gl-surface-2),var(--gl-line),var(--gl-surface-2));background-size:200% 100%;animation:s 1.4s linear infinite}@keyframes s{from{background-position:200% 0}to{background-position:-200% 0}}@media (prefers-reduced-motion:reduce){i{animation:none}}</style><i part="bone" aria-hidden="true"></i>`;
    this.setAttribute('aria-busy', 'true');
  }
}

define('gl-token', GlToken);
define('gl-chain', GlChain);
define('gl-live-badge', GlLiveBadge);
define('gl-status-chip', GlStatusChip);
define('gl-skeleton', GlSkeleton);

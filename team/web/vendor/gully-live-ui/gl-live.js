/*
 * Live activity on one stream.
 *   <gl-live-source id="core-live" src="https://…/v1/live" poll="https://…/v1/live/recent" interval="15000"></gl-live-source>
 *     connects to a Server-Sent Events URL (reconnect with backoff); when SSE is not available or keeps failing it polls
 *     `poll` (a JSON array of events) every `interval` ms. Emits a `gl-event` DOM event per new event, detail = event.
 *   <gl-ticker source="core-live" max="20"></gl-ticker>   a slim marquee of the latest events; pauses on hover/focus.
 *   <gl-feed source="core-live" max="8"></gl-feed>        a list where new events slide in at the top.
 * Event schema (gl-core normalizeEvent): { ts, chainId, kind, title, amount, href }. Nothing is invented: with no events
 * the ticker/feed show their `empty` text.
 */
import { define, parseSse, normalizeEvent, ago, esc, reducedMotion } from './gl-core.js';

export class GlLiveSource extends HTMLElement {
  constructor() { super(); this.events = []; this._seen = new Set(); this._fails = 0; }
  connectedCallback() { this.style.display = 'none'; this.start(); }
  disconnectedCallback() { this.stop(); }
  stop() { this._es?.close(); this._es = null; clearTimeout(this._t); this._ab?.abort(); }
  emit(raw) {
    const e = normalizeEvent(raw); if (!e) return;
    const key = `${e.ts}|${e.kind}|${e.title}`; if (this._seen.has(key)) return; this._seen.add(key);
    this.events.unshift(e); this.events.length = Math.min(this.events.length, 200);
    this.dispatchEvent(new CustomEvent('gl-event', { detail: e, bubbles: true }));
  }
  start() {
    const src = this.getAttribute('src');
    if (src && typeof EventSource === 'function' && this._fails < 3) {
      try {
        this._es = new EventSource(src);
        this._es.onmessage = (m) => { this._fails = 0; const p = parseSse(`data: ${m.data}`); if (p) this.emit(p.data); };
        this._es.onerror = () => { this._fails++; this._es?.close(); this._es = null; this._t = setTimeout(() => this.start(), Math.min(30000, 1000 * 2 ** this._fails)); };
        return;
      } catch { this._fails++; }
    }
    this.poll();
  }
  async poll() {
    const url = this.getAttribute('poll'); if (!url) return;
    const every = Number(this.getAttribute('interval') || 15000);
    try {
      this._ab = new AbortController();
      const r = await fetch(url, { signal: this._ab.signal, headers: { accept: 'application/json' } });
      if (r.ok) { const j = await r.json(); const list = Array.isArray(j) ? j : j.data || j.events || []; list.slice().reverse().forEach((e) => this.emit(e)); }
    } catch { /* keep polling */ }
    if (this.isConnected) this._t = setTimeout(() => this.poll(), document.hidden ? every * 4 : every);
  }
}

const base = `:host{display:block;font:var(--gl-font);color:var(--gl-ink);min-width:0}a{color:inherit;text-decoration:none}a:hover{text-decoration:underline}
.k{font:600 .72em/1 ui-monospace,monospace;letter-spacing:.06em;text-transform:uppercase;color:var(--gl-muted)}.m{color:var(--gl-muted);font-size:.85em}.empty{color:var(--gl-muted);font-size:.9em;padding:8px 0}`;

class Listening extends HTMLElement {
  connectedCallback() {
    this._r ||= this.attachShadow({ mode: 'open' });
    const id = this.getAttribute('source'); this._src = id ? document.getElementById(id) : this.closest('gl-live-source');
    this._on = (e) => this.add(e.detail); this._src?.addEventListener('gl-event', this._on);
    this.items = (this._src?.events || []).slice(0, this.max); this.render();
    this._clock = setInterval(() => this.tick?.(), 15000);
  }
  disconnectedCallback() { this._src?.removeEventListener('gl-event', this._on); clearInterval(this._clock); }
  get max() { return Number(this.getAttribute('max') || 8); }
  add(e) { this.items.unshift(e); this.items.length = Math.min(this.items.length, this.max); this.render(true); }
  item(e, tag = 'span') { const inner = `<span class="k">${esc(e.kind)}</span> <span>${esc(e.title)}</span>${e.amount != null ? ` <b>${esc(e.amount)}</b>` : ''} <span class="m" data-ts="${e.ts}">${esc(ago(e.ts))}</span>`; return e.href ? `<a href="${esc(e.href)}">${inner}</a>` : `<${tag}>${inner}</${tag}>`; }
  tick() { this._r.querySelectorAll('[data-ts]').forEach((n) => { n.textContent = ago(Number(n.dataset.ts)); }); }
}

export class GlTicker extends Listening {
  render() {
    const still = reducedMotion();
    const list = this.items.map((e) => `<li>${this.item(e)}</li>`).join('');
    this._r.innerHTML = `<style>${base}
.bar{overflow:hidden;border:1px solid var(--gl-line);border-radius:var(--gl-pill);background:var(--gl-surface);padding:0 14px;min-height:40px;display:flex;align-items:center;mask-image:linear-gradient(90deg,transparent,#000 24px,#000 calc(100% - 24px),transparent)}
ul{display:flex;gap:28px;margin:0;padding:0;list-style:none;white-space:nowrap;width:max-content;animation:${still ? 'none' : `m ${Math.max(20, this.items.length * 5)}s linear infinite`}}
.bar:hover ul,.bar:focus-within ul{animation-play-state:paused}@keyframes m{from{transform:translateX(0)}to{transform:translateX(-50%)}}</style>
<div class="bar" part="bar" role="marquee" aria-label="${esc(this.getAttribute('label') || 'Live activity')}">${this.items.length ? `<ul>${list}${still ? '' : list.replace(/<li>/g, '<li aria-hidden="true">')}</ul>` : `<span class="empty">${esc(this.getAttribute('empty') || 'Waiting for the first event…')}</span>`}</div>`;
  }
}

export class GlFeed extends Listening {
  render(fresh = false) {
    this._r.innerHTML = `<style>${base}
ol{list-style:none;margin:0;padding:0;display:grid;gap:2px}li{padding:10px 12px;border-radius:10px;border:1px solid transparent}li:hover{background:var(--gl-surface-2)}
li.new{animation:in .45s cubic-bezier(.2,.8,.2,1)}@keyframes in{from{opacity:0;transform:translateY(-8px);background:color-mix(in srgb,var(--gl-accent) 14%,transparent)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){li.new{animation:none}}</style>
${this.items.length ? `<ol aria-live="polite">${this.items.map((e, i) => `<li class="${fresh && i === 0 ? 'new' : ''}">${this.item(e)}</li>`).join('')}</ol>` : `<p class="empty">${esc(this.getAttribute('empty') || 'No activity yet. New events appear here as they happen.')}</p>`}`;
  }
}

define('gl-live-source', GlLiveSource);
define('gl-ticker', GlTicker);
define('gl-feed', GlFeed);

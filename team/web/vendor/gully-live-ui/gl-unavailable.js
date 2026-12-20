/*
 * <gl-unavailable cache-key="explorer:tvl:usd" line="Stats are updating" compact h="28" w="60%"></gl-unavailable>   (1.1.0)
 * The quiet state of a card whose source failed. If the product kept its last good value with
 * rememberStat(key, { text: '$1.2M' }) (gl-core, local cache, 24 h), this shows that text and a small "Updated N min ago"
 * chip; otherwise a skeleton and ONE plain line ("Stats are updating", `compact` drops the line when a neighbour card already
 * says it). It never prints a hostname, a retry timer, an env name or the error: the detail belongs in console.debug
 * (quiet(scope, err), gl-core) and on the status page. Re-reads the clock once a minute so the chip stays true.
 */
import { define, esc, recallStat, staleChip, UNAVAILABLE_LINE } from './gl-core.js';

const CSS = `:host{display:block;font:var(--gl-font);color:var(--gl-ink);min-width:0}
.v{font:var(--gl-font-num);font-variant-numeric:tabular-nums;color:var(--gl-ink);white-space:nowrap}
.c{display:inline-block;margin-top:6px;color:var(--gl-muted);font-size:.74em;letter-spacing:.02em}
.sk{border-radius:8px;background:linear-gradient(90deg,var(--gl-surface-2),var(--gl-line),var(--gl-surface-2));background-size:200% 100%;animation:gl-sh 1.4s linear infinite}
@keyframes gl-sh{from{background-position:200% 0}to{background-position:-200% 0}}
.l{margin-top:8px;color:var(--gl-muted);font-size:.9em}
@media (prefers-reduced-motion:reduce){.sk{animation:none}}`;

export class GlUnavailable extends HTMLElement {
  static observedAttributes = ['cache-key', 'line', 'compact', 'h', 'w'];
  constructor() { super(); this._r = this.attachShadow({ mode: 'open' }); }
  connectedCallback() { this.render(); this._t = setInterval(() => this.render(), 60_000); }
  disconnectedCallback() { clearInterval(this._t); }
  attributeChangedCallback() { if (this.isConnected) this.render(); }
  render() {
    const key = this.getAttribute('cache-key'), last = key ? recallStat(key) : null, text = last && last.v && typeof last.v.text === 'string' ? last.v.text : '';
    const line = this.getAttribute('line') || UNAVAILABLE_LINE, compact = this.hasAttribute('compact');
    const h = Number(this.getAttribute('h')) || 28, w = this.getAttribute('w') || '60%';
    this._r.innerHTML = `<style>${CSS}</style>` + (text
      ? `<div class="v" part="value">${esc(text)}</div><span class="c" part="chip">${esc(staleChip(last.at))}</span>`
      : `<div class="sk" part="skeleton" style="height:${h}px;width:${esc(w)}" aria-busy="true"${compact ? ` role="img" aria-label="${esc(line)}"` : ''}></div>${compact ? '' : `<div class="l" part="line">${esc(line)}</div>`}`);
  }
}
define('gl-unavailable', GlUnavailable);

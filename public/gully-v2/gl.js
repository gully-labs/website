/* Gully Labs Design System v2: component runtime. Plain script (no modules, no build), exposes window.GL.
   Charts are hand-built SVG; the large live line chart uses uPlot (MIT, assets/vendor). This file holds no data: every
   figure a page shows is passed in by that page from its own live source. Parts, options and markup: README.md. */
(function () {
  const IC = window.GL_ICONS || {};
  /* where this file is served from: asset paths (kit logo, owl) are built from it */
  const BASE = (window.GL_BASE || ((document.currentScript && document.currentScript.src) || "").replace(/[^/]*$/, ""));
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
  const RM = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const ic = (n, cls = "") => `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${IC[n] || ""}</svg>`;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const usd = (v, d) => { const a = Math.abs(v); if (a >= 1e6) return "$" + (v / 1e6).toFixed(d ?? 2) + "M"; if (a >= 1e3) return "$" + (v / 1e3).toFixed(d ?? 2) + "K"; return "$" + v.toFixed(d ?? 0); };
  const int = (v) => Math.round(v).toLocaleString("en-US");
  const mark = (p, size = "") => `<span class="mark ${size}"><img src="${p.mark}" alt="" width="20" height="20"></span>`;
  const cmark = (c, size = "") => `<img class="cmark ${size} ${c.light ? "onlight" : ""}" src="${c.mark}" alt="${esc(c.name)}" width="24" height="24">`;
  const series = () => [1, 2, 3, 4, 5].map((i) => css("--c" + i));
  const seq = () => [3, 2, 4, 1, 5].map((i) => css("--q" + i));

  /* ---------- theme ---------- */
  const theme = {
    mode() { return localStorage.getItem("gl-theme") || "dark"; },
    apply(m, broadcast = true) {
      const t = m === "system" ? (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark") : m;
      document.documentElement.dataset.theme = t; document.documentElement.dataset.mode = m;
      $$("[data-theme-toggle] button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.m === m)));
      hooks.theme.forEach((f) => f(t));
      if (broadcast) $$("iframe").forEach((f) => f.contentWindow && f.contentWindow.postMessage({ glTheme: m }, location.origin));
    },
    set(m) { try { localStorage.setItem("gl-theme", m); } catch (e) {} theme.apply(m); }
  };
  const hooks = { theme: [] };
  window.addEventListener("message", (e) => { if (e.origin === location.origin && e.data && e.data.glTheme) theme.apply(e.data.glTheme); });
  window.addEventListener("storage", (e) => { if (e.key === "gl-theme") theme.apply(e.newValue || "dark", false); });
  function themeToggle(el) {
    el.innerHTML = `<div class="seg" role="group" aria-label="Theme">${[["dark", "moon", "Dark"], ["light", "sun", "Light"], ["system", "monitor", "System"]].map(([m, i, l]) => `<button type="button" data-m="${m}" aria-pressed="false" title="${l}">${ic(i)}<span class="tl-l">${l}</span></button>`).join("")}</div>`;
    $$("button", el).forEach((b) => b.addEventListener("click", () => theme.set(b.dataset.m)));
    if (el.hasAttribute("data-compact")) $$(".tl-l", el).forEach((s) => s.classList.add("sr"));
  }

  /* ---------- icons ---------- */
  function icons(root = document) { $$("i[data-i]", root).forEach((n) => { n.outerHTML = ic(n.dataset.i, n.className); }); }

  /* ---------- tooltip ---------- */
  function tip(host) {
    let t = $(":scope > .tip", host); if (!t) { t = document.createElement("div"); t.className = "tip"; t.setAttribute("role", "status"); host.appendChild(t); }
    return {
      show(html, x, y) { t.innerHTML = html; t.classList.add("on"); const w = t.offsetWidth, hw = host.clientWidth; t.style.left = Math.max(0, Math.min(hw - w, x - w / 2)) + "px"; t.style.top = Math.max(0, y - t.offsetHeight - 10) + "px"; },
      hide() { t.classList.remove("on"); }
    };
  }

  /* ---------- sparkline ---------- */
  function spark(el, arr) {
    const W = 88, H = 34, P = 3;
    function draw(a) {
      const mn = Math.min(...a), mx = Math.max(...a), r = mx - mn || 1;
      const pts = a.map((v, i) => [P + (i * (W - 2 * P)) / (a.length - 1), H - P - ((v - mn) / r) * (H - 2 * P)]);
      const d = pts.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" ");
      const last = pts[pts.length - 1];
      const keep = el.firstChild && el.firstChild.getAttribute && el.firstChild.getAttribute("preserveAspectRatio");
      el.innerHTML = `<svg class="spark" ${keep ? `preserveAspectRatio="${keep}"` : ""} viewBox="0 0 ${W} ${H}" aria-hidden="true"><path class="ar" d="${d} L${last[0]} ${H} L${P} ${H} Z"/><path class="ln" d="${d}"/></svg>`;
    }
    draw(arr); return { draw };
  }

  /* ---------- mini bars for a stat tile: one bar per point, stacked when there are several series ----------
     bars(el, { labels, series: [{ name, data }], fmt, aria }): hover or tap a bar for its value (tip); colours follow
     the series palette, so a stacked bar reads with the tile's split chips. A zero bar keeps a 1 px floor: real zeros
     stay visible as zeros, never hidden. */
  function bars(el, o) {
    const W = 240, H = 44, G = 2;
    function draw() {
      const cols = series(); const n = o.labels.length; const tot = o.labels.map((_, i) => o.series.reduce((s, x) => s + (x.data[i] || 0), 0));
      const mx = Math.max(...tot) || 1; const bw = (W - G * (n - 1)) / n;
      el.innerHTML = `<svg class="mbars" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${esc(o.aria || "")}">${o.labels.map((_, i) => { let y = H; return `<g data-i="${i}"><rect class="hit" x="${(i * (bw + G)).toFixed(2)}" y="0" width="${bw.toFixed(2)}" height="${H}"/>${o.series.map((s, k) => { const h = tot[i] ? Math.max(0, ((s.data[i] || 0) / mx) * (H - 2)) : 0; y -= h; return h ? `<rect x="${(i * (bw + G)).toFixed(2)}" y="${y.toFixed(2)}" width="${bw.toFixed(2)}" height="${h.toFixed(2)}" fill="${cols[k % cols.length]}"/>` : ""; }).join("")}${tot[i] ? "" : `<rect class="zero" x="${(i * (bw + G)).toFixed(2)}" y="${H - 1}" width="${bw.toFixed(2)}" height="1"/>`}</g>`; }).join("")}</svg>`;
      const t = tip(el); const f = o.fmt || ((v) => String(v));
      const show = (g) => { const i = +g.dataset.i; const r = g.getBoundingClientRect(), hr = el.getBoundingClientRect(); t.show(`<b>${esc(o.labels[i])}</b>${o.series.map((s) => `<div>${o.series.length > 1 ? esc(s.name) + " " : ""}${f(s.data[i] || 0)}</div>`).join("")}`, r.left - hr.left + r.width / 2, 0); };
      $$("g[data-i]", el).forEach((g) => { g.addEventListener("pointerenter", () => show(g)); g.addEventListener("click", () => show(g)); });
      el.onpointerleave = () => t.hide();
    }
    draw(); hooks.theme.push(draw); return { draw, o };
  }

  /* ---------- a number that rolls to its new value (instant with reduced motion) ---------- */
  function roll(el, to, fmt, from) {
    const start = from ?? +(el.dataset.n ?? to); el.dataset.n = String(to);
    if (start === to || matchMedia("(prefers-reduced-motion: reduce)").matches) { el.textContent = fmt(to); return; }
    const t0 = performance.now(), d = 700;
    const step = (t) => { const k = Math.min(1, (t - t0) / d), e = 1 - Math.pow(1 - k, 3); el.textContent = fmt(start + (to - start) * e); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }

  /* ---------- stat tile ---------- */
  function kpi(el, o) {
    el.classList.add("pane", "kpi");
    el.innerHTML = `<span class="l">${o.icon ? ic(o.icon) : ""}${esc(o.label)}</span><span class="v num">${o.fmt(o.data[o.data.length - 1])}</span><span class="d ${o.dcls || ""}">${esc(o.sub || "")}</span><span class="spk"></span>`;
    const sp = o.spark === false ? null : spark($(".spk", el), o.data);
    if (!sp) $(".spk", el).remove(); else { const g = $(".spk svg", el); g.setAttribute("preserveAspectRatio", "none"); }
    const v = $(".v", el);
    return {
      push(x, sub) { o.data = o.data.slice(1).concat(x); v.textContent = o.fmt(x); if (sub) $(".d", el).textContent = sub; if (sp) sp.draw(o.data); if (!RM) { v.classList.add("flash"); setTimeout(() => v.classList.remove("flash"), 700); } },
      get data() { return o.data; }
    };
  }

  /* ---------- stacked bars ---------- */
  function stack(el, o) {
    const H = o.h || 220, W = 640, L = 44, B = 24, T = 8;
    el.classList.add("chart");
    function draw() {
      const cols = o.palette === "seq" ? seq() : series();
      const n = o.labels.length, tot = o.labels.map((_, i) => o.series.reduce((s, x) => s + x.data[i], 0));
      const mx = Math.max(...tot) * 1.1, bw = (W - L) / n, gap = Math.max(4, bw * 0.28);
      const y = (v) => T + (H - T - B) * (1 - v / mx);
      let g = "";
      for (let k = 0; k <= 3; k++) { const v = (mx / 3) * k, yy = y(v); g += `<line class="gl" x1="${L}" x2="${W}" y1="${yy}" y2="${yy}"/><text class="ax" x="${L - 8}" y="${yy + 4}" text-anchor="end">${o.fmt(v)}</text>`; }
      let bars = "";
      o.labels.forEach((lab, i) => {
        let acc = 0; const x = L + i * bw + gap / 2, w = bw - gap;
        o.series.forEach((s, si) => { const v = s.data[i]; const y0 = y(acc), y1 = y(acc + v); acc += v; const h = Math.max(0, y0 - y1 - (si ? 2 : 0)); bars += `<rect class="b" x="${x.toFixed(1)}" y="${y1.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="${si === o.series.length - 1 ? 3 : 1}" fill="${cols[si % cols.length]}"/>`; });
        if (n <= 14 || i % Math.ceil(n / 7) === 0 || i === n - 1) bars += `<text class="ax" x="${x + w / 2}" y="${H - 6}" text-anchor="middle">${lab}</text>`;
        bars += `<rect class="hit" data-i="${i}" x="${L + i * bw}" y="0" width="${bw}" height="${H - B}"/>`;
      });
      el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.aria)}">${g}<line class="base" x1="${L}" x2="${W}" y1="${H - B}" y2="${H - B}"/>${bars}</svg>`;
      const t = tip(el);
      $$(".hit", el).forEach((h) => {
        const on = () => { const i = +h.dataset.i; $$("rect.b", el).forEach((r, ri) => r.classList.toggle("dim", Math.floor(ri / o.series.length) !== i)); const r = h.getBoundingClientRect(), er = el.getBoundingClientRect(); t.show(`<b>${o.labels[i]}</b>` + o.series.map((s, si) => `<div><span class="k"><i class="sw" style="background:${cols[si % cols.length]}"></i>${esc(s.name)}</span><span class="num">${o.fmt(s.data[i])}</span></div>`).reverse().join("") + `<div><span class="k">Total</span><span class="num">${o.fmt(tot[i])}</span></div>`, r.left - er.left + r.width / 2, r.top - er.top + 40); };
        h.addEventListener("mouseenter", on); h.addEventListener("mouseleave", () => { $$("rect.b", el).forEach((r) => r.classList.remove("dim")); t.hide(); });
      });
      if (o.legend) o.legend.innerHTML = o.series.map((s, si) => `<span><i class="sw" style="background:${cols[si % cols.length]}"></i>${s.mark ? `<img class="cmark sm ${/elysium/.test(s.mark) ? "onlight" : ""}" src="${s.mark}" alt="">` : ""}${esc(s.name)}</span>`).join("");
    }
    draw(); hooks.theme.push(draw);
    return { draw, o };
  }

  /* ---------- split bar ---------- */
  function split(el, o) {
    function draw() {
      const cols = o.palette === "seq" ? seq() : series(); const tot = o.items.reduce((s, x) => s + x.v, 0) || 1;
      el.innerHTML = `<div class="split" role="img" aria-label="${esc(o.aria)}">${o.items.map((x, i) => `<i style="flex-grow:${x.v};background:${cols[i % cols.length]}" title="${esc(x.name)}"></i>`).join("")}</div>
        <div class="split-rows">${o.items.map((x, i) => `<div><i class="sw" style="background:${cols[i % cols.length]}"></i><span style="display:flex;align-items:center;gap:8px;min-width:0">${x.mark ? `<img class="cmark sm ${/elysium/.test(x.mark) ? "onlight" : ""}" src="${x.mark}" alt="">` : ""}<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(x.name)}</span></span><b>${o.fmt(x.v)}</b><em>${((x.v / tot) * 100).toFixed(0)}%</em></div>`).join("")}</div>`;
    }
    draw(); hooks.theme.push(draw); return { draw, o };
  }

  /* ---------- donut ---------- */
  function donut(el, o) {
    const R = 50, C = 2 * Math.PI * R;
    function draw() {
      const cols = o.colors ? o.colors.map(css) : series(); const tot = o.items.reduce((s, x) => s + x.v, 0) || 1; let off = 0;
      const arcs = o.items.map((x, i) => { const len = (x.v / tot) * C; const s = `<circle cx="64" cy="64" r="${R}" stroke="${cols[i % cols.length]}" stroke-dasharray="${Math.max(0, len - 2.5)} ${C}" stroke-dashoffset="${-off}" transform="rotate(-90 64 64)"><title>${esc(x.name)}: ${x.v}</title></circle>`; off += len; return s; }).join("");
      el.innerHTML = `<div class="donut"><svg viewBox="0 0 128 128" role="img" aria-label="${esc(o.aria)}"><circle cx="64" cy="64" r="${R}" stroke="var(--line)"/>${arcs}<text x="64" y="66" text-anchor="middle">${o.center ?? int(tot)}</text><text class="s" x="64" y="84" text-anchor="middle">${esc(o.centerLabel || "")}</text></svg>
        <div class="split-rows" style="margin:0">${o.items.map((x, i) => `<div><i class="sw" style="background:${cols[i % cols.length]}"></i><span>${esc(x.name)}</span><b>${o.fmt ? o.fmt(x.v) : x.v}</b><em>${((x.v / tot) * 100).toFixed(0)}%</em></div>`).join("")}</div></div>`;
    }
    draw(); hooks.theme.push(draw); return { draw, o };
  }

  /* ---------- progress ring ---------- */
  function ring(el, pct, label, tone = "--accent") {
    const R = 30, C = 2 * Math.PI * R;
    el.classList.add("ring");
    el.innerHTML = `<svg viewBox="0 0 72 72" role="img" aria-label="${esc(label)}: ${Math.round(pct)}%"><circle class="bgc" cx="36" cy="36" r="${R}"/><circle class="fg" cx="36" cy="36" r="${R}" stroke="var(${tone})" stroke-dasharray="${C}" stroke-dashoffset="${C}" transform="rotate(-90 36 36)"/><text x="36" y="41" text-anchor="middle">${Math.round(pct)}%</text></svg>`;
    const fg = $(".fg", el); requestAnimationFrame(() => requestAnimationFrame(() => { fg.style.strokeDashoffset = String(C * (1 - pct / 100)); }));
    return { set(p) { fg.style.strokeDashoffset = String(C * (1 - p / 100)); $("text", el).textContent = Math.round(p) + "%"; } };
  }

  /* ---------- live line chart (uPlot) ---------- */
  function line(el, o) {
    el.classList.add("uplot-host"); let u = null;
    function make() {
      if (u) u.destroy(); const cols = series(); const w = Math.max(200, el.clientWidth), h = o.h || 240;
      const axis = { stroke: css("--ink-3"), grid: { stroke: css("--line"), width: 1 }, ticks: { stroke: css("--line"), width: 1, size: 4 }, font: "500 11px " + css("--font"), size: 36 };
      u = new uPlot({
        width: w, height: h, padding: [8, 8, 0, 0], legend: { show: false }, cursor: { points: { size: 8, fill: css("--surface"), width: 2 }, y: false, drag: { x: false, y: false } },
        scales: { x: { time: false } },
        axes: [Object.assign({}, axis, { values: (s, v) => v.map((i) => o.labels[i] ?? "") , space: 64 }), Object.assign({}, axis, { values: (s, v) => v.map(o.fmt), size: 52 })],
        series: [{}].concat(o.series.map((s, i) => ({ label: s.name, stroke: cols[i % cols.length], width: 2, points: { show: false }, fill: o.series.length === 1 ? cols[0] + "1F" : undefined })))
      }, [o.labels.map((_, i) => i)].concat(o.series.map((s) => s.data)), el);
      const t = tip(el);
      u.over.addEventListener("mousemove", () => { const i = u.cursor.idx; if (i == null) return t.hide(); t.show(`<b>${o.labels[i]}</b>` + o.series.map((s, si) => `<div><span class="k"><i class="sw" style="background:${cols[si % cols.length]}"></i>${esc(s.name)}</span><span class="num">${o.fmt(s.data[i])}</span></div>`).join(""), u.cursor.left + 52, u.cursor.top); });
      u.over.addEventListener("mouseleave", () => t.hide());
      if (o.legend) o.legend.innerHTML = o.series.map((s, i) => `<span><i class="sw" style="background:${cols[i % cols.length]}"></i>${s.mark ? `<span class="mark sm" style="width:16px;height:16px;border-radius:4px"><img src="${s.mark}" alt="" style="width:11px;height:11px"></span>` : ""}${esc(s.name)}</span>`).join("");
    }
    make(); hooks.theme.push(make);
    let rw = 0; new ResizeObserver(() => { if (Math.abs(el.clientWidth - rw) > 4) { rw = el.clientWidth; u && u.setSize({ width: Math.max(200, el.clientWidth), height: o.h || 240 }); } }).observe(el);
    return { push(vals, label) { o.labels = o.labels.slice(1).concat(label); o.series.forEach((s, i) => { s.data = s.data.slice(1).concat(vals[i]); }); u.setData([o.labels.map((_, i) => i)].concat(o.series.map((s) => s.data))); }, o };
  }

  /* ---------- drill-down bar chart ---------- */
  function drill(el, o) {
    el.classList.add("chart");
    let at = null;
    function bars(items, fmt, title) {
      const mx = Math.max(...items.map((x) => x.v)) || 1;
      return `<div class="drill-list" role="list" aria-label="${esc(title)}">${items.map((x, i) => `<button type="button" role="listitem" class="drow" data-i="${i}" ${x.sub ? "" : "disabled"} style="display:grid;grid-template-columns:minmax(0,148px) minmax(0,1fr) 72px;gap:12px;align-items:center;width:100%;min-height:40px;text-align:left;border-radius:8px;padding:0 6px">
        <span style="display:flex;align-items:center;gap:8px;font-size:13px;font-weight:500;min-width:0">${x.mark ? (x.chain ? `<img class="cmark sm ${/elysium/.test(x.mark) ? "onlight" : ""}" src="${x.mark}" alt="">` : `<span class="mark sm"><img src="${x.mark}" alt=""></span>`) : ""}<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(x.name)}</span></span>
        <span style="height:12px;background:var(--sunk);border-radius:3px;overflow:hidden"><i style="display:block;height:100%;width:${((x.v / mx) * 100).toFixed(1)}%;background:var(--accent);border-radius:3px;transition:width var(--t-slow) var(--ease)"></i></span>
        <b class="num" style="font-size:13px;font-weight:500;text-align:right">${fmt(x.v)}</b></button>`).join("")}</div>`;
    }
    function draw() {
      const top = `<div class="drill-crumb">${at == null ? `<span>${esc(o.title)}</span><span class="ink3" style="margin-left:auto;font-size:12px">Select a row to open it</span>` : `<button type="button" class="back">${ic("chevron-left", "s16")}${esc(o.title)}</button>${ic("chevron-right", "s16")}<b style="color:var(--ink)">${esc(o.items[at].name)}</b>`}</div>`;
      el.innerHTML = top + bars(o.items, o.fmt, o.title) + (at == null ? "" : `<div class="drill-sub"><div class="ink2" style="font-size:12px;margin-bottom:6px">${esc(o.items[at].name)} by chain</div>${bars(o.items[at].sub, o.fmt, o.items[at].name + " by chain")}<div class="ink3" style="font-size:12px;margin-top:8px">Last 14 days</div><div class="dspark"></div></div>`);
      $$(".drill-list:first-of-type .drow", el).forEach((b) => { b.addEventListener("click", () => { at = at === +b.dataset.i ? null : +b.dataset.i; draw(); }); if (at === +b.dataset.i) b.style.background = "var(--accent-wash)"; b.addEventListener("mouseenter", () => { if (at !== +b.dataset.i) b.style.background = "var(--raised)"; }); b.addEventListener("mouseleave", () => { if (at !== +b.dataset.i) b.style.background = ""; }); });
      const back = $(".back", el); if (back) back.addEventListener("click", () => { at = null; draw(); });
      const ds = $(".dspark", el); if (ds) { const s = spark(ds, o.items[at].trend || o.items[at].sub.map((x) => x.v)); ds.firstChild.style.cssText = "width:100%;height:48px"; ds.firstChild.setAttribute("preserveAspectRatio", "none"); }
    }
    draw(); return { open(i) { at = i; draw(); }, draw };
  }

  /* ---------- timeline ---------- */
  function timeline(el, items) {
    el.classList.add("tl");
    const row = (x) => `<li><span class="nd ${x.tone || ""}">${ic(x.icon || "circle-check")}</span><span><b>${esc(x.title)}</b><small>${esc(x.sub || "")}</small></span><time>${esc(x.t)}</time></li>`;
    el.innerHTML = items.map(row).join("");
    return { push(x, max = 6) { el.insertAdjacentHTML("afterbegin", row(x)); el.firstElementChild.classList.add("new"); while (el.children.length > max) el.lastElementChild.remove(); } };
  }

  /* ---------- table with show-more ---------- */
  function table(el, o) {
    const limit = o.limit || 12; let open = false;
    function draw() {
      el.innerHTML = `<div class="tbl-wrap"><table class="tbl"><caption class="sr">${esc(o.caption)}</caption><thead><tr>${o.cols.map((c) => `<th class="${c.r ? "r" : ""}" scope="col">${esc(c.label)}</th>`).join("")}</tr></thead><tbody>${o.rows.map((r, i) => `<tr ${!open && i >= limit ? "hidden" : ""}>${o.cols.map((c) => `<td class="${c.r ? "r" : ""}">${c.html ? c.html(r) : esc(c.get(r))}</td>`).join("")}</tr>`).join("")}</tbody></table></div>` +
        (o.rows.length > limit ? `<button type="button" class="showmore" aria-expanded="${open}">${ic(open ? "chevron-down" : "plus", "s16")}${open ? "Show fewer" : `Show ${o.rows.length - limit} more`}</button>` : "");
      const b = $(".showmore", el); if (b) b.addEventListener("click", () => { open = !open; draw(); });
    }
    draw(); return { draw, o, flash(i) { const tr = $$("tbody tr", el)[i]; if (tr) { tr.classList.remove("flash"); void tr.offsetWidth; tr.classList.add("flash"); } } };
  }

  /* ---------- toasts ---------- */
  function toasts() { let h = $(".toasts"); if (!h) { h = document.createElement("div"); h.className = "toasts"; h.setAttribute("aria-live", "polite"); document.body.appendChild(h); } return h; }
  function toast(o) {
    const h = toasts(); const t = document.createElement("div"); t.className = "toast";
    t.innerHTML = `<span class="ti ${o.tone || ""}">${o.mark ? `<span class="mark sm" style="width:28px;height:28px"><img src="${o.mark}" alt="" style="width:18px;height:18px"></span>` : ic(o.icon || "bell")}</span><span><b>${esc(o.title)}</b><p>${esc(o.body || "")}</p>${o.meta ? `<p class="ink3">${esc(o.meta)}</p>` : ""}</span><button type="button" class="x" aria-label="Dismiss">${ic("x", "s16")}</button><i class="life"></i>`;
    const kill = () => { t.classList.add("out"); setTimeout(() => t.remove(), 280); };
    $(".x", t).addEventListener("click", kill); h.appendChild(t); while (h.children.length > 3) h.firstElementChild.remove();
    setTimeout(kill, o.ms || 6000); return t;
  }

  /* ---------- change highlight, celebration, the mark in depth ---------- */
  function lit(el) { if (!el) return; el.classList.remove("lit"); void el.offsetWidth; el.classList.add("lit"); }
  /* cheer({ title, text, action, onAction }): for a real completion (task reviewed, payout claimed, release green). The kit owl, never stock confetti. */
  function cheer(o) {
    const s = document.createElement("div"); s.className = "scrim"; s.setAttribute("role", "dialog"); s.setAttribute("aria-modal", "true"); s.setAttribute("aria-label", o.title);
    s.innerHTML = `<div class="modal"><div class="cheer"><div class="stage"><svg viewBox="0 0 148 148" aria-hidden="true"><circle cx="74" cy="74" r="70"/></svg><img src="${BASE}assets/kit/owl-thumbs-up.png" alt="" width="116" height="116">${[0, 45, 90, 135, 180, 225, 270, 315].map(() => "<i></i>").join("")}</div><h2>${esc(o.title)}</h2>${o.text ? `<p>${esc(o.text)}</p>` : ""}</div><div class="mf"><button type="button" class="btn ghost" data-x>Close</button>${o.action ? `<button type="button" class="btn primary" data-a>${esc(o.action)}</button>` : ""}</div></div>`;
    const back = document.activeElement; document.body.appendChild(s); $$(".stage i", s).forEach((d, k) => d.style.rotate = k * 45 + "deg");
    const close = () => { s.remove(); back && back.focus && back.focus(); };
    s.addEventListener("click", (e) => { if (e.target === s || e.target.closest("[data-x]")) close(); else if (e.target.closest("[data-a]")) { close(); o.onAction && o.onAction(); } });
    s.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); if (e.key === "Tab") { const f = $$("button", s); const i = f.indexOf(document.activeElement); e.preventDefault(); f[(i + (e.shiftKey ? f.length - 1 : 1)) % f.length].focus(); } });
    $("button:last-child", s).focus(); return { close };
  }
  /* mark3d(el): the kit mark file stacked on itself in 3D (no library). Follows the pointer; still when motion is reduced. */
  function mark3d(el) {
    const n = 7; el.classList.add("mark3d");
    el.innerHTML = `<div class="turn">${Array.from({ length: n }, (_, k) => ["logo-d", "logo-l"].map((c) => `<img class="${c}${k < n - 1 ? " dp" : ""}" src="${BASE}assets/kit/${c === "logo-d" ? "mark-reversed" : "mark-color"}.svg" alt="" data-z="${(k - n + 1) * 3}">`).join("")).join("")}</div>`;
    $$("img", el).forEach((m) => { m.style.transform = `translateZ(${m.dataset.z}px)`; });
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = $(".turn", el);
    el.addEventListener("pointermove", (e) => { const r = el.getBoundingClientRect(); el.classList.add("held"); t.style.setProperty("--ry", ((e.clientX - r.left) / r.width - 0.5) * 56 + "deg"); t.style.setProperty("--rx", (0.5 - (e.clientY - r.top) / r.height) * 40 + "deg"); });
    el.addEventListener("pointerleave", () => el.classList.remove("held"));
  }

  /* ---------- modal + palette ---------- */
  function modal(id) { const m = document.getElementById(id); if (!m) return; m.hidden = false; const f = $("button, a, input", m); f && f.focus(); const close = () => { m.hidden = true; }; $$("[data-close]", m).forEach((b) => (b.onclick = close)); m.onclick = (e) => { if (e.target === m) close(); }; m.onkeydown = (e) => { if (e.key === "Escape") close(); }; }
  function palette(items) {
    let s = $("#gl-palette"); if (!s) { s = document.createElement("div"); s.id = "gl-palette"; s.className = "scrim"; s.hidden = true; document.body.appendChild(s); }
    const render = (q = "") => { const f = items.filter((x) => (q || !x.deep) && x.label.toLowerCase().includes(q.trim().toLowerCase())); let g = ""; const html = f.map((x, i) => { const head = x.group !== g ? `<div class="grp">${esc((g = x.group))}</div>` : ""; return head + `<li role="option" aria-selected="${i === 0}" data-href="${esc(x.href || "")}">${x.mark ? `<span class="mark sm"><img src="${x.mark}" alt=""></span>` : ic(x.icon || "arrow-right")}${esc(x.label)}<small>${esc(x.hint || "")}</small></li>`; }).join(""); $("ul", s).innerHTML = html || `<li aria-disabled="true">No match. Try fewer words.</li>`; };
    s.innerHTML = `<div class="palette" role="dialog" aria-label="Command palette"><div class="pi">${ic("search")}<input type="text" placeholder="Search products, pages and actions" aria-label="Search"><kbd>Esc</kbd></div><ul role="listbox"></ul></div>`;
    render();
    const inp = $("input", s); inp.oninput = () => render(inp.value);
    const open = () => { s.hidden = false; inp.value = ""; render(); setTimeout(() => inp.focus(), 10); };
    const close = () => { s.hidden = true; };
    s.onclick = (e) => { if (e.target === s) close(); const li = e.target.closest("li[data-href]"); if (li && li.dataset.href) location.href = li.dataset.href; };
    s.onkeydown = (e) => { if (e.key === "Escape") close(); const opts = $$("li[role=option]", s); let i = opts.findIndex((o) => o.getAttribute("aria-selected") === "true"); if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); i = (i + (e.key === "ArrowDown" ? 1 : -1) + opts.length) % opts.length; opts.forEach((o, j) => o.setAttribute("aria-selected", String(j === i))); opts[i].scrollIntoView({ block: "nearest" }); } if (e.key === "Enter" && opts[i] && opts[i].dataset.href) location.href = opts[i].dataset.href; };
    document.addEventListener("keydown", (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); open(); } });
    $$("[data-palette]").forEach((b) => b.addEventListener("click", open));
    return { open, close };
  }

  /* ---------- sidebar with fold-out groups ---------- */
  function sidebar(el, o) {
    const item = (x) => `<a href="${x.go ? "#" + x.go : x.href || "#"}" ${x.go ? `data-go="${x.go}"` : ""} ${x.ext ? 'target="_blank" rel="noopener"' : ""} class="${x.on ? "on" : ""}${x.gap ? " gap" : ""}" ${x.on ? 'aria-current="page"' : ""}>${x.mark ? `<span class="mark sm"><img src="${x.mark}" alt=""></span>` : ic(x.icon)}<span>${esc(x.label)}</span>${x.cnt ? `<span class="cnt${x.bad ? " bad" : ""}">${x.cnt}</span>` : ""}${x.ext ? ic("external-link", "ext") : ""}</a>`;
    el.innerHTML = (o.brand ? `<a class="brand" href="${o.brandHref || "#"}" aria-label="${esc(o.brandLabel || "Gully Labs")}"><img src="${BASE}assets/kit/logotype-reversed.svg" alt="Gully Labs" class="logo-d" width="133" height="24"><img src="${BASE}assets/kit/logotype-color.svg" alt="Gully Labs" class="logo-l" width="133" height="24"></a>${o.surface ? `<div class="surface">${esc(o.surface)}</div>` : ""}` : "") + (o.search ? `<button type="button" class="search" data-palette>${ic("search", "s16")}Search<kbd>Ctrl K</kbd></button>` : "") +
      `<nav class="nav" aria-label="${esc(o.aria || "Menu")}">` + o.items.map((x, gi) => x.lbl ? `<div class="lbl">${esc(x.lbl)}</div>` : x.group ? `<button type="button" class="g${x.gap ? " gap" : ""}" aria-expanded="${!!x.open}" aria-controls="sg-${gi}">${ic(x.icon)}<span>${esc(x.group)}</span>${ic("chevron-right", "chev s16")}</button><div class="sub" id="sg-${gi}"><div>${x.children.map(item).join("")}</div></div>` : item(x)).join("") + `</nav>` + (o.foot ? `<div class="side-foot">${o.help ? `<nav class="nav" aria-label="Help">${item(Object.assign({ label: "Help", icon: "life-buoy" }, o.help))}</nav>` : ""}<div class="tgl" data-theme-toggle data-compact></div>${o.sys ? `<div class="sys">${o.sys}</div>` : ""}</div>` : o.sys ? `<div class="sys">${o.sys}</div>` : "");
    $$("[data-theme-toggle]", el).forEach((t) => { themeToggle(t); $$("button", t).forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.m === theme.mode()))); });
    $$("button.g", el).forEach((b) => b.addEventListener("click", () => b.setAttribute("aria-expanded", String(b.getAttribute("aria-expanded") !== "true"))));
  }

  /* ---------- phone tabs + menu sheet ---------- */
  function phoneNav(o) {
    const bar = document.createElement("nav"); bar.className = "ptabs"; bar.setAttribute("aria-label", "Tabs");
    bar.innerHTML = o.tabs.map((t) => t.menu ? `<button type="button" class="pm">${ic("menu")}<span>${esc(t.label)}</span></button>` : `<a href="${t.go ? "#" + t.go : t.href || "#"}" ${t.go ? `data-go="${t.go}"` : ""} class="${t.on ? "on" : ""}">${ic(t.icon)}<span>${esc(t.label)}</span></a>`).join("");
    document.body.appendChild(bar);
    const sh = document.createElement("div"); sh.className = "sheet"; sh.hidden = true; sh.setAttribute("role", "dialog"); sh.setAttribute("aria-label", "Menu");
    sh.innerHTML = `<div class="sh"><img src="${BASE}assets/kit/mark-reversed.svg" class="logo-d" alt="" width="25" height="24"><img src="${BASE}assets/kit/mark-color.svg" class="logo-l" alt="" width="25" height="24"><b style="font-size:15px">Menu</b><span style="flex:1"></span><button type="button" class="btn icon ghost" aria-label="Close menu">${ic("x")}</button></div><div class="sb"><div class="side-in"></div><div style="padding:16px 4px" data-theme-toggle></div></div>`;
    document.body.appendChild(sh);
    sidebar($(".side-in", sh), Object.assign({}, o.menu, { brand: false }));
    themeToggle($("[data-theme-toggle]", sh));
    const pm = $(".pm", bar); pm && pm.addEventListener("click", () => { sh.hidden = false; $$("[data-theme-toggle] button", sh).forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.m === theme.mode()))); });
    $(".sh button", sh).addEventListener("click", () => { sh.hidden = true; });
    sh.addEventListener("click", (e) => { if (e.target.closest("a")) sh.hidden = true; });
    sh.addEventListener("keydown", (e) => { if (e.key === "Escape") sh.hidden = true; });
    return { open() { sh.hidden = false; } };
  }

  /* ---------- app shell (docs, admin, team portal, Command Center) ----------
     shell(o): sidebar + top bar (crumb, search, theme, optional account) + phone tabs and menu + palette, around the
     page element o.page (moved into <main class="page">). o: surface, icon, crumb, home (brand link), items (sidebar),
     tabs (phone), palette (items), sys (sidebar foot HTML), account ({ label, href } or null). No figures: each page
     fills its own from its own source. */
  function shell(o) {
    const page = o.page || $("#page");
    const app = document.createElement("div"); app.className = "app";
    app.innerHTML = `<aside class="side" id="side"></aside><div class="main"><header class="top"><a class="phone-only brand-sm" href="${esc(o.home || "/")}" aria-label="${esc(o.surface)} home"><img class="logo-d" src="${BASE}assets/kit/mark-reversed.svg" alt="" width="25" height="24"><img class="logo-l" src="${BASE}assets/kit/mark-color.svg" alt="" width="25" height="24"><b>${esc(o.surface)}</b></a><span class="crumb desk-only">${ic(o.icon || "book-open", "s16")}${esc(o.surface)}${o.crumb ? `${ic("chevron-right", "s16")}<b>${esc(o.crumb)}</b>` : ""}</span><span class="sp"></span>${o.tools || ""}${o.palette ? `<button type="button" class="btn icon ghost phone-only" data-palette aria-label="Search">${ic("search")}</button>` : ""}${o.account ? `<a class="who" href="${esc(o.account.href)}"><span class="av">${ic("user")}</span><span class="desk-only">${esc(o.account.label)}</span></a>` : ""}</header><main class="page" id="main"></main></div>`;
    document.body.insertBefore(app, document.body.firstChild);
    if (page) $("#main", app).appendChild(page);
    sidebar($("#side", app), { brand: true, brandHref: o.home || "/", surface: o.surface, items: o.items, sys: o.sys, search: !!o.palette, foot: true, help: o.help });
    const top = $(".top", app); const stick = () => { const h = $(".page-h h1", app); top.classList.toggle("stuck", h ? h.getBoundingClientRect().bottom < 52 : scrollY > 8); };
    addEventListener("scroll", stick, { passive: true }); stick(); app.stick = stick;
    if (o.tabs) phoneNav({ tabs: o.tabs, menu: { items: o.items } });
    if (o.palette) palette(o.palette);
    return app;
  }

  /* ---------- Atlas map: products, their Safes, fee flows ---------- */
  function atlas(el, o) {
    el.classList.add("atlas");
    let mode = null;
    const render = () => { const m = el.clientWidth < 560 ? "list" : "map"; if (m === mode) return; mode = m; m === "list" ? atlasList(el, o) : atlasMap(el, o); };
    new ResizeObserver(render).observe(el); render();
  }
  function atlasList(el, o) {
    const ps = o.products; const wk = (p) => p.rev30.slice(-7).reduce((a, b) => a + b, 0); const mx = Math.max(...ps.map(wk));
    el.innerHTML = `<div class="alist" role="list">${ps.map((p) => `<button type="button" role="listitem" class="arow" data-id="${p.id}">${mark(p, "sm")}<span class="an">${esc(p.name)}</span><span class="ab"><i style="width:${p.status === "soon" ? 0 : Math.max(4, (wk(p) / mx) * 100)}%"></i></span><span class="af num">${p.status === "soon" ? "Soon" : usd(wk(p), 1)}</span></button>`).join("")}</div><p class="ink3" style="font-size:12px;margin-top:8px">Fees into each product's own Safe, 7 days</p>`;
    $$(".arow", el).forEach((r, i) => { if (!i) r.classList.add("sel"); r.addEventListener("click", () => { $$(".arow.sel", el).forEach((x) => x.classList.remove("sel")); r.classList.add("sel"); o.onPick && o.onPick(ps.find((p) => p.id === r.dataset.id)); }); });
  }
  function atlasMap(el, o) {
    const ps = o.products; const areas = {}; ps.forEach((p) => (areas[p.area] = areas[p.area] || []).push(p));
    const W = 880, colX = { "Trade": 16, "Pay and identity": 16, "Chain and data": 664, "Creators": 664 }, startY = { "Trade": 36, "Pay and identity": 254, "Chain and data": 36, "Creators": 254 };
    let g = "", fl = "", sf = "", i = 0; const mx = Math.max(...ps.map((p) => p.rev30.slice(-7).reduce((a, b) => a + b, 0)));
    Object.entries(areas).forEach(([a, list]) => {
      const x = colX[a], y0 = startY[a]; g += `<text class="area" x="${x}" y="${y0 - 12}">${esc(a)}</text>`;
      list.slice(0, 3).forEach((p, j) => {
        const y = y0 + j * 60, left = x < 400, sx = 384, sy = 34 + i * 33; i++;
        const wk = p.rev30.slice(-7).reduce((s, v) => s + v, 0), sw = p.status === "soon" ? 0 : 1.5 + (wk / mx) * 6;
        const nx = left ? x + 200 : x, ny = y + 24;
        if (sw) fl += `<path class="fl" stroke-width="${sw.toFixed(1)}" d="M${nx} ${ny} C${left ? nx + 90 : nx - 90} ${ny} ${left ? sx - 70 : sx + 182} ${sy + 12} ${left ? sx : sx + 112} ${sy + 12}"/><path class="fl run" stroke-width="${Math.max(1.5, sw * 0.5).toFixed(1)}" d="M${nx} ${ny} C${left ? nx + 90 : nx - 90} ${ny} ${left ? sx - 70 : sx + 182} ${sy + 12} ${left ? sx : sx + 112} ${sy + 12}"/>`;
        sf += `<g class="safe"><rect x="${sx}" y="${sy}" width="112" height="24" rx="6"/><text x="${sx + 56}" y="${sy + 16}" text-anchor="middle">${p.status === "soon" ? "no Safe yet" : esc(p.name.split(" ")[0]) + " Safe"}</text></g>`;
        g += `<g class="node" tabindex="0" role="button" aria-label="${esc(p.name)}" data-id="${p.id}"><rect class="card" x="${x}" y="${y}" width="200" height="48" rx="10"/><rect class="pl" x="${x + 8}" y="${y + 8}" width="32" height="32" rx="8"/><image href="${p.mark}" x="${x + 14}" y="${y + 14}" width="20" height="20"/><text class="n" x="${x + 50}" y="${y + 21}">${esc(p.name)}</text><text class="f" x="${x + 50}" y="${y + 38}">${p.status === "soon" ? "Soon" : usd(wk, 1) + " fees, 7 days"}</text><circle class="st ${p.status === "soon" ? "soon" : "ok"}" cx="${x + 188}" cy="${y + 12}" r="4"/></g>`;
      });
    });
    const H = 440;
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Products by area; lines are fees going into each product's own Safe">${fl}${sf}${g}</svg>`;
    $$(".node", el).forEach((n) => { const pick = () => { $$(".node.sel", el).forEach((x) => x.classList.remove("sel")); n.classList.add("sel"); o.onPick && o.onPick(ps.find((p) => p.id === n.dataset.id)); }; n.addEventListener("click", pick); n.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(); } }); });
    const first = $(".node", el); first && first.classList.add("sel");
  }

  /* ---------- illustrations (hand-built SVG from the kit's block shapes; owl from the kit, unchanged) ---------- */
  const ill = {
    /* empty inbox: the two kit blocks as an open tray, a dashed path waiting for the first item */
    empty: () => `<svg class="ill" viewBox="0 0 200 140" aria-hidden="true"><rect class="blk-l" x="30" y="96" width="140" height="28" rx="6"/><g class="bob"><path class="blk-n" d="M60 40h80v14H75v30h25v12H60z"/><path class="blk-b" d="M85 64h55v32h-14V76h-41z"/></g><path class="dash" d="M150 20 C176 24 182 52 160 64"/><rect class="blk-s drift" x="146" y="12" width="12" height="12" rx="3"/></svg>`,
    /* charts waiting for data: bars grow from the kit blocks */
    chart: () => `<svg class="ill" viewBox="0 0 200 140" aria-hidden="true"><line class="blk-l" x1="24" y1="116" x2="176" y2="116"/><rect class="blk-n grow" x="40" y="66" width="22" height="50" rx="3"/><rect class="blk-b grow" style="animation-delay:.3s" x="72" y="46" width="22" height="70" rx="3"/><rect class="blk-s grow" style="animation-delay:.6s" x="104" y="30" width="22" height="86" rx="3"/><rect class="blk-l" x="136" y="56" width="22" height="60" rx="3" stroke-dasharray="4 4"/><path class="dash" d="M30 56 C60 40 100 22 150 34"/></svg>`,
    /* owl at work: kit owl on a navy plate, scan line over a ledger of blocks */
    owl: (src) => `<svg class="ill" viewBox="0 0 200 140" aria-hidden="true"><defs><clipPath id="oc${++illN}"><rect x="18" y="14" width="78" height="112" rx="12"/></clipPath></defs><rect class="plate" x="18" y="14" width="78" height="112" rx="12"/><g clip-path="url(#oc${illN})"><image class="bob" href="${src}" x="-6" y="8" width="126" height="189" preserveAspectRatio="xMidYMin slice"/></g><g><rect class="blk-l" x="108" y="24" width="74" height="92" rx="8"/><rect class="blk-b" x="118" y="36" width="40" height="6" rx="3"/><rect class="blk-s" x="118" y="50" width="54" height="6" rx="3"/><rect class="blk-n" x="118" y="64" width="30" height="6" rx="3"/><rect class="blk-s blink" x="118" y="78" width="46" height="6" rx="3"/><rect class="scan" x="110" y="28" width="70" height="10" rx="3"/></g></svg>`,
    /* hero: kit blocks as a map of products with flows into one Safe */
    hero: (ps) => { const pos = [[24, 28], [372, 40], [36, 262], [360, 252]]; const fl = [["M152 56 C196 56 196 150 196 168"], ["M372 68 C328 68 328 150 324 166"], ["M164 290 C204 290 204 214 206 214"], ["M360 280 C320 280 320 214 314 214"]];
      return `<svg class="ill" viewBox="0 0 520 360" aria-hidden="true">${fl.map((f) => `<path class="ln" opacity=".35" d="${f[0]}"/><path class="dash" d="${f[0]}"/>`).join("")}${ps.slice(0, 4).map((p, i) => { const [x, y] = pos[i]; return `<g class="drift" style="animation-delay:${-i * 1.5}s"><rect x="${x}" y="${y}" width="128" height="56" rx="12" fill="var(--surface)" stroke="var(--line-2)"/><rect x="${x + 10}" y="${y + 12}" width="32" height="32" rx="8" class="plate"/><image href="${p.mark}" x="${x + 16}" y="${y + 18}" width="20" height="20"/><text x="${x + 52}" y="${y + 27}" fill="var(--ink)" style="font:600 12px var(--font)">${esc(p.name)}</text><text x="${x + 52}" y="${y + 43}" fill="var(--ink-3)" style="font:500 10px var(--font)">${esc(p.area)}</text></g>`; }).join("")}</svg>`; }
  };
  let illN = 0;

  /* ---------- page boot ---------- */
  function boot() {
    icons(); $$("[data-theme-toggle]").forEach(themeToggle); theme.apply(theme.mode(), false);
    matchMedia("(prefers-color-scheme: light)").addEventListener("change", () => { if (theme.mode() === "system") theme.apply("system", false); });
  }

  window.GL = { version: "2.2.0", BASE, $, $$, ic, esc, usd, int, mark, cmark, css, theme, themeToggle, icons, tip, lit, cheer, mark3d, spark, bars, roll, kpi, stack, split, donut, ring, line, drill, timeline, table, toast, modal, palette, sidebar, phoneNav, shell, atlas, ill, hooks, boot, RM };
})();

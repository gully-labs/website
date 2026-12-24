/* Gully Labs site navigation: behaviour for the markup of server/site-nav.mjs (styles: /corp/gnav.css). One script for
   the home page, the server-drawn pages and the React pages. No dependency; the page calls GLNav.init(options) once.
   One model for mouse, touch and keyboard (owner report 2026-12-18): a click, tap, Enter or Space opens a menu and pins
   it until Escape, a click outside, a choice, or another menu; the mouse resting on a button opens it unpinned; a click
   on a menu the mouse opened pins it. Arrow keys walk rows and menus; Home and End jump; Escape closes and gives the
   focus back. The All panel and the phone sheet have a search field: typing filters every row, Enter opens the first
   match, Ctrl K (Cmd K) opens it from anywhere, on every page. While searching, the Ask Zayden row stays whatever is typed; Enter with no
   match opens it.
   options: onGoto(key) for [data-goto] rows, onArea(id) for [data-area] rows (return true when handled here),
   theme: { mode(), set(mode) } for the one theme button, onAsk() for the Ask Zayden row (return true when handled here).
   Returns { closeAll, drawer, search, destroy }. */
(function () {
  function init(o) {
    o = o || {};
    var doc = document, root = doc.documentElement, offs = [];
    var on = function (el, ev, fn, opt) { if (!el) return; el.addEventListener(ev, fn, opt); offs.push(function () { el.removeEventListener(ev, fn, opt); }); };
    var $$ = function (sel, el) { return Array.prototype.slice.call((el || doc).querySelectorAll(sel)); };
    var shown = function (el) { return !el.hidden && !el.closest("[hidden]"); };
    var menus = $$("[data-menu]").map(function (b) { return { b: b, m: doc.getElementById(b.dataset.menu), li: b.parentElement }; }).filter(function (x) { return x.m; });
    var all = menus.filter(function (x) { return x.b.hasAttribute("data-gn-all-btn"); })[0] || null;
    var rows = function (x) { return $$("input,a,button", x.m).filter(shown); };
    var cur = null, pinned = false, hov = false, hideT = 0;

    /* ---- current page */
    var here = location.pathname.replace(/(.)\/+$/, "$1");
    $$(".menu a[href], .drawer a[href]").forEach(function (a) {
      var h = a.getAttribute("href");
      if (h.charAt(0) !== "/" || a.hasAttribute("data-area")) return;
      if (h.split(/[?#]/)[0] === here && h.indexOf("#") < 0 && here !== "/") { a.setAttribute("aria-current", "page"); var li = a.closest(".gn-nav > li:not(.gn-li-all)"); if (li) li.querySelector("[data-menu]").classList.add("cur"); }
    });

    /* ---- desktop menus */
    function shut(x) { x.b.setAttribute("aria-expanded", "false"); x.m.classList.remove("open"); if (cur === x) { cur = null; pinned = false; hov = false; } }
    function closeAll(refocus) { clearTimeout(hideT); var x = cur; if (!x) return; var had = x.li.contains(doc.activeElement); shut(x); if (refocus && had) x.b.focus(); }
    function show(x, pin, focus, byHover) {
      clearTimeout(hideT);
      if (cur && cur !== x) shut(cur);
      cur = x; pinned = pin; hov = !!byHover;
      x.b.setAttribute("aria-expanded", "true"); x.m.classList.add("open");
      if (x !== all) {
        x.m.style.marginLeft = "";
        var over = x.m.getBoundingClientRect().right - (root.clientWidth - 8);
        if (over > 0) x.m.style.marginLeft = -Math.ceil(over) + "px";
      }
      /* All may use the window down to 8 px from its edge, so a laptop shows every row at once */
      else x.m.style.maxHeight = Math.max(240, Math.floor(root.clientHeight - x.m.getBoundingClientRect().top - 8)) + "px";
      $$(".gn-rows,.gn-cols", x.m).forEach(function (s) { s.scrollTop = 0; });
      if (focus) { var r = rows(x); (focus === "last" ? r[r.length - 1] : r[0]) && (focus === "last" ? r[r.length - 1] : r[0]).focus(); }
    }
    var mouse = function (e) { return e.pointerType === "mouse" && matchMedia("(hover:hover)").matches; };
    menus.forEach(function (x, i) {
      on(x.b, "click", function () { cur === x && pinned && !hov ? closeAll() : show(x, true); });
      on(x.li, "pointerenter", function (e) { if (!mouse(e)) return; clearTimeout(hideT); if (cur !== x) show(x, cur ? pinned : false, null, true); });
      on(x.li, "pointerleave", function (e) { if (mouse(e) && cur === x && !pinned) hideT = setTimeout(function () { if (cur === x && !pinned) shut(x); }, 200); });
      on(x.li, "focusout", function (e) { if (cur === x && e.relatedTarget && !x.li.contains(e.relatedTarget)) shut(x); });
      on(x.li, "keydown", function (e) {
        var r = rows(x), act = doc.activeElement, at = r.indexOf(act), onBtn = act === x.b, typing = act && act.tagName === "INPUT";
        var side = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
        if (side && !typing) { var n = menus[(i + side + menus.length) % menus.length]; e.preventDefault(); if (cur) show(n, true, onBtn ? null : "first"); if (onBtn || !cur) n.b.focus(); }
        else if (e.key === "ArrowDown") { e.preventDefault(); if (cur !== x) show(x, true); else { pinned = true; hov = false; } r = rows(x); (r[onBtn ? 0 : (at + 1) % r.length] || x.b).focus(); }
        else if (e.key === "ArrowUp") { e.preventDefault(); if (cur !== x) show(x, true); else { pinned = true; hov = false; } r = rows(x); (r[onBtn ? r.length - 1 : (at - 1 + r.length) % r.length] || x.b).focus(); }
        else if (e.key === "Home" && at >= 0 && !typing) { e.preventDefault(); r[0].focus(); }
        else if (e.key === "End" && at >= 0 && !typing) { e.preventDefault(); r[r.length - 1].focus(); }
      });
    });

    /* ---- search: one filter for the All panel and the sheet */
    var isAsk = function (r) { return /\/ask$/.test(r.getAttribute("href") || ""); };
    function filter(input) {
      var box = input.closest(".menu, .drawer"), q = input.value.trim().toLowerCase().split(/\s+/).filter(Boolean), hits = 0;
      $$("[data-gn-grp], .gn-one", box).forEach(function (g) {
        var head = (g.querySelector("h3,h4") || {}).textContent || "", n = 0;
        $$("a,button.mi,span.mi", g).forEach(function (r) {
          if (!r._k) r._k = (r.textContent + " " + (r.getAttribute("title") || "") + " " + head).toLowerCase();
          /* the menu's Ask Zayden row stays whatever is typed; it is not a match */
          var ask = isAsk(r), ok = ask || q.every(function (w) { return r._k.indexOf(w) >= 0; });
          r.hidden = !ok; if (ok) { n++; if (!ask) hits++; }
        });
        g.hidden = !n;
      });
      box.classList.toggle("gn-searching", q.length > 0);
      /* while searching every group shows its matches; after, each group is as its button says */
      $$(".gn-body", box).forEach(function (b) { var btn = box.querySelector('[aria-controls="' + b.id + '"]'); b.hidden = !q.length && !(btn && btn.getAttribute("aria-expanded") === "true"); });
      var none = box.querySelector(".gn-none"); if (none) none.hidden = hits > 0;
      return hits;
    }
    var first = function (input) { return $$("a,button.mi", input.closest(".menu, .drawer")).filter(function (r) { return shown(r) && !(input.value.trim() && isAsk(r)) && (input.value.trim() || !r.closest(".gn-body[hidden]")); })[0]; };
    $$("[data-gn-q]").forEach(function (input) {
      on(input, "input", function () { filter(input); });
      on(input, "keydown", function (e) {
        if (e.key === "Enter") { var f = first(input) || input.closest(".menu, .drawer").querySelector('a[href$="/ask"]'); if (f && input.value.trim()) { e.preventDefault(); f.click(); } }
        else if (e.key === "Escape" && input.value) { e.stopPropagation(); input.value = ""; filter(input); }
        else if (e.key === "ArrowDown" && input.closest(".drawer")) { var d = first(input); if (d) { e.preventDefault(); d.focus(); } }
      });
    });
    var reset = function () { $$("[data-gn-q]").forEach(function (i) { if (i.value) { i.value = ""; filter(i); } }); };

    /* ---- phone sheet */
    var dr = doc.querySelector("[data-drawer]"), bg = doc.querySelector("[data-burger]");
    var drawerOpen = function () { return !!bg && bg.getAttribute("aria-expanded") === "true"; };
    var inert = function (v) { if (!dr) return; var keep = dr.closest("[data-gn-frame]") || dr.parentElement; Array.prototype.forEach.call((keep.parentElement || doc.body).children, function (c) { if (c !== keep && !c.contains(dr) && c.tagName !== "SCRIPT") { if (v) c.setAttribute("inert", ""); else c.removeAttribute("inert"); } }); };
    function drawer(v, focusSearch) {
      if (!bg || !dr) return;
      var head = bg.closest("header");
      if (v && head) dr.style.setProperty("--gn-top", Math.max(0, Math.round(head.getBoundingClientRect().bottom)) + "px");
      bg.setAttribute("aria-expanded", String(v)); bg.setAttribute("aria-label", v ? "Close menu" : "Menu");
      dr.classList.toggle("open", v); root.classList.toggle("drawer-open", v); inert(v);
      if (v) { var s = dr.querySelector(".gn-sheet-in"); if (s) s.scrollTop = 0; if (focusSearch) { var q = dr.querySelector("[data-gn-q]"); if (q) q.focus(); } }
      else reset();
    }
    on(bg, "click", function () { drawer(!drawerOpen()); });
    on(window, "resize", function () { if (drawerOpen() && getComputedStyle(bg).display === "none") drawer(false); });
    $$("[data-gn-acc]", dr || doc).forEach(function (b) {
      on(b, "click", function () {
        var open = b.getAttribute("aria-expanded") !== "true";
        $$("[data-gn-acc]", dr).forEach(function (x) { if (x !== b) { x.setAttribute("aria-expanded", "false"); doc.getElementById(x.getAttribute("aria-controls")).hidden = true; } });
        b.setAttribute("aria-expanded", String(open)); doc.getElementById(b.getAttribute("aria-controls")).hidden = !open;
        if (open && b.scrollIntoView) b.scrollIntoView({ block: "nearest" });
      });
    });

    /* ---- search entry: the All panel on wide screens, the sheet on phones */
    function search() {
      if (bg && getComputedStyle(bg).display !== "none") { if (!drawerOpen()) drawer(true, true); else { var q = dr.querySelector("[data-gn-q]"); if (q) q.focus(); } return; }
      if (!all) return;
      show(all, true);
      var i = all.m.querySelector("[data-gn-q]"); if (i) { i.focus(); i.select(); }
    }
    $$("[data-gn-search]").forEach(function (b) { on(b, "click", function (e) { e.stopPropagation(); search(); }); });
    $$("[data-gn-all]").forEach(function (b) { on(b, "click", function (e) { e.stopPropagation(); search(); }); });

    /* ---- theme: one button, Dark -> Light -> System */
    var th = o.theme;
    var NAMES = { dark: "Dark", light: "Light", system: "System" };
    var label = function () { if (!th) return; var m = th.mode(); $$("[data-gn-theme]").forEach(function (b) { b.setAttribute("aria-label", "Theme: " + NAMES[m] + ". Change theme"); b.setAttribute("title", "Theme: " + NAMES[m]); }); };
    $$("[data-gn-theme]").forEach(function (b) { on(b, "click", function () { if (!th) return; var order = ["dark", "light", "system"]; th.set(order[(order.indexOf(th.mode()) + 1) % 3]); label(); }); });
    label();

    /* ---- document: Escape, Ctrl K, a choice, a click outside */
    on(doc, "keydown", function (e) {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k") { e.preventDefault(); search(); return; }
      if (e.key !== "Escape") return;
      closeAll(true); reset();
      if (drawerOpen()) { drawer(false); bg.focus(); }
    });
    on(doc, "click", function (e) {
      var t = e.target;
      var row = t.closest(".menu a,.menu button.mi,.drawer a,.drawer button.mi");
      var area = t.closest("[data-area]");
      if (area && o.onArea && o.onArea(area.dataset.area)) e.preventDefault();
      if (t.closest('.menu a[href$="/ask"], .drawer a[href$="/ask"]') && o.onAsk && o.onAsk()) e.preventDefault();
      if (row) { closeAll(true); if (drawerOpen()) drawer(false); reset(); }
      else if (!t.closest(".gn-nav > li") && !t.closest("[data-gn-search]")) closeAll(false);
      var gt = t.closest("[data-goto]");
      if (gt && o.onGoto) o.onGoto(gt.dataset.goto);
    });

    return { closeAll: closeAll, drawer: drawer, search: search, destroy: function () { closeAll(); if (drawerOpen()) drawer(false); offs.forEach(function (f) { f(); }); offs = []; } };
  }
  window.GLNav = { init: init };
  /* <script src="/corp/gnav.js" data-auto>, placed after the header: pages with no script of their own */
  var me = document.currentScript;
  if (me && me.hasAttribute("data-auto")) init({});
})();

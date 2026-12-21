/* Gully Labs Design System v2: site header menus and phone drawer (behaviour only; the page writes the markup).
   Markup contract (the gullylabs.xyz reach and nav gates read it):
     <header class="gtop"> ... <ul class="nav"><li><button data-menu="m1" aria-expanded="false" aria-controls="m1">..</button>
       <div class="menu" id="m1" role="group" aria-label="Products"><div class="grp"><h4>..</h4><a>..</a></div></div></li></ul>
       <div class="acts"> .. <button data-burger aria-controls="drawer" aria-expanded="false"> </div></header>
     <nav class="drawer" id="drawer" data-drawer aria-label="Menu"> .. </nav>
   One model for mouse, touch and keyboard (owner report 2026-12-18): a click, tap, Enter or Space opens a menu and pins
   it until Escape, a click outside, a choice, or another menu; the mouse resting on a button opens it unpinned; a click
   on a menu the mouse opened pins it. Arrow keys walk rows and menus; Escape closes and gives the focus back.
   GL.siteNav({ onGoto(key) }) wires it; [data-goto] rows call onGoto. */
(function () {
  function siteNav(o = {}) {
    const ic = (n) => (window.GL ? window.GL.ic(n) : "");
    const menus = [...document.querySelectorAll("[data-menu]")].map((b) => ({ b, m: document.getElementById(b.dataset.menu), li: b.parentElement }));
    const rows = (x) => [...x.m.querySelectorAll("a,button")];
    let cur = null, pinned = false, hov = false, hideT = 0;
    const shut = (x) => { x.b.setAttribute("aria-expanded", "false"); x.m.classList.remove("open"); if (cur === x) { cur = null; pinned = false; hov = false; } };
    const closeAll = (refocus) => { clearTimeout(hideT); const x = cur; if (!x) return; const had = x.li.contains(document.activeElement); shut(x); if (refocus && had) x.b.focus(); };
    function show(x, pin, focus, byHover = false) {
      clearTimeout(hideT);
      if (cur && cur !== x) shut(cur);
      cur = x; pinned = pin; hov = byHover;
      x.b.setAttribute("aria-expanded", "true"); x.m.classList.add("open");
      x.m.style.marginLeft = "";
      const over = x.m.getBoundingClientRect().right - (document.documentElement.clientWidth - 8);
      if (over > 0) x.m.style.marginLeft = `${-Math.ceil(over)}px`;
      x.m.scrollTop = 0;
      if (focus) { const r = rows(x); (focus === "last" ? r[r.length - 1] : r[0])?.focus(); }
    }
    const mouse = (e) => e.pointerType === "mouse" && matchMedia("(hover:hover)").matches;
    menus.forEach((x, i) => {
      x.b.addEventListener("click", () => (cur === x && pinned && !hov ? closeAll() : show(x, true)));
      x.li.addEventListener("pointerenter", (e) => { if (!mouse(e)) return; clearTimeout(hideT); if (cur !== x) show(x, cur ? pinned : false, null, true); });
      x.li.addEventListener("pointerleave", (e) => { if (mouse(e) && cur === x && !pinned) hideT = setTimeout(() => cur === x && !pinned && shut(x), 200); });
      x.li.addEventListener("focusout", (e) => { if (cur === x && e.relatedTarget && !x.li.contains(e.relatedTarget)) shut(x); });
      x.li.addEventListener("keydown", (e) => {
        const r = rows(x), at = r.indexOf(document.activeElement), onBtn = document.activeElement === x.b;
        const side = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
        if (side) { const n = menus[(i + side + menus.length) % menus.length]; e.preventDefault(); if (cur) show(n, true, onBtn ? null : "first"); if (onBtn || !cur) n.b.focus(); }
        else if (e.key === "ArrowDown") { e.preventDefault(); if (cur !== x) show(x, true); else { pinned = true; hov = false; } r[onBtn ? 0 : (at + 1) % r.length]?.focus(); }
        else if (e.key === "ArrowUp") { e.preventDefault(); if (cur !== x) show(x, true); else { pinned = true; hov = false; } r[onBtn ? r.length - 1 : (at - 1 + r.length) % r.length]?.focus(); }
        else if (e.key === "Home" && at >= 0) { e.preventDefault(); r[0].focus(); }
        else if (e.key === "End" && at >= 0) { e.preventDefault(); r[r.length - 1].focus(); }
      });
    });
    const dr = document.querySelector("[data-drawer]"), bg = document.querySelector("[data-burger]");
    const drawer = (on) => { if (!bg || !dr) return; bg.setAttribute("aria-expanded", String(on)); dr.classList.toggle("open", on); document.documentElement.classList.toggle("drawer-open", on); bg.innerHTML = ic(on ? "x" : "menu"); bg.setAttribute("aria-label", on ? "Close menu" : "Menu"); if (on) dr.scrollTop = 0; };
    const drawerOpen = () => !!bg && bg.getAttribute("aria-expanded") === "true";
    bg && bg.addEventListener("click", () => drawer(!drawerOpen()));
    addEventListener("resize", () => { if (drawerOpen() && bg && getComputedStyle(bg).display === "none") drawer(false); });
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      closeAll(true);
      if (drawerOpen()) { drawer(false); bg.focus(); }
    });
    document.addEventListener("click", (e) => {
      const row = e.target.closest(".menu a,.menu button,.drawer a,.drawer button");
      if (row && row.closest("[data-theme-toggle]")) return;
      if (row || !e.target.closest(".nav>li")) closeAll(!!row);
      if (row && drawerOpen()) drawer(false);
      const gt = e.target.closest("[data-goto]");
      if (gt && o.onGoto) o.onGoto(gt.dataset.goto);
    });
    return { closeAll, drawer };
  }
  window.GL = window.GL || {};
  window.GL.siteNav = siteNav;
})();

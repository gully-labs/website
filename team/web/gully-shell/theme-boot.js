/* Gully Labs Design System v2: theme before first paint. Load in <head>, synchronously, before any stylesheet that
   depends on it (no inline script: our CSP allows none). Dark is the default; Light and System are the visitor's saved
   choice (localStorage "gl-theme"); the device is followed only when System is picked. */
(function () {
  var m = null;
  try { m = localStorage.getItem("gl-theme"); } catch (e) {}
  if (m !== "light" && m !== "system") m = m === "dark" ? m : "dark";
  var t = m === "system" ? (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark") : m;
  document.documentElement.dataset.theme = t;
  document.documentElement.dataset.mode = m;
})();

/* Start picture: shows #start only while an installed app or a Telegram Mini App is really loading, and takes it away the
   moment the page is there. Source: gully-ops sites/_shared/start-picture (README.md). Plain script in <head>, before the first paint.
   data-in     where it may show: "telegram", "installed" (both by default)
   data-host   the hosts it belongs to, when one build serves several sites; empty = every host
   data-home   the paths the app opens on by itself; any other path was reached by a link
   data-hash   the address part after # of a plain opening (an app whose start address has one)
   data-query  search names that belong to a plain opening; any other one means a link
   data-picture  address of the drawing (a website: its visitors never load it); without it the drawing is in the page
   data-until  selector of the first real content; empty = the document is read
   Never for a link, a start code, a notification, a request to sign or pay, a reload, or a second opening in the same window. */
(function () {
  var me = document.currentScript, page = document.documentElement, o = me ? me.dataset : {}, loc = location
  var list = function (v, d) { return (v || d).split(' ').filter(Boolean) }
  var LIMIT = 1040, hash = loc.hash, where = list(o.in, 'telegram installed'), mode = function (m) { return matchMedia('(display-mode: ' + m + ')').matches }
  var telegram = /[#&]tgWebAppVersion=/.test(hash)
  var installed = navigator.standalone === true || ['standalone', 'fullscreen', 'minimal-ui', 'window-controls-overlay'].some(mode)
  function plain() {
    if (!(telegram && where.indexOf('telegram') >= 0) && !(installed && !telegram && where.indexOf('installed') >= 0)) return false
    if (o.host && list(o.host).indexOf(loc.hostname) < 0) return false
    if (list(o.home, '/').indexOf(loc.pathname) < 0) return false
    var own = list(o.query, ''), ok = true
    new URLSearchParams(loc.search).forEach(function (v, k) { if (own.indexOf(k) < 0) ok = false })
    if (!ok || /[#&]tgWebAppStartParam=[^&]/.test(hash) || (hash.length > 1 && !telegram && hash !== o.hash)) return false
    var nav = performance.getEntriesByType && performance.getEntriesByType('navigation')[0]
    if (nav && nav.type !== 'navigate') return false
    try { if (sessionStorage.getItem('start-picture')) return false; sessionStorage.setItem('start-picture', '1') } catch (e) { /* no storage: show it */ }
    return true
  }
  var still = matchMedia('(prefers-reduced-motion: reduce)').matches, root = document, watch, gone = false, shown = false
  function here() { return o.until ? !!root.querySelector(o.until) : root.readyState !== 'loading' }
  function drawn() { return performance.getEntriesByType('paint').some(function (e) { return e.name === 'first-contentful-paint' }) } // never over a page that can be read already
  function show() { shown = true; page.setAttribute('data-start', 'on') }
  function done() {
    if (gone) return; gone = true
    if (watch) watch.disconnect()
    if (!shown) return
    page.setAttribute('data-start', 'off')
    setTimeout(function () { page.removeAttribute('data-start'); var el = root.getElementById('start'); if (el) el.remove() }, still ? 0 : 170)
  }
  function look() { if (here()) done() }
  var on = false; try { on = !here() && plain() } catch (e) { /* an old browser opens without it */ }
  if (!on) return
  setTimeout(function () { if (!shown || !o.picture) done() }, LIMIT)
  addEventListener('error', function (e) { if (e.target && e.target.tagName === 'SCRIPT') done() }, true)
  if (o.until) { watch = new MutationObserver(look); watch.observe(page, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'hidden', 'data-ready', 'data-tab', 'style'] }) } else root.addEventListener('DOMContentLoaded', done)
  if (!o.picture) return show()
  fetch(o.picture).then(function (r) { return r.ok ? r.text() : '' }).then(function (t) {
    var p = t.trim().split('\n---\n'); if (gone || p.length < 4 || here() || drawn()) return done()
    var css = new CSSStyleSheet(); css.replaceSync(p[0]); root.adoptedStyleSheets = root.adoptedStyleSheets.concat(css)
    var el = root.createElement('div'); el.id = 'start'; el.setAttribute('aria-hidden', 'true'); el.innerHTML = p[1].split('{{mark}}').join(p[2]).split('{{light}}').join(p[3]); page.appendChild(el); show(); setTimeout(done, LIMIT)
  }).catch(done)
})()

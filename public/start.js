/* Start picture: shows #start only while an installed app or a Telegram Mini App is really loading, and takes it away the
   moment the page is there. Source: gully-ops sites/_shared/start-picture (README.md). Plain script in <head>, before the first paint.
   data-in     where it may show: "telegram", "installed" (both by default)
   data-host   the hosts it belongs to, when one build serves several sites; empty = every host
   data-home   the paths the app opens on by itself; any other path was reached by a link
   data-hash   the address part after # of a plain opening (an app whose start address has one)
   data-query  search names that belong to a plain opening; any other one means a link
   data-picture  address of the drawing (a website: its visitors never load it); without it the drawing is in the page
   data-keep   parts of stylesheet names the picture needs itself (its colours): those are waited for, not put aside
   data-look   where the site remembers Dark or Light, for a page that reads it only later with its app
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
  var still = matchMedia('(prefers-reduced-motion: reduce)').matches, root = document, watch, gone = false, shown = false, held = [], parsed
  function here() { return !held.length && (o.until ? !!root.querySelector(o.until) : root.readyState !== 'loading') }
  // A browser paints nothing at all while a stylesheet of the page is on its way. So while the picture covers everything, those
  // wait aside (print) and come back as they arrive; until the last one is in, the page itself stays hidden (data-start-wait).
  function sheets() { return [].slice.call(root.querySelectorAll('link[rel~="stylesheet"]')) }
  function read() { if (!parsed && root.readyState !== 'loading') parsed = sheets() } // those of the page itself; what the app adds later is not ours to hold
  function aside() {
    if (gone) return; read();
    (parsed || sheets()).forEach(function (l) {
      if (l.sheet || l.startSeen || l.media === 'print' || list(o.keep, '').some(function (k) { return (l.getAttribute('href') || '').indexOf(k) >= 0 })) return
      var media = l.media; l.startSeen = true; held.push(l); l.media = 'print'; page.setAttribute('data-start-wait', '')
      var back = l.startBack = function () { var i = held.indexOf(l); if (i < 0) return; l.media = media; held.splice(i, 1); if (!held.length) { page.removeAttribute('data-start-wait'); page.style.removeProperty('background-color') } look() }
      l.addEventListener('load', back, { once: true }); l.addEventListener('error', back, { once: true })
    })
  }
  function drawn() { return performance.getEntriesByType('paint').some(function (e) { return e.name === 'first-contentful-paint' }) } // never over a page that can be read already
  function chosen() { // the chosen look, so that light does not begin dark
    var l = null; try { l = o.look && localStorage.getItem(o.look) } catch (e) { /* no storage: dark */ }
    if (l === 'light' || (l === 'system' && matchMedia('(prefers-color-scheme: light)').matches)) page.setAttribute('data-theme', 'light')
  }
  function show() { shown = true; chosen(); page.setAttribute('data-start', 'on'); aside() }
  function done() {
    if (gone) return; gone = true
    if (watch) watch.disconnect()
    if (!shown) return
    var el = root.getElementById('start'); if (held.length && el) page.style.setProperty('background-color', getComputedStyle(el).backgroundColor) // the limit came first: its plain colour stays
    page.setAttribute('data-start', 'off')
    setTimeout(function () { page.removeAttribute('data-start'); var el = root.getElementById('start'); if (el) el.remove() }, still ? 0 : 170)
  }
  function look() { if (shown) { aside(); held.slice().forEach(function (l) { if (l.sheet) l.startBack() }) } if (here()) done() } // the sheet itself, not its late event
  var on = false; try { on = !here() && plain() } catch (e) { /* an old browser opens without it */ }
  if (!on) return
  read(); root.addEventListener('readystatechange', read)
  setTimeout(function () { if (!shown || !o.picture) done() }, LIMIT)
  addEventListener('error', function (e) { if (e.target && e.target.tagName === 'SCRIPT') done() }, true)
  if (o.until) { watch = new MutationObserver(look); watch.observe(page, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'hidden', 'data-ready', 'data-tab', 'style'] }) } else { watch = new MutationObserver(function () { if (shown) aside() }); watch.observe(page, { childList: true, subtree: true }); root.addEventListener('DOMContentLoaded', look) }
  if (!o.picture) return show()
  fetch(o.picture, { priority: 'high' }).then(function (r) { return r.ok ? r.text() : '' }).then(function (t) {
    var p = t.trim().split('\n---\n'); if (gone || p.length < 4 || here() || drawn() || performance.now() > 1000) return done()
    var css = new CSSStyleSheet(); css.replaceSync(p[0]); root.adoptedStyleSheets = root.adoptedStyleSheets.concat(css)
    var el = root.createElement('div'); el.id = 'start'; el.setAttribute('aria-hidden', 'true'); el.innerHTML = p[1].split('{{mark}}').join(p[2]).split('{{light}}').join(p[3]); page.appendChild(el); show(); setTimeout(done, LIMIT)
  }).catch(done)
})()

/* The one ad slot of the gullylabs.xyz home and All projects (server/ad-slot.mjs, off by default). Plain script.
   It asks Swoop once for a finished picture of the exact size and shows it with "Ad", who paid, "Why this ad" and "Hide".
   No cookie, no storage, no script from Swoop. No answer in four seconds, a wrong size or no ad = no ad.
   Our own robots (navigator.webdriver) and every other address than the two pages on gullylabs.xyz never ask Swoop and
   never report a view: a load alone is written down there. A robot sees a box drawn here instead. */
(function () {
  'use strict'
  var el = document.querySelector('[data-gl-ad]')
  if (!el) return
  var API = 'https://offers.kre8.fun', WAIT = 4000, MOVE = 24000, PAGES = { '/': 1, '/projects': 1 }
  /* The widest picture: 728 until Swoop serves 970x90 (it answers 400 today). The slot's height is the same for both. */
  var WIDEST = 728
  var ICON = { info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>', x: '<path d="M18 6 6 18M6 6l12 12"/>', user: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>', one: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M3 9h18"/>', flag: '<path d="M4 22V4s1-1 4-1 5 2 8 2 4-1 4-1v11s-1 1-4 1-5-2-8-2-4 1-4 1"/>', out: '<path d="M7 7h10v10M7 17 17 7"/>', tag: '<path d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z"/><path d="M7.5 7.5h.01"/>' }
  var ic = function (n) { return '<svg class="ga-i" viewBox="0 0 24 24" aria-hidden="true">' + ICON[n] + '</svg>' }
  var web = function (u, base) { try { var x = new URL(u); return x.protocol === 'https:' && (!base || x.origin === base) ? x.href : null } catch (e) { return null } }
  var calm = function () { return matchMedia('(prefers-reduced-motion: reduce)').matches || !!(navigator.connection && navigator.connection.saveData) }

  /* The size for this screen, the breakpoints of ad-slot.css. */
  var size = function () { return innerWidth < 768 ? [320, 100] : innerWidth < 1280 ? [728, 90] : [WIDEST, 90] }
  var asked = size()

  /* Nothing to show: hold the space unseen while a person can see it, take it away once it is off the screen. */
  function none() {
    if (el.dataset.state) return
    el.dataset.state = 'held'
    el.setAttribute('aria-hidden', 'true')
    var io = new IntersectionObserver(look)
    function look() {
      var r = el.getBoundingClientRect(), next = el.nextElementSibling
      if (r.height && r.top < innerHeight && r.bottom > 0) return
      io.disconnect()
      var was = next && next.getBoundingClientRect().top
      el.dataset.state = 'gone'
      /* it was above the screen: what the person reads stays where it is, also in a browser that does not hold it itself */
      var moved = next && r.bottom <= 0 ? next.getBoundingClientRect().top - was : 0
      if (Math.abs(moved) > 1) scrollBy({ top: moved, behavior: 'instant' })
    }
    io.observe(el)
    look()
  }

  /* `send`: the three addresses a picture came with, or null for the drawn box. */
  function draw(picture, who, why, send) {
    el.style.setProperty('--w', asked[0] + 'px')
    el.innerHTML = '<div class="ga-in"><div class="ga-bar"><span class="ga-tag">Ad</span><span class="ga-who"></span><div class="ga-act"><button type="button" data-why>' + ic('info') + '<span>Why this ad</span></button><button type="button" data-hide aria-label="Hide this ad">' + ic('x') + '<span>Hide</span></button></div></div></div>'
    el.querySelector('.ga-who').textContent = who
    el.firstChild.append(picture)
    var tell = function (what, body) { var u = send && send[what]; if (u) try { navigator.sendBeacon(u, new Blob([JSON.stringify(body)], { type: 'text/plain' })) } catch (e) { /* not told: nothing to do */ } }
    var hide = function (what, body) {
      var n = el.nextElementSibling
      el.dataset.state = 'gone'
      if (send) tell(what, body)
      if (n) { n.tabIndex = -1; n.style.outline = 'none'; n.focus({ preventScroll: true }) }
    }
    el.querySelector('[data-hide]').onclick = function () { hide('hide', { serve: send && send.serve }) }
    var dlg
    el.querySelector('[data-why]').onclick = function () {
      if (!dlg) {
        dlg = document.createElement('dialog')
        dlg.className = 'gl-why'
        dlg.setAttribute('aria-labelledby', 'gl-why-h')
        dlg.innerHTML = '<h2 id="gl-why-h">Why this ad</h2><ul><li>' + ic('tag') + '<span data-paid></span></li><li>' + ic('user') + '<span>It is chosen for the page, not for you. No cookies. Swoop keeps a one-day code made from your connection and browser, so the same ad does not come back too often.</span></li><li>' + ic('one') + '<span>One ad on a page. None on sign-in, payment or legal pages.</span></li></ul><div class="ga-ro"><button type="button" class="ga-pr" data-c>Close</button><button type="button" data-h>' + ic('x') + 'Hide this ad</button><button type="button" data-r>' + ic('flag') + 'Report it</button><a href="https://swoopads.xyz/" target="_blank" rel="noopener">About Swoop' + ic('out') + '</a></div>'
        dlg.querySelector('[data-paid]').textContent = why
        document.body.append(dlg)
        dlg.querySelector('[data-c]').onclick = function () { dlg.close() }
        dlg.querySelector('[data-h]').onclick = function () { dlg.close(); hide('hide', { serve: send && send.serve }) }
        dlg.querySelector('[data-r]').onclick = function () { dlg.close(); hide('report', { serve: send && send.serve, reason: 'other' }) }
        dlg.onclick = function (e) { if (e.target === dlg) dlg.close() }
      }
      dlg.showModal()
    }
    /* turned or resized past a size step: the picture no longer fits its slot, and one page asks once */
    addEventListener('resize', function () { var s = size(); if (s[0] !== asked[0] || s[1] !== asked[1]) el.dataset.state = 'gone' })
    return tell
  }

  /* A robot browser of ours: the same slot with a box drawn here. Nothing is asked and nothing is sent. */
  function own() {
    var a = document.createElement('a')
    a.className = 'ga-cr ga-own'
    a.href = 'https://swoopads.xyz/'
    a.target = '_blank'
    a.rel = 'noopener sponsored'
    a.innerHTML = '<img src="/corp/marks/swoop-app-icon.svg" alt="" width="32" height="32">Swoop Ads'
    draw(a, 'Our own ad', 'This is our own ad. Swoop Ads is a Gully Labs product, and nobody paid for this space.', null)
    el.dataset.view = 'robot'
  }

  function show(b) {
    var href = web(b.href), still = web(b.static), moving = web(b.animated) || still, beacons = b.beacons || {}
    if (!href || !still || !b.serve || !b.label || b.width !== asked[0] || b.height !== asked[1]) return none()
    var send = { serve: b.serve, seen: web(beacons.seen, API), hide: web(beacons.hide, API), report: web(beacons.report, API) }
    var a = document.createElement('a'), img = document.createElement('img')
    a.className = 'ga-cr'
    a.href = href
    a.target = '_blank'
    a.rel = 'noopener sponsored'
    img.width = b.width
    img.height = b.height
    img.alt = b.alt || 'Ad'
    a.append(img)
    img.src = still
    img.onerror = function () { img.onerror = null; el.replaceChildren(); none() }
    img.onload = function () {
      img.onload = null
      if (el.dataset.state) return // four seconds have passed: the space is already on its way out
      clearTimeout(late)
      var ours = b.label === 'From Gully Labs'
      var tell = draw(a, ours ? 'Our own ad' : b.label, ours ? 'This is one of our own products, and nobody paid for this space.' + (b.riskLine ? ' ' + b.riskLine : '') : b.label + '.' + (b.riskLine ? ' ' + b.riskLine : ''), send)
      watch(a, img, still, moving, tell, b.serve, Math.max(1000, beacons.minVisibleMs || 0))
    }
  }

  /* Movement: only while on the screen, 24 seconds in all, then it rests on the still picture. A view: half of the ad on
     the screen, the tab open, for a second without a break, once. */
  function watch(a, img, still, moving, tell, serve, need) {
    var left = calm() || moving === still ? 0 : MOVE, from = 0, stop = 0, half = false, wait = 0, done = false
    var rest = function () { if (!from) return; left -= Date.now() - from; from = 0; clearTimeout(stop); img.src = still }
    var look = function () {
      var on = half && !document.hidden && !el.dataset.state
      if (on && !from && left > 0 && !calm()) { from = Date.now(); img.src = moving; stop = setTimeout(rest, left) } else if (!on) rest()
      if (on && !done && !wait) wait = setTimeout(function () { done = true; el.dataset.view = 'counted'; tell('seen', { serve: serve, visibleMs: need }) }, need)
      else if (!on && wait && !done) { clearTimeout(wait); wait = 0 }
    }
    new IntersectionObserver(function (es) { half = es[es.length - 1].intersectionRatio >= 0.5; look() }, { threshold: [0, 0.5, 1] }).observe(a)
    document.addEventListener('visibilitychange', look)
    matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', function () { if (calm()) rest() })
  }

  if (navigator.webdriver) return own()
  if (location.hostname !== 'gullylabs.xyz' || !PAGES[location.pathname]) return none()
  var late = setTimeout(none, WAIT)
  fetch(API + '/v1/house/pick?property=website&size=' + asked.join('x') + '&theme=' + (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark') + '&path=' + encodeURIComponent(location.pathname), { credentials: 'omit', signal: AbortSignal.timeout(WAIT) })
    .then(function (r) { return r.ok ? r.json() : null })
    .then(function (d) { if (el.dataset.state) return; if (d && d.banner) show(d.banner); else none() })
    .catch(none)
})()

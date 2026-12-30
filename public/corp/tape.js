/* The project tape under the gullylabs.xyz header. Plain script, no library, one source: GET /api/labs/stats?view=tape
   (server/tape.mjs). There is no figure in this file: a figure comes from that answer with its source and read time, and
   once it is past its age limit the project says "Not read".
   Mounts on every [data-tape] in the page; the React pages call GullyTape.mount(element) (src/components/SiteTape.tsx). */
(function () {
  'use strict'
  if (window.GullyTape) return
  const FEED = '/api/labs/stats?view=tape'
  const EVERY = 60000 // the board's own pace
  const SOON = 5000 // the board is still being read
  const SPEED = 40 // px a second
  const clock = (iso) => `${new Date(iso).toLocaleTimeString('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', minute: '2-digit' })} PT`
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n }

  let last = null // { doc, got }: shared by every mount, so a page change draws at once

  /** The age of the read, on the server's clock and never the visitor's. */
  const current = () => !!last?.doc.readAt && Date.parse(last.doc.now) - Date.parse(last.doc.readAt) + (Date.now() - last.got) <= last.doc.maxAgeSec * 1000
  const view = () => {
    if (!last) return []
    const ok = current()
    return last.doc.items.map((i) => (ok || i.tone === 'soon' ? i : { ...i, status: 'Not read', tone: 'none', figure: null }))
  }

  function item(i, readAt) {
    const a = el('a', 'tp-i')
    a.href = i.href; a.target = '_blank'; a.rel = 'noopener'
    const m = el('span', 'tp-m'), img = el('img')
    img.alt = ''; img.width = 16; img.height = 16; img.decoding = 'async'; img.src = i.mark
    m.append(img)
    a.append(m, el('b', '', i.name))
    if (i.figure) {
      a.append(el('span', 'tp-n', i.figure.text), el('span', 'tp-l', i.figure.label))
      if (i.figure.note) a.append(el('span', 'tp-l', i.figure.note))
      a.title = `${i.name}: ${i.figure.text} ${i.figure.label}. Read ${clock(i.figure.at)} from ${i.figure.source}.${i.figure.note ? ` ${i.figure.note}` : ''}`
    } else {
      a.append(el('span', `tp-s ${i.tone}`, i.status))
      a.title = i.tone === 'none' || !readAt ? `${i.name}: ${i.status.toLowerCase()}.` : `${i.name}: ${i.status}. Read ${clock(readAt)}.`
    }
    a.append(el('span', 'tp-sr', ', opens its site in a new tab'))
    const li = el('li')
    li.append(a)
    return li
  }

  function mount(root) {
    if (!root || root.dataset.tapeOn) return { destroy() {} }
    root.dataset.tapeOn = '1'
    root.setAttribute('role', 'region')
    root.setAttribute('aria-label', 'Gully Labs projects')
    // data-mask: the design gate hides live figures before its pixel shot, as on every other live area of the site
    const box = el('div', 'tp-view'), track = el('div', 'tp-track'), row = el('ul', 'tp-row'), copy = el('ul', 'tp-row tp-clone')
    row.dataset.mask = ''
    copy.setAttribute('aria-hidden', 'true')
    copy.inert = true
    track.append(row, copy)
    box.append(track)
    root.replaceChildren(box)

    let keys = false, sig = '', timer = 0, gone = false
    function measure() {
      const w = row.getBoundingClientRect().width
      root.classList.toggle('is-static', keys || (w > 0 && w <= box.clientWidth))
      if (w > 0) track.style.setProperty('--tp-s', `${Math.round(w / SPEED)}s`)
    }
    function draw() {
      const items = view()
      const next = JSON.stringify(items)
      if (next === sig) return
      sig = next
      const had = row.contains(document.activeElement) ? document.activeElement.getAttribute('href') : null
      const left = box.scrollLeft
      row.replaceChildren(...items.map((i) => item(i, last.doc.readAt)))
      copy.replaceChildren(...[...row.children].map((n) => n.cloneNode(true)))
      if (had) { const again = [...row.querySelectorAll('a')].find((a) => a.getAttribute('href') === had); if (again) again.focus({ preventScroll: true }) }
      box.scrollLeft = left
      measure()
    }
    const next = () => {
      clearTimeout(timer)
      if (!gone && !document.hidden) timer = setTimeout(read, last && current() ? EVERY : SOON)
    }
    async function read() {
      clearTimeout(timer)
      try {
        const r = await fetch(FEED, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(10000) })
        const doc = r.ok ? await r.json() : null
        if (doc && Array.isArray(doc.items) && doc.now) last = { doc, got: Date.now() }
      } catch { /* not read this time: what is shown ages out */ }
      if (gone) return
      draw()
      next()
    }
    const age = setInterval(() => sig && draw(), 5000)

    // The keyboard inside the row: hold one still row, so the focused item is always on screen.
    const show = (a) => { const v = box.getBoundingClientRect(), r = a.getBoundingClientRect(); if (r.left < v.left) box.scrollLeft -= v.left - r.left; else if (r.right > v.right) box.scrollLeft += r.right - v.right }
    const focusIn = (e) => { if (!e.target.matches(':focus-visible')) return; if (!keys) { keys = true; measure() } show(e.target) }
    const focusOut = (e) => { if (keys && !box.contains(e.relatedTarget)) { keys = false; box.scrollLeft = 0; measure() } }
    const seen = () => (document.hidden ? clearTimeout(timer) : read())
    box.addEventListener('focusin', focusIn)
    box.addEventListener('focusout', focusOut)
    document.addEventListener('visibilitychange', seen)
    const size = new ResizeObserver(measure)
    size.observe(box)
    size.observe(row)
    // First draw in the page's own font (at most a second later), so no word on the tape changes width afterwards.
    const font = getComputedStyle(root).fontFamily
    Promise.race([Promise.all([400, 500, 600].map((w) => document.fonts.load(`${w} 13px ${font}`))), new Promise((r) => setTimeout(r, 1000))]).catch(() => {}).then(() => {
      if (gone) return
      draw()
      if (last && current() && Date.now() - last.got < EVERY) next()
      else read()
    })
    return {
      destroy() {
        gone = true
        clearTimeout(timer); clearInterval(age); size.disconnect()
        document.removeEventListener('visibilitychange', seen)
        root.replaceChildren(); delete root.dataset.tapeOn
      },
    }
  }

  const boot = document.getElementById('tape-boot')
  if (boot) try { last = { doc: JSON.parse(boot.textContent), got: Date.now() } } catch { /* read() asks the server */ }
  window.GullyTape = { mount }
  document.querySelectorAll('[data-tape]').forEach((n) => { if (!n.dataset.tapeReact) mount(n) })
})()

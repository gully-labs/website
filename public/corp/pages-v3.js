// The inner pages of gullylabs.xyz in Gully V3 (server/pages-v3.mjs draws them; this keeps them live). /projects and /ai-tools read
// their own page again every minute and put the fresh parts in place. Real points only: a line needs three; a read that fails says so
// and keeps the last drawing with its time.
;(() => {
  const G = window.GL, esc = G.esc
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)]
  let B = {}
  try { B = JSON.parse($('#page-boot')?.textContent || '{}') } catch {}
  const page = $('main')?.dataset.page
  G.boot()
  window.GLNav.init({ theme: G.theme })
  const time = (iso, o = { hour: 'numeric', minute: '2-digit' }) => new Date(iso).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', ...o }) + ' PT'

  /* copy a command */
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-copy]')
    if (!b) return
    const t = b.closest('.code, .dl-code')?.querySelector('code')?.textContent ?? ''
    const say = (ok) => G.toast({ title: ok ? 'Copied' : 'Copy did not work', body: ok ? t : 'Select the text and copy it.', icon: ok ? 'check' : 'info' })
    if (navigator.clipboard) navigator.clipboard.writeText(t).then(() => say(true), () => say(false))
    else say(false)
  })

  /* tabs: arrows move, the panel follows */
  const tabs = $$('[data-tab]')
  const pick = (t, focus) => {
    tabs.forEach((x) => { const on = x === t; x.classList.toggle('on', on); x.setAttribute('aria-selected', String(on)); x.tabIndex = on ? 0 : -1; document.getElementById(`b-${x.dataset.tab}`).hidden = !on })
    if (focus) t.focus()
  }
  tabs.forEach((t, i) => {
    t.addEventListener('click', (e) => { e.preventDefault(); pick(t) })
    t.addEventListener('keydown', (e) => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) { e.preventDefault(); pick(tabs[(i + d + tabs.length) % tabs.length], true) } else if (e.key === ' ') { e.preventDefault(); pick(t) } })
  })

  /* a line to its own download opens that product's row */
  const openHash = () => { const el = location.hash.startsWith('#dl-') && document.getElementById(decodeURIComponent(location.hash.slice(1))); const d = el && el.closest('details'); if (d) d.open = true }
  addEventListener('hashchange', openHash); openHash()

  /* the page again, once a minute: the server decides what a row, a state or a time says, so the browser has no second rule for it */
  const again = async () => {
    const r = await fetch(location.pathname + location.search, { headers: { accept: 'text/html' }, cache: 'no-store', signal: AbortSignal.timeout(15000) })
    if (!r.ok) throw new Error(String(r.status))
    const doc = new DOMParser().parseFromString(await r.text(), 'text/html')
    const boot = doc.getElementById('page-boot')
    if (!boot) throw new Error('no page')
    return { doc, boot: JSON.parse(boot.textContent) }
  }
  let last = Date.now()
  const every = (fn) => {
    const run = () => { last = Date.now(); fn() }
    setInterval(() => { if (!document.hidden) run() }, 60_000)
    document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - last > 60_000) run() })
  }

  if (page === 'projects') {
    const host = $('[data-answer]')
    let line = null, drawn = null, cur = B.answer
    const answer = (a, from) => {
      /* a server that just started: this check's own mean, before there are three readings for a line */
      if (a && a.line.length < 3 && !line) { const b = from && $('[data-answer] .pane-b', from); if (b) $('.pane-b', host).replaceWith(document.importNode(b, true)); return }
      if (!a || a.line.length < 3) { line?.down(a ? 'The check has just started again' : 'The service check did not answer'); return }
      line ??= G.liveLine(host, { title: 'Average answer time', icon: 'activity', unit: 'ms', fmt: (v) => String(Math.round(v)), tip: (i, v) => `${Math.round(v)} ms, ${time(drawn[i].t)}`, retry: () => refresh() })
      $('.pane-b', host).dataset.mask = '' // live figures: the picture check compares the page around them
      cur = a; drawn = a.line
      line.push({ data: a.line.map((x) => x.ms), now: a.line.at(-1).ms, src: `Our own check of ${a.of} services, read ${time(a.line.at(-1).t)}` })
    }
    const sparks = (doc) => $$('[data-s]').forEach((el) => {
      const pts = (doc?.products?.find((p) => p.id === el.dataset.s)?.series ?? []).map((x) => x.v).filter((v) => typeof v === 'number')
      if (pts.length >= 3 && pts.some((v) => v !== pts[0])) G.spark(el, pts)
      else el.replaceChildren()
    })
    const put = (sel, from) => { const a = $(sel), b = $(sel, from); if (a && b) { a.className = b.className; a.textContent = b.textContent } }
    const failed = () => { const r = $('[data-read]'); r.dataset.was ??= r.textContent; r.textContent = `Could not refresh. ${r.dataset.was}` }
    async function refresh() {
      let n
      try { n = await again() } catch { line?.down('Could not refresh'); return failed() }
      const was = cur, a = n.boot.answer
      if (a) { put('[data-lead]', n.doc); put('[data-lead-label]', n.doc) } // no check this time: the old count stands, with its own time
      answer(a, n.doc)
      if (was && a && a.up < was.up) G.toast({ title: 'A service stopped answering', body: `${a.up} of ${a.of} services answered.`, icon: 'wifi-off' })
      if (was && a && a.up > was.up) G.toast({ title: 'A service is answering again', body: `${a.up} of ${a.of} services answered.`, icon: 'circle-check' })
      if (a) cur = a
      if (!n.boot.doc) return failed()
      $$('[data-p]').forEach((el) => {
        const next = $(`[data-p="${el.dataset.p}"]`, n.doc)
        for (const s of ['.chip', '.pr-f']) { const x = $(s, el), y = next && $(s, next); if (x && y) x.replaceWith(document.importNode(y, true)) }
      })
      const r = $('[data-read]')
      delete r.dataset.was
      r.textContent = $('[data-read]', n.doc).textContent
      G.icons(); sparks(n.boot.doc)
    }
    answer(B.answer); sparks(B.doc)
    if (!B.answer || !B.doc) setTimeout(refresh, 4000) // a server that just started has no reading yet
    every(refresh)
  }

  if (page === 'downloads' && B.per?.length) {
    G.barList($('[data-per]'), { items: B.per.slice(0, 8), src: 'The Gully registry' })
  }

  if (page === 'ai-tools') {
    const host = $('[data-questions]'), b = $('.pane-b', host)
    const draw = (z) => {
      const s = (z?.series ?? []).filter((x) => typeof x.v === 'number')
      if (z?.value != null) $('.cv', b).textContent = Math.round(z.value).toLocaleString('en-US')
      let c = $('.live-c', b)
      if (!c) { c = document.createElement('div'); c.className = 'live-c'; b.appendChild(c); const p = document.createElement('p'); p.className = 'live-src'; b.appendChild(p) }
      if (s.length >= 3) { c.innerHTML = ''; G.bars(c, { labels: s.map((x) => time(x.t, { hour: 'numeric' })), series: [{ name: 'Questions', data: s.map((x) => x.v) }], fmt: (v) => `${v} questions`, aria: 'Questions per hour' }); $('.live-src', b).textContent = `Per hour, from Zayden's own count, read ${time(z.generatedAt)}` }
      else if (!c.firstChild) $('.live-src', b).textContent = 'The hourly count was not read. Trying again every minute.'
    }
    draw(B.zayden)
    const missed = () => { const p = $('.live-src', b); if (!p) return; p.dataset.was ??= p.textContent; p.textContent = `Could not refresh. ${p.dataset.was}` }
    const refresh = () => again().then((n) => { const z = n.boot.zayden; if (z?.value == null || (z.series ?? []).length < 3) return missed(); draw(z); delete $('.live-src', b).dataset.was }).catch(missed)
    if (B.zayden?.value == null) setTimeout(refresh, 4000)
    every(refresh)
  }
})()

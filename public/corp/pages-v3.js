// The inner pages of gullylabs.xyz in Gully V3 (server/pages-v3.mjs draws them; this keeps them live). /projects reads
// GET /api/labs/stats and GET /api/hub every 60 s, /ai-tools the first of the two. Real points only: a line needs three, a read that
// fails says so and keeps the last drawing with its time.
;(() => {
  const G = window.GL, esc = G.esc
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)]
  let B = {}
  try { B = JSON.parse($('#page-boot')?.textContent || '{}') } catch {}
  const page = $('main')?.dataset.page
  G.boot()
  window.GLNav.init({ theme: G.theme })
  const time = (iso, o = { hour: 'numeric', minute: '2-digit' }) => new Date(iso).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', ...o }) + ' PT'
  const read = (u) => fetch(u, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(15000) }).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json() })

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

  const every = (fn) => { setInterval(() => { if (!document.hidden) fn() }, 60_000); document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - last > 60_000) fn() }) }
  let last = Date.now()

  if (page === 'projects') {
    const host = $('[data-answer]')
    let line = null
    const lead = $('[data-lead]'), label = $('[data-lead-label]')
    const answer = (a) => {
      if (!a) { line?.down('The service check did not answer'); return }
      if (a.line.length >= 3) {
        line ??= G.liveLine(host, { title: 'Average answer time', icon: 'activity', unit: 'ms', fmt: (v) => String(Math.round(v)), tip: (i, v) => `${Math.round(v)} ms, ${time(cur.line[i].t)}`, retry: hub })
        cur = a
        line.push({ data: a.line.map((x) => x.ms), now: a.line.at(-1).ms, src: `Our own check of ${a.of} services, read ${time(a.line.at(-1).t)}` })
      }
      lead.classList.remove('words')
      lead.textContent = a.up
      label.textContent = `of ${a.of} services answered in the last minute`
    }
    let cur = B.answer
    /* the same reading as server/pages-v3.mjs answering(), from the public feed */
    const reduce = (h) => {
      const open = (h.services ?? []).filter((s) => s.url && s.state !== 'coming')
      if (!open.length) return null
      const n = Math.min(...open.filter((s) => s.history?.length).map((s) => s.history.length), 60)
      const rows = open.filter((s) => (s.history?.length ?? 0) >= n && n >= 2)
      const pts = rows.length ? Array.from({ length: n }, (_, i) => { const v = rows.map((s) => s.history.at(i - n)).filter((x) => typeof x?.ms === 'number'); return v.length ? { t: v[0].t, ms: Math.round(v.reduce((x, y) => x + y.ms, 0) / v.length) } : null }).filter(Boolean) : []
      return { up: open.filter((s) => s.up).length, of: open.length, line: pts }
    }
    const hub = () => read('/api/hub').then((h) => {
      const was = cur, a = reduce(h)
      answer(a)
      if (was && a && a.up < was.up) G.toast({ title: 'A service stopped answering', body: `${a.up} of ${a.of} answered in the last minute.`, icon: 'wifi-off' })
      if (was && a && a.up > was.up) G.toast({ title: 'A service is answering again', body: `${a.up} of ${a.of} answered in the last minute.`, icon: 'circle-check' })
    }).catch(() => answer(null))
    const sparks = (doc) => $$('[data-s]').forEach((el) => {
      const pts = (doc?.products?.find((p) => p.id === el.dataset.s)?.series ?? []).map((x) => x.v).filter((v) => typeof v === 'number')
      if (pts.length >= 3 && pts.some((v) => v !== pts[0])) G.spark(el, pts)
      else el.innerHTML = ''
    })
    /* the figures: the same rule and words as server/pages-v3.mjs leadFigure(); a product missing from a reading keeps what stands */
    const count = (v) => (v >= 1e6 ? `${(v / 1e6).toFixed(2)}M` : v >= 1e5 ? `${(v / 1e3).toFixed(0)}K` : Math.round(v).toLocaleString('en-US'))
    const usd = (v) => (v >= 1e6 ? `$${(v / 1e6).toFixed(2)}M` : v >= 1e4 ? `$${(v / 1e3).toFixed(1)}K` : `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)
    const show = (f) => (f.unit === 'usd' ? usd(f.value) : f.unit === 'pct' ? `${f.value.toFixed(1)}%` : f.unit === 'rate' ? `${f.value.toFixed(1)}/s` : count(f.value))
    const figures = (doc) => (doc?.products ?? []).forEach((p) => {
      const el = $(`[data-f="${p.id}"]`), f = (p.figures ?? []).find((x) => x.key === B.lead?.[p.id]) ?? (p.figures ?? [])[0]
      if (!el || !f) return
      const ok = f.state === 'ok' && f.value != null, w = `${f.label}${!f.window || f.window === 'now' || f.label.includes(f.window) ? '' : `, ${f.window}`}`
      el.innerHTML = `<b class="num${ok ? '' : ' na'}">${ok ? esc(show(f)) : ''}</b><small>${esc(ok ? w : `${w}: not read`)}</small>${ok && f.note ? `<small class="pr-note">${esc(f.note)}</small>` : ''}`
    })
    answer(B.answer); sparks(B.doc)
    if (!B.answer) hub()
    const stats = () => read('/api/labs/stats').then((d) => { figures(d); sparks(d) }).catch(() => {})
    if (!B.doc) stats()
    every(() => { last = Date.now(); hub(); stats() })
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
    const stats = () => read('/api/labs/stats').then((d) => { const p = d.products.find((x) => x.id === 'zayden'), f = p?.figures?.find((x) => x.key === 'answers24h' && x.state === 'ok'); draw({ series: p?.series, value: f?.value ?? null, generatedAt: d.generatedAt }) }).catch(() => {})
    if (!B.zayden) stats()
    every(() => { last = Date.now(); stats() })
  }
})()

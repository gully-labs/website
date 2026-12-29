// gullylabs.xyz home, Gully Labs Design System v2 (owner approval 2026-12-21). The server draws the page from the board
// document (server/home-v2.mjs); this script wires the shared parts (window.GL from /gully-v2) and keeps the figures
// live: it reads GET /api/labs/stats every 60 s. Real data only: a figure whose check did not pass says "Not read",
// a chart needs three real points, a toast is a real on-chain event with its time. Nothing here invents a number.
;(() => {
  const G = window.GL
  let DOC = null
  try { DOC = JSON.parse(document.getElementById('labs-boot')?.textContent || 'null') } catch {}
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)]
  const P = (id) => DOC?.products?.find((p) => p.id === id)
  const usd = (v) => (v >= 1e6 ? `$${(v / 1e6).toFixed(2)}M` : v >= 1e4 ? `$${(v / 1e3).toFixed(1)}K` : `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)
  const pt = (iso) => new Date(iso).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' PT'
  const ago = (iso) => { const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000); return s < 90 ? 'just now' : s < 5400 ? `${Math.round(s / 60)} min ago` : `${Math.round(s / 3600)} h ago` }
  const day = (t) => new Date(t + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' })
  const CHAIN = { 1: 'Ethereum', 42161: 'Arbitrum', 8453: 'Base', 56: 'BNB Chain', 4663: 'Robinhood Chain', 99901: 'Kinetiq Elysium', 6714: 'Anubis', solana: 'Solana' }
  const CFILE = { 1: 'ethereum.svg', 42161: 'arbitrum.svg', 8453: 'base.svg', 56: 'bnb.svg', 4663: 'robinhood.svg', 99901: 'elysium.png', 6714: 'anubis.svg', solana: 'solana.svg' }

  G.boot()
  /* hero art: four products with flows, from the page's own product list */
  try { const hp = JSON.parse($('#labs-hero')?.textContent || '[]'); const h = $('[data-hero-ill]'); if (h && hp.length) h.innerHTML = G.ill.hero(hp) } catch {}
  $$('[data-ill]').forEach((el) => { el.outerHTML = G.ill[el.dataset.ill]?.() ?? '' })

  /* header menus, drawer, Stats rows */
  function goto(k) {
    const t = document.getElementById(k)
    if (!t) return
    t.scrollIntoView({ block: 'center', behavior: G.RM ? 'auto' : 'smooth' })
    t.focus({ preventScroll: true })
    t.classList.remove('flash'); void t.offsetWidth; t.classList.add('flash')
    clearTimeout(t._fl); t._fl = setTimeout(() => t.classList.remove('flash'), 2400)
  }
  document.addEventListener('click', (e) => {
    const pk = e.target.closest('[data-pick]')
    if (pk) goto(`p-${pk.dataset.pick}`)
  })

  /* product filter */
  const pickArea = (a) => {
    const btn = $$('[data-pf] button').find((x) => x.dataset.a === a)
    if (!btn) return false
    $$('[data-pf] button').forEach((x) => x.setAttribute('aria-pressed', String(x === btn)))
    $$('[data-pgrid] .hf-c').forEach((c) => { c.hidden = a !== 'all' && c.dataset.g !== a })
    return true
  }
  $$('[data-pf] button').forEach((b) => b.addEventListener('click', () => pickArea(b.dataset.a)))
  /* the site menu (server/site-nav.mjs, /corp/gnav.js): a Products row shows its area in the product grid; a Live
     figures row shows its figure; /?area=trade#products arrives with the area already picked */
  const toArea = (a) => { if (!pickArea(a)) return false; document.getElementById('products').scrollIntoView({ block: 'start', behavior: G.RM ? 'auto' : 'smooth' }); return true }
  window.GLNav.init({ onGoto: goto, onArea: toArea, theme: G.theme })
  const area0 = new URLSearchParams(location.search).get('area')
  if (area0) pickArea(area0)

  /* figures */
  let vwin = '24h'
  const VW = { '24h': '24 h', '7d': '7 d', '30d': '30 d' }
  /* the money tiles (DOC.homeTiles, server/stat-tiles.mjs over the products that may show money: server/facts.mjs moneyRule): charts from real series only, figures roll on refresh */
  const hr = (iso) => new Date(iso).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric' })
  const why = (t) => `<p class="twhy">${G.ic('info', 's16')}${G.esc(t)}</p>`
  const chipHtml = (x, btn) => `${btn ? `<button type="button" class="tchip" data-safe="${G.esc(x.id)}" aria-label="${G.esc(x.name)} fees ${usd(x.usd)}: see its Safe">` : '<span class="tchip">'}${x.mark ? `<span class="mk"><img src="/corp/marks/${G.esc(x.mark)}" alt="" width="14" height="14"></span>` : ''}<span>${G.esc(x.name)}</span><b class="num">${usd(x.usd)}</b>${btn ? '</button>' : '</span>'}`
  const setV = (el, v, fmt) => { const n = el.querySelector('[data-v]'); if (!n) return; if (v == null) { n.textContent = 'Not read'; n.classList.add('na'); return } n.classList.remove('na'); G.roll(n, v, fmt) }
  const setSrc = (el, s) => { const n = el.querySelector('[data-src]'); if (n) n.textContent = `${s}${DOC?.generatedAt ? ` · ${pt(DOC.generatedAt)}` : ''}` }
  const drawBars = (slot, b, label, fmtLabel) => {
    if (!b) return false
    G.bars(slot, { labels: b.labels.map(fmtLabel), series: b.series.map((s) => ({ name: s.name, data: s.data })), fmt: usd, aria: label })
    return true
  }
  function figures() {
    const TL = DOC?.homeTiles
    $$('[data-vwin]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.vwin === vwin)))
    const r = $('[data-read]'); if (r && DOC?.generatedAt) r.textContent = pt(DOC.generatedAt)
    const box = $('[data-money]')
    if (box) box.hidden = !Object.values(DOC?.money ?? {}).some(Boolean) // the money leaves an open page too
    if (!box || box.hidden || !TL) return
    /* Volume: hourly bars (24 h) or daily bars (7 d, 30 d), a chip per product */
    const ve = document.getElementById('volume'), v = TL.volume?.[vwin]
    if (ve) {
      ve.querySelector('[data-tl]').textContent = `Volume, ${VW[vwin]}`
      setV(ve, v?.usd ?? null, usd)
      const slot = ve.querySelector('[data-tc]')
      if (!drawBars(slot, v?.bars, `Volume per ${vwin === '24h' ? 'hour' : 'day'}, ${VW[vwin]}`, vwin === '24h' ? hr : day)) slot.innerHTML = why(v?.why ?? 'Not read right now')
      ve.querySelector('[data-chips]').innerHTML = (v?.parts ?? []).map((x) => chipHtml(x)).join('')
      setSrc(ve, 'Product indexers, read from chain')
    }
    /* Value locked: 30 d line, change vs 7 d ago, split by product */
    const le = document.getElementById('locked'), L = TL.locked
    if (le) {
      if (!le._t) { le._t = 1; le.addEventListener('click', () => le.classList.toggle('open')) }
      setV(le, L?.usd ?? null, usd)
      const slot = le.querySelector('[data-tc]')
      if (L?.line) { G.spark(slot, L.line.map((x) => x.v)); const g = slot.firstChild; g.setAttribute('preserveAspectRatio', 'none'); g.setAttribute('role', 'img'); g.setAttribute('aria-label', `Value locked since ${day(L.line[0].t.slice(0, 10))}`) } else slot.innerHTML = why(L?.why ?? 'Not read right now')
      const d = le.querySelector('[data-d]')
      if (d) d.textContent = L?.change7d ? `${L.change7d.usd >= 0 ? '+' : '-'}${usd(Math.abs(L.change7d.usd))} (${L.change7d.pct}%) vs 7 d ago` : L?.since ? `Recorded since ${day(L.since.slice(0, 10))}` : ''
      const sp = le.querySelector('[data-split]')
      if (sp && L?.parts?.length) G.split(sp, { aria: 'Value locked by product', fmt: usd, items: L.parts.map((x) => ({ name: x.name, v: x.usd })) })
      setSrc(le, 'Each pool, read on chain')
    }
    /* Fees: daily bars by product into each product's own Safe; a chip opens that Safe */
    const fe = document.getElementById('fees'), F = TL.fees
    if (fe) {
      setV(fe, F?.usd ?? null, usd)
      const slot = fe.querySelector('[data-tc]')
      if (!drawBars(slot, F?.bars, 'Fees per day into each Safe, 30 d', day)) slot.innerHTML = why(F?.why ?? 'Not read right now')
      fe.querySelector('[data-chips]').innerHTML = (F?.parts ?? []).map((x) => chipHtml(x, true)).join('')
      setSrc(fe, 'Fee inflows, read from chain')
    }
  }
  document.addEventListener('click', (e) => {
    const sb = e.target.closest('[data-safe]')
    if (sb) {
      const x = DOC?.homeTiles?.fees?.parts?.find((p) => p.id === sb.dataset.safe)
      if (!x) return
      $('#dlg-safe-h').textContent = `${x.name}: fees and Safe`
      $('[data-safe-list]').innerHTML = `<p class="sfee"><span>Fees, 30 d</span><b class="num">${usd(x.usd)}</b></p>${x.safes.length ? `<ul class="plist">${x.safes.map((s) => `<li><img class="cmark sm" src="${G.BASE}assets/chains/${CFILE[s.chain] ?? ''}" alt="" width="16" height="16"><span class="nm">${G.esc(s.chainName)}</span><code class="addr" title="${G.esc(s.address)}">${G.esc(s.address.slice(0, 6))}…${G.esc(s.address.slice(-4))}</code>${s.url ? `<a class="btn ghost" href="${G.esc(s.url)}" target="_blank" rel="noopener">${G.ic('arrow-up-right', 's16')}Explorer</a>` : '<span class="ink3">No public explorer</span>'}</li>`).join('')}</ul>` : `<p class="twhy">${G.ic('info', 's16')}${G.esc(x.why ?? 'This Safe is not watched by the fee indexer yet')}</p>`}`
      $('[data-safe-src]').textContent = x.safes.length ? 'Safes watched by the fee inflow indexer, read from chain' : 'Fees from the product\'s own fee feed'
      G.icons(); G.modal('dlg-safe')
    }
  })
  $$('[data-vwin]').forEach((b) => b.addEventListener('click', () => { vwin = b.dataset.vwin; figures() }))

  /* The cards, the top line and the chain cards: drawn by the server (server/fact-view.mjs) and sent again every minute by
     GET /api/labs/stats?view=home. This file adds no word about a product. Past MAX_AGE without a new read, what was read
     is no longer current: it goes, and the card says so. */
  const esc = G.esc
  const MAX_AGE = 300_000
  let got = performance.now(), aged = false
  const age = () => (DOC?.generatedAt ? Date.parse(DOC.servedAt) - Date.parse(DOC.generatedAt) + performance.now() - got : Infinity)
  const put = (el, html) => { if (el && el._h !== html) { el._h = html; el.innerHTML = html } }
  const NOT = 'Not read right now'
  function ageOut() {
    if (aged || age() <= MAX_AGE) return
    aged = true
    const m = $('[data-money]'); if (m) m.hidden = true
    $$('[data-k]').forEach((el) => { if (el.querySelector('b')) { put(el, `<span class="note">${NOT}</span>`); put($(`[data-chips-of="${el.dataset.k}"]`), '<span class="chip soon">Not read</span>') } })
    put($('[data-proof]'), `<span>${NOT}</span>`)
    put($('[data-chains]'), `<p class="note hf-none">${NOT}</p>`)
    put($('[data-missing]'), '')
  }
  const see = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); see.unobserve(e.target) } }), { threshold: 0.3 })
  const watch = () => $$('.hf:not(.in)').forEach((el) => see.observe(el))
  function view(v) {
    for (const [id, c] of Object.entries(v.cards)) { put($(`[data-k="${id}"]`), c.row); put($(`[data-chips-of="${id}"]`), c.chips) }
    put($('[data-proof]'), v.proof)
    put($('[data-chains]'), v.chains)
    put($('[data-missing]'), v.missing)
    aged = false
    watch()
  }

  /* the sources panel of a card: each fact with where and when it was read, and today's money figures */
  const dlg = document.body.appendChild(Object.assign(document.createElement('dialog'), { className: 'hf-d' }))
  dlg.addEventListener('click', (e) => { if (e.target === dlg || e.target.closest('[data-x]')) dlg.close() })
  const row = (l, v, src) => `<li><span>${esc(l)}</span><b>${esc(v)}</b><small>${esc(src)}</small></li>`
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-src-of]')
    if (!btn) return
    const id = btn.dataset.srcOf, card = btn.parentElement.querySelector('.pcard'), p = P(id), f = aged ? null : DOC?.facts?.[id], href = card.getAttribute('href')
    const name = card.querySelector('.pc-b b').textContent, at = p?.readAt ?? DOC?.generatedAt
    const facts = (f?.facts ?? []).map((x) => row(x.l[0].toUpperCase() + x.l.slice(1), x.v, `${x.src}, ${pt(x.at)}`)).join('') + (f?.open ? row('Chains', String(f.open.chains.length), `${f.open.names.join(', ')}. ${f.open.src}, ${pt(f.open.at)}`) : '')
    const money = aged ? '' : (p?.figures ?? []).map((x) => row(x.label.includes(x.window) || x.window === 'now' ? x.label : `${x.label}, ${x.window}`, x.state === 'ok' && x.value != null ? usd(x.value) : x.state === 'soon' ? 'Soon' : 'Not read', `${String(x.source ?? '').replace(/https:\/\//g, '')}${at ? `, ${pt(at)}` : ''}`)).join('')
    dlg.setAttribute('aria-label', name)
    dlg.innerHTML = `<h2>${card.querySelector('.mark').outerHTML}${esc(name)}</h2>${facts ? `<ul>${facts}</ul>` : `<p>${f?.facts && card.querySelector('.note') ? esc(card.querySelector('.note').textContent) : NOT}</p>`}<div class="hf-chips">${card.querySelector('.hf-chips').innerHTML}</div>${money ? `<h3>Money</h3><ul>${money}</ul>` : ''}<div class="a">${href ? `<a class="btn primary" href="${esc(href)}" target="_blank" rel="noopener">Open ${esc(card.getAttribute('aria-label').split(', ').pop())}</a>` : ''}<button type="button" class="btn" data-x>Close</button></div>`
    dlg.showModal()
    dlg.onclose = () => btn.focus()
  })

  /* RouterHouse volume per day (uPlot), on the page only while the money rule lets it */
  let chart = null
  function charts() {
    const rh = P('routerhouse')
    const s = (rh?.series ?? []).filter((x) => typeof x.v === 'number')
    const host = $('[data-rh-chart]')
    if (host && s.length >= 3 && window.uPlot) {
      const labels = s.map((x) => day(x.t)), data = s.map((x) => x.v)
      if (!chart) chart = G.line(host, { labels, h: 220, fmt: (v) => (v >= 1000 ? `$${(v / 1000).toFixed(1)}K` : `$${Math.round(v)}`), series: [{ name: 'Volume, USD', data }] })
      else if (chart.o.labels.join() !== labels.join() || chart.o.series[0].data.join() !== data.join()) { host.innerHTML = ''; chart = G.line(host, { labels, h: 220, fmt: chart.o.fmt, series: [{ name: 'Volume, USD', data }] }) }
    }
  }

  /* live events (never on the first paint): a new swap or trade on chain, from a feed that leaves our own out, with its
     amount only for a product that may show money; and a product that opens on one more chain */
  let seen = DOC?.events?.[0] ? Date.parse(DOC.events[0].at) : 0
  const openOn = () => new Map(Object.entries(DOC?.facts ?? {}).map(([id, f]) => [id, new Map(f.facts.flatMap((x) => (x.chains ?? []).map((c, i) => [String(c), x.data?.[i]?.n])))]))
  let chainsWere = openOn()
  function events() {
    const fresh = (DOC?.events ?? []).filter((e) => (e.kind === 'swap' || e.kind === 'trade') && DOC.ownLeftOut?.[e.product] === true && Date.parse(e.at) > seen && Date.now() - Date.parse(e.at) < 10 * 60_000).slice(0, 2)
    for (const e of fresh.reverse()) {
      const p = P(e.product)
      G.toast({ mark: p ? `/corp/marks/${p.mark.dark}` : null, icon: 'activity', title: `${e.kind === 'swap' ? 'Swap' : 'Trade'}${DOC.money?.[e.product] && e.usd != null ? ` ${usd(e.usd)}` : ''}${p ? ` on ${p.name}` : ''}`, body: `${e.text ?? ''}${e.chain ? ` · ${CHAIN[e.chainId] ?? e.chain}` : ''}`, meta: `On chain, ${ago(e.at)}` })
    }
    if (DOC?.events?.[0]) seen = Math.max(seen, Date.parse(DOC.events[0].at))
    const now = openOn()
    for (const [id, m] of now) {
      const was = chainsWere.get(id), p = P(id)
      if (!was?.size || !m.size) continue // a read that failed is not a chain that closed
      for (const [c, n] of m) if (!was.has(c) && n && p) G.toast({ mark: `/corp/marks/${p.mark.dark}`, icon: 'link', title: `${p.name} is open on ${n}`, body: 'From its own feed', meta: `Read ${pt(DOC.generatedAt)}` })
    }
    for (const [id, m] of now) if (m.size) chainsWere.set(id, m)
  }

  async function refresh() {
    try {
      const r = await fetch('/api/labs/stats?view=home', { cache: 'no-store' })
      if (!r.ok) return
      const v = await r.json()
      if (!v.board) return
      DOC = v.board; got = performance.now()
      if (age() <= MAX_AGE) view(v)
      else setTimeout(refresh, 5000) // the server is reading its sources again
      figures(); charts(); events()
    } catch {}
  }
  figures(); charts(); watch(); ageOut()
  setInterval(ageOut, 5000)
  /* Join the team: how many jobs are open now and for which products, counts from the team portal's public page. Read
     once, when the section comes near; when it cannot be read the line stays empty. */
  const joinNow = $('[data-join-now]')
  if (joinNow) new IntersectionObserver((es, o) => {
    if (!es.some((e) => e.isIntersecting)) return
    o.disconnect()
    fetch('https://team.gullylabs.xyz/api/public/join').then((r) => (r.ok ? r.json() : null)).then((j) => {
      const n = j?.jobs?.forYou
      if (!Number.isInteger(n) || n < 1) return
      const ps = (DOC?.products ?? []).filter((p) => p.mark && j.jobs.products.some((x) => x.name === p.name)).slice(0, 6)
      joinNow.innerHTML = `<b class="num">${n}</b> ${n === 1 ? 'job' : 'jobs'} open to ambassadors now${ps.map((p) => `<span class="mark sm" title="${G.esc(p.name)}"><img src="/corp/marks/${G.esc(p.mark.dark)}" alt="${G.esc(p.name)}" width="16" height="16"></span>`).join('')}`
    }, () => {})
  }, { rootMargin: '300px' }).observe(joinNow)

  if (!DOC) refresh()
  else if (age() > MAX_AGE) setTimeout(refresh, 5000)
  setInterval(() => { if (!document.hidden) refresh() }, 60_000)
  document.addEventListener('visibilitychange', () => { if (!document.hidden && age() > 60_000) refresh() })
})()

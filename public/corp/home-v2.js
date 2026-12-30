// gullylabs.xyz home, Gully V3 "Blocks" (owner pick 2026-12-29). The server draws the page from the board
// document (server/home-v2.mjs); this script wires the shared parts (window.GL from /gully-v3) and keeps the figures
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
    $$('[data-pgrid] .pcard').forEach((c) => { c.hidden = a !== 'all' && c.dataset.g !== a })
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
  /* "Read 12 seconds ago", from the board's own time; the dot goes out when a reading fails */
  const readEl = $('[data-readago]'), read = readEl ? G.readAgo(readEl) : null
  /* the RouterHouse chart says Live only when its line is from this answer, RouterHouse itself answered and the board is no old one */
  const readOk = () => {
    if (DOC?.generatedAt) read?.ok(DOC.generatedAt)
    const c = $('[data-live-chip]'), rh = P('routerhouse')
    if (c) c.hidden = !(read?.live() && rh?.state === 'ok' && (rh.series ?? []).filter((x) => typeof x.v === 'number').length >= 3)
  }
  let vwin = '24h'
  const VW = { '24h': '24 h', '7d': '7 d', '30d': '30 d' }
  const T = (label, win) => DOC?.totals?.find((t) => t.label === label && t.window === win)
  /* the four live tiles (doc.tiles, server/stat-tiles.mjs): charts from real series only, figures roll on refresh */
  const hr = (iso) => new Date(iso).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric' })
  const why = (t) => `<p class="twhy">${G.ic('info', 's16')}${G.esc(t)}</p>`
  const chipHtml = (x, btn) => `${btn ? `<button type="button" class="tchip" data-safe="${G.esc(x.id)}" aria-label="${G.esc(x.name)} fees ${usd(x.usd)}: see its Safe">` : '<span class="tchip">'}${x.mark ? `<span class="mk"><img src="/corp/marks/${G.esc(x.mark)}" alt="" width="14" height="14"></span>` : ''}<span>${G.esc(x.name)}</span><b class="num">${usd(x.usd)}</b>${btn ? '</button>' : '</span>'}`
  const setV = (el, v, fmt) => { const n = el.querySelector('[data-v]'); if (!n) return; if (v == null) { G.roll(n, 'Not read'); n.classList.add('na'); return } n.classList.remove('na'); G.roll(n, v, fmt) }
  /* the feed's own sentence about a figure (RouterHouse volume counts our own swaps), beside that figure on every tile that shows it */
  const setNote = (el, t) => { const n = el?.querySelector('[data-note]'); if (n) { n.textContent = t ?? ''; n.hidden = !t } }
  const setSrc = (el, s) => { const n = el.querySelector('[data-src]'); if (n) n.textContent = `${s}${DOC?.generatedAt ? ` · ${pt(DOC.generatedAt)}` : ''}` }
  const drawBars = (slot, b, label, fmtLabel) => {
    if (!b) return false
    G.bars(slot, { labels: b.labels.map(fmtLabel), series: b.series.map((s) => ({ name: s.name, data: s.data })), fmt: usd, aria: label })
    return true
  }
  function figures() {
    const TL = DOC?.tiles
    $$('[data-vwin]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.vwin === vwin)))
    if (!TL) return
    /* a page drawn while the board could not be read has the plain tiles: their figures are filled in, the charts come with the next visit */
    if (!$('[data-tc="volume"]')) {
      for (const [id, t] of [['volume', TL.volume?.['24h']], ['locked', TL.locked], ['fees', TL.fees]]) { const e = document.getElementById(id); if (e) { setV(e, t?.usd ?? null, usd); setNote(e, t?.usd != null ? t.note : null) } }
      return
    }
    /* Volume: hourly bars (24 h) or daily bars (7 d, 30 d), a chip per product */
    const ve = document.getElementById('volume'), v = TL.volume?.[vwin]
    if (ve) {
      ve.querySelector('[data-tl]').textContent = `Volume, ${VW[vwin]}`
      setV(ve, v?.usd ?? null, usd)
      const slot = ve.querySelector('[data-tc]')
      if (!drawBars(slot, v?.bars, `Volume per ${vwin === '24h' ? 'hour' : 'day'}, ${VW[vwin]}`, vwin === '24h' ? hr : day)) G.say(slot, why(v?.why ?? 'Not read right now'))
      ve.querySelector('[data-chips]').innerHTML = (v?.parts ?? []).map((x) => chipHtml(x)).join('')
      setNote(ve, v?.usd != null ? v.note : null)
      setSrc(ve, 'Product indexers, read from chain')
    }
    /* Value locked: 30 d line, change vs 7 d ago, split by product */
    const le = document.getElementById('locked'), L = TL.locked
    if (le) {
      if (!le._t) { le._t = 1; le.addEventListener('click', () => le.classList.toggle('open')) }
      setV(le, L?.usd ?? null, usd)
      const slot = le.querySelector('[data-tc]')
      if (L?.line) { G.spark(slot, L.line.map((x) => x.v)); const g = slot.firstChild; g.setAttribute('preserveAspectRatio', 'none'); g.setAttribute('role', 'img'); g.setAttribute('aria-label', `Value locked since ${day(L.line[0].t.slice(0, 10))}`) } else G.say(slot, why(L?.why ?? 'Not read right now'))
      const d = le.querySelector('[data-d]')
      if (d) d.textContent = L?.change7d ? `${L.change7d.usd >= 0 ? '+' : '-'}${usd(Math.abs(L.change7d.usd))} (${L.change7d.pct}%) vs 7 d ago` : L?.since ? `Recorded since ${day(L.since.slice(0, 10))}` : ''
      le.querySelector('[data-chips]').innerHTML = (L?.parts ?? []).map((x) => chipHtml(x)).join('')
      const sp = le.querySelector('[data-split]')
      if (sp && L?.parts?.length) G.split(sp, { aria: 'Value locked by product', fmt: usd, items: L.parts.map((x) => ({ name: x.name, v: x.usd })) })
      setSrc(le, 'Each pool, read on chain')
    }
    /* Fees: daily bars by product into each product's own Safe; a chip opens that Safe */
    const fe = document.getElementById('fees'), F = TL.fees
    if (fe) {
      setV(fe, F?.usd ?? null, usd)
      const slot = fe.querySelector('[data-tc]')
      if (!drawBars(slot, F?.bars, 'Fees per day into each Safe, 30 d', day)) G.say(slot, why(F?.why ?? 'Not read right now'))
      fe.querySelector('[data-chips]').innerHTML = (F?.parts ?? []).map((x) => chipHtml(x, true)).join('')
      setSrc(fe, 'Fee inflows, read from chain')
    }
    /* Products live: ring of n of m; tap opens the list */
    const ne = document.getElementById('live-n'), LV = TL.live
    if (ne && LV) {
      const n = ne.querySelector('[data-v]'); n.innerHTML = `${LV.n} <span class="of">of ${LV.of}</span>`
      const rg = ne.querySelector('[data-ring]')
      if (rg) { if (!rg._r) rg._r = G.ring(rg, (LV.n / LV.of) * 100, 'Products live', '--good'); else rg._r.set((LV.n / LV.of) * 100) }
      setSrc(ne, 'Gully registry')
    }
  }
  const WORDS = { live: 'Live', launching: 'Launching', soon: 'Soon', renaming: 'Renaming', paused: 'Paused' }
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-live-open]')) {
      const LV = DOC?.tiles?.live
      const box = $('[data-live-list]')
      if (!LV || !box) return
      const row = (x) => `<li>${x.mark ? `<span class="mark sm"><img src="/corp/marks/${G.esc(x.mark)}" alt="" width="16" height="16"></span>` : ''}<span class="nm">${G.esc(x.name)}</span><span class="chip ${x.status === 'live' ? 'good' : 'soon'}">${G.ic(x.status === 'live' ? 'circle-check' : 'clock')}${WORDS[x.status] ?? G.esc(x.status)}</span>${x.href ? `<a class="btn icon ghost" href="${G.esc(x.href)}" target="_blank" rel="noopener" aria-label="Open ${G.esc(x.name)}">${G.ic('arrow-up-right', 's16')}</a>` : ''}</li>`
      const live = LV.rows.filter((x) => x.status === 'live'), later = LV.rows.filter((x) => x.status !== 'live')
      box.innerHTML = `<h3 class="lh">Live · ${live.length}</h3><ul class="plist">${live.map(row).join('')}</ul><h3 class="lh">Launching or soon · ${later.length}</h3><ul class="plist">${later.map(row).join('')}</ul>`
      G.icons(); G.modal('dlg-live')
    }
    const sb = e.target.closest('[data-safe]')
    if (sb) {
      const x = DOC?.tiles?.fees?.parts?.find((p) => p.id === sb.dataset.safe)
      if (!x) return
      $('#dlg-safe-h').textContent = `${x.name}: fees and Safe`
      $('[data-safe-list]').innerHTML = `<p class="sfee"><span>Fees, 30 d</span><b class="num">${usd(x.usd)}</b></p>${x.safes.length ? `<ul class="plist">${x.safes.map((s) => `<li><img class="cmark sm" src="${G.BASE}assets/chains/${CFILE[s.chain] ?? ''}" alt="" width="16" height="16"><span class="nm">${G.esc(s.chainName)}</span><code class="addr" title="${G.esc(s.address)}">${G.esc(s.address.slice(0, 6))}…${G.esc(s.address.slice(-4))}</code>${s.url ? `<a class="btn ghost" href="${G.esc(s.url)}" target="_blank" rel="noopener">${G.ic('arrow-up-right', 's16')}Explorer</a>` : '<span class="ink3">No public explorer</span>'}</li>`).join('')}</ul>` : `<p class="twhy">${G.ic('info', 's16')}${G.esc(x.why ?? 'This Safe is not watched by the fee indexer yet')}</p>`}`
      $('[data-safe-src]').textContent = x.safes.length ? 'Safes watched by the fee inflow indexer, read from chain' : 'Fees from the product\'s own fee feed'
      G.icons(); G.modal('dlg-safe')
    }
  })
  $$('[data-vwin]').forEach((b) => b.addEventListener('click', () => { vwin = b.dataset.vwin; figures() }))

  /* each product card: its two lead figures from the board, or a plain word (never 0) */
  const LEAD = { routerhouse: ['volume24h', 'volume30d'], gullycore: ['tvl', 'volume24h'], peddleswap: ['tvl', 'volume30d'], peddles: ['tvl', 'fees30d'], gullypay: ['volume30d', 'merchants'], oriden: ['users', 'signins24h'], zayden: ['answers24h'], gullyrpc: ['requests24h', 'success'], cairn: ['feeds', 'fresh'], swoop: ['paid24h', 'completions24h'] }
  const NOTE = { morion: 'Mainnet is not live yet', morionsafe: 'No public figures yet', gullysecurity: 'No public figures yet', kre8: 'Figures once it is live', icekut: 'Coming soon' }
  const count = (v) => (v >= 1e6 ? `${(v / 1e6).toFixed(2)}M` : v >= 1e5 ? `${(v / 1e3).toFixed(0)}K` : Math.round(v).toLocaleString('en-US'))
  const val = (v, u) => (u === 'usd' ? usd(v) : u === 'pct' ? `${v.toFixed(1)}%` : u === 'rate' ? `${v.toFixed(1)}/s` : count(v))
  const esc = G.esc
  const srcHost = (u) => { try { return new URL(u).host } catch { return String(u || 'this site') } }
  const fig = (f) => {
    const lbl = `${f.label}${f.label.includes(f.window) || f.window === 'now' ? '' : `, ${f.window}`}`
    return f.state === 'ok' && f.value != null ? `<span class="f" title="Source: ${esc(srcHost(f.source))}${DOC?.generatedAt ? `, read ${esc(pt(DOC.generatedAt))}` : ''}"><small>${esc(lbl)}</small><b>${esc(val(f.value, f.unit))}</b></span>` : `<span class="f"><small>${esc(lbl)}</small><b class="na">${f.state === 'soon' ? 'Soon' : 'Not read'}</b></span>`
  }
  /* Zayden's API price: the pricing feed's own text (server/labs-stats.mjs zaydenApiPrice), "Not read" when the read failed or is older than 30 min */
  const price = (p) => {
    const a = p.apiPrice
    if (!a) return ''
    const fresh = a.state !== 'notread' && !!a.text && !!a.readAt && Date.now() - Date.parse(a.readAt) <= 30 * 60_000
    if (!fresh) return `<span class="f"><small>API price</small><b class="na">Not read</b></span>`
    const [nums, per] = a.text.split(' per ')
    return `<span class="f" title="${esc(`${a.onSale ? '' : `${a.stateLabel}. `}${a.text}. Read ${pt(a.readAt)} from Zayden's price list.`)}"><small>API price, ${esc(per)}${a.onSale ? '' : `, ${esc(a.stateLabel)}`}</small><b>${esc(nums)}</b></span>`
  }
  function cards() {
    $$('[data-k]').forEach((el) => {
      const p = P(el.dataset.k)
      if (!p) { el.innerHTML = '<span class="note">Not read right now</span>'; return }
      const figs = (LEAD[p.id] ?? []).map((k) => (p.figures ?? []).find((f) => f.key === k)).filter(Boolean).slice(0, p.apiPrice ? 1 : 2)
      const own = figs.find((f) => f.note && f.state === 'ok' && f.value != null)
      const html = figs.map(fig).join('') + price(p) + (own ? `<span class="note" data-note>${esc(own.note)}</span>` : '')
      el.innerHTML = html || `<span class="note">${esc(p.state === 'error' ? 'Not read right now' : NOTE[p.id] ?? 'No public figures yet')}</span>`
    })
  }

  /* RouterHouse volume per day (uPlot) and by chain (split bar) */
  let chart = null
  function charts() {
    const rh = P('routerhouse')
    const s = (rh?.series ?? []).filter((x) => typeof x.v === 'number')
    const host = $('[data-rh-chart]')
    if (host && s.length >= 3 && window.uPlot) {
      const labels = s.map((x) => day(x.t)), data = s.map((x) => x.v)
      if (!chart) chart = G.line(host, { labels, h: 220, aria: 'RouterHouse volume per day', fmt: (v) => (v >= 1000 ? `$${(v / 1000).toFixed(1)}K` : v < 10 && v % 1 ? `$${v.toFixed(2)}` : `$${Math.round(v)}`), series: [{ name: 'Volume, USD', data }] })
      else chart.set(labels, [data]) // the same line glides to the new reading
    }
    // a failed read keeps the last drawing, and its sentence with it
    if (s.length >= 3) setNote(host?.parentNode, rh.note)
    const sp = $('[data-rh-split]')
    const by = (rh?.byChain30 ?? []).filter((c) => CHAIN[c.chainId] && c.usd > 0)
    if (by.length) setNote(sp?.parentNode, rh.note)
    if (sp && by.length) G.split(sp, { aria: 'RouterHouse volume by chain, 30 days', fmt: usd, items: by.map((c) => ({ name: CHAIN[c.chainId], v: c.usd, mark: `${G.BASE}assets/chains/${CFILE[c.chainId]}` })) })
  }

  /* the opening's live line: what Railhaus answers per second, its own public figures (30 s readings of the last 30 min).
     A feed that is not ok, or older than ten minutes, is "Not connected" with Try again, never the old line as "Live" */
  let now = null
  function nowLine() {
    const el = $('[data-now]'), p = P('gullyrpc')
    if (!el) return
    if (!now) now = G.liveLine(el, { title: 'Railhaus right now', icon: 'activity', unit: 'requests per second', fmt: (v) => v.toFixed(0), tip: (i, v) => `${v.toFixed(1)} per second, ${new Date(p2[i].t).toLocaleTimeString('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', minute: '2-digit' })} PT`, retry: () => refresh() })
    if (p?.mark && !el.querySelector('.mark')) el.querySelector('h2 svg, h2 i')?.replaceWith(Object.assign(document.createElement('span'), { className: 'mark sm', innerHTML: `<img src="/corp/marks/${G.esc(p.mark.dark)}" alt="" width="16" height="16">` }))
    const s = (p?.series ?? []).filter((x) => typeof x.v === 'number'), last = s.at(-1)
    if (p?.state !== 'ok' || !last || Date.now() - Date.parse(last.t) > 10 * 60_000) return nowLost()
    p2 = s
    const f = p.figures.find((x) => x.key === 'requests24h' && x.state === 'ok')
    now.push({ data: s.map((x) => x.v), note: f ? `${count(f.value)} in 24 h` : '', src: `${srcHost(p.figures[0]?.source)}, last reading ${pt(last.t)}` })
  }
  let p2 = []
  /* not connected: the time shown is the last reading's own (PT), not when this page last drew it */
  function nowLost() {
    if (!now) return
    now.down('Not connected')
    const cd = $('[data-now] [data-cd]')
    if (cd && p2.length) cd.textContent = `Last reading ${pt(p2.at(-1).t)}`
  }

  /* the board itself did not answer: every figure is an old one, so nothing says Live */
  function lost() {
    read?.fail('Not connected')
    const c = $('[data-live-chip]'); if (c) c.hidden = true
    nowLost()
  }

  /* live events: a toast for each new on-chain event (never on the first paint) */
  let seen = DOC?.events?.[0] ? Date.parse(DOC.events[0].at) : 0
  function events() {
    const fresh = (DOC?.events ?? []).filter((e) => Date.parse(e.at) > seen && Date.now() - Date.parse(e.at) < 10 * 60_000).slice(0, 2)
    for (const e of fresh.reverse()) {
      const p = P(e.product)
      G.toast({ mark: p ? `/corp/marks/${p.mark.dark}` : null, icon: 'activity', title: `${e.kind === 'swap' ? 'Swap' : e.kind === 'trade' ? 'Trade' : e.kind === 'account' ? 'New account' : e.kind === 'offer' ? 'Offer completed' : 'Event'}${e.usd != null ? ` ${usd(e.usd)}` : ''}${p ? ` on ${p.name}` : ''}`, body: `${e.text ?? ''}${e.chain ? ` · ${CHAIN[e.chainId] ?? e.chain}` : ''}`, meta: `${e.kind === 'account' || e.kind === 'offer' ? `${p?.name ?? 'Its'} count` : 'On chain'}, ${ago(e.at)}` })
    }
    if (DOC?.events?.[0]) seen = Math.max(seen, Date.parse(DOC.events[0].at))
  }

  let last = Date.now()
  async function refresh() {
    try {
      const r = await fetch('/api/labs/stats', { cache: 'no-store', signal: AbortSignal.timeout(15_000) })
      if (!r.ok) return lost()
      const first = !DOC
      DOC = await r.json()
      if (first && DOC?.events?.[0]) seen = Date.parse(DOC.events[0].at) // the first board of this page: what is on it is not news
      last = Date.now(); readOk()
      nowLine(); figures(); cards(); charts(); events()
    } catch { lost() }
  }
  /* the opening's live line first: a fault in a tile below never leaves it empty */
  readOk(); nowLine(); figures(); cards(); charts()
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

  /* the server reads the board again when somebody comes: after a quiet spell the first answer is an old one, so ask again at once */
  const old = () => !DOC?.generatedAt || Date.now() - Date.parse(DOC.generatedAt) > 90_000
  if (!DOC) refresh()
  let tries = 0
  const catchUp = () => { if (old() && tries++ < 4) refresh().then(() => setTimeout(catchUp, 6000)) }
  if (DOC && old()) setTimeout(catchUp, 3000)
  setInterval(() => { if (!document.hidden) refresh() }, 60_000)
  /* back in front after more than a minute: read at once */
  document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - last > 60_000) refresh() })
})()

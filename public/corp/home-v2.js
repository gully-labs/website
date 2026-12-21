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
  G.siteNav({ onGoto: goto })
  document.addEventListener('click', (e) => {
    const pk = e.target.closest('[data-pick]')
    if (pk) goto(`p-${pk.dataset.pick}`)
  })

  /* product filter */
  $$('[data-pf] button').forEach((b) => b.addEventListener('click', () => {
    $$('[data-pf] button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)))
    $$('[data-pgrid] .pcard').forEach((c) => { c.hidden = b.dataset.a !== 'all' && c.dataset.g !== b.dataset.a })
  }))

  /* figures */
  let vwin = '24h'
  const VW = { '24h': '24 h', '7d': '7 d', '30d': '30 d' }
  const T = (label, win) => DOC?.totals?.find((t) => t.label === label && t.window === win)
  const names = (t) => (t?.parts ?? []).map((x) => P(x.id)?.name).filter(Boolean).join(', ')
  function tile(id, label, t, sub, series) {
    const el = document.getElementById(id)
    if (!el) return
    const l = el.querySelector('.l'); if (l) l.lastChild.textContent = label
    const v = el.querySelector('[data-v]'), d = el.querySelector('[data-d]'), s = el.querySelector('[data-spk]')
    if (t?.usd != null) { v.textContent = usd(t.usd); v.classList.remove('na') } else { v.textContent = 'Not read'; v.classList.add('na') }
    d.textContent = t?.usd != null ? sub : 'Not read right now'
    if (s) { if (series && series.length > 2) { G.spark(s, series); const g = s.firstChild; g.setAttribute('preserveAspectRatio', 'none'); g.setAttribute('aria-hidden', 'true') } else s.innerHTML = '' }
    const unp = (t?.parts ?? []).reduce((a, x) => a + (x.unpriced || 0), 0)
    el.title = t?.parts?.length ? `${t.parts.map((x) => `${P(x.id)?.name} ${usd(x.usd)}`).join(' + ')} = ${usd(t.usd)}${unp ? `; ${unp} unpriced token${unp === 1 ? '' : 's'} not valued` : ''}. Read ${pt(DOC.generatedAt)}` : 'Not read'
  }
  function figures() {
    const rh = P('routerhouse')
    const pts = vwin === '24h' ? rh?.ranges?.['24h']?.points : vwin === '7d' ? rh?.ranges?.['7d']?.points : rh?.series
    const vt = T('Volume', VW[vwin])
    tile('volume', `Volume, ${VW[vwin]}`, vt, names(vt), (pts ?? []).map((x) => x.v))
    tile('locked', 'Value locked', T('Value locked', 'now'), names(T('Value locked', 'now')))
    tile('fees', 'Fees, 30 d', T('Fees', '30 d'), "Into each product's own Safe")
    $$('[data-vwin]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.vwin === vwin)))
    const r = $('[data-read]'); if (r && DOC?.generatedAt) r.textContent = pt(DOC.generatedAt)
  }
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
      const html = figs.map(fig).join('') + price(p)
      el.innerHTML = html || `<span class="note">${esc(p.state === 'error' ? 'Not answering right now' : NOTE[p.id] ?? 'No public figures yet')}</span>`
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
      if (!chart) chart = G.line(host, { labels, h: 220, fmt: (v) => (v >= 1000 ? `$${(v / 1000).toFixed(1)}K` : `$${Math.round(v)}`), series: [{ name: 'Volume, USD', data }] })
      else if (chart.o.labels.join() !== labels.join() || chart.o.series[0].data.join() !== data.join()) { host.innerHTML = ''; chart = G.line(host, { labels, h: 220, fmt: chart.o.fmt, series: [{ name: 'Volume, USD', data }] }) }
    }
    const sp = $('[data-rh-split]')
    const by = (rh?.byChain30 ?? []).filter((c) => CHAIN[c.chainId] && c.usd > 0)
    if (sp && by.length) G.split(sp, { aria: 'RouterHouse volume by chain, 30 days', fmt: usd, items: by.map((c) => ({ name: CHAIN[c.chainId], v: c.usd, mark: `${G.BASE}assets/chains/${CFILE[c.chainId]}` })) })
  }

  /* live events: a toast for each new on-chain event (never on the first paint) */
  let seen = DOC?.events?.[0] ? Date.parse(DOC.events[0].at) : 0
  function events() {
    const fresh = (DOC?.events ?? []).filter((e) => Date.parse(e.at) > seen && Date.now() - Date.parse(e.at) < 10 * 60_000).slice(0, 2)
    for (const e of fresh.reverse()) {
      const p = P(e.product)
      G.toast({ mark: p ? `/corp/marks/${p.mark.dark}` : null, icon: 'activity', title: `${e.kind === 'swap' ? 'Swap' : e.kind === 'trade' ? 'Trade' : e.kind === 'account' ? 'New account' : 'Event'}${e.usd != null ? ` ${usd(e.usd)}` : ''}${p ? ` on ${p.name}` : ''}`, body: `${e.text ?? ''}${e.chain ? ` · ${CHAIN[e.chainId] ?? e.chain}` : ''}`, meta: `On chain, ${ago(e.at)}` })
    }
    if (DOC?.events?.[0]) seen = Math.max(seen, Date.parse(DOC.events[0].at))
  }

  async function refresh() {
    try {
      const r = await fetch('/api/labs/stats', { cache: 'no-store' })
      if (!r.ok) return
      DOC = await r.json()
      figures(); cards(); charts(); events()
    } catch {}
  }
  figures(); cards(); charts()
  if (!DOC) refresh()
  setInterval(() => { if (!document.hidden) refresh() }, 60_000)
})()

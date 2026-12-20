// gullylabs.xyz home, option B "Shelf" (owner pick 2026-12-18). Data: the server inlines GET /api/labs/stats as
// <script type="application/json" id="labs-boot">; this script reads the same endpoint every 60 s. Products, names,
// status, links and marks come from that document (server/data/labs-products.json, checked against the Gully registry).
// Figures: only those that passed their chain check; held, stale, error, soon and launching are words, never 0.
// Charts: real points only (server/labs-history.mjs); a window without three real points is not offered.
;(() => {
  let DOC = null
  try { DOC = JSON.parse(document.getElementById('labs-boot')?.textContent || 'null') } catch {}
  const I = (n, c = '') => `<svg class="ico ${c}" viewBox="0 0 24 24" aria-hidden="true">${window.ICONS[n] || ''}</svg>`
  const M = '/corp/marks/'
  const CHAIN = { 56: ['chain-bnb-chain.svg', 'BNB Chain'], 4663: ['chain-robinhood.png', 'Robinhood Chain'], 8453: ['chain-base.svg', 'Base'], 99901: ['chain-elysium.svg', 'Kinetiq Elysium'], 6714: ['chain-anubis.png', 'Anubis'] }
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
  const RM = () => matchMedia('(prefers-reduced-motion: reduce)').matches
  const P = (id) => DOC.products.find((p) => p.id === id)
  const host = (u) => String(u || '').replace(/^https:\/\/|\/$/g, '')

  // The shelf (owner 2026-12-20, hub hybrid A+B): every product the registry lists as active, each once.
  const GROUPS = [
    { id: 'trade', name: 'Trade', icon: 'arrow-left-right', line: 'Swap, launch and earn' },
    { id: 'pay', name: 'Pay', icon: 'credit-card', line: 'Payments for every app' },
    { id: 'identity', name: 'Identity', icon: 'fingerprint-pattern', line: 'Sign in with one wallet' },
    { id: 'ai', name: 'AI', icon: 'sparkles', line: 'Plain words before you sign' },
    { id: 'chain', name: 'Chain', icon: 'layers', line: 'Our chain, shared wallets and nodes' },
    { id: 'data', name: 'Data', icon: 'radar', line: 'Prices, holders and safety checks' },
    { id: 'creators', name: 'Creators', icon: 'users', line: 'Creators get paid' },
  ]
  const of = (g) => DOC.products.filter((p) => p.group === g.id && p.home)
  // Which figures a tile leads with, per product (the rest are in the open card).
  const LEAD = { routerhouse: ['volume24h', 'volume30d', 'swaps24h'], gullycore: ['tvl', 'volume24h', 'swaps24h'], peddleswap: ['tvl', 'volume30d'], peddles: ['tvl', 'volume30d', 'fees30d'], gullypay: ['merchants', 'volume30d'], oriden: ['users', 'signins24h', 'mau'], zayden: ['answers24h', 'docs24h'], gullyrpc: ['requests24h', 'rps', 'success'], cairn: ['feeds', 'fresh', 'rounds'], swoop: ['paid24h', 'completions24h', 'liveOffers'] }
  // Honest words for products with nothing to chart (owner: "Soon" or "Not read", never a fake figure).
  const EMPTY = {
    morion: () => `Launching. Mainnet is not live yet. <a href="https://docs.morionhq.xyz/" target="_blank" rel="noopener">The docs are live</a>.<small>Figures once mainnet is live.</small>`,
    morionsafe: () => 'Shared wallets, live.<small>No public figures yet: not read here.</small>',
    holdermaps: () => 'Holder maps for any token, live.<small>No public figures yet: not read here.</small>',
    gullysecurity: () => 'Token safety checks, live.<small>No public figures yet: not read here.</small>',
    kre8: () => 'Launching on Kinetiq Elysium.<small>Figures once it is live.</small>',
    icekut: () => 'Film, music and games.<small>Coming soon.</small>',
  }

  /* ---------------------------------------------------------------- formatting */
  const usd = (v) => (v >= 1e6 ? `$${(v / 1e6).toFixed(2)}M` : v >= 1e4 ? `$${(v / 1e3).toFixed(1)}K` : `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)
  const count = (v) => (v >= 1e6 ? `${(v / 1e6).toFixed(2)}M` : v >= 1e5 ? `${(v / 1e3).toFixed(0)}K` : Math.round(v).toLocaleString('en-US'))
  const val = (v, unit) => (unit === 'usd' ? usd(v) : unit === 'pct' ? `${v.toFixed(1)}%` : unit === 'rate' ? `${v.toFixed(1)}/s` : count(v))
  const PT = (ms, o) => new Date(ms).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', ...o })
  const pt = (iso) => PT(Date.parse(iso), { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' PT'
  const when = (t) => (t.length === 10 ? new Date(t + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' }) + ' (UTC day)' : pt(t))
  const ago = (iso) => { const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000); return s < 90 ? 'just now' : s < 5400 ? `${Math.round(s / 60)} min ago` : s < 172800 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} d ago` }
  const WORD = { live: 'Live', launching: 'Launching', renaming: 'Renaming', paused: 'Paused', soon: 'Soon', stale: 'Stale', error: 'Not answering', held: 'Not shown yet' }
  /** One honest status per product: a failing feed over paused over the registry status. */
  const statusOf = (p) => (p.state === 'error' ? 'error' : p.state === 'stale' ? 'stale' : p.paused ? 'paused' : p.status)
  const statusText = (p) => { const s = statusOf(p); return s === 'renaming' && p.was ? `Renaming from ${p.was}` : s === 'stale' ? `Stale · ${Math.round((p.ageSec ?? 0) / 60)} min old` : s === 'paused' && p.lastUpdate ? `Paused · last update ${ago(p.lastUpdate)}` : WORD[s] || s }
  const chip = (st, txt) => `<span class="chip ${st}"><i></i>${esc(txt || WORD[st] || st)}</span>`
  function mark(p, size = 24, alt = '', cls = '') {
    if (typeof p === 'string') p = P(p)
    if (!p) return ''
    const a = `alt="${esc(alt)}" width="${size}" height="${size}" decoding="async"`
    return p.mark.dark === p.mark.light ? `<img class="mk ${cls}" src="${M}${p.mark.dark}" ${a}>` : `<img class="mk on-dark ${cls}" src="${M}${p.mark.dark}" ${a}><img class="mk on-light ${cls}" src="${M}${p.mark.light}" ${a}>`
  }
  const chainImg = (id, size = 16) => (CHAIN[id] ? `<img class="ch" src="${M}${CHAIN[id][0]}" alt="${CHAIN[id][1]}" width="${size}" height="${size}" data-tip="${CHAIN[id][1]}">` : '')
  const link = (p, txt) => (p.link ? `<a href="${p.href}" target="_blank" rel="noopener">${txt}</a>` : txt)

  /* ---------------------------------------------------------------- number roll (count up on first paint, roll on change) */
  const shown = new Map()
  function roll(root = document) {
    root.querySelectorAll('[data-count]').forEach((el) => {
      const to = Number(el.dataset.count), unit = el.dataset.unit, key = el.dataset.key || ''
      if (!Number.isFinite(to)) return
      const from = shown.has(key) ? shown.get(key) : 0
      shown.set(key, to)
      if (RM() || from === to) { el.textContent = val(to, unit); return }
      const t0 = performance.now(), ms = from === 0 ? 1000 : 700
      const step = (now) => { const k = Math.min(1, (now - t0) / ms), e = 1 - Math.pow(1 - k, 3); el.textContent = val(from + (to - from) * e, unit); if (k < 1) requestAnimationFrame(step) }
      requestAnimationFrame(step)
    })
  }
  /** What a figure's check means, in plain words (the raw check text names endpoints and series: it stays in the stats file). */
  // Source line (owner 2026-12-20): where the figure comes from and when it was read; never an internal name.
  const srcOf = (f) => { try { const u = new URL(f.source); return `${u.host}${u.pathname}` } catch { return '' } }
  const tipOf = (f) => (f.state === 'soon' ? 'Not published yet.' : f.state !== 'ok' ? 'Not shown until the numbers match.' : [f.tip, `Source: ${srcOf(f)}`, DOC?.generatedAt ? `Read ${pt(DOC.generatedAt)}` : ''].filter(Boolean).join(' · '))
  function fig(p, f, cls = '') {
    if (!f) return ''
    const lbl = `${esc(f.label)}${f.label.includes(f.window) || f.window === 'now' ? '' : `, ${esc(f.window)}`}`
    if (f.state === 'ok' && f.value !== null) return `<div class="fig ${cls}" data-tip="${esc(tipOf(f))}"><div class="l">${lbl}</div><div class="v" data-count="${f.value}" data-unit="${f.unit}" data-key="${p.id}:${f.key}">${val(f.value, f.unit)}</div></div>`
    const st = f.state === 'soon' ? 'soon' : 'held'
    return `<div class="fig ${cls}" data-tip="${esc(tipOf(f))}"><div class="l">${lbl}</div><div class="v dash" aria-label="${st === 'soon' ? 'not published yet' : 'not shown yet'}">—${st === 'soon' ? `<span class="w">${chip(st, 'Soon')}</span>` : ''}</div></div>`
  }
  /** Zayden's API price, straight from the board document (server/labs-stats.mjs zaydenApiPrice: the pricing feed's
      api.tokens). No number is written here: a read that failed, or one older than 30 min, says "Not read". */
  const PRICE_KEYS = new Set(['apiPriceIn', 'apiPriceOut'])
  const figsOf = (p) => (p.figures ?? []).filter((f) => !PRICE_KEYS.has(f.key))
  const priceFresh = (a) => a.state !== 'notread' && !!a.text && !!a.readAt && Date.now() - Date.parse(a.readAt) <= 30 * 60_000
  const priceTip = (a) => `${a.onSale ? '' : `${a.stateLabel}${a.opensWhen ? `: opens when ${a.opensWhen}` : ''}. `}${a.text}. Read ${pt(a.readAt)} from Zayden's price list.`
  /** The same price as one figure of a tile's figure strip (the fixed 16:9 stage has no room for the full row). */
  function priceFig(p) {
    const a = p.apiPrice
    if (!a) return ''
    if (!priceFresh(a)) return `<div class="fig sm pfig" data-tip="Not read right now."><div class="l">API price</div><div class="v dash" aria-label="not read">—<span class="w">${chip('held', 'Not read')}</span></div></div>`
    const [nums, per] = a.text.split(' per ')
    return `<div class="fig sm pfig" data-tip="${esc(priceTip(a))}"><div class="l">API price, ${esc(per)}${a.onSale ? '' : `<span class="w"><span class="chip soon"><i></i>Soon<span class="sr">, not on sale</span></span></span>`}</div><div class="v">${esc(nums)}</div></div>`
  }
  function priceRow(p) {
    const a = p.apiPrice
    if (!a) return ''
    const fresh = priceFresh(a)
    const head = `<span class="l">${I('tag', 's16')}API price</span>`
    if (!fresh) return `<div class="price" data-tip="Not read right now."><span class="row">${head}<span class="v dash" aria-label="not read">—</span></span>${chip('held', 'Not read')}</div>`
    const [nums, per] = a.text.split(' per ')
    return `<div class="price" data-tip="${esc(priceTip(a))}"><span class="row">${head}<span class="v">${esc(nums)}</span><span class="u">per ${esc(per)}</span></span>${chip(a.onSale ? 'live' : 'soon', a.stateLabel)}</div>`
  }
  const leadFigs = (p, n) => (LEAD[p.id] ?? p.figures.map((f) => f.key)).map((k) => p.figures.find((f) => f.key === k)).filter(Boolean).slice(0, n)

  /* ---------------------------------------------------------------- the chart: canvas, crosshair, tooltip in PT, keyboard */
  const css = (el, n) => getComputedStyle(el).getPropertyValue(n).trim()
  const CHARTS = new Set()
  function chartEl(rg, { label = '', small = false } = {}) {
    if (!rg) return ''
    if (rg.held) return `<div class="empty held" data-tip="Not shown until the numbers match." aria-label="not shown yet">—</div>`
    const last = rg.points.at(-1)
    const aria = `${label}${label ? ': ' : ''}${rg.label}, ${rg.points.length} points, latest ${val(last.v, rg.unit)} (${when(last.t)}). Arrow keys read each point.`
    return `<div class="chart${small ? ' small' : ''}" tabindex="0" role="img" aria-label="${esc(aria)}" data-chart="${encodeURIComponent(JSON.stringify({ u: rg.unit, s: rg.step, p: rg.points }))}"><canvas aria-hidden="true"></canvas><div class="ctip" aria-hidden="true"></div></div>`
  }
  function mount(root = document) {
    root.querySelectorAll('[data-chart]').forEach((el) => {
      if (el._c) return
      const d = JSON.parse(decodeURIComponent(el.dataset.chart))
      const c = { el, d, cv: el.querySelector('canvas'), tip: el.querySelector('.ctip'), k: RM() ? 1 : 0, hi: null, small: el.classList.contains('small') }
      el._c = c
      CHARTS.add(c)
      const at = (e) => { const r = el.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) }
      const idx = (x) => { const n = d.p.length; return bars(d) ? Math.min(n - 1, Math.floor(x * n)) : Math.round(x * (n - 1)) }
      el.addEventListener('pointermove', (e) => { c.hi = idx(at(e)); draw(c) })
      el.addEventListener('pointerleave', () => { c.hi = null; draw(c) })
      el.addEventListener('blur', () => { c.hi = null; draw(c) })
      el.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return
        e.preventDefault()
        const n = d.p.length
        c.hi = e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : Math.max(0, Math.min(n - 1, (c.hi ?? n - 1) + (e.key === 'ArrowLeft' ? -1 : 1)))
        draw(c)
      })
      if (c.k < 1) { const t0 = performance.now(); const step = (now) => { c.k = Math.min(1, (now - t0) / 800); draw(c); if (c.k < 1) requestAnimationFrame(step) }; requestAnimationFrame(step) } else draw(c)
    })
  }
  const bars = (d) => (d.s === 'hour' || d.s === 'day') && d.u !== 'rate'
  function draw(c) {
    const { el, cv, d } = c
    if (!el.isConnected) return CHARTS.delete(c)
    const W = el.clientWidth, H = el.clientHeight
    if (!W || !H) return
    const S = (window.GL_STAGE?.s || 1) * (devicePixelRatio || 1)
    const bw = Math.round(W * S), bh = Math.round(H * S)
    if (cv.width !== bw || cv.height !== bh) { cv.width = bw; cv.height = bh }
    const g = cv.getContext('2d')
    g.setTransform(S, 0, 0, S, 0, 0)
    g.clearRect(0, 0, W, H)
    const sky = css(el, '--sky'), line = css(el, '--line'), muted = css(el, '--muted')
    const pts = d.p, n = pts.length, top = c.small ? 2 : 14, bot = c.small ? 2 : 4
    const max = Math.max(...pts.map((x) => x.v), 1e-9), min = bars(d) ? 0 : Math.min(...pts.map((x) => x.v))
    const span = max - min || 1, y = (v) => H - bot - ((v - min) / span) * (H - top - bot)
    const e = 1 - Math.pow(1 - c.k, 3)
    if (!c.small) {
      g.fillStyle = muted; g.font = `500 10px ${css(el, '--f') || 'sans-serif'}`; g.textBaseline = 'top'
      g.fillText(max > 1e-6 ? `max ${val(max, d.u)}` : 'none in this window', 0, 0)
      g.strokeStyle = line; g.lineWidth = 1; g.beginPath(); g.moveTo(0, H - bot + 0.5); g.lineTo(W, H - bot + 0.5); g.stroke()
    }
    let hx = null, hy = null
    if (bars(d)) {
      const gap = n > 60 ? 1 : 2, w = Math.max(1, (W - gap * (n - 1)) / n)
      pts.forEach((p, i) => {
        const x = i * (w + gap), h = p.v > 0 ? Math.max(2, (H - top - bot) * (p.v / max) * e) : 1
        g.globalAlpha = c.hi === null || c.hi === i ? 1 : 0.45
        g.fillStyle = p.v > 0 ? sky : line
        g.beginPath(); (g.roundRect ? g.roundRect(x, H - bot - h, w, h, Math.min(2, w / 2)) : g.rect(x, H - bot - h, w, h)); g.fill()
        if (c.hi === i) { hx = x + w / 2; hy = H - bot - h }
      })
      g.globalAlpha = 1
    } else {
      const X = (i) => (n === 1 ? W / 2 : (i / (n - 1)) * W)
      g.save(); g.beginPath(); g.rect(0, 0, W * e, H); g.clip()
      g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(X(i), y(p.v)) : g.moveTo(X(i), y(p.v))))
      g.strokeStyle = sky; g.lineWidth = 2; g.lineJoin = 'round'; g.stroke()
      g.lineTo(W, H - bot); g.lineTo(0, H - bot); g.closePath()
      const gr = g.createLinearGradient(0, top, 0, H); gr.addColorStop(0, sky + '44'); gr.addColorStop(1, sky + '00')
      g.fillStyle = gr; g.globalAlpha = sky.startsWith('#') ? 1 : 0.15; g.fill(); g.globalAlpha = 1
      g.restore()
      if (c.hi !== null) { hx = X(c.hi); hy = y(pts[c.hi].v) }
      else if (c.k === 1) { g.fillStyle = sky; g.beginPath(); g.arc(X(n - 1), y(pts[n - 1].v), 3, 0, 7); g.fill() }
    }
    if (hx !== null) {
      g.strokeStyle = muted; g.globalAlpha = 0.6; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(hx + 0.5, top); g.lineTo(hx + 0.5, H - bot); g.stroke(); g.setLineDash([]); g.globalAlpha = 1
      g.fillStyle = sky; g.beginPath(); g.arc(hx, hy, 3.5, 0, 7); g.fill()
      const p = pts[c.hi]
      c.tip.innerHTML = `<b>${val(p.v, d.u)}</b>${esc(when(p.t))}`
      c.tip.classList.add('on')
      const tw = c.tip.offsetWidth
      c.tip.style.left = `${Math.max(0, Math.min(W - tw, hx - tw / 2))}px`
      c.tip.style.top = `${Math.max(-8, hy - c.tip.offsetHeight - 8)}px`
    } else c.tip.classList.remove('on')
  }
  const redrawAll = () => CHARTS.forEach(draw)
  addEventListener('gl-stage', redrawAll)
  new MutationObserver(redrawAll).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
  if (typeof ResizeObserver === 'function') new ResizeObserver(redrawAll).observe(document.body)

  /* ---------------------------------------------------------------- tiles */
  const sel = {} // group -> product id
  const rng = {} // product id -> range key
  const RANGES = [['24h', '24 h'], ['7d', '7 d'], ['30d', '30 d']]
  const pick = (p) => (p.ranges ? (rng[p.id] && p.ranges[rng[p.id]] ? rng[p.id] : p.defaultRange) : null)
  function seg(p, small) {
    if (!p.ranges) return ''
    const r = pick(p)
    return `<div class="seg" role="group" aria-label="${esc(p.name)} chart range">${RANGES.map(([k, t]) => `<button type="button" data-range="${k}" data-p="${p.id}" aria-pressed="${k === r}"${p.ranges[k] ? '' : ` disabled data-tip="Not enough real points for ${t} yet"`}>${t}</button>`).join('')}</div>`
  }
  const caption = (rg) => (rg ? `${rg.label}${rg.since ? ` · recorded since ${PT(Date.parse(rg.since), { month: 'short', day: 'numeric' })}` : ''}` : '')
  function body(p, nFigs, xpBtn) {
    const st = statusOf(p)
    if (p.state === 'error') return `<div class="empty"><span class="art"><i></i><i></i>${mark(p, 32)}</span><span>Not answering right now.<small>Shown again when it does, never as zero.</small></span></div><div class="ft">${xpBtn}</div>`
    if (!p.ranges && !figsOf(p).length && !p.apiPrice) return `<div class="empty"><span class="art"><i></i><i></i>${mark(p, 32)}</span><p>${EMPTY[p.id]?.() ?? `${esc(statusText(p))}.<small>No public figures yet.</small>`}</p></div><div class="ft"><span class="cap">${p.link ? `<a href="${p.href}" target="_blank" rel="noopener">Open ${esc(host(p.href))}</a>` : `${esc(host(p.href))} opens soon`}</span>${xpBtn}</div>`
    const r = pick(p), rg = r ? p.ranges[r] : null
    const lead = leadFigs(p, nFigs)
    // with a price: the fixed stage shows it in place of the last lead figure, the stacked layout shows both and the full row
    return `<div class="figs${p.apiPrice ? ' hasp' : ''}">${lead.map((f, i) => fig(p, f, (i ? 'sm' : '') + (p.apiPrice && i && i === lead.length - 1 ? ' flow-only' : ''))).join('')}${priceFig(p)}</div>${priceRow(p)}
      ${p.feeds && !rg ? feedGrid(p) : rg ? chartEl(rg, { label: p.name }) : `<div class="empty"><span>${I('clock', 's16')}</span><span>The chart fills in as real points are read.<small>Never drawn from made-up history.</small></span></div>`}
      <div class="ft"><span class="cap" data-tip="${esc(rg?.source ? `Source: ${rg.source}` : '')}">${esc(st === 'stale' ? statusText(p) + ' · ' : '')}${esc(caption(rg))}</span>${seg(p)}${xpBtn}</div>`
  }
  /** Cairn: one cell per feed on chain, lit when it updated within its own staleAfter (tooltip: pair and last update in PT). */
  const feedGrid = (p) => { const now = Date.parse(DOC.generatedAt) / 1000; return `<div class="feeds" role="img" aria-label="${p.feeds.length} feeds, ${p.feeds.filter((f) => f.updatedAt && now - f.updatedAt <= f.staleAfter).length} up to date">${p.feeds.map((f, i) => `<i class="${f.updatedAt && now - f.updatedAt <= f.staleAfter ? 'ok' : ''}" style="animation-delay:${i * 40}ms" data-tip="${esc(f.pair)}: last update ${f.updatedAt ? esc(pt(new Date(f.updatedAt * 1000).toISOString())) : 'never'}"></i>`).join('')}</div>` }
  const xp = (g) => `<button class="xp" type="button" data-open="${g.id}" aria-label="Open ${g.name}: every product, its charts and splits" data-tip="Open ${g.name}">${I('maximize-2', 's16')}</button>`
  function tileHtml(g, i) {
    const ps = of(g)
    if (!ps.length) return ''
    const cur = P(sel[g.id]) && ps.includes(P(sel[g.id])) ? P(sel[g.id]) : ps.find((p) => p.ranges) ?? ps[0]
    sel[g.id] = cur.id
    const wide = g.id === 'trade' || g.id === 'creators'
    return `<section class="tile" data-g="${g.id}" style="--a:${g.id};animation-delay:${i * 60}ms" aria-labelledby="h-${g.id}">
      <div class="hd"><span class="ib">${I(g.icon, 's16')}</span><span class="ttl"><h2 id="h-${g.id}">${g.name}</h2><span class="sum" data-tip="${esc(cur.name)} · ${esc(statusText(cur))} · ${esc(cur.line)}">${esc(cur.was && statusOf(cur) === 'renaming' ? `${cur.name}, was ${cur.was}` : `${cur.name} · ${statusOf(cur) === 'live' ? cur.line : statusText(cur)}`)}</span></span>
        <div class="tabs" role="tablist" aria-label="${g.name} products">${ps.map((p, k) => `<button class="tab" type="button" role="tab" id="t-${p.id}" aria-selected="${p === cur}" aria-controls="tp-${g.id}" data-pick="${p.id}" data-g="${g.id}" data-tip="${esc(p.name)} · ${esc(statusText(p))}" aria-label="${esc(p.name)}, ${esc(statusText(p))}">${mark(p, 24, '', 'bob').replace(/class="mk/g, `style="--i:${k}" class="mk`)}<i class="dot ${statusOf(p) === 'error' || statusOf(p) === 'stale' ? 'held' : statusOf(p)}"></i></button>`).join('')}</div></div>
      <div class="pane" id="tp-${g.id}" role="tabpanel" aria-labelledby="t-${cur.id}" style="display:contents">${body(cur, wide ? 3 : 2, xp(g))}</div>
    </section>`
  }
  const shelf = () => document.querySelector('[data-shelf]')
  function tiles() {
    const open = document.getElementById('panel')?.classList.contains('open') ? document.getElementById('panel').dataset.g : null
    CHARTS.clear()
    shelf().innerHTML = GROUPS.map(tileHtml).join('') + `<div class="panel" id="panel" role="dialog" aria-modal="false" aria-labelledby="ph"></div>`
    mount(shelf()); roll(shelf())
    if (open) openGroup(open, null, true)
  }
  function retile(gid) {
    const t = shelf().querySelector(`.tile[data-g="${gid}"]`), g = GROUPS.find((x) => x.id === gid)
    const tmp = document.createElement('div'); tmp.innerHTML = tileHtml(g, 0); const n = tmp.firstElementChild
    n.style.animation = 'none'; n.style.opacity = 1
    t.replaceWith(n); mount(n); roll(n)
    return n
  }

  /* ---------------------------------------------------------------- the open group: every product, its charts and splits */
  function split(rows, { unit = 'usd' } = {}) {
    const r = rows.filter((x) => (x.v || 0) > 0).sort((a, b) => b.v - a.v).slice(0, 6)
    if (!r.length) return ''
    const max = Math.max(...r.map((x) => x.v))
    return `<div class="split">${r.map((x, i) => `<div class="r" data-tip="${esc(x.tip || x.name)}">${x.icon || '<span></span>'}<span class="n">${esc(x.name)}</span><span class="num">${val(x.v, unit)}</span><span class="bar"><i style="width:${((x.v / max) * 100).toFixed(1)}%;animation-delay:${i * 60}ms"></i></span></div>`).join('')}</div>`
  }
  function subs(p) {
    const out = []
    if (p.byChain?.some((c) => c.usd > 0) && p.id === 'routerhouse') out.push(['Volume by chain, 24 h', split(p.byChain.map((c) => ({ icon: chainImg(c.chainId), name: c.name, v: c.usd, tip: `${c.name}: ${c.fills} swaps` })))])
    if (p.byChain30?.length) out.push([`Volume by chain, ${p.splitNote || '30 d'}`, split(p.byChain30.map((c) => ({ icon: chainImg(c.chainId), name: c.name, v: c.usd, tip: `${c.name}: ${c.fills} swaps` })))])
    if (p.byVenue30?.length) out.push([`By venue, ${p.splitNote || '30 d'}`, split(p.byVenue30.map((v) => ({ icon: v.chains.map((id) => chainImg(id, 12)).slice(0, 1).join(''), name: v.venue, v: v.usd, tip: `${v.venue}: ${v.fills} swaps on ${v.chains.map((id) => CHAIN[id]?.[1] ?? id).join(', ')}` })))])
    if (p.id === 'gullycore' && p.byChain?.some((c) => c.usd > 0)) out.push(['Value locked by chain', split(p.byChain.map((c) => ({ icon: chainImg(c.chainId), name: c.name, v: c.usd, tip: `${c.name}: ${c.pools} pools` })))])
    for (const x of p.extra ?? []) { const k = ['24h', '7d', '30d'].find((r) => x.ranges[r]); if (k) out.push([`${x.label} · ${caption(x.ranges[k])}`, chartEl(x.ranges[k], { label: `${p.name} ${x.label}` })]) }
    const spk = p.ranges ? RANGES.filter(([k]) => p.ranges[k] && !p.ranges[k].held).map(([k, t]) => `<div class="sk">${t}${chartEl(p.ranges[k], { label: `${p.name} ${t}`, small: true })}</div>`).join('') : ''
    if (spk) out.push(['Every window', `<div class="sparks">${spk}</div>`])
    return out.length ? `<div class="sub">${out.map(([h, c]) => `<div><h3>${esc(h)}</h3>${c}</div>`).join('')}</div>` : ''
  }
  function card(p, i) {
    const st = statusOf(p)
    const r = pick(p), rg = r ? p.ranges[r] : null
    const go = p.link ? `<a class="go" href="${p.href}" target="_blank" rel="noopener">Open ${esc(host(p.href))}${I('arrow-up-right', 's16')}</a>` : `<span class="go">${esc(host(p.href))} opens soon</span>`
    const main = p.state === 'error' ? `<div class="empty">Not answering right now. Shown again when it does, never as zero.</div>`
      : !figsOf(p).length && !p.ranges && !p.apiPrice ? `<div class="empty"><span class="art"><i></i><i></i>${mark(p, 32)}</span><p>${EMPTY[p.id]?.() ?? 'No public figures yet.'}</p></div>`
      : `<div class="figs">${figsOf(p).map((f) => fig(p, f)).join('')}</div>${priceRow(p)}${rg ? chartEl(rg, { label: p.name }) : ''}<div class="ft"><span class="cap">${esc(caption(rg))}${p.readAt ? ` · read ${esc(pt(p.readAt))}` : ''}</span>${seg(p)}</div>${subs(p)}`
    return `<article class="card" style="--i:${i}" data-p="${p.id}"><div class="t">${mark(p, 36)}<div><b>${esc(p.name)}</b><small>${esc(p.line)}</small></div>${chip(st, statusText(p))}</div>${main}${go}</article>`
  }
  let opener = null
  function openGroup(gid, from, quiet) {
    const g = GROUPS.find((x) => x.id === gid), pn = document.getElementById('panel'), ps = of(g)
    pn.dataset.g = gid
    pn.innerHTML = `<div class="ph"><span class="ib">${I(g.icon)}</span><div><h2 id="ph">${g.name}</h2><small>${esc(g.line)} · ${esc(pt(DOC.generatedAt))}</small></div>
      <button class="btn icon close" type="button" aria-label="Close ${g.name}" data-close>${I('x')}</button></div>
      <div class="cards" style="--cols:${Math.min(ps.length, ps.length === 4 ? 2 : 3)}">${ps.map(card).join('')}</div>`
    pn.classList.add('open')
    mount(pn); roll(pn)
    if (quiet) return
    const t = from || shelf().querySelector(`.tile[data-g="${gid}"]`)
    if (t && !RM() && !window.GL_STAGE?.flow) {
      const s = window.GL_STAGE?.s || 1, a = t.getBoundingClientRect(), b = shelf().getBoundingClientRect()
      pn.animate([{ clipPath: `inset(${(a.top - b.top) / s}px ${(b.right - a.right) / s}px ${(b.bottom - a.bottom) / s}px ${(a.left - b.left) / s}px round 18px)`, opacity: 0.6 }, { clipPath: 'inset(0 0 0 0 round 18px)', opacity: 1 }], { duration: 320, easing: 'cubic-bezier(.2,.7,.2,1)' })
    }
    opener = t?.querySelector('[data-open]') || null
    pn.querySelector('[data-close]').focus()
  }
  function closeGroup() {
    const pn = document.getElementById('panel')
    if (!pn?.classList.contains('open')) return
    pn.classList.remove('open'); pn.innerHTML = ''; opener?.focus()
  }

  /* ---------------------------------------------------------------- header, drawer, footer */
  const X_URL = 'https://x.com/Gully_Labs', APP_URL = 'https://app.gullylabs.xyz/'
  const xBtn = () => `<img class="on-dark" src="${M}x-black.png" alt="" width="16" height="16"><img class="on-light" src="${M}x-white.png" alt="" width="16" height="16">`
  // The Company menu (owner 2026-12-20, "nothing buried"): server/data/home-menu.json, resolved on the server against the
  // registry and the footer catalog (server/home-menu.mjs) and inlined as #labs-menu. A row whose host the registry still
  // calls planned (Teams, Verify) is a "Soon" row with no link, never a link that fails; it turns into a link by itself.
  let MENU = []
  try { MENU = JSON.parse(document.getElementById('labs-menu')?.textContent || '[]') } catch {}
  const coRow = (r) => {
    const inner = `<span class="ib">${I(r.icon, 's16')}</span><span class="tx">${esc(r.label)}<small>${esc(r.line)}</small></span>${r.status === 'soon' ? chip('soon', 'Soon') : ''}`
    return r.href ? `<a href="${esc(r.href)}"${r.ext ? ' target="_blank" rel="noopener"' : ''} data-reach="${esc(r.id)}">${inner}</a>` : `<span class="mi soon" role="note" aria-label="${esc(`${r.label}: soon. ${r.line}`)}" data-reach="${esc(r.id)}" data-tip="${esc(`${r.label} opens soon`)}">${inner}</span>`
  }
  const coMenu = (h = 'h4') => MENU.map((g) => `<div class="grp"><${h}>${I(g.icon, 's16')}${esc(g.title)}</${h}>${g.rows.map(coRow).join('')}</div>`).join('')
  const statLinks = [['volume', 'chart-line', 'Volume', 'Swaps and payments, 24 h, 7 d or 30 d'], ['locked', 'lock', 'Value locked', 'Pools on mainnets'], ['fees', 'scale', 'Fees', 'What the products earn, 30 d'], ['stack', 'activity', 'How it fits, live', 'The stack and the newest swap on chain']]
  const stSub = () => statLinks.map(([k, ic, t, s]) => `<button class="mi" type="button" data-goto="${k}"><span class="ib">${I(ic, 's16')}</span><span>${t}<small>${s}</small></span></button>`).join('')
  // One row per product: its mark, name, one line, and a short status chip unless it is live. A product whose site
  // answers is a link (new tab); one that has no site yet is a button that opens its card here. Never href="#".
  const menuRow = (p, part) => {
    const st = statusOf(p)
    const inner = `${mark(p, part ? 16 : 24)}<span class="tx">${esc(p.name)}<small>${esc(st === 'renaming' && p.was ? `Was ${p.was} · ${p.line}` : p.line)}</small></span>${st !== 'live' ? chip(st, WORD[st]) : ''}`
    const tip = `data-tip="${esc(`${p.name} · ${statusText(p)}`)}"`
    return p.link ? `<a class="${part ? 'part' : ''}" href="${esc(p.href)}" target="_blank" rel="noopener" ${tip}>${inner}</a>` : `<button class="mi${part ? ' part' : ''}" type="button" data-pick="${p.id}" ${tip}>${inner}</button>`
  }
  const prodMenu = (h = 'h4') => [...GROUPS, { id: 'more', name: 'More from Gully Labs', icon: 'boxes' }].map((g) => {
    const ps = DOC.products.filter((p) => p.group === g.id && !p.part)
    return ps.length ? `<div class="grp"><${h}>${I(g.icon, 's16')}${g.name}</${h}>${ps.map((p) => menuRow(p) + DOC.products.filter((x) => x.part === p.id).map((x) => menuRow(x, true)).join('')).join('')}</div>` : ''
  }).join('')
  /** A Stats row: bring the figure into view (the stacked layout scrolls), give it the focus and ring it. */
  function goto(k) {
    const t = document.getElementById(k)
    if (!t) return
    closeGroup()
    if (window.GL_STAGE?.flow) t.scrollIntoView({ block: 'center', behavior: RM() ? 'auto' : 'smooth' })
    t.focus({ preventScroll: true })
    t.classList.remove('flash'); void t.offsetWidth; t.classList.add('flash')
    clearTimeout(t._fl); t._fl = setTimeout(() => t.classList.remove('flash'), 2400)
  }
  function shell() {
    document.querySelector('[data-top]').innerHTML = `<div class="wrap">
      <a class="brand" href="/" aria-label="Gully Labs home"><img class="on-dark" src="${M}labs-logotype-reversed.svg" alt="Gully Labs" width="132" height="24"><img class="on-light" src="${M}labs-logotype-color.svg" alt="Gully Labs" width="132" height="24"></a>
      <ul class="nav">
        <li><button type="button" aria-expanded="false" aria-controls="m1" data-menu="m1">${I('layout-grid', 's16')}Products${I('chevron-down', 's16 chev')}</button><div class="menu wide" id="m1" role="group" aria-label="Products"><div class="cols">${prodMenu()}</div></div></li>
        <li><button type="button" aria-expanded="false" aria-controls="m2" data-menu="m2">${I('chart-line', 's16')}Stats${I('chevron-down', 's16 chev')}</button><div class="menu" id="m2" role="group" aria-label="Stats">${stSub()}</div></li>
        <li class="co"><button type="button" aria-expanded="false" aria-controls="m3" data-menu="m3">${I('briefcase', 's16')}Company${I('chevron-down', 's16 chev')}</button><div class="menu wide" id="m3" role="group" aria-label="Company"><div class="cols">${coMenu()}</div></div></li>
      </ul>
      <div class="acts">
        <button class="btn icon" type="button" data-theme-toggle aria-label="Theme">${I('moon')}</button>
        <a class="btn hide-s" href="${APP_URL}" target="_blank" rel="noopener">${I('arrow-up-right', 's16')}Open app</a>
        <a class="btn solid" href="${X_URL}" target="_blank" rel="noopener" aria-label="Follow Gully Labs on X">${xBtn()}Follow<span class="lg">on X</span></a>
        <button class="btn icon burger" type="button" aria-expanded="false" aria-controls="drawer" aria-label="Menu" data-burger>${I('menu')}</button>
      </div></div>`
    const dr = document.querySelector('[data-drawer]')
    dr.innerHTML = `${prodMenu('h3')}<div class="grp"><h3>${I('chart-line', 's16')}Stats</h3>${stSub()}</div>${coMenu('h3')}
      <div class="cta"><a class="btn solid" href="${X_URL}" target="_blank" rel="noopener">${xBtn()}Follow @Gully_Labs on X</a><a class="btn" href="${APP_URL}" target="_blank" rel="noopener">${I('arrow-up-right', 's16')}Open app</a></div>`
    document.querySelector('[data-foot]').innerHTML = `<div class="wrap"><img class="on-dark" src="${M}labs-mark-reversed.svg" alt="" width="20" height="20"><img class="on-light" src="${M}labs-mark-color.svg" alt="" width="20" height="20"><span>© 2026 Gully Labs</span>
      <a href="mailto:team@gullylabs.xyz">${I('mail', 's16')}team@gullylabs.xyz</a><a href="https://status.gullylabs.xyz/" target="_blank" rel="noopener">${I('activity', 's16')}Status</a><a href="https://docs.gullylabs.xyz/" target="_blank" rel="noopener">${I('book-open', 's16')}Docs</a>
      <a href="mailto:team@gullylabs.xyz?subject=Problem%20on%20gullylabs.xyz">${I('message-circle', 's16')}Report a problem</a>
      <a href="/projects">${I('layout-grid', 's16')}All projects</a>
      <nav aria-label="Legal"><a href="/terms">${I('file-text', 's16')}Terms</a><a href="/privacy">${I('lock', 's16')}Privacy</a><a href="/legal">${I('scale', 's16')}Legal</a></nav></div>`
    // Header menus, one model for mouse, touch and keyboard (owner report 2026-12-18: hover opened a menu and the click
    // that followed closed it). A click, tap, Enter or Space opens a menu and pins it: it stays until Escape, a click
    // outside, a choice, or another menu opens. The mouse resting on a button opens it unpinned (it closes when the
    // mouse leaves, or it takes over from a pinned menu); a click on a menu the mouse opened pins it, never closes it.
    // Only a click on a menu that a click or key opened closes it.
    const menus = [...document.querySelectorAll('[data-menu]')].map((b) => ({ b, m: document.getElementById(b.dataset.menu), li: b.parentElement }))
    const rows = (x) => [...x.m.querySelectorAll('a,button')]
    let cur = null, pinned = false, hov = false, hideT = 0
    const shut = (x) => { x.b.setAttribute('aria-expanded', 'false'); x.m.classList.remove('open'); if (cur === x) { cur = null; pinned = false; hov = false } }
    const closeAll = (refocus) => { clearTimeout(hideT); const x = cur; if (!x) return; const had = x.li.contains(document.activeElement); shut(x); if (refocus && had) x.b.focus() }
    function show(x, pin, focus, byHover = false) {
      clearTimeout(hideT)
      if (cur && cur !== x) shut(cur)
      cur = x; pinned = pin; hov = byHover
      x.b.setAttribute('aria-expanded', 'true'); x.m.classList.add('open')
      // never past the right edge of the window (the stage is scaled: window px back to design px)
      x.m.style.marginLeft = ''
      const over = x.m.getBoundingClientRect().right - (document.documentElement.clientWidth - 8)
      if (over > 0) x.m.style.marginLeft = `${-Math.ceil(over / (window.GL_STAGE?.s || 1))}px`
      x.m.scrollTop = 0
      if (focus) rows(x).at(focus === 'last' ? -1 : 0)?.focus()
    }
    const mouse = (e) => e.pointerType === 'mouse' && matchMedia('(hover:hover)').matches
    menus.forEach((x, i) => {
      x.b.addEventListener('click', () => (cur === x && pinned && !hov ? closeAll() : show(x, true)))
      x.li.addEventListener('pointerenter', (e) => { if (!mouse(e)) return; clearTimeout(hideT); if (cur !== x) show(x, cur ? pinned : false, null, true) })
      x.li.addEventListener('pointerleave', (e) => { if (mouse(e) && cur === x && !pinned) hideT = setTimeout(() => cur === x && !pinned && shut(x), 200) })
      x.li.addEventListener('focusout', (e) => { if (cur === x && e.relatedTarget && !x.li.contains(e.relatedTarget)) shut(x) })
      x.li.addEventListener('keydown', (e) => {
        const r = rows(x), at = r.indexOf(document.activeElement), onBtn = document.activeElement === x.b
        const side = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
        if (side) { const n = menus[(i + side + menus.length) % menus.length]; e.preventDefault(); if (cur) show(n, true, onBtn ? null : 'first'); if (onBtn || !cur) n.b.focus() }
        else if (e.key === 'ArrowDown') { e.preventDefault(); if (cur !== x) show(x, true); else { pinned = true; hov = false } r[onBtn ? 0 : (at + 1) % r.length]?.focus() }
        else if (e.key === 'ArrowUp') { e.preventDefault(); if (cur !== x) show(x, true); else { pinned = true; hov = false } r[onBtn ? r.length - 1 : (at - 1 + r.length) % r.length]?.focus() }
        else if (e.key === 'Home' && at >= 0) { e.preventDefault(); r[0].focus() }
        else if (e.key === 'End' && at >= 0) { e.preventDefault(); r.at(-1).focus() }
      })
    })
    // The phone drawer: Menu opens it, a choice or Escape closes it, the page behind does not scroll.
    const bg = document.querySelector('[data-burger]')
    const drawer = (on) => { bg.setAttribute('aria-expanded', String(on)); dr.classList.toggle('open', on); document.documentElement.classList.toggle('drawer-open', on); bg.innerHTML = I(on ? 'x' : 'menu'); if (on) dr.scrollTop = 0 }
    const drawerOpen = () => bg.getAttribute('aria-expanded') === 'true'
    bg.addEventListener('click', () => drawer(!drawerOpen()))
    addEventListener('gl-stage', () => { if (drawerOpen() && (!window.GL_STAGE?.flow || getComputedStyle(bg).display === 'none')) drawer(false) })
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return
      closeAll(true)
      if (drawerOpen()) { drawer(false); bg.focus() }
    })
    document.addEventListener('click', (e) => {
      const row = e.target.closest('.menu a,.menu button,.drawer a,.drawer button')
      if (row || !e.target.closest('.nav>li')) closeAll(!!row)
      if (row && drawerOpen()) drawer(false)
      const gt = e.target.closest('[data-goto]')
      if (gt) goto(gt.dataset.goto)
    })
    const root = document.documentElement, order = ['dark', 'light', 'system']
    const name = (t) => t[0].toUpperCase() + t.slice(1)
    const apply = (t) => { root.dataset.theme = t; const b = document.querySelector('[data-theme-toggle]'); const n = order[(order.indexOf(t) + 1) % 3]; b.innerHTML = I(t === 'light' ? 'sun' : t === 'system' ? 'gauge' : 'moon'); b.setAttribute('aria-label', `Theme: ${name(t)}. Switch to ${name(n)}`); b.dataset.tip = `Theme: ${name(t)}` }
    apply(order.includes(root.dataset.theme) ? root.dataset.theme : 'dark')
    document.querySelector('[data-theme-toggle]').addEventListener('click', () => { const n = order[(order.indexOf(root.dataset.theme) + 1) % 3]; try { localStorage.setItem('gl-theme', n) } catch {} apply(n) })
  }

  /* ---------------------------------------------------------------- intro: totals, the connection map, live events */
  const FRESH_MS = 10 * 60_000
  let seen = null // newest event time already shown
  let vwin = '24h' // the volume window the first total shows (24 h / 7 d / 30 d)
  const VWIN = { '24h': '24 h', '7d': '7 d', '30d': '30 d' }
  const sum0 = (a) => a.reduce((x, y) => x + (Number(y) || 0), 0)
  const named = (ids) => ids.map((x) => P(x)?.name).filter(Boolean).join(', ')
  function totals(first) {
    const d = DOC
    const T = (label, win) => d.totals.find((t) => t.label === label && t.window === win)
    const set = (id, t, spk, label) => {
      const el = document.getElementById(id)
      if (!el) return
      if (label) el.setAttribute('label', label)
      if (t?.usd != null) { el.removeAttribute('unavailable'); if (first && !RM()) el.value = 0; requestAnimationFrame(() => { el.value = t.usd; el.spark = spk?.length > 2 ? spk : [] }) } else { el.value = null; el.setAttribute('unavailable', '') }
      const unpriced = sum0((t?.parts ?? []).map((x) => x.unpriced))
      el.dataset.tip = t?.parts?.length ? `${t.parts.map((x) => `${P(x.id)?.name} ${usd(x.usd)}`).join(' + ')} = ${usd(t.usd)}${unpriced ? ` · +${unpriced} unpriced token${unpriced === 1 ? '' : 's'} not valued` : ''}` : 'Not read yet'
    }
    const rh = P('routerhouse')
    const vt = T('Volume', VWIN[vwin])
    set('volume', vt, vwin === '24h' ? (rh?.ranges?.['24h']?.points ?? []).map((x) => x.v) : vwin === '7d' ? (rh?.ranges?.['7d']?.points ?? []).map((x) => x.v) : (rh?.series ?? []).map((x) => x.v), 'Volume')
    set('locked', T('Value locked', 'now'))
    set('fees', T('Fees', '30 d'))
    document.querySelectorAll('[data-vwin]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.vwin === vwin)))
    // products live: the registry status of every product on the page (never a feed guess)
    const live = document.getElementById('live'), home = d.products.filter((p) => p.home)
    if (live) { const n = home.filter((p) => p.status === 'live').length; live.setAttribute('label', `Products live, of ${home.length}`); live.value = n; live.dataset.tip = `Live: ${named(home.filter((p) => p.status === 'live').map((p) => p.id))}. Not yet: ${named(home.filter((p) => p.status !== 'live').map((p) => p.id))}` }
  }

  /* The connection map (owner 2026-12-20, hybrid A+B: A's map on B's shelf). Three layers, as the stack runs: the products on
     top; the shared services every product uses (Oriden sign-in, Tendra payments, RouterHouse swaps, Cairn prices); Railhaus
     RPC under everything, on the mainnets it serves. Each service is a button that opens its group; status dots are the
     registry status (or the feed's, when the feed fails). Lines flow while motion is allowed; a fresh swap runs down the map. */
  const APPS = ['gullycore', 'peddleswap', 'peddles', 'kre8', 'swoop', 'zayden', 'holdermaps', 'gullysecurity', 'icekut']
  const SERVICES = [['oriden', 'Sign-in'], ['gullypay', 'Payments'], ['routerhouse', 'Swaps'], ['cairn', 'Prices']]
  const MAP_CHAINS = [8453, 56, 4663, 99901]
  const MY = { app: 18, bus1: 44, svc: 66, bus2: 104, rail: 124 } // centre lines in px; the map is 144 px high
  const dotCls = (p) => { const s = statusOf(p); return s === 'error' || s === 'stale' ? 'held' : s }
  function stackMap() {
    const box = document.querySelector('[data-map]')
    if (!box) return
    const apps = APPS.map(P).filter((p) => p && p.home)
    const svcs = SERVICES.map(([id, role]) => [P(id), role]).filter(([p]) => p)
    const ax = (i) => ((i + 0.5) / apps.length) * 100, sx = (i) => ((i + 0.5) / svcs.length) * 100
    const ln = (x1, y1, x2, y2, c = '') => `<line class="${c}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" vector-effect="non-scaling-stroke"/>`
    const lines = [
      ...apps.map((_, i) => ln(ax(i), MY.app + 14, ax(i), MY.bus1, 'stub')),
      ln(ax(0), MY.bus1, ax(apps.length - 1), MY.bus1, 'bus flow'),
      ...svcs.map((_, i) => ln(sx(i), MY.bus1, sx(i), MY.svc - 16, 'flow')),
      ...svcs.map((_, i) => ln(sx(i), MY.svc + 30, sx(i), MY.rail - 12, 'flow down')),
    ].join('')
    const rh = P('gullyrpc'), mo = P('morion')
    box.innerHTML = `<svg class="wires" viewBox="0 0 100 144" preserveAspectRatio="none" aria-hidden="true">${lines}</svg>
      <div class="arow" role="img" aria-label="Products on top: ${esc(apps.map((p) => `${p.name} (${statusText(p)})`).join(', '))}">${apps.map((p, i) => `<span class="an" style="left:${ax(i)}%;--i:${i}" data-tip="${esc(p.name)} · ${esc(statusText(p))}">${mark(p, 20)}<i class="dot ${dotCls(p)}"></i></span>`).join('')}</div>
      ${svcs.map(([p, role], i) => `<button class="sn" type="button" data-pick="${p.id}" style="left:${sx(i)}%;--i:${i}" data-node="${p.id}" aria-label="${esc(p.name)}: ${esc(role)}, ${esc(statusText(p))}" data-tip="${esc(p.name)} · ${esc(role)} for every product · ${esc(statusText(p))}"><span class="m">${mark(p, 24)}<i class="dot ${dotCls(p)}"></i></span><span class="r">${esc(role)}</span></button>`).join('')}
      ${rh ? `<button class="rail" type="button" data-pick="${rh.id}" data-node="${rh.id}" aria-label="${esc(rh.name)}: RPC under every product, ${esc(statusText(rh))}" data-tip="${esc(rh.name)} · RPC under every product · ${esc(statusText(rh))}"><span class="m">${mark(rh, 20)}<i class="dot ${dotCls(rh)}"></i></span><b>${esc(rh.name)}</b><span class="r">RPC under every product</span><span class="chs">${MAP_CHAINS.map((id) => chainImg(id, 16)).join('')}${mo ? `<span class="soon" data-tip="${esc(mo.name)} · ${esc(statusText(mo))}, mainnet not live">${mark(mo, 16, mo.name)}</span>` : ''}</span></button>` : ''}`
  }
  /** A fresh event runs down the map: from its product, along the bus, through its service, into Railhaus. */
  function pulse(e) {
    const box = document.querySelector('[data-map]')
    if (!box || RM()) return
    const node = box.querySelector(`[data-node="${e.product}"]`) || box.querySelector('[data-node="routerhouse"]')
    const rail = box.querySelector('.rail')
    if (!node || !rail) return
    const b = box.getBoundingClientRect(), s = window.GL_STAGE?.s || 1
    const c = (el) => { const r = el.getBoundingClientRect(); return [(r.left + r.width / 2 - b.left) / s, (r.top + r.height / 2 - b.top) / s] }
    const [nx, ny] = c(node), [, ry] = c(rail)
    const dot = document.createElement('i'); dot.className = 'pk'; box.append(dot)
    dot.animate([{ transform: `translate(${nx}px,${MY.bus1}px)`, opacity: 0 }, { transform: `translate(${nx}px,${ny}px)`, opacity: 1, offset: 0.4 }, { transform: `translate(${nx}px,${ry}px)`, opacity: 1, offset: 0.85 }, { transform: `translate(${nx}px,${ry}px)`, opacity: 0 }], { duration: 1600, easing: 'cubic-bezier(.2,.7,.2,1)' }).onfinish = () => dot.remove()
    node.classList.remove('hit'); void node.offsetWidth; node.classList.add('hit')
  }

  function intro(first) {
    const d = DOC
    totals(first)
    document.querySelector('[data-eyebrow]').innerHTML = `${chip('live')}<span>${esc(pt(d.generatedAt))}</span>`
    stackMap()
    const ev = d.events ?? []
    const newest = ev[0] ? Date.parse(ev[0].at) : 0
    const fresh = (e) => seen !== null && Date.parse(e.at) > seen && Date.now() - Date.parse(e.at) <= FRESH_MS
    const head = (e) => { const p = P(e.product); return e.kind === 'swap' ? `Swap ${e.usd !== null ? usd(e.usd) : 'unpriced'}` : e.kind === 'trade' ? `Trade on ${esc(p?.name)} ${e.usd !== null ? usd(e.usd) : 'unpriced'}` : e.kind === 'account' ? 'New account' : e.kind === 'offer' ? `Offer completed${e.usd ? ` ${usd(e.usd)}` : ''}` : esc(e.kind) }
    // the toast lives inside the map card (never a floating stack over the content): the newest real event, sliding in when it is new
    const t = document.querySelector('[data-toast]'), e0 = ev[0]
    if (t) t.innerHTML = e0 ? `<div class="ev ${fresh(e0) ? 'new' : Date.now() - Date.parse(e0.at) > 6 * 3600_000 ? 'old' : ''}">${P(e0.product) ? mark(e0.product, 24) : ''}<div><b>${head(e0)}</b><small>${esc(e0.text)} · ${ago(e0.at)}</small></div>${chainImg(e0.chainId)}</div>`
      : `<div class="ev"><span class="ib">${I('activity', 's16')}</span><div><b>Nothing on chain in the last read</b><small>Each swap shows here as it lands</small></div></div>`
    for (const e of ev.filter(fresh)) { pulse(e); const tl = shelf().querySelector(`.tile[data-g="${P(e.product)?.group}"]`); if (tl) { tl.classList.remove('hit'); void tl.offsetWidth; tl.classList.add('hit') } }
    seen = Math.max(seen ?? 0, newest)
  }

  /* ---------------------------------------------------------------- events, tips, refresh */
  function tips() {
    const tip = document.createElement('div'); tip.className = 'tip'; tip.setAttribute('aria-hidden', 'true'); document.body.append(tip)
    document.addEventListener('pointermove', (e) => {
      const r = e.target.closest?.('[data-tip]')
      if (!r || !r.dataset.tip || e.target.closest('[data-chart]')) { tip.style.opacity = 0; return }
      tip.textContent = r.dataset.tip; tip.style.opacity = 1
      tip.style.left = Math.max(8, Math.min(innerWidth - tip.offsetWidth - 8, e.clientX + 12)) + 'px'
      tip.style.top = Math.max(8, e.clientY - tip.offsetHeight - 12) + 'px'
    })
  }
  document.addEventListener('click', (e) => {
    const vw = e.target.closest('[data-vwin]')
    if (vw) { vwin = vw.dataset.vwin; totals(false); return }
    const tb = e.target.closest('.tab[data-pick]')
    if (tb) { sel[tb.dataset.g] = tb.dataset.pick; retile(tb.dataset.g).querySelector(`#t-${tb.dataset.pick}`)?.focus(); return }
    const pk = e.target.closest('[data-pick]:not(.tab)')
    if (pk) { e.preventDefault(); const p = P(pk.dataset.pick); const g = p?.part ? P(p.part)?.group : p?.group; if (g && GROUPS.some((x) => x.id === g)) openGroup(g) }
    const rb = e.target.closest('[data-range]')
    if (rb && !rb.disabled) {
      rng[rb.dataset.p] = rb.dataset.range
      const p = P(rb.dataset.p), pn = rb.closest('.panel')
      if (pn) openGroup(pn.dataset.g, null, true)
      retile(p.group)
      return
    }
    const op = e.target.closest('[data-open]')
    if (op) return openGroup(op.dataset.open, op.closest('.tile'))
    if (e.target.closest('[data-close]')) closeGroup()
  })
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeGroup()
    const tb = e.target.closest?.('.tab')
    if (tb && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
      const all = [...tb.parentElement.querySelectorAll('.tab')], i = all.indexOf(tb)
      const n = all[(i + (e.key === 'ArrowRight' ? 1 : all.length - 1)) % all.length]
      sel[n.dataset.g] = n.dataset.pick; retile(n.dataset.g).querySelector(`#t-${n.dataset.pick}`)?.focus()
    }
  })
  async function refresh() {
    try {
      const r = await fetch('/api/labs/stats', { cache: 'no-store' })
      if (!r.ok) return
      DOC = await r.json()
      intro(false)
      if (!document.getElementById('panel')?.classList.contains('open') && !shelf().contains(document.activeElement)) tiles()
      else GROUPS.forEach((g) => { if (!shelf().querySelector(`.tile[data-g="${g.id}"]`)?.contains(document.activeElement)) retile(g.id) })
    } catch {}
  }
  async function start() {
    if (!DOC) { try { DOC = await (await fetch('/api/labs/stats')).json() } catch { return } }
    shell(); tiles(); tips()
    await customElements.whenDefined('gl-stat').catch(() => {})
    intro(true)
    const show = () => document.documentElement.classList.add('ready')
    Promise.race([document.fonts?.ready ?? Promise.resolve(), new Promise((r) => setTimeout(r, 1000))]).then(() => { show(); redrawAll() }, show)
    setInterval(() => { if (!document.hidden) refresh() }, 60_000)
  }
  start()
})()

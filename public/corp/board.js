// gullylabs.xyz home: the Board (owner pick 2026-12-18). Data: the server inlines GET /api/labs/stats as
// <script type="application/json" id="labs-boot">, and this script reads the same endpoint every 60 s. The product list,
// names, lines, links and marks all come from that document (server/data/labs-products.json, checked against the Gully
// registry). Nothing here invents a figure: held, stale, error, soon and launching are words, never 0.
;(() => {
  const boot = document.getElementById('labs-boot')
  let DOC = null
  try { DOC = JSON.parse(boot?.textContent || 'null') } catch {}
  const D = () => DOC
  const I = (n, c = '') => `<svg class="ico ${c}" viewBox="0 0 24 24" aria-hidden="true">${window.ICONS[n] || ''}</svg>`
  const M = '/corp/marks/'
  const CHAIN = { 56: 'chain-bnb-chain.svg', 4663: 'chain-robinhood.png', 8453: 'chain-base.svg', 99901: 'chain-elysium.svg', 6714: 'chain-anubis.png' }
  const CNAME = { 56: 'BNB Chain', 4663: 'Robinhood Chain', 8453: 'Base', 99901: 'Kinetiq Elysium', 6714: 'Anubis' }
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
  const P = (id) => D().products.find((p) => p.id === id)
  const F = (id, key) => P(id)?.figures.find((f) => f.key === key)
  /** A product's official mark: the on-dark and on-light files when they differ, one file when they do not. */
  function mark(p, size = 24, alt = '') {
    if (typeof p === 'string') p = P(p)
    if (!p) return ''
    const a = `alt="${esc(alt)}" width="${size}" height="${size}" decoding="async"`
    return p.mark.dark === p.mark.light
      ? `<img class="mk" src="${M}${p.mark.dark}" ${a}>`
      : `<img class="mk on-dark" src="${M}${p.mark.dark}" ${a}><img class="mk on-light" src="${M}${p.mark.light}" ${a}>`
  }
  const chainMark = (id) => (CHAIN[id] ? `<img src="${M}${CHAIN[id]}" alt="${CNAME[id]}" title="${CNAME[id]}" width="16" height="16" loading="lazy">` : '')
  const usd = (v) => (v === null || v === undefined ? '' : v >= 1e6 ? `$${(v / 1e6).toFixed(2)}M` : v >= 1e4 ? `$${(v / 1e3).toFixed(1)}K` : `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)
  const count = (v) => (v >= 1e6 ? `${(v / 1e6).toFixed(2)}M` : v >= 1e5 ? `${(v / 1e3).toFixed(0)}K` : Math.round(v).toLocaleString('en-US'))
  const fmt = (f) => (f.unit === 'usd' ? usd(f.value) : f.unit === 'pct' ? `${f.value.toFixed(1)}%` : f.unit === 'rate' ? `${f.value.toFixed(1)}/s` : count(f.value))
  const pt = (iso) => new Date(iso).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' PT'
  const ago = (iso) => { const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000); return s < 90 ? 'just now' : s < 5400 ? `${Math.round(s / 60)} min ago` : s < 172800 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} d ago` }
  const WORD = { ok: 'Live', live: 'Live', nofigures: 'Live', stale: 'Stale', error: 'Not answering', soon: 'Soon', launching: 'Launching', renaming: 'Renaming', held: 'Held · reconciling', paused: 'Paused' }
  /** The name as the registry has it: during a rename "Old → New" (owner 2026-12-18), then the new name. */
  const nm = (p) => (p.was ? `${p.was} → ${p.name}` : p.name)
  /** One honest status per product: paused (live feed) over launching / renaming / soon over live. */
  const statusOf = (p) => (p.paused ? 'paused' : p.status === 'live' ? 'live' : p.status)
  const chip = (st, txt) => `<span class="chip ${st}"><i></i>${txt || WORD[st] || st}</span>`
  const stateOf = (p) => (p.state === 'error' || p.state === 'stale' ? p.state : p.status === 'launching' || p.status === 'renaming' ? p.status : p.state === 'ok' && p.paused ? 'paused' : p.state)
  const href = (p) => (p.link ? ` href="${p.href}" target="_blank" rel="noopener"` : '')

  function figure(f, opts = {}) {
    if (!f) return ''
    if (f.state === 'ok') return `<div class="fig"><div class="l">${opts.icon ? I(opts.icon, 's16') : ''}${esc(opts.label || f.label)}</div><div class="v num" data-count="${f.value}" data-unit="${f.unit}">${fmt(f)}</div><div class="w">${esc(f.window)}</div></div>`
    const tag = f.state === 'soon' ? chip('soon', 'Soon') : chip('held', 'Held · reconciling')
    return `<div class="fig ${f.state}" title="${esc(f.check)}"><div class="l">${opts.icon ? I(opts.icon, 's16') : ''}${esc(opts.label || f.label)}</div><div class="v dash" aria-label="${f.state === 'soon' ? 'not published yet' : 'held until it reconciles'}">—</div><div class="w">${tag}</div></div>`
  }
  function line(series, { c = 'var(--s1)', h = 48, label = '' } = {}) {
    const v = (series || []).map((p) => p.v)
    if (v.length < 2) return ''
    const w = 240, max = Math.max(...v, 1e-9), min = Math.min(...v, 0)
    const xy = v.map((y, i) => [(i / (v.length - 1)) * w, h - 4 - ((y - min) / (max - min || 1)) * (h - 8)])
    const d = xy.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('')
    const last = xy[xy.length - 1]
    return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" style="--c:${c}" role="img" aria-label="${esc(label)}"><path class="area" d="${d}L${w} ${h}L0 ${h}Z"/><path class="ln draw" d="${d}" style="--len:600"/><circle class="dot live" cx="${last[0]}" cy="${last[1]}" r="3"/></svg>`
  }
  /** A series with fewer than 3 non-zero points is not drawn as a chart: one honest line says what there is. */
  function sparse(series, what = 'day') {
    const s = series || []
    const n = s.filter((p) => p.v > 0).length
    if (s.length && n >= 3) return null
    const word = what === 'hour' ? 'hour' : 'day'
    // No point at all: no chart and no note (the figures above say what happened; a rolling 24 h figure can hold an
    // event from before the first full hour, so "no activity" would contradict it). One or two points: an honest line.
    if (n === 0) return ''
    return `<div class="sparse">${I('activity', 's16')}<span>${n} active ${word}${n === 1 ? '' : 's'} in ${s.length}</span><span class="pips">${s.map((p) => `<i class="${p.v > 0 ? 'on' : ''}"></i>`).join('')}</span></div>`
  }
  function bars(series, { c = 'var(--s1)', h = 56, label = '', unit = 'usd', per = 'day' } = {}) {
    const s = series || []
    if (!s.length) return ''
    const sp = sparse(s, per)
    if (sp !== null) return sp
    const w = 240, gap = 2, bw = Math.max(1, (w - gap * (s.length - 1)) / s.length), max = Math.max(...s.map((p) => p.v), 1e-9)
    return `<svg class="spark bars" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" style="--c:${c};height:${h}px" role="img" aria-label="${esc(label)}">${s.map((p, i) => {
      const bh = p.v > 0 ? Math.max(2, (p.v / max) * (h - 4)) : 2
      const t = /T/.test(p.t) ? pt(p.t) : p.t
      return `<rect class="${p.v > 0 ? '' : 'zero'}" x="${(i * (bw + gap)).toFixed(1)}" y="${(h - bh).toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="1" style="animation-delay:${i * 18}ms" data-tip="${esc(t)}: ${unit === 'usd' ? usd(p.v) : count(p.v)}"/>`
    }).join('')}</svg>`
  }

  /* ---------------------------------------------------------------- shell */
  const X_URL = 'https://x.com/Gully_Labs'
  const APP_URL = 'https://app.gullylabs.xyz/'
  const GROUPS = [['trade', 'Trade', 'arrow-left-right'], ['pay', 'Pay', 'credit-card'], ['identity', 'Identity', 'fingerprint-pattern'], ['ai', 'AI', 'sparkles'], ['chain', 'Chain', 'layers'], ['data', 'Data and security', 'shield-check'], ['creators', 'Creators', 'users']]
  const prodLink = (p) => `<a${href(p)}${p.link ? '' : ' class="nolink" aria-disabled="true"'}>${mark(p, 28)}<span>${esc(nm(p))}<small>${esc(p.line)}</small></span>${statusOf(p) !== 'live' ? `<span class="tag">${chip(statusOf(p))}</span>` : ''}</a>`
  const statLinks = [['#volume', 'chart-line', 'Volume', 'Swaps and payments'], ['#locked', 'lock', 'Value locked', 'Pools on mainnets'], ['#fees', 'scale', 'Fees', 'What the products earn'], ['#activity', 'activity', 'Live activity', 'Swaps as they land on chain']]
  const coLinks = [['#about', 'briefcase', 'About Gully Labs', 'Who we are'], ['mailto:team@gullylabs.xyz', 'mail', 'Contact', 'team@gullylabs.xyz'], ['https://status.gullylabs.xyz/', 'activity', 'Status', 'Every service, live'], ['https://docs.gullylabs.xyz/', 'book-open', 'Docs', 'Build with our APIs']]
  const sub = (rows) => rows.map(([h, ic, t, s]) => `<a href="${h}"${/^http/.test(h) ? ' target="_blank" rel="noopener"' : ''}><span class="ib">${I(ic, 's16')}</span><span>${t}<small>${s}</small></span></a>`).join('')
  const grouped = () => GROUPS.map(([g, name, ic]) => { const ps = D().products.filter((p) => p.group === g); return ps.length ? `<h4>${name}</h4>${ps.map(prodLink).join('')}` : '' }).join('')
  // On the page ground: white X on dark, black X on light (X brand rules: black or white only).
  const xInk = () => `<img class="on-dark" data-src="${M}x-white.png" alt="" width="16" height="16"><img class="on-light" data-src="${M}x-black.png" alt="" width="16" height="16">`
  // On the solid button: black X on the white button (dark theme), white X on the navy button (light theme).
  const xImgs = (size = 16) => `<img class="xm on-dark" data-src="${M}x-black.png" alt="" width="${size}" height="${size}"><img class="xm on-light" data-src="${M}x-white.png" alt="" width="${size}" height="${size}">`

  function shell() {
    document.querySelector('[data-top]').innerHTML = `<div class="wrap">
      <a class="brand" href="/" aria-label="Gully Labs home"><img class="on-dark" src="${M}labs-logotype-reversed.svg" alt="Gully Labs" width="132" height="24"><img class="on-light" src="${M}labs-logotype-color.svg" alt="Gully Labs" width="132" height="24"></a>
      <ul class="nav" role="list">
        <li><button aria-expanded="false" aria-haspopup="true" data-menu="m1">${I('layout-grid', 's16')}Products${I('chevron-down', 's16 chev')}</button><div class="menu wide" id="m1">${grouped()}</div></li>
        <li><button aria-expanded="false" aria-haspopup="true" data-menu="m2">${I('chart-line', 's16')}Stats${I('chevron-down', 's16 chev')}</button><div class="menu" id="m2">${sub(statLinks)}</div></li>
        <li><button aria-expanded="false" aria-haspopup="true" data-menu="m3">${I('briefcase', 's16')}Company${I('chevron-down', 's16 chev')}</button><div class="menu" id="m3">${sub(coLinks)}</div></li>
      </ul>
      <div class="acts">
        <button class="btn icon" data-theme-toggle aria-label="Theme">${I('moon')}</button>
        <a class="btn hide-s" href="${APP_URL}" target="_blank" rel="noopener">${I('arrow-up-right', 's16')}Open app</a>
        <a class="btn solid" href="${X_URL}" target="_blank" rel="noopener">${xImgs()}Follow on X</a>
        <button class="btn icon burger" aria-expanded="false" aria-controls="drawer" aria-label="Menu" data-burger>${I('menu')}</button>
      </div></div>`
    const dr = document.querySelector('[data-drawer]')
    dr.innerHTML = `${grouped().replace(/<h4>/g, '<h3>').replace(/<\/h4>/g, '</h3>')}<h3>Stats</h3>${sub(statLinks)}<h3>Company</h3>${sub(coLinks)}
      <div class="cta"><a class="btn solid" href="${X_URL}" target="_blank" rel="noopener">${xImgs()}Follow @Gully_Labs on X</a><a class="btn" href="${APP_URL}" target="_blank" rel="noopener">${I('arrow-up-right', 's16')}Open app</a></div>`
    document.querySelector('[data-foot]').innerHTML = `<div class="wrap"><div class="prods">${D().products.map((p) => `<a${href(p)}>${mark(p, 16)}${esc(nm(p))}</a>`).join('')}</div>
      <img class="mark on-dark" src="${M}labs-mark-reversed.svg" alt="" width="24" height="24"><img class="mark on-light" src="${M}labs-mark-color.svg" alt="" width="24" height="24"><span>© 2026 Gully Labs</span>
      <a href="mailto:team@gullylabs.xyz">${I('mail', 's16')}team@gullylabs.xyz</a><a href="${X_URL}" target="_blank" rel="noopener">${xInk()}@Gully_Labs</a>
      <a href="https://status.gullylabs.xyz/" target="_blank" rel="noopener">${I('activity', 's16')}Status</a><a href="https://docs.gullylabs.xyz/" target="_blank" rel="noopener">${I('book-open', 's16')}Docs</a>
      <a href="mailto:team@gullylabs.xyz?subject=Problem%20on%20gullylabs.xyz">${I('message-circle', 's16')}Report a problem</a>
      <a class="sp" href="/terms">${I('file-text', 's16')}Terms</a><a href="/privacy">${I('lock', 's16')}Privacy</a></div>`
    document.querySelectorAll('[data-menu]').forEach((b) => {
      const m = document.getElementById(b.dataset.menu)
      const set = (on) => { b.setAttribute('aria-expanded', String(on)); m.classList.toggle('open', on) }
      b.addEventListener('click', (e) => { e.stopPropagation(); const on = b.getAttribute('aria-expanded') !== 'true'; closeAll(); set(on) })
      b.parentElement.addEventListener('mouseenter', () => matchMedia('(hover:hover)').matches && set(true))
      b.parentElement.addEventListener('mouseleave', () => matchMedia('(hover:hover)').matches && set(false))
    })
    const closeAll = () => document.querySelectorAll('[data-menu]').forEach((b) => (b.setAttribute('aria-expanded', 'false'), document.getElementById(b.dataset.menu).classList.remove('open')))
    document.addEventListener('click', closeAll)
    document.addEventListener('keydown', (e) => e.key === 'Escape' && closeAll())
    const bg = document.querySelector('[data-burger]')
    bg.addEventListener('click', () => { const on = bg.getAttribute('aria-expanded') !== 'true'; bg.setAttribute('aria-expanded', String(on)); dr.classList.toggle('open', on); bg.innerHTML = I(on ? 'x' : 'menu'); if (on) deferred() })
    // Theme: Dark -> Light -> System, remembered (gl-theme, shared with the rest of gullylabs.xyz). Dark is the default.
    const root = document.documentElement, order = ['dark', 'light', 'system']
    const name = (t) => t[0].toUpperCase() + t.slice(1)
    const apply = (t) => { root.dataset.theme = t; const b = document.querySelector('[data-theme-toggle]'); const n = order[(order.indexOf(t) + 1) % 3]; b.innerHTML = I(t === 'light' ? 'sun' : t === 'system' ? 'gauge' : 'moon'); b.setAttribute('aria-label', `Theme: ${name(t)}. Switch to ${name(n)}`); b.title = `Theme: ${name(t)}` }
    apply(order.includes(root.dataset.theme) ? root.dataset.theme : 'dark')
    document.querySelector('[data-theme-toggle]').addEventListener('click', () => { const n = order[(order.indexOf(root.dataset.theme) + 1) % 3]; try { localStorage.setItem('gl-theme', n) } catch {} apply(n); deferred() })
  }

  /* ---------------------------------------------------------------- the board */
  function render() {
    const d = D()
    const held = d.issues.filter((i) => i.kind === 'check').length
    document.querySelector('[data-eyebrow]').innerHTML = `${chip('ok', 'Live')}<span class="readat">${I('activity', 's16')}Read ${pt(d.generatedAt)} · refreshes every minute</span>`
    document.querySelector('[data-read]').innerHTML = `${I('shield-check', 's16')}Checked against chain${held ? ` · ${held} figure${held === 1 ? '' : 's'} held until they reconcile` : ''}`
    const ev = d.events.map((e) => `<span class="it">${mark(e.product, 16)}<b>${e.usd !== null ? usd(e.usd) : 'unpriced'}</b><span>${esc(e.text)}</span>${chainMark(e.chainId)}<span class="t">${ago(e.at)}</span></span>`).join('')
    document.querySelector('[data-tape]').innerHTML = ev ? ev + ev : `<span class="it">${I('activity', 's16')}No swaps in the last read</span>`

    const T = (label, win) => d.totals.find((t) => t.label === label && t.window === win)
    const cov = (t) => `<div class="covers">${t.covers.length ? 'From ' + t.covers.map((id) => mark(id, 16, nm(P(id)))).join('') : ''}${t.notCounted.length ? `<span> · not counted yet: ${t.notCounted.map((id) => esc(nm(P(id)))).join(', ')}</span>` : ''}</div>`
    const tot = (t) => ({ label: t.label, value: t.usd, unit: 'usd', window: t.window, state: t.usd === null ? 'soon' : 'ok', check: '' })
    const split = (rows) => { const r = rows.filter((x) => (x.usd || 0) > 0).sort((a, b) => b.usd - a.usd); const max = Math.max(...r.map((x) => x.usd), 1e-9); return `<div class="split">${r.map((x) => `<div class="r">${x.icon}<span>${esc(x.name)}</span><span class="num">${usd(x.usd)}</span><span class="bar"><i style="width:${(x.usd / max) * 100}%"></i></span></div>`).join('')}</div>` }
    const rh = P('routerhouse'), core = P('gullycore')
    const v24 = T('Volume', '24 h'), v30 = T('Volume', '30 d'), tvl = T('Value locked', 'now'), fee = T('Fees', '30 d')
    const tvlRows = tvl.covers.map((id) => ({ icon: mark(id, 16), name: nm(P(id)), usd: F(id, 'tvl')?.value }))
    const v30Rows = v30.covers.map((id) => ({ icon: mark(id, 16), name: nm(P(id)), usd: F(id, 'volume30d')?.value }))
    document.querySelector('[data-totals]').innerHTML = `
      <div class="tile">${figure(tot(v24), { icon: 'arrow-left-right', label: 'Volume' })}${cov(v24)}${split((rh.byChain || []).map((c) => ({ icon: chainMark(c.chainId), name: c.name, usd: c.usd })))}</div>
      <div class="tile">${figure(tot(v30), { icon: 'chart-line', label: 'Volume' })}${cov(v30)}${split(v30Rows)}</div>
      <div class="tile" id="locked">${figure(tot(tvl), { icon: 'lock', label: 'Value locked' })}${cov(tvl)}${split(tvlRows)}<div class="cap">Mainnets only. Tokens without a price are not valued.</div></div>
      <div class="tile" id="fees">${figure(tot(fee), { icon: 'scale', label: 'Fees earned' })}${cov(fee)}${split(fee.covers.map((id) => ({ icon: mark(id, 16), name: nm(P(id)), usd: F(id, 'fees30d')?.value })))}<div class="cap">RouterHouse and Gully Pay fee totals show here once they publish them.</div></div>`

    const chartOf = {
      routerhouse: () => bars(rh.series, { label: rh.seriesLabel }),
      gullycore: () => bars(core.series, { label: core.seriesLabel, c: 'var(--s2)', per: 'hour' }),
      gullyrpc: () => line(P('gullyrpc').series, { label: 'Requests per second', c: 'var(--s3)' }),
      zayden: () => bars(P('zayden').series, { label: 'Questions per hour', unit: 'count', c: 'var(--s5)', per: 'hour' }),
      oriden: () => bars(P('oriden').series, { label: 'Sign-ins per day', unit: 'count', c: 'var(--s3)' }),
      swoop: () => bars(P('swoop').series, { label: 'Offers completed per hour', unit: 'count', c: 'var(--s4)', per: 'hour' }),
      cairn: () => { const c = P('cairn'), now = Date.parse(d.generatedAt) / 1000; return `<div class="feeds" role="img" aria-label="${c.feeds.length} feeds">${c.feeds.map((f) => `<i class="${f.updatedAt && now - f.updatedAt <= f.staleAfter ? 'ok' : ''}" data-tip="${esc(f.pair)}: last update ${f.updatedAt ? pt(new Date(f.updatedAt * 1000).toISOString()) : 'none'}"></i>`).join('')}</div>` },
    }
    const capOf = { cairn: () => (P('cairn').paused ? `Updates paused since ${pt(P('cairn').lastUpdate)}.` : 'Every feed up to date.'), gullyrpc: () => 'Requests per second, last 30 min' }
    const withFigures = d.products.filter((p) => p.figures.length || p.state === 'error' || p.state === 'stale')
    document.querySelector('[data-wall]').innerHTML = withFigures.map((p) => {
      const st = stateOf(p)
      const figs = p.state === 'error' ? `<div class="empty">${I('activity', 's16')}Not answering right now. Shown again when it does, never as zero.</div>` : `<div class="figs">${p.figures.slice(0, 3).map((f) => figure(f)).join('')}</div>`
      const chart = p.state === 'error' ? '' : (chartOf[p.id]?.() ?? bars(p.series, { label: p.seriesLabel }))
      const cap = capOf[p.id]?.() ?? (/<svg class="spark/.test(chart) ? p.seriesLabel ?? '' : '')
      return `<article class="card" id="p-${p.id}"><div class="hd">${mark(p, 32)}<div><b>${esc(nm(p))}</b><small>${esc(p.line)}</small></div>${chip(st)}</div>${figs}${chart}${cap ? `<div class="cap">${esc(cap)}</div>` : ''}
        <div class="ft"><span>${p.readAt ? 'Read ' + pt(p.readAt) : ''}</span>${p.link ? `<a href="${p.href}" target="_blank" rel="noopener">Open ${esc(p.was ? p.href.replace(/^https:\/\/|\/$/g, '') : p.name)}${I('arrow-up-right', 's16')}</a>` : `<span>${esc(p.href.replace(/^https:\/\/|\/$/g, ''))} opens soon</span>`}</div></article>`
    }).join('')
    // Every product, grouped (owner 2026-12-18: the list leaves the hero; one compact section with honest status chips).
    const row = (p) => {
      const st = statusOf(p)
      const host = p.href.replace(/^https:\/\/|\/$/g, '')
      const inner = `${mark(p, 32)}<span class="nm"><b>${esc(nm(p))}</b><small>${esc(p.line)}</small></span>${chip(st)}<span class="host">${p.link ? I('arrow-up-right', 's16') : ''}<span class="sr">${p.link ? `open ${esc(host)}` : `${esc(host)} opens soon`}</span></span>`
      return p.link ? `<a class="pr" id="list-${p.id}" href="${p.href}" target="_blank" rel="noopener">${inner}</a>` : `<div class="pr" id="list-${p.id}">${inner}</div>`
    }
    document.querySelector('[data-more]').innerHTML = GROUPS.map(([g, name, ic]) => { const ps = d.products.filter((p) => p.group === g); return ps.length ? `<div class="grp"><h3>${I(ic, 's16')}${name}</h3>${ps.map(row).join('')}</div>` : '' }).join('')

    // illustration: every product on the ring; a pulse runs out when one of its events lands
    const net = document.querySelector('[data-net]')
    const ps = d.products
    const pos = ps.map((p, i) => { const a = (i / ps.length) * Math.PI * 2 - Math.PI / 2; return [50 + 41 * Math.cos(a), 50 + 41 * Math.sin(a)] })
    net.innerHTML = `<svg class="wire" aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none"><circle class="orbit" cx="50" cy="50" r="41" vector-effect="non-scaling-stroke"/>${pos.map(([x, y]) => `<line x1="50" y1="50" x2="${x}" y2="${y}" vector-effect="non-scaling-stroke"/>`).join('')}${pos.map(([x, y], i) => `<circle class="pulse" data-p="${ps[i].id}" cx="50" cy="50" r="1.2" style="--dx:${x - 50}px;--dy:${y - 50}px"/>`).join('')}</svg>
      <span class="node core" style="left:50%;top:50%" aria-hidden="true"><img class="on-dark" src="${M}labs-mark-reversed.svg" alt="" width="56" height="56"><img class="on-light" src="${M}labs-mark-color.svg" alt="" width="56" height="56"></span>
      ${ps.map((p, i) => {
        const st = statusOf(p)
        const lbl = `<span class="lbl${pos[i][1] < 30 ? ' below' : ''}" aria-hidden="true">${esc(nm(p))}${st !== 'live' ? ` · ${WORD[st]}` : ''}</span>`
        const a = `class="node${st === 'soon' ? ' soon' : ''}" data-n="${p.id}" style="left:${pos[i][0]}%;top:${pos[i][1]}%" aria-label="${esc(nm(p))}${st !== 'live' ? `, ${WORD[st]}` : ''}"`
        return p.link ? `<a ${a} href="${p.href}" target="_blank" rel="noopener">${mark(p, 24)}${lbl}</a>` : `<a ${a} href="#list-${p.id}">${mark(p, 24)}${lbl}</a>`
      }).join('')}`
    document.querySelectorAll('[data-i]').forEach((el) => { if (!el.querySelector('.ico')) el.insertAdjacentHTML('afterbegin', I(el.dataset.i, el.tagName === 'H2' ? '' : 's16')) })
  }

  /* ---------------------------------------------------------------- motion */
  function counters() {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const io = new IntersectionObserver((es) => es.forEach((e) => {
      if (!e.isIntersecting) return
      io.unobserve(e.target)
      const el = e.target, to = Number(el.dataset.count), unit = el.dataset.unit
      if (!Number.isFinite(to)) return
      const t0 = performance.now()
      const step = (now) => { const k = Math.min(1, (now - t0) / 1100), e3 = 1 - Math.pow(1 - k, 3); el.textContent = fmt({ value: to * e3, unit }); if (k < 1) requestAnimationFrame(step); else el.textContent = fmt({ value: to, unit }) }
      requestAnimationFrame(step)
    }), { threshold: 0.4 })
    document.querySelectorAll('[data-count]').forEach((el) => io.observe(el))
  }
  function tips() {
    const tip = document.createElement('div'); tip.className = 'tip'; tip.setAttribute('role', 'tooltip'); document.body.append(tip)
    document.addEventListener('pointermove', (e) => { const r = e.target.closest?.('[data-tip]'); if (!r) { tip.style.opacity = 0; return } tip.textContent = r.dataset.tip; tip.style.opacity = 1; tip.style.left = Math.max(8, Math.min(innerWidth - tip.offsetWidth - 8, e.clientX + 12)) + 'px'; tip.style.top = e.clientY - 36 + 'px' })
  }
  // After load: only the marks the current theme shows (each official X mark is a 98 KB PNG).
  function deferred() { document.querySelectorAll('img[data-src]').forEach((i) => { if (!i.getClientRects().length) return; i.src = i.dataset.src; i.removeAttribute('data-src') }) }
  // Live slot (owner review 2026-12-18): a real on-chain event of the last 10 minutes shows as a toast IN the hero, never
  // over content; with none that fresh the slot says when the last swap landed (all swaps stay in the tape). Fixed height.
  const FRESH_MS = 10 * 60_000
  function toasts() {
    const box = document.querySelector('[data-live]')
    if (!box) return
    let i = 0
    const show = () => {
      if (document.hidden) return
      const all = D().events || []
      const ev = all.filter((e) => Date.now() - Date.parse(e.at) <= FRESH_MS).slice(0, 12)
      if (!ev.length) {
        const e = all[0]
        box.innerHTML = e
          ? `<div class="toast last">${mark(e.product, 28)}<div><b>Last swap</b> ${e.usd !== null ? usd(e.usd) : 'unpriced'}<small>${esc(e.text)} · ${ago(e.at)}</small></div><span class="chainrow">${chainMark(e.chainId)}</span></div>`
          : `<div class="toast last"><span class="ib">${I('activity', 's16')}</span><div><b>No swaps in the last read</b><small>Every swap shows here and in the tape as it lands</small></div></div>`
        return
      }
      const e = ev[i++ % ev.length]
      box.innerHTML = `<div class="toast">${mark(e.product, 28)}<div><b>${e.kind === 'swap' ? 'Swap routed' : 'Swap on ' + esc(P(e.product)?.name)}</b> ${e.usd !== null ? usd(e.usd) : 'unpriced'}<small>${esc(e.text)} · ${ago(e.at)}</small></div><span class="chainrow">${chainMark(e.chainId)}</span></div>`
      const p = document.querySelector(`.pulse[data-p="${e.product}"]`), n = document.querySelector(`[data-n="${e.product}"]`)
      if (p) { p.classList.remove('go'); void p.getBoundingClientRect(); p.classList.add('go'); n?.classList.add('hit'); setTimeout(() => n?.classList.remove('hit'), 900) }
    }
    show()
    setInterval(show, 9000)
  }
  async function refresh() {
    try { const r = await fetch('/api/labs/stats', { cache: 'no-store' }); if (r.ok) { DOC = await r.json(); render(); counters() } } catch {}
  }

  async function start() {
    if (!DOC) { try { DOC = await (await fetch('/api/labs/stats')).json() } catch { return } }
    shell(); render()
    // Shown once the fonts are in (or after 1 s), so neither the drawing nor a font swap moves anything on screen.
    const show = () => document.documentElement.classList.add('ready')
    Promise.race([document.fonts?.ready ?? Promise.resolve(), new Promise((r) => setTimeout(r, 1000))]).then(show, show)
    counters(); tips(); toasts()
    addEventListener('load', () => (window.requestIdleCallback || setTimeout)(deferred))
    setInterval(refresh, 60_000)
  }
  start()
})()

/* docs.gullylabs.xyz on Design System v2: phone tabs and menu, Ctrl K palette, sidebar groups, copy buttons, the table of
   contents, and the UI kit guide's live example (RouterHouse volume per day from /api/labs/stats: real data, with its
   read time; "Not read" when the board does not answer). The shell itself is drawn by server/docs-v2.mjs. */
(() => {
  const G = window.GL
  const $ = G.$, $$ = G.$$
  let B = {}
  try { B = JSON.parse($('#docs-boot')?.textContent || '{}') } catch {}
  G.boot()
  /* a closed group is out of the tab order too, as in GL.sidebar */
  const fold = (b) => { const d = document.getElementById(b.getAttribute('aria-controls')); if (d) d.inert = b.getAttribute('aria-expanded') !== 'true' }
  $$('#side button.g').forEach((b) => { fold(b); b.addEventListener('click', () => { b.setAttribute('aria-expanded', String(b.getAttribute('aria-expanded') !== 'true')); fold(b) }) })
  if (B.tabs) G.phoneNav({ tabs: B.tabs, menu: { items: B.items } })
  if (B.palette) {
    G.palette(B.palette)
    /* Ask Zayden is the last row of the search, whatever is typed (UX audit Dec 24, L33); alone, Enter opens it */
    const ask = B.palette.find((x) => x.always), inp = $('#gl-palette input'), ul = $('#gl-palette ul')
    if (ask && inp && ul) inp.addEventListener('input', () => {
      if ($(`li[data-href="${ask.href}"]`, ul)) return
      if (!$('li[data-href]', ul)) ul.innerHTML = ''
      ul.insertAdjacentHTML('beforeend', `<li role="option" aria-selected="${!$('li[data-href]', ul)}" data-href="${G.esc(ask.href)}">${G.ic(ask.icon)}<span>${G.esc(ask.label)}</span><small>${G.esc(ask.hint)}</small></li>`)
      G.icons(ul)
    })
  }
  /* kit 2.2.0: the top bar takes its line once the page title has scrolled under it (as GL.shell does) */
  const top = $('.app .top'), h1 = $('.page-h h1')
  if (top) { const stick = () => top.classList.toggle('stuck', h1 ? h1.getBoundingClientRect().bottom < 64 : scrollY > 8); addEventListener('scroll', stick, { passive: true }); stick() }

  $$('.cp').forEach((b) => b.addEventListener('click', () => {
    const t = b.closest('.code').querySelector('code').textContent
    const ok = () => G.toast({ icon: 'copy', title: 'Code copied', body: 'Paste it into your page', ms: 3000 })
    const fail = () => G.toast({ icon: 'triangle-alert', tone: 'warn', title: 'Could not copy', body: 'Select the code and copy it by hand' })
    if (navigator.clipboard) navigator.clipboard.writeText(t).then(ok, fail)
    else fail()
  }))

  /* table of contents: the section in view is marked */
  const toc = $$('.toc a[href^="#"]')
  if (toc.length && 'IntersectionObserver' in window) {
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) toc.forEach((a) => a.classList.toggle('on', a.getAttribute('href') === `#${e.target.id}`)) }), { rootMargin: '0px 0px -70% 0px' })
    toc.forEach((a) => { const s = document.getElementById(a.getAttribute('href').slice(1)); if (s) io.observe(s) })
  }

  /* the guide's example tile: the real RouterHouse daily series */
  const ex = $('[data-ex]')
  if (ex) {
    const src = $('[data-ex-src]')
    const pt = (iso) => new Date(iso).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' PT'
    const none = (why) => {
      ex.innerHTML = `<div class="empty"><span data-ill="chart"></span><h4>Not read right now</h4><p>${G.esc(why)}</p></div>`
      const s = $('[data-ill]', ex)
      if (s && G.ill.chart) s.innerHTML = G.ill.chart()
      if (src) src.textContent = 'Not read'
    }
    fetch('/api/labs/stats', { headers: { Accept: 'application/json' } }).then((r) => (r.ok ? r.json() : Promise.reject(r.status))).then((d) => {
      const rh = (d.products || []).find((p) => p.id === 'routerhouse')
      const s = (rh?.series || []).filter((x) => typeof x.v === 'number').map((x) => x.v).slice(-14)
      if (s.length < 3) return none('The tile shows once RouterHouse answers with three days of fills.')
      G.kpi(ex, { label: 'RouterHouse volume, per day', icon: 'chart-line', data: s, fmt: (v) => G.usd(v), sub: `Last ${s.length} days.${rh.note ? ` ${rh.note}` : ''}` })
      if (src) src.textContent = `Live, read ${d.generatedAt ? pt(d.generatedAt) : 'just now'}`
    }).catch(() => none('The stats feed did not answer. The page tries again on the next visit.'))
  }
})()

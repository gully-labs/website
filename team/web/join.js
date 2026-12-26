// The public /apply page: icons, theme, the 30-day chart, and a refresh every minute. The page itself is drawn by the
// server (server/join.mjs) and reads without this file. A toast shows only when a count really changed.
import { ICONS, createElement } from '/vendor/lucide.js'
import { lit, toast } from '/kit.js'

const $ = (s, r = document) => r.querySelector(s)
const $$ = (s, r = document) => [...r.querySelectorAll(s)]
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const still = matchMedia('(prefers-reduced-motion: reduce)')
const icon = (name) => {
  const el = createElement(ICONS[name] ?? ICONS['circle-help'])
  el.setAttribute('class', 'i')
  el.setAttribute('aria-hidden', 'true')
  return el
}
const icons = (root = document) => $$('i[data-i]', root).forEach((e) => e.replaceChildren(icon(e.dataset.i)))
let D = JSON.parse($('#join-data').textContent)
icons()

/* theme: dark, light, system */
const NEXT = { dark: 'light', light: 'system', system: 'dark' }
const T_ICON = { dark: 'moon', light: 'sun', system: 'monitor' }
const themeNow = () => { try { return localStorage.getItem('team-theme') || 'dark' } catch { return 'dark' } }
const themeBtn = $('[data-theme-next]')
const paintTheme = () => {
  const t = themeNow(), name = t[0].toUpperCase() + t.slice(1)
  document.documentElement.dataset.theme = t === 'system' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : t
  themeBtn.replaceChildren(icon(T_ICON[t]))
  themeBtn.title = `Theme: ${name}`
  themeBtn.setAttribute('aria-label', `Theme: ${name}. Change theme`)
}
themeBtn.addEventListener('click', () => { try { localStorage.setItem('team-theme', NEXT[themeNow()]) } catch { /* private window */ } paintTheme() })
matchMedia('(prefers-color-scheme: light)').addEventListener('change', paintTheme)
paintTheme()

/* the main button follows into the header once it has scrolled away: one of them is on screen at a time */
const cta = $('[data-cta]'), late = $('[data-late]')
if (cta) new IntersectionObserver(([e]) => { late.hidden = e.isIntersecting || e.boundingClientRect.top > 0 }).observe(cta)

/* the board */
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-show]')
  if (!b) return
  const first = $('[data-more][hidden]')
  $$('[data-more]').forEach((x) => { x.hidden = false })
  b.remove()
  if (first) { first.tabIndex = -1; first.focus() }
})
const fmtTime = (t) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', minute: '2-digit' }).format(t) + ' PT'
const readLine = () => { $('[data-read]').textContent = `Read ${fmtTime(D.at)}.` }
readLine()

/* terms, in place */
$('[data-terms]').addEventListener('click', async (e) => {
  e.preventDefault()
  const d = document.createElement('dialog')
  d.setAttribute('aria-labelledby', 'terms-h')
  d.innerHTML = '<div class="dh"><h2 id="terms-h">Ambassador terms, draft</h2><button type="button" class="icon-btn" aria-label="Close"><i data-i="x"></i></button></div><div class="db terms"><p>Loading</p></div>'
  icons(d)
  document.body.append(d)
  $('button', d).onclick = () => d.close()
  d.addEventListener('close', () => { d.remove(); $('[data-terms]').focus() })
  d.showModal()
  $('.db', d).innerHTML = await fetch('/terms.html').then((r) => (r.ok ? r.text() : Promise.reject())).catch(() => '<p>The terms did not load. Close this and try again.</p>')
})

/* ---- the chart: stacked bars, one product one colour, tooltip by mouse, touch and arrow keys, and the same numbers as a table */
const usd = (v) => `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const dayName = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' })
const box = $('[data-chart]')
const hues = new Map() // a product keeps its colour when the numbers change
let drawn = ''
const niceTop = (v) => { const p = 10 ** Math.floor(Math.log10(v)); return [1, 2, 2.5, 5, 10].map((k) => k * p).find((k) => k >= v) }
function chart(a, animate) {
  if (!a) {
    box.innerHTML = '<p class="j-wait">The daily numbers could not be read just now. This page tries again every minute.</p>'
    $('[data-sum]').textContent = ''
    return
  }
  for (const s of a.series) if (!hues.has(s.id)) hues.set(s.id, `var(--c${(hues.size % 5) + 1})`)
  const W = Math.max(280, box.clientWidth), H = W < 560 ? 200 : 240, L = 44, B = 24, T = 8
  const totals = a.days.map((_, i) => a.series.reduce((t, s) => t + s.data[i], 0))
  const top = niceTop(Math.max(...totals)), y = (v) => T + (1 - v / top) * (H - T - B)
  const slot = (W - L) / a.days.length, bw = Math.min(24, Math.max(3, slot - (W < 560 ? 2 : 5)))
  const ticks = [0, top / 2, top]
  const every = Math.ceil(64 / slot)
  const bars = a.days.map((d, i) => {
    let at = 0
    const x = L + slot * i + (slot - bw) / 2
    const live = a.series.filter((s) => s.data[i] > 0)
    const parts = live.map((s, k) => {
      const y1 = y(at), y0 = y((at += s.data[i])), last = k === live.length - 1
      const h = Math.max(1, y1 - y0 - (last ? 0 : 2)), r = last ? Math.min(3, h, bw / 2) : 0, t = y1 - h
      return `<path fill="${hues.get(s.id)}" d="M${x} ${y1}V${t + r}q0 ${-r} ${r} ${-r}H${x + bw - r}q${r} 0 ${r} ${r}V${y1}z"/>`
    }).join('')
    return `<g class="j-bar" data-k="${i}" style="animation-delay:${i * 12}ms">${parts}</g>`
  }).join('')
  box.innerHTML = `<div class="j-plot${animate && !still.matches ? ' go' : ''}"><svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" tabindex="0" aria-label="Dollars per day, ${dayName(a.days[0])} to ${dayName(a.days.at(-1))}. Total ${usd(a.usd)}. Use the arrow keys to read each day.">
${ticks.map((v) => `<line x1="${L}" x2="${W}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">$${v.toLocaleString('en-US')}</text>`).join('')}${bars}
${a.days.map((d, i) => (i % every === 0 && L + slot * (i + 0.5) + 22 <= W ? `<text x="${L + slot * i + slot / 2}" y="${H - 6}" text-anchor="middle">${dayName(d)}</text>` : '')).join('')}</svg><div class="j-tip" role="status" hidden></div></div>
<ul class="j-leg">${a.series.map((s) => `<li><i style="background:${hues.get(s.id)}"></i><span class="j-mark s"><img class="on-dark" src="${esc(s.mark)}" alt="" width="16" height="16"><img class="on-light" src="${esc(s.markLight)}" alt="" width="16" height="16"></span>${esc(s.name)} <b class="mono">${usd(s.usd)}</b></li>`).join('')}</ul>
<details class="j-table"><summary>Show the numbers</summary><div class="scroll" tabindex="0"><table><thead><tr><th scope="col">Day</th>${a.series.map((s) => `<th scope="col" class="num">${esc(s.name)}</th>`).join('')}</tr></thead><tbody>${a.days.map((d, i) => `<tr><th scope="row">${dayName(d)}</th>${a.series.map((s) => `<td class="num">${usd(s.data[i])}</td>`).join('')}</tr>`).reverse().join('')}</tbody></table></div></details>`
  $('[data-sum]').innerHTML = `<b class="mono">${usd(a.usd)}</b> in 30 days<br><small>Source: ${esc(a.source)}, read ${fmtTime(a.readAt)}</small>`
  const svg = $('svg', box), tip = $('.j-tip', box)
  let cur = -1
  const show = (i) => {
    cur = Math.max(0, Math.min(a.days.length - 1, i))
    const live = a.series.filter((s) => s.data[cur] > 0)
    tip.innerHTML = `<b>${dayName(a.days[cur])}</b>${live.map((s) => `<span><i style="background:${hues.get(s.id)}"></i>${esc(s.name)}<em class="mono">${usd(s.data[cur])}</em></span>`).join('') || '<span>Nothing that day</span>'}`
    tip.hidden = false
    const x = ((L + slot * (cur + 0.5)) / W) * svg.clientWidth, half = tip.offsetWidth / 2
    tip.style.left = `${Math.max(half, Math.min(svg.clientWidth - half, x))}px`
    $$('.j-bar', svg).forEach((g) => g.classList.toggle('off', Number(g.dataset.k) !== cur))
  }
  const hide = () => { tip.hidden = true; cur = -1; $$('.j-bar.off', svg).forEach((g) => g.classList.remove('off')) }
  const at = (e) => { const r = svg.getBoundingClientRect(); show(Math.floor((((e.clientX - r.left) / r.width) * W - L) / slot)) }
  svg.addEventListener('pointermove', at)
  svg.addEventListener('pointerdown', at)
  svg.addEventListener('pointerleave', (e) => e.pointerType === 'mouse' && hide())
  svg.addEventListener('blur', hide)
  svg.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') return hide()
    const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
    if (!d) return
    e.preventDefault()
    show(cur < 0 ? a.days.length - 1 : cur + d)
  })
}
const paintChart = (animate) => { const k = JSON.stringify(D.activity); if (k !== drawn) { drawn = k; chart(D.activity, animate) } }
// the bars grow once, when the chart is first seen
new IntersectionObserver((es, o) => { if (es.some((e) => e.isIntersecting)) { o.disconnect(); drawn = ''; paintChart(true) } }, { threshold: 0.2 }).observe(box)
paintChart(false)
let wide = innerWidth
addEventListener('resize', () => { if (innerWidth !== wide) { wide = innerWidth; chart(D.activity, false) } })

/* ---- live: read again every minute while the page is open and seen */
const n0 = (n) => n.toLocaleString('en-US')
async function refresh() {
  if (document.hidden) return
  const j = await fetch('/api/public/join').then((r) => (r.ok ? r.json() : null)).catch(() => null)
  if (!j) return
  const was = D
  D = j
  readLine()
  if (JSON.stringify(j.jobs) !== JSON.stringify(was.jobs)) {
    const open = !$('[data-show]')
    // the same drawing as the first paint: the server's own
    const doc = new DOMParser().parseFromString(await fetch('/apply').then((r) => r.text()).catch(() => ''), 'text/html')
    const next = $('[data-board]', doc)
    if (next) {
      $('[data-board]').replaceChildren(...next.childNodes)
      icons($('[data-board]'))
      if (open) { $$('[data-more]').forEach((x) => { x.hidden = false }); $('[data-show]')?.remove() }
      $('[data-foot]').textContent = $('[data-foot]', doc).textContent
    }
    $('[data-total]').textContent = n0(j.jobs.forYou)
    $('[data-unit]').textContent = j.jobs.forYou === 1 ? 'job' : 'jobs'
    lit($('.j-count'))
    const before = new Map(was.jobs.products.map((p) => [p.id, p.count]))
    const more = j.jobs.products.filter((p) => p.count > (before.get(p.id) ?? 0))
    for (const p of more) lit($(`[data-p="${p.id}"]`))
    const d = j.jobs.forYou - was.jobs.forYou
    if (d > 0) toast(more.map((p) => p.name).join(', '), { title: d === 1 ? 'A new job opened' : `${n0(d)} new jobs opened` })
    else if (d < 0) toast(`${n0(j.jobs.forYou)} still open`, { title: d === -1 ? 'A job was taken or closed' : `${n0(-d)} jobs were taken or closed` })
  }
  if (j.people > was.people) toast(`${n0(j.people)} people are on the team now`, { title: 'Someone joined the team', kind: 'good' })
  $('[data-people]').textContent = `${n0(j.people)} ${j.people === 1 ? 'person is' : 'people are'} on the team today.`
  paintChart(false)
  if (j.open !== was.open) location.reload()
}
setInterval(refresh, 60_000)
document.addEventListener('visibilitychange', () => document.hidden || Date.now() - D.at < 60_000 || refresh())

// /build-with-us: the brief (one question per step), then the thank-you with the free times, and the private link that moves, cancels
// or deletes. Talks to /api/build/* only (server/build-desk.mjs). The private token stays after the # in the address: it is not sent
// to any log. Nothing is kept in this browser, and there is no tracking on this page.
;(() => {
  const G = window.GL, esc = G.esc
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)]
  const B = JSON.parse($('#page-boot').textContent)
  const desk = $('[data-desk]'), pane = $('#brief')
  const ic = (n, c = 's16') => G.ic(n, c)

  const post = async (act, body) => {
    try {
      const r = await fetch(`/api/build/${act}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(20000) })
      const d = await r.json().catch(() => ({}))
      return { ok: r.ok, status: r.status, ...d }
    } catch { return { ok: false, status: 0, error: 'We could not reach the server. Check your connection and try again.' } }
  }
  const say = (title, body, icon = 'circle-check') => G.toast({ title, body, icon })
  /** Draw a view and move the reader's focus to its heading, so a screen reader and the eye start at the same place. */
  const show = (html, focus = true) => {
    desk.innerHTML = html
    const h = $('[data-h]', desk)
    if (focus && h) { h.tabIndex = -1; h.focus({ preventScroll: true }); if (pane.getBoundingClientRect().top < 0) pane.scrollIntoView({ block: 'start' }) }
  }
  const busy = (b, on) => { b.disabled = on; b.setAttribute('aria-busy', String(on)) }

  /* ---- the brief */
  const A = { what: [], chains: [], state: '', budget: '', timing: '', details: '', name: '', contactKind: 'email', contact: '', consent: false, x9: '' }
  const STEPS = [
    { id: 'what', q: 'What do you want built?', hint: 'Pick up to four.', many: 4 },
    { id: 'chains', q: 'On which chain?', hint: 'Pick all that fit.', many: 8 },
    { id: 'state', q: 'What do you have today?' },
    { id: 'budget', q: 'What is your budget?', hint: 'US dollars. A rough idea is enough.' },
    { id: 'timing', q: 'When do you need it?' },
    { id: 'details', q: 'Tell us more', hint: 'What should it do, and for whom? Paste links to files or designs. You can skip this.' },
    { id: 'contact', q: 'How do we reach you?' },
  ]
  let at = 0, form = '', sending = false
  const opening = B.closed ? null : fetch('/api/build/start', { signal: AbortSignal.timeout(15000) }).then((r) => (r.ok ? r.json() : null)).then((d) => { form = d?.form ?? '' }).catch(() => {})

  const pic = (o) => (o.img ? o.img.replace(/<i data-i="([^"]+)"><\/i>/g, (_, n) => ic(n)) : o.icon ? ic(o.icon, '') : '')
  const options = (s) => `<div class="bw-opts${B.ask[s.id].some((o) => o.icon || o.img) ? ' pic' : ''}">${B.ask[s.id].map((o) => `<label class="bw-opt"><input type="${s.many ? 'checkbox' : 'radio'}" name="${s.id}" value="${o.id}"${(s.many ? A[s.id].includes(o.id) : A[s.id] === o.id) ? ' checked' : ''}>${pic(o)}<span>${esc(o.label)}</span>${ic('check', 'on')}</label>`).join('')}</div>`
  const KIND = { email: ['mail', 'Email', 'you@team.xyz', 'email'], telegram: ['send', 'Telegram', '@yourname', 'off'], discord: ['message-circle', 'Discord', 'yourname', 'off'] }
  const contact = () => {
    const [, label, ph, auto] = KIND[A.contactKind]
    return `<fieldset class="bw-kind"><legend class="sr">Reach me by</legend><div class="seg">${Object.entries(KIND).map(([k, [i, l]]) => `<button type="button" data-kind="${k}" aria-pressed="${k === A.contactKind}">${ic(i)}${l}</button>`).join('')}</div></fieldset>
      <label class="bw-f"><span>${label}</span><input name="contact" type="${A.contactKind === 'email' ? 'email' : 'text'}" maxlength="254" placeholder="${ph}" autocomplete="${auto}" autocapitalize="none" spellcheck="false" required aria-describedby="bw-err" value="${esc(A.contact)}"></label>
      <label class="bw-f"><span>Name <small>if you like</small></span><input name="name" maxlength="80" autocomplete="name" value="${esc(A.name)}"></label>
      <label class="bw-hp" aria-hidden="true"><span>Leave this empty</span><input name="x9" tabindex="-1" autocomplete="off" data-1p-ignore data-lpignore="true" data-bwignore="true" data-form-type="other"></label>
      <label class="bw-ok"><input type="checkbox" name="consent"${A.consent ? ' checked' : ''}><span>Gully Labs may keep this request and contact me about it. It is deleted after ${B.months} months, or sooner if I ask. <a href="/privacy" target="_blank" rel="noopener">Privacy</a></span></label>`
  }
  const details = () => `<label class="bw-f"><span class="sr">More about the project</span><textarea name="details" rows="6" maxlength="4000" placeholder="A page where my players can swap points for a token...">${esc(A.details)}</textarea></label><p class="bw-small">${ic('lock')}Never paste a private key or a seed phrase.</p>`
  function draw(focus = true) {
    const s = STEPS[at], last = at === STEPS.length - 1
    show(`<form class="bw-form" novalidate><div class="bw-top"><span class="num">Question ${at + 1} of ${STEPS.length}</span><progress max="${STEPS.length}" value="${at + 1}" aria-hidden="true"></progress></div>
      <div class="bw-body"><h2 data-h>${esc(s.q)}</h2>${s.hint ? `<p class="bw-hint">${esc(s.hint)}</p>` : ''}${s.id === 'contact' ? contact() : s.id === 'details' ? details() : `<fieldset><legend class="sr">${esc(s.q)}</legend>${options(s)}</fieldset>`}<p class="bw-err" id="bw-err" role="alert"></p></div>
      <div class="bw-foot">${at ? `<button type="button" class="btn" data-back>${ic('chevron-left')}Back</button>` : ''}<button type="submit" class="btn primary">${last ? `${ic('send')}Send the brief` : `Next${ic('arrow-right')}`}</button></div></form>`, focus)
  }
  const keep = () => {
    const f = $('form', desk), s = STEPS[at]
    if (!f) return
    if (s.many) A[s.id] = $$(`input[name=${s.id}]:checked`, f).map((i) => i.value)
    else if (s.id === 'details') A.details = f.details.value
    else if (s.id === 'contact') { A.contact = f.contact.value.trim(); A.name = f.elements.name.value.trim(); A.consent = f.consent.checked; A.x9 = f.x9.value }
    else A[s.id] = $(`input[name=${s.id}]:checked`, f)?.value ?? ''
  }
  const wrong = (text) => { const e = $('#bw-err'); if (e) { e.innerHTML = `${ic('circle-alert')}<span></span>`; e.lastChild.textContent = text } }
  const missing = () => {
    const s = STEPS[at]
    if (s.id === 'details') return ''
    if (s.id === 'contact') return !A.contact ? `Write your ${KIND[A.contactKind][1]}${A.contactKind === 'email' ? ' address' : ' name'}.` : !A.consent ? 'Please tick the box so we may keep your request and answer it.' : ''
    return A[s.id].length ? '' : s.many ? 'Pick at least one.' : 'Pick one.'
  }
  async function send(btn) {
    if (sending) return
    sending = true; busy(btn, true); $('#bw-err').textContent = ''
    await opening
    if (!form) { const d = await fetch('/api/build/start').then((r) => r.json()).catch(() => null); form = d?.form ?? '' }
    const r = await post('request', { ...A, form })
    sending = false; busy(btn, false)
    if (r.form) form = r.form
    if (!r.ok) {
      const back = STEPS.findIndex((s) => s.id === r.step)
      if (back >= 0 && back !== at) { at = back; draw() }
      return wrong(r.error ?? 'That did not go through. Try again, or write to team@gullylabs.xyz.')
    }
    history.replaceState(null, '', `${location.pathname}#r=${r.r}`)
    await open(r.r, true)
  }
  desk.addEventListener('submit', (e) => {
    e.preventDefault()
    if (e.target.matches('[data-mailform]')) return confirmTime($('[type=submit]', e.target))
    keep()
    const m = missing()
    if (m) return wrong(m)
    if (at === STEPS.length - 1) return send($('[type=submit]', e.target))
    at++; draw()
  })
  desk.addEventListener('change', (e) => {
    const s = STEPS[at]
    if (!e.target.matches('.bw-opt input')) return
    const err = $('#bw-err'); if (err) err.textContent = ''
    if (!s?.many) return
    const on = $$('.bw-opt input:checked', desk)
    // "Not sure yet" stands alone
    if (e.target.checked && s.id === 'chains') on.forEach((i) => { if (i !== e.target && (i.value === 'unsure' || e.target.value === 'unsure')) i.checked = false })
    if (on.length > s.many) { e.target.checked = false; wrong(`Up to ${s.many}. Take one away first.`) }
  })

  /* ---- after the brief: the private page */
  let R = '', M = null, T = [], day = '', slot = 0, picking = false, fresh = false
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'your time zone'
  const fmt = (t, o) => new Date(t).toLocaleString('en-US', o)
  const dayKey = (t) => new Date(t).toLocaleDateString('en-CA')
  const clock = (t) => fmt(t, { hour: 'numeric', minute: '2-digit' })
  const long = (t) => fmt(t, { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })
  const inPT = (t) => fmt(t, { timeZone: 'America/Los_Angeles', weekday: 'short', hour: 'numeric', minute: '2-digit' }) + ' Pacific'

  async function open(r, now = false) {
    R = r; fresh = now
    show('<div class="bw-wait" aria-busy="true"><span class="bw-sk w40"></span><span class="bw-sk"></span><span class="bw-sk tall"></span><span class="sr" role="status">Opening your request</span></div>', false)
    const d = await post('mine', { r: R })
    if (!d.ok) return lost(d)
    M = d
    if (!M.call && M.times) await times()
    picking = false
    draw2()
  }
  const times = async () => { const d = await post('times', { r: R }); T = d.ok ? d.times : []; slot = 0; day = T.length ? dayKey(T[0]) : '' }
  function lost(d) {
    show(`<div class="bw-msg">${ic(d.status === 404 ? 'info' : 'wifi-off', 'big')}<h2 data-h>${d.status === 404 ? 'This link opens nothing' : 'That did not load'}</h2><p>${d.status === 404 ? 'The request was deleted, or the link was cut short when it was copied.' : esc(d.error)}</p><div class="cta">${d.status === 404 ? `<button type="button" class="btn primary" data-new>${ic('hammer')}Start a new brief</button>` : `<button type="button" class="btn primary" data-again>${ic('refresh-cw')}Try again</button>`}</div></div>`)
  }

  const foot = () => `<details class="bw-more"><summary>${ic('link')}Your private link</summary><p>It opens this page again: to pick, move or cancel a call, or to delete your request. Keep it to yourself.</p><div class="bw-row"><button type="button" class="btn" data-link>${ic('copy')}Copy the link</button><button type="button" class="btn bw-del" data-forget>${ic('x')}Delete my request</button></div></details>`
  const picker = () => {
    if (!M.times) return `<p class="bw-none">${ic('calendar')}<span>We have no open call times on this page yet. We will write to you.</span></p>`
    if (!T.length) return `<p class="bw-none">${ic('calendar')}<span>Every time is taken right now. We will write to you, or look again tomorrow.</span></p>`
    const days = [...new Set(T.map(dayKey))]
    return `<div class="bw-days" role="group" aria-label="Day">${days.map((k) => { const t = T.find((x) => dayKey(x) === k); return `<button type="button" data-day="${k}" aria-pressed="${k === day}"><small>${fmt(t, { weekday: 'short' })}</small><b class="num">${fmt(t, { day: 'numeric' })}</b><small>${fmt(t, { month: 'short' })}</small></button>` }).join('')}</div>
      <div class="bw-times" role="group" aria-label="Time">${T.filter((t) => dayKey(t) === day).map((t) => `<button type="button" class="num" data-slot="${t}" aria-pressed="${t === slot}">${clock(t)}</button>`).join('')}</div>
      <p class="bw-small">${ic('globe')}Shown in your time zone, ${esc(zone.replaceAll('_', ' '))}. ${M.minutes} minutes.</p>
      <form data-mailform novalidate>${!M.email && M.canEmail && !M.call ? `<label class="bw-f"><span>Email for the calendar file and a reminder <small>if you like</small></span><input name="email" type="email" maxlength="254" autocomplete="email" placeholder="you@team.xyz"></label>` : ''}<p class="bw-err" id="bw-err" role="alert"></p>
      <div class="bw-foot">${M.call ? `<button type="button" class="btn" data-keep>${ic('chevron-left')}Keep my time</button>` : ''}<button type="submit" class="btn primary"${slot ? '' : ' disabled'}>${ic('calendar')}<span>${slot ? `${M.call ? 'Move to' : 'Book'} ${fmt(slot, { weekday: 'short', month: 'short', day: 'numeric' })}, ${clock(slot)}` : 'Pick a time'}</span></button></div></form>`
  }
  function draw2(focus = true) {
    if (M.call && !picking) {
      const c = M.call
      return show(`<div class="bw-after"><div class="bw-booked">${ic('circle-check', 'good')}<div><h2 data-h>Your call is booked</h2><p class="bw-when">${long(c.start)}</p><p class="bw-small">${esc(zone.replaceAll('_', ' '))} time, ${Math.round((c.end - c.start) / 60000)} minutes. For us it is ${inPT(c.start)}.</p></div></div>
        <div class="bw-row">${c.link ? `<a class="btn primary" href="${G.url(c.link)}" target="_blank" rel="noopener noreferrer">${ic('arrow-up-right')}Join link</a>` : ''}<button type="button" class="btn${c.link ? '' : ' primary'}" data-ics>${ic('calendar')}Add to my calendar</button><button type="button" class="btn" data-move>${ic('clock')}Move</button><button type="button" class="btn" data-cancel>${ic('x')}Cancel the call</button></div>
        <p>${c.link ? '' : 'We send you the link to join before the call. '}${M.mailed ? 'The calendar file is on its way by email, and a reminder comes before the call.' : 'We do not email you about this call, so save it in your calendar and keep your private link.'}</p>${foot()}</div>`, focus)
    }
    show(`<div class="bw-after"><h2 data-h>${M.call ? 'Pick a new time' : fresh ? 'We have your brief. Pick a time to talk.' : 'Pick a time to talk'}</h2>
      ${M.call ? `<p class="bw-hint">Your call stays on ${long(M.call.start)} until you choose another.</p>` : `<p class="bw-hint">We read your brief first and come with questions. No time that suits? Skip this, and we write to you.</p>`}
      ${picker()}${M.call ? '' : foot()}</div>`, focus)
  }
  async function confirmTime(btn) {
    if (!slot || sending) return
    const f = $('[data-mailform]', desk), email = f.email?.value.trim()
    sending = true; busy(btn, true)
    const moved = !!M.call
    const d = await post('call', { r: R, start: slot, ...(email ? { email } : {}) })
    sending = false
    if (d.ok) {
      M = d; picking = false
      G.toast({ title: moved ? 'Your call is moved' : 'Your call is booked', body: long(d.call.start), icon: 'calendar' })
      return draw2()
    }
    if (d.times) { T = d.times; if (!T.some((t) => dayKey(t) === day)) day = T.length ? dayKey(T[0]) : ''; slot = 0; draw2() } else busy(btn, false)
    wrong(d.error ?? 'That did not go through. Try again.')
  }
  const ask = (text, yes, attr) => { const at2 = $('.bw-more', desk) ?? $('.bw-after', desk); $('.bw-sure', desk)?.remove(); at2.insertAdjacentHTML('beforebegin', `<div class="bw-sure" role="alertdialog" aria-label="${esc(text)}"><p>${esc(text)}</p><div class="bw-row"><button type="button" class="btn danger" ${attr}>${ic('check')}${yes}</button><button type="button" class="btn" data-no>No, go back</button></div></div>`); $('.bw-sure button', desk).focus() }

  desk.addEventListener('click', async (e) => {
    const b = e.target.closest('button')
    if (!b || b.disabled) return
    const d = b.dataset
    if ('back' in d) { keep(); at--; return draw() }
    if (d.kind) { keep(); if (d.kind !== A.contactKind) { A.contactKind = d.kind; A.contact = '' } draw(false); return $('[name=contact]', desk).focus() }
    if (d.day) { day = d.day; slot = 0; draw2(false); return $(`[data-day="${day}"]`, desk).focus() }
    if (d.slot) {
      slot = Number(d.slot)
      const mail = $('[data-mailform]', desk)?.email?.value
      draw2(false)
      const f = $('[data-mailform]', desk)
      if (mail && f.email) f.email.value = mail
      return $(`[data-slot="${slot}"]`, desk).focus()
    }
    if ('move' in d) { busy(b, true); await times(); picking = true; return draw2() }
    if ('keep' in d) { picking = false; return draw2() }
    if ('new' in d) { history.replaceState(null, '', location.pathname); at = 0; return draw() }
    if ('again' in d) return open(R)
    if ('no' in d) { $('.bw-sure', desk)?.remove(); return $('[data-h]', desk)?.focus() }
    if ('link' in d) return navigator.clipboard?.writeText(`${location.origin}${location.pathname}#r=${R}`).then(() => say('Link copied', 'Keep it to yourself.'), () => say('Copy did not work', 'Copy the address of this page instead.', 'info'))
    if ('cancel' in d) return ask('Cancel this call?', 'Yes, cancel it', 'data-cancel2')
    if ('forget' in d) return ask('Delete your request, and the call if there is one? This cannot be undone.', 'Yes, delete it', 'data-forget2')
    if ('ics' in d) {
      busy(b, true)
      const r = await fetch('/api/build/ics', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ r: R }) }).catch(() => null)
      busy(b, false)
      if (!r?.ok) return say('The file did not load', 'Try again in a minute.', 'info')
      const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(await r.blob()), download: 'gully-labs-call.ics' })
      a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000)
      return say('Calendar file saved', 'Open it to add the call.', 'calendar')
    }
    if ('cancel2' in d || 'forget2' in d) {
      busy(b, true)
      const gone = 'forget2' in d, r = await post(gone ? 'forget' : 'cancel', { r: R })
      if (!r.ok) { busy(b, false); return say('That did not go through', r.error, 'circle-alert') }
      if (!gone) { say('The call is cancelled', 'Pick another time whenever you like.', 'calendar'); return open(R) }
      history.replaceState(null, '', location.pathname)
      R = ''; M = null
      say('Your request is deleted', 'Copies in backups go within about 8 days.')
      return show(`<div class="bw-msg">${ic('circle-check', 'big good')}<h2 data-h>Deleted</h2><p>Your request is deleted. Copies in backups go within about 8 days.</p>${B.closed ? '' : `<div class="cta"><button type="button" class="btn primary" data-new>${ic('hammer')}Start a new brief</button></div>`}</div>`)
    }
  })

  const token = () => /^#r=([\w-]{12}\.[\w-]{43})$/.exec(location.hash)?.[1]
  // switched off: the private link deletes, and that is all there is
  if (B.closed) {
    const only = () => { R = token() ?? ''; show(R ? `<div class="bw-after"><h2 data-h>Delete your request</h2><p>This removes your brief, your contact and the call if there is one. Copies in backups go within about 8 days.</p><div class="bw-row"><button type="button" class="btn danger" data-forget>${ic('x')}Delete my request</button></div></div>` : `<div class="bw-msg">${ic('link', 'big')}<h2 data-h>Open your private link</h2><p>It is in the email we sent, or where you saved it. No link? Write to team@gullylabs.xyz.</p></div>`, false) }
    addEventListener('hashchange', only)
    return only()
  }
  addEventListener('hashchange', () => { const t = token(); if (t && t !== R) open(t) })
  if (location.hash.startsWith('#r=')) token() ? open(token()) : lost({ status: 404 })
  else draw(false)

  /* ---- our own products: the small lines now, the figures again once a minute */
  const sparks = (doc) => $$('[data-s]').forEach((el) => {
    const pts = (doc?.products.find((p) => p.id === el.dataset.s)?.series ?? []).map((x) => x.v).filter((v) => typeof v === 'number')
    if (pts.length >= 3 && pts.some((v) => v !== pts[0])) G.spark(el, pts)
  })
  sparks(B.doc)
  setInterval(async () => {
    if (document.hidden) return
    try {
      const doc = new DOMParser().parseFromString(await (await fetch(location.pathname, { cache: 'no-store' })).text(), 'text/html')
      const nb = JSON.parse(doc.getElementById('page-boot').textContent)
      if (!nb.doc) return
      $$('[data-p]').forEach((el) => { for (const s of ['.chip', '.pr-f']) { const x = $(s, el), y = $(`[data-p="${el.dataset.p}"] ${s}`, doc); if (x && y) { const n = document.importNode(y, true); x.replaceWith(n); G.icons(n) } } })
      $('[data-read]').textContent = $('[data-read]', doc).textContent
      sparks(nb.doc)
    } catch { /* the figures keep the time they were read at */ }
  }, 60_000)
})()

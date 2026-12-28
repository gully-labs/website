// Weekly pay, browser side: a person's pay card, the owner's form for it, and the Monday run paid from the owner's own
// wallet. app.js owns the frame, the router and the components and hands them in through setup().
//
// The server builds every transaction (server/payrun.mjs). This file shows the review, passes the prompt to the wallet
// that the owner registered, hands the transaction hash back, and then only says what the server read on Base.
let x, esc, ic, api, act, toast, $, $$, usd
const BASE_HEX = '0x2105'
const lc = (a) => String(a ?? '').toLowerCase()
const same = (a, b) => lc(a) === lc(b)
const dayAt = (d) => Date.parse(`${d}T12:00:00Z`)
const dayWord = (d, weekday = true) => (d ? new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', ...(weekday ? { weekday: 'short' } : {}), month: 'short', day: 'numeric' }).format(dayAt(d)) : '')
const nOf = (n, one, many) => `${n} ${n === 1 ? one : many}`
const PAID = { weekly: 'paid every Monday', monthly: 'paid on the first Monday of the month' }
// the server writes days as 2027-01-04; a person reads Mon, Jan 4
const words = (t) => esc(t).replace(/\b\d{4}-\d\d-\d\d\b/g, (d) => dayWord(d))
const PAYOUT = { weekly: 'Every Monday', monthly: 'First Monday of the month' }

export function setup(o) {
  x = o
  ;({ esc, ic, api, act, toast, $, $$, usd } = o)
  document.addEventListener('click', onClick)
}

/* ------------------------------------------------------------- the wallet --- */

// Wallets announce themselves (EIP-6963), so the owner picks the right one when several are installed.
const found = new Map()
addEventListener('eip6963:announceProvider', (e) => e.detail?.info?.uuid && found.set(e.detail.info.uuid, e.detail))
dispatchEvent(new Event('eip6963:requestProvider'))
let picked = null
function pickWallet() {
  if (picked) return Promise.resolve(picked)
  const list = [...found.values()]
  if (list.length < 2) return Promise.resolve((picked = list[0]?.provider ?? window.ethereum ?? null))
  return new Promise((done) => {
    const d = x.dialog('Which wallet?', `<div class="pr-wallets">${list.map((w, i) => `<button class="btn" data-pick="${i}">${/^data:image\//.test(w.info.icon ?? '') ? `<img src="${esc(w.info.icon)}" alt="">` : ic('wallet')}${esc(w.info.name)}</button>`).join('')}</div>`, '')
    d.addEventListener('close', () => done(picked), { once: true })
    d.onclick = (e) => {
      const b = e.target.closest('[data-pick]')
      if (b) (picked = list[Number(b.dataset.pick)].provider), x.closeDialog()
    }
  })
}
const NO_WALLET = 'No wallet found in this browser. Open this page where your wallet is installed.'
/** Connects and returns { eth, from }. With `want`, only that address will do, and the wallet must be on Base. */
async function connect(want = null) {
  const eth = await pickWallet()
  if (!eth) throw new Error(NO_WALLET)
  let list
  try {
    list = await eth.request({ method: 'eth_requestAccounts' })
  } catch (e) {
    throw new Error(e?.code === 4001 ? 'Wallet not connected. Nothing was sent.' : 'The wallet did not connect. Open it and try again.')
  }
  const from = want ? list.find((a) => same(a, want)) : list[0]
  if (!from) {
    picked = null
    throw new Error(want ? `This wallet shows ${x.short(list[0] ?? '') || 'no account'}. Switch it to ${x.short(want)}, the wallet you registered.` : 'The wallet did not share an address.')
  }
  if (want) {
    if (lc(await eth.request({ method: 'eth_chainId' })) !== BASE_HEX) {
      await eth.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: BASE_HEX }] }).catch(() => {})
      if (lc(await eth.request({ method: 'eth_chainId' })) !== BASE_HEX) throw new Error('Switch your wallet to Base, then try again.')
    }
  }
  return { eth, from }
}
async function registerPayer() {
  const { eth, from } = await connect()
  const ch = await api('/api/payer/challenge', { address: from })
  let signature
  try {
    signature = await eth.request({ method: 'personal_sign', params: [ch.message, from] })
  } catch {
    throw new Error('Not signed. Nothing changed.')
  }
  return api('/api/payer', { nonce: ch.nonce, signature })
}

/* ------------------------------------------------------------ one person --- */

/** Today and Me: what this person earns, and when it is paid. */
export function mineCard(f, { full = false } = {}) {
  if (!f?.plan) return ''
  const p = f.plan
  const state = f.ended ? ['Ended', '', 'check'] : p.paused ? ['Paused', 'warn', 'clock'] : p.startDay > f.today ? [`Starts ${dayWord(p.startDay)}`, '', 'calendar'] : [`${usd(p.weeklyCents)} a week`, 'good', 'check']
  const wait = f.waits === 'wallet'
    ? `<div class="note warn">${ic('wallet')}<div class="grow">Add your payout wallet to be paid. Until then your pay adds up and waits.</div><a class="btn sm" href="/me#wallet" data-link>${ic('arrow-right')}Add wallet</a></div>`
    : f.waits === 'minimum' ? `<div class="note">${ic('clock')}<div>Under the ${usd(f.minCents)} minimum. It adds to the next payday.</div></div>` : ''
  return `<section class="card stack" id="mypay" aria-labelledby="mp-h" data-live><div class="row"><h2 id="mp-h">${ic('wallet')}Your pay</h2><span class="chip ${state[1]} sp">${ic(state[2])}${state[0]}</span></div>
  <div class="pr-mine"><div><span class="k">Earned, not paid yet</span><b class="big" data-earned>${usd(f.earnedCents + f.inRunCents)}</b></div>
  <div><span class="k">Next payday, ${dayWord(f.nextRunDay)}</span><b class="big">${usd(f.nextCents)}</b></div>${full ? `<div><span class="k">Paid so far</span><b class="big">${usd(f.paidCents)}</b></div>` : ''}</div>
  ${f.inRunCents ? `<p class="hint">${usd(f.inRunCents)} is in this Monday's run and waits for the owner to pay it.</p>` : ''}
  ${x.chart(`c-mypay${full ? '-f' : ''}`, 'Earned each day, last 14 days', f.series, { unit: 'usd', height: 88, emptyLine: 'Nothing earned yet. Each active day adds one seventh of your week.' })}
  ${wait}</section>`
}

/** The owner's form on a person's page. */
export function planCard(d) {
  const p = d.plan
  const next = d.coveredThrough
  const h = d.history.map((r) => `<div class="item"><span class="ic">${ic('receipt')}</span><span><span class="t" style="white-space:normal">${words(r.words)}</span><span class="s">${x.fmtTime(r.at)}, ${esc(r.by)}${r.note ? `. ${esc(r.note)}` : ''}</span></span></div>`)
  return `<section class="card stack" id="weekly" aria-labelledby="wp-h"><div class="row"><h2 id="wp-h">${ic('coins')}Weekly pay</h2>${p ? `<span class="chip ${p.paused ? 'warn' : 'good'} sp">${ic(p.paused ? 'clock' : 'check')}${p.paused ? 'Paused' : `${usd(p.weeklyCents)} a week`}</span>` : `<span class="chip warn sp">${ic('circle-alert')}Not set</span>`}</div>
  <div class="pr-form" id="wpf">
    <label class="f">USD a week<input name="weeklyUsd" type="number" inputmode="decimal" min="0.01" step="0.01" placeholder="100" value="${p ? (p.weeklyCents / 100).toFixed(2) : ''}"></label>
    <label class="f">Starts<input name="startDay" type="date" value="${p?.startDay ?? d.today}"></label>
    <label class="f">Ends, if known<input name="endDay" type="date" value="${p?.endDay ?? ''}"></label>
    <label class="f">Paid<select name="payout">${Object.entries(PAYOUT).map(([k, l]) => `<option value="${k}" ${p?.payout === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    ${p ? `<label class="f">Change counts from<input name="fromDay" type="date" value="${next && next >= d.today ? addDay(next) : d.today}"></label>` : ''}
    <label class="f wide">Note<input name="note" maxlength="300" value="${esc(p?.note ?? '')}" placeholder="Only you see this"></label>
  </div>
  <div class="row"><button class="btn pri" data-planset="${d.memberId}">${ic('check')}${p ? 'Save change' : 'Set weekly pay'}</button>${p ? `<button class="btn" data-planpause="${d.memberId}" data-to="${p.paused ? 0 : 1}">${ic(p.paused ? 'play' : 'clock')}${p.paused ? 'End the pause' : 'Pause'}</button>` : ''}<span class="hint">${p ? `${usd(d.earnedCents)} earned and not in a run yet.` : 'Each active day earns one seventh.'}</span></div>
  ${p ? x.chart('c-plan', 'Earned each day, last 14 days', d.series, { unit: 'usd', height: 88, emptyLine: 'Nothing earned in the last 14 days.' }) : ''}
  ${h.length ? `<details class="howto"><summary>${ic('receipt')}History (${h.length})</summary><div class="list">${h.join('')}</div></details>` : ''}</section>`
}
const addDay = (d) => new Date(dayAt(d) + 86_400_000).toISOString().slice(0, 10)
async function savePlan(id, extra = {}) {
  const f = x.formData($('#wpf'))
  return api(`/api/people/${id}/fixed`, { weeklyUsd: Number(f.weeklyUsd), startDay: f.startDay, endDay: f.endDay || null, payout: f.payout, fromDay: f.fromDay || undefined, note: f.note, paused: $('[data-planpause]')?.dataset.to === '0', ...extra })
}

/* ------------------------------------------------- what is left to set up --- */

/** The four things that must be true before the first payday, each with the place to do it. Pay runs and Settings. */
export function setupCard(d) {
  const people = d.people
  const planned = people.filter((p) => p.plan)
  const wallets = planned.filter((p) => p.wallet)
  const first = people.find((p) => !p.plan)
  const rows = [
    [d.open, 'Payouts switched on', d.open ? 'On' : 'Off. Nothing is built or paid', d.open ? `<button class="btn sm" data-popen="0">${ic('x')}Switch off</button>` : `<button class="btn sm pri" data-popen="1">${ic('check')}Switch on</button>`],
    [!!d.payer, 'Your paying wallet', d.payer ? `${x.short(d.payer)}, signed ${x.fmtDay(d.payerAt)}` : 'Connect it and sign one message. Free, moves nothing', `<button class="btn sm ${d.payer ? '' : 'pri'}" data-payer>${ic('wallet')}${d.payer ? 'Change' : 'Connect wallet'}</button>`],
    [people.length > 0 && planned.length === people.length, 'Weekly amount for each person', `${planned.length} of ${people.length} set${planned.length ? `, ${usd(d.plans.weeklyCents)} a week` : ''}`, first ? `<a class="btn sm" href="/people/${first.id}#weekly" data-link>${ic('arrow-right')}${planned.length ? 'Next person' : 'Set amounts'}</a>` : ''],
    [planned.length > 0 && wallets.length === planned.length, 'Each person signs their wallet', planned.length ? `${wallets.length} of ${planned.length} signed. They do it on Me` : 'They do it on Me, with one free signature', people.some((p) => !p.wallet) ? `<button class="btn sm" data-copy="Please add your payout wallet: open ${esc(location.origin)}/me and press Add wallet. One free signature, nothing is sent.">${ic('copy')}Copy reminder</button>` : ''],
  ]
  const done = rows.filter((r) => r[0]).length
  return `<section class="card" id="switch" aria-labelledby="su-h"><div class="sw-head">${x.ring(done, rows.length)}<div class="grow"><h2 id="su-h">Team pay</h2><p class="hint">${done === rows.length ? 'Everything is in place.' : `${rows.length - done} to do before everyone can be paid.`}</p></div></div>
  <ol class="pr-todo">${rows.map(([ok, t, s, b]) => `<li class="${ok ? 'ok' : ''}">${ic(ok ? 'check' : 'clock')}<span><b>${t}</b><small>${s}</small></span>${b}</li>`).join('')}</ol></section>`
}

/* ---------------------------------------------------------- the pay run --- */

let run = null // what the page shows, as the server answered it
const RSTATE = { ready: ['To pay', 'acc', 'clock'], partial: ['Partly paid', 'warn', 'clock'], paid: ['Paid', 'good', 'check'], cancelled: ['Rolled on', '', 'arrow-right'] }
const runChip = (s) => `<span class="chip ${RSTATE[s][1]}">${ic(RSTATE[s][2])}${RSTATE[s][0]}</span>`
const lineRow = (l, canLeave) => `<div class="pr-line">${x.avatar(l.member)}<span class="pr-who"><b>${esc(l.member)}</b><small>${l.basis === 'referral' ? 'Referral rewards' : `${nOf(l.days, 'day', 'days')}, ${dayWord(l.fromDay, false)} to ${dayWord(l.toDay, false)}`}</small>${l.walletChangedAt ? `<span class="chip warn">${ic('circle-alert')}Wallet changed on ${x.fmtDay(l.walletChangedAt)}</span>` : ''}</span><span class="pr-amt">${usd(l.cents)}</span><code>${esc(l.wallet)}</code><span class="pr-end">${l.status === 'paid' ? `<span class="chip good">${ic('check')}Paid</span> ${x.txLink(l.txHash)}` : canLeave && l.id ? `<button class="btn sm ghost" data-leave="${l.id}" data-who="${esc(l.member)}">${ic('x')}Leave out</button>` : ''}</span></div>`
const eth4 = (wei) => (Number(BigInt(wei) / 10n ** 12n) / 1e6).toLocaleString('en-US', { maximumFractionDigits: 5 })
const ROUND = {
  wallet: 'Waiting for your wallet.', waiting: 'Sent. Waiting for Base.', confirming: 'On Base. Waiting for two more blocks.',
  no_answer: 'Your wallet gave no answer, and Base shows no payment.', not_seen: 'Base has not seen this transaction.',
  done: 'Done.', failed: 'It failed on Base. Nothing was paid by it.', released: 'Closed. Nothing was sent.',
}

export async function pageRun(sub) {
  const d = (run = await api(`/api/payrun${sub ? `/${Number(sub)}` : ''}`))
  const r = d.run
  const lines = r ? r.lines : d.preview.lines
  const rolled = r ? r.rolled : d.preview.rolled
  const left = r ? r.leftCents : d.preview.totalCents
  const c = d.chain
  const usdc = c.ok ? Number(BigInt(c.usdcUnits) / 10_000n) : null
  const open = r && (r.status === 'ready' || r.status === 'partial')
  const bad = r?.check && !r.check.ok
  const live = d.round && ['wallet', 'waiting', 'confirming', 'no_answer', 'not_seen'].includes(d.round.state)
  const from = r ? r.fromDay : addDays(d.cutDay, -7)
  const to = r ? r.toDay : addDays(d.cutDay, -1)
  const main = live
    ? `<button class="btn pri" data-follow>${ic('refresh-cw')}Continue</button>${d.round.canRelease ? `<button class="btn" data-release="${d.round.id}">${ic('x')}Close this step</button>` : ''}`
    : bad ? `<button class="btn pri" data-build>${ic('refresh-cw')}Build the run again</button>`
    : open ? `<button class="btn pri" data-pay="${r.id}" ${d.open && d.payer ? '' : 'disabled'}>${ic('wallet')}Pay ${usd(left)} from your wallet</button>`
    : d.canBuild ? `<button class="btn pri" data-build>${ic('check')}Build this run</button>` : ''
  const first = !d.open || !d.payer // nothing can be paid yet: what to do comes before the list
  const short = open && c.ok && usdc < left
  const notes = [
    live ? `<div class="note warn">${ic('clock')}<div><b>${d.round.step === 'approve' ? 'Step 1, approve' : 'Step 2, pay'}:</b> ${ROUND[d.round.state]}${d.round.unread ? ' Base could not be read just now.' : ''} ${x.txLink(d.round.txHash)}</div></div>` : '',
    bad ? `<div class="note bad">${ic('circle-alert')}<div>${r.check.problems.map(esc).join('<br>')}</div></div>` : '',
    short ? `<div class="note warn">${ic('circle-alert')}<div>Your wallet needs ${usd(left - usdc)} more USDC on Base for this run.</div></div>` : '',
  ].join('')
  const empty = !d.people.some((p) => p.plan)
    ? x.empty('Nobody has a weekly amount yet. Set one on a person\'s page and it starts to count.', `<a class="btn sm" href="/people" data-link>${ic('users')}People</a>`)
    : x.empty(`Nothing to pay today. The next run is ready on ${dayWord(addDays(d.cutDay, 7))}, just after midnight Pacific.`)
  const people = d.people.map((p) => `<a class="item" href="/people/${p.id}#weekly" data-link style="text-decoration:none;color:inherit">${x.avatar(p.name)}<span><span class="t">${esc(p.name)}</span><span class="s">${p.plan ? `${usd(p.plan.weeklyCents)} a week, ${PAID[p.plan.payout]}${p.plan.paused ? ', paused' : ''}` : 'No amount set'}</span></span>${p.wallet ? `<span class="chip good">${ic('check')}Wallet</span>` : `<span class="chip warn">${ic('wallet')}No wallet</span>`}</a>`)
  const hist = d.history.map((h) => `<tr class="click" data-href="/payouts/${h.id}" tabindex="0"><td>${dayWord(h.cutDay, false)}</td><td>${runChip(h.status)}</td><td class="num">${usd(h.paidCents)}</td><td class="num">${h.lines}</td></tr>`)
  return `${sub ? `<a href="/payouts" data-link class="row muted back">${ic('arrow-left')}Pay runs</a>` : ''}${x.head('Monday pay run', `${dayWord(from, false)} to ${dayWord(to, false)}. USDC on Base, from your own wallet.`)}${sub ? '' : x.payTabs()}
  <div class="grid kpis">${x.tile('wallet', open ? 'Left to pay' : r ? 'This run' : 'Due now', (open || !r ? left : r.totalCents) / 100, lines.length ? nOf(new Set(lines.map((l) => l.memberId)).size, 'person', 'people') : 'Nobody due yet', null, 'money', 'usd')}${x.tile('coins', 'Your USDC on Base', usdc == null ? 'Not read' : usdc / 100, c.ok ? `Read at block ${c.block.toLocaleString('en-US')}` : esc(c.why), null, 'money', 'usd')}${x.tile('zap', 'ETH for fees', c.ok ? eth4(c.ethWei) : 'Not read', c.ok ? 'On Base, in the same wallet' : esc(c.why))}${x.tile('calendar', 'Weekly pay in all', d.plans.weeklyCents / 100, `${nOf(d.plans.people, 'person', 'people')} on a plan`, null, 'money', 'usd')}</div>
  <div class="grid split"><div class="stack">${first ? setupCard(d) : ''}
    <section class="card stack" id="run" aria-labelledby="run-h" data-live><div class="row"><h2 id="run-h">${ic('users')}Who is paid</h2><span class="sp">${r ? runChip(r.status) : ''}</span></div>
    ${notes}${lines.length ? `<div class="pr-lines">${lines.map((l) => lineRow(l, open && !live)).join('')}<div class="pr-sum"><span>Total</span><span class="mono">${usd(r ? r.totalCents : d.preview.totalCents)}</span></div></div>` : empty}
    ${main ? `<div class="pr-go">${main}<button class="btn" data-reread>${ic('refresh-cw')}Read Base again</button></div>` : ''}
    ${rolled.length ? `<h3 class="sub">${ic('clock')}Not in this run</h3><div class="list">${rolled.map((h) => `<div class="item">${x.avatar(h.member)}<span><span class="t">${esc(h.member)}</span><span class="s">${h.basis === 'referral' ? 'Referral rewards. ' : ''}${words(h.reason)}</span></span>${h.cents ? `<span class="mono">${usd(h.cents)}</span>` : ''}</div>`).join('')}</div>` : ''}</section>
    <div class="card">${x.chart('c-runs', 'Paid each week, last 8 weeks', d.series, { unit: 'usd', height: 132, emptyLine: 'Nothing paid yet. Each paid Monday adds a bar.' })}</div>
    ${hist.length ? `<div class="card"><h2>${ic('receipt')}Runs</h2><div class="scroll"><table><thead><tr><th>Monday</th><th>Status</th><th class="num">Paid</th><th class="num">People</th></tr></thead>${x.body12(hist)}</table></div>${x.moreBtn(hist.length)}</div>` : ''}
  </div><div class="stack">${first ? '' : setupCard(d)}
    <div class="card"><h2>${ic('coins')}Weekly pay</h2>${people.length ? `<div class="list">${people.slice(0, 12).join('')}</div>${people.length > 12 ? `<div class="list" data-rest hidden>${people.slice(12).join('')}</div>` : ''}${x.moreBtn(people.length)}` : x.empty('Nobody on the team yet.')}<p class="hint">Smallest payout ${usd(d.settings.minUsd * 100)}, at most ${usd(d.settings.capRunUsd * 100)} a run. <a href="/settings" data-link>Change in Settings</a>.</p></div>
  </div></div>`
}
const addDays = (d, n) => new Date(dayAt(d) + n * 86_400_000).toISOString().slice(0, 10)

/* ------------------------------------------------------------- paying --- */

/** The review in plain words, before anything is asked of the wallet. */
function review(r) {
  const d = run
  const ready = r.lines.filter((l) => l.status === 'ready')
  const changed = ready.filter((l) => l.walletChangedAt)
  const steps = d.chain.ok && BigInt(d.chain.allowanceUnits) === BigInt(r.leftCents) * 10_000n ? 1 : 2
  const dl = x.dialog(`Pay ${usd(r.leftCents)}`, `<div class="stack"><div class="list">
    <div class="item"><span class="ic">${ic('users')}</span><span><span class="t">${nOf(new Set(ready.map((l) => l.memberId)).size, 'person is', 'people are')} paid ${usd(r.leftCents)} in USDC</span><span class="s">${esc(ready.map((l) => `${l.member} ${usd(l.cents)}${l.basis === 'referral' ? ' for referrals' : ''}`).join(', '))}</span></span></div>
    <div class="item"><span class="ic">${ic('wallet')}</span><span><span class="t">From ${x.short(d.payer)}, on Base</span><span class="s">Another account in your wallet is refused</span></span></div>
    <div class="item"><span class="ic">${ic('shield-check')}</span><span><span class="t">${steps === 2 ? 'Two prompts: approve, then pay' : 'One prompt: pay'}</span><span class="s">The approval is for this exact amount and is used up by the payment</span></span></div>
    <div class="item"><span class="ic">${ic('scan')}</span><span><span class="t">Tested on Base before each prompt</span><span class="s">If the test fails, your wallet is not asked</span></span></div></div>
    ${changed.length ? `<div class="note warn">${ic('circle-alert')}<div>New wallet since the last payment: ${esc(changed.map((l) => l.member).join(', '))}. Ask them if you did not expect it.</div></div>` : ''}</div>`,
    `<button class="btn" data-x>${ic('x')}Cancel</button><button class="btn pri" data-paygo>${ic('wallet')}Pay now</button>`)
  dl.onclick = (e) => {
    if (e.target.closest('[data-paygo]')) pay(r.id)
  }
}
let paying = false
function progress(step, line, extra = '') {
  const rows = [['approve', 'Approve the exact amount'], ['send', 'Pay everyone in one transaction'], ['done', 'Read the payments on Base']]
  const at = rows.findIndex(([k]) => k === step)
  x.dialog('Paying the team', `<div class="stack" aria-live="polite"><ol class="pr-steps">${rows.map(([, l], i) => `<li class="${i < at ? 'ok' : i === at ? 'on' : ''}">${ic(i < at ? 'check' : i === at ? 'refresh-cw' : 'clock')}<span>${l}</span></li>`).join('')}</ol><p class="hint">${line}</p></div>`, extra)
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
/** Reads the open step until it is over. -> 'done' | 'stop' */
async function follow(step) {
  for (let i = 0; i < 400; i++) {
    // no open step any more: the portal closed it itself in the meantime, so its result is on the page's own read
    const round = (await api('/api/payrun/check', {})).round ?? (await api('/api/payrun')).round
    if (round?.state === 'done') return 'done'
    if (!round) return 'stop'
    if (round.state === 'failed' || round.state === 'released') {
      toast(round.note || ROUND[round.state], { kind: 'critical', ms: 9000 })
      return 'stop'
    }
    if (round.state === 'no_answer' || round.state === 'not_seen') {
      toast(`${ROUND[round.state]} You can close this step on the page once three minutes have passed.`, { kind: 'warning', ms: 9000 })
      return 'stop'
    }
    progress(step, `${ROUND[round.state]} ${x.txLink(round.txHash)} You may close this window: the portal keeps reading.`)
    await wait(3000)
    if (!paying) return 'stop'
  }
  return 'stop'
}
async function pay(id) {
  if (paying) return
  paying = true
  let paid = false
  try {
    const { eth, from } = await connect(run.payer)
    for (let n = 0; n < 6; n++) {
      progress('approve', 'Testing on Base first.')
      const a = await api(`/api/payrun/${id}/ask`, {})
      if (a.done) {
        paid = true
        break
      }
      if (a.resume) {
        if ((await follow(a.round.step)) !== 'done') return
        continue
      }
      const { round, tx } = a
      progress(round.step, `Confirm in your wallet: ${round.step === 'approve' ? `approve exactly ${usd(a.review.totalCents)}` : `pay ${usd(a.review.totalCents)} to ${nOf(a.review.persons, 'person', 'people')}`}.`)
      let hash
      try {
        const [now] = await eth.request({ method: 'eth_accounts' })
        if (!same(now, from) || !same(tx.from, from)) throw Object.assign(new Error('The account in your wallet changed. Nothing was sent.'), { code: 4001 })
        hash = await eth.request({ method: 'eth_sendTransaction', params: [{ from: tx.from, to: tx.to, data: tx.data, value: tx.value, chainId: tx.chainId }] })
      } catch (e) {
        // only the wallet's own "no" closes the step; any other error could hide a sent transaction, so Base decides
        if (e?.code === 4001) {
          await api(`/api/payrun/rounds/${round.id}/rejected`, { token: round.token })
          toast('You said no in your wallet. Nothing was sent.', { kind: 'warning' })
        } else toast('Your wallet gave an error. The portal reads Base to see if anything was sent.', { kind: 'warning', ms: 9000 })
        return
      }
      await api(`/api/payrun/rounds/${round.id}/sent`, { token: round.token, txHash: hash })
      if ((await follow(round.step)) !== 'done') return
      if (round.step === 'send') {
        x.cheer(`Paid ${usd(a.review.totalCents)}`, `${nOf(a.review.persons, 'person', 'people')}, read on Base.`)
        const v = await api(`/api/payrun/${id}`)
        if (v.run.status === 'paid') {
          paid = true
          break
        }
      }
    }
  } catch (e) {
    if (e.message !== 'signed out') toast(e.message, { kind: 'critical', ms: 9000 })
  } finally {
    paying = false
    x.closeDialog()
    // a paid run leaves the front page, so show it with its transactions
    if (paid) x.go(`/payouts/${id}`)
    else await x.render()
  }
}

function onClick(e) {
  const t = (sel) => e.target.closest?.(sel)
  let b
  if (t('[data-payer]')) return act(registerPayer, (o) => `Registered. Pay runs are paid from ${x.short(o.payer)}.`, x.render)
  if ((b = t('[data-planset]'))) return act(() => savePlan(b.dataset.planset), (o) => `Saved: ${usd(o.plan.weeklyCents)} a week`, x.render)
  if ((b = t('[data-planpause]'))) return act(() => savePlan(b.dataset.planpause, { paused: b.dataset.to === '1' }), b.dataset.to === '1' ? 'Paused. Days from now on earn nothing.' : 'The pause ended. Days count again.', x.render)
  if (t('[data-build]')) return act(() => api('/api/payrun/build', {}), 'The run is built. Check the list, then pay.', () => (location.pathname === '/payouts' ? x.render() : x.go('/payouts')))
  if ((b = t('[data-pay]'))) return review(run.run)
  if (t('[data-reread]')) return act(() => api('/api/payrun/check', {}), 'Base read just now', x.render)
  if (t('[data-follow]')) return pay(run.round.runId)
  if ((b = t('[data-release]'))) return act(() => api(`/api/payrun/rounds/${b.dataset.release}/release`, {}), 'Closed. You can pay again.', x.render)
  if ((b = t('[data-leave]'))) {
    const d = x.dialog(`Leave ${b.dataset.who} out?`, '<p>What they earned stays theirs and rolls to next Monday.</p>', `<button class="btn" data-x>${ic('x')}Cancel</button><button class="btn pri" data-leavego>${ic('check')}Leave out</button>`)
    d.onclick = (ev) => ev.target.closest('[data-leavego]') && act(() => api(`/api/payrun/lines/${b.dataset.leave}/leave`, {}), 'Left out. It rolls to next Monday.', () => (x.closeDialog(), x.render()))
  }
}

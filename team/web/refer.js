// Referrals, browser side: a person's own link and where each referral stands, and the owner's amounts and list.
// app.js owns the frame, the router and the components and hands them in through setup(). Rules: server/referrals.mjs.
let x, esc, ic, api, act, usd
export function setup(o) {
  x = o
  ;({ esc, ic, api, act, usd } = o)
  document.addEventListener('click', onClick)
}
const nOf = (n, one, many) => `${n} ${n === 1 ? one : many}`
const STAGE = {
  applied: ['Applied', '', 'clock'], approved: ['Approved', 'acc', 'check'], review: ['With the owner', 'warn', 'clock'], earned: ['Earned, next pay run', 'good', 'check'],
  paid: ['Paid', 'good', 'badge-check'], capped: ['Over this month\'s limit', '', 'clock'], refused: ['Not counted', '', 'x'], closed: ['Ended', '', 'x'],
}
const stage = (s) => `<span class="chip ${STAGE[s][1]}">${ic(STAGE[s][2])}${STAGE[s][0]}</span>`
const progress = (r, t) => (r.stage === 'applied' ? 'Waits for the owner to read the application' : r.stage === 'approved' ? `${Math.min(r.tasks, t.tasks)} of ${nOf(t.tasks, 'task', 'tasks')} approved, day ${r.days} of ${t.days}` : r.cents ? usd(r.cents) : '')
const linkRow = (label, icon, url) => `<div class="rf-link"><span class="rf-k">${ic(icon)}${label}</span><code>${esc(url)}</code><span class="rf-a">${x.copyBtn(url, 'Copy')}<button class="btn sm" data-qr="${esc(url)}">${ic('qr-code')}QR</button></span></div>`

function openSteps(t) {
  const li = (icon, b, s) => `<li>${ic(icon)}<span><b>${b}</b><small>${s}</small></span></li>`
  return `<ol class="pr-todo rf-steps">${li('share-2', 'Share your link', 'The first link somebody opens is the one that counts')}${li('badge-check', 'They apply and are approved', 'The owner reads every application')}${li('circle-check', `${nOf(t.tasks, 'approved task', 'approved tasks')} and ${nOf(t.days, 'active day', 'active days')}`, 'Then your reward is earned')}${li('wallet', `${usd(t.teammateCents)} in the next Monday run`, 'USDC on Base, to your signed wallet')}</ol>`
}

export async function pageRefer() {
  const d = await api('/api/refer')
  return d.admin ? ownerPage(d.admin) : minePage(d.mine)
}

function minePage(d) {
  const { teammate, customer, terms: t } = d.open
  const any = teammate || customer
  const has = d.teammates.length + d.customers.length > 0
  const closed = `<section class="card stack" aria-labelledby="rf-h"><div class="row"><h2 id="rf-h">${ic('users')}Bring in a teammate</h2><span class="chip sp">${ic('clock')}Not open</span></div>${x.empty('Referral rewards are not open yet. The owner sets the amounts first, and you are told here.', `<a class="btn sm" href="/share" data-link>${ic('share-2')}Your product links</a>`)}</section>`
  const mates = teammate
    ? `<section class="card stack" aria-labelledby="rf-h"><div class="row"><h2 id="rf-h">${ic('users')}Bring in a teammate</h2><span class="chip good sp">${ic('check')}${usd(t.teammateCents)} each</span></div>
    ${linkRow('Your link', 'link', d.link)}${linkRow('In Telegram', 'send', d.telegram)}${openSteps(t)}<p class="hint">Your code is <b class="mono">${esc(d.code)}</b>. At most ${usd(t.capCents)} a month for all referrals.</p></section>` : ''
  const cust = customer
    ? `<section class="card stack" aria-labelledby="rf-c"><div class="row"><h2 id="rf-c">${ic('log-in')}Bring in a customer</h2><span class="chip good sp">${ic('check')}${usd(t.customerCents)} each</span></div><p>Somebody new opens an account through your product link and really uses it once.</p><div class="row"><a class="btn" href="/share" data-link>${ic('share-2')}Your product links</a></div></section>` : ''
  const row = (r, w) => `<div class="item"><span class="ic">${ic(w === 'Teammate' ? 'user' : 'log-in')}</span><span><span class="t">${w} ${r.id}</span><span class="s">${[x.fmtDay(r.at), w === 'Teammate' ? progress(r, t) : r.cents ? usd(r.cents) : ''].filter(Boolean).join('. ')}</span></span>${stage(r.stage)}</div>`
  const rows = [...d.teammates.map((r) => [r.at, row(r, 'Teammate')]), ...d.customers.map((r) => [r.at, row(r, 'Customer')])].sort((a, b) => b[0] - a[0]).map((r) => r[1])
  return `${x.head('Referrals', any ? 'A fixed reward when somebody you bring in stays and does the work.' : 'Rewards for bringing in teammates and customers.')}
  ${any || has ? `<div class="grid kpis">${x.tile('users', 'Referred', d.teammates.length + d.customers.length, 'Teammates and customers')}${x.tile('coins', 'Earned, not paid yet', d.earnedCents / 100, 'Paid in the Monday run', null, 'money', 'usd')}${x.tile('wallet', 'Paid so far', d.paidCents / 100, 'USDC on Base', null, 'money', 'usd')}${t.capCents ? x.tile('chart-bar', 'This month', d.monthCents / 100, `Limit ${usd(t.capCents)}`, null, 'money', 'usd') : ''}</div>` : ''}
  <div class="grid ${any || has ? 'split' : ''}"><div class="stack">${any ? mates + cust : closed}</div>
  ${any || has ? `<div class="stack"><section class="card stack" aria-labelledby="rf-l"><h2 id="rf-l">${ic('users')}Your referrals</h2>${rows.length ? `<div class="list">${rows.slice(0, 12).join('')}</div>${rows.length > 12 ? `<div class="list" data-rest hidden>${rows.slice(12).join('')}</div>` : ''}${x.moreBtn(rows.length)}` : x.empty('Nobody yet. Send your link to one person you would work with.')}<p class="hint">You see where each one stands, never their name or details.</p></section>
  <div class="card">${x.chart('c-refer', 'Referrals, last 30 days', d.series, { height: 112, emptyLine: 'No referral in the last 30 days.' })}</div></div>` : ''}</div>`
}

const FIELDS = [
  ['ref_teammate_usd', 'USD per teammate', '25', '0.01'], ['ref_teammate_tasks', 'Approved tasks needed', '3', '1'], ['ref_teammate_days', 'Active days needed', '14', '1'],
  ['ref_customer_usd', 'USD per customer', '5', '0.01'], ['ref_cap_month_usd', 'Limit per person a month, USD', '250', '0.01'],
]
function ownerPage(d) {
  const o = d.open
  const s = (on, w) => `<span class="chip ${on ? 'good' : ''}">${ic(on ? 'check' : 'clock')}${w} ${on ? 'open' : 'not open'}</span>`
  const said = (r) => (r.stage === 'applied' ? 'Waits for you to read the application' : progress(r, o.terms))
  const row = (r) => `<div class="rf-row"><div class="rf-who"><b>${esc(r.referrer)}</b> ${r.kind === 'teammate' ? `brought in <b>${esc(r.who)}</b>` : `brought in a customer${r.product ? ` for ${esc(x.productName(r.product))}` : ''}`}<small>${[x.fmtDay(r.at), r.kind === 'teammate' ? said(r) : r.cents ? usd(r.cents) : ''].filter(Boolean).join('. ')}</small>${r.flags.map((f) => `<span class="rf-flag">${ic('circle-alert')}${esc(f)}</span>`).join('')}</div><div class="rf-end">${r.stage === 'review' ? `<span class="chip warn">${ic('circle-alert')}Needs your look</span>` : stage(r.stage)}${r.rewardId && ['review', 'earned', 'refused'].includes(r.stage) ? `${r.stage !== 'earned' ? `<button class="btn sm" data-refok="${r.rewardId}">${ic('check')}Count it</button>` : ''}${r.stage !== 'refused' ? `<button class="btn sm" data-refno="${r.rewardId}">${ic('x')}Refuse</button>` : ''}` : ''}</div></div>`
  const rows = d.rows.map(row)
  return `${x.head('Referrals', 'Fixed rewards for bringing in teammates and customers, paid in the Monday run.')}
  <div class="grid kpis">${x.tile('circle-alert', 'To look at', d.counts.review, d.counts.review ? 'Not paid until you decide' : 'Nothing waits for you')}${x.tile('users', 'Referrals', d.counts.total, 'All time')}${x.tile('coins', 'Earned, not paid yet', d.counts.earnedCents / 100, 'In the next Monday run', null, 'money', 'usd')}${x.tile('wallet', 'Paid', d.counts.paidCents / 100, 'All time', null, 'money', 'usd')}</div>
  <div class="grid split"><div class="stack"><section class="card stack" aria-labelledby="rf-r"><h2 id="rf-r">${ic('users')}Who brought in whom</h2>${rows.length ? `<div>${rows.slice(0, 12).join('')}</div>${rows.length > 12 ? `<div data-rest hidden>${rows.slice(12).join('')}</div>` : ''}${x.moreBtn(rows.length)}` : x.empty(o.teammate || o.customer ? 'Nobody has been referred yet.' : 'Set the amounts to open the program. Nothing is recorded before that.')}</section>
  <div class="card">${x.chart('c-refer', 'Referrals, last 30 days', d.series, { height: 112, emptyLine: 'No referral in the last 30 days.' })}</div></div>
  <div class="stack"><section class="card stack" id="rf-set" aria-labelledby="rf-s"><div class="row"><h2 id="rf-s">${ic('sliders-horizontal')}Amounts</h2></div><div class="row">${s(o.teammate, 'Teammates')}${s(o.customer, 'Customers')}</div>
  <div class="pr-form">${FIELDS.map(([k, l, ph, st]) => `<label class="f">${l}<input name="${k}" type="number" inputmode="decimal" min="0" step="${st}" placeholder="For example ${ph}" value="${d.settings[k] || ''}"></label>`).join('')}</div>
  <p class="hint">Each type opens when its amounts and the monthly limit are filled in. An empty field keeps it closed. A change counts for rewards earned from now on.</p>
  <div class="row"><button class="btn pri" data-refsave>${ic('check')}Save amounts</button></div></section></div></div>`
}

function onClick(e) {
  const t = (s) => e.target.closest?.(s)
  let b
  if (t('[data-refsave]')) return act(() => api('/api/refer/terms', x.formData(x.$('#rf-set'))), (o) => (o.teammate || o.customer ? `Saved. ${[o.teammate && 'Teammate', o.customer && 'Customer'].filter(Boolean).join(' and ')} rewards are open.` : 'Saved. The program is not open.'), x.render)
  if ((b = t('[data-refok]'))) return act(() => api(`/api/refer/rewards/${b.dataset.refok}`, { accept: true }), 'Counted. It is in the next Monday run.', x.render)
  if ((b = t('[data-refno]'))) return act(() => api(`/api/refer/rewards/${b.dataset.refno}`, { accept: false }), 'Refused. It is not paid.', x.render)
}

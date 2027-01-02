// /build-with-us, on the frame of the other Gully V3 pages (server/pages-v3.mjs page()): the brief form, what we run ourselves, how it
// goes, honest answers. Pure: the board in, the page out. The questions come from server/build-desk.mjs, so the page can offer nothing
// the server would refuse. The form itself is drawn by public/corp/build-with-us.js. No analytics and no third-party script here.
import fs from 'node:fs'
import { BUDGET, CHAINS, KEEP_DAYS, STATE, TIMING, WHAT } from './build-desk.mjs'
import { BUILD_PATH, buildOn } from './build-switch.mjs'
import { chainImg, chipOf, esc, icon, markImg, slim, statusOf } from './home-v2.mjs'
import { ptTime } from './landing-graphs.mjs'
import { leadFigure, page, sec } from './pages-v3.mjs'

// how long work takes: the services catalogue (src/terminal/catalog.ts), the same words as on /services
const WEEKS = JSON.parse(fs.readFileSync(new URL('./data/page-content.json', import.meta.url), 'utf8')).timelines

export const buildMeta = () => (!buildOn() ? { found: true, noindex: true, canonical: null, title: 'Delete a project request · Gully Labs', description: 'Open your private link to delete the request you sent us.' } : {
  found: true,
  title: 'Build with us: hire the Gully Labs team',
  description: 'Tell us what you want built: a dApp, a swap, payments, sign-in, AI or a bot. Send a short brief, pick a time for a call and get a written quote.',
  canonical: `https://gullylabs.xyz${BUILD_PATH}`,
})
const ICON = { dapp: 'layout-dashboard', token: 'coins', dex: 'arrow-left-right', payments: 'credit-card', wallet: 'fingerprint-pattern', ai: 'message-circle', bot: 'send', chain: 'server', design: 'layers', other: 'hammer' }
const CHAIN_ID = { base: 8453, bnb: 56, robinhood: 4663, ethereum: 1, arbitrum: 42161, solana: 'solana' }

/** What people ask for -> our own products that do it. Every row shows the product's own state, so a thing that is not open yet says so. */
const PROOF = [
  ['Trading', 'arrow-left-right', ['routerhouse', 'gullycore', 'peddleswap']],
  ['Payments and sign-in', 'fingerprint-pattern', ['gullypay', 'oriden', 'morionsafe']],
  ['Chains and data', 'server', ['gullyrpc', 'cairn', 'morion']],
  ['AI, apps and tokens', 'layout-dashboard', ['zayden', 'swoop', 'kre8']],
]
const STEPS = [
  ['send', 'You send the brief', 'Seven short questions. About three minutes.'],
  ['message-circle', 'We talk', 'Pick a time on this page. We ask about goals, chains, dates and budget.'],
  ['file-text', 'You get a written quote', 'What we build, what it costs and when each part is ready.'],
  ['rocket', 'We build and hand over', 'You try each part as it is done. Then code and access move to you.'],
]
const ANSWERS = [
  ['banknote', 'What does it cost?', 'We quote after a call, in writing, before any work starts. The call and the quote are free. If your budget is too small for the plan, we say so and name what fits.'],
  ['clock', 'How long does it take?', `Typically: payments ${WEEKS.payments}, an AI assistant ${WEEKS.ai}, an app ${WEEKS.apps}. Your quote has the dates.`],
  ['code-xml', 'Who owns the code?', 'You do, once it is paid. Open-source parts keep their own licence, and we list them.'],
  ['shield-check', 'Is it tested?', 'Yes. Contracts run on a test network before real money. An outside audit is a separate job by another firm, and we tell you when you need one.'],
  ['scale', 'Do you give financial advice?', 'No. We build software. We do not advise on prices, investments or law, and we never promise what a token will do.'],
  ['lock', 'Who reads my brief?', `Only our team. We keep it for ${Math.round(KEEP_DAYS / 30.4)} months after the last contact, then it is deleted. You can delete it sooner with your private link. Copies in backups go within about 8 days.`],
]

export function renderBuild(head, { doc, products }) {
  const byId = Object.fromEntries((doc?.products ?? []).map((p) => [p.id, p]))
  const ps = products.filter((p) => p.home).map((p) => ({ ...p, ...(byId[p.id] ?? {}) }))
  const find = (id) => ps.find((p) => p.id === id)
  const live = ps.filter((p) => statusOf(p) === 'live').length
  const row = (p) => {
    const f = leadFigure(p)
    const inner = `${markImg(p, 28)}<span class="pr-n"><b>${esc(p.name)}</b><small>${esc(p.line)}</small></span>${chipOf(p)}<span class="pr-f"><b class="num${f.text ? '' : ' na'}">${esc(f.text ?? '')}</b><small>${esc(f.label)}</small></span><span class="pr-s" data-s="${esc(p.id)}" aria-hidden="true"></span>`
    return p.link === false ? `<div class="pr" data-p="${esc(p.id)}">${inner}<span></span></div>` : `<a class="pr" data-p="${esc(p.id)}" href="${esc(p.href)}" target="_blank" rel="noopener">${inner}${icon('arrow-up-right', 's16')}<span class="sr">Opens in a new tab</span></a>`
  }
  const side = `<section class="pane bw" id="brief" tabindex="-1" aria-label="Your brief"><div class="bw-in" data-desk><div class="bw-load"><p class="lead">${buildOn() ? 'Seven short questions, then you pick a time for a call.' : 'Your private link deletes your request.'}</p></div><noscript><p>The form needs JavaScript. Write to <a href="mailto:team@gullylabs.xyz">team@gullylabs.xyz</a> instead.</p></noscript></div></section>`
  // switched off while requests are still kept: the private link opens this page, and it does one thing
  if (!buildOn()) return page(head, { products: ps, id: 'build', h1: 'We take no new briefs here right now', line: 'Sent one before? Your private link still deletes it.', value: live, label: 'products of our own are live today', action: { href: 'mailto:team@gullylabs.xyz', icon: 'mail', label: 'Write to us' }, side, body: '', boot: { doc: null, closed: true }, own: 'build-with-us' })
  const body = [
    sec('proof', 'We run what we build', 'These are our own products. Open any of them and try it.', `<div class="pr-grid">${PROOF.map(([t, ic, ids]) => `<section class="pane pr-area"><div class="pane-h">${icon(ic)}<h3>${t}</h3></div><div class="pr-rows">${ids.map(find).filter(Boolean).map(row).join('')}</div></section>`).join('')}</div>`, `<p class="pr-read" data-read>${doc?.generatedAt ? `Figures read at ${ptTime(doc.generatedAt)}` : 'The figures could not be read right now'}</p>`),
    sec('how', 'How it goes', 'Four steps, and you can stop after any of them.', `<ol class="bw-steps">${STEPS.map(([ic, t, s], i) => `<li class="pane"><span class="bw-sh"><span class="stepn">${i + 1}</span>${icon(ic)}</span><h3>${t}</h3><p>${s}</p></li>`).join('')}</ol>`),
    sec('answers', 'Straight answers', '', `<div class="bw-qa">${ANSWERS.map(([ic, q, t]) => `<div class="pane"><h3>${icon(ic)}${q}</h3><p>${esc(t)}</p></div>`).join('')}</div><div class="cta bw-end"><a class="btn primary" href="#brief">${icon('hammer', 's16')}Start your brief</a><a class="btn" href="mailto:team@gullylabs.xyz">${icon('mail', 's16')}team@gullylabs.xyz</a></div>`),
  ].join('\n')
  const opts = (o, pic) => Object.entries(o).map(([id, label]) => ({ id, label, ...(pic?.(id) ?? {}) }))
  const boot = {
    doc: doc ? { products: slim(doc).products.map((p) => ({ id: p.id, series: (p.series ?? []).slice(-30) })) } : null,
    ask: { what: opts(WHAT, (id) => ({ icon: ICON[id] })), chains: opts(CHAINS, (id) => (CHAIN_ID[id] ? { img: chainImg(CHAIN_ID[id]) } : { icon: id === 'own' ? 'layers' : 'circle-help' })), state: opts(STATE), budget: opts(BUDGET), timing: opts(TIMING) },
    months: Math.round(KEEP_DAYS / 30.4),
  }
  return page(head, { products: ps, id: 'build', h1: 'Tell us what you want to build', line: 'Apps, tokens, swaps, payments, sign-in, AI and bots. Built by the team behind these products.', value: live, label: 'products of our own are live today', action: { href: '#brief', icon: 'hammer', label: 'Start your brief' }, side, body, boot, own: 'build-with-us' })
}

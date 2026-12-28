// Every message @GullyLabsBot can send, held to the limits (owner 2026-12-28, "bad ux"): private 3 short lines and 5
// buttons, group one or two lines and one button, Close or Cancel last, no emoji or arrows on buttons. Blocking.
// The rule itself is scripts/lib/bot-messages.mjs; longer ones are named in scripts/lib/bot-exceptions.mjs.
//   node --test scripts/test-bot-messages.mjs
import assert from 'node:assert/strict'
import path from 'node:path'
import { test } from 'node:test'
import { tempDir } from './_temp-dir.mjs'
import { checkMessages, measure } from './lib/bot-messages.mjs'
import { findRetired } from './lib/retired-names.mjs'
import { EXCEPTIONS } from './lib/bot-exceptions.mjs'
import { countsLine, PRODUCTS } from '../server/bot-products.mjs'
import { trackedStocks } from '../server/tracker.mjs'
import * as group from '../server/telegram-group.mjs'
import * as products from '../server/telegram-products.mjs'
import * as ui from '../server/telegram-ui.mjs'
import * as apply from '../team/server/apply.mjs'
import * as applybot from '../team/server/applybot.mjs'
import * as core from '../team/server/core.mjs'
import * as ptg from '../team/server/telegram.mjs'
import * as tgbot from '../team/server/tgbot.mjs'
import * as tggroup from '../team/server/tggroup.mjs'
import { one, openDb, run } from '../team/server/db.mjs'

const msg = (where, id, v) => ({ id, where, text: v.text, keyboard: v.keyboard ?? [] })
const NOW = Date.parse('2026-12-28T18:00:00Z')
const ago = (ms) => new Date(NOW - ms).toISOString()
const LONG = 'A name that somebody gave their alert, as long as the form lets them'

/** The hub's own screens, each at its longest. */
async function hub() {
  const out = []
  const p = (id, v) => out.push(msg('private', `hub:${id}`, v))
  const stocks = trackedStocks()
  const row = (o) => ({ chain: 'robinhood', ticker: 'GOOGL', name: 'Alphabet Inc. Class A Common Stock', status: 'premium', gapPct: 13.1, fair: 1180.55, onchain: 1385.58, sessionOpen: false, asOf: ago(50 * 60_000), pool: { liquidityUsd: 50_000 }, ...o })
  p('home', ui.menuView())
  p('home:team', { text: ui.menuCaption(), keyboard: ui.TEAM_MENU_KEYBOARD })
  p('more', ui.helpView(true))
  p('products', products.productsView())
  for (const x of PRODUCTS) p(`product:${x.id}`, products.productView(x, null))
  const down = { generatedAt: ago(0), services: PRODUCTS.map((x) => ({ key: x.id, url: x.site, state: 'down', ms: null })) }
  p('status', products.statusView(null, NOW))
  p('status:down', products.statusView(down, NOW))
  p('team-off', products.teamView())
  p('holders', ui.holderMapView(['robinhood', 'bsc', 'solana']))
  p('security', ui.securityView(true))
  p('security:new', ui.securityView(false))
  p('score', ui.scoreLookupView({ key: 'base', name: 'Base' }, `0x${'ab'.repeat(20)}`))
  p('score:none', ui.scoreLookupView({ key: 'base', name: 'Base' }, null))
  const mon = { id: 'mon_abcdefghijkl', name: LONG, address: `0x${'ab'.repeat(20)}`, coveredByPlan: true, enabled: true, mutedUntil: new Date(NOW + 80_000_000).toISOString(), lastCheckedAt: ago(9e6), events: [{ at: ago(9e6), text: 'The upgrade admin of the contract changed from 0x1234…abcd to 0x5678…cdef, somebody else can change its code' }], score: '/score/base/0xabc' }
  p('monitors', ui.monitorsView({ monitors: Array.from({ length: 30 }, () => mon), limits: { max: 50, planName: 'Scale' } }, 2, NOW))
  p('monitors:none', ui.monitorsView({ monitors: [] }))
  p('monitor', ui.monitorCardView(mon, NOW))
  p('app', ui.appView('https://gullylabs.xyz/tg'))
  p('news-off', ui.announceOffView())
  p('stop', ui.stopUnlinkedView())
  p('old', ui.expiredView())
  p('stocks', ui.stocksView(stocks))
  p('chains', ui.chainPickerView(stocks))
  for (const cc of ['rh', 'bn', 'sl']) p(`grid:${cc}`, ui.gridView(cc, 1, stocks, stocks.map((s) => row({ chain: s.chain, ticker: s.ticker }))))
  p('grid:down', ui.gridView('rh', 1, stocks, null))
  const hist = Array.from({ length: 24 }, (_, i) => [NOW / 1000 - 86_400 + i * 3600 + 60, -10 + i, 185, 180])
  const card = (r, spark = null) => ui.cardView({ cc: 'rh', ticker: 'GOOGL', from: 'g1', row: r, name: r?.name, spark, now: NOW })
  p('card', card(row({}), ui.sparkline(hist, NOW)))
  p('card:none', card(null))
  for (const status of ['thin', 'feed-unreadable', 'unverified']) p(`card:${status}`, card(row({ status, gapPct: null })))
  p('pick-chain', ui.bothChainsView('NVDA', stocks.filter((s) => s.ticker === 'NVDA').map((s) => ({ chain: s.chain, row: row({ chain: s.chain }) }))))
  p('search:none', ui.searchResultsView('rh', 'zzqq', []))
  p('search:many', ui.searchResultsView('rh', 'a', stocks.slice(0, 10)))
  p('top', ui.topView(stocks.slice(0, 20).map((s) => row({ chain: s.chain, ticker: s.ticker, sessionOpen: true })), NOW))
  p('top:down', ui.topView(null))
  p('movers', ui.moversView({ byGap: stocks.slice(0, 12).map((s) => ({ chain: s.chain, ticker: s.ticker, gapChangePp: -11.5, gapNow: -12.25 })), note: null }, '24h'))
  p('movers:down', ui.moversView(null, '1h'))
  p('link', ui.linkNeededView('stk'))
  p('alert:1', ui.alertStep1View('rh', 'GOOGL', 'g1'))
  p('alert:2', ui.alertStep2View('rh', 'GOOGL', 'g1', 12.5))
  p('alert:3', ui.alertStep3View('rh', 'GOOGL', 'g1', 12.5, 'e'))
  for (const r of [{ ok: true, what: 'GOOGL on Robinhood Chain: 12.5% or more above or below the real share price' }, { ok: false, status: 403, error: 'The Free plan includes 1 alert. Upgrade for more.' }, { ok: false, status: 500 }]) p(`alert:made:${r.status ?? 'ok'}`, ui.createdView({ back: 'stk', ...r }))
  const alert = { id: 'al_abcdefghijkl', name: LONG, chain: 'robinhood', ticker: 'GOOGL', kind: 'gap', condition: { type: 'gap', pct: 12.5, direction: 'both' }, coveredByPlan: true, enabled: true, armed: false, mutedUntil: null, lastFiredAt: ago(9e6), telegram: { linked: true }, webhook: { url: 'https://x' }, deliveries: [{ ok: false, test: true, at: ago(9e6) }] }
  p('alerts', ui.myAlertsView({ alerts: Array.from({ length: 30 }, () => alert), limits: { max: 20, planName: 'Scale' } }, 2, {}, NOW))
  p('alerts:none', ui.myAlertsView({ alerts: [], limits: { max: 1, planName: 'Free' } }, 1, {}, NOW))
  p('alert-card', ui.alertCardView(alert, {}, NOW))
  p('alert-delete', ui.deleteConfirmView(alert, {}))
  p('zayden', ui.aiIntroView())
  p('zayden:answer', ui.aiAnswerView({ ok: true, answer: 'A sentence of the answer [1]. '.repeat(40), citations: [1, 2, 3].map((n) => ({ n, title: `Doc ${n}`, url: `https://docs.gullylabs.xyz/p${n}` })) }))
  p('zayden:error', ui.aiAnswerView({ ok: false, error: 'busy' }))
  const link = { address: `0x${'ab'.repeat(20)}` }
  p('settings', ui.settingsView({ link, workspace: 'A workspace with a long name of many words', notify: { telegramUsage: true }, alertsCount: 12, announce: true }))
  p('settings:new', ui.settingsView({ link: null, alertsCount: null, announce: false }))
  p('unlink', ui.unlinkConfirmView(link))
  const ev = (o = {}) => ({ kind: 'gap', chain: 'robinhood', chainName: 'Robinhood Chain', ticker: 'GOOGL', gapPct: 13.1, onchain: 1385.58, fair: 1180.55, ...o })
  const del = (o) => ui.deliveryView({ alertId: 'al_abcdefghijkl', name: null, conditionText: 'x', condition: alert.condition, events: [ev()], test: false, ...o })
  p('delivery', del({ name: LONG }))
  p('delivery:test', del({ test: true }))
  p('delivery:many', del({ name: LONG, events: Array.from({ length: 9 }, () => ev()) }))
  p('delivery:holders', del({ name: LONG, condition: { type: 'holders', above: 20 }, events: [{ kind: 'holders.alert', chain: 'robinhood', chainName: 'Robinhood Chain', token: '0xabc', symbol: 'DTC', metric: 'cluster', pct: 21.4, previousPct: 18.2, reason: 'above' }] }))
  p('news', { text: 'News '.repeat(60), keyboard: [[{ text: 'Read', url: 'https://x' }], [ui.announceOffBtn]] })
  return out
}

/** Every card of the hub in a group. */
async function groups() {
  const out = []
  for (const c of group.GROUP_COMMANDS) {
    if (c !== 'gap') out.push(msg('group', `hub:group:${c}`, await group.groupCardFor(c, '', 'GullyLabsBot')))
  }
  for (const [i, a] of ['', 'NVDA', 'NVDA rh', 'please tell me'].entries()) out.push(msg('group', `hub:group:gap:${i}`, await group.groupCardFor('gap', a, 'GullyLabsBot', async () => (a === 'NVDA rh' ? 'NVDA token is 13.10% above the real share price. The market is closed.\nInformation only, not advice.' : null))))
  return out
}

/** The team side: every screen by walking the buttons, Apply step by step, the group's cards and posts. */
async function team() {
  const out = []
  const db = openDb(path.join(tempDir('botmsg-'), 'team.sqlite'))
  core.ensureOwner(db, NOW, { sub: 'o', email: 'owner@x.org' })
  const owner = one(db, "select * from members where role = 'owner'")
  const m = core.invite(db, NOW, owner, { email: 'a@x.org', name: 'Somebody with a long name', role: 'ambassador' })
  core.memberForSignIn(db, NOW, { sub: 'a', email: 'a@x.org', emailVerified: true, name: 'Somebody' })
  ptg.link(db, NOW, m, { id: '300', username: null })
  const me = () => one(db, 'select * from members where id = ?', m.id)
  for (let i = 0; i < 14; i++) core.createTask(db, NOW, owner, { template: 'forum_post', product: 'routerhouse', title: `Task ${i} with quite a long title that says all of what there is to do in it`, ...(i % 2 ? { assigneeId: m.id } : {}) })
  for (const who of [null, me()]) {
    const seen = new Set()
    const todo = ['home', 'link', 'help', 'links', 'tut:1', 'safety', 'tasks']
    while (todo.length) {
      const r = todo.pop()
      if (seen.has(r) || /^(?:join|ap|x$)/.test(r)) continue
      seen.add(r)
      const v = tgbot.screen(db, NOW, who, r, {})
      out.push(msg('private', /^(?:mine|open|proof):/.test(r) ? `team:list:${r}` : `team:${who ? 'on' : 'off'}:${r}`, v))
      todo.push(...v.keyboard.flat().map((b) => b.callback_data ?? '').filter((d) => d.startsWith('tm:')).map((d) => d.slice(3)))
    }
    assert.ok(seen.size > 6, `walked ${seen.size}`)
  }
  // the invite card while referral rewards are open (team/server/referrals.mjs)
  core.saveSettings(db, NOW, owner, { ref_teammate_usd: 25, ref_teammate_tasks: 3, ref_teammate_days: 14, ref_cap_month_usd: 500 })
  out.push(msg('private', 'team:on:invite-open', tgbot.screen(db, NOW, me(), 'invite', {})))
  for (const c of [...tggroup.TEAM_COMMANDS.filter((x) => x !== 'teamgroup'), 'tasks', 'proof', 'pay', 'points', 'invite', 'tutorial', 'links', 'menu', 'start', 'help', 'products', 'status', 'apply', 'team', 'gap', 'gap NVDA']) for (const on of [true, false]) out.push(msg('group', `team:group:${c}:${on}`, tgbot.groupCard(`/${c}`, on)))
  out.push(msg('group', 'team:pinned', tggroup.CARD))
  out.push(msg('group', 'team:post', { text: `New task: ${'A long title '.repeat(9)}`, keyboard: [[{ text: 'Take it', url: 'https://t.me/x' }]] }))
  out.push(msg('group', 'team:news', { text: 'A title\n\nWhat a person wrote.\n\nThe team', keyboard: [[{ text: 'Open app', url: 'https://t.me/x' }]] }))

  // Apply: the real thing, one answer after another
  run(db, "insert or replace into settings (key, value) values ('apply_open', '1')")
  const user = { id: 900, username: 'ada_l', first_name: 'Ada' }
  const opt = { base: 'https://team.gullylabs.xyz', env: {}, xl: { configured: true, drop() {} }, link: ptg.link }
  const see = (r) => (out.push(msg('private', `team:${r.view.id}`, r.view)), r.view)
  const act = async (action, value = '') => see(await applybot.act(db, NOW, user, { action, value }, opt))
  const say = async (text) => see(await applybot.act(db, NOW, user, { text }, opt))
  see({ view: applybot.current(db, NOW, user, opt) })
  await act('go')
  const app = apply.forSignIn(db, NOW, { sub: 'ada', email: 'ada@x.org', name: 'Ada', ip: '9.9.9.9', device: 'ua' })
  applybot.bind(db, NOW, user.id, app.id)
  await act('go')
  await say('A name of a person with many parts to it')
  await say('Guin')
  await say('Atlantis')
  await say('Russia')
  const zone = out.at(-1).keyboard[0][0].callback_data.split(':')[3]
  await act('z', zone)
  await say('English, Portuguese and a few others that I speak well')
  for (const h of Object.keys(apply.HELP)) await act('h', h)
  await act('hd')
  await act('xt')
  await say('@ada_l')
  assert.equal(out.at(-1).id, 'team:apply:review')
  await act('ch')
  await act('b')
  await act('ok')
  assert.equal(out.at(-1).id, 'team:apply:rules')
  await act('x')
  await act('')
  await act('ok')
  await act('send')
  assert.equal(out.at(-1).id, 'team:apply:waiting')
  const why = 'The posts on the account you connected are mostly about something else, so we cannot tell how you write.'
  run(db, "update applications set status = 'rejected', reason = ?, decided_at = ? where id = ?", why, NOW, app.id)
  await act('')
  run(db, "update applications set status = 'approved', member_id = ? where id = ?", m.id, app.id)
  await act('')
  run(db, "update applications set status = 'draft', x_user_id = '1', x_handle = 'ada_l', x_shown = 'Ada_L' where id = ?", app.id)
  for (const at of ['x', 'post', 'postlink', 'wallet']) (run(db, 'update apply_tg set at = ? where tg_user_id = ?', at, '900'), see({ view: applybot.current(db, NOW, user, opt) }))
  run(db, "update applications set wallet = ? where id = ?", `0x${'ab'.repeat(20)}`, app.id)
  await act('')
  run(db, "insert or replace into settings (key, value) values ('apply_open', '0')")
  see({ view: applybot.current(db, NOW, { id: 901 }, opt) })
  const ids = new Set(out.map((x) => x.id))
  for (const s of ['start', 'closed', 'signin', 'name', 'country', 'zone', 'langs', 'help', 'x', 'x-on', 'xhandle', 'post', 'postlink', 'wallet', 'wallet-on', 'change', 'review', 'rules', 'paused', 'waiting', 'approved', 'rejected']) assert.ok(ids.has(`team:apply:${s}`), `Apply screen not seen: ${s}`)
  return out
}

test('every message is within the limits; the longer ones are named with a reason, and none of those is out of date', async () => {
  const all = [...(await hub()), ...(await groups()), ...(await team())]
  assert.ok(all.length > 120, `${all.length} messages`)
  assert.deepEqual(checkMessages(all, { exceptions: EXCEPTIONS }), [])
  assert.deepEqual(findRetired(all.flatMap((m) => [...m.text.split('\n'), ...m.keyboard.flat().map((b) => b.text)]).map((text) => ({ text }))), [], 'no retired name in any message or button')
})

test('the check itself: it catches what it is for', () => {
  const close = { text: 'Close', callback_data: 'x' }
  const ok = { id: 'a', where: 'private', text: '<b>One</b>\nTwo\n<i>Information only, not investment advice.</i>\nThree', keyboard: [[{ text: 'Go' }], [{ text: 'Back' }, { text: 'Menu' }, close]] }
  assert.deepEqual(checkMessages([ok]), [], 'the line about risk is not counted')
  assert.deepEqual(measure(ok), { lines: 3, chars: 13, buttons: 1 })
  const bad = (m, o) => checkMessages([{ ...ok, ...m }], o).join('; ')
  assert.match(bad({ text: '1\n2\n3\n4' }), /4 lines, at most 3/)
  assert.match(bad({ text: 'x'.repeat(201) }), /201 chars/)
  assert.match(bad({ keyboard: [[...'abcdef'].map((text) => ({ text })), [close]] }), /6 buttons, at most 5/)
  assert.match(bad({ keyboard: [[{ text: 'Go' }, { text: 'Stay' }]] }), /not Close or Cancel/)
  assert.match(bad({ where: 'group', keyboard: [[{ text: 'Go' }, { text: 'Stay' }], [close]] }), /2 buttons, at most 1/)
  for (const t of ['📈 Stocks', 'Open ↗', '◀', 'Next ›']) assert.match(bad({ keyboard: [[{ text: t }], [close]] }), /emoji or arrow/, t)
  assert.match(bad({}, { exceptions: { gone: { why: 'x' } } }), /no message needs it/)
  assert.match(bad({ text: '1\n2\n3\n4' }, { exceptions: { a: { lines: 4 } } }), /no reason given/)
})

test('a product count never says live: parts of an open product may not be', () => {
  for (const t of [countsLine(), products.productsView().text, products.statusView(null).text, ui.menuCaption()]) assert.doesNotMatch(t, /\d+ live/i, t)
})

// One bot, one source (owner 2026-12-28). server/data/telegram-bot.json holds what @GullyLabsBot says about itself: its
// public texts and every command list. This fails when that file names something the bot does not do, leaves out something
// it does, uses a retired name, or when the docs or the feature list say something else. And nothing may be buried: every
// screen is at most two taps from the menu, or its command is in a list, or it is named below with the reason.
//   node --test scripts/test-bot-facts.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { tempDir } from './_temp-dir.mjs'
import { findRetired } from './lib/retired-names.mjs'
import * as group from '../server/telegram-group.mjs'
import * as ui from '../server/telegram-ui.mjs'
import { productsView } from '../server/telegram-products.mjs'
import { MEMBER_COMMANDS } from '../server/telegram-team.mjs'
import { CHAT_COMMANDS, GROUP_COMMANDS } from '../team/server/botfacts.mjs'
import * as core from '../team/server/core.mjs'
import * as ptg from '../team/server/telegram.mjs'
import * as bot from '../team/server/tgbot.mjs'
import { one, openDb } from '../team/server/db.mjs'

const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')
const FACTS = JSON.parse(read('server/data/telegram-bot.json'))
const HUB = read('server/telegram.mjs')
const names = FACTS.commands.map((c) => c.command)
const does = new Map([...FACTS.commands, FACTS.groupFirst, ...FACTS.team.member, FACTS.team.portal].map((c) => [c.command, c.does]))
/** Commands that work when typed and are in no list, each with the reason. */
const TYPED_ONLY = {
  menu: 'the same card as /start; the first line of every group list',
  more: 'the older name of /products', team: 'the older name of /apply', launches: 'retired: says so and leads on',
  monitors: 'a button on Contract checks, two taps from the menu',
  points: 'the older name of /pay', teamhelp: 'Help on the team side, one tap', links: 'a button in Help on the team side',
  cancel: 'ends an open conversation; its button is under the message',
}

test('the texts: within Telegram\'s limits, plain, and with no retired name', () => {
  const description = FACTS.description.join('\n')
  assert.ok(description.length <= 512, `${description.length}`)
  assert.ok(FACTS.shortDescription.length <= 120, `${FACTS.shortDescription.length}`)
  for (const t of [description, FACTS.shortDescription]) assert.match(t, /Information only, not/, 'the line about risk stays')
  const all = JSON.stringify({ ...FACTS, note: '' })
  const said = [...FACTS.description, FACTS.shortDescription, ...does.values(), ...FACTS.commands.flatMap((c) => [c.docs, c.group ?? ''])]
  assert.deepEqual(findRetired(said.map((text) => ({ text }))), [])
  assert.doesNotMatch(all, /\p{Extended_Pictographic}/u)
  for (const [c, d] of does) {
    const n = d.split(' ').length
    assert.ok(n >= 2 && n <= 5, `/${c}: "${d}" is ${n} words`)
  }
})

test('the description says what the bot does: each claim has its screen, each main button is in it', () => {
  const text = `${FACTS.description.join(' ')} ${FACTS.shortDescription}`
  const CLAIMS = [
    [/what works now/i, 'st'], [/our products/i, 'more'], [/stock tokens/i, 'stk'], [/who holds a token/i, 'hm'], [/ask Zayden/i, 'ai'], [/Join the team/i, 'tm:join'],
  ]
  const near = new Set([...ui.MENU_KEYBOARD, ...ui.moreKeyboard()].flat().map((b) => b.callback_data))
  for (const [re, screen] of CLAIMS) {
    assert.match(text, re)
    assert.ok(near.has(screen), `${re} has no button ${screen}`)
  }
  const said = new Set(CLAIMS.map(([, s]) => s))
  for (const b of ui.MENU_KEYBOARD.flat().filter((x) => !['all', 'x'].includes(x.callback_data))) assert.ok(said.has(b.callback_data), `the description leaves out "${b.text}"`)
  // "/stop ends it" and "Alerts come only when you set them": both are real switches
  assert.match(text, /\/stop ends it/)
  assert.match(HUB, /cmd === 'stop' && priv/)
  assert.doesNotMatch(text, /never message you|live\b/i, 'not true: we do send news')
})

test('every list is made from that file, and every listed command answers', () => {
  assert.match(HUB, /BOT_DESCRIPTION = BOT_FACTS\.description\.join/)
  assert.match(HUB, /BOT_SHORT_DESCRIPTION = BOT_FACTS\.shortDescription/)
  assert.match(HUB, /setMyDescription/)
  assert.match(read('team/Dockerfile'), /COPY server\/data\/telegram-bot\.json/)
  const typed = new Set([.../PUBLIC_COMMANDS = new Set\(\[([^\]]+)\]/.exec(HUB)[1].matchAll(/'(\w+)'/g)].map((m) => m[1]))
  for (const c of ['stop', 'contact', ...MEMBER_COMMANDS]) typed.add(c)
  for (const c of new Set([...names, ...FACTS.team.private])) assert.ok(typed.has(c), `/${c} is listed and nothing answers it`)
  for (const c of typed) assert.ok(names.includes(c) || FACTS.team.private.includes(c) || TYPED_ONLY[c], `/${c} works and is in no list: list it, or name it in TYPED_ONLY`)
  // groups
  assert.deepEqual(FACTS.groupOrder, ['menu', 'products', 'status', 'apply', 'gap', 'help'])
  for (const c of FACTS.groupOrder) assert.ok(group.GROUP_COMMANDS.includes(c), `/${c} is in the group list and has no card`)
  // the team's own group, and a linked person's chat
  assert.deepEqual(GROUP_COMMANDS.map((c) => c.command), ['tasks', 'proof', 'pay', 'invite', 'tutorial', 'menu', 'help'])
  for (const c of [...GROUP_COMMANDS, ...FACTS.groupOrder.map((command) => ({ command }))]) assert.ok(bot.groupCard(`/${c.command}`, true), `/${c.command} in the team group`)
  for (const c of [...CHAT_COMMANDS, ...GROUP_COMMANDS]) assert.ok(c.description, `/${c.command} has no words`)
})

test('the start links of the group cards open what they say', async () => {
  for (const c of group.GROUP_COMMANDS) {
    const v = await group.groupCardFor(c, c === 'gap' ? 'BRK.B solana' : '', 'GullyLabsBot')
    const p = new URL(v.keyboard[0][0].url).searchParams.get('start')
    assert.match(p, /^[A-Za-z0-9_-]{1,64}$/)
    assert.ok(p === 'contact' || group.fromStart(p) || bot.startRoute(p), `${c}: ${p}`)
  }
  assert.equal(group.fromStart('gap-BRK_B-sl'), '/gap BRK.B solana')
  assert.equal(group.fromStart('go-nothing'), null)
  // the portal's cards in the team group lead to the hub's screens the same way
  for (const c of ['menu', 'products', 'status', 'gap', 'gap NVDA']) assert.ok(group.fromStart(new URL(bot.groupCard(`/${c}`, true).keyboard[0][0].url).searchParams.get('start')), c)
})

test('nothing buried: every command\'s screen, and every screen of the team side, is at most two taps from its menu', () => {
  // the hub: Home, then what Home opens (test-telegram.mjs presses every button for real and holds the same rule)
  const keys = (v) => (v.keyboard ?? v).flat().map((b) => b.callback_data).filter(Boolean)
  const one1 = keys(ui.MENU_KEYBOARD)
  const views = { more: productsView(), stk: ui.stocksView([]), all: ui.helpView(true), sec: ui.securityView(true), ai: ui.aiIntroView() }
  const two = new Set([...one1, ...one1.flatMap((r) => (views[r] ? keys(views[r]) : []))])
  assert.ok(ui.moreKeyboard().flat().some((b) => b.web_app), 'Open app is under More')
  for (const c of FACTS.commands) if (!['m', 'app'].includes(c.screen)) assert.ok(two.has(c.screen), `/${c.command}: ${c.screen} is more than two taps away`)

  // the team side, for a person on the team: Home is the button "Team" on the bot's menu
  const db = openDb(path.join(tempDir('buried-'), 'team.sqlite'))
  const now = Date.parse('2026-12-28T18:00:00Z')
  core.ensureOwner(db, now, { sub: 'o', email: 'owner@x.org' })
  const owner = one(db, "select * from members where role = 'owner'")
  const m = core.invite(db, now, owner, { email: 'a@x.org', name: 'Ada', role: 'ambassador' })
  core.memberForSignIn(db, now, { sub: 'a', email: 'a@x.org', emailVerified: true, name: 'Ada' })
  ptg.link(db, now, m, { id: '300', username: null })
  const me = one(db, 'select * from members where id = ?', m.id)
  assert.ok(keys(ui.TEAM_MENU_KEYBOARD).includes('tm:home'))
  assert.ok(keys(bot.screen(db, now, me, 'home', {})).includes('m:t'), 'and the way back')
  const depth = new Map([['home', 0]])
  for (const r of depth.keys()) for (const d of keys(bot.screen(db, now, me, r, {})).filter((x) => x.startsWith('tm:') && x !== 'tm:x').map((x) => x.slice(3))) if (!depth.has(d)) depth.set(d, depth.get(r) + 1)
  for (const r of ['tasks', 'proof:1', 'pay', 'invite', 'help', 'mine:1', 'open:1', 'wallet:1', 'fd', 'tut:1', 'links', 'safety']) assert.ok(depth.get(r) <= 2, `${r}: ${depth.get(r)} taps`)
  const STEP = /^(?:tut:[2-4]|tutend|fd:\d|fdok|wallet:[23]|t|take|takeit|pf|ps|mine|open|proof)(?::|$)/ // the next step of a flow, or a page of a list
  for (const [r, n] of depth) assert.ok(n <= 2 || STEP.test(r), `${r} is ${n} taps from the team side's home`)
  // somebody who is not on the team sees the way in, and nothing else
  assert.deepEqual(keys(bot.screen(db, now, null, 'home', {})), ['tm:join', 'm', 'tm:x'])
})

test('the docs and the feature list say the same', () => {
  const docs = read('src/docs/pages/TelegramDocs.tsx')
  assert.match(docs, /import BOT from '..\/..\/..\/server\/data\/telegram-bot\.json'/)
  assert.match(docs, /rows=\{commands\}/, 'the command table is that file')
  assert.doesNotMatch(docs, /\['\/[a-z]+'/, 'no command typed by hand')
  for (const w of [...ui.MENU_KEYBOARD, ...ui.moreKeyboard()].flat().map((b) => b.text).filter((t) => t !== 'Menu')) assert.ok(docs.includes(w), `the docs do not name "${w}"`)
  const f = read('src/content/features.ts')
  assert.ok(f.includes(`Private-chat commands: ${names.join(', ')}.`), 'src/content/features.ts: the private list')
  assert.ok(f.includes(`Groups list ${FACTS.groupOrder.slice(0, -1).join(', ')} and ${FACTS.groupOrder.at(-1)}`), 'src/content/features.ts: the group list')
})

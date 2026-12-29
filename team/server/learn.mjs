// Learn: eight short guides made of pictures of the real portal, and how far each person is in each one.
//   words     here, once. team/scripts/learn-shots.mjs opens each screen of the running portal (made-up people, both
//             themes) and takes the picture: `path` is the screen, `as` who sees it, `click` / `type` what is pressed
//             first, `at` the part the step talks about. The page draws a ring there from web/learn/shots.json.
//   kept true test-learn.mjs fails when a step has no picture, or names a button (in "quotes") the portal no longer has.
//   progress  one row per person, guide and step. A guide is done when each of its steps is. Nothing is paid for it.
// How to do each kind of work (the cards) is in guides.mjs.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { all, run } from './db.mjs'
import { canOpen, fail } from './core.mjs'

export const LESSONS = Object.freeze([
  { id: 'first-day', title: 'Your first day', icon: 'house', minutes: 2, go: ['Open Today', '/', 'home'], steps: [
    { title: 'Start on Today', text: 'The task to do next is at the top. The rest of your day is right below it.', as: 'amb', path: '/', at: '.card.next' },
    { title: 'Follow your first-day list', text: 'Each line ticks itself when you have done it.', as: 'new', path: '/', at: '.card.started' },
    { title: 'Say hello in the Team room', text: 'Ask anything there. Write @ and a name to reach one person.', as: 'amb', path: '/messages/1', at: '.cmp' },
    { title: 'Prove your wallet', text: 'On Me, sign once with the wallet you want to be paid to. Signing is free.', as: 'new', path: '/me', at: '#wallet' },
  ] },
  { id: 'take-task', title: 'Take a task', icon: 'circle-check', minutes: 3, go: ['See open tasks', '/tasks/open', 'tasks'], steps: [
    { title: 'Find one you can finish', text: 'Open Tasks, then "Open to take". Each row shows the minutes and when it is due.', as: 'staff', path: '/tasks/open', at: '.gls-vtabs a.gls-on' },
    { title: 'Take it', text: 'Press "Take it". From then on it is yours and nobody else can take it.', as: 'staff', path: '/tasks/open', at: '.tg .item.take .btn' },
    { title: 'Do the steps', text: 'Tick each step as you go. The buttons open the page the step talks about.', as: 'staff', path: '/tasks', click: 'main [data-task]', at: 'dialog .ticks' },
    { title: 'Send it in', text: 'Fill in what it asks for, then press "Send for review".', as: 'staff', path: '/tasks', click: 'main [data-task]', at: 'dialog .df .btn.pri' },
    { title: 'Read the answer', text: '"Approved" means done. A task that is sent back has the reason in it: fix that and send it again.', as: 'staff', path: '/tasks', at: 'main .card .list' },
  ] },
  { id: 'share', title: 'Share kit and your own link', icon: 'share-2', minutes: 3, go: ['Open the Share kit', '/share', 'share'], more: 'share', steps: [
    { title: 'You have your own links', text: 'One for each product. Clicks and sign-ups from it are counted for you.', as: 'amb', path: '/share', at: '.slinks .srows > :first-child' },
    { title: 'Copy the link', text: 'Use this link in your post, not the plain address of the product.', as: 'amb', path: '/share', at: '.slinks .srows > :first-child [data-copy]' },
    { title: 'Pick a banner or a text', text: 'Use the file as it is: no new colours, no cut logo.', as: 'amb', path: '/share', at: 'main .item:has(.post)' },
    { title: 'Say who you are, then send the link', text: 'Write "I work with Gully Labs" in the post. Tick the box and send the link of the post.', as: 'staff', path: '/tasks/open', take: 'post', at: 'dialog #proof .tickbox' },
  ] },
  { id: 'listing', title: 'List a product on a directory', icon: 'globe', minutes: 4, go: ['See the First 50', '/listings?show=first', 'listings'], more: 'listing', steps: [
    { title: 'Pick a site', text: 'Open Listings, then "First 50". Best sites first. Press a product that is not listed there yet.', as: 'staff', path: '/listings?show=first', at: '.f50 li' },
    { title: 'Read what the site wants', text: 'Cost, rules and time are here, with the page we read them on. Then press "Take it".', as: 'staff', path: '/listings?show=first', click: '.f50 [data-lstart].todo', at: 'dialog .kmeta' },
    { title: 'Copy the kit', text: 'Copy each field as it is and download the official logo. Do not write your own numbers.', as: 'staff', path: '/listings?show=first', click: '.f50 [data-lstart].todo', step: 1, at: 'dialog .kfs' },
    { title: 'Submit it yourself', text: 'Open the site and sign up in your own name. The portal never submits for you.', as: 'staff', path: '/listings?show=first', click: '.f50 [data-lstart].todo', step: 2, at: 'dialog .kpane .btn.pri' },
    { title: 'Paste the public link', text: 'When the page is up, paste its link. The portal opens it and looks for the name and our site.', as: 'staff', path: '/listings?show=first', click: '.f50 [data-lstart].todo', step: 3, at: 'dialog #lurl' },
  ] },
  { id: 'telegram', title: 'Answer from Telegram', icon: 'send', minutes: 2, go: ['Connect Telegram', '/me#telegram', 'messages'], steps: [
    { title: 'Connect it once', text: 'On Me, press "Connect Telegram". Use the Telegram app, not Telegram in a browser.', as: 'amb', path: '/me', at: '#telegram' },
    { title: 'Check that it is linked', text: 'The bot answers "Linked" in the chat, and this page says it too. Alerts can be switched off here.', as: 'linked', path: '/tg', at: '.card .item' },
    { title: 'Read what comes in', text: 'Announcements and messages reach you in Telegram, and stay here too.', as: 'amb', path: '/announcements', at: '.news' },
    { title: 'Answer in the portal', text: 'Press "Open in the team portal" under the message and write here. Nobody reads what you send to the bot.', as: 'amb', path: '/messages/1', at: '.cmp' },
  ] },
  { id: 'honest', title: 'Post honestly', icon: 'users', minutes: 2, go: ['See good examples', '/learn/work', 'learn'], more: 'forum', steps: [
    { title: 'Say you work with us', text: 'Write "I work with Gully Labs" in the post itself, every time. Not only in your profile.', as: 'amb', path: '/learn/work', at: '.hrules > div:nth-child(1)' },
    { title: 'Never ask for likes or votes', text: 'No likes, follows, reposts or votes, in public or in private. Sites remove products for it.', as: 'amb', path: '/learn/work', at: '.hrules > div:nth-child(2)' },
    { title: 'Nothing about price or profit', text: 'Say what a product does today. Never what a token will be worth, and never that it is audited.', as: 'amb', path: '/learn/work', at: '.hrules > div:nth-child(3)' },
    { title: 'Read the rules of the site', text: 'Some sites do not allow posts about your own product. Listings marks them "No self-promotion".', as: 'staff', path: '/listings?show=noads', at: '.lrow .chip.promo' },
  ] },
  { id: 'points', title: 'Points and pay', icon: 'coins', minutes: 2, go: ['Open Points and pay', '/points', 'points'], alt: ['Open Me', '/me#wallet', 'home'], steps: [
    { title: 'Approved work earns points', text: 'Only approved work and verified sign-ups count. Clicks alone do not.', as: 'amb', path: '/points', at: '.kpis .tile' },
    { title: 'They wait first', text: 'New points are on hold for some days, so fake sign-ups can be found. This page shows how long.', as: 'amb', path: '/points', at: '.kpis .split-t' },
    { title: 'What has to be done first', text: 'Each line shows what is still open before payouts start. Your points keep counting meanwhile.', as: 'amb', path: '/points', at: '.pstat' },
    { title: 'Paid to your own wallet', text: 'Pay goes only to the wallet you signed with. Employees have a monthly amount on Me in place of points.', as: 'amb', path: '/points', at: '#wallet, .side .card:nth-child(2)' },
  ] },
  { id: 'safe', title: 'Stay safe from scams', icon: 'shield-check', minutes: 2, go: ['Message a lead', '/messages', 'messages'], steps: [
    { title: 'Check where you sign in', text: 'The portal is team.gullylabs.xyz and sign-in is Oriden. Close any other page that asks you to sign in.', as: null, path: '/signin', at: '.sso' },
    { title: 'Never give your recovery phrase', text: 'No lead, no support and no bot ever needs it, or a private key. The portal refuses to send one.', as: 'amb', path: '/messages/1', type: ['.cmp textarea', Array(11).fill('abandon').concat('about').join(' ')], at: '.cmp' },
    { title: 'Nobody asks you to pay', text: 'You never send money to get paid. Pay goes to your proved wallet, and nowhere else.', as: 'amb', path: '/me', at: '#wallet' },
    { title: 'Not sure? Ask here first', text: 'Anyone can copy a name and a picture. Before you open a link or a file, ask a lead in Messages.', as: 'amb', path: '/messages', at: 'main .card' },
  ] },
])

export const SHOTS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '../web/learn')
let shots = null
/** { "<guide>-<n>": { w, h, box: [left, top, width, height] in per cent } }, written by learn-shots.mjs. */
export function shotList(dir = SHOTS_DIR) {
  if (!shots) {
    try {
      shots = JSON.parse(fs.readFileSync(path.join(dir, 'shots.json'), 'utf8')).shots
    } catch {
      shots = {}
    }
  }
  return shots
}

/** For the page: every guide with its pictures, what this person has done, and the one to do next. */
export function learn(db, me) {
  const rows = all(db, 'select lesson, step from learn_steps where member_id = ?', me.id)
  const s = shotList()
  const list = LESSONS.map((l) => {
    const done = rows.filter((r) => r.lesson === l.id && r.step < l.steps.length).map((r) => Number(r.step)).sort((a, b) => a - b)
    const go = canOpen(me, l.go[2]) ? l.go : l.alt ?? null
    return { id: l.id, title: l.title, icon: l.icon, minutes: l.minutes, more: l.more ?? null, go: go && { label: go[0], href: go[1] }, done, finished: done.length === l.steps.length,
      steps: l.steps.map((x, i) => ({ title: x.title, text: x.text, shot: s[`${l.id}-${i + 1}`] ?? null })) }
  })
  return { lessons: list, done: list.filter((l) => l.finished).length, next: list.find((l) => !l.finished)?.id ?? null }
}
/** This person has seen one step. Twice is once. */
export function seen(db, now, me, body) {
  const l = LESSONS.find((x) => x.id === body.lesson) ?? fail(404, 'not_found', 'No such guide.')
  const step = Number(body.step)
  if (!Number.isInteger(step) || step < 0 || step >= l.steps.length) fail(400, 'bad_step', 'No such step.')
  run(db, 'insert or ignore into learn_steps (member_id, lesson, step, done_at) values (?,?,?,?)', me.id, l.id, step, now)
  return learn(db, me)
}

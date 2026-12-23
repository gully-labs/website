// The "How to" cards: one per kind of work, in plain words. What to do, a good example, what comes back, how long. Every
// task links to its own card (guideOf). {product} and {site} are filled from the registry, never typed here.
import { all, one, run } from './db.mjs'
import { audit } from './core.mjs'
import { productById } from './products.mjs'
import { STARTER } from './starter.mjs'

/** The rules, shown on top of the page. The portal also refuses tasks that break them (taskrules.mjs). */
export const RULES = Object.freeze([
  ['users', 'Say you work with us', 'Write "I work with Gully Labs" in the post itself, every time.'],
  ['x', 'Never ask for likes, follows, reposts or votes', 'Not in public, not in private, and not in return for yours.'],
  ['trending-up', 'No promises about price or profit', 'Say what a product does today. Nothing about what a token will be worth.'],
  ['shield-check', 'Never write "audited"', 'If somebody asks about security, send them to the docs.'],
])

export const GUIDES = Object.freeze([
  { id: 'listing', title: 'Listing', icon: 'globe', minutes: '15 to 20 minutes',
    steps: ['Open the listing kit from your task.', 'Sign up on the site in your own name, with one account.', 'Copy each field from the kit and add the official logo file.', 'Send the link of the public page once it is up.'],
    good: 'The page shows the name {product}, the text from the kit and a link to {site}.',
    bad: ['A link to a draft or to a page only you can open', 'Words or numbers that are not in the kit', 'A logo that was redrawn or recoloured'] },
  { id: 'forum', title: 'Forum answer', icon: 'message-circle', minutes: 'About 25 minutes',
    steps: ['Find a recent question where the product is a fair answer.', 'Answer the question first, in your own words.', 'Say "I work with Gully Labs" and add the product link once.', 'Send the link of your answer.'],
    good: '"To compare routes before you swap, look at the quote from each venue, not only the last price. I work with Gully Labs, and our router shows them side by side: {site}"',
    bad: ['The same text on two sites', 'An answer that does not help without the link', 'No word about who you work with'] },
  { id: 'phone', title: 'Phone test', icon: 'smartphone', minutes: '20 to 30 minutes',
    steps: ['Open the site on your phone, signed out.', 'Do the first thing a new person would do.', 'Write down what was slow, broken or unclear, and on which page.', 'Add one screenshot and send it.'],
    good: '"{site}, Swap page: the amount field hides behind the keyboard on my phone. I had to close the keyboard to press the button."',
    bad: ['"All good" with nothing about what you did', 'A screenshot from a computer', 'A screenshot that shows your balance, email or name'] },
  { id: 'docs', title: 'Docs check', icon: 'book-open', minutes: '20 to 45 minutes',
    steps: ['Open the page and follow each step as written.', 'Check names, links and numbers against the live product.', 'Write the wrong line and the right words next to it.', 'Send your note with the page address.'],
    good: '"Page Fees, third line: the link opens an old page. It should open {site}."',
    bad: ['"The docs are fine" without the pages you read', 'A new number without where you read it', 'Changes of taste, such as another word for the same thing'] },
  { id: 'tutorial', title: 'Tutorial draft', icon: 'pencil', minutes: '45 to 60 minutes',
    steps: ['Pick one thing a person can do with the product today.', 'Do it yourself and take a real screenshot of each step.', 'Write one short line under each picture.', 'Send the link of the draft. It goes out after it is read.'],
    good: 'Five pictures, one line each, and the last one shows the finished result. The first line says who it is for.',
    bad: ['Mock-ups or sample numbers', 'Steps for something that is not open yet', 'Balances, emails or names in a picture'] },
  { id: 'seo', title: 'SEO fix', icon: 'search', minutes: 'About 45 minutes',
    steps: ['Open the page and read its title and description in the search results.', 'Write a title and a description that say what the page is.', 'Check that the share picture loads.', 'Send the link of the page, or of your list of fixes.'],
    good: '"Page {site}. The title says only Home. New title: {product}, and in a few words what a person can do there."',
    bad: ['Titles stuffed with search words', '"Best" or "cheapest" in a title', 'A comparison you did not check yourself'] },
  { id: 'partner', title: 'Partner message', icon: 'mail', minutes: '45 to 60 minutes',
    steps: ['Pick a team with a real reason to use the product.', 'Read what they do, then write about their project first.', 'Say "I work with Gully Labs" and ask one clear question.', 'Note who you wrote to, why, and what they said.'],
    good: '"Hi, I work with Gully Labs. Your wallet shows swaps from one venue. Would a quote from several help your users? The docs are linked on {site}."',
    bad: ['The same message sent to a list of people', 'A second message when nobody answered', 'A promise we did not agree on'] },
  { id: 'onchain', title: 'On-chain task', icon: 'link', minutes: 'About 10 minutes',
    steps: ['Prove your wallet on the Me page first. It is free.', 'Do the action from that wallet, with a small amount.', 'Copy the transaction hash from your wallet.', 'Paste it in the task. The portal reads it on chain.'],
    good: 'One finished transaction from your own wallet, sent after the task was made. The task turns to Verified.',
    bad: ['A transaction from another wallet', 'A transaction that failed or is older than the task', 'A screenshot in place of the hash'] },
  { id: 'groups', title: 'Answers in our groups', icon: 'message-circle', minutes: 'About 15 minutes',
    steps: ['Read every question since the last round.', 'Answer in plain words with a link to the right docs page.', 'Pass anything about money or a lost account to a lead.', 'Note how many you answered and what came up twice.'],
    good: '"Answered six. Two people asked where to find the fees, so that page needs a clearer link."',
    bad: ['A guess where you were not sure', 'Asking anybody for a key or a recovery phrase', 'No count of what you answered'] },
  { id: 'share', title: 'Post with your own link', icon: 'share-2', minutes: 'About 15 minutes',
    steps: ['Pick a banner or text in the Share kit.', 'Write the post in your own words.', 'Say "I work with Gully Labs" and add your own link.', 'Send the link of the post.'],
    good: '"I work with Gully Labs. This is the page I use to compare quotes before a swap: {site}"',
    bad: ['Asking people to share the post', 'A changed logo or banner', 'A post you delete afterwards'] },
  { id: 'report', title: 'Check and report', icon: 'eye', minutes: '5 to 45 minutes',
    steps: ['Open the pages named in the task.', 'Go through them one by one.', 'Note what you found, with the page and the number you saw.', 'Send the note.'],
    good: '"Checked 12 listings: 9 are up, 2 wait for an answer, 1 wants a bigger logo."',
    bad: ['"Done" without what you found', 'A number from memory', 'A page skipped without saying so'] },
])

const BY_KEY = { walk: 'phone', clip: 'tutorial', tutorial: 'tutorial', answer: 'forum', docs: 'docs', listings: 'listing', seo: 'seo', outreach: 'partner', 'groups-am': 'groups', 'groups-pm': 'groups', mentions: 'groups' }
const BY_WORK = { phone: 'phone', docs: 'docs', listing: 'listing', seo: 'seo', tutorial: 'tutorial', partners: 'partner' }
const BY_TYPE = { listing: 'listing', submission: 'listing', forum_post: 'forum', social_share: 'share', seo_fix: 'seo', core_launch: 'onchain', rh_swap: 'onchain', core_liquidity: 'onchain', kre8_launch: 'onchain' }
const keys = new WeakMap()
/** The card of a task: by the routine that made it, then by its type and the proof it needs. */
export function guideOf(db, t) {
  const work = /^launch:[^:]+:([a-z]+):/.exec(t.routine_key ?? '')?.[1]
  if (work) return BY_WORK[work] ?? 'report'
  if (BY_TYPE[t.template]) return BY_TYPE[t.template]
  // the starter keys never change, so they are read once per database
  let m = keys.get(db)
  if (!m || (t.routine_id && !m.has(t.routine_id))) keys.set(db, (m = new Map(all(db, 'select id, key from routines').map((r) => [r.id, r.key]))))
  // a product that is not open yet turns posting and writing work into a read of its page
  if (/not open yet|says Soon|a reader would ask/.test(t.title)) return t.proof_need === 'shot' ? 'phone' : 'docs'
  return BY_KEY[m.get(t.routine_id)] ?? (t.proof_need === 'shot' ? 'phone' : 'report')
}
export const starterGuide = (key) => BY_KEY[key] ?? 'report'
export const STARTER_KEYS = STARTER.map((r) => r.key)

/** For the page: the cards with a real product filled in. */
export function guides() {
  const p = productById('routerhouse')
  const fill = (s) => s.replaceAll('{product}', p.name).replaceAll('{site}', new URL(p.url).hostname)
  return { rules: RULES.map(([icon, title, text]) => ({ icon, title, text })), cards: GUIDES.map((g) => ({ ...g, good: fill(g.good) })) }
}

/* ------------------------------------------------------------------- practice --- */

/**
 * The last step of the first day: one small task to learn the form. It is approved when it is sent, earns no points, is
 * never paid, and exists once per person.
 */
export function practiceTask(db, now, actor) {
  const key = `practice:${actor.id}`
  if (run(db, "insert or ignore into tasks (template, title, product, details, assignee_id, created_by, created_at, routine_key, period, minutes, proof_need) values ('team_work', 'Practice: send in one small thing', 'gullylabs', ?, ?, ?, ?, ?, 'practice', 5, 'note')",
    'Open Tasks and look at what is open to take today.\nPick the one you would like to do first.\nNote here which one it is and why. Two sentences are enough.', actor.id, actor.id, now, key).changes) audit(db, now, actor.id, 'practice.start', null)
  return { id: one(db, 'select id from tasks where routine_key = ?', key).id }
}

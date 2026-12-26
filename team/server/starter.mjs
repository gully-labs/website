// The starter routines (owner 2026-12-22: "we need marketing and task done daily"). Added once, by key, on the first
// start that has this file; a routine that is already there is never touched, so the owner's edits stay. {product} and
// {site} are filled in from the registry. The soon_ texts are used while a product is not open to the public yet.
// links: the page each step opens, one entry per line of its steps (steplinks.mjs knows the places; null = no button).
const ALL = 'owner,lead,staff,seo,ambassador'
const POSTS = 'Open the drafts waiting for a yes, in Telegram or in the product admin.\nRead each one: is every fact true today, does the link open, is the picture the right one.\nApprove it, or send it back with one line on what to fix.\nRouterHouse drafts run out if nobody answers in time, so start with those.\nNote here how many you approved and how many you sent back.'
const daily = (key, r) => ({ key, days: 'daily', weekday: 5, copies: 1, product: '*', template: 'team_work', proof: 'note', posts: 0, strict: 0, soon_title: '', soon_steps: '', links: [], soon_links: [], ...r })
const weekly = (key, weekday, r) => ({ ...daily(key, r), days: 'weekly', weekday, due_time: r.due_time ?? '17:00' })

export const STARTER = Object.freeze([
  daily('posts-9am', { title: 'Approve the 9 AM posts', product: 'gullylabs', who: 'owner,lead', due_time: '08:45', minutes: 5, strict: 1, steps: POSTS }),
  daily('posts-1pm', { title: 'Approve the 1 PM posts', product: 'gullylabs', who: 'owner,lead', due_time: '12:45', minutes: 5, strict: 1, steps: POSTS }),
  daily('posts-5pm', { title: 'Approve the 5 PM posts', product: 'gullylabs', who: 'owner,lead', due_time: '16:45', minutes: 5, strict: 1, steps: POSTS }),
  daily('groups-am', { links: ['groups'], title: 'Answer questions in our groups, morning', product: 'gullylabs', who: 'owner,lead,staff', due_time: '10:30', minutes: 15, posts: 1,
    steps: 'Open each of our own Telegram and Discord groups.\nAnswer every open question in plain words, with a link to the docs page that covers it.\nIf you do not know, say so and pass it to a lead.\nNote here how many you answered and any question that came up twice.' }),
  daily('groups-pm', { links: ['groups'], title: 'Answer questions in our groups, evening', product: 'gullylabs', who: 'owner,lead,staff', due_time: '18:00', minutes: 15, posts: 1,
    steps: 'Open each of our own Telegram and Discord groups again.\nAnswer what came in since the morning, and check that the morning answers settled it.\nNote here how many you answered and what is still open.' }),
  daily('listings', { links: ['kit'], title: 'Submit one listing', template: 'listing', who: 'owner,lead,staff,seo', due_time: '17:00', minutes: 20, copies: 3, proof: 'link',
    steps: 'Open the listing kit and copy each field as it is.\nUse your own account on the site. One account, in your own name.\nPaste the link of the listing when it is in.' }),
  daily('walk', { links: ['site'], soon_links: ['site'], title: 'Walk {product} on a phone as a new user', who: ALL, due_time: '16:00', minutes: 20, copies: 2, proof: 'shot',
    steps: 'Open {site} on your phone, signed out.\nDo the first thing a new person would do, start to finish.\nWrite down anything slow, broken or unclear, with the page it was on.\nAdd a screenshot of the worst one, or of the last screen if all of it worked.',
    soon_title: 'Check what {product} says while it is not open yet', soon_steps: 'Open {site} on your phone.\nCheck that anything not open yet is marked Soon, and that every link works.\nWrite down any line that says more than what is there today.\nAdd a screenshot.' }),
  daily('answer', { links: [null, 'site'], soon_links: ['site'], title: 'Answer one question about what {product} does', template: 'forum_post', who: 'owner,lead,staff,ambassador', due_time: '17:00', minutes: 25, proof: 'link', posts: 1,
    steps: 'Find one recent question on a forum you already use, where {product} really is a fair answer.\nAnswer the question itself first, in your own words. Add {site} once, where it helps.\nIf our product does not fit, answer without it and pick another question for this task.\nOne answer on one site. Never the same text twice.',
    soon_title: 'Read the {product} page and list what a reader would ask', soon_steps: 'Read {site} from top to bottom.\nWrite three questions a new reader would have that the page does not answer.\nIt is not open yet, so nothing is posted anywhere for this one.' }),
  daily('mentions', { links: ['mentions'], title: 'Reply to mentions on X from the brand account', product: 'gullylabs', who: 'owner,lead,staff', due_time: '15:00', minutes: 15, posts: 2,
    steps: 'Open the mentions of our product accounts on X.\nReply to real questions and bug reports in plain words. Leave spam alone.\nPass anything about money or a lost account to a lead.\nNote here how many you answered, with a link to one, or that there were none.' }),
  daily('docs', { links: ['docs'], soon_links: ['docs'], title: 'Read one docs page of {product} and correct it', who: 'owner,lead,staff,seo', due_time: '17:00', minutes: 20,
    steps: 'Pick a docs page of {product} nobody has read lately. If it has no docs yet, use {site}.\nTry each step on the page. Check names, links and numbers against the live product.\nFix what you can, or write the exact line and the right words for whoever can.\nNote here the page and what changed.',
    soon_title: 'Read one page of {product} and check it says Soon', soon_steps: 'Pick a page of {site} or its docs.\nCheck names and links, and that nothing sounds open that is not.\nNote here the page, the line and the right words.' }),
  daily('numbers', { links: [['page:week', 'page:share'], null, 'page:share'], title: "Check yesterday's links and sign-ups", product: 'gullylabs', who: 'owner,lead,staff,seo', due_time: '11:00', minutes: 10,
    steps: "Open Weekly and Share kit.\nCompare yesterday's clicks and sign-ups with the day before.\nOpen three links we posted yesterday and check they land on the right page.\nNote here what moved and any link that is dead." }),

  weekly('plan', 1, { links: ['page:week'], title: 'Pick the product of the week', product: 'gullylabs', who: 'owner,lead', due_time: '12:00', minutes: 30,
    steps: "Read last week's results in Weekly.\nPick one product for this week and one thing people should learn about it.\nCheck who has time and who takes what.\nNote here the product, the reason and the one number to watch." }),
  weekly('profiles', 1, { links: ['socials', 'page:brand'], title: 'Check every social profile against the registry', product: 'gullylabs', who: 'owner,lead,staff,seo', minutes: 30,
    steps: 'Open each of our profiles: X, Telegram, Discord, YouTube, GitHub and the rest.\nCheck the name, the logo and every link against the Brand library.\nNote here each one that is wrong and what it should say.' }),
  weekly('outreach', 2, { title: 'Write to five partners or builders', product: 'gullylabs', who: 'owner,lead,staff', minutes: 45, posts: 1,
    steps: 'Pick five people or teams with a real reason to use the product of the week.\nWrite to each one by hand, one at a time, about their own project.\nStop at one message each unless they answer.\nNote here who you wrote to and what they said.' }),
  weekly('competitors', 2, { title: 'See what others like {product} shipped', who: 'owner,lead,staff,seo', minutes: 30,
    steps: 'Pick three products that do the same job as {product}.\nRead what they changed in the last week: features, prices, docs.\nNote here what is worth learning from, each with its link and the date you read it.' }),
  weekly('tutorial', 3, { links: [null, 'app'], soon_links: ['site'], title: 'Draft one tutorial or thread for {product}', who: 'owner,lead,staff,ambassador', minutes: 45, proof: 'link',
    steps: 'Pick one thing a person can do with {product} today.\nDo it yourself and take real screenshots of each step.\nWrite the draft from those screens. Nothing made up, no sample numbers.\nSend the link of the draft. It goes out after a lead reads it.',
    soon_title: 'Draft a short note on what {product} will do', soon_steps: 'Read {site}.\nWrite five plain sentences: what it is for, who it is for, and that it is not open yet.\nPut the draft in the note.' }),
  weekly('listing-status', 3, { links: ['page:listings'], title: 'Check the listings we sent in', product: 'gullylabs', who: 'owner,lead,staff,seo', minutes: 20,
    steps: 'Open Listings and look at the ones waiting for an answer.\nOpen each site: is it live, refused, or do they want something from us.\nPaste the link of any that went live.\nNote here what changed.' }),
  weekly('seo', 4, { links: ['page:seo'], soon_links: ['site'], title: 'Three page fixes and one guide for {product}', template: 'seo_fix', who: 'owner,lead,staff,seo', minutes: 45, proof: 'link',
    steps: 'Open SEO and finish three open page fixes for {product}. Add its main page first if none is there.\nWrite or improve one guide or comparison page. Compare only what you checked yourself, with the date.\nSend the link of the page or the draft.',
    soon_title: 'Check how the {product} page looks in search', soon_steps: 'Check the title, the description and the share picture of {site}.\nCheck that they say it is not open yet.\nNote here what is wrong and the right words.' }),
  weekly('clip', 4, { links: ['app'], soon_links: ['site'], title: 'Record one short clip of {product}', who: 'owner,lead,staff,ambassador', minutes: 40, proof: 'link',
    steps: 'Pick one thing {product} does in under 30 seconds.\nRecord the real screen. No mock-ups and nobody else in the picture.\nHide wallet balances, emails and names.\nSend the link of the file. It goes out after a lead sees it.',
    soon_title: 'Collect real screens of {product} for later', soon_steps: 'Open {site} and save three clean screenshots that show what is there today.\nNote here where you put them.' }),
  weekly('interview', 5, { title: 'Talk to one real user', product: 'gullylabs', who: 'owner,lead,staff', due_time: '15:00', minutes: 30,
    steps: 'Ask one person who used a product of ours for 15 minutes of their time.\nAsk what they were trying to do, where they got stuck and what they use today.\nNote here what they said in their own words. Leave out their name and contact.' }),
  weekly('results', 5, { links: ['page:week', null, 'page:routines'], title: "Write down the week's results", product: 'gullylabs', who: 'owner,lead', minutes: 30,
    steps: 'Open Weekly and read done and missed for each product and person.\nWrite three lines: what worked, what did not, what to stop.\nSwitch off or change any routine nobody could finish.\nNote here the three lines.' }),
])

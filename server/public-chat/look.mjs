// What @GullyLabsBot says in the public chat and in the join check: each first message has its own short video and one reason to go on
// (owner 2026-12-29: "we always need animated video and marketing text like all bots"; welcome video 1, the owl). The videos and their
// still pictures are assets/tg/s-*.mjs|.jpg, made from our live sites and the kit. tg-chat-cards.mjs asks for these; @routerhousebot has
// no LOOK and keeps the plain cards. Every line here was read on that product's own site on 2026-12-29.
const btn = (text, callback_data, style = null) => ({ text, callback_data, ...(style ? { style } : {}) })
const MAIN = 'primary'
const three = (l) => l.reduce((r, b, i) => (i % 3 ? r.at(-1).push(b) : r.push([b]), r), [])

const welcome = (K) => ({
  banner: 's-welcome',
  text: `<b>Welcome to Gully Labs</b>\nSwap tokens, take stablecoin payments, or read a transaction before you sign it. Ask the people who build it.\n\nFirst 24 hours: text only.\n${K.NEVER_FIRST}`,
  buttons: [[btn('🧩 Find my product', 'gl:p', MAIN)], [btn('📜 Rules', 'gl:u'), btn('🛟 Help', 'gl:h')], [{ text: '📣 News', url: K.NEWS_URL }, { text: '🏠 Website', url: K.site }]],
})
/** what a person wants to do -> the product for it */
const WANTS = [['🔁 Swap tokens', 'routerhouse'], ['👀 Before I sign', 'zayden'], ['💵 Get paid', 'tendra'], ['🔑 Sign people in', 'oriden'], ['⚡ Read a chain', 'railhaus'], ['📈 Read prices', 'cairn'], ['📢 Advertise', 'swoop-ads'], ['🚀 Launch a coin', 'gully-core']]
/** only products that are live: one that is not is on the full list, where it says so */
const wants = (K) => WANTS.filter(([, id]) => K.PRODUCTS.some((p) => p.id === id && p.state !== K.COMING_SOON))

export const LOOK = {
  welcome,
  hello: (K) => {
    const c = welcome(K)
    return { ...c, buttons: [...c.buttons.slice(0, 2), [K.REPORT]] }
  },
  products: (K) => ({
    banner: 's-products',
    text: '<b>What do you want to do?</b>\nTap it and I open the right product.',
    buttons: [...K.pairs(wants(K).map(([text, id]) => btn(text, `gl:p:${id}`))), [btn('🧩 All products', 'gl:m'), K.REPORT]],
  }),
  help: (K) => ({
    banner: 's-help',
    text: '<b>Stuck? Ask in <a href="https://t.me/GullyLabsChat">our chat</a>.</b>\nName the product, say what you did and what you saw.\nNever post a private key or a seed phrase.',
    buttons: [...three(wants(K).map(([, id]) => btn(K.PRODUCTS.find((p) => p.id === id).name, `gl:h:${id}`))), [btn('🧩 All products', 'gl:m'), K.REPORT]],
  }),
  /** the check: the caller adds the six pictures */
  check: (ask, { again = false, waiting = false } = {}) => ({
    banner: 's-check',
    text: `<b>One tap and you’re in</b>\n${again ? 'That was not it. ' : waiting ? 'Your request is still open. ' : 'Ask the people who build our swaps, payments, sign-in and price feeds.'}\n\nTap the ${ask} below.\n\nNo wallet, no login code, no download. If something asks for one, it is not us.`,
  }),
  joined: { banner: 's-check', text: '<b>You’re in.</b>\nSay hello and tell us what you want to do. For your first 24 hours: text only.\nWe never message you first and never ask for your keys.' },
  more: {
    u: (K) => ({
      text: `<b>Rules</b>\n1. Ask in public. ${K.NEVER_FIRST}\n2. Be kind.\n3. No ads and no invites to other groups.\n4. First 24 hours: text only.\n5. Never post a private key or a seed phrase.\n\nFour removed messages in a day: muted for an hour. A scam: muted for a day. A second scam: banned.`,
      buttons: [[btn('🧩 Products', 'gl:p'), K.REPORT]],
    }),
    m: (K) => ({
      banner: 's-products',
      text: '<b>Everything we build</b>\nTap one for its site, docs and help.',
      buttons: [...K.pairs(K.PRODUCTS.filter((p) => p.state !== K.COMING_SOON).map((p) => btn(K.label(p), `gl:p:${p.id}`))), ...K.PRODUCTS.filter((p) => p.state === K.COMING_SOON).map((p) => [btn(K.label(p), `gl:p:${p.id}`)]), [btn('🛟 Help', 'gl:h'), K.REPORT]],
    }),
  },
}
/** the first message of the bot itself, on /start */
export const START = { banner: 's-start', text: '<b>Hi, I’m the Gully Labs bot.</b>\nTell me what you want to do and I open the right place.' }

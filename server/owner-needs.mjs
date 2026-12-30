// "Needs you" on the admin Overview: what only the owner can do, read live from the service that is waiting for it. Yes or no and counts,
// never a key. A service that does not answer says so here; it is never shown as "nothing to do".
//   posting desk (admin.gullylabs.xyz/posting): GET /internal/setup on our own container network
//   our Telegram names as a visitor sees them: gully-ops l3/telegram-bots/telegram-names-check.py, every hour and after a release
const DESK = () => process.env.POSTS_DESK_URL || 'http://gully-posts-desk:8080'
const PAGE = '/posting/#setup'
const TTL = 60_000
const NAMES = () => process.env.TELEGRAM_NAMES_URL || 'https://gullyrpc.xyz/telegram-names.json'
const NAMES_OLD_MS = 26 * 3600_000
const ORIDEN_KEYS = 'https://admin.oriden.xyz/integrations'

/** the desk's answer, or null -> rows for the list */
export function deskNeeds(s) {
  if (s?.schema !== 'posts-desk.setup/1') return [{ id: 'desk-unread', title: 'Posting page: not read', detail: 'It did not answer, so its setup is not known.', href: PAGE, action: 'Open posting' }]
  const rows = []
  if (s.appKeys !== true) rows.push({ id: 'desk-keys', title: 'Add the X app keys', detail: 'Without them nothing is posted on X.', href: PAGE, action: 'Open setup' })
  if (!(s.connected > 0)) rows.push({ id: 'desk-accounts', title: 'Connect the X accounts', detail: `0 of ${Number(s.accounts) || 0} connected.`, href: '/posting/#accounts', action: 'Open accounts' })
  if (s.telegramKey === false) rows.push({ id: 'desk-telegram', title: 'No Telegram key is saved', detail: 'The posting page posts nothing on Telegram, also where it says "on". In Telegram: @BotFather, /mybots, @GullyLabsBot, API Token. Save it under "Where problems are sent".', href: PAGE, action: 'Open setup' })
  // the same form holds the key and the chat: one row at a time
  if (s.alertChat !== true && s.telegramKey !== false) rows.push({ id: 'desk-chat', title: 'Add the alert chat', detail: 'Without it, posting problems show on the posting page only.', href: PAGE, action: 'Open setup' })
  if (Array.isArray(s.silent) && s.silent.length) rows.push({ id: 'desk-silent', title: 'Products without an X account', detail: `No daily posts on X for ${s.silent.map(String).join(', ')}.`, href: '/posting/#accounts', action: 'Open accounts' })
  return rows
}

/** the names check's file, or null -> one row for channels a bot must be made admin of, one per bot that does not answer */
export function nameNeeds(j, now = Date.now()) {
  if (!Array.isArray(j?.names) || !(now - Date.parse(j.ranAt) < NAMES_OLD_MS)) return [{ id: 'telegram-unread', title: 'Telegram names: not read', detail: 'The hourly check of our channels and bots has no fresh result. Ask Claude to look.', href: 'https://status.gullylabs.xyz', action: 'Open status' }]
  const has = (n, ...f) => (Array.isArray(n.faults) ? n.faults : []).some((x) => f.includes(x))
  const names = j.names.filter((n) => /^@[A-Za-z0-9_]{4,32}$/.test(n?.name))
  const link = (n) => `https://t.me/${n.name.slice(1)}`
  const rows = names.filter((n) => n.kind === 'channel' && has(n, 'picture', 'description')).map((n) => ({
    id: `telegram-${n.name.slice(1).toLowerCase()}`, title: `${n.name} has no ${[has(n, 'picture') && 'picture', has(n, 'description') && 'description'].filter(Boolean).join(' and no ')}`,
    detail: 'In Telegram open the channel, its name, Edit, Administrators, Add Admin, ' + (/^@\w{4,32}$/.test(n.admin) ? n.admin : '@GullyLabsBot') + '. Leave on: Change Channel Info, Post Messages, Edit Messages of Others. Claude does the rest.', href: link(n), action: 'Open channel' }))
  for (const n of names.filter((x) => x.kind === 'channel' && has(x, 'posts'))) rows.push({ id: `telegram-posts-${n.name.slice(1).toLowerCase()}`, title: `${n.name}: no post for two days`, detail: 'Posting is on for it, but nothing came out.', href: '/posting/', action: 'Open posting' })
  for (const n of names.filter((x) => x.kind === 'bot' && x.answers === false)) {
    const oriden = n.name === '@OridenBot'
    rows.push({ id: `telegram-${n.name.slice(1).toLowerCase()}`, title: `${n.name} does not answer`, detail: oriden ? 'As of the last hourly look. The card "Telegram: @OridenBot" on Oriden admin says what is wrong right now. If it wants a token: @BotFather, /mybots, @OridenBot, API Token (not Revoke).' : 'Ask Claude to look at this bot.', href: oriden ? ORIDEN_KEYS : link(n), action: oriden ? 'Open Integrations' : 'Open bot' })
  }
  return rows
}

let last = null
export async function ownerNeeds({ fetchImpl = fetch, now = Date.now } = {}) {
  if (last && now() - last.at < TTL) return last.rows
  const read = (u) => fetchImpl(u, { signal: AbortSignal.timeout(3000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
  const [desk, names] = await Promise.all([read(`${DESK()}/internal/setup`), read(NAMES())])
  last = { at: now(), rows: [...deskNeeds(desk), ...nameNeeds(names, now())] }
  return last.rows
}

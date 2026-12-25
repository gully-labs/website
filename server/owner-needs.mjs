// "Needs you" on the admin Overview: what only the owner can do, read live from the service that is waiting for it. Yes or no and counts,
// never a key. A service that does not answer says so here; it is never shown as "nothing to do".
//   posting desk (admin.gullylabs.xyz/posting): GET /internal/setup on our own container network
const DESK = () => process.env.POSTS_DESK_URL || 'http://gully-posts-desk:8080'
const PAGE = '/posting/#setup'
const TTL = 60_000

/** the desk's answer, or null -> rows for the list */
export function deskNeeds(s) {
  if (s?.schema !== 'posts-desk.setup/1') return [{ id: 'desk-unread', title: 'Posting page: not read', detail: 'It did not answer, so its setup is not known.', href: PAGE, action: 'Open posting' }]
  const rows = []
  if (s.appKeys !== true) rows.push({ id: 'desk-keys', title: 'Add the X app keys', detail: 'Without them nothing is posted on X.', href: PAGE, action: 'Open setup' })
  if (!(s.connected > 0)) rows.push({ id: 'desk-accounts', title: 'Connect the X accounts', detail: `0 of ${Number(s.accounts) || 0} connected.`, href: '/posting/#accounts', action: 'Open accounts' })
  if (s.alertChat !== true) rows.push({ id: 'desk-chat', title: 'Add the alert chat', detail: 'Without it, posting problems show on the posting page only.', href: PAGE, action: 'Open setup' })
  if (Array.isArray(s.silent) && s.silent.length) rows.push({ id: 'desk-silent', title: 'Products without an X account', detail: `No daily posts on X for ${s.silent.map(String).join(', ')}.`, href: '/posting/#accounts', action: 'Open accounts' })
  return rows
}

let last = null
export async function ownerNeeds({ fetchImpl = fetch, now = Date.now } = {}) {
  if (last && now() - last.at < TTL) return last.rows
  const s = await fetchImpl(`${DESK()}/internal/setup`, { signal: AbortSignal.timeout(3000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
  last = { at: now(), rows: deskNeeds(s) }
  return last.rows
}

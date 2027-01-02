// A lock in Oriden ends access here too. Every five minutes the server asks Oriden about the accounts that ever signed in
// with it (POST <issuer>/v1/clients/account-status, server to server, key ORIDEN_STATUS_KEY). A locked one is blocked here
// (signed out everywhere, its API keys stop), also when it would sign in with the wallet alone. Taking the lock off in
// Oriden takes this block off again; a block an admin made here stays. An account its owner closed in Oriden is not a lock: his
// wallet still works here. No key set: nothing is asked. No answer, or one that can not be read: nothing changes, and the failure
// is in the log.
import { developers, deleteSessionsOf, saveDevelopers } from './store.mjs'
import { gullyIdConfig } from './gully-id.mjs'

const EVERY_MS = 5 * 60_000
const CHUNK = 200
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/ // one other id and Oriden refuses the whole list

export async function askOriden(subs, { config = gullyIdConfig(), key = process.env.ORIDEN_STATUS_KEY, fetchImpl = fetch } = {}) {
  const out = new Map()
  for (let i = 0; i < subs.length; i += CHUNK) {
    const part = subs.slice(i, i + CHUNK)
    const r = await fetchImpl(`${config.url}/v1/clients/account-status`, { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify({ subs: part }), redirect: 'error', signal: AbortSignal.timeout(3000) })
    if (!r.ok) throw new Error(`status ${r.status}`)
    const rows = (await r.json())?.accounts
    if (!Array.isArray(rows) || rows.length !== part.length) throw new Error('unexpected answer')
    rows.forEach((a, n) => {
      if (a?.sub !== part[n] || (a.known !== false && typeof a.locked !== 'boolean')) throw new Error('unexpected answer')
      if (a.known !== false) out.set(a.sub, a.locked)
    })
  }
  return out
}

/** Applies the answers. Returns how many accounts were blocked and opened. */
export function applyLocks(locked, now = new Date().toISOString()) {
  let blocked = 0
  let opened = 0
  for (const a of developers().accounts) {
    if (!a.oridenSub || !locked.has(a.oridenSub)) continue
    const lock = locked.get(a.oridenSub)
    if (lock && !a.blocked) {
      Object.assign(a, { blocked: true, blockedAt: now, blockedBy: 'oriden' })
      deleteSessionsOf(a.address)
      blocked++
    } else if (!lock && a.blocked && a.blockedBy === 'oriden') {
      Object.assign(a, { blocked: false, blockedAt: null, blockedBy: null })
      opened++
    }
  }
  if (blocked || opened) saveDevelopers()
  return { blocked, opened }
}

let lastUnknown = 0
export async function checkLocks(opts = {}) {
  const key = opts.key ?? process.env.ORIDEN_STATUS_KEY
  if (!key) return null
  const subs = [...new Set(developers().accounts.map((a) => a.oridenSub).filter((s) => UUID.test(s ?? '')))]
  if (!subs.length) return { blocked: 0, opened: 0, unknown: 0 }
  try {
    const said = await askOriden(subs, { ...opts, key })
    // unknown = Oriden has no sign-in of theirs to this app. All of them unknown: its list of our client ids is wrong
    const r = { ...applyLocks(said), unknown: subs.length - said.size }
    const news = r.blocked || r.opened || r.unknown !== lastUnknown
    lastUnknown = r.unknown
    if (news) console.log(JSON.stringify({ evt: 'oriden_lock_check', ...r }))
    return r
  } catch (e) {
    console.error(JSON.stringify({ evt: 'oriden_lock_check', result: 'fail', error: String(e?.message ?? e).slice(0, 120) }))
    return null
  }
}

/** One check at a time, so a slow answer never overlaps the next. */
export function startLockChecks() {
  if (!process.env.ORIDEN_STATUS_KEY) return
  const loop = async () => {
    await checkLocks()
    setTimeout(loop, EVERY_MS).unref()
  }
  setTimeout(loop, 5_000).unref()
}

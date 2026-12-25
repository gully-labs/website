// Data watchdog for the home page's live ledger (server/stats.mjs). Every 15 minutes it reads the same cached
// document the page reads and looks for the three ways a venue's numbers silently go wrong:
//
//   error  the venue's feed could not be read (state 'error');
//   empty  the feed answered but a series the page draws is missing (fewer than two points);
//   flat   the daily volume series has been zero for its last days while the venue's own 24 h figure or its
//          all-time totals moved, i.e. the series is stale and the page would draw a flat line over a live venue.
//
// It sends no message (owner, 2026-12-25: his chat is only for what he must act on now). The verdict is on the admin
// Health card (statsWatchdogHealth) and, once a problem has lasted an hour, one line in the owner's daily summary
// (owner-line.mjs). The totals it compares against live in DATA_DIR/stats-watchdog.json, so a restart keeps them.

import fs from 'node:fs'
import path from 'node:path'
import { DATA_DIR } from './http.mjs'
import { reportFigures } from './owner-line.mjs'
import { readStats } from './stats.mjs'

export const WATCHDOG_EVERY_MS = 15 * 60_000
const FLAT_DAYS = 3
// Series a venue is expected to draw.
const EXPECT = { peddleswap: ['volume', 'tvl'], peddles: ['volume', 'tvl'] }
const NAMES = { peddleswap: 'PeddleSwap', peddles: 'Peddles' }

const FILE = () => path.join(DATA_DIR, 'stats-watchdog.json')
const readState = () => {
  try {
    return JSON.parse(fs.readFileSync(FILE(), 'utf8')) ?? {}
  } catch {
    return {}
  }
}
const writeState = (s) => {
  try {
    fs.mkdirSync(path.dirname(FILE()), { recursive: true })
    fs.writeFileSync(FILE() + '.tmp', JSON.stringify(s))
    fs.renameSync(FILE() + '.tmp', FILE())
  } catch (e) {
    console.error('stats watchdog state:', e?.message ?? e)
  }
}

const moved = (cur, prev) => typeof cur === 'number' && typeof prev === 'number' && Math.abs(cur - prev) > Math.max(0.005, Math.abs(prev) * 1e-9)

/** Pure: the problems in one stats document. `prev` is { venueKey: { volumeAllUsd, feesAllUsd } } from the last check. */
export function findIssues(doc, prev = {}) {
  const issues = []
  for (const v of doc.venues ?? []) {
    if (v.state !== 'ok') {
      issues.push({ venue: v.key, kind: 'error', detail: `feed unreadable: ${String(v.error ?? 'no reason given').slice(0, 160)}` })
      continue
    }
    const missing = (EXPECT[v.key] ?? []).filter((m) => (v.series?.[m]?.length ?? 0) < 2)
    if (missing.length) issues.push({ venue: v.key, kind: 'empty', detail: `no ${missing.join(' / ')} series (fewer than two points)` })
    const vol = v.series?.volume ?? []
    if (vol.length >= FLAT_DAYS && vol.slice(-FLAT_DAYS).every((p) => p.v === 0)) {
      const p = prev[v.key] ?? {}
      const why = []
      if ((v.volume24hUsd ?? 0) > 0) why.push(`24 h volume is $${Math.round(v.volume24hUsd)}`)
      if (moved(v.volumeAllUsd, p.volumeAllUsd)) why.push(`all-time volume moved ($${Math.round(p.volumeAllUsd)} to $${Math.round(v.volumeAllUsd)})`)
      if (moved(v.feesAllUsd, p.feesAllUsd)) why.push(`all-time fees moved ($${Math.round(p.feesAllUsd)} to $${Math.round(v.feesAllUsd)})`)
      if (why.length) issues.push({ venue: v.key, kind: 'flat', detail: `daily volume is flat at zero for ${FLAT_DAYS}+ days while ${why.join(' and ')}` })
    }
  }
  return issues
}

let last = null // { at, issues }

/** One pass. `now` and `doc` are injectable for tests. Resolves { issues }. Sends nothing. */
export async function watchdogTick({ now = Date.now(), doc } = {}) {
  let d = doc
  if (!d) {
    try {
      d = await readStats({ fresh: true })
    } catch (e) {
      d = { venues: [{ key: 'stats', state: 'error', error: String(e?.message ?? e) }] }
    }
  }
  const st = readState()
  const issues = findIssues(d, st.totals ?? {})
  // Totals are remembered only when the venue read fine, so an outage does not look like a jump afterwards.
  const totals = { ...(st.totals ?? {}) }
  for (const v of d.venues ?? []) if (v.state === 'ok') totals[v.key] = { volumeAllUsd: v.volumeAllUsd ?? null, feesAllUsd: v.feesAllUsd ?? null }
  writeState({ totals })
  last = { at: new Date(now).toISOString(), issues }
  reportFigures('ledger', issues.map((i) => NAMES[i.venue] ?? 'home page'), now)
  return { issues }
}

/** For the admin Health card: the latest verdict, or { at: null } before the first pass. */
export function statsWatchdogHealth() {
  return last ? { ...last, everyMs: WATCHDOG_EVERY_MS } : { at: null, issues: [], everyMs: WATCHDOG_EVERY_MS }
}

export function resetWatchdogForTest() {
  last = null
}

let timer = null
export function startStatsWatchdog() {
  if (timer) return
  // First pass after the stats cache has had time to warm; both timers are unref'd so they never hold the process.
  setTimeout(() => watchdogTick().catch(() => undefined), 60_000).unref?.()
  timer = setInterval(() => watchdogTick().catch(() => undefined), WATCHDOG_EVERY_MS)
  timer.unref?.()
}

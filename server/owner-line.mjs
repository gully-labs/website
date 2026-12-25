// Small problems of this site for the owner. Nothing here sends a message: the open ones are written to
// DATA_DIR/owner-alerts.json, which the shared sender on the server (gully-ops ops/owner-alerts, INBOX) reads for the
// 9 AM Pacific summary. The details stay in the admin.

import fs from 'node:fs'
import path from 'node:path'
import { DATA_DIR } from './http.mjs'

/** A figure counts as off once it has been off this long: a feed that misses a read or two is never a line. */
export const HOLD_MS = 60 * 60_000
const FILE = () => path.join(DATA_DIR, 'owner-alerts.json')

const read = () => {
  try {
    const j = JSON.parse(fs.readFileSync(FILE(), 'utf8'))
    return j && typeof j === 'object' ? j : {}
  } catch {
    return {}
  }
}

/** `seen`: when each figure went off, per watchdog. `lines`: the single events, each until its time. */
function save(seen, lines, now) {
  const open = Object.fromEntries(Object.entries(lines).filter(([, l]) => l.until > now))
  const off = [...new Set(Object.values(seen).flatMap((m) => Object.entries(m).filter(([, since]) => now - since >= HOLD_MS).map(([n]) => n)))].sort()
  const problems = Object.entries(open).map(([key, l]) => ({ key, level: 'daily', what: l.what }))
  if (off.length) problems.push({ key: 'site-figures', level: 'daily', what: `Gully Labs site: some live figures are missing or old (${off.join(', ')})` })
  try {
    fs.mkdirSync(path.dirname(FILE()), { recursive: true })
    fs.writeFileSync(FILE() + '.tmp', JSON.stringify({ at: Math.floor(now / 1000), problems, seen, lines: open }))
    fs.renameSync(FILE() + '.tmp', FILE())
  } catch (e) {
    console.error('owner line:', e?.message ?? e)
  }
  return problems
}

/** The names whose figures `source` finds wrong now ([] = all fine). All watchdogs share ONE line. Returns what is open. */
export function reportFigures(source, names, now = Date.now()) {
  const { seen = {}, lines = {} } = read()
  const was = seen[source] ?? {}
  return save({ ...seen, [source]: Object.fromEntries([...new Set(names)].map((n) => [n, was[n] ?? now])) }, lines, now)
}

/** One event for the next summary; it counts as over a day later. */
export function ownerLine(key, what, now = Date.now()) {
  const { seen = {}, lines = {} } = read()
  return save(seen, { ...lines, [key]: { what, until: now + 86_400_000 } }, now)
}

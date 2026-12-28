// Switches team payouts on, once, on the owner's word (2026-12-28: "approved, turn it on"). Run inside the container
// right after the release that carries the pay run:
//   docker exec gullylabs-team node team/server/open-payouts.mjs
// It only flips the switch and writes the audit lines (actor: none, "a release, on the owner's word"). It pays nothing:
// a run needs the wallet the owner registers himself, and every payment is signed in that wallet. If payouts were ever
// closed after being opened, that was the owner's choice and this does nothing.
import path from 'node:path'
import { getSettings, one, openDb } from './db.mjs'
import { setPayoutsOpen } from './pay.mjs'

export function openPayouts(db, now) {
  if (getSettings(db).payouts_open === 1) return 'already open'
  if (one(db, "select 1 from audit where action = 'payouts.close'")) return 'closed by the owner: left closed'
  setPayoutsOpen(db, now, null, true)
  return 'open'
}
if (process.argv[1]?.endsWith('open-payouts.mjs')) console.log(openPayouts(openDb(path.join(process.env.DATA_DIR || '/data', 'team.sqlite')), Date.now()))

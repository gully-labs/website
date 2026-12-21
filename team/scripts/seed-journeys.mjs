// Seed for the journey gate (ops/journeys.mjs): the design sample data (seed-design.mjs) plus one ambassador per
// journey run whose proven wallet is the sender of a REAL recorded mainnet transaction (fixtures/chain), and one open
// on-chain task per run, set before that transaction. The candidate answers chain reads from the same fixtures
// (fixture-rpc.mjs on its own loopback), so the journeys never touch a live chain. Never production: the candidate
// runs with TEAM_DEV_LOGIN, which createApp refuses in production.
//   node team/scripts/seed-journeys.mjs <data dir>   (the runs come from journey-picks.mjs)
import * as c from '../server/core.mjs'
import { one, run } from '../server/db.mjs'
import { journeyPicks } from './journey-picks.mjs'
import { seed } from './seed-design.mjs'

export async function seedJourneys(dir, now = Date.now()) {
  const db = await seed(dir, now)
  const owner = one(db, "select * from members where role = 'owner'")
  const runs = journeyPicks()
  for (const j of runs) {
    const f = j.fixture
    const m = c.invite(db, now - 10 * 86_400_000, owner, { email: j.email, name: j.name, role: 'ambassador' })
    c.memberForSignIn(db, now - 10 * 86_400_000, { sub: `journey-${m.id}`, email: j.email, emailVerified: true, name: j.name })
    c.setVerifiedWallet(db, now - 9 * 86_400_000, m.id, f.tx.from)
    // set before the real transaction, so the transaction counts for it
    c.createTask(db, Number(f.block.timestamp) * 1000 - 3_600_000, owner, { template: f.action, title: j.title, details: 'Do it from the wallet you proved on Me, then paste the transaction hash.' })
  }
  // the journeys meet the work, not the first-visit tour
  run(db, 'update members set tour_done_at = ?', now)
  return { db, runs }
}

if (process.argv[2]) {
  const { runs } = await seedJourneys(process.argv[2])
  console.log('seeded journeys', runs.map((r) => `${r.run}:${r.fixture.action}@${r.fixture.chainId}`).join(' '))
}

// Which recorded real transactions the journey gate uses: one distinct transaction per run, swaps first. Shared by the
// seed (seed-journeys.mjs, inside the candidate) and the runner (ops/journeys.mjs, in the Playwright image), so both
// agree without passing files between containers.
import { isOpen } from '../server/onchain.mjs'
import { loadFixtures } from './fixture-rpc.mjs'

export const RUNS = ['390-dark', '390-light', '1440-dark', '1440-light']
const ORDER = ['rh_swap', 'core_liquidity', 'core_launch', 'kre8_launch']
const WHAT = { rh_swap: 'one swap on RouterHouse', core_liquidity: 'add liquidity on Gully Core', core_launch: 'launch a token on Gully Core', kre8_launch: 'launch a token on kre8' }

export function journeyPicks(fixtures = loadFixtures()) {
  const fx = fixtures.filter((f) => isOpen(f.action) && !f.expect).sort((a, b) => ORDER.indexOf(a.action) - ORDER.indexOf(b.action))
  const seen = new Set()
  const picks = fx.filter((f) => !seen.has(f.tx.hash) && seen.add(f.tx.hash)).slice(0, RUNS.length)
  if (picks.length < RUNS.length) throw new Error(`journeys need ${RUNS.length} recorded transactions, found ${picks.length}`)
  return RUNS.map((run, i) => ({ run, width: Number(run.split('-')[0]), theme: run.split('-')[1], email: `journey${i + 1}@example.com`, name: `Journey ${i + 1}`, title: `Journey ${run}: ${WHAT[picks[i].action]}`, fixture: picks[i] }))
}

/** The task window journey: one person per role at both widths, each with a task only that role is offered. */
export const windowRuns = () =>
  [['ambassador', 'journey1@example.com', 'maya@example.com'], ['staff', 'jonas@example.com', 'maya@example.com'], ['lead', 'maya@example.com', 'owner@gullylabs.xyz']].flatMap(([role, email, reviewer]) => [390, 1440].map((width) => ({ role, email, reviewer, width, theme: width === 390 ? 'light' : 'dark', title: `Window ${role} ${width}` })))

// The shared fit check (gully-ops sites/_shared/fit-check, owner 2026-12-24: cut text, overflow, overlap, empty boxes, small targets)
// blocks every release of team.gullylabs.xyz: a run refuses to start without today's copy, opens the live sign-in page after the
// swap, and goes back to the previous image on a finding.   npm run test:team-fit-check
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const s = readFileSync(new URL('../team/ops/deploy-team.sh', import.meta.url), 'utf8').replace(/\r/g, '')
test('the run stops before the build when the fit check is missing or older than a day', () => {
  const at = s.indexOf('PREFLIGHT FAIL: ship today'); assert.ok(at > 0 && at < s.indexOf('say "build $REPO:$SHA"'))
  assert.match(s, /find "\$FITKIT\/\.shipped" -mmin -1440/)
})
test('the release is live only when the fit check passes; else the previous image returns', () => {
  assert.match(s, /fit-check\/box\.sh" gully-labs --only "\$HOST" > "\$RUN\/fit-check\.log" 2>&1 \|\| rc=\$\?/)
  assert.match(s, /up "\$SHA"\nif healthy "\$NAME" && live_checks && fits; then[\s\S]*say "live checks failed: rolling back"\nif \[ -n "\$PREV" \]; then up "\$PREV"/)
})

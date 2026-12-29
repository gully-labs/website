// The website's own rules read every file of this repository, team/ too, and a Team release only ran the tests in
// team/scripts: a retired name written here turned the website red after the merge (2026-12-29). So the Team tests run
// those rules as well. In the image the rest of the repository is not there and this is skipped; deploy-team.sh runs it
// against the whole source before the swap (REPO_SOURCE=1: a missing rule is a failure, never a skip).
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..')
// each reads files only: no installed package, no network, no server to start
const RULES = ['retired-stable', 'no-retired-hosts', 'no-testnet', 'audit-wording', 'product-brands', 'brand-kit', 'dockerfile-copies'].map((n) => `scripts/test-${n}.mjs`)
const whole = process.env.REPO_SOURCE === '1' || fs.existsSync(path.join(ROOT, 'scripts/test-all.mjs'))

test('the rules of the whole website hold for this source', { skip: !whole && 'only team/ is here (the image)' }, () => {
  for (const f of RULES) {
    assert.ok(fs.existsSync(path.join(ROOT, f)), `${f} is not here`)
    const env = { ...process.env }
    delete env.NODE_TEST_CONTEXT // a test runner inside a test runner reports nothing otherwise
    const r = spawnSync(process.execPath, ['--test', '--test-force-exit', '--test-reporter=tap', f], { cwd: ROOT, env, encoding: 'utf8', timeout: 120_000 })
    assert.equal(r.status, 0, `${f} is red:\n${`${r.stdout}\n${r.stderr}`.split('\n').filter((l) => /not ok|rror|:\d+/.test(l)).slice(0, 15).join('\n')}`)
  }
})

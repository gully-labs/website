// Tests clean up after themselves, also when they fail.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const helper = new URL('./_temp-dir.mjs', import.meta.url);

test('a temp folder is gone after the process ends, also after a crash', () => {
  for (const end of ['', "throw new Error('boom')", 'process.exit(3)']) {
    const code = `import { tempDir } from ${JSON.stringify(helper.href)}; import { writeFileSync } from 'node:fs'; const d = tempDir('zz-self-'); writeFileSync(d + '/x', 'x'); console.log(d); ${end}`;
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8' });
    const dir = r.stdout.trim();
    assert.ok(dir.includes('zz-self-'), r.stderr);
    assert.equal(existsSync(dir), false, end || 'normal end');
  }
});

test('every test makes its temp folders with tempDir', () => {
  const bad = [];
  for (const d of ['./']) {
    const u = new URL(d, import.meta.url);
    for (const f of readdirSync(u)) if (/^test-.*\.mjs$|\.test\.m?js$/.test(f) && /mkdtempSync\([^\n]*tmpdir\(/.test(readFileSync(new URL(f, u), 'utf8')) && !import.meta.url.endsWith(f)) bad.push(f);
  }
  assert.deepEqual(bad, []);
});

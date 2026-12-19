// A temp folder that removes itself when the process ends, also after a failed or crashed test (2026-12-19: test leftovers
// had filled the laptop's disk). Use this instead of mkdtempSync in tests.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const made = new Set();
process.on('exit', () => {
  for (const d of made) try { rmSync(d, { recursive: true, force: true, maxRetries: 3 }); } catch { /* still open in a child: best effort */ }
});
export function tempDir(prefix) {
  const d = mkdtempSync(join(tmpdir(), prefix));
  made.add(d);
  return d;
}

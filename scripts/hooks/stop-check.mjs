// Stop hook: run the fast gate; on failure feed it back (exit 2) unless stop_hook_active (avoid loops).
// The ledger entry is always recorded, even when the gate is red.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readPayload, root } from './lib.mjs';

let p = {};
try {
  p = readPayload();
} catch {
  /* proceed with defaults */
}
const cwd = root();
if (!existsSync(`${cwd}/package.json`)) process.exit(0);
const g = spawnSync('npm', ['run', '-s', 'check'], { cwd, encoding: 'utf8' });
if (p.transcript_path && existsSync(`${cwd}/docs/ledger/.current.json`)) {
  const r = spawnSync(
    'npx',
    [
      '--no-install',
      'tsx',
      'scripts/ledger.ts',
      'record',
      '--auto',
      '--transcript',
      p.transcript_path,
    ],
    { cwd, encoding: 'utf8' },
  );
  if (r.status) process.stderr.write(`ledger record failed: ${r.stderr}\n`);
}
if (g.status) {
  process.stderr.write(`npm run check failed:\n${(g.stdout + g.stderr).slice(-3000)}`);
  process.exit(p.stop_hook_active ? 0 : 2);
}

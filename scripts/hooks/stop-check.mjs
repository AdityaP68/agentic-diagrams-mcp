// Stop hook: run the fast gate only when the working tree changed since the last green run (read-only turns cost
// nothing). On failure feed back a short tail and the log path (exit 2) unless stop_hook_active (avoid loops).
// The ledger entry is always recorded, even when the gate is red.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isMain, readPayload, root } from './lib.mjs';

/** Fingerprint of everything the gate could depend on: HEAD, tracked diff, untracked file list. */
export function fingerprint(cwd) {
  const git = (...a) =>
    spawnSync('git', a, { cwd, encoding: 'utf8', maxBuffer: 64 << 20 }).stdout ?? '';
  const h = createHash('sha256');
  h.update(git('rev-parse', 'HEAD'));
  h.update(git('diff', 'HEAD'));
  h.update(git('ls-files', '--others', '--exclude-standard', '-z'));
  return h.digest('hex');
}

if (isMain(import.meta.url)) {
  let p = {};
  try {
    p = readPayload();
  } catch {
    /* proceed with defaults */
  }
  const cwd = root();
  if (!existsSync(`${cwd}/package.json`)) process.exit(0);
  const cache = `${cwd}/node_modules/.cache/stop-check`;
  mkdirSync(cache, { recursive: true });
  const stampFile = `${cache}/green`;
  const now = fingerprint(cwd);
  const last = existsSync(stampFile) ? readFileSync(stampFile, 'utf8') : '';
  const g =
    now === last
      ? { status: 0 }
      : spawnSync('npm', ['run', '-s', 'check'], { cwd, encoding: 'utf8' });
  if (!g.status) writeFileSync(stampFile, now);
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
    const log = `${g.stdout}${g.stderr}`;
    writeFileSync(`${cache}/last.log`, log);
    process.stderr.write(
      `npm run check failed (full log: node_modules/.cache/stop-check/last.log):\n${log.slice(-1500)}`,
    );
    process.exit(p.stop_hook_active ? 0 : 2);
  }
}

// Fast per-task gate: checks only what differs from a base ref (default: main) plus the working tree.
// Usage: node scripts/check-changed.mjs [--base <ref>]   (npm run check:changed)
// The full gate (npm run check, then test:full) still runs once before a commit and tag.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const args = process.argv.slice(2);
const bi = args.indexOf('--base');
const base = bi >= 0 ? args[bi + 1] : 'main';
if (!base || base.startsWith('-')) {
  console.error('check:changed: bad --base');
  process.exit(2);
}

function git(...a) {
  const r = spawnSync('git', a, { encoding: 'utf8' });
  if (r.status !== 0) {
    console.error(`check:changed: git ${a[0]} failed`);
    process.exit(2);
  }
  return r.stdout;
}

const names = new Set([
  ...git('diff', '--name-only', '--no-renames', '-z', `${base}...HEAD`).split('\0'),
  ...git('diff', '--name-only', '--no-renames', '-z', 'HEAD').split('\0'),
  ...git('ls-files', '-o', '--exclude-standard', '-z').split('\0'),
]);
const files = [...names].filter((f) => f && existsSync(f)).sort();
if (files.length === 0) {
  console.log('check:changed ok (no changed files)');
  process.exit(0);
}

const code = files.filter((f) => /\.(ts|tsx|mjs|cjs|js)$/.test(f));
const fmt = files.filter((f) => /\.(ts|tsx|mjs|cjs|js|json|md|yml|yaml)$/.test(f));
const guard = resolve(import.meta.dirname, 'run-guarded.mjs');

const steps = [];
if (code.length > 0) {
  steps.push(['typecheck', 'npx', ['tsc', '--noEmit']]);
  steps.push(['lint', 'npx', ['eslint', '--no-warn-ignored', ...code]]);
  steps.push([
    'tests',
    'node',
    [guard, 'vitest', 'related', '--run', '--passWithNoTests', ...code],
  ]);
}
if (fmt.length > 0) steps.push(['format', 'npx', ['prettier', '--check', ...fmt]]);

for (const [name, cmd, a] of steps) {
  console.log(`check:changed ${name} (${files.length} changed files)`);
  const r = spawnSync(cmd, a, { stdio: 'inherit' });
  if (r.status !== 0) {
    console.error(`check:changed FAIL at ${name}`);
    process.exit(1);
  }
}
console.log('check:changed ok');

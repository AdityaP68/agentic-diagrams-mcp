// Golden files change only through this script, with a stated reason (logged to docs/lessons.md-adjacent changelog).
import { appendFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const i = process.argv.indexOf('--reason');
const reason =
  i > 0
    ? process.argv
        .slice(i + 1)
        .join(' ')
        .trim()
    : '';
if (!reason) {
  console.error('snapshots:update requires: -- --reason "why the goldens change"');
  process.exit(1);
}
appendFileSync('docs/snapshot-changes.md', `- ${new Date().toISOString()} ${reason}\n`);
const r = spawnSync('npx', ['vitest', 'run', '-u'], {
  stdio: 'inherit',
  env: { ...process.env, SNAPSHOT_REASON: reason },
});
process.exit(r.status ?? 1);

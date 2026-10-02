// Runs a command with the no-network preload injected via NODE_OPTIONS (quoted: repo path has spaces).
// Usage: node scripts/run-guarded.mjs <cmd> [args...]
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const preload = resolve(import.meta.dirname, 'no-network.cjs');
const [cmd, ...args] = process.argv.slice(2);
const r = spawnSync(cmd, args, {
  stdio: 'inherit',
  env: {
    ...process.env,
    NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --require="${preload}"`.trim(),
  },
});
process.exit(r.status ?? 1);

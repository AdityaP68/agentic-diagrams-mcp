#!/usr/bin/env node
// Clean-clone proof (brief 9.7 "all tests green on a clean clone"): clones the committed state of this repository
// into diagram-out/clean-clone, installs from the lockfile with `npm ci --ignore-scripts` (add --offline to forbid the
// registry: it works when the npm cache already holds the tarballs) and runs the full gate there. Only COMMITTED
// files are tested, so commit first. Usage: npm run clean-clone [-- --offline]
import { execFileSync, spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dest = join(root, 'diagram-out', 'clean-clone');
const offline = process.argv.includes('--offline');
const run = (cmd, args, cwd) => {
  process.stdout.write(`$ ${cmd} ${args.join(' ')}\n`);
  const r = spawnSync(cmd, args, { cwd, stdio: 'inherit' });
  if (r.status !== 0) {
    process.stderr.write(`failed: ${cmd} ${args.join(' ')} (exit ${r.status})\n`);
    process.exit(r.status ?? 1);
  }
};

rmSync(dest, { recursive: true, force: true });
run('git', ['clone', '--quiet', '--local', root, dest], root);
const head = execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
  cwd: dest,
  encoding: 'utf8',
}).trim();
process.stdout.write(`cloned ${head}\n`);
run('npm', ['ci', '--ignore-scripts', ...(offline ? ['--offline'] : [])], dest);
run('npm', ['run', 'test:full'], dest);
process.stdout.write(`clean clone ${head}: install and full gate passed\n`);
if (!process.argv.includes('--keep')) rmSync(dest, { recursive: true, force: true });

// Build dist/ once before any test file runs (e2e tests spawn the built server).
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';

export default function setup() {
  const repo = resolve(import.meta.dirname, '../..');
  execFileSync(
    process.execPath,
    [join(repo, 'node_modules/typescript/bin/tsc'), '-p', 'tsconfig.build.json'],
    {
      cwd: repo,
    },
  );
}

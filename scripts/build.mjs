#!/usr/bin/env node
// Clean build: remove dist/, compile, then require that dist/ is exactly what src/ produces (audit F5).
import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { staleDist } from './dist-manifest.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
rmSync(dist, { recursive: true, force: true });
const tsc = join(root, 'node_modules', 'typescript', 'bin', 'tsc');
const r = spawnSync(process.execPath, [tsc, '-p', 'tsconfig.build.json'], {
  cwd: root,
  stdio: 'inherit',
});
if (r.status !== 0) process.exit(r.status ?? 1);
const { stale, missing } = staleDist(root, dist);
if (stale.length > 0 || missing.length > 0) {
  process.stderr.write(
    `build: dist differs from src (stale: ${stale.join(', ') || 'none'}; missing: ${missing.join(', ') || 'none'})\n`,
  );
  process.exit(1);
}

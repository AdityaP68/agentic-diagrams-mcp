#!/usr/bin/env node
// Packs a self-contained runtime into plugin/runtime so the plugin works after Claude Code copies it into its
// plugin cache: the built server (dist, bin, the network guard), its assets and syntax notes, and exactly the
// production dependencies of the lockfile-installed tree (`npm ls --omit=dev`). Nothing is downloaded or built
// here: run `npm ci --ignore-scripts && npm run build` first.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { staleDist } from './dist-manifest.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dest = join(root, 'plugin', 'runtime');

for (const need of ['dist/index.js', 'node_modules', 'bin/diagram-mcp.mjs']) {
  if (!existsSync(join(root, need))) {
    process.stderr.write(
      `plugin-pack: ${need} is missing; run npm ci --ignore-scripts && npm run build\n`,
    );
    process.exit(2);
  }
}

{
  const { stale, missing } = staleDist(root, join(root, 'dist'));
  if (stale.length > 0 || missing.length > 0) {
    process.stderr.write(
      `plugin-pack: dist differs from src (stale: ${stale.join(', ') || 'none'}; missing: ${missing.join(', ') || 'none'}); run npm run build\n`,
    );
    process.exit(2);
  }
}

const listing = execFileSync('npm', ['ls', '--omit=dev', '--all', '--parseable'], {
  cwd: root,
  encoding: 'utf8',
  stdio: ['ignore', 'pipe', 'ignore'],
});
const deps = listing
  .split('\n')
  .filter(Boolean)
  .map((p) => relative(root, p))
  .filter((p) => p.startsWith('node_modules'))
  .sort();

rmSync(dest, { recursive: true, force: true });
mkdirSync(dest, { recursive: true });
const copy = (rel) =>
  cpSync(join(root, rel), join(dest, rel), { recursive: true, verbatimSymlinks: true });
for (const rel of [
  'bin',
  'dist',
  'assets',
  'package.json',
  'scripts/no-network.cjs',
  'docs/knowledge/syntax',
])
  copy(rel);
for (const rel of deps) copy(rel);
writeFileSync(
  join(dest, 'PACKED.txt'),
  `diagram-mcp runtime: ${deps.length} production packages from the lockfile tree\n`,
);
process.stdout.write(`packed ${deps.length} dependencies into ${relative(root, dest)}\n`);

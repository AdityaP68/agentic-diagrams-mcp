// Audit F5: compiled files of renamed or deleted sources must not survive a build or enter the plugin package.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { expectedDist, staleDist } from '../../scripts/dist-manifest.mjs';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
function tree(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'dist-manifest-'));
  dirs.push(root);
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), text);
  }
  return root;
}

describe('dist manifest', () => {
  it('maps every source module to its compiled file', () => {
    const root = tree({ 'src/a.ts': '', 'src/sub/b.ts': '' });
    expect(expectedDist(root)).toEqual(['a.js', 'sub/b.js']);
  });

  it('reports stale and missing compiled files', () => {
    const root = tree({
      'src/a.ts': '',
      'src/b.ts': '',
      'dist/a.js': '',
      'dist/old.js': '',
      'dist/sub/gone.js': '',
    });
    expect(staleDist(root, join(root, 'dist'))).toEqual({
      stale: ['old.js', 'sub/gone.js'],
      missing: ['b.js'],
    });
  });

  it('any stale file counts, not only .js; declaration sources and .mts map correctly (review)', () => {
    const root = tree({
      'src/a.ts': '',
      'src/t.d.ts': '',
      'src/m.mts': '',
      'dist/a.js': '',
      'dist/a.js.map': '',
      'dist/m.mjs': '',
    });
    expect(staleDist(root, join(root, 'dist'))).toEqual({ stale: ['a.js.map'], missing: [] });
  });

  it('a matching tree is clean', () => {
    const root = tree({ 'src/a.ts': '', 'dist/a.js': '' });
    expect(staleDist(root, join(root, 'dist'))).toEqual({ stale: [], missing: [] });
  });

  it('plugin-pack refuses a stale dist before copying anything', () => {
    const root = tree({
      'src/a.ts': '',
      'dist/a.js': '',
      'dist/index.js': '',
      'dist/old.js': '',
      'node_modules/.keep': '',
      'bin/diagram-mcp.mjs': '',
    });
    mkdirSync(join(root, 'scripts'));
    const script = join(root, 'scripts/plugin-pack.mjs');
    writeFileSync(script, execFileSync('cat', [join(repo, 'scripts/plugin-pack.mjs')]));
    writeFileSync(
      join(root, 'scripts/dist-manifest.mjs'),
      execFileSync('cat', [join(repo, 'scripts/dist-manifest.mjs')]),
    );
    const r = spawnSync(process.execPath, [script], { encoding: 'utf8' });
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/old\.js/);
  });

  it('the real dist has no stale or missing file (run npm run build if this fails)', () => {
    expect(staleDist(repo, join(repo, 'dist'))).toEqual({ stale: [], missing: [] });
  });
});

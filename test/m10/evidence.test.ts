// The InfoSec evidence pack (brief 9.8) is complete and current: generated files match the tree, the SBOM is exactly
// the lockfile's production set, the hand-written documents have the parts the brief names, every milestone appears
// in the review log, and the perf baseline exists.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '../..');
const ev = (f: string) => readFileSync(join(root, 'docs/evidence', f), 'utf8');

describe('evidence pack', () => {
  it('contains every required document', () => {
    for (const f of [
      'sbom.cdx.json',
      'licenses.md',
      'dependencies.md',
      'static-grep.md',
      'network-denial.md',
      'threat-model.md',
      'known-limits.md',
      'reviews.md',
      'dogfood.md',
      'exit-criteria.md',
      'perf-baseline.json',
    ])
      expect(existsSync(join(root, 'docs/evidence', f)), f).toBe(true);
  });

  it('generated files are current (no timestamps, regenerates byte for byte)', () => {
    const r = execFileSync(process.execPath, [join(root, 'scripts/evidence-pack.mjs'), '--check'], {
      encoding: 'utf8',
      cwd: root,
    });
    expect(r).toMatch(/current/);
  }, 120_000);

  it('the SBOM is CycloneDX without volatile fields and lists EXACTLY the lockfile production set', () => {
    const sbom = JSON.parse(ev('sbom.cdx.json'));
    expect(sbom.bomFormat).toBe('CycloneDX');
    expect(sbom.serialNumber).toBeUndefined();
    expect(sbom.metadata.timestamp).toBeUndefined();
    const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'));
    const expected = Object.entries(
      lock.packages as Record<string, { version: string; dev?: boolean; devOptional?: boolean }>,
    )
      .filter(([p, v]) => p.startsWith('node_modules/') && !v.dev && !v.devOptional)
      .map(([p, v]) => `${p.slice(p.lastIndexOf('node_modules/') + 13)}@${v.version}`)
      .sort();
    const actual = sbom.components
      .map((c: { name: string; version: string }) => `${c.name}@${c.version}`)
      .sort();
    expect(actual).toEqual(expected);
    // direct dependencies and packages that development tools also use are in it; development-only tools are not
    const names = new Set(sbom.components.map((c: { name: string }) => c.name));
    for (const n of [
      'zod',
      'yaml',
      'ignore',
      'cross-spawn',
      'elkjs',
      '@resvg/resvg-wasm',
      '@modelcontextprotocol/sdk',
    ])
      expect(names.has(n), n).toBe(true);
    for (const n of ['vitest', 'typescript', 'eslint', 'prettier'])
      expect(names.has(n), n).toBe(false);
    for (const c of sbom.components) {
      expect(c.hashes?.length, c.name).toBeGreaterThan(0);
      expect(c.purl, c.name).toMatch(/^pkg:npm\//);
    }
  });

  it('the packed plugin runtime carries every SBOM package at the SBOM version (when it is packed)', () => {
    const dir = join(root, 'plugin/runtime/node_modules');
    if (!existsSync(dir)) return;
    const sbom = JSON.parse(ev('sbom.cdx.json'));
    for (const c of sbom.components as { name: string; version: string; 'bom-ref': string }[]) {
      const rel = c['bom-ref'].replace(/@[^@]+$/, '');
      const p = join(root, 'plugin/runtime/node_modules', rel, 'package.json');
      expect(existsSync(p), c['bom-ref']).toBe(true);
      expect(JSON.parse(readFileSync(p, 'utf8')).version).toBe(c.version);
    }
  });

  it('the network-denial document separates what the guard loads from what the server loads', () => {
    const n = ev('network-denial.md');
    expect(n).toMatch(/Banned modules loaded by anything other than the guard: \*\*none\*\*/);
    expect(n).toMatch(/The guard itself .* requires/);
  });

  it('the threat model covers file access, subprocesses and the output directory', () => {
    const t = ev('threat-model.md').toLowerCase();
    for (const part of [
      'files outside',
      'output directory',
      'subprocess',
      'git',
      'network',
      'residual risks',
    ])
      expect(t, part).toContain(part);
  });

  it('the review log has a row for every milestone', () => {
    const r = ev('reviews.md');
    for (const m of ['M0', 'M1', 'M2', 'M3', 'M4', 'M5', 'M6', 'M7a', 'M7b', 'M8', 'M9', 'M10'])
      expect(r, m).toMatch(new RegExp(`^\\| ${m}[ ,]`, 'm'));
  });

  it('every production dependency has a license and an integrity hash in the pack', () => {
    const d = ev('dependencies.md');
    const rows = d
      .split('\n')
      .filter((l) => l.startsWith('| ') && !l.startsWith('| package') && !l.startsWith('| ---'));
    expect(rows.length).toBeGreaterThan(100);
    for (const row of rows) {
      const cells = row.split('|').map((c) => c.trim());
      expect(cells[3], row).not.toMatch(/UNKNOWN|NOT INSTALLED/);
      expect(cells[5], row).toMatch(/^sha(?:1|512)-/);
    }
  });

  it('exit criteria have no placeholders and every row has a status', () => {
    const e = ev('exit-criteria.md');
    expect(e).not.toMatch(/\b[A-Z]{3,}(?:_[A-Z]{2,})+\b/);
    const rows = e.split('\n').filter((l) => /^\| \d/.test(l));
    expect(rows.length).toBeGreaterThanOrEqual(9);
    for (const r of rows) expect(r, r).toMatch(/MET|NOT MEASURED|NOT RUN|NOT DONE|PARTIAL/);
  });
});

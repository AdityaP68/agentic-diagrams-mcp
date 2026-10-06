// The InfoSec evidence pack (brief 9.8) is complete and current: generated files match the tree, the hand-written
// documents have the parts the brief names, every milestone appears in the review log, and the perf baseline exists.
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

  it('the SBOM is CycloneDX without volatile fields and lists the production tree', () => {
    const sbom = JSON.parse(ev('sbom.cdx.json'));
    expect(sbom.bomFormat).toBe('CycloneDX');
    expect(sbom.serialNumber).toBeUndefined();
    expect(sbom.metadata.timestamp).toBeUndefined();
    const names = new Set(sbom.components.map((c: { name: string }) => c.name));
    for (const n of [
      'zod',
      '@viz-js/viz',
      'elkjs',
      '@resvg/resvg-wasm',
      '@modelcontextprotocol/sdk',
    ])
      expect(names.has(n), n).toBe(true);
    // development tools are not part of the runtime SBOM
    for (const n of ['vitest', 'typescript', 'eslint', 'prettier'])
      expect(names.has(n), n).toBe(false);
  });

  it('the network-denial document records that no banned module loads on the stdio path', () => {
    expect(ev('network-denial.md')).toMatch(
      /Banned modules loaded on the stdio path: \*\*none\*\*/,
    );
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

  it('the review log names every milestone', () => {
    const r = ev('reviews.md');
    for (const m of ['M0', 'M1', 'M2', 'M3', 'M4', 'M7a', 'M7b', 'M9', 'M10'])
      expect(r, m).toContain(m);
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
});

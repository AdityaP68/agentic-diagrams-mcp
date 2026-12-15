// T8 of docs/knowledge/spec/harness-efficiency.md (R9): scripts/gate.mjs, the one-run gate. Only the pure parts are
// tested here (classify, exitCode, resolveOut, failedFiles, the usage refusal); the gate itself runs the whole suite and
// must never be started from inside it. Red until scripts/gate.mjs exists.
import { mkdtempSync, mkdirSync, realpathSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadModule, nodeExports, repo, runNode } from './support.ts';

interface Gate {
  failedFiles(report: unknown, root: string): string[];
  classify(first: unknown, rerun: unknown | null, root: string): { red: string[]; flaky: string[] };
  exitCode(c: { red: string[]; flaky: string[] }): 0 | 1 | 3;
  resolveOut(out: string | undefined, root: string): string;
}
const load = (): Promise<Gate> => loadModule<Gate>('scripts/gate.mjs');

// the repo path has spaces in real life: the root here does too
const ROOT = '/work/some repo';
const abs = (rel: string): string => `${ROOT}/${rel}`;
/** A vitest JSON report: only `testResults[].name` (absolute) and `.status` are read, the rest is noise. */
const report = (...results: [string, 'passed' | 'failed'][]): unknown => ({
  numTotalTestSuites: results.length,
  success: results.every(([, s]) => s === 'passed'),
  testResults: results.map(([rel, status]) => ({
    name: abs(rel),
    status,
    message: status === 'failed' ? 'AssertionError: boom' : '',
    assertionResults: [{ title: 'x', status }],
    startTime: 1,
    endTime: 2,
  })),
});

describe('T8: failedFiles', () => {
  it('lists the failed files repo-relative, once each, sorted by code unit; passed and other states are ignored', async () => {
    const { failedFiles } = await load();
    const r = {
      testResults: [
        { name: abs('test/z/last.test.ts'), status: 'failed' },
        { name: abs('test/a/ok.test.ts'), status: 'passed' },
        { name: abs('test/B/upper.test.ts'), status: 'failed' },
        { name: abs('test/a/first.test.ts'), status: 'failed' },
        { name: abs('test/z/last.test.ts'), status: 'failed' }, // twice in one report
        { name: abs('test/s/skipped.test.ts'), status: 'skipped' },
        { name: abs('test/p/pending.test.ts'), status: 'pending' },
      ],
    };
    expect(failedFiles(r, ROOT)).toEqual([
      'test/B/upper.test.ts',
      'test/a/first.test.ts',
      'test/z/last.test.ts',
    ]);
  });

  it('a report with every file passed gives an empty list', async () => {
    const { failedFiles } = await load();
    expect(failedFiles(report(['test/a.test.ts', 'passed']), ROOT)).toEqual([]);
    expect(failedFiles({ testResults: [] }, ROOT)).toEqual([]);
  });
});

describe('T8: classify and exitCode (R9)', () => {
  it('nothing failed: green, exit 0', async () => {
    const { classify, exitCode } = await load();
    const first = report(['test/a.test.ts', 'passed'], ['test/b.test.ts', 'passed']);
    const c = classify(first, null, ROOT);
    expect(c).toEqual({ red: [], flaky: [] });
    expect(exitCode(c)).toBe(0);
  });

  it('failed in the first run and passed in the rerun is flaky, exit 3', async () => {
    const { classify, exitCode } = await load();
    const first = report(['test/a.test.ts', 'failed'], ['test/b.test.ts', 'passed']);
    const rerun = report(['test/a.test.ts', 'passed']);
    const c = classify(first, rerun, ROOT);
    expect(c).toEqual({ red: [], flaky: ['test/a.test.ts'] });
    expect(exitCode(c)).toBe(3);
  });

  it('failed twice is red, exit 1', async () => {
    const { classify, exitCode } = await load();
    const first = report(['test/a.test.ts', 'failed']);
    const rerun = report(['test/a.test.ts', 'failed']);
    const c = classify(first, rerun, ROOT);
    expect(c).toEqual({ red: ['test/a.test.ts'], flaky: [] });
    expect(exitCode(c)).toBe(1);
  });

  it('failed in the first run and absent from the rerun is red (it did not pass)', async () => {
    const { classify } = await load();
    const first = report(['test/a.test.ts', 'failed']);
    const rerun = report(['test/other.test.ts', 'passed']);
    expect(classify(first, rerun, ROOT)).toEqual({ red: ['test/a.test.ts'], flaky: [] });
    expect(classify(first, { testResults: [] }, ROOT)).toEqual({
      red: ['test/a.test.ts'],
      flaky: [],
    });
  });

  it('no rerun report (null) makes every first failure red', async () => {
    const { classify, exitCode } = await load();
    const first = report(
      ['test/a.test.ts', 'failed'],
      ['test/b.test.ts', 'failed'],
      ['test/c.test.ts', 'passed'],
    );
    const c = classify(first, null, ROOT);
    expect(c).toEqual({ red: ['test/a.test.ts', 'test/b.test.ts'], flaky: [] });
    expect(exitCode(c)).toBe(1);
  });

  it('mixed: some flaky and some red lists each, red wins the exit code; both lists are sorted by code unit', async () => {
    const { classify, exitCode } = await load();
    const first = report(
      ['test/z.test.ts', 'failed'],
      ['test/B.test.ts', 'failed'],
      ['test/a.test.ts', 'failed'],
      ['test/m.test.ts', 'failed'],
    );
    const rerun = report(
      ['test/z.test.ts', 'passed'],
      ['test/B.test.ts', 'failed'],
      ['test/a.test.ts', 'passed'],
      ['test/m.test.ts', 'failed'],
    );
    const c = classify(first, rerun, ROOT);
    expect(c).toEqual({
      red: ['test/B.test.ts', 'test/m.test.ts'],
      flaky: ['test/a.test.ts', 'test/z.test.ts'],
    });
    expect(exitCode(c)).toBe(1);
  });

  it('a first report without a testResults array is a worker crash: red, exit 1, never green or flaky', async () => {
    const { classify, exitCode } = await load();
    for (const first of [
      {},
      { testResults: 'nope' },
      { testResults: null },
      null,
      undefined,
      'oops',
      7,
    ]) {
      const c = classify(first, null, ROOT);
      // GUESS(G11): the red list is non-empty (it holds a marker) so the exit code follows from the lists alone
      expect(c.red.length, JSON.stringify(first)).toBeGreaterThan(0);
      expect(c.flaky).toEqual([]);
      expect(exitCode(c)).toBe(1);
      // a rerun that passes cannot rescue a crashed first run
      expect(exitCode(classify(first, report(['test/a.test.ts', 'passed']), ROOT))).toBe(1);
    }
  });

  it('is pure: the reports are not changed', async () => {
    const { classify } = await load();
    const first = report(['test/a.test.ts', 'failed']);
    const rerun = report(['test/a.test.ts', 'passed']);
    const copy = JSON.stringify([first, rerun]);
    classify(first, rerun, ROOT);
    expect(JSON.stringify([first, rerun])).toBe(copy);
  });

  it('exitCode: 0 for nothing, 3 for flaky only, 1 whenever anything is red', async () => {
    const { exitCode } = await load();
    expect(exitCode({ red: [], flaky: [] })).toBe(0);
    expect(exitCode({ red: [], flaky: ['test/a.test.ts'] })).toBe(3);
    expect(exitCode({ red: ['test/a.test.ts'], flaky: [] })).toBe(1);
    expect(exitCode({ red: ['test/a.test.ts'], flaky: ['test/b.test.ts'] })).toBe(1);
  });
});

describe('T8: resolveOut', () => {
  const real = (p: string): string => realpathSync(p);
  const fakeRepo = (): string => {
    const root = real(mkdtempSync(join(tmpdir(), 'gate-root-')));
    mkdirSync(join(root, 'work'));
    mkdirSync(join(root, 'src'));
    return root;
  };

  it('the default is <repo>/work/gate, absolute', async () => {
    const { resolveOut } = await load();
    const root = fakeRepo();
    const out = resolveOut(undefined, root);
    expect(isAbsolute(out)).toBe(true);
    // GUESS(G12): the default for this script is work/gate (a trailing slash is allowed)
    expect(resolve(out)).toBe(resolve(root, 'work', 'gate'));
  });

  it('a path under work/ resolves against the repo, an absolute path outside the repo is kept', async () => {
    const { resolveOut } = await load();
    const root = fakeRepo();
    const outside = real(mkdtempSync(join(tmpdir(), 'gate-out-')));
    expect(resolve(resolveOut('work/mine', root))).toBe(resolve(root, 'work', 'mine'));
    expect(resolve(resolveOut('work/a/b', root))).toBe(resolve(root, 'work', 'a', 'b'));
    expect(resolve(resolveOut(join(root, 'work', 'abs'), root))).toBe(resolve(root, 'work', 'abs'));
    expect(resolve(resolveOut(outside, root))).toBe(resolve(outside));
    expect(isAbsolute(resolveOut('work/mine', root))).toBe(true);
  });

  it('any other path in the repo, or a .. segment anywhere, is refused', async () => {
    const { resolveOut } = await load();
    const root = fakeRepo();
    const outside = real(mkdtempSync(join(tmpdir(), 'gate-out-')));
    for (const bad of [
      'src',
      'src/out',
      'test/golden',
      '.',
      './src',
      'docs',
      join(root, 'src'),
      join(root, 'src', 'x'),
      root,
      'work/../src',
      'work/../../escape',
      '../outside',
      'work/a/../b',
      `${outside}/a/../b`,
    ])
      expect(() => resolveOut(bad, root), bad).toThrow();
    expect(existsSync(join(root, 'src', 'out'))).toBe(false);
  });
});

describe('T8: the script as a program', () => {
  it('importing it runs nothing and prints nothing (it exports the four functions)', () => {
    const r = nodeExports('scripts/gate.mjs');
    expect(r.stderr).toBe('');
    expect(r.status).toBe(0);
    const names = r.stdout.replace(/^EXPORTS:/, '').split(',');
    for (const n of ['classify', 'exitCode', 'failedFiles', 'resolveOut'])
      expect(names).toContain(n);
    expect(r.stdout.startsWith('EXPORTS:')).toBe(true);
  });

  it('a refused --out is a usage error: exit 2, a one-line `gate:` message on stderr, no stack, nothing run', () => {
    // refused before anything runs: this must come back at once (the full gate would take minutes)
    const r = runNode(['scripts/gate.mjs', '--out', join(repo, 'src')], { timeout: 20_000 });
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/^gate: .+/);
    expect(r.stderr).not.toMatch(/\n\s+at /);
    expect(r.stdout).not.toMatch(/gate: (green|flaky|red)/);
  });
});

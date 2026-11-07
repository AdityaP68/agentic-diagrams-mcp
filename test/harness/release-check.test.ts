// Audit F6: a release verdict states exactly what ran, what failed and what was not measured.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, symlinkSync, copyFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REQUIRED_STEPS, runRelease } from '../../scripts/release-check.mjs';

type Result = { status: string; name: string };
type GitOut = { status: number; stdout: string };
const gitOf =
  (dirty: string[] = [], head = 'abc1234', status = 0) =>
  (args: string[]): GitOut =>
    args[0] === 'rev-parse'
      ? { status, stdout: head + '\n' }
      : { status, stdout: dirty.map((d) => ` M ${d}`).join('\n') };
const deps = (over: Record<string, unknown> = {}) => ({
  git: gitOf(),
  run: () => 0,
  has: () => true,
  ...over,
});

describe('release check', () => {
  it('passes only when every required step passes on a clean tree', () => {
    const r = runRelease(deps());
    expect(r.exit).toBe(0);
    expect(r.verdict).toBe('PASS');
    expect(r.steps.map((s: Result) => s.name)).toEqual(expect.arrayContaining(REQUIRED_STEPS));
  });

  it('a failing step exits 1 and the later steps still run and are recorded', () => {
    const ran: string[] = [];
    const r = runRelease(
      deps({
        run: (n: string) => {
          ran.push(n);
          return n === 'lint' ? 1 : 0;
        },
      }),
    );
    expect(r.exit).toBe(1);
    expect(r.verdict).toMatch(/^FAIL/);
    expect(ran).toContain('test:unit');
    expect(r.steps.find((s: Result) => s.name === 'lint')?.status).toBe('fail');
  });

  it('missing coverage and mutation tools are NOT MEASURED, named in the verdict, never passed', () => {
    const r = runRelease(deps({ has: () => false }));
    expect(r.exit).toBe(0);
    const cov = r.steps.find((s: Result) => s.name === 'coverage');
    expect(cov?.status).toBe('not-measured');
    expect(r.verdict).toBe('PASS (with unmeasured: coverage, mutation)');
  });

  it('a dirty tracked tree is not evidence: exit 2, nothing run', () => {
    const ran: string[] = [];
    const r = runRelease(
      deps({
        git: gitOf(['src/a.ts']),
        run: (n: string) => {
          ran.push(n);
          return 0;
        },
      }),
    );
    expect(r.exit).toBe(2);
    expect(ran).toEqual([]);
    expect(r.verdict).toMatch(/dirty/);
  });

  it('records the commit and keeps a fixed step order', () => {
    const r = runRelease(deps());
    expect(r.commit).toBe('abc1234');
    expect(r.steps.slice(0, 3).map((s: Result) => s.name)).toEqual([
      'typecheck',
      'lint',
      'format:check',
    ]);
  });

  it('git that fails is not evidence: exit 2, nothing runs (review: false clean)', () => {
    const ran: string[] = [];
    const r = runRelease(
      deps({
        git: gitOf([], '', 128),
        run: (n: string) => {
          ran.push(n);
          return 0;
        },
      }),
    );
    expect(r.exit).toBe(2);
    expect(ran).toEqual([]);
    expect(r.verdict).toMatch(/git/);
  });

  it('asks git for untracked files too: an untracked src file would be built and tested', () => {
    const seen: string[][] = [];
    runRelease(
      deps({
        git: (args: string[]) => {
          seen.push(args);
          return gitOf()(args);
        },
      }),
    );
    const status = seen.find((a) => a[0] === 'status');
    expect(status).toBeDefined();
    expect(status).not.toContain('--untracked-files=no');
  });

  it('run through a symlinked path the script still runs and does not exit 0 without a verdict', () => {
    const real = mkdtempSync(join(tmpdir(), 'relchk-'));
    try {
      mkdirSync(join(real, 'scripts'));
      copyFileSync(
        join(process.cwd(), 'scripts/release-check.mjs'),
        join(real, 'scripts/release-check.mjs'),
      );
      symlinkSync(real, real + '-link');
      const r = spawnSync(process.execPath, [join(real + '-link', 'scripts/release-check.mjs')], {
        encoding: 'utf8',
      });
      expect(r.stdout).toMatch(/release check/);
      expect(r.status).toBe(2); // no git repository here
    } finally {
      rmSync(real, { recursive: true, force: true });
      rmSync(real + '-link', { force: true });
    }
  });
});

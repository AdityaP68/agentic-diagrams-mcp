// Audit F6: a release verdict states exactly what ran, what failed and what was not measured.
import { describe, expect, it } from 'vitest';
import { REQUIRED_STEPS, runRelease } from '../../scripts/release-check.mjs';

type Result = { status: string; name: string };
const deps = (over: Record<string, unknown> = {}) => ({
  commit: 'abc1234',
  dirty: [] as string[],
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
        dirty: ['src/a.ts'],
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
});

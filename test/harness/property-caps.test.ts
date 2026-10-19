// Every property test is bounded: fast-check stops at the first failure (no shrinking) and after a time limit.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { PROPERTY_TIME_LIMIT_MS } from '../helpers/fast-check-setup.ts';

describe('property test caps', () => {
  it('are configured for every test file (vitest setupFiles)', () => {
    const g = fc.readConfigureGlobal();
    expect(g.endOnFailure).toBe(true);
    expect(g.interruptAfterTimeLimit).toBe(PROPERTY_TIME_LIMIT_MS);
    expect(g.interruptAfterTimeLimit).toBeLessThan(30_000); // below the default test timeout
  });

  it('a failing property reports its counterexample without shrinking', () => {
    const run = () =>
      fc.assert(
        fc.property(
          fc.array(fc.array(fc.integer(), { minLength: 50 }), { minLength: 50 }),
          (a) => a.length < 10,
        ),
      );
    expect(run).toThrow(/Counterexample/);
    expect(run).toThrow(/Shrunk 0 time/);
  });
});

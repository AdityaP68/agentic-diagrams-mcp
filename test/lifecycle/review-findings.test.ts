/* eslint-disable @typescript-eslint/no-explicit-any */
// Regression tests for review findings on the lifecycle spec schema.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { base, clone, errorOf, openLifecycle, type Lifecycle } from '../helpers/lifecycle.ts';

let lc: Lifecycle;
beforeAll(async () => {
  lc = await openLifecycle();
}, 60_000);
afterAll(async () => lc?.close());

/** The issues validate_diagram reports for a spec, as `path: expected` pairs. */
async function issuesOf(spec: unknown): Promise<string[]> {
  const v = await lc.validate(spec);
  expect(v.isError).toBe(true);
  return errorOf(v).issues.map((i: any) => String(i.path));
}

describe('a value that fails the id pattern gets exactly one issue (no state-reference issue on top)', () => {
  it('initial', async () => {
    const s = clone(base());
    s.initial = 'zqx:bad';
    expect(await issuesOf(s)).toEqual(['initial']);
  });
  it('transition from', async () => {
    const s = clone(base());
    s.transitions[0].from = 'zqx:bad';
    expect(await issuesOf(s)).toEqual(['transitions[0].from']);
  });
  it('transition to', async () => {
    const s = clone(base());
    s.transitions[0].to = 'zqx:bad';
    expect(await issuesOf(s)).toEqual(['transitions[0].to']);
  });
  it('a well-formed id that names no state still gets the state-reference issue', async () => {
    const s = clone(base());
    s.initial = 'nowhere';
    s.transitions[0].from = 'nowhere';
    s.transitions[1].to = 'nowhere';
    expect(await issuesOf(s)).toEqual(['initial', 'transitions[0].from', 'transitions[1].to']);
  });
});

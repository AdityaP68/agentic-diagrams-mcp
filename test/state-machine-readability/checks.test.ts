/* eslint-disable @typescript-eslint/no-explicit-any */
// Spec section 5 (R19-R21): the checks `lifecycle-spine-empty` (warn, at `layout.spine`) and `lifecycle-jump-fallback`
// (info, at `transitions[i].jump`) in both tools and for every audience, in the existing order; the render stats
// `jumps` and `spine` (only when non-zero); validate_diagram stats unchanged.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AUDIENCES, base, openLifecycle, type Lifecycle } from '../helpers/lifecycle.ts';
import {
  JUMP_FALLBACK,
  NEW_HINTS,
  SPINE_EMPTY,
  checksProblemsAgainst,
  expectedNewStats,
  fin,
  mini,
  st,
  tr,
} from '../helpers/state-machine-readability.ts';

let lc: Lifecycle;
beforeAll(async () => {
  lc = await openLifecycle();
}, 60_000);
afterAll(async () => lc?.close());

/** validate_diagram that must accept the spec; returns the structured result. */
async function validated(spec: unknown): Promise<any> {
  const v = await lc.validate(spec);
  expect(v.isError, JSON.stringify(v.structuredContent).slice(0, 400)).toBeFalsy();
  return v.structuredContent;
}
const itemsOf = (checks: any, code: string): any[] =>
  checks.items.filter((i: any) => i.code === code);

/** A spec with `layout.spine` but no happy transition leaving initial (only a happy self-loop). */
const spineEmpty = (audience?: string): any => {
  const s = mini(
    'a',
    [st('a'), st('b'), fin('c')],
    [tr('a', 'a', { happy: true, event: 'again' }), tr('a', 'b'), tr('b', 'c', { happy: true })],
    { spine: true },
  );
  if (audience) s.audience = audience;
  return s;
};
/** A non-final state whose only arrival is a jump (R11), and a second state reached only by two jumps. */
const fallback = (audience?: string): any => {
  const s = mini(
    's',
    [st('s'), st('m'), st('n'), fin('end')],
    [
      tr('s', 'm', { jump: true }),
      tr('m', 'n', { jump: true }),
      tr('s', 'n', { jump: true }),
      tr('n', 'end'),
      tr('m', 'end'),
    ],
  );
  if (audience) s.audience = audience;
  return s;
};

describe('R19 lifecycle-spine-empty', () => {
  for (const audience of AUDIENCES)
    it(`${audience}: one warn item at layout.spine, in validate_diagram and render_diagram`, async () => {
      const spec = spineEmpty(audience);
      const v = await validated(spec);
      expect(checksProblemsAgainst(v.checks, spec)).toEqual([]);
      const items = itemsOf(v.checks, SPINE_EMPTY);
      expect(items).toEqual([
        { code: SPINE_EMPTY, severity: 'warn', path: 'layout.spine', hint: NEW_HINTS[SPINE_EMPTY] },
      ]);
      expect(v.valid).toBe(true);
      const r = await lc.render(spec, { preview: false });
      expect(r.isError).toBeFalsy();
      expect(checksProblemsAgainst(r.structuredContent.checks, spec)).toEqual([]);
      expect(itemsOf(r.structuredContent.checks, SPINE_EMPTY)).toHaveLength(1);
    });

  it('no happy transition at all: one item', async () => {
    const s = base();
    s.layout = { spine: true };
    const v = await validated(s);
    expect(itemsOf(v.checks, SPINE_EMPTY)).toHaveLength(1);
    expect(checksProblemsAgainst(v.checks, s)).toEqual([]);
  });

  it('not reported when the spine exists, or when layout.spine is absent or false', async () => {
    const ok = base();
    ok.transitions[0].happy = true;
    ok.layout = { spine: true };
    expect(itemsOf((await validated(ok)).checks, SPINE_EMPTY)).toEqual([]);
    for (const layout of [undefined, {}, { spine: false }, { repeatFinals: true }]) {
      const s = base();
      if (layout !== undefined) s.layout = layout;
      const v = await validated(s);
      expect(itemsOf(v.checks, SPINE_EMPTY), JSON.stringify(layout)).toEqual([]);
      expect(v.checks).toEqual({ counts: { error: 0, warn: 0, info: 0 }, items: [], total: 0 });
    }
  });
});

describe('R20 lifecycle-jump-fallback', () => {
  for (const audience of AUDIENCES)
    it(`${audience}: one info item per fallback transition with jump, at transitions[i].jump`, async () => {
      const spec = fallback(audience);
      const v = await validated(spec);
      expect(checksProblemsAgainst(v.checks, spec)).toEqual([]);
      expect(itemsOf(v.checks, JUMP_FALLBACK)).toEqual([
        {
          code: JUMP_FALLBACK,
          severity: 'info',
          path: 'transitions[0].jump',
          hint: NEW_HINTS[JUMP_FALLBACK],
        },
        {
          code: JUMP_FALLBACK,
          severity: 'info',
          path: 'transitions[1].jump',
          hint: NEW_HINTS[JUMP_FALLBACK],
        },
      ]);
      const r = await lc.render(spec, { preview: false });
      expect(checksProblemsAgainst(r.structuredContent.checks, spec)).toEqual([]);
      expect(itemsOf(r.structuredContent.checks, JUMP_FALLBACK)).toHaveLength(2);
    });

  it('a jump into the initial state is never a fallback', async () => {
    const spec = mini('s', [st('s'), fin('end')], [tr('s', 'end'), tr('end', 's', { jump: true })]);
    const v = await validated(spec);
    expect(itemsOf(v.checks, JUMP_FALLBACK)).toEqual([]);
  });

  it('a repeated final with a normal canonical arrival emits nothing', async () => {
    const spec = mini(
      's',
      [st('s'), st('a'), fin('end')],
      [tr('s', 'a'), tr('s', 'end'), tr('a', 'end')],
      { repeatFinals: true },
    );
    const v = await validated(spec);
    expect(itemsOf(v.checks, JUMP_FALLBACK)).toEqual([]);
    expect(checksProblemsAgainst(v.checks, spec)).toEqual([]);
  });

  it('a repeated final reached only by jumps reports its first arrival', async () => {
    const spec = mini(
      's',
      [st('s'), st('a'), fin('end')],
      [tr('s', 'a'), tr('a', 'end', { jump: true }), tr('s', 'end', { jump: true })],
      { repeatFinals: true },
    );
    const v = await validated(spec);
    expect(itemsOf(v.checks, JUMP_FALLBACK).map((i: any) => i.path)).toEqual([
      'transitions[1].jump',
    ]);
  });

  it('both new codes sort with the existing ones (warn before info, then code, then path)', async () => {
    const spec = fallback('business');
    spec.layout = { spine: true };
    for (const t of spec.transitions) delete t.by; // trigger-stated warns too
    spec.states[1].label = 'Pay now'; // state-names info
    const v = await validated(spec);
    expect(checksProblemsAgainst(v.checks, spec)).toEqual([]);
    const codes = v.checks.items.map((i: any) => i.code);
    expect(codes).toContain(SPINE_EMPTY);
    expect(codes).toContain(JUMP_FALLBACK);
    expect(codes.indexOf(SPINE_EMPTY)).toBeLessThan(codes.indexOf('lifecycle-trigger-stated'));
    expect(codes.lastIndexOf(JUMP_FALLBACK)).toBeLessThan(codes.indexOf('lifecycle-state-names'));
  });
});

describe('R21 stats', () => {
  it('render stats gain jumps and spine only when non-zero; spec counts unchanged', async () => {
    const cases: any[] = [base(), spineEmpty(), fallback()];
    const withBoth = mini(
      's',
      [st('s'), st('a'), st('b'), fin('end')],
      [
        tr('s', 'a', { happy: true }),
        tr('a', 'b', { happy: true }),
        tr('b', 'end', { happy: true }),
        tr('s', 'b', { jump: true }),
        tr('s', 'end'),
      ],
      { spine: true, repeatFinals: true },
    );
    cases.push(withBoth);
    for (const spec of cases) {
      const r = await lc.render(spec, { preview: false });
      expect(r.isError).toBeFalsy();
      const stats = r.structuredContent.stats;
      const want = expectedNewStats(spec);
      expect('jumps' in stats, 'jumps present').toBe('jumps' in want);
      expect('spine' in stats, 'spine present').toBe('spine' in want);
      if (want.jumps !== undefined) expect(stats.jumps).toBe(want.jumps);
      if (want.spine !== undefined) expect(stats.spine).toBe(want.spine);
      expect(stats.states).toBe(spec.states.length);
      expect(stats.transitions).toBe(spec.transitions.length);
    }
    expect(expectedNewStats(withBoth)).toEqual({ jumps: 2, spine: 4 });
  });

  it('validate_diagram stats are unchanged: states, finals, choices, transitions only', async () => {
    const spec = fallback();
    spec.layout = { spine: true, repeatFinals: true };
    const v = await validated(spec);
    expect(v.stats).toEqual({ states: 4, finals: 1, choices: 0, transitions: 5 });
  });
});

/* eslint-disable @typescript-eslint/no-explicit-any */
// Spec section 3 (W7-W9) and the repeat rows of the test table (W8-W12): `states[i].jumpsInto: "allButOne"` makes a
// state of any type a repeated state (R5 canonical source, R6 other sources drawn to copies, R7-R11 as today) when it
// has at least two distinct sources, with or without `layout`. Lowering is read on the in-process seam and compared with
// the independent oracle of `support.ts`.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openLifecycle, type Lifecycle } from '../helpers/lifecycle.ts';
import { fin, mini, st, tr } from '../helpers/state-machine-readability.ts';
import {
  analyse,
  bare,
  expectedIr,
  ids,
  lower,
  nodeOf,
  targets,
  withLayout,
  withoutNew,
} from './support.ts';

let lc: Lifecycle;
beforeAll(async () => {
  lc = await openLifecycle();
}, 60_000);
afterAll(async () => lc?.close());

const J = { jumpsInto: 'allButOne' } as const;

/** The IR must equal the oracle built from the IR of the same spec without any new field, layout or jump. */
function oracleEquals(spec: any): any {
  const got = lower(spec);
  expect(got).toEqual(expectedIr(spec, lower(bare(spec))));
  return got;
}

/** s -> a, s -> b, a -> x, b -> x, s -> x (x has three sources: a, b, s), x -> end. No layout at all. */
const threeSources = (
  x: Record<string, unknown> = J,
  edits: (t: any[]) => void = () => undefined,
): any => {
  const transitions = [
    tr('s', 'a'),
    tr('s', 'b'),
    tr('a', 'x'),
    tr('b', 'x'),
    tr('s', 'x'),
    tr('x', 'end'),
  ];
  edits(transitions);
  return mini('s', [st('s'), st('a'), st('b'), st('x', x), fin('end')], transitions);
};

describe('W8: a normal state with three sources and no happy arrival', () => {
  it('the first source is canonical, two copies read "to <label>" as pills, X keeps one arrival (no layout needed)', () => {
    const spec = threeSources();
    expect(spec.layout).toBeUndefined();
    const g = oracleEquals(spec);
    expect(ids(g)).toEqual(['@start', 's', 'a', 'b', 'x', 'end', '@jump:b:x', '@jump:s:x']);
    expect(targets(g)).toEqual(['s', 'a', 'b', 'x', '@jump:b:x', '@jump:s:x', 'end']);
    expect(g.edges.filter((e: any) => e.target === 'x')).toHaveLength(1);
    for (const id of ['@jump:b:x', '@jump:s:x'])
      expect(nodeOf(g, id)).toEqual({
        id,
        label: 'to x state',
        kind: 'state',
        draw: { shape: 'pill' },
      });
  });

  it('the copies take the tone of X; the real node and every other node are as without the field', () => {
    const g = oracleEquals(threeSources({ ...J, tone: 'warn' }));
    expect(nodeOf(g, '@jump:b:x').draw).toEqual({ shape: 'pill', tone: 'warn' });
    const plain = lower(withoutNew(threeSources({ tone: 'warn' })));
    expect(g.nodes.slice(0, plain.nodes.length)).toEqual(plain.nodes);
  });

  it('two transitions from one source count once: the distinct sources decide', () => {
    const spec = threeSources(J, (t) => t.push(tr('a', 'x', { event: 'again' })));
    const g = oracleEquals(spec);
    expect(targets(g).filter((t) => t === '@jump:a:x')).toHaveLength(0);
    expect(g.edges.filter((e: any) => e.target === 'x')).toHaveLength(2);
    expect(analyse(spec).copies.map((c) => c.id)).toEqual(['@jump:b:x', '@jump:s:x']);
  });
});

describe('W9: the happy arrival is canonical', () => {
  it('a happy second arrival keeps the real node; the first and the third go to copies', () => {
    const spec = threeSources(J, (t) => (t[3].happy = true));
    const g = oracleEquals(spec);
    expect(targets(g)).toEqual(['s', 'a', 'b', '@jump:a:x', 'x', '@jump:s:x', 'end']);
    expect(ids(g).slice(6)).toEqual(['@jump:a:x', '@jump:s:x']);
  });

  it('with a spine, the spine transition into X wins over an earlier happy arrival', () => {
    // spine s -> a -> x; the happy b -> x comes earlier in the arrivals of x only when listed first
    const spec = mini(
      's',
      [st('s'), st('a'), st('b'), st('x', J), fin('end')],
      [
        tr('s', 'a', { happy: true }),
        tr('s', 'b'),
        tr('b', 'x', { happy: true }),
        tr('a', 'x', { happy: true }),
        tr('x', 'end', { happy: true }),
      ],
      { spine: true },
    );
    const g = oracleEquals(spec);
    expect(targets(g)).toEqual(['s', 'a', 'b', '@jump:b:x', 'x', 'end']);
  });

  it('a spine without repeatFinals still repeats a jumpsInto state (the spine is found whenever it is needed)', () => {
    const spec = mini(
      's',
      [st('s'), st('a'), st('b'), st('x', J)],
      [tr('s', 'a', { happy: true }), tr('a', 'x', { happy: true }), tr('s', 'b'), tr('b', 'x')],
      { spine: true },
    );
    const g = oracleEquals(spec);
    expect(ids(g).slice(-1)).toEqual(['@jump:b:x']);
    expect(g.edges.filter((e: any) => e.draw?.spine === true)).toHaveLength(3);
  });
});

describe('W8: fewer than two distinct sources do nothing', () => {
  it('two parallel transitions from one source: no copy, the IR equals the spec without the field', () => {
    const spec = mini(
      's',
      [st('s'), st('a', J), fin('end')],
      [tr('s', 'a'), tr('s', 'a', { event: 'again' }), tr('a', 'end')],
    );
    const g = lower(spec);
    expect(g).toEqual(lower(withoutNew(spec)));
    expect(ids(g)).toEqual(['@start', 's', 'a', 'end']);
  });

  it('no issue either: validate_diagram returns the same result with and without the field', async () => {
    const spec = mini(
      's',
      [st('s'), st('a', J), fin('end')],
      [tr('s', 'a'), tr('s', 'a', { event: 'again' }), tr('a', 'end')],
    );
    const a = (await lc.validate(spec)).structuredContent;
    const b = (await lc.validate(withoutNew(spec))).structuredContent;
    expect(a).toEqual(b);
    const d = await lc.drawn(spec);
    expect(d.sc.stats.jumps).toBeUndefined();
  }, 120_000);

  it('a state with one arrival, and one with none, are untouched', () => {
    const spec = mini(
      's',
      [st('s', J), st('a', J), st('lonely', J), fin('end')],
      [tr('s', 'a'), tr('a', 'end')],
    );
    expect(lower(spec)).toEqual(lower(withoutNew(spec)));
  });

  it('explicit jump: true into a jumpsInto state behaves as today', () => {
    const spec = mini(
      's',
      [st('s'), st('a', J), fin('end')],
      [tr('s', 'a'), tr('s', 'a', { event: 'again', jump: true }), tr('a', 'end')],
    );
    const g = oracleEquals(spec);
    expect(ids(g)).toEqual(['@start', 's', 'a', 'end', '@jump:s:a']);
    expect(targets(g)).toEqual(['s', 'a', '@jump:s:a', 'end']);
    expect(g).toEqual(lower(withoutNew(spec)));
  });
});

describe('W7: any state type, with or without repeatFinals', () => {
  it('a final with jumpsInto is repeated without layout.repeatFinals; a final without it is not', () => {
    const spec = (extra: Record<string, unknown>): any =>
      mini(
        's',
        [st('s'), st('a'), st('b'), fin('end', extra), fin('other')],
        [
          tr('s', 'a'),
          tr('s', 'b'),
          tr('a', 'end'),
          tr('b', 'end'),
          tr('a', 'other'),
          tr('b', 'other'),
        ],
      );
    const g = oracleEquals(spec(J));
    expect(ids(g).slice(-1)).toEqual(['@jump:b:end']);
    expect(nodeOf(g, '@jump:b:end').draw).toEqual({ shape: 'bullseye', badge: 'final' });
    expect(ids(oracleEquals(spec({})))).toEqual(['@start', 's', 'a', 'b', 'end', 'other']);
  });

  // GUESS(G8): a copy of a choice state is a pill reading "to <label>" with no tone (R8 for a non-final target)
  it('a choice state with two sources gets one copy, a pill reading "to <label>"', () => {
    const spec = mini(
      's',
      [st('s'), st('a'), { id: 'c', label: 'Route', type: 'choice', ...J }, fin('end')],
      [
        tr('s', 'a'),
        tr('s', 'c'),
        tr('a', 'c'),
        { from: 'c', to: 'end', guard: 'ok', by: 'system' },
      ],
    );
    const g = oracleEquals(spec);
    expect(targets(g)).toEqual(['s', 'a', 'c', '@jump:a:c', 'end']);
    expect(nodeOf(g, '@jump:a:c')).toEqual({
      id: '@jump:a:c',
      label: 'to Route',
      kind: 'state',
      draw: { shape: 'pill' },
    });
  });

  it('repeatFinals and jumpsInto together: both rules apply, the copy order is by lowest transition index', () => {
    const spec = mini(
      's',
      [st('s'), st('a'), st('x', J), fin('end')],
      [tr('s', 'a'), tr('s', 'x'), tr('a', 'x'), tr('a', 'end'), tr('x', 'end')],
      { repeatFinals: true },
    );
    const g = oracleEquals(spec);
    expect(ids(g).slice(5)).toEqual(['@jump:a:x', '@jump:x:end']);
  });

  it('jumpsInto does not turn repeatFinals on for other finals (W7 a stays final-only)', () => {
    const spec = mini(
      's',
      [st('s'), st('a', J), st('b'), fin('end')],
      [tr('s', 'a'), tr('s', 'b'), tr('a', 'end'), tr('b', 'end')],
    );
    const g = oracleEquals(spec);
    expect(ids(g)).toEqual(['@start', 's', 'a', 'b', 'end']);
  });
});

describe('W9: the initial state', () => {
  it('jumpsInto on initial with two sources: one arrival on the real node, one copy; the @start edge is unchanged', () => {
    const spec = mini(
      's',
      [st('s', J), st('a'), st('b'), fin('end')],
      [tr('s', 'a'), tr('s', 'b'), tr('a', 's'), tr('b', 's'), tr('a', 'end')],
    );
    const g = oracleEquals(spec);
    const plain = lower(withoutNew(spec));
    expect(g.edges[0]).toEqual(plain.edges[0]);
    expect(g.edges[0]).toMatchObject({ source: '@start', target: 's' });
    expect(g.edges.slice(1).filter((e: any) => e.target === 's')).toHaveLength(1);
    expect(targets(g)).toEqual(['s', 'a', 'b', 's', '@jump:b:s', 'end']);
    expect(ids(g).slice(-1)).toEqual(['@jump:b:s']);
    expect(nodeOf(g, '@jump:b:s').label).toBe('to s state');
  });

  it('every arrival into initial a jump: the first stays a copy (initial is never a fallback target)', () => {
    const spec = mini(
      's',
      [st('s', J), st('a'), st('b')],
      [tr('s', 'a'), tr('s', 'b'), tr('a', 's', { jump: true }), tr('b', 's', { jump: true })],
    );
    const g = oracleEquals(spec);
    expect(targets(g)).toEqual(['s', 'a', 'b', '@jump:a:s', '@jump:b:s']);
  });
});

describe('W12: jumpsInto together with an explicit jump on the canonical candidate', () => {
  it('R5 skips the jump: the next arrival is canonical, the jump is still drawn to its copy', () => {
    const spec = threeSources(J, (t) => (t[2].jump = true));
    const g = oracleEquals(spec);
    expect(targets(g)).toEqual(['s', 'a', 'b', '@jump:a:x', 'x', '@jump:s:x', 'end']);
    expect(ids(g).slice(6)).toEqual(['@jump:a:x', '@jump:s:x']);
  });

  it('every arrival a jump: the first is drawn to the real node (R11 fallback), the check reports it', async () => {
    const spec = threeSources(J, (t) => {
      t[2].jump = true;
      t[3].jump = true;
      t[4].jump = true;
    });
    const g = oracleEquals(spec);
    expect(targets(g)).toEqual(['s', 'a', 'b', 'x', '@jump:b:x', '@jump:s:x', 'end']);
    const v = (await lc.validate(spec)).structuredContent;
    expect(v.checks.items.map((i: any) => i.code)).toContain('lifecycle-jump-fallback');
  });
});

describe('the layout key order and the other layout keys do not change the repeat rule', () => {
  it('layout { spine: false, repeatFinals: false } plus jumpsInto repeats exactly the same states', () => {
    const spec = withLayout(threeSources(), { spine: false, repeatFinals: false });
    const g = oracleEquals(spec);
    expect(ids(g).slice(6)).toEqual(['@jump:b:x', '@jump:s:x']);
    expect(lower(withLayout(threeSources(), {}))).toEqual(lower(threeSources()));
  });
});

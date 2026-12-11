/* eslint-disable @typescript-eslint/no-explicit-any */
// Spec section 2 (R5-R12): copies of repeated finals and jump targets in the lowered IR (the saved `.json` beside the
// picture). Each small spec is checked twice: exact node and edge lists written out by hand from the rules, and the
// whole IR against the oracle, which derives it from the IR of the same spec without `layout` and `jump`.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openLifecycle, type Lifecycle } from '../helpers/lifecycle.ts';
import {
  analyse,
  expectedIr,
  fin,
  mini,
  st,
  strip,
  tr,
} from '../helpers/state-machine-readability.ts';

let lc: Lifecycle;
beforeAll(async () => {
  lc = await openLifecycle();
}, 60_000);
afterAll(async () => lc?.close());

const ids = (ir: any): string[] => ir.nodes.map((n: any) => n.id);
const targets = (ir: any): string[] => ir.edges.map((e: any) => e.target);
const node = (ir: any, id: string): any => ir.nodes.find((n: any) => n.id === id);

/** Renders the spec and its stripped twin; the IR must equal the oracle. Returns the saved IR. */
async function lowered(spec: any): Promise<any> {
  const full = await lc.drawn(spec);
  const plain = await lc.drawn(strip(spec));
  expect(full.ir).toEqual(expectedIr(spec, plain.ir));
  return full.ir;
}

/** `s -> a`, `s -> b`, `b -> end`, `a -> end`: a final reached from two states. */
const twoSources = (happySecond = false): any =>
  mini(
    's',
    [st('s'), st('a'), st('b'), fin('end')],
    [
      tr('s', 'a'),
      tr('s', 'b'),
      tr('b', 'end'),
      tr('a', 'end', happySecond ? { happy: true } : {}),
    ],
    { repeatFinals: true },
  );

describe('R5 canonical source of a repeated final', () => {
  it('no happy arrival: the first arrival in spec order keeps the real node', async () => {
    const ir = await lowered(twoSources());
    expect(ids(ir)).toEqual(['@start', 's', 'a', 'b', 'end', '@jump:a:end']);
    expect(targets(ir)).toEqual(['s', 'a', 'b', 'end', '@jump:a:end']);
  });

  it('the second arrival is happy: it keeps the real node, the first goes to a copy', async () => {
    const ir = await lowered(twoSources(true));
    expect(ids(ir)).toEqual(['@start', 's', 'a', 'b', 'end', '@jump:b:end']);
    expect(targets(ir)).toEqual(['s', 'a', 'b', '@jump:b:end', 'end']);
  });

  it('with a spine, the spine transition into the final wins over an earlier happy arrival', async () => {
    // spine s -> a -> end; b -> end is happy too and comes first, but b is not on the chain
    const spec = mini(
      's',
      [st('s'), st('a'), st('b'), fin('end')],
      [
        tr('s', 'a', { happy: true }),
        tr('s', 'b'),
        tr('b', 'end', { happy: true }),
        tr('a', 'end', { happy: true }),
      ],
      { spine: true, repeatFinals: true },
    );
    const ir = await lowered(spec);
    expect(targets(ir)).toEqual(['s', 'a', 'b', '@jump:b:end', 'end']);
    // without the spine the first happy arrival (from b) is canonical
    const noSpine = { ...spec, layout: { repeatFinals: true } };
    const ir2 = await lowered(noSpine);
    expect(targets(ir2)).toEqual(['s', 'a', 'b', 'end', '@jump:a:end']);
  });

  it('a jump arrival is skipped when choosing; the first non-jump arrival is canonical', async () => {
    const spec = mini(
      's',
      [st('s'), st('a'), st('b'), st('c'), fin('end')],
      [
        tr('s', 'a'),
        tr('s', 'b'),
        tr('s', 'c'),
        tr('a', 'end', { jump: true }),
        tr('b', 'end'),
        tr('c', 'end'),
      ],
      { repeatFinals: true },
    );
    const ir = await lowered(spec);
    expect(ids(ir).slice(6)).toEqual(['@jump:a:end', '@jump:c:end']);
    expect(targets(ir).slice(4)).toEqual(['@jump:a:end', 'end', '@jump:c:end']);
  });

  it('every transition from the canonical source reaches the real node (two of them)', async () => {
    const spec = mini(
      's',
      [st('s'), st('b'), fin('end')],
      [
        tr('s', 'end', { event: 'quick' }),
        tr('s', 'end', { event: 'slow' }),
        tr('s', 'b'),
        tr('b', 'end'),
      ],
      { repeatFinals: true },
    );
    const ir = await lowered(spec);
    expect(targets(ir)).toEqual(['s', 'end', 'end', 'b', '@jump:b:end']);
  });
});

describe('R6-R8 copies', () => {
  it('a final copy: same label, bullseye, badge final, target tone; no subtitle or description', async () => {
    const spec = twoSources();
    spec.states[3] = fin('end', {
      label: 'Closed for good',
      tone: 'good',
      description: 'all settled',
      internalName: 'CLOSED',
    });
    const ir = await lowered(spec);
    const c = node(ir, '@jump:a:end');
    expect(c).toEqual({
      id: '@jump:a:end',
      label: 'Closed for good',
      kind: 'state',
      draw: { shape: 'bullseye', badge: 'final', tone: 'good' },
    });
    // the real node keeps its description and subtitle
    expect(node(ir, 'end').draw.description).toBe('all settled');
  });

  it('a final copy without tone has no tone key', async () => {
    const ir = await lowered(twoSources());
    expect(node(ir, '@jump:a:end').draw).toEqual({ shape: 'bullseye', badge: 'final' });
  });

  it('a jump to a normal state: "to " + label, pill, target tone; no badge, subtitle or description', async () => {
    const spec = mini(
      's',
      [
        st('s'),
        st('m', { label: 'Reversing', tone: 'warn', description: 'undo', internalName: 'REV' }),
        fin('end'),
      ],
      [
        tr('s', 'm'),
        tr('m', 'end'),
        tr('s', 'end'),
        tr('m', 'm', { event: 'retry' }),
        tr('end', 'm', { jump: true }),
      ],
    );
    const ir = await lowered(spec);
    expect(node(ir, '@jump:end:m')).toEqual({
      id: '@jump:end:m',
      label: 'to Reversing',
      kind: 'state',
      draw: { shape: 'pill', tone: 'warn' },
    });
  });

  it('a jump to a final (repeatFinals off) is drawn like a final copy', async () => {
    const spec = mini(
      's',
      [st('s'), st('a'), fin('end', { label: 'Done' })],
      [tr('s', 'a'), tr('a', 'end'), tr('s', 'end', { jump: true })],
    );
    const ir = await lowered(spec);
    expect(node(ir, '@jump:s:end')).toEqual({
      id: '@jump:s:end',
      label: 'Done',
      kind: 'state',
      draw: { shape: 'bullseye', badge: 'final' },
    });
    expect(targets(ir)).toEqual(['s', 'a', 'end', '@jump:s:end']);
  });

  it('a jump to a choice state: "to " + label, pill', async () => {
    const spec = mini(
      's',
      [st('s'), st('a'), st('c', { type: 'choice', label: 'Route' }), fin('end')],
      [
        tr('s', 'c'),
        tr('a', 'c', { jump: true }),
        tr('s', 'a'),
        { from: 'c', to: 'end', guard: 'ok', by: 'system' },
        { from: 'c', to: 'a', guard: 'retry', by: 'system' },
      ],
    );
    const ir = await lowered(spec);
    expect(node(ir, '@jump:a:c')).toEqual({
      id: '@jump:a:c',
      label: 'to Route',
      kind: 'state',
      draw: { shape: 'pill' },
    });
  });

  it('a jump into the initial state is a copy (R11 never applies to initial)', async () => {
    const spec = mini(
      's',
      [st('s'), st('a'), fin('end')],
      [tr('s', 'a'), tr('a', 's', { jump: true }), tr('a', 'end')],
    );
    const ir = await lowered(spec);
    expect(targets(ir)).toEqual(['s', 'a', '@jump:a:s', 'end']);
    expect(node(ir, '@jump:a:s').label).toBe('to s state');
  });

  it('a copy keeps the edge label, kind and style (timeout dashed, plain transition)', async () => {
    const spec = mini(
      's',
      [st('s'), st('a'), st('m'), fin('end')],
      [
        tr('s', 'a'),
        tr('s', 'm'),
        tr('a', 'm', { after: '10 min', event: 'no answer', jump: true }),
        tr('m', 'end'),
      ],
    );
    const ir = await lowered(spec);
    const e = ir.edges[3];
    expect(e).toEqual({
      source: 'a',
      target: '@jump:a:m',
      kind: 'timeout',
      label: 'no answer (after 10 min)',
      draw: { style: 'dashed' },
    });
  });
});

describe('R7 one copy per pair, R9 node order, R10 edges', () => {
  it('parallel jumps of one pair share one copy; copies ordered by their lowest transition index', async () => {
    const spec = mini(
      's',
      [st('s'), st('a'), st('b'), st('x'), fin('end')],
      [
        tr('s', 'a'),
        tr('s', 'b'),
        tr('s', 'x'),
        tr('b', 'x', { event: 'one', jump: true }),
        tr('a', 'x', { event: 'two', jump: true }),
        tr('b', 'x', { event: 'three', jump: true }),
        tr('x', 'end'),
      ],
    );
    const ir = await lowered(spec);
    expect(ids(ir)).toEqual(['@start', 's', 'a', 'b', 'x', 'end', '@jump:b:x', '@jump:a:x']);
    expect(targets(ir)).toEqual(['s', 'a', 'b', 'x', '@jump:b:x', '@jump:a:x', '@jump:b:x', 'end']);
    expect(ir.edges).toHaveLength(spec.transitions.length + 1);
  });

  it('a jump and a non-canonical arrival of the same pair share the copy', async () => {
    const spec = mini(
      's',
      [st('s'), st('b'), fin('end')],
      [
        tr('s', 'b'),
        tr('s', 'end'),
        tr('b', 'end', { event: 'late', jump: true }),
        tr('b', 'end', { event: 'later' }),
      ],
      { repeatFinals: true },
    );
    const ir = await lowered(spec);
    expect(ids(ir)).toEqual(['@start', 's', 'b', 'end', '@jump:b:end']);
    expect(targets(ir)).toEqual(['s', 'b', 'end', '@jump:b:end', '@jump:b:end']);
  });

  it('every state keeps its real node, even when all its arrivals but the fallback are copies', async () => {
    const spec = twoSources();
    spec.transitions[2].jump = true;
    spec.transitions[3].jump = true;
    const ir = await lowered(spec);
    expect(ids(ir)).toEqual(['@start', 's', 'a', 'b', 'end', '@jump:a:end']);
    expect(targets(ir)).toEqual(['s', 'a', 'b', 'end', '@jump:a:end']);
  });

  it('long ids: two 64-character state ids give a 135-character copy id; all ids unique', async () => {
    const x = `x${'-'.repeat(62)}x`;
    const y = `y${'_'.repeat(62)}y`;
    expect(x).toHaveLength(64);
    const spec = mini(
      's',
      [st('s'), st(x, { label: 'X state' }), st(y, { label: 'Y state' }), fin('end')],
      [
        tr('s', x, { event: 'to x' }),
        tr('s', y, { event: 'to y' }),
        tr(x, y, { jump: true, event: 'jump to y' }),
        tr(y, 'end', { event: 'y done' }),
        tr(x, 'end', { event: 'x done' }),
      ],
    );
    const ir = await lowered(spec);
    const id = `@jump:${x}:${y}`;
    expect(id).toHaveLength(135);
    expect(ids(ir)).toContain(id);
    expect(new Set(ids(ir)).size).toBe(ir.nodes.length);
  });

  it('state ids that look alike (a, a-b, a_b, b) never give the same copy id', async () => {
    const names = ['a', 'a-b', 'a_b', 'b', 'b-a'];
    const transitions: any[] = names.map((n) => tr('s', n));
    for (const f of names)
      for (const t of names)
        if (f !== t) transitions.push(tr(f, t, { jump: true, event: `j ${f} ${t}` }));
    const spec = mini('s', [st('s'), ...names.map((n) => st(n))], transitions);
    spec.states.push(fin('end'));
    for (const n of names) spec.transitions.push(tr(n, 'end'));
    const ir = await lowered(spec);
    expect(new Set(ids(ir)).size).toBe(ir.nodes.length);
    expect(ir.nodes.length).toBe(1 + spec.states.length + names.length * (names.length - 1));
  });
});

describe('R11 fallback', () => {
  it('a non-final state whose only arrival is a jump: that arrival is drawn to the real node', async () => {
    const spec = mini(
      's',
      [st('s'), st('m'), fin('end')],
      [tr('s', 'm', { jump: true }), tr('m', 'end')],
    );
    const ir = await lowered(spec);
    expect(ids(ir)).toEqual(['@start', 's', 'm', 'end']);
    expect(targets(ir)).toEqual(['s', 'm', 'end']);
    expect(analyse(spec).fallbacks).toEqual([0]);
  });

  it('two jump arrivals: the first is the fallback, the second a copy', async () => {
    const spec = mini(
      's',
      [st('s'), st('a'), st('m'), fin('end')],
      [tr('s', 'a'), tr('a', 'm', { jump: true }), tr('s', 'm', { jump: true }), tr('m', 'end')],
    );
    const ir = await lowered(spec);
    expect(targets(ir)).toEqual(['s', 'a', 'm', '@jump:s:m', 'end']);
  });

  it('a repeated final whose arrivals are all jumps: the first is drawn to the real node', async () => {
    const spec = twoSources();
    spec.transitions[2].jump = true;
    spec.transitions[3].jump = true;
    expect(analyse(spec).fallbacks).toEqual([2]);
    const ir = await lowered(spec);
    expect(targets(ir)[3]).toBe('end');
  });
});

describe('R12 nothing changes without jump and repeatFinals', () => {
  for (const layout of [undefined, {}, { spine: false }, { repeatFinals: false }])
    it(`layout ${JSON.stringify(layout)}: only @start and the states`, async () => {
      const spec = twoSources();
      if (layout === undefined) delete spec.layout;
      else spec.layout = layout;
      const d = await lc.drawn(spec);
      expect(ids(d.ir)).toEqual(['@start', 's', 'a', 'b', 'end']);
      expect(targets(d.ir)).toEqual(['s', 'a', 'b', 'end', 'end']);
      expect(JSON.stringify(d.ir)).not.toContain('@jump:');
      expect(JSON.stringify(d.ir)).not.toContain('"spine"');
    });

  it('spine alone (no repeatFinals, no jump) adds no copy', async () => {
    const spec = twoSources(true);
    spec.transitions[0].happy = true;
    spec.layout = { spine: true };
    const d = await lc.drawn(spec);
    expect(ids(d.ir)).toEqual(['@start', 's', 'a', 'b', 'end']);
  });

  it('a final reached twice from one state is not repeated', async () => {
    const spec = mini(
      's',
      [st('s'), fin('end')],
      [tr('s', 'end', { event: 'one' }), tr('s', 'end', { event: 'two' })],
      { repeatFinals: true },
    );
    const d = await lc.drawn(spec);
    expect(ids(d.ir)).toEqual(['@start', 's', 'end']);
  });
});

/* eslint-disable @typescript-eslint/no-explicit-any */
// Spec section 4 lowering (W10) and the tone rows of the test table (W13, W14): `layout.toneArrows: true` gives every
// transition without `happy: true` whose target state has tone warn or bad `draw.tone` = that tone, after `style`.
// Happy edges, the @start edge and edges into other tones are unchanged. Read on the in-process seam and against the
// independent oracle of `support.ts`.
import { describe, expect, it } from 'vitest';
import { fin, mini, st, tr } from '../helpers/state-machine-readability.ts';
import {
  bare,
  expectedIr,
  keysOf,
  lazy,
  lower,
  nodeOf,
  targets,
  tonedTransitions,
  withLayout,
} from './support.ts';

const TONE = { toneArrows: true };

/** The IR must equal the oracle built from the IR of the same spec without any new field, layout or jump. */
function oracleEquals(spec: any): any {
  const got = lower(spec);
  expect(got).toEqual(expectedIr(spec, lower(bare(spec))));
  return got;
}
/** The draw of the IR edge of transition `i` (edge 0 is the @start edge). */
const drawOf = (g: any, i: number): any => g.edges[i + 1].draw;

/** Targets: warn w, bad b, good g, level-1 l, untoned u, neutral n; the initial state s has tone warn. */
const sheet = (layout: Record<string, unknown> = TONE): any =>
  mini(
    's',
    [
      st('s', { tone: 'warn' }),
      st('w', { tone: 'warn' }),
      st('b', { tone: 'bad' }),
      st('g', { tone: 'good' }),
      st('l', { tone: 'level-1' }),
      st('u'),
      st('n', { tone: 'neutral' }),
      fin('end'),
    ],
    [
      tr('s', 'w'), // 0 warn
      tr('s', 'b'), // 1 bad
      tr('s', 'g'), // 2 good
      tr('s', 'l'), // 3 level-1
      tr('s', 'u'), // 4 untoned
      tr('s', 'n'), // 5 neutral
      tr('u', 'b', { happy: true }), // 6 happy into bad: untoned
      tr('u', 'w', { after: '5 min' }), // 7 timeout into warn: dashed, then tone
      tr('u', 's'), // 8 into the initial state (tone warn): toned; @start is not
      tr('u', 'end'), // 9 into a final without tone
    ],
    layout,
  );

describe('W10 and the W13 test row: which edges carry a tone', () => {
  const getG = lazy(() => oracleEquals(sheet()));

  it('non-happy edges into warn and bad states carry that tone', () => {
    const g = getG();
    expect(drawOf(g, 0)).toEqual({ tone: 'warn' });
    expect(drawOf(g, 1)).toEqual({ tone: 'bad' });
  });

  it('good, level-1, untoned, neutral and a final without tone leave the edge as it was', () => {
    const g = getG();
    for (const i of [2, 3, 4, 5, 9]) expect(drawOf(g, i), `transition ${i}`).toBeUndefined();
  });

  it('a happy edge into bad is not toned: it keeps its thick style', () => {
    const g = getG();
    expect(drawOf(g, 6)).toEqual({ style: 'thick' });
  });

  it('a timeout into warn is { style: dashed, tone: warn }, in this key order', () => {
    const g = getG();
    expect(drawOf(g, 7)).toEqual({ style: 'dashed', tone: 'warn' });
    expect(keysOf(drawOf(g, 7))).toEqual(['style', 'tone']);
    expect(g.edges[8].kind).toBe('timeout');
  });

  // GUESS(G9): the @start edge never carries a tone even when the initial state has tone warn; a transition into the initial
  // state is toned by the general rule
  it('an edge into the initial state follows the same rule; the @start edge never carries a tone', () => {
    const g = getG();
    expect(drawOf(g, 8)).toEqual({ tone: 'warn' });
    expect(g.edges[0].source).toBe('@start');
    expect(g.edges[0].draw?.tone).toBeUndefined();
    expect(g.edges[0]).toEqual(lower(bare(sheet())).edges[0]);
  });

  it('exactly the oracle set carries a tone, and nothing but edge draw tone changes', () => {
    const g = getG();
    const want = tonedTransitions(sheet());
    expect([...want.keys()]).toEqual([0, 1, 7, 8]);
    const got = g.edges.flatMap((e: any, k: number) => (e.draw?.tone ? [k - 1] : []));
    expect(got).toEqual([...want.keys()]);
    const plain = lower(bare(sheet()));
    expect(g.nodes).toEqual(plain.nodes);
    expect(targets(g)).toEqual(targets(plain));
  });

  it('toneArrows false and absent: no edge has a tone, the IR is the IR without the field', () => {
    const off = JSON.stringify(lower(bare(sheet())));
    expect(JSON.stringify(lower(sheet({ toneArrows: false })))).toBe(off);
    expect(JSON.stringify(lower(sheet({})))).toBe(off);
  });

  it('node tones and shapes are unchanged by the option (the legend rules read them)', () => {
    const g = getG();
    for (const s of ['w', 'b', 'g', 'l'])
      expect(nodeOf(g, s)).toEqual(nodeOf(lower(bare(sheet())), s));
  });
});

describe('W14: edges to copies take the tone of the real state', () => {
  it('a jump into a bad state: the edge to the copy has tone bad (the copy node keeps its pill and tone)', () => {
    const spec = mini(
      's',
      [st('s'), st('a'), st('b', { tone: 'bad' })],
      [tr('s', 'a'), tr('s', 'b'), tr('a', 'b', { jump: true })],
      TONE,
    );
    const g = oracleEquals(spec);
    expect(drawOf(g, 2)).toEqual({ tone: 'bad' });
    expect(g.edges[3].target).toBe('@jump:a:b');
    expect(nodeOf(g, '@jump:a:b').draw).toEqual({ shape: 'pill', tone: 'bad' });
    expect(drawOf(g, 1)).toEqual({ tone: 'bad' });
  });

  it('a repeated final with tone warn: every arrival, copy or real, is toned warn', () => {
    const spec = mini(
      's',
      [st('s'), st('a'), st('b'), fin('end', { tone: 'warn' })],
      [tr('s', 'a'), tr('s', 'b'), tr('a', 'end'), tr('b', 'end')],
      { ...TONE, repeatFinals: true, finalShape: 'box' },
    );
    const g = oracleEquals(spec);
    expect(drawOf(g, 2)).toEqual({ tone: 'warn' });
    expect(drawOf(g, 3)).toEqual({ tone: 'warn' });
    expect(g.edges[4].target).toBe('@jump:b:end');
    expect(nodeOf(g, '@jump:b:end').draw).toEqual({ shape: 'box', badge: 'final', tone: 'warn' });
  });

  it('a jumpsInto state with tone bad: the real arrival and the copy arrivals are all toned bad', () => {
    const spec = mini(
      's',
      [st('s'), st('a'), st('x', { tone: 'bad', jumpsInto: 'allButOne' })],
      [tr('s', 'a'), tr('s', 'x'), tr('a', 'x', { after: '1 h' })],
      TONE,
    );
    const g = oracleEquals(spec);
    expect(drawOf(g, 1)).toEqual({ tone: 'bad' });
    expect(drawOf(g, 2)).toEqual({ style: 'dashed', tone: 'bad' });
    expect(g.edges[3].target).toBe('@jump:a:x');
  });

  it('a happy edge to a copy (a happy arrival that is not canonical) stays untoned', () => {
    // two happy arrivals into the repeated final: the first is canonical, the second goes to a copy but is happy
    const spec = mini(
      's',
      [st('s'), st('a'), st('b'), fin('end', { tone: 'bad' })],
      [
        tr('s', 'a', { happy: true }),
        tr('s', 'b'),
        tr('a', 'end', { happy: true }),
        tr('b', 'end', { happy: true }),
      ],
      { ...TONE, repeatFinals: true },
    );
    const g = oracleEquals(spec);
    expect(drawOf(g, 3)).toEqual({ style: 'thick' });
    expect(g.edges[4].target).toBe('@jump:b:end');
  });
});

describe('W10 with the spine and the other layout keys', () => {
  it('spine edges are happy and keep { style: thick, spine: true } with no tone, also into a warn state', () => {
    const spec = mini(
      's',
      [st('s'), st('w', { tone: 'warn' }), fin('end')],
      [tr('s', 'w', { happy: true }), tr('w', 'end', { happy: true }), tr('s', 'end')],
      { spine: true, ...TONE },
    );
    const g = oracleEquals(spec);
    expect(drawOf(g, 0)).toEqual({ style: 'thick', spine: true });
    expect(drawOf(g, 1)).toEqual({ style: 'thick', spine: true });
  });

  it('toneArrows with finalShape box: node and edge changes are independent', () => {
    const both = lower(withLayout(sheet({}), { toneArrows: true, finalShape: 'box' }));
    const onlyTone = lower(sheet());
    const onlyBox = lower(withLayout(sheet({}), { finalShape: 'box' }));
    expect(both.edges).toEqual(onlyTone.edges);
    expect(both.nodes).toEqual(onlyBox.nodes);
  });
});

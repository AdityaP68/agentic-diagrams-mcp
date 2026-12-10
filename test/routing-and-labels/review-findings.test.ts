/* eslint-disable @typescript-eslint/no-explicit-any */
// Regression tests for the findings of the independent review of routing-and-labels (H1, H2, H3, M2, L3, L4) and the
// decisions C15 and C17 of spec section 7. One file, named by finding in each title.
import { describe, expect, it } from 'vitest';
import { GraphSchema } from '../../src/ir/schema.ts';
import { buildElkGraph } from '../../src/render/elk.ts';
import { buildModel } from '../../src/render/model.ts';
import { placeLabels } from '../../src/render/canvas/labels.ts';
import { layoutOfSpec, seamChecks, transferStates } from '../helpers/canvas.ts';
import { edge, ir, node } from '../helpers/draw.ts';
import {
  geometryOf,
  labelMeetings,
  noOverlapProblems,
  rectGap,
  rectsMeet,
} from '../helpers/routing-and-labels.ts';

const thoroughness = (graph: any): string | undefined => {
  const m = buildModel(GraphSchema.parse(graph), { theme: 'light', rankdir: 'TB' });
  return buildElkGraph(m, 'TB').layoutOptions?.['elk.layered.thoroughness'];
};

describe('H2 (C17): ELK thoroughness 30 only for draw mode graphs with a label or a crow end, not large', () => {
  const two = (e: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
    ir([node('a'), node('b')], [edge('a', 'b', e)], extra);
  it('a draw graph without edge labels and crow ends keeps 7', () => {
    expect(thoroughness(two({}, { draw: {} }))).toBe('7');
    expect(thoroughness(two({ draw: { head: 'arrow' } }, { draw: {} }))).toBe('7');
  });
  it('a plain graph (no draw) keeps 7 even with a label', () => {
    expect(thoroughness(two({ label: 'x' }))).toBe('7');
  });
  it('a draw graph with one labelled edge, a crow head or a crow tail uses 30', () => {
    expect(thoroughness(two({ label: 'x' }, { draw: {} }))).toBe('30');
    expect(thoroughness(two({ draw: { head: 'crow-one-many' } }, { draw: {} }))).toBe('30');
    expect(thoroughness(two({ draw: { tail: 'crow-zero-one' } }, { draw: {} }))).toBe('30');
  });
  it('a large draw graph uses 1', () => {
    const nodes = Array.from({ length: 160 }, (_, i) => node(`n${i}`));
    const edges = Array.from({ length: 300 }, (_, i) =>
      edge(`n${i % 160}`, `n${(i * 7 + 1) % 160}`, { label: 'x' }),
    ).filter((e) => e.source !== e.target);
    expect(thoroughness(ir(nodes, edges, { draw: {} }))).toBe('1');
  });
});

describe('H1, L3: labels on a graph keep ELK place unless a strictly better one exists, and stay on the page', () => {
  const graph = () =>
    ir(
      [node('a'), node('b')],
      [
        edge('a', 'b', { label: 'submit' }),
        edge('b', 'b', { label: 'retry' }),
        edge('b', 'b', { label: 'poll' }),
      ],
      { draw: {} },
    );
  it('no label meets a node, none meets another label, and every label lies inside the page', async () => {
    const g = await geometryOf(graph());
    const rects = [...g.nodes];
    for (const e of g.edges)
      if (e.label) {
        for (const r of rects)
          expect(rectsMeet(e.label, r), `edge ${e.index} meets a node`).toBe(false);
        expect(e.label.x).toBeGreaterThanOrEqual(0);
        expect(e.label.y).toBeGreaterThanOrEqual(0);
        expect(e.label.x + e.label.w).toBeLessThanOrEqual(g.width);
        expect(e.label.y + e.label.h).toBeLessThanOrEqual(g.height);
      }
    expect(labelMeetings(g)).toEqual([]);
  });
  it('placeLabels: a given place that is not attached stays unless a candidate scores strictly lower, and never moves onto a node', () => {
    const route: [number, number][] = [
      [0, 50],
      [200, 50],
    ];
    const node = { x: 80, y: 20, w: 40, h: 20 }; // sits just above the middle of the route
    const run = (keep: any) =>
      placeLabels({
        width: 300,
        height: 100,
        margin: 0,
        boxes: [],
        solids: [node],
        edges: [{ points: route, head: false, tail: false }],
        sizes: [{ w: 30, h: 12 }],
        keep: [keep],
        rowLines: [],
        colLines: [],
        laneRows: [],
        laneCols: [],
        clamp: true,
      })[0]!;
    // the given place is 3 px from the node: not attached (4 px), but it does not meet the node
    const given = { x: 85, y: 43, w: 30, h: 12 };
    expect(rectsMeet(given, node)).toBe(false);
    expect(rectGap(given, node)).toBeLessThan(4);
    const got = run(given);
    expect(rectsMeet(got, node)).toBe(false);
    // a place far from every route is replaced by one on the route
    const far = run({ x: 10, y: 80, w: 30, h: 12 });
    expect(far.y).toBeLessThanOrEqual(56);
  });
  it('placeLabels: with the budget spent, a label keeps its given place and the verdict says whether it is attached', () => {
    const route: [number, number][] = [
      [0, 50],
      [200, 50],
    ];
    const out = placeLabels({
      width: 300,
      height: 100,
      margin: 0,
      boxes: [],
      edges: [{ points: route, head: false, tail: false }],
      sizes: [{ w: 30, h: 12 }],
      keep: [{ x: 10, y: 80, w: 30, h: 12 }],
      rowLines: [],
      colLines: [],
      laneRows: [],
      laneCols: [],
      budget: 0,
    })[0]!;
    expect({ x: out.x, y: out.y }).toEqual({ x: 10, y: 80 });
    expect(out.overlap).toBe(true);
  });
});

describe('H3 (C15): no two edges share a line; a remaining overlap is a finding', () => {
  // property run, seed 1: the stubs of e0 (b4 to b2) and e4 (b0 to b1) lay on one line across a gutter
  const SPEC = {
    title: 'Generated',
    rows: [{ id: 'r0' }, { id: 'r1' }],
    columns: [{ id: 'c0' }, { id: 'c1' }, { id: 'c2' }, { id: 'c3' }],
    boxes: [
      { id: 'b0', row: 'r0', col: 'c2', label: 'Told the result', shape: 'box' },
      { id: 'b1', row: 'r1', col: 'c3', label: 'Order eligible?', shape: 'note' },
      { id: 'b2', row: 'r0', col: 'c3', label: 'Pay back', shape: 'note' },
      { id: 'b3', row: 'r0', col: 'c1', label: 'Order eligible?', shape: 'note' },
      { id: 'b4', row: 'r1', col: 'c2', label: 'Order eligible?', shape: 'box' },
      { id: 'b5', row: 'r0', col: 'c0', label: 'Pay back', shape: 'box' },
    ],
    edges: [
      { id: 'e0', from: 'b4', to: 'b2', label: 'ok' },
      { id: 'e1', from: 'b4', to: 'b5', label: 'ok' },
      { id: 'e2', from: 'b5', to: 'b3', label: 'ok' },
      { id: 'e3', from: 'b2', to: 'b5', label: 'yes' },
      { id: 'e4', from: 'b0', to: 'b1', label: 'yes' },
    ],
  };
  it('ports that line up across a gutter are separated (the later stub slides along its box side)', async () => {
    const { spec, layout } = await layoutOfSpec(SPEC);
    expect(noOverlapProblems(spec, layout)).toEqual([]);
    expect(
      (await seamChecks(spec, layout)).filter((f) => f.code === 'canvas-route-overlap'),
    ).toEqual([]);
  });
  it('a layout whose edges overlap raises canvas-route-overlap on the later edge, with the earlier one related', async () => {
    const { spec, layout } = await layoutOfSpec(SPEC);
    const [x0, y0] = layout.edges[0].points[0] as [number, number];
    const fake = {
      ...layout,
      edges: layout.edges.map((e: any, i: number) =>
        i === 4
          ? {
              ...e,
              points: [
                [x0, y0],
                [x0 + 20, y0],
                [x0 + 20, y0 + 40],
              ],
            }
          : e,
      ),
    };
    const found = (await seamChecks(spec, fake)).filter((f) => f.code === 'canvas-route-overlap');
    expect(found.map((f) => f.path)).toEqual(['edges[4]']);
    expect(found[0].related).toEqual(['edges[0]']);
    expect(found[0].severity).toBe('warn');
  });
});

describe('M2: the repair rounds never turn a complete layout into TIMEOUT', () => {
  it('a deadline that ends inside the repair gives the first layout, still valid', async () => {
    const full = await layoutOfSpec(transferStates());
    const first = await layoutOfSpec(transferStates(), { maxRepairRounds: 0 });
    // the picture does need the repair, or the test proves nothing
    expect(JSON.stringify(first.layout)).not.toBe(JSON.stringify(full.layout));
    // a clock that passes the deadline at its n-th reading
    const run = async (n: number): Promise<any | 'TIMEOUT'> => {
      let calls = 0;
      try {
        return (
          await layoutOfSpec(transferStates(), { deadline: 1, now: () => (++calls > n ? 2 : 0) })
        ).layout;
      } catch (e: any) {
        if (e?.code === 'TIMEOUT') return 'TIMEOUT';
        throw e;
      }
    };
    // readings of a complete run
    let total = 0;
    await layoutOfSpec(transferStates(), { deadline: 1, now: () => (total++, 0) });
    // the smallest allowance that finishes the first layout
    let lo = 0;
    let hi = total;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((await run(mid)) === 'TIMEOUT') lo = mid + 1;
      else hi = mid;
    }
    expect(lo, 'the first layout needs fewer readings than the repaired one').toBeLessThan(total);
    const tight = await run(lo);
    expect(tight).not.toBe('TIMEOUT');
    // the first layout: its boxes and routes (with the deadline inside its label retry, the labels stay as first placed)
    const shape = (l: any) =>
      JSON.stringify({ boxes: l.boxes, routes: l.edges.map((e: any) => e.points) });
    expect(shape(tight)).toBe(shape(first.layout));
    // one reading less is a real TIMEOUT: the stage before the repair is not optional
    if (lo > 0) expect(await run(lo - 1)).toBe('TIMEOUT');
  }, 120_000);
});

describe('L4: a diamond that spans columns keeps its port on the tip when an inner gutter widens', () => {
  it('the south port of a spanning diamond is at the middle of its bottom border', async () => {
    const raw = {
      title: 'Spanning diamond',
      rows: [{ id: 'r0' }, { id: 'r1' }, { id: 'r2' }],
      columns: [{ id: 'c0' }, { id: 'c1' }],
      boxes: [
        { id: 'd', row: 'r0', col: 'c0', colSpan: 2, label: 'Decide', shape: 'diamond' },
        { id: 'x', row: 'r1', col: 'c0', label: 'Left' },
        { id: 'y', row: 'r1', col: 'c1', label: 'Right' },
        { id: 'z', row: 'r2', col: 'c1', label: 'Done' },
      ],
      edges: [
        // a label on a straight arrow between neighbours opens the gutter between the two columns, inside the span
        { id: 'e0', from: 'x', to: 'y', label: 'a long label on the arrow between them' },
        { id: 'e1', from: 'd', to: 'z', exit: 's', enter: 'n' },
      ],
    };
    const { layout } = await layoutOfSpec(raw);
    const d = layout.boxes.find((b: any) => b.id === 'd');
    const start = layout.edges[1].points[0] as [number, number];
    expect(start[1]).toBe(d.y + d.h);
    expect(Math.abs(start[0] - (d.x + d.w / 2))).toBeLessThanOrEqual(1);
    const gap = layout.columns[1].x - (layout.columns[0].x + layout.columns[0].w);
    expect(gap, 'the inner gutter is wider than the minimum').toBeGreaterThan(24);
  });
});

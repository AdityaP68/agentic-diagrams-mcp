/* eslint-disable @typescript-eslint/no-explicit-any */
// C20 (spec section 7): two segments of different edges on one line (or on lines less than 8 px apart) that do not overlap
// leave at least 24 px between their nearest ends; end to end they read as one flow. Found on TRANSFER-STATES by the
// picture check of the regenerated goldens.
import { describe, expect, it } from 'vitest';
import { separateStubs } from '../../src/render/canvas/stubs.ts';
import { layoutOfSpec, seamChecks, transferStates } from '../helpers/canvas.ts';
import { endToEndProblems, segmentsOf, type Pt } from '../helpers/routing-and-labels.ts';

const edgeIndex = (spec: any, id: string): number => spec.edges.findIndex((e: any) => e.id === id);

/** The nearest ends of two segments of edges a and b on lines less than 8 px apart, and how far apart they are. */
function nearestEnds(pa: Pt[], pb: Pt[]): { across: number; gap: number }[] {
  const out: { across: number; gap: number }[] = [];
  for (const [a0, a1] of segmentsOf(pa))
    for (const [b0, b1] of segmentsOf(pb)) {
      const h = a0[1] === a1[1] && b0[1] === b1[1];
      const v = a0[0] === a1[0] && b0[0] === b1[0];
      if (!h && !v) continue;
      const ax = h ? 0 : 1;
      const across = h ? Math.abs(a0[1] - b0[1]) : Math.abs(a0[0] - b0[0]);
      const lo = Math.max(Math.min(a0[ax], a1[ax]), Math.min(b0[ax], b1[ax]));
      const hi = Math.min(Math.max(a0[ax], a1[ax]), Math.max(b0[ax], b1[ax]));
      out.push({ across, gap: lo - hi });
    }
  return out;
}

describe('C20 on TRANSFER-STATES: no two flows end to end on one line', () => {
  for (const theme of ['light', 'dark'] as const)
    it(`${theme}: "confirmed hit" and "every undo confirmed", "analyst clears" and "same currency" are apart`, async () => {
      const { spec, layout } = await layoutOfSpec(transferStates(), {}, theme);
      for (const [x, y] of [
        ['t8', 't25'],
        ['t9', 't13'],
      ] as const) {
        const a = layout.edges[edgeIndex(spec, x)].points as Pt[];
        const b = layout.edges[edgeIndex(spec, y)].points as Pt[];
        const close = nearestEnds(a, b).filter((p) => p.across < 8 && p.gap >= -1 && p.gap < 24);
        expect(close, `${x} and ${y}`).toEqual([]);
      }
      expect(endToEndProblems(spec, layout)).toEqual([]);
      expect(
        (await seamChecks(spec, layout, theme)).filter((f) => f.code === 'canvas-route-overlap'),
      ).toEqual([]);
    });
});

describe('C20 in canvasChecks and in the stub separation', () => {
  const RAW = {
    title: 'Two flows',
    rows: [{ id: 'r0' }, { id: 'r1' }],
    columns: [{ id: 'c0' }, { id: 'c1' }],
    boxes: [
      { id: 'a', row: 'r0', col: 'c0', label: 'A' },
      { id: 'b', row: 'r0', col: 'c1', label: 'B' },
      { id: 'c', row: 'r1', col: 'c0', label: 'C' },
      { id: 'd', row: 'r1', col: 'c1', label: 'D' },
    ],
    edges: [
      { id: 'e0', from: 'a', to: 'b' },
      { id: 'e1', from: 'c', to: 'd' },
    ],
  };
  it('two segments end to end on one line within 24 px raise canvas-route-overlap on the later edge', async () => {
    const { spec, layout } = await layoutOfSpec(RAW);
    const fake = {
      ...layout,
      edges: [
        {
          ...layout.edges[0],
          points: [
            [100, 300],
            [200, 300],
          ],
        },
        {
          ...layout.edges[1],
          points: [
            [210, 300],
            [300, 300],
          ],
        },
      ],
    };
    expect(endToEndProblems(spec, fake)).toHaveLength(1);
    const found = (await seamChecks(spec, fake)).filter((f) => f.code === 'canvas-route-overlap');
    expect(found.map((f) => f.path)).toEqual(['edges[1]']);
    expect(found[0].related).toEqual(['edges[0]']);
    // 24 px apart, or 8 px off the line, is fine
    for (const pts of [
      [
        [224, 300],
        [300, 300],
      ],
      [
        [210, 308],
        [300, 308],
      ],
    ]) {
      const ok = { ...fake, edges: [fake.edges[0], { ...fake.edges[1], points: pts }] };
      expect(endToEndProblems(spec, ok)).toEqual([]);
      expect((await seamChecks(spec, ok)).filter((f) => f.code === 'canvas-route-overlap')).toEqual(
        [],
      );
    }
  });
  it('separateStubs moves a stub that meets another end to end across a gutter at least 8 px off its line', () => {
    // two boxes facing each other across a gutter; each edge leaves its box at y = 100 and turns in the gutter
    const box = (x: number) => ({
      x,
      y: 60,
      w: 100,
      h: 80,
      r0: 0,
      r1: 0,
      c0: 0,
      c1: 0,
      shape: 'box',
    });
    const routes: Pt[][] = [
      [
        [100, 100],
        [140, 100],
        [140, 20],
      ],
      [
        [200, 100],
        [150, 100],
        [150, 180],
      ],
    ];
    separateStubs({
      routes,
      from: [0, 1],
      to: [2, 3],
      movable: [true, true],
      rects: [box(0), box(200), box(0), box(200)],
      tick: () => {},
    });
    const [a, b] = routes;
    expect(a![0]).toEqual([100, 100]);
    expect(Math.abs(b![0]![1] - 100)).toBeGreaterThanOrEqual(8);
    expect(b![0]![0]).toBe(200);
    expect(b![1]![1]).toBe(b![0]![1]);
  });
});

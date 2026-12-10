/* eslint-disable @typescript-eslint/no-explicit-any */
// Regression (spec C15, C16): the saved spec test/fixtures/routing/r5-vs-a2.json, found by a property run, where the 6 px
// track rule (R5), the lane keep-out (A2) and the "own track" rule pulled against each other. It must hold A1-A4, R5 and
// the no-overlap rule in light and dark, with no route fallback (the straight fallback was the old way out).
import { describe, expect, it } from 'vitest';
import { layoutOfSpec, layoutProblems, routingProblems, seamChecks } from '../helpers/canvas.ts';
import {
  canvasParallelProblems,
  innerKeepOutProblems,
  noOverlapProblems,
  outerKeepOutProblems,
  r5VsA2,
  unattachedEdges,
} from '../helpers/routing-and-labels.ts';

describe('r5-vs-a2.json', () => {
  for (const theme of ['light', 'dark'] as const)
    it(`${theme}: A2, A3, R5 and the no-overlap rule hold, and no edge is a route fallback`, async () => {
      const { spec, layout } = await layoutOfSpec(r5VsA2(), {}, theme);
      expect(outerKeepOutProblems(spec, layout), 'A2').toEqual([]);
      expect(innerKeepOutProblems(spec, layout), 'A1').toEqual([]);
      expect(canvasParallelProblems(spec, layout), 'A3').toEqual([]);
      expect(routingProblems(spec, layout), 'R5, R6, R8').toEqual([]);
      expect(layoutProblems(spec, layout), 'layout rules').toEqual([]);
      expect(noOverlapProblems(spec, layout), 'C16').toEqual([]);
      expect(
        layout.edges.filter((e: any) => e.fallback).map((e: any) => e.id),
        'route fallbacks',
      ).toEqual([]);
      const found = await seamChecks(spec, layout, theme);
      expect(found.filter((f: any) => f.code === 'canvas-route-fallback')).toEqual([]);
      // A4: an unattached label is reported (it need not be attached on this spec)
      const reported = new Set(
        found.filter((f: any) => f.code === 'canvas-label-overlap').map((f: any) => f.path),
      );
      for (const k of unattachedEdges(spec, layout))
        expect(reported.has(`edges[${k}].label`), `edge ${k}`).toBe(true);
    });

  it('the same layout in both themes and the same bytes twice', async () => {
    const a = await layoutOfSpec(r5VsA2(), {}, 'light');
    const b = await layoutOfSpec(r5VsA2(), {}, 'dark');
    const c = await layoutOfSpec(r5VsA2(), {}, 'light');
    expect(JSON.stringify(b.layout)).toBe(JSON.stringify(a.layout));
    expect(JSON.stringify(c.layout)).toBe(JSON.stringify(a.layout));
  });
});

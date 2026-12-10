/* eslint-disable @typescript-eslint/no-explicit-any */
// Property tests of A1-A4 and the section 6 guarantees on small generated canvases: for any schema-valid spec the layout
// is identical for a key-reordered spec (integer geometry, no time, no order), bands are a function of the rows, auto
// routes stay inside the band area, no flow runs along an inner band edge, side-by-side segments are 8 px apart (when no
// box side is crowded), every label is within 12 px of its own route, and every label that is not attached is reported.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { clone, layoutOfSpec, nonIntegers, reordered, seamChecks } from '../helpers/canvas.ts';
import {
  bandsOf,
  canvasItems,
  canvasParallelProblems,
  unreportedEndToEnd,
  innerKeepOutProblems,
  noOverlapProblems,
  outerKeepOutProblems,
  routeDistance,
  unattachedEdges,
} from '../helpers/routing-and-labels.ts';

const labels = [undefined, undefined, 'ok', 'yes', 'no', 'refund refused', 'WWWW WWWW WWWW WWWW'];
const shapes = ['rounded', 'box', 'note', 'pill'];

const arb = fc.record({
  rows: fc.integer({ min: 1, max: 4 }),
  cols: fc.integer({ min: 2, max: 6 }),
  labelled: fc.constantFrom('all', 'none'),
  boxes: fc.array(
    fc.record({
      cell: fc.nat(60),
      shape: fc.constantFrom(...shapes),
      label: fc.constantFrom('A', 'Pay back', 'Order eligible?', 'Told the result'),
    }),
    { minLength: 2, maxLength: 10 },
  ),
  edges: fc.array(fc.record({ a: fc.nat(9), b: fc.nat(9), label: fc.constantFrom(...labels) }), {
    minLength: 1,
    maxLength: 7,
  }),
});

const build = (g: any): any => {
  const rows = Array.from({ length: g.rows }, (_, i) => ({
    id: `r${i}`,
    ...(g.labelled === 'all' ? { label: `Row ${i}` } : {}),
  }));
  const columns = Array.from({ length: g.cols }, (_, i) => ({ id: `c${i}` }));
  const used = new Set<string>();
  const boxes: any[] = [];
  for (const b of g.boxes) {
    const r = Math.floor(b.cell / g.cols) % g.rows;
    const c = b.cell % g.cols;
    if (used.has(`${r}:${c}`)) continue;
    used.add(`${r}:${c}`);
    boxes.push({
      id: `b${boxes.length}`,
      row: `r${r}`,
      col: `c${c}`,
      label: b.label,
      shape: b.shape,
    });
  }
  while (boxes.length < 2) {
    boxes.push({ id: `b${boxes.length}`, row: 'r0', col: `c${boxes.length}`, label: 'A' });
  }
  const edges = g.edges.map((e: any, i: number) => ({
    id: `e${i}`,
    from: boxes[e.a % boxes.length].id,
    to: boxes[(e.b + (e.b % boxes.length === e.a % boxes.length ? 1 : 0)) % boxes.length].id,
    ...(e.label !== undefined ? { label: e.label } : {}),
  }));
  return { title: 'Generated', rows, columns, boxes, edges };
};

describe('A1-A4 and determinism on generated canvases', () => {
  it('bands follow the rows; routes keep out of lane borders; labels are near their route or reported; same bytes for a reordered spec', async () => {
    await fc.assert(
      fc.asyncProperty(arb, async (g) => {
        const raw = build(g);
        const msg = JSON.stringify(raw);
        const { spec, layout } = await layoutOfSpec(raw);
        expect(nonIntegers(layout), msg).toEqual([]);
        // bands: one per row with a label or color, in row order
        const wanted = spec.rows
          .map((r: any, i: number) => (r.label !== undefined || r.color !== undefined ? i : -1))
          .filter((i: number) => i >= 0);
        expect(
          bandsOf(layout).map((b) => b.row),
          msg,
        ).toEqual(wanted);
        // A1, A2 (vacuous without bands)
        expect(innerKeepOutProblems(spec, layout), msg).toEqual([]);
        expect(outerKeepOutProblems(spec, layout), msg).toEqual([]);
        // C15/C16: every segment on its own track, stubs included
        expect(noOverlapProblems(spec, layout), msg).toEqual([]);
        // C20: two edges end to end on one line within 24 px are separated, or reported when no port can move
        expect(await unreportedEndToEnd(spec, layout), msg).toEqual([]);
        // A3 (a crowded box side promises no gap, D2)
        if (!layout.boxes.some((b: any) => b.crowded))
          expect(canvasParallelProblems(spec, layout), msg).toEqual([]);
        // A4: within 12 px of the own route always; not attached means reported
        for (const it of canvasItems(spec, layout))
          if (it.label)
            expect(routeDistance(it.label, it.route), `${it.name} ${msg}`).toBeLessThanOrEqual(12);
        const reported = new Set(
          (await seamChecks(spec, layout))
            .filter((f: any) => f.code === 'canvas-label-overlap')
            .map((f: any) => f.path),
        );
        for (const k of unattachedEdges(spec, layout))
          expect(reported.has(`edges[${k}].label`), `edge ${k} ${msg}`).toBe(true);
        // determinism
        const again = await layoutOfSpec(reordered(clone(raw)));
        expect(JSON.stringify(again.layout), msg).toBe(JSON.stringify(layout));
      }),
      { numRuns: 60, seed: 20261210 },
    );
  }, 120_000);

  it('the layout of the same spec is the same in light and dark', async () => {
    await fc.assert(
      fc.asyncProperty(arb, async (g) => {
        const raw = build(g);
        const a = await layoutOfSpec(raw, {}, 'light');
        const b = await layoutOfSpec(raw, {}, 'dark');
        expect(JSON.stringify(b.layout), JSON.stringify(raw)).toBe(JSON.stringify(a.layout));
      }),
      { numRuns: 25, seed: 20261211 },
    );
  }, 120_000);
});

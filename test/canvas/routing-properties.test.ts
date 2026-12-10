/* eslint-disable @typescript-eslint/no-explicit-any */
// Property tests of the routing rules on small generated canvases (spec R5-R8, section 5 canvas-label-overlap, section 8
// determinism): for any schema-valid spec with auto routes, tracks are 6 px apart, ports are distinct, routes have at
// most 6 bends, the 30a rules still hold, canvas-label-overlap is raised for exactly the labels that fail R7, and the
// layout is identical for a key-reordered spec. The generator keeps every box on a rectangular shape (diamond, circle and
// bullseye keep side midpoints, C10) and at most 6 edges and no loops (loops put two ports on one side), so a box side holds only a few ports.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  clone,
  labelDistanceProblems,
  labelViolations,
  layoutOfSpec,
  layoutProblems,
  reordered,
  routingProblems,
  seamChecks,
} from '../helpers/canvas.ts';
import {
  unreportedEndToEnd,
  innerKeepOutProblems,
  noOverlapProblems,
  outerKeepOutProblems,
  rectsMeet,
  unattachedEdges,
} from '../helpers/routing-and-labels.ts';

const labels = [undefined, undefined, 'ok', 'yes', 'no', 'refund refused', 'WWWW WWWW WWWW WWWW'];
const shapes = ['rounded', 'box', 'note', 'pill'];

const arb = fc.record({
  rows: fc.integer({ min: 1, max: 4 }),
  cols: fc.integer({ min: 1, max: 5 }),
  labelled: fc.boolean(),
  boxes: fc.array(
    fc.record({
      cell: fc.nat(40),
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
    ...(g.labelled ? { label: `Row ${i}` } : {}),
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
  const edges = g.edges.map((e: any, i: number) => ({
    id: `e${i}`,
    from: boxes[e.a % boxes.length].id,
    to: boxes[(e.b + (e.b % boxes.length === e.a % boxes.length ? 1 : 0)) % boxes.length].id,
    ...(e.label !== undefined ? { label: e.label } : {}),
  }));
  return { title: 'Generated', rows, columns, boxes, edges };
};

describe('routing rules on generated canvases', () => {
  it('R5, R6 (distinct), R8 and the 30a rules hold; the layout is the same for a reordered spec', async () => {
    await fc.assert(
      fc.asyncProperty(arb, async (g) => {
        const raw = build(g);
        const { spec, layout } = await layoutOfSpec(raw);
        expect(layoutProblems(spec, layout), JSON.stringify(raw)).toEqual([]);
        expect(routingProblems(spec, layout), JSON.stringify(raw)).toEqual([]);
        // routing-and-labels C16: A1, A2 and the own-track rule on every generated spec
        expect(innerKeepOutProblems(spec, layout), JSON.stringify(raw)).toEqual([]);
        expect(outerKeepOutProblems(spec, layout), JSON.stringify(raw)).toEqual([]);
        expect(noOverlapProblems(spec, layout), JSON.stringify(raw)).toEqual([]);
        // C20: two edges end to end on one line within 24 px are separated, or reported when no port can move
        expect(await unreportedEndToEnd(spec, layout), JSON.stringify(raw)).toEqual([]);
        const again = await layoutOfSpec(reordered(clone(raw)));
        expect(JSON.stringify(again.layout), JSON.stringify(raw)).toBe(JSON.stringify(layout));
      }),
      { numRuns: 60, seed: 20261212 },
    );
  }, 120_000);

  it('canvas-label-overlap is raised for exactly the labels that fail R7', async () => {
    await fc.assert(
      fc.asyncProperty(arb, async (g) => {
        const raw = build(g);
        const { spec, layout } = await layoutOfSpec(raw);
        const found = (await seamChecks(spec, layout))
          .filter((f: any) => f.code === 'canvas-label-overlap')
          .map((f: any) => f.path)
          .sort();
        // routing-and-labels spec A4 and C7: a label that is not attached (section 1) also raises the finding
        // (a label on a row or column header, the title or the legend is also not attached: furniture is a solid)
        const solids: any[] = Object.values(layout.furniture ?? {}).flat();
        const onFurniture = (spec.edges ?? [])
          .map((_e: any, k: number) => k)
          .filter((k: number) => {
            const l = layout.edges[k]?.label;
            return l !== undefined && solids.some((r) => rectsMeet(l, r));
          });
        const want = [
          ...new Set([
            ...labelViolations(spec, layout),
            ...unattachedEdges(spec, layout),
            ...onFurniture,
          ]),
        ]
          .map((k) => `edges[${k}].label`)
          .sort();
        expect(found, JSON.stringify(raw)).toEqual(want);
        expect(labelDistanceProblems(spec, layout), JSON.stringify(raw)).toEqual([]);
      }),
      { numRuns: 60, seed: 20261213 },
    );
  }, 120_000);
});

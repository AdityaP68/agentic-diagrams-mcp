/* eslint-disable @typescript-eslint/no-explicit-any */
// Property run over generated canvas specs (all nine shapes, random exit and enter sides, up to 16 edges and 12 boxes),
// adapted from the second review's probe: every route of 3+ points stays orthogonal, its ends stay on their box border,
// an overlap the router leaves is reported as canvas-route-overlap, and the layout does not depend on input order.
// Fixed seed; the run count is checked, so the 20 s interrupt of fast-check-setup cannot make it run fewer silently.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { clone, layoutOfSpec, reordered, seamChecks } from '../helpers/canvas.ts';
import { endToEndProblems, noOverlapProblems } from '../helpers/routing-and-labels.ts';

const SHAPES = [
  'rounded',
  'box',
  'diamond',
  'circle',
  'pill',
  'note',
  'cylinder',
  'person',
  'bullseye',
] as const;
/** Shapes whose arrow ends sit on the outline, not on the rectangle. */
const OUTLINE = new Set(['circle', 'bullseye', 'person', 'diamond']);
const SIDES = [undefined, 'n', 'e', 's', 'w'] as const;
const NUM_RUNS = 150;

const arb = fc.record({
  rows: fc.integer({ min: 1, max: 4 }),
  cols: fc.integer({ min: 1, max: 5 }),
  labelled: fc.boolean(),
  boxes: fc.array(fc.record({ cell: fc.nat(40), shape: fc.constantFrom(...SHAPES) }), {
    minLength: 2,
    maxLength: 12,
  }),
  edges: fc.array(
    fc.record({
      a: fc.nat(11),
      b: fc.nat(11),
      exit: fc.constantFrom(...SIDES),
      enter: fc.constantFrom(...SIDES),
      label: fc.constantFrom(undefined, 'ok', 'refund refused'),
    }),
    { minLength: 1, maxLength: 16 },
  ),
});

/** One box per cell (later boxes in a taken cell are dropped); undefined when fewer than two boxes are left. */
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
      label: 'Box',
      shape: b.shape,
    });
  }
  if (boxes.length < 2) return undefined;
  const n = boxes.length;
  const edges = g.edges.map((e: any, i: number) => {
    const a = e.a % n;
    const b = (e.b + (e.b % n === a ? 1 : 0)) % n;
    return {
      id: `e${i}`,
      from: boxes[a].id,
      to: boxes[b].id,
      ...(e.exit ? { exit: e.exit } : {}),
      ...(e.enter ? { enter: e.enter } : {}),
      ...(e.label ? { label: e.label } : {}),
    };
  });
  return { title: 'G', rows, columns, boxes, edges };
};

describe('stub separation on generated specs', () => {
  it('orthogonal routes, ends on their own box border, overlaps reported, independent of input order', async () => {
    let runs = 0;
    await fc.assert(
      fc.asyncProperty(arb, async (g) => {
        runs++;
        const raw = build(g);
        if (raw === undefined) return;
        const msg = JSON.stringify(raw);
        const { spec, layout } = await layoutOfSpec(raw);
        const box = new Map<string, any>(layout.boxes.map((b: any) => [b.id, b]));
        const shape = new Map<string, string>(
          spec.boxes.map((b: any) => [b.id, b.shape ?? 'rounded']),
        );
        spec.edges.forEach((e: any, k: number) => {
          const pts = layout.edges[k].points as [number, number][];
          if (pts.length < 3) return;
          for (let i = 0; i + 1 < pts.length; i++)
            expect(
              pts[i]![0] === pts[i + 1]![0] || pts[i]![1] === pts[i + 1]![1],
              `slanted segment in edge ${k}: ${JSON.stringify(pts)} ${msg}`,
            ).toBe(true);
          for (const [p, id] of [
            [pts[0]!, e.from],
            [pts[pts.length - 1]!, e.to],
          ] as const) {
            if (OUTLINE.has(shape.get(id)!)) continue;
            const b = box.get(id);
            const onX = (p[0] === b.x || p[0] === b.x + b.w) && p[1] >= b.y && p[1] <= b.y + b.h;
            const onY = (p[1] === b.y || p[1] === b.y + b.h) && p[0] >= b.x && p[0] <= b.x + b.w;
            expect(
              onX || onY,
              `end off the border, edge ${k} ${JSON.stringify(p)} ${JSON.stringify(b)} ${msg}`,
            ).toBe(true);
          }
        });
        const problems = [...noOverlapProblems(spec, layout), ...endToEndProblems(spec, layout)];
        if (problems.length > 0) {
          const found = (await seamChecks(spec, layout)).filter(
            (f: any) => f.code === 'canvas-route-overlap',
          );
          expect(found.length, `unreported overlap ${problems.join('; ')} ${msg}`).toBeGreaterThan(
            0,
          );
        }
        const again = await layoutOfSpec(reordered(clone(raw)));
        expect(JSON.stringify(again.layout), msg).toBe(JSON.stringify(layout));
      }),
      { numRuns: NUM_RUNS, seed: 20261211, interruptAfterTimeLimit: 240_000 },
    );
    expect(runs, 'every run happened (no interrupt)').toBe(NUM_RUNS);
  }, 300_000);
});

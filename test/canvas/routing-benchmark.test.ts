/* eslint-disable @typescript-eslint/no-explicit-any */
// The benchmark of spec section 8 ("Benchmark (30b task 1): 24 x 24 grid, 120 boxes in a checkerboard, 200 edges between
// far cells, every label at its cap") and plan 30b task 1 / section 8 (the PNG of the largest grid under the existing
// PNG limits). The layout must finish inside the layout slice of K10 (min(2,000 ms, remaining)) with tracks, ports
// and bends of R5, R6, R8 intact, be byte-identical on a second run, and the tool must still return files and a PNG.
// The measured time itself goes to docs/knowledge/engine-notes.md by the implementer (not testable).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  bendProblems,
  clone,
  layoutOfSpec,
  layoutProblems,
  openCanvas,
  portProblems,
  reordered,
  trackProblems,
  worstCase,
  type Canvas,
} from '../helpers/canvas.ts';

let cv: Canvas;
beforeAll(async () => {
  cv = await openCanvas();
}, 60_000);
afterAll(async () => cv?.close());

describe('worst case: 24 x 24 grid, 120 checkerboard boxes, 200 far edges, labels at their caps', () => {
  it('layoutCanvas finishes inside the 2,000 ms layout slice, obeys R5, R6, R8 and the 30a rules', async () => {
    const t0 = performance.now();
    const { spec, layout } = await layoutOfSpec(worstCase());
    const ms = performance.now() - t0;
    expect(ms, `layout took ${Math.round(ms)} ms`).toBeLessThan(2000);
    expect(layoutProblems(spec, layout)).toEqual([]);
    expect(trackProblems(spec, layout)).toEqual([]);
    expect(portProblems(spec, layout)).toEqual([]);
    expect(bendProblems(spec, layout)).toEqual([]);
    // the fixture is the one the spec describes
    expect([spec.rows.length, spec.columns.length, spec.boxes.length, spec.edges.length]).toEqual([
      24, 24, 120, 200,
    ]);
    // a second run, and a key-reordered one, give the identical layout
    const b = await layoutOfSpec(clone(worstCase()));
    const c = await layoutOfSpec(reordered(worstCase()));
    expect(JSON.stringify(b.layout)).toBe(JSON.stringify(layout));
    expect(JSON.stringify(c.layout)).toBe(JSON.stringify(layout));
  }, 60_000);

  it('crossing-aware costs do not make it worse: fewer than the 4,586 of the 30a router on this input', async () => {
    const { layout } = await layoutOfSpec(worstCase());
    expect(layout.crossings).toBeLessThan(4586);
  }, 60_000);

  it('render_diagram returns SVG, PNG and source (no TIMEOUT), with pngWidth and pngHeight and crossings from the layout', async () => {
    const r = await cv.render(worstCase(), { preview: false, format: 'both' });
    expect(r.isError, JSON.stringify(r.structuredContent ?? r).slice(0, 300)).toBeFalsy();
    const sc = r.structuredContent;
    expect(sc.files.map((f: any) => f.kind).sort()).toEqual(['png', 'source', 'svg']);
    expect(Number.isInteger(sc.stats.pngWidth) && sc.stats.pngWidth > 0).toBe(true);
    expect(Number.isInteger(sc.stats.pngHeight) && sc.stats.pngHeight > 0).toBe(true);
    expect(sc.stats).toMatchObject({ boxes: 120, edges: 200, rows: 24, columns: 24 });
    const { layout } = await layoutOfSpec(worstCase());
    expect(sc.stats.crossings).toBe(layout.crossings);
    expect(sc.stats.crossings).toBeLessThan(4586);
    expect(sc.checks.total).toBeGreaterThan(0);
  }, 180_000);
});

/* eslint-disable @typescript-eslint/no-explicit-any */
// Spec routing-and-labels.md section 2: A5 (the brief and process bar), A6 (transfer states readable), A7 (bounds and
// determinism on the section 8 adversarial spec). The goldens of these pictures are compared by their own tests; the
// implementation step regenerates them through snapshots:update.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  base,
  clone,
  dispute,
  layoutOfSpec,
  openCanvas,
  reordered,
  seamChecks,
  transferStates,
  worstCase,
  type Canvas,
} from '../helpers/canvas.ts';
import { okContent as processOk, openProcess, purchase, type Process } from '../helpers/process.ts';
import {
  T_BEFORE,
  TRANSFER_STATES_CONTENT,
  canvasAttachedProblems,
  canvasParallelProblems,
  innerKeepOutProblems,
  keptContent,
  outerKeepOutProblems,
  purchaseCanvas,
} from '../helpers/routing-and-labels.ts';

let cv: Canvas;
let pr: Process;
beforeAll(async () => {
  cv = await openCanvas();
  pr = await openProcess();
}, 60_000);
afterAll(async () => {
  await cv?.close();
  await pr?.close();
});

const THEMES = ['light', 'dark'] as const;
const ZERO = [
  'canvas-label-overlap',
  'canvas-crossings',
  'canvas-text-clipped',
  'canvas-arrow-through-box',
  'canvas-route-fallback',
];
const PICTURES: [string, () => Promise<any>][] = [
  ['BASE', async () => base()],
  ['dispute()', async () => dispute()],
  ['transferStates()', async () => transferStates()],
  ['PURCHASE lowered', purchaseCanvas],
];

describe('A5: zero layout findings and A1-A4 on every edge of the brief pictures and PURCHASE', () => {
  for (const [name, make] of PICTURES)
    for (const theme of THEMES)
      it(`${name}, ${theme}: none of ${ZERO.length} codes, and A1-A4 hold`, async () => {
        const { spec, layout } = await layoutOfSpec(await make(), {}, theme);
        const codes = (await seamChecks(spec, layout, theme)).map((f: any) => f.code);
        for (const code of ZERO) expect(codes, code).not.toContain(code);
        expect(innerKeepOutProblems(spec, layout), 'A1').toEqual([]);
        expect(outerKeepOutProblems(spec, layout), 'A2').toEqual([]);
        expect(canvasParallelProblems(spec, layout), 'A3').toEqual([]);
        expect(canvasAttachedProblems(spec, layout), 'A4').toEqual([]);
      });

  for (const [name, make] of PICTURES.slice(0, 3))
    for (const theme of THEMES)
      it(`${name} through render_diagram, ${theme}: none of the codes in the checks`, async () => {
        const d = await cv.drawn(await make(), { theme });
        const codes = d.sc.checks.items.map((i: any) => i.code);
        for (const code of ZERO) expect(codes, code).not.toContain(code);
      });

  for (const theme of THEMES) {
    it(`PURCHASE through render_diagram kind process, ${theme}: zero findings`, async () => {
      const d = await pr.drawn(purchase(), { theme });
      expect(d.sc.checks).toEqual({ counts: { error: 0, warn: 0, info: 0 }, items: [], total: 0 });
    });
    it(`PURCHASE through validate_diagram kind process, ${theme}: zero findings`, async () => {
      const v = processOk(await pr.validate(purchase()));
      expect(v.checks.total).toBe(0);
      expect(v.valid).toBe(true);
    });
  }

  it('PURCHASE: the process tool reports the crossings of the seam layout', async () => {
    const d = await pr.drawn(purchase());
    const { layout } = await layoutOfSpec(await purchaseCanvas());
    expect(d.sc.stats.crossings).toBe(layout.crossings);
    // sizes are not pinned (the router may use more room)
  });
});

describe('A6: transfer states readable', () => {
  it('keeps its box ids, labels, bodies and colours, its edge ids, ends, labels and styles, its legend, title and takeaway', () => {
    expect(keptContent(transferStates())).toEqual(TRANSFER_STATES_CONTENT);
  });

  it('layout: width <= 2000, width / height <= 3, crossings < T_before', async () => {
    const { layout } = await layoutOfSpec(transferStates());
    expect(layout.width, 'width').toBeLessThanOrEqual(2000);
    expect(
      layout.width / layout.height,
      `ratio of ${layout.width} x ${layout.height}`,
    ).toBeLessThanOrEqual(3);
    expect(layout.crossings, `T_before is ${T_BEFORE}`).toBeLessThanOrEqual(T_BEFORE - 1);
  });

  it('render_diagram: stats width, ratio and crossings agree, in both themes', async () => {
    for (const theme of THEMES) {
      const d = await cv.drawn(transferStates(), { theme });
      expect(d.sc.stats.width, theme).toBeLessThanOrEqual(2000);
      expect(d.sc.stats.width / d.sc.stats.height, theme).toBeLessThanOrEqual(3);
      expect(d.sc.stats.crossings, theme).toBeLessThanOrEqual(T_BEFORE - 1);
      expect(d.sc.stats.truncatedLabels).toBe(0);
    }
  });

  it('the picture still has a row for each of its three lanes and one box per state (20) and one arrow per transition (33)', async () => {
    const { spec } = await layoutOfSpec(transferStates());
    expect(spec.boxes.length).toBe(20);
    expect(spec.edges.length).toBe(33);
    expect(spec.legend.length).toBe(10);
  });
});

describe('A7: bounds and determinism on the adversarial spec (24 x 24 grid, 120 boxes, 200 edges, labels at their caps)', () => {
  it('layoutCanvas finishes under 2,000 ms with fewer than 4,586 crossings, and gives the same bytes twice, even with reordered keys', async () => {
    const t0 = performance.now();
    const a = await layoutOfSpec(worstCase());
    const ms = performance.now() - t0;
    expect(ms, `layout took ${Math.round(ms)} ms`).toBeLessThan(2000);
    expect(a.layout.crossings).toBeLessThan(4586);
    const b = await layoutOfSpec(clone(worstCase()));
    const c = await layoutOfSpec(reordered(worstCase()));
    expect(JSON.stringify(b.layout)).toBe(JSON.stringify(a.layout));
    expect(JSON.stringify(c.layout)).toBe(JSON.stringify(a.layout));
  }, 120_000);

  it('render_diagram: stats.crossings below 4,586 and the same SVG bytes in a second in-process render (C12: no second process for this spec)', async () => {
    const first = await cv.drawn(worstCase(), { format: 'svg' });
    expect(first.sc.stats.crossings).toBeLessThan(4586);
    const second = await cv.drawn(worstCase(), { format: 'svg' });
    expect(second.names).toEqual(first.names);
    expect(second.svg).toBe(first.svg);
  }, 120_000);

  it('the brief pictures and PURCHASE: same bytes twice and in a second process (canvas SVG, process SVG)', async () => {
    const other = await openCanvas();
    const otherProcess = await openProcess();
    try {
      for (const make of [dispute, transferStates, base]) {
        const a = await cv.drawn(make(), { format: 'svg' });
        const b = await cv.drawn(reordered(make()), { format: 'svg' });
        const c = await other.drawn(make(), { format: 'svg' });
        expect(b.svg).toBe(a.svg);
        expect(c.svg).toBe(a.svg);
      }
      const p1 = await pr.drawn(purchase(), { format: 'svg' });
      const p2 = await otherProcess.drawn(purchase(), { format: 'svg' });
      expect(p2.svg).toBe(p1.svg);
    } finally {
      await other.close();
      await otherProcess.close();
    }
  }, 120_000);
});

/* eslint-disable @typescript-eslint/no-explicit-any */
// Spec routing-and-labels.md section 2: the `bands` seam field, A1 (lane keep-out, inner borders), A2 (lane keep-out,
// outer border) and the PURCHASE regression for process defect 1 (flows above the first band, on the bottom border, on the
// Manager/Finance band edge). Tests name PURCHASE flows by index (FLOW in the helper), never by text.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  base,
  dispute,
  edit,
  layoutOfSpec,
  line,
  nestedDetours,
  openCanvas,
  parallelAround,
  transferStates,
  type Canvas,
} from '../helpers/canvas.ts';
import {
  FLOW,
  bandArea,
  bandEdgeProblems,
  bandsOf,
  innerKeepOutProblems,
  outerKeepOutProblems,
  purchaseCanvas,
  purchaseLayout,
  segmentsOf,
  type Pt,
} from '../helpers/routing-and-labels.ts';

let cv: Canvas;
beforeAll(async () => {
  cv = await openCanvas();
}, 60_000);
afterAll(async () => cv?.close());

const THEMES = ['light', 'dark'] as const;
const PICTURES: [string, () => Promise<any>][] = [
  ['BASE', async () => base()],
  ['dispute', async () => dispute()],
  ['transferStates', async () => transferStates()],
  ['PURCHASE (lowered)', purchaseCanvas],
];

describe('the bands seam field (spec section 2)', () => {
  for (const [name, make] of PICTURES)
    it(`${name}: one integer band per row with a label or a color, in row order, around its row, painted as given`, async () => {
      const raw = await make();
      const { spec, layout } = await layoutOfSpec(raw);
      const bands = bandsOf(layout);
      const painted: number[] = spec.rows
        .map((r: any, i: number) => (r.label !== undefined || r.color !== undefined ? i : -1))
        .filter((i: number) => i >= 0);
      if (painted.length === 0) {
        // C14: no row has a label or a color (the re-placed transferStates() has labelled columns): no band, no band
        // area, A2 does not apply; A1 still holds for the D5 vertical lane lines
        expect(bands).toEqual([]);
        expect(bandArea(layout)).toBeUndefined();
        expect(innerKeepOutProblems(spec, layout)).toEqual([]);
        return;
      }
      expect(
        bands.map((b) => b.row),
        'the rows that have a band',
      ).toEqual(painted);
      for (const b of bands) {
        for (const k of ['x', 'y', 'w', 'h'] as const)
          expect(Number.isInteger(b[k]), `${k} of band ${b.row}`).toBe(true);
        const row = layout.rows[b.row];
        expect(b.y, `band ${b.row} starts above its row`).toBeLessThanOrEqual(row.y);
        expect(b.y + b.h, `band ${b.row} ends below its row`).toBeGreaterThanOrEqual(row.y + row.h);
        const last = layout.columns[layout.columns.length - 1];
        expect(b.x, 'band starts left of the first column').toBeLessThanOrEqual(
          layout.columns[0].x,
        );
        expect(b.x + b.w, 'band reaches the last column').toBeGreaterThanOrEqual(last.x + last.w);
      }
      for (let i = 0; i + 1 < bands.length; i++)
        expect(bands[i]!.y + bands[i]!.h, `bands ${i} and ${i + 1} overlap`).toBeLessThanOrEqual(
          bands[i + 1]!.y,
        );
      const area = bandArea(layout)!;
      // C15: the left edge is the right edge of the row header when the rows are labelled, else the left end of the bands
      const headers: any[] = layout.furniture.rowHeaders;
      expect(area.x0).toBe(
        headers.length > 0
          ? Math.max(...headers.map((h) => h.x + h.w))
          : Math.min(...bands.map((b) => b.x)),
      );
      expect(area.y0).toBe(bands[0]!.y);
      expect(area.y1).toBe(bands[bands.length - 1]!.y + bands[bands.length - 1]!.h);
    });

  it('BASE: every band is a rect of the SVG, with exactly these numbers', async () => {
    const { layout } = await layoutOfSpec(base());
    const d = await cv.drawn(base(), { format: 'svg' });
    const rects = [...d.svg.matchAll(/<rect\b([^>]*)>/g)].map((m) => m[1]!);
    for (const b of bandsOf(layout)) {
      const has = rects.some((a) =>
        (['x', 'y', 'width', 'height'] as const).every(
          (k, i) =>
            Number(new RegExp(`\\b${k}="(-?[\\d.]+)"`).exec(a)?.[1]) === [b.x, b.y, b.w, b.h][i],
        ),
      );
      expect(has, `no <rect> painted for band of row ${b.row}`).toBe(true);
    }
  });

  it('no band is drawn: bands is [] (unlabelled, uncoloured rows)', async () => {
    for (const make of [line, () => parallelAround(3), nestedDetours]) {
      const { layout } = await layoutOfSpec(make());
      expect(bandsOf(layout)).toEqual([]);
      expect(bandArea(layout)).toBeUndefined();
    }
  });

  it('a row with only a color is a band; a row with neither label nor color is not', async () => {
    const colored = edit(line(), (s) => {
      s.rows[0].color = 'blue';
    });
    const { layout } = await layoutOfSpec(colored);
    expect(bandsOf(layout).map((b) => b.row)).toEqual([0]);
    const labelled = edit(line(), (s) => {
      s.rows[0].label = 'Only row';
    });
    expect(bandsOf((await layoutOfSpec(labelled)).layout).map((b) => b.row)).toEqual([0]);
  });

  it('the bands do not change with the theme', async () => {
    const a = await layoutOfSpec(await purchaseCanvas(), {}, 'light');
    const b = await layoutOfSpec(await purchaseCanvas(), {}, 'dark');
    expect(bandsOf(b.layout)).toEqual(bandsOf(a.layout));
  });
});

describe('A1: no flow runs along an inner band edge or a vertical lane line (|distance| < 4); crossing them is fine', () => {
  for (const [name, make] of PICTURES)
    for (const theme of THEMES)
      it(`${name}, ${theme}`, async () => {
        const { spec, layout } = await layoutOfSpec(await make(), {}, theme);
        expect(innerKeepOutProblems(spec, layout)).toEqual([]);
        expect(bandEdgeProblems(spec, layout), 'C5(a)').toEqual([]);
      });

  it('a hand-built route 3 px under the band edge would be found by the check (the check itself is sound)', async () => {
    const { spec, layout } = await layoutOfSpec(base());
    const bands = bandsOf(layout);
    const y = bands[0]!.y + bands[0]!.h + 3;
    const fake = {
      ...layout,
      edges: [
        {
          ...layout.edges[0],
          points: [
            // inside the band area (it starts at the first column, to the right of the row headers)
            [layout.columns[0].x + 10, y],
            [layout.columns[0].x + 90, y],
          ],
        },
      ],
    };
    expect(innerKeepOutProblems(spec, fake).length).toBeGreaterThan(0);
  });
});

describe('A2: with bands, every auto route stays 4 px inside the band area (no flow on or outside the outer lane border)', () => {
  for (const [name, make] of PICTURES)
    for (const theme of THEMES)
      it(`${name}, ${theme}`, async () => {
        const { spec, layout } = await layoutOfSpec(await make(), {}, theme);
        expect(outerKeepOutProblems(spec, layout)).toEqual([]);
      });

  it('C5: with only the middle row banded, no flow hugs the middle band edges (a flow around a box would run in the gutter at the band top)', async () => {
    const raw = {
      title: 'Partial bands',
      rows: [{ id: 'r0' }, { id: 'r1', label: 'Middle' }, { id: 'r2' }],
      columns: [{ id: 'c0' }, { id: 'c1' }, { id: 'c2' }],
      boxes: [
        { id: 'a', row: 'r0', col: 'c0', label: 'A' },
        { id: 'm', row: 'r0', col: 'c1', label: 'M' },
        { id: 'b', row: 'r0', col: 'c2', label: 'B' },
        { id: 'x', row: 'r1', col: 'c1', label: 'X' },
        { id: 'z', row: 'r2', col: 'c0', label: 'Z' },
      ],
      edges: [
        { id: 'around', from: 'a', to: 'b', label: 'around' },
        { id: 'down', from: 'a', to: 'z' },
        { id: 'across', from: 'z', to: 'x' },
      ],
    };
    for (const theme of THEMES) {
      const { spec, layout } = await layoutOfSpec(raw, {}, theme);
      expect(bandsOf(layout).map((b) => b.row)).toEqual([1]);
      expect(bandEdgeProblems(spec, layout), `${theme} C5(a)`).toEqual([]);
      // containment is not asserted here (rows 0 and 2 have no band)
      expect(outerKeepOutProblems(spec, layout)).toEqual([]);
    }
  });

  it('with no bands the keep-out does not apply: the rows are unlabelled and the check is empty', async () => {
    const { spec, layout } = await layoutOfSpec(parallelAround(4));
    expect(bandsOf(layout)).toEqual([]);
    expect(outerKeepOutProblems(spec, layout)).toEqual([]);
    expect(innerKeepOutProblems(spec, layout)).toEqual([]);
  });

  it('straight routes and loops are not held to A2', async () => {
    // BASE with a loop on a box and a straight edge: both may sit anywhere; the other routes still obey A2
    const spec = edit(base(), (s) => {
      s.edges.push({ id: 'loop', from: 'pay', to: 'pay', label: 'again' });
      s.edges.push({ id: 'str', from: 'ask', to: 'told', route: 'straight' });
    });
    const { spec: parsed, layout } = await layoutOfSpec(spec);
    expect(outerKeepOutProblems(parsed, layout)).toEqual([]);
  });
});

describe('PURCHASE process defect 1: no flow on or outside a lane border', () => {
  const inner = (layout: any): [number, number] => {
    const bands = bandsOf(layout);
    return [bands[0]!.y + 4, bands[bands.length - 1]!.y + bands[bands.length - 1]!.h - 4];
  };
  for (const theme of THEMES) {
    it(`${theme}: the "no" flow, the rework flow and "Supplier refuses" stay between the first band's top + 4 and the last band's bottom - 4`, async () => {
      const { layout } = await purchaseLayout(theme);
      const [top, bottom] = inner(layout);
      for (const k of [FLOW.no, FLOW.rework, FLOW.refuses])
        for (const [, y] of layout.edges[k].points as Pt[]) {
          expect(y, `flow ${k} at y=${y}`).toBeGreaterThanOrEqual(top);
          expect(y, `flow ${k} at y=${y}`).toBeLessThanOrEqual(bottom);
        }
    });

    it(`${theme}: no flow segment lies above the first band's top + 4 or below the last band's bottom - 4`, async () => {
      const { layout } = await purchaseLayout(theme);
      const [top, bottom] = inner(layout);
      const bad: string[] = [];
      layout.edges.forEach((e: any, k: number) => {
        for (const [p, q] of segmentsOf(e.points))
          for (const y of [p[1], q[1]]) if (y < top || y > bottom) bad.push(`flow ${k} at y=${y}`);
      });
      expect(bad).toEqual([]);
    });

    it(`${theme}: no flow runs within 4 px of the Manager/Finance band edge (the "No answer" flow)`, async () => {
      const { layout } = await purchaseLayout(theme);
      const bands = bandsOf(layout);
      expect(bands.length).toBe(3);
      const edge = bands[1]!.y + bands[1]!.h;
      const bad: string[] = [];
      layout.edges.forEach((e: any, k: number) => {
        for (const [p, q] of segmentsOf(e.points))
          if (p[1] === q[1] && Math.abs(p[1] - edge) < 4 && p[0] !== q[0])
            bad.push(
              `flow ${k} runs at y=${p[1]}, ${Math.abs(p[1] - edge)} px from the band edge y=${edge}`,
            );
      });
      expect(bad).toEqual([]);
      // the flow of the parked defect is still drawn as a route with points
      expect(layout.edges[FLOW.noAnswer].points.length).toBeGreaterThanOrEqual(2);
    });
  }
});

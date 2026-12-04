/* eslint-disable @typescript-eslint/no-explicit-any */
// Edge label placement and the check canvas-label-overlap (spec R7, section 5 row "canvas-label-overlap (30b)", section 6
// row "canvas-label-overlap"). R7: each label rect is within 12 px of its own route and does not meet any box rect or
// other label rect, else canvas-label-overlap (the label is then drawn at its first candidate; not observable, see the
// report). The lead's brief adds the known defects of the 30a pictures: a label overlapping an arrowhead, a label
// sitting on a lane line, a label on another arrow. The layout rects come from layoutCanvas, the findings from the
// seam (canvasChecks with a layout) and from render_diagram.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  HINTS_30B,
  base,
  codes,
  edit,
  headZones,
  itemsOf,
  labelDistanceProblems,
  labelNuisances,
  labelViolations,
  labelledPair,
  layoutOfSpec,
  layoutProblems,
  openCanvas,
  rectsMeet,
  seamChecks,
  wellFormedChecks30b,
  type Canvas,
} from '../helpers/canvas.ts';

let cv: Canvas;
beforeAll(async () => {
  cv = await openCanvas();
}, 60_000);
afterAll(async () => cv?.close());

const labelRects = (layout: any): any[] => layout.edges.map((e: any) => e.label).filter(Boolean);

describe('known defects of the 30a pictures (BASE labels)', () => {
  it('a label never meets the arrowhead of any arrow (30a: "yes" overlaps the head of e2)', async () => {
    const { spec, layout } = await layoutOfSpec(base());
    const heads = headZones(spec, layout);
    const bad: string[] = [];
    spec.edges.forEach((e: any, k: number) => {
      const r = layout.edges[k].label;
      if (!r) return;
      for (const h of heads)
        if (rectsMeet(r, h.r)) bad.push(`${e.id} meets head of ${spec.edges[h.edge].id}`);
    });
    expect(bad).toEqual([]);
    expect(labelViolations(spec, layout)).toEqual([]);
    expect(labelDistanceProblems(spec, layout)).toEqual([]);
    const d = await cv.drawn(base());
    expect(codes(d.sc.checks)).not.toContain('canvas-label-overlap');
  });

  it('a label never sits on a lane line: a row-band boundary or a dashed column line (30a: "request" and "yes")', async () => {
    const d = await cv.drawn(base());
    const { spec, layout } = await layoutOfSpec(base());
    expect(labelNuisances(spec, layout, d.svg)).toEqual([]);
    expect(layoutProblems(spec, layout)).toEqual([]);
    for (const r of labelRects(layout)) {
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.y).toBeGreaterThanOrEqual(0);
      expect(r.x + r.w).toBeLessThanOrEqual(layout.width);
      expect(r.y + r.h).toBeLessThanOrEqual(layout.height);
    }
  });
});

describe('canvas-label-overlap (spec section 6 fixture: boxes a, b in one row, edges a -> b labelled WWW(8))', () => {
  it('one such edge: no item, R7 holds, tool and seam agree', async () => {
    const d = await cv.drawn(labelledPair(1));
    expect(itemsOf(d.sc.checks, 'canvas-label-overlap')).toEqual([]);
    const { spec, layout } = await layoutOfSpec(labelledPair(1));
    expect(labelViolations(spec, layout)).toEqual([]);
    const items = (await seamChecks(spec, layout)).filter(
      (f: any) => f.code === 'canvas-label-overlap',
    );
    expect(items).toEqual([]);
  });

  it('six parallel edges: at least one warn, every item at edges[k].label with k in 0..5, with the exact hint', async () => {
    const d = await cv.drawn(labelledPair(6));
    const items = itemsOf(d.sc.checks, 'canvas-label-overlap');
    expect(items.length).toBeGreaterThanOrEqual(1);
    // D6: when no free place exists the label is still drawn, within 12 px of its own route
    const lay = await layoutOfSpec(labelledPair(6));
    expect(lay.layout.edges.every((e: any) => e.label)).toBe(true);
    expect(labelDistanceProblems(lay.spec, lay.layout)).toEqual([]);
    for (const it of items) {
      expect(it.path).toMatch(/^edges\[[0-5]\]\.label$/);
      expect(it.severity).toBe('warn');
      expect(it.hint).toBe(HINTS_30B['canvas-label-overlap']);
      expect(it.related).toBeUndefined();
    }
    expect(wellFormedChecks30b(d.sc.checks, 10)).toEqual([]);
    // a warning only: no error, no error line in warnings, three files written
    expect(d.sc.checks.counts.error).toBe(0);
    expect(d.sc.warnings ?? []).not.toContainEqual(expect.stringMatching(/check error/));
    expect(d.names.length).toBe(3);
    // validate_diagram runs the spec phase only: the same spec gives no label item and stays valid
    const v = await cv.validate(labelledPair(6));
    expect(v.isError).toBeFalsy();
    expect(codes(v.structuredContent.checks)).not.toContain('canvas-label-overlap');
    expect(v.structuredContent.valid).toBe(true);
  });

  it('the findings are exactly the labels that fail R7 on the layout (finding if and only if R7 fails)', async () => {
    for (const n of [1, 2, 3, 6]) {
      const { spec, layout } = await layoutOfSpec(labelledPair(n));
      const found = (await seamChecks(spec, layout))
        .filter((f: any) => f.code === 'canvas-label-overlap')
        .map((f: any) => f.path)
        .sort();
      const expected = labelViolations(spec, layout)
        .map((k) => `edges[${k}].label`)
        .sort();
      expect(found, `n=${n}`).toEqual(expected);
    }
  });

  it('render_diagram and the seam report the same label findings for six parallel edges', async () => {
    const d = await cv.drawn(labelledPair(6));
    const { spec, layout } = await layoutOfSpec(labelledPair(6));
    const seam = (await seamChecks(spec, layout))
      .filter((f: any) => f.code === 'canvas-label-overlap')
      .map((f: any) => f.path)
      .sort();
    const tool = itemsOf(d.sc.checks, 'canvas-label-overlap')
      .map((i: any) => i.path)
      .sort();
    expect(seam.length).toBeGreaterThanOrEqual(1);
    expect(tool).toEqual(seam);
  });
});

describe('R7 on layouts: the rules hold wherever no finding is raised', () => {
  const cases: [string, () => any][] = [
    ['BASE', () => base()],
    [
      'BASE with a long label on e3',
      () => edit(base(), (c) => (c.edges[2].label = 'Pays within ten days of the request')),
    ],
    [
      'BASE with a label on every edge and a loop',
      () =>
        edit(base(), (c) => {
          c.edges[2].label = 'then';
          c.edges.push({ id: 'again', from: 'pay', to: 'pay', label: 'retry' });
        }),
    ],
    [
      'BASE with the reverse arrow of e2',
      () =>
        edit(base(), (c) =>
          c.edges.push({ id: 'back', from: 'pay', to: 'check', label: 'refund refused' }),
        ),
    ],
  ];
  for (const [name, make] of cases)
    it(`${name}: finding set equals the R7 failures; labels inside the picture and 30a rules intact`, async () => {
      const { spec, layout } = await layoutOfSpec(make());
      const problems = layoutProblems(spec, layout);
      if (name === 'BASE with the reverse arrow of e2') {
        // D17: the end ports differ across the gap, so e2 and back each make one jog (4 points) in the gutter
        const e2 = layout.edges[1].points;
        const back = layout.edges[3].points;
        for (const p of [e2, back]) {
          expect(p).toHaveLength(4);
          for (let i = 0; i + 1 < p.length; i++)
            expect(p[i][0] === p[i + 1][0] || p[i][1] === p[i + 1][1]).toBe(true);
        }
        const box = (id: string) => layout.boxes.find((x: any) => x.id === id);
        const check = box('check');
        const pay = box('pay');
        expect(back[3]).toEqual(e2[0]); // D13: one port on the diamond's east side
        expect(e2[0][0]).toBe(check.x + check.w);
        expect([e2[3][0], back[0][0]]).toEqual([pay.x, pay.x]); // pay's west side
        // D3: same other end, so ties go by edge index: e2 (1) is above back (3), 6 px or more apart
        expect(back[0][1] - e2[3][1]).toBeGreaterThanOrEqual(6);
        expect(labelViolations(spec, layout)).toEqual([]);
      }
      expect(problems).toEqual([]);
      const found = (await seamChecks(spec, layout))
        .filter((f: any) => f.code === 'canvas-label-overlap')
        .map((f: any) => f.path)
        .sort();
      expect(found).toEqual(
        labelViolations(spec, layout)
          .map((k) => `edges[${k}].label`)
          .sort(),
      );
      expect(labelNuisances(spec, layout)).toEqual([]);
      expect(labelDistanceProblems(spec, layout)).toEqual([]);
      for (const r of labelRects(layout)) {
        expect(r.x + r.w).toBeLessThanOrEqual(layout.width);
        expect(r.y + r.h).toBeLessThanOrEqual(layout.height);
      }
    });

  it('two labels of arrows into one box do not meet each other or an arrowhead', async () => {
    const s = edit(base(), (c) => {
      c.edges.push({ id: 'e4', from: 'ask', to: 'pay', label: 'also' });
    });
    const { spec, layout } = await layoutOfSpec(s);
    const rects = labelRects(layout);
    for (let i = 0; i < rects.length; i++)
      for (let j = i + 1; j < rects.length; j++) expect(rectsMeet(rects[i], rects[j])).toBe(false);
    expect(labelNuisances(spec, layout)).toEqual([]);
  });
});

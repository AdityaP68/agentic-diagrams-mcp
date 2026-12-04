/* eslint-disable @typescript-eslint/no-explicit-any */
// Spec section 11 D30 (everything drawn is inside the picture) and D31 (title, takeaway, legend entries and the row and
// column header cells are obstacles for edge labels and routes), on BASE and the two brief pictures. D31 reads the
// rects from the seam field layoutCanvas(...).furniture = { title, takeaway?, legend[], columnHeaders[], rowHeaders[] }.
import { describe, expect, it } from 'vitest';
import {
  base,
  dispute,
  layoutOfSpec,
  meetsInterior,
  rectsMeet,
  transferStates,
} from '../helpers/canvas.ts';

const cases: [string, () => any][] = [
  ['BASE', base],
  ['dispute', dispute],
  ['transfer states', transferStates],
];

describe('D30: label rects and route points are inside the picture with 1 px to spare', () => {
  for (const [name, make] of cases)
    it(name, async () => {
      const { spec, layout } = await layoutOfSpec(make());
      const out: string[] = [];
      layout.edges.forEach((e: any, k: number) => {
        const l = e.label;
        if (spec.edges[k].label !== undefined && !l) out.push(`${e.id}: no label rect`);
        if (
          l &&
          (l.x < 1 || l.y < 1 || l.x + l.w > layout.width - 1 || l.y + l.h > layout.height - 1)
        )
          out.push(`${e.id}: label ${JSON.stringify(l)}`);
        for (const [x, y] of e.points)
          if (x < 1 || y < 1 || x > layout.width - 1 || y > layout.height - 1)
            out.push(`${e.id}: point ${x},${y}`);
      });
      expect(out, `picture ${layout.width} x ${layout.height}`).toEqual([]);
    });
});

describe('D31: no label rect and no route segment meets the title, takeaway, legend or a header (1 px tolerance)', () => {
  for (const [name, make] of cases)
    it(name, async () => {
      const { spec, layout } = await layoutOfSpec(make());
      const f = layout.furniture;
      expect(f, 'layout.furniture').toBeDefined();
      // the lists are complete, so the test cannot pass on empty furniture
      expect(f.title).toBeDefined();
      expect(f.takeaway !== undefined).toBe(spec.takeaway !== undefined);
      expect(f.legend).toHaveLength((spec.legend ?? []).length);
      const labelled = (list: any[]) => list.filter((x) => x.label !== undefined).length;
      expect(f.columnHeaders).toHaveLength(labelled(spec.columns));
      expect(f.rowHeaders).toHaveLength(labelled(spec.rows));

      const rects: [string, any][] = [
        ['title', f.title],
        ...(f.takeaway ? [['takeaway', f.takeaway] as [string, any]] : []),
        ...f.legend.map((r: any, i: number) => [`legend[${i}]`, r]),
        ...f.columnHeaders.map((r: any, i: number) => [`columnHeaders[${i}]`, r]),
        ...f.rowHeaders.map((r: any, i: number) => [`rowHeaders[${i}]`, r]),
      ];
      const bad: string[] = [];
      for (const [what, r] of rects) {
        if (![r.x, r.y, r.w, r.h].every(Number.isInteger) || r.w <= 2 || r.h <= 2)
          bad.push(`${what}: not an integer rect with a size: ${JSON.stringify(r)}`);
        if (r.x < 0 || r.y < 0 || r.x + r.w > layout.width || r.y + r.h > layout.height)
          bad.push(`${what}: outside the picture`);
        const inner = { x: r.x + 1, y: r.y + 1, w: r.w - 2, h: r.h - 2 };
        for (const e of layout.edges) {
          if (e.label && rectsMeet(e.label, r)) bad.push(`label of ${e.id} meets ${what}`);
          for (let i = 0; i + 1 < e.points.length; i++)
            if (meetsInterior(e.points[i], e.points[i + 1], inner))
              bad.push(`route of ${e.id} meets ${what}`);
        }
      }
      expect([...new Set(bad)]).toEqual([]);
    });
});

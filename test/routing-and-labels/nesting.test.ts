/* eslint-disable @typescript-eslint/no-explicit-any */
// Nested runs keep their order round a shared corner (found on the lowered PURCHASE by the picture check of the
// regenerated goldens): the "no" flow and the rework ran side by side and swapped sides at a corner, which reads as one
// line. When two routes must cross, the crossing is not at a corner both of them turn.
import { describe, expect, it } from 'vitest';
import { countCrossings } from '../../src/render/canvas/route.ts';
import { purchaseLayout, type Pt } from '../helpers/routing-and-labels.ts';

/** Crossing points of two orthogonal routes (single points interior to both segments). */
function crossingPoints(a: Pt[], b: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i + 1 < a.length; i++)
    for (let j = 0; j + 1 < b.length; j++) {
      const [p, q] = [a[i]!, a[i + 1]!];
      const [r, s] = [b[j]!, b[j + 1]!];
      const hA = p[1] === q[1];
      const hB = r[1] === s[1];
      if (hA === hB) continue;
      const [h0, h1, v0, v1] = hA ? [p, q, r, s] : [r, s, p, q];
      const x = v0[0];
      const y = h0[1];
      if (
        x > Math.min(h0[0], h1[0]) &&
        x < Math.max(h0[0], h1[0]) &&
        y > Math.min(v0[1], v1[1]) &&
        y < Math.max(v0[1], v1[1])
      )
        out.push([x, y]);
    }
  return out;
}
const nearBend = (pts: Pt[], c: Pt): boolean =>
  pts.slice(1, -1).some((p) => Math.abs(p[0] - c[0]) <= 8 && Math.abs(p[1] - c[1]) <= 8);

describe('PURCHASE: the "no" flow and the rework are nested in one order round their shared corner', () => {
  for (const theme of ['light', 'dark'] as const)
    it(`${theme}: any crossing of the two is away from a corner both routes turn`, async () => {
      const { spec, layout } = await purchaseLayout(theme);
      const k = (from: string, to: string) =>
        spec.edges.findIndex((e: any) => e.from === from && e.to === to);
      const no = layout.edges[k('n-ok', 'n-rejected')].points as Pt[];
      const rework = layout.edges[k('n-fix', 'n-review')].points as Pt[];
      expect(no.length).toBeGreaterThan(2);
      for (const c of crossingPoints(no, rework))
        expect(nearBend(no, c) && nearBend(rework, c), `crossing at ${c}`).toBe(false);
      // the crossings stat counts every crossing (here: the two routes cross at most once)
      expect(countCrossings([no, rework])).toBe(crossingPoints(no, rework).length);
      expect(countCrossings([no, rework])).toBeLessThanOrEqual(1);
    });

  it('the crossing the picture check saw was counted: the R4 count of the routes before the fix is 1', () => {
    // the two routes as drawn before (stats.crossings 2 = this one and the review/reminder pair; canvas-crossings warns only
    // above max(3, edges / 5), so it stayed quiet: not a counting bug)
    const no: Pt[] = [
      [932, 272],
      [932, 256],
      [809, 256],
      [809, 114],
      [1320, 114],
      [1320, 134],
    ];
    const rework: Pt[] = [
      [1144, 134],
      [1144, 122],
      [801, 122],
      [801, 248],
      [719, 248],
      [719, 272],
    ];
    expect(countCrossings([no, rework])).toBe(1);
    expect(crossingPoints(no, rework)).toEqual([[809, 122]]);
  });
});

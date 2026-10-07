// Chart checks beyond the kit's invariants: text must not overlap other text even across label groups (the kit only
// compares boxes of the same group), and every drawn box id is unique.
import { expect } from 'vitest';
import { rectsOverlap, type DiagramSvg } from '../../src/diagrams/common.ts';
import { checkInvariants } from './m6.ts';

export function checkNoTextOverlap(d: DiagramSvg): void {
  const t = d.texts;
  // sort by left edge so the scan stays near-linear for big charts
  const order = t.map((_, i) => i).sort((a, b) => t[a]!.rect.x - t[b]!.rect.x);
  for (let a = 0; a < order.length; a++) {
    const A = t[order[a]!]!;
    for (let b = a + 1; b < order.length; b++) {
      const B = t[order[b]!]!;
      if (B.rect.x >= A.rect.x + A.rect.w) break;
      expect(rectsOverlap(A.rect, B.rect, 0.5), `text "${A.text}" overlaps text "${B.text}"`).toBe(
        false,
      );
    }
  }
  const ids = d.boxes.map((b) => b.id);
  expect(new Set(ids).size, 'box ids are unique').toBe(ids.length);
}

/** The kit invariants plus the cross-group text check. */
export function checkChart(d: DiagramSvg): void {
  checkInvariants(d);
  checkNoTextOverlap(d);
}

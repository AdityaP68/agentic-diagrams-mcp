// Layout hints of the process kind (docs/knowledge/spec/process-band-polish.md section 0): plain indexes into the lowered
// canvas spec, computed from the parsed process spec and its lowering. Pure and worker-safe; no text of the spec is read
// (only node types and the row ids that the lowering itself wrote), every loop is linear in the rows and boxes of
// the canvas (index maps, no searches in loops), the result is a fixed function of the input.
import type { ProcessSpec } from './process.ts';
import type { Lowered } from './process-lower.ts';

export interface ProcessHints {
  /** Canvas rows of a lane that has no box in a band, ascending. */
  thinRows: number[];
  /** Link boxes (the boxes after the node boxes), ascending. */
  smallCircles: number[];
  /** Boxes of an `xor` node, ascending. */
  labelLines3: number[];
}

/** The most entries of each list the worker accepts (the canvas caps: 24 rows, 120 boxes). */
export const HINT_CAPS = { thinRows: 24, smallCircles: 120, labelLines3: 120 } as const;

export function processHints(spec: ProcessSpec, lowered: Lowered): ProcessHints {
  const cv = lowered.canvas;
  const wrap = lowered.wrap;
  const wrapped = wrap !== undefined && wrap.bands >= 2;
  const nodeBoxes = lowered.boxNode.length;
  const thinRows: number[] = [];
  const smallCircles: number[] = [];
  const labelLines3: number[] = [];

  lowered.boxNode.forEach((ni, j) => {
    if (spec.nodes[ni]?.type === 'xor') labelLines3.push(j);
  });
  if (!wrapped) return { thinRows, smallCircles, labelLines3 };

  const rowIndex = new Map<string, number>();
  cv.rows.forEach((r, i) => rowIndex.set(r.id, i));
  const used = new Set<number>();
  for (const b of cv.boxes) used.add(rowIndex.get(b.row) ?? -1);
  cv.rows.forEach((_, i) => {
    if ((wrap.rowLane[i] ?? -1) >= 0 && !used.has(i)) thinRows.push(i);
  });
  for (let j = nodeBoxes; j < cv.boxes.length; j++) smallCircles.push(j);
  return { thinRows, smallCircles, labelLines3 };
}

/**
 * The worker's own check of `hints` it was sent: an object with exactly the three lists, whole numbers in range, strictly
 * ascending, within the caps. Returns the checked lists, or undefined for anything else.
 */
export function checkHints(hints: unknown, rows: number, boxes: number): ProcessHints | undefined {
  if (typeof hints !== 'object' || hints === null || Array.isArray(hints)) return undefined;
  const keys = Object.keys(hints);
  if (keys.length !== 3 || !keys.every((k) => Object.hasOwn(HINT_CAPS, k))) return undefined;
  const h = hints as Record<string, unknown>;
  const index = (v: unknown, cap: number, range: number): number[] | undefined => {
    if (!Array.isArray(v) || v.length > cap) return undefined;
    const out: number[] = [];
    for (let i = 0; i < v.length; i++) {
      const x: unknown = v[i];
      if (typeof x !== 'number' || !Number.isInteger(x) || x < 0 || x >= range) return undefined;
      if (i > 0 && x <= out[i - 1]!) return undefined;
      out.push(x);
    }
    return out;
  };
  const thinRows = index(h.thinRows, HINT_CAPS.thinRows, rows);
  const smallCircles = index(h.smallCircles, HINT_CAPS.smallCircles, boxes);
  const labelLines3 = index(h.labelLines3, HINT_CAPS.labelLines3, boxes);
  if (!thinRows || !smallCircles || !labelLines3) return undefined;
  return { thinRows, smallCircles, labelLines3 };
}

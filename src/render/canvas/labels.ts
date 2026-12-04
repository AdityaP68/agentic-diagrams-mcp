// Edge label placement (spec R7, D4-D6). Every label is tried at up to 32 candidate places along its own route, in a fixed order
// (the middle of the longest segment first, on the line, then just above or left of it, then just below or right of it, then
// other fractions of the segment, then the next segment). A place is free when the label meets no box, no label placed before,
// no arrowhead area and no lane line; the first free place wins, otherwise the place with the fewest meetings (boxes and labels
// count most). The finding `canvas-label-overlap` is for the labels that still meet a box, another label, an arrowhead area
// or a lane line (D5) at the end, or lie more than 12 px from their route.
import { meetsInterior, type Pt } from './route.ts';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface LabelEdge {
  points: readonly Pt[];
  /** The ends drawn at the first and the last point (an arrowhead or another mark). */
  tail: boolean;
  head: boolean;
}

export interface LabelInput {
  /** The page as planned: a label may reach past its right or bottom edge (the page then grows), never past the left or top margin. */
  width: number;
  height: number;
  margin: number;
  /** The rects no label may meet: boxes, and the title, takeaway, legend entries and headers (D31). */
  boxes: readonly Rect[];
  edges: readonly LabelEdge[];
  /** Size of the label of each edge, if it has one. */
  sizes: readonly ({ w: number; h: number } | undefined)[];
  /** y of the horizontal lane lines, and x with the y range of the vertical ones (D5). */
  rowLines: readonly number[];
  colLines: readonly { x: number; y1: number; y2: number }[];
  /** The lane lines of D5 proper (between two consecutive labelled rows or columns): a label on one of these is a finding. */
  laneRows: readonly number[];
  laneCols: readonly number[];
  /** Called once per candidate place and per verdict (the deadline check of the layout). */
  tick?: () => void;
}

export interface PlacedLabel extends Rect {
  /** The label still meets a box, another label, an arrowhead area or a lane line (D5), or lies farther than 12 px from its route. */
  overlap: boolean;
}

export const MAX_CANDIDATES = 32;
const FRACTIONS = [0.5, 0.3, 0.7] as const;
const HEAD = 10;
const NEAR = 12;

/** Two rectangles meet when they overlap by more than 1 px in both axes (D4 tolerance). */
export const meets = (a: Rect, b: Rect): boolean =>
  Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 1 &&
  Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 1;

/** A uniform grid of rectangles: a query visits only the rectangles in the cells the query rectangle touches. */
class RectGrid {
  private cells = new Map<number, number[]>();
  private items: Rect[] = [];
  constructor(private size = 96) {}
  private range(r: Rect): [number, number, number, number] {
    const c = (v: number): number => Math.min(2047, Math.max(0, Math.floor(v / this.size)));
    return [c(r.x), c(r.x + r.w), c(r.y), c(r.y + r.h)];
  }
  insert(r: Rect): void {
    const id = this.items.length;
    this.items.push(r);
    const [x0, x1, y0, y1] = this.range(r);
    for (let cx = x0; cx <= x1; cx++)
      for (let cy = y0; cy <= y1; cy++) {
        const key = cx * 2048 + cy;
        const list = this.cells.get(key);
        if (list) list.push(id);
        else this.cells.set(key, [id]);
      }
  }
  /** How many stored rectangles meet `r` (each counted once). */
  count(r: Rect, skip?: Rect): number {
    const [x0, x1, y0, y1] = this.range(r);
    const seen = new Set<number>();
    let n = 0;
    for (let cx = x0; cx <= x1; cx++)
      for (let cy = y0; cy <= y1; cy++) {
        const list = this.cells.get(cx * 2048 + cy);
        if (list === undefined) continue;
        for (const id of list) {
          if (seen.has(id)) continue;
          seen.add(id);
          const o = this.items[id]!;
          if (o !== skip && meets(r, o)) n++;
        }
      }
    return n;
  }
}

/** The segments of all routes in a grid, to find the arrows of other edges that run through a label. */
class SegGrid {
  private cells = new Map<number, number[]>();
  private segs: { edge: number; p: Pt; q: Pt }[] = [];
  constructor(private size = 96) {}
  private cellsOf(
    x0: number,
    x1: number,
    y0: number,
    y1: number,
  ): [number, number, number, number] {
    const c = (v: number): number => Math.min(2047, Math.max(0, Math.floor(v / this.size)));
    return [c(x0), c(x1), c(y0), c(y1)];
  }
  insert(edge: number, p: Pt, q: Pt): void {
    const id = this.segs.length;
    this.segs.push({ edge, p, q });
    const [x0, x1, y0, y1] = this.cellsOf(
      Math.min(p[0], q[0]),
      Math.max(p[0], q[0]),
      Math.min(p[1], q[1]),
      Math.max(p[1], q[1]),
    );
    for (let cx = x0; cx <= x1; cx++)
      for (let cy = y0; cy <= y1; cy++) {
        const key = cx * 2048 + cy;
        const list = this.cells.get(key);
        if (list) list.push(id);
        else this.cells.set(key, [id]);
      }
  }
  /** How many segments of edges other than `own` pass through the interior of `r`. */
  count(r: Rect, own: number): number {
    const [x0, x1, y0, y1] = this.cellsOf(r.x, r.x + r.w, r.y, r.y + r.h);
    const seen = new Set<number>();
    let n = 0;
    for (let cx = x0; cx <= x1; cx++)
      for (let cy = y0; cy <= y1; cy++) {
        const list = this.cells.get(cx * 2048 + cy);
        if (list === undefined) continue;
        for (const id of list) {
          if (seen.has(id)) continue;
          seen.add(id);
          const sg = this.segs[id]!;
          if (sg.edge !== own && meetsInterior(sg.p, sg.q, r)) n++;
        }
      }
    return n;
  }
}

/** The arrowhead (or tail mark) area at a route end: a 10 x 10 square on the route, outside the box (D4). */
function endZone(tip: Pt, from: Pt): Rect {
  if (tip[1] === from[1])
    return { x: tip[0] > from[0] ? tip[0] - HEAD : tip[0], y: tip[1] - HEAD / 2, w: HEAD, h: HEAD };
  return { x: tip[0] - HEAD / 2, y: tip[1] > from[1] ? tip[1] - HEAD : tip[1], w: HEAD, h: HEAD };
}

function ptRectDist(p: Pt, r: Rect): number {
  return Math.hypot(
    Math.max(r.x - p[0], 0, p[0] - (r.x + r.w)),
    Math.max(r.y - p[1], 0, p[1] - (r.y + r.h)),
  );
}
function ptSegDist(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const t =
    len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}
/** The distance between a rectangle and a polyline (0 when they touch). */
export function rectRouteDistance(r: Rect, pts: readonly Pt[]): number {
  const corners: Pt[] = [
    [r.x, r.y],
    [r.x + r.w, r.y],
    [r.x + r.w, r.y + r.h],
    [r.x, r.y + r.h],
  ];
  let best = Infinity;
  for (let i = 0; i + 1 < pts.length; i++) {
    const p = pts[i]!;
    const q = pts[i + 1]!;
    best = Math.min(best, ptRectDist(p, r), ptRectDist(q, r));
    // a segment through the rectangle has an end beyond it on both sides: test the sample points of the segment
    const steps = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 4));
    for (let s = 1; s < steps; s++)
      best = Math.min(
        best,
        ptRectDist([p[0] + ((q[0] - p[0]) * s) / steps, p[1] + ((q[1] - p[1]) * s) / steps], r),
      );
    for (const c of corners) best = Math.min(best, ptSegDist(c, p, q));
  }
  return best;
}

export function placeLabels(input: LabelInput): (PlacedLabel | undefined)[] {
  const { width: W, height: H, margin: M } = input;
  const boxes = new RectGrid();
  for (const b of input.boxes) boxes.insert(b);
  const heads = new RectGrid();
  for (const e of input.edges) {
    const p = e.points;
    if (p.length < 2) continue;
    if (e.head) heads.insert(endZone(p[p.length - 1]!, p[p.length - 2]!));
    if (e.tail) heads.insert(endZone(p[0]!, p[1]!));
  }
  const arrows = new SegGrid();
  input.edges.forEach((e, k) => {
    for (let i = 0; i + 1 < e.points.length; i++) arrows.insert(k, e.points[i]!, e.points[i + 1]!);
  });
  const placed = new RectGrid();
  const out: (PlacedLabel | undefined)[] = input.sizes.map(() => undefined);
  const stored: (Rect | undefined)[] = input.sizes.map(() => undefined);
  const onLane = (r: Rect): number => {
    let n = 0;
    for (const y of input.rowLines) if (r.y < y - 1 && y + 1 < r.y + r.h) n++;
    for (const l of input.colLines)
      if (r.x < l.x - 1 && l.x + 1 < r.x + r.w && r.y < l.y2 && l.y1 < r.y + r.h) n++;
    return n;
  };
  input.sizes.forEach((size, k) => {
    if (size === undefined) return;
    const pts = input.edges[k]!.points;
    const { w, h } = size;
    // segments longest first, ties by order along the route
    const segs: number[] = [];
    for (let i = 0; i + 1 < pts.length; i++)
      if (pts[i]![0] !== pts[i + 1]![0] || pts[i]![1] !== pts[i + 1]![1]) segs.push(i);
    const len = (i: number): number =>
      Math.abs(pts[i + 1]![0] - pts[i]![0]) + Math.abs(pts[i + 1]![1] - pts[i]![1]);
    segs.sort((a, b) => len(b) - len(a) || a - b);
    let best: { r: Rect; score: number } | undefined;
    let tried = 0;
    const consider = (cx: number, cy: number): boolean => {
      tried++;
      input.tick?.();
      const r: Rect = { x: Math.round(cx - w / 2), y: Math.round(cy - h / 2), w, h };
      const inside = r.x >= M && r.y >= M;
      // past the right or bottom margin the page grows (D30): used only when nothing inside is as good
      const grows = r.x + w > W - M || r.y + h > H - M;
      const score =
        (inside ? 0 : 100000) +
        (grows ? 50 : 0) +
        1000 * (boxes.count(r) + placed.count(r)) +
        100 * (heads.count(r) + onLane(r)) +
        arrows.count(r, k);
      if (best === undefined || score < best.score) best = { r, score };
      return score === 0;
    };
    // places along a segment: the middle, then just clear of each lane line it crosses, then other fractions
    const alongs = (i: number, horizontal: boolean): number[] => {
      const p = pts[i]!;
      const q = pts[i + 1]!;
      const a0 = horizontal ? p[0] : p[1];
      const a1 = horizontal ? q[0] : q[1];
      const lo = Math.min(a0, a1);
      const hi = Math.max(a0, a1);
      const half = (horizontal ? w : h) / 2;
      const list: number[] = [(a0 + a1) / 2];
      const lines = horizontal ? input.colLines.map((l) => l.x) : input.rowLines;
      for (const v of lines)
        if (v > lo && v < hi) {
          list.push(v - half - 1.5, v + half + 1.5);
        }
      for (const f of FRACTIONS) if (f !== 0.5) list.push(a0 + (a1 - a0) * f);
      return list;
    };
    search: for (const i of segs) {
      const p = pts[i]!;
      const q = pts[i + 1]!;
      const horizontal = p[1] === q[1];
      const vertical = p[0] === q[0];
      if (!horizontal && !vertical) {
        // a slanted route (straight between boxes that are not in line): on it, then beside it in the eight directions
        const dx = w / 2 + 1;
        const dy = h / 2 + 1;
        const around: [number, number][] = [
          [0, 0],
          [0, -dy],
          [0, dy],
          [-dx, 0],
          [dx, 0],
          [-dx, -dy],
          [dx, -dy],
          [-dx, dy],
          [dx, dy],
        ];
        for (const [ox, oy] of around)
          for (const f of FRACTIONS) {
            if (tried >= MAX_CANDIDATES) break search;
            if (consider(p[0] + (q[0] - p[0]) * f + ox, p[1] + (q[1] - p[1]) * f + oy))
              break search;
          }
        continue;
      }
      const list = alongs(i, horizontal);
      for (const across of [0, 1, 7])
        for (const at of list)
          for (const sgn of across === 0 ? [0] : [-1, 1]) {
            if (tried >= MAX_CANDIDATES) break search;
            const off = sgn * ((horizontal ? h : w) / 2 + across);
            const ok = horizontal ? consider(at, p[1] + off) : consider(p[0] + off, at);
            if (ok) break search;
          }
    }
    let r = best?.r ?? { x: M, y: M, w, h };
    // every place reaches past the left or top margin: pull the label back inside
    r = { ...r, x: Math.max(M, r.x), y: Math.max(M, r.y) };
    placed.insert(r);
    stored[k] = r;
    out[k] = { ...r, overlap: false };
  });
  // the verdict is symmetric: a label meeting another one is reported for both
  input.sizes.forEach((_, k) => {
    const l = out[k];
    if (l === undefined) return;
    input.tick?.();
    const rect = stored[k]!;
    l.overlap =
      boxes.count(rect) > 0 ||
      placed.count(rect, rect) > 0 ||
      heads.count(rect) > 0 ||
      input.laneRows.some((y) => rect.y < y - 1 && y + 1 < rect.y + rect.h) ||
      input.laneCols.some((x) => rect.x < x - 1 && x + 1 < rect.x + rect.w) ||
      rectRouteDistance(rect, input.edges[k]!.points) > NEAR;
  });
  return out;
}

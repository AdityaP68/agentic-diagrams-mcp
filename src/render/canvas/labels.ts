// Edge label placement (spec R7, D4-D6). Every label is tried at up to 32 candidate places along its own route, in a fixed order
// (the middle of the longest segment first, on the line, then just above or left of it, then just below or right of it, then
// other fractions of the segment, then the next segment). A place is free when the label meets no box, no label placed before,
// no arrowhead area and no lane line, keeps 4 px clear of every box, 3 px clear of every other edge's line and nearer to its
// own route than to any other (R3, R10: an attached label); the first free place wins, otherwise the place with the fewest
// meetings (boxes, labels and other lines count most). The finding `canvas-label-overlap` is for the labels that still meet a
// box, another label, an arrowhead area or a lane line (D5) at the end, are not attached, or lie more than 12 px from their
// route.
import type { Pt } from './route.ts';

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
  /** The boxes of the picture: a label keeps at least 4 px clear of each (R3). */
  solids?: readonly Rect[];
  edges: readonly LabelEdge[];
  /** Size of the label of each edge, if it has one. */
  sizes: readonly ({ w: number; h: number } | undefined)[];
  /** y of the horizontal lane lines, and x with the y range of the vertical ones (D5). */
  rowLines: readonly number[];
  colLines: readonly { x: number; y1: number; y2: number }[];
  /** The lane lines of D5 proper (between two consecutive labelled rows or columns): a label on one of these is a finding. */
  laneRows: readonly number[];
  laneCols: readonly number[];
  /**
   * Places the labels already have (R5): one that is attached there (R3, and off the other kept labels) stays; the others are
   * placed as usual around it.
   */
  keep?: readonly (Rect | undefined)[];
  /** The order the labels are placed in (every index once); the first ones get the first free places. Default: edge order. */
  order?: readonly number[];
  /** Called once per candidate place and per verdict (the deadline check of the layout). */
  tick?: () => void;
  /** Graph pictures: a label is pulled back inside the page on the right and the bottom too (the canvas page grows instead). */
  clamp?: boolean;
  /**
   * The most candidate places all labels together may try. Past it a label keeps the place it was given (`keep`) or takes
   * the first candidate; the count is steps, never time, so the result stays the same on every run.
   */
  budget?: number;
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

const overlaps = (a: Rect, b: Rect, tol: number): boolean =>
  Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > tol &&
  Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > tol;
const inflate = (r: Rect, d: number): Rect => ({
  x: r.x - d,
  y: r.y - d,
  w: r.w + 2 * d,
  h: r.h + 2 * d,
});

/** A uniform grid of rectangles: a query visits only the rectangles in the cells the query rectangle touches. */
class RectGrid {
  private cells = new Map<number, number[]>();
  private items: Rect[] = [];
  private readonly size = 96;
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
  /** How many stored rectangles meet `r` (each counted once); `tol` is the overlap in px that is still allowed. */
  count(r: Rect, skip?: Rect, tol = 1): number {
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
          if (o !== skip && overlaps(r, o, tol)) n++;
        }
      }
    return n;
  }
}

/** The segments of all routes in a grid, to find the arrows of other edges that run through a label. */
class SegGrid {
  private cells = new Map<number, number[]>();
  private segs: { edge: number; p: Pt; q: Pt }[] = [];
  private readonly size = 96;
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
  /**
   * How many segments of edges other than `own` lie closer than 3 px to `r`, or at most `own` px from it (`own` is the distance
   * of `r` to its own route): the label is not attached to its own route then (R3, R10).
   */
  closer(r: Rect, own: number, edge: number): number {
    const reach = Math.max(3, own) + 1;
    const [x0, x1, y0, y1] = this.cellsOf(
      r.x - reach,
      r.x + r.w + reach,
      r.y - reach,
      r.y + r.h + reach,
    );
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
          if (sg.edge === edge) continue;
          const d = segRectDistance(sg.p, sg.q, r);
          if (d < 3 || d <= own) n++;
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
/** Whether the segment p-q touches the closed rectangle (Liang-Barsky with closed bounds). */
function segTouchesRect(p: Pt, q: Pt, r: Rect): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = q[0] - p[0];
  const dy = q[1] - p[1];
  const clip = (pp: number, qq: number): boolean => {
    if (pp === 0) return qq >= 0;
    const t = qq / pp;
    if (pp < 0) {
      if (t > t1) return false;
      if (t > t0) t0 = t;
    } else {
      if (t < t0) return false;
      if (t < t1) t1 = t;
    }
    return true;
  };
  return (
    clip(-dx, p[0] - r.x) &&
    clip(dx, r.x + r.w - p[0]) &&
    clip(-dy, p[1] - r.y) &&
    clip(dy, r.y + r.h - p[1])
  );
}
/** The distance between a rectangle (filled) and one segment (0 when they touch). */
export function segRectDistance(p: Pt, q: Pt, r: Rect): number {
  if (segTouchesRect(p, q, r)) return 0;
  const corners: Pt[] = [
    [r.x, r.y],
    [r.x + r.w, r.y],
    [r.x + r.w, r.y + r.h],
    [r.x, r.y + r.h],
  ];
  let best = Math.min(ptRectDist(p, r), ptRectDist(q, r));
  for (const c of corners) best = Math.min(best, ptSegDist(c, p, q));
  return best;
}
/** The distance between a rectangle and a polyline (0 when they touch). */
export function rectRouteDistance(r: Rect, pts: readonly Pt[]): number {
  let best = Infinity;
  for (let i = 0; i + 1 < pts.length; i++)
    best = Math.min(best, segRectDistance(pts[i]!, pts[i + 1]!, r));
  return best;
}

export function placeLabels(input: LabelInput): (PlacedLabel | undefined)[] {
  const { width: W, height: H, margin: M } = input;
  const boxes = new RectGrid();
  for (const b of input.boxes) boxes.insert(b);
  const solids = new RectGrid();
  for (const b of input.solids ?? []) solids.insert(b);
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
  const order = input.order ?? input.sizes.map((_, k) => k);
  let spent = 0;
  const kept = new Set<number>();
  const offered = new Map<number, Rect>();
  input.keep?.forEach((r, k) => {
    if (r === undefined || input.sizes[k] === undefined) return;
    const own = rectRouteDistance(r, input.edges[k]!.points);
    if (
      own > NEAR ||
      boxes.count(r) > 0 ||
      solids.count(inflate(r, 4), undefined, 0) > 0 ||
      arrows.closer(r, own, k) > 0 ||
      placed.count(r) > 0
    ) {
      // not attached there, but still a candidate: it stays unless a place with a strictly lower score is found
      offered.set(k, r);
      return;
    }
    placed.insert(r);
    stored[k] = r;
    out[k] = { ...r, overlap: false };
    kept.add(k);
  });
  order.forEach((k) => {
    const size = input.sizes[k];
    if (size === undefined || kept.has(k)) return;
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
    const fit = (r: Rect): Rect =>
      input.clamp === true
        ? {
            ...r,
            x: Math.max(M, Math.min(r.x, W - M - w)),
            y: Math.max(M, Math.min(r.y, H - M - h)),
          }
        : r;
    const scoreOf = (r: Rect): number => {
      const inside = r.x >= M && r.y >= M;
      // past the right or bottom margin the page grows (D30): used only when nothing inside is as good
      const grows = r.x + r.w > W - M || r.y + r.h > H - M;
      const own = rectRouteDistance(r, pts);
      return (
        (inside ? 0 : 100000) +
        (grows ? 50 : 0) +
        1000 *
          (boxes.count(r) +
            solids.count(inflate(r, 4), undefined, 0) +
            placed.count(r) +
            arrows.closer(r, own, k) +
            (own > NEAR ? 1 : 0)) +
        100 * (heads.count(r) + onLane(r))
      );
    };
    const consider = (cx: number, cy: number): boolean => {
      tried++;
      spent++;
      input.tick?.();
      // a clamped page: the candidate is pulled inside before it is scored, so the clamp can never move it onto a node
      const r = fit({ x: Math.round(cx - w / 2), y: Math.round(cy - h / 2), w, h });
      const score = scoreOf(r);
      if (best === undefined || score < best.score) best = { r, score };
      return score === 0;
    };
    // places along a segment: the middle, then just clear of each lane line it crosses, then steps out from the middle
    const alongs = (i: number, horizontal: boolean): number[] => {
      const p = pts[i]!;
      const q = pts[i + 1]!;
      const a0 = horizontal ? p[0] : p[1];
      const a1 = horizontal ? q[0] : q[1];
      const lo = Math.min(a0, a1);
      const hi = Math.max(a0, a1);
      const half = (horizontal ? w : h) / 2;
      const mid = (a0 + a1) / 2;
      const list: number[] = [mid];
      const lines = horizontal ? input.colLines.map((l) => l.x) : input.rowLines;
      for (const v of lines)
        if (v > lo && v < hi) {
          list.push(v - half - 1.5, v + half + 1.5);
        }
      const step = Math.max(4, 4 * Math.round((hi - lo) / 48));
      for (let j = 1; j * step <= (hi - lo) / 2 + half; j++)
        list.push(mid + j * step, mid - j * step);
      return list;
    };
    const along = segs.map((i) => {
      const horizontal = pts[i]![1] === pts[i + 1]![1];
      const vertical = pts[i]![0] === pts[i + 1]![0];
      return horizontal || vertical ? { i, horizontal, list: alongs(i, horizontal) } : undefined;
    });
    // on the line first, then just beside it, then a little farther off; each pass has its share of the candidates
    const passes: [number, number][] = [
      [0, 20],
      [1, 8],
      [7, MAX_CANDIDATES],
    ];
    search: for (const [across, share] of passes) {
      if (input.budget !== undefined && spent >= input.budget) break;
      const stop = Math.min(MAX_CANDIDATES, tried + share);
      if (across === 0)
        // a slanted route (straight between boxes that are not in line): on it, then beside it in the eight directions
        for (const i of segs) {
          const p = pts[i]!;
          const q = pts[i + 1]!;
          if (p[1] === q[1] || p[0] === q[0]) continue;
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
        }
      let longest = 0;
      for (const sg of along) if (sg) longest = Math.max(longest, sg.list.length);
      for (let j = 0; j < longest; j++)
        for (const sg of along) {
          const at = sg?.list[j];
          if (sg === undefined || at === undefined) continue;
          const p = pts[sg.i]!;
          for (const sgn of across === 0 ? [0] : [-1, 1]) {
            if (tried >= stop) continue;
            const off = sgn * ((sg.horizontal ? h : w) / 2 + across);
            const ok = sg.horizontal ? consider(at, p[1] + off) : consider(p[0] + off, at);
            if (ok) break search;
          }
        }
    }
    // the place the label was given stays unless a candidate scores strictly lower (and never one that meets a box or a node
    // when the given place does not)
    const offer = offered.get(k);
    const given = offer === undefined ? undefined : fit(offer);
    if (given !== undefined) {
      const hard = (q: Rect): boolean => boxes.count(q) > 0 || solids.count(q, undefined, 0) > 0;
      const b = best as { r: Rect; score: number } | undefined;
      const gs = scoreOf(given);
      if (b === undefined || b.score >= gs || (hard(b.r) && !hard(given)))
        best = { r: given, score: gs };
    }
    // (past the budget with nothing tried: the middle of the first segment)
    const first = pts[0] ?? [M, M];
    const second = pts[1] ?? first;
    let r = (best as { r: Rect; score: number } | undefined)?.r ?? {
      x: Math.round((first[0] + second[0]) / 2 - w / 2),
      y: Math.round((first[1] + second[1]) / 2 - h / 2),
      w,
      h,
    };
    // every place reaches past the left or top margin: pull the label back inside
    r = fit({ ...r, x: Math.max(M, r.x), y: Math.max(M, r.y) });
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
      solids.count(inflate(rect, 4), undefined, 0) > 0 ||
      arrows.closer(rect, rectRouteDistance(rect, input.edges[k]!.points), k) > 0 ||
      placed.count(rect, rect) > 0 ||
      heads.count(rect) > 0 ||
      input.laneRows.some((y) => rect.y < y - 1 && y + 1 < rect.y + rect.h) ||
      input.laneCols.some((x) => rect.x < x - 1 && x + 1 < rect.x + rect.w) ||
      rectRouteDistance(rect, input.edges[k]!.points) > NEAR;
  });
  return out;
}

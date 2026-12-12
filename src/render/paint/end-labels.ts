// End label placement (spec: docs/knowledge/spec/end-label-layer.md): for each end label, the first spot near its end
// that is clear of boxes and of other labels, found through a uniform grid index under a work cap. Pure (no fs, no
// clock, no randomness); worker-safe. The painter calls it once per picture, after every node and edge is known.
import type { LaidPt } from './laid.ts';

/** Distance of an end label along its route (spec member-rows section 3): 18 px, or a third of a route under 40 px. */
export const END_LABEL_ALONG = 18;
export const END_LABEL_SHORT = 40;
/** Distance of the anchor from the route line. */
export const END_LABEL_BESIDE = 10;

/** N1: 7 distances (k = 0..6) of 6 px steps, never past 45% of the route, two sides each: at most 14 candidates. */
const STEP = 6;
const STEPS = 7;
const MAX_SHARE = 0.45;
/** G2: the label box grown by this many px must be clear. */
const GROW = 2;
/** B1: uniform grid cell size, and the cells an obstacle may span before it goes to the always-tested list. */
const CELL = 64;
const CELL_LIMIT = 30_000;
const SPAN_LIMIT = 64;
/** B2: labels placed by search, and obstacle tests, per picture; the rest take the first candidate, `unchecked`. */
export const MAX_SEARCHED = 10_000;
export const MAX_TESTS = 5_000_000;
/** A candidate further along than today's spot must stay at least this far from the route (10 px less 2.5). */
const MIN_BESIDE = END_LABEL_BESIDE - 2.5;
/** Overlaps below this (px) are float noise from touching edges. */
const EPS = 1e-6;

/** Work done so far (obstacle tests and grid entries; both count toward `MAX_TESTS`) and whether the cap cut a query. */
interface Work {
  tests: number;
  cut: boolean;
}

export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** A route as polyline segments with lengths; zero-length segments are left out. */
export interface Route {
  segs: { a: LaidPt; b: LaidPt; len: number }[];
  total: number;
  first: LaidPt;
}

export function routeOf(pts: LaidPt[]): Route {
  const segs: Route['segs'] = [];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len > 0) segs.push({ a, b, len });
    total += len;
  }
  return { segs, total, first: pts[0] ?? { x: 0, y: 0 } };
}

/** The distance of today's spot (N1, k = 0). */
export const baseDistance = (total: number): number =>
  total < END_LABEL_SHORT ? total / 3 : END_LABEL_ALONG;

/** The point `dist` px along the route from its target end (`fromEnd`) or its source end, and the direction there. */
export function pointOn(
  r: Route,
  dist: number,
  fromEnd: boolean,
): { x: number; y: number; dx: number; dy: number } {
  if (r.segs.length === 0) return { x: r.first.x, y: r.first.y, dx: 1, dy: 0 };
  let left = fromEnd ? r.total - dist : dist;
  for (const sg of r.segs) {
    if (left <= sg.len) {
      const t = left / sg.len;
      return {
        x: sg.a.x + (sg.b.x - sg.a.x) * t,
        y: sg.a.y + (sg.b.y - sg.a.y) * t,
        dx: (sg.b.x - sg.a.x) / sg.len,
        dy: (sg.b.y - sg.a.y) / sg.len,
      };
    }
    left -= sg.len;
  }
  const last = r.segs[r.segs.length - 1]!;
  return {
    x: last.b.x,
    y: last.b.y,
    dx: (last.b.x - last.a.x) / last.len,
    dy: (last.b.y - last.a.y) / last.len,
  };
}

export interface EndLabelRequest {
  /** The route after end clipping (a Bezier already flattened). */
  route: Route;
  fromEnd: boolean;
  /** Text width in px (`measureText`, as drawn). */
  width: number;
}
export type Crowded = 'box' | 'label' | 'unchecked';
export interface EndLabelSpot {
  x: number;
  y: number;
  crowded?: Crowded;
}

/** Uniform grid over rectangles; a query reports each rectangle it meets once. */
class Grid {
  private readonly rects: Rect[] = [];
  private readonly seen: number[] = [];
  private readonly cells = new Map<number, number[]>();
  private readonly big: number[] = [];
  private stamp = 0;

  private static cell(v: number): number {
    const c = Math.floor(v / CELL);
    return c < -CELL_LIMIT ? -CELL_LIMIT : c > CELL_LIMIT ? CELL_LIMIT : c;
  }
  private static key(cx: number, cy: number): number {
    return (cx + 32768) * 65536 + (cy + 32768);
  }

  /** Adds a rectangle; each one and each grid entry counts as work, and nothing is added past `MAX_TESTS`. */
  add(r: Rect, work: Work): void {
    if (![r.x0, r.y0, r.x1, r.y1].every(Number.isFinite)) return;
    const [cx0, cx1, cy0, cy1] = [
      Grid.cell(r.x0),
      Grid.cell(r.x1),
      Grid.cell(r.y0),
      Grid.cell(r.y1),
    ];
    const span = (cx1 - cx0 + 1) * (cy1 - cy0 + 1);
    const big = span > SPAN_LIMIT;
    const cost = big ? 1 : 1 + span;
    if (work.tests + cost > MAX_TESTS) {
      work.tests = MAX_TESTS;
      return;
    }
    work.tests += cost;
    const id = this.rects.length;
    this.rects.push(r);
    this.seen.push(0);
    if (big) {
      this.big.push(id);
      return;
    }
    for (let cx = cx0; cx <= cx1; cx++)
      for (let cy = cy0; cy <= cy1; cy++) {
        const key = Grid.key(cx, cy);
        const list = this.cells.get(key);
        if (list) list.push(id);
        else this.cells.set(key, [id]);
      }
  }

  /**
   * Total overlap area of `q` with the stored rectangles; `work.tests` counts every rectangle examined and never
   * passes `MAX_TESTS`: at the cap the query stops and sets `work.cut`.
   */
  overlap(q: Rect, work: Work): number {
    this.stamp++;
    let area = 0;
    // false when the cap stopped the query
    const visit = (id: number): boolean => {
      if (this.seen[id] === this.stamp) return true;
      if (work.tests >= MAX_TESTS) {
        work.cut = true;
        return false;
      }
      this.seen[id] = this.stamp;
      work.tests++;
      area += overlapArea(q, this.rects[id]!);
      return true;
    };
    for (const id of this.big) if (!visit(id)) return area;
    const [cx0, cx1, cy0, cy1] = [
      Grid.cell(q.x0),
      Grid.cell(q.x1),
      Grid.cell(q.y0),
      Grid.cell(q.y1),
    ];
    for (let cx = cx0; cx <= cx1; cx++)
      for (let cy = cy0; cy <= cy1; cy++) {
        const list = this.cells.get(Grid.key(cx, cy));
        if (list) for (const id of list) if (!visit(id)) return area;
      }
    return area;
  }
}

function overlapArea(a: Rect, b: Rect): number {
  const ox = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
  const oy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  return ox > EPS && oy > EPS ? ox * oy : 0;
}

/** Distance from a point to the nearest segment of a route. */
function distanceTo(r: Route, x: number, y: number): number {
  let best = Infinity;
  for (const sg of r.segs) {
    const ux = (sg.b.x - sg.a.x) / sg.len;
    const uy = (sg.b.y - sg.a.y) / sg.len;
    const t = Math.max(0, Math.min(sg.len, (x - sg.a.x) * ux + (y - sg.a.y) * uy));
    best = Math.min(best, Math.hypot(x - (sg.a.x + t * ux), y - (sg.a.y + t * uy)));
  }
  return best;
}

/** The part of `q` outside `page`: counts as box overlap (G3). */
function outsideArea(q: Rect, page: Rect): number {
  const inside = overlapArea(q, page);
  const full = (q.x1 - q.x0) * (q.y1 - q.y0);
  const out = full - inside;
  return out > EPS ? out : 0;
}

/**
 * Places every label (spec N1, N2, N4, N5, B1, B2). `boxes` are box obstacles (node boxes, badges, tone marks),
 * `labels` the mid-edge labels and step marks; `page` is the painter's viewport in the body's own frame. Labels are
 * placed in the given order and each placed label becomes an obstacle for the later ones. Spots come back in order.
 */
export function placeEndLabels(
  requests: readonly EndLabelRequest[],
  boxes: readonly Rect[],
  labels: readonly Rect[],
  page: Rect,
  fontSize: number,
  stats?: { tests: number },
): EndLabelSpot[] {
  const work: Work = { tests: 0, cut: false };
  const boxGrid = new Grid();
  for (const b of boxes) if (work.tests < MAX_TESTS) boxGrid.add(b, work);
  const labelGrid = new Grid();
  for (const l of labels) if (work.tests < MAX_TESTS) labelGrid.add(l, work);
  const out: EndLabelSpot[] = [];
  let searched = 0;
  const half = fontSize / 2 + GROW;
  for (const req of requests) {
    const total = req.route.total;
    const base = baseDistance(total);
    const spotAt = (d: number, side: 1 | -1): { x: number; y: number } => {
      const p = pointOn(req.route, d, req.fromEnd);
      // side 1: left of the direction of travel as the viewer sees it (y points down), -1: right
      return { x: p.x + side * p.dy * END_LABEL_BESIDE, y: p.y - side * p.dx * END_LABEL_BESIDE };
    };
    if (searched >= MAX_SEARCHED || work.tests >= MAX_TESTS) {
      const s = spotAt(base, 1);
      out.push({ x: s.x, y: s.y, crowded: 'unchecked' });
      continue;
    }
    searched++;
    work.cut = false;
    const hw = req.width / 2 + GROW;
    let best: { x: number; y: number; box: number; label: number } | undefined;
    search: for (let k = 0; k < STEPS; k++) {
      const d = base + STEP * k;
      if (k > 0 && d > MAX_SHARE * total) break;
      for (const side of [1, -1] as const) {
        const s = spotAt(d, side);
        // beyond today's spot a bend can bring the route within 7.5 px: such a spot is skipped
        if (k > 0 && distanceTo(req.route, s.x, s.y) < MIN_BESIDE) continue;
        const q: Rect = { x0: s.x - hw, y0: s.y - half, x1: s.x + hw, y1: s.y + half };
        if (work.tests >= MAX_TESTS) work.cut = true;
        else work.tests++;
        if (work.cut) break search;
        const box = boxGrid.overlap(q, work) + outsideArea(q, page);
        const label = work.cut ? 0 : labelGrid.overlap(q, work);
        if (work.cut) break search;
        if (best === undefined || box < best.box || (box === best.box && label < best.label))
          best = { x: s.x, y: s.y, box, label };
        if (box === 0 && label === 0) break search;
      }
    }
    if (work.cut) {
      // the test cap stopped this search: today's spot, not verified
      const s = spotAt(base, 1);
      out.push({ x: s.x, y: s.y, crowded: 'unchecked' });
      continue;
    }
    const b = best!;
    const label = b.label;
    const spot: EndLabelSpot = { x: b.x, y: b.y };
    if (b.box > 0) spot.crowded = 'box';
    else if (label > 0) spot.crowded = 'label';
    out.push(spot);
    // the placed label itself (G1 box, not grown) is the obstacle for the later ones
    if (work.tests < MAX_TESTS)
      labelGrid.add(
        {
          x0: b.x - req.width / 2,
          y0: b.y - fontSize / 2,
          x1: b.x + req.width / 2,
          y1: b.y + fontSize / 2,
        },
        work,
      );
  }
  if (stats) stats.tests = work.tests;
  return out;
}

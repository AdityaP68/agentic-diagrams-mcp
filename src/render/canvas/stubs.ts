// C15: no two segments of different edges are collinear and overlapping by more than 1 px, stubs included; C20: nor end to
// end (lines less than 8 px apart, not overlapping, less than 24 px between their ends). Tracks keep the runs in the gutters
// apart; what is left are two stubs (the segment at a box port) on one line across a gutter, when the two ports lie at the
// same height (or the same x) on boxes next to each other and the track order cannot give both a way out. The later edge's
// port then slides along its box side to the nearest free place (6 or 8 px steps, at most 18 px each way). Pure, bounded
// (every loop has a cap), no randomness: the result depends only on the routes.
import { END_GAP, keepsMidpoints, PORT_GAP, TRACK_GAP } from './tracks.ts';
import { properCross, type Pt, type RouteBox } from './route.ts';

/** How far a route end may move, in the order tried (each both ways): PORT_GAP steps, and TRACK_GAP-clear ones for C20. */
const STEPS = [PORT_GAP, TRACK_GAP, 2 * PORT_GAP, 2 * TRACK_GAP, 3 * PORT_GAP] as const;
/** Passes over all conflicts (a shift can make a later one visible). */
const MAX_PASSES = 4;
/** The stub's neighbouring segment must keep this much length after a shift (room for a bend and an arrowhead). */
const MIN_NEXT = 12;
/** How far from the corners of the side a port may sit. */
const CORNER = 6;

interface Seg {
  k: number;
  /** 0: horizontal (the line is a y), 1: vertical (the line is an x). */
  axis: 0 | 1;
  at: number;
  lo: number;
  hi: number;
}

export interface StubInput {
  /** The route of every edge (mutated: the end points of a shifted stub move). */
  routes: Pt[][];
  /** Per edge, the boxes at its two ends. */
  from: readonly number[];
  to: readonly number[];
  /** Per edge, whether its end stubs may move (an auto route with at least three points, not a loop). */
  movable: readonly boolean[];
  rects: readonly RouteBox[];
  tick: () => void;
}

const segsOf = (k: number, pts: readonly Pt[]): Seg[] => {
  const out: Seg[] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    if (a[1] === b[1] && a[0] !== b[0])
      out.push({ k, axis: 0, at: a[1], lo: Math.min(a[0], b[0]), hi: Math.max(a[0], b[0]) });
    else if (a[0] === b[0] && a[1] !== b[1])
      out.push({ k, axis: 1, at: a[0], lo: Math.min(a[1], b[1]), hi: Math.max(a[1], b[1]) });
  }
  return out;
};

const overlap = (a: Seg, b: Seg): number => Math.min(a.hi, b.hi) - Math.max(a.lo, b.lo);

/**
 * Two segments of different edges clash: on one line over more than 1 px (C15), or end to end (C20: lines less than
 * TRACK_GAP apart, not overlapping, and less than END_GAP between their nearest ends).
 */
const clash = (a: Seg, b: Seg): boolean => {
  if (a.k === b.k || a.axis !== b.axis) return false;
  const d = Math.abs(a.at - b.at);
  const ov = overlap(a, b);
  return (d === 0 && ov > 1) || (d < TRACK_GAP && ov <= 1 && ov > -END_GAP);
};

/** The pairs of edges (smaller index first, sorted) with segments that clash. */
function conflicts(all: readonly Seg[], tick: () => void): [number, number][] {
  const sorted = [...all].sort(
    (a, b) => a.axis - b.axis || a.at - b.at || a.k - b.k || a.lo - b.lo,
  );
  const seen = new Set<number>();
  const out: [number, number][] = [];
  for (let i = 0; i < sorted.length; i++)
    for (let j = i + 1; j < sorted.length; j++) {
      const a = sorted[i]!;
      const b = sorted[j]!;
      if (b.axis !== a.axis || b.at - a.at >= TRACK_GAP) break;
      tick();
      if (!clash(a, b)) continue;
      const lo = Math.min(a.k, b.k);
      const hi = Math.max(a.k, b.k);
      const id = lo * 1_000_000 + hi;
      if (seen.has(id)) continue;
      seen.add(id);
      out.push([lo, hi]);
    }
  return out.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
}

/** The route ends at one box: [edge, end] pairs (0 the start, 1 the end), in edge order. */
type Ends = Map<number, [number, 0 | 1][]>;

/**
 * Per other edge, how often the route of edge k meets it: crossings (single points interior to both segments) plus
 * segments that clash (on one line over more than 1 px, or end to end). An overlap often hides a crossing (two routes that
 * swap sides along a shared line), so a slide may turn a clash with an edge into a crossing with that same edge, but never
 * adds a meeting.
 */
function meetingsOf(
  k: number,
  pts: readonly Pt[],
  routes: readonly Pt[][],
  tick: () => void,
): number[] {
  const mine = segsOf(k, pts);
  return routes.map((q, j) => {
    if (j === k) return 0;
    tick();
    let n = 0;
    for (let a = 0; a + 1 < pts.length; a++)
      for (let b = 0; b + 1 < q.length; b++)
        if (properCross(pts[a]!, pts[a + 1]!, q[b]!, q[b + 1]!)) n++;
    for (const s of segsOf(j, q)) for (const m of mine) if (clash(s, m)) n++;
    return n;
  });
}

/** Moves end stubs of later edges off the lines of earlier edges' segments. Returns the number of ends moved. */
export function separateStubs(input: StubInput): number {
  const { routes, tick } = input;
  let moved = 0;
  // the route ends at each box, indexed once (the boxes of an edge never change)
  const ends: Ends = new Map();
  routes.forEach((_, j) => {
    for (const [e, bi] of [
      [0, input.from[j]!],
      [1, input.to[j]!],
    ] as const) {
      const list = ends.get(bi);
      if (list) list.push([j, e]);
      else ends.set(bi, [[j, e]]);
    }
  });
  for (let pass = 0; pass < MAX_PASSES; pass++) {
    const all: Seg[] = [];
    routes.forEach((pts, k) => all.push(...segsOf(k, pts)));
    const pairs = conflicts(all, tick);
    if (pairs.length === 0) break;
    let any = false;
    for (const [lo, hi] of pairs) {
      for (const k of [hi, lo]) {
        if (input.movable[k] !== true) continue;
        const done = shift(k, 0, input, all, ends) || shift(k, 1, input, all, ends);
        if (!done) continue;
        moved++;
        any = true;
        // the segments of this edge changed: refresh them for the next candidates
        for (let i = all.length - 1; i >= 0; i--) if (all[i]!.k === k) all.splice(i, 1);
        all.push(...segsOf(k, routes[k]!));
        break;
      }
    }
    if (!any) break;
  }
  return moved;
}

/** Tries to slide one end stub of edge k off a conflicting line. True when it moved. */
function shift(k: number, end: 0 | 1, input: StubInput, all: readonly Seg[], ends: Ends): boolean {
  const pts = input.routes[k]!;
  const n = pts.length;
  if (n < 3) return false;
  const i0 = end === 0 ? 0 : n - 1; // the port
  const i1 = end === 0 ? 1 : n - 2; // the end of the stub
  const i2 = end === 0 ? 2 : n - 3; // the bend after it
  const port = pts[i0]!;
  const bend = pts[i1]!;
  const next = pts[i2]!;
  const horizontal = port[1] === bend[1] && port[0] !== bend[0];
  const vertical = port[0] === bend[0] && port[1] !== bend[1];
  if (!horizontal && !vertical) return false;
  const perp = horizontal ? 1 : 0; // the coordinate that moves
  const here = port[perp]!;
  // the stub must be one that is in conflict
  const axis: 0 | 1 = horizontal ? 0 : 1;
  const stub: Seg = {
    k,
    axis,
    at: here,
    lo: Math.min(port[1 - perp]!, bend[1 - perp]!),
    hi: Math.max(port[1 - perp]!, bend[1 - perp]!),
  };
  if (!all.some((s) => clash(s, stub))) return false;
  // the bend after the stub lies on the stub's line: a slide would make the next segment slanted
  const sign = Math.sign(next[perp]! - bend[perp]!);
  if (sign === 0) return false;
  const bi = end === 0 ? input.from[k]! : input.to[k]!;
  const box = input.rects[bi]!;
  if (keepsMidpoints(box.shape)) return false;
  const sideLo = (horizontal ? box.y : box.x) + CORNER;
  const sideHi = (horizontal ? box.y + box.h : box.x + box.w) - CORNER;
  // the other ports on the same side of the same box
  const others: number[] = [];
  for (const [j, e] of ends.get(bi) ?? []) {
    if (j === k && e === end) continue;
    const q = input.routes[j]!;
    const p = e === 0 ? q[0] : q[q.length - 1];
    if (p !== undefined && p[1 - perp] === port[1 - perp]) others.push(p[perp]!);
  }
  // a slide never adds a crossing (L3): with no other edge does this route meet more often than now
  const before = meetingsOf(k, pts, input.routes, input.tick);
  for (const step of STEPS)
    for (const dir of [1, -1]) {
      input.tick();
      const c = here + dir * step;
      if (c < sideLo || c > sideHi) continue;
      if (others.some((o) => Math.abs(o - c) < PORT_GAP)) continue;
      if ((next[perp]! - c) * sign < MIN_NEXT) continue;
      const cand: Seg = { ...stub, at: c };
      let ok = true;
      for (const s of all) {
        if (s.k === k || s.axis !== axis) continue;
        const d = Math.abs(s.at - c);
        if ((d < PORT_GAP && overlap(s, cand) > 0) || clash(s, cand)) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      const moved = pts.slice();
      moved[i0] = horizontal ? [port[0], c] : [c, port[1]];
      moved[i1] = horizontal ? [bend[0], c] : [c, bend[1]];
      const after = meetingsOf(k, moved, input.routes, input.tick);
      if (after.some((n, j) => n > before[j]!)) continue;
      pts[i0] = moved[i0]!;
      pts[i1] = moved[i1]!;
      return true;
    }
  return false;
}

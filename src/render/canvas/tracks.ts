// Ports, tracks and the final points of auto routes (spec R5, R6, D1-D3). The search (route.ts) leaves every route as runs along
// gutter lines. Here the ends of the routes are spread over the sides of their boxes (D2, D3), the runs of one gutter line are
// put on separate tracks 8 px apart (R5, A3), the gutters are widened to hold them, and the runs become points.
import {
  START,
  describeRuns,
  portAt,
  swapCosts,
  simplify,
  type Pt,
  type RouteBox,
  type RunDesc,
  type Topo,
} from './route.ts';

/** How an edge is drawn: one straight segment between boxes of one row or column, a loop, or a route on the lattice. */
export interface Plan {
  kind: 'direct' | 'lattice' | 'loop';
  from: number;
  to: number;
  /** Sides (0 N, 1 E, 2 S, 3 W) the route leaves and enters. */
  exit: number;
  enter: number;
  topo?: Topo;
}

/** Distance between the tracks of one gutter line (A3: side-by-side runs are at least 8 px apart). */
export const TRACK_GAP = 8;
/** Distance between the ports of one box side (D2) and the reach of the stub order rule. */
export const PORT_GAP = 6;
export const MIN_GUTTER = 24;
/** C20: segments of different edges on one line that do not overlap leave at least this much between their nearest ends. */
export const END_GAP = 24;
/** How far a track keeps from a drawn lane or band line (A1, A2): no run lies within this distance of it. */
export const KEEP_OUT = 4;

/**
 * Where the tracks of a gutter line sit (R9): `center` spreads them over the line (no band or lane line is drawn there);
 * `avoid` keeps every track at least KEEP_OUT from the line (slots at plus and minus 4, 12, ...); `start` and `end` are the
 * outer lines of a banded picture, whose tracks all lie inside the bands (on the side of larger, or smaller, coordinates).
 */
export type LaneStyle = 'center' | 'avoid' | 'start' | 'end';

const FIXED_SHAPES = new Set(['diamond', 'circle', 'bullseye']);
export const keepsMidpoints = (shape: string): boolean => FIXED_SHAPES.has(shape);

/** D2: the k-th of n ports on a side of length L. */
export const slot = (length: number, k: number, n: number): number =>
  Math.round((length * k) / (n + 1));

interface End {
  k: number;
  phase: 0 | 1;
  /** The other end's centre along this side (y for east and west sides, x for the others), D3. */
  along: number;
}

export interface Ports {
  /** Per edge: the first and the last port as offsets from the box corner (x, y), undefined for edges without a plan. */
  rel: ([Pt, Pt] | undefined)[];
  /** Per box: some side holds more ports than floor(L / 6) - 1 (D2). */
  crowded: boolean[];
}

/**
 * The ports of every route end (D1-D3, D17): each side alone shares out its own ports evenly, in order of the other end. A
 * straight arrow stays one segment only when its two ports then lie at the same coordinate across the gap; otherwise it jogs.
 */
export function assignPorts(
  plans: readonly (Plan | undefined)[],
  rects: readonly RouteBox[],
): Ports {
  const lists = new Map<number, End[]>();
  const rel: ([Pt, Pt] | undefined)[] = plans.map(() => undefined);
  plans.forEach((p, k) => {
    if (p === undefined) return;
    rel[k] = [
      [0, 0],
      [0, 0],
    ];
    const mk = (phase: 0 | 1, box: number, side: number, other: number): void => {
      const o = rects[other]!;
      const e: End = {
        k,
        phase,
        along: side === 1 || side === 3 ? o.y + o.h / 2 : o.x + o.w / 2,
      };
      const key = box * 4 + side;
      const list = lists.get(key);
      if (list) list.push(e);
      else lists.set(key, [e]);
    };
    mk(0, p.from, p.exit, p.to);
    mk(1, p.to, p.enter, p.from);
  });
  const crowded = rects.map(() => false);
  for (const key of [...lists.keys()].sort((a, b) => a - b)) {
    const list = lists.get(key)!;
    list.sort((a, b) => a.along - b.along || a.k - b.k || a.phase - b.phase);
    const box = key >> 2;
    const side = key & 3;
    const r = rects[box]!;
    const len = side === 1 || side === 3 ? r.h : r.w;
    const fixed = keepsMidpoints(r.shape);
    if (!fixed && list.length > Math.floor(len / PORT_GAP) - 1) crowded[box] = true;
    list.forEach((e, i) => {
      let pt: Pt;
      if (fixed) {
        // the side's midpoint, rounded as D2 rounds a single spread port, so the two line up on boxes of one height
        const q = portAt(r, side);
        const mid = slot(len, 1, 1);
        pt = side === 1 || side === 3 ? [q[0] - r.x, mid] : [mid, q[1] - r.y];
      } else {
        const off = slot(len, i + 1, list.length);
        pt = side === 0 ? [off, 0] : side === 2 ? [off, r.h] : side === 1 ? [r.w, off] : [0, off];
      }
      rel[e.k]![e.phase] = pt;
    });
  }
  return { rel, crowded };
}

// ---------------------------------------------------------------------------------------------------------
// Tracks

export interface Tracks {
  /** Per edge, per run: the track index on its gutter line. */
  of: (number[] | undefined)[];
  /** Tracks used per horizontal gutter line and per vertical one. */
  rowCount: number[];
  colCount: number[];
}

interface Item {
  k: number;
  ri: number;
  d: RunDesc;
  key: number;
  preds: number[];
  track: number;
}

/** R5: runs of one gutter line on tracks (first fit in an order that keeps stubs from overlapping), the fewest tracks that fit. */
export function assignTracks(
  plans: readonly (Plan | undefined)[],
  ports: readonly ([Pt, Pt] | undefined)[],
  xs: readonly number[],
  ys: readonly number[],
  tick: () => void = () => {},
): Tracks {
  const lanes = new Map<number, Item[]>();
  const of: (number[] | undefined)[] = plans.map((p) =>
    p?.topo ? new Array<number>(p.topo.runs.length).fill(0) : undefined,
  );
  plans.forEach((p, k) => {
    if (p?.topo === undefined) return;
    const pr = ports[k]!;
    describeRuns(p.topo, xs, ys, pr[0], pr[1]).forEach((d, ri) => {
      const key = d.axis * 1024 + d.lane;
      const item: Item = { k, ri, d, key: (d.lo + d.hi) / 2, preds: [], track: -1 };
      const list = lanes.get(key);
      if (list) list.push(item);
      else lanes.set(key, [item]);
    });
  });
  const rowCount = new Array<number>(ys.length).fill(0);
  const colCount = new Array<number>(xs.length).fill(0);
  const packed: { items: Item[]; tracks: number }[] = [];
  for (const laneKey of [...lanes.keys()].sort((a, b) => a - b)) {
    const items = lanes.get(laneKey)!;
    // stubs on opposite sides of the line closer than a gap: the one from the low side takes the lower track
    const succ: number[][] = items.map(() => []);
    const indeg = items.map(() => 0);
    for (let i = 0; i < items.length; i++)
      for (let j = i + 1; j < items.length; j++) {
        tick();
        const a = items[i]!;
        const b = items[j]!;
        if (a.k === b.k) continue;
        let need = stubOrder(a.d, b.d);
        if (need === 0 && Math.min(a.d.e, b.d.e) > Math.max(a.d.s, b.d.s)) {
          // overlapping runs: the order with fewer crossings, if the two orders differ
          const [ab, ba] = swapCosts(a.d, b.d);
          need = ab < ba ? -1 : ab > ba ? 1 : 0;
        }
        if (need === 0) continue;
        const [lo, hi] = need < 0 ? [i, j] : [j, i];
        succ[lo]!.push(hi);
        items[hi]!.preds.push(lo);
        indeg[hi]!++;
      }
    const order = (a: number, b: number): number => {
      const x = items[a]!;
      const y = items[b]!;
      return x.key - y.key || x.d.s - y.d.s || x.k - y.k || x.ri - y.ri;
    };
    const left = new Set(items.map((_, i) => i));
    const tracks: Item[][] = [];
    while (left.size > 0) {
      let pick = -1;
      let any = -1;
      for (const i of left) {
        tick();
        if (any < 0 || order(i, any) < 0) any = i;
        if (indeg[i] === 0 && (pick < 0 || order(i, pick) < 0)) pick = i;
      }
      if (pick < 0) pick = any; // a cycle of constraints: the first in order breaks it
      left.delete(pick);
      for (const s of succ[pick]!) indeg[s]!--;
      const it = items[pick]!;
      let minTrack = 0;
      for (const p of it.preds)
        if (items[p]!.track >= 0) minTrack = Math.max(minTrack, items[p]!.track + 1);
      let t = minTrack;
      for (; ; t++) {
        const row = tracks[t];
        if (row === undefined) break;
        let free = true;
        // C20: runs of different edges on one track also keep END_GAP between their ends (end to end they read as one)
        for (const o of row)
          if (
            o.k === it.k
              ? o.d.s <= it.d.e && it.d.s <= o.d.e
              : o.d.s - END_GAP < it.d.e && it.d.s - END_GAP < o.d.e
          )
            free = false;
        if (free) break;
      }
      (tracks[t] ??= []).push(it);
      it.track = t;
      of[it.k]![it.ri] = t;
    }
    const lane = laneKey % 1024;
    if (laneKey >= 1024) colCount[lane] = tracks.length;
    else rowCount[lane] = tracks.length;
    packed.push({ items, tracks: tracks.length });
  }
  // the crossings at a corner depend on the order of the neighbouring line too: improve the order line by line, a few sweeps
  for (let sweep = 0; sweep < SWEEPS; sweep++) {
    let changed = false;
    for (const lane of packed) {
      if (lane.items.length > MAX_REORDER || lane.tracks < 2) continue;
      if (reorderTracks(lane.items, lane.tracks, of, tick)) changed = true;
    }
    if (!changed) break;
  }
  return { of, rowCount, colCount };
}

const MAX_REORDER = 700;
const MAX_REORDER_PASSES = 40;
const SWEEPS = 12;
const HARD = 1_000_000_000;
/** Weight of one crossing in the reorder cost; a crossing at a shared corner adds 1 (a tie-break among equal crossings). */
const CROSS = 64;

const inside = (v: number, r: RunDesc): boolean => r.s < v && v < r.e;
/**
 * The crossings of swapCosts (same terms, same order) that happen at a corner both runs turn round the same way: their ends
 * meet at one junction (same coordinate before the tracks) and turn to the same side. [r below q, q below r].
 */
function cornerCosts(r: RunDesc, q: RunDesc, rd: RunDesc, qd: RunDesc): [number, number] {
  const sameS = rd.s === qd.s && r.lo === q.lo;
  const sameE = rd.e === qd.e && r.hi === q.hi;
  const lowerR =
    (sameE && r.hi === 1 && inside(r.e, q) ? 1 : 0) +
    (sameS && r.lo === 1 && inside(r.s, q) ? 1 : 0) +
    (sameS && q.lo === -1 && inside(q.s, r) ? 1 : 0) +
    (sameE && q.hi === -1 && inside(q.e, r) ? 1 : 0);
  const lowerQ =
    (sameE && q.hi === 1 && inside(q.e, r) ? 1 : 0) +
    (sameS && q.lo === 1 && inside(q.s, r) ? 1 : 0) +
    (sameS && r.lo === -1 && inside(r.s, q) ? 1 : 0) +
    (sameE && r.hi === -1 && inside(r.e, q) ? 1 : 0);
  return [lowerR, lowerQ];
}
/** Scale of a coordinate against the track of the neighbouring line at a corner (a corner of a lower track lies at a lower coordinate). */
const CORNER = 65536;

/** A run with its two ends in the order of coordinates, ties at a junction broken by the track of the run that turns there. */
function located(it: Item, of: readonly (number[] | undefined)[]): RunDesc {
  const t = of[it.k]!;
  const d = it.d;
  return {
    ...d,
    s: d.s * CORNER + (d.nbLo >= 0 ? t[d.nbLo]! : 0),
    e: d.e * CORNER + (d.nbHi >= 0 ? t[d.nbHi]! : 0),
  };
}

/**
 * Orders whole tracks of one line (they keep their runs, so no two runs of a track meet) to cut the crossings between their
 * runs, given the tracks of the lines that cross it; sets `track` and `of`, returns whether anything moved.
 */
function reorderTracks(
  items: readonly Item[],
  T: number,
  of: (number[] | undefined)[],
  tick: () => void,
): boolean {
  const ext = items.map((it) => located(it, of));
  const M = new Array<number>(T * T).fill(0);
  for (let i = 0; i < items.length; i++)
    for (let j = i + 1; j < items.length; j++) {
      tick();
      const a = items[i]!;
      const b = items[j]!;
      if (a.track === b.track || a.k === b.k) continue;
      const x = ext[i]!;
      const y = ext[j]!;
      const need = stubOrder(a.d, b.d);
      const meet = Math.min(x.e, y.e) > Math.max(x.s, y.s);
      const [xy, yx] = meet ? swapCosts(x, y) : [0, 0];
      // among orders with as many crossings, the one whose crossings are not at a corner both runs turn round the same way
      // (nested runs that swap sides there read as one line): consistent nesting
      const [cxy, cyx] = meet ? cornerCosts(x, y, a.d, b.d) : [0, 0];
      M[a.track * T + b.track]! += need > 0 ? HARD : CROSS * xy + cxy;
      M[b.track * T + a.track]! += need < 0 ? HARD : CROSS * yx + cyx;
    }
  const perm = Array.from({ length: T }, (_, i) => i); // perm[position] = track
  const cost = (x: number, y: number): number => M[x * T + y]!;
  let moved = false;
  for (let pass = 0; pass < MAX_REORDER_PASSES; pass++) {
    let changed = false;
    // insertion: move the track at i to the position j when that lowers the sum
    for (let i = 0; i < T; i++) {
      const x = perm[i]!;
      let bestJ = i;
      let bestDelta = 0;
      let delta = 0;
      for (let j = i + 1; j < T; j++) {
        tick();
        const y = perm[j]!;
        delta += cost(y, x) - cost(x, y);
        if (delta < bestDelta) {
          bestDelta = delta;
          bestJ = j;
        }
      }
      delta = 0;
      for (let j = i - 1; j >= 0; j--) {
        tick();
        const y = perm[j]!;
        delta += cost(x, y) - cost(y, x);
        if (delta < bestDelta) {
          bestDelta = delta;
          bestJ = j;
        }
      }
      if (bestJ !== i) {
        perm.splice(i, 1);
        perm.splice(bestJ, 0, x);
        changed = true;
      }
    }
    if (!changed) break;
    moved = true;
  }
  if (!moved) return false;
  const pos = new Array<number>(T).fill(0);
  perm.forEach((t, p) => (pos[t] = p));
  for (const it of items) {
    it.track = pos[it.track]!;
    of[it.k]![it.ri] = it.track;
  }
  return true;
}

/** -1 when `a` must take a lower track than `b`, 1 for the reverse, 0 when the order is free (R5 for the two stubs). */
function stubOrder(a: RunDesc, b: RunDesc): number {
  const stubs = (d: RunDesc): [number, number][] => {
    const out: [number, number][] = [];
    if (d.stubLo) out.push([d.s, d.lo]);
    if (d.stubHi) out.push([d.e, d.hi]);
    return out;
  };
  for (const [ca, sa] of stubs(a))
    for (const [cb, sb] of stubs(b))
      if (sa !== sb && Math.abs(ca - cb) < PORT_GAP) return sa === -1 ? -1 : 1;
  return 0;
}

/** D2, A3: the width of a gutter that holds `tracks` tracks; an outer line of a banded picture needs room on one side only. */
export const gutterWidth = (tracks: number, style: LaneStyle = 'center'): number =>
  style === 'start' || style === 'end'
    ? Math.max(MIN_GUTTER, 2 * TRACK_GAP * tracks)
    : Math.max(MIN_GUTTER, TRACK_GAP * (tracks + 1));

/** The coordinate of track `t` of `n` on a line centred at `c` (see `LaneStyle`). */
export const trackAt = (c: number, t: number, n: number, style: LaneStyle = 'center'): number => {
  switch (style) {
    case 'avoid': {
      const slots = n + (n & 1);
      return c + TRACK_GAP * t - (TRACK_GAP * (slots - 1)) / 2;
    }
    case 'start':
      return c + KEEP_OUT + TRACK_GAP * t;
    case 'end':
      return c - KEEP_OUT - TRACK_GAP * (n - 1 - t);
    default:
      return c + TRACK_GAP * t - Math.floor((TRACK_GAP * (n - 1)) / 2);
  }
};

/** The points of a route on the lattice (or a loop) once ports, tracks and gutters are fixed. */
export function routePoints(
  topo: Topo,
  tracks: readonly number[],
  p0: Pt,
  p1: Pt,
  xs: readonly number[],
  ys: readonly number[],
  rowCount: readonly number[],
  colCount: readonly number[],
  rowStyle: readonly LaneStyle[] = [],
  colStyle: readonly LaneStyle[] = [],
): Pt[] {
  const m = topo.runs.length;
  const c = topo.runs.map((r, i) =>
    r.axis === 1
      ? trackAt(xs[r.lane]!, tracks[i]!, colCount[r.lane]!, colStyle[r.lane])
      : trackAt(ys[r.lane]!, tracks[i]!, rowCount[r.lane]!, rowStyle[r.lane]),
  );
  const first = topo.runs[0]!;
  const last = topo.runs[m - 1]!;
  const pts: Pt[] = [p0];
  pts.push(first.axis === 1 ? [c[0]!, p0[1]] : [p0[0], c[0]!]);
  for (let i = 0; i + 1 < m; i++)
    pts.push(topo.runs[i]!.axis === 1 ? [c[i]!, c[i + 1]!] : [c[i + 1]!, c[i]!]);
  pts.push(last.axis === 1 ? [c[m - 1]!, p1[1]] : [p1[0], c[m - 1]!]);
  pts.push(p1);
  return simplify(pts);
}

export { START };

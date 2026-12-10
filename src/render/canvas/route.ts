// Arrow routing of the canvas kind (spec sections 3, 8 and 11). Auto routes run on the gutter lattice: the junctions are the
// crossings of the gutter centre lines (at most 25 x 25), a lattice edge is free when no box interior holds its middle, so an
// auto route never meets a box interior. Edges are searched one by one in index order with integer costs (D19): length in px
// + 40 per bend + 1,000 per crossing with an already routed segment + 600 per turn at a junction per earlier run passing
// straight through it + 60 per earlier run sharing a gutter segment (at most 30 counted) + 5,000 per run beyond the fifth.
// Ties: cost, then enter side, exit side, node index, previous junction (sides in N E S W order). Visits are counted and
// bounded (D20), never time, so the same spec gives the same routes. A route is kept as runs along gutter lines (topology);
// tracks.ts puts the runs on separate tracks and the ports on the box sides. Pure integer geometry; no randomness.
import type { Side } from '../../diagrams/canvas.ts';

export type Pt = [number, number];
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A box as the router sees it: its rectangle, its cell ranges (inclusive) and its shape name. */
export interface RouteBox extends Rect {
  r0: number;
  r1: number;
  c0: number;
  c1: number;
  shape: string;
}

export interface RouteGrid {
  /** Vertical gutter centre lines (x), one before the first column, one between each pair and one after the last. */
  xs: readonly number[];
  /** Horizontal gutter centre lines (y), likewise for the rows. */
  ys: readonly number[];
  boxes: readonly RouteBox[];
}

const BEND = 40;
/** D20: the states one search may take off its queue, and all searches of one layout together. */
const SEARCH_VISITS = 40_000;
export const LAYOUT_VISITS = 4_000_000;
/** Direction order N E S W, the order every tie is broken in. */
const DX = [0, 1, 0, -1] as const;
const DY = [-1, 0, 1, 0] as const;
const OUT: Record<Side, number> = { n: 0, e: 1, s: 2, w: 3 };

// ---------------------------------------------------------------------------------------------------------
// Segment tests

/** Whether the segment p-q meets the open interior of the rectangle (a chord of positive length inside it). */
export function meetsInterior(p: Pt, q: Pt, r: Rect): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = q[0] - p[0];
  const dy = q[1] - p[1];
  const clip = (pp: number, qq: number): boolean => {
    if (pp === 0) return qq > 0;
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
  if (
    !clip(-dx, p[0] - r.x) ||
    !clip(dx, r.x + r.w - p[0]) ||
    !clip(-dy, p[1] - r.y) ||
    !clip(dy, r.y + r.h - p[1])
  )
    return false;
  if (t1 - t0 <= 1e-9) return false;
  const tm = (t0 + t1) / 2;
  const mx = p[0] + dx * tm;
  const my = p[1] + dy * tm;
  return mx > r.x && mx < r.x + r.w && my > r.y && my < r.y + r.h;
}

const sign = (v: number): number => (v > 0 ? 1 : v < 0 ? -1 : 0);
const orient = (a: Pt, b: Pt, c: Pt): number =>
  sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
/** Two segments meet at a single point interior to both. */
export const properCross = (a: Pt, b: Pt, c: Pt, d: Pt): boolean => {
  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);
  return o1 !== 0 && o2 !== 0 && o3 !== 0 && o4 !== 0 && o1 !== o2 && o3 !== o4;
};

interface Bounds {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
const boundsOf = (line: readonly Pt[]): Bounds => {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [x, y] of line) {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  return { x0, y0, x1, y1 };
};

/** R4: segment pairs of different polylines that cross at a single point interior to both. */
export function countCrossings(
  lines: readonly (readonly Pt[])[],
  tick: () => void = () => {},
): number {
  const bounds = lines.map(boundsOf);
  let count = 0;
  for (let i = 0; i < lines.length; i++)
    for (let j = i + 1; j < lines.length; j++) {
      tick();
      const a = bounds[i]!;
      const b = bounds[j]!;
      if (a.x1 < b.x0 || b.x1 < a.x0 || a.y1 < b.y0 || b.y1 < a.y0) continue;
      const la = lines[i]!;
      const lb = lines[j]!;
      for (let p = 0; p + 1 < la.length; p++)
        for (let q = 0; q + 1 < lb.length; q++)
          if (properCross(la[p]!, la[p + 1]!, lb[q]!, lb[q + 1]!)) count++;
    }
  return count;
}

// ---------------------------------------------------------------------------------------------------------
// Ports and shapes

/** The x of the east outline of a shape at `off` pixels from the middle line (integer, never outside the rectangle). */
export function eastX(shape: string, r: Rect, off: number): number {
  const right = r.x + r.w;
  const a = r.w / 2;
  const b = r.h / 2;
  const cx = r.x + a;
  switch (shape) {
    case 'diamond':
      return Math.min(right, Math.floor(cx + a * (1 - Math.min(1, off / b))));
    case 'circle':
    case 'bullseye': {
      const rad = Math.min(a, b);
      return Math.min(right, Math.floor(cx + Math.sqrt(Math.max(0, rad * rad - off * off))));
    }
    case 'pill': {
      const rad = b;
      return Math.min(
        right,
        Math.floor(cx + (a - rad) + Math.sqrt(Math.max(0, rad * rad - off * off))),
      );
    }
    default:
      return right;
  }
}

/** The auto port on a side (0 N, 1 E, 2 S, 3 W): the side midpoint, or on the outline of a circle or bullseye (F5). */
export function portAt(box: Rect & { shape: string }, side: number): Pt {
  const cx = box.x + Math.floor(box.w / 2);
  const cy = box.y + Math.floor(box.h / 2);
  const round = box.shape === 'circle' || box.shape === 'bullseye';
  const rad = Math.floor(Math.min(box.w, box.h) / 2);
  if (side === 0) return [cx, round ? cy - rad : box.y];
  if (side === 2) return [cx, round ? cy + rad : box.y + box.h];
  if (side === 3) return [round ? cx - rad : box.x, cy];
  return [round ? cx + rad : box.x + box.w, cy];
}

/** Where the line from the centre of `r` towards (tx, ty) leaves the shape, rounded to whole pixels (on the rect border for rect-like shapes). */
export function shapeExit(shape: string, r: Rect, tx: number, ty: number): Pt {
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2;
  const dx = tx - cx;
  const dy = ty - cy;
  const hw = r.w / 2;
  const hh = r.h / 2;
  if (dx === 0 && dy === 0) return [r.x + r.w, cy];
  if (shape === 'diamond' || shape === 'circle' || shape === 'bullseye') {
    const k =
      shape === 'diamond'
        ? 1 / (Math.abs(dx) / hw + Math.abs(dy) / hh)
        : Math.min(hw, hh) / Math.hypot(dx, dy);
    return [Math.round(cx + dx * k), Math.round(cy + dy * k)];
  }
  // rect border: the side the ray meets first, the coordinate along it rounded
  if (hw * Math.abs(dy) < hh * Math.abs(dx)) {
    const x = dx > 0 ? r.x + r.w : r.x;
    return [x, Math.round(cy + (dy * hw) / Math.abs(dx))];
  }
  const y = dy > 0 ? r.y + r.h : r.y;
  return [Math.round(cx + (dx * hh) / Math.abs(dy)), y];
}

// ---------------------------------------------------------------------------------------------------------
// The lattice

/** A binary min-heap of (cost, state) pairs ordered by cost, then state index. */
class Heap {
  private cost: number[] = [];
  private state: number[] = [];
  get size(): number {
    return this.cost.length;
  }
  private less(i: number, j: number): boolean {
    return this.cost[i]! !== this.cost[j]!
      ? this.cost[i]! < this.cost[j]!
      : this.state[i]! < this.state[j]!;
  }
  private swap(i: number, j: number): void {
    [this.cost[i], this.cost[j]] = [this.cost[j]!, this.cost[i]!];
    [this.state[i], this.state[j]] = [this.state[j]!, this.state[i]!];
  }
  push(c: number, s: number): void {
    this.cost.push(c);
    this.state.push(s);
    let i = this.cost.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!this.less(i, p)) break;
      this.swap(i, p);
      i = p;
    }
  }
  pop(): [number, number] {
    const top: [number, number] = [this.cost[0]!, this.state[0]!];
    const lastC = this.cost.pop()!;
    const lastS = this.state.pop()!;
    if (this.cost.length > 0) {
      this.cost[0] = lastC;
      this.state[0] = lastS;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < this.cost.length && this.less(l, m)) m = l;
        if (r < this.cost.length && this.less(r, m)) m = r;
        if (m === i) break;
        this.swap(i, m);
        i = m;
      }
    }
    return top;
  }
}

// ---------------------------------------------------------------------------------------------------------
// Routes as topology: runs along gutter lines. A route is a stub from the port to the first gutter line, runs along gutter
// lines (maximal straight stretches) and a stub into the target port. Where a run lies inside its gutter (its track) and
// where the ports sit on the box sides are decided afterwards (tracks.ts), so the search only sees lanes.

/** Marks of a run end that is a port (the route's first or last point along the lane) instead of a junction index. */
export const START = -1;
export const END = -2;

/** A straight stretch along one gutter line. axis 0 runs along x on the horizontal line `lane`; axis 1 along y on the vertical line. */
export interface Run {
  axis: 0 | 1;
  lane: number;
  a: number;
  b: number;
}
/** A route in lanes: the sides it leaves and enters (0 N, 1 E, 2 S, 3 W) and its runs from the source to the target. */
export interface Topo {
  exit: number;
  enter: number;
  runs: Run[];
}

/** The side of the lane the stub (or the neighbour) lies on, -1 towards smaller coordinates. */
const exitSigma = (side: number): -1 | 1 => (side === 1 || side === 2 ? -1 : 1);
const enterSigma = (side: number): -1 | 1 => (side === 3 || side === 0 ? 1 : -1);

/** A run in numbers: its extent along its lane and the sides its two ends connect to (stubs or perpendicular runs). */
export interface RunDesc {
  axis: 0 | 1;
  lane: number;
  s: number;
  e: number;
  /** Side of the neighbour at the low end and at the high end. */
  lo: -1 | 1;
  hi: -1 | 1;
  /** The low (high) end is the port stub, at coordinate s (e). */
  stubLo: boolean;
  stubHi: boolean;
  /** The runs of the same route that start (end) at the low (high) end of this run; -1 for a port stub. */
  nbLo: number;
  nbHi: number;
}

/** The runs of a route in coordinates: p0 and p1 are the first and the last port. */
export function describeRuns(
  topo: Topo,
  xs: readonly number[],
  ys: readonly number[],
  p0: Pt,
  p1: Pt,
): RunDesc[] {
  const m = topo.runs.length;
  const coord = (r: Run, v: number): number =>
    v === START
      ? p0[r.axis === 1 ? 1 : 0]
      : v === END
        ? p1[r.axis === 1 ? 1 : 0]
        : r.axis === 1
          ? ys[v]!
          : xs[v]!;
  const A = topo.runs.map((r) => coord(r, r.a));
  const B = topo.runs.map((r) => coord(r, r.b));
  const dir = A.map((a, i) => (B[i]! >= a ? 1 : -1));
  return topo.runs.map((r, i): RunDesc => {
    const sa: -1 | 1 = i === 0 ? exitSigma(topo.exit) : dir[i - 1] === 1 ? -1 : 1;
    const sb: -1 | 1 = i === m - 1 ? enterSigma(topo.enter) : dir[i + 1] === 1 ? 1 : -1;
    return dir[i] === 1
      ? {
          axis: r.axis,
          lane: r.lane,
          s: A[i]!,
          e: B[i]!,
          lo: sa,
          hi: sb,
          stubLo: i === 0,
          stubHi: i === m - 1,
          nbLo: i - 1,
          nbHi: i + 1 < m ? i + 1 : -1,
        }
      : {
          axis: r.axis,
          lane: r.lane,
          s: B[i]!,
          e: A[i]!,
          lo: sb,
          hi: sa,
          stubLo: i === m - 1,
          stubHi: i === 0,
          nbLo: i + 1 < m ? i + 1 : -1,
          nbHi: i - 1,
        };
  });
}

/**
 * What the routes placed so far occupy, for the crossing-aware cost (D7): how many earlier runs pass straight through each
 * junction (a new run crossing there crosses them), the runs of every gutter line with the sides their ends connect to (two
 * runs on one line either keep their order or swap, and a swap is a crossing), and the fixed straight segments.
 */
export class Occupancy {
  readonly hPass: Uint16Array;
  readonly vPass: Uint16Array;
  /** Runs over the lattice interval to the east (south) of each junction. */
  readonly hUse: Uint16Array;
  readonly vUse: Uint16Array;
  private lanes = new Map<number, RunDesc[]>();
  private fixedH: { x0: number; x1: number; y: number }[] = [];
  private fixedV: { y0: number; y1: number; x: number }[] = [];
  constructor(
    readonly xs: readonly number[],
    readonly ys: readonly number[],
  ) {
    this.hPass = new Uint16Array(xs.length * ys.length);
    this.vPass = new Uint16Array(xs.length * ys.length);
    this.hUse = new Uint16Array(xs.length * ys.length);
    this.vUse = new Uint16Array(xs.length * ys.length);
  }
  /** A fixed axis-parallel segment (a direct route). */
  addSegment(p: Pt, q: Pt): void {
    if (p[1] === q[1])
      this.fixedH.push({ x0: Math.min(p[0], q[0]), x1: Math.max(p[0], q[0]), y: p[1] });
    else if (p[0] === q[0])
      this.fixedV.push({ y0: Math.min(p[1], q[1]), y1: Math.max(p[1], q[1]), x: p[0] });
  }
  add(descs: readonly RunDesc[]): void {
    const cols = this.xs.length;
    for (const d of descs) {
      const key = d.axis * 1024 + d.lane;
      const list = this.lanes.get(key);
      if (list) list.push(d);
      else this.lanes.set(key, [d]);
      if (d.axis === 0) {
        for (let ix = 0; ix < cols; ix++) {
          if (d.s < this.xs[ix]! && this.xs[ix]! < d.e) this.hPass[d.lane * cols + ix]!++;
          if (ix + 1 < cols && d.s < this.xs[ix + 1]! && this.xs[ix]! < d.e)
            this.hUse[d.lane * cols + ix]!++;
        }
      } else {
        for (let iy = 0; iy < this.ys.length; iy++) {
          if (d.s < this.ys[iy]! && this.ys[iy]! < d.e) this.vPass[iy * cols + d.lane]!++;
          if (iy + 1 < this.ys.length && d.s < this.ys[iy + 1]! && this.ys[iy]! < d.e)
            this.vUse[iy * cols + d.lane]!++;
        }
      }
    }
  }
  /** Crossings a candidate would add beyond the junction passes: swaps on shared lines and direct segments crossed. */
  extra(descs: readonly RunDesc[]): number {
    let n = 0;
    for (const d of descs) {
      const list = this.lanes.get(d.axis * 1024 + d.lane);
      if (list) for (const q of list) if (Math.min(d.e, q.e) > Math.max(d.s, q.s)) n += swap(d, q);
      if (d.axis === 1) {
        const x = this.xs[d.lane]!;
        for (const f of this.fixedH) if (f.x0 < x && x < f.x1 && d.s < f.y && f.y < d.e) n++;
      } else {
        const y = this.ys[d.lane]!;
        for (const f of this.fixedV) if (f.y0 < y && y < f.y1 && d.s < f.x && f.x < d.e) n++;
      }
    }
    return n;
  }
}

const inside = (v: number, r: RunDesc): boolean => r.s < v && v < r.e;
/**
 * The crossings two runs of one gutter line have for each order of their tracks: [r below q, q below r]. A neighbour of a run
 * (a stub, or the perpendicular run at its corner) lies on one side of it and crosses the other run's track when that track is
 * on the same side and the other run spans the corner.
 */
export function swapCosts(r: RunDesc, q: RunDesc): [number, number] {
  const lowerR =
    (r.hi === 1 && inside(r.e, q) ? 1 : 0) +
    (r.lo === 1 && inside(r.s, q) ? 1 : 0) +
    (q.lo === -1 && inside(q.s, r) ? 1 : 0) +
    (q.hi === -1 && inside(q.e, r) ? 1 : 0);
  const lowerQ =
    (q.hi === 1 && inside(q.e, r) ? 1 : 0) +
    (q.lo === 1 && inside(q.s, r) ? 1 : 0) +
    (r.lo === -1 && inside(r.s, q) ? 1 : 0) +
    (r.hi === -1 && inside(r.e, q) ? 1 : 0);
  return [lowerR, lowerQ];
}
const swap = (r: RunDesc, q: RunDesc): number => Math.min(...swapCosts(r, q));

// ---------------------------------------------------------------------------------------------------------
// The lattice

/** A way onto the lattice from a box side: the gutter point in front of the side and the junctions next to it. */
interface Attach {
  side: number;
  port: Pt;
  gutter: Pt;
  /** Length of the stub from the port to the gutter line. */
  stub: number;
  horizontal: boolean;
  nodes: { j: number; dir: number; dist: number }[];
  /** The index of the lattice interval (between two junctions) the point lies in, for the direct case. */
  interval: number;
  lane: number;
}

/** The numbers a search needs about the ports of one candidate: the first and last port for each side, with the order tie-breaks. */
export interface SearchPorts {
  from: (side: number) => Pt;
  to: (side: number) => Pt;
}

export interface SearchResult {
  topo: Topo | undefined;
  /** States taken off the queue, over all searches of this edge. */
  visits: number;
  /** The visits spent when the first side choice had produced a route. */
  firstAt?: number;
}

const WRONG_TURN = 5000;
const CROSS = 1000;
/** Cost per run passing a junction where a new route turns: a corner there crosses the runs whose order cannot be arranged. */
const TURN = 600;
/** Cost per earlier run over a lattice interval (capped): crowded lines are avoided before tracks have to be spread. */
const SHARE = 60;
const SHARE_CAP = 30;
export const MAX_RUNS = 5;

export class Lattice {
  readonly grid: RouteGrid;
  readonly cols: number;
  readonly rows: number;
  private blockedH: Uint8Array;
  private blockedV: Uint8Array;

  constructor(grid: RouteGrid) {
    this.grid = grid;
    this.cols = grid.xs.length;
    this.rows = grid.ys.length;
    this.blockedH = new Uint8Array(this.cols * this.rows);
    this.blockedV = new Uint8Array(this.cols * this.rows);
    const inBox = (mx: number, my: number): boolean => {
      for (const b of grid.boxes)
        if (mx > b.x && mx < b.x + b.w && my > b.y && my < b.y + b.h) return true;
      return false;
    };
    for (let iy = 0; iy < this.rows; iy++)
      for (let ix = 0; ix < this.cols; ix++) {
        if (ix + 1 < this.cols && inBox((grid.xs[ix]! + grid.xs[ix + 1]!) / 2, grid.ys[iy]!))
          this.blockedH[iy * this.cols + ix] = 1;
        if (iy + 1 < this.rows && inBox(grid.xs[ix]!, (grid.ys[iy]! + grid.ys[iy + 1]!) / 2))
          this.blockedV[iy * this.cols + ix] = 1;
      }
  }

  private junction(ix: number, iy: number): number {
    return iy * this.cols + ix;
  }
  private point(j: number): Pt {
    return [this.grid.xs[j % this.cols]!, this.grid.ys[Math.floor(j / this.cols)]!];
  }
  /** Whether the lattice edge leaving junction j in direction d exists and is free. */
  private free(j: number, d: number): boolean {
    const ix = j % this.cols;
    const iy = Math.floor(j / this.cols);
    if (d === 1) return ix + 1 < this.cols && this.blockedH[j] === 0;
    if (d === 3) return ix > 0 && this.blockedH[j - 1] === 0;
    if (d === 2) return iy + 1 < this.rows && this.blockedV[j] === 0;
    return iy > 0 && this.blockedV[j - this.cols] === 0;
  }

  private attach(box: RouteBox, side: number): Attach {
    const { xs, ys } = this.grid;
    const cx = box.x + Math.floor(box.w / 2);
    const cy = box.y + Math.floor(box.h / 2);
    const horizontal = side === 0 || side === 2;
    const port = portAt(box, side);
    let gutter: Pt;
    let lane: number;
    if (side === 0) {
      lane = box.r0;
      gutter = [cx, ys[lane]!];
    } else if (side === 2) {
      lane = box.r1 + 1;
      gutter = [cx, ys[lane]!];
    } else if (side === 3) {
      lane = box.c0;
      gutter = [xs[lane]!, cy];
    } else {
      lane = box.c1 + 1;
      gutter = [xs[lane]!, cy];
    }
    const stub = Math.abs(port[0] - gutter[0]) + Math.abs(port[1] - gutter[1]);
    const along = horizontal ? gutter[0] : gutter[1];
    const levels = horizontal ? xs : ys;
    // the interval of the line the gutter point lies in: levels[k] <= along < levels[k + 1]
    let k = 0;
    while (k + 1 < levels.length - 1 && levels[k + 1]! <= along) k++;
    const out: Attach = { side, port, gutter, stub, horizontal, nodes: [], interval: k, lane };
    const mk = (kk: number): number =>
      horizontal ? this.junction(kk, lane) : this.junction(lane, kk);
    if (levels[k] === along) {
      out.nodes.push({ j: mk(k), dir: horizontal ? 3 : 0, dist: 0 });
      out.nodes.push({ j: mk(k), dir: horizontal ? 1 : 2, dist: 0 });
      return out;
    }
    const edgeBlocked = horizontal
      ? this.blockedH[lane * this.cols + k] === 1
      : this.blockedV[k * this.cols + lane] === 1;
    if (edgeBlocked) return out;
    out.nodes.push({ j: mk(k), dir: horizontal ? 3 : 0, dist: along - levels[k]! });
    out.nodes.push({ j: mk(k + 1), dir: horizontal ? 1 : 2, dist: levels[k + 1]! - along });
    return out;
  }

  /** Cost of turning at junction j: a bend, and the runs passing there that the new corner may cross. */
  private turn(occ: Occupancy, j: number): number {
    return BEND + TURN * (occ.hPass[j]! + occ.vPass[j]!);
  }

  /** Cost of passing straight through junction j in direction d: the earlier runs that cross there. */
  private pass(occ: Occupancy, j: number, d: number): number {
    return CROSS * (d === 1 || d === 3 ? occ.vPass[j]! : occ.hPass[j]!);
  }

  /**
   * The best auto route between two boxes: one shortest search per exit side over all enter sides, then the cheapest (D19).
   * `budget` is what is left of the visits of the layout; `tick` is called once per state taken off a queue.
   */
  route(
    from: RouteBox,
    to: RouteBox,
    exit: Side | undefined,
    enter: Side | undefined,
    occ: Occupancy,
    ports: SearchPorts,
    budget: number,
    tick: () => void,
  ): SearchResult {
    const first = this.search(from, to, exit, enter, occ, ports, budget, false, tick);
    if (first.topo === undefined || first.topo.runs.length <= MAX_RUNS) return first;
    // R8: too many runs; look again with the number of runs in the state, and keep the first answer if that runs out (D23)
    const again = this.search(from, to, exit, enter, occ, ports, budget - first.visits, true, tick);
    return {
      ...first,
      topo: again.topo ?? first.topo,
      visits: first.visits + again.visits,
    };
  }

  private search(
    from: RouteBox,
    to: RouteBox,
    exit: Side | undefined,
    enter: Side | undefined,
    occ: Occupancy,
    ports: SearchPorts,
    budget: number,
    limited: boolean,
    tick: () => void,
  ): SearchResult {
    const L = limited ? MAX_RUNS : 1;
    const exitSides = exit ? [OUT[exit]] : [0, 1, 2, 3];
    const enterSides = enter ? [OUT[enter]] : [0, 1, 2, 3];
    const enters = enterSides.map((s) => this.attach(to, s));
    const N = this.cols * this.rows;
    let visits = 0;
    let firstAt: number | undefined;
    let best: { key: number[]; topo: Topo } | undefined;
    const inDir = (t: Attach): number => (t.side + 2) & 3;
    for (const xs of exitSides) {
      if (visits >= budget) break;
      const a = this.attach(from, xs);
      if (a.nodes.length === 0) continue;
      const dist = new Float64Array(N * 4 * L).fill(Infinity);
      const prev = new Int32Array(N * 4 * L).fill(-1);
      const heap = new Heap();
      const relax = (s: number, c: number, p: number): void => {
        if (c < dist[s]!) {
          dist[s] = c;
          prev[s] = p;
          heap.push(c, s);
        }
      };
      for (const n of a.nodes) relax((n.j * 4 + n.dir) * L, a.stub + n.dist + BEND, -1);
      let here = 0;
      let stopped = false;
      while (heap.size > 0) {
        const [c, s] = heap.pop();
        if (c > dist[s]!) continue;
        if (visits >= budget || here >= SEARCH_VISITS) {
          stopped = true;
          break;
        }
        visits++;
        here++;
        tick();
        const layer = s % L;
        const base = (s - layer) / L;
        const j = base >> 2;
        const d = base & 3;
        const [px, py] = this.point(j);
        for (let nd = 0; nd < 4; nd++) {
          if (nd === ((d + 2) & 3) || !this.free(j, nd)) continue;
          const nj = this.junction((j % this.cols) + DX[nd]!, Math.floor(j / this.cols) + DY[nd]!);
          const [qx, qy] = this.point(nj);
          const len = Math.abs(qx - px) + Math.abs(qy - py);
          const use =
            nd === 1
              ? occ.hUse[j]!
              : nd === 3
                ? occ.hUse[nj]!
                : nd === 2
                  ? occ.vUse[j]!
                  : occ.vUse[nj]!;
          if (nd !== d && layer + 1 >= L && limited) continue;
          relax(
            (nj * 4 + nd) * L + (nd !== d && limited ? layer + 1 : layer),
            c +
              len +
              (nd === d ? this.pass(occ, j, d) : this.turn(occ, j)) +
              SHARE * Math.min(use, SHARE_CAP),
            s,
          );
        }
      }
      // a search that ran out gives nothing; the routes of earlier side choices stand (D23)
      if (stopped) continue;
      enters.forEach((t, ti) => {
        // the direct case: both gutter points lie on one free lattice edge
        const direct =
          a.horizontal === t.horizontal &&
          a.lane === t.lane &&
          a.interval === t.interval &&
          a.nodes[0]!.dist > 0 &&
          t.nodes[0]!.dist > 0;
        const cands: { cost: number; path: number[]; node: number }[] = [];
        if (direct) {
          const same = a.gutter[0] === t.gutter[0] && a.gutter[1] === t.gutter[1];
          const gap = Math.abs(a.gutter[0] - t.gutter[0]) + Math.abs(a.gutter[1] - t.gutter[1]);
          const bends = same ? (a.side === inDir(t) ? 0 : 1) : 2;
          cands.push({ cost: a.stub + gap + t.stub + bends * BEND, path: [], node: -1 });
        }
        for (let ni = 0; ni < t.nodes.length; ni++) {
          const n = t.nodes[ni]!;
          for (let d = 0; d < 4; d++) {
            const e = (n.dir + 2) & 3; // travelling from the junction to the gutter point
            if (e === ((d + 2) & 3)) continue; // a U-turn
            const tail =
              n.dist + t.stub + (d === e ? this.pass(occ, n.j, d) : this.turn(occ, n.j)) + BEND;
            for (let layer = 0; layer < L; layer++) {
              if (limited && layer + 1 + (d === e ? 0 : 1) > MAX_RUNS) continue;
              const s = (n.j * 4 + d) * L + layer;
              if (dist[s] === Infinity) continue;
              const path: number[] = [];
              for (let k = s; k >= 0; k = prev[k]!) path.push(Math.floor(k / L));
              path.reverse();
              cands.push({ cost: dist[s]! + tail, path, node: ni });
            }
          }
        }
        for (const cd of cands) {
          const topo = this.build(a, t, cd.path, cd.node);
          const descs = describeRuns(
            topo,
            this.grid.xs,
            this.grid.ys,
            ports.from(a.side),
            ports.to(t.side),
          );
          const total =
            cd.cost +
            CROSS * occ.extra(descs) +
            (topo.runs.length > MAX_RUNS ? WRONG_TURN * (topo.runs.length - MAX_RUNS) : 0);
          const key = [
            total,
            ti,
            xs,
            cd.node,
            cd.path.length > 0 ? cd.path[cd.path.length - 1]! : -1,
          ];
          if (best !== undefined) {
            let better = false;
            for (let i = 0; i < key.length; i++) {
              if (key[i]! !== best.key[i]!) {
                better = key[i]! < best.key[i]!;
                break;
              }
            }
            if (!better) continue;
          }
          best = { key, topo };
        }
      });
      if (best !== undefined) firstAt ??= visits;
    }
    return { topo: best?.topo, visits, ...(firstAt === undefined ? {} : { firstAt }) };
  }

  /** The runs of a path of lattice states (the junctions and the direction each was reached in) between two attach points. */
  private build(a: Attach, t: Attach, states: number[], node: number): Topo {
    if (states.length === 0)
      return {
        exit: a.side,
        enter: t.side,
        runs: [{ axis: a.horizontal ? 0 : 1, lane: a.lane, a: START, b: END }],
      };
    // pieces between neighbours: [direction, from junction or START, to junction or END]
    const pieces: [number, number, number][] = [];
    pieces.push([states[0]! & 3, START, states[0]! >> 2]);
    for (let i = 1; i < states.length; i++)
      pieces.push([states[i]! & 3, states[i - 1]! >> 2, states[i]! >> 2]);
    pieces.push([(t.nodes[node]!.dir + 2) & 3, states[states.length - 1]! >> 2, END]);
    const raw: { d: number; from: number; to: number; ref: number }[] = [];
    for (const [d, from, to] of pieces) {
      const ref = to !== END ? to : from;
      const last = raw[raw.length - 1];
      if (last !== undefined && last.d === d) last.to = to;
      else raw.push({ d, from, to, ref });
    }
    const along = (axis: 0 | 1, j: number): number =>
      j < 0 ? j : axis === 0 ? j % this.cols : Math.floor(j / this.cols);
    const runs = raw.map((r): Run => {
      const axis: 0 | 1 = r.d === 1 || r.d === 3 ? 0 : 1;
      const lane = axis === 0 ? Math.floor(r.ref / this.cols) : r.ref % this.cols;
      return { axis, lane, a: along(axis, r.from), b: along(axis, r.to) };
    });
    return { exit: a.side, enter: t.side, runs };
  }
}

/** Drop repeated points and the middle point of three collinear (axis-parallel) points. */
export function simplify(points: readonly Pt[]): Pt[] {
  const out: Pt[] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (last !== undefined && last[0] === p[0] && last[1] === p[1]) continue;
    out.push([p[0], p[1]]);
  }
  const res: Pt[] = [];
  for (const p of out) {
    while (res.length >= 2) {
      const a = res[res.length - 2]!;
      const b = res[res.length - 1]!;
      // a route out and straight back (two ports at one point) keeps its turn: it must not collapse to a point
      if (a[0] === p[0] && a[1] === p[1]) break;
      if ((a[0] === b[0] && b[0] === p[0]) || (a[1] === b[1] && b[1] === p[1])) res.pop();
      else break;
    }
    res.push(p);
  }
  return res;
}

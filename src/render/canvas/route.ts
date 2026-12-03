// Arrow routing of the canvas kind (spec sections 3 and 8). Auto routes run on the gutter lattice: the junctions are the
// crossings of the gutter centre lines (at most 25 x 25), a lattice edge is free when no box interior holds its middle, and
// every edge is one shortest-path search with integer costs and fixed tie-breaks (cost, then state index, then direction
// order N E S W), so an auto route never meets a box interior and the same spec gives the same routes. One track per
// gutter in this version (parallel routes may share a gutter line). Pure integer geometry; no time, no randomness.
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
const properCross = (a: Pt, b: Pt, c: Pt, d: Pt): boolean => {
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
export function countCrossings(lines: readonly (readonly Pt[])[]): number {
  const bounds = lines.map(boundsOf);
  let count = 0;
  for (let i = 0; i < lines.length; i++)
    for (let j = i + 1; j < lines.length; j++) {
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

/** A way onto the lattice from a box side: the port, the point on the gutter line and the junctions next to it. */
interface Attach {
  side: number;
  port: Pt;
  gutter: Pt;
  /** Length of the stub from the port to the gutter line. */
  stub: number;
  /** Direction of the stub when leaving the box (N E S W as 0..3). */
  out: number;
  horizontal: boolean;
  /** Junction the gutter point is, or the (up to two) junctions it can reach along its line. */
  atJunction: number | undefined;
  nodes: { j: number; dir: number; dist: number }[];
  /** The index of the lattice interval (between two junctions) the point lies in, for the direct case. */
  interval: number;
  lane: number;
}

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
    const inside = (mx: number, my: number): boolean => {
      for (const b of grid.boxes)
        if (mx > b.x && mx < b.x + b.w && my > b.y && my < b.y + b.h) return true;
      return false;
    };
    for (let iy = 0; iy < this.rows; iy++)
      for (let ix = 0; ix < this.cols; ix++) {
        if (ix + 1 < this.cols && inside((grid.xs[ix]! + grid.xs[ix + 1]!) / 2, grid.ys[iy]!))
          this.blockedH[iy * this.cols + ix] = 1;
        if (iy + 1 < this.rows && inside(grid.xs[ix]!, (grid.ys[iy]! + grid.ys[iy + 1]!) / 2))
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
    const out: Attach = {
      side,
      port,
      gutter,
      stub,
      out: side,
      horizontal,
      atJunction: undefined,
      nodes: [],
      interval: k,
      lane,
    };
    const mk = (kk: number): number =>
      horizontal ? this.junction(kk, lane) : this.junction(lane, kk);
    if (levels[k] === along) {
      out.atJunction = mk(k);
      return out;
    }
    if (levels[k + 1] === along) {
      out.atJunction = mk(k + 1);
      return out;
    }
    // the lattice edge between the two junctions must be free
    const edgeBlocked = horizontal
      ? this.blockedH[lane * this.cols + k] === 1
      : this.blockedV[k * this.cols + lane] === 1;
    if (edgeBlocked) return out;
    const lo = mk(k);
    const hi = mk(k + 1);
    out.nodes.push({
      j: lo,
      dir: horizontal ? 3 : 0,
      dist: along - levels[k]!,
    });
    out.nodes.push({
      j: hi,
      dir: horizontal ? 1 : 2,
      dist: levels[k + 1]! - along,
    });
    return out;
  }

  /** The best auto route between two boxes, or undefined when the lattice offers none. */
  route(from: RouteBox, to: RouteBox, exit?: Side, enter?: Side): Pt[] | undefined {
    const exits = (exit ? [OUT[exit]] : [0, 1, 2, 3]).map((s) => this.attach(from, s));
    const enters = (enter ? [OUT[enter]] : [0, 1, 2, 3]).map((s) => this.attach(to, s));
    const N = this.cols * this.rows;
    const dist = new Float64Array(N * 4).fill(Infinity);
    const prev = new Int32Array(N * 4).fill(-1);
    const src = new Int32Array(N * 4).fill(-1);
    const heap = new Heap();
    const relax = (s: number, c: number, p: number, a: number): void => {
      if (c < dist[s]!) {
        dist[s] = c;
        prev[s] = p;
        src[s] = a;
        heap.push(c, s);
      }
    };
    exits.forEach((a, ai) => {
      if (a.atJunction !== undefined) relax(a.atJunction * 4 + a.out, a.stub, -1, ai);
      else for (const n of a.nodes) relax(n.j * 4 + n.dir, a.stub + n.dist + BEND, -1, ai);
    });
    while (heap.size > 0) {
      const [c, s] = heap.pop();
      if (c > dist[s]!) continue;
      const j = s >> 2;
      const d = s & 3;
      const [px, py] = this.point(j);
      for (let nd = 0; nd < 4; nd++) {
        if (nd === ((d + 2) & 3) || !this.free(j, nd)) continue;
        const nj = this.junction((j % this.cols) + DX[nd]!, Math.floor(j / this.cols) + DY[nd]!);
        const [qx, qy] = this.point(nj);
        const len = Math.abs(qx - px) + Math.abs(qy - py);
        relax(nj * 4 + nd, c + len + (nd === d ? 0 : BEND), s, src[s]!);
      }
    }
    // candidates: [cost, enter index, kind (0 direct, 1 lattice), exit index, junction, direction]
    let best: number[] | undefined;
    let bestPath: Pt[] | undefined;
    const consider = (key: number[], path: () => Pt[]): void => {
      if (best !== undefined) {
        let better = false;
        for (let i = 0; i < key.length; i++) {
          if (key[i]! !== best[i]!) {
            better = key[i]! < best[i]!;
            break;
          }
        }
        if (!better) return;
      }
      best = key;
      bestPath = path();
    };
    const inDir = (t: Attach): number => (t.out + 2) & 3;
    enters.forEach((t, ti) => {
      // the direct case: both gutter points lie on one free lattice edge
      exits.forEach((a, ai) => {
        if (
          a.atJunction !== undefined ||
          t.atJunction !== undefined ||
          a.nodes.length === 0 ||
          t.nodes.length === 0 ||
          a.horizontal !== t.horizontal ||
          a.lane !== t.lane ||
          a.interval !== t.interval
        )
          return;
        const same = a.gutter[0] === t.gutter[0] && a.gutter[1] === t.gutter[1];
        const gap = Math.abs(a.gutter[0] - t.gutter[0]) + Math.abs(a.gutter[1] - t.gutter[1]);
        const bends = same ? (a.out === inDir(t) ? 0 : 1) : 2;
        consider([a.stub + gap + t.stub + bends * BEND, ti, 0, ai, 0, 0], () => [
          a.port,
          a.gutter,
          t.gutter,
          t.port,
        ]);
      });
      const tail = (j: number, d: number): void => {
        const s = j * 4 + d;
        if (dist[s] === Infinity) return;
        const base = dist[s]!;
        const a = src[s]!;
        const build = (via: Pt[]): Pt[] => {
          const states: number[] = [];
          for (let k = s; k >= 0; k = prev[k]!) states.push(k);
          states.reverse();
          const ex = exits[a]!;
          const pts: Pt[] = [ex.port, ex.gutter];
          for (const st of states) pts.push(this.point(st >> 2));
          return [...pts, ...via, t.port];
        };
        if (t.atJunction !== undefined) {
          if (t.atJunction !== j) return;
          consider([base + t.stub + (d === inDir(t) ? 0 : BEND), ti, 1, a, j, d], () =>
            build([t.gutter]),
          );
          return;
        }
        for (const n of t.nodes) {
          if (n.j !== j) continue;
          const e = (n.dir + 2) & 3; // travelling from the junction to the gutter point
          const bends = (d === e ? 0 : 1) + 1;
          consider([base + n.dist + t.stub + bends * BEND, ti, 1, a, j, d], () =>
            build([t.gutter]),
          );
        }
      };
      if (t.atJunction !== undefined) for (let d = 0; d < 4; d++) tail(t.atJunction, d);
      else for (const n of t.nodes) for (let d = 0; d < 4; d++) tail(n.j, d);
    });
    return bestPath === undefined ? undefined : simplify(bestPath);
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
      if ((a[0] === b[0] && b[0] === p[0]) || (a[1] === b[1] && b[1] === p[1])) res.pop();
      else break;
    }
    res.push(p);
  }
  return res;
}

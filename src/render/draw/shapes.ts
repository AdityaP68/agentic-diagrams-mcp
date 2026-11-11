// Node shape geometry for the draw mode (contract: docs/knowledge/spec/shapes-and-ends.md, "Shape geometry"). Pure and
// worker-safe: numbers in, numbers and SVG path data out; no text, no I/O. Everything is derived from one description of
// the outline per shape (a list of path operations), so the path data, the point test and the line clipping cannot
// drift apart. The `switch` over the Shape vocabulary is the point of this file (fork scan: test/styles/no-style-fork).
import { SHAPE_NAMES, type ShapeName as Shape } from '../../ir/draw.ts';
import { n } from '../svg.ts';
import { MIN_NODE_W, NODE_PAD_X, NODE_PAD_Y } from '../theme.ts';
import type { Tokens } from '../styles/spec.ts';

/** The shape vocabulary, in spec order. */
export const SHAPES: readonly Shape[] = SHAPE_NAMES;
const KNOWN: ReadonlySet<string> = new Set<string>(SHAPE_NAMES);

/** The tokens the geometry reads. */
export type ShapeTokens = Pick<Tokens, 'layout' | 'radius' | 'stroke'>;
export interface Size {
  w: number;
  h: number;
}
export interface Rect extends Size {
  x: number;
  y: number;
}
export interface Pt {
  x: number;
  y: number;
}
export interface ShapeBox extends Size {
  /** The room for the text, relative to the box's top-left corner (always at least the text size). */
  inner: Rect;
}
/** Optional numbers a caller knows and the signatures of the spec do not carry. */
export interface ShapeOpts {
  /** Corner radius of `rounded` (the style's `radius.node`); absent means square corners. */
  radius?: number;
}

function assertShape(shape: string): asserts shape is Shape {
  if (typeof shape !== 'string' || !KNOWN.has(shape))
    throw new Error(`unknown shape ${JSON.stringify(String(shape).slice(0, 40))}`);
}
const fin = (v: number): number => (Number.isFinite(v) ? Math.max(0, v) : 0);
const snap = (v: number, grid: number): number =>
  grid > 0 ? Math.ceil(v / grid - 1e-9) * grid : Math.ceil(v - 1e-9);
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

const PX = NODE_PAD_X;
const PY = NODE_PAD_Y;
/** Gap of the inner ring of a bullseye, and the slack added where text corners meet a curve. */
const RING_GAP = 4;
const SLACK = 1;

// ---------- size of a shape for a text -------------------------------------------------------------------------------

const rimOf = (w: number): number => clamp(w * 0.1, 5, 12);
const capOf = (h: number): number => clamp(h * 0.2, 5, 12);
const waveOf = (w: number): number => clamp(w * 0.05, 4, 9);
const foldOf = (w: number, h: number): number => clamp(Math.min(w, h) * 0.2, 6, 16);
const hexSlant = (w: number, h: number): number => Math.min(h / 4, w / 4);
/** The head of a person: its diameter follows the box height; PERSON_RADIUS rounds the body. */
const HEAD_MIN = 20;
const HEAD_SHARE = 0.28;
const HEAD_GAP = 2;
const PERSON_RADIUS = 8;
const headOf = (h: number): number => Math.max(HEAD_MIN, h * HEAD_SHARE);

/** The bounding box that holds a text block (`text` = its width and height) in a shape, and where the text goes. */
export function shapeBox(shape: Shape, text: Size, k: ShapeTokens): ShapeBox {
  assertShape(shape);
  const tw = fin(text.w);
  const th = fin(text.h);
  const g = k.layout.grid;
  const minH = k.layout.minNodeHeight;
  const centred = (w: number, h: number, x0: number, y0: number, x1: number, y1: number) => ({
    w,
    h,
    inner: { x: x0 + (x1 - x0 - tw) / 2, y: y0 + (y1 - y0 - th) / 2, w: tw, h: th },
  });
  switch (shape) {
    case 'box':
    case 'rounded': {
      const w = snap(Math.max(MIN_NODE_W, tw + 2 * PX), g);
      const h = snap(Math.max(minH, th + 2 * PY), g);
      return centred(w, h, 0, 0, w, h);
    }
    case 'pill': {
      const h = snap(Math.max(minH, th + 2 * PY), g);
      const r = h / 2;
      // the text corners must stay inside the half-circle caps: measured at the smallest vertical margin
      const cap = r - Math.sqrt(Math.max(0, 2 * r * PY - PY * PY)) + SLACK;
      const mx = Math.max(PX + k.layout.pillPad, cap);
      const w = snap(Math.max(MIN_NODE_W, tw + 2 * mx), g);
      return centred(w, h, 0, 0, w, h);
    }
    case 'circle':
    case 'circle-thick':
    case 'bullseye': {
      const extra =
        shape === 'bullseye' ? 2 * RING_GAP : shape === 'circle-thick' ? 2 * k.stroke.node : 0;
      const d = snap(Math.max(minH, Math.hypot(tw, th) + 2 * PY + extra), g);
      return centred(d, d, 0, 0, d, d);
    }
    case 'diamond': {
      // a rectangle tw x th fits a diamond W x H when tw / W + th / H <= 1
      const w = snap(Math.max(MIN_NODE_W, 2 * tw + 4 * PX), g);
      const h = snap(Math.max(minH, 2 * th + 4 * PY), g);
      return centred(w, h, 0, 0, w, h);
    }
    case 'hexagon': {
      const h = snap(Math.max(minH, th + 2 * PY), g);
      const mx = Math.max(PX, h / 4 - PY / 2 + SLACK + 3);
      const w = snap(Math.max(MIN_NODE_W, tw + 2 * mx), g);
      return centred(w, h, 0, 0, w, h);
    }
    case 'cylinder': {
      const w = snap(Math.max(MIN_NODE_W, tw + 2 * PX), g);
      const ry = rimOf(w);
      const h = snap(Math.max(minH, th + 3 * ry + 2 * PY), g);
      // below the top rim, above the lowest point of the bottom curve
      return centred(w, h, 0, 2 * ry + PY, w, h - ry - PY);
    }
    case 'queue': {
      const h = snap(Math.max(minH, th + 2 * PY), g);
      const rx = capOf(h);
      const w = snap(Math.max(MIN_NODE_W, tw + 3 * rx + 2 * PX), g);
      // between the left cap and the rim of the right cap (which reaches 2 * rx from the right side)
      return centred(w, h, rx + PX, 0, w - 2 * rx - PX, h);
    }
    case 'document': {
      const w = snap(Math.max(MIN_NODE_W, tw + 2 * PX), g);
      const a = waveOf(w);
      const h = snap(Math.max(minH, th + PY + 2 * a + 2 + PY), g);
      return centred(w, h, 0, PY, w, h - 2 * a - 2);
    }
    case 'note': {
      const w = snap(Math.max(MIN_NODE_W, tw + 2 * PX), g);
      const h = snap(Math.max(minH, th + 2 * PY), g);
      return centred(w, h, 0, 0, w, h);
    }
    case 'person': {
      const bodyH0 = Math.max(minH, th + 2 * PY);
      // the head grows with the box: d = max(20, 0.28 h), room above the body = d + gap
      const h1 = bodyH0 + HEAD_MIN + HEAD_GAP;
      const h = snap(HEAD_MIN >= HEAD_SHARE * h1 ? h1 : (bodyH0 + HEAD_GAP) / (1 - HEAD_SHARE), g);
      const above = headOf(h) + HEAD_GAP;
      const w = snap(Math.max(MIN_NODE_W, tw + 2 * PX, headOf(h)), g);
      return centred(w, h, 0, above, w, h);
    }
  }
}

// ---------- outlines ---------------------------------------------------------------------------------------------------

type Op =
  | readonly ['M', number, number]
  | readonly ['L', number, number]
  | readonly ['A', number, number, 0 | 1, 0 | 1, number, number]
  | readonly ['C', number, number, number, number, number, number]
  | readonly ['Q', number, number, number, number]
  | readonly ['Z'];

const roundedOps = (w: number, h: number, r0: number): Op[] => {
  const r = Math.min(Math.max(0, r0), w / 2, h / 2);
  if (r < 0.01) return [['M', 0, 0], ['L', w, 0], ['L', w, h], ['L', 0, h], ['Z']];
  return [
    ['M', r, 0],
    ['L', w - r, 0],
    ['A', r, r, 0, 1, w, r],
    ['L', w, h - r],
    ['A', r, r, 0, 1, w - r, h],
    ['L', r, h],
    ['A', r, r, 0, 1, 0, h - r],
    ['L', 0, r],
    ['A', r, r, 0, 1, r, 0],
    ['Z'],
  ];
};
const circleOps = (cx: number, cy: number, r: number): Op[] => [
  ['M', cx - r, cy],
  ['A', r, r, 1, 1, cx + r, cy],
  ['A', r, r, 1, 1, cx - r, cy],
  ['Z'],
];

/** The outline as operations in the box's own coordinates (origin at its top-left). */
function outlineOps(shape: Shape, w: number, h: number, radius: number): Op[] {
  switch (shape) {
    case 'box':
      return roundedOps(w, h, 0);
    case 'rounded':
      return roundedOps(w, h, radius);
    case 'pill':
      return roundedOps(w, h, h / 2);
    case 'circle':
    case 'circle-thick':
    case 'bullseye':
      return circleOps(w / 2, h / 2, Math.min(w, h) / 2);
    case 'diamond':
      return [['M', w / 2, 0], ['L', w, h / 2], ['L', w / 2, h], ['L', 0, h / 2], ['Z']];
    case 'hexagon': {
      const s = hexSlant(w, h);
      return [
        ['M', s, 0],
        ['L', w - s, 0],
        ['L', w, h / 2],
        ['L', w - s, h],
        ['L', s, h],
        ['L', 0, h / 2],
        ['Z'],
      ];
    }
    case 'cylinder': {
      const ry = Math.min(rimOf(w), h / 2);
      return [
        ['M', 0, ry],
        ['A', w / 2, ry, 0, 1, w, ry],
        ['L', w, h - ry],
        ['A', w / 2, ry, 0, 1, 0, h - ry],
        ['Z'],
      ];
    }
    case 'queue': {
      const rx = Math.min(capOf(h), w / 2);
      return [
        ['M', rx, 0],
        ['L', w - rx, 0],
        ['A', rx, h / 2, 0, 1, w - rx, h],
        ['L', rx, h],
        ['A', rx, h / 2, 0, 1, rx, 0],
        ['Z'],
      ];
    }
    case 'document': {
      const a = Math.min(waveOf(w), h / 4);
      return [
        ['M', 0, 0],
        ['L', w, 0],
        ['L', w, h - a],
        ['Q', 0.75 * w, h - 3 * a, w / 2, h - a],
        ['Q', 0.25 * w, h + a, 0, h - a],
        ['Z'],
      ];
    }
    case 'note': {
      const f = foldOf(w, h);
      return [['M', 0, 0], ['L', w - f, 0], ['L', w, f], ['L', w, h], ['L', 0, h], ['Z']];
    }
    case 'person': {
      const d = headOf(h);
      const above = Math.min(d + HEAD_GAP, h / 2);
      const hr = Math.max(0.5, Math.min(d, w, above - HEAD_GAP) / 2);
      const body = roundedOps(w, h - above, PERSON_RADIUS).map((o): Op => shift(o, above));
      return [...circleOps(w / 2, hr, hr), ...body];
    }
  }
}
const shift = (o: Op, dy: number): Op => {
  switch (o[0]) {
    case 'M':
    case 'L':
      return [o[0], o[1], o[2] + dy];
    case 'A':
      return ['A', o[1], o[2], o[3], o[4], o[5], o[6] + dy];
    case 'C':
      return ['C', o[1], o[2] + dy, o[3], o[4] + dy, o[5], o[6] + dy];
    case 'Q':
      return ['Q', o[1], o[2] + dy, o[3], o[4] + dy];
    case 'Z':
      return o;
  }
};

/** The radius of the inner ring of a bullseye. */
export const ringRadius = (w: number, h: number): number => Math.min(w, h) / 2 - RING_GAP;

/** Inner lines the painter draws inside the outline (rim, ring, fold); empty for the other shapes. */
function detailOps(shape: Shape, w: number, h: number): Op[] {
  switch (shape) {
    case 'bullseye': {
      const r = Math.min(w, h) / 2 - RING_GAP;
      return r > 1 ? circleOps(w / 2, h / 2, r) : [];
    }
    case 'cylinder': {
      const ry = Math.min(rimOf(w), h / 2);
      return [
        ['M', 0, ry],
        ['A', w / 2, ry, 0, 0, w, ry],
      ];
    }
    case 'queue': {
      const rx = Math.min(capOf(h), w / 2);
      return [
        ['M', w - rx, 0],
        ['A', rx, h / 2, 0, 0, w - rx, h],
      ];
    }
    case 'note': {
      const f = foldOf(w, h);
      return [
        ['M', w - f, 0],
        ['L', w - f, f],
        ['L', w, f],
      ];
    }
    case 'box':
    case 'rounded':
    case 'pill':
    case 'circle':
    case 'circle-thick':
    case 'diamond':
    case 'hexagon':
    case 'document':
    case 'person':
      return [];
  }
}

const text = (ops: readonly Op[], ox: number, oy: number): string => {
  const p = (x: number, y: number) => `${n(ox + x)} ${n(oy + y)}`;
  return ops
    .map((o): string => {
      switch (o[0]) {
        case 'M':
        case 'L':
          return `${o[0]}${p(o[1], o[2])}`;
        case 'A':
          return `A${n(o[1])} ${n(o[2])} 0 ${o[3]} ${o[4]} ${p(o[5], o[6])}`;
        case 'C':
          return `C${p(o[1], o[2])} ${p(o[3], o[4])} ${p(o[5], o[6])}`;
        case 'Q':
          return `Q${p(o[1], o[2])} ${p(o[3], o[4])}`;
        case 'Z':
          return 'Z';
      }
    })
    .join('');
};

/** The outline of a shape in a box, as SVG path data (M, L, C, A, Q, Z only). `person` is two closed subpaths. */
export function outlinePath(shape: Shape, box: Rect, k: Pick<Tokens, 'radius'>): string {
  assertShape(shape);
  const w = fin(box.w);
  const h = fin(box.h);
  return text(outlineOps(shape, w, h, k.radius.node), box.x, box.y);
}
/** Lines drawn inside the outline: the rim of a cylinder, the end of a queue, the ring of a bullseye, the fold of a note. */
export function detailPath(shape: Shape, box: Rect): string {
  assertShape(shape);
  return text(detailOps(shape, fin(box.w), fin(box.h)), box.x, box.y);
}

// ---------- flattening, point test, clipping --------------------------------------------------------------------------

const STEPS = 24;

function arcPoints(
  x1: number,
  y1: number,
  rxIn: number,
  ryIn: number,
  large: number,
  sweep: number,
  x2: number,
  y2: number,
): Pt[] {
  let rx = Math.abs(rxIn);
  let ry = Math.abs(ryIn);
  if (rx < 1e-9 || ry < 1e-9 || (x1 === x2 && y1 === y2)) return [{ x: x2, y: y2 }];
  const dx = (x1 - x2) / 2;
  const dy = (y1 - y2) / 2;
  const lam = (dx * dx) / (rx * rx) + (dy * dy) / (ry * ry);
  if (lam > 1) {
    const s = Math.sqrt(lam);
    rx *= s;
    ry *= s;
  }
  const num = rx * rx * ry * ry - rx * rx * dy * dy - ry * ry * dx * dx;
  const den = rx * rx * dy * dy + ry * ry * dx * dx;
  const coef = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, num / den));
  const cxp = (coef * rx * dy) / ry;
  const cyp = (-coef * ry * dx) / rx;
  const cx = cxp + (x1 + x2) / 2;
  const cy = cyp + (y1 + y2) / 2;
  const th1 = Math.atan2((dy - cyp) / ry, (dx - cxp) / rx);
  const th2 = Math.atan2((-dy - cyp) / ry, (-dx - cxp) / rx);
  let d = th2 - th1;
  if (sweep === 0 && d > 0) d -= 2 * Math.PI;
  if (sweep === 1 && d < 0) d += 2 * Math.PI;
  const out: Pt[] = [];
  for (let i = 1; i <= STEPS; i++) {
    const t = th1 + (d * i) / STEPS;
    out.push({ x: cx + rx * Math.cos(t), y: cy + ry * Math.sin(t) });
  }
  return out;
}

/** Closed outlines (and open detail lines) as polylines, in box-local coordinates. */
function flatten(ops: readonly Op[]): Pt[][] {
  const subs: Pt[][] = [];
  let cur: Pt[] = [];
  let x = 0;
  let y = 0;
  let sx = 0;
  let sy = 0;
  for (const o of ops) {
    switch (o[0]) {
      case 'M':
        if (cur.length > 1) subs.push(cur);
        [x, y] = [o[1], o[2]];
        [sx, sy] = [x, y];
        cur = [{ x, y }];
        break;
      case 'L':
        [x, y] = [o[1], o[2]];
        cur.push({ x, y });
        break;
      case 'A':
        cur.push(...arcPoints(x, y, o[1], o[2], o[3], o[4], o[5], o[6]));
        [x, y] = [o[5], o[6]];
        break;
      case 'C':
        for (let i = 1; i <= STEPS; i++) {
          const t = i / STEPS;
          const u = 1 - t;
          cur.push({
            x: u * u * u * x + 3 * u * u * t * o[1] + 3 * u * t * t * o[3] + t * t * t * o[5],
            y: u * u * u * y + 3 * u * u * t * o[2] + 3 * u * t * t * o[4] + t * t * t * o[6],
          });
        }
        [x, y] = [o[5], o[6]];
        break;
      case 'Q':
        for (let i = 1; i <= STEPS; i++) {
          const t = i / STEPS;
          const u = 1 - t;
          cur.push({
            x: u * u * x + 2 * u * t * o[1] + t * t * o[3],
            y: u * u * y + 2 * u * t * o[2] + t * t * o[4],
          });
        }
        [x, y] = [o[3], o[4]];
        break;
      case 'Z':
        if (cur.length) cur.push({ x: sx, y: sy });
        [x, y] = [sx, sy];
        break;
    }
  }
  if (cur.length > 1) subs.push(cur);
  return subs;
}

const polysOf = (shape: Shape, box: Rect, radius: number): Pt[][] =>
  flatten(outlineOps(shape, fin(box.w), fin(box.h), radius)).map((p) =>
    p.map((q) => ({ x: q.x + box.x, y: q.y + box.y })),
  );

function distToSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 === 0 ? 0 : clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / l2, 0, 1);
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}
/** Even-odd test on one closed polyline. */
function within(poly: readonly Pt[], p: Pt): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x)
      hit = !hit;
  }
  return hit;
}

/**
 * Whether a point is in the shape or within `tolerance` pixels of its outline. `rounded` is
 * square unless `opts.radius` says otherwise (the signature of the spec carries no tokens).
 */
export function inside(
  shape: Shape,
  box: Rect,
  point: Pt,
  tolerance = 0.5,
  opts: ShapeOpts = {},
): boolean {
  assertShape(shape);
  if (![point.x, point.y, tolerance].every(Number.isFinite)) return false;
  const tol = Math.max(0, tolerance);
  const polys = polysOf(shape, box, opts.radius ?? 0);
  for (const poly of polys) {
    if (within(poly, point)) return true;
    for (let i = 0; i + 1 < poly.length; i++)
      if (distToSegment(point, poly[i]!, poly[i + 1]!) <= tol) return true;
  }
  return false;
}

/**
 * Where the segment `from` to `to` first meets the outline, walking from `from`; `to` is the box side the route was
 * heading for. A segment that stops short of the outline (a diamond's box side away from its vertex) is continued past
 * `to` up to three times its length. Returns `to` when it never meets the outline or when `from` is already inside.
 */
export function clipEnd(shape: Shape, box: Rect, from: Pt, to: Pt, opts: ShapeOpts = {}): Pt {
  assertShape(shape);
  if (![from.x, from.y, to.x, to.y].every(Number.isFinite)) return { x: to.x, y: to.y };
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (dx === 0 && dy === 0) return { x: to.x, y: to.y };
  const polys = polysOf(shape, box, opts.radius ?? 0);
  for (const poly of polys) if (within(poly, from)) return { x: to.x, y: to.y };
  let best = Infinity;
  for (const poly of polys)
    for (let i = 0; i + 1 < poly.length; i++) {
      const a = poly[i]!;
      const b = poly[i + 1]!;
      const ex = b.x - a.x;
      const ey = b.y - a.y;
      const den = dx * ey - dy * ex;
      const ax = a.x - from.x;
      const ay = a.y - from.y;
      if (Math.abs(den) < 1e-12) {
        // parallel: only a segment lying on the line matters, and then its nearer end
        if (Math.abs(ax * dy - ay * dx) > 1e-9 * Math.hypot(dx, dy)) continue;
        const l2 = dx * dx + dy * dy;
        for (const q of [a, b]) {
          const t = ((q.x - from.x) * dx + (q.y - from.y) * dy) / l2;
          if (t >= 0 && t <= 3 && t < best) best = t;
        }
        continue;
      }
      const t = (ax * ey - ay * ex) / den;
      const u = (ax * dy - ay * dx) / den;
      if (u >= -1e-9 && u <= 1 + 1e-9 && t >= 0 && t <= 3 && t < best) best = t;
    }
  if (best === Infinity) return { x: to.x, y: to.y };
  return { x: from.x + dx * best, y: from.y + dy * best };
}

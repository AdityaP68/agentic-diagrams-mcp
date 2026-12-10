/* eslint-disable @typescript-eslint/no-explicit-any */
// Shared helpers for test/routing-and-labels/ (contract: docs/knowledge/spec/routing-and-labels.md, plan
// docs/plans/routing-and-labels.md). Written from the spec text only: the rules A1-A4 and B1-B5 are checked by code that
// reads only layout numbers (canvas `layoutCanvas`, graph `graphGeometry`) and SVG bytes. New seams (`layout.bands`,
// `graphGeometry`) are reached through variable module paths so the typecheck holds while they do not exist.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect } from 'vitest';
import { GraphSchema } from '../../src/ir/schema.ts';
import {
  crossingsOracle,
  laneLines,
  layoutOfSpec,
  meetsInterior,
  rectPolylineDistance,
} from './canvas.ts';
import { edge, ir, node, repo } from './draw.ts';
import { loadLower, parsed, purchase } from './process.ts';
import { markers, type Marker } from './shapes.ts';

export type Pt = [number, number];
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export { crossingsOracle, edge, ir, node, repo };

// ---------- recorded numbers (spec section 5) ---------------------------------------------------------------------

/** The commit this work was cut from; the golden guard compares against it. */
export const BASE_COMMIT = '6b331ef';
/** `stats.crossings` of today's `transferStates()`, light (measured on 6b331ef: 4). */
export const T_BEFORE = 4;
/** Seam crossings of `member-rows-sheet` and `shape-sheet` on 6b331ef's ELK path, through `graphGeometry` (0 and 0). */
export const MRS_BEFORE = 0;
export const SS_BEFORE = 0;
/** Seam crossings of LEDGER on 6b331ef's ELK path and unchanged router, through `graphGeometry` (spec section 5: 6). */
export const L_BEFORE: number | null = 6;

// ---------- the PURCHASE canvas and the canvas fixtures -----------------------------------------------------------

/** `lowerProcess(PURCHASE).canvas` (flow i is canvas edge i). */
export async function purchaseCanvas(): Promise<any> {
  const lower = await loadLower();
  return lower(await parsed(purchase())).canvas;
}
export async function purchaseLayout(theme: 'light' | 'dark' = 'light') {
  return layoutOfSpec(await purchaseCanvas(), {}, theme);
}

/** The flow indexes of PURCHASE (canvas edge `f<i>`), named by what the parked defect list says about them. */
export const FLOW = {
  /** "no" (ok -> rejected): defect 1, ran above the first band. */
  no: 5,
  /** rework (fix -> review): defect 1, ran above the first band. */
  rework: 6,
  /** "No answer (after 2 days, continues)" (review -> remind): defects 1 and 3. */
  noAnswer: 7,
  /** "Supplier refuses" (order -> failed): defect 1, ran on the bottom border. */
  refuses: 10,
} as const;

// ---------- seam access --------------------------------------------------------------------------------------------

export interface Band {
  row: number;
  x: number;
  y: number;
  w: number;
  h: number;
}
/** `layout.bands` (new seam field); fails with a readable message while it is missing. */
export function bandsOf(layout: any): Band[] {
  expect(
    Array.isArray(layout.bands),
    'layoutCanvas(...).bands is the new seam field { row, x, y, w, h }[] (spec section 2)',
  ).toBe(true);
  return layout.bands;
}
/**
 * The band area (C15): left edge = the right edge of the row header when the bands have one (labelled rows), otherwise
 * the left edge of the bands; right edge = the right edge of the bands; top of the first band to the bottom of the last.
 */
export function bandArea(
  layout: any,
): { x0: number; x1: number; y0: number; y1: number } | undefined {
  const bands = bandsOf(layout);
  if (bands.length === 0) return undefined;
  const headers: Rect[] = layout.furniture?.rowHeaders ?? [];
  return {
    x0:
      headers.length > 0
        ? Math.max(...headers.map((h) => h.x + h.w))
        : Math.min(...bands.map((b) => b.x)),
    x1: Math.max(...bands.map((b) => b.x + b.w)),
    y0: bands[0]!.y,
    y1: bands[bands.length - 1]!.y + bands[bands.length - 1]!.h,
  };
}

// ---------- route geometry ----------------------------------------------------------------------------------------

/** The route without repeated points. */
export const dedupe = (pts: Pt[]): Pt[] =>
  pts.filter((p, i) => i === 0 || p[0] !== pts[i - 1]![0] || p[1] !== pts[i - 1]![1]);
export type Seg = [Pt, Pt];
export const segmentsOf = (pts: Pt[]): Seg[] => {
  const d = dedupe(pts);
  const out: Seg[] = [];
  for (let i = 0; i + 1 < d.length; i++) out.push([d[i]!, d[i + 1]!]);
  return out;
};
/** Distance of a (filled) rect to a route; 0 when they meet. */
export const routeDistance = (r: Rect, pts: Pt[]): number => rectPolylineDistance(r, dedupe(pts));
/** Signed separation of two rects: the larger of the x gap and the y gap (negative when they overlap on both). */
export const rectGap = (a: Rect, b: Rect): number =>
  Math.max(a.x - (b.x + b.w), b.x - (a.x + a.w), a.y - (b.y + b.h), b.y - (a.y + a.h));
/** Canvas `meets`: overlap by more than 1 px in both axes. */
export const rectsMeet = (a: Rect, b: Rect): boolean =>
  Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 1 &&
  Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 1;
/** A route meets a rect when a segment passes through the rect's interior shrunk by 1 px. */
export const routeMeetsRect = (pts: Pt[], r: Rect): boolean => {
  const s = { x: r.x + 1, y: r.y + 1, w: r.w - 2, h: r.h - 2 };
  if (s.w <= 0 || s.h <= 0) return false;
  return segmentsOf(pts).some(([p, q]) => meetsInterior(p, q, s));
};

/** A1: lane keep-out on inner band edges and D5 vertical lane lines (perpendicular crossings are allowed). */
export function innerKeepOutProblems(spec: any, layout: any, only?: Set<number>): string[] {
  const bad: string[] = [];
  const bands = bandsOf(layout);
  const lines = laneLines(spec, layout);
  // C14: with no band the horizontal rule does not apply, the vertical lane lines (labelled columns) still do, over the grid
  const grid = {
    y0: layout.rows[0].y,
    y1: layout.rows[layout.rows.length - 1].y + layout.rows[layout.rows.length - 1].h,
  };
  const area = bandArea(layout) ?? { x0: 0, x1: -1, ...grid };
  const edges: Pt[][] = layout.edges.map((e: any) => e.points);
  edges.forEach((pts, k) => {
    if (only && !only.has(k)) return;
    for (const [p, q] of segmentsOf(pts)) {
      if (p[1] === q[1]) {
        const xo =
          Math.min(Math.max(p[0], q[0]), area.x1) - Math.max(Math.min(p[0], q[0]), area.x0);
        if (xo > 0)
          for (let i = 0; i + 1 < bands.length; i++) {
            const y = bands[i]!.y + bands[i]!.h;
            if (Math.abs(p[1] - y) < 4)
              bad.push(`A1 edge ${k} runs along the band edge y=${y} at y=${p[1]}`);
          }
      } else if (p[0] === q[0]) {
        const yo =
          Math.min(Math.max(p[1], q[1]), area.y1) - Math.max(Math.min(p[1], q[1]), area.y0);
        if (yo > 0)
          for (const x of lines.xs)
            if (Math.abs(p[0] - x) < 4)
              bad.push(`A1 edge ${k} runs along the lane line x=${x} at x=${p[0]}`);
      }
    }
  });
  return bad;
}

/** A2: every point of every auto route (not straight, not a loop) is inside the band area shrunk by 4 px. */
export function outerKeepOutProblems(spec: any, layout: any, only?: Set<number>): string[] {
  const bad: string[] = [];
  const area = bandArea(layout);
  if (!area) return bad;
  // C5(b): containment is asserted only when every row has a band
  if (bandsOf(layout).length !== layout.rows.length) return bad;
  (spec.edges ?? []).forEach((e: any, k: number) => {
    if (e.route === 'straight' || e.from === e.to) return;
    if (only && !only.has(k)) return;
    for (const [x, y] of layout.edges[k].points as Pt[])
      if (x < area.x0 + 4 || x > area.x1 - 4 || y < area.y0 + 4 || y > area.y1 - 4) {
        bad.push(
          `A2 edge ${k} has the point (${x}, ${y}) outside the band area [${area.x0}..${area.x1}] x [${area.y0}..${area.y1}] shrunk by 4`,
        );
        break;
      }
  });
  return bad;
}

/**
 * C5(a): for every drawn band, no horizontal auto-route segment (not straight, not a loop) lies within 4 px of the band's
 * top or bottom edge over an x overlap > 0 with the band, also where the neighbouring row has no band.
 */
export function bandEdgeProblems(spec: any, layout: any): string[] {
  const bad: string[] = [];
  const bands = bandsOf(layout);
  (spec.edges ?? []).forEach((e: any, k: number) => {
    if (e.route === 'straight' || e.from === e.to) return;
    for (const [p, q] of segmentsOf(layout.edges[k].points)) {
      if (p[1] !== q[1]) continue;
      const lo = Math.min(p[0], q[0]);
      const hi = Math.max(p[0], q[0]);
      for (const b of bands) {
        if (Math.min(hi, b.x + b.w) - Math.max(lo, b.x) <= 0) continue;
        for (const y of [b.y, b.y + b.h])
          if (Math.abs(p[1] - y) < 4)
            bad.push(
              `C5 edge ${k} runs at y=${p[1]}, ${Math.abs(p[1] - y)} px from the edge y=${y} of the band of row ${b.row}`,
            );
      }
    }
  });
  return bad;
}

/**
 * C15/C16: no two segments of different edges are collinear and overlapping by more than 1 px, stubs included. The only
 * exception is D1's shared stubs: both are stubs ending at the same one-port side (diamond, circle, bullseye).
 */
export function noOverlapProblems(spec: any, layout: any): string[] {
  const bad: string[] = [];
  const shape = new Map<string, string>(
    (spec.boxes ?? []).map((b: any) => [b.id, b.shape ?? 'rounded']),
  );
  const onePort = (id: string): boolean =>
    ['diamond', 'circle', 'bullseye'].includes(shape.get(id) ?? '');
  const shared = new Set<string>();
  (spec.edges ?? []).forEach((e: any, k: number) => {
    const p: Pt[] = dedupe(layout.edges[k].points);
    if (p.length < 2) return;
    if (onePort(e.from)) shared.add(`${p[0]![0]},${p[0]![1]}`);
    if (onePort(e.to)) shared.add(`${p[p.length - 1]![0]},${p[p.length - 1]![1]}`);
  });
  const segs = layout.edges.map((e: any) => {
    const s = segmentsOf(e.points);
    return s.map((g, i) => ({ g, stub: i === 0 || i === s.length - 1 }));
  });
  const hasEnd = (g: Seg, key: string): boolean =>
    `${g[0][0]},${g[0][1]}` === key || `${g[1][0]},${g[1][1]}` === key;
  for (let i = 0; i < segs.length; i++)
    for (let j = i + 1; j < segs.length; j++)
      for (const a of segs[i]!)
        for (const b of segs[j]!) {
          const h = a.g[0][1] === a.g[1][1] && b.g[0][1] === b.g[1][1] && a.g[0][1] === b.g[0][1];
          const v = a.g[0][0] === a.g[1][0] && b.g[0][0] === b.g[1][0] && a.g[0][0] === b.g[0][0];
          if (!h && !v) continue;
          const ax: 0 | 1 = h ? 0 : 1;
          const lo = Math.max(Math.min(a.g[0][ax], a.g[1][ax]), Math.min(b.g[0][ax], b.g[1][ax]));
          const hi = Math.min(Math.max(a.g[0][ax], a.g[1][ax]), Math.max(b.g[0][ax], b.g[1][ax]));
          if (hi - lo <= 1) continue;
          if (a.stub && b.stub && [...shared].some((key) => hasEnd(a.g, key) && hasEnd(b.g, key)))
            continue;
          bad.push(
            `C16 edges ${i} and ${j} share the line ${h ? 'y' : 'x'}=${h ? a.g[0][1] : a.g[0][0]} over ${hi - lo} px`,
          );
        }
  return bad;
}

/**
 * C20: two segments of different edges on one line (or on lines less than 8 px apart) that do not overlap leave at least
 * 24 px between their nearest ends, stubs included; end to end they read as one flow. D1's shared stubs are exempt as in C16.
 */
export function endToEndProblems(spec: any, layout: any): string[] {
  const bad: string[] = [];
  const shape = new Map<string, string>(
    (spec.boxes ?? []).map((b: any) => [b.id, b.shape ?? 'rounded']),
  );
  const onePort = (id: string): boolean =>
    ['diamond', 'circle', 'bullseye'].includes(shape.get(id) ?? '');
  const shared = new Set<string>();
  (spec.edges ?? []).forEach((e: any, k: number) => {
    const p: Pt[] = dedupe(layout.edges[k].points);
    if (p.length < 2) return;
    if (onePort(e.from)) shared.add(`${p[0]![0]},${p[0]![1]}`);
    if (onePort(e.to)) shared.add(`${p[p.length - 1]![0]},${p[p.length - 1]![1]}`);
  });
  const segs = layout.edges.map((e: any) => {
    const s = segmentsOf(e.points);
    return s.map((g, i) => ({ g, stub: i === 0 || i === s.length - 1 }));
  });
  const hasEnd = (g: Seg, key: string): boolean =>
    `${g[0][0]},${g[0][1]}` === key || `${g[1][0]},${g[1][1]}` === key;
  for (let i = 0; i < segs.length; i++)
    for (let j = i + 1; j < segs.length; j++)
      for (const a of segs[i]!)
        for (const b of segs[j]!) {
          const h = a.g[0][1] === a.g[1][1] && b.g[0][1] === b.g[1][1];
          const v = a.g[0][0] === a.g[1][0] && b.g[0][0] === b.g[1][0];
          if (!h && !v) continue;
          const ax: 0 | 1 = h ? 0 : 1;
          const across = Math.abs(a.g[0][1 - ax] - b.g[0][1 - ax]);
          if (across >= 8) continue;
          const lo = Math.max(Math.min(a.g[0][ax], a.g[1][ax]), Math.min(b.g[0][ax], b.g[1][ax]));
          const hi = Math.min(Math.max(a.g[0][ax], a.g[1][ax]), Math.max(b.g[0][ax], b.g[1][ax]));
          const gap = lo - hi;
          if (gap < -1 || gap >= 24) continue;
          if (a.stub && b.stub && [...shared].some((key) => hasEnd(a.g, key) && hasEnd(b.g, key)))
            continue;
          bad.push(
            `C20 edges ${i} and ${j} end to end on ${h ? 'y' : 'x'}=${a.g[0][1 - ax]}/${b.g[0][1 - ax]}, ${gap} px apart`,
          );
        }
  return bad;
}

/** C20 problems the router could not resolve must be reported: canvas-route-overlap on the later edge of every pair. */
export async function unreportedEndToEnd(spec: any, layout: any): Promise<string[]> {
  const problems = endToEndProblems(spec, layout);
  if (problems.length === 0) return [];
  const { canvasChecks } = (await import(
    /* @vite-ignore */ '../../src/diagrams/canvas-checks.ts'
  )) as any;
  const found = new Set(
    canvasChecks(spec, 'light', layout)
      .filter((f: any) => f.code === 'canvas-route-overlap')
      .map((f: any) => f.path),
  );
  return problems.filter((p) => !found.has(`edges[${/ and (\d+) /.exec(p)![1]}]`));
}

/** A3: side-by-side segments (section 1) of different edges are at least `minGap` apart. Stubs (first and last segment) are exempt. */
export function parallelGapProblems(routes: Pt[][], names: string[], minGap = 8): string[] {
  const bad: string[] = [];
  const inner = routes.map((r) => {
    const s = segmentsOf(r);
    return s.slice(1, -1);
  });
  for (let i = 0; i < routes.length; i++)
    for (let j = i + 1; j < routes.length; j++)
      for (const s of inner[i]!)
        for (const t of inner[j]!) {
          const sh = s[0][1] === s[1][1];
          const th = t[0][1] === t[1][1];
          const sv = s[0][0] === s[1][0];
          const tv = t[0][0] === t[1][0];
          if (!((sh && th) || (sv && tv))) continue;
          const a: 0 | 1 = sh ? 0 : 1;
          const b: 0 | 1 = sh ? 1 : 0;
          const lo = Math.max(Math.min(s[0][a], s[1][a]), Math.min(t[0][a], t[1][a]));
          const hi = Math.min(Math.max(s[0][a], s[1][a]), Math.max(t[0][a], t[1][a]));
          const gap = Math.abs(s[0][b] - t[0][b]);
          if (hi - lo > 12 && gap < minGap)
            bad.push(
              `A3 ${names[i]} and ${names[j]} run ${gap} px apart over ${hi - lo} px (${sh ? 'horizontal' : 'vertical'} at ${s[0][b]} and ${t[0][b]})`,
            );
        }
  return bad;
}

export interface LabelledRoute {
  name: string;
  route: Pt[];
  label?: Rect;
}
/**
 * Section 1, attached label, for every labelled item: distance to its own route <= 12; >= 3 from every other route;
 * strictly nearer its own route than any other; gap >= 4 (on x or on y) from every box rect.
 */
export function attachedProblems(items: LabelledRoute[], boxes: Rect[]): string[] {
  const bad: string[] = [];
  items.forEach((it, i) => {
    const L = it.label;
    if (!L) return;
    const own = routeDistance(L, it.route);
    if (own > 12) bad.push(`${it.name}: label is ${own.toFixed(1)} px from its own route (max 12)`);
    items.forEach((o, j) => {
      if (j === i) return;
      const d = routeDistance(L, o.route);
      if (d < 3)
        bad.push(`${it.name}: label is ${d.toFixed(1)} px from the route of ${o.name} (min 3)`);
      if (!(own < d))
        bad.push(
          `${it.name}: label is not nearer its own route (${own.toFixed(1)}) than ${o.name} (${d.toFixed(1)})`,
        );
    });
    boxes.forEach((b, k) => {
      if (rectGap(L, b) < 4) bad.push(`${it.name}: label is closer than 4 px to box ${k}`);
    });
  });
  return bad;
}
/** Labelled items of a canvas layout (all edges, labelled or not: unlabelled ones still count as other routes). */
export const canvasItems = (spec: any, layout: any): LabelledRoute[] =>
  (spec.edges ?? []).map((e: any, k: number) => ({
    name: `edge ${k} (${e.id})`,
    route: layout.edges[k].points,
    ...(layout.edges[k].label ? { label: layout.edges[k].label } : {}),
  }));
export const canvasAttachedProblems = (spec: any, layout: any): string[] =>
  attachedProblems(canvasItems(spec, layout), layout.boxes);
/** Indexes of the labelled canvas edges whose label is not attached (the rule of section 1). */
export function unattachedEdges(spec: any, layout: any): number[] {
  const items = canvasItems(spec, layout);
  const out: number[] = [];
  items.forEach((it, i) => {
    if (!it.label) return;
    const only = items.map((o, j) => (j === i ? it : { name: o.name, route: o.route }));
    if (attachedProblems(only, layout.boxes).length > 0) out.push(i);
  });
  return out;
}
export const canvasParallelProblems = (spec: any, layout: any): string[] =>
  parallelGapProblems(
    layout.edges.map((e: any) => e.points),
    (spec.edges ?? []).map((e: any, k: number) => `edge ${k} (${e.id})`),
  );

// ---------- transfer states (A6) ------------------------------------------------------------------------------------

/**
 * Everything of `transferStates()` that A6 keeps (copied from the helper on 6b331ef; rows, columns and the cells of the
 * boxes are free to change).
 */
export const TRANSFER_STATES_CONTENT = {
  title: '10. Transfer state machine',
  takeaway: 'Labels read: trigger [guard] / action.',
  legend: [
    { id: 'g1', color: 'blue', label: 'No money held yet' },
    { id: 'g2', color: 'yellow', label: 'Funds held in ledger' },
    { id: 'g3', color: 'orange', label: 'Money with partner' },
    { id: 'g4', color: 'purple', label: 'Reversal in progress' },
    { id: 'g5', color: 'teal', label: 'Needs people' },
    { id: 'g6', color: 'grey', label: 'Outcome unknown' },
    { id: 'g7', color: 'green', label: 'Completed' },
    { id: 'g8', color: 'red', label: 'Final failure' },
    { id: 'g9', style: 'thick', label: 'Happy path' },
    { id: 'g10', style: 'dashed', label: 'Failure, reversal or return' },
  ],
  boxes: [
    { id: 'created', label: 'CREATED', color: 'blue', body: 'asks for quote' },
    { id: 'auth', label: 'AWAITING_AUTH', color: 'blue', body: 'timer: 10 min' },
    { id: 'screen', label: 'SCREENING', color: 'blue', body: 'sanctions + fraud' },
    { id: 'reserve', label: 'RESERVING', color: 'yellow', body: 'ledger hold' },
    { id: 'convert', label: 'CONVERTING', color: 'yellow', body: 'FX trade' },
    { id: 'debit', label: 'DEBITING', color: 'orange', body: 'capture hold' },
    { id: 'submit', label: 'SUBMITTED', color: 'orange', body: 'sent to rail' },
    { id: 'transit', label: 'IN_TRANSIT', color: 'orange', body: '2 business days' },
    { id: 'done', label: 'COMPLETED', color: 'green', body: 'final' },
    { id: 'rejected', label: 'REJECTED', color: 'red' },
    { id: 'cancelled', label: 'CANCELLED', color: 'red' },
    { id: 'review', label: 'IN_REVIEW', color: 'teal', body: 'case open, 24 h' },
    { id: 'expired', label: 'EXPIRED', color: 'red' },
    { id: 'failed', label: 'FAILED', color: 'red', body: 'money back' },
    { id: 'reversing', label: 'REVERSING', color: 'purple', body: 'undo in reverse order' },
    { id: 'stuck', label: 'STUCK', color: 'teal', body: 'page on-call' },
    { id: 'unknown', label: 'UNKNOWN', color: 'grey', body: 'inquire, no resend' },
    { id: 'recall', label: 'RECALL_REQUESTED', color: 'grey' },
    { id: 'returning', label: 'RETURNING', color: 'purple' },
    { id: 'returned', label: 'RETURNED', color: 'red', body: 'refunded' },
  ],
  edges: [
    { id: 't1', from: 'created', to: 'auth', label: 'quote received', style: 'thick' },
    { id: 't2', from: 'created', to: 'rejected', label: 'invalid or over limit', style: 'dashed' },
    { id: 't3', from: 'auth', to: 'screen', label: 'customer confirms', style: 'thick' },
    { id: 't4', from: 'auth', to: 'cancelled', label: 'customer cancels', style: 'dashed' },
    { id: 't5', from: 'auth', to: 'expired', label: '10 min, not confirmed', style: 'dashed' },
    { id: 't6', from: 'screen', to: 'reserve', label: 'cleared', style: 'thick' },
    { id: 't7', from: 'screen', to: 'review', label: 'possible match' },
    { id: 't8', from: 'screen', to: 'rejected', label: 'confirmed hit', style: 'dashed' },
    { id: 't9', from: 'review', to: 'reserve', label: 'analyst clears' },
    { id: 't10', from: 'review', to: 'rejected', label: 'analyst rejects', style: 'dashed' },
    { id: 't11', from: 'review', to: 'expired', label: '24 h, no decision', style: 'dashed' },
    { id: 't12', from: 'reserve', to: 'convert', label: 'hold placed', style: 'thick' },
    { id: 't13', from: 'reserve', to: 'debit', label: 'same currency', style: 'thick' },
    { id: 't14', from: 'reserve', to: 'reversing', label: 'hold unknown', style: 'dashed' },
    { id: 't15', from: 'convert', to: 'debit', label: 'trade booked', style: 'thick' },
    { id: 't16', from: 'convert', to: 'reversing', label: 'trade fails', style: 'dashed' },
    { id: 't17', from: 'debit', to: 'submit', label: 'debit posted', style: 'thick' },
    { id: 't18', from: 'debit', to: 'reversing', label: 'debit rejected', style: 'dashed' },
    { id: 't19', from: 'submit', to: 'transit', label: 'partner accepts', style: 'thick' },
    { id: 't20', from: 'submit', to: 'unknown', label: 'no reply in 30 s' },
    { id: 't21', from: 'submit', to: 'reversing', label: 'partner rejects', style: 'dashed' },
    { id: 't22', from: 'unknown', to: 'transit', label: 'inquiry: accepted' },
    { id: 't23', from: 'unknown', to: 'reversing', label: 'inquiry: rejected', style: 'dashed' },
    { id: 't24', from: 'unknown', to: 'stuck', label: 'no answer in 24 h' },
    { id: 't25', from: 'reversing', to: 'failed', label: 'every undo confirmed', style: 'dashed' },
    { id: 't26', from: 'reversing', to: 'stuck', label: 'dead letter' },
    { id: 't27', from: 'stuck', to: 'reversing', label: 'fixed, replay' },
    { id: 't28', from: 'transit', to: 'done', label: 'credit confirmed', style: 'thick' },
    { id: 't29', from: 'transit', to: 'returning', label: 'return received', style: 'dashed' },
    { id: 't30', from: 'transit', to: 'recall', label: 'customer asks recall' },
    { id: 't31', from: 'recall', to: 'returning', label: 'partner returns funds', style: 'dashed' },
    { id: 't32', from: 'returning', to: 'returned', label: 'refund posted', style: 'dashed' },
    { id: 't33', from: 'done', to: 'returning', label: 'late return', style: 'dashed' },
  ],
};
/** The part of a transfer-states spec that A6 keeps, in the same shape as TRANSFER_STATES_CONTENT (box cells dropped). */
export const keptContent = (spec: any): unknown => ({
  title: spec.title,
  takeaway: spec.takeaway,
  legend: spec.legend,
  boxes: spec.boxes.map((b: any) => {
    const rest = { ...b };
    delete rest.row;
    delete rest.col;
    return rest;
  }),
  edges: spec.edges,
});

// ---------- git base ----------------------------------------------------------------------------------------------

const git = (...args: string[]): string =>
  execFileSync('git', args, {
    cwd: repo,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 64 << 20,
  });
export const baseExists = (): boolean => {
  try {
    git('rev-parse', '--verify', '--quiet', `${BASE_COMMIT}^{commit}`);
    return true;
  } catch {
    return false;
  }
};
/** A file of the base commit, or undefined when the commit or the file is missing. */
export const baseFile = (rel: string): string | undefined => {
  try {
    return git('show', `${BASE_COMMIT}:${rel}`);
  } catch {
    return undefined;
  }
};

// ---------- markers (B5) --------------------------------------------------------------------------------------------

/** `end-crow-*` markers must be at least 14.4 x 12; returns the offenders. */
export function crowMarkerProblems(svg: string): string[] {
  const bad: string[] = [];
  for (const m of markers(svg)) {
    if (!m.id.startsWith('end-crow-')) continue;
    const w = Number(m.attrs.markerWidth);
    const h = Number(m.attrs.markerHeight);
    if (!(w >= 14.4 - 1e-9) || !(h >= 12 - 1e-9))
      bad.push(
        `${m.id}: markerWidth ${m.attrs.markerWidth} x markerHeight ${m.attrs.markerHeight} (min 14.4 x 12)`,
      );
  }
  return bad;
}
const dims = (m: Marker): string => `${m.attrs.markerWidth} x ${m.attrs.markerHeight}`;
/** Every non-crow marker of `svg` that the base SVG also has keeps the base's size; also returns how many were compared. */
export function otherMarkerChanges(
  svg: string,
  baseSvg: string,
): { changed: string[]; compared: number } {
  const before = new Map(markers(baseSvg).map((m) => [m.id, m] as const));
  const changed: string[] = [];
  let compared = 0;
  for (const m of markers(svg)) {
    if (m.id.startsWith('end-crow-')) continue;
    const b = before.get(m.id);
    if (!b) continue;
    compared++;
    if (dims(m) !== dims(b)) changed.push(`${m.id}: ${dims(b)} became ${dims(m)}`);
  }
  return { changed, compared };
}
/** The `scale(...)` factors of the legend entries (`data-key`), by key. */
export function legendScales(svg: string): Map<string, number> {
  const out = new Map<string, number>();
  const parts = svg.split('<g class="legend-entry" data-key="').slice(1);
  for (const part of parts) {
    const key = part.slice(0, part.indexOf('"'));
    const scale = /<g transform="translate\([^)]*\) scale\(([\d.]+)\)"/.exec(part)?.[1];
    if (scale !== undefined) out.set(key, Number(scale));
  }
  return out;
}

// ---------- graph fixtures ----------------------------------------------------------------------------------------

const LEDGER_FILE = join(repo, 'test/fixtures/routing/ledger.json');
/** LEDGER (Graph IR, draw mode), written by task 1; fails with a readable message while the file is missing. */
export function ledger(): any {
  expect(
    existsSync(LEDGER_FILE),
    'test/fixtures/routing/ledger.json is the LEDGER fixture of spec section 4 (task 1 writes it)',
  ).toBe(true);
  return JSON.parse(readFileSync(LEDGER_FILE, 'utf8'));
}
/** The saved spec of the R5-versus-A2 conflict (C15); a canvas spec. */
export const r5VsA2 = (): any =>
  JSON.parse(readFileSync(join(repo, 'test/fixtures/routing/r5-vs-a2.json'), 'utf8'));
export const memberRowsSheet = (): any =>
  JSON.parse(readFileSync(join(repo, 'test/fixtures/member-rows/sheet.json'), 'utf8'));
export const shapeSheetGraph = (): any =>
  JSON.parse(readFileSync(join(repo, 'test/fixtures/shapes/shape-sheet.json'), 'utf8'));

/** 100 characters, words of at most 12 characters, about 400 px of text: 3 lines at 160 px. */
export const WORDS_100 =
  'tilt list lit at still till the little line it if fill flit of filter file is to lift trill a trails';
/** 400 characters of the same kind of words: far more than 4 lines at 160 px. */
export const WORDS_400 = `${WORDS_100} `.repeat(4).slice(0, 400);

/** LONG: two nodes, one edge with `label`, `draw: {}` on the graph (draw mode). `plain` leaves `draw` out (LONG-PLAIN). */
export const longGraph = (label: string, opts: { plain?: boolean } = {}): any =>
  ir(
    [node('a', { label: 'A' }), node('b', { label: 'B' })],
    [edge('a', 'b', { label })],
    opts.plain ? {} : { draw: {} },
  );

/** SHA-256 of today's SVG bytes (6b331ef) of graphs that must not change (B6; plan R4 for labels of up to 2 lines). */
export const PINNED_SVG_SHA256: Record<string, string> = {
  // LONG-PLAIN (100-character label, no draw)
  'plain-elk': '01e8a9cec2a4e2b184952caa5efd5085138be61158c1ac53e16fd6e06208143e',
  'plain-graphviz': '021f6915853b21ed4ba803960abe36a4d6263954d4da85ee7ea857cc8bcee783',
  // draw mode, label "short label" (fits in 2 lines)
  'short-elk': '351e6e2541571e9cf0be7271c01c5e6d29d34e16fc92d8cd1fb2a2b4e91a3404',
  'short-graphviz': 'dbe9cbde195bc92d2e33515a653dc526e8d3aeb1b62bda9f788303b4e779aa68',
};

/** A draw-mode graph of `n` nodes and `m` edges (ring plus chords), some edges labelled; for the bounds test. */
export function bigDrawGraph(n: number, m: number): any {
  const nodes = Array.from({ length: n }, (_, i) =>
    node(`n${i}`, { label: `Node ${i}`, kind: i % 3 === 0 ? 'table' : 'box' }),
  );
  const edges: any[] = [];
  for (let i = 0; edges.length < m; i++) {
    const a = i % n;
    const b = (a + 1 + ((i * 7) % (n - 1))) % n;
    if (a === b) continue;
    edges.push(
      edge(`n${a}`, `n${b}`, {
        id: `e${edges.length}`,
        ...(i % 4 === 0 ? { label: `link ${i}` } : {}),
      }),
    );
  }
  return ir(nodes, edges, { draw: {} });
}

// ---------- the graph seam ----------------------------------------------------------------------------------------

export interface Geometry {
  width: number;
  height: number;
  nodes: { index: number; x: number; y: number; w: number; h: number }[];
  groups: { index: number; x: number; y: number; w: number; h: number }[];
  edges: { index: number; points: Pt[]; label?: Rect }[];
}
const GEOMETRY_MOD = '../../src/render/geometry.ts';
/** `graphGeometry(GraphSchema.parse(raw), { engine: 'elk', ...opts })`; awaited, so a sync or an async seam both work. */
export async function geometryOf(
  raw: unknown,
  opts: Record<string, unknown> = {},
): Promise<Geometry> {
  const m = (await import(/* @vite-ignore */ GEOMETRY_MOD)) as any;
  expect(typeof m.graphGeometry, 'src/render/geometry.ts exports graphGeometry').toBe('function');
  return await m.graphGeometry(GraphSchema.parse(raw), {
    engine: 'elk',
    ...opts,
  });
}

export const geometryRoutes = (g: Geometry): Pt[][] => g.edges.map((e) => e.points);
export const geometryCrossings = (g: Geometry): number => crossingsOracle(geometryRoutes(g));
export const geometryAttachedProblems = (g: Geometry, label: (i: number) => string): string[] =>
  attachedProblems(
    g.edges.map((e) => ({
      name: `edge ${e.index} (${label(e.index)})`,
      route: e.points,
      ...(e.label ? { label: e.label } : {}),
    })),
    g.nodes,
  );
/** Pairs of labels of one geometry that meet. */
export function labelMeetings(g: Geometry): string[] {
  const bad: string[] = [];
  const ls = g.edges.filter((e) => e.label);
  for (let i = 0; i < ls.length; i++)
    for (let j = i + 1; j < ls.length; j++)
      if (rectsMeet(ls[i]!.label!, ls[j]!.label!))
        bad.push(`labels of edges ${ls[i]!.index} and ${ls[j]!.index} meet`);
  return bad;
}
/** B3: no route meets a node rect other than its own source and target. */
export function routeThroughNodeProblems(graph: any, g: Geometry): string[] {
  const at = new Map<string, number>(graph.nodes.map((n: any, i: number) => [n.id, i] as const));
  const bad: string[] = [];
  for (const e of g.edges) {
    const own = new Set([at.get(graph.edges[e.index].source), at.get(graph.edges[e.index].target)]);
    for (const n of g.nodes)
      if (!own.has(n.index) && routeMeetsRect(e.points, n))
        bad.push(
          `edge ${e.index} (${graph.edges[e.index].id ?? ''}) runs through node ${n.index} (${graph.nodes[n.index].id})`,
        );
  }
  return bad;
}

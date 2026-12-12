/* eslint-disable @typescript-eslint/no-explicit-any */
// Shared fixtures, oracles and SVG readers for the process band polish tests (contract:
// docs/knowledge/spec/process-band-polish.md). Everything here is written from the spec text: the layout hints of
// section 0 are recomputed by an independent oracle from the lowered canvas (indexes only), the small specs are
// invented words, and the SVG readers know only what the canvas painter writes (band rects, circle paths followed by
// their text, polylines and polygons for arrows).
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { repo } from './draw.ts';
import { bboxOf, flattenPath, type Pt } from './shapes.ts';
import { clone, loadLower, loadParse } from './process.ts';

export { clone, repo };

// ---------- fixtures ---------------------------------------------------------------------------------------------

const fixture = (rel: string): any => JSON.parse(readFileSync(join(repo, rel), 'utf8'));
/** The retest-3 brief-04 spec: layout.maxAspect 2.3, 3 panels, 2 bands, one cut diamond, one thin lane. */
export const disputePolish = (): any => fixture('test/fixtures/process/dispute-polish.json');

/** Every wrapped fixture of the contract (section 6). */
export const WRAPPED_FIXTURES: [string, () => any][] = [
  ['dispute-wrap', () => fixture('test/fixtures/process/dispute-wrap.json')],
  ['dispute-panels-wrap', () => fixture('test/fixtures/process/dispute-panels-wrap.json')],
  ['dispute-polish', disputePolish],
];

// ---------- git (the build before this item) ---------------------------------------------------------------------

/** The tag this branch was cut from. The tag and a branch share a name: always name the ref in full. */
export const BASE_TAG = 'refs/tags/end-label-layer';
/** The tag of the golden the contract names for the dispute-panels-wrap height (T4). */
export const RETEST_TAG = 'refs/tags/authored-retest-3';

const git = (...args: string[]): string =>
  execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
export const haveRef = (ref: string): boolean => {
  try {
    git('rev-parse', '--verify', '--quiet', `${ref}^{commit}`);
    return true;
  } catch {
    return false;
  }
};
/** A file as the given ref has it; undefined when the ref or the file is absent. */
export const showAt = (ref: string, path: string): string | undefined => {
  try {
    return git('show', `${ref}:${path}`);
  } catch {
    return undefined;
  }
};
export const gitLines = (...args: string[]): string[] =>
  git(...args)
    .split('\n')
    .filter(Boolean);

// ---------- the seams ------------------------------------------------------------------------------------------------

async function load(path: string, name: string): Promise<any> {
  const m = (await import(/* @vite-ignore */ path)) as any;
  if (typeof m[name] !== 'function') throw new Error(`${name} is not exported by ${path}`);
  return m[name];
}
const CANVAS_MOD = '../../src/diagrams/canvas.ts';
const LAYOUT_MOD = '../../src/render/canvas/layout.ts';
const PAINT_MOD = '../../src/render/canvas/paint.ts';
const WORKER_MOD = '../../src/render/custom/canvas.ts';
// The plan names the pure function `processHints(spec, lowered)` in this file; the contract only says "a new pure function".
const HINTS_MOD = '../../src/diagrams/process-hints.ts';

export interface Hints {
  thinRows: number[];
  smallCircles: number[];
  labelLines3: number[];
}

/** The parsed process spec (defaults applied). */
export async function parsedSpec(raw: unknown): Promise<any> {
  const parseProcess = await loadParse();
  const r = parseProcess(clone(raw));
  if (!r.ok) throw new Error(`parseProcess refused: ${JSON.stringify(r.issues).slice(0, 400)}`);
  return r.spec;
}
export interface Lowered {
  spec: any;
  lowered: any;
  canvas: any;
}
export async function lowered(raw: unknown): Promise<Lowered> {
  const spec = await parsedSpec(raw);
  const lowerProcess = await loadLower();
  const l = lowerProcess(spec);
  return { spec, lowered: l, canvas: l.canvas };
}
/** The hints the implementation computes for a process spec. */
export async function hintsOf(raw: unknown): Promise<Hints> {
  const { spec, lowered: l } = await lowered(raw);
  const processHints = await load(HINTS_MOD, 'processHints');
  return processHints(spec, l);
}
/** parseCanvas of a lowered canvas spec (the worker's own parse). */
export async function parseCanvasSpec(canvas: unknown): Promise<any> {
  const parseCanvas = await load(CANVAS_MOD, 'parseCanvas');
  const r = parseCanvas(clone(canvas));
  if (!r.ok) throw new Error(`parseCanvas refused: ${JSON.stringify(r.issues).slice(0, 400)}`);
  return r.spec;
}
/** layoutParts of a canvas spec (raw JSON) with the given options (the new hint options are passed through). */
export async function layoutPartsOf(
  canvas: unknown,
  opts: Record<string, unknown> = {},
  theme: 'light' | 'dark' = 'light',
): Promise<any> {
  const layoutParts = await load(LAYOUT_MOD, 'layoutParts');
  return layoutParts(await parseCanvasSpec(canvas), { theme, ...opts });
}
/** The picture of a process spec through the seam: lower, hints, layoutParts. `plain` leaves the hints out. */
export async function seamLayout(
  raw: unknown,
  opts: { plain?: boolean; only?: (keyof Hints)[] } = {},
): Promise<{ built: any; hints: Hints | undefined; canvas: any; lowered: any; spec: any }> {
  const l = await lowered(raw);
  let hints: Hints | undefined;
  let options: Record<string, unknown> = {};
  if (!opts.plain) {
    hints = await hintsOf(raw);
    options = { ...hints };
    if (opts.only)
      for (const k of Object.keys(options))
        if (!opts.only.includes(k as keyof Hints)) delete options[k];
  }
  return {
    built: await layoutPartsOf(l.canvas, options),
    hints,
    canvas: l.canvas,
    lowered: l.lowered,
    spec: l.spec,
  };
}
export async function paintOf(canvas: unknown, built: any, theme: 'light' | 'dark' = 'light') {
  const paintCanvas = await load(PAINT_MOD, 'paintCanvas');
  return paintCanvas(await parseCanvasSpec(canvas), built, theme);
}
/** The canvas worker's job function (what the pool calls with the payload). */
export const loadWorker = (): Promise<(payload: unknown) => Promise<any>> =>
  load(WORKER_MOD, 'run');

// ---------- the oracle of section 0 / 1-3: hints from the lowered canvas, indexes only ---------------------------------

export function isWrapped(l: any): boolean {
  return l.wrap !== undefined && l.wrap.bands >= 2;
}

/** What the contract demands for `spec` (parsed) given its lowering. */
export function hintsOracle(spec: any, l: any): Hints {
  const cv = l.canvas;
  const wrapped = isWrapped(l);
  const nBoxNode: number = l.boxNode.length;
  const usedRows = new Set<string>(cv.boxes.map((b: any) => b.row as string));

  const thinRows: number[] = [];
  if (wrapped)
    cv.rows.forEach((r: any, i: number) => {
      if (l.wrap.rowLane[i] >= 0 && !usedRows.has(r.id)) thinRows.push(i);
    });
  const smallCircles: number[] = [];
  if (wrapped) for (let j = nBoxNode; j < cv.boxes.length; j++) smallCircles.push(j);
  const labelLines3: number[] = [];
  l.boxNode.forEach((ni: number, j: number) => {
    if (spec.nodes[ni].type === 'xor') labelLines3.push(j);
  });

  return { thinRows, smallCircles, labelLines3 };
}

// ---------- small specs written for the tests (invented words) ----------------------------------------------------------

export const LANES3 = [
  { id: 'a', label: 'Lane A' },
  { id: 'b', label: 'Lane B' },
  { id: 'c', label: 'Lane C' },
];
export const task = (id: string, lane: string, label: string, type = 'task'): any => ({
  id,
  lane,
  type,
  label,
});
export const seq = (from: string, to: string, extra: Record<string, unknown> = {}): any => ({
  from,
  to,
  ...extra,
});

/**
 * Three lanes, six columns, maxAspect 2: 2 bands of 3 columns. Chain n0..n5 in lane b; `side` (lane c) only in band 0;
 * `ax` (lane a) only in band 1. The flow n2 -> n3 is the one link. Lane a is empty in band 0 and lane c in band 1.
 */
export const bandSpec = (extraFlows: any[] = []): any => ({
  title: 'Bands',
  lanes: LANES3,
  nodes: [
    task('n0', 'b', 'Take order'),
    task('n1', 'b', 'Check order'),
    task('n2', 'b', 'Pack order'),
    task('n3', 'b', 'Ship order'),
    task('n4', 'b', 'Track order'),
    task('n5', 'b', 'Close order'),
    task('side', 'c', 'Log order'),
    task('ax', 'a', 'Notify buyer'),
  ],
  flows: [
    seq('n0', 'n1'),
    seq('n1', 'n2'),
    seq('n2', 'n3'),
    seq('n3', 'n4'),
    seq('n4', 'n5'),
    seq('n0', 'side'),
    seq('n3', 'ax'),
    ...extraFlows,
  ],
  layout: { maxAspect: 2 },
});
/** bandSpec plus two more crossing flows: links 2 and 3 land on lane a and lane c, so every lane row has a link circle. */
export const bandSpecWithLinks = (): any => bandSpec([seq('n1', 'n4'), seq('n0', 'n5')]);

/** The same chain with one decision `x` whose question is `question`, in a column that also holds a short task. */
export function decisionSpec(question: string, layout?: number): any {
  const s: any = {
    title: 'Decision',
    lanes: [
      { id: 'a', label: 'Lane A' },
      { id: 'b', label: 'Lane B' },
    ],
    nodes: [
      { id: 's', lane: 'a', type: 'start', label: 'Start' },
      task('t1', 'a', 'Receive claim'),
      { id: 'x', lane: 'b', type: 'xor', label: 'Choice', question },
      task('t2', 'a', 'Do it'),
      { id: 'e1', lane: 'b', type: 'end', label: 'Done' },
      { id: 'e2', lane: 'a', type: 'end', label: 'Closed' },
      { id: 'e3', lane: 'b', type: 'end', label: 'Stopped' },
    ],
    flows: [
      seq('s', 't1'),
      seq('t1', 'x'),
      seq('t1', 't2'),
      seq('x', 'e1', { label: 'yes' }),
      seq('x', 'e3', { label: 'no' }),
      seq('t2', 'e2'),
    ],
  };
  if (layout !== undefined) s.layout = { maxAspect: layout };
  return s;
}

// ---------- SVG readers -------------------------------------------------------------------------------------------------

const unesc = (s: string): string =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&amp;/g, '&');

export interface BandRect {
  x: number;
  y: number;
  w: number;
  h: number;
  /** The first line of the lane label drawn in the header. */
  label: string;
}
const RECT = '<rect x="([\\d.-]+)" y="([\\d.-]+)" width="([\\d.]+)" height="([\\d.]+)"[^>]*/>';
/** Row bands in document order: a full-width rect followed by its header rect (same y and height) and the label text. */
export function bandRects(svg: string): BandRect[] {
  const re = new RegExp(`${RECT}${RECT}<text[^>]*text-anchor="middle"[^>]*>([^<]*)</text>`, 'g');
  const out: BandRect[] = [];
  for (const m of svg.matchAll(re)) {
    const [x, y, w, h, x2, y2, w2, h2] = m.slice(1, 9).map(Number) as [
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    if (x2 !== x || y2 !== y || h2 !== h || w2 >= w) continue;
    out.push({ x, y, w, h, label: unesc(m[9]!) });
  }
  return out;
}

export interface Circle {
  text: string;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  w: number;
  h: number;
  cx: number;
  cy: number;
}
/** Circle outlines whose centred text is a decimal number: the link circles (and nothing else in a process picture). */
export function linkCircles(svg: string): Circle[] {
  const out: Circle[] = [];
  for (const m of svg.matchAll(/<path d="(M[^"]*?A[^"]*?)"[^>]*\/><text[^>]*>(\d+)<\/text>/g)) {
    const polys = flattenPath(m[1]!);
    if (!polys.length) continue;
    const b = bboxOf(polys);
    out.push({
      text: m[2]!,
      ...b,
      cx: (b.minX + b.maxX) / 2,
      cy: (b.minY + b.maxY) / 2,
    });
  }
  return out;
}

/** Every arrow route (a polyline), in document order. */
export function polylines(svg: string): Pt[][] {
  const out: Pt[][] = [];
  for (const m of svg.matchAll(/<polyline points="([^"]*)"/g)) {
    const v = m[1]!
      .split(/[\s,]+/)
      .filter(Boolean)
      .map(Number);
    const pts: Pt[] = [];
    for (let k = 0; k + 1 < v.length; k += 2) pts.push([v[k]!, v[k + 1]!]);
    if (pts.length >= 2) out.push(pts);
  }
  return out;
}

/** Distance from a point to the outline of a circle of the given centre and radius. */
export const toOutline = (p: Pt, cx: number, cy: number, r: number): number =>
  Math.abs(Math.hypot(p[0] - cx, p[1] - cy) - r);

/** Root `<svg>` height. */
export function rootHeight(svg: string): number {
  const tag = /<svg\b[^>]*>/.exec(svg)![0];
  return Number(/\sheight="([\d.]+)"/.exec(tag)![1]);
}
/** The texts of an svg in document order (entities decoded). */
export const textLines = (svg: string): string[] =>
  [...svg.matchAll(/<text\b[^>]*>([^<]*)<\/text>/g)].map((m) => unesc(m[1]!));

/** Hostile characters that must never reach the file: C0 (but tab and newline), DEL, bidi, zero width, line separators. */
export function badChars(s: string): number[] {
  const out: number[] = [];
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if (
      (c < 0x20 && c !== 9 && c !== 10 && c !== 13) ||
      c === 0x7f ||
      (c >= 0x200b && c <= 0x200f) ||
      (c >= 0x202a && c <= 0x202e) ||
      (c >= 0x2066 && c <= 0x2069) ||
      c === 0x2028 ||
      c === 0x2029 ||
      c === 0xfeff
    )
      out.push(c);
  }
  return out;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
// Shared fixtures and oracles for the PNG scale and process wrap tests (contract: docs/knowledge/spec/png-scale.md).
// Everything here is written from the spec text: the band estimate of section 3.2, the banded lowering of 3.3-3.5
// (derived from today's lowering of the same spec without `layout`), and readers for the files a tool wrote.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pngSize, repo } from './draw.ts';
import { clone, edit, flow, loadLower, loadParse, node, proc } from './process.ts';

export { clone, edit, flow, node, proc };

// ---------- fixed texts ------------------------------------------------------------------------------------------

export const SCALE_WARNING =
  'pngScale 2 from a config file in the working directory is ignored; name the file with DIAGRAM_MCP_CONFIG or set DIAGRAM_MCP_PNG_SCALE';
export const layoutWarning = (k: number): string =>
  `layout.maxAspect is not met by the estimate: ${k} band(s) is the most that fits`;
export const LINK_LEGEND = { id: 'k-link', shape: 'circle', label: 'Continues at the same number' };

/** `pngScale` of a loaded config (the field does not exist in the Config type until the feature lands). */
export const scaleOf = (c: unknown): unknown => (c as { pngScale?: unknown }).pngScale;
export const warningsOf = (c: unknown): string[] => (c as { warnings?: string[] }).warnings ?? [];

// ---------- fixtures -----------------------------------------------------------------------------------------------

const fixture = (rel: string): any => JSON.parse(readFileSync(join(repo, rel), 'utf8'));
export const dispute04 = (): any => fixture('work/excalidraw-trial/retest/04/spec.json');
export const disputePanels = (): any => fixture('test/fixtures/process/dispute-panels.json');
export const disputeWrap = (): any => fixture('test/fixtures/process/dispute-wrap.json');
export const disputePanelsWrap = (): any =>
  fixture('test/fixtures/process/dispute-panels-wrap.json');
export const purchase = (): any => fixture('test/fixtures/process/purchase.json');
export const withLayout = (s: any, maxAspect: number): any => ({
  ...clone(s),
  layout: { maxAspect },
});

/** `c` task nodes chained left to right, node i in lane `l<i % lanes>`: exactly `c` placement columns. */
export function chainSpec(c: number, lanes: number, laneId = (i: number) => `l${i}`): any {
  return {
    title: 'Chain',
    lanes: Array.from({ length: lanes }, (_, i) => ({ id: laneId(i), label: `Lane ${i}` })),
    nodes: Array.from({ length: c }, (_, i) => ({
      id: `n${i}`,
      lane: laneId(i % lanes),
      type: 'task',
      label: `Do step ${i}`,
    })),
    flows: Array.from({ length: c - 1 }, (_, i) => ({ from: `n${i}`, to: `n${i + 1}` })),
  };
}

/**
 * One lane, 8 columns, maxAspect 3: 2 bands of 4 columns. Crossing flows in flow order: 3 (n3 -> n4) takes the only
 * outgoing cell of band 0 and becomes link 1; 7 (n0 -> n5) finds no free outgoing cell and stays direct (no number
 * used); 8 (n7 -> n1, rework) leaves band 1 and becomes link 2.
 */
export const oneLaneClash = (): any => {
  const s = chainSpec(8, 1, () => 'a'); // one lane `a`: rows lane-a and b1-lane-a (spec 3.3.2)
  s.flows.push({ from: 'n0', to: 'n5' }, { from: 'n7', to: 'n1', kind: 'rework' });
  s.layout = { maxAspect: 3 };
  return s;
};

/**
 * Three lanes a, b, c; the chain n0..n7 in lane b, one loose task in a and in c; maxAspect 2: 2 bands of 4 columns.
 * Three flows from band 0 to band 1 out of lane b: link 1 (flow 3) takes lane b on both sides, link 2 (flow 7)
 * takes lane a (distance 1, lower index first), link 3 (flow 8) takes lane c.
 */
export const tieSpec = (): any => ({
  title: 'Ties',
  lanes: [
    { id: 'a', label: 'Lane A' },
    { id: 'b', label: 'Lane B' },
    { id: 'c', label: 'Lane C' },
  ],
  nodes: [
    ...Array.from({ length: 8 }, (_, i) => ({
      id: `n${i}`,
      lane: 'b',
      type: 'task',
      label: `Do step ${i}`,
    })),
    { id: 'xa', lane: 'a', type: 'task', label: 'Do side work' },
    { id: 'xc', lane: 'c', type: 'task', label: 'Do more work' },
  ],
  flows: [
    ...Array.from({ length: 7 }, (_, i) => ({ from: `n${i}`, to: `n${i + 1}` })),
    { from: 'n2', to: 'n5' },
    { from: 'n1', to: 'n6' },
  ],
  layout: { maxAspect: 2 },
});

/**
 * Section 5 worst case: 60 nodes (24 tasks in a chain, 36 boundary events), 120 flows, 1 lane, 24 columns,
 * maxAspect 1 (8 bands). Boundary flows go forward (they are sequence flows); the 61 extra flows are backward reworks.
 */
export function worstCase(): any {
  const nodes: any[] = Array.from({ length: 24 }, (_, i) => ({
    id: `t${i}`,
    lane: 'a',
    type: 'task',
    label: `Do step ${i}`,
  }));
  const flows: any[] = Array.from({ length: 23 }, (_, i) => ({ from: `t${i}`, to: `t${i + 1}` }));
  const types = ['timer', 'message', 'error'];
  for (let i = 0; i < 36; i++) {
    const host = 1 + (i % 20);
    nodes.push({
      id: `b${i}`,
      lane: 'a',
      type: types[i % 3],
      attachedTo: `t${host}`,
      label: 'Gave up',
    });
    flows.push({ from: `b${i}`, to: `t${host + 1 + (i % 3)}` });
  }
  outer: for (let from = 23; from >= 2; from--)
    for (let to = 0; to <= from - 2; to++) {
      if (flows.length >= 120) break outer;
      flows.push({ from: `t${from}`, to: `t${to}`, kind: 'rework' });
    }
  return {
    title: 'Worst case',
    lanes: [{ id: 'a', label: 'Only lane' }],
    nodes,
    flows,
    layout: { maxAspect: 1 },
  };
}

// ---------- section 3.2: the band estimate -----------------------------------------------------------------------

export interface Bands {
  bands: number;
  met: boolean;
  K: number;
}
export function chooseBands(C: number, L: number, a: number): Bands {
  const K = Math.max(1, Math.min(8, Math.floor(25 / (L + 1)), Math.floor(C / 2)));
  const cols = (k: number) => (k === 1 ? C : Math.ceil(C / k) + 2);
  const estW = (k: number) => 180 + 280 * cols(k);
  const estH = (k: number) => 300 + 140 * L * k + 64 * (k - 1);
  for (let k = 1; k <= K; k++) if (estW(k) <= a * estH(k)) return { bands: k, met: true, K };
  return { bands: K, met: false, K };
}

/** The table of section 3.2: [C, L, a, bands, met]. */
export const BAND_TABLE: [number, number, number, number, boolean][] = [
  [24, 6, 6, 2, true],
  [24, 6, 2.5, 2, true],
  [24, 6, 2, 3, true],
  [24, 6, 1.5, 3, true],
  [24, 6, 1, 3, false],
  [7, 3, 2, 2, true],
  [7, 3, 1, 3, true],
  [24, 12, 1, 1, false],
  [24, 1, 2, 5, true],
  [24, 1, 1, 8, true],
  [13, 2, 1.5, 4, true],
  [2, 1, 1, 1, false],
];

// ---------- seams ---------------------------------------------------------------------------------------------------

export async function parsedSpec(raw: unknown): Promise<any> {
  const parseProcess = await loadParse();
  const r = parseProcess(clone(raw));
  if (!r.ok) throw new Error(`parseProcess refused: ${JSON.stringify(r.issues).slice(0, 400)}`);
  return r.spec;
}
export const withoutLayout = (s: any): any => {
  const c = clone(s);
  delete c.layout;
  return c;
};
/** lowerProcess of the spec as given and of the same spec without `layout`. */
export async function lowerBoth(raw: any): Promise<{ wrapped: any; base: any; spec: any }> {
  const lowerProcess = await loadLower();
  const spec = await parsedSpec(raw);
  const baseSpec = await parsedSpec(withoutLayout(raw));
  return { wrapped: lowerProcess(spec), base: lowerProcess(baseSpec), spec };
}

/** The setter the plan names for the server-wide scale (module not fixed by the spec: the first that exports it). */
export async function loadSetPngScale(): Promise<(s: 1 | 2) => void> {
  for (const path of [
    '../../src/render/style.ts',
    '../../src/render/png-scale.ts',
    '../../src/render/index.ts',
    '../../src/render/jobs.ts',
  ]) {
    let m: any;
    try {
      m = await import(/* @vite-ignore */ path);
    } catch {
      continue;
    }
    if (typeof m.setPngScale === 'function') return m.setPngScale;
  }
  throw new Error('setPngScale is not exported by any src/render module');
}

// ---------- sections 3.3-3.5: the banded lowering oracle -----------------------------------------------------------

export interface Expected {
  bands: Bands;
  /** null when bands = 1 (the canvas is the base canvas). */
  W: number | null;
  rows: { id: string; label?: string; color?: string }[];
  columnIds: string[];
  boxes: any[];
  /** Expected edges: `direct` ones deep-equal the base edge; `first` and `second` are link segments. */
  edges: { kind: 'direct' | 'first' | 'second'; edge: any; flow: number }[];
  legend: any[] | undefined;
  wrap: { bands: number; met: boolean; links: number; rowLane: number[]; linkFlow: number[] };
}

const colOf = (box: any): number => Number(String(box.col).slice(1));

/** What section 3 demands for `spec` (parsed, with `layout`) given `base` = lowerProcess of it without `layout`. */
export function expectedWrap(spec: any, base: any): Expected {
  const a: number = spec.layout.maxAspect;
  const lanes: any[] = spec.lanes;
  const L = lanes.length;
  const C: number = base.columns;
  const bands = chooseBands(C, L, a);
  const laneIdx = new Map<string, number>(lanes.map((l, i) => [l.id, i]));
  const nodes: any[] = spec.nodes;
  const nodeIdx = new Map<string, number>(nodes.map((n, i) => [n.id, i]));
  const baseRows: any[] = base.canvas.rows;
  const baseEdges: any[] = base.canvas.edges ?? [];
  const flows: any[] = spec.flows;

  if (bands.bands === 1) {
    return {
      bands,
      W: null,
      rows: baseRows,
      columnIds: base.canvas.columns.map((c: any) => c.id),
      boxes: base.canvas.boxes,
      edges: baseEdges.map((e, k) => ({ kind: 'direct', edge: e, flow: k })),
      legend: base.canvas.legend,
      wrap: {
        bands: 1,
        met: bands.met,
        links: 0,
        rowLane: lanes.map((_, i) => i),
        linkFlow: [],
      },
    };
  }

  const k = bands.bands;
  const W = Math.ceil(C / k);
  const rowId = (b: number, li: number) =>
    b === 0 ? `lane-${lanes[li].id}` : `b${b}-lane-${lanes[li].id}`;

  const rows: any[] = [];
  const rowLane: number[] = [];
  for (let b = 0; b < k; b++) {
    if (b > 0) {
      rows.push({ id: `gap-${b}` });
      rowLane.push(-1);
    }
    baseRows.forEach((r, li) => {
      rows.push({ ...r, id: rowId(b, li) });
      rowLane.push(li);
    });
  }
  const columnIds = Array.from({ length: W + 2 }, (_, i) => `c${i}`);

  // node boxes: band and local column from today's placement column
  const bandOfNode = new Map<number, number>();
  const boxes: any[] = base.canvas.boxes.map((box: any, j: number) => {
    const ni: number = base.boxNode[j];
    const c = colOf(box);
    const b = Math.floor(c / W);
    bandOfNode.set(ni, b);
    const li = laneIdx.get(nodes[ni].lane)!;
    return { ...box, row: rowId(b, li), col: `c${c - b * W + 1}` };
  });
  const srcNode = (f: any): number => {
    const i = nodeIdx.get(f.from)!;
    const host = nodes[i].attachedTo;
    return host === undefined ? i : nodeIdx.get(host)!;
  };

  const outTaken = new Set<string>();
  const inTaken = new Set<string>();
  const pick = (taken: Set<string>, b: number, pref: number): number | undefined => {
    const order = [pref];
    for (let d = 1; d < L; d++) {
      if (pref - d >= 0) order.push(pref - d);
      if (pref + d < L) order.push(pref + d);
    }
    return order.find((li) => !taken.has(`${b}:${li}`));
  };
  const linkFlow: number[] = [];
  const linkBoxes: any[] = [];
  const edges: Expected['edges'] = [];
  const second: Expected['edges'] = [];
  flows.forEach((f, fi) => {
    const s = srcNode(f);
    const t = nodeIdx.get(f.to)!;
    const sb = bandOfNode.get(s)!;
    const tb = bandOfNode.get(t)!;
    const baseEdge = baseEdges[fi];
    if (sb === tb || linkFlow.length >= 30) {
      edges.push({ kind: 'direct', edge: baseEdge, flow: fi });
      return;
    }
    const outLane = pick(outTaken, sb, laneIdx.get(nodes[s].lane)!);
    const inLane = pick(inTaken, tb, laneIdx.get(nodes[t].lane)!);
    if (outLane === undefined || inLane === undefined) {
      edges.push({ kind: 'direct', edge: baseEdge, flow: fi });
      return;
    }
    outTaken.add(`${sb}:${outLane}`);
    inTaken.add(`${tb}:${inLane}`);
    linkFlow.push(fi);
    const n = linkFlow.length;
    linkBoxes.push(
      {
        id: `x${fi}-out`,
        row: rowId(sb, outLane),
        col: `c${W + 1}`,
        shape: 'circle',
        label: `${n}`,
      },
      { id: `x${fi}-in`, row: rowId(tb, inLane), col: 'c0', shape: 'circle', label: `${n}` },
    );
    edges.push({ kind: 'first', edge: { ...baseEdge, to: `x${fi}-out` }, flow: fi });
    second.push({
      kind: 'second',
      edge: {
        id: `f${fi}-in`,
        from: `x${fi}-in`,
        to: baseEdge.to,
        style: baseEdge.style ?? 'solid',
        head: baseEdge.head ?? 'arrow',
      },
      flow: fi,
    });
  });
  const legend = linkFlow.length
    ? [...(base.canvas.legend ?? []), LINK_LEGEND]
    : base.canvas.legend;
  return {
    bands,
    W,
    rows,
    columnIds,
    boxes: [...boxes, ...linkBoxes],
    edges: [...edges, ...second],
    legend,
    wrap: { bands: k, met: bands.met, links: linkFlow.length, rowLane, linkFlow },
  };
}

/** Everything that differs between a wrapped lowering and the oracle (empty = as the spec says). */
export function wrapProblems(actual: any, base: any, want: Expected): string[] {
  const bad: string[] = [];
  const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const say = (what: string, got: unknown, exp: unknown) =>
    bad.push(
      `${what}: got ${JSON.stringify(got)?.slice(0, 300)} want ${JSON.stringify(exp)?.slice(0, 300)}`,
    );
  if (!actual || typeof actual !== 'object') return ['no lowered value'];
  if (!eq(Object.keys(actual).sort(), ['boxNode', 'canvas', 'columns', 'wrap']))
    say('lowered keys', Object.keys(actual).sort(), ['boxNode', 'canvas', 'columns', 'wrap']);
  if (actual.columns !== base.columns) say('columns', actual.columns, base.columns);
  if (!eq(actual.boxNode, base.boxNode)) say('boxNode', actual.boxNode, base.boxNode);
  if (!eq(actual.wrap, want.wrap)) say('wrap', actual.wrap, want.wrap);
  const cv = actual.canvas ?? {};
  if (want.W === null) {
    if (!eq(cv, base.canvas)) say('canvas (bands = 1)', '(differs)', '(base canvas)');
    return bad;
  }
  for (const key of Object.keys(base.canvas))
    if (
      !['rows', 'columns', 'boxes', 'edges', 'legend'].includes(key) &&
      !eq(cv[key], base.canvas[key])
    )
      say(`canvas.${key}`, cv[key], base.canvas[key]);
  for (const key of Object.keys(cv))
    if (!Object.hasOwn(base.canvas, key) && key !== 'legend')
      say(`extra canvas key ${key}`, cv[key], undefined);
  const rows = (cv.rows ?? []).map((r: any) => ({ id: r.id, label: r.label, color: r.color }));
  const wantRows = want.rows.map((r: any) => ({ id: r.id, label: r.label, color: r.color }));
  if (!eq(rows, wantRows)) say('rows', rows, wantRows);
  const cols = (cv.columns ?? []).map((c: any) => c.id);
  if (!eq(cols, want.columnIds)) say('column ids', cols, want.columnIds);
  if ((cv.columns ?? []).some((c: any) => c.label !== undefined)) bad.push('a column has a label');
  const boxes: any[] = cv.boxes ?? [];
  if (
    !eq(
      boxes.map((b) => b.id),
      want.boxes.map((b) => b.id),
    )
  )
    say(
      'box ids',
      boxes.map((b) => b.id),
      want.boxes.map((b) => b.id),
    );
  else
    want.boxes.forEach((w, j) => {
      const b = boxes[j];
      if (String(w.id).startsWith('x')) {
        const facts = {
          id: b.id,
          row: b.row,
          col: b.col,
          shape: b.shape,
          label: b.label,
          body: b.body,
          color: b.color,
          strong: b.strong ?? false,
          dashed: b.dashed ?? false,
        };
        const exp = { ...w, body: undefined, color: undefined, strong: false, dashed: false };
        if (!eq(facts, exp)) say(`link box ${w.id}`, facts, exp);
      } else if (!eq(b, w)) say(`node box ${w.id}`, b, w);
    });
  const edges: any[] = cv.edges ?? [];
  if (edges.length !== want.edges.length) say('edge count', edges.length, want.edges.length);
  want.edges.forEach((w, j) => {
    const e = edges[j];
    if (!e) return;
    if (w.kind === 'direct') {
      if (!eq(e, w.edge)) say(`edges[${j}] (direct)`, e, w.edge);
    } else if (w.kind === 'first') {
      const pickF = (x: any) => ({
        id: x.id,
        from: x.from,
        to: x.to,
        label: x.label,
        style: x.style ?? 'solid',
        head: x.head ?? 'arrow',
        tail: x.tail ?? 'none',
        exit: x.exit,
      });
      if (!eq(pickF(e), pickF(w.edge))) say(`edges[${j}] (first segment)`, pickF(e), pickF(w.edge));
    } else {
      const facts = {
        id: e.id,
        from: e.from,
        to: e.to,
        style: e.style ?? 'solid',
        head: e.head ?? 'arrow',
      };
      if (!eq(facts, w.edge)) say(`edges[${j}] (second segment)`, facts, w.edge);
      for (const k of ['label', 'tail', 'exit', 'enter'])
        if (e[k] !== undefined && !(k === 'tail' && e[k] === 'none'))
          bad.push(`edges[${j}] (second segment) has ${k}`);
    }
  });
  if (!eq(cv.legend, want.legend)) say('legend', cv.legend, want.legend);
  return bad;
}

/** Every id of a lowered canvas. */
export const canvasIds = (cv: any): string[] =>
  ([cv.rows, cv.columns, cv.boxes, cv.edges, cv.legend] as any[][])
    .flat()
    .filter(Boolean)
    .map((x: any): unknown => x.id)
    .filter((id): id is string => typeof id === 'string');

// ---------- reading tool results ---------------------------------------------------------------------------------

export interface Out {
  sc: any;
  /** kind -> file name (no directory). */
  names: Record<string, string>;
  /** kind -> bytes. */
  bytes: Record<string, Buffer>;
  /** The decoded MCP image block, if any. */
  preview: Buffer | undefined;
  pngWidth: number | undefined;
  pngHeight: number | undefined;
  previewSize: { width: number; height: number } | undefined;
}
/** Files, PNG size and preview of any PNG-writing tool result (analyze_filesystem nests them under `render`). */
export function readOut(r: any): Out {
  if (r.isError) throw new Error(`tool call failed: ${JSON.stringify(r).slice(0, 600)}`);
  const sc = r.structuredContent;
  const holder = sc.files ? sc : sc.render;
  const names: Record<string, string> = {};
  const bytes: Record<string, Buffer> = {};
  for (const f of holder.files as { kind: string; path: string }[]) {
    names[f.kind] = f.path.split('/').pop()!;
    bytes[f.kind] = readFileSync(f.path);
  }
  const img = (r.content as any[]).find((x) => x.type === 'image');
  const stats = sc.stats ?? holder;
  return {
    sc,
    names,
    bytes,
    preview: img ? Buffer.from(img.data, 'base64') : undefined,
    pngWidth: stats.pngWidth,
    pngHeight: stats.pngHeight,
    previewSize: holder.preview ?? sc.preview,
  };
}
export const ihdr = (png: Buffer): { w: number; h: number } => pngSize(png);

/** The root `<svg>` width and height in px (authored kinds and ELK write plain numbers). */
export function rootSize(svg: string): { w: number; h: number } {
  const tag = /<svg\b[^>]*>/.exec(svg)![0];
  const w = /\swidth="([\d.]+)(px)?"/.exec(tag);
  const h = /\sheight="([\d.]+)(px)?"/.exec(tag);
  if (!w || !h) throw new Error(`root svg has no plain px size: ${tag.slice(0, 200)}`);
  return { w: Number(w[1]), h: Number(h[1]) };
}
/** Section 2.2: the full PNG width at scale 2. */
export const scale2Width = (w: number, h: number): number =>
  Math.max(1, Math.min(2 * w, 4800, Math.floor((8000 * w) / h)));
/** Today's full PNG width (scale 1). */
export const scale1Width = (w: number, h: number): number =>
  Math.max(1, Math.min(w, 2400, Math.floor((4000 * w) / h)));

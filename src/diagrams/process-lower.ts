// Lowers a process spec to a canvas spec (lane = row, column = step along the longest path) and maps the canvas
// findings of the drawn picture back to process paths. Lowered ids carry fixed prefixes, never a label. Pure and
// worker-safe. Contract: docs/knowledge/spec/process.md sections 2, 5 and 8.
import type { Finding } from '../checks/engine.ts';
import { MAX_COLUMNS, type CanvasSpec } from './canvas.ts';
import type { ProcessNode, ProcessSpec } from './process.ts';

export const MAX_PROCESS_COLUMNS = MAX_COLUMNS;

export interface Placement {
  /** The node index of each box: the non-boundary nodes in spec order. */
  boxNode: number[];
  /** Per node index: its column, -1 for a boundary event. */
  column: number[];
  columns: number;
}

/** The flows between boxes that rank them; a boundary event's flow counts for its host, at that flow's place. */
function rankChildren(spec: ProcessSpec): number[][] {
  const index = new Map<string, number>();
  spec.nodes.forEach((n, i) => index.set(n.id, i));
  const children: number[][] = spec.nodes.map(() => []);
  for (const f of spec.flows) {
    if ((f.kind ?? 'sequence') !== 'sequence') continue;
    let from = index.get(f.from)!;
    const host = spec.nodes[from]!.attachedTo;
    if (host !== undefined) from = index.get(host)!;
    children[from]!.push(index.get(f.to)!);
  }
  return children;
}

/** The rank graph without back edges (depth first from each box in spec order), as successors per node. */
function acyclic(spec: ProcessSpec, boxNode: readonly number[]): number[][] {
  const children = rankChildren(spec);
  const kept: number[][] = spec.nodes.map(() => []);
  const state = new Uint8Array(spec.nodes.length); // 0 new, 1 on the current path, 2 finished
  for (const root of boxNode) {
    if (state[root] !== 0) continue;
    state[root] = 1;
    const stack = [{ node: root, next: 0 }];
    while (stack.length > 0) {
      const top = stack[stack.length - 1]!;
      const child = children[top.node]![top.next++];
      if (child === undefined) {
        state[top.node] = 2;
        stack.pop();
      } else if (state[child] !== 1) {
        kept[top.node]!.push(child);
        if (state[child] === 0) {
          state[child] = 1;
          stack.push({ node: child, next: 0 });
        }
      }
    }
  }
  return kept;
}

/** Column placement of a schema-valid spec; undefined when it needs more than `MAX_PROCESS_COLUMNS` columns. */
export function placeProcess(spec: ProcessSpec): Placement | undefined {
  const boxNode: number[] = [];
  spec.nodes.forEach((n, i) => {
    if (n.attachedTo === undefined) boxNode.push(i);
  });
  const next = acyclic(spec, boxNode);
  const waiting = spec.nodes.map(() => 0);
  for (const targets of next) for (const t of targets) waiting[t]!++;
  const laneIndex = new Map<string, number>();
  spec.lanes.forEach((l, i) => laneIndex.set(l.id, i));
  const column = spec.nodes.map(() => -1);
  const earliest = spec.nodes.map(() => 0);
  const taken = new Set<number>();
  let columns = 0;
  for (let placed = 0; placed < boxNode.length; placed++) {
    // the lowest-index node whose predecessors are all placed; one exists, the graph is acyclic
    const i = boxNode.find((k) => column[k] === -1 && waiting[k] === 0)!;
    const lane = laneIndex.get(spec.nodes[i]!.lane)!;
    let col = earliest[i]!;
    while (col < MAX_PROCESS_COLUMNS && taken.has(lane * MAX_PROCESS_COLUMNS + col)) col++;
    if (col >= MAX_PROCESS_COLUMNS) return undefined;
    taken.add(lane * MAX_PROCESS_COLUMNS + col);
    column[i] = col;
    columns = Math.max(columns, col + 1);
    for (const t of next[i]!) {
      waiting[t]!--;
      earliest[t] = Math.max(earliest[t]!, col + 1);
    }
  }
  return { boxNode, column, columns };
}

type Box = CanvasSpec['boxes'][number];
type Edge = NonNullable<CanvasSpec['edges']>[number];
type LegendEntry = NonNullable<CanvasSpec['legend']>[number];

/** Every legend entry the lowering can make, in the order they are listed. */
const LEGEND: readonly LegendEntry[] = [
  { id: 'k-success', color: 'green', label: 'Ends in success' },
  { id: 'k-failure', color: 'red', label: 'Ends in failure or error' },
  { id: 'k-person', color: 'blue', label: 'Done by a person' },
  { id: 'k-system', color: 'teal', label: 'Done by a system' },
  { id: 'k-sub', shape: 'box', strong: true, label: 'Subprocess' },
  { id: 'k-queue', shape: 'pill', label: 'Waits in a queue' },
  { id: 'k-rework', style: 'dashed', label: 'Goes back for rework' },
  { id: 'k-message', style: 'dotted', label: 'Message' },
  { id: 'k-exception', style: 'thick', label: 'Exception path (boundary event)' },
];

type Look = Pick<Box, 'shape' | 'label' | 'body' | 'color' | 'strong' | 'dashed'>;

/** The look of a node's box and the legend entry it uses, if any. */
function boxLook(n: ProcessNode): { look: Look; key?: string } {
  const text = n.label ?? '+';
  const sla = n.sla === undefined ? {} : { body: `SLA: ${n.sla}` };
  switch (n.type) {
    case 'start':
      return { look: { shape: 'circle', label: text } };
    case 'end':
      if (n.outcome === 'success')
        return { look: { shape: 'bullseye', label: text, color: 'green' }, key: 'k-success' };
      if (n.outcome === 'failure')
        return { look: { shape: 'bullseye', label: text, color: 'red' }, key: 'k-failure' };
      return { look: { shape: 'bullseye', label: text } };
    case 'error':
      return { look: { shape: 'bullseye', label: text, color: 'red' }, key: 'k-failure' };
    case 'task':
      return { look: { shape: 'rounded', label: text, ...sla } };
    case 'user-task':
      return { look: { shape: 'rounded', label: text, ...sla, color: 'blue' }, key: 'k-person' };
    case 'system-task':
      return { look: { shape: 'rounded', label: text, ...sla, color: 'teal' }, key: 'k-system' };
    case 'subprocess':
      return { look: { shape: 'box', label: text, ...sla, strong: true }, key: 'k-sub' };
    case 'xor':
      return { look: { shape: 'diamond', label: n.question ?? text } };
    case 'and':
      return { look: { shape: 'diamond', label: '+' } };
    case 'timer':
    case 'message':
      return {
        look: {
          shape: 'circle',
          label: text,
          ...(n.after === undefined ? {} : { body: `after ${n.after}` }),
        },
      };
    case 'queue':
      return { look: { shape: 'pill', label: text, dashed: true }, key: 'k-queue' };
  }
}

/** The arrow label of a boundary event: its own label, then what is special about it. */
function boundaryLabel(event: ProcessNode): string {
  const parts: string[] = [];
  if (event.after !== undefined) parts.push(`after ${event.after}`);
  if (event.interrupting === false) parts.push('continues');
  return parts.length ? `${event.label!} (${parts.join(', ')})` : event.label!;
}

/** How a `layout` spec was wrapped (png-scale contract 3.5). */
export interface Wrap {
  bands: number;
  /** The estimate meets `maxAspect` with `bands` bands. */
  met: boolean;
  links: number;
  /** Per canvas row: the lane index, -1 for a spacer row. */
  rowLane: number[];
  /** `linkFlow[n - 1]` = the flow index of link `n`. */
  linkFlow: number[];
}

export interface Lowered {
  canvas: CanvasSpec;
  boxNode: number[];
  columns: number;
  /** Present only when the spec has `layout`. */
  wrap?: Wrap;
}

/** At most this many bands: one spacer row between bands keeps 8 bands of 2 lanes inside the canvas's 24 rows. */
export const MAX_BANDS = 8;
/** Defensive: the out cells of a wrapped picture are at most 23 (`bands x lanes` under 24 rows). */
export const MAX_LINKS = 30;

export interface BandChoice {
  bands: number;
  met: boolean;
  /** The most bands that fit (K). */
  most: number;
}

/**
 * The band count of `columns` placement columns and `lanes` lanes for `maxAspect` (png-scale contract 3.2): the
 * smallest k in 1..K whose estimated width is at most maxAspect x its estimated height, else K (not met).
 */
export function chooseBands(columns: number, lanes: number, maxAspect: number): BandChoice {
  const most = Math.max(
    1,
    Math.min(MAX_BANDS, Math.floor(25 / (lanes + 1)), Math.floor(columns / 2)),
  );
  for (let k = 1; k <= most; k++) {
    const cols = k === 1 ? columns : Math.ceil(columns / k) + 2;
    const estW = 180 + 280 * cols;
    const estH = 300 + 140 * lanes * k + 64 * (k - 1);
    if (estW <= maxAspect * estH) return { bands: k, met: true, most };
  }
  return { bands: most, met: false, most };
}

/** The legend entry of the numbered link circles. */
const LINK_LEGEND: LegendEntry = {
  id: 'k-link',
  shape: 'circle',
  label: 'Continues at the same number',
};

/**
 * The canvas of a parsed process spec: one box per non-boundary node, one edge per flow at the same index. With
 * `layout`, the picture is wrapped into bands of lanes (png-scale contract 3).
 */
export function lowerProcess(spec: ProcessSpec): Lowered {
  const placed = placeProcess(spec);
  if (!placed) throw new Error('process spec is too wide: parseProcess refuses it');
  const flat = lowerFlat(spec, placed);
  if (spec.layout === undefined) return flat;
  const choice = chooseBands(placed.columns, spec.lanes.length, spec.layout.maxAspect);
  if (choice.bands === 1)
    return {
      ...flat,
      wrap: {
        bands: 1,
        met: choice.met,
        links: 0,
        rowLane: spec.lanes.map((_, i) => i),
        linkFlow: [],
      },
    };
  return lowerBanded(spec, placed, flat, choice);
}

/** Today's lowering: lanes are rows, placement columns are columns. */
function lowerFlat(spec: ProcessSpec, placed: Placement): Lowered {
  const { boxNode, column, columns } = placed;
  const index = new Map<string, number>();
  spec.nodes.forEach((n, i) => index.set(n.id, i));
  const used = new Set<string>();

  const boxes: Box[] = boxNode.map((i) => {
    const n = spec.nodes[i]!;
    const { look, key } = boxLook(n);
    if (key !== undefined) used.add(key);
    return { id: `n-${n.id}`, row: `lane-${n.lane}`, col: `c${column[i]}`, ...look };
  });

  const edges: Edge[] = spec.flows.map((f, k) => {
    const from = spec.nodes[index.get(f.from)!]!;
    const to = `n-${f.to}`;
    if (from.attachedTo !== undefined) {
      used.add('k-exception');
      return {
        id: `f${k}`,
        from: `n-${from.attachedTo}`,
        to,
        label: boundaryLabel(from),
        style: 'thick',
        tail: 'circle',
        exit: 's',
      };
    }
    const edge: Edge = { id: `f${k}`, from: `n-${from.id}`, to };
    if (f.label !== undefined) edge.label = f.label;
    if (f.kind === 'rework') {
      used.add('k-rework');
      edge.style = 'dashed';
    } else if (f.kind === 'message') {
      used.add('k-message');
      edge.style = 'dotted';
      edge.head = 'open';
    }
    return edge;
  });

  const legend = LEGEND.filter((l) => used.has(l.id)).map((l) => ({ ...l }));
  const canvas: CanvasSpec = {
    title: spec.title,
    ...(spec.takeaway === undefined ? {} : { takeaway: spec.takeaway }),
    rows: spec.lanes.map((l) => ({
      id: `lane-${l.id}`,
      label: l.label,
      ...(l.kind === 'system' ? { color: 'grey' as const } : {}),
    })),
    columns: Array.from({ length: columns }, (_, k) => ({ id: `c${k}` })),
    boxes,
    ...(edges.length ? { edges } : {}),
    ...(legend.length ? { legend } : {}),
  };
  return { canvas, boxNode, columns };
}

/**
 * Banded lowering (png-scale contract 3.3, 3.4): band b holds placement columns [bW, (b+1)W) in the canvas columns
 * c1..cW; c0 holds incoming link circles and c<W+1> outgoing ones. Lanes repeat per band, a spacer row before each
 * band b >= 1. A flow between bands becomes a numbered pair of link circles while cells are free (else a direct edge).
 * O(nodes + flows x lanes); every id is built from validated ids and indexes only.
 */
function lowerBanded(
  spec: ProcessSpec,
  placed: Placement,
  flat: Lowered,
  choice: BandChoice,
): Lowered {
  const k = choice.bands;
  const L = spec.lanes.length;
  const W = Math.ceil(placed.columns / k);
  const index = new Map<string, number>();
  spec.nodes.forEach((n, i) => index.set(n.id, i));
  const laneIndex = new Map<string, number>();
  spec.lanes.forEach((l, i) => laneIndex.set(l.id, i));
  const rowId = (b: number, li: number): string =>
    b === 0 ? `lane-${spec.lanes[li]!.id}` : `b${b}-lane-${spec.lanes[li]!.id}`;

  const base = flat.canvas;
  const rows: CanvasSpec['rows'] = [];
  const rowLane: number[] = [];
  for (let b = 0; b < k; b++) {
    if (b > 0) {
      rows.push({ id: `gap-${b}` });
      rowLane.push(-1);
    }
    base.rows.forEach((r, li) => {
      rows.push({ ...r, id: rowId(b, li) });
      rowLane.push(li);
    });
  }
  const columns = Array.from({ length: W + 2 }, (_, c) => ({ id: `c${c}` }));

  // band of every node: a box by its column, a boundary event by its host's
  const band = spec.nodes.map(() => 0);
  for (const i of placed.boxNode) band[i] = Math.floor(placed.column[i]! / W);
  spec.nodes.forEach((n, i) => {
    if (n.attachedTo !== undefined) band[i] = band[index.get(n.attachedTo)!]!;
  });
  const boxes: Box[] = base.boxes.map((box, j) => {
    const i = flat.boxNode[j]!;
    const c = placed.column[i]!;
    const b = band[i]!;
    return {
      ...box,
      row: rowId(b, laneIndex.get(spec.nodes[i]!.lane)!),
      col: `c${c - b * W + 1}`,
    };
  });

  // one link circle per cell: out cells in column c<W+1>, in cells in column c0, per band and lane
  const outTaken = new Uint8Array(k * L);
  const inTaken = new Uint8Array(k * L);
  const pick = (taken: Uint8Array, b: number, pref: number): number | undefined => {
    if (!taken[b * L + pref]) return pref;
    for (let d = 1; d < L; d++) {
      if (pref - d >= 0 && !taken[b * L + pref - d]) return pref - d;
      if (pref + d < L && !taken[b * L + pref + d]) return pref + d;
    }
    return undefined;
  };
  const baseEdges = base.edges ?? [];
  const edges: Edge[] = [];
  const second: Edge[] = [];
  const linkBoxes: Box[] = [];
  const linkFlow: number[] = [];
  spec.flows.forEach((f, fk) => {
    const edge = baseEdges[fk]!;
    let s = index.get(f.from)!;
    const host = spec.nodes[s]!.attachedTo;
    if (host !== undefined) s = index.get(host)!;
    const t = index.get(f.to)!;
    const sb = band[s]!;
    const tb = band[t]!;
    if (sb === tb || linkFlow.length >= MAX_LINKS) {
      edges.push(edge);
      return;
    }
    const outLane = pick(outTaken, sb, laneIndex.get(spec.nodes[s]!.lane)!);
    const inLane = pick(inTaken, tb, laneIndex.get(spec.nodes[t]!.lane)!);
    if (outLane === undefined || inLane === undefined) {
      edges.push(edge);
      return;
    }
    outTaken[sb * L + outLane] = 1;
    inTaken[tb * L + inLane] = 1;
    linkFlow.push(fk);
    const n = `${linkFlow.length}`;
    const out = `x${fk}-out`;
    const inn = `x${fk}-in`;
    linkBoxes.push(
      { id: out, row: rowId(sb, outLane), col: `c${W + 1}`, shape: 'circle', label: n },
      { id: inn, row: rowId(tb, inLane), col: 'c0', shape: 'circle', label: n },
    );
    edges.push({ ...edge, to: out });
    second.push({
      id: `f${fk}-in`,
      from: inn,
      to: edge.to,
      ...(edge.style === undefined ? {} : { style: edge.style }),
      ...(edge.head === undefined ? {} : { head: edge.head }),
    });
  });

  const legend = linkFlow.length ? [...(base.legend ?? []), { ...LINK_LEGEND }] : base.legend;
  const canvas: CanvasSpec = {
    ...base,
    rows,
    columns,
    boxes: [...boxes, ...linkBoxes],
    ...(base.edges ? { edges: [...edges, ...second] } : {}),
    ...(legend === undefined ? {} : { legend }),
  };
  return {
    canvas,
    boxNode: flat.boxNode,
    columns: flat.columns,
    wrap: { bands: k, met: choice.met, links: linkFlow.length, rowLane, linkFlow },
  };
}

const BOX_PATH = /^boxes\[(\d{1,6})\](?:\.(label|body))?$/;
const EDGE_PATH = /^edges\[(\d{1,6})\](\.label)?$/;
const ROW_PATH = /^rows\[(\d{1,6})\]\.label$/;
const ROOT = '(root)';

/** One canvas path as a process path; anything the lowering does not explain is `(root)`. */
function processPath(
  path: string,
  lowered: Lowered,
  spec: ProcessSpec,
  index: Map<string, number>,
) {
  if (path === 'title' || path === 'takeaway') return path;
  if (path === 'edges') return 'flows';
  const wrap = lowered.wrap;
  const box = BOX_PATH.exec(path);
  if (box) {
    const j = lowered.boxNode[Number(box[1])];
    const node = j === undefined ? undefined : spec.nodes[j];
    if (!node) {
      // a link circle (two per link, after the node boxes), its label or body: the flow it continues
      const flow = wrap?.linkFlow[Math.floor((Number(box[1]) - lowered.boxNode.length) / 2)];
      return Number(box[1]) >= lowered.boxNode.length && flow !== undefined
        ? `flows[${flow}]`
        : ROOT;
    }
    if (box[2] === undefined) return `nodes[${j}]`;
    if (box[2] === 'label')
      return `nodes[${j}].${node.type === 'xor' && node.question !== undefined ? 'question' : 'label'}`;
    if (node.sla !== undefined) return `nodes[${j}].sla`;
    return node.after !== undefined ? `nodes[${j}].after` : ROOT;
  }
  const edge = EDGE_PATH.exec(path);
  if (edge) {
    const k = Number(edge[1]);
    const flow = spec.flows[k];
    if (!flow) {
      // the second segment of a link (after one edge per flow), or its label: the flow it continues
      const linked = k >= spec.flows.length ? wrap?.linkFlow[k - spec.flows.length] : undefined;
      return linked === undefined ? ROOT : `flows[${linked}]`;
    }
    if (edge[2] === undefined) return `flows[${k}]`;
    const from = index.get(flow.from)!;
    return spec.nodes[from]!.attachedTo === undefined
      ? `flows[${k}].label`
      : `nodes[${from}].label`;
  }
  const row = ROW_PATH.exec(path);
  if (row) {
    // a wrapped picture repeats the lanes per band; a spacer row (-1) has no label of the spec
    const lane = wrap ? wrap.rowLane[Number(row[1])] : Number(row[1]);
    return lane !== undefined && lane >= 0 && lane < spec.lanes.length
      ? `lanes[${lane}].label`
      : ROOT;
  }
  return ROOT;
}

/** The canvas findings with process paths (and related paths); code, severity and hint stay, nothing is dropped. */
export function mapCanvasFindings(
  findings: readonly Finding[],
  lowered: Lowered,
  spec: ProcessSpec,
): Finding[] {
  const index = new Map<string, number>();
  spec.nodes.forEach((n, i) => index.set(n.id, i));
  const map = (p: string): string => processPath(p, lowered, spec, index);
  return findings.map((f) => ({
    code: f.code,
    severity: f.severity,
    path: map(f.path),
    ...(f.related === undefined ? {} : { related: f.related.map(map) }),
    hint: f.hint,
  }));
}

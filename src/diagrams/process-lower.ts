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

export interface Lowered {
  canvas: CanvasSpec;
  boxNode: number[];
  columns: number;
}

/** The canvas spec of a parsed process spec: one box per non-boundary node, one edge per flow at the same index. */
export function lowerProcess(spec: ProcessSpec): Lowered {
  const placed = placeProcess(spec);
  if (!placed) throw new Error('process spec is too wide: parseProcess refuses it');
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
  const box = BOX_PATH.exec(path);
  if (box) {
    const j = lowered.boxNode[Number(box[1])];
    const node = j === undefined ? undefined : spec.nodes[j];
    if (!node) return ROOT;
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
    if (!flow) return ROOT;
    if (edge[2] === undefined) return `flows[${k}]`;
    const from = index.get(flow.from)!;
    return spec.nodes[from]!.attachedTo === undefined
      ? `flows[${k}].label`
      : `nodes[${from}].label`;
  }
  const row = ROW_PATH.exec(path);
  if (row) return Number(row[1]) < spec.lanes.length ? `lanes[${Number(row[1])}].label` : ROOT;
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

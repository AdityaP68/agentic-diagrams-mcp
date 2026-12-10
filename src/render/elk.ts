// ELK layered layout + our own deterministic SVG writer. Pure (no fs, no DiagramError); worker-safe.
import ELKModule from 'elkjs/lib/elk.bundled.js';
import { isLarge, type Model, type Rankdir } from './model.ts';
import { components, mayPack, shelfPack, tooElongated } from './pack.ts';
import type { Laid } from './paint/laid.ts';
import { placeLabels } from './canvas/labels.ts';
import { drawSvg } from './paint/paint.ts';
import { FONT_SIZE } from './theme.ts';

interface ElkEngine {
  layout(graph: unknown): Promise<unknown>;
}
// CJS module: under native ESM the default import is module.exports (the class); some loaders add .default.
const ELK = ((ELKModule as unknown as { default?: unknown }).default ??
  ELKModule) as unknown as new () => ElkEngine;

interface ElkNode {
  id: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  children?: ElkNode[];
  edges?: ElkEdge[];
  labels?: { text: string; width: number; height: number; x?: number; y?: number }[];
  layoutOptions?: Record<string, string>;
}
interface ElkEdge {
  id: string;
  sources: string[];
  targets: string[];
  labels?: { text: string; width: number; height: number; x?: number; y?: number }[];
  sections?: {
    startPoint: { x: number; y: number };
    endPoint: { x: number; y: number };
    bendPoints?: { x: number; y: number }[];
  }[];
}

const LINE_H = Math.round(FONT_SIZE * 1.3);
const DIRECTION: Record<Rankdir, string> = { TB: 'DOWN', LR: 'RIGHT', BT: 'UP', RL: 'LEFT' };

/** ELK applies a compound node's minimum size in layout space, i.e. transposed for vertical directions. */
function minSize(w: number, h: number, rankdir: Rankdir): string {
  return rankdir === 'TB' || rankdir === 'BT' ? `(${h},${w})` : `(${w},${h})`;
}

/** C17: draw mode, and at least one edge with a label or a crow's-foot end. */
function thorough(m: Model): boolean {
  if (m.draw === undefined) return false;
  return m.edges.some(
    (e) =>
      e.label !== undefined ||
      (e.head ?? '').startsWith('crow-') ||
      (e.tail ?? '').startsWith('crow-'),
  );
}

/** The ELK input graph (also saved next to the render as the engine source). */
export function buildElkGraph(m: Model, rankdir: Rankdir): ElkNode {
  const k = m.theme.tokens;
  const pad = k.layout.groupPad;
  const head = k.layout.groupHead;
  const kids = new Map<string | undefined, ElkNode[]>();
  const push = (parent: string | undefined, node: ElkNode) => {
    const list = kids.get(parent);
    if (list) list.push(node);
    else kids.set(parent, [node]);
  };
  m.nodes.forEach((nd, i) => push(nd.group, { id: `n${i}`, width: nd.width, height: nd.height }));
  const groupNodes = new Map<string, ElkNode>();
  m.groups.forEach((gr, i) => {
    const node: ElkNode = {
      id: `g${i}`,
      layoutOptions: {
        'elk.padding': `[top=${head},left=${pad},bottom=${pad},right=${pad}]`,
        // ELK does not size compound nodes to their label: reserve the label width explicitly
        'elk.nodeSize.constraints': 'MINIMUM_SIZE',
        'elk.nodeSize.minimum': minSize(Math.ceil(gr.label.width) + 2 * pad, head + pad, rankdir),
      },
      labels: [{ text: gr.label.lines[0] ?? '', width: gr.label.width, height: LINE_H }],
    };
    groupNodes.set(gr.id, node);
    push(gr.parent, node);
  });
  for (const [groupId, node] of groupNodes) {
    const c = kids.get(groupId);
    if (c) node.children = c;
  }
  return {
    id: 'root',
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': DIRECTION[rankdir],
      'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
      'elk.json.edgeCoords': 'ROOT',
      'elk.randomSeed': '1',
      'elk.spacing.nodeNode': String(k.layout.nodeGap),
      'elk.layered.spacing.nodeNodeBetweenLayers': '48',
      'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
      // flat graphs: an edge back to an earlier node (a feedback arrow) is the one that is reversed, so layers keep
      // input order. Not with groups: INCLUDE_CHILDREN numbers each nesting level from 0, so model order compares
      // across levels and turns forward edges into feedback edges (an acyclic grouped graph drew right to left).
      ...(m.groups.length === 0 ? { 'elk.layered.cycleBreaking.strategy': 'MODEL_ORDER' } : {}),
      'elk.edgeRouting': isLarge(m) ? 'POLYLINE' : 'ORTHOGONAL',
      // draw mode with labelled or crow-ended edges: more crossing-minimisation restarts (R6: LEDGER 6 crossings at 7, 1 at
      // 30; no other sheet changes). C17: every other graph keeps 7 (1 when large), so unlabelled analyzer pictures keep bytes.
      'elk.layered.thoroughness': isLarge(m) ? '1' : thorough(m) ? '30' : '7',
    },
    children: kids.get(undefined) ?? [],
    edges: m.edges.map((e) => ({
      id: `e${e.index}`,
      sources: [`n${e.source}`],
      targets: [`n${e.target}`],
      ...(e.label
        ? {
            labels: [
              {
                text: e.label.lines.join(' '),
                width: Math.ceil(e.label.width) + 6,
                height: e.label.height + 2,
              },
            ],
          }
        : {}),
    })),
  };
}

export async function layoutElk(
  m: Model,
  rankdir: Rankdir,
): Promise<{ svg: string; source: string; unattachedLabels: number }> {
  const r = await layoutElkLaid(m, rankdir);
  return { svg: drawSvg(m, r.laid), source: r.source, unattachedLabels: r.unattachedLabels };
}

/** The layout alone: the engine-neutral tree the painter reads (also the seam of `geometry.ts`). */
export async function layoutElkLaid(
  m: Model,
  rankdir: Rankdir,
): Promise<{ laid: Laid; source: string; unattachedLabels: number }> {
  const input = buildElkGraph(m, rankdir);
  const source = JSON.stringify(input, null, 2) + '\n';
  const elk = new ELK();
  const laid = (await elk.layout(JSON.parse(source))) as ElkNode;
  const done = (l: Laid): { laid: Laid; unattachedLabels: number } =>
    m.draw !== undefined ? reattachLabels(m, l) : { laid: l, unattachedLabels: 0 };
  if (!mayPack(m, 'elk') || !tooElongated(laid.width ?? 0, laid.height ?? 0))
    return { ...done(toLaid(laid)), source };
  const parts = components(m);
  if (parts.length < 2) return { ...done(toLaid(laid)), source };
  const packed = await packElk(input, parts, elk);
  return { ...done(packed.laid), source: packed.source };
}

/**
 * R5, draw mode only: an edge label that is not attached to its own route (12 px of it, 3 px clear of every other route,
 * nearer its own route than any other, 4 px clear of every node, off every other label) moves to the first free place along
 * its route; a label that already is attached keeps ELK's place, so those bytes do not change.
 */
/** The most candidate places the pass may try in all (steps, not time: the same picture on every run). */
const REATTACH_BUDGET = 30_000;

function reattachLabels(m: Model, laid: Laid): { laid: Laid; unattachedLabels: number } {
  const labelled = laid.edges.filter((e) => e.label !== undefined).length;
  if (labelled === 0) return { laid, unattachedLabels: 0 };
  const byIndex = new Map(laid.edges.map((e, i) => [e.index, i] as const));
  const edges = m.edges.map((_, k) => laid.edges[byIndex.get(k) ?? -1]);
  const labelOf = (k: number) => edges[k]?.label;
  const placed = placeLabels({
    width: laid.width,
    height: laid.height,
    margin: 0,
    boxes: [],
    solids: laid.nodes,
    edges: edges.map((e) => ({
      points: (e?.pts ?? []).map((p): [number, number] => [p.x, p.y]),
      head: false,
      tail: false,
    })),
    sizes: edges.map((e, k) => {
      const l = labelOf(k);
      return e && l ? { w: l.width, h: l.height } : undefined;
    }),
    keep: edges.map((e, k) => {
      const l = labelOf(k);
      return e && l ? { x: l.x, y: l.y, w: l.width, h: l.height } : undefined;
    }),
    rowLines: [],
    colLines: [],
    laneRows: [],
    laneCols: [],
    clamp: true,
    budget: REATTACH_BUDGET,
  });
  return {
    laid: {
      ...laid,
      edges: laid.edges.map((e) => {
        const p = placed[e.index];
        return e.label && p ? { ...e, label: { ...e.label, x: p.x, y: p.y } } : e;
      }),
    },
    unattachedLabels: placed.filter((p) => p?.overlap === true).length,
  };
}

/**
 * Lays out every component alone (same options) and packs the results into rows. Ids stay those of the full graph,
 * so the SVG writer draws the combined root as usual. The source is the list of component graphs.
 */
async function packElk(
  input: ElkNode,
  parts: string[][],
  elk: ElkEngine,
): Promise<{ laid: Laid; source: string }> {
  const partOf = new Map<string, number>();
  parts.forEach((units, pi) => units.forEach((u) => partOf.set(u, pi)));
  // the unit (top-level child) of every node, to send each edge to its component
  const unitOfNode = new Map<string, string>();
  const mark = (node: ElkNode, unit: string) => {
    for (const c of node.children ?? []) {
      unitOfNode.set(c.id, unit);
      mark(c, unit);
    }
  };
  const kids: ElkNode[][] = parts.map(() => []);
  const edges: ElkEdge[][] = parts.map(() => []);
  for (const c of input.children ?? []) {
    unitOfNode.set(c.id, c.id);
    mark(c, c.id);
    // a top-level group without nodes belongs to no component: draw it with the first one
    kids[partOf.get(c.id) ?? 0]!.push(c);
  }
  for (const e of input.edges ?? []) edges[partOf.get(unitOfNode.get(e.sources[0]!)!)!]!.push(e);
  const inputs: ElkNode[] = parts.map((_, pi) => ({
    id: 'root',
    layoutOptions: input.layoutOptions,
    children: kids[pi]!,
    edges: edges[pi]!,
  }));
  const source = JSON.stringify({ id: 'packed', components: inputs }, null, 2) + '\n';
  const laidParts: ElkNode[] = [];
  for (const one of JSON.parse(source).components as ElkNode[])
    laidParts.push((await elk.layout(one)) as ElkNode);
  const packed = shelfPack(
    laidParts.map((lp, pi) => ({
      width: lp.width ?? 0,
      height: lp.height ?? 0,
      single: parts[pi]!.length === 1 && parts[pi]![0]!.startsWith('n'),
      order: pi,
    })),
  );
  const root: ElkNode = {
    id: 'root',
    width: packed.width,
    height: packed.height,
    children: [],
    edges: [],
  };
  laidParts.forEach((lp, pi) => {
    const { x: dx, y: dy } = packed.offsets[pi]!;
    const at = <P extends { x?: number; y?: number }>(p: P): P => ({
      ...p,
      x: (p.x ?? 0) + dx,
      y: (p.y ?? 0) + dy,
    });
    for (const c of lp.children ?? []) root.children!.push(at(c));
    for (const e of lp.edges ?? [])
      root.edges!.push({
        ...e,
        ...(e.labels ? { labels: e.labels.map(at) } : {}),
        ...(e.sections
          ? {
              sections: e.sections.map((sec) => ({
                startPoint: at(sec.startPoint),
                endPoint: at(sec.endPoint),
                ...(sec.bendPoints ? { bendPoints: sec.bendPoints.map(at) } : {}),
              })),
            }
          : {}),
      });
  });
  // drawSvg writes edges in model order, as in the single layout
  root.edges!.sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)));
  return { laid: toLaid(root), source };
}

/** The engine-neutral tree of a laid-out ELK graph: absolute boxes, routes and label boxes (same arithmetic as before). */
function toLaid(root: ElkNode): Laid {
  const groups: Laid['groups'] = [];
  const nodes: Laid['nodes'] = [];
  const walk = (node: ElkNode, ox: number, oy: number) => {
    for (const c of node.children ?? []) {
      const x = ox + (c.x ?? 0);
      const y = oy + (c.y ?? 0);
      const box = { index: Number(c.id.slice(1)), x, y, w: c.width ?? 0, h: c.height ?? 0 };
      if (c.id.startsWith('g')) {
        groups.push(box);
        walk(c, x, y);
      } else nodes.push(box);
    }
  };
  walk(root, 0, 0);
  const edges: Laid['edges'] = [];
  for (const e of root.edges ?? []) {
    const s = e.sections?.[0];
    if (!s) continue;
    const lab = e.labels?.[0];
    edges.push({
      index: Number(e.id.slice(1)),
      kind: 'poly',
      pts: [s.startPoint, ...(s.bendPoints ?? []), s.endPoint],
      ...(lab
        ? { label: { x: lab.x ?? 0, y: lab.y ?? 0, width: lab.width, height: lab.height } }
        : {}),
    });
  }
  return { width: root.width ?? 0, height: root.height ?? 0, groups, nodes, edges };
}

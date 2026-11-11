// transform_graph operations: collapse by folder, filter, focus (k hops), transitive reduction. Each takes a
// Graph IR and returns a new one plus counts; inputs are never mutated. Deterministic (nodes by id, edges by
// (source, target) in code-unit order), linear apart from the bitset reduction.
import { DiagramError } from '../errors.ts';
import type { Graph, GraphEdge, GraphNode } from '../ir/schema.ts';
import { inDrawMode } from '../ir/draw-mode.ts';
import { compileGlobs } from './glob.ts';
import { stronglyConnected } from './scc.ts';
import { buildView, cmpId, edgePasses } from './view.ts';

type Scalar = string | number | boolean | null;

export interface OpStats {
  op: string;
  nodesBefore: number;
  nodesAfter: number;
  edgesBefore: number;
  edgesAfter: number;
  [k: string]: unknown;
}
export interface OpResult {
  graph: Graph;
  stats: OpStats;
}

const RESERVED = ['ext:', 'unresolved:'];
export const isPreserved = (n: GraphNode): boolean =>
  n.unresolved === true ||
  n.kind === 'package' ||
  n.kind === 'unresolved' ||
  RESERVED.some((p) => n.id.startsWith(p));

const num = (v: Scalar | undefined): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : 0;

/** Weight of an edge: its `attrs.count` when that is a positive safe integer, else 1. */
export const edgeWeight = (e: { attrs: Record<string, Scalar> }): number => {
  const c = e.attrs.count;
  return typeof c === 'number' && Number.isSafeInteger(c) && c > 0 ? c : 1;
};

/** Sum of two weights, never past the largest safe integer (a label and a count stay exact, or are at the limit). */
export const addWeights = (a: number, b: number): number =>
  a >= Number.MAX_SAFE_INTEGER - b ? Number.MAX_SAFE_INTEGER : a + b;

function stats(op: string, a: Graph, b: Graph, extra: Record<string, unknown> = {}): OpStats {
  return {
    op,
    nodesBefore: a.nodes.length,
    nodesAfter: b.nodes.length,
    edgesBefore: a.edges.length,
    edgesAfter: b.edges.length,
    ...extra,
  };
}

/**
 * Draw items that did not survive an operation. Only for an input in draw mode (the result then carries
 * `droppedDraw`; other inputs keep their stats as they were). Notes whose target is gone are removed, and a notes
 * list that becomes empty is removed; the rest of the graph `draw` stays as it is.
 */
export function settleDraw(
  before: Graph,
  after: Graph,
): { graph: Graph; extra: { droppedDraw?: number } } {
  if (!inDrawMode(before)) return { graph: after, extra: {} };
  let dropped = 0;
  for (const n of before.nodes) if (n.draw) dropped++;
  for (const n of after.nodes) if (n.draw) dropped--;
  for (const e of before.edges) if (e.draw) dropped++;
  for (const e of after.edges) if (e.draw) dropped--;
  let graph = after;
  const notes = before.draw?.notes;
  if (before.draw && notes) {
    const targets = new Set<string>();
    for (const n of after.nodes) targets.add(n.id);
    for (const x of after.groups) targets.add(x.id);
    const edgeIds = new Set<string>();
    for (const e of after.edges) if (e.id !== undefined) edgeIds.add(e.id);
    const kept = notes.filter(
      (x) =>
        (x.on === undefined || targets.has(x.on)) && (x.edge === undefined || edgeIds.has(x.edge)),
    );
    dropped += notes.length - kept.length;
    const { notes: _notes, ...rest } = before.draw;
    void _notes;
    graph = { ...after, draw: kept.length ? { ...rest, notes: kept } : rest };
  }
  return { graph, extra: { droppedDraw: dropped } };
}

const sortNodes = (ns: GraphNode[]): GraphNode[] => ns.sort((a, b) => cmpId(a.id, b.id));
const sortEdges = (es: GraphEdge[]): GraphEdge[] =>
  es.sort(
    (a, b) =>
      cmpId(a.source, b.source) || cmpId(a.target, b.target) || cmpId(a.kind ?? '', b.kind ?? ''),
  );

/** Groups still needed: those holding a kept node, plus all their ancestors. */
function prunedGroups(g: Graph, nodes: GraphNode[]): Graph['groups'] {
  const byId = new Map(g.groups.map((x) => [x.id, x]));
  const keep = new Set<string>();
  for (const n of nodes) {
    let cur = n.group;
    while (cur !== undefined && !keep.has(cur)) {
      keep.add(cur);
      cur = byId.get(cur)?.parent;
    }
  }
  return g.groups.filter((x) => keep.has(x.id));
}

// ---- collapse -----------------------------------------------------------------------------------

export interface CollapseOptions {
  by: 'path' | 'group';
  depth: number;
}

export function collapse(g: Graph, o: CollapseOptions): OpResult {
  const groupById = new Map(g.groups.map((x) => [x.id, x]));
  const chainCache = new Map<string, string[]>();
  const chainOf = (gid: string): string[] => {
    let c = chainCache.get(gid);
    if (c) return c;
    c = [];
    let cur: string | undefined = gid;
    for (let i = 0; cur !== undefined && i < 64; i++) {
      c.push(cur);
      cur = groupById.get(cur)?.parent;
    }
    c.reverse();
    chainCache.set(gid, c);
    return c;
  };
  /** The folder a node collapses into, or undefined when it stays as it is. */
  const folderOf = (n: GraphNode): { id: string; label: string } | undefined => {
    if (isPreserved(n)) return undefined;
    if (o.by === 'path') {
      const slash = n.id.lastIndexOf('/');
      if (slash < 0) return undefined;
      const segs = n.id.slice(0, slash).split('/');
      const folder = segs.slice(0, o.depth).join('/');
      return { id: folder, label: segs[Math.min(o.depth, segs.length) - 1] ?? folder };
    }
    if (n.group === undefined) return undefined;
    const chain = chainOf(n.group);
    const id = chain[Math.min(o.depth, chain.length) - 1]!;
    return { id, label: groupById.get(id)?.label ?? id };
  };

  const preservedIds = new Set<string>();
  for (const n of g.nodes) if (!folderOf(n)) preservedIds.add(n.id);
  const newId = (n: GraphNode): string => {
    const f = folderOf(n);
    if (!f) return n.id;
    return preservedIds.has(f.id) ? `${f.id}/` : f.id; // a file named like the folder keeps its id
  };

  const folders = new Map<
    string,
    { label: string; files: number; loc: number; internal: number }
  >();
  const map = new Map<string, string>();
  const out: GraphNode[] = [];
  for (const n of g.nodes) {
    const id = newId(n);
    map.set(n.id, id);
    const f = folderOf(n);
    if (!f) {
      // the result has no groups (folders are nodes): a kept node must not point at a group that is gone
      const { group: _group, ...ungrouped } = n;
      void _group;
      out.push(ungrouped);
      continue;
    }
    const acc = folders.get(id) ?? { label: f.label, files: 0, loc: 0, internal: 0 };
    acc.files++;
    acc.loc += num(n.attrs.loc);
    folders.set(id, acc);
  }

  interface Acc {
    count: number;
    kinds: Set<string>;
    unresolved: number;
    total: number;
    typeOnly: number;
    dynamic: number;
    reexport: number;
    reason?: string;
  }
  const edgeAcc = new Map<string, Acc & { source: string; target: string }>();
  // self-loops on nodes that stay as they are (no folder to hold them): counted, never dropped
  let keptSelfLoops = 0;
  for (const e of g.edges) {
    const s = map.get(e.source)!;
    const t = map.get(e.target)!;
    const weight = edgeWeight(e);
    if (s === t) {
      const f = folders.get(s);
      if (f) f.internal = addWeights(f.internal, weight);
      else keptSelfLoops = addWeights(keptSelfLoops, weight);
      continue;
    }
    const key = `${s}\u0000${t}`;
    let a = edgeAcc.get(key);
    if (!a) {
      a = {
        source: s,
        target: t,
        count: 0,
        kinds: new Set(),
        unresolved: 0,
        total: 0,
        typeOnly: 0,
        dynamic: 0,
        reexport: 0,
      };
      edgeAcc.set(key, a);
    }
    a.count = addWeights(a.count, weight);
    a.total++;
    a.kinds.add(e.kind ?? '');
    if (e.unresolved) {
      a.unresolved++;
      a.reason ??= e.reason;
    }
    if (e.attrs.typeOnly === true) a.typeOnly++;
    if (e.attrs.dynamic === true) a.dynamic++;
    if (e.attrs.reexport === true) a.reexport++;
  }

  for (const [id, f] of [...folders.entries()].sort((a, b) => cmpId(a[0], b[0]))) {
    out.push({
      id,
      label: f.label,
      kind: 'folder',
      attrs: { files: f.files, loc: f.loc, internalEdges: f.internal, collapsed: true },
    });
  }
  const edges: GraphEdge[] = [...edgeAcc.values()].map((a) => {
    const kinds = [...a.kinds];
    const attrs: Record<string, Scalar> = { count: a.count };
    if (a.typeOnly === a.total) attrs.typeOnly = true;
    if (a.dynamic === a.total) attrs.dynamic = true;
    if (a.reexport > 0) attrs.reexport = true;
    if (a.unresolved > 0 && a.unresolved < a.total) attrs.unresolvedCount = a.unresolved;
    const kind = kinds.length === 1 ? kinds[0] : 'mixed';
    return {
      source: a.source,
      target: a.target,
      ...(kind ? { kind } : {}),
      attrs,
      ...(a.unresolved === a.total
        ? { unresolved: true, ...(a.reason ? { reason: a.reason } : {}) }
        : {}),
    };
  });

  const built: Graph = {
    ...g,
    nodes: sortNodes(out),
    edges: sortEdges(edges),
    groups: [],
    meta: { ...g.meta, collapsedBy: o.by, collapseDepth: o.depth },
  };
  const { graph, extra } = settleDraw(g, built);
  return {
    graph,
    stats: stats('collapse', g, graph, {
      folders: folders.size,
      internalEdges: [...folders.values()].reduce((a, f) => addWeights(a, f.internal), 0),
      ...(keptSelfLoops > 0 ? { keptSelfLoops } : {}),
      ...extra,
    }),
  };
}

// ---- filter -------------------------------------------------------------------------------------

export interface FilterOptions {
  include?: string[];
  exclude?: string[];
  nodeKinds?: string[];
  excludeNodeKinds?: string[];
  edgeKinds?: string[];
  excludeEdgeKinds?: string[];
  hideExternals?: boolean;
  hideUnresolved?: boolean;
  excludeTypeOnly?: boolean;
  dropIsolated?: boolean;
}

export function filter(g: Graph, o: FilterOptions, check: () => void = () => undefined): OpResult {
  let inc: { test(s: string): boolean } | undefined;
  let exc: { test(s: string): boolean } | undefined;
  try {
    inc = o.include?.length ? compileGlobs(o.include) : undefined;
    exc = o.exclude?.length ? compileGlobs(o.exclude) : undefined;
  } catch (e) {
    throw new DiagramError('INVALID_INPUT', `invalid glob: ${(e as Error).message}`, {
      path: 'operations',
    });
  }
  const kinds = o.nodeKinds ? new Set(o.nodeKinds) : undefined;
  const xkinds = o.excludeNodeKinds ? new Set(o.excludeNodeKinds) : undefined;
  const keepNode = (n: GraphNode): boolean => {
    check();
    if (inc && !inc.test(n.id)) return false;
    if (exc?.test(n.id)) return false;
    if (kinds && !kinds.has(n.kind ?? '')) return false;
    if (xkinds?.has(n.kind ?? '')) return false;
    if (o.hideExternals && (n.kind === 'package' || n.id.startsWith('ext:'))) return false;
    if (o.hideUnresolved && n.unresolved === true) return false;
    return true;
  };
  let nodes = g.nodes.filter(keepNode);
  const ids = new Set(nodes.map((n) => n.id));
  const ek = o.edgeKinds ? new Set(o.edgeKinds) : undefined;
  const xek = o.excludeEdgeKinds ? new Set(o.excludeEdgeKinds) : undefined;
  let edges = g.edges.filter(
    (e) =>
      ids.has(e.source) &&
      ids.has(e.target) &&
      (!ek || ek.has(e.kind ?? '')) &&
      !xek?.has(e.kind ?? '') &&
      !(o.hideUnresolved && e.unresolved === true) &&
      !(o.excludeTypeOnly && e.attrs.typeOnly === true),
  );
  if (o.dropIsolated) {
    const touched = new Set<string>();
    for (const e of edges) {
      touched.add(e.source);
      touched.add(e.target);
    }
    nodes = nodes.filter((n) => touched.has(n.id));
    const keep = new Set(nodes.map((n) => n.id));
    edges = edges.filter((e) => keep.has(e.source) && keep.has(e.target));
  }
  const built: Graph = {
    ...g,
    nodes: sortNodes([...nodes]),
    edges: sortEdges([...edges]),
    groups: [],
  };
  built.groups = prunedGroups(g, built.nodes);
  const { graph, extra } = settleDraw(g, built);
  return { graph, stats: stats('filter', g, graph, extra) };
}

// ---- focus --------------------------------------------------------------------------------------

export interface FocusOptions {
  node: string;
  hops: number;
  direction: 'in' | 'out' | 'both';
}

export function focus(g: Graph, o: FocusOptions): OpResult {
  const v = buildView(g);
  const start = v.index.get(o.node);
  if (start === undefined) {
    const near = v.ids.filter((x) => x.includes(o.node)).slice(0, 5);
    throw new DiagramError('INVALID_INPUT', `unknown node "${o.node.slice(0, 120)}"`, {
      path: 'operations.node',
      expected: 'the id of a node in the graph',
      ...(near.length ? { hint: `similar ids: ${near.join(', ')}` } : {}),
    });
  }
  const dist = new Int32Array(v.n).fill(-1);
  const q: number[] = [start];
  dist[start] = 0;
  for (let h = 0; h < q.length; h++) {
    const u = q[h]!;
    if (dist[u]! >= o.hops) continue;
    const lists: [Int32Array, Int32Array][] = [];
    if (o.direction !== 'in') lists.push([v.outStart, v.outTo]);
    if (o.direction !== 'out') lists.push([v.inStart, v.inFrom]);
    for (const [s, t] of lists)
      for (let e = s[u]!; e < s[u + 1]!; e++) {
        const w = t[e]!;
        if (dist[w] === -1) {
          dist[w] = dist[u]! + 1;
          q.push(w);
        }
      }
  }
  const keep = new Set(q.map((i) => v.ids[i]!));
  const nodes = sortNodes(g.nodes.filter((n) => keep.has(n.id)));
  const edges = sortEdges(g.edges.filter((e) => keep.has(e.source) && keep.has(e.target)));
  const built: Graph = {
    ...g,
    nodes,
    edges,
    groups: [],
    meta: { ...g.meta, focus: o.node, focusHops: o.hops },
  };
  built.groups = prunedGroups(g, nodes);
  const { graph, extra } = settleDraw(g, built);
  return {
    graph,
    stats: stats('focus', g, graph, {
      centre: o.node,
      hops: o.hops,
      direction: o.direction,
      ...extra,
    }),
  };
}

// ---- transitive reduction -------------------------------------------------------------------------

export const MAX_REDUCE_COMPONENTS = 20_000;

export interface ReduceOptions {
  /** Only edges of these kinds are considered (others are always kept). */
  edgeKinds?: string[];
}

/**
 * Transitive reduction. On a DAG: an edge u->v is removed when another path u->...->v exists. On a graph with
 * cycles the reduction is not unique, so it is defined on the SCC condensation: every edge inside a strongly
 * connected component is kept, and an edge between two components is removed when the condensation has a longer
 * path between them (all parallel edges between the same two components go together). Unresolved edges, and
 * edges of kinds outside `edgeKinds`, are never removed.
 */
export function reduce(g: Graph, o: ReduceOptions, check: () => void): OpResult {
  const kinds = o.edgeKinds ? new Set(o.edgeKinds) : undefined;
  const considered = (e: GraphEdge): boolean =>
    e.unresolved !== true && edgePasses(e, kinds ? { kinds } : undefined);
  const view = buildView({ ...g, edges: g.edges.filter(considered) });
  const comps = stronglyConnected(view);
  const C = comps.members.length;
  if (C > MAX_REDUCE_COMPONENTS)
    throw new DiagramError(
      'LIMIT_EXCEEDED',
      `reduction supports at most ${MAX_REDUCE_COMPONENTS} components`,
      {
        expected: `<= ${MAX_REDUCE_COMPONENTS}`,
        got: C,
        hint: 'filter or collapse the graph first',
      },
    );

  // condensation adjacency (deduplicated)
  const succ: number[][] = Array.from({ length: C }, () => []);
  {
    const seen = new Set<number>();
    for (let u = 0; u < view.n; u++)
      for (let e = view.outStart[u]!; e < view.outStart[u + 1]!; e++) {
        const cu = comps.comp[u]!;
        const cv = comps.comp[view.outTo[e]!]!;
        if (cu === cv) continue;
        const k = cu * C + cv;
        if (seen.has(k)) continue;
        seen.add(k);
        succ[cu]!.push(cv);
      }
  }
  // topological order (Kahn, smallest component index first among the ready ones: deterministic)
  const indeg = new Int32Array(C);
  for (const s of succ) for (const t of s) indeg[t]!++;
  const order: number[] = [];
  const ready: number[] = [];
  for (let c = 0; c < C; c++) if (indeg[c] === 0) ready.push(c);
  for (let h = 0; h < ready.length; h++) {
    const c = ready[h]!;
    order.push(c);
    for (const t of succ[c]!) if (--indeg[t]! === 0) ready.push(t);
  }
  const pos = new Int32Array(C);
  order.forEach((c, i) => (pos[c] = i));

  const words = (C + 31) >>> 5;
  const reach = new Array<Uint32Array>(C);
  const redundant = new Set<number>(); // cu * C + cv
  for (let i = C - 1; i >= 0; i--) {
    if (i % 256 === 0) check();
    const c = order[i]!;
    const R = new Uint32Array(words);
    const targets = [...succ[c]!].sort((a, b) => pos[a]! - pos[b]!);
    for (const t of targets) {
      if (R[t! >>> 5]! & (1 << (t! & 31))) {
        redundant.add(c * C + t);
        continue;
      }
      const rt = reach[t]!;
      for (let w = 0; w < words; w++) R[w]! |= rt[w]!;
      R[t! >>> 5]! |= 1 << (t! & 31);
    }
    reach[c] = R;
  }

  const idx = view.index;
  let removed = 0;
  const edges = g.edges.filter((e) => {
    if (!considered(e)) return true;
    const u = idx.get(e.source);
    const w = idx.get(e.target);
    if (u === undefined || w === undefined) return true;
    const cu = comps.comp[u]!;
    const cw = comps.comp[w]!;
    if (cu === cw) return true;
    if (redundant.has(cu * C + cw)) {
      removed++;
      return false;
    }
    return true;
  });
  const built: Graph = { ...g, edges: sortEdges([...edges]), nodes: sortNodes([...g.nodes]) };
  const { graph, extra } = settleDraw(g, built);
  return {
    graph,
    stats: stats('reduce', g, graph, {
      removedEdges: removed,
      components: C,
      cyclicComponents: comps.cyclic.filter(Boolean).length,
      ...extra,
    }),
  };
}

// query_graph algorithms over the adjacency view: cycles/SCCs, fan-in/out, shortest paths, orphans,
// reachability, layer rules. Deterministic (ids in code-unit order), bounded (every list has a limit and reports
// truncation), pure apart from the cooperative `check()` deadline callback.
import { DiagramError } from '../errors.ts';
import type { Graph } from '../ir/schema.ts';
import { compileGlobs } from './glob.ts';
import { backEdges, shortestCycle, stronglyConnected } from './scc.ts';
import { buildView, cmpId, edgeCount, inDeg, outDeg, type EdgeFilter, type View } from './view.ts';

export interface Limits {
  /** Maximum list entries returned per list. */
  limit: number;
  /** Maximum members listed per component. */
  maxMembers: number;
}

export interface QueryContext {
  graph: Graph;
  filter?: EdgeFilter;
  check: () => void;
}

/** The adjacency view, built under the call's deadline. */
function view(ctx: QueryContext): View {
  const v = buildView(ctx.graph, ctx.filter);
  ctx.check();
  return v;
}

const bounded = <T>(xs: T[], n: number): { items: T[]; truncated: boolean; total: number } => ({
  items: xs.slice(0, n),
  truncated: xs.length > n,
  total: xs.length,
});

function node(v: View, id: string, param: string): number {
  const i = v.index.get(id);
  if (i !== undefined) return i;
  const near = v.ids.filter((x) => x.includes(id)).slice(0, 5);
  throw new DiagramError('INVALID_INPUT', `unknown node "${id.slice(0, 120)}"`, {
    path: param,
    expected: 'the id of a node in the graph',
    ...(near.length ? { hint: `similar ids: ${near.join(', ')}` } : {}),
  });
}

// ---- cycles and SCCs ----------------------------------------------------------------------------

export interface SccReport {
  size: number;
  members: string[];
  membersTruncated: boolean;
  cyclic: boolean;
  /** DFS back edges (removing them makes the component acyclic). Only for cyclic components. */
  backEdges?: { source: string; target: string }[];
  backEdgesTruncated?: boolean;
  /** A shortest cycle through the smallest member (first node repeated at the end). */
  cycle?: string[];
}

function sccReport(
  v: View,
  comps: ReturnType<typeof stronglyConnected>,
  ci: number,
  lim: Limits,
): SccReport {
  const m = comps.members[ci]!;
  const members = bounded(
    m.map((i) => v.ids[i]!),
    lim.maxMembers,
  );
  const report: SccReport = {
    size: m.length,
    members: members.items,
    membersTruncated: members.truncated,
    cyclic: comps.cyclic[ci]!,
  };
  if (comps.cyclic[ci]) {
    const be = bounded(
      backEdges(v, comps, ci).map(([a, b]) => ({ source: v.ids[a]!, target: v.ids[b]! })),
      lim.limit,
    );
    report.backEdges = be.items;
    if (be.truncated) report.backEdgesTruncated = true;
    const cyc = shortestCycle(v, comps, ci);
    if (cyc) report.cycle = cyc.slice(0, lim.maxMembers + 1).map((i) => v.ids[i]!);
  }
  return report;
}

export function queryCycles(ctx: QueryContext, lim: Limits) {
  const v = view(ctx);
  const comps = stronglyConnected(v);
  ctx.check();
  const cyclicIdx = comps.members.map((_, i) => i).filter((i) => comps.cyclic[i]);
  // largest first, ties by smallest member (id order)
  cyclicIdx.sort((a, b) => comps.members[b]!.length - comps.members[a]!.length || a - b);
  let nodesInCycles = 0;
  let edgesInCycles = 0;
  for (const ci of cyclicIdx) nodesInCycles += comps.members[ci]!.length;
  for (let u = 0; u < v.n; u++) {
    const cu = comps.comp[u]!;
    if (!comps.cyclic[cu]) continue;
    for (let e = v.outStart[u]!; e < v.outStart[u + 1]!; e++)
      if (comps.comp[v.outTo[e]!] === cu) edgesInCycles++;
    if (v.selfLoop[u]) edgesInCycles++;
  }
  const list = bounded(cyclicIdx, lim.limit);
  ctx.check();
  return {
    nodes: v.n,
    edges: edgeCount(v),
    cycleCount: cyclicIdx.length,
    nodesInCycles,
    edgesInCycles,
    sccs: list.items.map((ci) => sccReport(v, comps, ci, lim)),
    truncated: list.truncated,
  };
}

export function querySccs(ctx: QueryContext, lim: Limits, minSize: number) {
  const v = view(ctx);
  const comps = stronglyConnected(v);
  ctx.check();
  const idx = comps.members.map((_, i) => i).filter((i) => comps.members[i]!.length >= minSize);
  idx.sort((a, b) => comps.members[b]!.length - comps.members[a]!.length || a - b);
  const list = bounded(idx, lim.limit);
  return {
    nodes: v.n,
    edges: edgeCount(v),
    componentCount: comps.members.length,
    matching: idx.length,
    sccs: list.items.map((ci) => sccReport(v, comps, ci, lim)),
    truncated: list.truncated,
  };
}

// ---- fan-in / fan-out ---------------------------------------------------------------------------

export function queryFan(
  ctx: QueryContext,
  lim: Limits,
  o: { top: number; node?: string; kinds?: readonly string[] },
) {
  const v = view(ctx);
  const kindOf = new Map(ctx.graph.nodes.map((n) => [n.id, n.kind ?? '']));
  const wanted = o.kinds ? new Set(o.kinds) : undefined;
  const rows: { id: string; in: number; out: number }[] = [];
  for (let i = 0; i < v.n; i++) {
    if ((i & 8191) === 8191) ctx.check();
    if (wanted && !wanted.has(kindOf.get(v.ids[i]!) ?? '')) continue;
    rows.push({ id: v.ids[i]!, in: inDeg(v, i), out: outDeg(v, i) });
  }
  const top = (key: 'in' | 'out') =>
    [...rows]
      .filter((r) => r[key] > 0)
      .sort((a, b) => b[key] - a[key] || cmpId(a.id, b.id))
      .slice(0, o.top);
  let single: unknown;
  if (o.node !== undefined) {
    const i = node(v, o.node, 'query.node');
    const names = (from: Int32Array, s: Int32Array) =>
      bounded(
        Array.from(from.subarray(s[i]!, s[i + 1]!), (k) => v.ids[k]!),
        lim.limit,
      );
    const ins = names(v.inFrom, v.inStart);
    const outs = names(v.outTo, v.outStart);
    single = {
      id: o.node,
      in: inDeg(v, i),
      out: outDeg(v, i),
      inNeighbors: ins.items,
      outNeighbors: outs.items,
      truncated: ins.truncated || outs.truncated,
    };
  }
  return {
    nodes: v.n,
    edges: edgeCount(v),
    topFanIn: top('in'),
    topFanOut: top('out'),
    ...(single ? { node: single } : {}),
  };
}

// ---- shortest paths -----------------------------------------------------------------------------

function bfs(v: View, start: number, forward: boolean, check: () => void): Int32Array {
  const dist = new Int32Array(v.n).fill(-1);
  const q: number[] = [start];
  dist[start] = 0;
  const s = forward ? v.outStart : v.inStart;
  const t = forward ? v.outTo : v.inFrom;
  for (let h = 0; h < q.length; h++) {
    if ((h & 8191) === 8191) check();
    const u = q[h]!;
    for (let e = s[u]!; e < s[u + 1]!; e++) {
      const w = t[e]!;
      if (dist[w] === -1) {
        dist[w] = dist[u]! + 1;
        q.push(w);
      }
    }
  }
  return dist;
}

export function queryPath(ctx: QueryContext, o: { from: string; to: string; maxPaths: number }) {
  const v = view(ctx);
  const a = node(v, o.from, 'query.from');
  const b = node(v, o.to, 'query.to');
  const df = bfs(v, a, true, ctx.check);
  if (df[b] === -1) return { from: o.from, to: o.to, reachable: false, paths: [] as string[][] };
  const D = df[b]!;
  const db = bfs(v, b, false, ctx.check);
  // number of shortest paths (saturating), then enumerate lexicographically with an explicit stack
  const count = new Float64Array(v.n);
  count[a] = 1;
  const byDist: number[][] = Array.from({ length: D + 1 }, () => []);
  for (let i = 0; i < v.n; i++)
    if (df[i]! >= 0 && df[i]! <= D && db[i]! >= 0 && df[i]! + db[i]! === D) byDist[df[i]!]!.push(i);
  for (let d = 1; d <= D; d++)
    for (const w of byDist[d]!)
      for (let e = v.inStart[w]!; e < v.inStart[w + 1]!; e++) {
        const u = v.inFrom[e]!;
        if (df[u] === d - 1 && db[u]! + df[u]! === D) count[w]! += count[u]!;
      }
  const paths: string[][] = [];
  const stack: number[] = [a];
  const edgeAt: number[] = [v.outStart[a]!];
  while (stack.length && paths.length < o.maxPaths) {
    const u = stack[stack.length - 1]!;
    if (u === b && stack.length === D + 1) {
      paths.push(stack.map((i) => v.ids[i]!));
      stack.pop();
      edgeAt.pop();
      continue;
    }
    const e = edgeAt[edgeAt.length - 1]!;
    if (e >= v.outStart[u + 1]!) {
      stack.pop();
      edgeAt.pop();
      continue;
    }
    edgeAt[edgeAt.length - 1] = e + 1;
    const w = v.outTo[e]!;
    if (df[w] === df[u]! + 1 && db[w]! >= 0 && df[w]! + db[w]! === D) {
      stack.push(w);
      edgeAt.push(v.outStart[w]!);
    }
  }
  const total = count[b]!;
  return {
    from: o.from,
    to: o.to,
    reachable: true,
    length: D,
    shortestPathCount: total >= 1e15 ? '>=1e15' : total,
    paths,
    truncated: total > paths.length,
  };
}

// ---- orphans, reachability ----------------------------------------------------------------------

export function queryOrphans(ctx: QueryContext, lim: Limits, kinds?: readonly string[]) {
  const v = view(ctx);
  const kindOf = new Map(ctx.graph.nodes.map((n) => [n.id, n.kind ?? '']));
  const wanted = kinds ? new Set(kinds) : undefined;
  const out: string[] = [];
  for (let i = 0; i < v.n; i++) {
    if ((i & 8191) === 8191) ctx.check();
    if (wanted && !wanted.has(kindOf.get(v.ids[i]!) ?? '')) continue;
    if (inDeg(v, i) === 0 && outDeg(v, i) === 0 && v.selfLoop[i] === 0) out.push(v.ids[i]!);
  }
  const list = bounded(out, lim.limit);
  return {
    nodes: v.n,
    edges: edgeCount(v),
    orphanCount: list.total,
    orphans: list.items,
    truncated: list.truncated,
  };
}

export function queryReachability(
  ctx: QueryContext,
  lim: Limits,
  o: { from: string; direction: 'out' | 'in'; maxDepth?: number },
) {
  const v = view(ctx);
  const a = node(v, o.from, 'query.from');
  const s = o.direction === 'out' ? v.outStart : v.inStart;
  const t = o.direction === 'out' ? v.outTo : v.inFrom;
  const dist = new Int32Array(v.n).fill(-1);
  const q: number[] = [a];
  dist[a] = 0;
  for (let h = 0; h < q.length; h++) {
    if ((h & 8191) === 8191) ctx.check();
    const u = q[h]!;
    if (o.maxDepth !== undefined && dist[u]! >= o.maxDepth) continue;
    for (let e = s[u]!; e < s[u + 1]!; e++) {
      const w = t[e]!;
      if (dist[w] === -1) {
        dist[w] = dist[u]! + 1;
        q.push(w);
      }
    }
  }
  const reached = q.slice(1).sort((x, y) => dist[x]! - dist[y]! || x - y);
  const byDepth: Record<string, number> = {};
  for (const i of reached) byDepth[String(dist[i])] = (byDepth[String(dist[i])] ?? 0) + 1;
  const list = bounded(
    reached.map((i) => ({ id: v.ids[i]!, depth: dist[i]! })),
    lim.limit,
  );
  return {
    from: o.from,
    direction: o.direction,
    reachableCount: reached.length,
    byDepth,
    reachable: list.items,
    truncated: list.truncated,
  };
}

// ---- layers -------------------------------------------------------------------------------------

export interface LayerDef {
  name: string;
  patterns: string[];
}

export function queryLayers(
  ctx: QueryContext,
  lim: Limits,
  o: { layers: LayerDef[]; strict: boolean },
) {
  let matchers: { test(s: string): boolean }[];
  try {
    matchers = o.layers.map((l) => compileGlobs(l.patterns));
  } catch (e) {
    throw new DiagramError('INVALID_INPUT', `invalid layer pattern: ${(e as Error).message}`, {
      path: 'query.layers',
    });
  }
  const v = view(ctx);
  const layerOf = new Int32Array(v.n).fill(-1);
  const sizes = new Array<number>(o.layers.length).fill(0);
  let unassigned = 0;
  let ambiguous = 0;
  for (let i = 0; i < v.n; i++) {
    ctx.check();
    let first = -1;
    let hits = 0;
    for (let k = 0; k < matchers.length; k++)
      if (matchers[k]!.test(v.ids[i]!)) {
        if (first < 0) first = k;
        hits++;
      }
    if (first < 0) unassigned++;
    else {
      layerOf[i] = first;
      sizes[first]!++;
      if (hits > 1) ambiguous++;
    }
  }
  const violations: {
    source: string;
    target: string;
    from: string;
    to: string;
    kind: 'upward' | 'skip';
  }[] = [];
  const pairCounts = new Map<string, number>();
  let total = 0;
  for (let u = 0; u < v.n; u++) {
    const lu = layerOf[u]!;
    if (lu < 0) continue;
    for (let e = v.outStart[u]!; e < v.outStart[u + 1]!; e++) {
      const w = v.outTo[e]!;
      const lw = layerOf[w]!;
      if (lw < 0) continue;
      const kind = lw < lu ? 'upward' : o.strict && lw > lu + 1 ? 'skip' : undefined;
      if (!kind) continue;
      total++;
      const key = `${lu}>${lw}`;
      pairCounts.set(key, (pairCounts.get(key) ?? 0) + 1);
      if (violations.length < lim.limit)
        violations.push({
          source: v.ids[u]!,
          target: v.ids[w]!,
          from: o.layers[lu]!.name,
          to: o.layers[lw]!.name,
          kind,
        });
    }
  }
  const byLayerPair = [...pairCounts.entries()]
    .map(([k, count]) => {
      const [a, b] = k.split('>').map(Number) as [number, number];
      return { from: o.layers[a]!.name, to: o.layers[b]!.name, count };
    })
    .sort((x, y) => y.count - x.count || cmpId(x.from, y.from) || cmpId(x.to, y.to));
  return {
    layers: o.layers.map((l, i) => ({ name: l.name, nodes: sizes[i]! })),
    unassigned,
    ambiguous,
    violationCount: total,
    violations,
    byLayerPair,
    truncated: total > violations.length,
    ok: total === 0,
  };
}

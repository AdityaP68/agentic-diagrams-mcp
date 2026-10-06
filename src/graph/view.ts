// Adjacency view of a Graph IR for the query and transform algorithms. Nodes are indexed in code-unit order of
// their ids (so every iteration order is deterministic whatever the input order was); parallel edges collapse
// to one adjacency entry and self-loops are kept apart. Linear construction (counting sort), no recursion.
import type { Graph, GraphEdge } from '../ir/schema.ts';

export interface EdgeFilter {
  kinds?: ReadonlySet<string>;
  ignoreTypeOnly?: boolean;
  ignoreUnresolved?: boolean;
}

export interface View {
  n: number;
  ids: string[];
  index: Map<string, number>;
  /** CSR adjacency, targets sorted ascending, duplicates removed, self-loops excluded. */
  outStart: Int32Array;
  outTo: Int32Array;
  inStart: Int32Array;
  inFrom: Int32Array;
  selfLoop: Uint8Array;
  /** Number of distinct (source, target) pairs, self-loops excluded. */
  pairs: number;
  /** Edges of the graph that passed the filter (original objects, input order). */
  edges: GraphEdge[];
}

export const cmpId = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export function edgePasses(e: GraphEdge, f: EdgeFilter | undefined): boolean {
  if (!f) return true;
  if (f.kinds && !f.kinds.has(e.kind ?? '')) return false;
  if (f.ignoreTypeOnly && e.attrs.typeOnly === true) return false;
  if (f.ignoreUnresolved && e.unresolved === true) return false;
  return true;
}

export function buildView(g: Graph, filter?: EdgeFilter): View {
  const ids = g.nodes.map((n) => n.id).sort(cmpId);
  const index = new Map<string, number>();
  ids.forEach((id, i) => index.set(id, i));
  const n = ids.length;
  const edges = g.edges.filter((e) => edgePasses(e, filter));

  // collect pairs as numbers u * n + v, dedupe by sorting
  const keys: number[] = [];
  const selfLoop = new Uint8Array(n);
  for (const e of edges) {
    const u = index.get(e.source);
    const v = index.get(e.target);
    if (u === undefined || v === undefined) continue;
    if (u === v) selfLoop[u] = 1;
    else keys.push(u * n + v);
  }
  keys.sort((a, b) => a - b);
  const pairs: number[] = [];
  for (let i = 0; i < keys.length; i++)
    if (i === 0 || keys[i] !== keys[i - 1]) pairs.push(keys[i]!);

  const outStart = new Int32Array(n + 1);
  const inStart = new Int32Array(n + 1);
  for (const k of pairs) {
    outStart[Math.floor(k / n) + 1]!++;
    inStart[(k % n) + 1]!++;
  }
  for (let i = 0; i < n; i++) {
    outStart[i + 1]! += outStart[i]!;
    inStart[i + 1]! += inStart[i]!;
  }
  const outTo = new Int32Array(pairs.length);
  const inFrom = new Int32Array(pairs.length);
  const oc = outStart.slice(0, n);
  const ic = inStart.slice(0, n);
  for (const k of pairs) {
    const u = Math.floor(k / n);
    const v = k % n;
    outTo[oc[u]!++] = v; // pairs are sorted by (u, v): out lists come out sorted
    inFrom[ic[v]!++] = u; // sorted by u within each v as well
  }
  return { n, ids, index, outStart, outTo, inStart, inFrom, selfLoop, pairs: pairs.length, edges };
}

/** Distinct (source, target) pairs including self-loops: what the queries report as `edges`. */
export const edgeCount = (v: View): number => {
  let loops = 0;
  for (let i = 0; i < v.n; i++) loops += v.selfLoop[i]!;
  return v.pairs + loops;
};
export const outDeg = (v: View, i: number): number => v.outStart[i + 1]! - v.outStart[i]!;
export const inDeg = (v: View, i: number): number => v.inStart[i + 1]! - v.inStart[i]!;

// Graph, adjacency list, adjacency matrix, union-find. Pure.
import { CAPS, invalid, limit, safeText, type Built, type Key, Warnings } from '../common.ts';
import type { GraphModel, UnionFindModel } from '../model.ts';
import { fields, type RawOp } from './ops.ts';

interface GraphParams {
  nodes?: string[] | undefined;
  edges: { from: string; to: string; weight?: number | undefined }[];
  directed: boolean;
}

/** Vertex list + index map; shared by the graph kinds and the BFS/DFS trace. */
export function resolveVertices(
  nodes: string[] | undefined,
  edges: { from: string; to: string }[],
  cap: number,
): { names: string[]; index: Map<string, number> } {
  const names: string[] = [];
  const index = new Map<string, number>();
  // names that read the same once control characters are replaced would be indistinguishable in the drawing
  const shown = new Map<string, string>();
  const add = (name: string, path: string) => {
    if (index.has(name)) return;
    const look = safeText(name) || '(blank)';
    if (shown.has(look))
      throw invalid(
        path,
        'a vertex name that stays distinct after control characters are replaced by spaces',
        name,
        'rename the vertex',
      );
    shown.set(look, name);
    if (names.length >= cap)
      throw limit('vertex count', names.length + 1, cap, `at most ${cap} vertices`);
    index.set(name, names.length);
    names.push(name);
  };
  if (nodes) {
    nodes.forEach((nm, i) => {
      if (index.has(nm)) throw invalid(`params.nodes[${i}]`, 'a unique vertex name', nm);
      add(nm, `params.nodes[${i}]`);
    });
    edges.forEach((e, i) => {
      for (const end of ['from', 'to'] as const)
        if (!index.has(e[end]))
          throw invalid(
            `params.edges[${i}].${end}`,
            'a vertex listed in params.nodes',
            e[end],
            'add it to "nodes" or omit "nodes" to derive vertices from the edges',
          );
    });
  } else {
    edges.forEach((e, i) => {
      add(e.from, `params.edges[${i}].from`);
      add(e.to, `params.edges[${i}].to`);
    });
  }
  return { names, index };
}

export function buildGraph(kind: GraphModel['kind'], p: GraphParams): Built<GraphModel> {
  const cap = kind === 'adjacency-matrix' ? CAPS.matrixNodes : CAPS.graphNodes;
  const { names, index } = resolveVertices(p.nodes, p.edges, cap);
  const w = new Warnings();
  const seen = new Set<number>();
  const edges: GraphModel['edges'] = [];
  let weighted = false;
  p.edges.forEach((e, i) => {
    const a = index.get(e.from)!;
    const b = index.get(e.to)!;
    const key = p.directed ? a * 4096 + b : Math.min(a, b) * 4096 + Math.max(a, b);
    if (seen.has(key)) {
      w.add(`params.edges[${i}]: duplicate edge ignored`);
      return;
    }
    seen.add(key);
    if (e.weight !== undefined) weighted = true;
    edges.push({ from: a, to: b, ...(e.weight !== undefined ? { weight: e.weight } : {}) });
  });
  return {
    model: { kind, nodes: names, edges, directed: p.directed, weighted },
    summary: { nodes: names.length, edges: edges.length },
    warnings: w.done(),
  };
}

interface UfParams {
  size?: number | undefined;
  elements?: Key[] | undefined;
  ops: RawOp[];
  byRank: boolean;
  pathCompression: boolean;
}

export function buildUnionFind(p: UfParams): Built<UnionFindModel> {
  if ((p.size === undefined) === (p.elements === undefined))
    throw invalid(
      'params',
      'exactly one of "size" or "elements"',
      p.size === undefined ? 'neither' : 'both',
    );
  const elements: Key[] = p.elements ?? Array.from({ length: p.size! }, (_, i) => i);
  const index = new Map<Key, number>();
  elements.forEach((e, i) => {
    if (index.has(e)) throw invalid(`params.elements[${i}]`, 'a unique element', e);
    index.set(e, i);
  });
  const n = elements.length;
  const parent = Array.from({ length: n }, (_, i) => i);
  const rank = new Array<number>(n).fill(0);
  const find = (x: number): number => {
    let r = x;
    while (parent[r] !== r) r = parent[r]!;
    if (p.pathCompression) {
      let c = x;
      while (parent[c] !== r) {
        const next = parent[c]!;
        parent[c] = r;
        c = next;
      }
    }
    return r;
  };
  let unions = 0;
  let finds = 0;
  const w = new Warnings();
  const el = (o: RawOp, i: number, f: 'a' | 'b' | 'x'): number => {
    const idx = index.get(o[f]!);
    if (idx === undefined) throw invalid(`params.ops[${i}].${f}`, 'an existing element', o[f]);
    return idx;
  };
  p.ops.forEach((o, i) => {
    if (o.op === 'union') {
      fields(o, i, ['a', 'b']);
      const ra = find(el(o, i, 'a'));
      const rb = find(el(o, i, 'b'));
      if (ra === rb) return w.add(`params.ops[${i}]: already in the same set`);
      unions++;
      if (p.byRank && rank[ra]! < rank[rb]!) parent[ra] = rb;
      else if (p.byRank && rank[ra]! > rank[rb]!) parent[rb] = ra;
      else {
        parent[rb] = ra;
        if (p.byRank) rank[ra]!++;
      }
    } else {
      fields(o, i, ['x']);
      finds++;
      find(el(o, i, 'x'));
    }
  });
  let sets = 0;
  for (let i = 0; i < n; i++) if (parent[i] === i) sets++;
  return {
    model: { kind: 'union-find', elements, parent, rank },
    summary: { elements: n, sets, unions, finds },
    warnings: w.done(),
  };
}

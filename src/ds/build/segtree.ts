// Segment tree over numbers with sum/min/max, plus an optional range query. Pure.
import { invalid, type Built } from '../common.ts';
import type { SegModel } from '../model.ts';

interface SegParams {
  values: number[];
  op: 'sum' | 'min' | 'max';
  query?: { l: number; r: number } | undefined;
}

export function buildSegTree(p: SegParams): Built<SegModel> {
  const n = p.values.length;
  const comb = (a: number, b: number) =>
    p.op === 'sum' ? a + b : p.op === 'min' ? Math.min(a, b) : Math.max(a, b);
  const nodes: SegModel['nodes'] = [];
  const build = (l: number, r: number): number => {
    const idx = nodes.length;
    nodes.push({ l, r, value: 0, left: -1, right: -1 });
    if (l === r) nodes[idx]!.value = p.values[l]!;
    else {
      const mid = (l + r) >> 1;
      const a = build(l, mid);
      const b = build(mid + 1, r);
      const node = nodes[idx]!;
      node.left = a;
      node.right = b;
      node.value = comb(nodes[a]!.value, nodes[b]!.value);
    }
    return idx;
  };
  build(0, n - 1);
  if (nodes.some((nd) => !Number.isFinite(nd.value)))
    throw invalid('params.values', 'values whose aggregate stays finite', 'overflow');
  const highlight: number[] = [];
  const summary: Record<string, unknown> = { leaves: n, nodes: nodes.length };
  if (p.query) {
    const { l, r } = p.query;
    if (r >= n) throw invalid('params.query.r', `an index below ${n}`, r);
    if (l > r) throw invalid('params.query.l', `an index <= params.query.r (${r})`, l);
    const q = (i: number): number | undefined => {
      const nd = nodes[i]!;
      if (nd.r < l || nd.l > r) return undefined;
      if (l <= nd.l && nd.r <= r) {
        highlight.push(i);
        return nd.value;
      }
      const a = q(nd.left);
      const b = q(nd.right);
      return a === undefined ? b : b === undefined ? a : comb(a, b);
    };
    summary.queryResult = q(0);
  }
  return {
    model: { kind: 'segment-tree', op: p.op, nodes, root: 0, highlight },
    summary,
    warnings: [],
  };
}

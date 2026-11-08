// Tree model operations: metrics, collapse, drawn-item cap, summaries. Pure; worker-safe (no DiagramError).
import type { FsNode } from './walk.ts';

export type Metric = 'size' | 'loc' | 'count';

export function valueOf(n: FsNode, metric: Metric): number {
  return metric === 'size' ? n.size : metric === 'loc' ? (n.loc ?? 0) : n.files;
}

/** Fold every directory at depth >= `depth` (root is depth 0) into one leaf `name (N files)` keeping its totals. */
export function collapseBelow(root: FsNode, depth: number): FsNode {
  const rec = (n: FsNode, d: number): FsNode => {
    if (n.kind !== 'dir' || !n.children) return n;
    if (d >= depth) {
      const { children, ...rest } = n;
      void children;
      return { ...rest, name: `${n.name} (${n.files} files)`, collapsed: true };
    }
    return { ...n, children: n.children.map((c) => rec(c, d + 1)) };
  };
  return depth <= 0 ? root : rec(root, 0);
}

export interface Limited {
  root: FsNode;
  /** Original nodes (files and directories) that are not drawn individually because of the cap. */
  merged: number;
}

interface Cand {
  node: FsNode;
  value: number;
  path: string;
  parent: FsNode;
}

const before = (a: Cand, b: Cand) => a.value > b.value || (a.value === b.value && a.path < b.path);

/** Binary max-heap over candidates (largest value first, ties by path: deterministic). */
class Heap {
  private a: Cand[] = [];
  get size() {
    return this.a.length;
  }
  push(c: Cand) {
    const a = this.a;
    a.push(c);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!before(a[i]!, a[p]!)) break;
      [a[i], a[p]] = [a[p]!, a[i]!];
      i = p;
    }
  }
  pop(): Cand {
    const a = this.a;
    const top = a[0]!;
    const last = a.pop()!;
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && before(a[l]!, a[m]!)) m = l;
        if (r < a.length && before(a[r]!, a[m]!)) m = r;
        if (m === i) break;
        [a[i], a[m]] = [a[m]!, a[i]!];
        i = m;
      }
    }
    return top;
  }
}

const isLeaf = (n: FsNode) => n.kind === 'file' || n.collapsed === true || !n.children;

/** Select up to `budget` non-root nodes, best-first, a node only after its parent. */
function select(root: FsNode, metric: Metric, budget: number): Set<FsNode> {
  const keep = new Set<FsNode>();
  const heap = new Heap();
  const pushKids = (n: FsNode, path: string) => {
    for (const c of n.children ?? [])
      heap.push({
        node: c,
        value: valueOf(c, metric),
        path: path === '' ? c.name : `${path}/${c.name}`,
        parent: n,
      });
  };
  pushKids(root, '');
  while (heap.size && keep.size < budget) {
    const c = heap.pop();
    keep.add(c.node);
    if (!isLeaf(c.node)) pushKids(c.node, c.path);
  }
  return keep;
}

/**
 * Cap the number of drawn nodes (directories, files and "(other N)" entries together) at `max`.
 * The largest nodes win, a node is only drawn if its parent is; the unselected children of a drawn directory are
 * merged into one `(other N)` leaf (totals preserved). Deterministic.
 */
export function limitNodes(root: FsNode, metric: Metric, max: number): Limited {
  let total = 0;
  const count = (n: FsNode) => {
    for (const c of n.children ?? []) {
      total++;
      count(c);
    }
  };
  count(root);
  if (total <= max) return { root, merged: 0 };

  let result: Limited | undefined;
  let budget = max;
  // "(other N)" entries add to the drawn total: shrink the budget until the sum fits; halving always fits
  // (at most one "(other)" per drawn directory), so the loop terminates.
  for (let iter = 0; iter < 6; iter++) {
    const keep = select(root, metric, budget);
    let others = 0;
    const rec = (n: FsNode): FsNode => {
      if (isLeaf(n)) return n;
      const kept: FsNode[] = [];
      const o = { items: 0, files: 0, size: 0, loc: undefined as number | undefined };
      for (const c of n.children ?? []) {
        if (keep.has(c)) kept.push(rec(c));
        else {
          o.items++;
          o.files += c.files;
          o.size += c.size;
          if (c.loc !== undefined) o.loc = (o.loc ?? 0) + c.loc;
        }
      }
      if (o.items > 0) {
        others++;
        kept.push({
          name: `(other ${o.items})`,
          kind: 'file',
          size: o.size,
          loc: o.loc,
          files: o.files,
          lang: 'other',
          collapsed: true,
        });
      }
      return { ...n, children: kept };
    };
    const out = rec(root);
    const drawn = keep.size + others;
    result = { root: out, merged: total - keep.size };
    if (drawn <= max) return result;
    budget = iter < 4 ? Math.max(0, budget - (drawn - max)) : Math.floor(max / 2);
  }
  return result!;
}

export interface LangStat {
  language: string;
  files: number;
  bytes: number;
  loc: number;
}

export function languages(root: FsNode, metric: Metric, top = 10): LangStat[] {
  const m = new Map<string, LangStat>();
  const rec = (n: FsNode) => {
    if (n.kind === 'file') {
      const k = n.lang ?? 'other';
      const s = m.get(k) ?? { language: k, files: 0, bytes: 0, loc: 0 };
      s.files++;
      s.bytes += n.size;
      s.loc += n.loc ?? 0;
      m.set(k, s);
    } else for (const c of n.children ?? []) rec(c);
  };
  rec(root);
  const key = (s: LangStat) => (metric === 'size' ? s.bytes : metric === 'loc' ? s.loc : s.files);
  return [...m.values()]
    .sort((a, b) => key(b) - key(a) || (a.language < b.language ? -1 : 1))
    .slice(0, top);
}

export function largest(
  root: FsNode,
  metric: Metric,
  top = 10,
): { path: string; size: number; loc?: number }[] {
  const all: { path: string; size: number; loc?: number; v: number }[] = [];
  const rec = (n: FsNode, path: string) => {
    if (n.kind === 'file') all.push({ path, size: n.size, loc: n.loc, v: valueOf(n, metric) });
    else for (const c of n.children ?? []) rec(c, path === '' ? c.name : `${path}/${c.name}`);
  };
  rec(root, '');
  return all
    .sort((a, b) => b.v - a.v || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    .slice(0, top)
    .map(({ path, size, loc }) => ({ path, size, ...(loc !== undefined ? { loc } : {}) }));
}

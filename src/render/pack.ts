// Disconnected parts: split a render model into components and pack laid-out components into rows. Pure; worker-safe.
import type { Model } from './model.ts';

/** A drawing more than this many times as wide as tall (or as tall as wide) is laid out again, packed. */
export const MAX_ASPECT = 3;
/** Packed rows aim at this width to height ratio. */
export const TARGET_ASPECT = 1.6;
/** Space between packed components, in px (each ELK component also keeps its own 12 px padding). */
export const PACK_GAP = 16;

/**
 * Above this many nodes+edges the second layout is skipped (drawn as before): a repack doubles the layout time, and
 * near the render caps that would turn a drawing that fits the time limit into a timeout. Size, not time, decides,
 * so the output stays the same on every machine.
 */
export const PACK_MAX_ITEMS = { graphviz: 1_500, elk: 400 } as const;
export const mayPack = (m: Pick<Model, 'nodes' | 'edges'>, engine: 'graphviz' | 'elk'): boolean =>
  m.nodes.length + m.edges.length <= PACK_MAX_ITEMS[engine] &&
  // a spine (`draw.spine`) is laid out whole in ELK: packing would split its column (Graphviz ignores spine)
  !(engine === 'elk' && m.edges.some((e) => e.spine === true));

export const tooElongated = (w: number, h: number): boolean =>
  w > 0 && h > 0 && (w > MAX_ASPECT * h || h > MAX_ASPECT * w);

/**
 * Components over the top-level units of the drawing: an ungrouped node (`n<i>`) or a top-level group with
 * everything inside it (`g<i>`). Units are joined by edges (direction ignored). Top-level groups that hold no node
 * (directly or below) are not units: components are sets of nodes; the ELK packer draws them with the first part.
 * Each component lists its unit ids in model order (groups first, then nodes); components are ordered by their first
 * unit. Linear in the model size.
 */
export function components(m: Model): string[][] {
  const groupIndex = new Map<string, number>();
  m.groups.forEach((g, i) => groupIndex.set(g.id, i));
  // top-level group of every group, memoized; the IR guarantees an acyclic hierarchy of at most 32 levels
  const top = new Map<string, number>();
  const topOf = (id: string): number => {
    const known = top.get(id);
    if (known !== undefined) return known;
    const path: string[] = [];
    let cur = id;
    let found: number | undefined;
    for (let depth = 0; depth <= m.groups.length; depth++) {
      const hit = top.get(cur);
      if (hit !== undefined) {
        found = hit;
        break;
      }
      path.push(cur);
      const parent = m.groups[groupIndex.get(cur)!]!.parent;
      if (parent === undefined || !groupIndex.has(parent)) {
        found = groupIndex.get(cur)!;
        break;
      }
      cur = parent;
    }
    const t = found ?? groupIndex.get(id)!;
    for (const p of path) top.set(p, t);
    return t;
  };
  const units: string[] = [];
  const unitIndex = new Map<string, number>();
  const addUnit = (u: string) => {
    if (!unitIndex.has(u)) {
      unitIndex.set(u, units.length);
      units.push(u);
    }
  };
  // top-level groups first (model order), but only those that hold a node
  const holding = new Set<number>();
  for (const nd of m.nodes)
    if (nd.group !== undefined && groupIndex.has(nd.group)) holding.add(topOf(nd.group));
  m.groups.forEach((g, i) => {
    if ((g.parent === undefined || !groupIndex.has(g.parent)) && holding.has(i)) addUnit(`g${i}`);
  });
  const nodeUnit = m.nodes.map((nd, i) => {
    const u = nd.group !== undefined && groupIndex.has(nd.group) ? `g${topOf(nd.group)}` : `n${i}`;
    addUnit(u);
    return unitIndex.get(u)!;
  });
  const parent = units.map((_, i) => i);
  const find = (x: number): number => {
    let r = x;
    while (parent[r] !== r) r = parent[r]!;
    while (parent[x] !== r) {
      const next = parent[x]!;
      parent[x] = r;
      x = next;
    }
    return r;
  };
  for (const e of m.edges) {
    const a = find(nodeUnit[e.source]!);
    const b = find(nodeUnit[e.target]!);
    if (a !== b) parent[Math.max(a, b)] = Math.min(a, b);
  }
  const byRoot = new Map<number, string[]>();
  units.forEach((u, i) => {
    const r = find(i);
    const list = byRoot.get(r);
    if (list) list.push(u);
    else byRoot.set(r, [u]);
  });
  return [...byRoot.keys()].sort((a, b) => a - b).map((r) => byRoot.get(r)!);
}

/**
 * Columns for Graphviz array packing, chosen before layout: about TARGET_ASPECT overall when every cell has the
 * average node shape. Graphviz sizes each row and column to its largest member, so this is an estimate.
 */
export function packColumns(m: Model, count: number): number {
  let w = 0;
  let h = 0;
  for (const nd of m.nodes) {
    w += nd.width;
    h += nd.height;
  }
  const cell = h > 0 ? w / h : 1;
  return Math.min(count, Math.max(1, Math.round(Math.sqrt((count * TARGET_ASPECT) / cell))));
}

export interface PackItem {
  width: number;
  height: number;
  /** A single ungrouped node: packed after every larger part. */
  single: boolean;
  /** Position of the component's first unit in model order (ties and singles keep model order). */
  order: number;
}

/**
 * Shelf packing: larger parts first (by area, ties by model order), single nodes last in model order, filled
 * left to right into rows no wider than needed for about TARGET_ASPECT. Returns offsets in input order and the
 * packed size.
 */
export function shelfPack(items: readonly PackItem[]): {
  offsets: { x: number; y: number }[];
  width: number;
  height: number;
} {
  const order = items
    .map((_, i) => i)
    .sort((a, b) => {
      const p = items[a]!;
      const q = items[b]!;
      if (p.single !== q.single) return p.single ? 1 : -1;
      if (!p.single) {
        const d = q.width * q.height - p.width * p.height;
        if (d !== 0) return d;
      }
      return p.order - q.order;
    });
  let area = 0;
  let widest = 0;
  for (const it of items) {
    area += (it.width + PACK_GAP) * (it.height + PACK_GAP);
    widest = Math.max(widest, it.width);
  }
  const rowWidth = Math.max(widest, Math.sqrt(area * TARGET_ASPECT));
  const offsets = items.map(() => ({ x: 0, y: 0 }));
  let x = 0;
  let y = 0;
  let rowH = 0;
  let width = 0;
  for (const i of order) {
    const it = items[i]!;
    if (x > 0 && x + it.width > rowWidth) {
      y += rowH + PACK_GAP;
      x = 0;
      rowH = 0;
    }
    offsets[i] = { x, y };
    width = Math.max(width, x + it.width);
    rowH = Math.max(rowH, it.height);
    x += it.width + PACK_GAP;
  }
  return { offsets, width, height: y + rowH };
}

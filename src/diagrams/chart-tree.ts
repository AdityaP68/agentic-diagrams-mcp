// Hierarchical part-to-whole charts on one flat spec (id, parent, value on leaves): squarified treemap and
// sunburst. Totals of inner nodes are computed from their leaves; every node has its path and share in a tooltip.
import { z } from 'zod';
import { squarify } from '../fs/render/treemap.ts';
import {
  Canvas,
  SMALL,
  addIssue,
  label,
  list,
  wrap,
  type DiagramSvg,
  type KindDef,
  type Rect,
  type ThemeName,
} from './common.ts';
import {
  chartBase,
  exact,
  mix,
  onColor,
  pct,
  posNum,
  polar,
  sectorBBox,
  sectorPath,
  seriesColor,
  shareTable,
  short,
  textFitsSector,
} from './chart-common.ts';

export const MAX_TREE_DEPTH = 6;

const TNode = z.strictObject({
  id: label(40),
  parent: label(40).optional(),
  /** Leaves only: a positive size. Inner nodes are the sum of their children. */
  value: posNum.optional(),
});
const treeShape = { ...chartBase, nodes: list(TNode, 500, 1), unit: label(8).optional() };
type TreeSpec = { nodes: z.infer<typeof TNode>[] };

function checkTree(s: TreeSpec, ctx: z.RefinementCtx): void {
  const n = s.nodes.length;
  const index = new Map<string, number>();
  s.nodes.forEach((nd, i) => {
    if (index.has(nd.id)) addIssue(ctx, ['nodes', i, 'id'], 'a unique id');
    else index.set(nd.id, i);
  });
  const parentOf = s.nodes.map((nd, i) => {
    if (nd.parent === undefined) return -1;
    const p = index.get(nd.parent);
    if (p === undefined) addIssue(ctx, ['nodes', i, 'parent'], 'the id of another node');
    return p ?? -1;
  });
  const hasChild = new Array<boolean>(n).fill(false);
  parentOf.forEach((p) => {
    if (p >= 0) hasChild[p] = true;
  });
  // depth by an iterative walk up the parents (linear in total): 0 = unknown, -1 = on the current walk
  const depth = new Array<number>(n).fill(0);
  for (let i = 0; i < n; i++) {
    if (depth[i] !== 0) continue;
    const chain: number[] = [];
    let cur = i;
    let base = 0;
    let cycle = false;
    for (;;) {
      if (cur === -1) break;
      if (depth[cur]! > 0) {
        base = depth[cur]!;
        break;
      }
      if (depth[cur] === -1) {
        cycle = true;
        break;
      }
      depth[cur] = -1;
      chain.push(cur);
      cur = parentOf[cur]!;
    }
    if (cycle) {
      addIssue(ctx, ['nodes', i, 'parent'], 'a parent chain that ends at a root (no cycle)');
      for (const k of chain) depth[k] = 1;
    } else for (let k = chain.length - 1; k >= 0; k--) depth[chain[k]!] = ++base;
  }
  s.nodes.forEach((nd, i) => {
    if (depth[i]! > MAX_TREE_DEPTH)
      addIssue(ctx, ['nodes', i, 'parent'], `a depth of at most ${MAX_TREE_DEPTH}`);
    if (!hasChild[i] && nd.value === undefined)
      addIssue(ctx, ['nodes', i, 'value'], 'a positive number (every leaf needs a size)');
    if (hasChild[i] && nd.value !== undefined)
      addIssue(ctx, ['nodes', i, 'value'], 'no value on a node with children (it is their sum)');
  });
}

export const TreemapSchema = z.strictObject(treeShape).superRefine(checkTree);
export const SunburstSchema = z.strictObject(treeShape).superRefine(checkTree);
export type Treemap = z.infer<typeof TreemapSchema>;
export type Sunburst = z.infer<typeof SunburstSchema>;

export interface TN {
  id: string;
  index: number;
  path: string;
  value: number;
  depth: number;
  branch: number;
  children: TN[];
}

/** The forest of a validated spec (children in input order), with leaf sums and the top-level branch index. */
export function buildForest(nodes: TreeSpec['nodes']): TN[] {
  const kids = new Map<string, number[]>();
  const roots: number[] = [];
  nodes.forEach((nd, i) => {
    if (nd.parent === undefined) roots.push(i);
    else (kids.get(nd.parent) ?? kids.set(nd.parent, []).get(nd.parent)!).push(i);
  });
  const make = (i: number, depth: number, branch: number, up: string): TN => {
    const nd = nodes[i]!;
    const path = up ? `${up} / ${nd.id}` : nd.id;
    const children = (kids.get(nd.id) ?? []).map((k) => make(k, depth + 1, branch, path));
    const value = children.length ? children.reduce((a, b) => a + b.value, 0) : nd.value!;
    return { id: nd.id, index: i, path, value, depth, branch, children };
  };
  return roots.map((r, b) => make(r, 1, b, ''));
}

const forestTotal = (f: TN[]): number => f.reduce((a, b) => a + b.value, 0);
const tipOf = (nd: TN, total: number, unit: string, extra = ''): string =>
  `${nd.path}: ${exact(nd.value)}${unit} (${pct(nd.value, total)} of total)${extra}`;
const flatten = (f: TN[]): TN[] => f.flatMap((nd) => [nd, ...flatten(nd.children)]);
const countAll = (f: TN[]): number => f.reduce((a, b) => a + 1 + countAll(b.children), 0);

// ---- treemap -----------------------------------------------------------------------------------------------------------

const HEADER = 16;

export function renderTreemap(spec: Treemap, theme: ThemeName): DiagramSvg {
  const c = new Canvas(theme);
  const t = c.t;
  const unit = spec.unit ?? '';
  const forest = buildForest(spec.nodes);
  const total = forestTotal(forest);
  const area: Rect = { x: 0, y: 0, w: spec.width ?? 720, h: spec.height ?? 440 };

  const place = (nodes: TN[], rect: Rect, parent: string): void => {
    const sorted = nodes.slice().sort((a, b) => b.value - a.value);
    const rects = squarify(sorted, rect);
    sorted.forEach((nd, k) => {
      const r = rects[k]!;
      const base = seriesColor(theme, nd.branch);
      const inner = nd.children.length > 0;
      const fill = mix(t.bg, base, inner ? 0.28 : 0.55);
      const header = inner && r.w >= 34 && r.h >= HEADER + 8;
      const sub: Rect = {
        x: r.x + 2,
        y: r.y + (header ? HEADER : 2),
        w: r.w - 4,
        h: r.h - (header ? HEADER : 2) - 2,
      };
      const drawKids = inner && sub.w >= 4 && sub.h >= 4;
      const extra =
        inner && !drawKids ? `; contains ${countAll(nd.children)} items too small to draw` : '';
      c.rect(r, {
        fill,
        stroke: inner ? base : t.bg,
        sw: inner ? 1.25 : 1,
        id: `tile:${nd.index}`,
        group: `tiles:${parent}`,
        title: tipOf(nd, total, unit, extra),
      });
      c.drawn++;
      const within = header ? { x: r.x, y: r.y, w: r.w, h: HEADER } : r;
      if (header) {
        const w = wrap(nd.id, SMALL, r.w - 8, 1, true);
        c.block(w, r.x + 4, r.y + (HEADER - w.height) / 2, { within, fill: onColor(fill) });
      } else if (!inner && r.w >= 36 && r.h >= 18) {
        const lines = r.h >= 34 ? 2 : 1;
        const w = wrap(nd.id, SMALL, r.w - 8, lines);
        const v =
          r.h >= w.height + 20 ? wrap(`${short(nd.value)}${unit}`, SMALL, r.w - 8, 1) : undefined;
        const top = r.y + 4;
        c.block(w, r.x + 4, top, { within: r, fill: onColor(fill) });
        if (v) c.block(v, r.x + 4, top + w.height, { within: r, fill: onColor(fill) });
      }
      if (drawKids) place(nd.children, sub, nd.path);
    });
  };
  place(forest, area, 'root');
  c.title(spec.title, area.w);
  return c.finish(spec.title ?? 'Treemap');
}

// ---- sunburst ----------------------------------------------------------------------------------------------------------

const DEPTH_MIX = [0.9, 0.7, 0.58, 0.48, 0.4, 0.33];

export function renderSunburst(spec: Sunburst, theme: ThemeName): DiagramSvg {
  const c = new Canvas(theme);
  const t = c.t;
  const unit = spec.unit ?? '';
  const forest = buildForest(spec.nodes);
  const total = forestTotal(forest);
  const levels = Math.max(...flatten(forest).map((nd) => nd.depth));
  const R = Math.max(80, Math.min(spec.width ?? 480, spec.height ?? 480) / 2 - 8);
  const hole = R * 0.16;
  const th = (R - hole) / levels;
  const cx = R;
  const cy = R;
  const lh = SMALL * 1.3;

  const ring = (nodes: TN[], a0: number, a1: number): void => {
    const span = a1 - a0;
    const sum = forestTotal(nodes);
    let a = a0;
    nodes.forEach((nd, k) => {
      const s0 = a;
      const s1 = k === nodes.length - 1 ? a1 : a + (span * nd.value) / sum;
      a = s1;
      const r0 = hole + (nd.depth - 1) * th;
      const r1 = r0 + th;
      const fill = mix(t.bg, seriesColor(theme, nd.branch), DEPTH_MIX[nd.depth - 1]!);
      const bbox = sectorBBox(cx, cy, r0, r1, s0, s1);
      c.path(sectorPath(cx, cy, r0, r1, s0, s1), bbox, {
        fill,
        stroke: t.bg,
        sw: 0.75,
        title: tipOf(nd, total, unit),
      });
      c.drawn++;
      const w = wrap(nd.id, SMALL, Math.max(10, Math.min((s1 - s0) * ((r0 + r1) / 2) - 6, 150)), 1);
      const [px, py] =
        s1 - s0 >= 2 * Math.PI - 1e-9
          ? [cx, cy - (r0 + r1) / 2]
          : polar(cx, cy, (r0 + r1) / 2, (s0 + s1) / 2);
      if (!w.truncated && textFitsSector(cx, cy, r0, r1, s0, s1, px, py, w.width, lh))
        c.block(w, px, py - w.height / 2, { anchor: 'middle', within: bbox, fill: onColor(fill) });
      if (nd.children.length) ring(nd.children, s0, s1);
    });
  };
  ring(forest, 0, 2 * Math.PI);
  const box = hole * 1.4;
  const within = { x: cx - box / 2, y: cy - box / 2, w: box, h: box };
  const tot = wrap(`${short(total)}${unit}`, SMALL, box, 1, true);
  if (tot.width <= box)
    c.block(tot, cx, cy - tot.height / 2, { anchor: 'middle', within, fill: t.text });
  const xp = shareTable(
    c,
    forest.map((nd) => ({ label: nd.id, value: nd.value, color: seriesColor(theme, nd.branch) })),
    2 * R + 32,
    R,
    unit,
    total,
  );
  c.title(spec.title, xp);
  return c.finish(spec.title ?? 'Sunburst');
}

export const TREEMAP: KindDef<Treemap> = {
  id: 'chart-treemap',
  schema: TreemapSchema,
  render: renderTreemap,
};
export const SUNBURST: KindDef<Sunburst> = {
  id: 'chart-sunburst',
  schema: SunburstSchema,
  render: renderSunburst,
};

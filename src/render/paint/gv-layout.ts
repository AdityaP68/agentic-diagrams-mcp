// Graphviz as a layout engine for shape-mode pictures: a layout DOT (fixed node sizes, no arrowheads) rendered as
// json0, and a reader that turns the numbers into the engine-neutral `Laid` tree the shared painter draws. Only
// numbers are read back (names, positions, boxes, spline points); no text of the layout is used. Any missing object or
// unusable number is an INTERNAL error, never a partial picture. Spec: docs/knowledge/spec/shapes-and-ends.md "Painting".
// Pure; runs in the render worker (Node type stripping: no enums, no parameter properties).
import type { ShapeName } from '../../ir/draw.ts';
import { DiagramError } from '../../errors.ts';
import { quote } from '../dot.ts';
import { FONT_FAMILY, MONO_FONT_FAMILY } from '../font.ts';
import { GROUP_FONT_SIZE, isLarge, type Model, type Rankdir } from '../model.ts';
import type { Laid, LaidEdge, LaidPt } from './laid.ts';

/** The Graphviz shape that clips an edge like the outline of ours (the rest clip to the bounding box). */
function gvShape(s: ShapeName | undefined): string {
  switch (s) {
    case 'diamond':
      return 'diamond';
    case 'hexagon':
      return 'hexagon';
    case 'circle':
    case 'circle-thick':
    case 'bullseye':
      return 'circle';
    case 'cylinder':
      return 'cylinder';
    default:
      return 'box';
  }
}

const inch = (v: number): string => (v / 72).toFixed(4);
const labelOf = (lines: string[]): string => quote(lines.join('\n'));

/**
 * The layout DOT of a shape-mode model. Ids are never DOT identifiers (`n<i>`, `cluster_<i>`, edge id `e<i>`), every
 * string goes through `quote()`. `packColumns > 0` lays out each component alone and packs them in that many columns.
 */
export function layoutDot(m: Model, rankdir: Rankdir, packColumns = 0): string {
  const nodeFont = m.theme.tokens.type.node.family === 'mono' ? MONO_FONT_FAMILY : FONT_FAMILY;
  const out: string[] = [];
  const kw = m.directed ? 'digraph' : 'graph';
  const op = m.directed ? '->' : '--';
  out.push(`${kw} G {`);
  out.push(
    `  graph [rankdir=${rankdir}, nodesep=0.4, ranksep=0.6, ${packColumns > 0 ? `pack=true, packmode="array_${packColumns}"` : 'newrank=true'}${isLarge(m) ? ', mclimit=0.2, nslimit=4, nslimit1=4, splines=line' : ''}, fontname=${quote(FONT_FAMILY)}, fontsize=${GROUP_FONT_SIZE}];`,
  );
  out.push(
    `  node [shape=box, fixedsize=true, fontname=${quote(nodeFont)}, fontsize=${m.fontSize}];`,
  );
  out.push(`  edge [dir=none, fontname=${quote(nodeFont)}, fontsize=${m.edgeFontSize}];`);

  const childGroups = new Map<string | undefined, number[]>();
  const groupNodes = new Map<string | undefined, number[]>();
  const add = (map: Map<string | undefined, number[]>, key: string | undefined, i: number) => {
    const list = map.get(key);
    if (list) list.push(i);
    else map.set(key, [i]);
  };
  m.groups.forEach((gr, i) => add(childGroups, gr.parent, i));
  m.nodes.forEach((n, i) => add(groupNodes, n.group, i));

  // fixedsize makes a node's text unused, so none is sent (the painter draws all text)
  const nodeStmt = (i: number, indent: string) => {
    const n = m.nodes[i]!;
    return `${indent}n${i} [shape=${gvShape(n.shape)}, fixedsize=true, width=${inch(n.width)}, height=${inch(n.height)}, label=""];`;
  };
  const k = m.theme.tokens;
  const CLUSTER_MARGIN = 14;
  const emitGroup = (gi: number, indent: string) => {
    const gr = m.groups[gi]!;
    out.push(`${indent}subgraph ${quote(`cluster_${gi}`)} {`);
    out.push(`${indent}  label=${labelOf(gr.label.lines)}; labeljust=l; margin=${CLUSTER_MARGIN};`);
    for (const c of childGroups.get(gr.id) ?? []) emitGroup(c, `${indent}  `);
    for (const ni of groupNodes.get(gr.id) ?? []) out.push(nodeStmt(ni, `${indent}  `));
    // Graphviz writes a cluster with nothing in it to json0 without a box: an invisible placeholder gives it the
    // minimum size ELK gives an empty group (label width + padding, head + padding). It is not a node of the model.
    if (!groupNodes.has(gr.id) && !childGroups.has(gr.id)) {
      const w = Math.max(2, Math.ceil(gr.label.width) + 2 * k.layout.groupPad - 2 * CLUSTER_MARGIN);
      const h = Math.max(2, k.layout.groupPad);
      out.push(
        `${indent}  p${gi} [shape=box, style=invis, fixedsize=true, width=${inch(w)}, height=${inch(h)}, label=""];`,
      );
    }
    out.push(`${indent}}`);
  };
  for (const gi of childGroups.get(undefined) ?? []) emitGroup(gi, '  ');
  for (const ni of groupNodes.get(undefined) ?? []) out.push(nodeStmt(ni, '  '));

  m.edges.forEach((e, i) => {
    const attrs = [`dir=none`, `id="e${i}"`];
    if (e.label) attrs.push(`label=${labelOf(e.label.lines)}`);
    out.push(`  n${e.source} ${op} n${e.target} [${attrs.join(', ')}];`);
  });
  out.push('}');
  return out.join('\n') + '\n';
}

// ---------- reading the layout back ---------------------------------------------------------------------------------

/** Numbers beyond this are not a layout of ours. */
const LIMIT = 1e7;
/** The size of the json0 text we are willing to parse. */
const MAX_JSON = 100_000_000;
const NUMBER = /^-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i;

const bad = (what: string): DiagramError =>
  new DiagramError('INTERNAL', `graphviz layout could not be read (${what})`);

function num(v: unknown, what: string): number {
  if (typeof v !== 'string' || !NUMBER.test(v)) throw bad(what);
  const x = Number(v);
  if (!Number.isFinite(x) || Math.abs(x) > LIMIT) throw bad(what);
  return x;
}

/** "x,y" */
function point(v: unknown, what: string): LaidPt {
  if (typeof v !== 'string') throw bad(what);
  const parts = v.split(',');
  if (parts.length !== 2) throw bad(what);
  return { x: num(parts[0], what), y: num(parts[1], what) };
}

/** "x1,y1,x2,y2" */
function box4(v: unknown, what: string): [number, number, number, number] {
  if (typeof v !== 'string') throw bad(what);
  const parts = v.split(',');
  if (parts.length !== 4) throw bad(what);
  const [a, b, c, d] = parts.map((p) => num(p, what)) as [number, number, number, number];
  if (c < a || d < b) throw bad(what);
  return [a, b, c, d];
}

/** Spline points of an edge, tail to head: 3n + 1 points (no arrow end points: edges are `dir=none`). */
function spline(v: unknown): LaidPt[] {
  if (typeof v !== 'string') throw bad('edge route');
  const toks = v.split(' ');
  if (toks.length < 4 || (toks.length - 1) % 3 !== 0) throw bad('edge route');
  return toks.map((t) => point(t, 'edge route'));
}

interface Obj {
  name?: unknown;
  pos?: unknown;
  bb?: unknown;
  width?: unknown;
  height?: unknown;
  id?: unknown;
  lp?: unknown;
}

/** The `Laid` tree of a json0 layout of `layoutDot(m, ...)`: y flipped, origin at the top-left of the drawing. */
export function readLayout(m: Model, json: unknown): Laid {
  if (typeof json !== 'string' || json.length > MAX_JSON) throw bad('output');
  let root: { bb?: unknown; objects?: unknown; edges?: unknown };
  try {
    root = JSON.parse(json) as typeof root;
  } catch {
    throw bad('json');
  }
  if (root === null || typeof root !== 'object') throw bad('json');
  const [x1, y1, x2, y2] = box4(root.bb, 'graph box');
  const fx = (x: number): number => x - x1;
  const fy = (y: number): number => y2 - y;

  const objects = Array.isArray(root.objects) ? (root.objects as Obj[]) : [];
  const edgeList = Array.isArray(root.edges) ? (root.edges as Obj[]) : [];
  const byName = new Map<string, Obj>();
  for (const o of objects) if (o && typeof o.name === 'string') byName.set(o.name, o);
  const byId = new Map<string, Obj>();
  for (const e of edgeList) if (e && typeof e.id === 'string') byId.set(e.id, e);

  const nodes: Laid['nodes'] = m.nodes.map((_, i) => {
    const o = byName.get(`n${i}`);
    if (!o) throw bad('node');
    const c = point(o.pos, 'node position');
    const w = num(o.width, 'node width') * 72;
    const h = num(o.height, 'node height') * 72;
    if (w <= 0 || h <= 0) throw bad('node size');
    return { index: i, x: fx(c.x) - w / 2, y: fy(c.y) - h / 2, w, h };
  });

  // parents before children, so a child is drawn over its parent
  const kids = new Map<string | undefined, number[]>();
  m.groups.forEach((gr, i) => {
    const list = kids.get(gr.parent);
    if (list) list.push(i);
    else kids.set(gr.parent, [i]);
  });
  const groups: Laid['groups'] = [];
  const visit = (key: string | undefined, depth: number): void => {
    if (depth > 64) throw bad('group depth');
    for (const i of kids.get(key) ?? []) {
      const o = byName.get(`cluster_${i}`);
      if (!o) throw bad('cluster');
      const [a, b, c, d] = box4(o.bb, 'cluster box');
      groups.push({ index: i, x: fx(a), y: fy(d), w: c - a, h: d - b });
      visit(m.groups[i]!.id, depth + 1);
    }
  };
  visit(undefined, 0);
  if (groups.length !== m.groups.length) throw bad('cluster');

  const edges: LaidEdge[] = m.edges.map((me, i) => {
    const o = byId.get(`e${i}`);
    if (!o) throw bad('edge');
    const pts = spline(o.pos).map((p) => ({ x: fx(p.x), y: fy(p.y) }));
    const edge: LaidEdge = { index: i, kind: 'bezier', pts };
    if (me.label) {
      const c = point(o.lp, 'label position');
      const width = Math.ceil(me.label.width) + 6;
      const height = me.label.height + 2;
      edge.label = { x: fx(c.x) - width / 2, y: fy(c.y) - height / 2, width, height };
    }
    return edge;
  });

  return { width: x2 - x1, height: y2 - y1, groups, nodes, edges };
}

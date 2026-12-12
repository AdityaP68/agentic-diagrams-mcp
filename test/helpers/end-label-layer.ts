/* eslint-disable @typescript-eslint/no-explicit-any */
// Helpers for the end label layer tests (contract: docs/knowledge/spec/end-label-layer.md). Everything works on the IR
// as plain JSON and on the drawn SVG as text: the geometry (G1 to G5) and the nudge rule (N1) are re-derived here from
// the spec, never read from the painter.
import { readFileSync } from 'node:fs';
import { measureText } from '../../src/render/font.ts';
import { edge, edgeGroups, groupsWith, ir, node, unesc, type Grp } from './draw.ts';
import { comp, drawStyled, pathLength, routeOf, row, sheetGraph } from './member-rows.ts';
import { elements, flattenPath, type Pt } from './shapes.ts';

export { drawStyled, edgeGroups, groupsWith, pathLength, routeOf, sheetGraph };

export const ENGINES = ['elk', 'graphviz'] as const;
export const RANKDIRS = ['TB', 'LR'] as const;
export type Engine = (typeof ENGINES)[number];
export type Rankdir = (typeof RANKDIRS)[number];
/** The (engine, rankdir) matrix of the placement tests. */
export const MATRIX = ENGINES.flatMap((engine) => RANKDIRS.map((rankdir) => ({ engine, rankdir })));

/** Tolerance of the spec for rounding: a gap of 2 counts as met at 1.9. */
export const GAP_OK = 1.9;
/** A gap below this counts as an overlap (grown box intersects, spec G2). */
export const GAP_OVERLAP = 2.1;

// ---------- fixtures (spec section 5) ---------------------------------------------------------------------------

const rowsOf = (n: number) =>
  comp(Array.from({ length: n }, (_, i) => row(`col${i}`, { type: 'int' })));
const table = (id: string, rows: number, extra: Record<string, unknown> = {}, draw = {}) =>
  node(id, { label: id, kind: 'table', ...extra, draw: { compartments: [rowsOf(rows)], ...draw } });
/** A crow-ends edge with both end labels; texts are unique per edge so the layer order can be read back. */
export const fkEdge = (
  source: string,
  target: string,
  i: number,
  extra: Record<string, unknown> = {},
  labels: { head?: string; tail?: string } = { head: `h${i}`, tail: `t${i}` },
) =>
  edge(source, target, {
    kind: 'fk',
    ...extra,
    draw: { head: 'crow-one', tail: 'crow-zero-many', endLabels: labels },
  });

/** One table with 6 rows, 8 tables with 3 rows, each with an fk to the hub. */
export const hub = (badge?: string): any =>
  ir(
    [
      table('hub', 6, {}, badge ? { badge } : {}),
      ...Array.from({ length: 8 }, (_, i) => table(`t${i}`, 3, {}, badge ? { badge } : {})),
    ],
    Array.from({ length: 8 }, (_, i) => fkEdge(`t${i}`, 'hub', i)),
  );
/** a, b, c with a->b, b->a, a->c, c->b. */
export const both = (midLabels = false): any =>
  ir(
    ['a', 'b', 'c'].map((id) => table(id, 2)),
    [fkEdge('a', 'b', 0), fkEdge('b', 'a', 1), fkEdge('a', 'c', 2), fkEdge('c', 'b', 3)].map(
      (e, i) => (midLabels ? { ...e, label: `link ${i}` } : e),
    ),
  );
/** a->a and a->b. */
export const self = (): any =>
  ir([table('a', 2), table('b', 2)], [fkEdge('a', 'a', 0), fkEdge('a', 'b', 1)]);
/** n parallel edges a->b. */
export const parallel = (n = 5): any =>
  ir(
    [table('a', 2), table('b', 2)],
    Array.from({ length: n }, (_, i) => fkEdge('a', 'b', i)),
  );
/** The member rows sheet (three end labels, one on an unresolved edge). */
export const sheet = (): any => sheetGraph();
/** The two node graph of the painter tests: today's spot is 18 px along and 10 px to the left. */
export const linked = (labels: { head?: string; tail?: string }): any =>
  ir(
    [node('a', { label: 'From', kind: 'class' }), node('b', { label: 'To', kind: 'class' })],
    [
      edge('a', 'b', {
        id: 'e1',
        kind: 'association',
        draw: { head: 'open', endLabels: labels },
      }),
    ],
  );

export const FIXTURES: Record<string, () => any> = {
  hub: () => hub(),
  both: () => both(),
  bothMid: () => both(true),
  self: () => self(),
  parallel: () => parallel(),
  sheet: () => sheet(),
};

export const draw = (
  g: unknown,
  engine: Engine,
  over: Record<string, unknown> = {},
  style = 'classic',
) => drawStyled(style, g, { engine, theme: 'light', format: 'svg', rankdir: 'TB', ...over });

// ---------- SVG readers -----------------------------------------------------------------------------------------

export interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}
export interface Label {
  /** Position in the layer, 0-based. */
  order: number;
  end: string | undefined;
  /** Unescaped text, as drawn. */
  text: string;
  x: number;
  y: number;
  fontSize: number;
  mono: boolean;
  crowded: string | undefined;
  box: Box;
  html: string;
  /** Index of the group in the SVG text. */
  index: number;
}
const attrOf = (attrs: string, name: string): string | undefined =>
  new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(attrs)?.[1];

/** Label box of spec G1: width by `measureText`, height the font size, centred on the anchor. */
export function labelBox(text: string, x: number, y: number, fontSize: number, mono: boolean): Box {
  const w = measureText(text, fontSize, mono);
  return { minX: x - w / 2, maxX: x + w / 2, minY: y - fontSize / 2, maxY: y + fontSize / 2 };
}

/** Every `end-label` group of the SVG in document order. */
export function labelsOf(svg: string): Label[] {
  return groupsWith(svg, 'end-label').map((g, order) => {
    const t = /<text\b([^>]*)>([\s\S]*?)<\/text>/.exec(g.html);
    const attrs = t?.[1] ?? '';
    const text = unesc((t?.[2] ?? '').replace(/<[^>]*>/g, ''));
    const x = Number(attrOf(attrs, 'x'));
    const y = Number(attrOf(attrs, 'y'));
    const fontSize = Number(attrOf(attrs, 'font-size'));
    const mono = attrOf(attrs, 'font-family') !== undefined;
    return {
      order,
      end: attrOf(g.attrs, 'data-end'),
      text,
      x,
      y,
      fontSize,
      mono,
      crowded: attrOf(g.attrs, 'data-crowded'),
      box: labelBox(text, x, y, fontSize, mono),
      html: g.html,
      index: g.index,
    };
  });
}
/** The `<g class="end-label-layer">` groups. */
export const layersOf = (svg: string): Grp[] => groupsWith(svg, 'end-label-layer');

const bboxOfPoints = (pts: Pt[]): Box => {
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of pts) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  return { minX, minY, maxX, maxY };
};

/** The box of the first rect, path or circle of a group (the outline of a node, or the mark of a badge or tone). */
export function firstShapeBox(html: string): Box | undefined {
  const e = elements(html).find((x) => x.tag === 'rect' || x.tag === 'path' || x.tag === 'circle');
  if (!e) return undefined;
  const a = e.attrs;
  if (e.tag === 'rect') {
    const [x, y] = [Number(a.x ?? 0), Number(a.y ?? 0)];
    return { minX: x, minY: y, maxX: x + Number(a.width), maxY: y + Number(a.height) };
  }
  if (e.tag === 'circle') {
    const [cx, cy, r] = [Number(a.cx), Number(a.cy), Number(a.r)];
    return { minX: cx - r, minY: cy - r, maxX: cx + r, maxY: cy + r };
  }
  return bboxOfPoints(flattenPath(a.d ?? '').flat());
}
const boxesOfGroups = (svg: string, token: string): Box[] =>
  groupsWith(svg, token)
    .map((g) => firstShapeBox(g.html.slice(1)))
    .filter((b): b is Box => b !== undefined);

/** Node boxes: the bbox of the first rect, path or circle of every `<g class="node">`. */
export const nodeBoxes = (svg: string): Box[] => {
  const out: Box[] = [];
  for (const g of groupsWith(svg, 'node')) {
    const b = firstShapeBox(g.html.slice(1));
    if (b) out.push(b);
  }
  return out;
};
export const badgeBoxes = (svg: string): Box[] => boxesOfGroups(svg, 'draw_badge');
/** The square around the circle of every tone mark. */
export const toneBoxes = (svg: string): Box[] => boxesOfGroups(svg, 'draw_tone');
/** The square around the circle of every step mark. */
export const stepBoxes = (svg: string): Box[] => boxesOfGroups(svg, 'draw_step');
/** Mid-edge label rects: rects of the edge groups (the halo rect behind the text). */
export const midLabelBoxes = (svg: string): Box[] => {
  const out: Box[] = [];
  for (const g of edgeGroups(svg))
    for (const e of elements(g.html))
      if (e.tag === 'rect')
        out.push({
          minX: Number(e.attrs.x),
          minY: Number(e.attrs.y),
          maxX: Number(e.attrs.x) + Number(e.attrs.width),
          maxY: Number(e.attrs.y) + Number(e.attrs.height),
        });
  return out;
};

export interface Viewport {
  width: number;
  height: number;
  /** The body translate: painter coordinates plus this are viewport coordinates. */
  dx: number;
  dy: number;
}
/** The painter's own `<svg>` (the `frame-body` one when framed, else the root) and the body `translate`. */
export function viewportOf(svg: string): Viewport {
  const frame = /<svg\b[^>]*\bclass="frame-body"[^>]*>/.exec(svg);
  const open = frame ?? /<svg\b[^>]*>/.exec(svg);
  if (!open) throw new Error('no <svg> element');
  const tag = open[0];
  const width = Number(/\bwidth="([\d.]+)"/.exec(tag)?.[1]);
  const height = Number(/\bheight="([\d.]+)"/.exec(tag)?.[1]);
  const tr = /<g\b[^>]*\btransform="translate\(\s*(-?[\d.]+)[ ,]+(-?[\d.]+)\s*\)"/.exec(
    svg.slice(open.index! + tag.length),
  );
  return { width, height, dx: tr ? Number(tr[1]) : 0, dy: tr ? Number(tr[2]) : 0 };
}

// ---------- gaps --------------------------------------------------------------------------------------------------

/** Separation of two boxes: the larger of the gaps on x and on y (negative when they overlap). `>= 2` is clear (G2). */
export const gap = (a: Box, b: Box): number =>
  Math.max(a.minX - b.maxX, b.minX - a.maxX, a.minY - b.maxY, b.minY - a.maxY);

/** Distance from the label box to the nearest page edge (negative when it sticks out), in viewport coordinates. */
export function pageGap(box: Box, v: Viewport): number {
  return Math.min(
    box.minX + v.dx,
    box.minY + v.dy,
    v.width - (box.maxX + v.dx),
    v.height - (box.maxY + v.dy),
  );
}

export interface Obstacles {
  /** G3: node outlines, badges, tone marks. */
  boxes: Box[];
  /** G4 (without the end labels): mid-edge label boxes and step marks. */
  labels: Box[];
  viewport: Viewport;
}
export const obstaclesOf = (svg: string): Obstacles => ({
  boxes: [...nodeBoxes(svg), ...badgeBoxes(svg), ...toneBoxes(svg)],
  labels: [...midLabelBoxes(svg), ...stepBoxes(svg)],
  viewport: viewportOf(svg),
});

/** The smallest gap of the label to a box obstacle or the page; `Infinity` for nothing. */
export const minBoxGap = (l: Label, o: Obstacles): number =>
  Math.min(pageGap(l.box, o.viewport), ...o.boxes.map((b) => gap(l.box, b)));

/** Gap of every label to every box obstacle and the page, with the failing ones named. */
export function boxProblems(svg: string): string[] {
  const o = obstaclesOf(svg);
  const out: string[] = [];
  for (const l of labelsOf(svg)) {
    const g = minBoxGap(l, o);
    if (g < GAP_OK) out.push(`${l.end} "${l.text}" at ${l.x},${l.y}: gap ${g.toFixed(2)}`);
    if (l.crowded === 'box') out.push(`${l.end} "${l.text}" carries data-crowded="box"`);
  }
  return out;
}

/**
 * Spec N2 and N5 read back from the SVG. Every label is checked against the label obstacles placed before it (mid-edge
 * labels, step marks and the end labels earlier in the layer): `data-crowded="label"` means a true overlap (gap < 2) and
 * no attribute means clear. Box crowding is checked by `boxProblems`; `box` and `unchecked` labels are skipped here.
 */
export function labelProblems(svg: string): string[] {
  const o = obstaclesOf(svg);
  const ls = labelsOf(svg);
  const out: string[] = [];
  ls.forEach((l, i) => {
    if (l.crowded === 'box' || l.crowded === 'unchecked') return;
    const g = Math.min(
      Infinity,
      ...o.labels.map((b) => gap(l.box, b)),
      ...ls.slice(0, i).map((m) => gap(l.box, m.box)),
    );
    const name = `${l.end} "${l.text}" at ${l.x},${l.y}`;
    if (l.crowded === 'label' && !(g < GAP_OVERLAP))
      out.push(`${name}: crowded=label but gap ${g}`);
    if (l.crowded === undefined && !(g >= GAP_OK))
      out.push(`${name}: no crowded mark but gap ${g}`);
    if (l.crowded !== undefined && l.crowded !== 'label')
      out.push(`${name}: unknown data-crowded ${l.crowded}`);
  });
  // spec T4: no two end labels closer than 1.9 unless one of them carries data-crowded="label"
  for (let i = 0; i < ls.length; i++)
    for (let j = i + 1; j < ls.length; j++)
      if (
        gap(ls[i]!.box, ls[j]!.box) < GAP_OK &&
        ls[i]!.crowded !== 'label' &&
        ls[j]!.crowded !== 'label' &&
        ls[i]!.crowded !== 'box' &&
        ls[j]!.crowded !== 'box'
      )
        out.push(`labels ${i} and ${j} are closer than ${GAP_OK} and neither is marked`);
  return out.length > 20 ? [...out.slice(0, 20), `... ${out.length} problems in all`] : out;
}

/** What the IR draws: `[end, text]` per edge in IR order, head then tail, for the ends with a label. */
export const expectedEnds = (graph: any): [string, string][] =>
  graph.edges.flatMap((e: any) =>
    (['head', 'tail'] as const)
      .filter((end) => typeof e.draw?.endLabels?.[end] === 'string' && e.draw.endLabels[end] !== '')
      .map((end) => [end, e.draw.endLabels[end]] as [string, string]),
  );

const memo = new Map<string, Promise<{ svg: string; g: any }>>();
/** A fixture drawn once per (engine, rankdir, style, theme) in this test file. */
export function drawFixture(
  name: string,
  engine: Engine,
  rankdir: Rankdir,
  style = 'classic',
  theme: 'light' | 'dark' = 'light',
): Promise<{ svg: string; g: any }> {
  const key = [name, engine, rankdir, style, theme].join('/');
  let p = memo.get(key);
  if (!p) {
    const g = FIXTURES[name]!();
    p = draw(g, engine, { rankdir, theme }, style).then((d) => ({ svg: d.svg, g }));
    memo.set(key, p);
  }
  return p;
}

// ---------- routes (spec N1) ----------------------------------------------------------------------------------------

export interface Projection {
  /** Arc length from the route start to the nearest point. */
  s: number;
  dist: number;
  /** Direction of the nearest segment (unit, source to target). */
  dir: Pt;
  /** The largest turn (degrees) of the route within 12 px of the nearest point (a bend is nearby when large). */
  bend: number;
}
const turn = (a: Pt, b: Pt): number => {
  const c = Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1]));
  return (Math.acos(c) * 180) / Math.PI;
};
/** Nearest point of the polyline to `p`. */
export function project(route: Pt[], p: Pt): Projection {
  let best: Projection = { s: 0, dist: Infinity, dir: [0, 0], bend: 0 };
  let acc = 0;
  const segs: { a: Pt; b: Pt; at: number; len: number; dir: Pt }[] = [];
  for (let i = 0; i + 1 < route.length; i++) {
    const a = route[i]!;
    const b = route[i + 1]!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 1e-9) continue;
    segs.push({ a, b, at: acc, len, dir: [(b[0] - a[0]) / len, (b[1] - a[1]) / len] });
    acc += len;
  }
  let bi = -1;
  segs.forEach((sg, i) => {
    const t = Math.max(
      0,
      Math.min(1, ((p[0] - sg.a[0]) * sg.dir[0] + (p[1] - sg.a[1]) * sg.dir[1]) / sg.len),
    );
    const q: Pt = [sg.a[0] + t * (sg.b[0] - sg.a[0]), sg.a[1] + t * (sg.b[1] - sg.a[1])];
    const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
    if (d < best.dist - 1e-9) {
      best = { s: sg.at + t * sg.len, dist: d, dir: sg.dir, bend: 0 };
      bi = i;
    }
  });
  if (bi >= 0) {
    let bend = 0;
    for (const sg of segs)
      if (sg.at + sg.len >= best.s - 12 && sg.at <= best.s + 12)
        bend = Math.max(bend, turn(best.dir, sg.dir));
    best.bend = bend;
  }
  return best;
}
/** Side of the label from the direction of travel (source to target, as the viewer sees it): `left` or `right`. */
export function sideOf(route: Pt[], l: { x: number; y: number }): 'left' | 'right' {
  const pr = project(route, [l.x, l.y]);
  // a point of the route at the projection: walk the polyline to arc length s
  let acc = 0;
  let q: Pt = route[0]!;
  for (let i = 0; i + 1 < route.length; i++) {
    const a = route[i]!;
    const b = route[i + 1]!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (acc + len >= pr.s || i + 2 === route.length) {
      const t = len === 0 ? 0 : (pr.s - acc) / len;
      q = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
      break;
    }
    acc += len;
  }
  // screen orientation: the left normal of (dx, dy) is (dy, -dx)
  const side = (l.x - q[0]) * pr.dir[1] + (l.y - q[1]) * -pr.dir[0];
  return side > 0 ? 'left' : 'right';
}
export { pathLength as routeLength };
export const routeOfGroup = (g: Grp): Pt[] => routeOf(g.html);
/** `base` of member-rows section 3 (18 px, a third of the route when it is shorter than 40). */
export const baseOf = (L: number): number => (L < 40 ? L / 3 : 18);

/**
 * The labels of a picture with the route of their edge: edge `i` of the IR is the `i`-th edge group, and the layer
 * holds head then tail per edge in that order, only for the ends the IR gives a label. `graph` is the drawn IR.
 */
export function labelsWithRoutes(
  svg: string,
  graph: any,
): { label: Label; edgeIndex: number; route: Pt[] }[] {
  const groups = edgeGroups(svg);
  const ls = labelsOf(svg);
  const out: { label: Label; edgeIndex: number; route: Pt[] }[] = [];
  let k = 0;
  graph.edges.forEach((e: any, i: number) => {
    const el = e.draw?.endLabels ?? {};
    for (const end of ['head', 'tail'] as const) {
      if (typeof el[end] !== 'string' || el[end] === '') continue;
      const label = ls[k++];
      if (!label || !groups[i]) continue;
      out.push({ label, edgeIndex: i, route: routeOfGroup(groups[i]!) });
    }
  });
  return out;
}

export const readText = (path: string): string => readFileSync(path, 'utf8');

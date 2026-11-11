/* eslint-disable @typescript-eslint/no-explicit-any */
// Helpers for the shapes, line ends, role and tone tests (contract: docs/knowledge/spec/shapes-and-ends.md).
// Everything here works on the IR as plain JSON and on the drawn SVG as text, so the tests derive their expectations
// from the spec (independent colour arithmetic, an SVG path flattener, the role slot table), not from the painter.
import { setRenderStyle } from '../../src/render/style.ts';
import { resolveTokens } from '../../src/render/styles/registry.ts';
import {
  edge,
  edgeGroups,
  groupsWith,
  ir,
  node,
  nodeGroups,
  renderIn,
  sliceGroup,
  textOf,
  type Drawn,
} from './draw.ts';
import { probeSpec, ratio, rgbOf, type Json } from './styles.ts';
import type { RenderRequest } from '../../src/render/index.ts';

export { edge, edgeGroups, ir, node, nodeGroups, renderIn, textOf };

// ---------- the vocabularies (spec "IR fields"), in spec order ----------------------------------------------------

export const SHAPES = [
  'box',
  'rounded',
  'pill',
  'circle',
  'circle-thick',
  'bullseye',
  'diamond',
  'hexagon',
  'cylinder',
  'queue',
  'document',
  'note',
  'person',
] as const;
export const ENDS = [
  'none',
  'arrow',
  'open',
  'triangle-hollow',
  'diamond',
  'diamond-filled',
  'circle',
  'crow-one',
  'crow-zero-one',
  'crow-one-many',
  'crow-zero-many',
] as const;
export const ROLES = [
  'person',
  'frontend',
  'edge',
  'service',
  'workflow',
  'messaging',
  'store',
  'external',
  'system',
  'neutral',
] as const;
export const TONES = [
  'good',
  'warn',
  'bad',
  'neutral',
  'level-0',
  'level-1',
  'level-2',
  'level-3',
  'level-4',
] as const;
export type Shape = (typeof SHAPES)[number];
export type End = (typeof ENDS)[number];
export type Role = (typeof ROLES)[number];
export type Tone = (typeof TONES)[number];

/** The tone mark letters (spec "Colour-vision rule"). */
export const TONE_MARK: Record<Exclude<Tone, 'neutral'>, string> = {
  good: '+',
  warn: '!',
  bad: 'x',
  'level-0': '0',
  'level-1': '1',
  'level-2': '2',
  'level-3': '3',
  'level-4': '4',
};
export const TONE_LABEL: Record<Exclude<Tone, 'neutral'>, string> = {
  good: 'good',
  warn: 'warning',
  bad: 'bad',
  'level-0': 'level 0',
  'level-1': 'level 1',
  'level-2': 'level 2',
  'level-3': 'level 3',
  'level-4': 'level 4',
};
/** The fixed words of the end legend entries (spec "Legend"). */
export const END_LABEL: Record<Exclude<End, 'none' | 'arrow'>, string> = {
  open: 'open arrow',
  'triangle-hollow': 'inheritance',
  diamond: 'aggregation',
  'diamond-filled': 'composition',
  circle: 'circle',
  'crow-one': 'exactly one',
  'crow-zero-one': 'zero or one',
  'crow-one-many': 'one or more',
  'crow-zero-many': 'zero or more',
};
/** Role fill slots of `fills.kind` (spec "Fills"). */
export const ROLE_SLOT: Record<Role, number> = {
  neutral: 0,
  external: 0,
  person: 1,
  frontend: 2,
  edge: 2,
  service: 3,
  system: 3,
  workflow: 4,
  messaging: 5,
  store: 6,
};

export const STYLES = ['classic', 'line'] as const;
export const VARIANTS = ['light', 'dark'] as const;
export type StyleId = (typeof STYLES)[number];
export type VariantId = (typeof VARIANTS)[number];
export const COMBOS = STYLES.flatMap((style) => VARIANTS.map((variant) => ({ style, variant })));
export const tokensOf = (style: string, variant: string): Json =>
  resolveTokens(style, variant as VariantId) as Json;

// ---------- independent fill arithmetic (spec "Fills") --------------------------------------------------------------

/** `fills.kind[1 + (s - 1) mod (n - 1)]` for a slot s >= 1, `fills.kind[0]` for 0. */
export function roleFill(t: Json, role: Role): string {
  const s = ROLE_SLOT[role];
  const kinds = t.fills.kind as string[];
  return s === 0 ? kinds[0]! : kinds[1 + ((s - 1) % (kinds.length - 1))]!;
}
const hex2 = (n: number) => n.toString(16).padStart(2, '0');
/** `ramp[0] + (ramp[1] - ramp[0]) * i / 4` per sRGB channel, rounded half up. */
export function levelFill(ramp: [string, string], i: number): string {
  const a = rgbOf(ramp[0]);
  const b = rgbOf(ramp[1]);
  return `#${[0, 1, 2].map((c) => hex2(Math.floor(a[c]! + ((b[c]! - a[c]!) * i) / 4 + 0.5))).join('')}`;
}
/** Text on a level fill: ink or page, whichever contrasts more; ties go to ink. */
export function levelText(t: Json, i: number): string {
  const bg = levelFill(t.ramp, i);
  return ratio(t.colour.ink, bg) >= ratio(t.colour.page, bg) ? t.colour.ink : t.colour.page;
}
/** The fill attribute a painter writes for a `Fill` token (`tone:<name>` is a pattern reference). */
export const fillAttr = (fill: string): string =>
  fill.startsWith('tone:') ? `url(#tone-${fill.slice(5)})` : fill;
/** The expected fill (as written) of a node, by the spec's order: unresolved, muted, tone, role, kind, neutral. */
export function expectedFill(
  t: Json,
  style: string,
  variant: string,
  n: {
    kind?: string;
    unresolved?: boolean;
    emphasis?: string;
    role?: Role;
    tone?: Tone;
  },
  stable: (style: string, variant: string, kind?: string) => string,
): string {
  if (n.unresolved) return fillAttr(t.colour.unresolvedFill);
  if (n.emphasis === 'muted') return fillAttr(t.colour.page);
  if (n.tone !== undefined) {
    if (n.tone === 'neutral') return fillAttr(t.fills.kind[0]);
    if (n.tone === 'good' || n.tone === 'warn' || n.tone === 'bad')
      return fillAttr(t.fills.tone[n.tone]);
    return levelFill(t.ramp, Number(n.tone.slice(6)));
  }
  if (n.role !== undefined) return fillAttr(roleFill(t, n.role));
  return fillAttr(stable(style, variant, n.kind));
}

// ---------- fixtures ----------------------------------------------------------------------------------------------

/** One node per Shape (label = the shape name), one per Tone except neutral, one per Role; no edges. */
export function shapeSheet(): any {
  return ir([
    ...SHAPES.map((s) => node(`shape-${s}`, { label: s, kind: 'shape', draw: { shape: s } })),
    ...TONES.filter((t) => t !== 'neutral').map((t) =>
      node(`tone-${t}`, { label: `tone ${t}`, kind: 'tone', draw: { tone: t } }),
    ),
    ...ROLES.map((r) => node(`role-${r}`, { label: `role ${r}`, kind: 'role', draw: { role: r } })),
  ]);
}

/**
 * Per End one edge `head` = End between two boxes; three edges with `tail` (diamond, crow-zero-many, circle); one
 * unresolved and one highlighted edge with `head: "triangle-hollow"`.
 */
export function endsSheet(): any {
  const specs: { draw: Record<string, unknown>; extra?: Record<string, unknown> }[] = [
    ...ENDS.map((e) => ({ draw: { head: e } })),
    ...(['diamond', 'crow-zero-many', 'circle'] as const).map((e) => ({ draw: { tail: e } })),
    { draw: { head: 'triangle-hollow' }, extra: { unresolved: true, reason: 'not analyzed' } },
    { draw: { head: 'triangle-hollow', emphasis: 'highlight' } },
  ];
  const nodes: unknown[] = [];
  const edges: unknown[] = [];
  specs.forEach((s, i) => {
    nodes.push(
      node(`a${i}`, { label: `from ${i}`, kind: 'box' }),
      node(`b${i}`, { label: `to ${i}`, kind: 'box' }),
    );
    edges.push(edge(`a${i}`, `b${i}`, { id: `e${i}`, ...(s.extra ?? {}), draw: s.draw }));
  });
  return ir(nodes, edges);
}

// ---------- rendering under a style ---------------------------------------------------------------------------------

/** Renders in process under a registry style (the process style is put back). */
export async function drawStyled(
  style: string,
  raw: unknown,
  over: Partial<RenderRequest> = {},
): Promise<Drawn> {
  setRenderStyle(style);
  try {
    return await renderIn(raw, { format: 'svg', ...over });
  } finally {
    setRenderStyle('classic');
  }
}

// ---------- SVG reading: elements, paths, outlines -----------------------------------------------------------------

export type Pt = [number, number];

const NUM = /[MmLlHhVvCcSsQqTtAaZz]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/g;
const ARGS: Record<string, number> = { m: 2, l: 2, h: 1, v: 1, c: 6, q: 4, a: 7, z: 0 };

function arcPoints(
  x1: number,
  y1: number,
  rxIn: number,
  ryIn: number,
  phiDeg: number,
  fa: number,
  fs: number,
  x2: number,
  y2: number,
  steps: number,
): Pt[] {
  let rx = Math.abs(rxIn);
  let ry = Math.abs(ryIn);
  if (rx === 0 || ry === 0 || (x1 === x2 && y1 === y2)) return [[x2, y2]];
  const phi = (phiDeg * Math.PI) / 180;
  const cos = Math.cos(phi);
  const sin = Math.sin(phi);
  const dx = (x1 - x2) / 2;
  const dy = (y1 - y2) / 2;
  const x1p = cos * dx + sin * dy;
  const y1p = -sin * dx + cos * dy;
  const lam = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lam > 1) {
    rx *= Math.sqrt(lam);
    ry *= Math.sqrt(lam);
  }
  const sign = fa === fs ? -1 : 1;
  const num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
  const den = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
  const coef = sign * Math.sqrt(Math.max(0, num / den));
  const cxp = (coef * rx * y1p) / ry;
  const cyp = (-coef * ry * x1p) / rx;
  const cx = cos * cxp - sin * cyp + (x1 + x2) / 2;
  const cy = sin * cxp + cos * cyp + (y1 + y2) / 2;
  const th1 = Math.atan2((y1p - cyp) / ry, (x1p - cxp) / rx);
  const th2 = Math.atan2((-y1p - cyp) / ry, (-x1p - cxp) / rx);
  let dth = th2 - th1;
  if (fs === 0 && dth > 0) dth -= 2 * Math.PI;
  if (fs === 1 && dth < 0) dth += 2 * Math.PI;
  const out: Pt[] = [];
  for (let i = 1; i <= steps; i++) {
    const t = th1 + (dth * i) / steps;
    out.push([
      cx + cos * rx * Math.cos(t) - sin * ry * Math.sin(t),
      cy + sin * rx * Math.cos(t) + cos * ry * Math.sin(t),
    ]);
  }
  return out;
}

/** SVG path data (M L H V C Q A Z, absolute or relative) as polylines, one per subpath; curves and arcs are sampled. */
export function flattenPath(d: string, steps = 24): Pt[][] {
  const tok = d.match(NUM) ?? [];
  const subs: Pt[][] = [];
  let cur: Pt[] = [];
  let x = 0;
  let y = 0;
  let sx = 0;
  let sy = 0;
  let i = 0;
  let cmd = '';
  const num = (): number => {
    const v = Number(tok[i++]);
    if (!Number.isFinite(v)) throw new Error(`bad number in path: ${d.slice(0, 80)}`);
    return v;
  };
  while (i < tok.length) {
    if (/^[A-Za-z]$/.test(tok[i]!)) cmd = tok[i++]!;
    else if (cmd === '') throw new Error(`path does not start with a command: ${d.slice(0, 80)}`);
    else if (cmd === 'M') cmd = 'L';
    else if (cmd === 'm') cmd = 'l';
    const rel = cmd === cmd.toLowerCase();
    const up = cmd.toUpperCase();
    if (!(up.toLowerCase() in ARGS)) throw new Error(`unsupported path command ${cmd}`);
    const ox = rel ? x : 0;
    const oy = rel ? y : 0;
    if (up === 'Z') {
      if (cur.length) cur.push([sx, sy]);
      x = sx;
      y = sy;
      continue;
    }
    if (up === 'M') {
      if (cur.length > 1) subs.push(cur);
      x = ox + num();
      y = oy + num();
      sx = x;
      sy = y;
      cur = [[x, y]];
    } else if (up === 'L') {
      x = ox + num();
      y = oy + num();
      cur.push([x, y]);
    } else if (up === 'H') {
      x = ox + num();
      cur.push([x, y]);
    } else if (up === 'V') {
      y = oy + num();
      cur.push([x, y]);
    } else if (up === 'C') {
      const p1: Pt = [ox + num(), oy + num()];
      const p2: Pt = [ox + num(), oy + num()];
      const p3: Pt = [ox + num(), oy + num()];
      for (let k = 1; k <= steps; k++) {
        const t = k / steps;
        const u = 1 - t;
        cur.push([
          u * u * u * x + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
          u * u * u * y + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
        ]);
      }
      x = p3[0];
      y = p3[1];
    } else if (up === 'Q') {
      const p1: Pt = [ox + num(), oy + num()];
      const p2: Pt = [ox + num(), oy + num()];
      for (let k = 1; k <= steps; k++) {
        const t = k / steps;
        const u = 1 - t;
        cur.push([
          u * u * x + 2 * u * t * p1[0] + t * t * p2[0],
          u * u * y + 2 * u * t * p1[1] + t * t * p2[1],
        ]);
      }
      x = p2[0];
      y = p2[1];
    } else if (up === 'A') {
      const rx = num();
      const ry = num();
      const rot = num();
      const fa = num();
      const fs = num();
      const nx = ox + num();
      const ny = oy + num();
      cur.push(...arcPoints(x, y, rx, ry, rot, fa, fs, nx, ny, steps));
      x = nx;
      y = ny;
    } else throw new Error(`unsupported path command ${cmd}`);
  }
  if (cur.length > 1) subs.push(cur);
  return subs;
}

export interface El {
  tag: string;
  attrs: Record<string, string>;
}
/** Drawing elements (not text) of a piece of SVG, in document order. */
export function elements(html: string): El[] {
  const out: El[] = [];
  for (const m of html.matchAll(
    /<(rect|circle|ellipse|path|polygon|polyline|line)\b([^>]*?)\/?>/g,
  )) {
    const attrs: Record<string, string> = {};
    for (const a of m[2]!.matchAll(/([\w:-]+)="([^"]*)"/g)) attrs[a[1]!] = a[2]!;
    out.push({ tag: m[1]!, attrs });
  }
  return out;
}
const n = (el: El, k: string): number => Number(el.attrs[k] ?? 0);
/** The polylines of one element. */
export function polysOf(el: El): Pt[][] {
  const a = el.attrs;
  switch (el.tag) {
    case 'rect': {
      const [x, y, w, h] = [n(el, 'x'), n(el, 'y'), n(el, 'width'), n(el, 'height')];
      return [
        [
          [x, y],
          [x + w, y],
          [x + w, y + h],
          [x, y + h],
          [x, y],
        ],
      ];
    }
    case 'circle':
    case 'ellipse': {
      const rx = el.tag === 'circle' ? n(el, 'r') : n(el, 'rx');
      const ry = el.tag === 'circle' ? n(el, 'r') : n(el, 'ry');
      const pts: Pt[] = [];
      for (let k = 0; k <= 64; k++) {
        const t = (k / 64) * 2 * Math.PI;
        pts.push([n(el, 'cx') + rx * Math.cos(t), n(el, 'cy') + ry * Math.sin(t)]);
      }
      return [pts];
    }
    case 'line':
      return [
        [
          [n(el, 'x1'), n(el, 'y1')],
          [n(el, 'x2'), n(el, 'y2')],
        ],
      ];
    case 'polygon':
    case 'polyline': {
      const v = (a.points ?? '')
        .split(/[\s,]+/)
        .filter(Boolean)
        .map(Number);
      const pts: Pt[] = [];
      for (let k = 0; k + 1 < v.length; k += 2) pts.push([v[k]!, v[k + 1]!]);
      if (el.tag === 'polygon' && pts.length) pts.push(pts[0]!);
      return [pts];
    }
    default:
      return flattenPath(a.d ?? '');
  }
}

export const bboxOf = (
  polys: Pt[][],
): { minX: number; minY: number; maxX: number; maxY: number; w: number; h: number } => {
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const p of polys)
    for (const [x, y] of p) {
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  return { minX, minY, maxX, maxY, w: maxX - minX, h: maxY - minY };
};

export function distToPolys(p: Pt, polys: Pt[][]): number {
  let best = Infinity;
  for (const poly of polys)
    for (let k = 0; k + 1 < poly.length; k++) {
      const [ax, ay] = poly[k]!;
      const [bx, by] = poly[k + 1]!;
      const dx = bx - ax;
      const dy = by - ay;
      const l2 = dx * dx + dy * dy;
      const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - ax) * dx + (p[1] - ay) * dy) / l2));
      best = Math.min(best, Math.hypot(p[0] - (ax + t * dx), p[1] - (ay + t * dy)));
    }
  return best;
}
/** Distance from a point to a rectangle (0 inside). */
export const distToBox = (
  p: Pt,
  b: { minX: number; minY: number; maxX: number; maxY: number },
): number =>
  Math.hypot(Math.max(b.minX - p[0], 0, p[0] - b.maxX), Math.max(b.minY - p[1], 0, p[1] - b.maxY));

/** The html with every group that has one of the class tokens cut out (outermost first, nested ones go with them). */
export function stripGroups(html: string, tokens: string[]): string {
  let out = html;
  for (;;) {
    const hit = tokens
      .flatMap((t) => groupsWith(out.slice(1), t))
      .sort((a, b) => a.index - b.index)[0];
    if (!hit) return out;
    const start = hit.index + 1;
    out = out.slice(0, start) + out.slice(start + hit.html.length);
  }
}
/** Piece of a node's markup that is its body: no text, no title, no tone mark, badge, step circle. */
export const bodyOf = (nodeHtml: string): string =>
  stripGroups(nodeHtml, ['draw_tone', 'draw_badge', 'draw_step'])
    .replace(/<text\b[\s\S]*?<\/text>/g, '')
    .replace(/<title\b[\s\S]*?<\/title>/g, '');
export const bodyElements = (nodeHtml: string): El[] => elements(bodyOf(nodeHtml));
export const bodyPolys = (nodeHtml: string): Pt[][] => bodyElements(nodeHtml).flatMap(polysOf);
/** The fill attributes of the body elements, as written. */
export const bodyFills = (nodeHtml: string): string[] =>
  bodyElements(nodeHtml).flatMap((e) => (e.attrs.fill !== undefined ? [e.attrs.fill] : []));
/** The geometry of a node, without any paint: tag and geometric attributes of every body element. */
export const geometryKey = (nodeHtml: string): string =>
  bodyElements(nodeHtml)
    .map(
      (e) =>
        `${e.tag}:${[
          'x',
          'y',
          'width',
          'height',
          'rx',
          'ry',
          'cx',
          'cy',
          'r',
          'd',
          'points',
          'x1',
          'y1',
          'x2',
          'y2',
        ]
          .map((k) => `${k}=${e.attrs[k] ?? ''}`)
          .join(',')}`,
    )
    .join('|');

/** The node group whose text equals `label` (the group's visible `<text>` elements, tone mark and badge aside). */
export function nodeByLabel(svg: string, label: string): string {
  for (const g of nodeGroups(svg)) {
    const texts = [
      ...stripGroups(g.html, ['draw_tone', 'draw_badge']).matchAll(
        /<text\b[^>]*>([\s\S]*?)<\/text>/g,
      ),
    ].map((m) => textOf(m[1]!));
    if (texts.includes(label)) return g.html;
  }
  throw new Error(`no node drawn with the label ${JSON.stringify(label)}`);
}
/** The fill and text colour of the label text of a node. */
export function labelFill(nodeHtml: string, label: string): string | undefined {
  const stripped = stripGroups(nodeHtml, ['draw_tone', 'draw_badge']);
  for (const m of stripped.matchAll(/<text\b([^>]*)>([\s\S]*?)<\/text>/g))
    if (textOf(m[2]!) === label) return /\bfill="([^"]*)"/.exec(m[1]!)?.[1];
  return undefined;
}

/** The tone mark of a node: group, circle, text. */
export function toneMark(
  nodeHtml: string,
): { tone: string; text: string; html: string } | undefined {
  const g = groupsWith(nodeHtml.slice(1), 'draw_tone')[0];
  if (!g) return undefined;
  return {
    tone: /\bdata-tone="([^"]*)"/.exec(g.attrs)?.[1] ?? '',
    text: textOf(g.html),
    html: g.html,
  };
}

/** Both ends of an edge's first path: tail first, head last. */
export function routeEnds(edgeHtml: string): { tail: Pt; head: Pt; points: Pt[] } {
  const path = elements(edgeHtml).find((e) => e.tag === 'path');
  if (!path) throw new Error('edge without a path');
  const pts = flattenPath(path.attrs.d ?? '').flat();
  return { tail: pts[0]!, head: pts[pts.length - 1]!, points: pts };
}
/** The step number printed in an edge group (the `draw_step` circle), when it has one. */
export function stepOfEdge(edgeHtml: string): number | undefined {
  const g = groupsWith(edgeHtml.slice(1), 'draw_step')[0];
  return g ? Number(textOf(g.html)) : undefined;
}

// ---------- markers --------------------------------------------------------------------------------------------------

export interface Marker {
  id: string;
  attrs: Record<string, string>;
  html: string;
}
export function markers(svg: string): Marker[] {
  return [...svg.matchAll(/<marker\b([^>]*)>([\s\S]*?)<\/marker>/g)].map((m) => {
    const attrs: Record<string, string> = {};
    for (const a of m[1]!.matchAll(/([\w:-]+)="([^"]*)"/g)) attrs[a[1]!] = a[2]!;
    return { id: attrs.id ?? '', attrs, html: m[2]! };
  });
}
/** Marker ids in document order. */
export const markerIds = (svg: string): string[] => markers(svg).map((m) => m.id);
/** `{ x, y, w, h }` of the marker's viewBox. */
export function viewBoxOf(m: Marker): { x: number; y: number; w: number; h: number } {
  const v = (m.attrs.viewBox ?? '').split(/\s+/).map(Number);
  return { x: v[0]!, y: v[1]!, w: v[2]!, h: v[3]! };
}
/** The marker ids an edge's path refers to: `{ end, start }`. */
export function markerRefs(edgeHtml: string): { end?: string; start?: string } {
  const path = /<path\b[^>]*>/.exec(edgeHtml)?.[0] ?? '';
  const end = /\bmarker-end="url\(#([^)]*)\)"/.exec(path)?.[1];
  const start = /\bmarker-start="url\(#([^)]*)\)"/.exec(path)?.[1];
  return { ...(end !== undefined ? { end } : {}), ...(start !== undefined ? { start } : {}) };
}
export const strokeOfEdge = (edgeHtml: string): string | undefined =>
  /<path\b[^>]*\bstroke="([^"]+)"/.exec(edgeHtml)?.[1];
/** Every paint value (fill and stroke) in a piece of SVG. */
export const paints = (html: string): string[] => [
  ...new Set([...html.matchAll(/\b(?:fill|stroke)="([^"]*)"/g)].map((m) => m[1]!)),
];

// ---------- colour vision ---------------------------------------------------------------------------------------------

// Machado, Oliveira and Fernandes 2009, severity 1 (applied to linear sRGB).
const CVD: Record<string, number[][]> = {
  protan: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  deutan: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
  tritan: [
    [1.255528, -0.076749, -0.178779],
    [-0.078411, 0.930809, 0.147602],
    [0.004733, 0.691367, 0.3039],
  ],
};
const toLin = (v: number) => {
  const s = v / 255;
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
};
function lab(rgbLin: number[]): number[] {
  const [r, g, b] = rgbLin as [number, number, number];
  const X = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047;
  const Y = 0.2126729 * r + 0.7151522 * g + 0.072175 * b;
  const Z = (0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883;
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116);
  return [116 * f(Y) - 16, 500 * (f(X) - f(Y)), 200 * (f(Y) - f(Z))];
}
/** CIE76 distance of two colours as seen under one kind of colour blindness (or `normal`). */
export function seenApart(a: string, b: string, kind: 'normal' | keyof typeof CVD): number {
  const sim = (hex: string) => {
    const lin = rgbOf(hex).map(toLin);
    const m = CVD[kind];
    const out = m ? m.map((row) => row[0]! * lin[0]! + row[1]! * lin[1]! + row[2]! * lin[2]!) : lin;
    return lab(out.map((v) => Math.min(1, Math.max(0, v))));
  };
  const [p, q] = [sim(a), sim(b)];
  return Math.hypot(p[0]! - q[0]!, p[1]! - q[1]!, p[2]! - q[2]!);
}
/**
 * Pairs of toned nodes of a shape sheet (labels `tone <name>`) that only colour could tell apart: the two marks are
 * equal or missing, and the fills are less than 12 apart (CIE76) for normal sight, protanopia, deuteranopia or
 * tritanopia. Colour never carries meaning alone (spec "Colour-vision rule"): with the marks drawn the list is empty.
 */
export function colourOnlyPairs(svg: string): string[][] {
  const toned = nodeGroups(svg).flatMap((g) => {
    const label = [
      ...stripGroups(g.html, ['draw_tone', 'draw_badge']).matchAll(
        /<text\b[^>]*>([\s\S]*?)<\/text>/g,
      ),
    ]
      .map((m) => textOf(m[1]!))
      .find((t) => t.startsWith('tone '));
    const fill = bodyFills(g.html).find((f) => /^#[0-9a-f]{6}$/.test(f));
    if (!label || !fill) return [];
    return [{ label, letter: toneMark(g.html)?.text, fill }];
  });
  const out: string[][] = [];
  for (let i = 0; i < toned.length; i++)
    for (let j = i + 1; j < toned.length; j++) {
      const [a, b] = [toned[i]!, toned[j]!];
      const markTells = a.letter !== undefined && b.letter !== undefined && a.letter !== b.letter;
      const colourTells = (['normal', 'protan', 'deutan', 'tritan'] as const).every(
        (k) => seenApart(a.fill, b.fill, k) >= 12,
      );
      if (!markTells && !colourTells) out.push([a.label, b.label]);
    }
  return out;
}

// ---------- the legend, derived from the IR by the spec's rules ------------------------------------------------------

const byUnit = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
type Emph = 'highlight' | 'muted' | undefined;
const emphOf = (item: any): Emph => {
  const e = item.draw?.emphasis as Emph;
  if (item.unresolved === true) return e === 'highlight' ? 'highlight' : undefined;
  if (e) return e;
  return item.attrs?.highlight === true ? 'highlight' : undefined;
};
const STYLE_ORDER = ['solid', 'dashed', 'dotted', 'thick'];

/**
 * The legend keys in drawing order before the 12-entry cap (spec "Legend", draw.md "Frame"): unresolved, style:*,
 * emphasis:*, step, tone:*, role:*, end:*, kind:*. The generators of the tests only put tone, role and ends on
 * resolved, non-muted items, where the spec is unambiguous.
 */
export function expectedShapeLegend(g: any): { keys: string[]; roleLabels: Map<string, string> } {
  const nodes: any[] = g.nodes ?? [];
  const edges: any[] = g.edges ?? [];
  const keys: string[] = [];
  const roleLabels = new Map<string, string>();
  if (nodes.some((x) => x.unresolved === true) || edges.some((x) => x.unresolved === true))
    keys.push('unresolved');
  if (g.draw?.legend === 'none') return { keys, roleLabels };
  const resolvedEdges = edges.filter((e) => e.unresolved !== true);
  const styles = new Set(resolvedEdges.map((e) => e.draw?.style ?? 'solid'));
  if (styles.size >= 2) for (const s of STYLE_ORDER) if (styles.has(s)) keys.push(`style:${s}`);
  const all = [...nodes, ...edges];
  if (all.some((x) => emphOf(x) === 'highlight')) keys.push('emphasis:highlight');
  if (all.some((x) => emphOf(x) === 'muted')) keys.push('emphasis:muted');
  if (edges.some((e) => e.draw?.step !== undefined)) keys.push('step');
  const shown = nodes.filter((x) => x.unresolved !== true && emphOf(x) !== 'muted');
  for (const t of TONES)
    if (t !== 'neutral' && shown.some((x) => x.draw?.tone === t)) keys.push(`tone:${t}`);
  const untoned = shown.filter((x) => x.draw?.tone === undefined);
  const slots = new Map<number, Role[]>();
  for (const r of ROLES)
    if (untoned.some((x) => x.draw?.role === r)) {
      const s = ROLE_SLOT[r];
      slots.set(s, [...(slots.get(s) ?? []), r]);
    }
  const byFirst = [...slots.values()].sort((a, b) => ROLES.indexOf(a[0]!) - ROLES.indexOf(b[0]!));
  for (const rs of byFirst) {
    keys.push(`role:${rs[0]}`);
    roleLabels.set(`role:${rs[0]}`, rs.join(', '));
  }
  for (const e of ENDS)
    if (
      e !== 'none' &&
      e !== 'arrow' &&
      edges.some((x) => x.draw?.head === e || x.draw?.tail === e)
    )
      keys.push(`end:${e}`);
  const kinds = [
    ...new Set(
      untoned.filter((x) => x.draw?.role === undefined).map((x) => (x.kind ?? '') as string),
    ),
  ].sort(byUnit);
  if (kinds.length >= 2) kinds.forEach((_, i) => keys.push(`kind:${i}`));
  return { keys, roleLabels };
}
/** What is drawn: the first 12, then `more` when others qualified; `unresolved` is never folded. */
export function expectedShapeDrawnKeys(g: any): { keys: string[]; more: number } {
  const all = expectedShapeLegend(g).keys;
  if (all.length <= 12) return { keys: all, more: 0 };
  return { keys: [...all.slice(0, 12), 'more'], more: all.length - 12 };
}

// ---------- a style spec with the new tokens that passes the gate -----------------------------------------------------

/**
 * `probeSpec` of test/helpers/styles.ts with the tokens of the shapes-and-ends spec ("Style tokens"): `shape.group` and
 * `shape.edgeCorner` removed; `node.fill`, `arrow`, `group.title`, `tile.stroke` and `fills.tone` added. Every colour is
 * chosen so that the gate passes (checked against the independent contrast function).
 */
export function probeSpecShapes(patch?: (s: Json) => void): Json {
  return probeSpec((s) => {
    const tone = {
      light: { good: '#b7e4c7', warn: '#ffe8a3', bad: '#ffc9c9' },
      dark: { good: '#1b5e20', warn: '#7a4b00', bad: '#7f1d1d' },
    };
    for (const v of ['light', 'dark'] as const) {
      const t = s.variants[v];
      t.shape = { node: t.shape.node };
      t.node = { fill: 'solid' };
      t.arrow = 'filled';
      t.group = { title: 'inline' };
      t.tile = { stroke: 'page' };
      t.fills.tone = { ...tone[v] };
    }
    patch?.(s);
  });
}

/** Failures of the contrast gate that mention one of the substrings (as `fg` or `bg`). */
export const failuresAbout = (failures: Json[], ...parts: string[]): Json[] =>
  failures.filter((f) =>
    parts.some((p) => String(f.fg).includes(p) || String(f.bg ?? '').includes(p)),
  );

// ---------- graphs for the painter tests ---------------------------------------------------------------------------------

/** Pairs of nodes `N<i>a` -> `N<i>b`, one per shape, every edge numbered (step i + 1) so that routes can be told apart. */
export function pairsPerShape(
  shapes: readonly Shape[] = SHAPES,
  edgeDraw: Record<string, unknown> = {},
): any {
  const nodes: unknown[] = [];
  const edges: unknown[] = [];
  shapes.forEach((s, i) => {
    nodes.push(
      node(`a${i}`, { label: `N${i}a`, draw: { shape: s } }),
      node(`b${i}`, { label: `N${i}b`, draw: { shape: s } }),
    );
    edges.push(edge(`a${i}`, `b${i}`, { draw: { step: i + 1, ...edgeDraw } }));
  });
  return ir(nodes, edges);
}

export { sliceGroup };

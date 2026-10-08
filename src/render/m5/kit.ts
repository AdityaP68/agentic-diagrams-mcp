// Small SVG drawing kit for the M5 renderers. Pure; worker-safe (no enums, no parameter properties).
// Every drawn box is <g class="node|cell" data-id ...><rect class="box"/>...<text/></g>, every edge a
// <path class="edge" data-from data-to>, so the drawn result can be checked from the SVG alone.
import type { Key } from '../../ds/common.ts';
import { keyText, safeText } from '../../ds/common.ts';

export { safeText };
import { SYSTEM_FONT_STACK, measureText } from '../font.ts';
import { layoutLabel } from '../labels.ts';
import { esc, n } from '../svg.ts';
import { THEMES, toneDefs, type Theme, type ThemeName } from '../theme.ts';

export const FONT = 13;
export const SMALL = 11;
export const MARGIN = 16;

/** Display text of a key (never empty). */
export const labelOf = (k: Key): string => safeText(keyText(k)) || '(blank)';
export const textOf = (s: string): string => safeText(s) || '(blank)';

/** Single line fitted to maxW with an ellipsis. */
export function fit(text: string, size: number, maxW: number): string {
  if (measureText(text, size) <= maxW) return text;
  return layoutLabel(text, { fontSize: size, maxWidth: Math.max(8, maxW), maxLines: 1 }).lines[0]!;
}

/** Uniform box width for a set of texts: widest text plus padding, clamped. */
export function boxWidth(
  texts: string[],
  size: number,
  pad: number,
  min: number,
  max: number,
): number {
  let w = 0;
  for (const t of texts) w = Math.max(w, measureText(t, size));
  return Math.ceil(Math.min(max, Math.max(min, w + 2 * pad)));
}

export interface Pal {
  t: Theme;
  hl: string;
  hlStroke: string;
  dep: string;
  path: string;
  sorted: string;
  pivot: string;
  range: string;
  redFill: string;
  redStroke: string;
  blackFill: string;
  blackText: string;
  muted: string;
  head: string;
  bar: string;
}

const EXTRA: Record<ThemeName, Omit<Pal, 't'>> = {
  light: {
    hl: '#fde68a',
    hlStroke: '#b45309',
    dep: '#dbeafe',
    path: '#bbf7d0',
    sorted: '#dcfce7',
    pivot: '#fbcfe8',
    range: '#e0f2fe',
    redFill: '#fecaca',
    redStroke: '#b91c1c',
    blackFill: '#1e293b',
    blackText: '#f8fafc',
    muted: '#f1f5f9',
    head: '#e2e8f0',
    bar: '#94a3b8',
  },
  dark: {
    hl: '#78350f',
    hlStroke: '#fbbf24',
    dep: '#1e3a8a',
    path: '#14532d',
    sorted: '#14532d',
    pivot: '#831843',
    range: '#0c4a6e',
    redFill: '#7f1d1d',
    redStroke: '#fca5a5',
    blackFill: '#020617',
    blackText: '#f8fafc',
    muted: '#1e293b',
    head: '#334155',
    bar: '#64748b',
  },
  // the line style: no tinted fills; emphasis is a strong outline (the accent) and inverted black nodes
  'line-light': {
    hl: 'url(#tone-accent-hatch)',
    hlStroke: '#227702',
    dep: 'url(#tone-cross)',
    path: 'url(#tone-accent-dots)',
    sorted: 'url(#tone-hatch)',
    pivot: 'url(#tone-dense)',
    range: 'url(#tone-dots)',
    redFill: '#ffffff',
    redStroke: '#c62828',
    blackFill: '#000000',
    blackText: '#ffffff',
    muted: '#ffffff',
    head: 'url(#tone-dots)',
    bar: '#000000',
  },
  'line-dark': {
    hl: 'url(#tone-accent-hatch)',
    hlStroke: '#83d670',
    dep: 'url(#tone-cross)',
    path: 'url(#tone-accent-dots)',
    sorted: 'url(#tone-hatch)',
    pivot: 'url(#tone-dense)',
    range: 'url(#tone-dots)',
    redFill: '#000000',
    redStroke: '#ff7b7b',
    blackFill: '#ffffff',
    blackText: '#000000',
    muted: '#000000',
    head: 'url(#tone-dots)',
    bar: '#ffffff',
  },
};
export const pal = (theme: ThemeName): Pal => ({ t: THEMES[theme], ...EXTRA[theme] });

export interface Frag {
  w: number;
  h: number;
  svg: string;
  drawn: number;
}

type Data = Record<string, string | number | boolean | undefined>;
const attrs = (d: Data | undefined): string => {
  if (!d) return '';
  let s = '';
  for (const [k, v] of Object.entries(d))
    if (v !== undefined) s += ` data-${k}="${esc(String(v))}"`;
  return s;
};

export interface TextLine {
  text: string;
  size?: number;
  fill?: string;
}
export interface BoxOpts {
  /** Pre-allocated id (from Doc.id); otherwise one is assigned. */
  id?: string;
  cls?: 'node' | 'cell';
  /** Equal-width cells with their own text (dividers are drawn between them). */
  cellTexts?: string[];
  extra?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** One line (fitted to the box). */
  text?: string;
  lines?: TextLine[];
  fill?: string;
  stroke?: string;
  sw?: number;
  dash?: string;
  textFill?: string;
  data?: Data;
  title?: string;
  /** x offsets (relative to the box) of vertical dividers. */
  parts?: number[];
  /** Inner second outline (double border). */
  double?: boolean;
  rx?: number;
  /** Extra SVG appended inside the group (decorations that belong to the box). */
  extraSvg?: string;
  /** Text area override: [left, right] x offsets relative to the box (for multi-part boxes). */
  textSpan?: [number, number];
}
export interface EdgeOpts {
  from: string;
  to: string;
  d: string;
  /** Arrow tip and unit direction (omit for no arrowhead). */
  head?: { x: number; y: number; dx: number; dy: number };
  rel?: string;
  dash?: string;
  color?: string;
  sw?: number;
  data?: Data;
}

export class Doc {
  p: Pal;
  prefix: string;
  body = '';
  maxX = 0;
  maxY = 0;
  drawn = 0;
  seq = 0;
  constructor(p: Pal, prefix = '') {
    this.p = p;
    this.prefix = prefix;
  }
  ext(x: number, y: number): void {
    if (x > this.maxX) this.maxX = x;
    if (y > this.maxY) this.maxY = y;
  }
  id(kind: 'n' | 'c'): string {
    return `${this.prefix}${kind}${this.seq++}`;
  }
  box(o: BoxOpts): string {
    const t = this.p.t;
    const id = o.id ?? this.id(o.cls === 'cell' ? 'c' : 'n');
    const cls = `${o.cls ?? 'node'}${o.extra ? ` ${o.extra}` : ''}`;
    const sw = o.sw ?? 1.5;
    const stroke = o.stroke ?? t.nodeStroke;
    let s = `<g class="${esc(cls)}" data-id="${id}"${attrs(o.data)}>`;
    if (o.title !== undefined) s += `<title>${esc(o.title)}</title>`;
    s += `<rect class="box" x="${n(o.x)}" y="${n(o.y)}" width="${n(o.w)}" height="${n(o.h)}" rx="${o.rx ?? 4}" fill="${o.fill ?? t.kindFills[0]}" stroke="${stroke}" stroke-width="${sw}"${o.dash ? ` stroke-dasharray="${o.dash}"` : ''}/>`;
    if (o.double)
      s += `<rect class="part" x="${n(o.x + 3)}" y="${n(o.y + 3)}" width="${n(o.w - 6)}" height="${n(o.h - 6)}" rx="2" fill="none" stroke="${stroke}" stroke-width="1"/>`;
    const cells = o.cellTexts;
    if (cells && cells.length) {
      const cw = o.w / cells.length;
      for (let i = 0; i < cells.length; i++) {
        if (i > 0)
          s += `<line class="part" x1="${n(o.x + i * cw)}" y1="${n(o.y)}" x2="${n(o.x + i * cw)}" y2="${n(o.y + o.h)}" stroke="${stroke}" stroke-width="1"/>`;
        const shown = fit(cells[i]!, FONT, cw - 8);
        s += `<text x="${n(o.x + (i + 0.5) * cw)}" y="${n(o.y + o.h / 2 + FONT * 0.35)}" font-size="${FONT}" text-anchor="middle" fill="${o.textFill ?? t.text}">${esc(shown)}</text>`;
      }
    }
    for (const px of o.parts ?? [])
      s += `<line class="part" x1="${n(o.x + px)}" y1="${n(o.y)}" x2="${n(o.x + px)}" y2="${n(o.y + o.h)}" stroke="${stroke}" stroke-width="1"/>`;
    const lines: TextLine[] = o.lines ?? (o.text !== undefined ? [{ text: o.text }] : []);
    const span = o.textSpan ?? [0, o.w];
    const cx = o.x + (span[0] + span[1]) / 2;
    const avail = span[1] - span[0] - 8;
    const lh = lines.reduce((a, l) => a + (l.size ?? FONT) * 1.25, 0);
    let top = o.y + (o.h - lh) / 2;
    for (const l of lines) {
      const size = l.size ?? FONT;
      const lineH = size * 1.25;
      const shown = fit(l.text, size, avail);
      s += `<text x="${n(cx)}" y="${n(top + lineH / 2 + size * 0.35)}" font-size="${size}" text-anchor="middle" fill="${l.fill ?? o.textFill ?? t.text}">${esc(shown)}</text>`;
      top += lineH;
    }
    if (o.extraSvg) s += o.extraSvg;
    s += '</g>';
    this.body += s;
    this.drawn++;
    this.ext(o.x + o.w, o.y + o.h);
    return id;
  }
  edge(o: EdgeOpts): void {
    const t = this.p.t;
    const color = o.color ?? t.edge;
    const sw = o.sw ?? 1.5;
    let s = `<path class="edge" data-from="${o.from}" data-to="${o.to}"${o.rel ? ` data-rel="${o.rel}"` : ''}${attrs(o.data)} d="${o.d}" fill="none" stroke="${color}" stroke-width="${sw}"${o.dash ? ` stroke-dasharray="${o.dash}"` : ''}/>`;
    if (o.head) {
      const { x, y, dx, dy } = o.head;
      const bx = x - dx * 9;
      const by = y - dy * 9;
      s += `<polygon class="head" points="${n(x)},${n(y)} ${n(bx - dy * 4.5)},${n(by + dx * 4.5)} ${n(bx + dy * 4.5)},${n(by - dx * 4.5)}" fill="${color}"/>`;
    }
    this.body += s;
  }
  /** Straight edge between two points with an arrowhead at the end. */
  line(
    from: string,
    to: string,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    o: Partial<EdgeOpts> = {},
    arrow = true,
  ): void {
    const len = Math.hypot(x2 - x1, y2 - y1) || 1;
    this.edge({
      from,
      to,
      d: `M${n(x1)} ${n(y1)}L${n(x2)} ${n(y2)}`,
      ...(arrow ? { head: { x: x2, y: y2, dx: (x2 - x1) / len, dy: (y2 - y1) / len } } : {}),
      ...o,
    });
    this.ext(Math.max(x1, x2), Math.max(y1, y2));
  }
  /** Free text (labels, captions): not part of any node. */
  label(
    x: number,
    y: number,
    text: string,
    o: {
      size?: number;
      anchor?: 'start' | 'middle' | 'end';
      fill?: string;
      cls?: string;
      bold?: boolean;
    } = {},
  ): void {
    const size = o.size ?? SMALL;
    const w = measureText(text, size);
    const anchor = o.anchor ?? 'start';
    this.body += `<g class="${o.cls ?? 'label'}"><text x="${n(x)}" y="${n(y)}" font-size="${size}" text-anchor="${anchor}" fill="${o.fill ?? this.p.t.mutedText}"${o.bold ? ' font-weight="bold"' : ''}>${esc(text)}</text></g>`;
    const right = anchor === 'start' ? x + w : anchor === 'middle' ? x + w / 2 : x;
    this.ext(right, y + 4);
  }
  raw(svg: string, x: number, y: number): void {
    this.body += svg;
    this.ext(x, y);
  }
  frag(pad = MARGIN): Frag {
    return {
      w: Math.ceil(this.maxX + pad),
      h: Math.ceil(this.maxY + pad),
      svg: this.body,
      drawn: this.drawn,
    };
  }
}

/** Where a ray from a rectangle's center toward (tx, ty) leaves the rectangle. */
export function rectEdge(
  cx: number,
  cy: number,
  w: number,
  h: number,
  tx: number,
  ty: number,
): [number, number] {
  const dx = tx - cx;
  const dy = ty - cy;
  if (dx === 0 && dy === 0) return [cx, cy];
  const t = Math.min(
    dx === 0 ? Infinity : w / 2 / Math.abs(dx),
    dy === 0 ? Infinity : h / 2 / Math.abs(dy),
  );
  return [cx + dx * t, cy + dy * t];
}

/** The root element for a finished drawing. */
export function wrapSvg(w: number, h: number, p: Pal, body: string): string {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-family="${esc(SYSTEM_FONT_STACK)}">` +
    `${toneDefs(p.t, body)}<rect width="${w}" height="${h}" fill="${p.t.bg}"/>${body}</svg>\n`
  );
}

/** In-order slot layout for binary trees: x grows with in-order rank, y with depth. */
export function layoutBinary(
  left: number[],
  right: number[],
  root: number,
  slot: number,
  levelH: number,
): { cx: number[]; cy: number[]; width: number; height: number } {
  const count = left.length;
  const cx = new Array<number>(count).fill(0);
  const cy = new Array<number>(count).fill(0);
  let rank = 0;
  let maxDepth = 0;
  const stack: { i: number; d: number }[] = [];
  let cur = root;
  let depth = 0;
  while (cur >= 0 || stack.length) {
    while (cur >= 0) {
      stack.push({ i: cur, d: depth });
      cur = left[cur]!;
      depth++;
    }
    const top = stack.pop()!;
    cx[top.i] = rank++ * slot;
    cy[top.i] = top.d * levelH;
    maxDepth = Math.max(maxDepth, top.d);
    cur = right[top.i]!;
    depth = top.d + 1;
  }
  return { cx, cy, width: Math.max(0, rank - 1) * slot, height: maxDepth * levelH };
}

/** Extent layout for n-ary trees/forests: disjoint subtree extents, parents centered over their children. */
export function layoutExtent(
  children: number[][],
  widths: number[],
  roots: number[],
  gapX: number,
  levelH: number,
): { cx: number[]; cy: number[]; width: number; height: number } {
  const count = children.length;
  const ext = new Array<number>(count).fill(0);
  const depth = new Array<number>(count).fill(0);
  const order: number[] = [];
  const queue = [...roots];
  for (const r of roots) depth[r] = 0;
  for (let qi = 0; qi < queue.length; qi++) {
    const v = queue[qi]!;
    order.push(v);
    for (const c of children[v]!) {
      depth[c] = depth[v]! + 1;
      queue.push(c);
    }
  }
  let maxDepth = 0;
  for (let k = order.length - 1; k >= 0; k--) {
    const v = order[k]!;
    let sum = 0;
    for (const c of children[v]!) sum += ext[c]!;
    ext[v] = Math.max(widths[v]! + gapX, sum);
    maxDepth = Math.max(maxDepth, depth[v]!);
  }
  const x0 = new Array<number>(count).fill(0);
  const cx = new Array<number>(count).fill(0);
  const cy = new Array<number>(count).fill(0);
  let cursor = 0;
  for (const r of roots) {
    x0[r] = cursor;
    cursor += ext[r]!;
  }
  for (const v of order) {
    cx[v] = x0[v]! + ext[v]! / 2;
    cy[v] = depth[v]! * levelH;
    let sum = 0;
    for (const c of children[v]!) sum += ext[c]!;
    let at = x0[v]! + (ext[v]! - sum) / 2;
    for (const c of children[v]!) {
      x0[c] = at;
      at += ext[c]!;
    }
  }
  return { cx, cy, width: cursor, height: maxDepth * levelH };
}

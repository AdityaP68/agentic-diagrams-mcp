// Parse the drawn SVG of the M5 renderers (boxes, edges, text) so invariants are checked on the drawn result.
import { measureText } from '../../src/render/font.ts';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Box {
  id: string;
  cls: string[];
  data: Record<string, string>;
  rect: Rect;
  texts: { x: number; size: number; text: string }[];
}
export interface Edge {
  from: string;
  to: string;
  rel?: string;
  d: string;
  data: Record<string, string>;
}

const unesc = (s: string) =>
  s
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');

function dataAttrs(s: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of s.matchAll(/ data-([a-z-]+)="([^"]*)"/g)) out[m[1]!] = unesc(m[2]!);
  return out;
}
const num = (s: string, name: string): number => {
  const m = new RegExp(`(?:^|\\s)${name}="(-?[\\d.]+)"`).exec(s);
  if (!m) throw new Error(`missing ${name} in ${s}`);
  return Number(m[1]);
};

export function parseBoxes(svg: string): Box[] {
  const out: Box[] = [];
  for (const m of svg.matchAll(/<g class="((?:node|cell)[^"]*)"([^>]*)>([\s\S]*?)<\/g>/g)) {
    const body = m[3]!;
    const r = /<rect class="box"([^>]*)\/>/.exec(body);
    if (!r) throw new Error('box group without rect.box');
    const texts = [...body.matchAll(/<text ([^>]*)>([^<]*)<\/text>/g)].map((t) => ({
      x: num(t[1]!, 'x'),
      size: num(t[1]!, 'font-size'),
      text: unesc(t[2]!),
    }));
    out.push({
      id: dataAttrs(m[2]!)['id'] ?? /data-id="([^"]*)"/.exec(m[2]!)![1]!,
      cls: m[1]!.split(' '),
      data: dataAttrs(m[2]!),
      rect: {
        x: num(r[1]!, 'x'),
        y: num(r[1]!, 'y'),
        w: num(r[1]!, 'width'),
        h: num(r[1]!, 'height'),
      },
      texts,
    });
  }
  return out;
}

export function parseEdges(svg: string): Edge[] {
  return [...svg.matchAll(/<path class="edge" ([^>]*)\/>/g)].map((m) => {
    const a = m[1]!;
    return {
      from: /data-from="([^"]*)"/.exec(a)![1]!,
      to: /data-to="([^"]*)"/.exec(a)![1]!,
      rel: /data-rel="([^"]*)"/.exec(a)?.[1],
      d: /\sd="([^"]*)"/.exec(` ${a}`)![1]!,
      data: dataAttrs(` ${a}`),
    };
  });
}

export function size(svg: string): { w: number; h: number } {
  const m = /<svg [^>]*width="(\d+)" height="(\d+)"/.exec(svg)!;
  return { w: Number(m[1]), h: Number(m[2]) };
}

/** Interior overlap (touching edges do not count). */
export const overlaps = (a: Rect, b: Rect, eps = 0.01): boolean =>
  a.x < b.x + b.w - eps && b.x < a.x + a.w - eps && a.y < b.y + b.h - eps && b.y < a.y + a.h - eps;

/** Text of each box lies inside its rect (centered anchor, measured width). */
export function textOutside(boxes: Box[]): string[] {
  const bad: string[] = [];
  for (const b of boxes)
    for (const t of b.texts) {
      const half = measureText(t.text, t.size) / 2;
      if (t.x - half < b.rect.x - 0.5 || t.x + half > b.rect.x + b.rect.w + 0.5 || t.size < 11)
        bad.push(`${b.id}: "${t.text}"`);
    }
  return bad;
}

export function allOverlaps(boxes: Box[]): string[] {
  const bad: string[] = [];
  // sweep by x to stay near-linear
  const sorted = [...boxes].sort((a, b) => a.rect.x - b.rect.x);
  for (let i = 0; i < sorted.length; i++)
    for (let j = i + 1; j < sorted.length; j++) {
      if (sorted[j]!.rect.x >= sorted[i]!.rect.x + sorted[i]!.rect.w) break;
      if (overlaps(sorted[i]!.rect, sorted[j]!.rect))
        bad.push(`${sorted[i]!.id} x ${sorted[j]!.id}`);
    }
  return bad;
}

export function danglingEdges(boxes: Box[], edges: Edge[]): string[] {
  const ids = new Set(boxes.map((b) => b.id));
  return edges.filter((e) => !ids.has(e.from) || !ids.has(e.to)).map((e) => `${e.from}->${e.to}`);
}

/** First and last points of an edge path (M ... then the last coordinate pair). */
export function endpoints(d: string): [[number, number], [number, number]] {
  const nums = [...d.matchAll(/-?\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));
  // paths use M/L/Q/C/V/H; reconstruct absolute points tracking V and H
  let x = 0;
  let y = 0;
  let first: [number, number] | undefined;
  const toks = [...d.matchAll(/([MLQCVH])([^MLQCVH]*)/g)];
  for (const t of toks) {
    const v = [...t[2]!.matchAll(/-?\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));
    if (t[1] === 'V') y = v[0]!;
    else if (t[1] === 'H') x = v[0]!;
    else {
      x = v[v.length - 2]!;
      y = v[v.length - 1]!;
    }
    first ??= [x, y];
  }
  void nums;
  return [first!, [x, y]];
}

export const onBoundary = (p: [number, number], r: Rect, tol = 1.2): boolean => {
  const inX = p[0] >= r.x - tol && p[0] <= r.x + r.w + tol;
  const inY = p[1] >= r.y - tol && p[1] <= r.y + r.h + tol;
  const nearX = Math.abs(p[0] - r.x) <= tol || Math.abs(p[0] - (r.x + r.w)) <= tol;
  const nearY = Math.abs(p[1] - r.y) <= tol || Math.abs(p[1] - (r.y + r.h)) <= tol;
  return inX && inY && (nearX || nearY);
};

export function frameBoxes(boxes: Box[], index: number): Box[] {
  return boxes.filter((b) => b.id.startsWith(`f${index}-`));
}

/** Test helper: WCAG relative luminance contrast of two #rrggbb colors. */
export function contrast(a: string, b: string): number {
  const lum = (h: string) => {
    const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
    const f = (v: number) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return 0.2126 * f(c[0]!) + 0.7152 * f(c[1]!) + 0.0722 * f(c[2]!);
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
}

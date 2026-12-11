// Shared building blocks for the custom SVG kit (M6): validation primitives, structured issues, and the
// Canvas that draws SVG while recording every text and box (so tests can prove nothing overflows or overlaps).
// Pure and worker-safe: no fs, no value imports of errors.ts/sandbox.ts, no enums, no parameter properties.
import { z } from 'zod';
import { unknownFieldHint } from '../ir/allowed-keys.ts';
import { measureText, SYSTEM_FONT_STACK } from '../render/font.ts';
import { cleanLabel, layoutLabel } from '../render/labels.ts';
import { defaultNodeShape } from '../render/styles/looks.ts';
import { esc, n } from '../render/svg.ts';
import { THEMES, toneDefs, type Theme, type ThemeName } from '../render/theme.ts';

export type { Theme, ThemeName };
export { THEMES, esc, n, cleanLabel };

export const FONT = 13;
export const SMALL = 11;
export const H1 = 16;
export const PAD = 16;
const ASCENT = 0.93;
const DESCENT = 0.24;
const BOLD = 1.12;

export const lineHeight = (size: number): number => Math.round(size * 1.3);

/** Measured width (bold text is counted 12% wider than the regular font the bundle ships). */
export const tw = (text: string, size: number, bold = false): number =>
  measureText(text, size) * (bold ? BOLD : 1);

// ---------------------------------------------------------------------------------------------------------
// Validation primitives

export interface Issue {
  path: string;
  expected: string;
  got: unknown;
  hint?: string;
}

// C0/C1 controls, DEL, line/paragraph separators, bidi controls, zero-width and non-characters.
// Written as code-point ranges (not literal characters) so editors and formatters cannot mangle them.
const BAD_RANGES: [number, number][] = [
  [0x0, 0x1f],
  [0x7f, 0x9f],
  [0x061c, 0x061c], // Arabic letter mark (bidi)
  [0x180e, 0x180e],
  [0x200b, 0x200f],
  [0x2028, 0x202e],
  [0x2060, 0x2064], // word joiner, invisible operators
  [0x2066, 0x2069],
  [0xfeff, 0xfeff],
  [0xfffe, 0xffff],
  [0xe0000, 0xe007f], // tag characters
  [0xd800, 0xdfff], // lone surrogates (pairs arrive as one code point)
];
const isBadCode = (c: number): boolean => BAD_RANGES.some(([a, b]) => c >= a && c <= b);
export const isCleanText = (s: string): boolean => {
  for (const ch of s) if (isBadCode(ch.codePointAt(0)!)) return false;
  return true;
};
export const CLEAN_MSG =
  'must not contain control, bidi, invisible or zero-width characters, non-characters or lone surrogates';

/** Non-blank text without hostile characters. */
export const label = (max = 120) =>
  z
    .string()
    .min(1)
    .max(max)
    .refine(isCleanText, CLEAN_MSG)
    .refine((s) => s.trim().length > 0, 'must not be blank');
/** Like label() but may be empty (e.g. a message with no text). */
export const textOpt = (max = 200) => z.string().max(max).refine(isCleanText, CLEAN_MSG);
export const idStr = label(64);
export const list = <T extends z.ZodType>(item: T, max: number, min = 0) =>
  z.array(item).min(min).max(max);

const SAFE_GOT_MAX = 80;
/** Bounded, display-safe text: sliced by code points, rejected characters shown as \\u{hex}. */
export function showText(v: string, max = SAFE_GOT_MAX): string {
  let out = '';
  let count = 0;
  for (const ch of v) {
    if (++count > max) return `${out}…(${[...v].length} chars)`;
    const c = ch.codePointAt(0)!;
    out += isBadCode(c) ? `\\u{${c.toString(16)}}` : ch;
  }
  return out;
}

export function safeGot(v: unknown): unknown {
  if (v === undefined) return 'undefined';
  if (typeof v === 'string') return showText(v);
  if (Array.isArray(v)) return `array(${v.length})`;
  if (v && typeof v === 'object') return 'object';
  return v;
}

export function pathStr(path: ReadonlyArray<PropertyKey>): string {
  let s = '';
  for (const p of path) s += typeof p === 'number' ? `[${p}]` : s ? `.${String(p)}` : String(p);
  return s || '(root)';
}

function valueAt(input: unknown, path: ReadonlyArray<PropertyKey>): unknown {
  let cur: unknown = input;
  for (const p of path) {
    if (cur === null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<PropertyKey, unknown>)[p];
  }
  return cur;
}

/** With `schema` (the one that produced the error), unknown keys list the allowed ones. */
export function issuesFromZod(err: z.ZodError, input: unknown, schema?: z.ZodType): Issue[] {
  return err.issues.map((i) => {
    const issue = i as { expected?: unknown; message: string; keys?: string[] };
    const path: PropertyKey[] = [...i.path];
    if (i.code === 'unrecognized_keys' && issue.keys?.length) path.push(issue.keys[0]!);
    return {
      path: pathStr(path),
      expected: typeof issue.expected === 'string' ? issue.expected : issue.message,
      got: safeGot(valueAt(input, path)),
      // the walk takes zod's path: the object, before the unknown key was appended
      hint:
        schema && i.code === 'unrecognized_keys'
          ? unknownFieldHint(schema, i.path, input)
          : issue.message,
    };
  });
}

export const MAX_RAW_VALUES = 20_000;
export const MAX_RAW_DEPTH = 24;

/** Iterative size/depth guard run before zod, so adversarial nesting never reaches a recursive parser. */
export function rawLimits(input: unknown, maxDepth = MAX_RAW_DEPTH): Issue | undefined {
  const stack: { v: unknown; d: number }[] = [{ v: input, d: 0 }];
  let seen = 0;
  while (stack.length) {
    const { v, d } = stack.pop()!;
    if (++seen > MAX_RAW_VALUES)
      return {
        path: '(root)',
        expected: `<= ${MAX_RAW_VALUES} values in the spec`,
        got: `more than ${MAX_RAW_VALUES}`,
        hint: 'split the diagram into several smaller ones',
      };
    if (v && typeof v === 'object') {
      if (d >= maxDepth)
        return {
          path: '(root)',
          expected: `nesting depth <= ${maxDepth}`,
          got: 'deeper',
          hint: 'flatten the spec',
        };
      for (const c of Array.isArray(v) ? v : Object.values(v)) stack.push({ v: c, d: d + 1 });
    }
  }
  return undefined;
}

export type Parsed<S> = { ok: true; spec: S } | { ok: false; issues: Issue[] };

export function parseSpec<S>(schema: z.ZodType<S>, input: unknown, maxDepth?: number): Parsed<S> {
  const lim = rawLimits(input, maxDepth);
  if (lim) return { ok: false, issues: [lim] };
  const r = schema.safeParse(input);
  if (r.success) return { ok: true, spec: r.data };
  return { ok: false, issues: issuesFromZod(r.error, input, schema).slice(0, 50) };
}

/** superRefine helper: report a cross-reference problem at an exact path. */
export function addIssue(ctx: z.RefinementCtx, path: (string | number)[], message: string): void {
  ctx.addIssue({ code: 'custom', message, path });
}

/** Reject duplicate keys (ids) and return nothing; issues are added at the duplicate's path. */
export function uniqueIds(
  ctx: z.RefinementCtx,
  ids: string[],
  base: string,
  field: string,
): Set<string> {
  const seen = new Set<string>();
  ids.forEach((id, i) => {
    if (seen.has(id)) addIssue(ctx, [base, i, field], `duplicate id "${showText(id, 40)}"`);
    seen.add(id);
  });
  return seen;
}

// ---------------------------------------------------------------------------------------------------------
// Geometry and recorded output

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export const rectsOverlap = (a: Rect, b: Rect, eps = 0.01): boolean =>
  Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > eps &&
  Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > eps;
export const rectInside = (a: Rect, outer: Rect, eps = 0.01): boolean =>
  a.x >= outer.x - eps &&
  a.y >= outer.y - eps &&
  a.x + a.w <= outer.x + outer.w + eps &&
  a.y + a.h <= outer.y + outer.h + eps;

export interface PlacedText {
  text: string;
  rect: Rect;
  /** The box the text must stay inside (when it has one). */
  within?: Rect;
  size: number;
}
export interface PlacedBox {
  id: string;
  /** Boxes in the same group must not overlap. */
  group: string;
  rect: Rect;
}
export interface DiagramSvg {
  svg: string;
  width: number;
  height: number;
  /** Items drawn (participants, events, tasks, cells, ...). */
  drawn: number;
  texts: PlacedText[];
  boxes: PlacedBox[];
  /** Labels shortened with an ellipsis to fit their box (full text stays in a tooltip). */
  truncatedLabels: number;
  /** Side panels drawn beside the picture (present only when some were drawn). */
  panels?: number;
}

export interface Wrapped {
  lines: string[];
  width: number;
  height: number;
  lh: number;
  size: number;
  bold: boolean;
  full: string;
  truncated: boolean;
}

const norm = (s: string) => s.split(/\s+/).filter(Boolean).join(' ');

/** Wrap a label to a maximum measured width and line count. Never exceeds `maxW`. */
export function wrap(
  raw: string,
  size: number,
  maxW: number,
  maxLines: number,
  bold = false,
): Wrapped {
  const full = cleanLabel(raw);
  const k = bold ? BOLD : 1;
  const b = layoutLabel(full, { fontSize: size, maxWidth: Math.max(8, maxW / k), maxLines });
  const lh = lineHeight(size);
  return {
    lines: b.lines,
    width: b.width * k,
    height: b.lines.length * lh,
    lh,
    size,
    bold,
    full,
    truncated: norm(b.lines.join(' ')) !== norm(full),
  };
}

export interface ShapeOpts {
  fill?: string;
  stroke?: string;
  sw?: number;
  rx?: number;
  dash?: string;
  opacity?: number;
  id?: string;
  group?: string;
  title?: string;
}
export interface TextOpts {
  anchor?: 'start' | 'middle' | 'end';
  size?: number;
  bold?: boolean;
  fill?: string;
  within?: Rect;
  title?: string;
  italic?: boolean;
}

const attrs = (o: ShapeOpts): string =>
  ` fill="${o.fill ?? 'none'}"` +
  (o.stroke ? ` stroke="${o.stroke}" stroke-width="${n(o.sw ?? 1.5)}"` : '') +
  (o.dash ? ` stroke-dasharray="${o.dash}"` : '') +
  (o.opacity !== undefined ? ` fill-opacity="${n(o.opacity)}"` : '');

const wrapTitle = (inner: string, title?: string) =>
  title ? `<g><title>${esc(title)}</title>${inner}</g>` : inner;

export class Canvas {
  readonly t: Theme;
  private parts: string[] = [];
  private texts: PlacedText[] = [];
  private boxes: PlacedBox[] = [];
  private x0 = Infinity;
  private y0 = Infinity;
  private x1 = -Infinity;
  private y1 = -Infinity;
  private truncated = 0;
  drawn = 0;

  constructor(theme: ThemeName) {
    this.t = THEMES[theme];
  }

  grow(x0: number, y0: number, x1: number, y1: number): void {
    this.x0 = Math.min(this.x0, x0);
    this.y0 = Math.min(this.y0, y0);
    this.x1 = Math.max(this.x1, x1);
    this.y1 = Math.max(this.y1, y1);
  }

  rect(r: Rect, o: ShapeOpts = {}): void {
    const sw = o.stroke ? (o.sw ?? 1.5) : 0;
    this.grow(r.x - sw / 2, r.y - sw / 2, r.x + r.w + sw / 2, r.y + r.h + sw / 2);
    if (o.id !== undefined) this.boxes.push({ id: o.id, group: o.group ?? 'boxes', rect: r });
    this.parts.push(
      wrapTitle(
        `<rect x="${n(r.x)}" y="${n(r.y)}" width="${n(r.w)}" height="${n(r.h)}"${o.rx ? ` rx="${n(defaultNodeShape(this.t.tokens) === 'pill' && o.rx >= 6 && r.h <= 40 ? r.h / 2 : o.rx)}"` : ''}${attrs(o)}/>`,
        o.title,
      ),
    );
  }

  /** Record a box for overlap checks without drawing it. */
  box(id: string, group: string, rect: Rect): void {
    this.boxes.push({ id, group, rect });
  }

  circle(cx: number, cy: number, r: number, o: ShapeOpts = {}): void {
    const sw = o.stroke ? (o.sw ?? 1.5) : 0;
    this.grow(cx - r - sw / 2, cy - r - sw / 2, cx + r + sw / 2, cy + r + sw / 2);
    this.parts.push(
      wrapTitle(`<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r)}"${attrs(o)}/>`, o.title),
    );
  }

  line(x1: number, y1: number, x2: number, y2: number, o: ShapeOpts = {}): void {
    const sw = o.sw ?? 1.5;
    this.grow(
      Math.min(x1, x2) - sw / 2,
      Math.min(y1, y2) - sw / 2,
      Math.max(x1, x2) + sw / 2,
      Math.max(y1, y2) + sw / 2,
    );
    this.parts.push(
      `<line x1="${n(x1)}" y1="${n(y1)}" x2="${n(x2)}" y2="${n(y2)}" stroke="${o.stroke ?? this.t.edge}" stroke-width="${n(sw)}"${o.dash ? ` stroke-dasharray="${o.dash}"` : ''}/>`,
    );
  }

  /** A path with caller-supplied bounds (control points included). */
  path(d: string, b: Rect, o: ShapeOpts = {}): void {
    const sw = o.stroke ? (o.sw ?? 1.5) : 0;
    this.grow(b.x - sw / 2, b.y - sw / 2, b.x + b.w + sw / 2, b.y + b.h + sw / 2);
    this.parts.push(wrapTitle(`<path d="${d}"${attrs(o)}/>`, o.title));
  }

  polygon(pts: [number, number][], o: ShapeOpts = {}): void {
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    const sw = o.stroke ? (o.sw ?? 1.5) : 0;
    this.grow(
      Math.min(...xs) - sw / 2,
      Math.min(...ys) - sw / 2,
      Math.max(...xs) + sw / 2,
      Math.max(...ys) + sw / 2,
    );
    this.parts.push(
      wrapTitle(
        `<polygon points="${pts.map((p) => `${n(p[0])},${n(p[1])}`).join(' ')}"${attrs(o)}/>`,
        o.title,
      ),
    );
  }

  /** Arrow head with its tip at (x, y), pointing along `angle` (radians). */
  arrowHead(x: number, y: number, angle: number, filled: boolean, color: string): void {
    const L = 9;
    const W = 4.5;
    const bx = x - Math.cos(angle) * L;
    const by = y - Math.sin(angle) * L;
    const nx = -Math.sin(angle) * W;
    const ny = Math.cos(angle) * W;
    const pts: [number, number][] = [
      [bx + nx, by + ny],
      [x, y],
      [bx - nx, by - ny],
    ];
    if (filled) this.polygon(pts, { fill: color, stroke: color, sw: 1 });
    else {
      const d = `M${n(pts[0]![0])} ${n(pts[0]![1])}L${n(x)} ${n(y)}L${n(pts[2]![0])} ${n(pts[2]![1])}`;
      this.path(
        d,
        {
          x: Math.min(...pts.map((p) => p[0])),
          y: Math.min(...pts.map((p) => p[1])),
          w: Math.max(...pts.map((p) => p[0])) - Math.min(...pts.map((p) => p[0])),
          h: Math.max(...pts.map((p) => p[1])) - Math.min(...pts.map((p) => p[1])),
        },
        { stroke: color, sw: 1.5 },
      );
    }
  }

  /** One line of text; `y` is the baseline. */
  text(raw: string, x: number, y: number, o: TextOpts = {}): void {
    const s = cleanLabel(raw);
    const size = o.size ?? FONT;
    const w = tw(s, size, o.bold);
    const anchor = o.anchor ?? 'start';
    const left = anchor === 'middle' ? x - w / 2 : anchor === 'end' ? x - w : x;
    const rect = { x: left, y: y - size * ASCENT, w, h: size * (ASCENT + DESCENT) };
    this.texts.push({ text: s, rect, size, ...(o.within ? { within: o.within } : {}) });
    this.grow(rect.x, rect.y, rect.x + rect.w, rect.y + rect.h);
    this.parts.push(
      wrapTitle(
        `<text x="${n(x)}" y="${n(y)}" font-size="${n(size)}"${o.bold ? ' font-weight="700"' : ''}${o.italic ? ' font-style="italic"' : ''}${anchor === 'start' ? '' : ` text-anchor="${anchor}"`} fill="${o.fill ?? this.t.text}">${esc(s)}</text>`,
        o.title,
      ),
    );
  }

  /** Wrapped label; `top` is the top of the block. Adds a tooltip with the full text when shortened or wrapped. */
  block(w: Wrapped, x: number, top: number, o: TextOpts = {}): number {
    if (w.truncated) this.truncated++;
    const tip = w.truncated || w.lines.length > 1 ? w.full : undefined;
    if (tip) this.parts.push(`<g><title>${esc(tip)}</title>`);
    w.lines.forEach((ln, i) => {
      this.text(ln, x, top + i * w.lh + w.lh / 2 + (w.size * (ASCENT - DESCENT)) / 2, {
        ...o,
        size: w.size,
        bold: w.bold,
      });
    });
    if (tip) this.parts.push('</g>');
    return top + w.height;
  }

  /** Title above everything drawn so far (negative y; finish() normalizes the origin). */
  title(raw: string | undefined, maxW: number): void {
    if (!raw) return;
    const w = wrap(raw, H1, Math.max(maxW, 320), 2, true);
    const x = this.x0 === Infinity ? 0 : this.x0;
    const top = (this.y0 === Infinity ? 0 : this.y0) - w.height - 12;
    this.block(w, x, top, { fill: this.t.text });
  }

  /** The extent of everything drawn so far. */
  bounds(): { x0: number; y0: number; x1: number; y1: number } {
    return { x0: this.x0, y0: this.y0, x1: this.x1, y1: this.y1 };
  }

  /** How far finish() will move the drawing so that its content starts at PAD. */
  offset(): { dx: number; dy: number } {
    return { dx: PAD - this.x0, dy: PAD - this.y0 };
  }

  /** Size the canvas to its content (origin moved to PAD), wrap in the SVG frame. */
  finish(name: string): DiagramSvg {
    if (this.x0 === Infinity) this.grow(0, 0, 40, 40);
    const dx = PAD - this.x0;
    const dy = PAD - this.y0;
    const width = Math.ceil(this.x1 + dx + PAD);
    const height = Math.ceil(this.y1 + dy + PAD);
    const shift = (r: Rect): Rect => ({ x: r.x + dx, y: r.y + dy, w: r.w, h: r.h });
    const t = this.t;
    const body = this.parts.join('');
    const g =
      dx === 0 && dy === 0 ? body : `<g transform="translate(${n(dx)} ${n(dy)})">${body}</g>`;
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="${esc(SYSTEM_FONT_STACK)}" role="img">` +
      `<title>${esc(cleanLabel(name) || 'diagram')}</title>${toneDefs(t, body)}` +
      `<rect width="${width}" height="${height}" fill="${t.bg}"/>${g}</svg>\n`;
    // attribute values only: user text lives in element content, where markup quotes are escaped
    if (/="[^"]*(?:NaN|Infinity)/.test(svg)) throw new Error('non-finite coordinate in diagram');
    return {
      svg,
      width,
      height,
      drawn: this.drawn,
      texts: this.texts.map((x) => ({
        ...x,
        rect: shift(x.rect),
        ...(x.within ? { within: shift(x.within) } : {}),
      })),
      boxes: this.boxes.map((b) => ({ ...b, rect: shift(b.rect) })),
      truncatedLabels: this.truncated,
    };
  }
}

/** Pick the fill palette slot (1..6 of kindFills; slot 0 is the neutral fill). */
export const slotFill = (t: Theme, i: number): string =>
  t.kindFills[1 + (i % (t.kindFills.length - 1))]!;

export type KindDef<S = unknown> = {
  id: string;
  render(spec: S, theme: ThemeName): DiagramSvg;
  /** Extra semantic checks that need layout (e.g. width caps); returns structured issues. */
  check?(spec: S): Issue[];
  /** Raw nesting limit for recursive specs (default MAX_RAW_DEPTH). */
  maxDepth?: number;
} & (
  | { schema: z.ZodType<S>; parse?: never }
  /** A kind with its own pre-checks and item-by-item parse (it runs the raw guard itself). */
  | { schema?: never; parse(input: unknown): Parsed<S> }
);

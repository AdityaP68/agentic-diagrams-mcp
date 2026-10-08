// Shared pieces of the chart kinds (M11): numeric schema, "nice" scales, number formatting, palette and markers,
// axes, legend and polar helpers. Pure and worker-safe. Charts show data: every value is recoverable from a label or
// a tooltip, labels that do not fit are dropped from the picture (kept in the tooltip) and never overlap.
import { z } from 'zod';
import {
  Canvas,
  FONT,
  SMALL,
  label,
  n,
  tw,
  wrap,
  type Rect,
  type Theme,
  type ThemeName,
  type Wrapped,
} from './common.ts';

/**
 * A finite number of sane magnitude: charts never need more, and it keeps every coordinate finite. A nonzero value
 * must be at least MIN_ABS in size (smaller ones underflow scales, angles and bin widths and carry no meaning).
 */
export const MAX_ABS = 1e15;
export const MIN_ABS = 1e-9;
const SIZE_MSG = `0 or a number of at least ${MIN_ABS} in size`;
const sized = (v: number): boolean => v === 0 || Math.abs(v) >= MIN_ABS;
export const num = z.number().finite().min(-MAX_ABS).max(MAX_ABS).refine(sized, SIZE_MSG);
export const nonNeg = z.number().finite().min(0).max(MAX_ABS).refine(sized, SIZE_MSG);
export const posNum = z.number().finite().min(MIN_ABS).max(MAX_ABS);

/** Fields every chart spec has: a title and an optional size of the plot area. */
export const chartBase = {
  title: label(120).optional(),
  width: z.number().int().min(240).max(1200).optional(),
  height: z.number().int().min(160).max(800).optional(),
};
export const plotWidth = (s: { width?: number | undefined }): number => s.width ?? 560;
export const plotHeight = (s: { height?: number | undefined }): number => s.height ?? 320;

// ---- colors and markers ----------------------------------------------------------------------------------------

/** Okabe-Ito based categorical palettes, readable on the theme background; series also differ by marker or dash. */
export const PALETTE: Record<ThemeName, string[]> = {
  light: ['#0072b2', '#d55e00', '#009e73', '#cc79a7', '#e69f00', '#56b4e9', '#7a6f00', '#555555'],
  dark: ['#56b4e9', '#ff8c42', '#2ee6a8', '#f0a6d2', '#ffc24b', '#8fd3ff', '#e5d85c', '#cbd5e1'],
  // the line style: 24 colors derived with scripts/palette.mjs (OKLCH, one lightness per page and pass, hues spread
  // from the accent): none repeats before 24 and every one is at least 5.3:1 on its page (7.8:1 on black)
  'line-light': [
    '#000000',
    '#227702',
    '#0961bb',
    '#ac3031',
    '#843fa0',
    '#815b04',
    '#067272',
    '#a13170',
    '#4d4d4d',
    '#015c41',
    '#413aa0',
    '#7b3702',
    '#811968',
    '#554f02',
    '#01566a',
    '#900d30',
    '#6b6b6b',
    '#056662',
    '#6d389e',
    '#774f02',
    '#9b204c',
    '#406503',
    '#045c93',
    '#973201',
  ],
  'line-dark': [
    '#ffffff',
    '#83d670',
    '#91c1ff',
    '#ffa098',
    '#e19fff',
    '#f3b01d',
    '#06d8d9',
    '#ff98ca',
    '#d4d4d4',
    '#54f8bd',
    '#cfd4fe',
    '#fecbaf',
    '#ffc2e9',
    '#e8dd4d',
    '#95e5ff',
    '#ffc7ca',
    '#a8a8a8',
    '#03bdb6',
    '#bc88f4',
    '#da950b',
    '#f57597',
    '#83b83f',
    '#3cacff',
    '#f67d51',
  ],
};
/** Series i: the palette color, lighter on the second pass and darker on the third (colors never silently repeat). */
export const seriesColor = (theme: ThemeName, i: number): string => {
  const p = PALETTE[theme];
  if (theme === 'line-light' || theme === 'line-dark') return p[i % p.length]!;
  const base = p[i % p.length]!;
  const pass = Math.floor(i / p.length) % 3;
  return pass === 0 ? base : pass === 1 ? mix(base, '#ffffff', 0.5) : mix(base, '#000000', 0.45);
};
export const MARKERS = [
  'circle',
  'square',
  'diamond',
  'triangle',
  'cross',
  'plus',
  'star',
  'hex',
] as const;
export const DASHES = [undefined, '6 3', '2 3', '8 3 2 3', '4 2', '1 3', '10 4', '3 3'] as const;

/** Draw a marker of radius `r` centred on (x, y). */
export function marker(
  c: Canvas,
  shape: (typeof MARKERS)[number],
  x: number,
  y: number,
  r: number,
  fill: string,
  stroke: string,
  title?: string,
): void {
  const o = { fill, stroke, sw: 1.25, ...(title ? { title } : {}) };
  switch (shape) {
    case 'square':
      c.rect({ x: x - r, y: y - r, w: 2 * r, h: 2 * r }, o);
      break;
    case 'diamond':
      c.polygon(
        [
          [x, y - r * 1.25],
          [x + r * 1.25, y],
          [x, y + r * 1.25],
          [x - r * 1.25, y],
        ],
        o,
      );
      break;
    case 'triangle':
      c.polygon(
        [
          [x, y - r * 1.2],
          [x + r * 1.1, y + r * 0.9],
          [x - r * 1.1, y + r * 0.9],
        ],
        o,
      );
      break;
    case 'cross':
    case 'plus': {
      const k = r * 0.38;
      c.polygon(
        [
          [x - k, y - r],
          [x + k, y - r],
          [x + k, y - k],
          [x + r, y - k],
          [x + r, y + k],
          [x + k, y + k],
          [x + k, y + r],
          [x - k, y + r],
          [x - k, y + k],
          [x - r, y + k],
          [x - r, y - k],
          [x - k, y - k],
        ],
        o,
      );
      break;
    }
    case 'star': {
      const pts: [number, number][] = [];
      for (let i = 0; i < 10; i++) {
        const rr = i % 2 === 0 ? r * 1.3 : r * 0.55;
        const a = (Math.PI * i) / 5;
        pts.push([x + rr * Math.sin(a), y - rr * Math.cos(a)]);
      }
      c.polygon(pts, o);
      break;
    }
    case 'hex': {
      const pts: [number, number][] = [];
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI * i) / 3;
        pts.push([x + r * 1.1 * Math.sin(a), y - r * 1.1 * Math.cos(a)]);
      }
      c.polygon(pts, o);
      break;
    }
    default:
      c.circle(x, y, r, o);
  }
}

// ---- numbers ---------------------------------------------------------------------------------------------------------

/** The value for tooltips: up to 15 significant digits, never an exponent ("0.0000005", not "5e-7"). */
export function exact(v: number): string {
  if (v === 0) return '0';
  const s = String(Number(v.toPrecision(15)));
  if (!s.includes('e')) return s;
  const [m, e] = s.split('e') as [string, string];
  const neg = m.startsWith('-');
  const body = neg ? m.slice(1) : m;
  const dot = body.indexOf('.');
  const digits = body.replace('.', '');
  const point = (dot < 0 ? body.length : dot) + Number(e);
  const out =
    point <= 0
      ? `0.${'0'.repeat(-point)}${digits}`
      : point >= digits.length
        ? digits + '0'.repeat(point - digits.length)
        : `${digits.slice(0, point)}.${digits.slice(point)}`;
  return neg ? `-${out}` : out;
}

const thousands = (v: number, decimals: number): string =>
  v.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
const exp3 = (v: number): string => Number(v.toPrecision(3)).toExponential().replace('e+', 'e');

/** Unit suffixes on an axis whose step is at least `minStep` (all labels of one axis then use the same unit). */
const AXIS_UNITS: [number, number, string][] = [
  [1e11, 1e12, 'T'],
  [1e8, 1e9, 'B'],
  [1e5, 1e6, 'M'],
];

/** A short label for a tick on a scale with the given step (decimals follow the step, so neighbours differ). */
export function fmt(v: number, step = 0): string {
  if (v === 0) return '0';
  const a = Math.abs(v);
  const k = step > 0 ? Math.floor(Math.log10(step) + 1e-9) : 0;
  if (step > 0 && step < 1e-4) {
    if (-k <= 8) return v.toFixed(-k);
    return v
      .toExponential(Math.min(15, Math.max(0, Math.floor(Math.log10(a)) - k)))
      .replace('e+', 'e');
  }
  for (const [minStep, unit, suffix] of AXIS_UNITS)
    if (step >= minStep)
      return `${thousands(v / unit, Math.max(0, Math.log10(unit) - k))}${suffix}`;
  const decimals = step > 0 ? Math.min(6, Math.max(0, -k)) : a >= 100 ? 0 : a >= 1 ? 1 : 3;
  const s = thousands(v, decimals);
  return s === '-0' ? '0' : s;
}

/** A compact label for a mark (3 to 4 significant digits, separators); the tooltip holds `exact`. */
export function short(v: number): string {
  if (v === 0) return '0';
  const a = Math.abs(v);
  if (a < 1e-3) return exp3(v);
  for (const [unit, suffix] of [
    [1e12, 'T'],
    [1e9, 'B'],
    [1e6, 'M'],
  ] as const)
    if (a >= unit)
      return `${thousands(Number((v / unit).toPrecision(3)), 2).replace(/\.?0+$/, '')}${suffix}`;
  const r = Number(v.toPrecision(4));
  const s = r.toLocaleString('en-US', { maximumFractionDigits: 6 });
  return s === '-0' ? '0' : s;
}

export interface Scale {
  min: number;
  max: number;
  step: number;
  ticks: number[];
}

/** A nice scale covering [lo, hi]: 1-2-5 steps, at most `maxTicks` ticks, deterministic. */
export function niceScale(lo: number, hi: number, maxTicks = 8): Scale {
  let min = Math.min(lo, hi);
  let max = Math.max(lo, hi);
  // a flat (or numerically flat) range gets a visible span; the threshold also keeps the step above zero
  if (max - min <= 1e-14 * Math.max(1, Math.abs(min), Math.abs(max))) {
    const pad = Math.abs(min) >= 1e-6 ? Math.abs(min) * 0.1 : 1;
    min -= pad;
    max += pad;
  }
  const raw = (max - min) / Math.max(1, maxTicks - 1);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw * 0.999999) ?? 10 * mag;
  const first = Math.floor(min / step + 1e-9);
  const last = Math.ceil(max / step - 1e-9);
  const ticks: number[] = [];
  // round to the decimals the step has (steps are 1, 2 or 5 times a power of ten), not to significant digits
  const decimals = Math.min(100, Math.max(0, -Math.floor(Math.log10(step) + 1e-9)));
  for (let i = first; i <= Math.min(last, first + 40); i++)
    ticks.push(Number((i * step).toFixed(decimals)));
  return { min: ticks[0]!, max: ticks[ticks.length - 1]!, step, ticks };
}

/** Domain of values, optionally including zero (bars, areas), as a nice scale. */
export function domainScale(values: number[], includeZero: boolean, maxTicks = 8): Scale {
  let lo = Math.min(...values);
  let hi = Math.max(...values);
  if (includeZero) {
    lo = Math.min(lo, 0);
    hi = Math.max(hi, 0);
  }
  return niceScale(lo, hi, maxTicks);
}

/**
 * A scale for a horizontal axis with as many ticks as fit side by side in `width` (labels never touch):
 * starts at 9 ticks and drops to 2.
 */
export function fitScaleX(values: number[], includeZero: boolean, width: number, unit = ''): Scale {
  let scale = domainScale(values, includeZero, 9);
  for (let maxTicks = 9; maxTicks >= 2; maxTicks--) {
    scale = domainScale(values, includeZero, maxTicks);
    const widest = Math.max(...scale.ticks.map((v) => tw(`${fmt(v, scale.step)}${unit}`, SMALL)));
    if (scale.ticks.length * (widest + 10) <= width) break;
  }
  return scale;
}

export const linear = (s: Scale, v: number, a: number, b: number): number =>
  a + ((v - s.min) / (s.max - s.min)) * (b - a);

// ---- text helpers ----------------------------------------------------------------------------------------------------

export interface LabelAt {
  w: Wrapped;
  rect: Rect;
}

/** One wrapped label placed by anchor; records its box in `group` for overlap checks and keeps it inside `within`. */
export function placeLabel(
  c: Canvas,
  text: string,
  x: number,
  top: number,
  maxW: number,
  o: {
    anchor: 'start' | 'middle' | 'end';
    size?: number;
    lines?: number;
    group: string;
    id: string;
    fill?: string;
    bold?: boolean;
  },
): LabelAt {
  const w = wrap(text, o.size ?? SMALL, maxW, o.lines ?? 1, o.bold ?? false);
  const left = o.anchor === 'middle' ? x - w.width / 2 : o.anchor === 'end' ? x - w.width : x;
  const rect = { x: left, y: top, w: w.width, h: w.height };
  const within = {
    x: o.anchor === 'middle' ? x - maxW / 2 : o.anchor === 'end' ? x - maxW : x,
    y: top,
    w: maxW,
    h: w.height,
  };
  c.block(w, x, top, { anchor: o.anchor, within, ...(o.fill ? { fill: o.fill } : {}) });
  c.box(o.id, o.group, rect);
  return { w, rect };
}

// ---- axes ----------------------------------------------------------------------------------------------------------------

export interface Plot {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Horizontal gridlines and left tick labels for a value scale mapped bottom (plot.y + h) to top (plot.y). */
export function valueAxisY(c: Canvas, plot: Plot, scale: Scale, unit = ''): number {
  const t = c.t;
  let widest = 0;
  scale.ticks.forEach((v, i) => {
    const y = linear(scale, v, plot.y + plot.h, plot.y);
    c.line(plot.x, y, plot.x + plot.w, y, {
      stroke: v === 0 ? t.edge : t.clusterStroke,
      sw: v === 0 ? 1.25 : 0.75,
      ...(v === 0 ? {} : { dash: '3 3' }),
    });
    const text = `${fmt(v, scale.step)}${unit}`;
    const wd = tw(text, SMALL);
    widest = Math.max(widest, wd);
    placeLabel(c, text, plot.x - 8, y - 7.5, wd + 2, {
      anchor: 'end',
      group: 'yticks',
      id: `ytick:${i}`,
      fill: t.mutedText,
    });
  });
  c.line(plot.x, plot.y, plot.x, plot.y + plot.h, { stroke: t.edge, sw: 1.25 });
  return widest + 8;
}

/** Vertical gridlines and bottom tick labels for a horizontal value scale mapped left to right. */
export function valueAxisX(c: Canvas, plot: Plot, scale: Scale, unit = ''): void {
  const t = c.t;
  scale.ticks.forEach((v, i) => {
    const x = linear(scale, v, plot.x, plot.x + plot.w);
    c.line(x, plot.y, x, plot.y + plot.h, {
      stroke: v === 0 ? t.edge : t.clusterStroke,
      sw: v === 0 ? 1.25 : 0.75,
      ...(v === 0 ? {} : { dash: '3 3' }),
    });
    const text = `${fmt(v, scale.step)}${unit}`;
    const wd = tw(text, SMALL);
    placeLabel(c, text, x, plot.y + plot.h + 6, wd + 2, {
      anchor: 'middle',
      group: 'xticks',
      id: `xtick:${i}`,
      fill: t.mutedText,
    });
  });
  c.line(plot.x, plot.y + plot.h, plot.x + plot.w, plot.y + plot.h, { stroke: t.edge, sw: 1.25 });
}

/**
 * Category labels under a horizontal axis: every label when they fit (one line, else two), otherwise every k-th so
 * that none overlaps; the others stay in the tooltips of their marks. Returns the height used below the axis.
 */
export function categoryAxisX(
  c: Canvas,
  plot: Plot,
  cats: string[],
  center: (i: number) => number,
  band: number,
): number {
  const t = c.t;
  const avail = Math.max(10, band - 6);
  const widest = Math.max(...cats.map((s) => tw(s, SMALL)));
  let lines = 1;
  let every = 1;
  if (widest > avail) {
    const two = cats.every(
      (s) => wrap(s, SMALL, avail, 2).lines.length <= 2 && !wrap(s, SMALL, avail, 2).truncated,
    );
    if (two) lines = 2;
    else every = Math.max(2, Math.ceil(widest / Math.max(band, 1)));
  }
  let used = 0;
  cats.forEach((s, i) => {
    if (i % every !== 0) return;
    const maxW = every === 1 ? avail : band * every - 6;
    const at = placeLabel(c, s, center(i), plot.y + plot.h + 6, maxW, {
      anchor: 'middle',
      lines,
      group: 'xlabels',
      id: `xlabel:${i}`,
      fill: t.text,
    });
    used = Math.max(used, at.w.height);
  });
  c.line(plot.x, plot.y + plot.h, plot.x + plot.w, plot.y + plot.h, { stroke: t.edge, sw: 1.25 });
  return used + 6;
}

/** Axis captions: the y caption sits above the axis, the x caption centred under the labels. */
export function axisCaptions(c: Canvas, plot: Plot, below: number, x?: string, y?: string): void {
  if (y)
    placeLabel(c, y, plot.x, plot.y - 38, Math.max(80, plot.w), {
      anchor: 'start',
      size: SMALL,
      group: 'captions',
      id: 'caption:y',
      fill: c.t.mutedText,
      bold: true,
    });
  if (x)
    placeLabel(c, x, plot.x + plot.w / 2, plot.y + plot.h + below + 4, Math.max(80, plot.w), {
      anchor: 'middle',
      size: SMALL,
      group: 'captions',
      id: 'caption:x',
      fill: c.t.mutedText,
      bold: true,
    });
}

// ---- legend ----------------------------------------------------------------------------------------------------------------

export interface LegendEntry {
  name: string;
  color: string;
  marker?: (typeof MARKERS)[number];
  dash?: string | undefined;
  /** Swatch: a filled square (bars, areas, slices) or a line with marker (lines, scatter). */
  kind: 'fill' | 'line';
}

/** Rows of entries starting at (x, y); wraps at `maxW`. Returns the legend height. */
export function legend(
  c: Canvas,
  entries: LegendEntry[],
  x: number,
  y: number,
  maxW: number,
): number {
  const t = c.t;
  let cx = x;
  let cy = y;
  const rowH = 20;
  entries.forEach((e, i) => {
    const textW = Math.min(150, tw(e.name, SMALL) + 2);
    const itemW = 22 + textW + 16;
    if (cx > x && cx + itemW - 16 > x + maxW) {
      cx = x;
      cy += rowH;
    }
    if (e.kind === 'fill')
      c.rect({ x: cx, y: cy + 3, w: 14, h: 12 }, { fill: e.color, stroke: t.nodeStroke, sw: 0.75 });
    else {
      c.line(cx - 2, cy + 9, cx + 16, cy + 9, {
        stroke: e.color,
        sw: 2,
        ...(e.dash ? { dash: e.dash } : {}),
      });
      if (e.marker) marker(c, e.marker, cx + 7, cy + 9, 3.5, e.color, t.bg);
    }
    placeLabel(c, e.name, cx + 22, cy + 2, textW, {
      anchor: 'start',
      group: 'legend',
      id: `legend:${i}`,
      fill: t.text,
    });
    cx += itemW;
  });
  return cy + rowH - y;
}

// ---- polar helpers -------------------------------------------------------------------------------------------------------------

/** Angles run clockwise from the top (12 o'clock), in radians. */
export const polar = (cx: number, cy: number, r: number, a: number): [number, number] => [
  cx + r * Math.sin(a),
  cy - r * Math.cos(a),
];

/** A ring sector from angle a0 to a1 between radii r0 and r1 (a full circle is drawn as two halves). */
export function sectorPath(
  cx: number,
  cy: number,
  r0: number,
  r1: number,
  a0: number,
  a1: number,
): string {
  const full = a1 - a0 >= 2 * Math.PI - 1e-9;
  const end = full ? a0 + Math.PI : a1;
  const seg = (s: number, e: number): string => {
    const large = e - s > Math.PI ? 1 : 0;
    const [x0, y0] = polar(cx, cy, r1, s);
    const [x1, y1] = polar(cx, cy, r1, e);
    const [x2, y2] = polar(cx, cy, r0, e);
    const [x3, y3] = polar(cx, cy, r0, s);
    return (
      `M${n(x0)} ${n(y0)}A${n(r1)} ${n(r1)} 0 ${large} 1 ${n(x1)} ${n(y1)}` +
      (r0 > 0
        ? `L${n(x2)} ${n(y2)}A${n(r0)} ${n(r0)} 0 ${large} 0 ${n(x3)} ${n(y3)}Z`
        : `L${n(cx)} ${n(cy)}Z`)
    );
  };
  return full ? seg(a0, end) + seg(end, a0 + 2 * Math.PI) : seg(a0, a1);
}

/** Tight bounding box of a ring sector (arc extremes plus the cardinal points it contains). */
export function sectorBBox(
  cx: number,
  cy: number,
  r0: number,
  r1: number,
  a0: number,
  a1: number,
): Rect {
  const pts: [number, number][] = [
    polar(cx, cy, r1, a0),
    polar(cx, cy, r1, a1),
    polar(cx, cy, r0, a0),
    polar(cx, cy, r0, a1),
  ];
  if (r0 === 0) pts.push([cx, cy]);
  const k0 = Math.ceil(a0 / (Math.PI / 2));
  for (let k = k0; k < k0 + 5 && k * (Math.PI / 2) <= a1 + 1e-12; k++)
    pts.push(polar(cx, cy, r1, k * (Math.PI / 2)));
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return {
    x: Math.min(...xs),
    y: Math.min(...ys),
    w: Math.max(...xs) - Math.min(...xs),
    h: Math.max(...ys) - Math.min(...ys),
  };
}

const rgb = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
/** Blend two #rrggbb colors (k = 0 gives a, k = 1 gives b). */
export function mix(a: string, b: string, k: number): string {
  const x = rgb(a);
  const y = rgb(b);
  return `#${x
    .map((v, i) =>
      Math.round(v + (y[i]! - v) * k)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
}

/** True when the whole text box (centred at px, py) lies inside the ring sector (with a 2 px margin). */
export function textFitsSector(
  cx: number,
  cy: number,
  r0: number,
  r1: number,
  a0: number,
  a1: number,
  px: number,
  py: number,
  w: number,
  h: number,
): boolean {
  const full = a1 - a0 >= 2 * Math.PI - 1e-9;
  return [
    [px - w / 2, py - h / 2],
    [px + w / 2, py - h / 2],
    [px - w / 2, py + h / 2],
    [px + w / 2, py + h / 2],
  ].every(([x, y]) => {
    const rr = Math.hypot(x! - cx, y! - cy);
    let ang = Math.atan2(x! - cx, -(y! - cy));
    if (ang < 0) ang += 2 * Math.PI;
    return rr >= r0 + 2 && rr <= r1 - 2 && (full || (ang >= a0 + 0.02 && ang <= a1 - 0.02));
  });
}

/**
 * Black or white text, whichever has the higher WCAG contrast on a #rrggbb fill. With pure black and white the worst
 * case (the crossover at a luminance of 0.179) is still 4.58:1, so every fill gets readable text.
 */
export function onColor(hex: string): string {
  const v = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const lum = 0.2126 * v[0]! + 0.7152 * v[1]! + 0.0722 * v[2]!;
  const white = 1.05 / (lum + 0.05);
  const dark = (lum + 0.05) / 0.05;
  return white >= dark ? '#ffffff' : '#000000';
}

export type { Theme };
export { FONT, SMALL };

/** Share of a total as "12.3%" ("n/a" when the total is not positive). */
export const pct = (v: number, of: number): string =>
  of > 0 ? `${((100 * v) / of).toFixed(1)}%` : 'n/a';

export interface ShareRow {
  label: string;
  value: number;
  color: string;
}

/**
 * Table of swatch, name, value and share, vertically centred on `midY`, starting at `x0`.
 * Every row is real text, so nothing in a pie-like chart depends on labels fitting inside the marks.
 * Returns the right edge.
 */
export function shareTable(
  c: Canvas,
  rows: ShareRow[],
  x0: number,
  midY: number,
  unit: string,
  total: number,
): number {
  const t = c.t;
  const nameW = Math.min(170, Math.max(...rows.map((r) => tw(r.label, FONT))) + 2);
  const valW = Math.max(...rows.map((r) => tw(`${short(r.value)}${unit}`, FONT)));
  const pctW = Math.max(...rows.map((r) => tw(pct(r.value, total), FONT)));
  const xv = x0 + 22 + nameW + 14 + valW;
  const xp = xv + 14 + pctW;
  const rowH = 22;
  const y0 = Math.max(0, midY - (rows.length * rowH) / 2);
  rows.forEach((r, i) => {
    const y = y0 + i * rowH;
    c.rect({ x: x0, y: y + 4, w: 14, h: 14 }, { fill: r.color, stroke: t.nodeStroke, sw: 0.75 });
    const o = { size: FONT, group: 'rows' } as const;
    placeLabel(c, r.label, x0 + 22, y + 2, nameW, {
      ...o,
      anchor: 'start',
      id: `row:${i}:name`,
      fill: t.text,
    });
    placeLabel(c, `${short(r.value)}${unit}`, xv, y + 2, valW + 1, {
      ...o,
      anchor: 'end',
      id: `row:${i}:value`,
      fill: t.text,
    });
    placeLabel(c, pct(r.value, total), xp, y + 2, pctW + 1, {
      ...o,
      anchor: 'end',
      id: `row:${i}:pct`,
      fill: t.mutedText,
    });
  });
  return xp;
}

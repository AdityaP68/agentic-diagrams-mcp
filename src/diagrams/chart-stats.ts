// Statistical charts computed from raw values: histogram (equal-width bins) and boxplot (quartiles by linear
// interpolation, whiskers at the most extreme values within 1.5 IQR of the box, outliers drawn).
import { z } from 'zod';
import {
  Canvas,
  SMALL,
  addIssue,
  label,
  list,
  tw,
  type DiagramSvg,
  type KindDef,
  type ThemeName,
} from './common.ts';
import {
  axisCaptions,
  chartBase,
  domainScale,
  exact,
  fitScaleX,
  fmt,
  linear,
  num,
  placeLabel,
  plotHeight,
  plotWidth,
  seriesColor,
  short,
  valueAxisX,
  valueAxisY,
  type Plot,
  type Scale,
} from './chart-common.ts';
import { frame } from './chart-xy.ts';

// ---- histogram -----------------------------------------------------------------------------------------------------

export const HistogramSchema = z.strictObject({
  ...chartBase,
  values: list(num, 5000, 1),
  /** Number of equal-width bins over [min, max]; default is Sturges: ceil(log2 n) + 1. */
  bins: z.number().int().min(1).max(100).optional(),
  xLabel: label(60).optional(),
  yLabel: label(60).optional(),
  unit: label(8).optional(),
});
export type Histogram = z.infer<typeof HistogramSchema>;

export interface Bins {
  edges: number[];
  counts: number[];
}

/** Bin edges lo + i*w (the last edge is exactly hi); a value on an inner edge belongs to the bin on its right. */
export function histogramBins(values: number[], bins?: number): Bins {
  let lo = Math.min(...values);
  let hi = Math.max(...values);
  let n = bins ?? Math.min(100, Math.ceil(Math.log2(values.length)) + 1);
  if (lo === hi) {
    // all values equal: one bin of width 1 around the value (whatever `bins` says)
    lo -= 0.5;
    hi += 0.5;
    n = 1;
  }
  const w = (hi - lo) / n;
  const edges = Array.from({ length: n + 1 }, (_, i) => (i === n ? hi : lo + i * w));
  const counts = new Array<number>(n).fill(0);
  for (const v of values) {
    let i = Math.min(n - 1, Math.max(0, Math.floor((v - lo) / w)));
    while (i > 0 && v < edges[i]!) i--;
    while (i < n - 1 && v >= edges[i + 1]!) i++;
    counts[i]!++;
  }
  return { edges, counts };
}

export function renderHistogram(spec: Histogram, theme: ThemeName): DiagramSvg {
  const c = new Canvas(theme);
  const t = c.t;
  const { edges, counts } = histogramBins(spec.values, spec.bins);
  const unit = spec.unit ?? '';
  const sx = fitScaleX([edges[0]!, edges[edges.length - 1]!], false, plotWidth(spec), unit);
  const top = Math.max(...counts);
  // counts are whole numbers: small maxima get a step of 1 instead of 0.2, 0.4, ...
  const sy: Scale =
    top <= 8
      ? {
          min: 0,
          max: Math.max(1, top),
          step: 1,
          ticks: Array.from({ length: Math.max(1, top) + 1 }, (_, i) => i),
        }
      : domainScale([0, top], true);
  const left = Math.max(...sy.ticks.map((v) => tw(fmt(v, sy.step), SMALL))) + 18;
  const plot: Plot = {
    x: left,
    y: spec.yLabel ? 44 : 24,
    w: plotWidth(spec),
    h: plotHeight(spec),
  };
  valueAxisY(c, plot, sy);
  valueAxisX(c, plot, sx, unit);
  const px = (v: number): number => linear(sx, v, plot.x, plot.x + plot.w);
  const color = seriesColor(theme, 0);
  const narrowest = Math.min(...counts.map((_, i) => px(edges[i + 1]!) - px(edges[i]!)));
  const labels = counts.length <= 30 && counts.every((k) => tw(short(k), SMALL) <= narrowest - 3);
  counts.forEach((k, i) => {
    const x0 = px(edges[i]!);
    const x1 = px(edges[i + 1]!);
    const gap = x1 - x0 > 4 ? 1 : 0;
    const y = linear(sy, k, plot.y + plot.h, plot.y);
    const bw = Math.max(x1 - x0 - gap, 1.5); // a bin is never thinner than a visible line
    c.rect(
      { x: (x0 + x1) / 2 - bw / 2, y, w: bw, h: plot.y + plot.h - y },
      {
        fill: color,
        stroke: t.nodeStroke,
        sw: 0.5,
        id: `bin:${i}`,
        group: 'bars',
        title: `[${exact(edges[i]!)}${unit}, ${exact(edges[i + 1]!)}${unit}${i === counts.length - 1 ? ']' : ')'}: ${k}`,
      },
    );
    c.drawn++;
    if (labels && k > 0)
      placeLabel(c, short(k), (x0 + x1) / 2, y - 16, x1 - x0, {
        anchor: 'middle',
        group: 'valuelabels',
        id: `count:${i}`,
        fill: t.text,
      });
  });
  axisCaptions(c, plot, 20, spec.xLabel, spec.yLabel);
  c.title(spec.title, plot.w + plot.x);
  return c.finish(spec.title ?? 'Histogram');
}

// ---- boxplot ---------------------------------------------------------------------------------------------------------

const Group = z.strictObject({ name: label(40), values: list(num, 2000, 1) });
export const BoxplotSchema = z
  .strictObject({
    ...chartBase,
    groups: list(Group, 12, 1),
    xLabel: label(60).optional(),
    yLabel: label(60).optional(),
    unit: label(8).optional(),
  })
  .superRefine((s, ctx) =>
    s.groups.forEach((g, i) => {
      if (s.groups.findIndex((o) => o.name === g.name) !== i)
        addIssue(ctx, ['groups', i, 'name'], 'a unique group name');
    }),
  );
export type Boxplot = z.infer<typeof BoxplotSchema>;

export interface BoxStats {
  n: number;
  min: number;
  q1: number;
  median: number;
  q3: number;
  max: number;
  whiskerLow: number;
  whiskerHigh: number;
  outliers: number[];
}

/** Quantile by linear interpolation between order statistics (position (n - 1) * q, as numpy's default). */
export function quantile(sorted: number[], q: number): number {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  const v = sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
  return Math.min(sorted[hi]!, Math.max(sorted[lo]!, v)); // rounding must not leave the two neighbors
}

export function boxStats(values: number[]): BoxStats {
  const s = values.slice().sort((a, b) => a - b);
  const q1 = quantile(s, 0.25);
  const q3 = quantile(s, 0.75);
  const iqr = q3 - q1;
  const lowFence = q1 - 1.5 * iqr;
  const highFence = q3 + 1.5 * iqr;
  const inside = s.filter((v) => v >= lowFence && v <= highFence);
  return {
    n: s.length,
    min: s[0]!,
    q1,
    median: quantile(s, 0.5),
    q3,
    max: s[s.length - 1]!,
    // a whisker never runs inside the box: with an interpolated quartile the nearest data point can lie past it
    whiskerLow: Math.min(inside[0] ?? q1, q1),
    whiskerHigh: Math.max(inside[inside.length - 1] ?? q3, q3),
    outliers: s.filter((v) => v < lowFence || v > highFence),
  };
}

export function renderBoxplot(spec: Boxplot, theme: ThemeName): DiagramSvg {
  const c = new Canvas(theme);
  const t = c.t;
  const unit = spec.unit ?? '';
  const stats = spec.groups.map((g) => boxStats(g.values));
  const scale = domainScale(
    stats.flatMap((s) => [s.min, s.max]),
    false,
  );
  const f = frame(c, { ...spec, categories: spec.groups.map((g) => g.name) }, scale, []);
  const half = Math.min(f.band * 0.26, 60);
  stats.forEach((s, i) => {
    const color = seriesColor(theme, i);
    const x = f.center(i);
    const stroke = { stroke: color, sw: 1.75 };
    c.line(x, f.y(s.whiskerLow), x, f.y(s.q1), stroke);
    c.line(x, f.y(s.q3), x, f.y(s.whiskerHigh), stroke);
    c.line(x - half / 2, f.y(s.whiskerLow), x + half / 2, f.y(s.whiskerLow), stroke);
    c.line(x - half / 2, f.y(s.whiskerHigh), x + half / 2, f.y(s.whiskerHigh), stroke);
    const top = f.y(s.q3);
    c.rect(
      { x: x - half, y: top, w: 2 * half, h: f.y(s.q1) - top },
      {
        fill: color,
        opacity: 0.3,
        stroke: color,
        sw: 1.75,
        id: `box:${i}`,
        group: 'boxes',
        title:
          `${spec.groups[i]!.name}: n=${s.n}, min ${exact(s.min)}${unit}, Q1 ${exact(s.q1)}${unit}, median ${exact(s.median)}${unit}, ` +
          `Q3 ${exact(s.q3)}${unit}, max ${exact(s.max)}${unit}; whiskers ${exact(s.whiskerLow)}${unit} to ${exact(s.whiskerHigh)}${unit}; ${s.outliers.length} outliers`,
      },
    );
    c.line(x - half, f.y(s.median), x + half, f.y(s.median), { stroke: t.text, sw: 2.5 });
    for (const o of s.outliers)
      c.circle(x, f.y(o), 2.75, {
        stroke: color,
        sw: 1.25,
        title: `${spec.groups[i]!.name} outlier: ${exact(o)}${unit}`,
      });
    c.drawn++;
  });
  f.finish();
  c.title(spec.title, f.plot.w + f.plot.x);
  return c.finish(spec.title ?? 'Box plot');
}

export const HISTOGRAM: KindDef<Histogram> = {
  id: 'histogram',
  schema: HistogramSchema,
  render: renderHistogram,
};
export const BOXPLOT: KindDef<Boxplot> = {
  id: 'boxplot',
  schema: BoxplotSchema,
  render: renderBoxplot,
};

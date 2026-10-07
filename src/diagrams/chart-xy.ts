// Category charts on a shared frame: bar (grouped or stacked), line and area (plain or stacked). Every value is in
// the tooltip of its mark; with one series the bar values are also written above the bars when they fit.
import { z } from 'zod';
import {
  Canvas,
  SMALL,
  addIssue,
  label,
  list,
  n,
  tw,
  type DiagramSvg,
  type KindDef,
  type Rect,
  type ThemeName,
} from './common.ts';
import {
  DASHES,
  MARKERS,
  axisCaptions,
  categoryAxisX,
  chartBase,
  domainScale,
  exact,
  fmt,
  legend,
  linear,
  marker,
  num,
  placeLabel,
  plotHeight,
  plotWidth,
  seriesColor,
  short,
  valueAxisY,
  type LegendEntry,
  type Plot,
  type Scale,
} from './chart-common.ts';

const Series = z.strictObject({ name: label(40), values: list(num, 60, 1) });
const xyShape = {
  ...chartBase,
  categories: list(label(40), 60, 1),
  series: list(Series, 8, 1),
  xLabel: label(60).optional(),
  yLabel: label(60).optional(),
  unit: label(8).optional(),
};
type XYBase = z.infer<z.ZodObject<typeof xyShape>>;

function refine(
  s: XYBase & { stacked?: boolean | undefined },
  ctx: z.RefinementCtx,
  nonNegativeIfStacked: boolean,
): void {
  s.series.forEach((se, i) => {
    if (se.values.length !== s.categories.length)
      addIssue(
        ctx,
        ['series', i, 'values'],
        `${s.categories.length} values (one per category), got ${se.values.length}`,
      );
    if (s.series.findIndex((o) => o.name === se.name) !== i)
      addIssue(ctx, ['series', i, 'name'], 'a unique series name');
    if (nonNegativeIfStacked && s.stacked && se.values.some((v) => v < 0))
      addIssue(ctx, ['series', i, 'values'], 'values of at least 0 in a stacked area');
  });
}

export const BarSchema = z
  .strictObject({ ...xyShape, stacked: z.boolean().optional() })
  .superRefine((s, ctx) => refine(s, ctx, false));
export const LineSchema = z.strictObject(xyShape).superRefine((s, ctx) => refine(s, ctx, false));
export const AreaSchema = z
  .strictObject({ ...xyShape, stacked: z.boolean().optional() })
  .superRefine((s, ctx) => refine(s, ctx, true));
export type Bar = z.infer<typeof BarSchema>;
export type Line = z.infer<typeof LineSchema>;
export type Area = z.infer<typeof AreaSchema>;

/** What the shared frame needs from a chart spec. */
export interface FrameSpec {
  categories: string[];
  unit?: string | undefined;
  xLabel?: string | undefined;
  yLabel?: string | undefined;
  width?: number | undefined;
  height?: number | undefined;
}

export interface Frame {
  plot: Plot;
  band: number;
  center: (i: number) => number;
  y: (v: number) => number;
}

/** Legend (several series), y axis with gridlines, category labels, captions; returns the plot geometry. */
export function frame(
  c: Canvas,
  s: FrameSpec,
  scale: Scale,
  entries: LegendEntry[],
): Frame & { finish(): void } {
  const unit = s.unit ?? '';
  const left = Math.max(...scale.ticks.map((v) => tw(`${fmt(v, scale.step)}${unit}`, SMALL))) + 18;
  const w = plotWidth(s);
  const h = plotHeight(s);
  let top = s.yLabel ? 44 : 24;
  if (entries.length > 1) top += legend(c, entries, left, 0, w) + 8;
  const plot: Plot = { x: left, y: top, w, h };
  const band = w / s.categories.length;
  valueAxisY(c, plot, scale, unit);
  return {
    plot,
    band,
    center: (i) => plot.x + band * (i + 0.5),
    y: (v) => linear(scale, v, plot.y + plot.h, plot.y),
    finish() {
      const used = categoryAxisX(c, plot, s.categories, (i) => plot.x + band * (i + 0.5), band);
      axisCaptions(c, plot, used, s.xLabel, s.yLabel);
    },
  };
}

const tip = (s: XYBase, i: number, k: number): string =>
  `${s.categories[i]} / ${s.series[k]!.name}: ${exact(s.series[k]!.values[i]!)}${s.unit ?? ''}`;

export function renderBar(spec: Bar, theme: ThemeName): DiagramSvg {
  const c = new Canvas(theme);
  const t = c.t;
  const S = spec.series.length;
  const N = spec.categories.length;
  const stacks = spec.categories.map((_, i) => {
    let pos = 0;
    let neg = 0;
    for (const se of spec.series) {
      const v = se.values[i]!;
      if (v >= 0) pos += v;
      else neg += v;
    }
    return { pos, neg };
  });
  const scale = spec.stacked
    ? domainScale(
        stacks.flatMap((k) => [k.pos, k.neg]),
        true,
      )
    : domainScale(
        spec.series.flatMap((se) => se.values),
        true,
      );
  const entries = spec.series.map((se, k): LegendEntry => ({
    name: se.name,
    color: seriesColor(theme, k),
    kind: 'fill',
  }));
  const f = frame(c, spec, scale, entries);
  const zero = f.y(0);
  const gw = f.band * 0.76;
  const bw = spec.stacked ? gw : gw / S;
  const labelsFit =
    S === 1 &&
    !spec.stacked &&
    spec.series[0]!.values.every((v) => tw(short(v), SMALL) <= f.band - 4);
  for (let i = 0; i < N; i++) {
    let up = 0;
    let down = 0;
    for (let k = 0; k < S; k++) {
      const v = spec.series[k]!.values[i]!;
      let from: number;
      let to: number;
      if (spec.stacked) {
        if (v >= 0) {
          from = up;
          to = up += v;
        } else {
          from = down;
          to = down += v;
        }
      } else {
        from = 0;
        to = v;
      }
      const ya = f.y(from);
      const yb = f.y(to);
      const x = f.plot.x + f.band * i + (f.band - gw) / 2 + (spec.stacked ? 0 : k * bw);
      const r: Rect = { x, y: Math.min(ya, yb), w: bw, h: Math.abs(yb - ya) };
      c.rect(r, {
        fill: seriesColor(theme, k),
        stroke: t.nodeStroke,
        sw: 0.75,
        id: `bar:${i}:${k}`,
        group: 'bars',
        title: tip(spec, i, k),
      });
      c.drawn++;
      if (labelsFit) {
        const text = short(v);
        const top = v >= 0 ? r.y - 16 : r.y + r.h + 2;
        // below a negative bar the label would run into the category labels under the axis
        if (top + 15 > f.plot.y + f.plot.h) continue;
        placeLabel(c, text, x + bw / 2, top, f.band - 2, {
          anchor: 'middle',
          group: 'valuelabels',
          id: `value:${i}`,
          fill: t.text,
        });
      }
    }
  }
  c.line(f.plot.x, zero, f.plot.x + f.plot.w, zero, { stroke: t.edge, sw: 1.25 });
  f.finish();
  c.title(spec.title, f.plot.w + f.plot.x);
  return c.finish(spec.title ?? 'Bar chart');
}

/** Points of every series (cumulative tops when stacked). */
function tops(spec: Area, stacked: boolean): number[][] {
  const acc = spec.categories.map(() => 0);
  return spec.series.map((se) =>
    se.values.map((v, i) => {
      if (!stacked) return v;
      acc[i]! += v;
      return acc[i]!;
    }),
  );
}

function drawLines(
  spec: Area,
  theme: ThemeName,
  o: { fillArea: boolean; stacked: boolean; zero: boolean; name: string },
): DiagramSvg {
  const c = new Canvas(theme);
  const t = c.t;
  const top = tops(spec, o.stacked);
  const scale = domainScale(o.stacked ? [0, ...top.flat()] : top.flat(), o.zero);
  const entries = spec.series.map((se, k): LegendEntry => ({
    name: se.name,
    color: seriesColor(theme, k),
    marker: MARKERS[k % MARKERS.length]!,
    dash: DASHES[k % DASHES.length],
    kind: o.fillArea ? 'fill' : 'line',
  }));
  const f = frame(c, spec, scale, entries);
  const N = spec.categories.length;
  const r = f.band > 16 ? 3.5 : 2.5;
  const base = f.y(Math.max(scale.min, Math.min(scale.max, 0)));
  const area: Rect = { x: f.plot.x, y: f.plot.y, w: f.plot.w, h: f.plot.h };
  // areas are painted back to front so a plain (overlapping) area never hides a later one completely
  const order = spec.series.map((_, k) => k);
  for (const k of o.stacked ? order.slice().reverse() : order) {
    const color = seriesColor(theme, k);
    const pts = top[k]!.map((v, i): [number, number] => [f.center(i), f.y(v)]);
    const line = pts.map((p, i) => `${i ? 'L' : 'M'}${n(p[0])} ${n(p[1])}`).join('');
    if (o.fillArea) {
      const lower =
        o.stacked && k > 0
          ? top[k - 1]!.map((v, i): [number, number] => [f.center(i), f.y(v)]).reverse()
          : ([
              [pts[N - 1]![0], base],
              [pts[0]![0], base],
            ] as [number, number][]);
      const d = `${line}${lower.map((p) => `L${n(p[0])} ${n(p[1])}`).join('')}Z`;
      c.path(d, area, { fill: color, opacity: 0.35 });
    }
    c.path(line, area, {
      stroke: color,
      sw: 2,
      ...(DASHES[k % DASHES.length] ? { dash: DASHES[k % DASHES.length]! } : {}),
    });
  }
  spec.series.forEach((_, k) => {
    top[k]!.forEach((v, i) => {
      marker(
        c,
        MARKERS[k % MARKERS.length]!,
        f.center(i),
        f.y(v),
        r,
        seriesColor(theme, k),
        t.bg,
        tip(spec, i, k),
      );
      c.drawn++;
    });
  });
  f.finish();
  c.title(spec.title, f.plot.w + f.plot.x);
  return c.finish(spec.title ?? o.name);
}

export const renderLine = (spec: Line, theme: ThemeName): DiagramSvg =>
  drawLines(spec, theme, { fillArea: false, stacked: false, zero: false, name: 'Line chart' });
export const renderArea = (spec: Area, theme: ThemeName): DiagramSvg =>
  drawLines(spec, theme, {
    fillArea: true,
    stacked: spec.stacked === true,
    zero: true,
    name: 'Area chart',
  });

export const BAR: KindDef<Bar> = { id: 'bar', schema: BarSchema, render: renderBar };
export const LINE: KindDef<Line> = { id: 'line', schema: LineSchema, render: renderLine };
export const AREA: KindDef<Area> = { id: 'area', schema: AreaSchema, render: renderArea };

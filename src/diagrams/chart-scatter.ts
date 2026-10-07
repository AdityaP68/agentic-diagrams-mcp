// Scatter: up to 8 series of up to 500 points on two numeric axes. Series differ by marker shape as well as color.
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
  MARKERS,
  axisCaptions,
  chartBase,
  domainScale,
  exact,
  fitScaleX,
  fmt,
  legend,
  linear,
  marker,
  num,
  plotHeight,
  plotWidth,
  seriesColor,
  valueAxisX,
  valueAxisY,
  type LegendEntry,
  type Plot,
} from './chart-common.ts';

const Point = z.strictObject({ x: num, y: num });
const Series = z.strictObject({ name: label(40), points: list(Point, 500, 1) });
export const ScatterSchema = z
  .strictObject({
    ...chartBase,
    series: list(Series, 8, 1),
    xLabel: label(60).optional(),
    yLabel: label(60).optional(),
  })
  .superRefine((s, ctx) =>
    s.series.forEach((se, i) => {
      if (s.series.findIndex((o) => o.name === se.name) !== i)
        addIssue(ctx, ['series', i, 'name'], 'a unique series name');
    }),
  );
export type Scatter = z.infer<typeof ScatterSchema>;

export function renderScatter(spec: Scatter, theme: ThemeName): DiagramSvg {
  const c = new Canvas(theme);
  const t = c.t;
  const all = spec.series.flatMap((s) => s.points);
  // a little room so that points on the extremes do not sit on the axes
  const padded = (values: number[]): number[] => {
    const lo = Math.min(...values);
    const hi = Math.max(...values);
    const pad = (hi - lo) * 0.04;
    return [lo - pad, hi + pad];
  };
  const sx = fitScaleX(padded(all.map((p) => p.x)), false, plotWidth(spec));
  const sy = domainScale(padded(all.map((p) => p.y)), false);
  const left = Math.max(...sy.ticks.map((v) => tw(fmt(v, sy.step), SMALL))) + 18;
  let top = spec.yLabel ? 44 : 24;
  const entries = spec.series.map((se, k): LegendEntry => ({
    name: se.name,
    color: seriesColor(theme, k),
    marker: MARKERS[k % MARKERS.length]!,
    kind: 'line',
  }));
  if (spec.series.length > 1) top += legend(c, entries, left, 0, plotWidth(spec)) + 8;
  const plot: Plot = { x: left, y: top, w: plotWidth(spec), h: plotHeight(spec) };
  valueAxisY(c, plot, sy);
  valueAxisX(c, plot, sx);
  const r = all.length > 200 ? 2.5 : 3.5;
  spec.series.forEach((se, k) => {
    for (const p of se.points) {
      marker(
        c,
        MARKERS[k % MARKERS.length]!,
        linear(sx, p.x, plot.x, plot.x + plot.w),
        linear(sy, p.y, plot.y + plot.h, plot.y),
        r,
        seriesColor(theme, k),
        t.bg,
        `${se.name} (${exact(p.x)}, ${exact(p.y)})`,
      );
      c.drawn++;
    }
  });
  axisCaptions(c, plot, 20, spec.xLabel, spec.yLabel);
  c.title(spec.title, plot.w + plot.x);
  return c.finish(spec.title ?? 'Scatter chart');
}

export const SCATTER: KindDef<Scatter> = {
  id: 'scatter',
  schema: ScatterSchema,
  render: renderScatter,
};

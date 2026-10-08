// Heatmap (matrix of values on a sequential color ramp) and radar (series polygons over equal-angle axes).
import { z } from 'zod';
import {
  Canvas,
  SMALL,
  addIssue,
  label,
  list,
  n,
  rectsOverlap,
  tw,
  wrap,
  type DiagramSvg,
  type KindDef,
  type Rect,
  type ThemeName,
} from './common.ts';
import {
  DASHES,
  MARKERS,
  categoryAxisX,
  chartBase,
  exact,
  legend,
  marker,
  mix,
  niceScale,
  nonNeg,
  num,
  onColor,
  placeLabel,
  plotHeight,
  plotWidth,
  polar,
  seriesColor,
  short,
  type LegendEntry,
} from './chart-common.ts';

// ---- heatmap ---------------------------------------------------------------------------------------------------------

export const HeatmapSchema = z
  .strictObject({
    ...chartBase,
    rows: list(label(30), 60, 1),
    columns: list(label(30), 60, 1),
    /** values[r][c] belongs to rows[r] and columns[c]. */
    values: list(list(num, 60, 1), 60, 1),
    unit: label(8).optional(),
  })
  .superRefine((s, ctx) => {
    if (s.values.length !== s.rows.length)
      addIssue(ctx, ['values'], `${s.rows.length} rows of values, got ${s.values.length}`);
    s.values.forEach((row, r) => {
      if (row.length !== s.columns.length)
        addIssue(
          ctx,
          ['values', r],
          `${s.columns.length} values (one per column), got ${row.length}`,
        );
    });
  });
export type Heatmap = z.infer<typeof HeatmapSchema>;

const RAMP = {
  light: ['#eef4fb', '#08306b'],
  dark: ['#12263f', '#9ad1ff'],
  // the line style: one hue, the accent, from the page color to full strength
  'line-light': ['#ffffff', '#227702'],
  'line-dark': ['#000000', '#83d670'],
} as const;
export function renderHeatmap(spec: Heatmap, theme: ThemeName): DiagramSvg {
  const c = new Canvas(theme);
  const t = c.t;
  const R = spec.rows.length;
  const C = spec.columns.length;
  const unit = spec.unit ?? '';
  const flat = spec.values.flat();
  const lo = Math.min(...flat);
  const hi = Math.max(...flat);
  const [cLow, cHigh] = RAMP[theme];
  const colorOf = (v: number): string => mix(cLow, cHigh, hi === lo ? 0.5 : (v - lo) / (hi - lo));
  const left = Math.min(120, Math.max(...spec.rows.map((r) => tw(r, SMALL))) + 2) + 10;
  const cw = Math.max(8, plotWidth(spec) / C);
  const ch = Math.max(8, plotHeight(spec) / R);
  const plot = { x: left, y: 8, w: cw * C, h: ch * R };
  const record = R * C <= 400; // overlap bookkeeping is quadratic: kept for ordinary sizes
  const widest = Math.max(...flat.map((v) => tw(short(v), SMALL)));
  const showValues = cw >= widest + 6 && ch >= 16;
  spec.values.forEach((row, r) =>
    row.forEach((v, k) => {
      const rect: Rect = { x: plot.x + k * cw, y: plot.y + r * ch, w: cw, h: ch };
      const fill = colorOf(v);
      c.rect(rect, {
        fill,
        stroke: t.bg,
        sw: 0.75,
        title: `${spec.rows[r]} / ${spec.columns[k]}: ${exact(v)}${unit}`,
        ...(record ? { id: `cell:${r}:${k}`, group: 'cells' } : {}),
      });
      c.drawn++;
      if (showValues)
        c.text(short(v), rect.x + cw / 2, rect.y + ch / 2 + SMALL * 0.35, {
          anchor: 'middle',
          size: SMALL,
          fill: onColor(fill),
          within: rect,
        });
    }),
  );
  const every = Math.max(1, Math.ceil(15 / ch));
  spec.rows.forEach((name, r) => {
    if (r % every !== 0) return;
    const w = wrap(name, SMALL, left - 12, 1);
    placeLabel(c, name, plot.x - 6, plot.y + r * ch + (ch - w.height) / 2, left - 12, {
      anchor: 'end',
      group: 'rowlabels',
      id: `row:${r}`,
      fill: t.text,
    });
  });
  categoryAxisX(c, plot, spec.columns, (k) => plot.x + (k + 0.5) * cw, cw);
  // color key: high at the top, low at the bottom
  const kx = plot.x + plot.w + 18;
  const steps = 8;
  const kh = Math.min(plot.h, 160);
  for (let i = 0; i < steps; i++)
    c.rect(
      { x: kx, y: plot.y + (i * kh) / steps, w: 14, h: kh / steps },
      { fill: colorOf(hi - ((hi - lo) * (i + 0.5)) / steps), stroke: t.bg, sw: 0.5 },
    );
  c.rect({ x: kx, y: plot.y, w: 14, h: kh }, { stroke: t.nodeStroke, sw: 0.75 });
  for (const [v, y] of [
    [hi, plot.y],
    [lo, plot.y + kh - 15],
  ] as const)
    placeLabel(c, `${short(v)}${unit}`, kx + 20, y, 90, {
      anchor: 'start',
      group: 'key',
      id: `key:${y}`,
      fill: t.text,
    });
  c.title(spec.title, plot.x + plot.w);
  return c.finish(spec.title ?? 'Heatmap');
}

// ---- radar ----------------------------------------------------------------------------------------------------------------

const RSeries = z.strictObject({ name: label(40), values: list(nonNeg, 12, 3) });
export const RadarSchema = z
  .strictObject({
    ...chartBase,
    axes: list(label(30), 12, 3),
    series: list(RSeries, 6, 1),
    unit: label(8).optional(),
  })
  .superRefine((s, ctx) =>
    s.series.forEach((se, i) => {
      if (se.values.length !== s.axes.length)
        addIssue(
          ctx,
          ['series', i, 'values'],
          `${s.axes.length} values (one per axis), got ${se.values.length}`,
        );
      if (s.series.findIndex((o) => o.name === se.name) !== i)
        addIssue(ctx, ['series', i, 'name'], 'a unique series name');
    }),
  );
export type Radar = z.infer<typeof RadarSchema>;

export function renderRadar(spec: Radar, theme: ThemeName): DiagramSvg {
  const c = new Canvas(theme);
  const t = c.t;
  const N = spec.axes.length;
  const unit = spec.unit ?? '';
  const R = Math.max(60, Math.min(plotWidth(spec), plotHeight(spec)) / 2 - 24);
  const scale = niceScale(0, Math.max(...spec.series.flatMap((s) => s.values), 0), 5);
  const entries = spec.series.map((se, k): LegendEntry => ({
    name: se.name,
    color: seriesColor(theme, k),
    marker: MARKERS[k % MARKERS.length]!,
    dash: DASHES[k % DASHES.length],
    kind: 'line',
  }));
  const side = 130;
  const legendH = spec.series.length > 1 ? legend(c, entries, 0, 0, 2 * R + 2 * side) + 12 : 0;
  const cx = side + R;
  const cy = legendH + 30 + R;
  const at = (i: number, v: number): [number, number] =>
    polar(cx, cy, (R * v) / scale.max, (2 * Math.PI * i) / N);
  // rings and spokes
  scale.ticks
    .filter((v) => v > 0)
    .forEach((v) => {
      const pts = spec.axes.map((_, i) => at(i, v));
      c.polygon(pts, { stroke: t.clusterStroke, sw: 0.75, dash: '3 3' });
    });
  const taken: Rect[] = [];
  spec.axes.forEach((name, i) => {
    const [x, y] = at(i, scale.max);
    c.line(cx, cy, x, y, { stroke: t.clusterStroke, sw: 0.75 });
    const a = (2 * Math.PI * i) / N;
    const [lx, ly] = polar(cx, cy, R + 10, a);
    const s = Math.sin(a);
    const chord = 2 * (R + 10) * Math.sin(Math.PI / N);
    const lines = N <= 8 ? 2 : 1;
    if (Math.abs(s) > 0.3) {
      const w = wrap(name, SMALL, 110, lines);
      const at1 = placeLabel(c, name, lx + (s > 0 ? 4 : -4), ly - w.height / 2, 110, {
        anchor: s > 0 ? 'start' : 'end',
        lines,
        group: 'axislabels',
        id: `axis:${i}`,
        fill: t.text,
      });
      taken.push(at1.rect);
    } else {
      const maxW = Math.max(40, Math.min(110, chord * 0.95));
      const w = wrap(name, SMALL, maxW, lines);
      const top = Math.cos(a) > 0 ? ly - w.height - 2 : ly + 2;
      const at1 = placeLabel(c, name, lx, top, maxW, {
        anchor: 'middle',
        lines,
        group: 'axislabels',
        id: `axis:${i}`,
        fill: t.text,
      });
      taken.push(at1.rect);
    }
  });
  // ring values along the first spoke, skipped where they would touch an axis name or another ring value
  scale.ticks
    .filter((v) => v > 0)
    .forEach((v, k) => {
      const text = `${short(v)}${unit}`;
      const w = tw(text, SMALL);
      const rect: Rect = { x: cx + 4, y: cy - (R * v) / scale.max + 2, w, h: SMALL * 1.3 };
      if (taken.some((r) => rectsOverlap(r, rect, -2))) return;
      const at2 = placeLabel(c, text, rect.x, rect.y, w + 2, {
        anchor: 'start',
        group: 'ringlabels',
        id: `ring:${k}`,
        fill: t.mutedText,
      });
      taken.push(at2.rect);
    });
  c.circle(cx, cy, 2, { fill: t.edge });
  spec.series.forEach((se, k) => {
    const color = seriesColor(theme, k);
    const pts = se.values.map((v, i) => at(i, v));
    c.polygon(pts, { fill: color, opacity: 0.18 });
    const d = `${pts.map((p, i) => `${i ? 'L' : 'M'}${n(p[0])} ${n(p[1])}`).join('')}Z`;
    c.path(
      d,
      { x: cx - R, y: cy - R, w: 2 * R, h: 2 * R },
      {
        stroke: color,
        sw: 2,
        ...(DASHES[k % DASHES.length] ? { dash: DASHES[k % DASHES.length]! } : {}),
      },
    );
    se.values.forEach((v, i) => {
      marker(
        c,
        MARKERS[k % MARKERS.length]!,
        pts[i]![0],
        pts[i]![1],
        3.25,
        color,
        t.bg,
        `${se.name} / ${spec.axes[i]}: ${exact(v)}${unit}`,
      );
      c.drawn++;
    });
  });
  c.title(spec.title, 2 * (R + side));
  return c.finish(spec.title ?? 'Radar chart');
}

export const HEATMAP: KindDef<Heatmap> = {
  id: 'heatmap',
  schema: HeatmapSchema,
  render: renderHeatmap,
};
export const RADAR: KindDef<Radar> = { id: 'radar', schema: RadarSchema, render: renderRadar };

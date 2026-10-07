// Waterfall (running total of increases, decreases and totals) and chart-funnel (stages with conversion rates).
import { z } from 'zod';
import {
  Canvas,
  FONT,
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
  chartBase,
  domainScale,
  exact,
  nonNeg,
  num,
  placeLabel,
  plotWidth,
  seriesColor,
  short,
  type LegendEntry,
} from './chart-common.ts';
import { frame } from './chart-xy.ts';

// ---- waterfall -------------------------------------------------------------------------------------------------------

const Step = z.strictObject({
  label: label(40),
  /** Change to the running total; omitted on a `total` step. */
  value: num.optional(),
  /** A bar from zero to the running total so far (a subtotal or the final total). */
  total: z.boolean().optional(),
});
export const WaterfallSchema = z
  .strictObject({
    ...chartBase,
    steps: list(Step, 40, 1),
    xLabel: label(60).optional(),
    yLabel: label(60).optional(),
    unit: label(8).optional(),
  })
  .superRefine((s, ctx) =>
    s.steps.forEach((st, i) => {
      if (st.total && st.value !== undefined)
        addIssue(
          ctx,
          ['steps', i, 'value'],
          'no value on a total step (it shows the running total)',
        );
      if (!st.total && st.value === undefined)
        addIssue(ctx, ['steps', i, 'value'], 'a number (the change), or set total: true');
    }),
  );
export type Waterfall = z.infer<typeof WaterfallSchema>;

export interface Bar {
  from: number;
  to: number;
  total: number;
  kind: 'increase' | 'decrease' | 'total';
}

/** The bar of every step: deltas run from the previous running total to the new one, totals from 0. */
export function waterfallBars(steps: Waterfall['steps']): Bar[] {
  let running = 0;
  return steps.map((s) => {
    if (s.total) return { from: 0, to: running, total: running, kind: 'total' };
    const from = running;
    running += s.value!;
    return { from, to: running, total: running, kind: s.value! >= 0 ? 'increase' : 'decrease' };
  });
}

export function renderWaterfall(spec: Waterfall, theme: ThemeName): DiagramSvg {
  const c = new Canvas(theme);
  const t = c.t;
  const unit = spec.unit ?? '';
  const bars = waterfallBars(spec.steps);
  const scale = domainScale([0, ...bars.flatMap((b) => [b.from, b.to])], true);
  const color = {
    increase: seriesColor(theme, 2),
    decrease: seriesColor(theme, 1),
    total: seriesColor(theme, 0),
  };
  const entries: LegendEntry[] = [
    { name: 'Increase', color: color.increase, kind: 'fill' },
    { name: 'Decrease', color: color.decrease, kind: 'fill' },
    { name: 'Total', color: color.total, kind: 'fill' },
  ];
  const f = frame(c, { ...spec, categories: spec.steps.map((s) => s.label) }, scale, entries);
  const bw = f.band * 0.7;
  bars.forEach((b, i) => {
    const st = spec.steps[i]!;
    const x = f.center(i) - bw / 2;
    const ya = f.y(b.from);
    const yb = f.y(b.to);
    const tip =
      b.kind === 'total'
        ? `${st.label}: total ${exact(b.total)}${unit}`
        : `${st.label}: ${b.kind === 'increase' ? '+' : ''}${exact(st.value!)}${unit} (total ${exact(b.total)}${unit})`;
    c.rect(
      { x, y: Math.min(ya, yb), w: bw, h: Math.abs(yb - ya) },
      {
        fill: color[b.kind],
        stroke: t.nodeStroke,
        sw: 0.75,
        id: `step:${i}`,
        group: 'bars',
        title: tip,
      },
    );
    c.drawn++;
    const text =
      b.kind === 'total'
        ? short(b.total)
        : `${b.kind === 'increase' ? '+' : ''}${short(st.value!)}`;
    if (tw(text, SMALL) <= f.band - 4)
      placeLabel(c, text, f.center(i), Math.min(ya, yb) - 16, f.band - 2, {
        anchor: 'middle',
        group: 'valuelabels',
        id: `value:${i}`,
        fill: t.text,
      });
    const next = bars[i + 1];
    if (next)
      c.line(x + bw, yb, f.center(i + 1) - bw / 2, yb, { stroke: t.mutedText, sw: 1, dash: '3 2' });
  });
  f.finish();
  c.title(spec.title, f.plot.w + f.plot.x);
  return c.finish(spec.title ?? 'Waterfall chart');
}

// ---- funnel ----------------------------------------------------------------------------------------------------------

const Stage = z.strictObject({ label: label(40), value: nonNeg });
export const FunnelSchema = z.strictObject({
  ...chartBase,
  stages: list(Stage, 12, 1),
  unit: label(8).optional(),
});
export type Funnel = z.infer<typeof FunnelSchema>;

const ratio = (v: number, of: number): string =>
  of > 0 ? `${((100 * v) / of).toFixed(1)}%` : 'n/a';

export function renderFunnel(spec: Funnel, theme: ThemeName): DiagramSvg {
  const c = new Canvas(theme);
  const t = c.t;
  const unit = spec.unit ?? '';
  const max = Math.max(...spec.stages.map((s) => s.value));
  const first = spec.stages[0]!.value;
  const labelW = Math.min(170, Math.max(...spec.stages.map((s) => tw(s.label, FONT))) + 2);
  const barsW = Math.max(160, plotWidth(spec) * 0.6);
  const rowH = 46;
  const cx = labelW + 16 + barsW / 2;
  const right = labelW + 16 + barsW + 16;
  spec.stages.forEach((s, i) => {
    const y = i * rowH;
    const prev = i > 0 ? spec.stages[i - 1]!.value : undefined;
    const w = max > 0 ? (barsW * s.value) / max : 0;
    const sub = `${ratio(s.value, first)} of first${prev === undefined ? '' : `, ${ratio(s.value, prev)} of previous`}`;
    c.rect(
      { x: cx - w / 2, y: y + 4, w, h: rowH - 10 },
      {
        fill: seriesColor(theme, i),
        stroke: t.nodeStroke,
        sw: 0.75,
        id: `stage:${i}`,
        group: 'bars',
        title: `${s.label}: ${exact(s.value)}${unit}; ${sub}`,
      },
    );
    c.drawn++;
    placeLabel(c, s.label, labelW, y + (rowH - 18) / 2, labelW, {
      anchor: 'end',
      size: FONT,
      group: 'rows',
      id: `label:${i}`,
      fill: t.text,
    });
    const valueText = `${short(s.value)}${unit}`;
    placeLabel(c, valueText, right, y + 3, Math.max(tw(valueText, FONT, true) + 2, 40), {
      anchor: 'start',
      size: FONT,
      bold: true,
      group: 'rows',
      id: `value:${i}`,
      fill: t.text,
    });
    placeLabel(c, sub, right, y + 22, tw(sub, SMALL) + 2, {
      anchor: 'start',
      group: 'rows',
      id: `sub:${i}`,
      fill: t.mutedText,
    });
  });
  const widest = Math.max(
    ...spec.stages.map((s, i) =>
      Math.max(
        tw(`${short(s.value)}${unit}`, FONT, true),
        tw(
          `${ratio(s.value, first)} of first${i ? `, ${ratio(s.value, spec.stages[i - 1]!.value)} of previous` : ''}`,
          SMALL,
        ),
      ),
    ),
  );
  c.title(spec.title, right + widest);
  return c.finish(spec.title ?? 'Funnel chart');
}

export const WATERFALL: KindDef<Waterfall> = {
  id: 'waterfall',
  schema: WaterfallSchema,
  render: renderWaterfall,
};
export const FUNNEL: KindDef<Funnel> = {
  id: 'chart-funnel',
  schema: FunnelSchema,
  render: renderFunnel,
};

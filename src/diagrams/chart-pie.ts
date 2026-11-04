// Pie and donut: slices clockwise from 12 o'clock. A table to the right lists every slice with its exact value and
// share, so nothing depends on color or on labels fitting inside the slices (percentages inside are a bonus).
import { z } from 'zod';
import {
  Canvas,
  FONT,
  SMALL,
  addIssue,
  label,
  list,
  tw,
  wrap,
  type DiagramSvg,
  type KindDef,
  type ThemeName,
} from './common.ts';
import {
  chartBase,
  exact,
  nonNeg,
  onColor,
  pct,
  plotHeight,
  plotWidth,
  polar,
  sectorBBox,
  sectorPath,
  seriesColor,
  shareTable,
  short,
  textFitsSector,
} from './chart-common.ts';

const Slice = z.strictObject({ label: label(40), value: nonNeg });
const shape = {
  ...chartBase,
  slices: list(Slice, 24, 1),
  unit: label(8).optional(),
  /** Percent: slices under this share merge into one "Other (n)" slice (only when at least two qualify). */
  otherBelow: z.number().min(0.1).max(50).optional(),
};
const total = (s: { slices: { value: number }[] }): number =>
  s.slices.reduce((a, b) => a + b.value, 0);
const positive = (s: { slices: { value: number }[] }, ctx: z.RefinementCtx): void => {
  if (!(total(s) > 0)) addIssue(ctx, ['slices'], 'at least one slice with a value above 0');
};
export const PieSchema = z.strictObject(shape).superRefine(positive);
export const DonutSchema = z
  .strictObject({ ...shape, centerLabel: label(30).optional() })
  .superRefine(positive);
export type Pie = z.infer<typeof PieSchema>;
export type Donut = z.infer<typeof DonutSchema>;

/** Gather the slices under `otherBelow` percent into one last slice; the sum and the order of the rest are kept. */
function mergeSmall(spec: Pie): Pie {
  if (spec.otherBelow === undefined) return spec;
  const sum = total(spec);
  const small = spec.slices.filter((sl) => (100 * sl.value) / sum < spec.otherBelow!);
  if (small.length < 2) return spec;
  const keep = spec.slices.filter((sl) => (100 * sl.value) / sum >= spec.otherBelow!);
  const other = { label: `Other (${small.length})`, value: small.reduce((a, b) => a + b.value, 0) };
  return { ...spec, slices: [...keep, other] };
}

function draw(
  input: Pie & { centerLabel?: string | undefined },
  theme: ThemeName,
  hole: number,
  name: string,
): DiagramSvg {
  const spec = { ...mergeSmall(input), centerLabel: input.centerLabel };
  const c = new Canvas(theme);
  const t = c.t;
  const sum = total(spec);
  const unit = spec.unit ?? '';
  const R = Math.max(80, Math.min(plotWidth(spec), plotHeight(spec)) / 2 - 8);
  const r0 = R * hole;
  const cx = R;
  const cy = R;
  let a = 0;
  spec.slices.forEach((sl, i) => {
    const span = (2 * Math.PI * sl.value) / sum;
    if (sl.value <= 0) return;
    const a0 = a;
    const a1 =
      i === spec.slices.length - 1 || a0 + span > 2 * Math.PI
        ? Math.min(2 * Math.PI, a0 + span)
        : a0 + span;
    a = a1;
    const color = seriesColor(theme, i);
    const bbox = sectorBBox(cx, cy, r0, R, a0, a1);
    c.path(sectorPath(cx, cy, r0, R, a0, a1), bbox, {
      fill: color,
      stroke: t.bg,
      sw: 1.5,
      title: `${sl.label}: ${exact(sl.value)}${unit} (${pct(sl.value, sum)})`,
    });
    c.drawn++;
    // the share inside the slice when the whole text fits inside the wedge
    const text = pct(sl.value, sum);
    const mid = (a0 + a1) / 2;
    const rm = r0 > 0 ? (r0 + R) / 2 : R * 0.65;
    const [px, py] = a1 - a0 >= 2 * Math.PI - 1e-9 ? [cx, cy - rm] : polar(cx, cy, rm, mid);
    const w = tw(text, SMALL);
    const h = SMALL * 1.3;
    const inside = textFitsSector(cx, cy, r0, R, a0, a1, px, py, w, h);
    if (inside)
      c.text(text, px, py + SMALL * 0.35, {
        anchor: 'middle',
        size: SMALL,
        fill: onColor(color),
        within: bbox,
      });
  });
  if (hole > 0) {
    const side = r0 * 1.4;
    const within = { x: cx - side / 2, y: cy - side / 2, w: side, h: side };
    const cap = wrap(spec.centerLabel ?? 'Total', SMALL, side, 1);
    const val = wrap(`${short(sum)}${unit}`, FONT, side, 1, true);
    const gap = 2;
    const top = cy - (cap.height + gap + val.height) / 2;
    c.block(cap, cx, top, { anchor: 'middle', within, fill: t.mutedText });
    c.block(val, cx, top + cap.height + gap, { anchor: 'middle', within, fill: t.text });
  }
  const xp = shareTable(
    c,
    spec.slices.map((sl, i) => ({
      label: sl.label,
      value: sl.value,
      color: seriesColor(theme, i),
    })),
    2 * R + 32,
    R,
    unit,
    sum,
  );
  c.title(spec.title, xp);
  return c.finish(spec.title ?? name);
}

export const renderPie = (spec: Pie, theme: ThemeName): DiagramSvg =>
  draw(spec, theme, 0, 'Pie chart');
export const renderDonut = (spec: Donut, theme: ThemeName): DiagramSvg =>
  draw(spec, theme, 0.55, 'Donut chart');

export const PIE: KindDef<Pie> = { id: 'pie', schema: PieSchema, render: renderPie };
export const DONUT: KindDef<Donut> = { id: 'donut', schema: DonutSchema, render: renderDonut };

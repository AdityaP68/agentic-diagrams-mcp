// Comparison matrix: criteria down the side, options across the top, one wrapped text cell per pair.
import { z } from 'zod';
import {
  Canvas,
  FONT,
  addIssue,
  label,
  list,
  slotFill,
  textOpt,
  tw,
  wrap,
  type DiagramSvg,
  type KindDef,
  type ThemeName,
  type Wrapped,
} from './common.ts';

const Row = z.strictObject({ label: label(80), cells: list(textOpt(160), 12) });
export const MatrixSchema = z
  .strictObject({
    title: label(120).optional(),
    /** Heading of the criteria column. */
    corner: label(60).optional(),
    columns: list(label(60), 12, 1),
    rows: list(Row, 60, 1),
  })
  .superRefine((m, ctx) => {
    m.rows.forEach((r, i) => {
      if (r.cells.length !== m.columns.length)
        addIssue(
          ctx,
          ['rows', i, 'cells'],
          `must have one cell per column (${m.columns.length}), got ${r.cells.length}`,
        );
    });
  });
export type Matrix = z.infer<typeof MatrixSchema>;

const PADX = 10;
const PADY = 7;

export function renderMatrix(spec: Matrix, theme: ThemeName): DiagramSvg {
  const c = new Canvas(theme);
  const t = c.t;
  const colW = spec.columns.map((h, j) => {
    const natural = Math.max(
      tw(h, FONT, true),
      ...spec.rows.map((r) => tw(r.cells[j] ?? '', FONT)),
    );
    return Math.min(220, Math.max(90, Math.ceil(natural) + 2 * PADX));
  });
  const w0 = Math.min(
    220,
    Math.max(
      100,
      Math.ceil(
        Math.max(
          ...spec.rows.map((r) => tw(r.label, FONT, true)),
          tw(spec.corner ?? '', FONT, true),
        ),
      ) +
        2 * PADX,
    ),
  );
  const heads = spec.columns.map((h, j) => wrap(h, FONT, colW[j]! - 2 * PADX, 2, true));
  const corner = spec.corner ? wrap(spec.corner, FONT, w0 - 2 * PADX, 2, true) : undefined;
  const headH = Math.max(corner?.height ?? 0, ...heads.map((h) => h.height)) + 2 * PADY;
  const rowLabels = spec.rows.map((r) => wrap(r.label, FONT, w0 - 2 * PADX, 4, true));
  const cells = spec.rows.map((r) => r.cells.map((s, j) => wrap(s, FONT, colW[j]! - 2 * PADX, 4)));
  const rowH = spec.rows.map(
    (_, i) =>
      Math.max(rowLabels[i]!.height, ...cells[i]!.map((w) => (w.full ? w.height : 0))) + 2 * PADY,
  );

  const cell = (
    id: string,
    x: number,
    y: number,
    w: number,
    h: number,
    fill: string,
    content?: Wrapped,
  ) => {
    const box = { x, y, w, h };
    c.rect(box, { fill, stroke: t.nodeStroke, sw: 0.75, id, group: 'cells' });
    if (content?.full) c.block(content, x + PADX, y + (h - content.height) / 2, { within: box });
  };
  let x = 0;
  cell('corner', 0, 0, w0, headH, slotFill(t, 0), corner);
  x = w0;
  spec.columns.forEach((_, j) => {
    cell(`col:${j}`, x, 0, colW[j]!, headH, slotFill(t, 0), heads[j]);
    x += colW[j]!;
  });
  let y = headH;
  spec.rows.forEach((_, i) => {
    const zebra = i % 2 === 1 ? t.clusterFill : t.bg;
    cell(`row:${i}`, 0, y, w0, rowH[i]!, t.clusterFill, rowLabels[i]);
    let cx = w0;
    spec.columns.forEach((__, j) => {
      cell(`${i}:${j}`, cx, y, colW[j]!, rowH[i]!, zebra, cells[i]![j]);
      cx += colW[j]!;
    });
    y += rowH[i]!;
  });
  c.drawn = spec.rows.length * spec.columns.length;
  c.title(spec.title, x);
  return c.finish(spec.title ?? 'Comparison matrix');
}

export const MATRIX: KindDef<Matrix> = {
  id: 'comparison-matrix',
  schema: MatrixSchema,
  render: renderMatrix,
};

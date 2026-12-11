// Comparison matrix: criteria down the side, options across the top, one wrapped text cell per pair. Optional value
// codes, row and column groups, a takeaway and a row-pair panel switch to the rich drawing (matrix-layout.ts).
// Contract of the rich fields: docs/knowledge/spec/matrix-styling.md.
import { z } from 'zod';
import { NAMED_COLOURS } from './canvas.ts';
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
import { MATRIX_SYMBOLS } from './matrix-cells.ts';
import { paintMatrix } from './matrix-layout.ts';
import { PanelsSchema } from './panels.ts';

const Row = z.strictObject({
  label: label(80),
  cells: list(textOpt(160), 12),
  group: label(60).optional(),
});
/** A value code: at most 6 code points and no whitespace, so a cell's first word names at most one value. */
const Key = label(12)
  .refine((s) => [...s].length <= 6, 'must be at most 6 characters')
  .refine((s) => !/\s/.test(s), 'must not contain whitespace');
const Value = z.strictObject({
  key: Key,
  label: label(60),
  color: z.enum(NAMED_COLOURS),
  symbol: z.enum(MATRIX_SYMBOLS).optional(),
});
const ColumnGroup = z.strictObject({ label: label(60), columns: list(label(60), 12, 1) });
const Pair = z.strictObject({ rows: z.array(label(80)).length(2), value: Key });
const Pairs = z.strictObject({ title: label(60).optional(), list: list(Pair, 200, 1) });

/** Where each name sits; null when it occurs more than once (such a name cannot be referred to). */
function positions(names: readonly string[]): Map<string, number | null> {
  const at = new Map<string, number | null>();
  names.forEach((name, i) => at.set(name, at.has(name) ? null : i));
  return at;
}

interface References {
  columns: string[];
  rows: { label: string }[];
  values?: { key: string }[] | undefined;
  columnGroups?: { columns: string[] }[] | undefined;
  pairs?: { list: { rows: string[]; value: string }[] } | undefined;
}

/** The cross-reference rules of the optional fields. Messages are fixed: no text of the spec is repeated. */
function checkReferences(m: References, ctx: z.RefinementCtx): void {
  const keys = new Set<string>();
  m.values?.forEach((v, j) => {
    if (keys.has(v.key)) addIssue(ctx, ['values', j, 'key'], 'duplicate value key');
    keys.add(v.key);
  });
  if (m.columnGroups) {
    const columns = positions(m.columns);
    const taken = new Set<number>();
    m.columnGroups.forEach((g, i) => {
      const found: number[] = [];
      g.columns.forEach((name, k) => {
        const path = ['columnGroups', i, 'columns', k];
        const j = columns.get(name);
        if (j === undefined) addIssue(ctx, path, 'no column has this name');
        else if (j === null) addIssue(ctx, path, 'two columns have this name');
        else if (taken.has(j)) addIssue(ctx, path, 'this column is already in a group');
        else {
          taken.add(j);
          found.push(j);
        }
      });
      if (found.length === g.columns.length && found.some((j, k) => j !== found[0]! + k))
        addIssue(
          ctx,
          ['columnGroups', i, 'columns'],
          'the columns of a group must be adjacent and listed in the order of columns',
        );
    });
  }
  if (m.pairs) {
    const rows = positions(m.rows.map((r) => r.label));
    m.pairs.list.forEach((p, k) => {
      p.rows.forEach((name, i) => {
        const at = rows.get(name);
        if (at === undefined || at === null)
          addIssue(
            ctx,
            ['pairs', 'list', k, 'rows', i],
            at === null ? 'two rows have this label' : 'no row has this label',
          );
      });
      if (p.rows.length === 2 && p.rows[0] === p.rows[1])
        addIssue(ctx, ['pairs', 'list', k, 'rows'], 'a pair names two different rows');
      if (!keys.has(p.value))
        addIssue(ctx, ['pairs', 'list', k, 'value'], 'must be the key of one of the values');
    });
  }
}

export const MatrixSchema = z
  .strictObject({
    title: label(120).optional(),
    /** Heading of the criteria column. */
    corner: label(60).optional(),
    takeaway: label(200).optional(),
    columns: list(label(60), 12, 1),
    rows: list(Row, 60, 1),
    values: list(Value, 16, 1).optional(),
    columnGroups: list(ColumnGroup, 12, 1).optional(),
    pairs: Pairs.optional(),
    panels: PanelsSchema.optional(),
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
    checkReferences(m, ctx);
  });
export type Matrix = z.infer<typeof MatrixSchema>;

/** Rich mode: any of the optional drawing fields. Without them the drawing is what it has always been. */
export const isRichMatrix = (m: Matrix): boolean =>
  m.takeaway !== undefined ||
  m.values !== undefined ||
  m.columnGroups !== undefined ||
  m.pairs !== undefined ||
  m.rows.some((r) => r.group !== undefined);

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
  render: (spec, theme) =>
    isRichMatrix(spec) ? paintMatrix(spec, theme).diagram : renderMatrix(spec, theme),
};

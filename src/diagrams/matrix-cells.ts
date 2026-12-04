// What the cells and pair entries of a comparison matrix mean, shared by the rich drawing and the live checks so the two
// cannot disagree (docs/knowledge/spec/matrix-styling.md sections 1 and 2). Lookups use Map: a key or label named like a
// prototype member behaves like any other. Pure and worker-safe.
import type { Matrix } from './comparison-matrix.ts';

export const MATRIX_SYMBOLS = [
  'check',
  'cross',
  'dash',
  'dot',
  'ring',
  'half',
  'warn',
  'star',
] as const;
export type MatrixSymbol = (typeof MATRIX_SYMBOLS)[number];

/** The cell's text up to the first U+0020, or all of it. */
export function firstToken(cell: string): string {
  const end = cell.indexOf(' ');
  return end < 0 ? cell : cell.slice(0, end);
}

/** Value key to its index in `values`. A cell takes the value whose key is its first token. */
export const valueKeys = (spec: Matrix): Map<string, number> =>
  new Map((spec.values ?? []).map((v, j) => [v.key, j]));

/** The panel position `row:column` (row below column) of two different row indexes, given in either order. */
export const pairPosition = (a: number, b: number): string => (a > b ? `${a}:${b}` : `${b}:${a}`);

/** The panel position of every pair entry, in entry order. The schema made sure each name is exactly one row. */
export function pairPositions(spec: Matrix): string[] {
  const rows = new Map(spec.rows.map((r, i) => [r.label, i]));
  return (spec.pairs?.list ?? []).map((p) =>
    pairPosition(rows.get(p.rows[0]!)!, rows.get(p.rows[1]!)!),
  );
}

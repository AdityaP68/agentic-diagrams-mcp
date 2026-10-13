// Corrections of the slips agents actually make when writing a spec by hand, found in the trial runs. Each is
// narrow and only applied when the strict spec would reject the input anyway; everything else stays strict and the
// error names the path. Used before the spec is validated; the corrections are reported to the request record.
//
// comparison-matrix: a row written with `values` (often numbers) instead of `cells` (text).

export interface Normalized {
  spec: unknown;
  /** Fixed codes of the corrections made (empty: the input is returned as it is). */
  fixups: string[];
}

const isPlain = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function matrix(spec: unknown): Normalized {
  if (!isPlain(spec) || !Array.isArray(spec.rows)) return { spec, fixups: [] };
  const fixups = new Set<string>();
  const rows = spec.rows.map((row: unknown) => {
    if (!isPlain(row)) return row;
    let out = row;
    if (!Object.hasOwn(out, 'cells') && Array.isArray(out.values)) {
      // fromEntries defines own data properties: a hostile `__proto__` key stays a plain key
      out = Object.fromEntries(
        Object.entries(out).map(([k, v]) => [k === 'values' ? 'cells' : k, v]),
      );
      fixups.add('matrix-values-as-cells');
    }
    if (
      Array.isArray(out.cells) &&
      out.cells.some((c) => typeof c === 'number' && Number.isFinite(c))
    ) {
      out = {
        ...out,
        cells: out.cells.map((c: unknown) =>
          typeof c === 'number' && Number.isFinite(c) ? String(c) : c,
        ),
      };
      fixups.add('matrix-number-cells');
    }
    return out;
  });
  return fixups.size
    ? { spec: { ...spec, rows }, fixups: [...fixups].sort() }
    : { spec, fixups: [] };
}

export function normalizeSpec(kind: string, spec: unknown): Normalized {
  return kind === 'comparison-matrix' ? matrix(spec) : { spec, fixups: [] };
}

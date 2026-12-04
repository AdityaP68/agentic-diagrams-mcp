// Live checks of the comparison-matrix kind (docs/knowledge/spec/matrix-styling.md section 4), run by the shared engine.
// One pass over cells, values, rows and pair entries collects every finding's path; the rules only report them. A finding
// holds a fixed code, severity and hint and paths built from field names and numeric indexes: no value of the spec
// reaches it.
import { runChecks, summarize, type Finding, type Rule, type Summary } from '../checks/engine.ts';
import { firstToken, pairPositions, valueKeys } from './matrix-cells.ts';
import type { Matrix } from './comparison-matrix.ts';

/** The time slice the checks may use out of the call's remaining budget. */
const CHECK_SLICE_MS = 250;

interface Hit {
  path: string;
  /** The earlier item this one repeats. */
  first?: string;
}

interface Facts {
  [key: string]: unknown;
  unused: Hit[];
  alike: Hit[];
  split: Hit[];
  duplicate: Hit[];
  near: Hit[];
  uncoded: Hit[];
}

const asciiLower = (s: string): string => s.replace(/[A-Z]/g, (c) => c.toLowerCase());
const TRAILING: ReadonlySet<string> = new Set([':', ',', ';', '.', ')']);

/** Near-code and uncoded cells; returns the indexes of the values that some cell takes. */
function cellFacts(spec: Matrix, facts: Facts): Set<number> {
  const used = new Set<number>();
  if (!spec.values) return used;
  const keys = valueKeys(spec);
  const folded = new Set(spec.values.map((v) => asciiLower(v.key)));
  spec.rows.forEach((row, i) =>
    row.cells.forEach((cell, j) => {
      const token = firstToken(cell);
      const value = keys.get(token);
      if (value !== undefined) {
        used.add(value);
        return;
      }
      const path = `rows[${i}].cells[${j}]`;
      const bare = TRAILING.has(token.slice(-1)) ? token.slice(0, -1) : token;
      // the unstripped token too: a key may itself end in one of those characters
      if (folded.has(asciiLower(token)) || folded.has(asciiLower(bare))) facts.near.push({ path });
      else if (cell !== '' && facts.uncoded.length === 0) facts.uncoded.push({ path });
    }),
  );
  return used;
}

function valueFacts(spec: Matrix, used: Set<number>, facts: Facts): void {
  const keys = valueKeys(spec);
  for (const p of spec.pairs?.list ?? []) used.add(keys.get(p.value)!);
  const looks = new Map<string, number>();
  spec.values?.forEach((v, j) => {
    const path = `values[${j}]`;
    if (!used.has(j)) facts.unused.push({ path });
    const look = `${v.color} ${v.symbol ?? ''}`;
    const first = looks.get(look);
    if (first === undefined) looks.set(look, j);
    else facts.alike.push({ path, first: `values[${first}]` });
  });
}

/** A run is a maximal stretch of rows with one group; a later run of a group already seen is a split. */
function groupFacts(spec: Matrix, facts: Facts): void {
  const seen = new Set<string>();
  let previous: string | undefined;
  spec.rows.forEach((row, i) => {
    if (row.group !== undefined && row.group !== previous) {
      if (seen.has(row.group)) facts.split.push({ path: `rows[${i}].group` });
      seen.add(row.group);
    }
    previous = row.group;
  });
}

function pairFacts(spec: Matrix, facts: Facts): void {
  const seen = new Map<string, number>();
  pairPositions(spec).forEach((at, k) => {
    const first = seen.get(at);
    if (first === undefined) seen.set(at, k);
    else facts.duplicate.push({ path: `pairs.list[${k}]`, first: `pairs.list[${first}]` });
  });
}

function prepare(spec: Matrix): Facts {
  const facts: Facts = {
    unused: [],
    alike: [],
    split: [],
    duplicate: [],
    near: [],
    uncoded: [],
  };
  valueFacts(spec, cellFacts(spec, facts), facts);
  groupFacts(spec, facts);
  pairFacts(spec, facts);
  return facts;
}

/** A rule that reports one list of hits. */
const listed = (
  code: string,
  severity: Finding['severity'],
  hint: string,
  hits: (f: Facts) => Hit[],
): Rule<Facts> => ({
  code,
  severity,
  hint,
  run(input, emit, expired) {
    for (const h of hits(input)) {
      if (expired()) return;
      emit(h.path, h.first === undefined ? undefined : [h.first]);
    }
  },
});

const RULES: readonly Rule<Facts>[] = [
  listed(
    'matrix-value-unused',
    'info',
    'No cell or pair uses this value; remove it or use its code.',
    (f) => f.unused,
  ),
  listed(
    'matrix-values-alike',
    'warn',
    'This value looks like another one; give it a different colour or symbol.',
    (f) => f.alike,
  ),
  listed(
    'matrix-group-split',
    'warn',
    'Rows of this group are not together; move them next to each other.',
    (f) => f.split,
  ),
  listed(
    'matrix-pair-duplicate',
    'warn',
    'This pair is already listed; the first entry is drawn.',
    (f) => f.duplicate,
  ),
  listed(
    'matrix-cell-near-code',
    'warn',
    'This cell starts like a value code but does not match it; write the exact code, then a space.',
    (f) => f.near,
  ),
  listed(
    'matrix-cell-uncoded',
    'info',
    'Some cells match no value and are drawn plain; start them with a code or leave them blank.',
    (f) => f.uncoded,
  ),
];

/** Every finding in emission order. Default deadline: the check slice from now. */
export function matrixChecks(
  spec: Matrix,
  opts: { deadline?: number; now?: () => number } = {},
): Finding[] {
  const now = opts.now ?? Date.now;
  const deadline = opts.deadline ?? now() + CHECK_SLICE_MS;
  // cells, values, rows, pair entries, plus one
  const cap =
    spec.rows.length * spec.columns.length +
    (spec.values?.length ?? 0) +
    spec.rows.length +
    (spec.pairs?.list.length ?? 0) +
    1;
  return runChecks(RULES, prepare(spec), { deadline, now, cap });
}

/** Counts, the first `limit` items and the total, within `min(250 ms, remainingMs)`. */
export function matrixSummary(spec: Matrix, limit: number, remainingMs: number): Summary {
  const deadline = Date.now() + Math.max(0, Math.min(CHECK_SLICE_MS, remainingMs));
  return summarize(matrixChecks(spec, { deadline }), limit);
}

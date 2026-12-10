/* eslint-disable @typescript-eslint/no-explicit-any */
// Shared fixtures and helpers for the matrix-styling tests (contract: docs/knowledge/spec/matrix-styling.md).
// Everything here is written from the spec text: STYLED and the per-code negatives are the spec's own (section 5), the
// expected findings come from an independent oracle that reads sections 1, 2 and 4, and the layout checker reads only
// the numbers of the seam (section 6).
import { CANVAS_COLOURS } from '../../src/diagrams/canvas.ts';
import { validateCustomDiagram } from '../../src/diagrams/index.ts';
import { callTool, errorOf, startServer, type Server } from './draw.ts';
import {
  clone,
  compareItems,
  cp,
  readRendered,
  reordered,
  type Finding,
  type Rendered,
} from './lifecycle.ts';

export { CANVAS_COLOURS, clone, compareItems, cp, errorOf, reordered, type Finding, type Rendered };

export const KIND = 'comparison-matrix';
export const THEMES = ['light', 'dark'] as const;
export type Theme = (typeof THEMES)[number];
export const COLOURS = [
  'blue',
  'yellow',
  'green',
  'red',
  'orange',
  'purple',
  'teal',
  'grey',
] as const;
export const SYMBOLS = ['check', 'cross', 'dash', 'dot', 'ring', 'half', 'warn', 'star'] as const;

/** A deep copy of `s` changed by `fn` (which edits the copy in place). */
export const edit = (s: any, fn: (c: any) => void): any => {
  const c = clone(s);
  fn(c);
  return c;
};

// ---------- the seam modules (paths in variables so the typecheck holds while they do not exist) -----------------

const LAYOUT = '../../src/diagrams/matrix-layout.ts';
const CHECKS = '../../src/diagrams/matrix-checks.ts';

export async function loadLayout(): Promise<(spec: any, theme: string) => any> {
  const m = (await import(/* @vite-ignore */ LAYOUT)) as any;
  if (typeof m.layoutMatrix !== 'function') throw new Error('layoutMatrix is not exported');
  return m.layoutMatrix;
}
export async function loadChecks(): Promise<(spec: any, opts?: any) => any[]> {
  const m = (await import(/* @vite-ignore */ CHECKS)) as any;
  if (typeof m.matrixChecks !== 'function') throw new Error('matrixChecks is not exported');
  return m.matrixChecks;
}
export async function loadSummary(): Promise<
  (spec: any, limit: number, remainingMs: number) => any
> {
  const m = (await import(/* @vite-ignore */ CHECKS)) as any;
  if (typeof m.matrixSummary !== 'function') throw new Error('matrixSummary is not exported');
  return m.matrixSummary;
}

/** The parsed (fixed-up) spec; throws with the issues when the spec is refused. */
export function parsed(spec: unknown): any {
  const v = validateCustomDiagram(KIND, spec);
  if (!v.valid) throw new Error(`refused: ${JSON.stringify(v.issues).slice(0, 400)}`);
  return v.spec;
}

// ---------- the fixed tables of spec section 4 -------------------------------------------------------------------

export const HINTS: Record<string, string> = {
  'matrix-value-unused': 'No cell or pair uses this value; remove it or use its code.',
  'matrix-values-alike': 'This value looks like another one; give it a different colour or symbol.',
  'matrix-group-split': 'Rows of this group are not together; move them next to each other.',
  'matrix-pair-duplicate': 'This pair is already listed; the first entry is drawn.',
  'matrix-cell-near-code':
    'This cell starts like a value code but does not match it; write the exact code, then a space.',
  'matrix-cell-uncoded':
    'Some cells match no value and are drawn plain; start them with a code or leave them blank.',
  'checks-incomplete': 'Checks stopped at the time limit; the picture is complete.',
};
export const SEVERITY: Record<string, 'error' | 'warn' | 'info'> = {
  'matrix-value-unused': 'info',
  'matrix-values-alike': 'warn',
  'matrix-group-split': 'warn',
  'matrix-pair-duplicate': 'warn',
  'matrix-cell-near-code': 'warn',
  'matrix-cell-uncoded': 'info',
  'checks-incomplete': 'info',
};
export const LIVE_CODES = Object.keys(HINTS).filter((c) => c !== 'checks-incomplete');
export const PATH_SHAPE =
  /^(?:\(root\)|values\[\d+\]|rows\[\d+\]\.group|rows\[\d+\]\.cells\[\d+\]|pairs\.list\[\d+\])$/;
export const NO_FINDINGS = { counts: { error: 0, warn: 0, info: 0 }, items: [], total: 0 };

export const plain = (items: any[]): Finding[] =>
  items.map((i) => ({
    code: i.code,
    severity: i.severity,
    path: i.path,
    ...(i.related ? { related: i.related } : {}),
  }));
export const sortedFindings = (f: Finding[]): Finding[] => [...f].sort(compareItems);
export const finding = (code: string, path: string, related?: string[]): Finding => ({
  code,
  severity: SEVERITY[code]!,
  path,
  ...(related ? { related } : {}),
});

/** The format promises of the engine on a checks object (empty = kept). */
export function wellFormedChecks(checks: any, limit: number): string[] {
  const problems: string[] = [];
  const keys = Object.keys(checks).sort();
  if (JSON.stringify(keys) !== JSON.stringify(['counts', 'items', 'total']))
    problems.push(`keys ${keys}`);
  const c = checks.counts;
  if (checks.total !== c.error + c.warn + c.info) problems.push('total is not the sum of counts');
  if (checks.items.length > limit) problems.push(`more than ${limit} items`);
  if (checks.items.length > checks.total) problems.push('more items than total');
  for (const it of checks.items) {
    const k = Object.keys(it).sort().join(',');
    if (!['code,hint,path,severity', 'code,hint,path,related,severity'].includes(k))
      problems.push(`item keys ${k}`);
    if (!(it.code in HINTS)) problems.push(`unknown code ${it.code}`);
    if (it.hint !== HINTS[it.code]) problems.push(`hint of ${it.code}`);
    if (it.severity !== SEVERITY[it.code]) problems.push(`severity of ${it.code}`);
    if (!PATH_SHAPE.test(it.path)) problems.push(`path ${it.path}`);
    for (const r of it.related ?? []) if (!PATH_SHAPE.test(r)) problems.push(`related ${r}`);
  }
  for (let i = 1; i < checks.items.length; i++)
    if (compareItems(checks.items[i - 1], checks.items[i]) > 0) problems.push(`order at ${i}`);
  return problems;
}

// ---------- fixtures ---------------------------------------------------------------------------------------------

/** STYLED of spec section 5: valid, zero findings, every new field. */
export const styled = (): any => ({
  title: 'Access map',
  takeaway: 'Makers never approve their own work',
  corner: 'Role',
  columns: ['Ledger', 'Payments', 'Deploy', 'Keys'],
  columnGroups: [
    { label: 'Money', columns: ['Ledger', 'Payments'] },
    { label: 'Platform', columns: ['Deploy', 'Keys'] },
  ],
  values: [
    { key: 'V', label: 'view', color: 'blue' },
    { key: 'M', label: 'make or change', color: 'yellow' },
    { key: 'C', label: 'check or approve', color: 'green', symbol: 'check' },
    { key: 'X', label: 'forbidden', color: 'red', symbol: 'cross' },
    { key: 'S', label: 'only with safeguards', color: 'purple' },
  ],
  rows: [
    { label: 'Finance analyst', group: 'Finance', cells: ['M D1', 'V', '', ''] },
    { label: 'Finance controller', group: 'Finance', cells: ['C D1', 'C', '', ''] },
    { label: 'Developer', group: 'Engineering', cells: ['X', 'X', 'M D3', ''] },
    { label: 'Key custodian', group: 'Engineering', cells: ['', '', 'V', 'M'] },
  ],
  pairs: {
    title: 'One person may hold both?',
    list: [
      { rows: ['Finance controller', 'Finance analyst'], value: 'X' },
      { rows: ['Key custodian', 'Developer'], value: 'S' },
    ],
  },
});

/** The per-code negatives of spec section 5: [code, path, related, change to STYLED]. */
export const NEGATIVES: [string, string, string[] | undefined, (s: any) => void][] = [
  [
    'matrix-value-unused',
    'values[5]',
    undefined,
    (s) => s.values.push({ key: 'J', label: 'just in time', color: 'orange' }),
  ],
  [
    'matrix-values-alike',
    'values[5]',
    ['values[0]'],
    (s) => {
      s.values.push({ key: 'Y', label: 'view all', color: 'blue' });
      s.rows[3].cells[3] = 'Y';
    },
  ],
  ['matrix-group-split', 'rows[3].group', undefined, (s) => s.rows.push(...s.rows.splice(1, 1))],
  [
    'matrix-pair-duplicate',
    'pairs.list[2]',
    ['pairs.list[0]'],
    (s) => s.pairs.list.push({ rows: ['Finance analyst', 'Finance controller'], value: 'X' }),
  ],
  [
    'matrix-cell-near-code',
    'rows[0].cells[2]',
    undefined,
    (s) => (s.rows[0].cells[2] = 'm: change'),
  ],
  [
    'matrix-cell-uncoded',
    'rows[0].cells[2]',
    undefined,
    (s) => {
      s.rows[0].cells[2] = 'see note';
      s.rows[0].cells[3] = 'later';
    },
  ],
];

/** A small matrix: `cells` is one array per row; rows are labelled r0, r1, ... */
export const mx = (cells: string[][], extra: Record<string, unknown> = {}): any => ({
  columns: cells[0]!.map((_, i) => `c${i}`),
  rows: cells.map((c, i) => ({ label: `r${i}`, cells: c })),
  ...extra,
});
export const val = (key: string, extra: Record<string, unknown> = {}): any => ({
  key,
  label: `value ${key}`,
  color: 'blue',
  ...extra,
});

const long = (prefix: string, n: number): string => (prefix + ' w'.repeat(n)).slice(0, n);
/** The caps of spec section 6: 60 x 12, 16 distinct values, 12 column groups, 200 pairs, 160-character cells. */
export const largest = (): any => {
  const keys = Array.from({ length: 16 }, (_, i) => `WWWW${String(i).padStart(2, '0')}`);
  const columns = Array.from({ length: 12 }, (_, i) => long(`col ${i}`, 60));
  const label = (i: number) => long(`role ${i}`, 80);
  const pairs: any[] = [];
  for (let i = 1; i < 60 && pairs.length < 200; i++)
    for (let k = 0; k < i && pairs.length < 200; k++)
      pairs.push({ rows: [label(i), label(k)], value: keys[pairs.length % 16] });
  return {
    title: long('title', 120),
    takeaway: long('takeaway', 200),
    corner: long('corner', 60),
    columns,
    columnGroups: columns.map((c, i) => ({ label: long(`group ${i}`, 60), columns: [c] })),
    values: keys.map((key, i) => ({
      key,
      label: long(`value ${i}`, 60),
      color: COLOURS[i % 8],
      symbol: SYMBOLS[i % 8 === i ? i % 8 : (i + 1) % 8],
    })),
    rows: Array.from({ length: 60 }, (_, i) => ({
      label: label(i),
      group: long(`band ${i}`, 60),
      cells: columns.map((_, j) => long(`${keys[(i * 12 + j) % 16]} cell`, 160)),
    })),
    pairs: { title: long('pairs', 60), list: pairs },
  };
};

// ---------- the independent oracle (reads sections 1, 2 and 4, not the implementation) ---------------------------

const NUL = String.fromCodePoint(0);
const asciiLower = (s: string) => s.replace(/[A-Z]/g, (c) => c.toLowerCase());
export const firstToken = (cell: string): string => cell.split(' ')[0]!;
/** The index of the value a cell takes, or null (spec section 1, "Cell value"). */
export function valueOf(spec: any, cell: string): number | null {
  const i = (spec.values ?? []).findIndex((v: any) => v.key === firstToken(cell));
  return i < 0 ? null : i;
}
/** [firstRow] of every maximal run of rows with the same group (rule D5). */
export function runs(spec: any): { first: number; group: string }[] {
  const out: { first: number; group: string }[] = [];
  let prev: string | undefined;
  spec.rows.forEach((r: any, i: number) => {
    if (r.group !== undefined && r.group !== prev) out.push({ first: i, group: r.group });
    prev = r.group;
  });
  return out;
}
const pairKey = (rows: string[]) => [...rows].sort().join(NUL);

export function oracle(spec: any): Finding[] {
  const out: Finding[] = [];
  const add = (code: string, path: string, related?: string[]) =>
    out.push(finding(code, path, related));
  const values: any[] = spec.values ?? [];
  const list: any[] = spec.pairs?.list ?? [];
  const used = new Set<number>();
  let uncodedSaid = false;
  spec.rows.forEach((row: any, i: number) =>
    row.cells.forEach((cell: string, j: number) => {
      if (!values.length) return;
      const v = valueOf(spec, cell);
      if (v !== null) return void used.add(v);
      const near = firstToken(cell).replace(/[:,;.)]$/, '');
      const path = `rows[${i}].cells[${j}]`;
      if (values.some((x) => asciiLower(x.key) === asciiLower(near)))
        add('matrix-cell-near-code', path);
      else if (cell !== '' && !uncodedSaid) {
        uncodedSaid = true;
        add('matrix-cell-uncoded', path);
      }
    }),
  );
  values.forEach((v, j) => {
    if (!used.has(j) && !list.some((p) => p.value === v.key))
      add('matrix-value-unused', `values[${j}]`);
    const i = values.findIndex((x) => x.color === v.color && x.symbol === v.symbol);
    if (i < j) add('matrix-values-alike', `values[${j}]`, [`values[${i}]`]);
  });
  const seen = new Set<string>();
  for (const run of runs(spec)) {
    if (seen.has(run.group)) add('matrix-group-split', `rows[${run.first}].group`);
    seen.add(run.group);
  }
  list.forEach((p, k) => {
    const h = list.findIndex((q) => pairKey(q.rows) === pairKey(p.rows));
    if (h < k) add('matrix-pair-duplicate', `pairs.list[${k}]`, [`pairs.list[${h}]`]);
  });
  return out;
}

/** Distinct row pairs the panel draws. */
export const distinctPairs = (spec: any): number =>
  new Set((spec.pairs?.list ?? []).map((p: any) => pairKey(p.rows))).size;

// ---------- the layout rules of section 2 (reads only the numbers of the seam) -----------------------------------

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
const EPS = 0.01;
const near = (a: number, b: number, tol = 0.5) => Math.abs(a - b) <= tol;
export const meet = (a: Box, b: Box): boolean =>
  Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > EPS &&
  Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > EPS;

/** Violations of D2 and D4-D7 (empty = the layout keeps the rules). `spec` is the parsed spec. */
export function layoutProblems(spec: any, l: any, theme: Theme): string[] {
  const bad: string[] = [];
  const say = (s: string) => bad.push(s);
  const n = spec.rows.length;
  const m = spec.columns.length;
  const values: any[] = spec.values ?? [];
  const page = { x: 0, y: 0, w: l.width, h: l.height };
  const inPage = (what: string, r: Box) => {
    if (![r.x, r.y, r.w, r.h].every(Number.isFinite)) return say(`${what} is not finite`);
    if (!(r.w > 0 && r.h > 0)) say(`${what} is empty`);
    if (r.x < -EPS || r.y < -EPS || r.x + r.w > page.w + EPS || r.y + r.h > page.h + EPS)
      say(`${what} outside the picture`);
  };

  // grid cells (D3, D7)
  if (l.cells.length !== n * m) say(`${l.cells.length} grid cells, wanted ${n * m}`);
  const at = new Map<string, any>(l.cells.map((c: any) => [`${c.row},${c.column}`, c]));
  const cell = (i: number, j: number) => at.get(`${i},${j}`);
  for (let i = 0; i < n; i++)
    for (let j = 0; j < m; j++) {
      const c = cell(i, j);
      if (!c) {
        say(`cell ${i},${j} missing`);
        continue;
      }
      inPage(`cell ${i},${j}`, c);
      const v = valueOf(spec, spec.rows[i].cells[j]);
      if (c.value !== v) say(`cell ${i},${j} value ${c.value}, wanted ${v}`);
      const want = v === null ? undefined : CANVAS_COLOURS[values[v].color as 'blue'][theme].fill;
      if (want !== undefined && c.fill !== want) say(`cell ${i},${j} fill ${c.fill}`);
      const top = cell(0, j);
      const first = cell(i, 0);
      if (top && !(near(c.x, top.x, EPS) && near(c.w, top.w, EPS))) say(`column ${j} not straight`);
      if (first && !(near(c.y, first.y, EPS) && near(c.h, first.h, EPS))) say(`row ${i} not level`);
    }
  if (bad.length) return bad;
  const columnLeft = (j: number): number => cell(0, j).x;
  const columnRight = (j: number): number => cell(0, j).x + cell(0, j).w;
  const gridRight = columnRight(m - 1);
  const gridTop = cell(0, 0).y;
  for (let j = 1; j < m; j++)
    if (columnLeft(j) < columnRight(j - 1) - EPS) say(`column ${j} not right of ${j - 1}`);
  for (let i = 1; i < n; i++)
    if (cell(i, 0).y < cell(i - 1, 0).y + cell(i - 1, 0).h - EPS) say(`row ${i} not below`);

  // column groups (D4)
  const groups: any[] = spec.columnGroups ?? [];
  if (l.columnGroups.length !== groups.length) say('column group rect count');
  const indexes = l.columnGroups.map((g: any) => g.index).sort((a: number, b: number) => a - b);
  if (JSON.stringify(indexes) !== JSON.stringify(groups.map((_, i) => i)))
    say(`column group indexes ${indexes}`);
  for (const g of l.columnGroups) {
    const members: number[] = (groups[g.index]?.columns ?? []).map((c: string) =>
      spec.columns.indexOf(c),
    );
    if (!members.length) continue;
    inPage(`column group ${g.index}`, g);
    const first = members[0]!;
    const last = members[members.length - 1]!;
    const sum = members.reduce((a, j) => a + cell(0, j).w, 0);
    if (!near(g.x, columnLeft(first))) say(`group ${g.index} x`);
    if (!near(g.w, sum, 1)) say(`group ${g.index} width ${g.w}, columns ${sum}`);
    if (!near(g.x + g.w, columnRight(last), 1)) say(`group ${g.index} right edge`);
    if (g.y + g.h > gridTop + EPS) say(`group ${g.index} not above the cells`);
    if (!near(g.y, l.columnGroups[0].y, EPS)) say('column groups are not one row');
  }

  // row group bands (D5)
  const want = runs(spec).map((r) => r.first);
  const got = l.bands.map((b: any) => b.firstRow).sort((a: number, b: number) => a - b);
  if (JSON.stringify(got) !== JSON.stringify(want)) say(`bands at ${got}, wanted ${want}`);
  for (const b of l.bands) {
    if (!cell(b.firstRow, 0)) continue;
    inPage(`band ${b.firstRow}`, b);
    const below = cell(b.firstRow, 0).y;
    if (!(b.x < columnLeft(0) - EPS)) say(`band ${b.firstRow} does not span the row labels`);
    if (!near(b.x + b.w, gridRight, 1)) say(`band ${b.firstRow} does not span the columns`);
    if (b.y + b.h > below + EPS || below - (b.y + b.h) > 2.5)
      say(`band ${b.firstRow} is not directly above its row`);
    if (b.firstRow > 0) {
      const prev = cell(b.firstRow - 1, 0);
      const gap = b.y - (prev.y + prev.h);
      if (gap < -EPS || gap > 4) say(`band ${b.firstRow} gap to the previous row is ${gap}`);
    }
    for (const g of l.columnGroups)
      if (g.y + g.h > b.y + EPS) say('a band is above the column group row');
  }

  // legend (D2)
  if (l.legend.length !== values.length) say(`legend has ${l.legend.length} entries`);
  l.legend.forEach((e: any, i: number) => {
    inPage(`legend ${i}`, e);
    if (e.value !== i) say(`legend ${i} is value ${e.value}`);
    if (e.w < 22 - EPS || e.h < 18 - EPS) say(`legend ${i} smaller than a swatch`);
    if (e.y + e.h > gridTop + EPS) say(`legend ${i} not above the grid`);
    if (e.x + e.w > Math.max(gridRight, l.legend[0].x + 480) + 1) say(`legend ${i} too wide`);
    if (i > 0) {
      const p = l.legend[i - 1];
      const sameLine = near(e.y, p.y, 1);
      if (sameLine ? e.x < p.x + p.w - EPS : e.y < p.y) say(`legend ${i} out of order`);
    }
    for (let k = i + 1; k < l.legend.length; k++)
      if (meet(e, l.legend[k])) say(`legend ${i} meets ${k}`);
    for (const r of [...l.cells, ...l.columnGroups, ...l.bands])
      if (meet(e, r)) say(`legend ${i} meets the grid`);
  });

  // pair panel (D6)
  const panel: any[] = [];
  if (!spec.pairs) {
    if (l.pairs !== null) say('a pair panel without pairs');
  } else if (!l.pairs) say('no pair panel');
  else {
    const p = l.pairs;
    inPage('pair panel', p);
    panel.push(...p.cells);
    if (!near(p.x - gridRight, 24, 1)) say(`panel starts ${p.x - gridRight} right of the grid`);
    // the panel covers rows 0..L-1, L = 1 + the largest row index any pair names (authored kind fixes M1-M3)
    const rowOf = new Map<string, number>(spec.rows.map((r: any, i: number) => [r.label, i]));
    let L = 0;
    for (const e of spec.pairs.list)
      for (const name of e.rows) L = Math.max(L, (rowOf.get(name) ?? -1) + 1);
    if (p.cells.length !== (L * (L + 1)) / 2)
      say(`${p.cells.length} panel cells, wanted ${(L * (L + 1)) / 2}`);
    const first = new Map<string, string>();
    for (const e of spec.pairs.list) {
      const k = pairKey(e.rows);
      if (!first.has(k)) first.set(k, e.value);
    }
    const byColumn = new Map<number, any>();
    const done = new Set<string>();
    for (const c of p.cells) {
      const who = `panel ${c.row},${c.column}`;
      inPage(who, c);
      if (done.has(`${c.row},${c.column}`)) say(`${who} twice`);
      done.add(`${c.row},${c.column}`);
      if (c.column > c.row || c.column < 0 || c.row >= L) {
        say(`${who} must not be drawn`);
        continue;
      }
      const row = cell(c.row, 0);
      if (!near(c.y, row.y, EPS) || !near(c.h, row.h, EPS)) say(`${who} not level with its row`);
      const col = byColumn.get(c.column) ?? byColumn.set(c.column, c).get(c.column);
      if (!near(c.x, col.x, EPS)) say(`${who} column not straight`);
      if (!near(c.w, p.cells[0].w, EPS)) say(`${who} width differs`);
      if (c.w < 24 - EPS) say(`${who} narrower than 24`);
      if (c.x < p.x - EPS || c.x + c.w > p.x + p.w + EPS) say(`${who} outside the panel`);
      const key = pairKey([spec.rows[c.row].label, spec.rows[c.column].label]);
      const named = c.column < c.row ? first.get(key) : undefined;
      const kind = c.column === c.row ? 'same' : named === undefined ? 'empty' : 'pair';
      const value = kind === 'pair' ? values.findIndex((v) => v.key === named) : null;
      if (c.kind !== kind) say(`${who} is ${c.kind}, wanted ${kind}`);
      if (c.value !== value) say(`${who} value ${c.value}, wanted ${value}`);
    }
    const xs = [...byColumn.keys()].sort((a, b) => a - b).map((k) => byColumn.get(k));
    for (let k = 1; k < xs.length; k++)
      if (xs[k].x < xs[k - 1].x + xs[k - 1].w - EPS) say(`panel column ${k} not right of ${k - 1}`);
  }

  // D7
  const all = [...l.cells, ...panel];
  // sorted sweep: the largest spec has thousands of cells
  const byTop = [...all].sort((a, b) => a.y - b.y);
  for (let i = 0; i < byTop.length && bad.length < 20; i++)
    for (let j = i + 1; j < byTop.length && byTop[j].y < byTop[i].y + byTop[i].h - EPS; j++)
      if (meet(byTop[i], byTop[j])) say('two cell rects overlap');
  return bad;
}

// ---------- SVG reading ------------------------------------------------------------------------------------------

const unesc = (s: string): string =>
  s
    .replace(/&#(\d+);/g, (_, k) => String.fromCodePoint(Number(k)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
/** Each <text> element: its attributes, baseline y and visible text (tspans flattened). */
export const texts = (svg: string): { y: number; text: string; attrs: string; raw: string }[] =>
  [...svg.matchAll(/<text\b([^>]*)>([\s\S]*?)<\/text>/g)].map((m) => ({
    y: Number(/\sy="([-\d.]+)"/.exec(m[1]!)?.[1]),
    attrs: m[1]!,
    raw: m[0],
    text: unesc(m[2]!.replace(/<title>[\s\S]*?<\/title>/g, '').replace(/<[^>]*>/g, '')),
  }));
/** How often `word` is written bold, as a whole <text> or a <tspan> of its own. */
export const boldRuns = (svg: string, word: string): number =>
  [...svg.matchAll(/<(text|tspan)\b[^>]*font-weight="(?:700|bold)"[^>]*>([^<]*)</g)].filter(
    (m) => unesc(m[2]!).trim() === word,
  ).length;
export const rectsWithFill = (svg: string, fill: string): number =>
  [...svg.matchAll(/<rect\b[^>]*>/g)].filter((m) => m[0].includes(`fill="${fill}"`)).length;
export const pathCount = (svg: string): number => [...svg.matchAll(/<path\b/g)].length;

// ---------- the server ---------------------------------------------------------------------------------------------

export interface Matrix {
  server: Server;
  render(spec: unknown, extra?: Record<string, unknown>): Promise<any>;
  validate(spec: unknown): Promise<any>;
  /** render_diagram that must succeed; files are read back (`ir` is the saved source). */
  drawn(spec: unknown, extra?: Record<string, unknown>): Promise<Rendered>;
  close(): Promise<void>;
}

export async function openMatrix(env: Record<string, string> = {}): Promise<Matrix> {
  const server = await startServer(env);
  const render = (spec: unknown, extra: Record<string, unknown> = {}) =>
    callTool(server, 'render_diagram', { kind: KIND, spec, ...extra }, 240_000);
  return {
    server,
    render,
    validate: (spec) => callTool(server, 'validate_diagram', { kind: KIND, source: spec }, 120_000),
    async drawn(spec, extra = {}) {
      return readRendered(await render(spec, { preview: false, ...extra }));
    },
    close: () => server.close(),
  };
}

/** The structured content of a tool call that must have succeeded. */
export const okContent = (r: any): any => {
  if (r.isError) throw new Error(`tool call failed: ${JSON.stringify(r).slice(0, 600)}`);
  return r.structuredContent;
};

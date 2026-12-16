/* eslint-disable @typescript-eslint/no-explicit-any */
// Shared fixtures and helpers for the authored-kind-fixes tests (contract: docs/knowledge/spec/authored-kind-fixes.md).
// Everything here is written from the spec text: MSG is the spec's own process fixture (P2), the pair-panel checker
// reads rules M1-M3 only, and the two fixtures ACCESS-RULES and TRANSFER live under test/fixtures/.
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { END_NAMES, ROLE_NAMES, TONE_NAMES } from '../../src/ir/draw.ts';

export const repo = resolve(import.meta.dirname, '../..');

// ---------- exact texts of the spec ------------------------------------------------------------------------------

/** Rule A7: the new `lifecycle-density` hint. */
export const DENSITY_HINT =
  'More than this audience reads well; split the diagram (a business or external diagram may also switch to the engineer audience), or give densityReason if the size is deliberate.';
/** draw.md: the export_mermaid notice for a draw-mode IR. */
export const MERMAID_DRAW_WARNING =
  'draw block ignored (export_mermaid does not draw titles, legends or line styles)';

// ---------- legend keys (section 3) --------------------------------------------------------------------------------

export const STYLE_KEYS = ['style:solid', 'style:dashed', 'style:dotted', 'style:thick'];
export const LEGEND_KEYS: string[] = [
  ...STYLE_KEYS,
  'emphasis:highlight',
  'emphasis:muted',
  'step',
  ...TONE_NAMES.map((t) => `tone:${t}`),
  ...ROLE_NAMES.map((r) => `role:${r}`),
  ...END_NAMES.map((e) => `end:${e}`),
  'vis',
];
/** Rule L2: keys outside the enum. */
export const BAD_KEYS = [
  'unresolved',
  'kind:0',
  'more',
  'tone:great',
  '__proto__',
  'constructor',
  '',
];

/** Lifecycle `legend[i].of` -> IR legend key (rule A6). */
export const OF_KEY = (of: string): string =>
  of === 'happy'
    ? 'style:thick'
    : of === 'timeout'
      ? 'style:dashed'
      : of === 'transition'
        ? 'style:solid'
        : `tone:${of}`;

// ---------- fixtures on disk -----------------------------------------------------------------------------------------

const fixture = (rel: string): any => {
  const file = join(repo, rel);
  if (!existsSync(file)) throw new Error(`missing fixture ${rel}`);
  return JSON.parse(readFileSync(file, 'utf8'));
};
/** ACCESS-RULES (rule M5). */
export const accessRules = (): any => fixture('test/fixtures/comparison-matrix/access-rules.json');
/** ACCESS-MAP of matrix-styling (an existing golden). */
export const accessMap = (): any => fixture('test/fixtures/comparison-matrix/access-map.json');
/** TRANSFER (section 4). */
export const transfer = (): any => fixture('test/fixtures/lifecycle/transfer.json');
/** Transition indexes of TRANSFER with `happy: true`. */
export const HAPPY = [0, 3, 10, 18, 19, 22, 25, 27, 33, 39];

/** The bytes of an existing golden file (read only: these tests never write goldens). */
export const goldenText = (name: string): string =>
  readFileSync(join(repo, 'test/golden', name), 'utf8');

// ---------- the MSG process of rule P2 -------------------------------------------------------------------------------

export const msg = (): any => ({
  title: 'Payment by message',
  lanes: [
    { id: 'shop', label: 'Shop', kind: 'role' },
    { id: 'bank', label: 'Bank', kind: 'system' },
  ],
  nodes: [
    { id: 's', lane: 'shop', type: 'start', label: 'Order placed' },
    { id: 'ask', lane: 'shop', type: 'task', label: 'Request payment' },
    { id: 'rec', lane: 'shop', type: 'task', label: 'Record answer' },
    { id: 'done', lane: 'shop', type: 'end', label: 'Order paid', outcome: 'success' },
    { id: 'check', lane: 'bank', type: 'system-task', label: 'Check funds' },
    { id: 'reply', lane: 'bank', type: 'system-task', label: 'Send answer' },
  ],
  flows: [
    { from: 's', to: 'ask' },
    { from: 'ask', to: 'check', kind: 'message' },
    { from: 'check', to: 'reply' },
    { from: 'reply', to: 'rec', kind: 'message' },
    { from: 'ask', to: 'rec' },
    { from: 'rec', to: 'done' },
  ],
});

// ---------- the pair panel of rules M1-M3 (reads only the numbers of the layout seam) ------------------------------

const NUL = String.fromCodePoint(0);
const pairKey = (rows: string[]) => [...rows].sort().join(NUL);
const EPS = 0.01;
const near = (a: number, b: number, tol = 0.5) => Math.abs(a - b) <= tol;

/** L of rule M1: 1 + the largest row index named by any pairs.list entry (duplicates included); 0 without pairs. */
export function extentOf(spec: any): number {
  const index = new Map<string, number>(spec.rows.map((r: any, i: number) => [r.label, i]));
  let last = -1;
  for (const p of spec.pairs?.list ?? [])
    for (const label of p.rows) last = Math.max(last, index.get(label) ?? -1);
  return last + 1;
}

/** Violations of M1 and M3 on a layout (empty = kept). `spec` is the parsed spec, `l` the layoutMatrix result. */
export function panelProblems(spec: any, l: any): string[] {
  const bad: string[] = [];
  const say = (s: string) => bad.push(s);
  if (!spec.pairs) {
    if (l.pairs !== null) say('a pair panel without pairs');
    return bad;
  }
  const p = l.pairs;
  if (!p) return ['no pair panel'];
  const L = extentOf(spec);
  const values: any[] = spec.values ?? [];
  const grid = new Map<string, any>(l.cells.map((c: any) => [`${c.row},${c.column}`, c]));
  if (p.cells.length !== (L * (L + 1)) / 2)
    say(`${p.cells.length} panel cells, wanted ${(L * (L + 1)) / 2}`);
  const first = new Map<string, string>();
  for (const e of spec.pairs.list) {
    const k = pairKey(e.rows);
    if (!first.has(k)) first.set(k, e.value);
  }
  const seen = new Set<string>();
  for (const c of p.cells) {
    const who = `panel ${c.row},${c.column}`;
    if (seen.has(`${c.row},${c.column}`)) say(`${who} twice`);
    seen.add(`${c.row},${c.column}`);
    if (c.row >= L || c.column > c.row || c.column < 0) {
      say(`${who} must not be drawn (L = ${L})`);
      continue;
    }
    const row = grid.get(`${c.row},0`);
    if (row && !(near(c.y, row.y, EPS) && near(c.h, row.h, EPS))) say(`${who} not level`);
    if (c.x < p.x - EPS || c.x + c.w > p.x + p.w + EPS) say(`${who} outside the panel`);
    const key = pairKey([spec.rows[c.row].label, spec.rows[c.column].label]);
    const named = c.column < c.row ? first.get(key) : undefined;
    const kind = c.column === c.row ? 'same' : named === undefined ? 'empty' : 'pair';
    const value = kind === 'pair' ? values.findIndex((v) => v.key === named) : null;
    if (c.kind !== kind) say(`${who} is ${c.kind}, wanted ${kind}`);
    if (c.value !== value) say(`${who} value ${c.value}, wanted ${value}`);
  }
  if (L > 0 && p.cells.length) {
    const columnW = p.cells[0].w;
    if (p.w < L * columnW - 0.5) say(`panel width ${p.w} below L * columnW = ${L * columnW}`);
    const last = grid.get(`${L - 1},0`);
    if (last && !near(p.y + p.h, last.y + last.h))
      say(`panel ends at ${p.y + p.h}, row ${L - 1} at ${last.y + last.h}`);
  }
  if (p.x + p.w > l.width + EPS) say('panel outside the page');
  return bad;
}

/** A matrix of `n` rows (labels r00, r01, ...) and `m` columns, every cell `A`, pairs between the given row pairs. */
export const square = (n: number, m: number, pairs: [number, number][], title?: string): any => {
  const label = (i: number) => `r${String(i).padStart(2, '0')}`;
  return {
    columns: Array.from({ length: m }, (_, j) => `c${j}`),
    values: [
      { key: 'A', label: 'allowed', color: 'green' },
      { key: 'X', label: 'forbidden', color: 'red', symbol: 'cross' },
    ],
    rows: Array.from({ length: n }, (_, i) => ({ label: label(i), cells: Array(m).fill('A') })),
    pairs: {
      ...(title === undefined ? {} : { title }),
      list: pairs.map(([a, b]) => ({ rows: [label(a), label(b)], value: 'X' })),
    },
  };
};

// ---------- SVG reading ------------------------------------------------------------------------------------------

/** Every `<path ...>` open tag whose stroke is `colour` (case-insensitive hex). */
export const pathsWithStroke = (svg: string, colour: string): string[] =>
  [...svg.matchAll(/<path\b[^>]*>/g)]
    .map((m) => m[0])
    .filter((t) => t.toLowerCase().includes(`stroke="${colour.toLowerCase()}"`));

/** `&` that does not start an XML entity. */
export const RAW_AMP = /&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/;

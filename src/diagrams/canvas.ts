// Canvas kind (authored boards: lanes, time columns, boxes placed by cell, routed arrows, an authored legend): the strict
// spec, the raw pre-check that refuses over-cap input before zod walks it, the cross-reference rules, the patch-form
// parse and the palette. The kind is drawn by `src/render/canvas/` in the worker, not lowered to the Graph IR.
// Contract: docs/knowledge/spec/authoring-canvas.md (sections 1, 2 and 9). Pure and worker-safe.
import { z } from 'zod';
import {
  addIssue,
  issuesFromZod,
  label,
  list,
  pathStr,
  rawLimits,
  showText,
  type Issue,
  type Parsed,
} from './common.ts';

export const CANVAS_ID = 'canvas';

export const MAX_ROWS = 24;
export const MAX_COLUMNS = 24;
export const MAX_BOXES = 120;
export const MAX_EDGES = 200;
export const MAX_ZONES = 16;
export const MAX_LEGEND = 16;
export const MAX_OPS = 100;
/** The largest saved source file a patch will read back. */
export const MAX_BASE_BYTES = 512 * 1024;

export const NAMED_COLOURS = [
  'blue',
  'yellow',
  'green',
  'red',
  'orange',
  'purple',
  'teal',
  'grey',
] as const;
export type NamedColour = (typeof NAMED_COLOURS)[number];
export const CANVAS_SHAPES = [
  'rounded',
  'box',
  'diamond',
  'circle',
  'pill',
  'note',
  'cylinder',
  'person',
  'bullseye',
] as const;
export const CANVAS_ENDS = [
  'none',
  'arrow',
  'open',
  'triangle-hollow',
  'diamond',
  'diamond-filled',
  'crow-one',
  'crow-many',
  'crow-zero-many',
  'circle',
] as const;
export type CanvasEnd = (typeof CANVAS_ENDS)[number];
export const CANVAS_STYLES = ['solid', 'dashed', 'dotted', 'thick'] as const;
export const CANVAS_SIDES = ['n', 'e', 's', 'w'] as const;
export type Side = (typeof CANVAS_SIDES)[number];

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const HEX_RE = /^#[0-9a-fA-F]{6}$/;
const Id = z.string().regex(ID_RE, 'must match ^[A-Za-z0-9_-]{1,64}$');
const Named = z.enum(NAMED_COLOURS);
const Colour = z
  .string()
  .refine(
    (s) => (NAMED_COLOURS as readonly string[]).includes(s) || HEX_RE.test(s),
    'must be one of blue, yellow, green, red, orange, purple, teal, grey or a #rrggbb colour',
  );
const Span = z.number().int().min(1).max(24);
const Shape = z.enum(CANVAS_SHAPES);
const End = z.enum(CANVAS_ENDS);
const Side_ = z.enum(CANVAS_SIDES);

const Row = z.strictObject({ id: Id, label: label(40).optional(), color: Named.optional() });
const Column = z.strictObject({ id: Id, label: label(40).optional() });
const Box = z.strictObject({
  id: Id,
  row: Id,
  col: Id,
  rowSpan: Span.optional(),
  colSpan: Span.optional(),
  label: label(80),
  body: label(300).optional(),
  shape: Shape.optional(),
  color: Colour.optional(),
  strong: z.boolean().optional(),
  dashed: z.boolean().optional(),
});
const Edge = z.strictObject({
  id: Id,
  from: Id,
  to: Id,
  label: label(80).optional(),
  style: z.enum(CANVAS_STYLES).optional(),
  color: Colour.optional(),
  head: End.optional(),
  tail: End.optional(),
  route: z.enum(['auto', 'straight']).optional(),
  exit: Side_.optional(),
  enter: Side_.optional(),
});
const Zone = z.strictObject({
  id: Id,
  label: label(60).optional(),
  rows: z.tuple([Id, Id]),
  cols: z.tuple([Id, Id]),
  color: Named.optional(),
});
const LegendEntry = z
  .strictObject({
    id: Id,
    label: label(60),
    color: Colour.optional(),
    style: z.enum(['dashed', 'dotted', 'thick']).optional(),
    shape: Shape.optional(),
    strong: z.literal(true).optional(),
  })
  .refine(
    (l) =>
      l.color !== undefined ||
      l.style !== undefined ||
      l.shape !== undefined ||
      l.strong !== undefined,
    'a legend entry needs at least one of color, style, shape or strong',
  );

export const COLLECTIONS = ['rows', 'columns', 'boxes', 'edges', 'zones', 'legend'] as const;
export type Collection = (typeof COLLECTIONS)[number];

export const CanvasSchema = z
  .strictObject({
    title: label(120),
    takeaway: label(200).optional(),
    rows: list(Row, MAX_ROWS, 1),
    columns: list(Column, MAX_COLUMNS, 1),
    boxes: list(Box, MAX_BOXES, 1),
    edges: list(Edge, MAX_EDGES).optional(),
    zones: list(Zone, MAX_ZONES).optional(),
    legend: list(LegendEntry, MAX_LEGEND).optional(),
  })
  .superRefine((spec, ctx) => {
    // one id namespace: the later element of a clash is reported, collections in a fixed order
    const seen = new Set<string>();
    const all: [Collection, readonly { id: string }[]][] = [
      ['rows', spec.rows],
      ['columns', spec.columns],
      ['boxes', spec.boxes],
      ['edges', spec.edges ?? []],
      ['zones', spec.zones ?? []],
      ['legend', spec.legend ?? []],
    ];
    for (const [name, items] of all)
      items.forEach((x, i) => {
        if (seen.has(x.id)) addIssue(ctx, [name, i, 'id'], 'duplicate id');
        seen.add(x.id);
      });
    const rowIndex = new Map<string, number>();
    spec.rows.forEach((r, i) => rowIndex.set(r.id, i));
    const colIndex = new Map<string, number>();
    spec.columns.forEach((c, i) => colIndex.set(c.id, i));
    const boxIds = new Set<string>();
    spec.boxes.forEach((b, i) => {
      boxIds.add(b.id);
      const r = rowIndex.get(b.row);
      const c = colIndex.get(b.col);
      if (r === undefined && ID_RE.test(b.row))
        addIssue(ctx, ['boxes', i, 'row'], 'must be the id of a row');
      if (c === undefined && ID_RE.test(b.col))
        addIssue(ctx, ['boxes', i, 'col'], 'must be the id of a column');
      if (r !== undefined && r + (b.rowSpan ?? 1) > spec.rows.length)
        addIssue(ctx, ['boxes', i, 'rowSpan'], 'the box would reach past the last row');
      if (c !== undefined && c + (b.colSpan ?? 1) > spec.columns.length)
        addIssue(ctx, ['boxes', i, 'colSpan'], 'the box would reach past the last column');
    });
    (spec.edges ?? []).forEach((e, i) => {
      if (!boxIds.has(e.from) && ID_RE.test(e.from))
        addIssue(ctx, ['edges', i, 'from'], 'must be the id of a box');
      if (!boxIds.has(e.to) && ID_RE.test(e.to))
        addIssue(ctx, ['edges', i, 'to'], 'must be the id of a box');
      if (e.route === 'straight') {
        if (e.exit !== undefined)
          addIssue(ctx, ['edges', i, 'exit'], 'exit needs route auto (the default)');
        if (e.enter !== undefined)
          addIssue(ctx, ['edges', i, 'enter'], 'enter needs route auto (the default)');
      }
    });
    (spec.zones ?? []).forEach((z, i) => {
      for (const [key, index, ids] of [
        ['rows', rowIndex, z.rows],
        ['cols', colIndex, z.cols],
      ] as const) {
        const a = index.get(ids[0]);
        const b = index.get(ids[1]);
        if (
          (a === undefined && ID_RE.test(ids[0])) ||
          (b === undefined && ID_RE.test(ids[1])) ||
          (a !== undefined && b !== undefined && a > b)
        )
          addIssue(
            ctx,
            ['zones', i, key],
            a !== undefined && b !== undefined
              ? 'the first id must not come after the second'
              : `must be two ids of ${key === 'rows' ? 'rows' : 'columns'}`,
          );
      }
    });
  });

export type CanvasSpec = z.infer<typeof CanvasSchema>;

const isPlain = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const CAPS: readonly [Collection, number][] = [
  ['rows', MAX_ROWS],
  ['columns', MAX_COLUMNS],
  ['boxes', MAX_BOXES],
  ['edges', MAX_EDGES],
  ['zones', MAX_ZONES],
  ['legend', MAX_LEGEND],
];

/** Over-cap arrays are refused on the raw object with exactly one issue (the first in a fixed order), before zod. */
function preCheck(input: unknown): Issue | undefined {
  if (!isPlain(input)) return undefined;
  for (const [key, max] of CAPS) {
    if (!Object.hasOwn(input, key)) continue;
    const v = input[key];
    if (Array.isArray(v) && v.length > max)
      return {
        path: key,
        expected: `<= ${max} ${key}`,
        got: `array(${v.length})`,
        hint: `split the diagram: at most ${max} ${key}`,
      };
  }
  return undefined;
}

/** A spec with a `base` key is a patch form (spec section 2). */
export const isPatchForm = (raw: unknown): boolean => isPlain(raw) && Object.hasOwn(raw, 'base');

/** Optional collections that are empty are left out, so a spec and its patched twin have one canonical form. */
function canonical(spec: CanvasSpec): CanvasSpec {
  const out: CanvasSpec = { ...spec };
  if (out.edges?.length === 0) delete out.edges;
  if (out.zones?.length === 0) delete out.zones;
  if (out.legend?.length === 0) delete out.legend;
  return out;
}

/** The raw guard, the array pre-check, then the strict schema (full form only: a patch form is refused at `base`). */
export function parseCanvas(input: unknown): Parsed<CanvasSpec> {
  const lim = rawLimits(input);
  if (lim) return { ok: false, issues: [lim] };
  if (isPatchForm(input))
    return {
      ok: false,
      issues: [
        {
          path: 'base',
          expected: 'a full spec (a patch form is not valid here)',
          got: 'a patch form',
          hint: 'send the full spec; patches go through render_diagram only',
        },
      ],
    };
  const pre = preCheck(input);
  if (pre) return { ok: false, issues: [pre] };
  const r = CanvasSchema.safeParse(input);
  if (r.success) return { ok: true, spec: canonical(r.data) };
  const error = r.error;
  // an unknown key is named only when it is a plain identifier (F8); zod's own text would quote it
  const issues = issuesFromZod(error, input).map((iss, n) => {
    const z0 = error.issues[n];
    if (z0?.code !== 'unrecognized_keys' || !z0.keys[0]) return iss;
    const key = safeKey(z0.keys[0]);
    return {
      ...iss,
      path: z0.path.length ? `${pathStr(z0.path)}.${key}` : key,
      expected: 'a key of this object',
      hint: 'unknown key',
    };
  });
  return { ok: false, issues: issues.slice(0, 50) };
}

/** A key from the input shown in an error path: itself when it is a plain identifier, else `?`. */
export const safeKey = (k: string): string => (/^[A-Za-z0-9_$-]{1,64}$/.test(k) ? k : '?');

// ---------------------------------------------------------------------------------------------------------
// Patch form

export const BASE_NAME_RE = /^(?:[0-9]{4}-[0-9]{2}-[0-9]{2}\/)?[A-Za-z0-9._-]{1,160}\.json$/;

export interface PatchForm {
  base: string;
  ops: unknown[];
}

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** The shape of `{ base, ops }` before the base is read: raw guard, unknown keys, base name rule, ops count. */
export function parsePatchForm(input: unknown): Parsed<PatchForm> {
  const lim = rawLimits(input);
  if (lim) return { ok: false, issues: [lim] };
  if (!isPlain(input))
    return {
      ok: false,
      issues: [{ path: '(root)', expected: 'a spec object', got: 'not an object' }],
    };
  const extra = Object.keys(input)
    .filter((k) => k !== 'base' && k !== 'ops')
    .sort(cmp)[0];
  if (extra !== undefined)
    return {
      ok: false,
      issues: [
        {
          path: safeKey(extra),
          expected: 'only base and ops in a patch form',
          got: 'a full-form key',
          hint: 'send either the full spec or { base, ops }, not both',
        },
      ],
    };
  const base = input['base'];
  if (typeof base !== 'string' || !BASE_NAME_RE.test(base))
    return {
      ok: false,
      issues: [
        {
          path: 'base',
          expected: 'the name of a saved canvas source file (canvas-<hash>.json)',
          got: typeof base === 'string' ? showText(base) : base === null ? 'null' : typeof base,
          hint: 'use the source file name from an earlier canvas result',
        },
      ],
    };
  const ops = input['ops'];
  if (!Array.isArray(ops) || ops.length < 1)
    return {
      ok: false,
      issues: [
        {
          path: 'ops',
          expected: 'a non-empty array of ops',
          got: Array.isArray(ops) ? 'array(0)' : typeof ops,
        },
      ],
    };
  if (ops.length > MAX_OPS)
    return {
      ok: false,
      issues: [
        {
          path: 'ops',
          expected: `<= ${MAX_OPS} ops`,
          got: `array(${ops.length})`,
          hint: `send at most ${MAX_OPS} ops per call`,
        },
      ],
    };
  return { ok: true, spec: { base, ops } };
}

// ---------------------------------------------------------------------------------------------------------
// Palette: `fill` is the box fill, `text` the box text, `stroke` the box border, the edge line and the edge label of
// that colour. Text on fill and stroke on the page are at least 4.5:1 in both themes (pinned by a unit test).

export interface Swatch {
  fill: string;
  stroke: string;
  text: string;
}
export const CANVAS_COLOURS: Record<NamedColour, Record<'light' | 'dark', Swatch>> = {
  blue: {
    light: { fill: '#dbeafe', stroke: '#1d4ed8', text: '#1e3a8a' },
    dark: { fill: '#1e3a8a', stroke: '#93c5fd', text: '#dbeafe' },
  },
  yellow: {
    light: { fill: '#fef9c3', stroke: '#a16207', text: '#713f12' },
    dark: { fill: '#713f12', stroke: '#fde047', text: '#fef9c3' },
  },
  green: {
    light: { fill: '#dcfce7', stroke: '#15803d', text: '#14532d' },
    dark: { fill: '#14532d', stroke: '#86efac', text: '#dcfce7' },
  },
  red: {
    light: { fill: '#fee2e2', stroke: '#b91c1c', text: '#7f1d1d' },
    dark: { fill: '#7f1d1d', stroke: '#fca5a5', text: '#fee2e2' },
  },
  orange: {
    light: { fill: '#ffedd5', stroke: '#c2410c', text: '#7c2d12' },
    dark: { fill: '#7c2d12', stroke: '#fdba74', text: '#ffedd5' },
  },
  purple: {
    light: { fill: '#f3e8ff', stroke: '#7e22ce', text: '#581c87' },
    dark: { fill: '#581c87', stroke: '#d8b4fe', text: '#f3e8ff' },
  },
  teal: {
    light: { fill: '#ccfbf1', stroke: '#0f766e', text: '#134e4a' },
    dark: { fill: '#134e4a', stroke: '#5eead4', text: '#ccfbf1' },
  },
  grey: {
    light: { fill: '#f1f5f9', stroke: '#475569', text: '#1e293b' },
    dark: { fill: '#334155', stroke: '#cbd5e1', text: '#f1f5f9' },
  },
};

export const isNamedColour = (c: string): c is NamedColour => Object.hasOwn(CANVAS_COLOURS, c);
/** A colour value as compared and drawn: hex lowercased, names as they are. */
export const colourKey = (c: string): string => (c.startsWith('#') ? c.toLowerCase() : c);

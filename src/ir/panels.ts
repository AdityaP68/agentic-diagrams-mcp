// Side panels: the optional `panels` field of the sequence, comparison-matrix, process and lifecycle specs and of the
// Graph IR `draw` block (boxed notes, key-value lists, small tables, checklists, legend boxes and flow chains drawn
// beside the finished picture). One schema keyed on `kind`, the caps and the totals over all panels. No zod default
// anywhere: the parsed value equals the given value, and the painter (src/render/draw/panels.ts) applies the defaults.
// Contract: docs/knowledge/spec/side-panels.md sections 2-3 and panels-for-lifecycle-and-graph.md. It lives in the IR
// folder (the Graph IR holds it) and imports nothing outside it: pure and worker-safe.
// `src/diagrams/panels.ts` re-exports it.
import { z } from 'zod';
import { keyedUnion } from './allowed-keys.ts';
import { CLEAN_MSG, isCleanText } from './clean-text.ts';
import { NAMED_COLOURS } from './colours.ts';

/** The shape of an issue (the same as `Issue` of src/diagrams/common.ts, kept here so the IR imports nothing of ours). */
export interface PanelIssue {
  path: string;
  expected: string;
  got: unknown;
  hint?: string;
}

function addIssue(ctx: z.RefinementCtx, path: (string | number)[], message: string): void {
  ctx.addIssue({ code: 'custom', message, path });
}

export const PANEL_KINDS = ['notes', 'keyvalue', 'table', 'checklist', 'legend', 'flow'] as const;
export const MAX_PANELS = 6;
export const MAX_PANEL_ITEMS = 80;
export const MAX_PANEL_BYTES = 16_384;
/** Objects looked at by the raw guard (rawLimits already caps the whole spec). */
const MAX_RAW_PANELS = 64;
const MAX_RAW_ITEMS = 64;

/** Required author text: non-blank, no hostile characters, at most `max` UTF-16 code units (counted by hand). */
const text = (max: number) =>
  z
    .string()
    .min(1, 'must be at least 1 character (not blank)')
    .refine((s) => s.length <= max, `must be at most ${max} characters (UTF-16 code units)`)
    .refine(isCleanText, CLEAN_MSG)
    .refine((s) => s.trim().length > 0, 'must not be blank');
/** A table cell: may be empty or blank (drawn as nothing), same character rule. */
const cell = z
  .string()
  .refine((s) => s.length <= 80, 'must be at most 80 characters (UTF-16 code units)')
  .refine(isCleanText, CLEAN_MSG);
const items = <T extends z.ZodType>(item: T, max: number) =>
  z.array(item).min(1, 'at least 1 item').max(max, `at most ${max} items`);

const Colour = z.enum(NAMED_COLOURS);
const Side = z.enum(['right', 'bottom']);

const Notes = z.strictObject({
  kind: z.literal('notes'),
  title: text(60).optional(),
  side: Side.optional(),
  items: items(text(200), 12),
  numbered: z.boolean().optional(),
});
const KeyValueItem = z.strictObject({
  key: text(40),
  value: text(120),
  color: Colour.optional(),
});
const KeyValue = z.strictObject({
  kind: z.literal('keyvalue'),
  title: text(60).optional(),
  side: Side.optional(),
  items: items(KeyValueItem, 16),
});
const Table = z
  .strictObject({
    kind: z.literal('table'),
    title: text(60).optional(),
    side: Side.optional(),
    columns: z.array(text(40)).min(1, 'at least 1 column').max(6, 'at most 6 columns'),
    rows: z.array(z.array(cell)).min(1, 'at least 1 row').max(24, 'at most 24 rows'),
    align: z.array(z.enum(['left', 'right'])).optional(),
  })
  .superRefine((t, ctx) => {
    const n = t.columns.length;
    t.rows.forEach((r, i) => {
      if (r.length !== n) addIssue(ctx, ['rows', i], `must have one cell per column (${n})`);
    });
    if (t.align !== undefined && t.align.length !== n)
      addIssue(ctx, ['align'], `must have one per column (${n})`);
  });
const ChecklistItem = z.strictObject({
  text: text(120),
  state: z.enum(['done', 'open', 'na']).optional(),
});
const Checklist = z.strictObject({
  kind: z.literal('checklist'),
  title: text(60).optional(),
  side: Side.optional(),
  items: items(ChecklistItem, 16),
});
const LegendItem = z
  .strictObject({
    label: text(60),
    color: Colour.optional(),
    line: z.enum(['solid', 'dashed', 'dotted', 'thick']).optional(),
  })
  // `l.line` is the legend sample's dash (listed in LINE_READS_ALLOWED of the style guard), not a theme flag
  .refine((l) => l.color !== undefined || l.line !== undefined, 'needs color or line (or both)');
const Legend = z.strictObject({
  kind: z.literal('legend'),
  title: text(60).optional(),
  side: Side.optional(),
  items: items(LegendItem, 12),
});
const FlowStep = z.strictObject({
  text: text(60),
  note: text(120).optional(),
  color: Colour.optional(),
});
/** A short top-down chain of steps (always vertical, whatever its side). */
const Flow = z.strictObject({
  kind: z.literal('flow'),
  title: text(60).optional(),
  side: Side.optional(),
  steps: z.array(FlowStep).min(2, 'at least 2 steps').max(8, 'at most 8 steps'),
  numbered: z.boolean().optional(),
});

const KIND_MSG = `kind must be one of ${PANEL_KINDS.join(', ')}`;
const Panel = keyedUnion(
  z.discriminatedUnion('kind', [Notes, KeyValue, Table, Checklist, Legend, Flow], {
    error: (iss) => (iss.code === 'invalid_union' ? KIND_MSG : undefined),
  }),
);
export type Panel = z.infer<typeof Panel>;
export type NotesPanel = z.infer<typeof Notes>;
export type KeyValuePanel = z.infer<typeof KeyValue>;
export type TablePanel = z.infer<typeof Table>;
export type ChecklistPanel = z.infer<typeof Checklist>;
export type LegendPanel = z.infer<typeof Legend>;
export type FlowPanel = z.infer<typeof Flow>;

/** UTF-8 bytes of a string (lone surrogates never reach here: the text rule refuses them). */
function utf8(s: string): number {
  let b = 0;
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    b += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
  }
  return b;
}

/** Items (a table counts its header plus its rows) and UTF-8 bytes of author text, over all panels. */
export function panelTotals(panels: readonly Panel[]): { items: number; bytes: number } {
  let count = 0;
  let bytes = 0;
  for (const p of panels) {
    if (p.title !== undefined) bytes += utf8(p.title);
    switch (p.kind) {
      case 'notes':
        count += p.items.length;
        for (const x of p.items) bytes += utf8(x);
        break;
      case 'keyvalue':
        count += p.items.length;
        for (const x of p.items) bytes += utf8(x.key) + utf8(x.value);
        break;
      case 'table':
        count += 1 + p.rows.length;
        for (const c of p.columns) bytes += utf8(c);
        for (const r of p.rows) for (const c of r) bytes += utf8(c);
        break;
      case 'checklist':
        count += p.items.length;
        for (const x of p.items) bytes += utf8(x.text);
        break;
      case 'legend':
        count += p.items.length;
        for (const x of p.items) bytes += utf8(x.label);
        break;
      case 'flow':
        count += p.steps.length;
        for (const x of p.steps) bytes += utf8(x.text) + (x.note === undefined ? 0 : utf8(x.note));
        break;
    }
  }
  return { items: count, bytes };
}

/** The `panels` field of the three host specs (optional there; `[]` is valid and draws nothing). */
export const PanelsSchema = z
  .array(Panel)
  .max(MAX_PANELS, `at most ${MAX_PANELS} panels`)
  .superRefine((panels, ctx) => {
    const t = panelTotals(panels);
    if (t.items > MAX_PANEL_ITEMS)
      addIssue(
        ctx,
        [],
        `at most ${MAX_PANEL_ITEMS} items over all panels (a table counts its header plus its rows), got ${t.items}`,
      );
    if (t.bytes > MAX_PANEL_BYTES)
      addIssue(
        ctx,
        [],
        `at most ${MAX_PANEL_BYTES} bytes of panel text (UTF-8) over all panels, got ${t.bytes}`,
      );
  });

const isObj = (v: unknown): v is object => typeof v === 'object' && v !== null;
/** A JSON object: an object whose prototype is Object.prototype or null (fields are read as own keys only). */
const isJsonObject = (v: unknown): boolean => {
  if (!isObj(v) || Array.isArray(v)) return true; // not an object: the schema says what is wrong
  const proto = Object.getPrototypeOf(v) as unknown;
  return proto === Object.prototype || proto === null;
};

/** The arrays of a panel whose elements are objects (items of five kinds, steps of the flow). */
const OBJECT_LISTS = ['items', 'steps'] as const;

/**
 * The raw guard run before the schema: a panel, panel item or flow step whose fields could come from a prototype is
 * refused, so an inherited property is never read as a panel field. JSON input always passes.
 */
export function panelsRawIssue(input: unknown): PanelIssue | undefined {
  if (!isObj(input) || Array.isArray(input) || !Object.hasOwn(input, 'panels')) return undefined;
  const panels = (input as Record<string, unknown>).panels;
  if (!Array.isArray(panels)) return undefined;
  const bad = (path: string): PanelIssue => ({
    path,
    expected: 'a plain JSON object',
    got: 'object',
    hint: 'write the panel as a JSON object',
  });
  for (let i = 0; i < panels.length && i < MAX_RAW_PANELS; i++) {
    const p: unknown = panels[i];
    if (!isJsonObject(p)) return bad(`panels[${i}]`);
    if (!isObj(p) || Array.isArray(p)) continue;
    for (const key of OBJECT_LISTS) {
      if (!Object.hasOwn(p, key)) continue;
      const list = (p as Record<string, unknown>)[key];
      if (!Array.isArray(list)) continue;
      for (let j = 0; j < list.length && j < MAX_RAW_ITEMS; j++)
        if (!isJsonObject(list[j])) return bad(`panels[${i}].${key}[${j}]`);
    }
  }
  return undefined;
}

/** The arrays of a panel counted by the raw size check (cell rows are checked one by one). */
const SIZED_LISTS = ['items', 'steps', 'columns', 'rows', 'align'] as const;

/**
 * The size pre-check of a Graph IR `draw` block, run on the raw input before the schema walks it (a saved graph file may
 * hold millions of entries): more than 6 panels, or any list inside a panel longer than 64, gives one
 * issue and nothing else is looked at. Reads array lengths only; a value that is not an array is left to the schema.
 */
export function panelsSizeIssue(draw: unknown): PanelIssue | undefined {
  if (!isObj(draw) || Array.isArray(draw) || !Object.hasOwn(draw, 'panels')) return undefined;
  const panels = (draw as Record<string, unknown>).panels;
  if (!Array.isArray(panels)) return undefined;
  if (panels.length > MAX_PANELS)
    return {
      path: 'panels',
      expected: `at most ${MAX_PANELS} panels`,
      got: `array(${panels.length})`,
      hint: `keep at most ${MAX_PANELS} panels`,
    };
  const tooLong = (path: string, len: number): PanelIssue => ({
    path,
    expected: `at most ${MAX_RAW_ITEMS} entries`,
    got: `array(${len})`,
    hint: `a panel list holds at most ${MAX_RAW_ITEMS} entries (the panel caps are lower)`,
  });
  for (let i = 0; i < panels.length; i++) {
    const p: unknown = panels[i];
    if (!isObj(p) || Array.isArray(p)) continue;
    for (const key of SIZED_LISTS) {
      if (!Object.hasOwn(p, key)) continue;
      const list = (p as Record<string, unknown>)[key];
      if (!Array.isArray(list)) continue;
      if (list.length > MAX_RAW_ITEMS) return tooLong(`panels[${i}].${key}`, list.length);
      if (key !== 'rows') continue;
      for (let j = 0; j < list.length; j++) {
        const row: unknown = list[j];
        if (Array.isArray(row) && row.length > MAX_RAW_ITEMS)
          return tooLong(`panels[${i}].rows[${j}]`, row.length);
      }
    }
  }
  return undefined;
}

/** Re-parse the panels in a worker (the worker never trusts its caller). */
export function parsePanels(raw: unknown): Panel[] | undefined {
  const r = PanelsSchema.safeParse(raw);
  return r.success ? r.data : undefined;
}

// Side panels: the optional `panels` field of the sequence, comparison-matrix and process specs (boxed notes, key-value
// lists, small tables, checklists and legend boxes drawn beside the finished picture). One schema keyed on `kind`, the
// caps and the totals over all panels. No zod default anywhere: the parsed spec equals the given spec, and the painter
// (src/render/draw/panels.ts) applies the defaults. Contract: docs/knowledge/spec/side-panels.md sections 2-3.
// Pure and worker-safe: no value imports of errors.ts or sandbox.ts.
import { z } from 'zod';
import { keyedUnion } from '../ir/allowed-keys.ts';
import { NAMED_COLOURS } from './canvas.ts';
import { CLEAN_MSG, addIssue, isCleanText, type Issue } from './common.ts';

export const PANEL_KINDS = ['notes', 'keyvalue', 'table', 'checklist', 'legend'] as const;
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

const KIND_MSG = `kind must be one of ${PANEL_KINDS.join(', ')}`;
const Panel = keyedUnion(
  z.discriminatedUnion('kind', [Notes, KeyValue, Table, Checklist, Legend], {
    error: (iss) => (iss.code === 'invalid_union' ? KIND_MSG : undefined),
  }),
);
export type Panel = z.infer<typeof Panel>;
export type NotesPanel = z.infer<typeof Notes>;
export type KeyValuePanel = z.infer<typeof KeyValue>;
export type TablePanel = z.infer<typeof Table>;
export type ChecklistPanel = z.infer<typeof Checklist>;
export type LegendPanel = z.infer<typeof Legend>;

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

/**
 * The raw guard run before the schema: a panel or panel item whose fields could come from a prototype is refused, so
 * an inherited property is never read as a panel field. JSON input always passes.
 */
export function panelsRawIssue(input: unknown): Issue | undefined {
  if (!isObj(input) || Array.isArray(input) || !Object.hasOwn(input, 'panels')) return undefined;
  const panels = (input as Record<string, unknown>).panels;
  if (!Array.isArray(panels)) return undefined;
  const bad = (path: string): Issue => ({
    path,
    expected: 'a plain JSON object',
    got: 'object',
    hint: 'write the panel as a JSON object',
  });
  for (let i = 0; i < panels.length && i < MAX_RAW_PANELS; i++) {
    const p: unknown = panels[i];
    if (!isJsonObject(p)) return bad(`panels[${i}]`);
    if (!isObj(p) || Array.isArray(p) || !Object.hasOwn(p, 'items')) continue;
    const list = (p as Record<string, unknown>).items;
    if (!Array.isArray(list)) continue;
    for (let j = 0; j < list.length && j < MAX_RAW_ITEMS; j++)
      if (!isJsonObject(list[j])) return bad(`panels[${i}].items[${j}]`);
  }
  return undefined;
}

/** Re-parse the panels in a worker (the worker never trusts its caller). */
export function parsePanels(raw: unknown): Panel[] | undefined {
  const r = PanelsSchema.safeParse(raw);
  return r.success ? r.data : undefined;
}

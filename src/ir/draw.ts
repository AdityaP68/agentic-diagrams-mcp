// The optional `draw` block of the Graph IR: presentation fields only (spec: docs/knowledge/spec/draw.md).
// Strict objects, text bounds in code points, two graph-wide caps (items and UTF-8 bytes of text).
import { z } from 'zod';
import { PanelsSchema } from './panels.ts';

export const MAX_DRAW_ITEMS = 20_000;
export const MAX_DRAW_TEXT_BYTES = 200_000;

const Text = (max: number) => z.string().min(1).max(max);
const Emphasis = z.enum(['highlight', 'muted']);

// The vocabularies of docs/knowledge/spec/shapes-and-ends.md: enums only, no text. A later value is an additive change.
export const SHAPE_NAMES = [
  'box',
  'rounded',
  'pill',
  'circle',
  'circle-thick',
  'bullseye',
  'diamond',
  'hexagon',
  'cylinder',
  'queue',
  'document',
  'note',
  'person',
] as const;
export const END_NAMES = [
  'none',
  'arrow',
  'open',
  'triangle-hollow',
  'diamond',
  'diamond-filled',
  'circle',
  'crow-one',
  'crow-zero-one',
  'crow-one-many',
  'crow-zero-many',
] as const;
export const ROLE_NAMES = [
  'person',
  'frontend',
  'edge',
  'service',
  'workflow',
  'messaging',
  'store',
  'external',
  'system',
  'neutral',
] as const;
export const TONE_NAMES = [
  'good',
  'warn',
  'bad',
  'neutral',
  'level-0',
  'level-1',
  'level-2',
  'level-3',
  'level-4',
] as const;
export type ShapeName = (typeof SHAPE_NAMES)[number];
export type EndName = (typeof END_NAMES)[number];
export type RoleName = (typeof ROLE_NAMES)[number];
export type ToneName = (typeof TONE_NAMES)[number];

/** Same rule as node ids: no C0, DEL, U+2028/9 (a note target is an id). */
const NoteId = z
  .string()
  .min(1)
  .max(512)
  .refine(
    (v) =>
      ![...v].some((c) => {
        const k = c.codePointAt(0)!;
        return k < 0x20 || k === 0x7f || k === 0x2028 || k === 0x2029;
      }),
    { message: 'id must not contain control characters' },
  );

export const NoteSchema = z.strictObject({
  text: Text(200),
  on: NoteId.optional(),
  edge: NoteId.optional(),
});

/** The generated legend entries whose words `legendLabels` may replace (`unresolved`, `kind:<i>`, `more` may not). */
export const LEGEND_LABEL_KEYS = [
  'style:solid',
  'style:dashed',
  'style:dotted',
  'style:thick',
  'emphasis:highlight',
  'emphasis:muted',
  'step',
  ...TONE_NAMES.map((t) => `tone:${t}` as const),
  ...ROLE_NAMES.map((r) => `role:${r}` as const),
  ...END_NAMES.map((e) => `end:${e}` as const),
  'vis',
] as const;

export const LegendLabelSchema = z.strictObject({
  key: z.enum(LEGEND_LABEL_KEYS),
  label: Text(60),
});

const DRESS_KEYS = new Set(['numbers', 'domains']);
/**
 * Opt-in dress of an analyzer IR given to a render (spec: schema-to-dressed-er.md section 1): member rows and line ends
 * from the facts, plus cardinality numbers and domain fills. Booleans only, no defaults filled in. An unknown key is
 * reported at its own path (`draw.dress.<key>`), checked on the raw input so an own `__proto__` key is seen too.
 */
export const DressSchema = z.preprocess(
  (v, ctx) => {
    if (isObj(v))
      for (const k of Object.keys(v))
        if (!DRESS_KEYS.has(k))
          ctx.issues.push({
            code: 'custom',
            message: 'unknown key; allowed: numbers, domains',
            input: v,
            path: [k],
          });
    return v;
  },
  z.strictObject({ numbers: z.boolean().optional(), domains: z.boolean().optional() }),
);

export const GraphDrawSchema = z.strictObject({
  title: Text(120).optional(),
  takeaway: Text(200).optional(),
  legend: z.enum(['auto', 'none']).optional(),
  notes: z.array(NoteSchema).max(30).optional(),
  /** Words for generated legend entries, by entry key (spec: authored-kind-fixes.md section 3). */
  legendLabels: z.array(LegendLabelSchema).min(1).max(24).optional(),
  /** Dress the IR from its analyzer facts when rendered (counts no draw item and no draw text byte). */
  dress: DressSchema.optional(),
  /**
   * Side panels beside the framed picture (spec: panels-for-lifecycle-and-graph.md section 2): the schema of the kit
   * hosts, text rejected rather than cleaned; they have their own caps and count no draw item and no draw text byte.
   */
  panels: PanelsSchema.optional(),
});

export const VIS_NAMES = ['public', 'private', 'protected', 'package'] as const;
export const KEY_NAMES = ['pk', 'fk', 'pk-fk', 'uq', 'uq-fk'] as const;

/** One member row of a compartment (spec: docs/knowledge/spec/member-rows.md): words in the IR, glyphs in the picture. */
export const RowSchema = z.strictObject({
  name: Text(200),
  type: Text(200).optional(),
  vis: z.enum(VIS_NAMES).optional(),
  key: z.enum(KEY_NAMES).optional(),
});
export const CompartmentSchema = z.strictObject({
  title: Text(40).optional(),
  rows: z.array(RowSchema).max(200),
  more: z.number().int().min(1).max(1_000_000_000).optional(),
});

export const NodeDrawSchema = z.strictObject({
  subtitle: Text(80).optional(),
  description: Text(160).optional(),
  badge: Text(8).optional(),
  emphasis: Emphasis.optional(),
  shape: z.enum(SHAPE_NAMES).optional(),
  role: z.enum(ROLE_NAMES).optional(),
  tone: z.enum(TONE_NAMES).optional(),
  compartments: z.array(CompartmentSchema).max(4).optional(),
});

export const EdgeDrawSchema = z.strictObject({
  style: z.enum(['solid', 'dashed', 'dotted', 'thick']).optional(),
  step: z.number().int().min(1).max(99).optional(),
  emphasis: Emphasis.optional(),
  head: z.enum(END_NAMES).optional(),
  tail: z.enum(END_NAMES).optional(),
  endLabels: z.strictObject({ head: Text(24).optional(), tail: Text(24).optional() }).optional(),
  /** A happy-path spine edge: ELK keeps it straight and its ends in one column (presentation only; no text). */
  spine: z.literal(true).optional(),
  /** The edge reaches a warn or bad node: drawn in that tone's line colour (no text; levels, good, neutral refused). */
  tone: z.enum(['warn', 'bad']).optional(),
});

export type Row = z.infer<typeof RowSchema>;
export type GraphDraw = z.infer<typeof GraphDrawSchema>;
export type NodeDraw = z.infer<typeof NodeDrawSchema>;
export type EdgeDraw = z.infer<typeof EdgeDrawSchema>;

export interface Counter {
  items: number;
  bytes: number;
}
export const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** UTF-8 bytes of a string without allocating (lone surrogates count 3, as the encoder's U+FFFD does). */
export function utf8Bytes(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      const d = s.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) {
        n += 4;
        i++;
      } else n += 3;
    } else n += 3;
  }
  return n;
}

interface DrawShape {
  draw?: GraphDraw | undefined;
  nodes: { draw?: NodeDraw | undefined }[];
  edges: { id?: string | undefined; draw?: EdgeDraw | undefined }[];
  groups: { id: string }[];
}

/** Validated-graph rules: both caps (issue at `draw`) and note targets (issues at the note). */
export function checkDraw(
  g: DrawShape,
  nodeIds: Set<string>,
  add: (path: (string | number)[], message: string) => void,
): void {
  const c: Counter = { items: 0, bytes: 0 };
  const sum = (v: string | undefined) => {
    if (v !== undefined) c.bytes += utf8Bytes(v);
  };
  if (g.draw) {
    c.items++;
    sum(g.draw.title);
    sum(g.draw.takeaway);
    for (const n of g.draw.notes ?? []) {
      c.items++;
      sum(n.text);
    }
    const seen = new Set<string>();
    g.draw.legendLabels?.forEach((l, i) => {
      c.items++;
      sum(l.label);
      if (seen.has(l.key))
        add(['draw', 'legendLabels', i, 'key'], `legend key "${l.key}" repeated`);
      seen.add(l.key);
    });
  }
  g.nodes.forEach((n, i) => {
    if (!n.draw) return;
    c.items++;
    sum(n.draw.subtitle);
    sum(n.draw.description);
    sum(n.draw.badge);
    const comps = n.draw.compartments;
    if (!comps) return;
    // rows are rectangles: a shape that is not one cannot hold them (a role's own shape yields to the rows)
    const shape = n.draw.shape;
    if (shape !== undefined && shape !== 'box' && shape !== 'rounded')
      add(
        ['nodes', i, 'draw', 'compartments'],
        `compartments need shape "box" or "rounded", not "${shape}"`,
      );
    for (const k of comps) {
      c.items++;
      sum(k.title);
      for (const r of k.rows) {
        c.items++;
        sum(r.name);
        sum(r.type);
      }
    }
  });
  for (const e of g.edges)
    if (e.draw) {
      c.items++;
      sum(e.draw.endLabels?.head);
      sum(e.draw.endLabels?.tail);
    }
  if (c.items > MAX_DRAW_ITEMS)
    add(['draw'], `draw items ${c.items} exceed limit ${MAX_DRAW_ITEMS}`);
  if (c.bytes > MAX_DRAW_TEXT_BYTES)
    add(['draw'], `draw text bytes ${c.bytes} exceed limit ${MAX_DRAW_TEXT_BYTES}`);

  const notes = g.draw?.notes;
  if (!notes?.length) return;
  const on = new Set<string>([...nodeIds, ...g.groups.map((x) => x.id)]);
  const edgeIds = new Set<string>();
  for (const e of g.edges) if (e.id !== undefined) edgeIds.add(e.id);
  notes.forEach((n, i) => {
    if (n.on !== undefined && n.edge !== undefined)
      return add(['draw', 'notes', i], 'a note names at most one of "on" and "edge"');
    if (n.on !== undefined && !on.has(n.on))
      add(['draw', 'notes', i, 'on'], `unknown node or group "${n.on.slice(0, 120)}"`);
    if (n.edge !== undefined && !edgeIds.has(n.edge))
      add(['draw', 'notes', i, 'edge'], `unknown edge id "${n.edge.slice(0, 120)}"`);
  });
}

export { inDrawMode, inShapeMode } from './draw-mode.ts';

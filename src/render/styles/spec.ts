// The StyleSpec schema (contract: docs/knowledge/spec/style-registry.md). Strict everywhere: unknown keys, missing keys,
// out-of-range numbers and anything that is not a lowercase #rrggbb colour, a `tone:<name>` reference or a closed
// choice is rejected. Pure; used by tests, by the registry's type and later by style-file loading, not by painters.
import { z } from 'zod';

const hex = z.string().regex(/^#[0-9a-f]{6}$/, 'a lowercase #rrggbb colour');
const fillRef = z
  .string()
  .regex(/^(#[0-9a-f]{6}|tone:[a-z][a-z-]{0,23})$/, 'a #rrggbb colour or tone:<name>');
const num = (min: number, max: number) => z.number().finite().min(min).max(max);
const size = z.strictObject({
  size: num(8, 48),
  family: z.enum(['sans', 'mono']),
  weight: z.enum(['regular', 'bold']),
});

const ToneSchema = z.strictObject({
  mark: z.enum(['dots', 'hatch', 'cross', 'dense']),
  colour: z.enum(['ink', 'accent']),
  opacity: num(0, 1),
  size: num(2, 16),
  rotate: num(0, 180),
});

/** The tone names a fill may reference: a key of the same variant's `tones`. */
const toneName = /^[a-z][a-z-]{0,23}$/;

const TokensObject = z.strictObject({
  colour: z.strictObject({
    page: hex,
    ink: hex,
    muted: hex,
    soft: hex,
    outline: hex,
    edge: hex,
    // a zone may be filled with a tone (the line style's dotted groups); an unresolved fill likewise
    zoneFill: fillRef,
    zoneStroke: hex,
    unresolvedFill: fillRef,
    unresolvedStroke: hex,
    highlight: hex,
    accent: hex,
    accentText: hex,
    onAccent: hex,
    halo: hex,
  }),
  fills: z.strictObject({
    kind: z.array(fillRef).min(2).max(24),
    // tone fills of the `tone` draw field (good, warn, bad); the other tones come from `ramp` and `fills.kind[0]`
    tone: z.strictObject({ good: fillRef, warn: fillRef, bad: fillRef }),
  }),
  kit: z.strictObject({
    hl: fillRef,
    hlStroke: fillRef,
    dep: fillRef,
    path: fillRef,
    sorted: fillRef,
    pivot: fillRef,
    range: fillRef,
    redFill: fillRef,
    redStroke: fillRef,
    blackFill: fillRef,
    blackText: fillRef,
    mutedFill: fillRef,
    head: fillRef,
    bar: fillRef,
  }),
  series: z.strictObject({
    colours: z.array(hex).min(1).max(32),
    repeat: z.enum(['shade', 'cycle']),
  }),
  ramp: z.tuple([hex, hex]),
  tones: z.record(z.string().regex(toneName), ToneSchema),
  type: z.strictObject({
    node: size,
    nodeSmall: size,
    edgeLabel: size,
    group: size,
    title: size,
    takeaway: size,
    legend: size,
    tick: size,
  }),
  stroke: z.strictObject({
    node: num(0.5, 6),
    edge: num(0.5, 6),
    highlight: num(0.5, 6),
    zone: num(0.5, 6),
    unresolvedDash: z.string().regex(/^\d+( \d+)*$/),
  }),
  // `shape.node` is the name of the default node shape; the look bundles are explicit tokens below
  shape: z.strictObject({ node: z.enum(['rect', 'pill']) }),
  node: z.strictObject({ fill: z.enum(['solid', 'outline']) }),
  group: z.strictObject({ title: z.enum(['inline', 'band']) }),
  tile: z.strictObject({ stroke: z.enum(['page', 'outline']) }),
  radius: z.strictObject({ node: num(0, 24), zone: num(0, 24), edgeCorner: num(0, 24) }),
  layout: z.strictObject({
    grid: z.union([z.literal(0), z.literal(4), z.literal(8)]),
    groupPad: num(0, 64),
    groupHead: num(0, 64),
    nodeGap: num(0, 64),
    minNodeHeight: num(0, 64),
    pillPad: num(0, 64),
    preferElk: z.boolean(),
  }),
  halo: z.strictObject({ opacity: num(0, 1) }),
  shadow: z.literal('none'),
  icon: z.literal('none'),
  arrow: z.enum(['filled', 'open']),
});

/** One variant: a complete set of tokens. A `tone:` reference must name a tone of this variant (at most 12 tones). */
export const TokensSchema = TokensObject.superRefine((t, ctx) => {
  const names = Object.keys(t.tones);
  if (names.length > 12)
    ctx.addIssue({ code: 'custom', path: ['tones'], message: 'at most 12 tones' });
  const known = new Set(names);
  const check = (v: string, path: (string | number)[]) => {
    if (v.startsWith('tone:') && !known.has(v.slice(5)))
      ctx.addIssue({ code: 'custom', path, message: `unknown tone ${v.slice(5)}` });
  };
  t.fills.kind.forEach((v, i) => check(v, ['fills', 'kind', i]));
  for (const k of ['good', 'warn', 'bad'] as const) check(t.fills.tone[k], ['fills', 'tone', k]);
  for (const [k, v] of Object.entries(t.kit)) check(v, ['kit', k]);
  check(t.colour.zoneFill, ['colour', 'zoneFill']);
  check(t.colour.unresolvedFill, ['colour', 'unresolvedFill']);
});

export const StyleSpecSchema = z.strictObject({
  id: z.string().regex(/^[a-z][a-z0-9-]{0,31}$/),
  shapeBacked: z.boolean().optional(),
  variants: z.strictObject({ light: TokensSchema, dark: TokensSchema }),
});

export type Tokens = z.infer<typeof TokensSchema>;
export type StyleSpec = z.infer<typeof StyleSpecSchema>;
export type Variant = 'light' | 'dark';

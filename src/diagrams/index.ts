// Registry of the custom diagram kinds (M6) and the pure validation entry point shared with validate_diagram.
// Pure and worker-safe (the worker imports it): no fs, no value imports of errors.ts or sandbox.ts.
import { AREA, BAR, LINE } from './chart-xy.ts';
import { FUNNEL, WATERFALL } from './chart-flow.ts';
import { HEATMAP, RADAR } from './chart-grid.ts';
import { CHORD, SANKEY } from './chart-network.ts';
import { DONUT, PIE } from './chart-pie.ts';
import { SCATTER } from './chart-scatter.ts';
import { BOXPLOT, HISTOGRAM } from './chart-stats.ts';
import { SUNBURST, TREEMAP } from './chart-tree.ts';
import { CYCLE } from './cycle.ts';
import { FISHBONE } from './fishbone.ts';
import { GANTT } from './gantt.ts';
import { MATRIX } from './comparison-matrix.ts';
import { LAYER_STACK } from './layer-stack.ts';
import { PROCESS_ID, parseProcess } from './process.ts';
import { PYRAMID } from './pyramid.ts';
import { RAILROAD } from './railroad.ts';
import { SEQUENCE } from './sequence.ts';
import { SWOT } from './swot.ts';
import { TIMELINE } from './timeline.ts';
import { TWO_BY_TWO } from './two-by-two.ts';
import { VENN } from './venn.ts';
import { noteFixup } from '../request-context.ts';
import { CANVAS_ID, parseCanvas } from './canvas.ts';
import { LIFECYCLE_ID, parseLifecycle } from './lifecycle.ts';
import { normalizeSpec } from './spec-aliases.ts';
import {
  parseSpec,
  type DiagramSvg,
  type Issue,
  type KindDef,
  type Parsed,
  type ThemeName,
} from './common.ts';

export type { DiagramSvg, Issue, ThemeName } from './common.ts';

/** Kind ids are the catalog ids. */
export const KIND_IDS = [
  'sequence',
  'fishbone',
  'swot',
  'venn',
  'comparison-matrix',
  'timeline',
  'railroad',
  'two-by-two',
  'pyramid',
  'layer-stack',
  'cycle',
  'gantt',
  'bar',
  'line',
  'area',
  'scatter',
  'pie',
  'donut',
  'histogram',
  'boxplot',
  'heatmap',
  'radar',
  'waterfall',
  'chart-funnel',
  'chart-treemap',
  'chart-sunburst',
  'sankey',
  'chord',
  LIFECYCLE_ID,
  CANVAS_ID,
  PROCESS_ID,
] as const;
export type KindId = (typeof KIND_IDS)[number];

const KINDS = new Map<string, KindDef<never>>(
  [
    SEQUENCE,
    FISHBONE,
    SWOT,
    VENN,
    MATRIX,
    TIMELINE,
    RAILROAD,
    TWO_BY_TWO,
    PYRAMID,
    LAYER_STACK,
    CYCLE,
    GANTT,
    BAR,
    LINE,
    AREA,
    SCATTER,
    PIE,
    DONUT,
    HISTOGRAM,
    BOXPLOT,
    HEATMAP,
    RADAR,
    WATERFALL,
    FUNNEL,
    TREEMAP,
    SUNBURST,
    SANKEY,
    CHORD,
  ].map((k) => [k.id, k as unknown as KindDef<never>]),
);

/** Kinds with their own parse and their own render tool (lowered to a Graph IR or a canvas spec, or drawn by their own worker): not drawn by the kit. */
const LOWERED = new Map<string, (spec: unknown) => Parsed<unknown>>([
  [LIFECYCLE_ID, parseLifecycle],
  [CANVAS_ID, parseCanvas],
  [PROCESS_ID, parseProcess],
]);

export type Validation =
  { valid: true; kind: KindId; spec: unknown } | { valid: false; kind: string; issues: Issue[] };

/**
 * Validate a custom-diagram spec without drawing it: strict schema (unknown keys, bad types, control characters,
 * unknown references), size limits, and layout-dependent limits. Issues carry path/expected/got.
 */
export function validateCustomDiagram(kind: string, spec: unknown): Validation {
  const lowered = typeof kind === 'string' ? LOWERED.get(kind) : undefined;
  if (lowered) {
    const p = lowered(spec);
    return p.ok
      ? { valid: true, kind: kind as KindId, spec: p.spec }
      : { valid: false, kind, issues: p.issues };
  }
  const def =
    typeof kind === 'string' ? (KINDS.get(kind) as KindDef<unknown> | undefined) : undefined;
  if (!def)
    return {
      valid: false,
      kind,
      issues: [
        {
          path: 'kind',
          expected: `one of: ${KIND_IDS.join(', ')}`,
          got:
            typeof kind !== 'string'
              ? typeof kind
              : kind.length > 80
                ? `${kind.slice(0, 80)}…`
                : kind,
        },
      ],
    };
  // slips agents actually make are read as intended before the strict validation (and noted in the call's record)
  const read = normalizeSpec(kind as string, spec);
  for (const code of read.fixups) noteFixup(code);
  const parsed = def.parse ? def.parse(read.spec) : parseSpec(def.schema, read.spec, def.maxDepth);
  if (!parsed.ok) return { valid: false, kind, issues: parsed.issues };
  const extra = def.check?.(parsed.spec) ?? [];
  if (extra.length) return { valid: false, kind, issues: extra.slice(0, 50) };
  return { valid: true, kind: kind as KindId, spec: parsed.spec };
}

/** Validate and draw. Throws a plain Error when the spec is invalid (callers validate first for structured errors). */
export function drawDiagram(kind: string, spec: unknown, theme: ThemeName): DiagramSvg {
  if (LOWERED.has(kind))
    throw new Error(`${kind} has its own render path in render_diagram, not the kit`);
  const v = validateCustomDiagram(kind, spec);
  if (!v.valid)
    throw new Error(`invalid ${kind} spec: ${v.issues[0]?.path}: ${v.issues[0]?.expected}`);
  const def = KINDS.get(kind) as KindDef<unknown>;
  return def.render(v.spec, theme);
}

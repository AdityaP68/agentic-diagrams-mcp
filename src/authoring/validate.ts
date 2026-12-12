// validate_diagram for every authoring kind: a Graph IR, a custom diagram spec, data-structure and trace
// parameters, or a Mermaid-exportable spec. Never draws and never writes.
import {
  INCOMPLETE_CODE,
  INCOMPLETE_HINT,
  runChecks,
  summarize,
  type CheckInput,
  type Finding,
  type Rule,
  type Summary,
} from '../checks/engine.ts';
import type { Config } from '../config.ts';
import { canvasChecks, canvasStats, canvasSummary } from '../diagrams/canvas-checks.ts';
import { CANVAS_ID, type CanvasSpec } from '../diagrams/canvas.ts';
import type { Matrix } from '../diagrams/comparison-matrix.ts';
import { validateCustomDiagram, KIND_IDS } from '../diagrams/index.ts';
import { lifecycleChecks, lifecycleStats } from '../diagrams/lifecycle-checks.ts';
import { LIFECYCLE_ID, type LifecycleSpec } from '../diagrams/lifecycle.ts';
import { matrixChecks } from '../diagrams/matrix-checks.ts';
import { pairsTitleCut } from '../diagrams/matrix-layout.ts';
import type { Panel } from '../diagrams/panels.ts';
import { checkDeadline, processChecks, processStats } from '../diagrams/process-checks.ts';
import { lowerProcess } from '../diagrams/process-lower.ts';
import { PROCESS_ID, type ProcessSpec } from '../diagrams/process.ts';
import { sequenceChecks } from '../diagrams/sequence-checks.ts';
import type { Sequence } from '../diagrams/sequence-spec.ts';
import { buildStructure } from '../ds/build/index.ts';
import { ModelError } from '../ds/common.ts';
import {
  DS_KINDS,
  TRACE_KINDS,
  fromModelError,
  parseDsParams,
  parseTraceParams,
  type DsKind,
  type TraceKind,
} from '../ds/schema.ts';
import { buildTrace } from '../ds/trace/index.ts';
import { DiagramError } from '../errors.ts';
import { MERMAID_TYPES, exportMermaid, type MermaidTypeId } from '../mermaid/index.ts';
import { panelTextCuts } from '../render/draw/panels.ts';
import { invalidSpec } from '../tools/m6.ts';
import { parseGraph } from '../tools/context.ts';

export const AUTHORING_KINDS: readonly string[] = [
  'graph',
  ...KIND_IDS,
  ...DS_KINDS.map((k) => (k === 'graph' ? 'ds:graph' : k)),
  ...TRACE_KINDS,
  ...MERMAID_TYPES.map((t) => `mermaid:${t}`),
];

/** validate_diagram lists at most this many check items; `total` and `counts` still count every finding. */
const VALIDATE_ITEMS = 100;

export type Verdict = Record<string, unknown> & { valid: boolean };

/** What the `text-cut` rule reads: the spec's side panels and whether its pairs title is cut. */
interface TextCutInput extends CheckInput {
  panels: readonly Panel[];
  pairsCut: boolean;
  /** Absolute time (ms) after which the panel dry run stops. */
  deadline: number;
  /** Set by the rule when the dry run stopped at the deadline. */
  stopped: boolean;
}

/** Most `text-cut` findings one call may emit (spec caps give at most about 300 texts). */
const TEXT_CUT_CAP = 1000;

/** One rule: every side-panel text, and the matrix pairs title, that the renderer cuts with an ellipsis. */
const TEXT_CUT_RULES: readonly Rule<TextCutInput>[] = [
  {
    code: 'text-cut',
    severity: 'warn',
    hint: 'This text is wider than the space the renderer gives it and will be cut with an ellipsis; shorten it.',
    run(input, emit) {
      if (input.pairsCut) emit('pairs.title');
      // a real clock check before each panel (the engine's own tick reads the clock only every 1,024 calls)
      const r = panelTextCuts(input.panels, () => Date.now() >= input.deadline);
      for (const path of r.paths) emit(path);
      if (!r.complete) input.stopped = true;
    },
  },
];

/**
 * The kind's findings plus the `text-cut` findings, summarized once (one sort, one cap), within one deadline slice.
 * Panel texts and the pairs title are decided by the renderer's own functions; no spec text reaches a finding.
 */
function withTextCuts(
  own: (deadline: number) => Finding[],
  spec: { panels?: readonly Panel[] | undefined },
  pairsCut: () => boolean,
  config: Config,
): Summary {
  const deadline = checkDeadline(config.limits.timeoutMs);
  const found = own(deadline);
  const panels = spec.panels ?? [];
  const input: TextCutInput = { panels, pairsCut: pairsCut(), deadline, stopped: false };
  const cuts = runChecks(TEXT_CUT_RULES, input, { deadline, cap: TEXT_CUT_CAP });
  const all = [...found, ...cuts];
  // a stopped run reports `checks-incomplete` once, whichever part stopped
  if (input.stopped && !all.some((f) => f.code === INCOMPLETE_CODE))
    all.push({ code: INCOMPLETE_CODE, severity: 'info', path: '(root)', hint: INCOMPLETE_HINT });
  const seen = all.filter((f) => f.code === INCOMPLETE_CODE);
  return summarize(
    seen.length > 1 ? [...all.filter((f) => f.code !== INCOMPLETE_CODE), seen[0]!] : all,
    VALIDATE_ITEMS,
  );
}

/** Issue paths are relative to `source`: drop the `spec.` / `params.` prefix the builders use internally. */
function relativeToSource(e: unknown): never {
  if (e instanceof DiagramError) {
    const fix = (p: string | undefined): string | undefined =>
      p === undefined ? p : p.replace(/^(?:spec|params)(?:\.|(?=\[)|$)/, '') || '(root)';
    throw new DiagramError(
      e.code,
      e.message,
      { ...e.detail, ...(e.detail.path !== undefined ? { path: fix(e.detail.path)! } : {}) },
      e.issues.map((i) => (i.path !== undefined ? { ...i, path: fix(i.path)! } : i)),
    );
  }
  throw e;
}

export function validateAuthoring(kind: string, source: unknown, config: Config): Verdict {
  try {
    return validateUnscoped(kind, source, config);
  } catch (e) {
    return relativeToSource(e);
  }
}

function validateUnscoped(kind: string, source: unknown, config: Config): Verdict {
  // `graph` alone is the Graph IR; the data structure of the same name is `ds:graph` (`ds:<kind>` works for all)
  if (kind.startsWith('ds:') && (DS_KINDS as readonly string[]).includes(kind.slice(3)))
    return validateDs(kind.slice(3), source);
  if (kind === 'graph') {
    const g = parseGraph(source, config);
    const unresolved =
      g.nodes.filter((n) => n.unresolved).length + g.edges.filter((e) => e.unresolved).length;
    return {
      valid: true,
      nodes: g.nodes.length,
      edges: g.edges.length,
      groups: g.groups.length,
      unresolved,
    };
  }
  if ((KIND_IDS as readonly string[]).includes(kind)) {
    const v = validateCustomDiagram(kind, source);
    if (!v.valid) throw invalidSpec(kind, v.issues);
    if (kind === LIFECYCLE_ID) {
      const spec = v.spec as LifecycleSpec;
      const checks = lifecycleChecks(spec, VALIDATE_ITEMS, config.limits.timeoutMs);
      return { valid: checks.counts.error === 0, kind, stats: lifecycleStats(spec), checks };
    }
    if (kind === CANVAS_ID) {
      const spec = v.spec as CanvasSpec;
      // spec phase only, contrast against the light theme (a patch form was refused by the parse, at `base`)
      const checks = canvasSummary(canvasChecks(spec, 'light'), VALIDATE_ITEMS);
      return { valid: checks.counts.error === 0, kind, stats: canvasStats(spec), checks };
    }
    if (kind === PROCESS_ID) {
      const spec = v.spec as ProcessSpec;
      // process rules and panel text cuts only: the canvas layout findings need a drawing
      const checks = withTextCuts(
        (deadline) => processChecks(spec, { deadline }),
        spec,
        () => false,
        config,
      );
      const stats = processStats(spec);
      // with `layout`, the bands and link pairs of the lowering (pure, no drawing, so no crossing count)
      const wrapped = spec.layout === undefined ? undefined : lowerProcess(spec).wrap;
      const wrap =
        wrapped === undefined
          ? {}
          : { bands: wrapped.bands, links: wrapped.links, linkFlows: [...wrapped.linkFlow] };
      return { valid: checks.counts.error === 0, kind, stats: { ...stats, ...wrap }, checks };
    }
    if (kind === 'sequence') {
      const spec = v.spec as Sequence;
      const checks = withTextCuts(
        (deadline) => sequenceChecks(spec, { deadline }),
        spec,
        () => false,
        config,
      );
      return { valid: checks.counts.error === 0, kind, checks };
    }
    if (kind === 'comparison-matrix') {
      const spec = v.spec as Matrix;
      const checks = withTextCuts(
        (deadline) => matrixChecks(spec, { deadline }),
        spec,
        () => pairsTitleCut(spec),
        config,
      );
      return { valid: checks.counts.error === 0, kind, checks };
    }
    return { valid: true, kind };
  }
  try {
    if ((DS_KINDS as readonly string[]).includes(kind)) return validateDs(kind, source);
    if ((TRACE_KINDS as readonly string[]).includes(kind)) {
      const built = buildTrace(kind, parseTraceParams(kind as TraceKind, source));
      return { valid: true, kind, warnings: warningsOf(built) };
    }
  } catch (e) {
    if (e instanceof ModelError) throw fromModelError(e);
    throw e;
  }
  if (kind.startsWith('mermaid:')) {
    const type = kind.slice('mermaid:'.length);
    if ((MERMAID_TYPES as readonly string[]).includes(type)) {
      const r = exportMermaid({ type: type as MermaidTypeId, spec: source, config });
      return {
        valid: r.validate.ok,
        kind,
        issues: r.validate.issues,
        warnings: r.warnings,
        truncated: r.truncated,
      };
    }
  }
  throw new DiagramError('INVALID_INPUT', `unknown kind "${kind.slice(0, 80)}"`, {
    path: 'kind',
    expected: `one of: ${AUTHORING_KINDS.slice(0, 12).join(', ')}, ... (diagram_catalog lists them per diagram type)`,
  });
}

function validateDs(kind: string, source: unknown): Verdict {
  try {
    const built = buildStructure(kind, parseDsParams(kind as DsKind, source));
    return { valid: true, kind, warnings: warningsOf(built) };
  } catch (e) {
    if (e instanceof ModelError) throw fromModelError(e);
    throw e;
  }
}

function warningsOf(built: unknown): string[] {
  const w = (built as { warnings?: unknown }).warnings;
  if (Array.isArray(w)) return w.map(String).slice(0, 20);
  const list = (w as { list?: unknown } | undefined)?.list;
  return Array.isArray(list) ? list.map(String).slice(0, 20) : [];
}

// validate_diagram for every authoring kind: a Graph IR, a custom diagram spec, data-structure and trace
// parameters, or a Mermaid-exportable spec. Never draws and never writes.
import type { Config } from '../config.ts';
import { canvasChecks, canvasStats, canvasSummary } from '../diagrams/canvas-checks.ts';
import { CANVAS_ID, type CanvasSpec } from '../diagrams/canvas.ts';
import type { Matrix } from '../diagrams/comparison-matrix.ts';
import { validateCustomDiagram, KIND_IDS } from '../diagrams/index.ts';
import { lifecycleChecks, lifecycleStats } from '../diagrams/lifecycle-checks.ts';
import { LIFECYCLE_ID, type LifecycleSpec } from '../diagrams/lifecycle.ts';
import { matrixSummary } from '../diagrams/matrix-checks.ts';
import { processStats, processSummary } from '../diagrams/process-checks.ts';
import { chooseBands } from '../diagrams/process-lower.ts';
import { PROCESS_ID, type ProcessSpec } from '../diagrams/process.ts';
import { sequenceSummary } from '../diagrams/sequence-checks.ts';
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
      // process rules only: the canvas layout findings need a drawing
      const checks = processSummary(spec, VALIDATE_ITEMS, config.limits.timeoutMs);
      const stats = processStats(spec);
      // with `layout`, the band count of the estimate (no drawing, so no link count)
      const wrap =
        spec.layout === undefined
          ? {}
          : {
              bands: chooseBands(stats.columns, stats.lanes, spec.layout.maxAspect).bands,
            };
      return { valid: checks.counts.error === 0, kind, stats: { ...stats, ...wrap }, checks };
    }
    if (kind === 'sequence') {
      const checks = sequenceSummary(v.spec as Sequence, VALIDATE_ITEMS, config.limits.timeoutMs);
      return { valid: checks.counts.error === 0, kind, checks };
    }
    if (kind === 'comparison-matrix') {
      const checks = matrixSummary(v.spec as Matrix, VALIDATE_ITEMS, config.limits.timeoutMs);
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

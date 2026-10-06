// validate_diagram for every authoring kind: a Graph IR, a custom diagram spec, data-structure and trace
// parameters, or a Mermaid-exportable spec. Never draws and never writes.
import type { Config } from '../config.ts';
import { validateCustomDiagram, KIND_IDS } from '../diagrams/index.ts';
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
  ...DS_KINDS,
  ...TRACE_KINDS,
  ...MERMAID_TYPES.map((t) => `mermaid:${t}`),
];

export type Verdict = Record<string, unknown> & { valid: boolean };

export function validateAuthoring(kind: string, source: unknown, config: Config): Verdict {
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
    return { valid: true, kind };
  }
  try {
    if ((DS_KINDS as readonly string[]).includes(kind)) {
      const built = buildStructure(kind, parseDsParams(kind as DsKind, source));
      return { valid: true, kind, warnings: warningsOf(built) };
    }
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
    expected: `one of: ${AUTHORING_KINDS.slice(0, 12).join(', ')}, ... (get_syntax_guide lists them per diagram type)`,
  });
}

function warningsOf(built: unknown): string[] {
  const w = (built as { warnings?: unknown }).warnings;
  if (Array.isArray(w)) return w.map(String).slice(0, 20);
  const list = (w as { list?: unknown } | undefined)?.list;
  return Array.isArray(list) ? list.map(String).slice(0, 20) : [];
}

// Task class of a call (what kind of job the tool does) and the size band of a graph.
import type { SizeBand, TaskClass } from './types.ts';

const CLASSES = new Map<string, TaskClass>([
  ['analyze_imports', 'code-structure'],
  ['analyze_calls', 'code-structure'],
  ['analyze_types', 'code-structure'],
  ['analyze_filesystem', 'code-structure'],
  ['analyze_infra', 'infra-config'],
  ['analyze_schema', 'infra-config'],
  ['analyze_openapi', 'infra-config'],
  ['analyze_bpmn', 'infra-config'],
  ['analyze_git', 'git-history'],
  ['transform_graph', 'graph-transform'],
  ['query_graph', 'graph-transform'],
  ['render_diagram', 'hand-drawn'],
  ['render_graph', 'hand-drawn'],
  ['render_data_structure', 'data-structure'],
  ['render_algorithm_trace', 'algorithm-trace'],
  ['export_mermaid', 'export-validate'],
  ['validate_diagram', 'export-validate'],
  ['diagram_catalog', 'catalog'],
]);

/** Classes that count as producing a diagram (everything except other, catalog and export-validate). */
export const DIAGRAM_CLASSES: ReadonlySet<TaskClass> = new Set<TaskClass>([
  'code-structure',
  'infra-config',
  'git-history',
  'graph-transform',
  'hand-drawn',
  'data-structure',
  'algorithm-trace',
]);

/** Class by tool name; only `mcp__<server>__<tool>` names can be classified. */
export function classOf(tool: string): TaskClass {
  if (typeof tool !== 'string' || !tool.startsWith('mcp__')) return 'other';
  const i = tool.lastIndexOf('__');
  if (i <= 4) return 'other';
  return CLASSES.get(tool.slice(i + 2)) ?? 'other';
}

export function sizeBand(nodes: number | null): SizeBand {
  if (nodes === null || !Number.isFinite(nodes)) return 'unknown';
  return nodes <= 50 ? 'small' : nodes <= 500 ? 'medium' : 'large';
}

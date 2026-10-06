// Tools owned by milestone M4: the import-graph analyzer and the graph query/transform tools.
import type { ToolContext } from './context.ts';
import { register as analyzeImports } from './analyze-imports.ts';
import { register as queryGraph } from './query-graph.ts';
import { register as transformGraph } from './transform-graph.ts';

export function register(ctx: ToolContext): void {
  analyzeImports(ctx);
  queryGraph(ctx);
  transformGraph(ctx);
}

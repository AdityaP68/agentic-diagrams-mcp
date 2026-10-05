// Tool registry. Milestone-owned files (m5, m6, m8, ...) are registered here; each milestone edits only its own file.
import type { ToolContext } from './context.ts';
import { register as analyzeFilesystem } from './analyze-filesystem.ts';
import { register as listDiagramTypes } from './list-diagram-types.ts';
import { register as m5 } from './m5.ts';
import { register as m6 } from './m6.ts';
import { register as m8 } from './m8.ts';
import { register as renderGraph } from './render-graph.ts';
import { register as validateDiagram } from './validate-diagram.ts';

export function registerAll(ctx: ToolContext): void {
  for (const register of [
    listDiagramTypes,
    validateDiagram,
    renderGraph,
    analyzeFilesystem,
    m5,
    m6,
    m8,
  ]) {
    register(ctx);
  }
}

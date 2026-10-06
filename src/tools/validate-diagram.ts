import { z } from 'zod';
import { validateAuthoring } from '../authoring/validate.ts';
import { ok } from '../errors.ts';
import { safe, type ToolContext } from './context.ts';

export function register(ctx: ToolContext): void {
  const { server, config } = ctx;

  server.registerTool(
    'validate_diagram',
    {
      title: 'Validate diagram input',
      description:
        'Check diagram input without drawing or writing anything. kind "graph": a Graph IR document. A custom diagram id (sequence, fishbone, swot, venn, comparison-matrix, timeline, railroad, two-by-two, pyramid, cycle, gantt): the render_diagram spec. A data structure or algorithm trace id (bst, heap, dp-table, ...): the render_data_structure / render_algorithm_trace params. "mermaid:<type>" (flowchart, class-diagram, kanban, ...): the export_mermaid spec. Returns structured issues with path, expected and got so the input can be fixed in one more try. get_syntax_guide gives the right kind and a valid example for a diagram type.',
      inputSchema: {
        kind: z
          .string()
          .min(1)
          .max(80)
          .describe(
            'graph | a custom diagram id | a data-structure or trace id | mermaid:<type> (see get_syntax_guide)',
          ),
        source: z
          .unknown()
          .describe(
            'The document: a Graph IR object { version: 1, nodes, edges, groups? }, a custom diagram spec, structure params, or a Mermaid spec',
          ),
      },
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    },
    safe(({ kind, source }) => ok(validateAuthoring(kind, source, config))),
  );
}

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
        'Check diagram input without drawing or writing: kind graph (Graph IR), a custom diagram id (render_diagram spec), a data-structure or trace id (params), or mermaid:<type> (export_mermaid spec). Returns structured issues with path, expected and got. diagram_catalog gives the right kind and a valid example per type.',
      inputSchema: {
        kind: z
          .string()
          .min(1)
          .max(80)
          .describe(
            'graph | a custom diagram id | a data-structure or trace id | mermaid:<type> (see diagram_catalog)',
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

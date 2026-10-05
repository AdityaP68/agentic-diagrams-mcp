import { z } from 'zod';
import { CATALOG, NOT_SUPPORTED } from '../catalog.ts';
import { ok } from '../errors.ts';
import { safe, type ToolContext } from './context.ts';

export function register(ctx: ToolContext): void {
  const { server } = ctx;

  server.registerTool(
    'list_diagram_types',
    {
      title: 'List diagram types',
      description:
        'List supported diagram types with engine (G Graphviz/ELK, C custom SVG, V Vega-Lite, M Mermaid text) and status (planned/supported), plus what is explicitly not supported.',
      inputSchema: {
        category: z
          .string()
          .max(64)
          .optional()
          .describe('Filter by category, e.g. "data-structure"'),
        status: z.enum(['planned', 'supported']).optional(),
      },
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    },
    safe(({ category, status }) => {
      const types = CATALOG.filter(
        (c) => (!category || c.category === category) && (!status || c.status === status),
      );
      return ok({ count: types.length, types, notSupported: NOT_SUPPORTED });
    }),
  );
}

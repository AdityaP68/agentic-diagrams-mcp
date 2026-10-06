import { z } from 'zod';
import { CATALOG, NOT_SUPPORTED } from '../catalog.ts';
import { PLANNED, SUPPORT } from '../catalog-tools.ts';
import { ok } from '../errors.ts';
import { safe, type ToolContext } from './context.ts';

export function register(ctx: ToolContext): void {
  const { server } = ctx;

  server.registerTool(
    'list_diagram_types',
    {
      title: 'List diagram types',
      description:
        'List diagram types with engine (G Graphviz/ELK, C custom SVG, V Vega-Lite, M Mermaid text), status (planned/supported) and, for supported types, the tool that draws it and the syntax guide id (get_syntax_guide); planned types say why and when. Also lists what is explicitly not supported.',
      inputSchema: {
        category: z
          .string()
          .max(64)
          .optional()
          .describe('Filter by category, e.g. "data-structure"'),
        status: z.enum(['planned', 'supported']).optional(),
        tool: z
          .string()
          .max(64)
          .optional()
          .describe('Only types this tool draws, e.g. "analyze_imports" or "render_diagram"'),
      },
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    },
    safe(({ category, status, tool }) => {
      const types = CATALOG.filter(
        (c) =>
          (!category || c.category === category) &&
          (!status || c.status === status) &&
          (!tool || SUPPORT[c.id]?.tools.includes(tool)),
      ).map((c) => {
        const s = SUPPORT[c.id];
        const p = PLANNED[c.id];
        return {
          ...c,
          ...(s ? { tools: s.tools, guide: c.id, ...(s.note ? { note: s.note } : {}) } : {}),
          ...(!s && p ? { reason: p.reason, plannedFor: p.plannedFor } : {}),
        };
      });
      return ok({ count: types.length, types, notSupported: NOT_SUPPORTED });
    }),
  );
}

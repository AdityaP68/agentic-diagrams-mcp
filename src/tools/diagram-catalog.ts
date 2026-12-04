// diagram_catalog: what can be drawn (list) and how to ask for one type (guide). One tool for both views of the
// same catalog (M9; replaces list_diagram_types and get_syntax_guide).
import { z } from 'zod';
import { guideFor } from '../authoring/guides.ts';
import { CATALOG, NOT_SUPPORTED } from '../catalog.ts';
import { PLANNED, SUPPORT } from '../catalog-tools.ts';
import { ok } from '../errors.ts';
import { safe, type ToolContext } from './context.ts';

export function register(ctx: ToolContext): void {
  const { server } = ctx;

  server.registerTool(
    'diagram_catalog',
    {
      title: 'Diagram catalog and syntax guide',
      description:
        'Without type: list diagram types (filter by category, status, tool) with the tool that draws each and whether it is supported or planned (with the reason). With a type: its syntax guide, a valid example, the tool to call and the kind for validate_diagram (variant "mermaid" for the Mermaid text form). Planned types return NOT_IMPLEMENTED.',
      inputSchema: {
        type: z
          .string()
          .min(1)
          .max(80)
          .optional()
          .describe('Catalog id, e.g. "swot", "bst", "import-graph"'),
        variant: z.literal('mermaid').optional().describe('Mermaid text form of the type'),
        category: z.string().max(64).optional().describe('List filter, e.g. "data-structure"'),
        status: z.enum(['planned', 'supported']).optional().describe('List filter'),
        tool: z.string().max(64).optional().describe('List filter: types this tool draws'),
      },
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    },
    safe(({ type, variant, category, status, tool }) => {
      if (type) return ok({ ...guideFor(type, variant) });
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
          ...(s
            ? {
                tools: s.tools,
                ...(s.note ? { note: s.note } : {}),
                ...(s.inline ? { inline: s.inline } : {}),
                ...(s.noInline ? { noInline: s.noInline } : {}),
              }
            : {}),
          ...(!s && p ? { reason: p.reason, plannedFor: p.plannedFor } : {}),
        };
      });
      return ok({ count: types.length, types, notSupported: NOT_SUPPORTED });
    }),
  );
}

// Tools owned by milestone M9: get_syntax_guide and render_batch.
import { z } from 'zod';
import { guideFor, guideIndex } from '../authoring/guides.ts';
import { DiagramError, ok, toToolResult } from '../errors.ts';
import { renderGraph } from '../render/index.ts';
import { parseGraph, safe, type ToolContext } from './context.ts';

const MAX_BATCH = 12;

export function register(ctx: ToolContext): void {
  const { server, config, sandbox } = ctx;

  server.registerTool(
    'get_syntax_guide',
    {
      title: 'Get syntax guide',
      description:
        'Syntax guide for one diagram type (a catalog id from list_diagram_types): which tool draws it, the input format with a valid example, limits and quirks, and the kind to pass to validate_diagram. Without a type, lists the guides and the types each covers. Types that are not supported yet return NOT_IMPLEMENTED with the reason.',
      inputSchema: {
        type: z.string().min(1).max(80).optional().describe('Catalog id, e.g. "swot" or "bst"'),
        variant: z
          .literal('mermaid')
          .optional()
          .describe('The Mermaid text form (export_mermaid) of a type that has both forms'),
      },
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    },
    safe(({ type, variant }) => {
      if (!type) return ok({ guides: guideIndex() });
      return ok({ ...guideFor(type, variant) });
    }),
  );

  const item = z.strictObject({
    graph: z.unknown().describe('Graph IR document'),
    name: z
      .string()
      .regex(/^[A-Za-z0-9._-]{1,48}$/)
      .optional(),
    engine: z.enum(['auto', 'graphviz', 'elk']).default('auto'),
    format: z.enum(['svg', 'png', 'both']).default('both'),
    theme: z.enum(['light', 'dark']).default('light'),
    rankdir: z.enum(['TB', 'LR', 'BT', 'RL']).default('TB'),
  });

  server.registerTool(
    'render_batch',
    {
      title: 'Render several graphs',
      description: `Render up to ${MAX_BATCH} Graph IR documents in one call (same engines, caps and file naming as render_graph) under one time budget. Each item succeeds or fails on its own: a bad document gives its own structured error and nothing is written for it. Returns paths and stats per item, no pictures.`,
      inputSchema: {
        items: z.array(item).min(1).max(MAX_BATCH),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    safe(async ({ items }) => {
      const t0 = Date.now();
      const total = config.limits.timeoutMs;
      const results: Record<string, unknown>[] = [];
      for (const [i, it] of items.entries()) {
        try {
          const early = total - (Date.now() - t0);
          if (early <= 0)
            throw new DiagramError('TIMEOUT', 'the batch time budget is spent before this item', {
              path: `items[${i}]`,
              hint: 'send fewer or smaller graphs per call',
            });
          const g = parseGraph(it.graph, config);
          // the budget left AFTER parsing and validating this item
          const remaining = total - (Date.now() - t0);
          const r = await renderGraph(
            g,
            {
              engine: it.engine,
              format: it.format,
              theme: it.theme,
              rankdir: it.rankdir,
              ...(it.name ? { name: it.name } : {}),
              preview: false,
              timeoutMs: remaining,
            },
            sandbox,
          );
          results.push({ index: i, ok: true, engine: r.engine, files: r.files, stats: r.stats });
        } catch (e) {
          results.push({ index: i, ok: false, error: toToolResult(e).structuredContent?.error });
        }
      }
      return ok({
        count: items.length,
        succeeded: results.filter((r) => r.ok).length,
        results,
        durationMs: Date.now() - t0,
      });
    }),
  );
}

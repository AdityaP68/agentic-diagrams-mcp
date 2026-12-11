import { z } from 'zod';
import { loadGraph } from '../graph/io.ts';
import { renderDressed } from '../graph/render.ts';
import { DiagramError, ok, toToolResult } from '../errors.ts';
import { throwIfCancelled } from '../request-context.ts';
import type { Graph } from '../ir/schema.ts';
import { assertGraphLimits, safe, parseGraph, type ToolContext } from './context.ts';

const MAX_ITEMS = 12;
const Name = z.string().regex(/^[A-Za-z0-9._-]{1,48}$/);
const Engine = z.enum(['auto', 'graphviz', 'elk']);
const Format = z.enum(['svg', 'png', 'both']);
const Theme = z.enum(['light', 'dark']);
const Rankdir = z.enum(['TB', 'LR', 'BT', 'RL']);

export function register(ctx: ToolContext): void {
  const { server, config, sandbox } = ctx;

  const load = (src: { graph?: unknown; graphFile?: string }): Graph => {
    if (src.graphFile !== undefined) {
      // a saved file obeys the configured limits too (query and transform keep the hard IR cap: reducing a big
      // analyzer graph is their job)
      const g = loadGraph({ graphFile: src.graphFile }, sandbox);
      assertGraphLimits(g, config);
      return g;
    }
    return parseGraph(src.graph, config);
  };

  server.registerTool(
    'render_graph',
    {
      title: 'Render a graph',
      description:
        'Render a Graph IR to SVG and/or PNG with Graphviz (flat graphs) or ELK (grouped graphs) into the output directory, next to the saved source; returns file paths, stats and a small PNG preview. Give exactly one of: graph (inline IR), graphFile (an IR saved by an analyzer or transform_graph) or items (up to 12 graphs; each succeeds or fails alone, no previews). Deterministic.',
      inputSchema: {
        graph: z
          .unknown()
          .optional()
          .describe(
            'Graph IR: { version: 1, nodes: [{ id, label?, group? }], edges: [{ source, target, label? }], groups?: [{ id, label }], draw? (title, takeaway, legend, notes; node draw incl. shape, role, tone, compartments; edge draw incl. head, tail, endLabels): see diagram_catalog graph-ir }',
          ),
        graphFile: z.string().min(1).max(200).optional().describe('Name of a saved IR file'),
        items: z
          .array(
            z.strictObject({
              graph: z.unknown().optional(),
              graphFile: z.string().min(1).max(200).optional(),
              name: Name.optional(),
              engine: Engine.optional(),
              format: Format.optional(),
              theme: Theme.optional(),
              rankdir: Rankdir.optional(),
            }),
          )
          .min(1)
          .max(MAX_ITEMS)
          .optional()
          .describe('Batch: per-item options override the top-level ones'),
        engine: Engine.default('auto').describe(
          'auto: ELK when groups and edges exist, else Graphviz',
        ),
        format: Format.default('both'),
        theme: Theme.default('light'),
        rankdir: Rankdir.default('TB'),
        name: Name.optional(),
        preview: z
          .boolean()
          .default(true)
          .describe('Include a small inline PNG (single graph only)'),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    safe(async ({ graph, graphFile, items, engine, format, theme, rankdir, name, preview }) => {
      const given = [graph !== undefined, graphFile !== undefined, items !== undefined].filter(
        Boolean,
      ).length;
      if (given !== 1)
        throw new DiagramError('INVALID_INPUT', 'give exactly one of graph, graphFile or items', {
          path: given === 0 ? 'graph' : 'items',
          expected: 'exactly one of graph, graphFile, items',
        });

      if (items) {
        const t0 = Date.now();
        const total = config.limits.timeoutMs;
        const results: Record<string, unknown>[] = [];
        for (const [i, it] of items.entries()) {
          throwIfCancelled(); // outside the per-item catch: a cancelled batch stops, it does not report 12 failures
          try {
            if (total - (Date.now() - t0) <= 0)
              throw new DiagramError('TIMEOUT', 'the batch time budget is spent before this item', {
                path: `items[${i}]`,
                hint: 'send fewer or smaller graphs per call',
              });
            if ((it.graph !== undefined) === (it.graphFile !== undefined))
              throw new DiagramError('INVALID_INPUT', 'give exactly one of graph or graphFile', {
                path: `items[${i}]`,
                expected: 'exactly one of graph, graphFile',
              });
            const g = load(it);
            const itemName = it.name ?? name;
            // the render gets the batch budget left AFTER parsing, validating and dressing this item
            const { result: r, rows } = await renderDressed(
              g,
              {
                engine: it.engine ?? engine,
                format: it.format ?? format,
                theme: it.theme ?? theme,
                rankdir: it.rankdir ?? rankdir,
                ...(itemName ? { name: itemName } : {}),
                preview: false,
              },
              t0 + total,
              sandbox,
            );
            results.push({
              index: i,
              ok: true,
              engine: r.engine,
              files: r.files,
              stats: r.stats,
              ...(rows ? { rows } : {}),
            });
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
      }

      const g = load({ graph, graphFile });
      // the dress step spends the render's budget (the render gets what is left)
      const { result: r, rows } = await renderDressed(
        g,
        { engine, format, theme, rankdir, ...(name ? { name } : {}), preview },
        Date.now() + config.limits.timeoutMs,
        sandbox,
      );
      const structured = {
        engine: r.engine,
        files: r.files,
        stats: r.stats,
        ...(rows ? { rows } : {}),
        ...(r.stats.truncatedLabels > 0 || (r.stats.unattachedLabels ?? 0) > 0
          ? {
              warnings: [
                ...(r.stats.truncatedLabels > 0
                  ? [
                      `${r.stats.truncatedLabels} label(s) were shortened with an ellipsis to fit their boxes; the full text is in the Graph IR you gave`,
                    ]
                  : []),
                ...((r.stats.unattachedLabels ?? 0) > 0
                  ? [
                      `${r.stats.unattachedLabels} edge label(s) found no place clear of the other lines and are drawn nearest their own arrow`,
                    ]
                  : []),
              ],
            }
          : {}),
        ...(r.preview ? { preview: { width: r.preview.width, height: r.preview.height } } : {}),
      };
      const result = ok(structured);
      if (r.preview)
        result.content.push({
          type: 'image',
          data: Buffer.from(r.preview.png).toString('base64'),
          mimeType: 'image/png',
        });
      return result;
    }),
  );
}

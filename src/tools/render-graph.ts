import { z } from 'zod';
import { ok } from '../errors.ts';
import { renderGraph } from '../render/index.ts';
import { safe, parseGraph, type ToolContext } from './context.ts';

export function register(ctx: ToolContext): void {
  const { server, config, sandbox } = ctx;

  server.registerTool(
    'render_graph',
    {
      title: 'Render a graph',
      description:
        'Render a Graph IR to SVG and/or PNG with Graphviz (flat graphs) or ELK (grouped graphs); files are written to the configured output directory with content-hash names, next to the saved source (.dot or ELK .json). Returns file paths, stats and a small PNG preview. Deterministic: same input gives byte-identical files.',
      inputSchema: {
        graph: z
          .unknown()
          .describe('Graph IR object: { version: 1, nodes: [...], edges: [...], groups?: [...] }'),
        engine: z
          .enum(['auto', 'graphviz', 'elk'])
          .default('auto')
          .describe('auto: ELK when groups and edges exist, else Graphviz'),
        format: z.enum(['svg', 'png', 'both']).default('both'),
        theme: z.enum(['light', 'dark']).default('light'),
        rankdir: z.enum(['TB', 'LR', 'BT', 'RL']).default('TB').describe('Layout direction'),
        name: z
          .string()
          .regex(/^[A-Za-z0-9._-]{1,48}$/)
          .optional()
          .describe('Readable file-name prefix'),
        preview: z.boolean().default(true).describe('Include a small inline PNG preview'),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    safe(async ({ graph, engine, format, theme, rankdir, name, preview }) => {
      const g = parseGraph(graph, config);
      const r = await renderGraph(
        g,
        { engine, format, theme, rankdir, name, preview, timeoutMs: config.limits.timeoutMs },
        sandbox,
      );
      const structured = {
        engine: r.engine,
        files: r.files,
        stats: r.stats,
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

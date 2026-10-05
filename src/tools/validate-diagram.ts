import { z } from 'zod';
import { ok } from '../errors.ts';
import { safe, parseGraph, type ToolContext } from './context.ts';

export function register(ctx: ToolContext): void {
  const { server, config } = ctx;

  server.registerTool(
    'validate_diagram',
    {
      title: 'Validate diagram input',
      description:
        'Validate a Graph IR document (kind "graph"). Returns structured issues with path, expected and got. Does not render or write files.',
      inputSchema: {
        kind: z.literal('graph').describe('Only "graph" is supported in this version'),
        source: z
          .unknown()
          .describe('Graph IR object: { version: 1, nodes: [...], edges: [...], groups?: [...] }'),
      },
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    },
    safe(({ source }) => {
      const g = parseGraph(source, config);
      const unresolved =
        g.nodes.filter((n) => n.unresolved).length + g.edges.filter((e) => e.unresolved).length;
      return ok({
        valid: true,
        nodes: g.nodes.length,
        edges: g.edges.length,
        groups: g.groups.length,
        unresolved,
      });
    }),
  );
}

// MCP server (stdio). Tools are registered here; handlers never throw: all failures are structured results.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { CATALOG, NOT_SUPPORTED } from './catalog.ts';
import type { Config } from './config.ts';
import { invalidInput, ok, toToolResult, DiagramError, type ToolResult } from './errors.ts';
import { GraphSchema, MAX_EDGES, MAX_NODES } from './ir/schema.ts';
import { assertWithin } from './sandbox.ts';

export const SERVER_NAME = 'diagram-mcp';
export const SERVER_VERSION = '0.1.0';

/** Wrap a handler so thrown errors become structured tool errors. */
function safe<A>(fn: (args: A) => ToolResult | Promise<ToolResult>) {
  return async (args: A): Promise<ToolResult> => {
    try {
      return await fn(args);
    } catch (e) {
      return toToolResult(e);
    }
  };
}

export function createServer(config: Config): McpServer {
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION });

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
      // cheap pre-check on raw sizes so oversized input is refused before any deep validation
      const raw = source as { nodes?: unknown; edges?: unknown } | null;
      if (Array.isArray(raw?.nodes))
        assertWithin('node count', raw.nodes.length, Math.min(config.limits.maxNodes, MAX_NODES));
      if (Array.isArray(raw?.edges))
        assertWithin('edge count', raw.edges.length, Math.min(config.limits.maxEdges, MAX_EDGES));
      const parsed = GraphSchema.safeParse(source);
      if (!parsed.success) throw invalidInput(parsed.error, source, 'graph');
      const g = parsed.data;
      assertWithin('node count', g.nodes.length, Math.min(config.limits.maxNodes, MAX_NODES));
      assertWithin('edge count', g.edges.length, Math.min(config.limits.maxEdges, MAX_EDGES));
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

  return server;
}

export { DiagramError };

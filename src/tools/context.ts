// Shared plumbing for tool modules. Each tool lives in its own file under src/tools and exports register(ctx).
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { Config } from '../config.ts';
import { invalidInput, toToolResult, type ToolResult } from '../errors.ts';
import { GraphSchema, MAX_EDGES, MAX_NODES, type Graph } from '../ir/schema.ts';
import { Sandbox, assertWithin } from '../sandbox.ts';

export interface ToolContext {
  server: McpServer;
  config: Config;
  sandbox: Sandbox;
}

/** Wrap a handler so thrown errors become structured tool errors. */
export function safe<A>(fn: (args: A) => ToolResult | Promise<ToolResult>) {
  return async (args: A): Promise<ToolResult> => {
    try {
      return await fn(args);
    } catch (e) {
      return toToolResult(e);
    }
  };
}

/** Validate untrusted IR input: raw size pre-check, schema, then configured limits. */
export function parseGraph(source: unknown, config: Config): Graph {
  const raw = source as { nodes?: unknown; edges?: unknown } | null;
  const maxN = Math.min(config.limits.maxNodes, MAX_NODES);
  const maxE = Math.min(config.limits.maxEdges, MAX_EDGES);
  if (Array.isArray(raw?.nodes)) assertWithin('node count', raw.nodes.length, maxN);
  if (Array.isArray(raw?.edges)) assertWithin('edge count', raw.edges.length, maxE);
  const parsed = GraphSchema.safeParse(source);
  if (!parsed.success) throw invalidInput(parsed.error, source, 'graph');
  assertWithin('node count', parsed.data.nodes.length, maxN);
  assertWithin('edge count', parsed.data.edges.length, maxE);
  return parsed.data;
}

/** Append a PNG preview as an MCP image block. */
export function addPreview(result: ToolResult, png: Uint8Array | undefined): ToolResult {
  if (png)
    result.content.push({
      type: 'image',
      data: Buffer.from(png).toString('base64'),
      mimeType: 'image/png',
    });
  return result;
}

export function createContext(server: McpServer, config: Config): ToolContext {
  return {
    server,
    config,
    sandbox: new Sandbox({ ...config, maxFileBytes: config.limits.maxFileBytes }),
  };
}

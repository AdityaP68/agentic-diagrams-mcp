// Shared plumbing for tool modules. Each tool lives in its own file under src/tools and exports register(ctx).
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { Config } from '../config.ts';
import { DiagramError, invalidInput, toToolResult, type ToolResult } from '../errors.ts';
import { applyEdgeAliases } from '../graph/aliases.ts';
import { assertDrawBudget, assertPanelsBounded } from '../graph/draw-budget.ts';
import { GraphSchema, MAX_EDGES, MAX_NODES, type Graph } from '../ir/schema.ts';
import { noteFixup, withRequestSignal } from '../request-context.ts';
import { setPngScale } from '../render/png-scale.ts';
import { setRenderStyle } from '../render/style.ts';
import { DEFAULT_STYLE_ID } from '../render/styles/registry.ts';
import { withRecording } from './recording.ts';
import { Sandbox, assertWithin } from '../sandbox.ts';

export interface ToolContext {
  server: McpServer;
  config: Config;
  sandbox: Sandbox;
}

/** The part of the MCP request context the tools use. */
export interface RequestExtra {
  signal?: AbortSignal;
}

/**
 * Wrap a handler so thrown errors become structured tool errors, and so the request's abort signal is visible to
 * the render pool while the handler runs (a cancelled request leaves the queue or stops its worker).
 */
export function safe<A>(fn: (args: A) => ToolResult | Promise<ToolResult>) {
  return async (args: A, extra?: RequestExtra): Promise<ToolResult> => {
    try {
      return await withRequestSignal(extra?.signal, () => fn(args));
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
  assertPanelsBounded(source);
  assertDrawBudget(source);
  // after the count checks: the correction is linear in the (bounded) number of edges
  const read = applyEdgeAliases(source);
  for (const code of read.fixups) noteFixup(code);
  const parsed = GraphSchema.safeParse(read.value);
  if (!parsed.success) {
    const e = invalidInput(parsed.error, read.value, 'graph', GraphSchema);
    // the issues name `source` / `target`, which the agent may not have written: say what was done
    if (read.fixups.length === 0) throw e;
    throw new DiagramError(
      e.code,
      `${e.message} (edges written with from/to were read as source/target; graph edges use source and target)`,
      e.detail,
      e.issues,
    );
  }
  assertGraphLimits(parsed.data, config);
  return parsed.data;
}

/** The configured node and edge limits, for a graph that was loaded without them (a saved file). */
export function assertGraphLimits(g: Graph, config: Config): void {
  assertWithin('node count', g.nodes.length, Math.min(config.limits.maxNodes, MAX_NODES));
  assertWithin('edge count', g.edges.length, Math.min(config.limits.maxEdges, MAX_EDGES));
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
  setRenderStyle(config.style ?? DEFAULT_STYLE_ID);
  setPngScale(config.pngScale ?? 1);
  const sandbox = new Sandbox({
    ...config,
    maxFileBytes: config.limits.maxFileBytes,
    limits: config.limits,
  });
  return { server: withRecording(server, sandbox), config, sandbox };
}

// MCP server (stdio). Tools are registered here; handlers never throw: all failures are structured results.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { CATALOG, NOT_SUPPORTED } from './catalog.ts';
import type { Config } from './config.ts';
import { invalidInput, ok, toToolResult, DiagramError, type ToolResult } from './errors.ts';
import { GraphSchema, MAX_EDGES, MAX_NODES, type Graph } from './ir/schema.ts';
import { analyzeFilesystem } from './fs/analyze.ts';
import { renderGraph } from './render/index.ts';
import { Sandbox, assertWithin } from './sandbox.ts';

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

/** Validate untrusted IR input: raw size pre-check, schema, then configured limits. */
function parseGraph(source: unknown, config: Config): Graph {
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

export function createServer(config: Config): McpServer {
  const sandbox = new Sandbox({ ...config, maxFileBytes: config.limits.maxFileBytes });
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

  server.registerTool(
    'analyze_filesystem',
    {
      title: 'Analyze a directory tree',
      description:
        'Walk a directory read-only (inside the configured read roots; .gitignore honored, secrets/symlinks skipped and only counted) and report counts, skipped items, languages and largest files; optionally render a folder tree, treemap or sunburst (SVG/PNG) into the output directory next to the saved tree JSON. Truncation (depth, file count, time) is always reported.',
      inputSchema: {
        path: z
          .string()
          .min(1)
          .max(4096)
          .default('.')
          .describe(
            'Directory to analyze (relative to the first read root, or absolute inside a root)',
          ),
        maxDepth: z
          .number()
          .int()
          .min(1)
          .max(64)
          .default(10)
          .describe('Directories deeper than this are listed but not entered'),
        collapseBelow: z
          .number()
          .int()
          .min(1)
          .max(64)
          .optional()
          .describe('Fold directories at this depth or deeper into one leaf'),
        metric: z
          .enum(['size', 'loc', 'count'])
          .default('size')
          .describe('Quantity that drives areas, angles and bars'),
        loc: z.boolean().default(false).describe('Count lines of text (implied by metric "loc")'),
        respectGitignore: z.boolean().default(true),
        annotate: z.boolean().default(true).describe('Show size / LOC / file counts in labels'),
        render: z.enum(['tree', 'treemap', 'sunburst', 'none']).default('tree'),
        format: z.enum(['svg', 'png', 'both']).default('both'),
        theme: z.enum(['light', 'dark']).default('light'),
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
    safe(async (args) => {
      const r = await analyzeFilesystem(args, sandbox, config);
      const { previewPng, ...rest } = r;
      const result = ok(rest);
      if (previewPng)
        result.content.push({
          type: 'image',
          data: Buffer.from(previewPng).toString('base64'),
          mimeType: 'image/png',
        });
      return result;
    }),
  );

  return server;
}

export { DiagramError };

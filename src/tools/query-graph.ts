import { z } from 'zod';
import { ok } from '../errors.ts';
import { loadGraph } from '../graph/io.ts';
import {
  queryCycles,
  queryFan,
  queryLayers,
  queryOrphans,
  queryPath,
  queryReachability,
  querySccs,
  type Limits,
  type QueryContext,
} from '../graph/query.ts';
import { deadline } from '../sandbox.ts';
import { safe, type ToolContext } from './context.ts';

const id = z.string().min(1).max(512);
const kinds = z.array(z.string().min(1).max(64)).max(32);

const Layer = z.strictObject({
  name: z.string().min(1).max(64),
  patterns: z
    .array(z.string().min(1).max(256))
    .min(1)
    .max(16)
    .describe('Globs over node ids (paths)'),
});

const Query = z.discriminatedUnion('type', [
  z.strictObject({
    type: z
      .literal('cycles')
      .describe(
        'Cyclic strongly connected components with members, DFS back edges and a shortest example cycle',
      ),
  }),
  z.strictObject({
    type: z.literal('sccs'),
    minSize: z
      .number()
      .int()
      .min(1)
      .max(50_000)
      .default(2)
      .describe('Smallest component to list (1 lists every node)'),
  }),
  z.strictObject({
    type: z.literal('fan'),
    top: z.number().int().min(1).max(500).default(10),
    node: id.optional().describe('Also report this node: fan-in/out and neighbours'),
    nodeKinds: kinds.optional().describe('Only rank nodes of these kinds (for example ["file"])'),
  }),
  z.strictObject({
    type: z.literal('path'),
    from: id,
    to: id,
    maxPaths: z.number().int().min(1).max(50).default(3),
  }),
  z.strictObject({ type: z.literal('orphans'), nodeKinds: kinds.optional() }),
  z.strictObject({
    type: z.literal('reachability'),
    from: id,
    direction: z
      .enum(['out', 'in'])
      .default('out')
      .describe('out: what the node depends on; in: what depends on it'),
    maxDepth: z.number().int().min(1).max(10_000).optional(),
  }),
  z.strictObject({
    type: z.literal('layers'),
    layers: z
      .array(Layer)
      .min(2)
      .max(32)
      .describe('Ordered top (highest) first; a lower layer importing a higher one is a violation'),
    strict: z.boolean().default(false).describe('Also report edges that skip a layer'),
  }),
]);

export function register(ctx: ToolContext): void {
  const { server, config, sandbox } = ctx;

  server.registerTool(
    'query_graph',
    {
      title: 'Query a graph',
      description:
        'Answer structural questions about a Graph IR (inline "graph", or "graphFile": a saved IR file name in the output directory, e.g. from analyze_imports): import cycles and strongly connected components (members, back edges, an example cycle), fan-in/fan-out (top N and per node), shortest paths between two nodes, orphans, reachability, and layer-rule violations (ordered layer globs; a lower layer importing a higher one). Deterministic, bounded results with reported truncation. Read-only.',
      inputSchema: {
        graph: z.unknown().optional().describe('Graph IR object (or use graphFile)'),
        graphFile: z
          .string()
          .min(1)
          .max(200)
          .optional()
          .describe('Name of a saved IR .json in the output directory'),
        query: Query,
        edgeKinds: kinds.optional().describe('Only consider edges of these kinds'),
        ignoreTypeOnly: z
          .boolean()
          .default(false)
          .describe('Ignore edges with attrs.typeOnly (type-only imports)'),
        ignoreUnresolved: z.boolean().default(false).describe('Ignore unresolved edges'),
        limit: z.number().int().min(1).max(1000).default(50).describe('Maximum entries per list'),
        maxMembers: z
          .number()
          .int()
          .min(1)
          .max(500)
          .default(50)
          .describe('Maximum members listed per component'),
      },
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    },
    safe(
      ({
        graph,
        graphFile,
        query,
        edgeKinds,
        ignoreTypeOnly,
        ignoreUnresolved,
        limit,
        maxMembers,
      }) => {
        // one deadline for the whole call, started before the graph is read and parsed
        const check = deadline(config.limits.timeoutMs, 'query');
        const g = loadGraph({ graph, graphFile }, sandbox);
        check();
        const ctxQ: QueryContext = {
          graph: g,
          filter: {
            ...(edgeKinds ? { kinds: new Set(edgeKinds) } : {}),
            ignoreTypeOnly,
            ignoreUnresolved,
          },
          check,
        };
        const lim: Limits = { limit, maxMembers };
        let body: Record<string, unknown>;
        switch (query.type) {
          case 'cycles':
            body = queryCycles(ctxQ, lim);
            break;
          case 'sccs':
            body = querySccs(ctxQ, lim, query.minSize);
            break;
          case 'fan':
            body = queryFan(ctxQ, lim, {
              top: query.top,
              ...(query.node !== undefined ? { node: query.node } : {}),
              ...(query.nodeKinds ? { kinds: query.nodeKinds } : {}),
            });
            break;
          case 'path':
            body = queryPath(ctxQ, { from: query.from, to: query.to, maxPaths: query.maxPaths });
            break;
          case 'orphans':
            body = queryOrphans(ctxQ, lim, query.nodeKinds);
            break;
          case 'reachability':
            body = queryReachability(ctxQ, lim, {
              from: query.from,
              direction: query.direction,
              ...(query.maxDepth !== undefined ? { maxDepth: query.maxDepth } : {}),
            });
            break;
          case 'layers':
            body = queryLayers(ctxQ, lim, { layers: query.layers, strict: query.strict });
            break;
        }
        return ok({ query: query.type, ...body });
      },
    ),
  );
}

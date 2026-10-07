import { z } from 'zod';
import { ok } from '../errors.ts';
import { GraphSchema, type Graph } from '../ir/schema.ts';
import { DiagramError } from '../errors.ts';
import { INLINE_LIMIT, loadGraph, saveGraph } from '../graph/io.ts';
import { renderGraphWithCycles, type RenderOutcome } from '../graph/render.ts';
import {
  collapse,
  filter,
  focus,
  reduce,
  type OpResult,
  type OpStats,
} from '../graph/transform.ts';
import { deadline } from '../sandbox.ts';
import { safe, type ToolContext } from './context.ts';
import {
  addRenderPreview,
  renderOptions,
  renderShape,
  renderSummary,
  type RenderArgs,
} from './m4-shared.ts';

const kinds = z.array(z.string().min(1).max(64)).max(32);
const globs = z.array(z.string().min(1).max(256)).min(1).max(32);

const Op = z.discriminatedUnion('op', [
  z.strictObject({
    op: z.literal('collapse'),
    by: z
      .enum(['path', 'group'])
      .default('path')
      .describe('path: folders of node ids; group: the IR group hierarchy'),
    depth: z
      .number()
      .int()
      .min(1)
      .max(64)
      .describe('Folder depth to collapse to (1 = top-level folders)'),
  }),
  z.strictObject({
    op: z.literal('filter'),
    include: globs.optional().describe('Keep only nodes whose id matches one of these globs'),
    exclude: globs.optional(),
    nodeKinds: kinds.optional(),
    excludeNodeKinds: kinds.optional(),
    edgeKinds: kinds.optional(),
    excludeEdgeKinds: kinds.optional(),
    hideExternals: z.boolean().optional().describe('Remove package nodes (ext:<name>)'),
    hideUnresolved: z
      .boolean()
      .optional()
      .describe('Remove unresolved nodes and edges (they are reported in stats)'),
    excludeTypeOnly: z.boolean().optional().describe('Remove edges with attrs.typeOnly'),
    dropIsolated: z.boolean().optional().describe('Remove nodes left without edges'),
  }),
  z.strictObject({
    op: z.literal('focus'),
    node: z.string().min(1).max(512),
    hops: z.number().int().min(0).max(1000).default(1),
    direction: z.enum(['in', 'out', 'both']).default('both'),
  }),
  z.strictObject({
    op: z.literal('reduce'),
    edgeKinds: kinds.optional().describe('Only reduce edges of these kinds (others are kept)'),
  }),
]);

export function register(ctx: ToolContext): void {
  const { server, config, sandbox } = ctx;

  server.registerTool(
    'transform_graph',
    {
      title: 'Transform a graph',
      description:
        'Apply a pipeline of operations to a Graph IR (inline "graph", or "graphFile" from analyze_imports/transform_graph) and save the result as a new IR file: collapse by folder (aggregated edges with counts; unresolved and external nodes preserved), filter (id globs, node/edge kinds, hide externals), focus (a node plus k hops in/out/both), transitive reduction (on cycles: on the SCC condensation, edges inside a cycle are kept). Returns the new graphFile, stats per step, the IR inline when small, and optionally a render with import cycles highlighted. Read-only except for the output directory.',
      inputSchema: {
        graph: z.unknown().optional().describe('Graph IR object (or use graphFile)'),
        graphFile: z
          .string()
          .min(1)
          .max(200)
          .optional()
          .describe('Name of a saved IR .json in the output directory'),
        operations: z.array(Op).min(1).max(8).describe('Applied in order'),
        inline: z
          .boolean()
          .default(true)
          .describe('Also return the IR inline when it is small (at most 300 nodes+edges)'),
        name: z
          .string()
          .regex(/^[A-Za-z0-9._-]{1,48}$/)
          .optional()
          .describe('Readable file-name prefix'),
        ...renderShape,
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    safe(
      async (
        args: {
          graph?: unknown;
          graphFile?: string;
          operations: z.infer<typeof Op>[];
          inline: boolean;
          name?: string;
        } & RenderArgs,
      ) => {
        const t0 = Date.now();
        const timeoutMs = config.limits.timeoutMs;
        const check = deadline(timeoutMs, 'transform');
        const input = loadGraph({ graph: args.graph, graphFile: args.graphFile }, sandbox);
        check();
        // validate the output name before any work
        sandbox.resolveOutPath(`${args.name ? `${args.name}-` : ''}transform-000000000000.json`);

        let g: Graph = input;
        const steps: OpStats[] = [];
        for (const op of args.operations) {
          check();
          let r: OpResult;
          switch (op.op) {
            case 'collapse':
              r = collapse(g, { by: op.by, depth: op.depth });
              break;
            case 'filter': {
              const { op: _o, ...rest } = op;
              void _o;
              r = filter(g, stripUndefined(rest), check);
              break;
            }
            case 'focus':
              r = focus(g, { node: op.node, hops: op.hops, direction: op.direction });
              break;
            case 'reduce':
              r = reduce(g, op.edgeKinds ? { edgeKinds: op.edgeKinds } : {}, check);
              break;
          }
          g = r.graph;
          steps.push(r.stats);
        }
        // the result must be a valid IR whatever the operations did
        const valid = GraphSchema.safeParse(g);
        if (!valid.success) {
          process.stderr.write(
            `[diagram-mcp] transform_graph produced an invalid IR: ${valid.error.message.slice(0, 2000)}\n`,
          );
          throw new DiagramError(
            'INTERNAL',
            'transformation produced an invalid graph; see server stderr',
          );
        }
        g = valid.data;
        const saved = saveGraph(g, 'transform', sandbox, args.name);

        let render: RenderOutcome | undefined;
        const ro = renderOptions(args);
        if (ro) {
          const remaining = timeoutMs - (Date.now() - t0);
          if (remaining > 0)
            render = await renderGraphWithCycles(
              g,
              { ...ro, ...(args.name ? { name: args.name } : {}), timeoutMs: remaining },
              sandbox,
            );
        }
        const count = (x: Graph) => ({
          nodes: x.nodes.length,
          edges: x.edges.length,
          groups: x.groups.length,
        });
        const structured = {
          graphFile: saved,
          before: count(input),
          after: count(g),
          steps,
          ...(args.inline && g.nodes.length + g.edges.length <= INLINE_LIMIT ? { graph: g } : {}),
          ...(render ? { render: renderSummary(render) } : {}),
          durationMs: Date.now() - t0,
        };
        const result = ok(structured);
        addRenderPreview(result, render);
        return result;
      },
    ),
  );
}

function stripUndefined<T extends Record<string, unknown>>(o: T): T {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
}

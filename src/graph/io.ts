// Loading and saving Graph IR for the M4 tools: an inline `graph` or a `graphFile` (a saved IR `.json` in the
// output directory, read through Sandbox.readOutFile), validated against the hard IR caps; content-hash names.
import { createHash } from 'node:crypto';
import { DiagramError, invalidInput } from '../errors.ts';
import { noteFixup } from '../request-context.ts';
import { applyEdgeAliases } from './aliases.ts';
import { assertDrawBudget, assertPanelsBounded } from './draw-budget.ts';
import { GraphSchema, MAX_EDGES, MAX_NODES, type Graph } from '../ir/schema.ts';
import type { Sandbox } from '../sandbox.ts';
import { assertWithin } from '../sandbox.ts';

/** A full-size IR (50k nodes, 200k edges) is well below this. */
export const MAX_GRAPH_FILE_BYTES = 64 * 1024 * 1024;
/** Results at most this big (nodes + edges) are also returned inline. */
export const INLINE_LIMIT = 300;

/**
 * Validate an IR against the schema and the hard IR caps. The graph tools do not apply the 2,000-node tool
 * default: their algorithms are linear and deadline-bounded, and a 5,000-file import graph must stay queryable.
 */
export function parseGraphHard(source: unknown, aliases = false): Graph {
  const raw = source as { nodes?: unknown; edges?: unknown } | null;
  if (Array.isArray(raw?.nodes)) assertWithin('node count', raw.nodes.length, MAX_NODES);
  if (Array.isArray(raw?.edges)) assertWithin('edge count', raw.edges.length, MAX_EDGES);
  assertPanelsBounded(source);
  assertDrawBudget(source);
  // the alias is for what an agent writes inline; a saved file was written by our own tools
  const read = aliases ? applyEdgeAliases(source) : { value: source, fixups: [] };
  for (const code of read.fixups) noteFixup(code);
  const parsed = GraphSchema.safeParse(read.value);
  if (!parsed.success) throw invalidInput(parsed.error, read.value, 'graph', GraphSchema);
  return parsed.data;
}

export interface GraphArgs {
  graph?: unknown;
  graphFile?: string;
}

export function loadGraph(args: GraphArgs, sandbox: Sandbox): Graph {
  const hasInline = args.graph !== undefined;
  const hasFile = args.graphFile !== undefined;
  if (hasInline === hasFile)
    throw new DiagramError('INVALID_INPUT', 'pass exactly one of "graph" or "graphFile"', {
      path: hasInline ? 'graphFile' : 'graph',
      expected:
        'an inline Graph IR (graph) or the name of a saved IR file in the output directory (graphFile)',
    });
  if (hasInline) return parseGraphHard(args.graph, true);
  const bytes = sandbox.readOutFile(args.graphFile, MAX_GRAPH_FILE_BYTES);
  let json: unknown;
  try {
    json = JSON.parse(bytes.toString('utf8'));
  } catch {
    throw new DiagramError('INVALID_INPUT', 'graphFile is not valid JSON', {
      path: 'graphFile',
      hint: 'pass a Graph IR file written by analyze_imports or transform_graph',
    });
  }
  return parseGraphHard(json);
}

export interface SavedGraph {
  name: string;
  path: string;
  bytes: number;
}

/** Content-hash file name for a Graph IR document. */
export function graphFileName(doc: string, prefix: string, name?: string): string {
  const hash = createHash('sha256').update(doc).digest('hex').slice(0, 12);
  return `${name ? `${name}-` : ''}${prefix}-${hash}.json`;
}

export function saveGraph(
  graph: Graph,
  prefix: string,
  sandbox: Sandbox,
  name?: string,
): SavedGraph {
  const doc = JSON.stringify(graph);
  const file = graphFileName(doc, prefix, name);
  sandbox.resolveOutPath(file);
  const path = sandbox.writeOutFile(file, doc);
  return { name: file, path, bytes: Buffer.byteLength(doc) };
}

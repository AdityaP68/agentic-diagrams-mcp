// analyze_calls: discover (Sandbox walker) -> parse symbols in killable workers -> index and resolve -> call graph
// IR -> save -> optional render. One time budget (limits.timeoutMs) covers everything; truncation is always
// reported. See docs/knowledge/spec/analyze_calls.md.
import type { Config } from '../config.ts';
import { DiagramError } from '../errors.ts';
import { graphFileName, INLINE_LIMIT, saveGraph, type SavedGraph } from '../graph/io.ts';
import type { RenderOutcome } from '../graph/render.ts';
import { cmp } from '../imports/paths.ts';
import { GraphSchema, type Graph } from '../ir/schema.ts';
import type { Sandbox } from '../sandbox.ts';
import { loadSources } from '../symbols/load.ts';
import { parseErrorsOf, parseWarnings, type ParseErrors } from '../symbols/parse-errors.ts';
import { SymbolIndex } from '../symbols/index.ts';
import { renderSymbolGraph, type SymbolRenderOptions } from '../symbols/render.ts';
import { buildCallGraph, type CallMode, type CallsSummary } from './build.ts';

export interface CallsInput {
  path: string;
  maxDepth: number;
  respectGitignore: boolean;
  mode: CallMode;
  entry?: string;
  depth: number;
  externals: boolean;
  unresolved: boolean;
  maxNodes: number;
  name?: string;
  inline: boolean;
  render?: Omit<SymbolRenderOptions, 'timeoutMs' | 'name'>;
}

export interface CallsResult {
  root: string;
  summary: CallsSummary & { parseErrors: ParseErrors };
  files: {
    discovered: number;
    sources: number;
    analyzed: number;
    syntaxErrors: number;
    skipped: Record<string, number>;
  };
  graphFile: SavedGraph;
  graph?: Graph;
  /** Fixed-text notes about the run (grammar errors); absent when there is nothing to say. */
  warnings?: string[];
  truncated: string[];
  render?: RenderOutcome;
  durationMs: number;
}

export async function analyzeCalls(
  input: CallsInput,
  sandbox: Sandbox,
  config: Config,
): Promise<CallsResult> {
  const t0 = Date.now();
  const T = config.limits.timeoutMs;
  if ((input.mode === 'forward' || input.mode === 'reverse') && !input.entry)
    throw new DiagramError('INVALID_INPUT', `mode "${input.mode}" needs an entry`, {
      path: 'entry',
      expected: 'path#Class.method, Class.method or a function name',
    });
  sandbox.resolveOutPath(graphFileName('{}', 'calls', input.name)); // bad output names fail before any work

  const loaded = await loadSources(
    {
      path: input.path,
      maxDepth: input.maxDepth,
      respectGitignore: input.respectGitignore,
      discoverMs: Math.floor(T * 0.15),
      parseDeadlineAt: t0 + Math.floor(T * (input.render ? 0.55 : 0.8)),
    },
    sandbox,
    config,
  );
  const truncated = new Set(loaded.truncated);
  const allFiles = loaded.discovery.files.map((f) => f.rel);
  const idx = new SymbolIndex(loaded.sources, loaded.discovery, allFiles, {
    deadlineAt: t0 + Math.floor(T * (input.render ? 0.7 : 0.9)),
    pyPrefix: loaded.pyPrefix,
  });
  const built = buildCallGraph(idx, {
    mode: input.mode,
    ...(input.entry !== undefined ? { entry: input.entry } : {}),
    depth: input.depth,
    includeExternals: input.externals,
    includeUnresolved: input.unresolved,
    maxNodes: input.maxNodes,
    deadlineAt: t0 + Math.floor(T * (input.render ? 0.7 : 0.9)),
  });
  for (const x of built.truncated) truncated.add(x);
  if (idx.files.some((f) => f.syms.incomplete)) truncated.add('fileWalkLimit');
  if (idx.files.some((f) => Object.values(f.syms.dropped).some((n) => n > 0)))
    truncated.add('perFileCaps');

  const check = GraphSchema.safeParse(built.graph);
  if (!check.success) {
    process.stderr.write(
      `[diagram-mcp] analyze_calls produced an invalid IR: ${check.error.message.slice(0, 2000)}\n`,
    );
    throw new DiagramError('INTERNAL', 'analyzer produced an invalid graph; see server stderr');
  }
  const graph = check.data;
  const saved = saveGraph(graph, 'calls', sandbox, input.name);

  let render: RenderOutcome | undefined;
  if (input.render) {
    const remaining = T - (Date.now() - t0);
    if (remaining <= 0) truncated.add('renderTimeout');
    else {
      render = await renderSymbolGraph(
        graph,
        {
          ...input.render,
          tool: 'calls',
          rootName: loaded.discovery.rootName,
          ...(input.name ? { name: input.name } : {}),
          timeoutMs: remaining,
        },
        sandbox,
      );
      if (render.status === 'skipped' && render.reason?.startsWith('TIMEOUT'))
        truncated.add('renderTimeout');
    }
  }

  const parseErrors = parseErrorsOf(loaded.sources);
  const warnings = parseWarnings(parseErrors);
  return {
    root: loaded.discovery.rootName,
    summary: { ...built.summary, parseErrors },
    files: {
      discovered: loaded.discovery.counts.files,
      sources: loaded.sources.length,
      analyzed: idx.files.length,
      syntaxErrors: idx.files.filter((f) => f.syntaxError).length,
      skipped: { ...loaded.discovery.skipped, ...loaded.skipped },
    },
    graphFile: saved,
    ...(graph.nodes.length + graph.edges.length <= INLINE_LIMIT && input.inline ? { graph } : {}),
    ...(warnings.length > 0 ? { warnings } : {}),
    truncated: [...truncated].sort(cmp),
    ...(render ? { render } : {}),
    durationMs: Date.now() - t0,
  };
}

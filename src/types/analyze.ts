// analyze_types: discover (Sandbox walker) -> parse symbols in killable workers -> index -> type diagram IR ->
// save (+ optional Mermaid classDiagram source) -> optional render. See docs/knowledge/spec/analyze_types.md.
import type { Config } from '../config.ts';
import { DiagramError } from '../errors.ts';
import { graphFileName, INLINE_LIMIT, saveGraph, type SavedGraph } from '../graph/io.ts';
import type { RenderOutcome } from '../graph/render.ts';
import { cmp } from '../imports/paths.ts';
import { GraphSchema, type Graph } from '../ir/schema.ts';
import { exportMermaid } from '../mermaid/index.ts';
import type { Sandbox } from '../sandbox.ts';
import { SymbolIndex } from '../symbols/index.ts';
import { loadSources } from '../symbols/load.ts';
import { parseErrorsOf, parseWarnings, type ParseErrors } from '../symbols/parse-errors.ts';
import { renderSymbolGraph, type SymbolRenderOptions } from '../symbols/render.ts';
import { buildTypeGraph, type TypesSummary } from './build.ts';

export interface TypesInput {
  path: string;
  maxDepth: number;
  respectGitignore: boolean;
  memberLimit: number;
  includeSignatureTypes: boolean;
  associations?: boolean;
  externals: boolean;
  unresolved: boolean;
  maxNodes: number;
  groupBy?: 'folder' | 'file';
  mermaid: boolean;
  name?: string;
  inline: boolean;
  render?: Omit<SymbolRenderOptions, 'timeoutMs' | 'name'>;
}

export interface TypesResult {
  root: string;
  summary: TypesSummary & { parseErrors: ParseErrors };
  files: {
    discovered: number;
    sources: number;
    analyzed: number;
    syntaxErrors: number;
    skipped: Record<string, number>;
  };
  graphFile: SavedGraph;
  mermaid?: {
    path: string;
    bytes: number;
    validate: { ok: boolean };
    warnings: string[];
    truncated: string[];
  };
  graph?: Graph;
  /** Fixed-text notes about the run (grammar errors); absent when there is nothing to say. */
  warnings?: string[];
  truncated: string[];
  render?: RenderOutcome;
  durationMs: number;
}

export async function analyzeTypes(
  input: TypesInput,
  sandbox: Sandbox,
  config: Config,
): Promise<TypesResult> {
  const t0 = Date.now();
  const T = config.limits.timeoutMs;
  sandbox.resolveOutPath(graphFileName('{}', 'types', input.name));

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
  const idx = new SymbolIndex(
    loaded.sources,
    loaded.discovery,
    loaded.discovery.files.map((f) => f.rel),
    { deadlineAt: t0 + Math.floor(T * (input.render ? 0.7 : 0.9)), pyPrefix: loaded.pyPrefix },
  );
  const built = buildTypeGraph(idx, {
    memberLimit: input.memberLimit,
    includeSignatureTypes: input.includeSignatureTypes,
    associations: input.associations,
    includeExternals: input.externals,
    includeUnresolved: input.unresolved,
    maxNodes: input.maxNodes,
    ...(input.groupBy ? { groupBy: input.groupBy } : {}),
    deadlineAt: t0 + Math.floor(T * (input.render ? 0.7 : 0.9)),
  });
  for (const x of built.truncated) truncated.add(x);
  if (idx.files.some((f) => f.syms.incomplete)) truncated.add('fileWalkLimit');
  if (idx.files.some((f) => Object.values(f.syms.dropped).some((n) => n > 0)))
    truncated.add('perFileCaps');

  const check = GraphSchema.safeParse(built.graph);
  if (!check.success) {
    process.stderr.write(
      `[diagram-mcp] analyze_types produced an invalid IR: ${check.error.message.slice(0, 2000)}\n`,
    );
    throw new DiagramError('INTERNAL', 'analyzer produced an invalid graph; see server stderr');
  }
  const graph = check.data;
  // compute everything that can fail before writing anything
  let mermaidOut: ReturnType<typeof exportMermaid> | undefined;
  let mermaidFile: string | undefined;
  if (input.mermaid) {
    mermaidOut = exportMermaid({ type: 'class-diagram', spec: graph, direction: 'TB', config });
    mermaidFile = `${input.name ? `${input.name}-` : ''}types-${mermaidOut.hash}.mmd`;
    sandbox.resolveOutPath(mermaidFile);
  }
  const saved = saveGraph(graph, 'types', sandbox, input.name);

  let mermaid: TypesResult['mermaid'];
  if (mermaidOut && mermaidFile) {
    mermaid = {
      path: sandbox.writeOutFile(mermaidFile, mermaidOut.text),
      bytes: Buffer.byteLength(mermaidOut.text),
      validate: { ok: mermaidOut.validate.ok },
      warnings: mermaidOut.warnings,
      truncated: mermaidOut.truncated,
    };
  }

  let render: RenderOutcome | undefined;
  if (input.render) {
    const remaining = T - (Date.now() - t0);
    if (remaining <= 0) truncated.add('renderTimeout');
    else {
      render = await renderSymbolGraph(
        graph,
        {
          ...input.render,
          tool: 'types',
          rootName: loaded.discovery.rootName,
          highlightCycles: false,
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
    ...(mermaid ? { mermaid } : {}),
    ...(graph.nodes.length + graph.edges.length <= INLINE_LIMIT && input.inline ? { graph } : {}),
    ...(warnings.length > 0 ? { warnings } : {}),
    truncated: [...truncated].sort(cmp),
    ...(render ? { render } : {}),
    durationMs: Date.now() - t0,
  };
}

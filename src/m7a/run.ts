// Common pipeline of the M7a analyzers: discover and read (Sandbox), parse in a killable worker, validate the
// IR, save `<stem>-<hash>.json`, optionally render through renderGraph. See docs/knowledge/spec/analyze_*.md.
import { createHash } from 'node:crypto';
import type { Config } from '../config.ts';
import { DiagramError } from '../errors.ts';
import { dressMembers, type RowsInfo } from '../graph/dress-members.ts';
import { GraphSchema, MAX_EDGES, MAX_NODES, type Graph } from '../ir/schema.ts';
import { renderGraph, type RenderedFile } from '../render/index.ts';
import type { Rankdir } from '../render/model.ts';
import type { ThemeName } from '../render/theme.ts';
import type { Sandbox } from '../sandbox.ts';
import { discover, type Skipped } from './files.ts';
import type { AnalysisResult } from './ir.ts';
import type { AnalyzerId } from './jobs.ts';
import { runAnalysis } from './pool.ts';

export type RenderMode = 'none' | 'svg' | 'png' | 'both';

export interface RenderRequest {
  render: RenderMode;
  theme: ThemeName;
  rankdir: Rankdir;
  preview: boolean;
}

export interface PipelineRequest {
  analyzer: AnalyzerId;
  /** File-name stem of the saved IR (`<stem>-<hash>.json`). */
  stem: string;
  path: string;
  respectGitignore: boolean;
  match: (rel: string) => boolean;
  sniff?: (rel: string, head: string) => boolean;
  /** Analyzer options, passed to the worker as plain JSON. */
  options: Record<string, unknown>;
  name?: string;
  render: RenderRequest;
}

export interface PipelineOutput {
  structured: Record<string, unknown>;
  previewPng?: Uint8Array;
}

const RENDER_SHARE = 0.6;
/** Extra time the hard worker kill waits beyond the cooperative deadline. */
const KILL_GRACE_MS = 1500;

export function errorBody(e: DiagramError): Record<string, unknown> {
  return { code: e.code, message: e.message, ...e.detail };
}

export async function runPipeline(
  req: PipelineRequest,
  sandbox: Sandbox,
  config: Config,
): Promise<PipelineOutput> {
  const t0 = Date.now();
  const timeoutMs = config.limits.timeoutMs;
  const analysisBudget =
    req.render.render === 'none' ? timeoutMs : Math.floor(timeoutMs * RENDER_SHARE);
  const prefix = req.name ? `${req.name}-` : '';
  // validate output names before doing any work
  sandbox.resolveOutPath(`${prefix}${req.stem}-000000000000.json`);

  const found = await discover(sandbox, config, {
    path: req.path,
    respectGitignore: req.respectGitignore,
    match: req.match,
    sniff: req.sniff,
    budgetMs: Math.max(1, Math.floor(analysisBudget * 0.4)),
  });

  const endMs = t0 + analysisBudget;
  const hardMs = Math.max(1_000, endMs + KILL_GRACE_MS - Date.now());
  const result: AnalysisResult = await runAnalysis(
    {
      analyzer: req.analyzer,
      files: found.files,
      options: req.options,
      ctx: {
        limits: {
          maxNodes: Math.min(config.limits.maxNodes, MAX_NODES),
          maxEdges: Math.min(config.limits.maxEdges, MAX_EDGES),
        },
        endMs,
      },
    },
    hardMs,
  );

  return finishPipeline(
    {
      analyzer: req.analyzer,
      stem: req.stem,
      name: req.name,
      render: req.render,
      result,
      found: { rootName: found.rootName, skipped: found.skipped, truncated: found.truncated },
      t0,
    },
    sandbox,
    config,
  );
}

export interface FinishRequest {
  analyzer: string;
  stem: string;
  name?: string;
  render: RenderRequest;
  result: AnalysisResult;
  found: { rootName: string; skipped?: Skipped; truncated: string[] };
  t0: number;
  /** Extra structured fields (analyzer-specific, e.g. git tables) merged after the common ones. */
  more?: Record<string, unknown>;
}

/** Validate the IR, save `<stem>-<hash>.json`, optionally render, assemble the structured summary. */
export async function finishPipeline(
  req: FinishRequest,
  sandbox: Sandbox,
  config: Config,
): Promise<PipelineOutput> {
  const { result, found, t0 } = req;
  const timeoutMs = config.limits.timeoutMs;
  const prefix = req.name ? `${req.name}-` : '';
  const parsed = GraphSchema.safeParse(result.graph);
  if (!parsed.success) {
    // an analyzer bug, not a client error: details to stderr only
    const first = parsed.error.issues[0];
    process.stderr.write(
      `[diagram-mcp] ${req.analyzer} produced an invalid IR: ${first?.path.join('.')} ${first?.message}\n`,
    );
    throw new DiagramError('INTERNAL', 'analyzer produced an invalid graph; see server stderr');
  }
  const graph: Graph = parsed.data;
  const doc = JSON.stringify(result.graph);
  const hash = createHash('sha256').update(doc).digest('hex').slice(0, 12);
  const irName = `${prefix}${req.stem}-${hash}.json`;
  sandbox.resolveOutPath(irName);
  const irPath = sandbox.writeOutFile(irName, doc);

  const skipped = found.skipped
    ? {
        ...found.skipped,
        unclassified: found.skipped.unclassified + (result.files.unclassified ?? 0),
      }
    : undefined;
  const truncated = [...new Set([...found.truncated, ...result.truncated])].sort();
  const structured: Record<string, unknown> = {
    analyzer: req.analyzer,
    root: found.rootName,
    files: {
      analyzed: result.files.analyzed,
      ...(result.files.byKind ? { byKind: result.files.byKind } : {}),
      ...(skipped ? { skipped } : {}),
    },
    counts: {
      nodes: graph.nodes.length,
      edges: graph.edges.length,
      groups: graph.groups.length,
    },
    unresolved: result.unresolved,
    unsupported: result.unsupported,
    parseErrors: result.parseErrors,
    truncated,
    ...result.extra,
    ...(req.more ?? {}),
    ir: { path: irPath, bytes: Buffer.byteLength(doc) },
  };

  let previewPng: Uint8Array | undefined;
  if (req.render.render !== 'none') {
    const remaining = timeoutMs - (Date.now() - t0);
    try {
      if (remaining <= 0)
        throw new DiagramError('TIMEOUT', `analysis exceeded ${timeoutMs} ms`, {
          expected: `<= ${timeoutMs} ms`,
        });
      // schema and infra pictures are always dressed (member rows, crow's feet); the saved IR is already written
      let drawn = graph;
      let rows: RowsInfo | undefined;
      if (req.analyzer === 'schema' || req.analyzer === 'infra') {
        const dressed = dressMembers(graph, req.analyzer, { threshold: 40, rowsPerNode: 40 });
        drawn = dressed.graph;
        rows = dressed.rows;
      }
      const r = await renderGraph(
        drawn,
        {
          engine: 'auto',
          format: req.render.render,
          theme: req.render.theme,
          rankdir: req.render.rankdir,
          name: req.name,
          preview: req.render.preview,
          timeoutMs: remaining,
        },
        sandbox,
      );
      const files: RenderedFile[] = r.files;
      structured.render = {
        engine: r.engine,
        files,
        ...(r.stats.pngWidth ? { pngWidth: r.stats.pngWidth, pngHeight: r.stats.pngHeight } : {}),
        ...(r.preview ? { preview: { width: r.preview.width, height: r.preview.height } } : {}),
        ...(rows ? { rows } : {}),
        ...(rows && r.stats.truncatedLabels > 0
          ? { truncatedLabels: r.stats.truncatedLabels }
          : {}),
      };
      previewPng = r.preview?.png;
    } catch (e) {
      // render caps and timeouts must not discard the analysis: the saved IR stays valid
      if (!(e instanceof DiagramError)) throw e;
      structured.render = { error: errorBody(e) };
    }
  }
  structured.durationMs = Date.now() - t0;
  return { structured, previewPng };
}

// analyze_imports: discover (walker, read-only, sandboxed) -> read and parse in killable workers -> resolve ->
// Graph IR -> save -> optional render. One time budget (limits.timeoutMs) covers everything; truncation is
// always reported. See docs/knowledge/spec/analyze_imports.md.
import { join } from 'node:path';
import type { Config } from '../config.ts';
import { DiagramError } from '../errors.ts';
import { GraphSchema, type Graph } from '../ir/schema.ts';
import { stronglyConnected } from '../graph/scc.ts';
import { graphFileName, INLINE_LIMIT, saveGraph, type SavedGraph } from '../graph/io.ts';
import { buildView } from '../graph/view.ts';
import { renderGraphWithCycles, type RenderOptions, type RenderOutcome } from '../graph/render.ts';
import { grammarOf } from '../parse/langs.ts';
import { ParsePool } from '../parse/pool.ts';
import type { FileParse, ParseItem } from '../parse/types.ts';
import type { Sandbox } from '../sandbox.ts';
import { buildImportGraph, MAX_ID_PATH, type SourceInput, type Summary } from './build.ts';
import { discover } from './discover.ts';
import { pythonPackagePrefix } from './python-root.ts';
import { cmp } from './paths.ts';

export interface ImportsInput {
  path: string;
  maxDepth: number;
  respectGitignore: boolean;
  externals: boolean;
  name?: string;
  inline: boolean;
  render?: Omit<RenderOptions, 'timeoutMs' | 'name'>;
}

export interface ImportsResult {
  root: string;
  summary: Summary;
  files: {
    discovered: number;
    sources: number;
    skipped: Record<string, number>;
  };
  cycles: { count: number; nodes: number; countIgnoringTypeOnly: number };
  graphFile: SavedGraph;
  graph?: Graph;
  truncated: string[];
  render?: RenderOutcome;
  durationMs: number;
}

const BATCH_FILES = 64;
const BATCH_BYTES = 1_000_000;
const RESERVED_PREFIXES = ['ext:', 'unresolved:'];

export async function analyzeImports(
  input: ImportsInput,
  sandbox: Sandbox,
  config: Config,
): Promise<ImportsResult> {
  const t0 = Date.now();
  const T = config.limits.timeoutMs;
  const rootAbs = sandbox.resolveReadPath(input.path);
  if (!sandbox.isDirectory(rootAbs))
    throw new DiagramError('INVALID_INPUT', 'path is not a directory', {
      path: 'path',
      expected: 'a directory',
    });
  // fail on bad output names before doing any work
  sandbox.resolveOutPath(graphFileName('{}', 'imports', input.name));

  const discovery = await discover(sandbox, rootAbs, {
    maxDepth: input.maxDepth,
    maxFiles: config.limits.maxFiles,
    maxFileBytes: config.limits.maxFileBytes,
    respectGitignore: input.respectGitignore,
    timeoutMs: Math.floor(T * (input.render ? 0.15 : 0.25)),
  });

  // ---- select sources ------------------------------------------------------------------------
  const sources: SourceInput[] = [];
  const items: { src: SourceInput; size: number }[] = [];
  let longPath = 0;
  let reservedName = 0;
  for (const f of discovery.files) {
    const grammar = grammarOf(f.rel.slice(f.rel.lastIndexOf('/') + 1));
    if (!grammar) continue;
    if (f.rel.length > MAX_ID_PATH) {
      longPath++;
      continue;
    }
    if (RESERVED_PREFIXES.some((p) => f.rel.startsWith(p))) {
      reservedName++;
      continue;
    }
    const src: SourceInput = { rel: f.rel, grammar };
    sources.push(src);
    items.push({ src, size: f.size });
  }

  // ---- read (Sandbox) and parse (workers) -------------------------------------------------------
  const parseDeadline = t0 + Math.floor(T * (input.render ? 0.55 : 0.85));
  const truncated = new Set<string>(discovery.truncated);
  const results = new Map<number, FileParse>();
  const pool = await ParsePool.open({ deadlineAt: parseDeadline });
  const poolStats = pool.stats;
  try {
    const inflight = new Set<Promise<void>>();
    let batch: ParseItem[] = [];
    let batchBytes = 0;
    const maxInflight = pool.size * 2;
    const flush = async () => {
      if (batch.length === 0) return;
      const b = batch;
      batch = [];
      batchBytes = 0;
      const p: Promise<void> = pool.submit(b).then((outcomes) => {
        for (const o of outcomes) results.set(o.index, o.parse);
        inflight.delete(p);
      });
      p.catch(() => undefined); // the rejection is observed by the race/all below; never unhandled
      inflight.add(p);
      while (inflight.size >= maxInflight) await Promise.race(inflight);
      await new Promise<void>((r) => setImmediate(r)); // let the stdio loop breathe between batches
    };
    for (let i = 0; i < items.length; i++) {
      if (Date.now() > parseDeadline) {
        truncated.add('timeout');
        break;
      }
      const { src, size } = items[i]!;
      if (size > config.limits.maxFileBytes) {
        src.skip = 'tooLarge';
        continue;
      }
      let bytes: Buffer;
      try {
        bytes = sandbox.readFile(join(rootAbs, ...src.rel.split('/')));
      } catch {
        src.skip = 'unreadable';
        continue;
      }
      batch.push({ index: i, grammar: src.grammar, bytes });
      batchBytes += bytes.length;
      if (batch.length >= BATCH_FILES || batchBytes >= BATCH_BYTES) await flush();
    }
    await flush();
    await Promise.all(inflight);
  } finally {
    pool.close();
  }
  if (poolStats.deadlineHit) truncated.add('timeout');
  if (poolStats.watchdogKills > 0) truncated.add('parseTimeout');
  items.forEach((it, i) => {
    const r = results.get(i);
    if (r) it.src.parse = r;
  });

  // ---- resolve and build the IR --------------------------------------------------------------------
  const allFiles = discovery.files.map((f) => f.rel);
  const pkgRoot = pythonPackagePrefix(sandbox, rootAbs);
  if (pkgRoot.capped) truncated.add('pythonPackageDepth');
  const built = buildImportGraph(sources, discovery, allFiles, {
    includeExternals: input.externals,
    deadlineAt: t0 + Math.floor(T * (input.render ? 0.7 : 0.92)),
    pyPrefix: pkgRoot.prefix,
  });
  for (const t of built.summary.truncated) truncated.add(t);
  if (built.summary.importsTruncatedFiles > 0) truncated.add('importsPerFile');

  // The IR must always be valid: a failure here is a bug in the analyzer, never in the user's input.
  const check = GraphSchema.safeParse(built.graph);
  if (!check.success) {
    process.stderr.write(
      `[diagram-mcp] analyze_imports produced an invalid IR: ${check.error.message.slice(0, 2000)}\n`,
    );
    throw new DiagramError('INTERNAL', 'analyzer produced an invalid graph; see server stderr');
  }
  const graph = check.data;

  const view = buildView(graph);
  const comps = stronglyConnected(view);
  const cyclicNodes = comps.members
    .filter((_, i) => comps.cyclic[i])
    .reduce((a, m) => a + m.length, 0);
  const viewNoType = buildView(graph, { ignoreTypeOnly: true });
  const compsNoType = stronglyConnected(viewNoType);

  const saved = saveGraph(graph, 'imports', sandbox, input.name);

  let render: RenderOutcome | undefined;
  if (input.render) {
    const remaining = T - (Date.now() - t0);
    if (remaining <= 0) {
      truncated.add('renderTimeout');
    } else {
      render = await renderGraphWithCycles(
        graph,
        {
          ...input.render,
          rootName: discovery.rootName,
          ...(input.name ? { name: input.name } : {}),
          timeoutMs: remaining,
        },
        sandbox,
      );
      if (render.status === 'skipped' && render.reason?.startsWith('TIMEOUT'))
        truncated.add('renderTimeout');
    }
  }

  const skippedFiles = {
    ...discovery.skipped,
    // source files that were not parsed (the walker does not read files, so its own counters are zero)
    binary: built.summary.skipped.binary,
    tooLarge: built.summary.skipped.tooLarge,
    unreadable: discovery.skipped.unreadable + built.summary.skipped.unreadable,
    longPath,
    reservedName,
  };
  return {
    root: discovery.rootName,
    summary: built.summary,
    files: {
      discovered: discovery.counts.files,
      sources: sources.length,
      skipped: skippedFiles,
    },
    cycles: {
      count: comps.cyclic.filter(Boolean).length,
      nodes: cyclicNodes,
      countIgnoringTypeOnly: compsNoType.cyclic.filter(Boolean).length,
    },
    graphFile: saved,
    ...(graph.nodes.length + graph.edges.length <= INLINE_LIMIT && input.inline ? { graph } : {}),
    truncated: [...truncated].sort(cmp),
    ...(render ? { render } : {}),
    durationMs: Date.now() - t0,
  };
}

// Discover and parse source files in `symbols` mode for analyze_calls and analyze_types. Same pipeline shape as
// analyze_imports: discovery through the Sandbox walker, bytes read on the main thread and sent to killable
// parse workers, one overall deadline, every cut reported in `truncated`.
import { join } from 'node:path';
import type { Config } from '../config.ts';
import { DiagramError } from '../errors.ts';
import { MAX_ID_PATH } from '../imports/build.ts';
import { discover, type Discovery } from '../imports/discover.ts';
import { cmp } from '../imports/paths.ts';
import { pythonPackagePrefix } from '../imports/python-root.ts';
import { grammarOf, type Grammar } from '../parse/langs.ts';
import { ParsePool, type PoolStats } from '../parse/pool.ts';
import type { FileParse, ParseItem } from '../parse/types.ts';
import type { Sandbox } from '../sandbox.ts';

export interface SymbolSource {
  rel: string;
  grammar: Grammar;
  parse?: FileParse;
  skip?: 'tooLarge' | 'unreadable' | 'notParsed';
}

export interface LoadedSources {
  rootAbs: string;
  /** Package names from the Python import root down to the analyzed folder (see `pythonPackagePrefix`). */
  pyPrefix: string[];
  discovery: Discovery;
  sources: SymbolSource[];
  truncated: Set<string>;
  skipped: {
    longPath: number;
    reservedName: number;
    tooLarge: number;
    unreadable: number;
    binary: number;
  };
  poolStats: PoolStats;
}

export interface LoadOptions {
  path: string;
  maxDepth: number;
  respectGitignore: boolean;
  /** Absolute wall-clock instant by which parsing must be done. */
  parseDeadlineAt: number;
  /** Time slice for discovery. */
  discoverMs: number;
}

const BATCH_FILES = 48;
const BATCH_BYTES = 800_000;
const RESERVED_PREFIXES = ['ext:', 'unresolved:'];

/** Whole-run budgets on retained symbols: a repository of huge files cannot exhaust the main thread's memory. */
export const TOTAL_CAPS = { calls: 1_500_000, fns: 300_000, types: 100_000 } as const;

interface Totals {
  calls: number;
  fns: number;
  types: number;
}

export function capTotals(parse: FileParse, t: Totals, truncated: Set<string>): void {
  const s = parse.symbols;
  if (!s) return;
  if (t.calls + s.calls.length > TOTAL_CAPS.calls) {
    s.dropped.calls += s.calls.length;
    s.calls = [];
    s.jsx = [];
    truncated.add('callSiteCap');
  }
  t.calls += s.calls.length;
  if (t.fns + s.fns.length > TOTAL_CAPS.fns || t.types + s.types.length > TOTAL_CAPS.types) {
    // declarations are referenced by index everywhere: drop the whole file's symbols, keep it a (declaration-free) source
    s.dropped.fns += s.fns.length;
    s.dropped.types += s.types.length;
    s.dropped.calls += s.calls.length;
    s.fns = [];
    s.types = [];
    s.calls = [];
    s.jsx = [];
    s.bindings = [];
    s.reexports = [];
    truncated.add('declarationCap');
    return;
  }
  t.fns += s.fns.length;
  t.types += s.types.length;
}

/**
 * Backstop while results arrive (their order depends on worker timing): at 4 times the whole-run budgets the file's
 * symbols are dropped at once, so a repository of huge files cannot exhaust memory before the deterministic caps run.
 * Reported as `memoryGuard`; the deterministic caps normally act long before.
 */
function guardMemory(parse: FileParse, t: Totals, truncated: Set<string>): void {
  const s = parse.symbols;
  if (!s) return;
  if (
    t.calls + s.calls.length > 4 * TOTAL_CAPS.calls ||
    t.fns + s.fns.length > 4 * TOTAL_CAPS.fns ||
    t.types + s.types.length > 4 * TOTAL_CAPS.types
  ) {
    s.dropped.fns += s.fns.length;
    s.dropped.types += s.types.length;
    s.dropped.calls += s.calls.length;
    s.fns = [];
    s.types = [];
    s.calls = [];
    s.jsx = [];
    s.bindings = [];
    s.reexports = [];
    truncated.add('memoryGuard');
    return;
  }
  t.calls += s.calls.length;
  t.fns += s.fns.length;
  t.types += s.types.length;
}

export async function loadSources(
  o: LoadOptions,
  sandbox: Sandbox,
  config: Config,
): Promise<LoadedSources> {
  const rootAbs = sandbox.resolveReadPath(o.path);
  if (!sandbox.isDirectory(rootAbs))
    throw new DiagramError('INVALID_INPUT', 'path is not a directory', {
      path: 'path',
      expected: 'a directory',
    });
  const discovery = await discover(sandbox, rootAbs, {
    maxDepth: o.maxDepth,
    maxFiles: config.limits.maxFiles,
    maxFileBytes: config.limits.maxFileBytes,
    respectGitignore: o.respectGitignore,
    timeoutMs: o.discoverMs,
  });

  const sources: SymbolSource[] = [];
  const sizes: number[] = [];
  const skipped = { longPath: 0, reservedName: 0, tooLarge: 0, unreadable: 0, binary: 0 };
  for (const f of discovery.files) {
    const grammar = grammarOf(f.rel.slice(f.rel.lastIndexOf('/') + 1));
    if (!grammar) continue;
    if (f.rel.length > MAX_ID_PATH) {
      skipped.longPath++;
      continue;
    }
    if (RESERVED_PREFIXES.some((p) => f.rel.startsWith(p))) {
      skipped.reservedName++;
      continue;
    }
    sources.push({ rel: f.rel, grammar });
    sizes.push(f.size);
  }

  const truncated = new Set<string>(discovery.truncated);
  const results = new Map<number, FileParse>();
  const totals: Totals = { calls: 0, fns: 0, types: 0 };
  const arrived: Totals = { calls: 0, fns: 0, types: 0 };
  const pool = await ParsePool.open({ deadlineAt: o.parseDeadlineAt });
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
        for (const x of outcomes) {
          guardMemory(x.parse, arrived, truncated);
          results.set(x.index, x.parse);
        }
        inflight.delete(p);
      });
      p.catch(() => undefined);
      inflight.add(p);
      while (inflight.size >= maxInflight) await Promise.race(inflight);
      await new Promise<void>((r) => setImmediate(r));
    };
    for (let i = 0; i < sources.length; i++) {
      if (Date.now() > o.parseDeadlineAt) {
        truncated.add('timeout');
        break;
      }
      const src = sources[i]!;
      if (sizes[i]! > config.limits.maxFileBytes) {
        src.skip = 'tooLarge';
        skipped.tooLarge++;
        continue;
      }
      let bytes: Buffer;
      try {
        bytes = sandbox.readFile(join(rootAbs, ...src.rel.split('/')));
      } catch {
        src.skip = 'unreadable';
        skipped.unreadable++;
        continue;
      }
      batch.push({ index: i, grammar: src.grammar, bytes, mode: 'symbols' });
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
  // whole-run budgets are applied in sorted file order after all parses: which files lose their symbols must not
  // depend on the order in which workers finish
  for (let i = 0; i < sources.length; i++) {
    const r = results.get(i);
    if (r) capTotals(r, totals, truncated);
  }
  sources.forEach((s, i) => {
    const r = results.get(i);
    if (r) {
      s.parse = r;
      if (r.status === 'binary') skipped.binary++;
    } else if (!s.skip) s.skip = 'notParsed';
  });
  sources.sort((a, b) => cmp(a.rel, b.rel));
  const pkgRoot = pythonPackagePrefix(sandbox, rootAbs);
  if (pkgRoot.capped) truncated.add('pythonPackageDepth');
  return {
    rootAbs,
    pyPrefix: pkgRoot.prefix,
    discovery,
    sources,
    truncated,
    skipped,
    poolStats,
  };
}

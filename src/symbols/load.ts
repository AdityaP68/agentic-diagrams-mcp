// Discover and parse source files in `symbols` mode for analyze_calls and analyze_types. Same pipeline shape as
// analyze_imports: discovery through the Sandbox walker, bytes read on the main thread and sent to killable
// parse workers, one overall deadline, every cut reported in `truncated`.
import { join } from 'node:path';
import type { Config } from '../config.ts';
import { DiagramError } from '../errors.ts';
import { MAX_ID_PATH } from '../imports/build.ts';
import { discover, type Discovery } from '../imports/discover.ts';
import { cmp } from '../imports/paths.ts';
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
        for (const x of outcomes) results.set(x.index, x.parse);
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
  sources.forEach((s, i) => {
    const r = results.get(i);
    if (r) {
      s.parse = r;
      if (r.status === 'binary') skipped.binary++;
    } else if (!s.skip) s.skip = 'notParsed';
  });
  sources.sort((a, b) => cmp(a.rel, b.rel));
  return { rootAbs, discovery, sources, truncated, skipped, poolStats };
}

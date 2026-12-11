// Shared fixtures for test/atomic-output-writes (spec: docs/knowledge/spec/atomic-output-writes.md).
// Every test gets its own temp folder; child processes are tracked here and always awaited.
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import {
  closeSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  rmSync,
  statSync,
  unlinkSync,
} from 'node:fs';
import { createRequire, syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { threadId } from 'node:worker_threads';
import { Sandbox } from '../../src/sandbox.ts';
import { FIXED_DAY, fixedNow } from '../atomic-output-writes/children/payloads.ts';

export { FIXED_DAY, fixedNow } from '../atomic-output-writes/children/payloads.ts';

export type Layout = 'flat' | 'daily';
export const LAYOUTS: readonly Layout[] = ['flat', 'daily'];
export type SandboxCtor = typeof Sandbox;

export const WRITER = join(
  import.meta.dirname,
  '..',
  'atomic-output-writes',
  'children',
  'writer.ts',
);
export const READER = join(import.meta.dirname, 'atomic-output-writes-reader.mjs');

const made: string[] = [];

/** A fresh real (symlink-free) temp folder; removed by `cleanupTemps`. */
export function tmp(prefix = 'aow-'): string {
  const d = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
  made.push(d);
  return d;
}

export function cleanupTemps(): void {
  for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true });
}

export interface Setup {
  base: string;
  /** The configured output directory. */
  out: string;
  /** The folder files land in: `out` (flat) or `out/<day>` (daily). */
  folder: string;
  /** A sibling directory outside the output directory, for victims. */
  outside: string;
  sb: Sandbox;
  layout: Layout;
}

/** Output directory + folder created up front, an outside victim folder, and a sandbox with a fixed clock. */
export function setup(layout: Layout, Ctor: SandboxCtor = Sandbox, outRel = 'out'): Setup {
  const base = tmp();
  const out = join(base, outRel);
  const folder = layout === 'flat' ? out : join(out, FIXED_DAY);
  const outside = join(base, 'outside');
  mkdirSync(folder, { recursive: true });
  mkdirSync(outside);
  const sb = new Ctor({ readRoots: [base], outDir: out, outLayout: layout, now: fixedNow });
  return { base, out, folder, outside, sb, layout };
}

/** The `DiagramError.code` of a failing call ('ok' when it returns). Works across fresh module instances. */
export function codeOf(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    if (e instanceof Error && e.constructor.name === 'DiagramError')
      return String((e as Error & { code: unknown }).code);
    return `other:${String(e)}`;
  }
  return 'ok';
}

/** The error a call throws (fails the test when it returns). */
export function thrownBy(fn: () => unknown): unknown {
  try {
    fn();
  } catch (e) {
    return e;
  }
  throw new Error('expected the call to throw');
}

/** Hidden temp entries (`.…tmp`) in a folder (rule 1.3). */
export const temps = (folder: string): string[] =>
  readdirSync(folder)
    .filter((n) => n.startsWith('.') && n.endsWith('.tmp'))
    .sort();

/** Folder listing without the hidden temp entries a test planted itself. */
export const listing = (folder: string): string[] => readdirSync(folder).sort();

/** The temp name the spec predicts (rule 2.1) for this process and thread. */
export const tempName = (name: string, seq: number): string =>
  `.${name}.${process.pid}.${threadId}.${seq}.tmp`;

export function mkfifo(path: string): void {
  const r = spawnSync('mkfifo', [path]);
  if (r.status !== 0) throw new Error(`mkfifo failed: ${String(r.stderr)}`);
}

/** What an entry is, for "left untouched" checks: kind, identity, bytes or link target. */
export function entryState(path: string): Record<string, unknown> {
  const st = lstatSync(path);
  const base = { ino: st.ino, dev: st.dev, nlink: st.nlink, mode: st.mode };
  if (st.isSymbolicLink()) return { kind: 'symlink', ...base, link: readlinkSync(path) };
  if (st.isDirectory()) return { kind: 'dir', ...base, entries: readdirSync(path).sort() };
  if (st.isFIFO()) return { kind: 'fifo', ...base };
  if (st.isFile()) return { kind: 'file', ...base, bytes: readFileSync(path).toString('hex') };
  return { kind: 'other', ...base };
}

const fsCjs = createRequire(import.meta.url)('node:fs') as Record<string, unknown>;

/**
 * A full disk while `fn` runs (synchronous): `writeSync` throws ENOSPC for the calls `when` selects (all by default),
 * through the named ESM export too (`syncBuiltinESMExports`). The patch is always restored.
 */
export function withDiskFull<T>(fn: () => T, when: (buffer: unknown) => boolean = () => true): T {
  const saved = fsCjs.writeSync as (...args: unknown[]) => number;
  fsCjs.writeSync = (...args: unknown[]): number => {
    if (!when(args[1])) return saved(...args);
    const e = new Error('ENOSPC: no space left on device, write') as NodeJS.ErrnoException;
    e.code = 'ENOSPC';
    e.errno = -28;
    e.syscall = 'write';
    throw e;
  };
  syncBuiltinESMExports();
  try {
    return fn();
  } finally {
    fsCjs.writeSync = saved;
    syncBuiltinESMExports();
  }
}

export const inoOf = (path: string): number => lstatSync(path).ino;
export const modeOf = (path: string): number => statSync(path).mode & 0o777;

/** The mode a fresh file created with 0o644 gets under this process's umask (rule 1.5). */
export function expectedMode(dir: string): number {
  const probe = join(dir, 'mode-probe.bin');
  closeSync(openSync(probe, 'w', 0o644));
  const m = modeOf(probe);
  unlinkSync(probe);
  return m;
}

// ---------------------------------------------------------------------------------------------------------------
// Child processes (race tests)

export interface Child {
  proc: ChildProcess;
  ready: Promise<void>;
  /** Resolves when the process has exited, with its exit code and the last JSON line it printed. */
  done: Promise<{
    code: number | null;
    signal: NodeJS.Signals | null;
    result: unknown;
    stderr: string;
  }>;
  go(): void;
}

const live = new Set<ChildProcess>();

function track(proc: ChildProcess): Child {
  live.add(proc);
  let out = '';
  let err = '';
  let markReady: () => void = () => {};
  let failReady: (e: Error) => void = () => {};
  const ready = new Promise<void>((res, rej) => {
    markReady = res;
    failReady = rej;
  });
  ready.catch(() => {}); // awaited by the test; a child that exits early must not be an unhandled rejection
  proc.stdout?.setEncoding('utf8');
  proc.stderr?.setEncoding('utf8');
  proc.stdout?.on('data', (s: string) => {
    out += s;
    if (/^ready$/m.test(out)) markReady();
  });
  proc.stderr?.on('data', (s: string) => {
    if (err.length < 20_000) err += s;
  });
  const done = new Promise<{
    code: number | null;
    signal: NodeJS.Signals | null;
    result: unknown;
    stderr: string;
  }>((res) => {
    proc.on('close', (code, signal) => {
      live.delete(proc);
      failReady(new Error(`child exited before ready (code ${code}): ${err.slice(0, 2000)}`));
      const last = out
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.startsWith('{'))
        .pop();
      let result: unknown;
      try {
        result = last === undefined ? undefined : JSON.parse(last);
      } catch {
        result = undefined;
      }
      res({ code, signal, result, stderr: err });
    });
  });
  return {
    proc,
    ready,
    done,
    go: () => {
      proc.stdin?.write('go\n');
      proc.stdin?.end();
    },
  };
}

/** A writer child importing src/sandbox.ts (spec section 5: transform-types, Node 24). */
export function startWriter(
  outDir: string,
  layout: Layout,
  mode: 'write' | 'publish',
  durationMs: number,
): Child {
  return track(
    spawn(
      process.execPath,
      [
        '--experimental-transform-types',
        '--no-warnings',
        WRITER,
        outDir,
        layout,
        mode,
        String(durationMs),
      ],
      { stdio: ['pipe', 'pipe', 'pipe'] },
    ),
  );
}

/** A plain-JS reader child that counts reads which are not exactly one of the allowed payloads. */
export function startReader(
  durationMs: number,
  targets: { path: string; hashes: string[] }[],
): Child {
  return track(
    spawn(process.execPath, [READER, String(durationMs), JSON.stringify(targets)], {
      stdio: ['pipe', 'pipe', 'pipe'],
    }),
  );
}

export const THREAD_WRITER = join(
  import.meta.dirname,
  '..',
  'atomic-output-writes',
  'children',
  'thread-writer.ts',
);

/** A child whose worker thread writes through its own src/sandbox.ts (rule 2.1, threadId in the temp name). */
export function startThreadWriter(outDir: string): Child {
  const c = track(
    spawn(
      process.execPath,
      ['--experimental-transform-types', '--no-warnings', THREAD_WRITER, outDir],
      { stdio: ['pipe', 'pipe', 'pipe'] },
    ),
  );
  c.proc.stdin?.end();
  return c;
}

/** Kill and await only the children these tests started and that are still running. */
export async function stopChildren(): Promise<void> {
  const waits: Promise<void>[] = [];
  for (const proc of live) {
    waits.push(
      new Promise<void>((res) => {
        if (proc.exitCode !== null || proc.signalCode !== null) return res();
        proc.once('close', () => res());
        proc.kill('SIGKILL');
      }),
    );
  }
  await Promise.all(waits);
  live.clear();
}

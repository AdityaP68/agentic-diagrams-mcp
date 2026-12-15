// Shared plumbing of the harness-efficiency tests (spec: docs/knowledge/spec/harness-efficiency.md, Conventions).
// Not a test file. The modules under test do not exist until the item is built, so every import of them goes through
// `loadModule` (dynamic import, typed by the interfaces below): the suite typechecks now and fails with a clear message.
import { execFileSync, spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const repo = realpathSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..'));

/** Imports a repo-relative module without letting tsc or vite resolve it ahead of time. */
export async function loadModule<T>(rel: string): Promise<T> {
  const target: string = join(repo, rel);
  try {
    return (await import(/* @vite-ignore */ target)) as T;
  } catch (e) {
    throw new Error(`cannot load ${rel} (not built yet?): ${(e as Error).message}`, { cause: e });
  }
}

// ---- test/helpers/golden-moves.ts (Conventions block, copied) ----
export type GoldenStatus = 'M' | 'A';
export type GitRunner = (args: readonly string[]) => string;
export interface GoldenChange {
  readonly path: string;
  readonly status: string;
}
export interface GoldenMove {
  readonly item: string;
  readonly base: string;
  readonly moved: readonly string[];
  readonly added: readonly string[];
}
export interface GoldenProblem {
  readonly code: 'unlisted' | 'wrong-status' | 'missing' | 'bad-status';
  readonly path: string;
  readonly status: string;
  readonly expected?: GoldenStatus;
}
export interface GoldenMovesApi {
  GOLDEN_MOVES: readonly GoldenMove[];
  changedGoldens(nameStatus: string, untracked?: string): GoldenChange[];
  allowedSince(item: string, moves?: readonly GoldenMove[]): ReadonlyMap<string, GoldenStatus>;
  goldenProblems(
    item: string,
    changes: readonly GoldenChange[],
    opts?: { exact?: boolean; moves?: readonly GoldenMove[] },
  ): GoldenProblem[];
  registryProblems(moves: readonly GoldenMove[]): string[];
  baseOf(item: string, moves?: readonly GoldenMove[]): string;
  gitRunner(cwd?: string): GitRunner;
  haveRef(ref: string, git?: GitRunner): boolean;
  readGoldenChanges(base: string, opts?: { head?: string; git?: GitRunner }): GoldenChange[];
}
export const GOLDEN_MOVES_PATH = 'test/helpers/golden-moves.ts';
export const loadGoldenMoves = (): Promise<GoldenMovesApi> =>
  loadModule<GoldenMovesApi>(GOLDEN_MOVES_PATH);

/** The 25 registry items in tag order (spec Conventions): the chain is frozen here; later items append after it. */
export const ITEMS = [
  'shapes-and-ends',
  'readable-pictures',
  'formatting-baseline',
  'member-rows',
  'lifecycle-kind',
  'canvas-core',
  'canvas-routing',
  'sequence-frames',
  'agent-friction',
  'matrix-styling',
  'process-kind',
  'routing-and-labels',
  'authored-retest',
  'authored-kind-fixes',
  'side-panels',
  'png-scale',
  'atomic-output-writes',
  'state-machine-readability',
  'schema-to-dressed-er',
  'authored-retest-3',
  'guide-and-validate-text',
  'end-label-layer',
  'process-band-polish',
  'panels-for-lifecycle-and-graph',
  'harness-efficiency',
] as const;

/** Per item: [moved, added] counts, from the spec's list ("Items that moved nothing have empty lists"). */
export const COUNTS: Readonly<Record<(typeof ITEMS)[number], readonly [number, number]>> = {
  'shapes-and-ends': [6, 10],
  'readable-pictures': [5, 0],
  'formatting-baseline': [0, 0],
  'member-rows': [3, 7],
  'lifecycle-kind': [0, 4],
  'canvas-core': [0, 2],
  'canvas-routing': [2, 3],
  'sequence-frames': [0, 3],
  'agent-friction': [0, 0],
  'matrix-styling': [0, 3],
  'process-kind': [0, 2],
  'routing-and-labels': [18, 0],
  'authored-retest': [0, 0],
  'authored-kind-fixes': [0, 3],
  'side-panels': [0, 3],
  'png-scale': [0, 2],
  'atomic-output-writes': [0, 0],
  'state-machine-readability': [0, 2],
  'schema-to-dressed-er': [0, 1],
  'authored-retest-3': [0, 0],
  'guide-and-validate-text': [0, 0],
  'end-label-layer': [6, 0],
  'process-band-polish': [2, 1],
  'panels-for-lifecycle-and-graph': [0, 3],
  'harness-efficiency': [0, 0],
};

export const git = (args: readonly string[]): string =>
  execFileSync('git', [...args], {
    cwd: repo,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 64 * 1024 * 1024,
  });

/** Independent of the helper under test: does this ref name a commit here? */
export const refExists = (ref: string): boolean => {
  try {
    git(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]);
    return true;
  } catch {
    return false;
  }
};

export const tag = (item: string): string => `refs/tags/${item}`;

/** Runs a repo script as a child process; returns status plus both streams (never throws). */
export function runNode(
  args: readonly string[],
  opts: { timeout?: number; env?: NodeJS.ProcessEnv } = {},
): { status: number | null; stdout: string; stderr: string } {
  const r = spawnSync(process.execPath, [...args], {
    cwd: repo,
    encoding: 'utf8',
    timeout: opts.timeout ?? 60_000,
    env: opts.env ?? process.env,
  });
  return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}

/**
 * Imports a module as plain node does (type stripping, no vite) and prints its export names as `EXPORTS:a,b` on stdout.
 * Anything else on either stream means the import ran something.
 */
export function nodeExports(rel: string): {
  status: number | null;
  stdout: string;
  stderr: string;
} {
  const url = pathToFileURL(join(repo, rel)).href;
  const code = `import(${JSON.stringify(url)}).then((m) => { process.stdout.write('EXPORTS:' + Object.keys(m).sort().join(',')); });`;
  return runNode(['--input-type=module', '-e', code], { timeout: 30_000 });
}

export const GOLDEN = (name: string): string => `test/golden/${name}`;

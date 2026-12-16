// The golden-move registry: which goldens each tagged item moved or added, and the one git reader that every golden
// guard shares (spec: docs/knowledge/spec/harness-efficiency.md, Conventions and rules R1 to R7).
//
// Plain, erasable TypeScript that imports only node: builtins, so `.mjs` scripts can import it under Node type stripping
// and a test can import it without vitest. Append-only: each later item adds its own entry (its planned names) in its
// test task; array order is tag order; a base is `e473c5b` for the first entry and `refs/tags/<previous item>` after.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export type GoldenStatus = 'M' | 'A';
/** Runs git with these arguments and returns stdout; throws when git fails. */
export type GitRunner = (args: readonly string[]) => string;
/** One changed golden: `status` is the first letter git reports (`R100` gives `R`). */
export interface GoldenChange {
  readonly path: string;
  readonly status: string;
}
export interface GoldenMove {
  /** The tag name of the item. */
  readonly item: string;
  readonly base: string;
  readonly moved: readonly string[];
  readonly added: readonly string[];
}
export interface GoldenProblem {
  readonly code: 'unlisted' | 'wrong-status' | 'missing' | 'bad-status' | 'out-of-scope';
  readonly path: string;
  readonly status: string;
  readonly expected?: GoldenStatus;
}

const SCOPE =
  /^(test\/golden\/[A-Za-z0-9._-]+|fixtures\/([A-Za-z0-9._-]+\/)+expected\/([A-Za-z0-9._-]+\/)*[A-Za-z0-9._-]+)$/;
const REF = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/;
const PATHSPEC = ['--', 'test/golden', 'fixtures'] as const;
const fail = (what: string): never => {
  throw new Error(`golden-moves: ${what}`);
};
const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
/** In scope: a golden file name, with no `.` or `..` path segment. */
const inScope = (path: string): boolean =>
  SCOPE.test(path) && !path.split('/').some((s) => s === '.' || s === '..');
/** Golden territory: under test/golden/ or inside an `expected/` folder of fixtures/. Odd names there are never dropped. */
const inTerritory = (path: string): boolean =>
  path.startsWith('test/golden/') ||
  /^fixtures\/(.*\/)?expected\//.test(path) ||
  // git-quoted text (a name with a quote, backslash or control character): never dropped, reported out-of-scope
  (path.startsWith('"') && (path.includes('test/golden/') || path.includes('expected/')));

/** Is this path a golden the registry can name (a plain file name under test/golden/ or inside fixtures expected folders)? */
export const isGoldenPath = inScope;

export const GOLDEN_MOVES: readonly GoldenMove[] = [
  {
    item: 'shapes-and-ends',
    base: 'e473c5b',
    moved: [
      'test/golden/calls.ts-repo.readable.svg',
      'test/golden/imports.ts-repo.readable.svg',
      'test/golden/m11.heatmap.dark.svg',
      'test/golden/style-parity.json',
      'test/golden/style-spec-hashes.json',
      'test/golden/types.java-tree.readable.svg',
    ],
    added: [
      'test/golden/ends-sheet.elk.classic-dark.svg',
      'test/golden/ends-sheet.elk.classic-light.svg',
      'test/golden/ends-sheet.elk.line-dark.svg',
      'test/golden/ends-sheet.elk.line-light.svg',
      'test/golden/ends-sheet.graphviz.classic-light.svg',
      'test/golden/shape-sheet.elk.classic-dark.svg',
      'test/golden/shape-sheet.elk.classic-light.svg',
      'test/golden/shape-sheet.elk.line-dark.svg',
      'test/golden/shape-sheet.elk.line-light.svg',
      'test/golden/shape-sheet.graphviz.classic-light.svg',
    ],
  },
  {
    item: 'readable-pictures',
    base: 'refs/tags/shapes-and-ends',
    moved: [
      'test/golden/calls.ts-repo.readable.svg',
      'test/golden/imports.fastapi-shape.readable.svg',
      'test/golden/imports.nest-shape.readable.svg',
      'test/golden/imports.ts-repo.readable.svg',
      'test/golden/types.java-tree.readable.svg',
    ],
    added: [],
  },
  {
    item: 'formatting-baseline',
    base: 'refs/tags/readable-pictures',
    moved: [],
    added: [],
  },
  {
    item: 'member-rows',
    base: 'refs/tags/formatting-baseline',
    moved: [
      'test/golden/m7a.schema.er.txt',
      'test/golden/m7b.types.ts.ir.txt',
      'test/golden/types.java-tree.readable.svg',
    ],
    added: [
      'test/golden/infra.compose-ports.rows.svg',
      'test/golden/member-rows-sheet.elk.classic-dark.svg',
      'test/golden/member-rows-sheet.elk.classic-light.svg',
      'test/golden/member-rows-sheet.elk.line-dark.svg',
      'test/golden/member-rows-sheet.elk.line-light.svg',
      'test/golden/member-rows-sheet.graphviz.classic-light.svg',
      'test/golden/schema.shop.rows.svg',
    ],
  },
  {
    item: 'lifecycle-kind',
    base: 'refs/tags/member-rows',
    moved: [],
    added: [
      'test/golden/lifecycle.order.dark.svg',
      'test/golden/lifecycle.order.engineer.light.svg',
      'test/golden/lifecycle.order.ir.json',
      'test/golden/lifecycle.order.light.svg',
    ],
  },
  {
    item: 'canvas-core',
    base: 'refs/tags/lifecycle-kind',
    moved: [],
    added: ['test/golden/canvas.base.dark.svg', 'test/golden/canvas.base.light.svg'],
  },
  {
    item: 'canvas-routing',
    base: 'refs/tags/canvas-core',
    moved: ['test/golden/canvas.base.dark.svg', 'test/golden/canvas.base.light.svg'],
    added: [
      'test/golden/canvas.dispute.dark.svg',
      'test/golden/canvas.dispute.light.svg',
      'test/golden/canvas.transfer-states.light.svg',
    ],
  },
  {
    item: 'sequence-frames',
    base: 'refs/tags/canvas-routing',
    moved: [],
    added: [
      'test/golden/sequence.card-authorization.light.svg',
      'test/golden/sequence.frames.dark.svg',
      'test/golden/sequence.frames.light.svg',
    ],
  },
  {
    item: 'agent-friction',
    base: 'refs/tags/sequence-frames',
    moved: [],
    added: [],
  },
  {
    item: 'matrix-styling',
    base: 'refs/tags/agent-friction',
    moved: [],
    added: [
      'test/golden/comparison-matrix.access-map.light.svg',
      'test/golden/comparison-matrix.styled.dark.svg',
      'test/golden/comparison-matrix.styled.light.svg',
    ],
  },
  {
    item: 'process-kind',
    base: 'refs/tags/matrix-styling',
    moved: [],
    added: ['test/golden/process.purchase.dark.svg', 'test/golden/process.purchase.light.svg'],
  },
  {
    item: 'routing-and-labels',
    base: 'refs/tags/process-kind',
    moved: [
      'test/golden/canvas.base.dark.svg',
      'test/golden/canvas.base.light.svg',
      'test/golden/canvas.dispute.dark.svg',
      'test/golden/canvas.dispute.light.svg',
      'test/golden/canvas.transfer-states.light.svg',
      'test/golden/ends-sheet.elk.classic-dark.svg',
      'test/golden/ends-sheet.elk.classic-light.svg',
      'test/golden/ends-sheet.elk.line-dark.svg',
      'test/golden/ends-sheet.elk.line-light.svg',
      'test/golden/ends-sheet.graphviz.classic-light.svg',
      'test/golden/member-rows-sheet.elk.classic-dark.svg',
      'test/golden/member-rows-sheet.elk.classic-light.svg',
      'test/golden/member-rows-sheet.elk.line-dark.svg',
      'test/golden/member-rows-sheet.elk.line-light.svg',
      'test/golden/member-rows-sheet.graphviz.classic-light.svg',
      'test/golden/process.purchase.dark.svg',
      'test/golden/process.purchase.light.svg',
      'test/golden/schema.shop.rows.svg',
    ],
    added: [],
  },
  {
    item: 'authored-retest',
    base: 'refs/tags/routing-and-labels',
    moved: [],
    added: [],
  },
  {
    item: 'authored-kind-fixes',
    base: 'refs/tags/authored-retest',
    moved: [],
    added: [
      'test/golden/comparison-matrix.access-rules.light.svg',
      'test/golden/lifecycle.transfer.ir.json',
      'test/golden/lifecycle.transfer.light.svg',
    ],
  },
  {
    item: 'side-panels',
    base: 'refs/tags/authored-kind-fixes',
    moved: [],
    added: [
      'test/golden/comparison-matrix.access-rules-panels.light.svg',
      'test/golden/process.dispute-panels.light.svg',
      'test/golden/sequence.card-authorization-panels.light.svg',
    ],
  },
  {
    item: 'png-scale',
    base: 'refs/tags/side-panels',
    moved: [],
    added: [
      'test/golden/process.dispute-panels-wrap.light.svg',
      'test/golden/process.dispute-wrap.light.svg',
    ],
  },
  {
    item: 'atomic-output-writes',
    base: 'refs/tags/png-scale',
    moved: [],
    added: [],
  },
  {
    item: 'state-machine-readability',
    base: 'refs/tags/atomic-output-writes',
    moved: [],
    added: [
      'test/golden/lifecycle.transfer.readable.ir.json',
      'test/golden/lifecycle.transfer.readable.light.svg',
    ],
  },
  {
    item: 'schema-to-dressed-er',
    base: 'refs/tags/state-machine-readability',
    moved: [],
    added: ['test/golden/schema.ledger.dressed.svg'],
  },
  {
    item: 'authored-retest-3',
    base: 'refs/tags/schema-to-dressed-er',
    moved: [],
    added: [],
  },
  {
    item: 'guide-and-validate-text',
    base: 'refs/tags/authored-retest-3',
    moved: [],
    added: [],
  },
  {
    item: 'end-label-layer',
    base: 'refs/tags/guide-and-validate-text',
    moved: [
      'test/golden/member-rows-sheet.elk.classic-dark.svg',
      'test/golden/member-rows-sheet.elk.classic-light.svg',
      'test/golden/member-rows-sheet.elk.line-dark.svg',
      'test/golden/member-rows-sheet.elk.line-light.svg',
      'test/golden/member-rows-sheet.graphviz.classic-light.svg',
      'test/golden/schema.ledger.dressed.svg',
    ],
    added: [],
  },
  {
    item: 'process-band-polish',
    base: 'refs/tags/end-label-layer',
    moved: [
      'test/golden/process.dispute-panels-wrap.light.svg',
      'test/golden/process.dispute-wrap.light.svg',
    ],
    added: ['test/golden/process.dispute-polish.light.svg'],
  },
  {
    item: 'panels-for-lifecycle-and-graph',
    base: 'refs/tags/process-band-polish',
    moved: [],
    added: [
      'test/golden/comparison-matrix.access-rules-flow.light.svg',
      'test/golden/lifecycle.transfer-panels.light.svg',
      'test/golden/schema.ledger.dressed-panels.svg',
    ],
  },
  {
    item: 'harness-efficiency',
    base: 'refs/tags/panels-for-lifecycle-and-graph',
    moved: [],
    added: [],
  },
  {
    item: 'lifecycle-weight-and-colour',
    base: 'refs/tags/harness-efficiency',
    moved: [],
    added: [
      'test/golden/lifecycle.transfer.weighted.dark.svg',
      'test/golden/lifecycle.transfer.weighted.ir.json',
      'test/golden/lifecycle.transfer.weighted.light.svg',
    ],
  },
  {
    item: 'dress-cross-database-dashes',
    base: 'refs/tags/lifecycle-weight-and-colour',
    moved: [
      'test/golden/schema.ledger.dressed-panels.svg',
      'test/golden/schema.ledger.dressed.svg',
    ],
    added: [],
  },
];

/**
 * Reads `git diff --name-status` text (and `git ls-files --others` text) into the changed paths of golden territory
 * (test/golden/ and the expected folders of fixtures/), by path. Both texts are newline text (a tab between status and path) or
 * NUL text as `-z` gives it. A path in that territory that is not a plain golden name (sub folder, space, non-ASCII,
 * quote) is kept, and `goldenProblems` reports it as `out-of-scope`; paths elsewhere are dropped.
 */
export function changedGoldens(nameStatus: string, untracked: string = ''): GoldenChange[] {
  const found = new Map<string, string>();
  if (nameStatus.includes('\0')) {
    const tokens = nameStatus.split('\0');
    if (tokens[tokens.length - 1] === '') tokens.pop();
    if (tokens.length % 2 !== 0) fail('bad name-status text: a status without a path');
    for (let i = 0; i < tokens.length; i += 2) {
      const status = tokens[i]!;
      const path = tokens[i + 1]!;
      if (status === '' || path === '') fail('bad name-status text: an empty status or path');
      if (inTerritory(path)) found.set(path, status.slice(0, 1));
    }
  } else
    for (const line of nameStatus.split('\n')) {
      if (line.trim() === '') continue;
      const parts = line.split('\t');
      if (parts.length !== 2 || parts[0] === '' || parts[1] === '')
        fail(`bad name-status line: ${JSON.stringify(line.slice(0, 80))}`);
      const [status, path] = parts as [string, string];
      if (inTerritory(path)) found.set(path, status.slice(0, 1));
    }
  const files = untracked.includes('\0') ? untracked.split('\0') : untracked.split('\n');
  for (const line of files) {
    if (line.trim() === '') continue;
    if (inTerritory(line)) found.set(line, 'A');
  }
  return [...found.keys()].sort(byCodeUnit).map((path) => ({ path, status: found.get(path)! }));
}

function indexOfItem(item: string, moves: readonly GoldenMove[]): number {
  const i = moves.findIndex((m) => m.item === item);
  return i >= 0 ? i : fail(`unknown item ${JSON.stringify(item)}`);
}

/** The base ref the item was cut from. Throws for an unknown item. */
export function baseOf(item: string, moves: readonly GoldenMove[] = GOLDEN_MOVES): string {
  return moves[indexOfItem(item, moves)]!.base;
}

/** Every golden the item and all later items may have changed, with the status git reports against the item's base. */
export function allowedSince(
  item: string,
  moves: readonly GoldenMove[] = GOLDEN_MOVES,
): ReadonlyMap<string, GoldenStatus> {
  const allowed = new Map<string, GoldenStatus>();
  for (const entry of moves.slice(indexOfItem(item, moves))) {
    for (const name of entry.added) if (!allowed.has(name)) allowed.set(name, 'A');
    for (const name of entry.moved) if (!allowed.has(name)) allowed.set(name, 'M');
  }
  return allowed;
}

/**
 * Compares what changed against what the item may change: a name outside the allowed set is `unlisted`, a status other
 * than M or A (a delete, rename or type change) is `bad-status`, a different status than the registry asks for is
 * `wrong-status`, a path that is not a plain golden name `out-of-scope`, and with `exact` (the default) a name of the item's own entry that did not change is `missing`.
 */
export function goldenProblems(
  item: string,
  changes: readonly GoldenChange[],
  opts: { exact?: boolean; moves?: readonly GoldenMove[] } = {},
): GoldenProblem[] {
  const moves = opts.moves ?? GOLDEN_MOVES;
  const allowed = allowedSince(item, moves);
  const own = moves[indexOfItem(item, moves)]!;
  const problems: GoldenProblem[] = [];
  const seen = new Set<string>();
  for (const { path, status } of changes) {
    seen.add(path);
    if (!inScope(path)) {
      problems.push({ code: 'out-of-scope', path, status });
      continue;
    }
    const expected = allowed.get(path);
    if (expected === undefined) problems.push({ code: 'unlisted', path, status });
    if (status !== 'M' && status !== 'A') problems.push({ code: 'bad-status', path, status });
    else if (expected !== undefined && expected !== status)
      problems.push({ code: 'wrong-status', path, status, expected });
  }
  if (opts.exact ?? true) {
    for (const [names, expected] of [
      [own.moved, 'M'],
      [own.added, 'A'],
    ] as const)
      for (const path of names)
        if (!seen.has(path)) problems.push({ code: 'missing', path, status: '-', expected });
  }
  return problems.sort((a, b) => byCodeUnit(a.path, b.path) || byCodeUnit(a.code, b.code));
}

/** Faults of the registry itself; empty when it is consistent. Each line names the item or path it is about. */
export function registryProblems(moves: readonly GoldenMove[]): string[] {
  const problems: string[] = [];
  const items = new Set<string>();
  const listedIn = new Map<string, string>(); // name -> the item that listed it first
  moves.forEach((entry, i) => {
    if (items.has(entry.item)) problems.push(`item "${entry.item}" appears twice`);
    items.add(entry.item);
    if (i > 0) {
      const want = `refs/tags/${moves[i - 1]!.item}`;
      if (entry.base !== want)
        problems.push(`item "${entry.item}": base "${entry.base}" is not "${want}"`);
    } else if (entry.base === '') problems.push(`item "${entry.item}": base is empty`);
    const own = new Set<string>();
    for (const [kind, names] of [
      ['moved', entry.moved],
      ['added', entry.added],
    ] as const)
      for (const name of names) {
        if (!inScope(name)) problems.push(`item "${entry.item}": "${name}" is out of scope`);
        if (own.has(name)) problems.push(`item "${entry.item}": "${name}" is listed twice`);
        own.add(name);
        const first = listedIn.get(name);
        if (first !== undefined && first !== entry.item && kind === 'added')
          problems.push(
            `item "${entry.item}": "${name}" is added but item "${first}" already lists it`,
          );
      }
    for (const name of own) if (!listedIn.has(name)) listedIn.set(name, entry.item);
  });
  return problems;
}

/** A runner for git in `cwd` (default: the repository root); returns stdout and throws when git fails. */
export function gitRunner(
  cwd: string = fileURLToPath(new URL('../../', import.meta.url)),
): GitRunner {
  return (args) =>
    execFileSync('git', [...args], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 64 * 1024 * 1024,
    });
}

/** Does this ref name a commit here? A ref that is not a plain name is never one. */
export function haveRef(ref: string, git: GitRunner = gitRunner()): boolean {
  if (!REF.test(ref) || ref.includes('..')) return false;
  try {
    git(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]);
    return true;
  } catch {
    return false;
  }
}

/**
 * The goldens that differ from `base`: against the working tree plus untracked files, or, with `head`, against that
 * ref only. Throws when git fails or a ref is not a plain name.
 */
export function readGoldenChanges(
  base: string,
  opts: { head?: string; git?: GitRunner } = {},
): GoldenChange[] {
  const git = opts.git ?? gitRunner();
  for (const ref of [base, opts.head])
    if (ref !== undefined && (!REF.test(ref) || ref.includes('..')))
      fail(`bad ref ${JSON.stringify(ref.slice(0, 80))}`);
  const refs = opts.head === undefined ? [base] : [base, opts.head];
  const diff = git(['diff', '--name-status', '--no-renames', '-z', ...refs, ...PATHSPEC]);
  if (opts.head !== undefined) return changedGoldens(diff);
  return changedGoldens(
    diff,
    git(['ls-files', '--others', '--exclude-standard', '-z', ...PATHSPEC]),
  );
}

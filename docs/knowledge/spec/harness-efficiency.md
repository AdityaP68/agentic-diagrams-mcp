# Harness efficiency (contract)

Plan: `docs/plans/harness-efficiency.md` section 2. Test tooling only (no `src/`, goldens, lockfile, hooks). Facts
from git at tag `panels-for-lifecycle-and-graph`. Tags and branches share names: write refs as `refs/tags/<name>`.

## Conventions (do not guess)

- `test/helpers/golden-moves.ts` imports only `node:` builtins (never vitest) and uses erasable TypeScript only (no
  enum, namespace, parameter properties), so `.mjs` scripts can import it under Node type stripping:
  ```text
  export type GoldenStatus = 'M' | 'A';  export type GitRunner = (args: readonly string[]) => string; // throws on fail
  export interface GoldenChange { readonly path: string; readonly status: string } // status: git's first letter
  export interface GoldenMove { readonly item: string; readonly base: string;
    readonly moved: readonly string[]; readonly added: readonly string[] }
  export interface GoldenProblem { readonly code: 'unlisted' | 'wrong-status' | 'missing' | 'bad-status' | 'out-of-scope';
    readonly path: string; readonly status: string; readonly expected?: GoldenStatus }
  export const GOLDEN_MOVES: readonly GoldenMove[];
  export function changedGoldens(nameStatus: string, untracked?: string): GoldenChange[];
  export function allowedSince(item: string, moves?: readonly GoldenMove[]): ReadonlyMap<string, GoldenStatus>;
  export function goldenProblems(item: string, changes: readonly GoldenChange[],
    opts?: { exact?: boolean; moves?: readonly GoldenMove[] }): GoldenProblem[];
  export function registryProblems(moves: readonly GoldenMove[]): string[];
  export function baseOf(item: string, moves?: readonly GoldenMove[]): string;   // unknown item throws
  export function gitRunner(cwd?: string): GitRunner;  // cwd default: repo root
  export function haveRef(ref: string, git?: GitRunner): boolean;  // rev-parse --verify --quiet <ref>^{commit}
  export function readGoldenChanges(base: string, opts?: { head?: string; git?: GitRunner }): GoldenChange[];
  ```
- Registry data: the literal array `GOLDEN_MOVES` in that file, one entry per tagged item, **append-only, array order
  = tag order**. `item` = tag name; `base` = `'e473c5b'` for the first entry, then `refs/tags/<previous item>`. Items
  that moved nothing have empty lists. The 25 entries (moved/added): shapes-and-ends (6/10, both style tables in
  moved), readable-pictures (5/0), formatting-baseline, member-rows (3/7), lifecycle-kind (0/4), canvas-core (0/2),
  canvas-routing (2/3), sequence-frames (0/3), agent-friction, matrix-styling (0/3), process-kind (0/2),
  routing-and-labels (18/0), authored-retest, authored-kind-fixes (0/3), side-panels (0/3), png-scale (0/2),
  atomic-output-writes, state-machine-readability (0/2), schema-to-dressed-er (0/1), authored-retest-3,
  guide-and-validate-text, end-label-layer (6/0), process-band-polish (2/1), panels-for-lifecycle-and-graph (0/3),
  harness-efficiency (0/0). Lists = scoped `git diff --name-status --no-renames <base> refs/tags/<item>`. Each later
  item appends its own entry (its planned names) in its test task.
- Scope: a golden is a path matching `^test/golden/[A-Za-z0-9._-]+$` or
  `^fixtures/([A-Za-z0-9._-]+/)+expected/([A-Za-z0-9._-]+/)*[A-Za-z0-9._-]+$` (not `.svg` only: `.txt`, `.json` exist).
- A guard (its own `git`, `haveBase`, MOVED/LATER/ADDED literals and diff code are removed) calls:
  ```text
  const ITEM = 'end-label-layer'; const BASE = baseOf(ITEM);
  it(`goldens against ${BASE}`, (ctx) => { if (!haveRef(BASE)) return ctx.skip();
    expect(goldenProblems(ITEM, readGoldenChanges(BASE), { exact: true })).toEqual([]); });
  ```
  Guard -> item (exact): `test/styles/goldens-unchanged` -> shapes-and-ends (false), `member-rows/goldens-unchanged`
  -> readable-pictures (false; old base `0dd744f` = its base), `routing-and-labels/goldens-moved` -> routing-and-labels
  (false), `guide-and-validate-text/nothing-moves` -> its item (false), the other three guards -> their item (true).
- Scripts (in `scripts/`) export pure functions; the body runs only as main, when `import.meta.url` equals
  `pathToFileURL(realpathSync(process.argv[1])).href` (`argv[1]` may be undefined). Errors: the helper throws
  `Error('golden-moves: <what>')`; scripts print `<name>: <what>` on stderr (`gate:`, `loop-commit:`, `golden-pairs:`,
  `snapshots:update:`), no stack trace. Exit 2 = usage error, decided before anything runs or is written.
  ```text
  gate.mjs:        failedFiles(report: unknown, root: string): string[]
    classify(first: unknown, rerun: unknown | null, root: string): { red: string[]; flaky: string[] }
    exitCode(c: { red: string[]; flaky: string[] }): 0 | 1 | 3
    resolveOut(out: string | undefined, root: string): string   // absolute
  loop-commit.mjs: parsePorcelainZ(text: string): { xy: string; path: string; orig?: string }[]
    selectPaths(entries, opts?: { exclude?: string[] }): { add: string[]; skip: string[];
      refused: { path: string; reason: 'protected' | 'no-snapshot-line' }[] }
    parseArgs(argv: string[]): { apply: boolean; exclude: string[]; messageFile?: string; tag?: string }
  golden-pairs.mjs: pairPlan(changes: GoldenChange[]): { path: string; status: string; png: string | null }[]
    safeStem(path: string): string;  resolveOut (same contract as gate)
  snapshots-update.ts: parseArgs(argv: readonly string[], exists: (p: string) => boolean):
      { reason: string; files: string[] | null }   // throws Error(message)
    buildCommand(files: string[] | null): { cmd: string; args: string[] }
    logLine(reason: string, files: string[] | null, now: Date): string
  ```
- `node scripts/gate.mjs [--out <dir>]` (npm `gate`, default out `work/gate/`): `tsc --noEmit`, then eslint; either
  failing is red and no tests run. Then `run-guarded.mjs vitest run`, default reporter plus JSON to `<out>/first.json`;
  then only the failed files in one run with `--maxWorkers=2`, JSON to `<out>/rerun.json`. Writes `<out>/summary.json`
  = `{ result: 'green'|'flaky'|'red', static: 'ok'|'typecheck'|'lint', red: string[], flaky: string[] }` (repo-relative,
  code-unit sorted). Stdout ends with `red <path>` / `flaky <path>` lines, then `gate: <result> (red <n>, flaky <m>)`.
  Exit 0 green, 3 flaky only, 1 red. Report fields read: `testResults[].name` (absolute) and `.status`
  (`passed`/`failed`); all else ignored.
- `node scripts/loop-commit.mjs [--exclude <path>]... [--apply --message-file <file> --tag <name>]` (npm
  `loop:commit`). Dry run by default: reads `git status --porcelain=v1 -z --untracked-files=all`; prints
  `add <XY> <path>`, `skip <XY> <path>` (sorted by path) and `refuse <reason> <path>` lines, then
  `loop-commit: <n> paths (dry run)` or `loop-commit: refused <n>`. `--apply`, only when nothing is refused:
  `git add -A -- <paths>`, `git commit -F <file>`, `git tag <name>` (name `^[a-z0-9]+(-[a-z0-9]+)*$`, must not
  exist). Exit 0 ok, 1 refused, 2 usage (`--apply` without both other flags). Writes no file.
- `node scripts/golden-pairs.mjs --base <ref> [--head <ref>] [--out <dir>]` (npm `golden:pairs`, default out
  `work/golden-pairs/`; no `--head` = working tree plus untracked). Per changed `.svg` golden one PNG
  `<NN>-<stem>.png` (NN 1-based, 2 digits, path order; stem = file name without `.svg`, chars outside `[A-Za-z0-9._-]`
  become `_`): before left (blank for `A`), after right, resvg with the bundled font. Writes `<out>/index.json` =
  `[{ path, status, png }]` (`png` null for non-svg). Stdout `<status> <path> <png|->` lines, then
  `golden-pairs: <n> goldens`. Exit 0, 1 on render or git failure, 2 usage.
- `resolveOut`: allowed under `<repo>/work/` or an absolute path outside the repo (a scratchpad); any other path in
  the repo, or a `..` segment, is a usage error.
- `npm run snapshots:update -- --reason <text...> [--files <test file>...]`: a flag takes the tokens up to the other.
- Git-reading parts are tested without a repo: fixture text into the pure functions, or a fake `GitRunner` (records
  argv, returns canned text). Tests that read this repo skip when the ref is missing (`haveRef`).
- Existing tests that may change: only the 7 guards (lists and diff code go to the registry; hash pins, IR diffs,
  style-table entries, byte comparisons and tool-surface checks stay). Titles keep their words except changed counts
  (routing "29 names" -> 18; process-band-polish "six" / "four added" -> its own three). In the end-label-layer and
  panels guards, "package.json unchanged" narrows to `dependencies`, `devDependencies` and the lockfile bytes (npm
  script lines are added). New tests: `test/harness-efficiency/*.test.ts`. `docs/rules.md` is NOT edited (four guards
  pin its byte size).

## Rules

- R1 `changedGoldens`: lines `<status>\t<path>` (or NUL-separated `<status>\0<path>\0` as `-z` gives it); empty lines ignored; a
  line without a tab throws; a path outside golden territory (`test/golden/` and any `expected/` folder of `fixtures/`) is
  dropped; a path inside it that is not a plain golden name (sub folder, space, non-ASCII, quote, `..`) is KEPT and
  `goldenProblems` reports it as `out-of-scope`, never dropped silently; status = first letter (`R100` -> `R`); untracked
  lines (`<path>`) give `A`; sorted by path (code unit).
- R2 `allowedSince(item)` = union of the item's entry and every later one. Status = `A` when the first entry in that
  range listing the path has it in `added`, else `M`. Unknown item throws.
- R3 `goldenProblems`: a path that is not a plain golden name -> `out-of-scope` (nothing else is checked for it); not in
  `allowedSince` -> `unlisted`; status not `M`/`A` -> `bad-status` (deletes, renames,
  type changes never pass); status differs -> `wrong-status`; with `exact` (default true) a name of the item's own
  entry absent from `changes` -> `missing` (later entries optional). Sorted by path, then code.
- R4 `registryProblems(GOLDEN_MOVES)` is empty; it reports a name out of scope, an item twice, a name twice in one
  entry, a name in two entries unless the later has it in `moved`, a base other than `refs/tags/<previous item>`.
- R5 Each entry with both refs present equals the scoped git diff `<base> refs/tags/<item>` (last open entry exempt).
- R6 Parity: per guard, the names of `allowedSince(item)` equal the guard's frozen literal set (lists plus pattern
  matches among goldens at HEAD and base), except routing-and-labels: literal minus 11 never-moved names
  (`shape-sheet.elk.{classic,line}-{dark,light}.svg`, `line-style.graph.elk.line-{dark,light}.svg`,
  `lifecycle.order.{light,dark,engineer.light}.svg`, `style-parity.json`, `style-spec-hashes.json`). Never wider.
- R7 `readGoldenChanges(base)` runs exactly `diff --name-status --no-renames -z <base> -- test/golden fixtures` and
  `ls-files --others --exclude-standard -z -- test/golden fixtures` (`-z`: no git quoting of odd names); with `head`:
  `diff ... -z <base> <head> -- ...` only.
- R8 snapshots-update: `--reason` non-blank; `--files`, when given, at least one path, each relative posix, no `..`,
  under `test/`, ending `.test.ts`, existing; all checked before the log line is appended. `buildCommand(null)` =
  `{ cmd: 'npx', args: ['vitest', 'run', '-u'] }`; with files
  `{ cmd: 'node', args: ['scripts/run-guarded.mjs', 'vitest', 'run', '-u', ...files] }`. `logLine` =
  `- <ISO time> <reason>` plus ` (files: <a> <b>)` when scoped, then `\n`. `SNAPSHOT_REASON` env kept.
- R9 gate: failed in `first`, passed in `rerun` -> flaky; failed twice, absent from `rerun`, or `rerun` null -> red;
  `first` without a `testResults` array -> red (worker crash).
- R10 loop-commit: tracked changes added; untracked only under `src/`, `test/`, `schema/`, `scripts/`,
  `docs/knowledge/`, `docs/plans/`; skipped (prefix match, tracked or untracked): `docs/loop/`, `audits/`, `.vitest/`, `work/`, `docs/site/_work/`,
  `docs/plans/autonomous-loop.md`, `docs/plans/harness-lanes.md`, `docs/context-harness-plan-v2.md`,
  `docs/harness-gaps.md`, `--exclude` prefixes.
  Refused `protected`: `package-lock.json`, `CLAUDE.md`, `.claude/**`, `scripts/hooks/**`, `fixtures/**/expected/**`;
  `no-snapshot-line`: a `test/golden/` path selected without `docs/snapshot-changes.md`. Renames add both paths.
- R11 golden-pairs writes only `index.json` and PNGs in the out dir; refs match `^(refs/tags/)?[A-Za-z0-9][A-Za-z0-9._/-]*$`.

## Tests (T1-T9 and T11 are red before implementation; T10 is green before and after)

- T1 `changedGoldens` on fixture text: scope filter, `R100` -> `R`, untracked -> `A`, sorted, bad line throws (R1).
- T2 3-entry fixture registry: unlisted fails, listed passes, added-as-moved `wrong-status`, `D` `bad-status`,
  `missing` only with exact, later optional, unknown item throws (R2, R3).
- T3 `registryProblems(GOLDEN_MOVES)` is `[]`, 25 entries, first shapes-and-ends; each R4 fault injected is found.
- T4 registry vs git per entry, skipped when a ref is missing (R5).
- T5 parity with frozen literals copied from the 7 guards at tag `panels-for-lifecycle-and-graph` (R6); negative
  control: an injected unlisted golden and a wrong status fail all 7 items.
- T6 `readGoldenChanges` with a fake runner: exact argv for both forms (R7); on this repo every guard item has `[]`.
- T7 snapshots-update `parseArgs`, `buildCommand`, `logLine` (R8); importing the script runs nothing.
- T8 gate `classify`/`exitCode` from sample reports (0 green, 3 flaky, 1 red, crash red); `resolveOut` (R9).
- T9 loop-commit on fixture `-z` text: untracked `src/ir/x.ts` added; `docs/loop/`, `audits/`, `.vitest/`, `work/`
  skipped; each protected path refused; golden without snapshot line refused; rename; proof 4: porcelain built from
  `git show --name-status refs/tags/panels-for-lifecycle-and-graph` (A as `??`, M as ` M`) selects exactly that
  commit's paths (skip if the tag is missing) (R10).
- T10 the 7 migrated guards pass on this repo with the same base commits as before.
- T11 golden-pairs `pairPlan`/`safeStem`, `resolveOut` refusals; a run with `--base refs/tags/end-label-layer --head
refs/tags/process-band-polish --out <tmp>` gives exactly 3 items (2 `M`, 1 `A`), PNG signatures, nothing else (R11).

# Harness efficiency (plan)

2026-12-15, `lead`. Owner asked for a faster, cheaper, more accurate harness. Queue item `harness-efficiency`, run right
after row 51 (`panels-for-lifecycle-and-graph`) is tagged and before row 52, so every later item gains. Evidence:
journal lines 40-177, `docs/lessons.md` 54/86/96/111, the guard tests named below, `scripts/snapshots-update.ts`,
`scripts/check-changed.mjs`, `scripts/hooks/stop-check.mjs`.

## 1. Ranked list

Savings are per loop item, from the journal (implementer 250-340k, test-writer 190-275k, lead 60-210k per item; one
full run 15-20 min awake, hours under load). "Allowed" is checked against the never-list in `autonomous-loop.md` 4.

| #   | change                                                                                                                                                                                                                                                       | saving per item                                                                | risk                                                          | files                                                             | allowed                                             |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------ | ------------------------------------------------------------- | ----------------------------------------------------------------- | --------------------------------------------------- |
| 1   | Guesses do not block: test-writer marks each guess `GUESS(Gn)` and finishes; lead settles guesses beside the implementer; only changed guesses go back (most items kept all: C1-C15, C1-C20, C1-C16)                                                         | one serial lead turn: 60-110k tokens, 30-60 min                                | low; an overturned guess costs one test edit                  | `docs/loop/prompt.md`                                             | yes, no code                                        |
| 2   | One golden-move registry: `test/helpers/golden-moves.ts` (one entry per item: base tag, moved, added); the 7 guards read it                                                                                                                                  | 20-40k tokens, 10-20 min, and the missed-guard full rerun (routing-and-labels) | medium: guards are safety tests; parity test required         | new helper + 7 guard tests                                        | yes (tests, not goldens)                            |
| 3   | Scoped golden update: `snapshots:update -- --reason "..." --files <tests>` writes goldens from the listed tests only, under the network guard; the one full gate run follows and finds any unlisted move                                                     | one full run (15-20 min, more under load); no guard red in the writing run     | low-medium: a missed golden shows as a red gate, not silently | `scripts/snapshots-update.ts`, `docs/decisions.md`                | yes (script, the tool)                              |
| 4   | Gate runner `scripts/gate.mjs`: one full `check` with a JSON report in `work/gate/`, reruns only failed files alone (2 workers), prints red vs flaky; exit 0 green, 3 flaky-only, 1 red                                                                      | 10-20 min of hand reruns (A7, histogram, worker crash)                         | low; it labels, never hides                                   | new script, `package.json` script line, `.gitignore` (`.vitest/`) | yes                                                 |
| 5   | Commit helper `scripts/loop-commit.mjs`: dry run prints the exact path list (tracked changes + untracked under src/ test/ schema/ docs/knowledge docs/plans), excludes never-commit paths, fails on protected paths; `--apply` adds, commits with `-F`, tags | 5-10 min, 5-10k tokens; removes the row-51 MEDIUM class                        | low; dry run by default                                       | new script                                                        | yes                                                 |
| 6   | Pair sheet `scripts/golden-pairs.mjs --base <tag>`: each moved/added golden as one before / after PNG (git show + resvg), plus an index                                                                                                                      | lead eye check 15-25k tokens, 10 min                                           | low, writes `work/` only                                      | new script                                                        | yes                                                 |
| 7   | `check:changed -- --base <last done tag>` always (default `main` grows with every item); helpers never run the full suite                                                                                                                                    | 5-15 min per call, less load                                                   | none                                                          | `docs/loop/prompt.md`                                             | yes, no code                                        |
| 8   | Resume helpers with `SendMessage <id>` for fix passes and after limits (keeps cache) instead of new launches; record the id at launch                                                                                                                        | 50-150k tokens per avoided relaunch                                            | none                                                          | `docs/loop/prompt.md`                                             | yes, no code                                        |
| 9   | Stop hook runs full `npm run check` at each main turn end (300 s cap); switch it to `check:changed --base <tag>`                                                                                                                                             | minutes and load each turn                                                     | low                                                           | `scripts/hooks/stop-check.mjs`                                    | **no, owner**                                       |
| 10  | Ledger/journal lines by script                                                                                                                                                                                                                               | small                                                                          | journal must be edited with Edit only (loop rule 1)           | none                                                              | dropped; take tokens from the helper result instead |

Dropped or corrected from the brief: item 8 (ledger already is a tool; journal by script breaks the loop rule). Found
beyond the brief: 9 (Stop hook) and a stale `docs/lessons.md` line 96 ("no Co-Authored-By trailer") that every
commit since contradicts. Owner calls: 9 and line 96.

## 2. Queue item `harness-efficiency` (rows 2-6 above; rows 1, 7, 8 go into the prompt now)

Budget: 350k helper tokens (test-writer 90k, implementer 150k, reviewer 80k, lead 30k), 3-4 h wall. Branch from the
row 51 tag. Writes no `src/`, goldens, `expected/`, lockfile, `tasks.jsonl`, `.claude/`, hooks or `CLAUDE.md`.

Tasks (tests first, one test-writer, one implementer, then an Opus review of T2):

- T1 tests (test-writer, new files `test/harness-efficiency/*.test.ts`):
  - registry: `changedGoldens(diffLines)` is pure; `allowedSince(item)` = own entry + all later entries; an unlisted
    golden fails, a listed one passes, an added file in `moved` fails (status must match); entry order = tag chain;
    every entry's names match `^test/golden/[A-Za-z0-9._-]+\.svg$` or `fixtures/**/expected/**`; no name in two
    entries unless the later one is `moved`.
  - parity: for each of the 7 guards, the set the registry gives equals the literal set the guard holds today (copy
    the literals into the test as frozen data before migration).
  - snapshots-update: argument parsing (`--files` required paths exist and are under `test/`, reason required), argv
    built for vitest (`run -u <files>` through `run-guarded.mjs`), without `--files` behaviour is unchanged.
  - gate: classify from a sample vitest JSON report (fail-then-pass = flaky, fail-twice = red, exit codes 0/3/1).
  - loop-commit: from a fixture `git status --porcelain=v1 -z` text, the path list includes untracked `src/ir/x.ts`,
    excludes `docs/loop/`, `audits/`, `.vitest/`, `work/`; protected path (lockfile, `expected/`, `.claude/`,
    `scripts/hooks/`, `CLAUDE.md`) makes it fail; golden changes without a `docs/snapshot-changes.md` line fail.
  - golden-pairs: name list from a fixture diff; output names are safe file names; writes only under `work/`.
- T2 registry + migration: `test/helpers/golden-moves.ts`, then `test/member-rows/goldens-unchanged`,
  `test/styles/goldens-unchanged`, `test/routing-and-labels/goldens-moved`, `test/end-label-layer/surface-and-goldens`,
  `test/guide-and-validate-text/nothing-moves`, `test/process-band-polish/goldens-and-surface` (T13),
  `test/panels-for-lifecycle-and-graph/goldens-and-surface` read it. One shared `git` reader replaces the four copies.
  Highest risk: a guard that silently allows more than before. Opus review targets this.
- T3 `scripts/snapshots-update.ts` `--files`; T4 `scripts/gate.mjs`; T5 `scripts/loop-commit.mjs`; T6
  `scripts/golden-pairs.mjs`; npm script lines `gate`, `loop:commit`, `golden:pairs`.
- T7 docs: one `docs/decisions.md` line (scoped update, registry), `docs/rules.md` Process line (registry + scripts,
  stays under 45 lines), `autonomous-loop.md` 3.5/3.7/3.8 point to the scripts (lead decision, recorded).

Proof nothing else changed:

1. `git diff --name-only <row-51 tag> -- src schema test/golden fixtures package-lock.json docs/ledger` is empty.
2. `npx vitest list --json` before and after: identical test names except the new `test/harness-efficiency/` ones;
   full pass count = before + new.
3. Parity test (T1) green; negative control: an injected unlisted golden makes each migrated guard fail.
4. `loop-commit` dry run against the row-51 commit's tree reproduces `git show --name-status <row-51 tag>` exactly.
5. `golden-pairs --base end-label-layer` on `process-band-polish` lists exactly its 3 goldens; eye-open one PNG.

## 3. Prompt edits to adopt now (append to `docs/loop/prompt.md` after line 15)

```
**Harness rules (lead, 2026-12-15):**
- Guesses do not block. The test-writer writes each spec guess as a `GUESS(Gn): <what it assumed>` comment and in its
  report, and finishes. The implementer starts at once; the lead settles the guesses beside it. Only overturned
  guesses go back to the test-writer, batched with the review fixes.
- Spec pages carry a "Conventions" block the test-writer must not guess: error code and path style (`draw.panels[0].x`),
  hash and fingerprint inputs, what each entry point returns on success and refusal, id prefixes, which existing tests
  and guard lists may change. The lead writes it with the plan.
- Gates use the last done tag: `npm run check:changed -- --base <last done tag>`. Helpers run only
  `npm run test:unit -- <their files>` or check:changed; only the main thread starts a full run, never two at once.
- Fix passes and limit resumes go to the same helper with SendMessage <agent id>; write the id in the journal line
  when a helper is launched. Launch a new helper only when the old one's context is spent or the role changes.
- Journal token figure: take it from the helper's result usage; write "n/m" only if none was returned.
- Golden step: after `snapshots:update`, list moved goldens with `git diff --name-status <base tag> -- test/golden
  fixtures` plus untracked, compare with the plan's list, then one full run. A guard red in the writing run is
  expected; judge guards on the following run only.
- Commit: build the path list from `git status --porcelain` with untracked src/, test/, schema/, docs/knowledge/,
  docs/plans/ files included; print it, check it against the plan, then `git add -- <paths>` and `git commit -F <file>`.
```

## 4. Owner decisions

- Stop hook (row 9): recommend `check:changed --base <last tag>` instead of the full check; only the owner edits hooks.
- `docs/lessons.md` line 96 vs the trailer on every recent commit: recommend keeping the trailer and marking line 96
  superseded.
- Order: recommend `harness-efficiency` right after row 51, before row 52 (its plan, written ahead, edits guard lists
  by hand and must be re-checked to use the registry).

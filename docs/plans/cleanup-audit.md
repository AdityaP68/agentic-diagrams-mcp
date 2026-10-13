# Cleanup audit (2026-10-13)

Read-only audit of code, tests, scripts, docs, plugin and repo hygiene. Nothing was changed; this is the work list for later. It widens `docs/plans/naming-cleanup.md` (milestone codes) to everything else found. Ids (`N1`, `D3`, ...) are for referring to items in later sessions.

Health baseline at audit time: `npm run lint` clean, `prettier --check` clean, `tsc` clean except two unused-declaration errors (D2). Counts below come from `git ls-files`, grep and ad-hoc ESLint rules run without changing config. The helper scripts are in `work/audit-*.mjs` (gitignored, rerunnable).

Effort: S = under an hour, M = a session, L = several sessions. Risk: how likely the change breaks behavior or goldens.

## Progress

Quick wins done 2026-10-13 (gate: typecheck, lint, 3,169 unit tests, format, all green):

- R1 done: five merged worktrees and branches removed (834 MB).
- R2 partly: deleted `analyze-sample.ts`, `render-sample.ts`, `m6-sample.ts`; kept `graph-preview.ts`, `chart-preview.ts` and `svg-to-png.mjs` as visual dev aids (decide later whether to give them `npm run` entries).
- R4 done: empty `docs/knowledge/vendor/` removed, brief line corrected.
- R7 done: the catalog table generator moved from `src/catalog-matrix.ts` to `scripts/catalog-matrix-lib.ts`.
- D1, D2 done: three dead exports and two unused declarations removed; `noUnusedLocals` and `noUnusedParameters` are now on in `tsconfig.json`.
- X5 done: broken references fixed in four plans, the add-renderer skill and the font README (which now points at the license file that ships).
- X9 done: root `README.md`.
- X3 partly: `STATE.md` refreshed (tag line, test count; install steps now live in the README).
- N7 not done: the server and plugin are `0.1.0` but `package.json` is `0.0.0`. Changing it means regenerating `package-lock.json` (never by hand); do it with the next dependency or release step.

## 1. Summary

| Area                                  | Finding                                                                                                                                 | Size |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| Milestone codes (`m5`)                | 264 tracked paths, 173 lines in 56 `src` files, 718 doc lines, 15 tags, 3 scripts                                                       | L    |
| Stale local leftovers                 | 5 merged git worktrees and branches (834 MB), 71 MB plugin build, 103 MB `work/`                                                        | S    |
| Duplicated code                       | zod error mapping written 3 times, worker pool written 3 times, treemap and sunburst written twice, several small helpers               | M    |
| God functions                         | 19 functions over 150 lines, 51 over complexity 25 (worst: 99), a 1,881-line parser file                                                | L    |
| Stale docs                            | the project brief describes a tool surface and engines that no longer exist; evidence pack misses the newest write surface; broken refs | M    |
| Structure built for the build process | per-milestone registries and shells, tests named by who wrote them, `src/` referencing `test/` paths                                    | M    |

## 2. Naming: milestone codes and process-driven names

The existing plan (`naming-cleanup.md`) stands and its audit numbers still hold. New findings that change or extend it:

- **N1. Production code depends on golden file names.** `src/catalog-tools.ts:25-76` builds `evidence:` paths such as `test/golden/m6.${id}.light.svg` and `test/golden/m4.imports.ts-repo.ir.txt`. Renaming goldens silently breaks the catalog. Decide first: either keep the evidence list out of `src/` (derive it in the catalog test) or update it in the same commit. S, medium risk.
- **N2. Per-milestone indirection files that should not exist after the rename.**
  - `src/tools/m4.ts` (11 lines), `m5.ts` (9), `m7b.ts` (9) only re-export registrations; `m6.ts`, `m7a.ts`, `m8.ts` hold real tools but are named by milestone.
  - `src/tools/index.ts` registers "milestone-owned files" ("each milestone edits only its own file"): a merge-conflict workaround from the parallel build. Replace with one flat list of tools by name.
  - `src/catalog-status/m3..m11.ts` is 9 files and 146 lines for one set of ids (`m3.ts` is a single line). Replace with one table in `catalog.ts` or one `supported.ts`.
  - `src/render/custom/m5.ts`, `m6.ts` and their payload types `M5Payload`, `M6Payload`, `M6Stats`.
- **N3. Directories named by milestone that hold one concern spread across many places.** Data structures live in `src/ds/`, `src/render/m5/`, `src/render/custom/m5.ts`, `src/tools/m5.ts`, `test/m5/`. Pick one home (`src/data-structures/` with `build/`, `render/`, `trace/`). Same for `src/m7a/` (shared analysis pipeline: worker, pool, YAML, text helpers; used by `src/infra/*`), which also hides a third worker pool (D3).
- **N4. Test names describe who wrote them, not what they test:** `gt-*` (ground truth), `bb-*` and `*.blackbox.test.ts` (black box), `review-regressions`, `m4.blackbox`. Rename to the subject (`analyze-git.test.ts`) and keep the "written without reading the implementation" note in the file header. Also `test/trial/` (tests) next to `test/trials/` (fixtures) is confusing: rename the second to `test/fixtures/trial/`.
- **N5. Comments that narrate the build instead of the code,** for example "Tools owned by milestone M7A", "(M13)", "Worker thread entry for the M7a analyzers". Reword to what the code does; add the planned lint test that bans `M<n>` in `src/`.
- **N6. Scripts:** `scripts/m6-sample.ts`, `chart-preview.ts` (milestone words in comments), `evidence-pack.mjs` (one mention).
- **N7. Version mismatch:** `package.json` is `0.0.0`, `plugin/.claude-plugin/plugin.json` is `0.1.0`. One version, one source (the plugin pack script can copy it).
- **N8. Tags:** 15 milestone tags (`m0..m13`, `m7a`, `m7b`) beside descriptive ones (`line-style`, `explicit-use`, `cheap-check`, `diagram-trial`, `data-structure-params`). Decision for the owner, already listed in the naming plan.

Order: N1 first (it blocks the golden rename), then N2 and N3 with the source rename, N4 with the test rename, N5/N6 last with the lint test.

## 3. Things that can be deleted or archived

- **R1. Five stale worktrees and branches** `worktree-agent-a4eaeae1…`, `a734d656…`, `a959f60d…`, `aabf7129…`, `af62ec8e…` (834 MB under `.claude/worktrees/`). Each is 0 commits ahead of `main` and has no uncommitted changes, so nothing is lost. Remove with `git worktree remove <path>` then `git branch -d <branch>`. S, no risk.
- **R2. Scripts nothing references:** `scripts/analyze-sample.ts`, `graph-preview.ts`, `m6-sample.ts`, `render-sample.ts`, `svg-to-png.mjs`. `chart-preview.ts` is mentioned only in a history note. Delete or fold into one `npm run preview` script. S.
- **R3. Mutation and coverage setup that cannot run:** `stryker.config.json`, `vitest.mutation.config.ts`, and the `mutation`/`coverage` scripts need tools that are not installed (owner action 1 in `STATE.md`). Either install and record the numbers, or delete the config until it is wanted. S.
- **R4. Empty `docs/knowledge/vendor/`** (only `.gitkeep`): the brief promised offline API docs that were never added. Remove the directory and the brief's claim. S.
- **R5. Generated or local dirs worth clearing now and then:** `plugin/runtime/` (71 MB, regenerated by `plugin:pack`), `work/` (103 MB: `trial` 75 MB, `perf` 19 MB, `scratch` 6.5 MB), `dist/`. All ignored, so no repo impact; just disk.
- **R6. `docs/trials/results.jsonl` (370 KB) is a growing log tracked in git.** Decide: keep only the summary, or git-ignore the raw runs. S.
- **R7. `src/catalog-matrix.ts`** is a docs generator living in `src/`; only `scripts/catalog-matrix.ts` and one test use it. Move to `scripts/`. S.
- **R8. Root `.mcp.json` has `"mcpServers": {}`.** Confirm it is intentional (the plugin has its own); otherwise delete.
- **R9. Process telemetry to decide on (not delete blindly):** `docs/ledger/` (17 plan JSON files, `tasks.jsonl`, `REPORT.md`, `calibration.md`), the ledger/usage scripts and the `token-ledger` skill. They served the build-cost experiment. Keep, archive under `docs/history/`, or drop together with the hooks that feed them.

## 4. Dead and over-exposed code

- **D1. Truly unused exports:** `isKind` (`src/diagrams/index.ts`), `GraphInput` (`src/ir/schema.ts`), `TERM` (`src/schema/lex.ts`).
- **D2. Unused declarations the compiler reports with `--noUnusedLocals --noUnusedParameters`:** parameter `t` at `src/calls/build.ts:84`, property `deadlineAt` at `src/parse/pool.ts:93`. Fix both, then turn the two flags on in `tsconfig.json` so it stays clean. S.
- **D3. 233 exports are used only inside their own file** (mostly zod schemas, types and `render*` functions exposed by the `export` keyword, for example every chart kind in `src/diagrams/chart-*.ts`), and 43 more are used only by tests (for example `chooseEngine`, `contentHash`, `compileGlob`, `gitEnv`). The first group is API noise; the second is fine when it is a deliberate test seam, but mark those with a comment or move the helper to its own module. Low priority, M, do after the renames so it is done once. A knip-style check would automate it, but that is a new dev dependency (needs the `dep-vetting` skill and owner OK); the ad-hoc script `work/audit-exports.mjs` does the job without one.

## 5. Duplication

- **C1. Zod error mapping exists three times:**
  - `src/errors.ts`: `safeGot`, `valueAt`, `pathToString`, `issuesFromZod`;
  - `src/diagrams/common.ts:88-130`: the same four under the names `safeGot`, `valueAt`, `pathStr`, `issuesFromZod` (differences: shows text through `showText`, handles `unrecognized_keys`);
  - `src/ds/schema.ts:230-262`: `valueAt` again plus its own `dotted` and `fromZod`.
    Make one module that takes a small options object for the differences. M, medium risk (error messages are in goldens and e2e tests; keep output byte-identical).
- **C2. Three worker-thread pools:** `src/render/pool.ts` (`runInWorker`, three overload copies and a `spawn`), `src/m7a/pool.ts` (`spawn`, same pattern, comment says "same pattern as src/render/pool.ts"), `src/parse/pool.ts` (229 lines). All sit on `src/worker-slots.ts`. One generic `runInWorker(workerUrl, job, limits)` would remove about 300 lines and one place to fix timeouts (the `PARALLEL.md` note "the owner unifies at merge" was never done). M, high care: this is the deadline and memory-limit path.
- **C3. Treemap and sunburst written twice:** `src/fs/render/treemap.ts`, `sunburst.ts` and `src/diagrams/chart-tree.ts` (`renderTreemap`, `renderSunburst`). Check whether the filesystem versions can call the chart ones. M.
- **C4. Small repeated helpers:** `esc` (`src/render/svg.ts`, `src/m7a/text.ts`), `discover` (`src/imports/discover.ts`, `src/m7a/files.ts`), `uniqueIds` (`src/diagrams/common.ts`, `src/symbols/index.ts`), `flatten`, `countLines` (`src/parse/extract.ts`, `src/fs/walk.ts`), `dotted` (`src/parse/symbols.ts`, `src/parse/extract.ts`). Verify each is really the same before merging. S each.
- **C5. 17 `register` functions that share a try/parse/safe/addPreview skeleton (spot-checked in four, not all).** After N2, a tiny `defineTool({name, schema, run})` helper would remove the repetition. M.

## 6. Code smells in `src`

- **S1. God functions (lines / cyclomatic complexity):**

  | Function                          | File                        | Lines    | Complexity |
  | --------------------------------- | --------------------------- | -------- | ---------- |
  | `buildCallGraph`                  | `src/calls/build.ts:127`    | 378      | 99         |
  | `buildImportGraph`                | `src/imports/build.ts:87`   | 367      | 60         |
  | `analyzeSchema`                   | `src/schema/index.ts:26`    | 340      | n/a        |
  | `analyzeGit`                      | `src/gitlog/analyze.ts:104` | 336      | 78         |
  | `analyzeOpenapi`                  | `src/openapi/index.ts:73`   | 302      | n/a        |
  | `jsVisit`                         | `src/parse/symbols.ts:769`  | 296      | n/a        |
  | `analyzeBpmn`                     | `src/bpmn/index.ts:75`      | 295      | 73         |
  | `analyzeTerraform`                | `src/infra/terraform.ts:66` | 274      | 71         |
  | `buildTypeGraph`                  | `src/types/build.ts:77`     | 271      | n/a        |
  | `buildK8s`                        | `src/infra/k8s.ts:125`      | 238      | 56         |
  | `lex`                             | `src/schema/lex.ts:39`      | 224      | n/a        |
  | `analyzeCompose`, `analyzeGitlab` | `src/infra/`                | 196, 204 | 56, 33     |
  | `readRepo`                        | `src/gitlog/repo.ts:116`    | 158      | 54         |
  | `loadConfig`                      | `src/config.ts:76`          | n/a      | 46         |

  Totals with thresholds 150 lines / complexity 25 / depth 5 / 6 parameters: 19 / 51 / 13 / 7 functions. Split each into discover, parse, build, finish stages (the shared shape already exists in `src/m7a/run.ts`). L, do one analyzer at a time behind its existing goldens and e2e tests. 7 functions have 7 to 10 parameters (`textFitsSector` has 10, `hitsBox` 9, the `src/tools/m7a.ts:75` handler 9): use an options object.

- **S2. Oversized files:** `src/parse/symbols.ts` 1,881 lines (JS, Python, Java visitors together: split per language), `src/schema/parse.ts` 839, `src/diagrams/chart-common.ts` 716, `src/symbols/index.ts` 634, `src/mermaid/validate.ts` 572. `src/sandbox.ts` (636) is security-critical and cohesive; leave it, but note that it is the one file where a bug has a security cost.
- **S3. Type-safety escapes:** 13 `as unknown as`, two files with a blanket `no-explicit-any` disable and `p: any` parameters (`src/ds/build/index.ts:15`, `src/ds/trace/index.ts:9`), a `progressCallback … as unknown as void` hack (`src/parse/extract.ts:333`), repeated record casts in `src/ds/build/ops.ts:20-36`, and `src/tools/m7a.ts:90` casting tool args. Replace `any` with the per-kind param types the zod schemas already produce.
- **S4. Reaching into SDK internals:** `src/tools/recording.ts:26-77` replaces `server.registerTool` and reads the private `_requestHandlers` map. It works with the pinned SDK 1.31.0 but breaks silently on an upgrade. Add a test that fails loudly when the field is missing (check whether one exists) or wrap tools through our own `defineTool` (C5) so no patching is needed.
- **S5. Lint is the bare recommended set.** Add warning-level rules (`complexity`, `max-lines-per-function`, `max-depth`, `max-params`, `no-unused-vars` in tsconfig) with a ratchet: current offenders are listed in a baseline so new code cannot add more. S.
- **S6. Production code that knows about tests** (N1) and about the build's process (N2, N5).

## 7. Tests

- **T1. Naming and layout:** see N4. Directories `test/m5, m6, m7a, m7b, m9, m10, m11, m12, m13` group by milestone, not by feature; `test/e2e` mixes tool-based and milestone-based names (`m4.blackbox`, `m13.e2e`).
- **T2. Giant files:** `test/e2e/export_mermaid.blackbox.test.ts` 4,008 lines, `render-data-structure.e2e` 2,447, `m4.blackbox` 1,960, `render-algorithm-trace.e2e` 1,882, `m7b/bb-calls` 1,793, and a dozen near 1,300. Split by behavior (one `describe` per file) while renaming; tables of cases can move to data files.
- **T3. 18 `setTimeout`/`sleep` in tests** plus the documented residual timing flake (`exit-criteria.md`, note on criterion 1). Replace waits with polling on a condition where possible.
- **T4. About 10 conditional skips** (platform `sandbox-exec`, `git`, `claude`) are fine, but nothing reports how many run on a given machine; add a line to the test summary or `STATE.md` so a skipped sandbox test is visible.
- **T5. Golden layout:** 146 files in `test/golden/` with milestone prefixes (118). Rename with `git mv` only (bytes unchanged) so the "goldens change only through `snapshots:update`" rule holds; update `docs/snapshot-changes.md` references.

## 8. Docs: stale, wrong or misplaced

Dated by last commit; checked against the code today.

- **X1. `docs/PROJECT_BRIEF.md` (28 KB, last touched 2026-10-02) no longer matches the product.**
  - Section 4 lists `list_diagram_types`, `get_syntax_guide`, `render_batch`: none exist. They became `diagram_catalog`, and `render_batch` became the `items` argument of `render_graph`. Missing from the list: `export_mermaid`, `analyze_openapi`.
  - Sections 3 and 5 name Vega-Lite as an engine and dagre as a layout option. Neither is a dependency (`docs/plans/M3.md` records the decision against Vega); the legend letter `V` and the engine auto-selection sentence are wrong.
  - Section 2 and 9 describe the optional Chromium path as part of the build; it is deferred to v1.1 (the plan for the Mermaid export already says so).
  - Section 7.1 shows a root `fixtures/` directory (it is `test/fixtures/`).
  - Section 6 stops at M10 and holds pre-build token estimates; section 10 "Open decisions" were decided long ago (they are in `CLAUDE.md`); the intro still asks the owner to confirm assumptions "before M0".
  - Fix: cut it to a two-page "purpose, constraints, architecture, what is not supported", and move sections 6, 7 and 8 (milestone table, harness design, ledger design) to `docs/history/`. `CLAUDE.md` points to it as the spec, so a wrong brief misleads every new session.
- **X2. `docs/PARALLEL.md`** is written around `src/tools/mN.ts`, `src/render/custom/mN.ts`, `src/catalog-status/mN.ts`, `docs/plans/mN.md` ownership seams that the rename removes. Its "Wave 2 addendum" holds tree-sitter usage notes that belong in `docs/knowledge/engine-notes/`. Rewrite the seams by area after N2/N3 or archive the file; `CLAUDE.md` also points to it.
- **X3. `docs/STATE.md` out of date or inconsistent in places:**
  - "M10 … is committed and tagged `m10` once its clean-clone run is recorded": the tag `m10` exists already.
  - Test counts disagree across docs: STATE "about 2,640", `docs/history/m11-m12.md` "2,832", `docs/plans/company-rollout.md` "about 3,000", `docs/evidence/exit-criteria.md` "2,639". Pick one number produced by a command (`vitest list`) and stop writing it by hand; link to the command instead.
  - Several lines use milestone codes (M0 to M9, M11, M12, M13).
- **X4. Evidence pack predates the newest write surface.** `docs/evidence/threat-model.md`, `known-limits.md` and `exit-criteria.md` were last changed 2026-10-06/07 (exit-criteria 10-12) and do not mention the daily output folders, `index.jsonl`, `failures.jsonl`, or the opt-in line style (grep for those file names and `daily` finds nothing; line style was not searched for). These files are the InfoSec-facing pack: add the new files to the "what the server writes" section and re-run `npm run evidence`. M, important if the pack is going to anyone.
- **X5. Broken references (path mentioned in docs does not exist):**
  - `docs/plans/M2.md`: `src/render/graphviz.ts`, `src/render/png.ts`.
  - `docs/plans/m7b.md`: `src/render/custom/m7b.ts`, `test/e2e/analyze-calls.e2e.test.ts`.
  - `docs/plans/m9.md`: `src/tools/m9.ts`, `plugin/evals/` (evals live in `test/evals` and `scripts/run-evals.mjs`).
  - `docs/plans/trial-sdlc.md`: `scripts/trial-run.mjs`, `scripts/trial-report.mjs` (now `scripts/trial/run.mjs`, `report.mjs`).
  - `.claude/skills/add-renderer/SKILL.md`: `plugin/skills/.../` placeholder.
  - `assets/fonts/README-DejaVu.md`: links to upstream files (`NEWS`, `BUGS`, `AUTHORS`, `LICENSE`, `status.txt`) that were not copied; copy the license text or fix the links, since the font license must travel with the font.
- **X6. Docs named by milestone** (see naming plan): 14 files in `docs/plans/` (`M2.md` … `m13-daily-record.md`), six `docs/knowledge/engine-notes/mN.md`, `vet-m2-report.md`, `vet-m4-m7.md`, `vet-m10.md`, `docs/history/m11-m12.md`. Besides renaming: completed plans are history, not plans. Move finished ones (everything except `cleanup-audit.md`, `naming-cleanup.md`, `tool-surface.md`, `company-rollout.md`, `diagram-trial.md`) to `docs/history/<descriptive-name>.md`, leaving `docs/plans/` for open work.
- **X7. Overlapping docs:** `docs/knowledge/engine-notes.md` plus six `engine-notes/mN.md` (one index and six notes: merge into topic notes: parser, mermaid, rendering, analyzers); `docs/knowledge/dependencies.md` (hand-written verdicts) and `docs/evidence/dependencies.md` (generated list) plus three `vet-*` reports (a fourth report `vet-fast-check.md`, and `vet-ignore.md`); `docs/evidence/reviews.md` (19 KB) against `docs/lessons.md`. Keep one hand-written verdicts file and one generated file; fold the vet reports into the verdicts file as dated entries.
- **X8. `docs/lessons.md` (90 lines, append-only)** carries about 60 milestone prefixes; `docs/rules.md` is the distilled version. Reword prefixes during the rename (the naming plan asks whether to leave it as-is: recommend reword, a lessons archive that cites "(M6)" is unreadable).
- **X9. No root `README.md`.** There is nothing for a person who did not follow the build: what it is, how to install the plugin (the five commands now only in `STATE.md`), how to run the checks, where the docs live. Write one short README and keep `STATE.md` for current status only. S.
- **X10. Plugin text:** `plugin/.claude-plugin/plugin.json` says "40+ other diagram types"; verify against the catalog count (`npm run catalog:matrix`) and prefer a statement the build can check. Plugin version differs from the package (N7).
- **X11. `CLAUDE.md` details:** "`npm run test:full` check + format check (grows each milestone)" is outdated (it is check, build, schema check, format check); "(grows each milestone)" will be wrong after the rename. The "Parallel milestones" line points to X2.

## 9. Suggested order

1. **Quick wins (one session, low risk):** R1, R2, R4, R7, D1, D2, N7, X5, X9, and fix the `STATE.md` lines in X3.
2. **Decisions needed from the owner first:** R3 (mutation tools: install or delete), R6, R8, R9 (keep the ledger or not), N8 (old tags), X8 (reword lessons), X1 (how short the brief becomes).
3. **Rename pass** (the naming plan plus N1 to N6, T1, T5, X6): one area per commit, full gate after each.
4. **Docs pass** (X1 to X4, X7, X10, X11) right after the rename so links are fixed once. X4 (evidence pack) is the one with an outside audience: do it before sharing the pack.
5. **Consolidation:** C1, then C2 (needs the most care, review by the `reviewer` agent), then C3 to C5 and S3, S4, S5.
6. **Large splits** (S1, S2, T2): one analyzer or one test file per task, estimated from the previous milestone's actual per `docs/rules.md`; not before the rename, or every diff is double.

Each item in sections 3 to 7 is independent unless noted; items in section 8 depend on the rename (X1, X2, X6, X7).

## 10. Not checked

Left out on purpose or for time; none of it is evidence of a problem.

- Duplicate logic inside tests or fixtures, and whether every fixture is still used.
- The text of `docs/knowledge/spec/*.md` and `docs/knowledge/syntax/*.md` against current tool schemas (the catalog and e2e tests cover part of this).
- `docs/evidence/` pages other than the three named in X4, and the correctness of `docs/evidence/dogfood.md` after the later milestones.
- Whether every dependency in `package-lock.json` is still needed transitively (110 production packages; `@hono/node-server` comes with the MCP SDK).
- Hook scripts in `scripts/hooks/` and the `.claude/` agents and skills beyond the milestone-code search (no codes found there).

# Engineering health (W12): what a buyer or contributor would check

Facts collected 2026-11-10 on branch `product-review` (HEAD a4bc4b6) with read-only commands. NOT run: `npm run check`, `test:full`, `coverage`, `mutation`, `clean-clone` (the machine was busy with other agents; timing tests would fail; coverage and mutation tools are not installed). Scripts used are in `work/review/health/` (`complexity.py`; crude, see section 1). One verdict line per section; no source or test file was changed.

## 1. Size and complexity

Commands: `find src -name '*.ts' | xargs wc -l`, per-folder `cat | wc -l`, `python3 -I work/review/health/complexity.py <files>` (brace-depth and function-length by regex; misses multi-line signatures, so it undercounts: it did not see `analyzeBpmn`, `analyzeSchema`, `analyzeGit`).

| Measure                                              | Value                                                                                               |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `src/` TypeScript                                    | 188 files, 35,812 lines                                                                             |
| Test files / test lines (all `test/**/*.ts`)         | 162 `*.test.ts` files; 57,842 lines in all test `.ts` (51,275 in `*.test.ts`)                       |
| Test-to-source line ratio                            | 1.6 : 1 (1.4 : 1 counting test files only)                                                          |
| `it`/`test` declarations (grep, tables not expanded) | 2,313; the audit's gate on 2026-10-13 reported 3,169 unit tests; exit-criteria 2,639 (older)        |
| MCP tools                                            | 18 (`registerTool` in 15 places: 14 in `src/tools`, one in `src/catalog-tools.ts`/`server.ts` area) |

Lines by folder under `src/`: diagrams 5,428; render 4,100; ds 2,878; parse 2,782; mermaid 2,271; infra 2,189; tools 2,000; imports 1,795; graph 1,563; schema 1,494; fs 1,265; m7a 1,085; symbols 972; calls 970; gitlog 926; types 559; bpmn 494; openapi 393; authoring 256; ir 185; catalog-status 150; the rest top-level.

Top 20 files: `parse/symbols.ts` 1,881; `schema/parse.ts` 839; `sandbox.ts` 727; `diagrams/chart-common.ts` 716; `symbols/index.ts` 634; `mermaid/validate.ts` 572; `mermaid/graph-types.ts` 553; `calls/build.ts` 533; `diagrams/common.ts` 499; `imports/resolve-js.ts` 477; `imports/build.ts` 477; `graph/transform.ts` 461; `gitlog/analyze.ts` 450; `render/m5/kit.ts` 431; `mermaid/native-types.ts` 425; `infra/hcl.ts` 422; `ds/build/trees.ts` 418; `graph/query.ts` 416; `record.ts` 414; `render/m5/graphs.ts` 410.

Crude per-file results (top 10 by size; max brace depth / longest function found): symbols.ts 6 / `jsVisit` 303 lines, `pyVisit` 163; calls/build.ts 6 / `buildCallGraph` 398 lines; graph/transform.ts 4 / `collapse` 153; mermaid/graph-types.ts 4 / `stateMachine` 98; schema/parse.ts 5 / `alterStmt` 90; other files have no function over 60 lines by this script. Max depth elsewhere: bpmn/index.ts 8, infra/terraform.ts 8, infra/hcl.ts 7, schema/index.ts 7. The cleanup audit (ESLint-based, 2026-10-13) counted 19 functions over 150 lines, 51 over complexity 25 (worst 99, `buildCallGraph`), 13 over depth 5.

Verdict: tests are larger than the code and no file is unmanageable, but about 20 analyzer functions are 150 to 400 lines long and one file is 1,881 lines; lint has no complexity ratchet, so this can only grow.

## 2. Dependencies

Commands: node one-liner over `package-lock.json` (read-only), `.npmrc`, `docs/evidence/licenses.md`.

- Direct: 9 production, 8 dev, all exact versions (no `^`/`~`); `.npmrc` has `ignore-scripts=true`, `save-exact=true`.
- Lockfile: 285 packages (110 production, 175 dev); every entry has an `integrity` hash and a license.
- Install scripts: 2, both dev-only (`esbuild`, optional `fsevents`); none in the production tree.
- Licenses (all 285): MIT 232, Apache-2.0 15, MPL-2.0 13, ISC 12, BSD-2 7, BSD-3 4, `EPL-2.0 OR GPL-3.0-or-later` 1 (elkjs; owner chose EPL-2.0), BlueOak 1. Production: `@resvg/resvg-wasm` MPL-2.0 (unmodified), elkjs EPL-2.0, rest permissive. Bundled font DejaVu Sans (permissive; licence file ships).
- Network-capable packages in the production tree: yes, transitively. `@modelcontextprotocol/sdk@1.31.0` pulls `express`, `hono`, `@hono/node-server`, `express-rate-limit`, `eventsource`, `jose`, `cors`, `ip-address` (HTTP/OAuth transports). We use stdio only; `docs/evidence/static-grep.md` lists their http/net matches and `network-denial.md` shows the module-load trace (none loaded except what the guard replaces). The guard `scripts/no-network.cjs` blocks net/tls/dgram/dns/http(s)/fetch/WebSocket/EventSource before any dependency loads.
- SBOM and dependency list are generated and checked by `npm run evidence:check`. No `npm audit` result is recorded (`audit=false` in `.npmrc`; no network by policy).

Verdict: a small, exact-pinned direct set with a strong proof story, but a buyer's scanner will see ~100 transitive web-server packages that the product never loads.

## 3. Dead code and duplication

Source: `docs/plans/cleanup-audit.md` (170 lines, dated 2026-10-13); re-checked against the tree today. Unused-export script: `node work/audit-exports.mjs` (repo helper, gitignored `work/`, no install) ran today: 233 exports used only inside their own file, plus a second list of test-only exports (454 output lines in all). There is no `knip`/`ts-prune` script in `package.json`; `noUnusedLocals`/`noUnusedParameters` are on in `tsconfig.json`.

| Item                                                                                                                                             | Status                                    |
| ------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------- |
| Done: R1 worktrees, R2 dead scripts, R4, R7, D1/D2 dead code and compiler flags, X9 README, N7 version, most of X5                               | done                                      |
| R3 coverage and mutation tools                                                                                                                   | open (configs exist, tools not installed) |
| R6 tracked `results.jsonl`, R8 empty root `.mcp.json`, R9 ledger telemetry                                                                       | open, owner decisions                     |
| C1 zod error mapping x3 (`errors.ts`, `diagrams/common.ts`, `ds/schema.ts`)                                                                      | open (still present)                      |
| C2 three worker pools (`render/pool.ts`, `m7a/pool.ts`, `parse/pool.ts`)                                                                         | open (still present)                      |
| C3 treemap/sunburst twice, C4 small helpers, C5 `defineTool` skeleton                                                                            | open                                      |
| S1 god functions, S2 oversized files, S3 `any`/casts, S4 SDK internals patch (`tools/recording.ts`), S5 lint ratchet                             | open                                      |
| T1 to T5 test layout, giant test files (up to 4,008 lines), timing sleeps                                                                        | open                                      |
| X1 brief stale (28 KB, describes removed tools), X2 `PARALLEL.md`, X3 STATE counts, X4 evidence pack misses daily output files, X6, X7, X10, X11 | open                                      |

Verdict: the quick wins are done; every structural item (duplication, god functions, doc rewrite, rename) is still open, and X4 (evidence pack not covering the newest write surface) matters most if the pack goes to a buyer.

## 4. Naming (milestone codes)

Commands: `git ls-files | grep -E "(^|[/._-])[mM][0-9]+[ab]?([/._-]|$)"`, `grep -rnE` over `src`, `git tag`.

- Tracked paths with a code: 270 (118 of them goldens in `test/golden/`, 14 in `test/helpers`, 14 in `docs/plans`, 14 in `docs/ledger`, 10 each in `test/m6`, `test/m7a`, 10 in `src/render`, 9 in `src/catalog-status`, 8 in `src/m7a`, 7 each in `test/m7b`, `test/e2e`, `src/tools`).
- Source: 172 lines in 55 `src` files mention a code (mostly comments); folders `src/m7a/`, `src/render/m5/`; files `src/tools/m4.ts`, `m4-shared.ts`, `m5.ts`, `m6.ts`, `m7a.ts`, `m7b.ts`, `m8.ts`; `src/catalog-status/m3..m11.ts`.
- Production code that names goldens by code: `src/catalog-tools.ts` lines 25 to 100 (`test/golden/m6.${id}.light.svg`, `m8.`, `m5.ds.`, `m7a.`).
- User-facing: the second independent review (`docs/reviews/independent-workflow-review.md:158`) found folder names `m5`, `m7a` in treemap, import-graph and class-group pictures. Cause: those folders exist in this repo's own `src/` (`src/m7a`, `src/render/m5`), so any picture of this repo shows them; they are real folder names, not injected strings. The rendered golden SVGs contain no code strings (the grep hits were path data like `M9.53`). No fix is possible in the renderer; it needs the folder rename.
- Tags: 73 in all, 15 milestone tags (`m0` to `m13`, `m7a`, `m7b`) beside ~58 descriptive ones.
- Plan: `docs/plans/naming-cleanup.md` (estimate ~150k tokens, one area per commit, acceptance is the `git ls-files | grep` returning nothing). Not started.

Verdict: the rename is fully planned and not started; today any demo on this repo's own code shows `m5`/`m7a` in the first picture a buyer sees.

## 5. Clean-clone install and platforms

Commands read: `README.md` (install section), `.nvmrc` (`24`), `package.json` `engines` (`node >=24`), `scripts/clean-clone.mjs`, `ls .github`.

- Steps in README: `npm ci --ignore-scripts`, `npm run build`, `npm run plugin:pack`, then add the folder as a local marketplace (`claude plugin marketplace add`) or `claude --plugin-dir plugin`.
- Needs: Node 24 (`engines` says `>=24`, `.nvmrc` pins 24); no native build (WASM only); installs offline from the npm cache with `--offline`; the plugin ships a 71 MB `plugin/runtime/` (gitignored, produced by `plugin:pack`).
- Clean-clone test exists: `npm run clean-clone [-- --offline]` clones the committed state, installs with `npm ci --ignore-scripts`, runs `test:full`. Last recorded (exit-criteria, commit 725c9cb): 2 of 3 runs green (80 files, 2,639 tests); the failing run's test names were lost; wall-clock assertions flake on a loaded clone. Not re-run today. Many commits since.
- CI: none (`.github/` does not exist, no hooks outside Claude Code). The gate is run by hand or by Claude Code hooks (`scripts/hooks/`).
- Platforms: developed and gated on macOS (M1). Linux: `npm run net:linux` (`unshare -rn`) is owner-run and recorded "NOT RUN on Linux" (exit criterion 4b). Tests that skip off macOS: 8 `skipIf` sites on `sandbox-exec` (m6, m7a x6, git hostile) and git-presence skips; no report shows how many skip on a given machine (audit T4). Windows: not mentioned anywhere.
- Distribution: no LICENSE file in the repo root; `plugin.json` says `"license": "UNLICENSED"`; `package.json` is `private: true`; no CONTRIBUTING or SECURITY file; no published package or release artifact.

Verdict: the install is short and reproducible on macOS with Node 24, but nothing proves it on Linux or in CI, and Node 24 only plus no license file will stop a trial in many companies.

## 6. Docs and context hygiene

Commands: `wc -c` on the always-loaded files; caps read from `test/harness/context-budget.test.ts`.

| File                          | Bytes  | Cap                         |
| ----------------------------- | ------ | --------------------------- |
| `CLAUDE.md`                   | 3,344  | 4,000                       |
| `docs/rules.md` (40 lines)    | 4,497  | 4,500                       |
| `docs/knowledge/ir-schema.md` | 1,752  | 2,500                       |
| `docs/STATE.md`               | 4,717  | 6,000                       |
| Total always loaded           | 14,710 | 15,000 (about 4,000 tokens) |

`docs/rules.md` has 3 bytes of headroom (rule: under 45 lines; it is 40). On demand: `docs/lessons.md` 20,748 bytes, `docs/decisions.md` 3,780, `docs/PROJECT_BRIEF.md` 28 KB (stale, X1). `docs/` is 6.3 MB; `work/` is 942 MB (gitignored); `.git` 71 MB; `node_modules` 171 MB.

Verdict: the budget is enforced by a test and holds, but the next added rule must displace one; the build-process docs (ledger, lessons, plans by milestone) outweigh the product docs for an outside reader.

## 7. Coverage and mutation

`docs/evidence/exit-criteria.md`:

- Criterion 2 (line coverage at least 90% on core, IR and sandbox, at least 80% overall): **NOT MEASURED**, `@vitest/coverage-v8` not installed. Configured in `vitest.config.ts`. Owner command: `npm install --save-dev --save-exact --ignore-scripts @vitest/coverage-v8@5.0.3` then `npm run coverage`.
- Criterion 3 (mutation score at least 70% on IR, graph algorithms, sandbox): **NOT MEASURED**, Stryker not installed (`stryker.config.json`, `vitest.mutation.config.ts` exist). Owner: `npm install --save-dev --save-exact --ignore-scripts @stryker-mutator/core@10.0.0 @stryker-mutator/vitest-runner@10.0.0` then `npm run mutation` (fails under 70).
- No coverage or mutation number exists anywhere in the repo. Other exit criteria not met: 6 (evals, NOT RUN), 8 (PARTIAL: no retained review for four milestones), 9 (NOT DONE). Criterion 1 MET with a residual flake note; 4a to 4d, 5, 7 MET.

Verdict: the 2,300+ test declarations and the property and fuzz suites are strong evidence, but a buyer asking "what is the coverage" gets "not measured".

## 8. Bus factor and process

Commands: `git log --oneline | wc -l`, `git shortlog -sne`, `git log --format=%ad`, `git tag`, `git branch`.

- 123 commits on HEAD, 1 author (100%), 2026-10-02 to 2026-11-10 (17 distinct commit days); 113 commits carry a Claude `Co-Authored-By` trailer; 73 tags; 11 local branches; no remote push by rule.
- Two gates exist as scripts (`check`, `test:full`) but no CI and no pre-commit hook outside Claude Code's `.claude` hooks (`scripts/hooks/`: write guard, bash guard, stop check). The write guard and budget deny are paused (`docs/rules.md`, "paused for development"); protected files are protected by convention only.
- Review process is real and recorded: `docs/evidence/reviews.md` (independent reviews with findings fixed for M0 to M3, M7a, M7b, M9, M10; none retained for M4, M5, M6, M8).

Verdict: one human owner plus an agent harness; the process is documented but the project is not yet legible to a second human contributor.

## What a buyer would flag (ranked)

| #   | Flag                                                                                                                        | Severity      | Effort                                                        |
| --- | --------------------------------------------------------------------------------------------------------------------------- | ------------- | ------------------------------------------------------------- |
| 1   | No license (UNLICENSED), no SECURITY/CONTRIBUTING, private package; cannot be adopted as is                                 | High          | S (owner decision)                                            |
| 2   | No CI; the gate has run only on one macOS machine; clean-clone last green 2 of 3 and is stale                               | High          | M (workflow file + Linux runner)                              |
| 3   | Coverage and mutation never measured (criteria 2 and 3)                                                                     | High          | S to run (owner installs two dev tools); fix findings unknown |
| 4   | Linux unverified (`net:linux` not run, 8 sandbox-exec tests skip, no skip report); Windows unstated                         | High          | M                                                             |
| 5   | Milestone codes in user-facing pictures (`m5`, `m7a` folders), 270 tracked paths, 73 tags                                   | Medium        | L (~150k tokens, plan exists)                                 |
| 6   | Evidence pack (threat model, known limits) misses the newest write surface (daily folders, index.jsonl, line style)         | Medium        | M                                                             |
| 7   | God functions and files: 19 functions over 150 lines, `symbols.ts` 1,881 lines, 4,008-line test file; no complexity ratchet | Medium        | L (one analyzer per task)                                     |
| 8   | Duplication: zod error mapping x3, worker pool x3 (deadline path), treemap/sunburst x2                                      | Medium        | M each, C2 needs review                                       |
| 9   | Node 24 only; Node 24 is required by `engines`, no tested range                                                             | Medium        | S to test 22/24 if wanted; owner decision                     |
| 10  | Transitive web-server packages (express, hono, jose) in production tree; no `npm audit` record                              | Low to Medium | S (document, optional bundling later)                         |
| 11  | Bus factor 1 (one author, agent-written, 123 commits); write guard paused; timing flake and 18 sleeping tests               | Low to Medium | process, M                                                    |
| 12  | Stale `PROJECT_BRIEF.md`, `PARALLEL.md`, STATE counts; build-process docs dominate `docs/`                                  | Low           | M                                                             |

## Owner-run steps

1. Install coverage and mutation tools (vet first) and run `npm run coverage` and `npm run mutation`; record numbers in `docs/evidence/exit-criteria.md`.
2. On a quiet machine: `uptime`, then `npm run check`, then `npm run clean-clone -- --offline`; record the commit and result.
3. On a Linux host (Node 24): `npm ci --ignore-scripts`, `npm run test:full`, `npm run net:linux`; record skipped-test count.
4. Choose a license and add `LICENSE`; decide on CI (a GitHub Actions file would be new infrastructure, owner OK needed).
5. Decide the naming rename schedule and the open owner decisions R3, R6, R8, R9, N8, X8 from the cleanup audit. Also run `npm run evidence` and `evidence:check` after updating the threat model for the daily output files (X4).

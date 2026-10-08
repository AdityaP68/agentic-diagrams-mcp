# STATE

**v1 is built.** Done and tagged: M0 to M9 (M7 as M7a and M7b); M10 (hardening and evidence pack) is committed and tagged `m10` once its clean-clone run is recorded. Charts are v1.1.
**Status:** `main` has 18 tools: `diagram_catalog` (list and syntax guides), `validate_diagram`, `render_graph` (inline, `graphFile` or `items`), `render_diagram`, `render_data_structure`, `render_algorithm_trace`, `export_mermaid`, `query_graph`, `transform_graph`, and the analyzers `analyze_filesystem`, `analyze_imports`, `analyze_calls`, `analyze_types`, `analyze_schema`, `analyze_infra`, `analyze_openapi`, `analyze_bpmn`, `analyze_git`. About 2,640 tests green (one Linux-only test skipped on macOS). Tool definitions cost about 9,200 tokens (`npm run tools:cost`).

## Owner actions (what could not be done inside a session)

1. Install the coverage and mutation dev tools (commands in `docs/evidence/exit-criteria.md`, criteria 2 and 3), run `npm run coverage` and `npm run mutation`, record the numbers there.
2. From a normal terminal: `npm run evals` (40 prompts, tool selection and skill triggering; it cannot run inside a session), and `npm run net:linux` on a Linux machine.
3. Decide the tool-surface question (`docs/plans/tool-surface.md`: 18 tools now; the next saving, moving render options out of the analyzers, changes behavior and should be decided with eval numbers).
4. Optional: retrospective Opus reviews of M4, M5, M6, M8 (no retained review evidence; exit criterion 8 is PARTIAL), clean-room ledger calibration (criterion 9), dogfooding on the work repositories (`docs/evidence/dogfood.md`).
5. Plugin install from the local path: `npm run build`, `npm run plugin:pack`, then `claude plugin marketplace add <repo>` and install `diagram-mcp@diagram-mcp-local` (`claude --plugin-dir plugin` also works).

## Done since v1 (details in `docs/history/m11-m12.md`, plans in `docs/plans/`)

- M11 (tag `m11`): 16 chart kinds in `render_diagram` (catalog: 94 supported, 14 planned); code `src/diagrams/chart-*.ts`, formats in `docs/knowledge/syntax/<kind>.md`.
- M12 (tag `m12`): deadlines and limits hold on every path (shared bounded worker pool `src/worker-slots.ts`, cancellation, `publishOut`); full gate green, `maxWorkers: 4` in `vitest.config.ts` (about 8 minutes).
- M13 (tag `m13`): output goes to a folder per local date inside `outDir`, with an `index.jsonl` record of every diagram (tool, inputs, branch and commit of the working directory, files with hashes, counters); config `outLayout` / `DIAGRAM_MCP_OUT_LAYOUT` (`daily` default, `flat` = v1). The agent sees nothing new. Spec: `docs/knowledge/spec.md` (Output layout), plan `docs/plans/m13-daily-record.md`. The test environment forces `flat` (`vitest.config.ts`); the daily layout has its own tests (`test/m13`, `test/e2e/m13`).
- Harness: `test/harness/context-budget.test.ts` caps the always-loaded files (15 KB total, about 4,000 tokens); history goes to `docs/history/`, never into STATE.md.

## Next: the trial (harness built 2026-10-08, waiting for the owner to run it)

Does diagram-mcp pay for itself across the SDLC? Plan `docs/plans/trial-sdlc.md`, steps `docs/trials/README.md`, tooling `scripts/trial/` and `test/trials/` (5 repos at pinned commits plus fixtures for meetings, demos and docs, 24 tasks, conditions A without and B with the plugin). `claude -p` cannot run inside a session: the owner runs setup, selftest, probe, the 4-run pilot and the report. Verified here: scoring self-test, truths cross-checked, B starts the server with 18 tools and the skill. Not verified: any model run. The tooling is generic, so the sibling context-harness project (same parent folder) can reuse it. Multi-host support (Copilot, Codex) comes last.

## Next steps after that

1. Other planned catalog rows with a reason in `docs/knowledge/diagram-catalog.md` (react-component-tree: the extractor already records JSX usage; data-lineage, petri-net and others have no plan).
2. Tool-surface consolidation if the eval numbers support it.

## Process

- Rules are in `docs/rules.md` (loaded every session); `docs/lessons.md` is the append-only archive (grep it). Every milestone: plan in `docs/plans/`, tests first from the spec, `ledger start`, pre-review checklist (including `test/harness/analyzer-invariants.test.ts`), an INDEPENDENT Opus review (it found HIGH issues in M7a, M7b and M10), regression test per finding, `npm run test:full`, commit and tag. Budget: stop and report at 1.4x of output plus helper reports.
- Parallel runs: `docs/PARALLEL.md`. Worktrees from earlier runs are under `.claude/worktrees/` (all merged; remove with `git worktree remove`).
- Bash guard false positives: commands with bare `update`/`install` words, `>` followed by text, or code-like heredocs can be blocked; use the Edit and Write tools inside the workspace.

## Known follow-ups

- `SvgResult.stats` lacks a typed `truncatedLabels` field (M6 casts it).
- Mermaid export is validated by our structural checker (pinned Mermaid 11.4 subset), not by Mermaid; risks in `docs/knowledge/engine-notes/m8.md`.
- `analyze_git` leaves its scratch dir in the OS temp dir if the server is killed mid-run (no startup sweep yet); an absolute `tsconfig` `extends` path is resolved relative to the config (M4, documented).
- Auto engine thresholds, walker speed and max-size drawings come from one machine (Apple M1); `docs/evidence/perf-baseline.json` is per machine.
- Open question: should the write guard allow `~/.claude/plans/*` so plan mode works without the `docs/plans/` workaround?

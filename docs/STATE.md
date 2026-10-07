# STATE

**v1 is built.** Done and tagged: M0 to M9 (M7 as M7a and M7b); M10 (hardening and evidence pack) is committed and tagged `m10` once its clean-clone run is recorded. Charts are v1.1.
**Status:** `main` has 18 tools: `diagram_catalog` (list and syntax guides), `validate_diagram`, `render_graph` (inline, `graphFile` or `items`), `render_diagram`, `render_data_structure`, `render_algorithm_trace`, `export_mermaid`, `query_graph`, `transform_graph`, and the analyzers `analyze_filesystem`, `analyze_imports`, `analyze_calls`, `analyze_types`, `analyze_schema`, `analyze_infra`, `analyze_openapi`, `analyze_bpmn`, `analyze_git`. About 2,640 tests green (one Linux-only test skipped on macOS). Tool definitions cost about 9,200 tokens (`npm run tools:cost`).

## Owner actions (what could not be done inside a session)

1. Install the dev tools and measure: `npm install --save-dev --save-exact --ignore-scripts @vitest/coverage-v8@5.0.3 @stryker-mutator/core@10.0.0 @stryker-mutator/vitest-runner@10.0.0`, then `npm run coverage` (targets: 90% IR, graph, sandbox; 80% overall) and `npm run mutation` (70%). Record the numbers in `docs/evidence/exit-criteria.md`.
2. From a normal terminal: `npm run evals` (40 prompts, tool selection and skill triggering; it cannot run inside a session), and `npm run net:linux` on a Linux machine.
3. Decide the tool-surface question (`docs/plans/tool-surface.md`: 18 tools now; the next saving, moving render options out of the analyzers, changes behavior and should be decided with eval numbers).
4. Optional: retrospective Opus reviews of M4, M5, M6, M8 (no retained review evidence; exit criterion 8 is PARTIAL), clean-room ledger calibration (criterion 9), dogfooding on the work repositories (`docs/evidence/dogfood.md`).
5. Plugin install from the local path: `npm run build`, `npm run plugin:pack`, then `claude plugin marketplace add <repo>` and install `diagram-mcp@diagram-mcp-local` (`claude --plugin-dir plugin` also works).

## M11 charts (v1.1): done, tagged `m11`

All 16 chart catalog types (bar, line, area, scatter, pie, donut, histogram, boxplot, heatmap, radar, waterfall, chart-funnel, chart-treemap, chart-sunburst, sankey, chord) are kinds of `render_diagram` on the custom SVG kit (no dependency, still 18 tools). Plan and review outcome: `docs/plans/m11-charts.md`; formats and formulas: `docs/knowledge/syntax/<kind>.md`; code in `src/diagrams/chart-*.ts`; tests in `test/m11/` (goldens `test/golden/m11.*`, properties via `FC_RUNS=400`, review regressions in `review.test.ts`) and `test/e2e/m11.e2e.test.ts`. Catalog: 94 supported, 14 planned. Dev aid: `npx tsx scripts/chart-preview.ts [prefix] [dark]` writes PNGs to `diagram-out/m11/`.
The independent Opus review (second attempt; the first returned nothing) found a worker hang (chord with values near 1e-310), inexact tooltips, repeated tick labels, label collisions across groups and weak tests; all fixed with regression tests. Nonzero numbers in chart specs must now be at least 1e-9 in size.
Known: the full suite has a small timing-flake rate under load (this milestone's runs failed on different wall-clock tests each time: 50,000-file walk, 500-node Graphviz budget, worker timeouts; each passes alone and the suite passed in full on rerun).

## Next steps after M11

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

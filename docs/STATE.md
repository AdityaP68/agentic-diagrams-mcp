# STATE

**Done and tagged:** M0, M1, M2, M3, M5, M6, M8 (M5, M6 and M8 were built in parallel worktrees and merged). **Remaining:** M4, M7, M9, M10.
**Status:** `main` has 8 tools: `list_diagram_types`, `validate_diagram`, `render_graph`, `analyze_filesystem` (folder tree, treemap, sunburst), `render_data_structure` and `render_algorithm_trace` (M5, 26 kinds), `render_diagram` (M6, 11 kinds), `export_mermaid` (M8, 16 Mermaid types). 1,855 tests green (one Linux-only test skipped on macOS).

## Next steps

1. **M4** (import-graph analyzer for TS/JS, Python, Java; `query_graph`, `transform_graph`). Needs a parser: candidate web-tree-sitter (WASM) plus three grammar packages; vet with `node scripts/vet-deps.mjs` and ask the owner to install. Reuse `walk()` (gitignore, secrets, caps), `Sandbox.readFile`, Graph IR, `render_graph`. Unresolved imports must be IR nodes/edges with `unresolved: true` and a reason.
2. **M7** (calls, types, schema/DDL, infra, git, BPMN, OpenAPI). The non-parser half (schema/DDL, infra, BPMN, OpenAPI, git) can run in parallel worktrees now; calls/types need M4's parser. Consider splitting M7 into two commits.
3. **M9** (shipped skill, slash commands, plugin packaging) after the tools exist; hook `validateCustomDiagram()` (M6) into `validate_diagram`; extend `list_diagram_types` and the diagram-catalog doc.
4. **M10** hardening: Linux `unshare -n` run, performance budgets, evals, mutation tests, evidence pack; fold per-milestone docs under `docs/knowledge/spec/`, `engine-notes/`, `syntax/` into the main docs.

## Process (see docs/PARALLEL.md for parallel runs)

- Pre-review checklist before any reviewer; benchmark adversarial inputs before caps; `ledger start <id>` per task (agents report totals; record with `ledger actual`); report at 1.4x of output + subagent tokens (cache writes inflate "fresh").
- Parallel agents must add helper-subagent token reports to their running total before spawning more.
- Worktrees from the M5/M6/M8 run are still under `.claude/worktrees/` (merged; can be removed with `git worktree remove`).

## Known follow-ups

- `SvgResult.stats` lacks a typed `truncatedLabels` field (M6 casts it); `docs/knowledge/diagram-catalog.md` rows not filled in yet (M10 machine-check).
- Mermaid export is validated by our own structural checker (pinned Mermaid 11.4 subset), not Mermaid; risks in `docs/knowledge/engine-notes/m8.md`.
- Auto engine thresholds (`RENDER_LIMITS`, `LARGE_GRAPH`), walker speed (100k files with LOC: 9 s) and max-size data-structure drawings (very large SVGs) come from one machine; revisit at M10.
- Open question for the owner: should the write guard allow `~/.claude/plans/*` so plan mode works without the `docs/plans/` workaround?

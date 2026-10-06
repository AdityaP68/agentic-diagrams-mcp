# STATE

**Done and tagged:** M0, M1, M2, M3, M4, M5, M6, M7a (parser-free half of M7), M8. **Remaining:** M7b (calls and types analyzers), M9, M10, plus the undecided chart types.
**Status:** `main` has 16 tools: `list_diagram_types`, `validate_diagram`, `render_graph`, `analyze_filesystem`, `render_data_structure`, `render_algorithm_trace`, `render_diagram`, `export_mermaid`, `analyze_imports`, `query_graph`, `transform_graph`, `analyze_schema`, `analyze_infra`, `analyze_bpmn`, `analyze_openapi`, `analyze_git`. 2,293 tests green (one Linux-only test skipped on macOS).

## M7b in progress (stopped at the 1.4x budget line, awaiting owner decision)

`analyze_calls` and `analyze_types` are built and committed on `main` (18 tools), but NOT tagged: the independent review found 6 HIGH issues and the black-box writers found more. Full list and fix plan: `docs/plans/m7b-fixes.md`. `test/m7b/bb-*.test.ts` still has failing tests that map to that list, so `npm run check` is red until the fixes land. Budget: about 610k counted (output + helper reports) against a 420k estimate; about 120k more needed. Next step after approval: fix HIGH, then MEDIUM, re-run the gate, short re-review of the diff, tag `m7b`.

## Next steps

1. **M7b**: `analyze_calls` and `analyze_types` (call graph forward/reverse, class and interface diagram, React component tree if cheap) reusing M4's tree-sitter worker infrastructure (`src/parse/`). Seams exist (`src/tools/m7b.ts`, `src/catalog-status/m7b.ts`). Ground-truth fixtures per language; unresolved calls reported.
2. **Charts: decided 2026-10-06, after M10 (v1.1).** The 16 chart catalog types stay `planned` in v1; v1 ships as M7b, M9, M10. Plan for v1.1: custom SVG on the M6 kit for the 12 simple types (bar, line, area, scatter, pie, donut, histogram, waterfall, funnel, heatmap, boxplot, radar), reuse M3 for chart-treemap/chart-sunburst; sankey and chord either custom or vetted `d3-sankey`/`d3-chord` (owner picks then). `list_diagram_types` must report charts as not supported in v1 (M9 check).
3. **M9**: shipped skill, slash commands, plugin packaging from a local path; `get_syntax_guide`; hook `validateCustomDiagram()` (M6) into `validate_diagram`; extend `list_diagram_types`; fill `docs/knowledge/diagram-catalog.md`.
4. **M10**: Linux `unshare -n` run, performance budgets, LLM evals, mutation tests, coverage targets, evidence pack (SBOM, licenses, static network grep, threat model); fold per-milestone docs under `docs/knowledge/spec/`, `engine-notes/`, `syntax/` into the main docs.

## Process

- Pre-review checklist, then an INDEPENDENT Opus review for every milestone (M7a skipped it and the owner-run review found a high-severity git object-store escape). Benchmark adversarial inputs before caps; `ledger start <id>` per task, agents report totals (record with `ledger actual`); report at 1.4x of output + subagent tokens, counting helper subagents (black-box test-writers cost ~300k each: one tool per writer).
- Parallel runs: `docs/PARALLEL.md`. Worktrees from earlier runs are still under `.claude/worktrees/` (all merged; remove with `git worktree remove`).
- Bash guard false positives: commands with bare `update`/`install` words or `>` followed by text can be blocked; use the Edit tool or reword.

## Known follow-ups

- `SvgResult.stats` lacks a typed `truncatedLabels` field (M6 casts it); `docs/knowledge/diagram-catalog.md` rows not filled in yet (M10 machine-check).
- Mermaid export is validated by our own structural checker (pinned Mermaid 11.4 subset), not Mermaid; risks in `docs/knowledge/engine-notes/m8.md`.
- `analyze_git` leaves its scratch dir in the OS temp dir if the server is killed mid-run (no startup sweep yet); an absolute `tsconfig` `extends` path is resolved relative to the config (M4, documented).
- Auto engine thresholds (`RENDER_LIMITS`, `LARGE_GRAPH`), walker speed and max-size drawings come from one machine; revisit at M10.
- Open question for the owner: should the write guard allow `~/.claude/plans/*` so plan mode works without the `docs/plans/` workaround?

> 2026-10-06T03:52:25.949Z context compaction (manual). Agent: rewrite "Next steps" above with the current plan and open questions.

# STATE

**Done and tagged:** M0, M1, M2, M3, M4, M5, M6, M7a, M7b, M8, M9. **Remaining:** M10 (after the tool-surface decision); charts are v1.1.
**Status:** `main` has 18 tools (M7b added `analyze_calls`, `analyze_types`; M9 added `diagram_catalog` (replaces list_diagram_types and get_syntax_guide); `render_batch` became `render_graph` with `items`): `diagram_catalog`, `validate_diagram`, `render_graph`, `analyze_filesystem`, `render_data_structure`, `render_algorithm_trace`, `render_diagram`, `export_mermaid`, `analyze_imports`, `query_graph`, `transform_graph`, `analyze_schema`, `analyze_infra`, `analyze_bpmn`, `analyze_openapi`, `analyze_git`, `diagram_catalog`, `render_batch`. 2,600 tests green (one Linux-only test skipped on macOS).

## Next steps

1. **Tool surface decision (owner)**: `docs/plans/tool-surface.md` (now 18 tools, about 9,200 tokens of tool definitions after the cheap fixes; proposal: 8 to 11 tools, remaining lever is moving render options out of the analyzers). Decide before M10 because the evals, evidence pack and plugin skill name the tools. `npm run tools:cost` measures it.
2. **Charts: decided 2026-10-06, after M10 (v1.1).** The 16 chart catalog types stay `planned` in v1; v1 ships as M9, M10 after M7b. Plan for v1.1: custom SVG on the M6 kit for the 12 simple types (bar, line, area, scatter, pie, donut, histogram, waterfall, funnel, heatmap, boxplot, radar), reuse M3 for chart-treemap/chart-sunburst; sankey and chord either custom or vetted `d3-sankey`/`d3-chord` (owner picks then). `diagram_catalog` must report charts as not supported in v1 (M9 check).
3. **M9 done** (plugin: `npm run plugin:pack`, then `claude plugin marketplace add <repo>` and install `diagram-mcp@diagram-mcp-local`; `claude --plugin-dir plugin` also works). Open: the live skill-trigger eval could not run inside a session (`npm run evals` from a normal terminal; 40 prompts in `test/evals/prompts.json`).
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

# STATE

**v1 is built.** Done and tagged: M0 to M9 (M7 as M7a and M7b); M10 (hardening and evidence pack) is committed and tagged `m10` once its clean-clone run is recorded. Charts are v1.1.
**Status:** `main` has 18 tools: `diagram_catalog` (list and syntax guides), `validate_diagram`, `render_graph` (inline, `graphFile` or `items`), `render_diagram`, `render_data_structure`, `render_algorithm_trace`, `export_mermaid`, `query_graph`, `transform_graph`, and the analyzers `analyze_filesystem`, `analyze_imports`, `analyze_calls`, `analyze_types`, `analyze_schema`, `analyze_infra`, `analyze_openapi`, `analyze_bpmn`, `analyze_git`. About 2,640 tests green (one Linux-only test skipped on macOS). Tool definitions cost about 9,200 tokens (`npm run tools:cost`).

## Owner actions (what could not be done inside a session)

1. Install the coverage and mutation dev tools (commands in `docs/evidence/exit-criteria.md`, criteria 2 and 3), run `npm run coverage` and `npm run mutation`, record the numbers there.
2. From a normal terminal: `npm run evals` (40 prompts, tool selection and skill triggering; it cannot run inside a session), and `npm run net:linux` on a Linux machine.
3. Decide the tool-surface question (`docs/plans/tool-surface.md`: 18 tools now; the next saving, moving render options out of the analyzers, changes behavior and should be decided with eval numbers).
4. Optional: retrospective Opus reviews of M4, M5, M6, M8 (exit criterion 8 is PARTIAL), ledger calibration (criterion 9), dogfooding (`docs/evidence/dogfood.md`).
5. Plugin install from the local path: `npm run build`, `npm run plugin:pack`, then `claude plugin marketplace add <repo>` and install `diagram-mcp@diagram-mcp-local` (`claude --plugin-dir plugin` also works).

## Done since v1 (details in `docs/history/m11-m12.md`, plans in `docs/plans/`)

- M11 (tag `m11`): 16 chart kinds in `render_diagram`; formats in `docs/knowledge/syntax/<kind>.md`. M12 (tag `m12`): deadlines and limits hold on every path (bounded worker pool `src/worker-slots.ts`, cancellation); full gate about 8 minutes.
- M13 (tag `m13`): output in a folder per local date with an `index.jsonl` record of every diagram; config `outLayout` / `DIAGRAM_MCP_OUT_LAYOUT` (`daily` default, `flat` = v1); the agent sees nothing new. Spec: Output layout in `docs/knowledge/spec.md`; tests force `flat` (`vitest.config.ts`).
- Line style (tag `line-style`): opt-in monochrome line art (pills, dotted containers, one accent, mono labels, dark and light variants) for every diagram; config `style` / `DIAGRAM_MCP_STYLE` (`classic` default). Tones (patterns) carry state instead of fills; palettes derived in `scripts/palette.mjs`. Classic output is byte-identical except text color on pie, donut, heatmap, treemap, sunburst. Plan `docs/plans/line-style.md`, tests `test/line-style/`.
- Explicit use (tag `explicit-use`): skill only when the user asks for diagram-mcp; `from`/`to` edges accepted; failed calls recorded in `failures.jsonl`; `npm run usage:report`. Plan `docs/plans/explicit-use.md`.
- Harness: `test/harness/context-budget.test.ts` caps the always-loaded files (15 KB total, about 4,000 tokens); history goes to `docs/history/`, never into STATE.md.

## Next: run the diagram trial, then the pilot

First trial (155 runs, one repetition): no over-triggering, no server fault, equal quality on most tasks, tools used only when told, but 16 of 26 tasks could not use a diagram tool and diagrams were scored by names in a file. Redesigned (`docs/plans/diagram-trial.md`, steps `docs/trials/README.md`): 22 diagram tasks, scoring from the artifact (edges, nodes), shuffled condition order, human rating sheet. Owner: `npm run trial:setup -- --repos-dir ~/trial-repos` (refreshes the fixtures), then `node scripts/trial/run.mjs --tasks default --conditions A,C --repeat 3 --repos-dir ~/trial-repos --budget 2` (about 186 runs, the owner's plan quota; `claude -p` cannot run in a session), `npm run trial:report`, `npm run trial:sheet`. Dev output lives in `work/` (gitignored), the product's in `diagram-out/` (`npm run gallery`). Company use: `docs/plans/company-rollout.md`. Multi-host comes last.

## Next steps after that

1. Naming cleanup: replace milestone codes (`m5`, `M11`) in paths, goldens, tags and docs, plan `docs/plans/naming-cleanup.md` (owner decisions listed there).
2. Other planned catalog rows with a reason in `docs/knowledge/diagram-catalog.md` (react-component-tree: the extractor already records JSX usage; data-lineage, petri-net and others have no plan).
3. Tool-surface consolidation if the eval numbers support it.

## Process

- Rules are in `docs/rules.md` (loaded every session); `docs/lessons.md` is the append-only archive (grep it). Every milestone: plan in `docs/plans/`, tests first from the spec, `ledger start`, pre-review checklist (including `test/harness/analyzer-invariants.test.ts`), an INDEPENDENT Opus review (found HIGH issues every time), regression test per finding, `npm run test:full`, commit and tag. Budget: stop and report at 1.4x of output plus helper reports.
- Parallel runs: `docs/PARALLEL.md`.
- Bash guard false positives (see `docs/rules.md`): use the Edit and Write tools inside the workspace.

## Known follow-ups

- `SvgResult.stats` lacks a typed `truncatedLabels` field (M6 casts it).
- Mermaid export is validated by our structural checker (pinned Mermaid 11.4 subset), not by Mermaid; risks in `docs/knowledge/engine-notes/m8.md`.
- `analyze_git` leaves its scratch dir in the OS temp dir if the server is killed mid-run (no startup sweep yet).
- Auto engine thresholds and perf numbers come from one machine (Apple M1); `docs/evidence/perf-baseline.json` is per machine.

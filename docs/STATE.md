# STATE

**v1 is built.** Everything through the milestone tags (`m0` to `m13`) and the later pieces below is committed and tagged. Overview and install: `README.md`.
**Status:** `main` has 18 tools (list in `README.md`). 3,169 tests green (`npm run check`; one Linux-only test skipped on macOS). Tool definitions cost about 9,200 tokens (`npm run tools:cost`).

## Owner actions (what could not be done inside a session)

1. Install the coverage and mutation dev tools (commands in `docs/evidence/exit-criteria.md`, criteria 2 and 3), run `npm run coverage` and `npm run mutation`, record the numbers there.
2. From a normal terminal: `npm run evals` (40 prompts, tool selection and skill triggering; it cannot run inside a session), and `npm run net:linux` on a Linux machine.
3. Decide the tool-surface question (`docs/plans/tool-surface.md`: 18 tools now; the next saving, moving render options out of the analyzers, changes behavior and should be decided with eval numbers).
4. Optional: retrospective Opus reviews of M4, M5, M6, M8 (exit criterion 8 is PARTIAL), ledger calibration (criterion 9), dogfooding (`docs/evidence/dogfood.md`).
5. Plugin install from the local path: steps in `README.md`.

## Done since v1 (details in `docs/history/m11-m12.md`, plans in `docs/plans/`)

- M11 (tag `m11`): 16 chart kinds in `render_diagram`; formats in `docs/knowledge/syntax/<kind>.md`. M12 (tag `m12`): deadlines and limits hold on every path (bounded worker pool `src/worker-slots.ts`, cancellation); full gate about 8 minutes.
- M13 (tag `m13`): output in a folder per local date with an `index.jsonl` record of every diagram; config `outLayout` / `DIAGRAM_MCP_OUT_LAYOUT` (`daily` default, `flat` = v1); the agent sees nothing new. Spec: Output layout in `docs/knowledge/spec.md`; tests force `flat` (`vitest.config.ts`).
- Line style (tag `line-style`): opt-in monochrome line art (pills, dotted containers, one accent, mono labels, dark and light variants) for every diagram; config `style` / `DIAGRAM_MCP_STYLE` (`classic` default). Tones (patterns) carry state instead of fills; palettes derived in `scripts/palette.mjs`. Classic output is byte-identical except text color on pie, donut, heatmap, treemap, sunburst. Plan `docs/plans/line-style.md`, tests `test/line-style/`.
- Explicit use (tag `explicit-use`): skill only when the user asks for diagram-mcp; `from`/`to` edges accepted; failed calls recorded in `failures.jsonl`; `npm run usage:report`. Plan `docs/plans/explicit-use.md`.
- Harness: `test/harness/context-budget.test.ts` caps the always-loaded files (15 KB total, about 4,000 tokens); history goes to `docs/history/`, never into STATE.md.

## Where we left off (2026-11-02)

**Wide graphs A-C done** (tag `wide-graphs`, `docs/plans/wide-graphs.md`): folder groups, shared-prefix caption, packing. D-F wait for the owner. Gate runs need the Mac awake: sleep and iCloud sync cause timeouts.

Job: draw a diagram on demand, few failed calls, good pictures; the plugin only generates (no editing), only when asked. Free check: `npm run build && npm run showcase` (68 kinds, all draw; `work/showcase/out/index.html`). Agent check by batch: `node scripts/trial/run.mjs --tasks changed|area:<name> --repos-dir ~/trial-repos --budget 1` (`test/trials/areas.json`, `--dry` lists; shared code runs smoke), then `npm run trial:pictures`. Last batch (class-diagrams, owner): petclinic 1.00; flask 0.78 with `associations: false` (was 0.51); its 10 "extra" edges are real classes under `if TYPE_CHECKING:` in `globals.py` that the truth (`pyInheritance`, top-level classes only) misses: fix the truth or decide they do not count. Not re-run yet: `edit-flow-add-step` (prompt now asks for a picture). Details `docs/trials/README.md`; company use `docs/plans/company-rollout.md`; multi-host last.

## Next steps after that

0. Cleanup: quick wins from `docs/plans/cleanup-audit.md` are done; the rest of it (dead code, duplication, stale docs) is the work list, in the order given there.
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

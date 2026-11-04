# STATE

**v1 is built.** Everything through the milestone tags (`m0` to `m13`) and the later pieces below is committed and tagged. Overview and install: `README.md`.
**Status:** `main` has 18 tools (list in `README.md`). 3,169 tests green (`npm run check`; one Linux-only test skipped on macOS). Tool definitions cost about 8,800 tokens (`npm run tools:cost`).

## Owner actions (what could not be done inside a session)

1. Install the coverage and mutation dev tools (commands in `docs/evidence/exit-criteria.md`, criteria 2 and 3), run `npm run coverage` and `npm run mutation`, record the numbers there.
2. From a normal terminal: `npm run evals` (40 prompts, tool selection and skill triggering; it cannot run inside a session), and `npm run net:linux` on a Linux machine.
3. Decide the tool-surface question (`docs/plans/tool-surface.md`: 18 tools now; the next saving, moving render options out of the analyzers, changes behavior and should be decided with eval numbers).
4. Optional: retrospective Opus reviews of M4, M5, M6, M8 (exit criterion 8 is PARTIAL), ledger calibration (criterion 9), dogfooding (`docs/evidence/dogfood.md`).
5. Plugin install from the local path: steps in `README.md`.

## Done since v1

Charts (`m11`), hardening (`m12`), daily output folders (`m13`), line style, explicit use, wide graphs A-C: one line each with tags and plans in `docs/history/since-v1.md`. Why-we-chose records: `docs/decisions.md` (read on demand). The always-loaded files are capped by `test/harness/context-budget.test.ts`; history goes to `docs/history/`, never here.

## Current work (update at each step; this survives compaction)

Dogfooding with the plugin bound (`.mcp.json`). Committed and tagged `layer-stack` (`npm run check` green, 3,251 tests): ELK cycle breaking by model order for graphs without groups (feedback arrow no longer flips a stack; test `test/layout/back-edges.test.ts`). Done: `layer-stack` kind for `render_diagram` (fixed-grid rows, side panel, loop-back; plan `docs/plans/layer-stack.md`, syntax `docs/knowledge/syntax/layer-stack.md`, tests `test/layer-stack/`, goldens `layer-stack.{light,dark}.svg`); independent review done (HIGH: ELK option only without groups; MEDIUM: minimum box width; both fixed with tests). Tool-result text stays equal to structuredContent (shortening tried and reverted); tool cost is now 8,788 tokens (cheap description and parameter-text cuts done; the rest is structure, see `docs/plans/tool-surface.md`). To use `layer-stack` live: `npm run build`, restart the session.

**Next: docs site** (owner approved the direction 2026-11-04): plan `docs/plans/docs-site.md` (agent team, tool-call tracking 5.1, metrics M1-M13, phases with gates). Start with phase 0.5 (`npm run trace`), then the pilot (about 900k, owner gate). Tool surface is frozen during the docs work (no consolidation): the trace data (M10, M11) and `npm run evals` decide it afterwards.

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
